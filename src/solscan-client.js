// SolScope v1.4.0 — Zero-Dependency Solscan Pro API v2.0 Hybrid Client & Launchpad Radar Scanner
// Security discipline (from Superteam VN x Solscan workshop):
//   - SOLSCAN_API_KEY lives strictly in server-side env, NEVER exposed to browsers or returned in JSON.
//   - A failed optional Solscan request never aborts core on-chain RPC inspection; unavailable signals stay honest.
//   - Supports 3 transparent modes:
//       1. "hybrid-solscan" (SOLSCAN_API_KEY configured AND at least one Solscan call actually succeeded)
//          v1.4.0: a bad/expired key that hits 401/429 on every call degrades HONESTLY to "zero-key-fallback";
//          `endpointsCalled` lists ONLY endpoints that returned usable data.
//       2. "zero-key-live"  (No API key needed: Solana RPC + DexScreener + Raydium + Jupiter + RugCheck)
//       3. "mock-demo"      (?mock=1 offline fixtures passing through the exact same signal/risk/policy rules)

import { fetchDexScreenerRecentSolanaTokens } from "./market-client.js";
import { fetchEpochInfo } from "./rpc-client.js";
import { VERSION } from "./version.js";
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
  const cleanKey = typeof apiKey === "string" ? apiKey.trim() : "";
  if (cleanKey && !/^[\x21-\x7E]+$/.test(cleanKey)) {
    return { ok: false, status: 0, latencyMs: 0, data: null, error: "Invalid Solscan API key header characters" };
  }
  const headers = { Accept: "application/json", "User-Agent": `SolScope/${VERSION}` };
  if (cleanKey) headers.token = cleanKey;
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
    const redact = (msg) => (cleanKey ? String(msg).split(cleanKey).join("[REDACTED]") : String(msg));
    if (json && json.success === false) {
      return { ok: false, status: res.status, latencyMs, data: null, error: redact(json.errors?.message || "Solscan API error") };
    }
    if (!json || typeof json !== "object") {
      return { ok: false, status: res.status, latencyMs, data: null, error: "Solscan returned empty payload" };
    }
    if (Object.prototype.hasOwnProperty.call(json, "data")) {
      if (json.data === null || json.data === undefined) {
        return { ok: false, status: res.status, latencyMs, data: null, error: "Solscan returned empty data" };
      }
      return { ok: true, status: res.status, latencyMs, data: json.data, error: null };
    }
    if (Object.prototype.hasOwnProperty.call(json, "success")) {
      return { ok: false, status: res.status, latencyMs, data: null, error: "Solscan envelope missing data" };
    }
    if (!Array.isArray(json) && Object.keys(json).length === 0) {
      return { ok: false, status: res.status, latencyMs, data: null, error: "Solscan returned empty object" };
    }
    return { ok: true, status: res.status, latencyMs, data: json, error: null };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      latencyMs: Date.now() - t0,
      data: null,
      error: err?.name === "TimeoutError" ? "Timeout" : (cleanKey ? String(err?.message || "Network error").split(cleanKey).join("[REDACTED]") : String(err?.message || "Network error"))
    };
  }
}

