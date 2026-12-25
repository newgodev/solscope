// Comprehensive offline deterministic test suite for SolScope v0.6.0:
//   - 14-rule 5-state Signal Engine (missing data = unavailable, never 0 or pass)
//   - Unicode/RTL/fake-badge name-spoofing detection
//   - 5m dump detection, liquidity/MCap ratio, launchpad detection
//   - Zero-request holder exclusion math (Pool/DEX + CEX, fail-closed on unlabelled & team)
//   - Solscan aggregator trans_id deduplication (top traders 1h)
//   - Shared-funder insider cluster detection
//   - 1D/7D/30D historical trend summarization
//   - Wash-volume upgrade with trader_top_5_volume_pct_24h
//   - Offline ?mock=1 inspect + Launchpad Radar scanner (API, CLI, MCP)
//   - Fixed /api/badge/:mint.svg route + UI contract (zero innerHTML)

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { promisify } from "node:util";

import { parseCliArgs } from "../src/cli-args.js";
import { buildMockInspectionReport, inspectToken } from "../src/inspector.js";
import { analyzeWashVolume } from "../src/market-insights.js";
import { compactReportForMcp, handleMcpRequest, MCP_TOOLS } from "../src/mcp-server.js";
import { createSolScopeServer } from "../src/server.js";
import {
  aggregateTopTraders1h,
  classifyHolderExclusionTags,
  detectFundingClusters,
  detectLaunchpadPlatform,
  detectSuspiciousNameChars,
  evaluateScanCandidate,
  evaluateTokenSignals,
  recomputeHoldersWithFilters
} from "../src/signal-engine.js";
import { fetchNetworkPulse, scanTokens, summarizeHistoricalTrends } from "../src/solscan-client.js";
import { VERSION } from "../src/version.js";

const execFileAsync = promisify(execFile);

test("v0.6 name-spoofing: flags zero-width, RTL override, control chars, and fake checkmarks", () => {
  const clean = detectSuspiciousNameChars("Raydium", "RAY");
  assert.equal(clean.suspicious, false);
  assert.equal(clean.findings.length, 0);

  const rtl = detectSuspiciousNameChars("USD Coin \u200B\u2705", "USD\u202EC");
  assert.equal(rtl.suspicious, true);
  assert.ok(rtl.findings.some((f) => f.field === "symbol" && f.kind === "invisible-or-bidi"));
  assert.ok(rtl.findings.some((f) => f.field === "name" && f.kind === "fake-badge"));
});

test("v0.6 holder exclusion: zero-request Pool/DEX + CEX filtering stays fail-closed on unlabelled & team", () => {
  const holders = [
    { rank: 1, address: "Pool1", owner: "5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1", pct: 35, ownerType: "verified-protocol-pda", knownLabel: "Raydium AMM Pool" },
    { rank: 2, address: "Cex1", owner: "5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9", pct: 25, ownerType: "eoa-wallet", accountLabel: "Binance Hot Wallet", accountTags: ["cex"] },
    { rank: 3, address: "Team1", owner: "T1", pct: 18, ownerType: "eoa-wallet", accountLabel: "Team Pool Wallet", accountTags: ["pool", "team"] },
    { rank: 4, address: "Anon1", owner: "A1", pct: 12, ownerType: "eoa-wallet", accountLabel: null, accountTags: [] }
  ];

  // Team wallet must NEVER be excluded even if "pool" is in its label/tags
  const teamTag = classifyHolderExclusionTags(holders[2]);
  assert.equal(teamTag.isPoolOrDex, false);
  assert.equal(teamTag.isCex, false);

  const exclPoolsOnly = recomputeHoldersWithFilters(holders, { excludePools: true, excludeCex: false });
  assert.equal(exclPoolsOnly.excludedPoolCount, 1);
  assert.equal(exclPoolsOnly.excludedCexCount, 0);
  assert.equal(exclPoolsOnly.includedTop10Pct, 55);
  assert.equal(exclPoolsOnly.largestIncludedHolder.address, "Cex1");

  const exclBoth = recomputeHoldersWithFilters(holders, { excludePools: true, excludeCex: true });
  assert.equal(exclBoth.excludedPoolCount, 1);
  assert.equal(exclBoth.excludedCexCount, 1);
  assert.equal(exclBoth.includedTop10Pct, 30);
  assert.equal(exclBoth.largestIncludedHolder.address, "Team1");
});

