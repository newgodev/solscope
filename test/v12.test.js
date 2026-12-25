// SolScope v1.2.0 Comprehensive P0 Adversarial Regression Suite (F01 - F18)
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

import { handleMcpRequest } from "../src/mcp-server.js";
import { buildProgramMicroscopeAlert } from "../src/microscope-adapter.js";
import { inspectRawTransactionBase64 } from "../src/tx-firewall.js";
import { buildAnalystBrief } from "../src/analyst-brief.js";
import { buildWalletClusterGraph } from "../src/cluster-engine.js";
import { aggregateTopTraders1h } from "../src/signal-engine.js";
import { decodeMintAccount } from "../src/mint-decoder.js";
import { evaluateLazorKitGuard, GuardInputError } from "../src/lazorkit-guard.js";
import { buildMockInspectionReport } from "../src/inspector.js";
import { createSolScopeServer, BODY_LIMITS } from "../src/server.js";
import { parseCliArgs } from "../src/cli-args.js";

function loadBrowserModule() {
  const src = fs.readFileSync(path.resolve("docs/live-app.js"), "utf8");
  const idx = src.indexOf("function renderTokenReport(");
  assert.ok(idx > 0);
  const slice =
    src.slice(0, idx) +
    "\n;globalThis.__b = { decodeMintBinary, buildClusterGraph, buildSignals16, computeBrowserRisk, analyzeRawBase64Browser, parseCsvRfc, TX_PRESETS, TOKEN_2022_ID };";
  const sandbox = {
    globalThis: {}, console, BigInt, Uint8Array, DataView, Map, Set, Math, Number, String, Array, Object, Boolean, RegExp, Date, Error,
    atob: (b) => Buffer.from(b, "base64").toString("binary")
  };
  vm.runInNewContext(slice, sandbox);
  return sandbox.globalThis.__b;
}

function buildT22Buf(tlvs) {
  const header = Buffer.alloc(166, 0);
  header.writeBigUInt64LE(1_000_000_000n, 36);
  header[44] = 6;
  header[45] = 1;
  header[165] = 1;
  const parts = [header];
  for (const { typeId, payload } of tlvs) {
    const h = Buffer.alloc(4);
    h.writeUInt16LE(typeId, 0);
    h.writeUInt16LE(payload.length, 2);
    parts.push(h, payload);
  }
  return Buffer.concat(parts);
}

test("F01: MCP solscope_check_program & Microscope accurately report upgradeable program (never immutable:true)", async () => {
  const fakeProg = {
    programId: "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4",
    loaderType: "bpf-loader-upgradeable",
    isUpgradeable: true,
    immutable: false,
    upgradeAuthority: "CvQZZ23qYDWF2RUpxYJ8y9K4skmuvYEEjH7fK58jtipQ",
    lastDeploySlot: 484256245
  };
  const res = await handleMcpRequest({
    jsonrpc: "2.0",
    id: 101,
    method: "tools/call",
    params: { name: "solscope_check_program", arguments: { programId: fakeProg.programId } }
  }, { inspectProgram: async () => fakeProg });
  const body = JSON.parse(res.result.content[0].text);
  assert.equal(body.isUpgradeable, true);
  assert.equal(body.upgradeable, true);
  assert.equal(body.immutable, false);
  assert.equal(body.lastDeploySlot, 484256245);
  assert.equal(body.loaderType, "bpf-loader-upgradeable");
  assert.equal(body.microscope.severity, "high");
  assert.equal(body.microscope.authorities.immutable, false);
  assert.equal(body.microscope.alerts.length, 1);

  const unknownAlert = buildProgramMicroscopeAlert({ programId: "UnknownProg111", immutable: null });
  assert.equal(unknownAlert.authorities.immutable, null);
  assert.equal(unknownAlert.severity, "medium");
});

