// Comprehensive deterministic test suite for SolScope v1.1.0:
// - Zero-dependency server-side Birdeye Data API hybrid client (timeout, cache, zero-key degrade, provenance)
// - Cross-source liquidity divergence & raw RPC rescue of indexer-omitted mintAuthority/freezeAuthority
// - Custodial/Exchange wallet separation (Binance/Robinhood/AMM omnibus wallets)
// - Line-by-Line Auditable AI Research Analyst Brief (facts + timestamps vs inferences vs missing data)
// - 8th focused MCP tool (solscope_research_brief) & HTTP GET /api/analyst

import assert from "node:assert/strict";
import test from "node:test";
import {
  buildMockBirdeyeBundle,
  clearBirdeyeCache,
  detectSourceDivergence,
  fetchBirdeyeMultiPrice,
  fetchBirdeyeTokenBundle
} from "../src/birdeye-client.js";
import { buildAnalystBrief, classifyCustodialHolders } from "../src/analyst-brief.js";
import { inspectToken } from "../src/inspector.js";
import { handleMcpRequest, MCP_TOOLS } from "../src/mcp-server.js";
import { createSolScopeServer } from "../src/server.js";

test("v1.1 Birdeye client degrades cleanly with zero API key", async () => {
  const saved = process.env.BIRDEYE_API_KEY;
  delete process.env.BIRDEYE_API_KEY;
  try {
    const res = await fetchBirdeyeTokenBundle("2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo");
    assert.equal(res.enabled, false);
    assert.equal(res.mode, "zero-key");
    assert.equal(res.overview, null);
    assert.deepEqual(res.endpointsCalled, []);
  } finally {
    if (saved !== undefined) process.env.BIRDEYE_API_KEY = saved;
  }
});

test("v1.1 Birdeye hybrid client fetches overview/security/holders/traders with provenance and caches", async () => {
  clearBirdeyeCache();
  let calls = 0;
  const mockFetch = async (url, init) => {
    calls += 1;
    assert.equal(init.headers["X-API-KEY"], "test-server-key");
    assert.equal(init.headers["x-chain"], "solana");
    if (url.includes("token_overview")) {
      return { ok: true, status: 200, json: async () => ({ success: true, data: { symbol: "TEST", name: "Test", price: 1.25, liquidity: 250000, mc: 5000000, v24hUSD: 900000, holder: 3200 } }) };
    }
    if (url.includes("token_security")) {
      return { ok: true, status: 200, json: async () => ({ success: true, data: { creatorPercentage: 0.01, top10HolderPercent: 0.28, freezeAuthority: null, mintAuthority: null, isToken2022: true, transferFeeEnable: true } }) };
    }
    if (url.includes("token/holder")) {
      return { ok: true, status: 200, json: async () => ({ success: true, data: { items: [{ owner: "Robinhood11111111111111111111111111111111111", ui_amount: 1000, percentage: 11.2, label: "Robinhood Deposit" }] } }) };
    }
    if (url.includes("top_traders")) {
      return { ok: true, status: 200, json: async () => ({ success: true, data: { items: [{ owner: "Trd11111111111111111111111111111111111111111", volume: 55000, volumeBuy: 30000, volumeSell: 25000, trade: 9 }] } }) };
    }
    return { ok: true, status: 200, json: async () => ({ success: true, data: {} }) };
  };

  const b1 = await fetchBirdeyeTokenBundle("So11111111111111111111111111111111111111112", { apiKey: "test-server-key", fetchImpl: mockFetch });
  assert.equal(b1.enabled, true);
  assert.equal(b1.overview.liquidityUsd, 250000);
  assert.equal(b1.holders.length, 1);
  assert.equal(b1.topTraders24h.length, 1);
  assert.equal(b1.provenance.length, 4);
  assert.ok(b1.provenance.every((p) => typeof p.fetchedAt === "string" && p.fetchedAt.includes("T")));
  assert.equal(calls, 4);

  // Second call hits 30s TTL cache (0 additional network requests)
  const b2 = await fetchBirdeyeTokenBundle("So11111111111111111111111111111111111111112", { apiKey: "test-server-key", fetchImpl: mockFetch });
  assert.equal(calls, 4);
  assert.equal(b2.overview.liquidityUsd, 250000);

  // Batch multi_price helper
  const mp = await fetchBirdeyeMultiPrice(["MintA", "MintB"], { apiKey: "test-server-key", fetchImpl: mockFetch });
  assert.equal(mp.ok, true);
  assert.equal(mp.endpoint, "birdeye:/defi/multi_price");
});

