import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { PassThrough } from "node:stream";
import vm from "node:vm";

import { VERSION } from "../src/version.js";
import { inspectRawTransactionBase64, decodeSolanaTransactionBytes } from "../src/tx-firewall.js";
import { evaluateAgentPolicyGate, applyGateToSession } from "../src/agent-policy-gate.js";
import { extractVerifiedProtocolFromTx } from "../src/token-account-decoder.js";
import { buildWalletClusterGraph } from "../src/cluster-engine.js";
import { computeExecutionRisk } from "../src/risk-engine.js";
import { evaluateLazorKitGuard } from "../src/lazorkit-guard.js";
import { parseCliArgs, CliUsageError } from "../src/cli-args.js";
import { handleMcpRequest, startMcpStdioServer } from "../src/mcp-server.js";
import { validateRpcEndpointUrl } from "../src/rpc-client.js";
import { canonicalJson, sha256Hex } from "../src/canonical.js";
import { findProgramAddressSync } from "../src/ed25519-curve.js";

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function decodeB58(str) {
  const bytes = [0];
  for (const ch of str) {
    let carry = B58.indexOf(ch);
    if (carry < 0) throw new Error("bad base58");
    for (let i = 0; i < bytes.length; i++) {
      carry += bytes[i] * 58;
      bytes[i] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }
  while (bytes.length > 0 && bytes[bytes.length - 1] === 0) bytes.pop();
  let zeros = 0;
  while (zeros < str.length && str[zeros] === "1") zeros++;
  const out = Buffer.alloc(zeros + bytes.length);
  for (let i = 0; i < bytes.length; i++) out[out.length - 1 - i] = bytes[i];
  return out;
}

function encodeCompactU16(n) {
  const out = [];
  let v = n;
  do {
    let b = v & 0x7f;
    v >>= 7;
    if (v > 0) b |= 0x80;
    out.push(b);
  } while (v > 0);
  return Buffer.from(out);
}

function buildWireTx({ version = "legacy", numSigs = 1, accounts, instructions }) {
  const sigs = Buffer.alloc(numSigs * 64, 1);
  const accBuf = Buffer.concat(accounts.map((a) => {
    const b = decodeB58(a);
    assert.equal(b.length, 32, `Account ${a} must decode to 32B (got ${b.length})`);
    return b;
  }));
  const blockhash = Buffer.alloc(32, 7);
  const ixBufs = instructions.map((ix) =>
    Buffer.concat([
      Buffer.from([ix.programIdIndex]),
      encodeCompactU16(ix.accountIndexes.length),
      Buffer.from(ix.accountIndexes),
      encodeCompactU16(ix.data.length),
      Buffer.from(ix.data)
    ])
  );
  const header = Buffer.from([numSigs, 0, 1]);
  const parts = [
    encodeCompactU16(numSigs),
    sigs,
    ...(version === "v0" ? [Buffer.from([0x80])] : version === "v1" ? [Buffer.from([0x81])] : []),
    header,
    encodeCompactU16(accounts.length),
    accBuf,
    blockhash,
    encodeCompactU16(instructions.length),
    ...ixBufs,
    ...(version === "v0" || version === "v1" ? [Buffer.from([0])] : [])
  ];
  return Buffer.concat(parts).toString("base64");
}

function loadBrowserPureCore() {
  const src = readFileSync("docs/live-app.js", "utf8");
  const idx = src.indexOf("function renderTradeTicket(");
  assert.ok(idx > 0);
  const ctx = vm.createContext({
    console, Math, Number, String, Array, Object, Boolean, BigInt, Uint8Array, DataView, ArrayBuffer,
    Date, JSON, Map, Set, RegExp, Error, TypeError, RangeError,
    TextEncoder, TextDecoder,
    atob: (s) => Buffer.from(s, "base64").toString("binary"),
    btoa: (s) => Buffer.from(s, "binary").toString("base64")
  });
  ctx.globalThis = ctx;
  vm.runInContext(
    src.slice(0, idx) + `\n;globalThis.__core = { analyzeRawBase64Browser, computeUnifiedRisk, evaluateAgentPolicyGate, applyGateToSession };`,
    ctx,
    { filename: "docs/live-app.js" }
  );
  return ctx.__core;
}

function loadBrowserFullVm() {
  const stubEl = () => ({
    addEventListener() {},
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    replaceChildren() {},
    appendChild() {},
    setAttribute() {},
    style: {},
    value: "",
    textContent: "",
    dataset: {},
    querySelector() { return null; },
    querySelectorAll() { return []; }
  });
  const document = {
    getElementById: () => stubEl(),
    querySelector: () => stubEl(),
    querySelectorAll: () => [],
    createElement: () => stubEl(),
    createElementNS: () => stubEl(),
    createTextNode: (t) => ({ textContent: String(t) }),
    addEventListener() {},
    body: stubEl()
  };
  const window = {
    location: { search: "", href: "https://newgodev.github.io/solscope/", hostname: "newgodev.github.io", pathname: "/solscope/" },
    history: { replaceState() {} },
    addEventListener() {},
    innerWidth: 1366,
    scrollY: 0
  };
  const ctx = vm.createContext({
    console, document, window, navigator: {}, URLSearchParams,
    setTimeout: () => 0, clearTimeout: () => {},
    TextEncoder, TextDecoder, URL, Uint8Array, BigInt, Math, Date, JSON, Object, Array, Set, Map, RegExp, Number, String, Boolean, Error, Promise,
    atob: (s) => Buffer.from(s, "base64").toString("binary"),
    btoa: (s) => Buffer.from(s, "binary").toString("base64")
  });
  ctx.globalThis = ctx;
  for (const f of ["docs/audit-bundle.js", "docs/partner-fixtures.js", "docs/live-solscan-proofs.js", "docs/live-app.js"]) {
    vm.runInContext(readFileSync(f, "utf8"), ctx, { filename: f });
  }
  return ctx;
}

const FEE_PAYER = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";
const VICTIM_SRC = "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH";
const MINT_ADDR = "CKfatsPMUf8SkiURsDXs7eK6GWb4Jsd6UDbs7twMCWxo";
const ATKR_DEST = "68ZWJjjnxdnLD7p9A2qrGtSjUdNQJFW29B9haqZdTXKa";
const COSIGNER = "4zNvaRvz75H8GvNEzKJ1vBoAgBJd7zvC4gqpNdxjpump";
const TOKEN_2022 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
const TOKEN_SPL = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const SYS_PROG = "11111111111111111111111111111111";

test("v1.4.7 [1/20] P0-1 Token2022::TransferCheckedWithFee (Legacy, v0, u64::MAX-1) caught & allowlist-denied in Node AND Browser", async () => {
  const br = loadBrowserPureCore();
  const makeT22FeeData = (amountBig, feeBig, decimals = 6) => {
    const b = Buffer.alloc(19);
    b[0] = 26;
    b[1] = 1;
    b.writeBigUInt64LE(amountBig, 2);
    b[10] = decimals;
    b.writeBigUInt64LE(feeBig, 11);
    return b;
  };
  const cases = [
    { ver: "legacy", amt: 1_000_000_000_000n, fee: 1_000_000_000n },
    { ver: "v0", amt: 1_000_000_000_000n, fee: 1_000_000_000n },
    { ver: "legacy", amt: 18446744073709551614n, fee: 1_000_000n }
  ];
  for (const c of cases) {
    const b64 = buildWireTx({
      version: c.ver,
      numSigs: 1,
      accounts: [FEE_PAYER, VICTIM_SRC, MINT_ADDR, ATKR_DEST, TOKEN_2022],
      instructions: [{ programIdIndex: 4, accountIndexes: [1, 2, 3, 0], data: makeT22FeeData(c.amt, c.fee) }]
    });
    const nodeRep = await inspectRawTransactionBase64(b64);
    assert.notEqual(nodeRep.verdict, "SAFE", `Node must never return SAFE on TransferCheckedWithFee (${c.ver})`);
    assert.equal(nodeRep.allowSign, false);
    assert.ok(nodeRep.findings.some((f) => (f.id || f.ruleId) === "DRN-006"));
    assert.ok(nodeRep.decodedOutflow.recipients.includes(ATKR_DEST));
    const gate = evaluateAgentPolicyGate(nodeRep, { recipientAllowlist: [VICTIM_SRC] });
    assert.equal(gate.allowSign, false);
    assert.equal(gate.decisionLabel, "POLICY_DENY");

    const brRep = br.analyzeRawBase64Browser(b64);
    assert.notEqual(brRep.verdict, "SAFE", `Browser must never return SAFE on TransferCheckedWithFee (${c.ver})`);
    assert.equal(brRep.allowSign, false);
    assert.ok(brRep.findings.some((f) => (f.id || f.ruleId) === "DRN-006"));
    assert.ok(brRep.decodedOutflow.recipients.includes(ATKR_DEST));
  }
});

test("v1.4.7 [2/20] P0-2 Co-signer SPL TransferChecked (authority !== feePayer, u64::MAX) triggers DRN-006 in Node AND Browser", async () => {
  const br = loadBrowserPureCore();
  const data = Buffer.alloc(10);
  data[0] = 12;
  data.writeBigUInt64LE(18446744073709551615n, 1);
  data[9] = 6;
  const b64 = buildWireTx({
    version: "legacy",
    numSigs: 2,
    accounts: [FEE_PAYER, COSIGNER, VICTIM_SRC, MINT_ADDR, ATKR_DEST, TOKEN_SPL],
    instructions: [{ programIdIndex: 5, accountIndexes: [2, 3, 4, 1], data }]
  });
  const nodeRep = await inspectRawTransactionBase64(b64);
  assert.equal(nodeRep.allowSign, false);
  assert.ok(nodeRep.findings.some((f) => (f.id || f.ruleId) === "DRN-006"));
  assert.ok(nodeRep.decodedOutflow.recipients.includes(ATKR_DEST));

  const brRep = br.analyzeRawBase64Browser(b64);
  assert.equal(brRep.allowSign, false);
  assert.ok(brRep.findings.some((f) => (f.id || f.ruleId) === "DRN-006"));
  assert.ok(brRep.decodedOutflow.recipients.includes(ATKR_DEST));
});

test("v1.4.7 [3/20] P0-3 System::AllocateWithSeed (op 9) returns DRAINER_BLOCK (55, DRN-002) in Node AND Browser", async () => {
  const br = loadBrowserPureCore();
  const data = Buffer.alloc(16);
  data.writeUInt32LE(9, 0);
  const b64 = buildWireTx({
    version: "legacy",
    numSigs: 1,
    accounts: [FEE_PAYER, VICTIM_SRC, SYS_PROG],
    instructions: [{ programIdIndex: 2, accountIndexes: [0, 1], data }]
  });
  const nodeRep = await inspectRawTransactionBase64(b64);
  assert.equal(nodeRep.verdict, "DRAINER_BLOCK");
  assert.equal(nodeRep.allowSign, false);
  assert.ok(nodeRep.findings.some((f) => (f.id || f.ruleId) === "DRN-002" && f.severity === "CRITICAL"));

  const brRep = br.analyzeRawBase64Browser(b64);
  assert.equal(brRep.verdict, "DRAINER_BLOCK");
  assert.equal(brRep.allowSign, false);
  assert.ok(brRep.findings.some((f) => (f.id || f.ruleId) === "DRN-002" && String(f.severity || f.sev || "").toUpperCase() === "CRITICAL"));
});

test("v1.4.7 [4/20] P0-4 Target-aware extractVerifiedProtocolFromTx blocks all 5 spoof attacks & cluster-engine refuses bare ownerType", () => {
  const streamProg = "strmRqUCoQUgGUan5YhzUZa6KqdzwX5L6FpUxfmKg5m";
  const targetPda = "47dGuhznRMizGjpFVoCg87ub4EkPKZemFwLq6a37w8MM";
  const otherAcc = "3hZDcUFZLUUj6wyUmharAmySu5X7NhhXdddbCXvdpump";

  const makeTx = ({ err = null, topProg = streamProg, topAccounts = [targetPda], inner = [] }) => ({
    transaction: {
      message: {
        accountKeys: [{ pubkey: topProg }, { pubkey: targetPda }, { pubkey: otherAcc }],
        instructions: [{ programId: topProg, accounts: topAccounts }]
      }
    },
    meta: { err, innerInstructions: inner }
  });

  const valid = makeTx({
    inner: [{ index: 0, instructions: [{ programId: SYS_PROG, parsed: { type: "createAccount", info: { newAccount: targetPda } } }] }]
  });
  assert.equal(extractVerifiedProtocolFromTx(valid, targetPda)?.label, "Streamflow");
  assert.equal(extractVerifiedProtocolFromTx(valid, null), null);
  assert.equal(extractVerifiedProtocolFromTx(makeTx({ err: { InstructionError: [0, "Custom"] }, inner: valid.meta.innerInstructions }), targetPda), null);
  assert.equal(extractVerifiedProtocolFromTx(makeTx({ inner: [] }), targetPda), null);
  assert.equal(extractVerifiedProtocolFromTx(makeTx({
    inner: [{ index: 0, instructions: [{ programId: SYS_PROG, parsed: { type: "createAccount", info: { newAccount: otherAcc } } }] }]
  }), targetPda), null);
  assert.equal(extractVerifiedProtocolFromTx(makeTx({
    topProg: "AtkrCustomVaultProg111111111111111111111111",
    inner: [{ index: 0, instructions: [{ programId: streamProg }, { programId: SYS_PROG, parsed: { type: "createAccount", info: { newAccount: targetPda } } }] }]
  }), targetPda), null);

  const customProg = "BPFLoaderUpgradeab1e11111111111111111111111";
  const fakePda = findProgramAddressSync([Buffer.from("spoof")], customProg).address;
  const g = buildWalletClusterGraph({
    topHolders: [
      { owner: fakePda, pct: 80, ownerType: "verified-protocol-pda", pdaControllerProgram: customProg, fundedBy: FEE_PAYER, fundedByTx: "SpoofTx1" },
      { owner: COSIGNER, pct: 5, ownerType: "eoa", fundedBy: VICTIM_SRC }
    ],
    creatorProfile: { address: FEE_PAYER, createTx: "CreateSpoofTx" }
  });
  assert.equal(g.creatorLink.verifiedPdas.length, 0);
  assert.equal(g.creatorLink.unverifiedPdas.length, 1);
});

test("v1.4.7 [5/20] P0-5 Verified L2 Proof Pack resealed for v1.4.7 with GTR nodes[0] verified-protocol-pda & BERN BLOCK parity", () => {
  const pack = JSON.parse(readFileSync("fixtures/live-solscan-captures/solscan-l2-proofs.json", "utf8"));
  assert.equal(pack.version, "2.0.0");
  const { packSha256, ...core } = pack;
  assert.equal(sha256Hex(canonicalJson(core)), packSha256);

  const gtr = pack.tokens["CatEvkKVmK2fsiVJZ3EzEBuCW8bmNoHKxsXvbBggdebp"];
  const gtrNode0 = gtr.walletClusters.nodes.find((n) => n.wallet === "47dGuhznRMizGjpFVoCg87ub4EkPKZemFwLq6a37w8MM");
  assert.equal(gtrNode0.ownerType, "verified-protocol-pda");
  assert.equal(gtrNode0.pdaControllerLabel, "Streamflow");

  const bern = pack.tokens["CKfatsPMUf8SkiURsDXs7eK6GWb4Jsd6UDbs7twMCWxo"];
  assert.equal(bern.walletClusters.verdict, "CABAL_ALERT");
  const guard = evaluateLazorKitGuard({
    identity: { symbol: "BERN", name: "BERN" },
    mint: { mint: "CKfatsPMUf8SkiURsDXs7eK6GWb4Jsd6UDbs7twMCWxo", isToken2022: true, extensions: [], extensionSummary: { hasActiveTransferFee: true, transferFeeBps: 269 } },
    pools: { totalLiquidityUsd: 200000, topPools: [{ dex: "raydium", liquidityUsd: 198000 }] },
    risk: { score: 49, tier: "ELEVATED", factors: [], telemetryCoverage: { missing: [] } },
    holders: { effectiveTop10Pct: 30, topHolders: [] },
    walletClusters: bern.walletClusters
  }, { amountUsd: 100, preset: "agent-wallet" });
  assert.equal(guard.decision, "BLOCK");
  assert.equal(guard.allow, false);
});

test("v1.4.7 [6/20] P1-1 Monotonic Jupiter 429 fail-closed scoring in Node AND Browser", () => {
  const br = loadBrowserPureCore();
  const baseMint = {
    mint: ATKR_DEST,
    isToken2022: true,
    isNativeWrappedSol: false,
    extensions: [],
    extensionSummary: { hasActiveTransferFee: true, transferFeeBps: 300, activeExtensions: ["TransferFeeConfig"] },
    mintAuthority: null,
    freezeAuthority: null
  };
  const basePools = { totalLiquidityUsd: 8000, topPools: [{ dex: "raydium", liquidityUsd: 8000, volume24hUsd: 2000 }] };
  const baseHolders = { top10Pct: 25, effectiveTop10Pct: 25, topHolders: [] };
  const baseSlippage = { effective10kRoundTripBps: 5000, rows: [{ tradeUsd: 10000, constantProduct: { available: true } }] };

  const nodeUnver = computeExecutionRisk({ mintInfo: baseMint, holders: baseHolders, pools: basePools, slippage: baseSlippage, jupiterMeta: { isVerified: false } });
  const node429 = computeExecutionRisk({ mintInfo: baseMint, holders: baseHolders, pools: basePools, slippage: baseSlippage, jupiterMeta: { isVerified: false, unavailable: true } });
  assert.equal(node429.score, nodeUnver.score);
  assert.ok(node429.telemetryCoverage.missing.includes("jupiter-meta"));

  const usdgMint = { ...baseMint, mint: "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH", extensionSummary: { hasActiveTransferFee: false, transferFeeBps: 0, activeExtensions: [] } };
  const nodeUsdg429 = computeExecutionRisk({ mintInfo: usdgMint, holders: baseHolders, pools: { totalLiquidityUsd: 20000000, topPools: [] }, slippage: baseSlippage, jupiterMeta: { isVerified: false, unavailable: true } });
  assert.ok(!nodeUsdg429.factors.some((f) => f.id === "unverified-token"));

  const brScore429 = br.computeUnifiedRisk({ mintInfo: baseMint, holders: baseHolders, pools: basePools, slippage: baseSlippage, jupiterMeta: { isVerified: false, unavailable: true } });
  assert.equal(brScore429.score, node429.score);
  assert.ok(brScore429.telemetryCoverage.missing.includes("jupiter-meta"));
});

test("v1.4.7 [7/20] P1-2 CLI --fail-on-limit and --no-l2-proofs flags parse cleanly & preserve default RAY shape", () => {
  const def = parseCliArgs(["RAY"]);
  assert.equal("failOnLimit" in def, false);
  assert.equal("useVerifiedL2Proofs" in def, false);

  const g = parseCliArgs(["guard", "USDG", "--fail-on-limit", "--no-l2-proofs"]);
  assert.equal(g.command, "guard");
  assert.equal(g.failOnLimit, true);
  assert.equal(g.useVerifiedL2Proofs, false);

  assert.throws(() => parseCliArgs(["USDG", "--fail-on-limit"]), CliUsageError);
});

test("v1.4.7 [8/20] P1-3 ApproveChecked threshold parity (10^15 = CRITICAL 45 DRAINER_BLOCK) across Node & Browser", async () => {
  const br = loadBrowserPureCore();
  const makeApproveChecked = (amt) => {
    const d = Buffer.alloc(10);
    d[0] = 13;
    d.writeBigUInt64LE(amt, 1);
    d[9] = 6;
    return buildWireTx({
      version: "legacy",
      numSigs: 1,
      accounts: [FEE_PAYER, VICTIM_SRC, MINT_ADDR, ATKR_DEST, TOKEN_SPL],
      instructions: [{ programIdIndex: 4, accountIndexes: [1, 2, 3, 0], data: d }]
    });
  };
  const b64High = makeApproveChecked(1_000_000_000_000_000n);
  const nHigh = await inspectRawTransactionBase64(b64High);
  const bHigh = br.analyzeRawBase64Browser(b64High);
  assert.equal(nHigh.verdict, "DRAINER_BLOCK");
  assert.equal(bHigh.verdict, "DRAINER_BLOCK");
  assert.equal(nHigh.riskScore, bHigh.score);

  const b64Low = makeApproveChecked(5000n);
  const nLow = await inspectRawTransactionBase64(b64Low);
  const bLow = br.analyzeRawBase64Browser(b64Low);
  assert.equal(nLow.verdict, "WARN");
  assert.equal(bLow.verdict, "WARN");
  assert.equal(nLow.riskScore, bLow.score);
});

test("v1.4.7 [9/20] P1-4 Partner Replay NEVER contaminates live token auditBundle on sealCurrentAuditBundle()", () => {
  const vmCtx = loadBrowserFullVm();
  const res = vm.runInContext(`(() => {
    lastTokenReport = {
      mint: "68ZWJjjnxdnLD7p9A2qrGtSjUdNQJFW29B9haqZdTXKa",
      symbol: "WHOOPZEE",
      name: "Whoopzee",
      isFixture: false,
      riskScore: 75,
      riskTier: "CRITICAL",
      guardDecision: "BLOCK",
      mintInfo: { standard: "Token-2022", accountBytes: 516, supplyRaw: "1000", decimals: 6, extensions: [], extensionSummary: { hasActiveTransferFee: true, transferFeeBps: 300, activeExtensions: ["TransferFeeConfig"] } },
      dex: { totalLiquidityUsd: 8100 },
      walletClusters: { verdict: "CABAL_ALERT", sourceMode: "verified-solscan-l2-capture", effectiveActorCount: 5, analyzedWalletCount: 9, clusters: [] }
    };
    const replayB = runPartnerReplay();
    const liveB = sealCurrentAuditBundle();
    return {
      replayHasSynthetic: JSON.stringify(replayB).includes("So1ScopePartnerFixture"),
      liveHasSynthetic: JSON.stringify(liveB).includes("So1ScopePartnerFixture"),
      liveSubject: liveB.subject.symbol
    };
  })()`, vmCtx);
  assert.equal(res.replayHasSynthetic, true);
  assert.equal(res.liveHasSynthetic, false);
  assert.equal(res.liveSubject, "WHOOPZEE");
});

test("v1.4.7 [10/20] P1-5 verifyL2ProofPackRuntime() is uncached and detects post-load in-memory mutation immediately", () => {
  const vmCtx = loadBrowserFullVm();
  assert.equal(vm.runInContext(`verifyL2ProofPackRuntime().ok`, vmCtx), true);
  const ok2 = vm.runInContext(`(() => {
    globalThis.SolScopeLiveL2Proofs.tokens["CKfatsPMUf8SkiURsDXs7eK6GWb4Jsd6UDbs7twMCWxo"].walletClusters.verdict = "INDEPENDENT_PASS";
    return verifyL2ProofPackRuntime();
  })()`, vmCtx);
  assert.equal(ok2.ok, false);
  assert.equal(ok2.reason, "sha256_mismatch");
});

test("v1.4.7 [11/20] P1-6 MCP JSON-RPC 2.0 batching (valid, empty, notification-only, >50 cap) & 128-char method truncation", async () => {
  const batchResp = await handleMcpRequest([
    { jsonrpc: "2.0", id: 1, method: "ping" },
    { jsonrpc: "2.0", id: 2, method: "tools/list" }
  ]);
  assert.ok(Array.isArray(batchResp) && batchResp.length === 2);
  assert.equal(batchResp[0].id, 1);
  assert.equal(batchResp[1].id, 2);

  const emptyResp = await handleMcpRequest([]);
  assert.equal(emptyResp.error.code, -32600);

  const notifOnly = await handleMcpRequest([{ jsonrpc: "2.0", method: "notifications/initialized" }]);
  assert.equal(notifOnly, null);

  const tooBig = await handleMcpRequest(Array.from({ length: 51 }, (_, i) => ({ jsonrpc: "2.0", id: i, method: "ping" })));
  assert.equal(tooBig.error.code, -32600);

  const unk = await handleMcpRequest({ jsonrpc: "2.0", id: 9, method: "x".repeat(500) });
  assert.equal(unk.error.code, -32601);
  assert.ok(unk.error.message.length <= 160);
});

test("v1.4.7 [12/20] P1-6 MCP stdio framing handles case/order-insensitive headers & rejects malformed/oversized Content-Length", async () => {
  const inp = new PassThrough();
  const out = new PassThrough();
  let captured = "";
  out.on("data", (c) => { captured += c.toString("utf8"); });
  const srv = startMcpStdioServer({ input: inp, output: out });

  const body = JSON.stringify({ jsonrpc: "2.0", id: 42, method: "ping" });
  inp.write(`Content-Type: application/vscode-jsonrpc; charset=utf-8\r\ncontent-length: ${Buffer.byteLength(body)}\r\n\r\n${body}`);
  inp.write(`Content-Length: 5x\r\n\r\n`);
  inp.write(`Content-Length: -1\r\n\r\n`);
  inp.write(`Content-Length: 9999999\r\n\r\n`);
  await srv.flush();

  assert.ok(captured.includes('"id":42'));
  const invalidMatches = captured.match(/-32600/g) || [];
  assert.equal(invalidMatches.length, 3);
});

test("v1.4.7 [13/20] P1-7 Transitive parent->child funding chain (Creator -> A -> B -> C) rolled into creatorLink.linkedPct", () => {
  const g = buildWalletClusterGraph({
    topHolders: [
      { owner: COSIGNER, pct: 20, ownerType: "eoa", fundedBy: FEE_PAYER, fundedByTx: "txA" },
      { owner: ATKR_DEST, pct: 20, ownerType: "eoa", fundedBy: COSIGNER, fundedByTx: "txB" },
      { owner: VICTIM_SRC, pct: 10, ownerType: "eoa", fundedBy: ATKR_DEST, fundedByTx: "txC" }
    ],
    creatorProfile: { address: FEE_PAYER, createTx: "txCreate" }
  });
  assert.equal(g.creatorLink.detected, true);
  assert.equal(g.creatorLink.linkedHolderCount, 3);
  assert.equal(g.creatorLink.linkedPct, 50);
  assert.equal(g.creatorLink.transitiveFundedHolders.length, 2);
});

test("v1.4.7 [14/20] P1-8 Direct-BYOK KOLMAS exclusion label, AbortController/byokEpoch race guard, and 401 key wipe", () => {
  const js = readFileSync("docs/live-app.js", "utf8");
  assert.ok(js.includes("creatorIgnoredPublicFunderLabel: cIgnoredFunderLabel"));
  assert.ok(js.includes("byokProbeAbort = new AbortController()"));
  assert.ok(js.includes("if (epoch !== byokEpoch) return;"));
  assert.ok(js.includes("if (metaResp && (metaResp.status === 401 || metaResp.status === 403)) byokSolscanKey = null;"));
});

test("v1.4.7 [15/20] P1-8 validateRpcEndpointUrl blocks private/loopback/octal/hex/IPv6-mapped/data: URLs & rpc-client blocks redirects + handles v1 txs", () => {
  for (const bad of [
    "data:text/plain,hello",
    "http://api.mainnet-beta.solana.com",
    "https://127.0.0.1:8899",
    "https://localhost:8899",
    "https://0x7f000001/",
    "https://0177.0.0.1/",
    "https://[::ffff:127.0.0.1]/",
    "https://169.254.169.254/latest/meta-data",
    "https://10.0.0.1/"
  ]) {
    assert.throws(() => validateRpcEndpointUrl(bad), `Must block unsafe RPC URL: ${bad}`);
  }
  assert.equal(validateRpcEndpointUrl("https://api.mainnet-beta.solana.com"), "https://api.mainnet-beta.solana.com/");
  const rc = readFileSync("src/rpc-client.js", "utf8");
  assert.ok(rc.includes('redirect: "manual"'));
  assert.ok(rc.includes("maxSupportedTransactionVersion: 1"));
});

test("v1.4.7 [16/20] W146-05 Browser UTC day rollover matches Node evaluateAgentPolicyGate & applyGateToSession", async () => {
  const br = loadBrowserPureCore();
  const data = Buffer.alloc(12);
  data.writeUInt32LE(2, 0);
  data.writeBigUInt64LE(10_000_000n, 4);
  const b64 = buildWireTx({
    version: "legacy",
    numSigs: 1,
    accounts: [FEE_PAYER, ATKR_DEST, SYS_PROG],
    instructions: [{ programIdIndex: 2, accountIndexes: [0, 1], data }]
  });
  const nRep = await inspectRawTransactionBase64(b64);
  const policy = { maxSolPerTx: 1, dailySolCap: 5, minReserveFloorSol: 0.5, blockUnknownPrograms: true, recipientAllowlist: [ATKR_DEST] };
  const staleSession = { utcDay: "2020-01-01", spentTodaySol: 4.9, walletSolBalance: 10 };

  const nGate = evaluateAgentPolicyGate(nRep, policy, staleSession);
  const nNext = applyGateToSession(staleSession, nGate);
  const bRep = br.analyzeRawBase64Browser(b64);
  const bGate = br.evaluateAgentPolicyGate(bRep, policy, staleSession);
  const bNext = br.applyGateToSession(staleSession, bGate);

  assert.equal(nGate.allowSign, true);
  assert.equal(bGate.allowSign, true);
  assert.equal(nNext.spentTodaySol, 0.01);
  assert.equal(bNext.spentTodaySol, 0.01);
  assert.equal(bNext.utcDay, nNext.utcDay);
});

test("v1.4.7 [17/20] W146-06 Browser Allow Sign KPI never renders YES* when policy is invalid or gate is null", () => {
  const js = readFileSync("docs/live-app.js", "utf8");
  assert.ok(js.includes("let lastTxPolicyInvalid = false;"));
  assert.ok(js.includes("NO (INVALID POLICY)"));
  assert.ok(js.includes("N/A (EXECUTED)"));
  assert.ok(js.includes("const signOk = Boolean(report.allowSign === true && gate && gate.allowSign === true);"));
});

test("v1.4.7 [18/20] W146-07 & W146-08 Non-canonical compact-u16 (81 00) rejected & v1 wire prefix fails closed in Node AND Browser", async () => {
  const br = loadBrowserPureCore();
  const validB64 = buildWireTx({
    version: "legacy",
    numSigs: 1,
    accounts: [FEE_PAYER, ATKR_DEST, SYS_PROG],
    instructions: [{ programIdIndex: 2, accountIndexes: [0, 1], data: Buffer.from([2, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0]) }]
  });
  const raw = Buffer.from(validB64, "base64");
  const badAlias = Buffer.concat([Buffer.from([0x81, 0x00]), raw.subarray(1)]).toString("base64");

  assert.throws(() => decodeSolanaTransactionBytes(Buffer.from(badAlias, "base64")), /Non-canonical compact-u16/i);
  await assert.rejects(() => inspectRawTransactionBase64(badAlias), /Non-canonical compact-u16/i);
  assert.throws(() => br.analyzeRawBase64Browser(badAlias), /Non-canonical compact-u16/i);

  const v1B64 = buildWireTx({
    version: "v1",
    numSigs: 1,
    accounts: [FEE_PAYER, ATKR_DEST, SYS_PROG],
    instructions: [{ programIdIndex: 2, accountIndexes: [0, 1], data: Buffer.from([2, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0]) }]
  });
  const nV1 = await inspectRawTransactionBase64(v1B64);
  assert.equal(nV1.verdict, "WARN");
  assert.equal(nV1.allowSign, false);
  assert.equal(nV1.decodedOutflow, null);
  assert.ok(nV1.findings.some((f) => (f.id || f.ruleId) === "DRN-007"));
  const bV1 = br.analyzeRawBase64Browser(v1B64);
  assert.equal(bV1.allowSign, false);
});

test("v1.4.7 [19/20] Collateral truth gate: README 1D/BERN/330, Deck Slide 3 KOLMAS parity, orphan PNG removed", () => {
  const rm = readFileSync("README.md", "utf8");
  assert.match(rm, /Tests-[67][0-9]{2}%2F[67][0-9]{2}_PASS/);
  assert.ok(rm.includes("-31.33%` 1D drawdown"));
  assert.ok(!rm.includes("-31.33%` 30D drawdown"));
  assert.ok(rm.includes("BLOCK 72–84/100") && rm.includes("269 bps"));
  assert.ok(!rm.includes("Run all 296 automated"));

  const dk = readFileSync("docs/deck.html", "utf8");
  assert.ok(dk.includes("?mint=KOLMAS"));
  assert.ok(!dk.includes("?mint=USDG · Cited AI Research Brief"));
  assert.equal(existsSync("docs/assets/preview_cabal_graph.png"), false);
});

test("v1.4.7 [20/20] Uniform v1.4.7 version freeze & zero stale v1.4.6 / 310 across collateral", () => {
  const pkg = JSON.parse(readFileSync("package.json", "utf8"));
  assert.equal(pkg.version, VERSION);
  for (const f of ["README.md", "SKILL.md", "docs/index.html", "docs/live-app.js", "docs/MAINNET_CASEBOOK.md", "docs/deck.html", "public/index.html"]) {
    const txt = readFileSync(f, "utf8");
    assert.ok(txt.includes(VERSION), `${f} must include ${VERSION}`);
    assert.ok(!txt.includes("1.4.6"), `${f} must not contain stale 1.4.6`);
    assert.ok(!txt.includes("310 / 310"), `${f} must not contain stale 310 / 310`);
  }
});
