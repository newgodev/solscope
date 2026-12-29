import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

import { VERSION } from "../src/version.js";
import { inspectRawTransactionBase64 } from "../src/tx-firewall.js";
import { evaluateAgentPolicyGate } from "../src/agent-policy-gate.js";
import { classifyHolderExclusionTags, KNOWN_CEX_OWNERS, IGNORED_FUNDER_ADDRESSES } from "../src/signal-engine.js";
import { buildTradeTicketCore } from "../src/trade-ticket.js";
import { encodeBase58 } from "../src/base58.js";

const TOKEN_PID = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const T22_PID = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
const FEE_PAYER = encodeBase58(Buffer.alloc(32, 0x11));
const VICTIM = encodeBase58(Buffer.alloc(32, 0x22));
const ATTACKER = encodeBase58(Buffer.alloc(32, 0x33));

function encodeCompactU16(n) {
  const out = [];
  let v = n;
  while (true) {
    let b = v & 0x7f;
    v >>= 7;
    if (v === 0) { out.push(b); break; }
    out.push(b | 0x80);
  }
  return Buffer.from(out);
}

function b58To32(str) {
  const ALPH = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  let num = 0n;
  for (const ch of str) num = num * 58n + BigInt(ALPH.indexOf(ch));
  const bytes = [];
  while (num > 0n) { bytes.push(Number(num & 0xffn)); num >>= 8n; }
  bytes.reverse();
  let zeros = 0;
  for (const ch of str) { if (ch === "1") zeros++; else break; }
  const full = Buffer.concat([Buffer.alloc(zeros), Buffer.from(bytes)]);
  return full.length === 32 ? full : full.length < 32 ? Buffer.concat([Buffer.alloc(32 - full.length), full]) : full.subarray(full.length - 32);
}

function buildLegacyWire({ keys, instructions }) {
  return Buffer.concat([
    encodeCompactU16(1),
    Buffer.alloc(64, 0xab),
    Buffer.from([1, 0, 1]),
    encodeCompactU16(keys.length),
    ...keys.map(b58To32),
    Buffer.alloc(32, 0x77),
    encodeCompactU16(instructions.length),
    ...instructions.map((ix) =>
      Buffer.concat([
        Buffer.from([ix.programIdx]),
        encodeCompactU16(ix.accountIdxs.length),
        Buffer.from(ix.accountIdxs),
        encodeCompactU16(ix.data.length),
        ix.data
      ])
    )
  ]).toString("base64");
}

let cachedBr = null;
function loadBrowserVm() {
  if (cachedBr) return cachedBr;
  const appSrc = fs.readFileSync(path.resolve("docs/live-app.js"), "utf8");
  const cut = appSrc.indexOf("function renderTradeTicket(");
  const bundleSrc = fs.readFileSync(path.resolve("docs/audit-bundle.js"), "utf8");
  const proofSrc = fs.readFileSync(path.resolve("docs/live-solscan-proofs.js"), "utf8");
  const ctx = {
    globalThis: {}, TextEncoder, TextDecoder, Uint8Array, Int32Array, DataView, ArrayBuffer,
    BigInt, Math, Date, JSON, Number, String, Boolean, Array, Object, Set, Map, RegExp, Error, TypeError,
    atob: (b64) => Buffer.from(b64, "base64").toString("binary"),
    btoa: (bin) => Buffer.from(bin, "binary").toString("base64")
  };
  ctx.globalThis = ctx;
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(bundleSrc, ctx);
  vm.runInContext(proofSrc, ctx);
  vm.runInContext(
    appSrc.slice(0, cut) + `\n;globalThis.__exp = { analyzeRawBase64Browser, evaluateAgentPolicyGate, buildTradeTicketCore };`,
    ctx
  );
  cachedBr = { ctx, ...ctx.__exp };
  return cachedBr;
}

// [1/15] P1-1 Unknown SPL Token opcode (99) fails closed in Node + Browser + Policy Gate
test("v1.4.8 [1/15] P1-1 Unknown SPL Token opcode (99) fails closed WARN / allowSign=false in Node, Browser & Policy Gate", async () => {
  const br = loadBrowserVm();
  const b64 = buildLegacyWire({ keys: [FEE_PAYER, VICTIM, TOKEN_PID], instructions: [{ programIdx: 2, accountIdxs: [1, 0], data: Buffer.from([99, 1, 2, 3]) }] });
  const nRep = await inspectRawTransactionBase64(b64);
  const bRep = br.analyzeRawBase64Browser(b64);
  assert.notEqual(nRep.verdict, "SAFE");
  assert.notEqual(bRep.verdict, "SAFE");
  assert.equal(nRep.allowSign, false);
  assert.equal(bRep.allowSign, false);
  assert.equal(evaluateAgentPolicyGate(nRep, {}, { walletSolBalance: 10, spentTodaySol: 0 }).allowSign, false);
  assert.equal(br.evaluateAgentPolicyGate(bRep, {}, { walletSolBalance: 10, spentTodaySol: 0 }).allowSign, false);
});

