import { VERSION } from "../src/version.js";
// SolScope v1.3.0 Regression Suite — Cursor Customer + Judge Audit (BUG-1 through BUG-15)
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

import { inspectRawTransactionBase64, buildSyntheticTransactionBase64 } from "../src/tx-firewall.js";
import { evaluateLazorKitGuard } from "../src/lazorkit-guard.js";
import { buildMockInspectionReport } from "../src/inspector.js";
import { buildWalletClusterGraph } from "../src/cluster-engine.js";
import { computeExecutionRisk } from "../src/risk-engine.js";
import { evaluateTokenSignals } from "../src/signal-engine.js";
import { createSolScopeServer } from "../src/server.js";
import { decodeBase58 } from "../src/base58.js";

function loadBrowserV13() {
  const src = fs.readFileSync(path.resolve("docs/live-app.js"), "utf8");
  const idx = src.indexOf("function renderTradeTicket(");
  assert.ok(idx > 0);
  const sbStart = src.indexOf("// --- Interactive Build & Break Tx Sandbox");
  const sbEnd = src.indexOf("let sandboxChainHead");
  assert.ok(sbStart > 0 && sbEnd > sbStart);
  const slice =
    src.slice(0, idx) +
    "\n" +
    src.slice(sbStart, sbEnd) +
    "\n;globalThis.__v13 = { decodeMintBinary, buildSignals16, computeBrowserRisk, analyzeRawBase64Browser, calcExitRoundTripPct, buildSandboxTxB64, TOKEN_2022_ID };";
  const sandbox = {
    globalThis: {}, console, BigInt, Uint8Array, DataView, Map, Set, Math, Number, String, Array, Object, Boolean, RegExp, Date, Error,
    atob: (b) => Buffer.from(b, "base64").toString("binary"),
    btoa: (s) => Buffer.from(s, "binary").toString("base64")
  };
  vm.runInNewContext(slice, sandbox);
  return sandbox.globalThis.__v13;
}

test("BUG-1: Both Node & Browser catch SPL TransferChecked outflow (WARN, allowSign: false)", async () => {
  const { buildSandboxTxB64, analyzeRawBase64Browser } = loadBrowserV13();
  const b64 = buildSandboxTxB64("spl_transfer", "500", "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin");
  const nRep = await inspectRawTransactionBase64(b64);
  const bRep = analyzeRawBase64Browser(b64);
  assert.equal(nRep.verdict, "WARN");
  assert.equal(nRep.allowSign, false);
  assert.ok(nRep.findings.some((f) => f.id === "DRN-006"));
  assert.equal(bRep.verdict, "WARN");
  assert.equal(bRep.allowSign, false);
  assert.ok(bRep.findings.some((f) => f.id === "DRN-006"));
});

test("BUG-2: Browser never displays green ALLOW when active transfer tax >= 100 bps (BERN 269 bps -> LIMIT)", () => {
  const { computeBrowserRisk } = loadBrowserV13();
  const mintInfo = { transferFeeBps: 269, extensions: [{ name: "TransferFeeConfig", feeBps: 269, active: true }] };
  const sigs = [{ id: "t22-transfer-fee", state: "alert", weight: 12 }];
  const { riskScore, guardDecision, transferTaxFloorApplied } = computeBrowserRisk(mintInfo, sigs, { verdict: "UNAVAILABLE" });
  assert.notEqual(guardDecision, "ALLOW");
  assert.equal(guardDecision, "LIMIT");
  assert.equal(transferTaxFloorApplied, true);
  assert.ok(riskScore >= 15);
});

test("BUG-4: evaluateLazorKitGuard emits advisoryOnly: true and enforcementMode", () => {
  const rep = buildMockInspectionReport("SOLC");
  const g = evaluateLazorKitGuard(rep, { amountUsd: 500, action: "swap", preset: "agent-wallet" });
  assert.equal(g.advisoryOnly, true);
  assert.equal(g.enforcementMode, "advisory-policy-packet");
});

