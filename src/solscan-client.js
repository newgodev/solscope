// SolScope v0.6.0 — Zero-Dependency Solscan Pro API v2.0 Hybrid Client & Launchpad Radar Scanner
// Security discipline (from Superteam VN x Solscan workshop):
//   - SOLSCAN_API_KEY lives strictly in server-side env, NEVER exposed to browsers or returned in JSON.
//   - A failed optional Solscan request never aborts core on-chain RPC inspection; unavailable signals stay honest.
//   - Supports 3 transparent modes:
//       1. "hybrid-solscan" (SOLSCAN_API_KEY configured: RPC raw binary + Solscan Pro API v2 enrichment)
//       2. "zero-key-live"  (No API key needed: Solana RPC + DexScreener + Raydium + Jupiter + RugCheck)
//       3. "mock-demo"      (?mock=1 offline fixtures passing through the exact same signal/risk/policy rules)

import { fetchDexScreenerRecentSolanaTokens } from "./market-client.js";
import { fetchEpochInfo } from "./rpc-client.js";
import { aggregateTopTraders1h, detectLaunchpadPlatform, evaluateScanCandidate } from "./signal-engine.js";

const SOLSCAN_PRO_BASE = "https://pro-api.solscan.io/v2.0";
const SOLSCAN_PUBLIC_BASE = "https://public-api.solscan.io";

export function getSolscanApiKey() {
  const k = process.env.SOLSCAN_API_KEY;
  return typeof k === "string" && k.trim().length > 0 ? k.trim() : null;
}

export function hasSolscanApiKey() {
  return getSolscanApiKey() !== null;
}

async function solscanGet(pathWithQuery, { apiKey = getSolscanApiKey(), base = SOLSCAN_PRO_BASE, timeoutMs = 8000 } = {}) {
  const t0 = Date.now();
  const headers = { Accept: "application/json", "User-Agent": "SolScope/0.6.0" };
  if (apiKey) headers.token = apiKey;
  try {
    const res = await fetch(`${base}${pathWithQuery}`, {
      headers,
      signal: AbortSignal.timeout(timeoutMs)
    });
    const latencyMs = Date.now() - t0;
    if (!res.ok) {
      return { ok: false, status: res.status, latencyMs, data: null, error: `HTTP ${res.status}` };
    }
    const json = await res.json();
    if (json && json.success === false) {
      return { ok: false, status: res.status, latencyMs, data: null, error: json.errors?.message || "Solscan API error" };
    }
    return { ok: true, status: res.status, latencyMs, data: json?.data ?? json, error: null };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      latencyMs: Date.now() - t0,
      data: null,
      error: err?.name === "TimeoutError" ? "Timeout" : err.message
    };
  }
}