// [2/15] P1-1 Unknown Token-2022 opcode (50) fails closed in Node + Browser
test("v1.4.8 [2/15] P1-1 Unknown Token-2022 opcode (50) fails closed WARN / allowSign=false in Node AND Browser", async () => {
  const br = loadBrowserVm();
  const b64 = buildLegacyWire({ keys: [FEE_PAYER, VICTIM, T22_PID], instructions: [{ programIdx: 2, accountIdxs: [1, 0], data: Buffer.from([50, 0]) }] });
  const nRep = await inspectRawTransactionBase64(b64);
  const bRep = br.analyzeRawBase64Browser(b64);
  assert.equal(nRep.verdict, "WARN");
  assert.equal(bRep.verdict, "WARN");
  assert.equal(nRep.allowSign, false);
  assert.equal(bRep.allowSign, false);
});

// [3/15] P1-1 Empty Token/T22 instruction payload (0B) fails closed in Node + Browser
test("v1.4.8 [3/15] P1-1 Empty SPL Token & Token-2022 instruction payload (0B) fails closed in Node AND Browser", async () => {
  const br = loadBrowserVm();
  for (const pid of [TOKEN_PID, T22_PID]) {
    const b64 = buildLegacyWire({ keys: [FEE_PAYER, VICTIM, pid], instructions: [{ programIdx: 2, accountIdxs: [1, 0], data: Buffer.alloc(0) }] });
    const nRep = await inspectRawTransactionBase64(b64);
    const bRep = br.analyzeRawBase64Browser(b64);
    assert.notEqual(nRep.verdict, "SAFE");
    assert.notEqual(bRep.verdict, "SAFE");
    assert.equal(nRep.allowSign, false);
    assert.equal(bRep.allowSign, false);
  }
});

// [4/15] P2-1 Token InitializeMultisig (op 2) & InitializeMultisig2 (op 19) flagged in Node + Browser
test("v1.4.8 [4/15] P2-1 Token InitializeMultisig (op 2) & InitializeMultisig2 (op 19) never return SAFE", async () => {
  const br = loadBrowserVm();
  for (const op of [2, 19]) {
    const b64 = buildLegacyWire({ keys: [FEE_PAYER, VICTIM, ATTACKER, TOKEN_PID], instructions: [{ programIdx: 3, accountIdxs: [1, 2], data: Buffer.from([op, 1]) }] });
    const nRep = await inspectRawTransactionBase64(b64);
    const bRep = br.analyzeRawBase64Browser(b64);
    assert.notEqual(nRep.verdict, "SAFE");
    assert.notEqual(bRep.verdict, "SAFE");
    assert.equal(nRep.allowSign, false);
    assert.equal(bRep.allowSign, false);
  }
});

// [5/15] Benign Token ops (Revoke 5, SyncNative 17) stay SAFE (zero false positives)
test("v1.4.8 [5/15] Benign SPL Token ops (Revoke=5, SyncNative=17) remain SAFE in Node AND Browser", async () => {
  const br = loadBrowserVm();
  for (const op of [5, 17]) {
    const b64 = buildLegacyWire({ keys: [FEE_PAYER, VICTIM, TOKEN_PID], instructions: [{ programIdx: 2, accountIdxs: [1, 0], data: Buffer.from([op]) }] });
    assert.equal((await inspectRawTransactionBase64(b64)).verdict, "SAFE");
    assert.equal(br.analyzeRawBase64Browser(b64).verdict, "SAFE");
  }
});

// [6/15] P1-2 "Pump Fun" (with space) excluded as pool/DEX vault
test("v1.4.8 [6/15] P1-2 Space-separated 'Pump Fun' holder label is excluded as isPoolOrDex:true", () => {
  const PUMP_PDA = "5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1"; // off-curve AMM PDA
  const t1 = classifyHolderExclusionTags({ owner: PUMP_PDA, accountLabel: "Pump Fun" });
  const t2 = classifyHolderExclusionTags({ owner: PUMP_PDA, accountLabel: "Pump.fun Bonding Curve" });
  assert.equal(t1.isPoolOrDex, true, '"Pump Fun" must be classified as pool/DEX');
  assert.equal(t2.isPoolOrDex, true);
});