test("v0.6 aggregator dedup: aggregateTopTraders1h deduplicates same trans_id keeping largest USD row", () => {
  const now = 1797800000;
  const acts = [
    // Same aggregator swap split across 3 rows — must count ONCE with max value $500
    { trans_id: "tx1", block_time: now - 300, from_address: "WalletA", value: 120, side: "buy" },
    { trans_id: "tx1", block_time: now - 300, from_address: "WalletA", value: 500, side: "buy" },
    { trans_id: "tx1", block_time: now - 300, from_address: "WalletA", value: 495, side: "buy" },
    { trans_id: "tx2", block_time: now - 120, from_address: "WalletB", value: 300, side: "sell" },
    { trans_id: "tx3", block_time: now - 60, from_address: "WalletA", value: 200, side: "sell" }
  ];
  const res = aggregateTopTraders1h(acts, 5);
  assert.equal(res.totalSwaps, 3);
  assert.equal(res.uniqueTraders, 2);
  assert.equal(res.totalVolumeUsd, 1000);
  assert.equal(res.traders[0].address, "WalletA");
  assert.equal(res.traders[0].swaps, 2);
  assert.equal(res.traders[0].volumeUsd, 700);
  assert.equal(res.traders[0].sharePct, 70);
  assert.equal(res.traders[1].address, "WalletB");
  assert.equal(res.traders[1].volumeUsd, 300);
});

test("v0.6 funding cluster & historical trend summarization", () => {
  const clusters = detectFundingClusters([
    { address: "5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1", owner: "5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1", pct: 30, ownerType: "verified-protocol-pda", fundedBy: "SameFunder" },
    { address: "Whale1", pct: 15, ownerType: "eoa-wallet", fundedBy: "SameFunder" },
    { address: "Whale2", pct: 12, ownerType: "eoa-wallet", fundedBy: "SameFunder" },
    { address: "Solo1", pct: 5, ownerType: "eoa-wallet", fundedBy: "OtherFunder" }
  ]);
  assert.equal(clusters.hasFunderData, true);
  assert.equal(clusters.clusters.length, 1);
  assert.equal(clusters.clusters[0].holderCount, 2);
  assert.equal(clusters.clusters[0].combinedPct, 27);

  const hist = summarizeHistoricalTrends(
    [
      { date: 1, num_holders: 1000, supply: 1_000_000, total_trade_volume: 100_000 },
      { date: 2, num_holders: 950, supply: 1_000_000, total_trade_volume: 90_000 },
      { date: 3, num_holders: 880, supply: 1_050_000, total_trade_volume: 15_000 },
      { date: 4, num_holders: 800, supply: 1_050_000, total_trade_volume: 10_000 }
    ],
    [
      { time: 1, close_price: 1.0 },
      { time: 2, close_price: 2.0 },
      { time: 3, close_price: 0.4 }
    ],
    "7D"
  );
  assert.equal(hist.window, "7D");
  assert.equal(Math.round(hist.holdersChangePct), -20);
  assert.equal(Math.round(hist.supplyChangePct), 5);
  assert.ok(hist.volumeRecentToEarlierRatio < 0.25);
  assert.equal(Math.round(hist.priceDrawdownPct), -80);
});