test("F02 + F03: Both Node & Browser catch CloseAccount fee-payer rent sweep, CreateAccount 5 SOL drain, Stake hijack, and reject AAAA fail-closed", async () => {
  const { analyzeRawBase64Browser, TX_PRESETS } = loadBrowserModule();

  // CloseAccount fee-payer sweep
  const nClose = await inspectRawTransactionBase64(TX_PRESETS.closeSweep);
  const bClose = analyzeRawBase64Browser(TX_PRESETS.closeSweep);
  assert.equal(nClose.verdict, "WARN");
  assert.equal(nClose.allowSign, false);
  assert.ok(nClose.findings.some((f) => f.id === "DRN-004"));
  assert.equal(bClose.verdict, "WARN");
  assert.equal(bClose.allowSign, false);
  assert.ok(bClose.findings.some((f) => f.id === "DRN-004"));

  // CreateAccount 5 SOL drain
  const nCreate = await inspectRawTransactionBase64(TX_PRESETS.createDrain);
  const bCreate = analyzeRawBase64Browser(TX_PRESETS.createDrain);
  assert.equal(nCreate.verdict, "DRAINER_BLOCK");
  assert.equal(nCreate.allowSign, false);
  assert.equal(bCreate.verdict, "DRAINER_BLOCK");
  assert.equal(bCreate.allowSign, false);

  // Stake::Authorize hijack
  const nStake = await inspectRawTransactionBase64(TX_PRESETS.stakeHijack);
  const bStake = analyzeRawBase64Browser(TX_PRESETS.stakeHijack);
  assert.equal(nStake.verdict, "DRAINER_BLOCK");
  assert.equal(bStake.verdict, "DRAINER_BLOCK");
  assert.ok(bStake.findings.some((f) => f.id === "DRN-005"));

  // Malformed Base64 "AAAA" MUST throw in both runtimes
  await assert.rejects(() => inspectRawTransactionBase64("AAAA"));
  assert.throws(() => analyzeRawBase64Browser("AAAA"));
});

test("F04: Browser epoch-aware TransferFeeConfig decodes BERN schedule (420 -> 269 bps at epoch 698) as 269 bps at epoch 1122", () => {
  const { decodeMintBinary, TOKEN_2022_ID } = loadBrowserModule();
  const fee = Buffer.alloc(108, 0);
  fee.writeBigUInt64LE(0n, 72);   // olderEpoch
  fee.writeUInt16LE(420, 88);     // olderBps = 420
  fee.writeBigUInt64LE(698n, 90); // newerEpoch = 698
  fee.writeUInt16LE(269, 106);    // newerBps = 269
  const buf = buildT22Buf([{ typeId: 1, payload: fee }]);
  const decodedAt1122 = decodeMintBinary(new Uint8Array(buf), TOKEN_2022_ID, 1122);
  assert.equal(decodedAt1122.transferFeeBps, 269);
  const decodedAt500 = decodeMintBinary(new Uint8Array(buf), TOKEN_2022_ID, 500);
  assert.equal(decodedAt500.transferFeeBps, 420);
});

test("F05: Duplicate owner token accounts aggregate cleanly (no fake red clusters) and pools with isPoolOrDex are excluded", () => {
  const { buildClusterGraph } = loadBrowserModule();
  // Same owner repeated 3 times with zero timing/funder telemetry (RAY bug repro)
  const rayHolders = [
    { owner: "OwnerSame1111111111111111111111111111111111", pct: 4.0 },
    { owner: "OwnerSame1111111111111111111111111111111111", pct: 3.5 },
    { owner: "OwnerSame1111111111111111111111111111111111", pct: 2.5 },
    { owner: "OwnerTwo22222222222222222222222222222222222", pct: 1.5 }
  ];
  const g = buildClusterGraph(rayHolders);
  assert.equal(g.verdict, "UNAVAILABLE");
  assert.equal(g.analyzedWalletCount, 2);
  assert.equal(g.clusters.length, 0);
  assert.equal(g.collapsePct, 0);
  assert.equal(g.hhiDelta, 0);
  assert.equal(g.nodes[0].pct, 10);

  // Backend cluster-engine excludes AMM/DEX vaults via tags.isPoolOrDex
  const bg = buildWalletClusterGraph({
    topHolders: [
      { address: "PoolVault1111111111111111111111111111111111", owner: "5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1", pct: 35.58, knownLabel: "Raydium Authority V4" },
      { address: "UserA11111111111111111111111111111111111111", owner: "UserA11111111111111111111111111111111111111", pct: 5.0, firstSeenSlot: 1000 },
      { address: "UserB11111111111111111111111111111111111111", owner: "UserB11111111111111111111111111111111111111", pct: 4.0, firstSeenSlot: 5000 }
    ]
  });
  assert.equal(bg.analyzedWalletCount, 2);
  assert.ok(bg.coverage && bg.coverage.timingCoveragePct === 100);
});