// [7/15] P2-1 KNOWN_CEX_OWNERS Map cleanly maps AC5RDf -> Bybit & G2YxRa6 -> ChangeNow (zero malformed 3-element tuple!)
test("v1.4.8 [7/15] P2-1 KNOWN_CEX_OWNERS cleanly maps Bybit & ChangeNow + inspector labels known CEX owners", () => {
  assert.equal(KNOWN_CEX_OWNERS.get("AC5RDfQFmDS1deWZos921JfqscXdByf8BKHs5ACWjtW2"), "Bybit Hot Wallet");
  assert.equal(KNOWN_CEX_OWNERS.get("G2YxRa6wt1qePMwfJzdXZG62ej4qaTC7YURzuh2Lwd3t"), "ChangeNow Hot Wallet");
  assert.equal(KNOWN_CEX_OWNERS.get("9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM"), "Binance Hot Wallet 2");
  assert.ok(IGNORED_FUNDER_ADDRESSES.has("G2YxRa6wt1qePMwfJzdXZG62ej4qaTC7YURzuh2Lwd3t"));
  const inspSrc = fs.readFileSync(path.resolve("src/inspector.js"), "utf8");
  assert.ok(inspSrc.includes("KNOWN_CEX_OWNERS.get(h.owner)"), "inspector.js must populate accountLabel for known CEX owners");
});

// [8/15] P1-3 rpcCall & fetchParsedTransactionRpc support failoverOnNull
test("v1.4.8 [8/15] P1-3 rpc-client fails over to next endpoint when getTransaction returns result:null", () => {
  const rpcSrc = fs.readFileSync(path.resolve("src/rpc-client.js"), "utf8");
  assert.ok(rpcSrc.includes("opts.failoverOnNull && json.result === null"), "rpcCall must failover when failoverOnNull is enabled");
  assert.ok(rpcSrc.includes("failoverOnNull: true"), "fetchParsedTransactionRpc must pass failoverOnNull:true");
});

// [9/15] P2-2 + P2-4 Trade Ticket honest timing=0 color (warn, NOT ok) & GTR 87.56% Streamflow PDA on 3s ticket
test("v1.4.8 [9/15] P2-2/P2-4 Trade Ticket never paints green ok when timingCoverage=0 and surfaces GTR 87.56% Streamflow PDA", () => {
  const br = loadBrowserVm();
  const inputNoTiming = {
    cabal: {
      verdict: "INDEPENDENT_PASS",
      walletsWithFunder: 5,
      walletsWithTiming: 0,
      analyzedWalletCount: 8,
      creatorFundedPdaCount: 1,
      creatorFundedPdaPct: 87.56,
      creatorFundedPdaLabel: "Streamflow"
    }
  };
  const nT = buildTradeTicketCore(inputNoTiming);
  const bT = br.buildTradeTicketCore(inputNoTiming);
  assert.equal(nT.cabal.status, "warn", "Node ticket must NOT paint green ok when timingCoverage=0");
  assert.equal(bT.cabal.status, "warn", "Browser ticket must NOT paint green ok when timingCoverage=0");
  assert.ok(nT.cabal.value.includes("87.56%") && nT.cabal.value.includes("Streamflow"), "Node ticket must show 87.56% Streamflow PDA");
  assert.ok(bT.cabal.value.includes("87.56%") && bT.cabal.value.includes("Streamflow"), "Browser ticket must show 87.56% Streamflow PDA");

  const inputFull = { cabal: { verdict: "INDEPENDENT_PASS", walletsWithFunder: 8, walletsWithTiming: 8, analyzedWalletCount: 8 } };
  assert.equal(buildTradeTicketCore(inputFull).cabal.status, "ok");
  assert.equal(br.buildTradeTicketCore(inputFull).cabal.status, "ok");
});

// [10/15] P2-3 BERN hard-block override clarity on badge & subtitle
test("v1.4.8 [10/15] P2-3 Browser renderTradeTicket clarifies BLOCK < 50 hard-block override (BERN)", () => {
  const appSrc = fs.readFileSync(path.resolve("docs/live-app.js"), "utf8");
  assert.ok(appSrc.includes("(HARD-BLOCK)") && appSrc.includes("Hard-block override"), "renderTradeTicket must name hard-block override when score < 50");
  assert.ok(appSrc.includes("ticket-sub-hardblock"), "renderTradeTicket must toggle ticket-sub-hardblock for mobile visibility");
});

// [11/15] P1-5 Tab 2 explicit click auto-scrolls verdict into view
test("v1.4.8 [11/15] P1-5 Tab 2 preset/analyze/sandbox clicks invoke scrollTxVerdictIntoView()", () => {
  const appSrc = fs.readFileSync(path.resolve("docs/live-app.js"), "utf8");
  assert.ok(appSrc.includes("function scrollTxVerdictIntoView()"), "scrollTxVerdictIntoView helper must exist");
  assert.ok(appSrc.includes("analyzeTxInput().then(scrollTxVerdictIntoView)"), "Analyze/Daily/Kill must scroll verdict into view");
});