function toNum(v) {
  if (typeof v !== "number" && typeof v !== "string") return null;
  if (typeof v === "string" && v.trim() === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export const SOLSCAN_SWAP_ACTIVITY_TYPES = Object.freeze(["ACTIVITY_TOKEN_SWAP", "ACTIVITY_AGG_TOKEN_SWAP"]);

/**
 * v1.4.0 — Exact amount parsing for Solscan `amount_str` / `amount1_str` / `amount2_str` fields.
 * Returns a canonical base-unit decimal STRING (never a Number, never a raw BigInt) or null.
 * A plain JSON number is accepted only when it is a safe integer (otherwise precision was already lost).
 */
export function parseAmountStr(value) {
  if (value === undefined || value === null) return null;
  if (typeof value === "string") {
    const t = value.trim();
    return /^\d{1,40}$/.test(t) ? BigInt(t).toString() : null;
  }
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value >= 0 ? String(value) : null;
  }
  if (typeof value === "bigint") return value >= 0n ? value.toString() : null;
  return null;
}

/** Exact base-unit string -> UI decimal string via BigInt math (no float rounding). */
export function formatRawAmount(rawStr, decimals) {
  const raw = parseAmountStr(rawStr);
  if (raw === null || (typeof decimals !== "number" && typeof decimals !== "string")) return null;
  if (typeof decimals === "string" && !/^\d+$/.test(decimals.trim())) return null;
  const d = Number(decimals);
  if (!Number.isInteger(d) || d < 0 || d > 30) return null;
  const big = BigInt(raw);
  if (d === 0) return big.toString();
  const scale = 10n ** BigInt(d);
  const whole = big / scale;
  const frac = (big % scale).toString().padStart(d, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : whole.toString();
}

/** Solscan returns `platform` / `sources` as a string OR an array of program addresses — always normalize to string[]. */
export function normalizeSolscanPlatforms(value) {
  const list = Array.isArray(value) ? value : value === undefined || value === null || value === "" ? [] : [value];
  const out = [];
  for (const v of list) {
    const s = typeof v === "string" ? v.trim() : v && typeof v === "object" ? String(v.address || v.name || "").trim() : "";
    if (s && !out.includes(s)) out.push(s);
  }
  return out;
}

const STABLE_LEG_MINTS = new Set([
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", // USDC
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", // USDT
  "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo", // PYUSD
  "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH"  // USDG
]);

function extractRouterArray(routers) {
  if (Array.isArray(routers)) return routers.filter((r) => r && typeof r === "object");
  if (routers && typeof routers === "object") return [routers];
  return [];
}

function normalizeRouterLeg(routers) {
  const arr = extractRouterArray(routers);
  if (arr.length === 0) return null;
  const first = arr[0];
  const last = arr[arr.length - 1];
  const amount1Raw = parseAmountStr(first.amount1_str ?? first.amount1);
  const amount2Raw = parseAmountStr(last.amount2_str ?? last.amount2);
  const parseDec = (v) => {
    if (v === null || v === undefined || typeof v === "boolean") return null;
    if (typeof v !== "number" && typeof v !== "string") return null;
    if (typeof v === "string" && !/^\d+$/.test(v.trim())) return null;
    const n = Number(v);
    return Number.isInteger(n) && n >= 0 && n <= 18 ? n : null;
  };
  const d1 = parseDec(first.token1_decimals);
  const d2 = parseDec(last.token2_decimals);
  const childCount = arr.reduce((s, r) => s + (Array.isArray(r.child_routers) ? r.child_routers.length : 0), 0) + Math.max(0, arr.length - 1);
  return {
    token1: first.token1 || null,
    token1Decimals: d1,
    amount1Raw,
    amount1Ui: d1 !== null ? formatRawAmount(amount1Raw, d1) : null,
    amount1Exact: first.amount1_str !== undefined && amount1Raw !== null,
    token2: last.token2 || null,
    token2Decimals: d2,
    amount2Raw,
    amount2Ui: d2 !== null ? formatRawAmount(amount2Raw, d2) : null,
    amount2Exact: last.amount2_str !== undefined && amount2Raw !== null,
    legCount: arr.length,
    childRouterCount: childCount
  };
}

/**
 * v1.4.0 — Normalize + deduplicate Solscan Pro v2 `/token/defi/activities` rows.
 *   - merges ACTIVITY_TOKEN_SWAP + ACTIVITY_AGG_TOKEN_SWAP
 *   - `trans_id` dedup: ONE record per transaction; the aggregated (ACTIVITY_AGG_TOKEN_SWAP) view wins over the
 *     per-hop legs it contains, then the larger USD value wins (prevents double-counted aggregator volume)
 *   - `platform` / `sources` arrays normalized to string[]
 *   - `routers` amounts parsed exactly from `amount1_str` / `amount2_str` (BigInt string math)
 * Pure function; zero raw BigInt in the output.
 */
export function normalizeSolscanDefiActivities(rows) {
  const input = Array.isArray(rows) ? rows : [];
  const byTx = new Map();
  const duplicateTransIds = [];
  let skippedNoTransId = 0;
  const rawByType = Object.create(null);

  const usdWithProv = (act) => {
    const direct = Number(act.value ?? act.amount_usd);
    if (Number.isFinite(direct) && direct > 0) return { usd: direct, provenance: "direct" };
    const arr = extractRouterArray(act.routers);
    let routedSum = 0;
    for (const r of arr) {
      const rv = Number(r.value ?? r.amount_usd);
      if (Number.isFinite(rv) && rv > 0) routedSum += rv;
    }
    if (routedSum > 0) return { usd: routedSum, provenance: "router-value" };
    // Fallback: documented Solscan v2 routers[] stablecoin leg exact amount (USDC/USDT/PYUSD/USDG = $1)
    for (const r of arr) {
      const parseLegDec = (v) => {
        if (v === null || v === undefined || typeof v === "boolean") return null;
        if (typeof v !== "number" && typeof v !== "string") return null;
        if (typeof v === "string" && !/^\d+$/.test(v.trim())) return null;
        const n = Number(v);
        return Number.isInteger(n) && n >= 0 && n <= 12 ? n : null;
      };
      for (const [tok, raw, dec] of [
        [r.token1, parseAmountStr(r.amount1_str ?? r.amount1), parseLegDec(r.token1_decimals)],
        [r.token2, parseAmountStr(r.amount2_str ?? r.amount2), parseLegDec(r.token2_decimals)]
      ]) {
        if (STABLE_LEG_MINTS.has(String(tok || "")) && raw !== null && dec !== null) {
          const ui = Number(formatRawAmount(raw, dec));
          if (Number.isFinite(ui) && ui > 0) return { usd: ui, provenance: "stable-leg" };
        }
      }
    }
    return { usd: 0, provenance: "unavailable" };
  };
  const usdOf = (act) => usdWithProv(act).usd;
  const rank = (act) => (act.activity_type === "ACTIVITY_AGG_TOKEN_SWAP" ? 1 : 0);

  for (const act of input) {
    if (!act || typeof act !== "object") continue;
    const rawType = typeof act.activity_type === "string" && act.activity_type ? act.activity_type : "UNKNOWN";
    const type = (rawType === "__proto__" || rawType === "constructor" || rawType === "prototype") ? `TYPE_${rawType}` : rawType;
    rawByType[type] = (rawByType[type] || 0) + 1;
    const txId = String(act.trans_id || act.tx_hash || "").trim();
    if (!txId) {
      skippedNoTransId += 1;
      continue;
    }
    const prev = byTx.get(txId);
    if (!prev) {
      byTx.set(txId, act);
      continue;
    }
    if (!duplicateTransIds.includes(txId)) duplicateTransIds.push(txId);
    if (rank(act) > rank(prev) || (rank(act) === rank(prev) && usdOf(act) > usdOf(prev))) byTx.set(txId, act);
  }

  const dedupedRows = [...byTx.values()];
  const activities = dedupedRows.map((act) => ({
    transId: String(act.trans_id || act.tx_hash),
    blockTime: toNum(act.block_time),
    activityType: String(act.activity_type || "UNKNOWN"),
    isAggregated: act.activity_type === "ACTIVITY_AGG_TOKEN_SWAP",
    fromAddress: act.from_address || act.signer || null,
    platforms: normalizeSolscanPlatforms(act.platform),
    sources: normalizeSolscanPlatforms(act.sources),
    router: normalizeRouterLeg(act.routers),
    valueUsd: usdOf(act) > 0 ? Math.round(usdOf(act) * 100) / 100 : null,
    usdProvenance: usdWithProv(act).provenance
  }));

  const totalSwapUsd = Math.round(activities.reduce((s, a) => s + (a.valueUsd || 0), 0) * 100) / 100;
  return {
    rawCount: input.length,
    rawByType,
    dedupedCount: activities.length,
    duplicateTransIds,
    duplicateRowsDropped: input.length - skippedNoTransId - activities.length,
    skippedNoTransId,
    aggregatedSwapCount: activities.filter((a) => a.isAggregated).length,
    plainSwapCount: activities.filter((a) => a.activityType === "ACTIVITY_TOKEN_SWAP").length,
    totalSwapUsd,
    activities,
    dedupedRows
  };
}

/** v1.4.0 — Normalize `/account/metadata(/multi)` rows incl. the nested `funded_by` object. */
export function normalizeSolscanAccountMetadata(items) {
  const out = [];
  for (const item of Array.isArray(items) ? items : []) {
    const address = item?.account_address || item?.address;
    if (!address) continue;
    const fb = item.funded_by;
    const fundedBy = fb && typeof fb === "object" ? fb.funded_by || null : typeof fb === "string" && fb ? fb : null;
    out.push({
      address,
      accountLabel: item.account_label || item.label || null,
      accountTags: Array.isArray(item.account_tags) ? item.account_tags : [],
      accountType: item.account_type || null,
      fundedBy,
      fundedByTx: fb && typeof fb === "object" ? fb.tx_hash || null : null,
      fundedByBlockTime: fb && typeof fb === "object" ? toNum(fb.block_time) : null,
      activeAgeDays: toNum(item.active_age)
    });
  }
  return out;
}

/**
 * Summarize Solscan /token/historical-data & /token/price-ohlcv into normalized trend ratios.
 */
function parseTimeSortKey(v) {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  const s = String(v ?? "").trim();
  if (!s) return 0;
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s);
  const parsed = Date.parse(s);
  return Number.isFinite(parsed) ? Math.floor(parsed / 1000) : 0;
}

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
  let historySeries = [];
  let priceSeries = [];

  if (hist.length >= 2) {
    const sorted = [...hist].sort((a, b) => parseTimeSortKey(a.date ?? a.time) - parseTimeSortKey(b.date ?? b.time));
    historySeries = sorted.slice(-30).map((r) => {
      const directVol = toNum(r.total_trade_volume ?? r.volume);
      const buyVol = toNum(r.total_volume_buying);
      const sellVol = toNum(r.total_volume_selling);
      const volUsd = directVol !== null ? directVol : (buyVol !== null || sellVol !== null ? (buyVol || 0) + (sellVol || 0) : null);
      return {
        date: String(r.date ?? r.time ?? ""),
        holders: toNum(r.num_holders ?? r.holder),
        supply: toNum(r.supply),
        volumeUsd: volUsd
      };
    });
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
    const vols = sorted.map((r) => {
      const direct = toNum(r.total_trade_volume ?? r.volume);
      if (direct !== null) return direct;
      const b = toNum(r.total_volume_buying);
      const s = toNum(r.total_volume_selling);
      return b !== null || s !== null ? (b || 0) + (s || 0) : null;
    }).filter((v) => v !== null);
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
    const sortedC = [...candles].sort((a, b) => parseTimeSortKey(a.time ?? a.unix_time) - parseTimeSortKey(b.time ?? b.unix_time));
    priceSeries = sortedC.slice(-30).map((c) => ({
      time: parseTimeSortKey(c.time ?? c.unix_time) || null,
      open: toNum(c.open_price ?? c.o ?? c.open),
      high: toNum(c.high_price ?? c.h ?? c.high),
      low: toNum(c.low_price ?? c.l ?? c.low),
      close: toNum(c.close_price ?? c.c ?? c.close),
      volume: toNum(c.volume ?? c.v)
    }));
    const closes = sortedC.map((c) => toNum(c.close_price ?? c.c ?? c.close)).filter((v) => v !== null && v >= 0);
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
    historyDaysCount: hist.length,
    historySeries,
    priceSeries
  };
}

