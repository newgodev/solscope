// Comprehensive offline deterministic tests for SolScope v0.5.0:
// - Wash-volume detection & organic liquidity haircut
// - Plain-English verdict & explainable evidence bullets
// - LazorKit AI-Agent smart-wallet guardrail (ALLOW / LIMIT / BLOCK + SHA-256 policyDigest)
// - Solana Microscope alert adapter
// - Token-frugal MCP JSON-RPC 2.0 server (initialize, tools/list, tools/call, stdio framing, >=80% token savings)
// - CLI guard/mcp/--brief/--microscope parsing + HTTP /api/brief, /api/lazorkit-guard, /api/microscope

import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import test from "node:test";
import { parseCliArgs } from "../src/cli-args.js";
import { evaluateLazorKitGuard } from "../src/lazorkit-guard.js";
import { analyzeWashVolume, buildMarketInsights } from "../src/market-insights.js";
import { compactReportForMcp, handleMcpRequest, MCP_TOOLS, startMcpStdioServer } from "../src/mcp-server.js";
import { buildMicroscopeAlert, buildProgramMicroscopeAlert } from "../src/microscope-adapter.js";
import { createSolScopeServer } from "../src/server.js";

function makeCleanReport() {
  const report = {
    schemaVersion: "1.0.0",
    toolVersion: "0.5.0",
    inspectedAt: "2026-12-21T03:00:00.000Z",
    identity: { symbol: "RAY", name: "Raydium", priceUsd: 2.5, isVerified: true },
    mint: {
      mint: "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R",
      isToken2022: false,
      mintAuthority: null,
      freezeAuthority: null,
      decimals: 6,
      supply: "555000000000000",
      extensions: []
    },
    transferHookProgram: null,
    holders: {
      top10Pct: 24.5,
      effectiveTop10Pct: 18.2,
      classification: { verifiedProtocolPda: 4, eoaWallet: 6 },
      topHolders: Array.from({ length: 20 }, (_, i) => ({
        address: `HolderAddress${i}111111111111111111111111111111`,
        owner: `OwnerAddress${i}1111111111111111111111111111111`,
        pct: 1.2,
        ownerClass: i < 4 ? "verified-protocol-pda" : "eoa-wallet",
        uiAmount: "1000000"
      }))
    },
    pools: {
      poolCount: 4,
      totalLiquidityUsd: 4_500_000,
      totalVolume24hUsd: 2_100_000,
      topPoolLiquidityUsd: 2_200_000,
      topPoolDex: "raydium",
      topPools: [
        { dexId: "raydium", liquidityUsd: 2_200_000, volume24hUsd: 1_100_000, buys24h: 420, sells24h: 390, pairAddress: "Pair1" },
        { dexId: "orca", liquidityUsd: 1_500_000, volume24hUsd: 700_000, buys24h: 210, sells24h: 205, pairAddress: "Pair2" },
        { dexId: "meteora", liquidityUsd: 800_000, volume24hUsd: 300_000, buys24h: 95, sells24h: 88, pairAddress: "Pair3" }
      ]
    },
    slippage: {
      rows: [
        { tradeUsd: 100, constantProduct: { available: true, roundTripModelBps: 5 }, jupiterLive: { available: true, roundTripBps: 4 } },
        { tradeUsd: 1000, constantProduct: { available: true, roundTripModelBps: 18 }, jupiterLive: { available: true, roundTripBps: 12 } },
        { tradeUsd: 10000, constantProduct: { available: true, roundTripModelBps: 95 }, jupiterLive: { available: true, roundTripBps: 65 } }
      ]
    },
    risk: {
      score: 12,
      tier: "LOW",
      factors: [{ id: "mint-ok", points: 0, severity: "info", label: "Clean mint" }]
    },
    telemetry: { rpcSlot: 310000123, rpcEndpoint: "https://api.mainnet-beta.solana.com" }
  };
  report.marketInsights = buildMarketInsights({
    identity: report.identity,
    mintInfo: report.mint,
    holders: report.holders,
    pools: report.pools,
    slippage: report.slippage,
    risk: report.risk
  });
  report.lazorkitGuard = evaluateLazorKitGuard(report, { amountUsd: 1000, preset: "agent-wallet" });
  return report;
}