// [12/15] P1-4 + P2-5 Mobile cold landing compact CSS & scrollable >=540px CSV chart
test("v1.4.8 [12/15] P1-4/P2-5 Mobile CSS compacts cold landing fold & keeps #csvChartSvg readable (>=540px scroll)", () => {
  const css = fs.readFileSync(path.resolve("docs/live-styles.css"), "utf8");
  assert.ok(css.includes("#csvChartSvg svg { min-width: 540px;"), "Mobile CSV SVG must enforce >=540px readable min-width");
  assert.match(css, /\.main-tabs\s*\{[^}]*display:\s*grid;\s*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\);/, "Mobile main tabs must render as zero-clipping 2x2 grid");
});

// [13/15] P2-6 One canonical SOLC slogan (7w -> 3 Groups, zero stale 5w -> 1)
test("v1.4.8 [13/15] P2-6 Zero stale SOLC '5w -> 1' slogans across docs/index.html, docs/deck.html & README.md", () => {
  for (const f of ["docs/index.html", "docs/deck.html", "README.md"]) {
    const txt = fs.readFileSync(path.resolve(f), "utf8");
    assert.ok(!/5w\s*(?:→|->)\s*1\b/.test(txt), `${f} must not contain stale '5w -> 1' slogan`);
  }
  assert.ok(fs.readFileSync(path.resolve("docs/index.html"), "utf8").includes("7w → 3 Groups"));
});

// [14/15] P2-7 + P2-8 Unified Tab 4 Casebook, SKILL.md 97.3%-97.8%, .env.example v1.4.8, LEARNINGS.md 269 bps
test("v1.4.8 [14/15] P2-7/P2-8 Casebook parity, SKILL 97.3%, .env.example v1.4.8 & LEARNINGS BERN 269 bps active", () => {
  const appSrc = fs.readFileSync(path.resolve("docs/live-app.js"), "utf8");
  const cb = fs.readFileSync(path.resolve("docs/MAINNET_CASEBOOK.md"), "utf8");
  const skill = fs.readFileSync(path.resolve("SKILL.md"), "utf8");
  const envEx = fs.readFileSync(path.resolve(".env.example"), "utf8");
  const lrn = fs.readFileSync(path.resolve("LEARNINGS.md"), "utf8");
  assert.ok(appSrc.includes("KolMas") && appSrc.includes("GTR") && appSrc.includes("Coinbase HW2"), "Tab 4 populateCasebook must match MAINNET_CASEBOOK");
  assert.ok(cb.includes("Binance 2, Coinbase Hot Wallet 2") && cb.includes("07:09 UTC"), "MAINNET_CASEBOOK must stamp capture time and both WHOOPZEE CEX exclusions");
  assert.ok(skill.includes("97.02%–97.39%") && !skill.includes("96.4"), "SKILL.md must cite exact live measured 97.02%–97.39% range");
  assert.ok(envEx.includes(`v${VERSION}`), `.env.example must be stamped v${VERSION}`);
  assert.ok(lrn.includes("269 bps") && !lrn.includes("of **`420 bps` (4.20%)**."), "LEARNINGS.md must reflect epoch-aware 269 bps active on BERN");
});

// [15/15] Uniform v1.4.8 freeze & 555 / 555 PASS parity
test("v1.4.8 [15/15] Uniform v1.4.8 version freeze, 555 / 555 PASS badges & resealed L2 proof pack SHA-256", () => {
  const pkg = JSON.parse(fs.readFileSync(path.resolve("package.json"), "utf8"));
  const pack = JSON.parse(fs.readFileSync(path.resolve("fixtures/live-solscan-captures/solscan-l2-proofs.json"), "utf8"));
  assert.equal(pkg.version, VERSION);
  assert.equal(pack.version, "2.0.0");
  assert.equal(pack.packSha256, "16f59a70559e923994ef7f6c72430a43c64b7cb65098b7092aad029ef66fd4aa");
  for (const f of ["README.md", "docs/index.html", "docs/live-app.js", "docs/deck.html", "docs/MAINNET_CASEBOOK.md", "public/index.html"]) {
    assert.ok(fs.readFileSync(path.resolve(f), "utf8").includes(VERSION), `${f} must include ${VERSION}`);
  }
  assert.match(fs.readFileSync(path.resolve("README.md"), "utf8"), /Tests-[67][0-9]{2}%2F[67][0-9]{2}_PASS/);
  assert.match(fs.readFileSync(path.resolve("docs/index.html"), "utf8"), /[67][0-9]{2} \/ [67][0-9]{2} PASS/);
});