test("v1.1 detectSourceDivergence flags liquidity mismatch and raw RPC rescue of omitted mintAuthority", () => {
  const be = buildMockBirdeyeBundle();
  const res = detectSourceDivergence({
    mintInfo: { mintAuthority: "ActiveMintAuth111111111111111111111111111111", freezeAuthority: null },
    pools: { totalLiquidityUsd: 25_000 }, // 5.8x lower than Birdeye's 145,000
    birdeye: be,
    solscan: null
  });
  assert.equal(res.conservativeLiquidityUsd, 25_000);
  assert.ok(res.liquidityDivergenceRatio >= 5.5);
  assert.ok(res.findings.some((f) => f.id === "liquidity-source-divergence"));
  assert.ok(res.findings.some((f) => f.id === "rpc-rescued-mint-authority"));
});

test("v1.1 classifyCustodialHolders separates exchange/AMM omnibus wallets from whales", () => {
  const { custodial, nonCustodial } = classifyCustodialHolders([
    { owner: "RH1", sharePct: 11.4, label: "Robinhood Deposit" },
    { owner: "BN1", sharePct: 9.2, label: "Binance Hot Wallet" },
    { owner: "WH1", sharePct: 4.5, label: null }
  ]);
  assert.equal(custodial.length, 2);
  assert.equal(nonCustodial.length, 1);
  assert.equal(nonCustodial[0].owner, "WH1");
});

test("v1.1 buildAnalystBrief produces cited facts, separated inferences, missing-data ledger & non-advice disclaimer", async () => {
  const report = await inspectToken("wash", { mock: true });
  const brief = report.analystBrief || buildAnalystBrief(report);
  assert.equal(brief.schema, "solscope.analyst-brief.v1");
  assert.ok(brief.facts.length >= 4);
  assert.ok(brief.facts.every((f) => f.source && f.fetchedAt));
  assert.ok(brief.inferences.length >= 1);
  assert.ok(Array.isArray(brief.missing));
  assert.ok(brief.markdown.includes("## 1. Observed On-Chain Facts"));
  assert.ok(brief.markdown.includes("## 2. Risk Inference"));
  assert.ok(brief.markdown.includes("## 3. What Could Not Be Verified"));
  assert.ok(brief.markdown.toLowerCase().includes("not financial"));
});

test("v1.1 MCP exposes 8 focused tools including solscope_research_brief (JSON & Markdown)", async () => {
  assert.equal(MCP_TOOLS.length, 8);
  assert.ok(MCP_TOOLS.some((t) => t.name === "solscope_research_brief"));

  const resJson = await handleMcpRequest({
    jsonrpc: "2.0",
    id: 81,
    method: "tools/call",
    params: { name: "solscope_research_brief", arguments: { mint: "wash", mock: true } }
  });
  const parsed = JSON.parse(resJson.result.content[0].text);
  assert.equal(parsed.schema, "solscope.analyst-brief.v1");
  assert.ok(parsed.facts.length >= 4);

  const resMd = await handleMcpRequest({
    jsonrpc: "2.0",
    id: 82,
    method: "tools/call",
    params: { name: "solscope_research_brief", arguments: { mint: "wash", mock: true, format: "markdown" } }
  });
  assert.ok(resMd.result.content[0].text.includes("# SolScope Research Analyst Brief:"));
});

test("v1.1 HTTP server exposes GET /api/analyst with provenance-stamped brief", async () => {
  const server = createSolScopeServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/analyst?mint=wash&mock=1`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.schema, "solscope.analyst-brief.v1");
    assert.ok(body.facts.length >= 4);
    assert.ok(typeof body.markdown === "string" && body.markdown.includes("Observed On-Chain Facts"));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
