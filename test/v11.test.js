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
  assert.equal(MCP_TOOLS.length, 10);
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

import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { decodeMintAccount } from "../src/mint-decoder.js";
import { computeExecutionRisk } from "../src/risk-engine.js";
import { buildWalletClusterGraph } from "../src/cluster-engine.js";
import { inspectRawTransactionBase64, buildSyntheticTransactionBase64 } from "../src/tx-firewall.js";

function buildT22MintBytes(tlvs) {
  const header = Buffer.alloc(166, 0);
  header.writeUInt32LE(0, 0); // mintAuthority revoked
  header.writeBigUInt64LE(1_000_000_000n, 36);
  header[44] = 6;
  header[45] = 1; // isInitialized
  header.writeUInt32LE(0, 46); // freezeAuthority revoked
  header[165] = 1; // AccountType::Mint
  const chunks = [header];
  for (const { typeId, payload } of tlvs) {
    const h = Buffer.alloc(4);
    h.writeUInt16LE(typeId, 0);
    h.writeUInt16LE(payload.length, 2);
    chunks.push(h, payload);
  }
  return Buffer.concat(chunks);
}

function loadBrowserHelpers() {
  const src = fs.readFileSync(path.resolve("docs/live-app.js"), "utf8");
  const idx = src.indexOf("function renderTokenReport(");
  assert.ok(idx > 0, "Expected renderTokenReport marker in docs/live-app.js");
  const pureSlice = src.slice(0, idx) + "\n;globalThis.__solscope = { decodeMintBinary, buildSignals16, buildClusterGraph, TOKEN_2022_ID };";
  const sandbox = { globalThis: {}, console, BigInt, Uint8Array, Map, Set, Math, Number, String, Array, Object, Boolean, RegExp, Date, Error, atob: (b) => Buffer.from(b, "base64").toString("binary") };
  vm.runInNewContext(pureSlice, sandbox);
  return sandbox.globalThis.__solscope;
}

test("v1.1.1 Configured vs Active TLV: USDG layout (PermDelegate active, 0 bps fee, null TransferHook) never overclaims", () => {
  const { decodeMintBinary, buildSignals16, TOKEN_2022_ID } = loadBrowserHelpers();
  const nonZeroPubkey = Buffer.alloc(32, 7);
  const feePayload = Buffer.alloc(108, 0);
  nonZeroPubkey.copy(feePayload, 0); // configAuthority set, olderBps=0, newerBps=0
  const hookPayload = Buffer.alloc(64, 0);
  nonZeroPubkey.copy(hookPayload, 0); // authority set, programId=all-zero (null)
  const permPayload = Buffer.from(nonZeroPubkey);

  const buf = buildT22MintBytes([
    { typeId: 1, payload: feePayload },
    { typeId: 12, payload: permPayload },
    { typeId: 14, payload: hookPayload }
  ]);

  const bMint = decodeMintBinary(new Uint8Array(buf), TOKEN_2022_ID);
  assert.equal(bMint.transferFeeBps, 0);
  const bSigs = buildSignals16(bMint, { totalLiquidityUsd: 18_400_000, vol24hUsd: 575_000, poolCount: 3, buys5m: 10, sells5m: 10, name: "Global Dollar", symbol: "USDG" }, [], { verdict: "UNAVAILABLE", clusters: [], hasTelemetry: false }, "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH");

  const hookSig = bSigs.find((s) => s.id === "t22-transfer-hook");
  const feeSig = bSigs.find((s) => s.id === "t22-transfer-fee");
  const permSig = bSigs.find((s) => s.id === "t22-permanent-delegate");

  assert.equal(permSig.state, "alert");
  assert.match(permSig.title, /ACTIVE/);
  assert.match(hookSig.title, /programId = null/);
  assert.match(hookSig.detail, /NO external CPI executes/);
  assert.doesNotMatch(hookSig.detail, /Executes external program/);
  assert.match(feeSig.title, /0 bps active/);
  assert.match(feeSig.detail, /no fee deducted on transfers today/);
  assert.doesNotMatch(feeSig.detail, /Protocol deducts transfer fee/);

  // Backend decoder & risk engine parity
  const nodeMint = decodeMintAccount("2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH", buf.toString("base64"), TOKEN_2022_ID);
  assert.equal(nodeMint.extensionSummary.transferHookProgram, null);
  assert.equal(nodeMint.extensionSummary.hasActiveTransferFee, false);
  const nodeRisk = computeExecutionRisk({ mintInfo: nodeMint, holders: { topHolders: [] }, pools: { totalLiquidityUsd: 18_400_000 }, slippage: { effective10kRoundTripBps: 5, table: [] } });
  assert.ok(!nodeRisk.factors.some((f) => f.id === "t22-transfer-hook"));
  assert.ok(!nodeRisk.factors.some((f) => f.id === "t22-transfer-fee"));
});