test("v0.6 5-state signals: missing data stays unavailable, young tokens mark 7D trends N/A, spoof/dump trigger alert", () => {
  const nowMs = Date.now();
  const sig = evaluateTokenSignals({
    identity: { name: "Fake\u200BUSD", symbol: "USD\u202EC", mcapUsd: 200_000 },
    mintInfo: { mint: "9xTest1111111111111111111111111111111111pump", mintAuthority: null, freezeAuthority: null, isNativeWrappedSol: false },
    holders: { source: "unavailable", topHolders: [] },
    pools: {
      totalLiquidityUsd: 8000,
      topPools: [{ dexId: "pumpswap", buys5m: 5, sells5m: 20, priceChange5m: -55, pairCreatedAt: nowMs - 3 * 3600 * 1000 }]
    },
    solscan: null,
    nowMs
  });

  const byId = Object.fromEntries(sig.items.map((x) => [x.id, x]));
  assert.equal(byId["mint-authority"].state, "pass");
  assert.equal(byId["name-spoofing"].state, "alert");
  assert.equal(byId["liquidity"].state, "alert");
  assert.equal(byId["dump-5m"].state, "alert");
  assert.equal(byId["token-age"].state, "observation");
  assert.equal(byId["launchpad-platform"].state, "observation");
  assert.equal(byId["top-holder"].state, "unavailable");
  assert.equal(byId["top-traders"].state, "unavailable");
  assert.equal(byId["holders-trend"].state, "not_applicable");
  assert.equal(byId["price-trend"].state, "not_applicable");
  assert.equal(sig.totalCount, 16);
});

test("v0.6 wash-volume upgrade: incorporates Solscan traderTop5VolumePct24h", () => {
  const res = analyzeWashVolume(
    {
      totalLiquidityUsd: 120_000,
      totalVolume24hUsd: 240_000,
      topPoolLiquidityUsd: 90_000,
      topPools: [{ dexId: "raydium", liquidityUsd: 90_000, buys24h: 30, sells24h: 30 }]
    },
    { traderTop5VolumePct24h: 99.4 }
  );
  assert.equal(res.traderTop5VolumePct24h, 99.4);
  assert.ok(res.score >= 45);
  assert.ok(res.signals.some((s) => s.includes("Top 5 wallets")));
});

test("v0.6 mock inspect & scanTokens run deterministically through full pipeline", async () => {
  const washReport = await inspectToken("SOLC", { mock: true });
  assert.equal(washReport.toolVersion, VERSION);
  assert.equal(washReport.mockMode, true);
  assert.equal(washReport.signals.counts.alert >= 4, true);
  assert.equal(washReport.marketInsights.washVolume.traderTop5VolumePct24h, 99.42);
  assert.equal(washReport.lazorkitGuard.decision, "BLOCK");
  assert.ok(washReport.solscan.topTraders1h.traders.length >= 3);

  const bonkReport = buildMockInspectionReport("BONK");
  assert.equal(bonkReport.signals.counts.alert, 0);
  assert.equal(bonkReport.solscan.history.window, "30D");

  const scanAll = await scanTokens({ mock: true, platform: "all", minLiquidity: 5000, minVolume24h: 10000 });
  assert.equal(scanAll.ok, true);
  assert.equal(scanAll.mode, "mock-demo");
  assert.equal(scanAll.totalMatched, 5);

  const scanPump = await scanTokens({ mock: true, platform: "pumpfun", minLiquidity: 10000, minVolume24h: 10000 });
  assert.equal(scanPump.totalMatched, 1);
  assert.equal(scanPump.results[0].symbol, "GOONM");

  const pulse = await fetchNetworkPulse({ mock: true });
  assert.equal(pulse.ok, true);
  assert.equal(pulse.epoch, 1112);

  assert.equal(detectLaunchpadPlatform({ mint: "abc123pump" }).id, "pumpfun");
  const evalRow = evaluateScanCandidate({ mint: "x", symbol: "T", name: "Test", liquidityUsd: 500, volume24hUsd: 100 });
  assert.ok(evalRow.alerts.includes("Thin liquidity"));
});