/**
 * Fetch optional Solscan Pro API v2 enrichment bundle for a single mint (5 to 8 parallel calls).
 * Never throws; returns `{ enabled: false }` cleanly when SOLSCAN_API_KEY is unset.
 */
export async function fetchSolscanTokenBundle(mint, { apiKey = getSolscanApiKey(), historyWindow } = {}) {
  if (!apiKey) {
    return { enabled: false, mode: "zero-key-live", endpointsCalled: [], statistic: null, accountMeta: new Map(), topTraders1h: null, defiActivities: [], history: null, creatorProfile: null };
  }

  // v1.4.0: endpoints are recorded ONLY after a request actually succeeds (res.ok) — never pre-pushed.
  const endpointsCalled = [];
  const failures = [];
  const track = (label, res) => {
    if (res && res.ok) {
      if (!endpointsCalled.includes(label)) endpointsCalled.push(label);
    } else {
      failures.push({ endpoint: label, status: res?.status ?? 0, error: res?.error || "request failed" });
    }
    return res;
  };
  const enc = encodeURIComponent(mint);
  const swapTypes = SOLSCAN_SWAP_ACTIVITY_TYPES.map((t) => `activity_type[]=${t}`).join("&");

  // Step 1: Parallel Meta + Statistic + Top-50 Holders (40+10 pagination) + DeFi Activities (plain + aggregator swaps)
  const [metaRes, statRes, holdersRes, holdersRes2, defiRes1] = await Promise.all([
    solscanGet(`/token/meta?address=${enc}`, { apiKey }).then((r) => track("solscan:/v2.0/token/meta", r)),
    solscanGet(`/token/statistic?address=${enc}`, { apiKey }).then((r) => track("solscan:/v2.0/token/statistic", r)),
    solscanGet(`/token/holders?address=${enc}&page=1&page_size=40`, { apiKey }).then((r) => track("solscan:/v2.0/token/holders", r)),
    solscanGet(`/token/holders?address=${enc}&page=2&page_size=10`, { apiKey }).catch(() => ({ ok: false, data: null })),
    solscanGet(`/token/defi/activities?address=${enc}&${swapTypes}&page=1&page_size=100`, { apiKey }).then((r) => track("solscan:/v2.0/token/defi/activities", r))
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
        platform: normalizeSolscanPlatforms(rawStat.platform)[0] || null
      }
    : null;

  // Step 2: Account metadata batch for top holders (labels, CEX/DEX tags, funded_by!) — true Top-50 merge & chunked multi-lookup
  const extractHolderItems = (res) => (res?.ok && Array.isArray(res.data?.items) ? res.data.items : (res?.ok && Array.isArray(res.data) ? res.data : []));
  const rawHoldersMerged = [...extractHolderItems(holdersRes), ...extractHolderItems(holdersRes2)];
  const seenHolderKeys = new Set();
  const holderList = [];
  for (const h of rawHoldersMerged) {
    const hk = h?.address || h?.token_account || h?.owner;
    if (!hk || seenHolderKeys.has(hk)) continue;
    seenHolderKeys.add(hk);
    holderList.push(h);
    if (holderList.length >= 50) break;
  }
  const creatorAddress = metaRes.ok && metaRes.data?.creator ? String(metaRes.data.creator) : null;
  const creatorTx = metaRes.ok ? (metaRes.data?.create_tx || metaRes.data?.first_mint_tx || null) : null;
  const createdTime = metaRes.ok ? toNum(metaRes.data?.created_time ?? metaRes.data?.first_mint_time) : null;
  const ownerAddrs = [...new Set([...(creatorAddress ? [creatorAddress] : []), ...holderList.map((h) => h.owner || h.address).filter(Boolean)])].slice(0, 40);
  const accountMeta = new Map();

  // Pick history window by age: 30D >= 30d, 7D >= 7d, 1D >= 1d
  const ageSec = statistic?.firstListingTime ? Math.max(0, Math.floor(Date.now() / 1000) - statistic.firstListingTime) : null;
  const chosenWindow =
    historyWindow ||
    (ageSec !== null && ageSec >= 30 * 86400 ? "30D" : ageSec !== null && ageSec >= 7 * 86400 ? "7D" : "1D");

  // Documented `/token/price-ohlcv` resolution param (`res`) first; legacy `type` only as a fallback.
  const fetchOhlcv = async (resolution) => {
    const primary = await solscanGet(`/token/price-ohlcv?address=${enc}&res=${resolution}`, { apiKey });
    if (primary.ok) return track("solscan:/v2.0/token/price-ohlcv", primary);
    const legacy = await solscanGet(`/token/price-ohlcv?address=${enc}&type=${resolution}`, { apiKey });
    return track("solscan:/v2.0/token/price-ohlcv", legacy);
  };

  const step2Promises = [];
  for (let off = 0; off < ownerAddrs.length; off += 20) {
    const chunk = ownerAddrs.slice(off, off + 20);
    const q = chunk.map((a) => `address[]=${encodeURIComponent(a)}`).join("&");
    step2Promises.push(
      solscanGet(`/account/metadata/multi?${q}`, { apiKey }).then((r) => ({ kind: "acctMeta", res: track("solscan:/v2.0/account/metadata/multi", r) }))
    );
  }

  if (chosenWindow === "7D" || chosenWindow === "30D") {
    const days = chosenWindow === "30D" ? 30 : 7;
    step2Promises.push(
      solscanGet(`/token/historical-data?address=${enc}&range=${days}`, { apiKey }).then((r) => ({ kind: "hist", res: track("solscan:/v2.0/token/historical-data", r) })),
      fetchOhlcv("1d").then((r) => ({ kind: "ohlcv", res: r }))
    );
  } else if (chosenWindow === "1D") {
    step2Promises.push(fetchOhlcv("1h").then((r) => ({ kind: "ohlcv", res: r })));
  }

  const step2Results = await Promise.all(step2Promises);
  let histRows = null;
  let ohlcvRows = null;
  for (const r of step2Results) {
    if (r.kind === "acctMeta" && r.res.ok && Array.isArray(r.res.data)) {
      for (const m of normalizeSolscanAccountMetadata(r.res.data)) {
        accountMeta.set(m.address, {
          accountLabel: m.accountLabel,
          accountTags: m.accountTags,
          accountType: m.accountType,
          fundedBy: m.fundedBy,
          fundedByTx: m.fundedByTx,
          fundedByBlockTime: m.fundedByBlockTime,
          activeAgeDays: m.activeAgeDays
        });
      }
    } else if (r.kind === "hist" && r.res.ok) {
      histRows = Array.isArray(r.res.data) ? r.res.data : Array.isArray(r.res.data?.data) ? r.res.data.data : r.res.data?.items || null;
    } else if (r.kind === "ohlcv" && r.res.ok) {
      ohlcvRows = Array.isArray(r.res.data) ? r.res.data : Array.isArray(r.res.data?.data) ? r.res.data.data : r.res.data?.items || null;
    }
  }

  // Step 2b (v1.4.4): 2-hop batched /account/metadata/multi lookup on unique genesis funders to distinguish
  // public CEX/bridge/solver hot wallets (Gate.io, ChangeNow, SideShift, Relay) from private EOA cabals.
  const funderAddrs = [...new Set([...accountMeta.values()].map((m) => m.fundedBy).filter((a) => a && !accountMeta.has(a)))].slice(0, 40);
  if (funderAddrs.length > 0) {
    const fChunks = [];
    for (let off = 0; off < funderAddrs.length; off += 20) fChunks.push(funderAddrs.slice(off, off + 20));
    const fResults = await Promise.all(fChunks.map((ch) => {
      const fq = ch.map((a) => `address[]=${encodeURIComponent(a)}`).join("&");
      return solscanGet(`/account/metadata/multi?${fq}`, { apiKey }).then((r) => track("solscan:/v2.0/account/metadata/multi", r));
    }));
    for (const fRes of fResults) {
      if (fRes.ok && Array.isArray(fRes.data)) {
        for (const fm of normalizeSolscanAccountMetadata(fRes.data)) {
          accountMeta.set(fm.address, {
            accountLabel: fm.accountLabel,
            accountTags: fm.accountTags,
            accountType: fm.accountType,
            fundedBy: fm.fundedBy,
            fundedByTx: fm.fundedByTx,
            fundedByBlockTime: fm.fundedByBlockTime,
            activeAgeDays: fm.activeAgeDays
          });
        }
      }
    }
  }

  // trans_id-deduped rows (aggregator view wins) keep their raw Solscan field names for downstream consumers.
  const defiNorm = normalizeSolscanDefiActivities(defiRes1.ok && Array.isArray(defiRes1.data) ? defiRes1.data : []);
  const defiActivities = defiNorm.dedupedRows;
  const topTraders1h = defiActivities.length > 0 ? aggregateTopTraders1h(defiActivities, 10) : null;
  const history =
    chosenWindow && (histRows || ohlcvRows)
      ? summarizeHistoricalTrends(histRows, ohlcvRows, chosenWindow)
      : null;

  const cMeta = creatorAddress ? accountMeta.get(creatorAddress) || null : null;
  const creatorProfile = creatorAddress
    ? {
        address: creatorAddress,
        createTx: creatorTx,
        createdTime,
        accountLabel: cMeta?.accountLabel || null,
        accountTags: Array.isArray(cMeta?.accountTags) ? cMeta.accountTags : [],
        isSerialCreator: (Array.isArray(cMeta?.accountTags) ? cMeta.accountTags : []).some((t) =>
          /serial[_ -]?token[_ -]?creator/i.test(String(t))
        ),
        fundedBy: cMeta?.fundedBy || null,
        fundedByTx: cMeta?.fundedByTx || null,
        fundedByMeta: cMeta?.fundedBy && accountMeta.get(cMeta.fundedBy) ? accountMeta.get(cMeta.fundedBy) : null,
        activeAgeDays: cMeta?.activeAgeDays ?? null
      }
    : null;

  // Honest degrade: a configured key that failed on EVERY call must not claim "hybrid-solscan".
  const anySucceeded = endpointsCalled.length > 0;
  return {
    enabled: anySucceeded,
    mode: anySucceeded ? "hybrid-solscan" : "zero-key-fallback",
    keyConfigured: true,
    endpointsCalled,
    failures: failures.slice(0, 12),
    meta: metaRes.ok ? metaRes.data : null,
    statistic,
    holders: holderList,
    accountMeta,
    topTraders1h,
    defiActivities,
    defiActivityStats: {
      rawCount: defiNorm.rawCount,
      dedupedCount: defiNorm.dedupedCount,
      duplicateRowsDropped: defiNorm.duplicateRowsDropped,
      aggregatedSwapCount: defiNorm.aggregatedSwapCount,
      plainSwapCount: defiNorm.plainSwapCount
    },
    history,
    creatorProfile
  };
}

/**
 * v1.4.5 — Fetch live trending Solana tokens from Solscan Pro API v2 (`/v2.0/token/trending`).
 * Fails closed when SOLSCAN_API_KEY is unset (never fabricates live trending rows).
 */
export async function fetchSolscanTrendingTokens({ limit = 10, apiKey = getSolscanApiKey() } = {}) {
  const safeLimit = Math.max(1, Math.min(20, Math.floor(Number(limit) || 10)));
  if (!apiKey) {
    return {
      ok: false,
      live: false,
      reason: "SOLSCAN_API_KEY_REQUIRED",
      message: "Solscan Pro API v2 key (SOLSCAN_API_KEY) is required for live /v2.0/token/trending radar.",
      items: [],
      endpointsCalled: []
    };
  }
  const res = await solscanGet(`/token/trending?limit=${safeLimit}`, { apiKey, timeoutMs: 8000 });
  if (!res.ok) {
    return {
      ok: false,
      live: false,
      reason: `SOLSCAN_HTTP_${res.status || 0}`,
      message: res.error || "Solscan /v2.0/token/trending failed",
      items: [],
      endpointsCalled: []
    };
  }
  const raw = Array.isArray(res.data) ? res.data : Array.isArray(res.data?.data) ? res.data.data : [];
  const items = raw
    .filter((r) => r && r.address)
    .slice(0, safeLimit)
    .map((r) => ({
      mint: String(r.address),
      symbol: r.symbol || null,
      name: r.name || null,
      decimals: toNum(r.decimals),
      liquidityUsd: toNum(r.liquidity),
      marketCapUsd: toNum(r.market_cap),
      volume24hUsd: toNum(r.volume_24h),
      volume1hUsd: toNum(r.volume_1h),
      buyVolume24hUsd: toNum(r.buy_volume_24h),
      sellVolume24hUsd: toNum(r.sell_volume_24h),
      numTrade24h: toNum(r.num_trade_24h),
      numHolder: toNum(r.num_holder),
      price24hChangePct: toNum(r.price_24h_change_pct),
      firstListingTime: toNum(r.first_listing_time),
      platform: normalizeSolscanPlatforms(r.platform)[0] || null
    }));
  return {
    ok: true,
    live: true,
    reason: null,
    items,
    endpointsCalled: ["solscan:/v2.0/token/trending"]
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
        endpointsCalled: [
          ...(chainRes.ok ? ["solscan:/chaininfo"] : []),
          ...(dexRes.ok ? ["solscan:/analytics/dex/activity"] : [])
        ]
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
        const metaRes = await solscanGet(`/token/meta/multi?${mq}`, { apiKey });
        if (metaRes.ok && Array.isArray(metaRes.data)) {
          endpointsCalled.push("solscan:/v2.0/token/meta/multi");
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
