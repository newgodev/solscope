// SolScope v1.4.5 — Live Mainnet Cabal & Token-2022 Threat Radar (Solscan Pro API v2).
// Scans live /v2.0/token/trending tokens through SolScope's full inspection + 2-hop CEX exclusion + creator-link pipeline.
// Strictly fail-closed when SOLSCAN_API_KEY is unset (never fabricates live mainnet radar hits).

import { VERSION } from "./version.js";
import { fetchSolscanTrendingTokens, hasSolscanApiKey } from "./solscan-client.js";
import { fetchBirdeyeTrendingTokens, hasBirdeyeApiKey } from "./birdeye-client.js";
import { inspectToken } from "./inspector.js";
import { buildTradeTicket } from "./trade-ticket.js";
import { canonicalJson, sha256Hex } from "./canonical.js";
import { sanitizeUntrustedText, TRUST_BOUNDARY_NOTICE } from "./report-utils.js";

const MOCK_RADAR_ITEMS = Object.freeze([
  {
    rank: 1,
    mint: "7xTaxTrapDemo11111111111111111111111111pump",
    symbol: "TAXC",
    name: "Token-2022 TaxTrap Demo (Synthetic Fixture)",
    riskScore: 86,
    riskTier: "CRITICAL",
    verdict: "BLOCK",
    isToken2022: true,
    activeFeeBps: 500,
    cabalVerdict: "CABAL_ALERT",
    collapsePct: 57.1,
    effectiveActorCount: 3,
    analyzedWalletCount: 7,
    excludedPublicFunderCount: 0,
    excludedPublicFunders: [],
    creatorLinked: true,
    isSerialCreator: true,
    creator: "MockCreator11111111111111111111111111111111",
    createTx: null,
    liquidityUsd: 8200,
    volume24hUsd: 210000,
    price24hChangePct: -68.5,
    topProofTx: null,
    headline: "Synthetic fixture: 500 bps Token-2022 tax + 5-wallet private-EOA cabal"
  },
  {
    rank: 2,
    mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
    symbol: "BONK",
    name: "Bonk (Synthetic Fixture)",
    riskScore: 10,
    riskTier: "LOW",
    verdict: "ALLOW",
    isToken2022: false,
    activeFeeBps: 0,
    cabalVerdict: "INCONCLUSIVE",
    collapsePct: 0,
    effectiveActorCount: 4,
    analyzedWalletCount: 4,
    excludedPublicFunderCount: 1,
    excludedPublicFunders: ["Binance 2"],
    creatorLinked: false,
    isSerialCreator: false,
    creator: null,
    createTx: null,
    liquidityUsd: 4850000,
    volume24hUsd: 24900000,
    price24hChangePct: 3.8,
    topProofTx: null,
    headline: "Synthetic fixture: clean SPL token, 0% tax, independent holders"
  }
]);