test("F06: Node Analyst Brief reads .signals.items, tokenStandard, transferFeeBps, and analyzedWalletCount accurately", () => {
  const rep = {
    identity: { mint: "MINT1", symbol: "WHOOPZEE", name: "WHOOPZEE" },
    mint: { tokenStandard: "Token-2022", isToken2022: true, accountBytes: 516, mintAuthority: null, freezeAuthority: null, extensions: [{ name: "TransferFeeConfig" }], extensionSummary: { transferFeeBps: 300 } },
    pools: { totalLiquidityUsd: 9000, poolCount: 1, totalVolume24hUsd: 4000 },
    holders: { topHolders: [], nonPoolTop10Pct: 22.5 },
    walletClusters: { verdict: "INDEPENDENT_PASS", analyzedWalletCount: 8, walletsWithFunder: 8, walletsWithTiming: 8, effectiveActorCount: 8, collapsePct: 0, hhiDelta: 0 },
    risk: { score: 75, tier: "CRITICAL" },
    lazorkitGuard: { decision: "BLOCK" },
    signals: { items: [{ id: "liquidity", state: "alert", title: "Thin liquidity", detail: "$9K" }] }
  };
  const brief = buildAnalystBrief(rep);
  assert.match(brief.facts[1].statement, /^Token-2022 \(516B raw\).*300bps/);
  assert.match(brief.facts[3].statement, /8 wallets inspected: no shared-funder/);
  assert.ok(brief.inferences.some((x) => x.includes("Active Risk Alerts (1)") && x.includes("Thin liquidity")));
  assert.ok(!brief.inferences.some((x) => x.includes("No critical alerts fired")));
});

test("F08: Browser RFC-4180 CSV parser handles quoted commas properly", () => {
  const { parseCsvRfc } = loadBrowserModule();
  const parsed = parseCsvRfc('token,timestamp,wallets,note\n"MINT,A",2026-12-20T00:00:00Z,W1;W2,"hello, ""world"""');
  assert.equal(parsed.records.length, 1);
  assert.equal(parsed.records[0].token, "MINT,A");
  assert.equal(parsed.records[0].note, 'hello, "world"');
});

test("F09: --mock refuses to fabricate a clean BONK report for live mint USDG", () => {
  assert.throws(() => buildMockInspectionReport("USDG"), /Unknown mock fixture/);
  assert.throws(() => buildMockInspectionReport("2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH"), /Unknown mock fixture/);
  const ok = buildMockInspectionReport("SOLC");
  assert.equal(ok.identity.symbol, "SOLC");
});

test("F10: Solscan v2 DeFi activity normalizer parses documented routers schema", () => {
  const res = aggregateTopTraders1h([
    {
      trans_id: "tx1",
      block_time: 1734900000,
      from_address: "Trader111",
      activity_type: "ACTIVITY_TOKEN_SWAP",
      routers: { token1: "So11111111111111111111111111111111111111112", token2: "TargetMint", value: 12500 }
    }
  ]);
  assert.equal(res.traders.length, 1);
  assert.equal(res.totalVolumeUsd, 12500);
  assert.equal(res.traders[0].address ?? res.traders[0].trader, "Trader111");
  assert.equal(res.traders[0].buyUsd ?? res.traders[0].volumeUsd, 12500);
});