test("v0.6 HTTP API: /api/scan, /api/network-pulse, /api/inspect?mock=1, and fixed /api/badge/:mint.svg", async () => {
  const server = createSolScopeServer({
    inspectToken: async (m, opts) => buildMockInspectionReport(m || "BONK")
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;
  try {
    const scanRes = await fetch(`${base}/api/scan?platform=pumpfun&minLiquidity=5000&minVolume24h=10000&mock=1`);
    assert.equal(scanRes.status, 200);
    const scanJson = await scanRes.json();
    assert.equal(scanJson.totalMatched, 2);

    const badPlat = await fetch(`${base}/api/scan?platform=evil`);
    assert.equal(badPlat.status, 400);

    const ssrfScan = await fetch(`${base}/api/scan?rpc=http://169.254.169.254`);
    assert.equal(ssrfScan.status, 400);

    const pulseRes = await fetch(`${base}/api/network-pulse?mock=1`);
    assert.equal(pulseRes.status, 200);
    const pulseJson = await pulseRes.json();
    assert.equal(pulseJson.ok, true);

    const mockInspect = await fetch(`${base}/api/inspect?mint=SOLC&mock=1`);
    assert.equal(mockInspect.status, 200);
    const mockJson = await mockInspect.json();
    assert.equal(mockJson.identity.symbol, "SOLC");
    assert.ok(mockJson.signals.totalCount === 16);

    const badgeRes = await fetch(`${base}/api/badge/BONK.svg`);
    assert.equal(badgeRes.status, 200);
    const svgText = await badgeRes.text();
    assert.ok(svgText.includes("<svg") && svgText.includes("BONK"));
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test("v0.6 CLI parser, CLI E2E mock scan, and MCP solscope_scan_tokens tool", async () => {
  const parsed = parseCliArgs(["scan", "--platform", "pumpfun", "--min-liq", "8000", "--min-vol", "20000", "--limit", "10", "--mock", "--json"]);
  assert.deepEqual(
    [parsed.command, parsed.platform, parsed.minLiquidity, parsed.minVolume24h, parsed.limit, parsed.mock, parsed.format],
    ["scan", "pumpfun", 8000, 20000, 10, true, "json"]
  );

  const { stdout } = await execFileAsync(process.execPath, ["bin/solscope.js", "scan", "--mock", "--json"], {
    cwd: new URL("..", import.meta.url)
  });
  const cliScan = JSON.parse(stdout);
  assert.equal(cliScan.ok, true);
  assert.equal(cliScan.totalMatched, 5);

  assert.equal(MCP_TOOLS.length, 10);
  assert.ok(MCP_TOOLS.some((t) => t.name === "solscope_scan_tokens"));

  const mcpScan = await handleMcpRequest({
    jsonrpc: "2.0",
    id: 9,
    method: "tools/call",
    params: { name: "solscope_scan_tokens", arguments: { platform: "all", mock: true, limit: 5 } }
  });
  const parsedMcp = JSON.parse(mcpScan.result.content[0].text);
  assert.equal(parsedMcp.mode, "mock-demo");
  assert.equal(parsedMcp.matched, 5);

  const brief = compactReportForMcp(buildMockInspectionReport("SOLC"));
  assert.ok(brief.sig && brief.sig.a >= 4);
  assert.equal(brief.mkt.top5TradersPct, 99.42);
});

test("v0.6 UI contract: pinned v0.6 DOM IDs present and zero innerHTML sinks", async () => {
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const js = await readFile(new URL("../public/app.js", import.meta.url), "utf8");

  for (const id of [
    "tabScan",
    "scanSearchPanel",
    "scanResult",
    "signalsPanel",
    "signalsCounts",
    "signalsGrid",
    "excludePoolsToggle",
    "excludeCexToggle",
    "mockModeToggle",
    "networkPulseText",
    "topTradersBody",
    "historyTrendsBody"
  ]) {
    assert.ok(html.includes(`id="${id}"`), `public/index.html missing id="${id}"`);
    assert.ok(js.includes(`"${id}"`), `public/app.js does not wire "${id}"`);
  }

  for (const forbidden of ["inner" + "HTML", "outer" + "HTML", "insertAdjacent" + "HTML", "document." + "write"]) {
    assert.equal(js.includes(forbidden), false, `public/app.js must never contain ${forbidden}`);
  }
});