function round2(n) {
  return typeof n === "number" && Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

function summarizeReportForRadar(trendItem, report) {
  const mintInfo = report?.mint || {};
  const ext = mintInfo.extensionSummary || {};
  const clu = report?.walletClusters || {};
  const ticket = buildTradeTicket(report); const verdict = { verdict: ticket.verdict };
  const activeFeeBps = ext.hasActiveTransferFee ? Number(ext.transferFeeBps || 0) : 0;
  const excludedFunders = Array.isArray(clu.excludedPublicFunders) ? clu.excludedPublicFunders : [];
  const excludedWalletSum = excludedFunders.reduce((acc, x) => acc + Number(x.walletCount || 0), 0);
  const topCluster = clu.largestCluster || null;
  const topProofTx =
    (clu.creatorLink?.proofTxs && clu.creatorLink.proofTxs[0]) ||
    (topCluster?.wallets || topCluster?.members || []).find((m) => m.fundedByTx)?.fundedByTx ||
    (clu.nodes || []).find((n) => n.fundedByTx)?.fundedByTx ||
    clu.creatorLink?.createTx ||
    null;

  return {
    mint: sanitizeUntrustedText(trendItem.mint || "", 64),
    symbol: sanitizeUntrustedText(report?.identity?.symbol || trendItem.symbol || "UNKNOWN", 24) || "UNKNOWN",
    name: sanitizeUntrustedText(report?.identity?.name || trendItem.name || "Unknown Token", 64) || "Unknown Token",
    platform: (trendItem.platform || report?.signals?.platform?.id) ? sanitizeUntrustedText(String(trendItem.platform || report?.signals?.platform?.id), 32) : null,
    riskScore: report?.risk?.score ?? null,
    riskTier: sanitizeUntrustedText(String(report?.risk?.tier || "UNKNOWN"), 24) || "UNKNOWN",
    verdict: verdict.verdict,
    isToken2022: Boolean(mintInfo.isToken2022),
    activeFeeBps,
    cabalVerdict: sanitizeUntrustedText(String(clu.verdict || "UNAVAILABLE"), 32) || "UNAVAILABLE",
    collapsePct: round2(Number(clu.collapseRatio || 0) * 100) ?? 0,
    effectiveActorCount: clu.effectiveActorCount ?? null,
    analyzedWalletCount: clu.analyzedWalletCount ?? 0,
    excludedPublicFunderCount: excludedFunders.length,
    excludedPublicWalletCount: excludedWalletSum,
    excludedPublicFunders: excludedFunders.map((x) => sanitizeUntrustedText(x.label || x.funder || "", 48)),
    creatorLinked: Boolean(clu.creatorLink?.detected),
    isSerialCreator: Boolean(clu.creatorLink?.isSerialCreator),
    creator: clu.creatorLink?.creator ? sanitizeUntrustedText(String(clu.creatorLink.creator), 64) : null,
    createTx: clu.creatorLink?.createTx ? sanitizeUntrustedText(String(clu.creatorLink.createTx), 128) : null,
    liquidityUsd: round2(report?.pools?.topPoolLiquidityUsd ?? trendItem.liquidityUsd),
    volume24hUsd: round2(report?.pools?.totalVolume24hUsd ?? trendItem.volume24hUsd),
    price24hChangePct: round2(trendItem.price24hChangePct),
    quoteMode: (report?.slippage?.rows || []).some((r) => r.jupiterLive?.available) ? "live-jupiter" : "x*y=k-model",
    creatorFundedPdaCount: (clu.creatorLink?.creatorFundedPdas || []).length,
    birdeyeWashBotCount: report?.birdeye?.washMetrics?.washBotCount ?? null,
    birdeyeTop5VolPct: report?.birdeye?.washMetrics?.top5VolumeSharePct ?? null,
    liquidityDivergenceRatio: report?.crossCheck?.liquidityDivergenceRatio ?? null,
    topProofTx: topProofTx ? sanitizeUntrustedText(String(topProofTx), 128) : null,
    headline: sanitizeUntrustedText(clu.headline || report?.marketInsights?.plainSummary || verdict.verdict, 240)
  };
}

function threatPriority(item) {
  let p = Number(item.riskScore || 0);
  if (item.creatorLinked) p += 200;
  if (item.cabalVerdict === "CABAL_ALERT") p += 140;
  if (item.activeFeeBps > 0) p += 90;
  if (item.cabalVerdict === "COORDINATED_OBSERVATION") p += 50;
  if (item.isSerialCreator) p += 25;
  return p;
}

/**
 * Run Live Mainnet Cabal & Token-2022 Threat Radar.
 */
export async function runTrendingRadar({
  limit = 8,
  mock = false,
  enableLiveQuotes = false,
  rpcUrl,
  concurrency = 3,
  fetchTrending = fetchSolscanTrendingTokens,
  inspectFn = inspectToken
} = {}) {
  const rawLimit = limit === undefined || limit === null || limit === "" ? 8 : Number(limit);
  const safeLimit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(15, Math.floor(rawLimit))) : 8;
  const scannedAt = new Date().toISOString();

  if (mock) {
    const items = MOCK_RADAR_ITEMS.slice(0, safeLimit).map((x, idx) => ({ ...x, rank: idx + 1 }));
    const summary = {
      scannedCount: items.length,
      failedCount: 0,
      cabalAlerts: items.filter((x) => x.cabalVerdict === "CABAL_ALERT").length,
      creatorLinkedCount: items.filter((x) => x.creatorLinked).length,
      serialCreatorCount: items.filter((x) => x.isSerialCreator).length,
      taxTrapCount: items.filter((x) => x.activeFeeBps > 0).length,
      cexFalsePositivesFiltered: items.reduce((acc, x) => acc + Number(x.excludedPublicFunderCount || 0), 0),
      criticalOrBlockCount: items.filter((x) => x.verdict === "BLOCK" || x.riskTier === "CRITICAL").length
    };
    const core = { version: VERSION, sourceMode: "offline-mock", isMock: true, summary, items };
    return {
      ok: true,
      live: false,
      isMock: true,
      version: VERSION,
      sourceMode: "offline-mock",
      scannedAt,
      endpointsCalled: ["mock:/v2.0/token/trending"],
      summary,
      items,
      failures: [],
      untrustedFields: ["items[].symbol", "items[].name", "items[].headline", "items[].excludedPublicFunders", "failures[].symbol"],
      trustBoundary: TRUST_BOUNDARY_NOTICE,
      radarSha256: sha256Hex(canonicalJson(core))
    };
  }

  let trending = await fetchTrending({ limit: safeLimit });
  if ((!trending || !trending.ok) && fetchTrending === fetchSolscanTrendingTokens && !hasSolscanApiKey() && hasBirdeyeApiKey()) {
    trending = await fetchBirdeyeTrendingTokens({ limit: safeLimit });
  }
  if (!trending || !trending.ok) {
    return {
      ok: false,
      live: false,
      isMock: false,
      version: VERSION,
      sourceMode: "solscan-key-required",
      scannedAt,
      error: sanitizeUntrustedText(trending?.message || "Solscan Pro API v2 key is required for live trending radar.", 240),
      reason: sanitizeUntrustedText(trending?.reason || "SOLSCAN_API_KEY_REQUIRED", 80),
      endpointsCalled: [],
      summary: {
        scannedCount: 0,
        failedCount: 0,
        cabalAlerts: 0,
        creatorLinkedCount: 0,
        serialCreatorCount: 0,
        taxTrapCount: 0,
        cexFalsePositivesFiltered: 0,
        criticalOrBlockCount: 0
      },
      items: [],
      failures: []
    };
  }

  const seenMints = new Set();
  const targets = [];
  for (const item of trending.items || []) {
    if (!item?.mint || seenMints.has(item.mint)) continue;
    seenMints.add(item.mint);
    targets.push(item);
    if (targets.length >= safeLimit) break;
  }
  const results = [];
  const failures = [];
  const endpoints = new Set(
    (Array.isArray(trending.endpointsCalled) ? trending.endpointsCalled : ["solscan:/v2.0/token/trending"])
      .map((ep) => sanitizeUntrustedText(String(ep ?? ""), 128))
      .filter(Boolean)
  );
  let cursor = 0;

  async function worker() {
    while (cursor < targets.length) {
      const idx = cursor++;
      const t = targets[idx];
      let timer = null;
      try {
        const rep = await Promise.race([
          inspectFn(t.mint, { enableLiveQuotes, rpcUrl }),
          new Promise((_, rej) => {
            timer = setTimeout(() => rej(new Error("Radar per-token timeout (12s)")), 12000);
            timer.unref?.();
          })
        ]);
        for (const ep of rep?.telemetry?.endpointsCalled || []) {
          const cleanEp = sanitizeUntrustedText(String(ep ?? ""), 128);
          if (cleanEp) endpoints.add(cleanEp);
        }
        results.push(summarizeReportForRadar(t, rep));
      } catch (err) {
        failures.push({
          mint: sanitizeUntrustedText(String(t.mint || ""), 64),
          symbol: t.symbol ? sanitizeUntrustedText(String(t.symbol), 24) : null,
          error: sanitizeUntrustedText(String(err?.message || "inspection failed"), 200)
        });
      } finally {
        if (timer) clearTimeout(timer);
      }
    }
  }

  const workers = Array.from({ length: Math.max(1, Math.min(concurrency, targets.length || 1)) }, () => worker());
  await Promise.all(workers);

  results.sort((a, b) => threatPriority(b) - threatPriority(a) || String(a.mint).localeCompare(String(b.mint)));
  const items = results.map((item, i) => ({ rank: i + 1, ...item }));

  const summary = {
    scannedCount: items.length,
    failedCount: failures.length,
    cabalAlerts: items.filter((x) => x.cabalVerdict === "CABAL_ALERT").length,
    creatorLinkedCount: items.filter((x) => x.creatorLinked).length,
    serialCreatorCount: items.filter((x) => x.isSerialCreator).length,
    taxTrapCount: items.filter((x) => x.activeFeeBps > 0).length,
    cexFalsePositivesFiltered: items.reduce((acc, x) => acc + Number(x.excludedPublicFunderCount || 0), 0),
    criticalOrBlockCount: items.filter((x) => x.verdict === "BLOCK" || x.riskTier === "CRITICAL").length
  };
  const digestCore = { version: VERSION, sourceMode: "live-solscan-l2", scannedAt, summary, items };
  return {
    ok: true,
    live: true,
    isMock: false,
    version: VERSION,
    sourceMode: "live-solscan-l2",
    scannedAt,
    endpointsCalled: [...endpoints],
    summary,
    items,
    failures,
    untrustedFields: ["items[].symbol", "items[].name", "items[].headline", "items[].excludedPublicFunders", "failures[].symbol"],
    trustBoundary: TRUST_BOUNDARY_NOTICE,
    radarSha256: sha256Hex(canonicalJson(digestCore))
  };
}