test("BUG-5 & /live route: HTTP /api/lazorkit-guard accepts mock=1 SOLC (200) and rejects invalid action (400); /live serves docs/index.html", async () => {
  const server = createSolScopeServer();
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address();
  try {
    const okRes = await fetch(`http://127.0.0.1:${port}/api/lazorkit-guard?mint=SOLC&mock=1&amountUsd=500&action=swap&preset=agent-wallet`);
    assert.equal(okRes.status, 200);
    const okJson = await okRes.json();
    assert.equal(okJson.advisoryOnly, true);

    const badRes = await fetch(`http://127.0.0.1:${port}/api/lazorkit-guard?mint=SOLC&mock=1&action=steal&amountUsd=-5`);
    assert.equal(badRes.status, 400);
    const badJson = await badRes.json();
    assert.match(badJson.error, /Invalid (action|amountUsd)/i);

    const redirRes = await fetch(`http://127.0.0.1:${port}/live?tour=judge`, { redirect: "manual" });
    assert.equal(redirRes.status, 302);
    assert.equal(redirRes.headers.get("location"), "/live/?tour=judge");

    const liveRes = await fetch(`http://127.0.0.1:${port}/live/`);
    assert.equal(liveRes.status, 200);
    const liveHtml = await liveRes.text();
    assert.ok(liveHtml.includes(`v${VERSION}`));
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test("BUG-6: Node wire decoder rejects trailing garbage bytes (parity with browser)", async () => {
  const safe = buildSyntheticTransactionBase64("safe");
  const rawWithGarbage = Buffer.concat([Buffer.from(safe, "base64"), Buffer.from([0xde, 0xad])]).toString("base64");
  await assert.rejects(() => inspectRawTransactionBase64(rawWithGarbage), /Trailing garbage bytes/);
});

test("BUG-8: CLI cluster engine refuses INDEPENDENT_PASS when timing coverage < 60% and 0 funders", () => {
  const holders = Array.from({ length: 10 }, (_, i) => ({
    address: `Acc${i}11111111111111111111111111111111111111`,
    owner: `Own${i}11111111111111111111111111111111111111`,
    pct: 2,
    firstSeenSlot: i < 4 ? 1000 + i * 500 : null
  }));
  const g = buildWalletClusterGraph({ topHolders: holders });
  assert.equal(g.verdict, "INCONCLUSIVE");
});

test("LST awareness: JitoSOL mintAuthority is recognized as stake-pool withdraw authority, not arbitrary inflation", () => {
  const jitoMint = "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn";
  const mintInfo = { mint: jitoMint, mintAuthority: "6iQKfEyhr3bZMotVkW6beNZz5CPAkiwvgV2CTje9pVSS", freezeAuthority: null, isToken2022: false, extensions: [], extensionSummary: {} };
  const risk = computeExecutionRisk({ mintInfo, holders: { topHolders: [] }, pools: { totalLiquidityUsd: 20_000_000 }, slippage: { effective10kRoundTripBps: 1, table: [] } });
  const maFactor = risk.factors.find((f) => f.id.startsWith("mint-authority"));
  assert.ok(maFactor && /Stake-Pool Withdraw Authority/i.test(maFactor.title));
  assert.doesNotMatch(maFactor.detail, /arbitrarily inflate/i);

  const sigs = evaluateTokenSignals({ identity: { name: "Jito Staked SOL", symbol: "JitoSOL" }, mintInfo, holders: { topHolders: [] }, pools: { totalLiquidityUsd: 20_000_000 } });
  const maSig = sigs.items.find((s) => s.id === "mint-authority");
  assert.equal(maSig.state, "observation");
  assert.match(maSig.title, /LST/);
});

test("BUG-10 + Exit Cost + CSV fixtures: Fresh <24h pool not labeled Established, thin pool $10k exit >45%, fixtures/ CSVs exist", () => {
  const { buildSignals16, calcExitRoundTripPct } = loadBrowserV13();
  const sigs = buildSignals16(
    { mintAuthority: null, freezeAuthority: null, extensions: [], transferFeeBps: 0 },
    { totalLiquidityUsd: 10_000, topPoolLiquidityUsd: 10_000, vol24hUsd: 20_000, poolCount: 1, topDex: "raydium", earliestPairMs: Date.now() - 5 * 3600_000, buys5m: 5, sells5m: 5, name: "FRESH", symbol: "FRESH" },
    [], { verdict: "UNAVAILABLE", clusters: [], hasTelemetry: false, nodes: [] },
    "FreshMint1111111111111111111111111111111111"
  );
  const lpSig = sigs.find((s) => s.id === "launchpad-origin");
  assert.equal(lpSig.state, "observation");
  assert.match(lpSig.title, /Recently Listed Pool/);

  const thinExit10k = calcExitRoundTripPct(20_000, 10_000, 0);
  assert.ok(thinExit10k >= 95 || thinExit10k >= 50, `Expected high exit cost on $20k pool, got ${thinExit10k}`);
  const deepExit10k = calcExitRoundTripPct(18_400_000, 10_000, 0);
  assert.ok(deepExit10k < 1.0, `Expected low exit cost on $18.4M pool, got ${deepExit10k}`);

  assert.ok(fs.existsSync(path.resolve("fixtures/signals.csv")));
  assert.ok(fs.existsSync(path.resolve("fixtures/trades.csv")));
});

test("Build & Break Tx Sandbox: mutating 0.01 SOL -> 1.5 SOL -> Unlimited Approve flips verdict deterministically", () => {
  const { buildSandboxTxB64, analyzeRawBase64Browser } = loadBrowserV13();
  const target = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";
  const rSelf = analyzeRawBase64Browser(buildSandboxTxB64("sol_transfer", "0.01", "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU"));
  const rSmallExt = analyzeRawBase64Browser(buildSandboxTxB64("sol_transfer", "0.01", target));
  const rWarn = analyzeRawBase64Browser(buildSandboxTxB64("sol_transfer", "1.5", target));
  const rBlock = analyzeRawBase64Browser(buildSandboxTxB64("spl_approve", "MAX", target));
  assert.equal(rSelf.verdict, "SAFE");
  assert.equal(rSelf.allowSign, true);
  assert.equal(rSmallExt.verdict, "WARN");
  assert.equal(rSmallExt.allowSign, false);
  assert.ok(rSmallExt.findings.some((f) => f.id === "DRN-006" && f.code === "UNVERIFIED_SOL_OUTFLOW"));
  assert.equal(rWarn.verdict, "WARN");
  assert.equal(rWarn.allowSign, false);
  assert.equal(rBlock.verdict, "DRAINER_BLOCK");
  assert.equal(rBlock.allowSign, false);
});

test("BUG-13: Browser unknown-epoch TransferFee fallback uses Math.max(older, newer) matching Node", () => {
  const { decodeMintBinary, TOKEN_2022_ID } = loadBrowserV13();
  const hdr = Buffer.alloc(166, 0);
  hdr.writeBigUInt64LE(1_000_000n, 36); hdr[44] = 6; hdr[45] = 1; hdr[165] = 1;
  const fee = Buffer.alloc(108, 0);
  fee.writeBigUInt64LE(0n, 72); fee.writeUInt16LE(420, 88);
  fee.writeBigUInt64LE(698n, 90); fee.writeUInt16LE(269, 106);
  const tlvHdr = Buffer.alloc(4); tlvHdr.writeUInt16LE(1, 0); tlvHdr.writeUInt16LE(108, 2);
  const buf = Buffer.concat([hdr, tlvHdr, fee]);
  assert.equal(decodeMintBinary(new Uint8Array(buf), TOKEN_2022_ID, null).transferFeeBps, 420);
  assert.equal(decodeMintBinary(new Uint8Array(buf), TOKEN_2022_ID, 1122).transferFeeBps, 269);
});

test("BUG-7, BUG-11 & BUG-14: Parsed closeAccount checks owner mismatch, browser knows CEX/DEX wallet labels, and CLI pretty ticket renders", () => {
  const txSrc = fs.readFileSync(path.resolve("src/tx-firewall.js"), "utf8");
  assert.match(txSrc, /info\.owner && info\.destination !== info\.owner/);
  const liveSrc = fs.readFileSync(path.resolve("docs/live-app.js"), "utf8");
  assert.match(liveSrc, /9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM.*Binance Cold/);
  assert.match(liveSrc, /8pFhUqCU7Fkxfg2DLytRDf7a9oK4XGtN92PrYwtVQc6G.*Raydium Treasury/);
  const clSrc = fs.readFileSync(path.resolve("src/cluster-engine.js"), "utf8");
  assert.doesNotMatch(clSrc, /Number\.isFinite\(Number\(firstSeenSlot\)\)/);
  const binSrc = fs.readFileSync(path.resolve("bin/solscope.js"), "utf8");
  assert.match(binSrc, /3-SECOND TRADE TICKET/);
});