test("F11: Browser & Node decode DefaultAccountState, NonTransferable, Pausable, PermissionedBurn, and 6-danger combo reaches BLOCK", () => {
  const { decodeMintBinary, buildSignals16, computeBrowserRisk, TOKEN_2022_ID } = loadBrowserModule();
  const key = Buffer.alloc(32, 5);
  const frozen = Buffer.from([2]);
  const paused = Buffer.concat([key, Buffer.from([1])]);
  const scaled = Buffer.alloc(56, 0);
  key.copy(scaled, 0);
  scaled.writeDoubleLE(1.5, 32);
  const confFee = Buffer.alloc(129, 0);
  key.copy(confFee, 0);
  confFee[64] = 1;

  const buf = buildT22Buf([
    { typeId: 6, payload: frozen },
    { typeId: 9, payload: Buffer.alloc(0) },
    { typeId: 26, payload: paused },
    { typeId: 28, payload: key },
    { typeId: 25, payload: scaled },
    { typeId: 16, payload: confFee }
  ]);
  const bm = decodeMintBinary(new Uint8Array(buf), TOKEN_2022_ID, 1122);
  const sigs = buildSignals16(bm, { totalLiquidityUsd: 200_000, vol24hUsd: 50_000, poolCount: 2, buys5m: 5, sells5m: 5, name: "Danger", symbol: "DNG" }, [], { verdict: "UNAVAILABLE", clusters: [], hasTelemetry: false, nodes: [] }, "DangerMint111111111111111111111111111111111");
  const { riskScore, guardDecision } = computeBrowserRisk(bm, sigs, { verdict: "UNAVAILABLE" });
  assert.equal(guardDecision, "BLOCK");
  assert.ok(riskScore >= 85, `Expected >=85 on 6-danger combo, got ${riskScore}`);

  // Truncated ConfidentialTransferFeeConfig (65B < 129B) emits decodeError in Node
  const truncBuf = buildT22Buf([{ typeId: 16, payload: Buffer.alloc(65, 1) }]);
  const nm = decodeMintAccount("TruncMint1111111111111111111111111111111111", truncBuf.toString("base64"), TOKEN_2022_ID);
  assert.ok(nm.extensions[0].decodeError);
});

test("F12 + F13 + F14: Guard rejects invalid params (400), /api/audit-signals enforces BODY_LIMITS.audit (413), MCP scan propagates error, CLI positional help works", async () => {
  assert.equal(parseCliArgs(["help"]).command, "help");
  assert.ok(BODY_LIMITS.audit > 0);
  assert.throws(() => evaluateLazorKitGuard({}, { action: "steal" }), GuardInputError);
  assert.throws(() => evaluateLazorKitGuard({}, { amountUsd: -5 }), GuardInputError);
  assert.throws(() => evaluateLazorKitGuard({}, { preset: "garbage" }), GuardInputError);

  const scanRes = await handleMcpRequest({ jsonrpc: "2.0", id: 202, method: "tools/call", params: { name: "solscope_scan_tokens", arguments: {} } }, { scanTokens: async () => ({ ok: false, error: "Upstream 429" }) });
  assert.equal(scanRes.result.isError, true);

  const server = createSolScopeServer();
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address();
  try {
    const big = JSON.stringify({ signalsCsv: "token,wallets\n" + "A,W1\n".repeat(70000) });
    const r413 = await fetch(`http://127.0.0.1:${port}/api/audit-signals`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: big
    });
    assert.equal(r413.status, 413);

    const r400 = await fetch(`http://127.0.0.1:${port}/api/lazorkit-guard?mint=SOLC&mock=1&action=steal&amountUsd=-1&preset=garbage`);
    assert.equal(r400.status, 400);
  } finally {
    await new Promise((r) => server.close(r));
  }
});