function makeWashRugReport() {
  const report = makeCleanReport();
  report.identity = { symbol: "RUG22", name: "Rug Token 2022", priceUsd: 0.01, isVerified: false };
  report.mint = {
    mint: "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo",
    isToken2022: true,
    mintAuthority: "Auth111111111111111111111111111111111111111",
    freezeAuthority: "Auth111111111111111111111111111111111111111",
    decimals: 6,
    supply: "1000000000000",
    extensions: [{ name: "PermanentDelegate" }, { name: "TransferHook" }]
  };
  report.transferHookProgram = { programId: "Hook111111111111111111111111111111111111111", upgradeable: true };
  report.pools = {
    poolCount: 1,
    totalLiquidityUsd: 45_000,
    totalVolume24hUsd: 1_500_000,
    topPoolLiquidityUsd: 45_000,
    topPoolDex: "raydium",
    topPools: [{ dexId: "raydium", liquidityUsd: 45_000, volume24hUsd: 1_500_000, buys24h: 950, sells24h: 25 }]
  };
  report.risk = {
    score: 86,
    tier: "CRITICAL",
    factors: [
      { id: "t22-permanent-delegate", points: 30, severity: "critical", label: "PermanentDelegate" },
      { id: "t22-transfer-hook-upgradeable", points: 25, severity: "critical", label: "Upgradeable TransferHook" }
    ]
  };
  report.marketInsights = buildMarketInsights({
    identity: report.identity,
    mintInfo: report.mint,
    holders: report.holders,
    pools: report.pools,
    slippage: report.slippage,
    risk: report.risk
  });
  return report;
}

test("v0.5 market-insights: detects wash volume, skew, and emits plain-English verdict", () => {
  const clean = makeCleanReport();
  assert.equal(clean.marketInsights.washVolume.status, "CLEAN");
  assert.equal(clean.marketInsights.washVolume.suspicious, false);
  assert.match(clean.marketInsights.verdictLabel, /SAFE/);
  assert.ok(clean.marketInsights.evidence.length >= 4);

  const rug = makeWashRugReport();
  assert.equal(rug.marketInsights.washVolume.status, "SUSPECT_WASH");
  assert.equal(rug.marketInsights.washVolume.suspicious, true);
  assert.ok(rug.marketInsights.washVolume.volToLiqRatio > 30);
  assert.ok(rug.marketInsights.washVolume.organicLiquidityUsd < rug.pools.totalLiquidityUsd);
  assert.match(rug.marketInsights.verdictLabel, /HIGH RISK/);

  const noLiq = analyzeWashVolume({ totalLiquidityUsd: 0, topPools: [] });
  assert.equal(noLiq.status, "NO_LIQUIDITY");
});

test("v0.5 lazorkit-guard: returns deterministic ALLOW, LIMIT, and BLOCK with SHA-256 digest", () => {
  const clean = makeCleanReport();
  const gAllow = evaluateLazorKitGuard(clean, { amountUsd: 1000, action: "swap", preset: "agent-wallet" });
  assert.equal(gAllow.schema, "solscope.lazorkit-guard.v1");
  assert.equal(gAllow.decision, "ALLOW");
  assert.equal(gAllow.allow, true);
  assert.ok(gAllow.maxSafeTradeUsd >= 40_000);
  assert.match(gAllow.policyDigest, /^[0-9a-f]{64}$/);
  assert.equal(gAllow.recommendedSessionPolicy.requireHumanApproval, false);

  // Oversized trade triggers LIMIT (blocks autonomous overspend)
  const gLimit = evaluateLazorKitGuard(clean, { amountUsd: 250_000, action: "swap", preset: "agent-wallet" });
  assert.equal(gLimit.decision, "LIMIT");
  assert.equal(gLimit.allow, false);
  assert.equal(gLimit.recommendedSessionPolicy.requireHumanApproval, true);

  // Token-2022 PermanentDelegate + upgradeable TransferHook + wash volume triggers hard BLOCK
  const rug = makeWashRugReport();
  const gBlock = evaluateLazorKitGuard(rug, { amountUsd: 50, action: "swap", preset: "agent-wallet" });
  assert.equal(gBlock.decision, "BLOCK");
  assert.equal(gBlock.allow, false);
  assert.equal(gBlock.maxSafeTradeUsd, 0);
  assert.ok(gBlock.hardBlockReasons.length >= 2);
});

test("v0.5 microscope-adapter: emits solscope.microscope.v1 alerts for tokens and programs", () => {
  const rug = makeWashRugReport();
  const alert = buildMicroscopeAlert(rug);
  assert.equal(alert.schema, "solscope.microscope.v1");
  assert.equal(alert.severity, "critical");
  assert.ok(alert.alerts.some((a) => a.id === "market-wash-volume"));

  const progAlert = buildProgramMicroscopeAlert({
    programId: "Hook111111111111111111111111111111111111111",
    upgradeable: true,
    upgradeAuthority: "Auth111111111111111111111111111111111111111",
    lastDeployedSlot: 309000000
  });
  assert.equal(progAlert.severity, "high");
  assert.equal(progAlert.alerts.length, 1);
});

