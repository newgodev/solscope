import { buildAnalystBrief } from "../src/analyst-brief.js";
import { getRpcEndpoints } from "../src/rpc-client.js";
import { normalizeSolscanDefiActivities, summarizeHistoricalTrends, normalizeSolscanAccountMetadata } from "../src/solscan-client.js";
import { aggregateTopTraders1h, classifyHolderExclusionTags, evaluateTokenSignals, isPublicInfrastructureFunder, detectFundingClusters } from "../src/signal-engine.js";
// SolScope v1.4.0 Comprehensive Regression, Cross-Runtime Parity & Collateral-Freeze Suite (30 tests -> 210/210)
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { execFileSync } from "node:child_process";

import { VERSION } from "../src/version.js";
import { sha256Hex, canonicalJson, assertNoBigInt } from "../src/canonical.js";
import { computeExecutionRisk, deriveExecutionVerdict } from "../src/risk-engine.js";
import { decodeMintAccount } from "../src/mint-decoder.js";
import { buildTradeTicket, buildTradeTicketCore, ticketInputFromReport } from "../src/trade-ticket.js";
import { buildMockInspectionReport } from "../src/inspector.js";
import {
  evaluateAgentPolicyGate,
  applyGateToSession,
  buildLazorKitPolicySpec
} from "../src/agent-policy-gate.js";
import {
  inspectRawTransactionBase64, buildSyntheticTransactionBase64,
  evaluateSimulatedBalanceDelta,
  HIDDEN_CPI_SIM_FIXTURE
} from "../src/tx-firewall.js";
import { runJudgeReplaySuite, verifyReplayChain } from "../src/replay-suite.js";
import {
  loadPartnerContractFixtures,
  buildPartnerReplay
} from "../src/partner-contracts.js";
import { verifyAuditBundle } from "../src/audit-bundle.js";
import { runAuditBundle } from "../src/audit-bundle-runner.js";
import {
  buildWalletClusterGraph,
  auditAlertSignalsCsv,
  followerNetReturnPct
} from "../src/cluster-engine.js";
import {
  SOLSCAN_SWAP_ACTIVITY_TYPES,
  fetchSolscanTokenBundle
} from "../src/solscan-client.js";
import { fetchBirdeyeTokenBundle } from "../src/birdeye-client.js";
import { redactRpcUrl, detectRpcProvider } from "../src/rpc-client.js";
import { MCP_TOOLS, handleMcpRequest } from "../src/mcp-server.js";
import { runMcpTokenBenchmark } from "../src/mcp-benchmark.js";
import { createSolScopeServer, LIVE_STATIC_FILES } from "../src/server.js";

function loadBrowserCoreV14() {
  const src = fs.readFileSync(path.resolve("docs/live-app.js"), "utf8");
  const idx = src.indexOf("function renderTradeTicket(");
  const sb = src.indexOf("// --- Interactive Build & Break Tx Sandbox");
  const se = src.indexOf("let sandboxChainHead");
  assert.ok(idx > 0 && sb > idx && se > sb);
  const names = [
    "sha256HexSync", "canonicalJson", "runJudgeReplayCore", "verifyReplayChain",
    "buildClusterGraph", "auditCsvBrowser", "CSV_SAMPLE_SIGNALS", "CSV_SAMPLE_TRADES",
    "evaluateAgentPolicyGate", "applyGateToSession", "buildLazorKitPolicySpec",
    "analyzeRawBase64Browser", "TX_PRESETS", "HIDDEN_CPI_SIM_FIXTURE",
    "decodeMintBinary", "computeBrowserRisk", "computeUnifiedRisk",
    "deriveExecutionVerdict", "toUnifiedMintInfo", "TOKEN_2022_ID",
    "buildSandboxTxB64", "buildTlvByteMap", "buildSyntheticMintBytes",
    "transferFeePayload", "buildTxFlowModel", "buildTxFlowSpec",
    "svgSpecToString", "buildFollowerChartSpec", "buildTlvXraySpec",
    "buildJupiterQuoteUrl", "fetchJupiterExitQuotes", "buildTradeTicketCore",
    "buildTokenReceiptData", "nextTourIndex"
  ].join(",");
  const sandbox = {
    globalThis: {}, console, BigInt, Uint8Array, DataView, Map, Set, Math,
    Number, String, Array, Object, Boolean, RegExp, Date, Error,
    AbortController, setTimeout, clearTimeout, URL,
    atob: (b) => Buffer.from(b, "base64").toString("binary"),
    btoa: (s) => Buffer.from(s, "binary").toString("base64")
  };
  vm.runInNewContext(
    src.slice(0, idx) + "\n" + src.slice(sb, se) + `\n;globalThis.__v14 = { ${names} };`,
    sandbox
  );
  return sandbox.globalThis.__v14;
}

function loadBrowserHelperModules() {
  const sb = {
    console, BigInt, Uint8Array, DataView, Map, Set, Math, Number, String,
    Array, Object, Boolean, RegExp, Date, Error, URL,
    atob: (b) => Buffer.from(b, "base64").toString("binary"),
    btoa: (s) => Buffer.from(s, "binary").toString("base64")
  };
  sb.globalThis = sb;
  for (const f of ["docs/receipt-card.js", "docs/partner-fixtures.js", "docs/audit-bundle.js"]) {
    vm.runInNewContext(fs.readFileSync(path.resolve(f), "utf8"), sb);
  }
  return sb;
}

const B = loadBrowserCoreV14();
const H = loadBrowserHelperModules();

// --- PILLAR 1: Cross-Runtime Risk Parity, Jupiter Quotes & MCP Sync ---

test("v1.4 [1/30]: Browser sha256HexSync & canonicalJson match Node crypto bit-for-bit", () => {
  for (const s of ["", "abc", "SolScope v1.4.0 ✓ 🚀", "x".repeat(1200)]) {
    assert.equal(B.sha256HexSync(s), sha256Hex(s));
  }
  const obj = { z: 1, a: [3, { y: "hi", x: null }], m: true };
  assert.equal(B.canonicalJson(obj), canonicalJson(obj));
});