function toNum(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/**
 * Summarize Solscan /token/historical-data & /token/price-ohlcv into normalized trend ratios.
 */
export function summarizeHistoricalTrends(histRows, ohlcvRows, windowLabel) {
  const hist = Array.isArray(histRows) ? histRows : [];
  const candles = Array.isArray(ohlcvRows) ? ohlcvRows : [];

  let holdersStart = null;
  let holdersEnd = null;
  let holdersChangePct = null;
  let supplyChangePct = null;
  let volumeRecentAvgUsd = null;
  let volumeEarlierAvgUsd = null;
  let volumeRecentToEarlierRatio = null;
  let priceDrawdownPct = null;

  if (hist.length >= 2) {
    const sorted = [...hist].sort((a, b) => Number(a.date || a.time || 0) - Number(b.date || b.time || 0));
    const first = sorted[0];
    const last = sorted[sorted.length - 1];
    const h0 = toNum(first.num_holders ?? first.holder);
    const h1 = toNum(last.num_holders ?? last.holder);
    if (h0 && h0 > 0 && h1 !== null) {
      holdersStart = h0;
      holdersEnd = h1;
      holdersChangePct = ((h1 - h0) / h0) * 100;
    }
    const s0 = toNum(first.supply);
    const s1 = toNum(last.supply);
    if (s0 && s0 > 0 && s1 !== null) {
      supplyChangePct = ((s1 - s0) / s0) * 100;
    }
    const vols = sorted.map((r) => toNum(r.total_trade_volume ?? r.volume)).filter((v) => v !== null);
    if (vols.length >= 4) {
      const split = Math.max(1, Math.floor(vols.length / 2));
      const earlier = vols.slice(0, split);
      const recent = vols.slice(split);
      const avgE = earlier.reduce((a, b) => a + b, 0) / earlier.length;
      const avgR = recent.reduce((a, b) => a + b, 0) / recent.length;
      if (avgE > 0) {
        volumeEarlierAvgUsd = avgE;
        volumeRecentAvgUsd = avgR;
        volumeRecentToEarlierRatio = avgR / avgE;
      }
    }
  }

  if (candles.length >= 2) {
    const sortedC = [...candles].sort((a, b) => Number(a.time || a.unix_time || 0) - Number(b.time || b.unix_time || 0));
    const closes = sortedC.map((c) => toNum(c.close_price ?? c.c ?? c.close)).filter((v) => v !== null && v > 0);
    if (closes.length >= 2) {
      const peak = Math.max(...closes);
      const latest = closes[closes.length - 1];
      if (peak > 0) {
        priceDrawdownPct = ((latest - peak) / peak) * 100;
      }
    }
    if (volumeRecentToEarlierRatio === null) {
      const cVols = sortedC.map((c) => toNum(c.volume ?? c.v)).filter((v) => v !== null);
      if (cVols.length >= 4) {
        const split = Math.max(1, Math.floor(cVols.length / 2));
        const earlier = cVols.slice(0, split);
        const recent = cVols.slice(split);
        const avgE = earlier.reduce((a, b) => a + b, 0) / earlier.length;
        const avgR = recent.reduce((a, b) => a + b, 0) / recent.length;
        if (avgE > 0) {
          volumeEarlierAvgUsd = avgE;
          volumeRecentAvgUsd = avgR;
          volumeRecentToEarlierRatio = avgR / avgE;
        }
      }
    }
  }

  return {
    window: windowLabel,
    holdersStart,
    holdersEnd,
    holdersChangePct,
    supplyChangePct,
    volumeEarlierAvgUsd,
    volumeRecentAvgUsd,
    volumeRecentToEarlierRatio,
    priceDrawdownPct,
    candleCount: candles.length,
    historyDaysCount: hist.length
  };
}

/**
 * Fetch optional Solscan Pro API v2 enrichment bundle for a single mint (5 to 8 parallel calls).
 * Never throws; returns `{ enabled: false }` cleanly when SOLSCAN_API_KEY is unset.
 */
export async function fetchSolscanTokenBundle(mint, { apiKey = getSolscanApiKey(), historyWindow } = {}) {
  if (!apiKey) {
    return { enabled: false, mode: "zero-key-live", endpointsCalled: [], statistic: null, accountMeta: new Map(), topTraders1h: null, defiActivities: [], history: null };
  }

  const endpointsCalled = [];
  const enc = encodeURIComponent(mint);

  // Step 1: Parallel Meta + Statistic + Top Holders + DeFi Activities (1h swaps)
  endpointsCalled.push("solscan:/v2.0/token/meta", "solscan:/v2.0/token/statistic", "solscan:/v2.0/token/holders", "solscan:/v2.0/token/defi/activities");
  const [metaRes, statRes, holdersRes, defiRes1] = await Promise.all([
    solscanGet(`/token/meta?address=${enc}`, { apiKey }),
    solscanGet(`/token/statistic?address=${enc}`, { apiKey }),
    solscanGet(`/token/holders?address=${enc}&page=1&page_size=20`, { apiKey }),
    solscanGet(`/token/defi/activities?address=${enc}&activity_type[]=ACTIVITY_TOKEN_SWAP&page=1&page_size=100`, { apiKey })
  ]);

  const rawStat = statRes.ok && statRes.data ? statRes.data : null;
  const statistic = rawStat
    ? {
        liquidityUsd: toNum(rawStat.liquidity),
        marketCapUsd: toNum(rawStat.market_cap),
        numPool: toNum(rawStat.num_pool),
        buyVolume5m: toNum(rawStat.buy_volume_5m),
        sellVolume5m: toNum(rawStat.sell_volume_5m),
        price5mChangePct: toNum(rawStat.price_5m_change_pct),
        traderTop5VolumePct24h: toNum(rawStat.trader_top_5_volume_pct_24h),
        holderTop1BalancePct: toNum(rawStat.holder_top_1_balance_pct),
        firstListingTime: toNum(rawStat.first_listing_time),
        updatedTime: toNum(rawStat.updated_time),
        platform: rawStat.platform || null
      }
    : null;

  // Step 2: Account metadata batch for top holders (labels, CEX/DEX tags, funded_by!)
  const holderList = holdersRes.ok && Array.isArray(holdersRes.data?.items)
    ? holdersRes.data.items
    : holdersRes.ok && Array.isArray(holdersRes.data)
      ? holdersRes.data
      : [];
  const ownerAddrs = [...new Set(holderList.map((h) => h.owner || h.address).filter(Boolean))].slice(0, 20);
  const accountMeta = new Map();

  // Pick history window by age: 30D >= 30d, 7D >= 7d, 1D >= 1d
  const ageSec = statistic?.firstListingTime ? Math.max(0, Math.floor(Date.now() / 1000) - statistic.firstListingTime) : null;
  const chosenWindow =
    historyWindow ||
    (ageSec !== null && ageSec >= 30 * 86400 ? "30D" : ageSec !== null && ageSec >= 7 * 86400 ? "7D" : ageSec !== null && ageSec >= 86400 ? "1D" : null);

  const step2Promises = [];
  if (ownerAddrs.length > 0) {
    const q = ownerAddrs.map((a) => `address[]=${encodeURIComponent(a)}`).join("&");
    endpointsCalled.push("solscan:/v2.0/account/metadata/multi");
    step2Promises.push(
      solscanGet(`/account/metadata/multi?${q}`, { apiKey }).then((r) => ({ kind: "acctMeta", res: r }))
    );
  }

  if (chosenWindow === "7D" || chosenWindow === "30D") {
    const days = chosenWindow === "30D" ? 30 : 7;
    endpointsCalled.push("solscan:/v2.0/token/historical-data", "solscan:/v2.0/token/price-ohlcv");
    step2Promises.push(
      solscanGet(`/token/historical-data?address=${enc}&range=${days}`, { apiKey }).then((r) => ({ kind: "hist", res: r })),
      solscanGet(`/token/price-ohlcv?address=${enc}&type=1d`, { apiKey }).then((r) => ({ kind: "ohlcv", res: r }))
    );
  } else if (chosenWindow === "1D") {
    endpointsCalled.push("solscan:/v2.0/token/price-ohlcv");
    step2Promises.push(
      solscanGet(`/token/price-ohlcv?address=${enc}&type=1h`, { apiKey }).then((r) => ({ kind: "ohlcv", res: r }))
    );
  }

  const step2Results = await Promise.all(step2Promises);
  let histRows = null;
  let ohlcvRows = null;
  for (const r of step2Results) {
    if (r.kind === "acctMeta" && r.res.ok && Array.isArray(r.res.data)) {
      for (const item of r.res.data) {
        if (!item?.account_address && !item?.address) continue;
        const addr = item.account_address || item.address;
        accountMeta.set(addr, {
          accountLabel: item.account_label || item.label || null,
          accountTags: Array.isArray(item.account_tags) ? item.account_tags : [],
          fundedBy: item.funded_by?.funded_by || item.funded_by || null
        });
      }
    } else if (r.kind === "hist" && r.res.ok) {
      histRows = Array.isArray(r.res.data) ? r.res.data : r.res.data?.items || null;
    } else if (r.kind === "ohlcv" && r.res.ok) {
      ohlcvRows = Array.isArray(r.res.data) ? r.res.data : r.res.data?.items || null;
    }
  }

  const defiActivities = defiRes1.ok && Array.isArray(defiRes1.data) ? defiRes1.data : [];
  const topTraders1h = defiActivities.length > 0 ? aggregateTopTraders1h(defiActivities, 10) : null;
  const history =
    chosenWindow && (histRows || ohlcvRows)
      ? summarizeHistoricalTrends(histRows, ohlcvRows, chosenWindow)
      : null;

  return {
    enabled: true,
    mode: "hybrid-solscan",
    endpointsCalled,
    meta: metaRes.ok ? metaRes.data : null,
    statistic,
    holders: holderList,
    accountMeta,
    topTraders1h,
    defiActivities,
    history
  };
}

/**
 * Fetch Solana mainnet network pulse (Level 1 free Solscan analytics if key set, else direct RPC epoch).
 */
export async function fetchNetworkPulse({ mock = false, rpcUrl } = {}) {
  if (mock) {
    return {
      ok: true,
      mode: "mock-demo",
      source: "SolScope Offline Fixture (Solscan Analytics Snapshot)",
      epoch: 1112,
      blockHeight: 389_412_880,
      dexVolume24hUsd: 4_820_000_000,
      activeDexCount: 34,
      dailyNonVoteTxns: 80_412_321,
      endpointsCalled: ["mock:/analytics/dex/activity", "mock:/chaininfo"]
    };
  }

  const apiKey = getSolscanApiKey();
  if (apiKey) {
    const [chainRes, dexRes] = await Promise.all([
      solscanGet("/chaininfo", { apiKey, base: SOLSCAN_PUBLIC_BASE, timeoutMs: 5000 }),
      solscanGet("/analytics/dex/activity?range=30", { apiKey, base: SOLSCAN_PUBLIC_BASE, timeoutMs: 5000 })
    ]);
    if (chainRes.ok || dexRes.ok) {
      const series = Array.isArray(dexRes.data?.series) ? dexRes.data.series : Array.isArray(dexRes.data) ? dexRes.data : [];
      const latestDex = series[series.length - 1] || null;
      return {
        ok: true,
        mode: "solscan-level1-free",
        source: "Solscan Level 1 Free API",
        epoch: toNum(chainRes.data?.currentEpoch),
        blockHeight: toNum(chainRes.data?.blockHeight),
        dexVolume24hUsd: toNum(latestDex?.spot_dex_volume_usd ?? latestDex?.volume_usd),
        activeDexCount: toNum(latestDex?.active_dex_count),
        dailyNonVoteTxns: toNum(chainRes.data?.transactionCount),
        endpointsCalled: ["solscan:/chaininfo", "solscan:/analytics/dex/activity"]
      };
    }
  }

  // Zero-API-key live RPC fallback
  const epoch = await fetchEpochInfo({ rpcUrl });
  return {
    ok: epoch !== null,
    mode: "zero-key-live",
    source: "Solana Mainnet RPC (Zero API Key)",
    epoch,
    blockHeight: null,
    dexVolume24hUsd: null,
    activeDexCount: null,
    dailyNonVoteTxns: null,
    endpointsCalled: ["rpc:getEpochInfo"]
  };
}

// ---------------------------------------------------------------------------------------------
// Deterministic Offline Mock Fixtures (?mock=1) — runs through the exact same signal rules!
// ---------------------------------------------------------------------------------------------

export const MOCK_SCAN_CANDIDATES = Object.freeze([
  {
    mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
    symbol: "BONK",
    name: "Bonk",
    platform: "standard",
    mintAuthority: null,
    freezeAuthority: null,
    priceUsd: 0.0000184,
    liquidityUsd: 4_850_000,
    volume24hUsd: 24_900_000,
    marketCapUsd: 1_420_000_000,
    topHolderPct: 4.12,
    traderTop5VolumePct24h: 24.91,
    buys5m: 64,
    sells5m: 58,
    priceChange5m: 0.4,
    priceChange24h: 3.8,
    firstListingMs: Date.now() - 720 * 86400 * 1000
  },
  {
    mint: "9xPumpCleanDemo111111111111111111111111pump",
    symbol: "GOONM",
    name: "Goonman Demo",
    platform: "pumpfun",
    mintAuthority: null,
    freezeAuthority: null,
    priceUsd: 0.0000406,
    liquidityUsd: 12_435,
    volume24hUsd: 48_920,
    marketCapUsd: 40_629,
    topHolderPct: 4.1,
    traderTop5VolumePct24h: 7.7,
    buys5m: 34,
    sells5m: 38,
    priceChange5m: -13.3,
    priceChange24h: 21.4,
    firstListingMs: Date.now() - 2 * 3600 * 1000
  },
  {
    mint: "7xWashBotDemo11111111111111111111111111pump",
    symbol: "SOLC",
    name: "Solana WashBot Demo",
    platform: "pumpfun",
    mintAuthority: null,
    freezeAuthority: null,
    priceUsd: 0.0012,
    liquidityUsd: 8_200,
    volume24hUsd: 210_000,
    marketCapUsd: 120_000,
    topHolderPct: 38.4,
    traderTop5VolumePct24h: 99.42,
    buys5m: 12,
    sells5m: 41,
    priceChange5m: -54.2,
    priceChange24h: -68.5,
    firstListingMs: Date.now() - 5 * 3600 * 1000
  },
  {
    mint: "5xSpoofDemo11111111111111111111111111111111",
    symbol: "USD\u202EC",
    name: "USD Coin \u2705\u200B",
    platform: "raydium_launchlab",
    mintAuthority: "SpoofAuth1111111111111111111111111111111111",
    freezeAuthority: "SpoofAuth1111111111111111111111111111111111",
    priceUsd: 0.998,
    liquidityUsd: 14_500,
    volume24hUsd: 95_000,
    marketCapUsd: 450_000,
    topHolderPct: 52.0,
    traderTop5VolumePct24h: 88.1,
    buys5m: 8,
    sells5m: 29,
    priceChange5m: -12.0,
    priceChange24h: -19.2,
    firstListingMs: Date.now() - 6 * 3600 * 1000
  },
  {
    mint: "3xMeteoraGemDemo111111111111111111111111111",
    symbol: "DLMMX",
    name: "Meteora DLMM Yield",
    platform: "meteora",
    mintAuthority: null,
    freezeAuthority: null,
    priceUsd: 0.245,
    liquidityUsd: 185_000,
    volume24hUsd: 620_000,
    marketCapUsd: 1_250_000,
    topHolderPct: 11.4,
    traderTop5VolumePct24h: 31.2,
    buys5m: 42,
    sells5m: 39,
    priceChange5m: 1.8,
    priceChange24h: 14.2,
    firstListingMs: Date.now() - 18 * 86400 * 1000
  }
]);

/**
 * Scan newly listed / active Solana tokens with launchpad, liquidity, and 24h volume filters.
 * Automatically uses:
 *   1) Mock fixtures if filters.mock === true
 *   2) Solscan Pro API v2 (/token/list-v2 + /token/meta/multi) if SOLSCAN_API_KEY is configured
 *   3) Zero-API-key live DexScreener Solana discovery batch otherwise
 */
export async function scanTokens(filters = {}) {
  const platform = String(filters.platform || "all").toLowerCase().trim();
  const minLiquidity = Math.max(0, Number(filters.minLiquidity ?? 5000) || 0);
  const maxLiquidity = filters.maxLiquidity !== undefined && filters.maxLiquidity !== "" && filters.maxLiquidity !== null
    ? Number(filters.maxLiquidity)
    : null;
  const minVolume24h = Math.max(0, Number(filters.minVolume24h ?? 10000) || 0);
  const maxVolume24h = filters.maxVolume24h !== undefined && filters.maxVolume24h !== "" && filters.maxVolume24h !== null
    ? Number(filters.maxVolume24h)
    : null;
  const limit = Math.max(1, Math.min(30, Number(filters.limit ?? 20) || 20));
  const mock = Boolean(filters.mock);

  const matchFilters = (c) => {
    const liq = Number(c.liquidityUsd || 0);
    const vol = Number(c.volume24hUsd || 0);
    if (liq < minLiquidity) return false;
    if (maxLiquidity !== null && Number.isFinite(maxLiquidity) && liq > maxLiquidity) return false;
    if (vol < minVolume24h) return false;
    if (maxVolume24h !== null && Number.isFinite(maxVolume24h) && vol > maxVolume24h) return false;
    if (platform && platform !== "all") {
      const detected = detectLaunchpadPlatform({ mint: c.mint, solscanPlatform: c.platform })?.id || "standard";
      if (detected !== platform) return false;
    }
    return true;
  };

  if (mock) {
    const filtered = MOCK_SCAN_CANDIDATES.filter(matchFilters).slice(0, limit);
    const results = filtered.map((c) => evaluateScanCandidate(c));
    return {
      ok: true,
      mode: "mock-demo",
      source: "SolScope Offline Fixture (Same 9-Rule Scan Evaluator)",
      filters: { platform, minLiquidity, maxLiquidity, minVolume24h, maxVolume24h, limit },
      endpointsCalled: ["mock:/v2.0/token/list-v2", "mock:/v2.0/token/meta/multi"],
      totalMatched: results.length,
      results
    };
  }

  const apiKey = getSolscanApiKey();
  if (apiKey) {
    const params = new URLSearchParams({
      sort_by: "first_listing_time",
      sort_order: "desc",
      page: "1",
      page_size: String(limit)
    });
    if (minLiquidity > 0) params.set("from_liquidity", String(minLiquidity));
    if (maxLiquidity !== null && Number.isFinite(maxLiquidity)) params.set("to_liquidity", String(maxLiquidity));
    if (minVolume24h > 0) params.set("from_volume_24h", String(minVolume24h));
    if (maxVolume24h !== null && Number.isFinite(maxVolume24h)) params.set("to_volume_24h", String(maxVolume24h));
    if (platform && platform !== "all") params.append("platform[]", platform);

    const listRes = await solscanGet(`/token/list-v2?${params.toString()}`, { apiKey });
    if (listRes.ok && Array.isArray(listRes.data)) {
      const items = listRes.data.slice(0, limit);
      const mints = items.map((x) => x.address).filter(Boolean);
      const metaMap = new Map();
      const endpointsCalled = ["solscan:/v2.0/token/list-v2"];
      if (mints.length > 0) {
        const mq = mints.map((m) => `address[]=${encodeURIComponent(m)}`).join("&");
        endpointsCalled.push("solscan:/v2.0/token/meta/multi");
        const metaRes = await solscanGet(`/token/meta/multi?${mq}`, { apiKey });
        if (metaRes.ok && Array.isArray(metaRes.data)) {
          for (const m of metaRes.data) {
            if (m?.address) metaMap.set(m.address, m);
          }
        }
      }
      const results = items.map((row) => {
        const meta = metaMap.get(row.address) || {};
        return evaluateScanCandidate({
          mint: row.address,
          symbol: meta.symbol || row.symbol,
          name: meta.name || row.name,
          icon: meta.icon || null,
          platform: row.platform,
          mintAuthority: meta.mint_authority,
          freezeAuthority: meta.freeze_authority,
          priceUsd: toNum(row.price),
          liquidityUsd: toNum(row.liquidity) ?? 0,
          volume24hUsd: toNum(row.volume_24h) ?? 0,
          marketCapUsd: toNum(row.market_cap),
          topHolderPct: toNum(row.holder_top_1_balance_pct),
          traderTop5VolumePct24h: toNum(row.trader_top_5_volume_pct_24h),
          buys5m: toNum(row.buy_volume_5m),
          sells5m: toNum(row.sell_volume_5m),
          priceChange5m: toNum(row.price_5m_change_pct),
          priceChange24h: toNum(row.price_24h_change_pct),
          firstListingMs: toNum(row.first_listing_time) ? toNum(row.first_listing_time) * 1000 : null
        });
      });
      return {
        ok: true,
        mode: "hybrid-solscan",
        source: "Solscan Pro API v2.0 (/token/list-v2 + /token/meta/multi)",
        filters: { platform, minLiquidity, maxLiquidity, minVolume24h, maxVolume24h, limit },
        endpointsCalled,
        totalMatched: results.length,
        results
      };
    }
  }

  // Zero-API-key live Solana discovery via DexScreener public feeds
  const dexScan = await fetchDexScreenerRecentSolanaTokens(limit);
  if (!dexScan.ok) {
    return {
      ok: false,
      mode: "zero-key-live",
      source: "DexScreener Public Solana Discovery (Zero API Key)",
      filters: { platform, minLiquidity, maxLiquidity, minVolume24h, maxVolume24h, limit },
      endpointsCalled: dexScan.endpoints,
      totalMatched: 0,
      results: [],
      error: dexScan.error
    };
  }

  const filtered = dexScan.tokens.filter(matchFilters).slice(0, limit);
  const results = filtered.map((c) => evaluateScanCandidate(c));
  return {
    ok: true,
    mode: "zero-key-live",
    source: "DexScreener Live Solana Discovery (Zero API Key; set SOLSCAN_API_KEY for /token/list-v2)",
    filters: { platform, minLiquidity, maxLiquidity, minVolume24h, maxVolume24h, limit },
    endpointsCalled: dexScan.endpoints,
    totalMatched: results.length,
    results
  };
}