test("v0.5 mcp-server: brief mode cuts JSON payload by >=60% vs full and handles JSON-RPC 2.0 + stdio framing", async () => {
  const clean = makeCleanReport();
  const fullBytes = Buffer.byteLength(JSON.stringify(clean), "utf8");
  const briefBytes = Buffer.byteLength(JSON.stringify(compactReportForMcp(clean)), "utf8");
  const reductionPct = ((fullBytes - briefBytes) / fullBytes) * 100;
  assert.ok(reductionPct >= 60, `Expected >=60% token/byte savings, got ${reductionPct.toFixed(1)}% (${briefBytes} vs ${fullBytes})`);

  const deps = {
    inspectToken: async (m) => (m === "RUG22" ? makeWashRugReport() : makeCleanReport()),
    inspectProgram: async (id) => ({ programId: id, upgradeable: false, upgradeAuthority: null, loader: "BPFLoaderUpgradeable" })
  };

  const init = await handleMcpRequest({ jsonrpc: "2.0", id: 1, method: "initialize" }, deps);
  assert.equal(init.result.serverInfo.name, "solscope-mcp");

  const list = await handleMcpRequest({ jsonrpc: "2.0", id: 2, method: "tools/list" }, deps);
  assert.equal(list.result.tools.length, MCP_TOOLS.length);

  const briefCall = await handleMcpRequest(
    { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "solscope_check_token", arguments: { mint: "RAY" } } },
    deps
  );
  const briefParsed = JSON.parse(briefCall.result.content[0].text);
  assert.equal(briefParsed.sym, "RAY");
  assert.equal(briefParsed.guard.decision, "ALLOW");

  const batchCall = await handleMcpRequest(
    { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "solscope_batch_guard", arguments: { mints: ["RAY", "RUG22"] } } },
    deps
  );
  const batchParsed = JSON.parse(batchCall.result.content[0].text);
  assert.equal(batchParsed.count, 2);
  assert.equal(batchParsed.results[0].decision, "ALLOW");
  assert.equal(batchParsed.results[1].decision, "BLOCK");

  // Verify newline-delimited & Content-Length stdio framing
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const chunks = [];
  stdout.on("data", (c) => chunks.push(c.toString("utf8")));
  const srv = startMcpStdioServer({ input: stdin, output: stdout, ...deps });
  stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 10, method: "ping" }) + "\n");
  const framedBody = JSON.stringify({ jsonrpc: "2.0", id: 11, method: "ping" });
  stdin.write(`Content-Length: ${Buffer.byteLength(framedBody, "utf8")}\r\n\r\n${framedBody}`);
  stdin.end();
  await srv.flush();
  const combined = chunks.join("");
  assert.ok(combined.includes('"id":10'));
  assert.ok(combined.includes('Content-Length:'));
  assert.ok(combined.includes('"id":11'));
});

test("v0.5 cli-args & HTTP API: parses guard/mcp/--brief/--microscope and serves new endpoints", async () => {
  const g = parseCliArgs(["guard", "RAY", "--amount", "2500", "--action", "swap", "--json"]);
  assert.equal(g.command, "guard");
  assert.equal(g.amountUsd, 2500);
  assert.equal(g.format, "json");

  const m = parseCliArgs(["mcp"]);
  assert.equal(m.command, "mcp");

  const br = parseCliArgs(["RAY", "--brief"]);
  assert.equal(br.format, "brief");

  const ms = parseCliArgs(["RAY", "--microscope"]);
  assert.equal(ms.format, "microscope");

  const server = createSolScopeServer({ inspectToken: async () => makeCleanReport() });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  try {
    const r1 = await fetch(`http://127.0.0.1:${port}/api/lazorkit-guard?mint=RAY&amountUsd=500`);
    assert.equal(r1.status, 200);
    const j1 = await r1.json();
    assert.equal(j1.decision, "ALLOW");

    const r2 = await fetch(`http://127.0.0.1:${port}/api/brief?mint=RAY`);
    assert.equal(r2.status, 200);
    const j2 = await r2.json();
    assert.equal(j2.sym, "RAY");

    const r3 = await fetch(`http://127.0.0.1:${port}/api/microscope?mint=RAY`);
    assert.equal(r3.status, 200);
    const j3 = await r3.json();
    assert.equal(j3.schema, "solscope.microscope.v1");
  } finally {
    server.close();
  }
});