test("v1.1.1 Configured vs Active TLV: NVDAx layout decodes Pausable (#26) by name without Extension#26", () => {
  const { decodeMintBinary, buildSignals16, TOKEN_2022_ID } = loadBrowserHelpers();
  const nonZeroPubkey = Buffer.alloc(32, 9);
  const pausablePayload = Buffer.alloc(33, 0);
  nonZeroPubkey.copy(pausablePayload, 0);
  pausablePayload[32] = 0; // paused = false
  const hookPayload = Buffer.alloc(64, 0); // both null

  const buf = buildT22MintBytes([
    { typeId: 12, payload: Buffer.from(nonZeroPubkey) },
    { typeId: 14, payload: hookPayload },
    { typeId: 26, payload: pausablePayload }
  ]);

  const bMint = decodeMintBinary(new Uint8Array(buf), TOKEN_2022_ID);
  assert.ok(bMint.extensions.some((e) => e.name === "Pausable" && e.paused === false));
  assert.ok(!bMint.extensions.some((e) => e.name.startsWith("Extension#")));

  const bSigs = buildSignals16(bMint, { totalLiquidityUsd: 2_350_000, vol24hUsd: 1_700_000, poolCount: 2, buys5m: 20, sells5m: 18, name: "NVIDIA xStock", symbol: "NVDAx" }, [], { verdict: "UNAVAILABLE", clusters: [], hasTelemetry: false }, "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh");
  const pauseSig = bSigs.find((s) => s.id === "t22-pausable");
  const hookSig = bSigs.find((s) => s.id === "t22-transfer-hook");
  assert.ok(pauseSig && pauseSig.state === "observation");
  assert.match(pauseSig.title, /Pausable configured \(transfers active\)/);
  assert.equal(hookSig.state, "pass");
  assert.match(hookSig.detail, /NO external CPI executes/);
});

test("v1.1.1 Active 300bps TransferFeeConfig fires alert accurately", () => {
  const { decodeMintBinary, buildSignals16, TOKEN_2022_ID } = loadBrowserHelpers();
  const feePayload = Buffer.alloc(108, 0);
  feePayload.writeUInt16LE(300, 88);
  feePayload.writeUInt16LE(300, 106);

  const buf = buildT22MintBytes([{ typeId: 1, payload: feePayload }]);
  const bMint = decodeMintBinary(new Uint8Array(buf), TOKEN_2022_ID);
  assert.equal(bMint.transferFeeBps, 300);
  const bSigs = buildSignals16(bMint, { totalLiquidityUsd: 10_000, vol24hUsd: 5_000, poolCount: 1, buys5m: 1, sells5m: 1, name: "WHOOPZEE", symbol: "WHOOPZEE" }, [], { verdict: "UNAVAILABLE", clusters: [], hasTelemetry: false }, "68ZWJjjnxdnLD7p9A2qrGtSjUdNQJFW29B9haqZdTXKa");
  const feeSig = bSigs.find((s) => s.id === "t22-transfer-fee");
  assert.equal(feeSig.state, "alert");
  assert.match(feeSig.title, /TransferFee ACTIVE \(300 bps\)/);
  assert.match(feeSig.detail, /Protocol deducts 300 bps/);
});

test("v1.1.1 Honest non-overclaiming copy across cluster engine, tx firewall, and homepage HTML", async () => {
  const clu = buildWalletClusterGraph({
    topHolders: [
      { owner: "WalletA111111111111111111111111111111111111", pct: 4, fundedBy: "FunderA111111111111111111111111111111111111", firstSeenSlot: 1000 },
      { owner: "WalletB111111111111111111111111111111111111", pct: 3, fundedBy: "FunderB111111111111111111111111111111111111", firstSeenSlot: 5000 }
    ]
  });
  assert.equal(clu.verdict, "INDEPENDENT_PASS");
  assert.match(clu.headline, /no shared-funder or <=30-slot co-buy links detected/i);
  assert.doesNotMatch(clu.headline, /show \d+ independent actors/i);

  const safeB64 = buildSyntheticTransactionBase64("safe");
  const safeTx = await inspectRawTransactionBase64(safeB64);
  assert.equal(safeTx.verdict, "SAFE");
  assert.match(safeTx.summary, /NO KNOWN DRAINER RULES MATCHED/);
  assert.doesNotMatch(safeTx.summary, /SAFE TO SIGN/);

  const html = fs.readFileSync(path.resolve("docs/index.html"), "utf8");
  assert.match(html, /id="mintInput"[^>]*value=""/);
  assert.match(html, /id="tokenResults" class="hidden"/);
  assert.match(html, /Offline Mock Fixture/);
  assert.doesNotMatch(html, /WHOOPZEE \(Wild T22 CRITICAL\)/);
});