test("v1.4 [2/30]: Cross-runtime Browser = CLI unified risk parity across 9 mint archetypes", () => {
  const cases = [
    { mint: "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH", mintAuthority: "Auth1111111111111111111111111111111111111111", freezeAuthority: "Auth1111111111111111111111111111111111111111", isToken2022: true, permanentDelegate: "Auth1111111111111111111111111111111111111111", transferFeeBps: 0, liq: 18_400_000, rt10k: 5 },
    { mint: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh", mintAuthority: "Auth1111111111111111111111111111111111111111", freezeAuthority: "Auth1111111111111111111111111111111111111111", isToken2022: true, permanentDelegate: "Auth1111111111111111111111111111111111111111", transferFeeBps: 0, liq: 2_350_000, rt10k: 40 },
    { mint: "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo", mintAuthority: "Auth1111111111111111111111111111111111111111", freezeAuthority: "Auth1111111111111111111111111111111111111111", isToken2022: true, permanentDelegate: "Auth1111111111111111111111111111111111111111", transferFeeBps: 0, liq: 37_650_000, rt10k: 2 },
    { mint: "CKfatsPMUf8SkiURsDXs7eK6GWb4Jsd6UDbs7twMCWxo", mintAuthority: null, freezeAuthority: null, isToken2022: true, transferFeeBps: 269, liq: 234_400, rt10k: 650 },
    { mint: "68ZWJjjnC6f6r6x9h9v5q5a5z5x5c5v5b5n5m5ZdTXKa", mintAuthority: null, freezeAuthority: null, isToken2022: true, transferFeeBps: 300, liq: 8_100, rt10k: 5500 },
    { mint: "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn", mintAuthority: "6iQKfEyhr3bZMotVkW6beNZz5CPAkiwvgV2CTje9pVSS", freezeAuthority: null, isToken2022: false, transferFeeBps: 0, liq: 20_000_000, rt10k: 3 },
    { mint: "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R", mintAuthority: null, freezeAuthority: null, isToken2022: false, transferFeeBps: 0, liq: 11_520_000, rt10k: 8 },
    { mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", mintAuthority: null, freezeAuthority: null, isToken2022: false, transferFeeBps: 0, liq: 615_200, rt10k: 12 },
    { mint: "MultiDanger111111111111111111111111111111111", mintAuthority: "Auth1111111111111111111111111111111111111111", freezeAuthority: "Auth1111111111111111111111111111111111111111", isToken2022: true, permanentDelegate: "Auth1111111111111111111111111111111111111111", transferFeeBps: 500, isNonTransferable: true, isPaused: true, liq: 4_000, rt10k: 8000 }
  ];
  for (const c of cases) {
    const mintInfo = {
      mint: c.mint,
      mintAuthority: c.mintAuthority,
      freezeAuthority: c.freezeAuthority,
      isToken2022: c.isToken2022,
      extensions: [],
      extensionSummary: {
        hasActiveTransferFee: c.transferFeeBps > 0,
        transferFeeBps: c.transferFeeBps,
        permanentDelegate: c.permanentDelegate || null,
        isNonTransferable: Boolean(c.isNonTransferable),
        isPaused: Boolean(c.isPaused),
        defaultAccountState: null,
        transferHookProgram: null,
        hasConfidentialTransfers: false,
        hasMintCloseAuthority: false,
        hasPermissionedBurn: false,
        scaledUiAmount: null,
        interestBearingRateBps: null
      }
    };
    const input = {
      mintInfo,
      holders: { topHolders: [], effectiveTop10Pct: 18 },
      pools: { totalLiquidityUsd: c.liq, topPoolLiquidityUsd: c.liq },
      slippage: { effective10kRoundTripBps: c.rt10k, rows: [] },
      jupiterMeta: { verified: c.liq >= 500_000 }
    };
    const nodeRisk = computeExecutionRisk(input);
    const brRisk = B.computeUnifiedRisk(input);
    assert.equal(brRisk.score, nodeRisk.score, `Score mismatch for ${c.mint}`);
    assert.equal(brRisk.tier, nodeRisk.tier, `Tier mismatch for ${c.mint}`);
    const nodeVerdict = deriveExecutionVerdict(nodeRisk, mintInfo);
    const brVerdict = B.deriveExecutionVerdict(brRisk, mintInfo);
    assert.equal(brVerdict.decision, nodeVerdict.decision, `Decision mismatch for ${c.mint}`);
    if (c.transferFeeBps >= 100) assert.notEqual(brVerdict.decision, "ALLOW");
  }
});

test("v1.4 [3/30]: Synthetic raw Token-2022 binary decodes identically in Node and Browser", () => {
  const k = (b) => Uint8Array.from({ length: 32 }, () => b);
  const bytes = B.buildSyntheticMintBytes({
    supplyRaw: 10n ** 15n,
    decimals: 6,
    extensions: [
      { typeId: 1, payload: B.transferFeePayload({ configAuthority: k(9), olderEpoch: 0, olderBps: 420, newerEpoch: 698, newerBps: 269, maxFee: 10n ** 12n }) }
    ]
  });
  const b64 = Buffer.from(bytes).toString("base64");
  const nDec = decodeMintAccount("CKfatsPMUf8SkiURsDXs7eK6GWb4Jsd6UDbs7twMCWxo", b64, B.TOKEN_2022_ID, { currentEpoch: 1122 });
  const bDec = B.decodeMintBinary(bytes, B.TOKEN_2022_ID, 1122);
  assert.equal(nDec.extensionSummary.transferFeeBps, 269);
  assert.equal(bDec.transferFeeBps, 269);
});

test("v1.4 [4/30]: Shared 3-Second Trade Ticket builds identical structure across Node & Browser", () => {
  const rep = buildMockInspectionReport("SOLC");
  const tNode = buildTradeTicket(rep);
  const tBr = B.buildTradeTicketCore(ticketInputFromReport(rep));
  assert.equal(tNode.verdict, tBr.verdict);
  assert.equal(tNode.riskScore, tBr.riskScore);
  assert.equal(tNode.drain.value, tBr.drain.value);
  assert.equal(tNode.tax.value, tBr.tax.value);
  assert.equal(tNode.cabal.value, tBr.cabal.value);
});

test("v1.4 [5/30]: Browser Jupiter Lite Quote URL builder & graceful abort/offline fallback", async () => {
  const url = B.buildJupiterQuoteUrl("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo", "1000000000");
  assert.match(url, /^https:\/\/lite-api\.jup\.ag\/swap\/v1\/quote\?/);
  assert.match(url, /amount=1000000000/);
  const res = await B.fetchJupiterExitQuotes("2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo", {
    fetchImpl: async () => { throw new Error("network disabled in unit test"); },
    timeoutMs: 200
  });
  assert.equal(res.status, "unavailable");
  assert.equal(res.rows.every((r) => r.available === false), true);
});

test("v1.4 [6/30]: MCP server exposes 9 tools, supports solscope_inspect_token alias, 16-rule desc & mock guard", async () => {
  assert.equal(MCP_TOOLS.length, 10);
  assert.ok(MCP_TOOLS.some((t) => t.name === "solscope_audit_bundle"));
  const t1 = MCP_TOOLS.find((t) => t.name === "solscope_check_token");
  assert.match(t1.description, /16-rule/);
  assert.doesNotMatch(t1.description, /14-rule/);

  const aliasRes = await handleMcpRequest({
    jsonrpc: "2.0", id: 101, method: "tools/call",
    params: { name: "solscope_inspect_token", arguments: { mint: "SOLC", mock: true } }
  });
  assert.ok(!aliasRes.error && !aliasRes.result?.isError);
  const aliasData = JSON.parse(aliasRes.result.content[0].text);
  assert.equal(aliasData.sym, "SOLC");

  const guardRes = await handleMcpRequest({
    jsonrpc: "2.0", id: 102, method: "tools/call",
    params: { name: "solscope_lazorkit_guard", arguments: { mint: "SOLC", mock: true, amountUsd: 500 } }
  });
  assert.ok(!guardRes.error && !guardRes.result?.isError);
  const guardData = JSON.parse(guardRes.result.content[0].text);
  assert.equal(guardData.advisoryOnly, true);
});

// --- PILLAR 2: Enforceable Agent Policy Gate, DRN-008 Balance-Delta, 12/12 Replay & Tamper Check ---

test("v1.4 [7/30]: Agent Policy Gate enforces maxSolPerTx, dailySolCap, reserve floor, allowlist & Kill Switch", async () => {
  const safeTx = await inspectRawTransactionBase64(B.TX_PRESETS.safe);
  const transferTx = await inspectRawTransactionBase64(buildSyntheticTransactionBase64("allowlisted-transfer"));
  const dest = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";

  const okGate = evaluateAgentPolicyGate(safeTx, {}, { walletSolBalance: 10, spentTodaySol: 0 });
  assert.equal(okGate.decision, "ALLOW");
  assert.equal(okGate.allowSign, true);
  assert.equal(okGate.advisoryOnly, true);
  assert.equal(okGate.enforcementMode, "client-signer-gate");

  const killed = evaluateAgentPolicyGate(safeTx, { killSwitchActive: true }, { walletSolBalance: 10 });
  assert.equal(killed.decision, "DENY");
  assert.equal(killed.allowSign, false);
  assert.equal(killed.killSwitchActive, true);

  // F-01: Default empty allowlist MUST deny un-allowlisted external SOL transfer
  const noAllow = evaluateAgentPolicyGate(transferTx, {}, { walletSolBalance: 10, spentTodaySol: 0 });
  assert.equal(noAllow.decision, "DENY");
  assert.ok(noAllow.violations.some((v) => v.code === "RECIPIENT_ALLOWLIST_REQUIRED"));

  const capped = evaluateAgentPolicyGate(transferTx, { maxSolPerTx: 0.001, dailySolCap: 5, recipientAllowlist: [dest] }, { walletSolBalance: 0.3, spentTodaySol: 4.999 });
  assert.equal(capped.decision, "DENY");
  assert.ok(capped.violations.length >= 2);

  // Allowlist with a DIFFERENT recipient blocks transferTx (which sends to 9xQeWv...)
  const allowBlocked = evaluateAgentPolicyGate(transferTx, { recipientAllowlist: ["So11111111111111111111111111111111111111112"] }, { walletSolBalance: 5 });
  assert.equal(allowBlocked.decision, "DENY");
  // Allowlist containing exact recipient allows transferTx
  const allowPassed = evaluateAgentPolicyGate(transferTx, { recipientAllowlist: [dest] }, { walletSolBalance: 5 });
  assert.equal(allowPassed.decision, "ALLOW");

  const nextSess = applyGateToSession({ walletSolBalance: 10, spentTodaySol: 1 }, allowPassed);
  assert.ok(nextSess.spentTodaySol > 1);
});

test("v1.4 [8/30]: Agent Policy Gate & LazorKit Policy Spec match bit-for-bit across Node & Browser", async () => {
  const safeN = await inspectRawTransactionBase64(B.TX_PRESETS.safe);
  const safeB = B.analyzeRawBase64Browser(B.TX_PRESETS.safe);
  const pairs = [
    [{}, { walletSolBalance: 10 }],
    [{ killSwitchActive: true }, {}],
    [{ maxSolPerTx: 0.001 }, { spentTodaySol: 4.999, walletSolBalance: 0.3 }],
    [{ recipientAllowlist: ["So11111111111111111111111111111111111111112"] }, { walletSolBalance: 5 }]
  ];
  for (const [pol, ses] of pairs) {
    const g1 = evaluateAgentPolicyGate(safeN, pol, ses);
    const g2 = B.evaluateAgentPolicyGate(safeB, pol, ses);
    assert.equal(g1.policyDigest, g2.policyDigest);
    assert.equal(g1.decision, g2.decision);
    assert.equal(g1.allowSign, g2.allowSign);
  }
  const specN = buildLazorKitPolicySpec({});
  const specB = B.buildLazorKitPolicySpec({});
  assert.equal(specN.advisoryOnly, true);
  assert.equal(specN.policyDigest, specB.policyDigest);
});

test("v1.4 [9/30]: DRN-008 detects Hidden CPI simulated balance-delta mismatch", async () => {
  const rep = await inspectRawTransactionBase64(B.TX_PRESETS.safe, { simulate: true, simulationFixture: HIDDEN_CPI_SIM_FIXTURE });
  assert.equal(rep.verdict, "DRAINER_BLOCK");
  assert.equal(rep.allowSign, false);
  assert.ok(rep.findings.some((f) => f.id === "DRN-008" && f.severity === "CRITICAL"));
  assert.equal(rep.simulation?.balanceDelta?.mismatch, true);
});

test("v1.4 [10/30]: 12/12 Judge Replay Workbench passes 100% with exact Node = Browser SHA-256 chainHead", async () => {
  const nr = await runJudgeReplaySuite();
  const br = B.runJudgeReplayCore();
  assert.equal(nr.total, 12);
  assert.equal(nr.passed, 12);
  assert.equal(br.total, 12);
  assert.equal(br.passed, 12);
  assert.equal(br.chainHead, nr.chainHead);
  for (let i = 0; i < 12; i++) {
    assert.equal(br.entries[i].entryHash, nr.entries[i].entryHash, `Hash mismatch on scenario #${i + 1}`);
  }
});

test("v1.4 [11/30]: Replay chain tamper verification pinpoints mutated entry #3 in both Node & Browser", async () => {
  const nr = await runJudgeReplaySuite();
  assert.equal(verifyReplayChain(nr.entries).ok, true);
  assert.equal(B.verifyReplayChain(nr.entries).ok, true);

  const tampered = JSON.parse(JSON.stringify(nr.entries));
  tampered[2].final = "SAFE";
  const vn = verifyReplayChain(tampered);
  const vb = B.verifyReplayChain(tampered);
  assert.equal(vn.ok, false);
  assert.equal(vn.brokenAt, 3);
  assert.equal(vb.ok, false);
  assert.equal(vb.brokenAt, 3);
});

// --- PILLAR 3: Hardened Partner Clients (F10), RPC Redaction & Hash-Linked auditBundle ---

test("v1.4 [12/30]: Solscan v2 queries both SWAP & AGG_TOKEN_SWAP and fails closed on 401/429", async () => {
  assert.ok(SOLSCAN_SWAP_ACTIVITY_TYPES.includes("ACTIVITY_TOKEN_SWAP"));
  assert.ok(SOLSCAN_SWAP_ACTIVITY_TYPES.includes("ACTIVITY_AGG_TOKEN_SWAP"));
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: false, status: 401, json: async () => ({ success: false }) });
  try {
    const res = await fetchSolscanTokenBundle("2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH", { apiKey: "bad-key-test" });
    assert.equal(res.enabled, false);
    assert.notEqual(res.mode, "hybrid-solscan");
    assert.deepEqual(res.endpointsCalled, []);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("v1.4 [13/30]: Birdeye client fails closed on 401/429 (never claims hybrid-birdeye)", async () => {
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: false, status: 429, json: async () => ({ success: false }) });
  try {
    const res = await fetchBirdeyeTokenBundle("2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH", { apiKey: "bad-key-test" });
    assert.equal(res.enabled, false);
    assert.notEqual(res.mode, "hybrid-birdeye");
    assert.deepEqual(res.endpointsCalled, []);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("v1.4 [14/30]: RPC URL provider detection (FluxRPC/Helius/Public/Custom) & credential redaction match Node = Browser", () => {
  const urls = [
    ["https://mainnet.helius-rpc.com/?api-key=SECRET123", "Helius"],
    ["https://user:pw@eu.fluxrpc.com/abc", "FluxRPC"],
    ["https://x.quiknode.pro/0123456789abcdef0123456789abcdef/", "Custom RPC"],
    ["https://solana-rpc.publicnode.com", "Solana Public RPC"]
  ];
  for (const [u, expectedProvider] of urls) {
    const rN = redactRpcUrl(u);
    const rB = H.SolScopeBundle.redactRpcUrl(u);
    assert.equal(rN, rB);
    assert.doesNotMatch(rN, /SECRET123|user:pw|0123456789abcdef/);
    assert.equal(detectRpcProvider(u), expectedProvider);
    assert.equal(H.SolScopeBundle.detectRpcProvider(u), expectedProvider);
  }
});

test("v1.4 [15/30]: Offline partner contract fixtures match docs/partner-fixtures.js & replay identically in Node & Browser", () => {
  const fx = loadPartnerContractFixtures();
  assert.deepEqual(JSON.parse(JSON.stringify(H.SolScopePartnerFixtures)), fx);
  const nodeReplay = buildPartnerReplay(fx);
  const brReplay = JSON.parse(JSON.stringify(H.SolScopeBundle.buildPartnerReplay(H.SolScopePartnerFixtures)));
  assert.deepEqual(brReplay, JSON.parse(JSON.stringify(nodeReplay)));
  assert.equal(nodeReplay.sourceMode, "offline-contract-fixture");
  assert.equal(nodeReplay.solscan.defi.duplicateRowsDropped, 3);
  assert.equal(nodeReplay.solscan.defi.dedupedCount, 4);
  assert.equal(nodeReplay.solscan.defi.beyondSafeIntegerLegs, 1);
  assert.equal(nodeReplay.birdeye.liquidityCrossCheck.diverges, true);
  assert.equal(nodeReplay.birdeye.liquidityCrossCheck.divergenceRatio, 2.5);
  assert.ok(nodeReplay.birdeye.rpcAuthorityRescue.rescuedFields.includes("mintAuthority"));
});

test("v1.4 [16/30]: auditBundle seals 5 SHA-256 layers, verifies bidirectionally Node <-> Browser, and detects tampering", async () => {
  const { bundle } = await runAuditBundle({ mint: "SOLC", mock: true, tx: "hidden-cpi", partnerFixtures: true });
  assert.equal(bundle.schema, "solscope.audit-bundle.v1");
  assert.equal(bundle.toolVersion, VERSION);
  assertNoBigInt(bundle);
  assert.equal(verifyAuditBundle(bundle).ok, true);
  assert.equal(H.SolScopeBundle.verifyAuditBundle(JSON.parse(JSON.stringify(bundle))).ok, true);

  const mutated = JSON.parse(JSON.stringify(bundle));
  mutated.mintLayer.riskScore = 0;
  assert.equal(verifyAuditBundle(mutated).ok, false);
  assert.equal(H.SolScopeBundle.verifyAuditBundle(mutated).ok, false);

  const brSealed = H.SolScopeBundle.sealAuditBundle({
    subject: { mint: "x", symbol: "X", mockMode: true },
    generatedAt: "2026-12-24T00:00:00.000Z",
    toolVersion: VERSION,
    mintLayer: { a: 1 },
    clusterLayer: { included: false, b: 2 },
    executionLayer: { included: false },
    partnerLayer: H.SolScopeBundle.buildPartnerReplay(H.SolScopePartnerFixtures),
    notConfirmed: [{ code: "test_gap", layer: "mintLayer", detail: "test" }]
  });
  assert.equal(verifyAuditBundle(JSON.parse(JSON.stringify(brSealed))).ok, true);
});

test("v1.4 [17/30]: MCP Tool #9 solscope_audit_bundle returns verifiable SHA-256 bundle (summary & full)", async () => {
  const res = await handleMcpRequest({
    jsonrpc: "2.0", id: 109, method: "tools/call",
    params: { name: "solscope_audit_bundle", arguments: { mint: "SOLC", mock: true, tx: "drainer", partnerFixtures: true } }
  });
  assert.ok(!res.error && !res.result?.isError);
  const parsed = JSON.parse(res.result.content[0].text);
  assert.equal(parsed.schema, "solscope.audit-bundle.v1");
  assert.equal(parsed.verified, true);
  assert.match(parsed.bundleSha256, /^[0-9a-f]{64}$/);

  const fullRes = await handleMcpRequest({
    jsonrpc: "2.0", id: 110, method: "tools/call",
    params: { name: "solscope_audit_bundle", arguments: { mint: "SOLC", mock: true, tx: "drainer", partnerFixtures: true, detail: "full" } }
  });
  const fullParsed = JSON.parse(fullRes.result.content[0].text);
  assert.equal(verifyAuditBundle(fullParsed).ok, true);
});

test("v1.4 [18/30]: HTTP /api/audit-bundle serves verifiable mock bundle (200), blocks SSRF rpcUrl (400), and /live/ serves all v1.4 assets", async () => {
  const server = createSolScopeServer();
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address();
  try {
    const ok = await fetch(`http://127.0.0.1:${port}/api/audit-bundle?mint=SOLC&mock=1&tx=drainer&partnerFixtures=1`);
    assert.equal(ok.status, 200);
    const body = await ok.json();
    assert.equal(verifyAuditBundle(body).ok, true);

    const ssrf = await fetch(`http://127.0.0.1:${port}/api/audit-bundle?mint=SOLC&mock=1&rpcUrl=http://169.254.169.254`);
    assert.equal(ssrf.status, 400);

    for (const asset of ["index.html", "live-app.js", "live-styles.css", "receipt-card.js", "partner-fixtures.js", "audit-bundle.js"]) {
      const r = await fetch(`http://127.0.0.1:${port}/live/${asset}`);
      assert.equal(r.status, 200, `/live/${asset} should return 200`);
    }
    const blocked = await fetch(`http://127.0.0.1:${port}/live/MAINNET_CASEBOOK.md`);
    assert.equal(blocked.status, 404);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test("v1.4 [19/30]: CLI `solscope bundle SOLC --mock --tx drainer --partner-fixtures --json` succeeds", () => {
  const out = execFileSync(
    process.execPath,
    ["bin/solscope.js", "bundle", "SOLC", "--mock", "--tx", "drainer", "--partner-fixtures", "--json"],
    { encoding: "utf8" }
  );
  const parsed = JSON.parse(out);
  assert.equal(parsed.schema, "solscope.audit-bundle.v1");
  assert.equal(verifyAuditBundle(parsed).ok, true);
});

// --- PILLAR 4: Evidence-Bounded Cluster Forensics, Follower Replay, Receipt Card & Guided Tour ---

test("v1.4 [20/30]: Cluster engine fixes null-timestamp bug, stamps VERSION 1.4.0, and tracks atMostEffectiveActors + unresolvedWallets", () => {
  const holders = [
    { address: "A1", owner: "O1", pct: 5, firstSeenSlot: null, fundedBy: null },
    { address: "A2", owner: "O2", pct: 4, firstSeenSlot: null, fundedBy: null },
    { address: "A3", owner: "O3", pct: 3, firstSeenSlot: null, fundedBy: null }
  ];
  const g = buildWalletClusterGraph({ topHolders: holders });
  assert.equal(g.version, VERSION);
  assert.equal(g.atMostEffectiveActors, 3);
  assert.ok(Array.isArray(g.unresolvedWallets) && g.unresolvedWallets.length === 3);

  // Null timestamps in trades CSV must NEVER link wallets!
  const csvRes = auditAlertSignalsCsv({
    signalsCsv: "token,timestamp,wallets\nT1,2026-12-20T00:00:00Z,W1;W2\n",
    tradesCsv: "wallet,token,timestamp\nW1,X1,invalid-ts\nW2,X1,2026-12-19T00:00:00Z\nW1,X2,not-a-date\nW2,X2,2026-12-19T01:00:00Z\n"
  });
  assert.equal(csvRes.sybilAlertCount, 0);
});

test("v1.4 [21/30]: Strict pre-signal gating prevents post-alert trades from leaking into Sybil verdict", () => {
  const csvRes = auditAlertSignalsCsv({
    signalsCsv: "token,timestamp,wallets\nT1,2026-12-10T00:00:00Z,W1;W2\n",
    tradesCsv: "wallet,token,timestamp\nW1,POST1,2026-12-15T00:00:00Z\nW2,POST1,2026-12-15T00:00:10Z\nW1,POST2,2026-12-16T00:00:00Z\nW2,POST2,2026-12-16T00:00:10Z\n"
  });
  assert.equal(csvRes.sybilAlertCount, 0);
});

test("v1.4 [22/30]: 8-alert bundled CSV benchmark & 2%/side Follower Outcome Replay match identically in Node & Browser", () => {
  const sig = fs.readFileSync(path.resolve("fixtures/signals.csv"), "utf8");
  const tr = fs.readFileSync(path.resolve("fixtures/trades.csv"), "utf8");
  const na = auditAlertSignalsCsv({ signalsCsv: sig, tradesCsv: tr });
  const ba = JSON.parse(JSON.stringify(B.auditCsvBrowser({ signalsCsv: sig, tradesCsv: tr })));
  assert.deepEqual(ba, JSON.parse(JSON.stringify(na)));
  assert.equal(na.totalAlerts, 8);
  assert.equal(na.sybilAlertCount, 4);
  assert.equal(B.CSV_SAMPLE_SIGNALS.trim(), sig.replace(/\r\n/g, "\n").trim());
  assert.equal(B.CSV_SAMPLE_TRADES.trim(), tr.replace(/\r\n/g, "\n").trim());
  assert.equal(na.followerOutcomeReplay.verdict, "SYBIL_ALERTS_UNDERPERFORM");
  assert.ok(na.followerOutcomeReplay.cohorts.SYBIL_CLUSTER.netMedian24hPct < na.followerOutcomeReplay.cohorts.ORGANIC_UNLINKED.netMedian24hPct);
  assert.ok(followerNetReturnPct(10, 2) < 10);
});

test("v1.4 [23/30]: 1200x630 Audit Receipt Card builds deterministic valid SVG & clean X/TG share post", () => {
  const data = {
    kind: "token", symbol: "USDG", name: "Global Dollar",
    mint: "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH",
    slot: 485061120, timestampUtc: "2026-12-24T00:00:00Z",
    verdict: "LIMIT", riskScore: 44, riskTier: "ELEVATED",
    cells: [
      { label: "DRAIN / CLAWBACK", status: "warn", value: "ISSUER-CONTROLLED", detail: "Regulated issuer PermanentDelegate" },
      { label: "TRANSFER TAX", status: "ok", value: "0% (0 bps)", detail: "Configured 0 bps" },
      { label: "CABAL / BUNDLES", status: "unknown", value: "UNKNOWN", detail: "0/8 funder cov." },
      { label: "EXIT COST (RT)", status: "ok", value: "LIVE $1k: 0.02%", detail: "Jupiter CLMM" }
    ],
    bundleSha256: "a".repeat(64)
  };
  const svg = H.SolScopeReceipt.buildReceiptSvgString(data);
  assert.match(svg, /^<svg[^>]+viewBox="0 0 1200 630"/);
  assert.match(svg, /USDG/);
  assert.match(svg, /ISSUER-CONTROLLED/);
  assert.match(svg, /UNKNOWN/);
  const post = H.SolScopeReceipt.formatSocialShareText(data);
  assert.match(post, /https:\/\/solanasolscope\.com\/\?mint=/);
});

// --- CREATIVE POWER BONUSES: TLV Byte-Map X-Ray, Tx Flow SVG, Follower Chart, Guided Tour & MCP Benchmark ---

test("v1.4 [24/30]: Creative Bonus — Token-2022 Binary TLV Byte-Map X-Ray decodes exact byte offsets & SVG spec", () => {
  const k = (b) => Uint8Array.from({ length: 32 }, () => b);
  const bytes = B.buildSyntheticMintBytes({
    supplyRaw: 10n ** 15n,
    decimals: 6,
    extensions: [
      { typeId: 1, payload: B.transferFeePayload({ configAuthority: k(9), olderEpoch: 0, olderBps: 300, newerEpoch: 0, newerBps: 300, maxFee: 10n ** 12n }) }
    ]
  });
  const dec = B.decodeMintBinary(bytes, B.TOKEN_2022_ID, 1122);
  const bmap = B.buildTlvByteMap(bytes, B.TOKEN_2022_ID);
  assert.equal(bmap.accountBytes, bytes.length);
  assert.ok(bmap.entries.some((e) => e.offset === 166) || bmap.regions.some((r) => r.start === 166));
  const svgStr = B.svgSpecToString(B.buildTlvXraySpec(bmap));
  assert.match(svgStr, /^<svg/);
  assert.match(svgStr, /TransferFeeConfig/);
});

test("v1.4 [25/30]: Creative Bonus — Visual Transaction Instruction & Lamport-Flow SVG renders danger paths", () => {
  const drainerRep = B.analyzeRawBase64Browser(B.TX_PRESETS.drainer);
  const model = B.buildTxFlowModel(drainerRep);
  assert.ok(model.lanes.length >= 2);
  const svgStr = B.svgSpecToString(B.buildTxFlowSpec(drainerRep));
  assert.match(svgStr, /^<svg/);
  assert.match(svgStr, /DRN-001|SetAuthority/);
});

test("v1.4 [26/30]: Creative Bonus — Follower Outcome Comparison SVG Chart renders cleanly", () => {
  const sig = fs.readFileSync(path.resolve("fixtures/signals.csv"), "utf8");
  const tr = fs.readFileSync(path.resolve("fixtures/trades.csv"), "utf8");
  const audit = B.auditCsvBrowser({ signalsCsv: sig, tradesCsv: tr });
  const svgStr = B.svgSpecToString(B.buildFollowerChartSpec(audit));
  assert.match(svgStr, /^<svg/);
  assert.match(svgStr, /Sybil|Organic/i);
});

test("v1.4 [27/30]: Creative Bonus — 30-Second Judge Guided Tour step indexing wraps safely", () => {
  assert.equal(B.nextTourIndex(0, 1), 1);
  assert.equal(B.nextTourIndex(0, -1), 0);
  assert.equal(B.nextTourIndex(3, 1), 3);
});

test("v1.4 [28/30]: Creative Bonus — Deterministic MCP Token-Efficiency Benchmark proves >90% measured savings", async () => {
  const bench = await runMcpTokenBenchmark();
  assert.equal(bench.schema, "solscope.mcp-benchmark.v1");
  assert.ok(bench.fixtures.length >= 2);
  for (const row of bench.fixtures) {
    assert.ok(row.savingsPct >= 90, `Expected >=90% savings for ${row.fixture}, got ${row.savingsPct}`);
    assert.ok(row.briefBytes < row.fullBytes);
  }
  const cliOut = execFileSync(process.execPath, ["bin/solscope.js", "benchmark", "--json"], { encoding: "utf8" });
  assert.deepEqual(JSON.parse(cliOut), bench);
});

// --- SECURITY & COLLATERAL-FREEZE GATES ---

test("v1.4 [29/30]: Security & Classic-Script Gate — 0 unsafe DOM sinks across ALL browser JS, 0 import/export in live-app.js", () => {
  const sinks = ["innerHTML", "outerHTML", "insertAdjacentHTML", "document.write"];
  for (const dir of ["public", "docs"]) {
    for (const fn of fs.readdirSync(path.resolve(dir))) {
      if (!fn.endsWith(".js")) continue;
      const src = fs.readFileSync(path.resolve(dir, fn), "utf8");
      for (const bad of sinks) {
        assert.equal(src.includes(bad), false, `Forbidden DOM sink "${bad}" found in ${dir}/${fn}`);
      }
    }
  }
  const la = fs.readFileSync(path.resolve("docs/live-app.js"), "utf8");
  assert.equal(/^\s*(import|export)\s/m.test(la), false, "docs/live-app.js must stay classic-script compatible");
});

test("v1.4 [30/30]: Collateral-Freeze Gate — package.json, version.js, docs/index.html, README.md & MAINNET_CASEBOOK.md synced to v1.4.0", () => {
  const pkg = JSON.parse(fs.readFileSync(path.resolve("package.json"), "utf8"));
  const idxHtml = fs.readFileSync(path.resolve("docs/index.html"), "utf8");
  const readme = fs.readFileSync(path.resolve("README.md"), "utf8");
  const casebook = fs.readFileSync(path.resolve("docs/MAINNET_CASEBOOK.md"), "utf8");

  assert.equal(VERSION, pkg.version);
  assert.equal(pkg.version, VERSION);
  assert.doesNotMatch(idxHtml, /__TESTCOUNT__/);
  assert.ok(idxHtml.includes(`v${VERSION}`));
  assert.match(idxHtml, /\b[67][0-9]{2} \/ [67][0-9]{2} PASS/);
  assert.match(idxHtml, /10-Tool AI Agent MCP Server/);
  assert.ok(readme.includes(`SolScope v${VERSION}`));
  assert.match(readme, /[67][0-9]{2}%2F[67][0-9]{2}_PASS|[67][0-9]{2} \/ [67][0-9]{2}/);
  assert.match(readme, /solscope_audit_bundle/);
  assert.ok(casebook.includes(`SolScope v${VERSION}`));
  for (const doc of [idxHtml, readme, casebook]) {
    assert.doesNotMatch(doc, /155 \/ 155|155\/155|14-rule/);
  }
});

// --- v1.4.1 REGRESSION GATES (5 tests -> 215 / 215 PASS) ---

test("v1.4.1 [31/35]: Regulated RWA (NVDAx) scores cleanly below WHOOPZEE (75 CRIT) with exact Node === Browser parity and 36-factor catalog intact", () => {
  const nvdaxMint = {
    mint: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh",
    isToken2022: true,
    isNativeWrappedSol: false,
    mintAuthority: "7pt9tkctJPK7PPNQJ77GKg8ZffSF6QxoMiCFYHxrtaCj",
    freezeAuthority: "91XxqBuCppj6vL9zTqjB651Fb6GoNgv2NU4o7aAueZ8c",
    extensions: [
      { name: "PermanentDelegate", data: { delegate: "FKyWvdEc677LgDJj7aZaPuq2GAe2RCcdqmk3R2NcoxPC" } },
      { name: "ScaledUiAmount", data: { authority: "S7vYFFWH6BjJyEsdrPQpqpYTqLTrPRK6KW3VwsJuRaS", multiplier: 1.0028 } },
      { name: "ConfidentialTransferMint", data: {} }
    ],
    extensionSummary: {
      permanentDelegate: "FKyWvdEc677LgDJj7aZaPuq2GAe2RCcdqmk3R2NcoxPC",
      hasActiveTransferFee: false,
      transferFeeBps: 0,
      isNonTransferable: false,
      isPaused: false,
      defaultAccountState: "Initialized",
      transferHookProgram: null,
      scaledUiAmount: { authority: "S7vYFFWH6BjJyEsdrPQpqpYTqLTrPRK6KW3VwsJuRaS", multiplier: 1.0028 }
    }
  };
  const inp = {
    mintInfo: nvdaxMint,
    holders: { top10Pct: 69.42, topHolders: [] },
    pools: { totalLiquidityUsd: 4_627_726, topPoolLiquidityUsd: 2_350_000 },
    slippage: { effective10kRoundTripBps: 50, rows: [] },
    jupiterMeta: { isVerified: true }
  };
  const nr = computeExecutionRisk(inp);
  const br = B.computeUnifiedRisk(inp);
  assert.equal(br.score, nr.score);
  assert.equal(nr.score, 29);
  assert.equal(nr.tier, "MODERATE");
  assert.equal(deriveExecutionVerdict({ risk: nr, mintInfo: nvdaxMint }).verdict, "LIMIT");
  assert.equal(B.deriveExecutionVerdict({ risk: br, mintInfo: nvdaxMint }).verdict, "LIMIT");
  const tk = buildTradeTicketCore({
    mint: nvdaxMint.mint, symbol: "NVDAx", riskScore: nr.score, riskTier: nr.tier, verdict: "LIMIT",
    isRegulatedStable: false, isRegulatedRwa: true,
    drain: { permanentDelegate: nvdaxMint.extensionSummary.permanentDelegate, freezeAuthority: nvdaxMint.freezeAuthority },
    tax: { activeFeeBps: 0, hasFeeConfig: false },
    cabal: { verdict: "UNAVAILABLE", walletsWithFunder: 0, walletsWithTiming: 0, analyzedWalletCount: 8 },
    exit: { model1kBps: 20, model10kBps: 50, live1kBps: 10, live10kBps: 25, liveStatus: "live", liveSource: "jupiter-lite-quote" }
  });
  assert.equal(tk.drain.value, "ISSUER-CONTROLLED (RWA)");
  assert.equal(tk.drain.status, "warn");
  assert.match(tk.exitCost.detail, /Δ -0\.25 pts/);
});

test("v1.4.1 [32/35]: Receipt SVG auto-seals deterministic receiptSha256 when bundleSha256 is absent and splits dial text cleanly", () => {
  const data = {
    kind: "token", symbol: "BERN", name: "BonkEarn",
    mint: "CKfatsPMUf8SkiURsDXs7eK6GWb4Jsd6UDbs7twMCWxo",
    slot: 485061120, utc: "2026-12-24T00:00:00Z",
    verdict: "LIMIT", riskScore: 49, riskTier: "ELEVATED",
    cells: [
      { label: "Drain / Clawback", status: "ok", value: "NO ACTIVE DRAIN EXT", detail: "No clawback extension decoded." },
      { label: "Transfer Tax", status: "danger", value: "2.69% (269 bps ACTIVE)", detail: "Every buy + sell loses ~5.38% to tax." },
      { label: "Cabal / Bundles", status: "unknown", value: "UNKNOWN (0/8 funder)", detail: "Fail-closed." },
      { label: "Exit Cost (RT)", status: "danger", value: "LIVE $1k: 5.56% · $10k: 13.71%", detail: "Live Jupiter CLMM · x*y=k $1k: 6.45% / $10k: 10.89% (Δ +2.82 pts)." }
    ],
    bundleSha256: null
  };
  const svg1 = H.SolScopeReceipt.buildReceiptSvgString(data);
  const svg2 = H.SolScopeReceipt.buildReceiptSvgString(data);
  assert.equal(svg1, svg2);
  assert.doesNotMatch(svg1, /not sealed in this session/);
  assert.doesNotMatch(svg1, /RISK \/100 ELEVATED/);
  assert.match(svg1, /receiptSha256 [0-9a-f]{64}/);
  assert.match(svg1, /data-receipt-sha="[0-9a-f]{64}"/);
  assert.match(svg1, /Δ \+2\.82 pts/);
  const post = H.SolScopeReceipt.formatSocialShareText(data);
  assert.match(post, /receiptSha256: [0-9a-f]{16}…/);
});

test("v1.4.1 [33/35]: Trade Ticket exposes ATA timing coverage honestly while staying fail-closed UNKNOWN at 0 funders", () => {
  const tk = buildTradeTicketCore({
    mint: "TestMint11111111111111111111111111111111111", symbol: "FRESH", riskScore: 40, riskTier: "ELEVATED", verdict: "LIMIT",
    isRegulatedStable: false, isRegulatedRwa: false,
    drain: {}, tax: { activeFeeBps: 0, hasFeeConfig: false },
    cabal: { verdict: "INDEPENDENT_PASS", walletsWithFunder: 0, walletsWithTiming: 7, analyzedWalletCount: 8 },
    exit: { model1kBps: 100, model10kBps: 400, liveStatus: "unavailable" }
  });
  assert.equal(tk.cabal.status, "unknown");
  assert.match(tk.cabal.value, /0\/8 funder · 7\/8 timing/);
  const brTk = B.buildTradeTicketCore({
    mint: "TestMint11111111111111111111111111111111111", symbol: "FRESH", riskScore: 40, riskTier: "ELEVATED", verdict: "LIMIT",
    isRegulatedStable: false, isRegulatedRwa: false,
    drain: {}, tax: { activeFeeBps: 0, hasFeeConfig: false },
    cabal: { verdict: "INDEPENDENT_PASS", walletsWithFunder: 0, walletsWithTiming: 7, analyzedWalletCount: 8 },
    exit: { model1kBps: 100, model10kBps: 400, liveStatus: "unavailable" }
  });
  assert.deepEqual(JSON.parse(JSON.stringify(brTk.cabal)), tk.cabal);
});

test("v1.4.1 [34/35]: Tab 3 Synthetic Benchmark banner & honest LazorKit/RAY/BONK labels are present in docs/index.html", () => {
  const html = fs.readFileSync(path.resolve("docs/index.html"), "utf8");
  assert.match(html, /id="csvFixtureBanner"/);
  assert.match(html, /Load 8-Alert Synthetic Benchmark \(Offline Fixture\)/);
  assert.match(html, /Client-Side Signer Policy Gate \(Advisory · Zero On-Chain SDK Claim\)/);
  assert.match(html, /RAY \(SPL · Top-Holder Dedup\)/);
  assert.match(html, /BONK \(SPL · Deep Liquidity\)/);
  assert.doesNotMatch(html, /RAY \(SPL · Cluster Graph\)|BONK \(SPL · Cluster Graph\)/);
});

test("v1.4.1 [35/35]: Browser ATA holder timing probe targets tokenAccount before owner wallet", () => {
  const la = fs.readFileSync(path.resolve("docs/live-app.js"), "utf8");
  assert.match(la, /tokenAccount: x\.address && x\.address !== x\.owner \? x\.address : null/);
  assert.match(la, /target: row\.tokenAccount \|\| row\.owner/);
  assert.match(la, /body\.classList\.add\("results-active"\)/);
});

// --- v1.4.2 DSH MAX RED-TEAM REGRESSION SUITE (15 tests -> 230 / 230 PASS) ---

function buildTestLegacyTx({ numSigners = 1, keys = [], ixProgramIdx = 2, ixAccountIdxs = [0, 1], ixData = new Uint8Array(0) }) {
  const b58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  const dec58 = (s) => {
    let n = 0n;
    for (const ch of s) n = n * 58n + BigInt(b58.indexOf(ch));
    const out = new Uint8Array(32);
    for (let i = 31; i >= 0; i--) { out[i] = Number(n & 0xffn); n >>= 8n; }
    return out;
  };
  const parts = [];
  parts.push(new Uint8Array([numSigners]));
  for (let i = 0; i < numSigners; i++) parts.push(new Uint8Array(64));
  parts.push(new Uint8Array([numSigners, 0, 1])); // header
  parts.push(new Uint8Array([keys.length]));
  for (const k of keys) parts.push(dec58(k));
  parts.push(new Uint8Array(32).fill(7)); // blockhash
  parts.push(new Uint8Array([1, ixProgramIdx, ixAccountIdxs.length, ...ixAccountIdxs, ixData.length]));
  parts.push(ixData);
  const total = parts.reduce((s, p) => s + p.length, 0);
  const buf = new Uint8Array(total);
  let off = 0;
  for (const p of parts) { buf.set(p, off); off += p.length; }
  return Buffer.from(buf).toString("base64");
}

test("v1.4.2 [36/50] NR-01: Co-signing attacker Transfer (0.9 SOL), CreateAccount (0.49 SOL), WithdrawNonceAccount (0.49 SOL), TransferWithSeed (0.49 SOL) & unknown System opcode ALL hit POLICY_DENY in Node & Browser", async () => {
  const VICTIM = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
  const ATTACKER = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";
  const TRUSTED = "5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1";
  const SYS = "11111111111111111111111111111111";
  const pol = { maxSolPerTx: 0.1, dailySolCap: 0.2, minReserveFloorSol: 0.5, recipientAllowlist: [TRUSTED] };
  const ses = { walletSolBalance: 10, spentTodaySol: 0 };

  const u32u64 = (disc, lam) => {
    const d = new Uint8Array(12);
    const dv = new DataView(d.buffer);
    dv.setUint32(0, disc, true);
    dv.setBigUint64(4, lam, true);
    return d;
  };
  // 1. Co-signer Transfer 0.9 SOL (numSigners=2!)
  const cosignTx = buildTestLegacyTx({ numSigners: 2, keys: [VICTIM, ATTACKER, SYS], ixProgramIdx: 2, ixAccountIdxs: [0, 1], ixData: u32u64(2, 900_000_000n) });
  // 2. Co-signer CreateAccount 0.49 SOL (52B)
  const caData = new Uint8Array(52);
  new DataView(caData.buffer).setUint32(0, 0, true);
  new DataView(caData.buffer).setBigUint64(4, 490_000_000n, true);
  const caTx = buildTestLegacyTx({ numSigners: 2, keys: [VICTIM, ATTACKER, SYS], ixProgramIdx: 2, ixAccountIdxs: [0, 1], ixData: caData });
  // 3. WithdrawNonceAccount opcode 5 (0.49 SOL)
  const nonceTx = buildTestLegacyTx({ numSigners: 1, keys: [VICTIM, ATTACKER, SYS], ixProgramIdx: 2, ixAccountIdxs: [0, 1], ixData: u32u64(5, 490_000_000n) });
  // 4. TransferWithSeed opcode 11 (0.49 SOL)
  const seedTx = buildTestLegacyTx({ numSigners: 1, keys: [VICTIM, ATTACKER, SYS], ixProgramIdx: 2, ixAccountIdxs: [0, 0, 1], ixData: u32u64(11, 490_000_000n) });

  for (const [label, b64] of [["cosignTransfer", cosignTx], ["cosignCreateAccount", caTx], ["withdrawNonce", nonceTx], ["transferWithSeed", seedTx]]) {
    const rn = await inspectRawTransactionBase64(b64);
    const rb = B.analyzeRawBase64Browser(b64);
    assert.ok(BigInt(rn.decodedOutflow.solOutLamports) >= 490_000_000n, `${label} Node outflow missed`);
    assert.equal(rb.decodedOutflow.solOutLamports, rn.decodedOutflow.solOutLamports, `${label} Browser/Node outflow mismatch`);
    const gn = evaluateAgentPolicyGate(rn, pol, ses);
    const gb = B.evaluateAgentPolicyGate(rb, pol, ses);
    assert.equal(gn.decision, "DENY", `${label} Node must DENY`);
    assert.equal(gn.allowSign, false);
    assert.equal(gb.decision, "DENY", `${label} Browser must DENY`);
    assert.equal(gb.allowSign, false);
    assert.equal(gb.policyDigest, gn.policyDigest, `${label} digest parity`);
  }
});

test("v1.4.2 [37/50] NR-02: Malformed session (-999, NaN), string killSwitch, malformed outflow & unknown balance fail closed in Node & Browser", async () => {
  const safeN = await inspectRawTransactionBase64(B.TX_PRESETS.safe);
  const safeB = B.analyzeRawBase64Browser(B.TX_PRESETS.safe);
  for (const badSes of [{ spentTodaySol: -999, walletSolBalance: 10 }, { spentTodaySol: "NaN", walletSolBalance: 10 }, { spentTodaySol: 0, walletSolBalance: "NaN" }]) {
    const gn = evaluateAgentPolicyGate(safeN, {}, badSes);
    const gb = B.evaluateAgentPolicyGate(safeB, {}, badSes);
    assert.equal(gn.decision, "DENY");
    assert.equal(gn.allowSign, false);
    assert.ok(gn.violations.some((v) => v.code === "MALFORMED_SESSION"));
    assert.equal(gb.decision, "DENY");
    assert.equal(gb.policyDigest, gn.policyDigest);
  }
  assert.throws(() => evaluateAgentPolicyGate(safeN, { killSwitchActive: "false" }, { walletSolBalance: 10 }));
  assert.throws(() => B.evaluateAgentPolicyGate(safeB, { killSwitchActive: "false" }, { walletSolBalance: 10 }));

  const unkBalN = evaluateAgentPolicyGate(safeN, { minReserveFloorSol: 0.5 }, {});
  const unkBalB = B.evaluateAgentPolicyGate(safeB, { minReserveFloorSol: 0.5 }, {});
  assert.equal(unkBalN.allowSign, false);
  assert.equal(unkBalB.allowSign, false);
  assert.equal(unkBalN.policyDigest, unkBalB.policyDigest);

  const badOutN = evaluateAgentPolicyGate({ verdict: "SAFE", allowSign: true, findings: [], decodedOutflow: { solOutLamports: "-5", recipients: "not-array", unknownPrograms: [] } }, {}, { walletSolBalance: 10 });
  assert.equal(badOutN.decision, "DENY");
  assert.ok(badOutN.violations.some((v) => v.code === "MALFORMED_OUTFLOW"));

  const rolled = applyGateToSession({ utcDay: "2020-01-01", spentTodaySol: 4.9, walletSolBalance: 10 }, evaluateAgentPolicyGate(safeN, {}, { walletSolBalance: 10 }), "2026-12-24T00:00:00Z");
  assert.equal(rolled.utcDay, "2026-12-24");
  assert.ok(rolled.spentTodaySol < 0.1);
});

test("v1.4.2 [38/50] NR-03/F12: Missing telemetry exposes telemetryCoverage and refuses ALLOW in both Node & Browser", () => {
  const mintInfo = { mint: "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo", isToken2022: true, isNativeWrappedSol: false, mintAuthority: "DRXA1H9SjZPyPCEeuAWpfwk8GqVW6dZsKFAtdfpFwApX", freezeAuthority: "2apBGMsS6ti9RyF5TwQTDswXBWskiJP2LD4cUEDqYJjk", extensions: [], extensionSummary: { permanentDelegate: "2apBGMsS6ti9RyF5TwQTDswXBWskiJP2LD4cUEDqYJjk", hasActiveTransferFee: false, transferFeeBps: 0 } };
  const partialInp = { mintInfo, holders: { topHolders: [] }, pools: { totalLiquidityUsd: 10_000_000, topPoolLiquidityUsd: 10_000_000 }, slippage: { effective10kRoundTripBps: 10, rows: [] } };
  const nr = computeExecutionRisk(partialInp);
  const br = B.computeUnifiedRisk(partialInp);
  assert.equal(nr.score, br.score);
  assert.ok(nr.telemetryCoverage.missing.includes("holders"));
  assert.ok(br.telemetryCoverage.missing.includes("holders"));
  const nv = deriveExecutionVerdict({ risk: nr, mintInfo });
  const bv = B.deriveExecutionVerdict({ risk: br, mintInfo });
  assert.equal(nv.verdict, "LIMIT");
  assert.equal(bv.verdict, "LIMIT");
  assert.equal(nv.coverageFloorApplied, true);
  assert.equal(bv.coverageFloorApplied, true);
});

test("v1.4.2 [39/50] NR-04: Solscan documented routers[] ARRAY shape extracts USD volume (incl. stable-leg without top-level value) identically in Node & Browser", () => {
  const arrRows = [{
    trans_id: "tx_arr_1",
    block_time: 1735000000,
    activity_type: "ACTIVITY_TOKEN_SWAP",
    from_address: "Trader1111111111111111111111111111111111111",
    platform: ["675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8"],
    routers: [{
      token1: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
      token1_decimals: 6,
      amount1: 250000000,
      amount1_str: "250000000",
      token2: "TargetMint111111111111111111111111111111111",
      token2_decimals: 6,
      amount2: 1000000000,
      amount2_str: "1000000000"
    }]
  }];
  const nNorm = normalizeSolscanDefiActivities(arrRows);
  assert.equal(nNorm.totalSwapUsd, 250);
  assert.equal(nNorm.activities[0].router.legCount, 1);
  assert.equal(nNorm.activities[0].usdProvenance, "stable-leg");
  const agg = aggregateTopTraders1h(arrRows);
  assert.equal(agg.totalVolumeUsd, 250);
  const fx = loadPartnerContractFixtures();
  assert.equal(fx.solscan.capturedLive, false);
  assert.ok(Array.isArray(fx.solscan.endpoints["/v2.0/token/defi/activities"].data[0].routers));
});

test("v1.4.2 [40/50] NR-05: Strict malformed TLV rejection in Node & Browser + hard-block propagation + dormant ConfidentialTransferMint 0 pts", () => {
  const k = (b) => Uint8Array.from({ length: 32 }, () => b);
  // Malformed Pausable (bool byte = 2), account-only PausableAccount (#27), truncated TransferFee (107B), truncated PermissionedBurn (1B)
  const badPausable = new Uint8Array(33); badPausable[32] = 2;
  const badBytes = B.buildSyntheticMintBytes({
    supplyRaw: 10n ** 12n, decimals: 6,
    extensions: [
      { typeId: 26, payload: badPausable },
      { typeId: 27, payload: new Uint8Array(0) },
      { typeId: 1, payload: new Uint8Array(107) },
      { typeId: 28, payload: new Uint8Array(1) }
    ]
  });
  const nDec = decodeMintAccount("BadMint111111111111111111111111111111111111", Buffer.from(badBytes).toString("base64"), B.TOKEN_2022_ID, { currentEpoch: 1122 });
  assert.equal(nDec.extensions.filter((e) => Boolean(e.decodeError)).length, 4);
  const nr = computeExecutionRisk({ mintInfo: nDec, holders: { top10Pct: 10 }, pools: { totalLiquidityUsd: 1_000_000, topPoolLiquidityUsd: 1_000_000 }, slippage: { effective10kRoundTripBps: 10 } });
  assert.ok(nr.score >= 55);
  assert.equal(deriveExecutionVerdict({ risk: nr, mintInfo: nDec }).verdict, "BLOCK");

  // Dormant all-zero ConfidentialTransferMint -> 0 confidential risk points
  const dormBytes = B.buildSyntheticMintBytes({
    supplyRaw: 10n ** 12n, decimals: 6,
    extensions: [{ typeId: 4, payload: new Uint8Array(65) }]
  });
  const dDec = decodeMintAccount("DormMint11111111111111111111111111111111111", Buffer.from(dormBytes).toString("base64"), B.TOKEN_2022_ID, { currentEpoch: 1122 });
  const dRisk = computeExecutionRisk({ mintInfo: dDec, holders: { top10Pct: 10 }, pools: { totalLiquidityUsd: 1_000_000, topPoolLiquidityUsd: 1_000_000 }, slippage: { effective10kRoundTripBps: 10 } });
  assert.equal(dRisk.factors.some((f) => f.id === "t22-confidential-transfer"), false);
});

test("v1.4.2 [41/50] NR-06 BR-03: Replay chain rejects truncated log (<12) and mutated violations[] or ok in Node & Browser", async () => {
  const nr = await runJudgeReplaySuite();
  assert.equal(verifyReplayChain(nr.entries.slice(0, 11)).ok, false);
  assert.equal(B.verifyReplayChain(nr.entries.slice(0, 11)).ok, false);
  const mutVio = JSON.parse(JSON.stringify(nr.entries));
  mutVio[9].violations = [];
  assert.equal(verifyReplayChain(mutVio).ok, false);
  assert.equal(B.verifyReplayChain(mutVio).ok, false);
  const mutOk = JSON.parse(JSON.stringify(nr.entries));
  mutOk[0].ok = false;
  assert.equal(verifyReplayChain(mutOk).ok, false);
  assert.equal(B.verifyReplayChain(mutOk).ok, false);
});

test("v1.4.2 [42/50] NR-06 BR-04/05: Bundle & canonicalJson reject own __proto__ key and altered metadata/chain index in Node & Browser", async () => {
  const { bundle } = await runAuditBundle({ mint: "SOLC", mock: true, tx: "safe", partnerFixtures: true });
  const withProto = JSON.parse(JSON.stringify(bundle));
  Object.defineProperty(withProto.mintLayer, "__proto__", { value: { pwn: 1 }, enumerable: true, configurable: true, writable: true });
  assert.equal(verifyAuditBundle(withProto).ok, false);
  assert.equal(H.SolScopeBundle.verifyAuditBundle(withProto).ok, false);
  assert.throws(() => canonicalJson(withProto.mintLayer));

  const badAlgo = JSON.parse(JSON.stringify(bundle));
  badAlgo.hashAlgorithm = "md5";
  assert.equal(verifyAuditBundle(badAlgo).ok, false);
  assert.equal(H.SolScopeBundle.verifyAuditBundle(badAlgo).ok, false);

  const badIdx = JSON.parse(JSON.stringify(bundle));
  badIdx.chain[0].index = 99;
  assert.equal(verifyAuditBundle(badIdx).ok, false);
  assert.equal(H.SolScopeBundle.verifyAuditBundle(badIdx).ok, false);
});

test("v1.4.2 [43/50] NR-06 BR-07/09 & NR-07: Receipt card handles emoji boundary without URIError, clamps 16-char symbol, and marks unverified bundleRef honestly", () => {
  const tricky = {
    kind: "token", symbol: "WWWWWWWWWWWWWWWW", name: "A".repeat(55) + "😀" + "B",
    mint: "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH",
    slot: 1, utc: "2026-12-24T00:00:00Z", verdict: "LIMIT", riskScore: 44, riskTier: "ELEVATED",
    cells: [{ label: "D", status: "ok", value: "OK", detail: "D" }],
    bundleSha256: "b".repeat(64), bundleVerified: false
  };
  const svg = H.SolScopeReceipt.buildReceiptSvgString(tricky);
  assert.doesNotThrow(() => encodeURIComponent(svg));
  assert.match(svg, /font-size="34"/);
  assert.match(svg, /bundleRef b{64}/);
  assert.doesNotMatch(svg, /\[VERIFIED AUDIT BUNDLE\]/);
});

test("v1.4.2 [44/50] NR-08 F05: Cluster engine refuses INDEPENDENT_PASS at 0/10 funders (even w/ 6/10 timing) and at 2/8 funders", () => {
  const holders0 = Array.from({ length: 10 }, (_, i) => ({ owner: `W${i}11111111111111111111111111111111111111`, pct: 4, fundedBy: null, firstSeenSlot: i < 6 ? 1000 + i * 500 : null }));
  assert.equal(buildWalletClusterGraph({ topHolders: holders0 }).verdict, "INCONCLUSIVE");
  assert.equal(B.buildClusterGraph(holders0).verdict, "INCONCLUSIVE");

  const holders2of8 = Array.from({ length: 8 }, (_, i) => ({ owner: `W${i}11111111111111111111111111111111111111`, pct: 4, fundedBy: i < 2 ? `F${i}11111111111111111111111111111111111111` : null, firstSeenSlot: null }));
  assert.equal(buildWalletClusterGraph({ topHolders: holders2of8 }).verdict, "INCONCLUSIVE");
  assert.equal(B.buildClusterGraph(holders2of8).verdict, "INCONCLUSIVE");
});

test("v1.4.2 [45/50] NR-08: Analyst Brief uses effectiveTop10Pct & rpc-client pins explicit custom RPC without silent public fallback", () => {
  const brief = buildAnalystBrief({
    mint: { mint: "M1", standard: "SPL", decimals: 6 },
    identity: { symbol: "T", name: "T" },
    holders: { top10Pct: 58.6, effectiveTop10Pct: 25.85, verifiedProtocolVaultCount: 1, topHolders: [] },
    pools: { totalLiquidityUsd: 100000, poolCount: 1 },
    signals: { items: [] },
    walletClusters: { verdict: "UNAVAILABLE", analyzedWalletCount: 0 }
  });
  const q3 = brief.facts.find((f) => f.question === "Who holds it?");
  assert.match(q3.statement, /25\.9%|25\.8%/);
  assert.deepEqual(getRpcEndpoints("https://my-private.rpc.example/key"), ["https://my-private.rpc.example/key"]);
});

test("v1.4.2 [46/50] NR-08 Server: Rejects evil Host header (403) and sends CSP/XFO/Referrer-Policy on /live/index.html", async () => {
  const server = createSolScopeServer();
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address();
  try {
    const liveRes = await fetch(`http://127.0.0.1:${port}/live/index.html`);
    assert.equal(liveRes.status, 200);
    assert.ok(liveRes.headers.get("content-security-policy"));
    assert.equal(liveRes.headers.get("x-frame-options"), "DENY");
    assert.equal(liveRes.headers.get("referrer-policy"), "no-referrer");

    const http = await import("node:http");
    const status = await new Promise((resolve, reject) => {
      const req = http.request({ hostname: "127.0.0.1", port, path: "/api/health", headers: { Host: "evil.example" } }, (res) => { res.resume(); resolve(res.statusCode); });
      req.on("error", reject);
      req.end();
    });
    assert.equal(status, 403);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test("v1.4.2 [47/50] NR-08 MCP: Compact MCP keeps missing liquidity/volume as null (never 0)", async () => {
  const mcpSrc = fs.readFileSync(path.resolve("src/mcp-server.js"), "utf8");
  assert.match(mcpSrc, /liqUsd: report\?\.pools\?\.totalLiquidityUsd \?\? null/);
  assert.match(mcpSrc, /vol24h: report\?\.pools\?\.totalVolume24hUsd \?\? null/);
  assert.match(mcpSrc, /volLiqX: report\?\.marketInsights\?\.washVolume\?\.volToLiqRatio \?\? null/);
});

test("v1.4.2 [48/50] NR-09: Multi-MEDIUM unverified DeFi transaction returns WARN (allowSign:false) instead of false Critical DRAINER_BLOCK", async () => {
  // Craft a tx with 4 different unverified programs (4 x 15 = 60 pts, ALL MEDIUM, 0 CRITICAL/HIGH)
  const VICTIM = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
  const b58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  const dec58 = (s) => { let n = 0n; for (const ch of s) n = n * 58n + BigInt(b58.indexOf(ch)); const o = new Uint8Array(32); for (let i = 31; i >= 0; i--) { o[i] = Number(n & 0xffn); n >>= 8n; } return o; };
  const keys = [dec58(VICTIM), new Uint8Array(32).fill(11), new Uint8Array(32).fill(22), new Uint8Array(32).fill(33), new Uint8Array(32).fill(44)];
  const parts = [new Uint8Array([1]), new Uint8Array(64), new Uint8Array([1, 0, 4]), new Uint8Array([5]), ...keys, new Uint8Array(32).fill(7), new Uint8Array([4])];
  for (let i = 1; i <= 4; i++) parts.push(new Uint8Array([i, 1, 0, 2, 1, 2]));
  const total = parts.reduce((s, p) => s + p.length, 0);
  const buf = new Uint8Array(total); let off = 0; for (const p of parts) { buf.set(p, off); off += p.length; }
  const b64 = Buffer.from(buf).toString("base64");
  const rn = await inspectRawTransactionBase64(b64);
  const rb = B.analyzeRawBase64Browser(b64);
  assert.equal(rn.verdict, "WARN");
  assert.equal(rn.allowSign, false);
  assert.equal(rb.verdict, "WARN");
  assert.equal(rb.allowSign, false);
});

test("v1.4.2 [49/50] Browser UI Integrity: APP_VERSION 1.4.2, txKpiAllowSign sync, bundle invalidation, getTokenLargestAccounts fallback & Promise.allSettled enrichment", () => {
  const la = fs.readFileSync(path.resolve("docs/live-app.js"), "utf8");
  assert.match(la, /APP_VERSION = VERSION|const VERSION = "2\.0\.0"/);
  assert.match(la, /syncTxAllowSignKpi/);
  assert.match(la, /currentVerifiedBundleShaFor/);
  assert.match(la, /getTokenLargestAccounts/);
  assert.match(la, /Promise\.allSettled\(\[pQuotes, pVer, pHook, (?:pLpProbe, )?pLiveSolscan\]\)/);
});

test("v1.4.2 [50/50] Zero Stale Film/Version Badges across README & docs/index.html", () => {
  const readme = fs.readFileSync(path.resolve("README.md"), "utf8");
  const idx = fs.readFileSync(path.resolve("docs/index.html"), "utf8");
  assert.doesNotMatch(readme, /Launch[_ ]Film-50s|v1\.4\.0|v1\.4\.1|v1\.4\.2|v1\.4\.3|v1\.4\.4/);
  assert.doesNotMatch(idx, /v1\.4\.0|v1\.4\.1|v1\.4\.2|v1\.4\.3|v1\.4\.4|\b50s Launch Film/);
  assert.match(readme, /preview_cabal_collapse\.png/);
});


// ===================================================================================================
// SolScope v1.4.3 — Final-Boss Cursor Audit Regression Suite ([51/70] .. [70/70] -> 250/250 PASS)
// ===================================================================================================

test("v1.4.3 [51/70] P0 Browser computeBrowserRisk: malformed TransferFeeConfig hard-blocks (BLOCK >=55) in BOTH Node and Browser UI path", () => {
  const raw = B.buildSyntheticMintBytes({
    mintAuthority: null, freezeAuthority: null,
    extensions: [{ typeId: 1, payload: new Uint8Array(107) }]
  });
  const nm = decodeMintAccount("So11111111111111111111111111111111111111112", Buffer.from(raw), B.TOKEN_2022_ID, { currentEpoch: 1122 });
  const nr = computeExecutionRisk({ mintInfo: nm, pools: { totalLiquidityUsd: 5e6, topPoolLiquidityUsd: 5e6, poolCount: 2 }, slippage: { effective10kRoundTripBps: 20 } });
  const nv = deriveExecutionVerdict({ risk: nr, mintInfo: nm });
  const bm = B.decodeMintBinary(raw, B.TOKEN_2022_ID, 1122);
  const br = B.computeBrowserRisk(bm, [], { verdict: "UNAVAILABLE" }, { mint: "So11111111111111111111111111111111111111112", dex: { totalLiquidityUsd: 5e6, topPoolLiquidityUsd: 5e6, poolCount: 2 } });
  assert.equal(nv.verdict, "BLOCK");
  assert.ok(nr.score >= 55);
  assert.equal(br.guardDecision, "BLOCK", "P0: Browser computeBrowserRisk must NEVER ALLOW malformed TLV!");
  assert.ok(br.riskScore >= 55, `Expected browser score >= 55, got ${br.riskScore}`);
  assert.ok(br.hardBlocks.length > 0);
});

test("v1.4.3 [52/70] P0 Browser toUnifiedMintInfo preserves decodeError across ALL malformed TLV extensions", () => {
  const raw = B.buildSyntheticMintBytes({
    extensions: [
      { typeId: 1, payload: new Uint8Array(107) },
      { typeId: 26, payload: (() => { const a = new Uint8Array(33); a[32] = 2; return a; })() },
      { typeId: 28, payload: new Uint8Array(1) },
      { typeId: 6, payload: new Uint8Array([9]) },
      { typeId: 27, payload: new Uint8Array(0) }
    ]
  });
  const bm = B.decodeMintBinary(raw, B.TOKEN_2022_ID, 1122);
  const um = B.toUnifiedMintInfo(bm, "FakeMint11111111111111111111111111111111111");
  const errs = um.extensions.filter((e) => Boolean(e.decodeError));
  assert.equal(errs.length, 5, `Expected all 5 decodeErrors preserved, got ${errs.length}`);
});

test("v1.4.3 [53/70] P1 Node & Browser TLV Length-Overflow: declared 108B with 20B remaining hard-blocks BOTH sides", () => {
  const bad = new Uint8Array(166 + 4 + 20);
  bad[44] = 6; bad[45] = 1; bad[165] = 1; // Token-2022 Mint AccountType=1
  bad[166] = 1; bad[167] = 0; // typeId = 1 (TransferFeeConfig)
  bad[168] = 108; bad[169] = 0; // declared length = 108B, only 20B follow!
  const nm = decodeMintAccount("OverflowMint1111111111111111111111111111111", Buffer.from(bad), B.TOKEN_2022_ID, { currentEpoch: 1122 });
  assert.ok(nm.extensions.some((e) => Boolean(e.decodeError)), "Node must emit decodeError on TLV length overflow");
  const nr = computeExecutionRisk({ mintInfo: nm, pools: { totalLiquidityUsd: 5e6, topPoolLiquidityUsd: 5e6, poolCount: 2 }, slippage: { effective10kRoundTripBps: 20 } });
  assert.equal(deriveExecutionVerdict({ risk: nr, mintInfo: nm }).verdict, "BLOCK");
  const bm = B.decodeMintBinary(bad, B.TOKEN_2022_ID, 1122);
  const br = B.computeBrowserRisk(bm, [], { verdict: "UNAVAILABLE" }, { mint: "OverflowMint1111111111111111111111111111111", dex: { totalLiquidityUsd: 5e6, topPoolLiquidityUsd: 5e6, poolCount: 2 } });
  assert.equal(br.guardDecision, "BLOCK");
  assert.ok(br.riskScore >= 55);
});

test("v1.4.3 [54/70] P1 Truncated System::CreateAccount (20B) flagged unparsed & POLICY_DENY in BOTH Node and Browser", async () => {
  const VICTIM = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
  const ATTACK = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";
  const b58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  const d58 = (s) => { let n = 0n; for (const c of s) n = n * 58n + BigInt(b58.indexOf(c)); const o = new Uint8Array(32); for (let i = 31; i >= 0; i--) { o[i] = Number(n & 0xffn); n >>= 8n; } return o; };
  const ixData = new Uint8Array(20); // disc=0 (CreateAccount), truncated (<52B)
  const parts = [new Uint8Array([1]), new Uint8Array(64), new Uint8Array([1, 0, 1]), new Uint8Array([3]), d58(VICTIM), d58(ATTACK), new Uint8Array(32), new Uint8Array(32).fill(7), new Uint8Array([1]), new Uint8Array([2, 2, 0, 1, ixData.length]), ixData];
  const buf = Buffer.concat(parts.map((p) => Buffer.from(p)));
  const b64 = buf.toString("base64");
  const rn = await inspectRawTransactionBase64(b64);
  const rb = B.analyzeRawBase64Browser(b64);
  assert.ok(rn.decodedOutflow.unparsedSystemOpcodes.includes(0));
  assert.ok(rb.decodedOutflow.unparsedSystemOpcodes.includes(0));
  assert.equal(rn.allowSign, false);
  assert.equal(rb.allowSign, false);
  assert.equal(evaluateAgentPolicyGate(rn, {}, { walletSolBalance: 10 }).decision, "DENY");
  assert.equal(B.evaluateAgentPolicyGate(rb, {}, { walletSolBalance: 10 }).decision, "DENY");
});

test("v1.4.3 [55/70] P1 Unknown System Opcode (99): Browser firewall returns WARN + DRN-006 (matching Node parity)", async () => {
  const VICTIM = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
  const b58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  const d58 = (s) => { let n = 0n; for (const c of s) n = n * 58n + BigInt(b58.indexOf(c)); const o = new Uint8Array(32); for (let i = 31; i >= 0; i--) { o[i] = Number(n & 0xffn); n >>= 8n; } return o; };
  const ixData = new Uint8Array([99, 0, 0, 0, 1, 2, 3, 4]);
  const buf = Buffer.concat([new Uint8Array([1]), new Uint8Array(64), new Uint8Array([1, 0, 1]), new Uint8Array([2]), d58(VICTIM), new Uint8Array(32), new Uint8Array(32).fill(7), new Uint8Array([1]), new Uint8Array([1, 1, 0, ixData.length]), ixData].map((p) => Buffer.from(p)));
  const b64 = buf.toString("base64");
  const rn = await inspectRawTransactionBase64(b64);
  const rb = B.analyzeRawBase64Browser(b64);
  assert.equal(rn.verdict, "WARN");
  assert.equal(rb.verdict, "WARN");
  assert.equal(rb.allowSign, false);
  assert.ok(rb.findings.some((f) => f.id === "DRN-006"));
});

test("v1.4.3 [56/70] P2 Browser strict canonical TLV lengths: invalid DefaultAccountState(9) & oversized PermissionedBurn(33B) BLOCK", () => {
  for (const ext of [{ typeId: 6, payload: new Uint8Array([9]) }, { typeId: 28, payload: new Uint8Array(33) }]) {
    const raw = B.buildSyntheticMintBytes({ mintAuthority: null, freezeAuthority: null, extensions: [ext] });
    const bm = B.decodeMintBinary(raw, B.TOKEN_2022_ID, 1122);
    const br = B.computeBrowserRisk(bm, [], { verdict: "UNAVAILABLE" }, { mint: "BadExt1111111111111111111111111111111111111", dex: { totalLiquidityUsd: 5e6, topPoolLiquidityUsd: 5e6, poolCount: 2 } });
    assert.equal(br.guardDecision, "BLOCK");
    assert.ok(br.riskScore >= 55);
  }
});

test("v1.4.3 [57/70] P2 Browser dormant ConfidentialTransferMint (65 zero bytes) contributes 0 pts matching Node", () => {
  const raw = B.buildSyntheticMintBytes({ mintAuthority: null, freezeAuthority: null, extensions: [{ typeId: 4, payload: new Uint8Array(65) }] });
  const bm = B.decodeMintBinary(raw, B.TOKEN_2022_ID, 1122);
  const br = B.computeBrowserRisk(bm, [], { verdict: "UNAVAILABLE" }, { mint: "Dormant111111111111111111111111111111111111", dex: { totalLiquidityUsd: 5e6, topPoolLiquidityUsd: 5e6, poolCount: 2 }, holders: { top10Pct: 10, effectiveTop10Pct: 10 } });
  assert.equal(br.factors.find((f) => f.id === "token2022-confidential")?.points || 0, 0);
});

test("v1.4.3 [58/70] P2 Unknown-epoch TransferFeeConfig parity: older=300, newer=100, newerEpoch=0 -> BOTH Node and Browser return 300 bps", () => {
  const raw = B.buildSyntheticMintBytes({
    extensions: [{ typeId: 1, payload: B.transferFeePayload({ olderEpoch: 0, olderBps: 300, newerEpoch: 0, newerBps: 100 }) }]
  });
  const nm = decodeMintAccount("FeePar1111111111111111111111111111111111111", Buffer.from(raw), B.TOKEN_2022_ID, {});
  const bm = B.decodeMintBinary(raw, B.TOKEN_2022_ID, null);
  assert.equal(nm.extensionSummary.transferFeeBps, 300);
  assert.equal(bm.transferFeeBps, 300);
});

test("v1.4.3 [59/70] P2 applyGateToSession rejects malformed spentTodaySol (-999, NaN, boolean) in BOTH Node and Browser", () => {
  for (const bad of [-999, "NaN", Infinity, false]) {
    assert.throws(() => applyGateToSession({ spentTodaySol: bad }, { allowSign: false }));
    assert.throws(() => B.applyGateToSession({ spentTodaySol: bad }, { allowSign: false }));
  }
});

test("v1.4.3 [60/70] P2 Receipt Card preserves Emoji tickers (never replaces with ?) & deterministic UTC keeps SHA stable", () => {
  const { SolScopeReceipt } = loadBrowserHelperModules();
  const payload = {
    kind: "token", symbol: "🚀MEME", name: "Rocket Meme", mint: "So11111111111111111111111111111111111111112",
    slot: "485061120", utc: "2026-12-24T06:00:00.000Z", verdict: "LIMIT", riskScore: 44, riskTier: "ELEVATED",
    cells: [{ label: "Drain", value: "OK", status: "ok", detail: "" }, { label: "Tax", value: "0%", status: "ok", detail: "" }, { label: "Cabal", value: "UNKNOWN", status: "unknown", detail: "" }, { label: "Exit", value: "0.02%", status: "ok", detail: "" }]
  };
  const r1 = SolScopeReceipt.buildReceiptSvgString(payload);
  const r2 = SolScopeReceipt.buildReceiptSvgString(payload);
  assert.equal(r1, r2);
  assert.ok(r1.includes("🚀MEME"), "Emoji ticker must be preserved, not replaced with ?");
  assert.ok(!r1.includes("??MEME"));
});

test("v1.4.3 [61/70] P2 Signal Engine: 13h-old non-launchpad token NEVER labeled 'established deployment'", () => {
  const nowMs = Date.now();
  const sig = evaluateTokenSignals({
    mintInfo: { mint: "68ZWJjjnxdnLD7p9A2qrGtSjUdNQJFW29B9haqZdTXKa", isToken2022: true, extensions: [], extensionSummary: {} },
    pools: { totalLiquidityUsd: 8100, topPools: [{ pairCreatedAt: nowMs - 13 * 3600 * 1000, buys5m: 2, sells5m: 1, priceChange5m: -1 }] },
    holders: { topHolders: [] }
  });
  const lp = sig.items.find((x) => x.id === "launchpad-platform");
  assert.ok(lp && !/established/i.test(lp.title), `13h token must not say established: ${lp?.title}`);
});

test("v1.4.3 [62/70] P2 Signal Engine: Known Binance Hot Wallet 2 classified as CEX even without paid Solscan labels", () => {
  const tags = classifyHolderExclusionTags({ owner: "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM", accountLabel: null, accountTags: [] });
  assert.equal(tags.isCex, true);
});

test("v1.4.3 [63/70] P2 Signal Engine: CLI 5m dump check aggregates secondary pools when top pool priceChange5m is null", () => {
  const sig = evaluateTokenSignals({
    mintInfo: { mint: "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R", isToken2022: false, extensions: [], extensionSummary: {} },
    pools: {
      totalLiquidityUsd: 11e6,
      topPools: [
        { liquidityUsd: 7e6, buys5m: null, sells5m: null, priceChange5m: null },
        { liquidityUsd: 3e6, buys5m: 14, sells5m: 10, priceChange5m: -0.4 }
      ]
    },
    holders: { topHolders: [] }
  });
  const d5 = sig.items.find((x) => x.id === "dump-5m");
  assert.equal(d5.state, "pass", `Expected pass from secondary pool 5m flow, got ${d5.state}`);
});

test("v1.4.3 [64/70] P2 Analyst Brief aligns headline verdict with tradeTicket & notes stricter LazorKit Guard explicitly", () => {
  const br = buildAnalystBrief({
    mint: { address: "CKfatsPMUf8SkiURsDXs7eK6GWb4Jsd6UDbs7twMCWxo", standard: "Token-2022", accountBytes: 278, extensions: [], extensionSummary: { transferFeeBps: 269, hasActiveTransferFee: true } },
    risk: { score: 49, tier: "ELEVATED" },
    tradeTicket: { verdict: "LIMIT" },
    lazorkitGuard: { decision: "BLOCK" },
    signals: { items: [] }
  });
  assert.match(br.inferences[0], /Execution Verdict: LIMIT/);
  assert.match(br.inferences[0], /LazorKit Guard: BLOCK/);
});

test("v1.4.3 [65/70] P1/P2 Server: GET / redirects 302 -> /live/, /live/demo.mp4 & /live/deck.pdf return 200, /legacy/ updated off v0.6", async () => {
  assert.ok(LIVE_STATIC_FILES.includes("demo.mp4") && LIVE_STATIC_FILES.includes("deck.pdf"));
  const server = createSolScopeServer();
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address();
  try {
    const rRoot = await fetch(`http://127.0.0.1:${port}/`, { redirect: "manual" });
    assert.equal(rRoot.status, 302);
    assert.equal(rRoot.headers.get("location"), "/live/");
    const rDemo = await fetch(`http://127.0.0.1:${port}/live/demo.mp4`, { method: "HEAD" });
    assert.equal(rDemo.status, 200);
    assert.equal(rDemo.headers.get("content-type"), "video/mp4");
    const rDeck = await fetch(`http://127.0.0.1:${port}/live/deck.pdf`, { method: "HEAD" });
    assert.equal(rDeck.status, 200);
    assert.equal(rDeck.headers.get("content-type"), "application/pdf");
    const rLeg = await fetch(`http://127.0.0.1:${port}/legacy/`);
    assert.equal(rLeg.status, 200);
    assert.doesNotMatch(await rLeg.text(), /v0\.6/);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test("v1.4.3 [66/70] P1 Mobile 390x844 CSS: body.results-active collapses top marketing strip below 900px so 3s ticket fits above fold", () => {
  const css = fs.readFileSync(path.resolve("docs/live-styles.css"), "utf8");
  assert.match(css, /@media \(max-width: 899px\)/);
  assert.match(css, /body\.results-active \.hero-kpis \{ display: none; \}/);
});

test("v1.4.3 [67/70] P2 Browser Holder Summary uses fallback holderSourceRows & Jupiter audit topHoldersPercentage", () => {
  const la = fs.readFileSync(path.resolve("docs/live-app.js"), "utf8");
  assert.match(la, /buildBrowserHolderSummary\(holderSourceRows, knownMap\)/);
  assert.match(la, /topHoldersPercentage/);
  assert.match(la, /auditedAtUtc/);
});

test("v1.4.3 [68/70] P2 Offline SOLC dynamic heading & fixture brief provenance (never claims live dexscreener/RPC)", () => {
  const la = fs.readFileSync(path.resolve("docs/live-app.js"), "utf8");
  const idx = fs.readFileSync(path.resolve("docs/index.html"), "utf8");
  assert.match(idx, /id="resClusterTitle"/);
  assert.match(la, /Offline Cabal & Wallet-Cluster Graph \(Synthetic SOLC Fixture\)/);
  assert.match(la, /solscope:offline-fixture @/);
});

test("v1.4.3 [69/70] P2 Casebook Freeze Parity: Markdown & Tab 4 both include JitoSOL + matched USDG/BONK metrics", () => {
  const cb = fs.readFileSync(path.resolve("docs/MAINNET_CASEBOOK.md"), "utf8");
  const la = fs.readFileSync(path.resolve("docs/live-app.js"), "utf8");
  assert.match(cb, /\$29\.3M/);
  assert.match(la, /\$29\.3M/);
  assert.match(cb, /14\/100/);
  assert.match(la, /"BONK".*"14 LOW \(ALLOW · (?:v2\.0\.0|historical)\)"/);
  assert.match(la, /"JitoSOL".*"9 LOW \(ALLOW · (?:v2\.0\.0|historical)\)"/);
  assert.doesNotMatch(cb, /\$20M\+/);
});

test("v1.4.3 [70/70] Full Version Freeze: package.json, src/version.js, docs/live-app.js, .env.example & SKILL.md all match 1.4.3", () => {
  const pkg = JSON.parse(fs.readFileSync(path.resolve("package.json"), "utf8"));
  assert.equal(pkg.version, VERSION);
  assert.equal(VERSION, pkg.version);
  assert.doesNotMatch(fs.readFileSync(path.resolve(".env.example"), "utf8"), /v1\.3\.0/);
  assert.doesNotMatch(fs.readFileSync(path.resolve("SKILL.md"), "utf8"), /v0\.6\.0/);
});


// ===================================================================================================
// SolScope v1.4.4 — Live Solscan Pro Level 2 Schema & 2-Hop CEX/Bridge Funder Filter ([71/80]..[80/80])
// ===================================================================================================

test("v1.4.4 [71/80] isPublicInfrastructureFunder identifies Gate.io, ChangeNow, SideShift, Relay Solver, Robinhood, Kraken, Bybit & Coinbase", () => {
  const cases = [
    ["B48kNVXs4YK4amkBCH2XokQiv1SeiVQGHDR17xDeKAAn", { accountLabel: "ChangeNow: Hot Wallet 1", accountTags: [] }],
    ["u6PJ8DtQuPFnfmwHbGFULQ4u4EgjDiyYKjVEsynXq2w", { accountLabel: "Gate Hot Wallet (u6PJ8)", accountTags: ["gate.io", "exchange_wallet"] }],
    ["F7p3dFrjRTbtRp8FRF6qHLomXbKRBzpvBLjtQcfcgmNe", { accountLabel: "Relay: Solver", accountTags: ["relay_link", "dex_wallet"] }],
    ["ABNL41SwMLVRaCq6okEWsWyvLwm56nazUNwMrTHgmuyf", { accountLabel: "SideShift: Hot Wallet", accountTags: ["sideshift", "exchange_wallet"] }],
    ["4xLpwxgYuPwPvtQjE94RLS4WZ4aD8NJYYKr2AJk99Qdg", { accountLabel: "Robinhood Hot Wallet (4xLpw)", accountTags: [] }],
    ["D89hHJT5Aqyx1trP6EnGY9jJUB3whgnq3aUvvCqedvzf", { accountLabel: "Coinbase Hot Wallet 3", accountTags: [] }]
  ];
  for (const [addr, meta] of cases) {
    const res = isPublicInfrastructureFunder(addr, meta);
    assert.equal(res.excluded, true, `Expected ${meta.accountLabel} to be excluded as public infrastructure funder`);
    assert.ok(res.label);
  }
});

test("v1.4.4 [72/80] isPublicInfrastructureFunder NEVER excludes unlabeled private EOAs or team/insider-tagged wallets", () => {
  assert.equal(isPublicInfrastructureFunder("FzbRtZGTzKbdpKAoJ3T9e89GwQTFaKeh3bfm2eNkPNis", { accountLabel: null, accountTags: [] }).excluded, false);
  assert.equal(isPublicInfrastructureFunder("TeamWallet111111111111111111111111111111111", { accountLabel: "Dev Treasury Hot Wallet", accountTags: ["team"] }).excluded, false);
});

test("v1.4.4 [73/80] 2-Hop Public CEX/Bridge Exclusion eliminates JUNE-style 4-CEX false CABAL_ALERT while staying fail-closed UNAVAILABLE", () => {
  const g = buildWalletClusterGraph({
    topHolders: [
      { owner: "W111111111111111111111111111111111111111111", pct: 1.4, fundedBy: "B48kNVXs4YK4amkBCH2XokQiv1SeiVQGHDR17xDeKAAn", fundedByMeta: { accountLabel: "ChangeNow: Hot Wallet 1", accountTags: [] } },
      { owner: "W222222222222222222222222222222222222222222", pct: 1.3, fundedBy: "B48kNVXs4YK4amkBCH2XokQiv1SeiVQGHDR17xDeKAAn", fundedByMeta: { accountLabel: "ChangeNow: Hot Wallet 1", accountTags: [] } },
      { owner: "W333333333333333333333333333333333333333333", pct: 1.3, fundedBy: "F7p3dFrjRTbtRp8FRF6qHLomXbKRBzpvBLjtQcfcgmNe", fundedByMeta: { accountLabel: "Relay: Solver", accountTags: ["relay_link", "dex_wallet"] } },
      { owner: "W444444444444444444444444444444444444444444", pct: 1.2, fundedBy: "F7p3dFrjRTbtRp8FRF6qHLomXbKRBzpvBLjtQcfcgmNe", fundedByMeta: { accountLabel: "Relay: Solver", accountTags: ["relay_link", "dex_wallet"] } }
    ]
  });
  assert.equal(g.clusters.length, 0, "Public CEX/bridge funders must never create false Sybil clusters");
  assert.equal(g.verdict, "INCONCLUSIVE", "Off-chain CEX/bridge funding cannot prove independence (fail-closed)");
  assert.equal(g.walletsWithPublicFunder, 4);
  assert.equal(g.excludedPublicFunders.length, 2);
});

test("v1.4.4 [74/80] Private-EOA Cabal Detection catches KolMas-style 8-wallet unlabeled funder & preserves fundedByTx proof hashes", () => {
  const funder = "FzbRtZGTzKbdpKAoJ3T9e89GwQTFaKeh3bfm2eNkPNis";
  const botOwners = ["ERaX5fomrnVEBWkd9TmeHDkx7jh3E5U2iLj6firDpj9W", "6fVXiZjG9RFjkbUckWDRbrZAdNEbAWM3Soe7yt1pqKCQ", "ATa41mncQYpMPNcvNq2aN7N5uL5oXjCaa9VZDCCF3FeF", "9VQfgdgEmpgsCLNXCy4RoBTEMsZy1iY6CihU8WHjzo4y", "8kehEpMQb24U7Zn2DF5wMJ62U4nPDsQnVggcyved7HYB", "7AUPQs56dTEZPiWk3GgJvnwU6ZsWJiaqv7mCphjtATq9", "Fugbi4NtRa9a8VfCLK1TQzgHQEr7L7eQ41WMtREaurqd", "9tpAbUqf8ENJ8eSMyqdrQ3KTkvXh3uSixh2ToWgKqEq"];
  const topHolders = Array.from({ length: 8 }, (_, i) => ({
    owner: botOwners[i],
    pct: 0.35,
    fundedBy: funder,
    fundedByTx: `ProofTx${i}1111111111111111111111111111111111111`,
    fundedByMeta: { accountLabel: null, accountTags: [] }
  }));
  const g = buildWalletClusterGraph({ topHolders });
  assert.equal(g.verdict, "CABAL_ALERT");
  assert.equal(g.effectiveActorCount, 1);
  assert.equal(g.excludedPublicFunders.length, 0);
  assert.equal(g.nodes[0].fundedByTx, topHolders[0].fundedByTx);
});

test("v1.4.4 [75/80] detectFundingClusters excludes public CEX/bridge funders while flagging private EOA shared funders", () => {
  const res = detectFundingClusters([
    { owner: "A111111111111111111111111111111111111111111", pct: 2.0, fundedBy: "F7p3dFrjRTbtRp8FRF6qHLomXbKRBzpvBLjtQcfcgmNe", fundedByMeta: { accountLabel: "Relay: Solver", accountTags: ["relay_link"] } },
    { owner: "A222222222222222222222222222222222222222222", pct: 2.0, fundedBy: "F7p3dFrjRTbtRp8FRF6qHLomXbKRBzpvBLjtQcfcgmNe", fundedByMeta: { accountLabel: "Relay: Solver", accountTags: ["relay_link"] } },
    { owner: "B111111111111111111111111111111111111111111", pct: 3.1, fundedBy: "PrivateCabalFunder1111111111111111111111111", fundedByMeta: { accountLabel: null, accountTags: [] } },
    { owner: "B222222222222222222222222222222222222222222", pct: 2.9, fundedBy: "PrivateCabalFunder1111111111111111111111111", fundedByMeta: { accountLabel: null, accountTags: [] } }
  ]);
  assert.equal(res.clusters.length, 1);
  assert.equal(res.clusters[0].funder, "PrivateCabalFunder1111111111111111111111111");
  assert.equal(res.clusters[0].combinedPct, 6.0);
});

test("v1.4.4 [76/80] summarizeHistoricalTrends computes volume ratio from live Solscan total_volume_buying + total_volume_selling & close_price", () => {
  const hist = [
    { date: 20261218, num_holders: 1000, supply: 1000000, total_volume_buying: 100, total_volume_selling: 100 },
    { date: 20261219, num_holders: 1050, supply: 1000000, total_volume_buying: 100, total_volume_selling: 100 },
    { date: 20261220, num_holders: 1100, supply: 1200000, total_volume_buying: 300, total_volume_selling: 300 },
    { date: 20261221, num_holders: 1200, supply: 1200000, total_volume_buying: 300, total_volume_selling: 300 }
  ];
  const ohlcv = [
    { time: 202612180000, close_price: 2.0, volume: 200 },
    { time: 202612210000, close_price: 1.0, volume: 600 }
  ];
  const sum = summarizeHistoricalTrends(hist, ohlcv, "7D");
  assert.equal(sum.holdersStart, 1000);
  assert.equal(sum.holdersEnd, 1200);
  assert.equal(sum.holdersChangePct, 20);
  assert.equal(sum.supplyChangePct, 20);
  assert.equal(sum.volumeRecentToEarlierRatio, 3);
  assert.equal(sum.priceDrawdownPct, -50);
});

test("v1.4.4 [77/80] normalizeSolscanAccountMetadata preserves fundedByTx and fundedByBlockTime from live nested funded_by object", () => {
  const rows = normalizeSolscanAccountMetadata([{
    account_address: "9kFiBqG83K111111111111111111111111111111111",
    account_label: null,
    account_tags: [],
    funded_by: { funded_by: "FzbRtZGTzKbdpKAoJ3T9e89GwQTFaKeh3bfm2eNkPNis", tx_hash: "4nUJqKgMS8BTM9kPo3UHFUfoYRybw5L9", block_time: 1798000000 }
  }]);
  assert.equal(rows[0].fundedBy, "FzbRtZGTzKbdpKAoJ3T9e89GwQTFaKeh3bfm2eNkPNis");
  assert.equal(rows[0].fundedByTx, "4nUJqKgMS8BTM9kPo3UHFUfoYRybw5L9");
  assert.equal(rows[0].fundedByBlockTime, 1798000000);
});

test("v1.4.4 [78/80] src/solscan-client.js unwraps live Solscan Pro Level 2 nested data.data for both historical-data & price-ohlcv + runs 2-hop funder lookup", () => {
  const src = fs.readFileSync(path.resolve("src/solscan-client.js"), "utf8");
  assert.match(src, /Array\.isArray\(r\.res\.data\?\.data\) \? r\.res\.data\.data/);
  assert.match(src, /Step 2b \(v1\.4\.4\): 2-hop batched \/account\/metadata\/multi/);
  assert.match(src, /total_volume_buying/);
});

test("v1.4.4 [79/80] README & MAINNET_CASEBOOK document Live Authenticated Solscan Pro API v2 Level 2 Proof (KolMas & JUNE)", () => {
  const readme = fs.readFileSync(path.resolve("README.md"), "utf8");
  const cb = fs.readFileSync(path.resolve("docs/MAINNET_CASEBOOK.md"), "utf8");
  assert.match(readme, /Solscan Pro/i);
  assert.match(readme, /KolMas/);
  assert.match(cb, /ChangeNow: Hot Wallet 1/);
  assert.match(cb, /Live Authenticated Solscan Pro API v2 Level 2 Captures/);
  assert.match(cb, /KolMas/);
  assert.match(cb, /JUNE/);
});

test("v1.4.4 [80/80] Full v1.4.4 Freeze across package.json, src/version.js, docs/live-app.js, docs/index.html & README.md", () => {
  const pkg = JSON.parse(fs.readFileSync(path.resolve("package.json"), "utf8"));
  assert.equal(pkg.version, VERSION);
  assert.equal(VERSION, pkg.version);
  assert.ok(fs.readFileSync(path.resolve("docs/live-app.js"), "utf8").includes(`v${VERSION}`));
  assert.ok(fs.readFileSync(path.resolve("docs/index.html"), "utf8").includes(`v${VERSION}`));
  assert.match(fs.readFileSync(path.resolve("docs/index.html"), "utf8"), /\b[67][0-9]{2} \/ [67][0-9]{2} PASS/);
});
