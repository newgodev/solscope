import crypto from "node:crypto";
import { VERSION } from "./version.js";
// SolScope v1.1.0 - Zero-Dependency Birdeye Data API Hybrid Client
// Follows Superteam Vietnam x Birdeye MCP Workshop production guardrails:
//   - BIRDEYE_API_KEY stays strictly server-side in env, NEVER returned to browsers or JSON responses.
//   - Timeouts, TTL response cache, rate-limit safety, and per-call { source, endpoint, fetchedAt, latencyMs } provenance.
//   - A failed or unconfigured Birdeye request never aborts core on-chain RPC inspection; unavailable data stays honest.

const BIRDEYE_BASE = "https://public-api.birdeye.so";
const CACHE_TTL_MS = 30_000;
const responseCache = new Map();
const inFlight = new Map();

export function getBirdeyeApiKey() {
  const k = process.env.BIRDEYE_API_KEY;
  return typeof k === "string" && k.trim().length > 0 ? k.trim() : null;
}

export function hasBirdeyeApiKey() {
  return getBirdeyeApiKey() !== null;
}

async function birdeyeGet(pathWithQuery, { apiKey = getBirdeyeApiKey(), chain = "solana", timeoutMs = 6000, fetchImpl = fetch } = {}) {
  const fetchedAt = new Date().toISOString();
  const t0 = Date.now();
  const endpoint = `birdeye:${pathWithQuery.split("?")[0]}`;
  const cleanKey = typeof apiKey === "string" ? apiKey.trim() : "";
  if (!cleanKey) {
    return { ok: false, data: null, status: 0, reason: "BIRDEYE_API_KEY not configured", source: "birdeye", endpoint, fetchedAt, latencyMs: 0 };
  }
  if (!/^[\x21-\x7E]+$/.test(cleanKey)) {
    return { ok: false, data: null, status: 0, reason: "Invalid BIRDEYE_API_KEY header characters", source: "birdeye", endpoint, fetchedAt, latencyMs: 0 };
  }
  if (typeof chain !== "string" || !/^[a-z0-9_-]{1,32}$/i.test(chain)) {
    return { ok: false, data: null, status: 0, reason: "Invalid Birdeye chain identifier", source: "birdeye", endpoint, fetchedAt, latencyMs: 0 };
  }
  const keyHash = crypto.createHash("sha256").update(cleanKey).digest("hex").slice(0, 16);
  const cacheKey = `${keyHash}|${chain}|${pathWithQuery}`;
  const hit = responseCache.get(cacheKey);
  if (hit && Date.now() - hit.ts < CACHE_TTL_MS) {
    return { ...hit.val, fromCache: true };
  }
  if (fetchImpl === fetch && inFlight.has(cacheKey)) { return await inFlight.get(cacheKey); }
  const execFetch = async () => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let res = await fetchImpl(`${BIRDEYE_BASE}${pathWithQuery}`, {
      method: "GET",
      headers: {
        Accept: "application/json",
        "X-API-KEY": cleanKey,
        "x-chain": chain,
        "User-Agent": `SolScope/${VERSION}`
      },
      signal: controller.signal
    });
    if (res.status === 429 && fetchImpl === fetch) {
      const raSec = Number(res.headers?.get?.("retry-after"));
      const waitMs = Number.isFinite(raSec) && raSec > 0 ? Math.min(1500, raSec * 1000) : 350;
      await new Promise((r) => setTimeout(r, waitMs));
      res = await fetchImpl(`${BIRDEYE_BASE}${pathWithQuery}`, {
        method: "GET",
        headers: {
          Accept: "application/json",
          "X-API-KEY": cleanKey,
          "x-chain": chain,
          "User-Agent": `SolScope/${VERSION}`
        },
        signal: controller.signal
      });
    }
    const latencyMs = Date.now() - t0;
    if (!res.ok) {
      const statusKind = res.status === 401 ? "invalid-api-key" : res.status === 403 ? "plan-tier-forbidden" : res.status === 429 ? "rate-limited" : "http-error";
      return { ok: false, data: null, status: res.status, statusKind, reason: `HTTP ${res.status} (${statusKind})`, source: "birdeye", endpoint, fetchedAt, latencyMs };
    }
    const body = await res.json();
    const ok = body?.success !== false && body?.data !== undefined && body?.data !== null;
    const out = {
      ok,
      data: ok ? body.data : null,
      status: res.status,
      reason: ok ? null : (cleanKey ? String(body?.message || "Empty Birdeye data").split(cleanKey).join("[REDACTED]") : String(body?.message || "Empty Birdeye data")),
      source: "birdeye",
      endpoint,
      fetchedAt,
      latencyMs
    };
    if (ok) {
      if (responseCache.size >= 120) responseCache.delete(responseCache.keys().next().value);
      responseCache.set(cacheKey, { ts: Date.now(), val: out });
    }
    return out;
  } catch (err) {
    const rawMsg = String(err?.message || "Network error").split(cleanKey).join("[REDACTED]");
    return {
      ok: false,
      data: null,
      status: 0,
      reason: err?.name === "AbortError" ? `Timeout after ${timeoutMs}ms` : rawMsg,
      source: "birdeye",
      endpoint,
      fetchedAt,
      latencyMs: Date.now() - t0
    };
  } finally {
    clearTimeout(timer);
  }
  };
  const p = execFetch();
  if (fetchImpl === fetch) {
    inFlight.set(cacheKey, p);
    try { return await p; } finally { inFlight.delete(cacheKey); }
  }
  return await p;
}

export async function fetchBirdeyeMultiPrice(mints, opts = {}) {
  const clean = (mints || []).filter(Boolean).slice(0, 20);
  if (clean.length === 0) return { ok: false, data: null, reason: "No mints provided", source: "birdeye", endpoint: "birdeye:/defi/multi_price", fetchedAt: new Date().toISOString(), latencyMs: 0 };
  return birdeyeGet(`/defi/multi_price?list_address=${encodeURIComponent(clean.join(","))}`, opts);
}

export async function fetchBirdeyeTrendingTokens({ limit = 10, apiKey = getBirdeyeApiKey(), fetchImpl = fetch } = {}) {
  const cap = Math.max(1, Math.min(20, Number(limit) || 10));
  const res = await birdeyeGet(`/defi/token_trending?sort_by=rank&sort_type=asc&offset=0&limit=${cap}`, { apiKey, fetchImpl });
  if (!res.ok) return { ok: false, items: [], status: res.status || 0, error: res.reason || "Birdeye trending failed", source: "birdeye:/defi/token_trending", endpointsCalled: [] };
  const rawList = Array.isArray(res.data?.tokens) ? res.data.tokens : (Array.isArray(res.data?.items) ? res.data.items : (Array.isArray(res.data) ? res.data : []));
  const items = rawList.slice(0, cap).map((t, i) => ({
    rank: Number(t.rank ?? i + 1),
    mint: String(t.address || t.mint || "").trim(),
    symbol: t.symbol || null,
    name: t.name || null,
    liquidityUsd: Number.isFinite(Number(t.liquidity)) ? Number(t.liquidity) : null,
    volume24hUsd: Number.isFinite(Number(t.volume24hUSD ?? t.v24hUSD)) ? Number(t.volume24hUSD ?? t.v24hUSD) : null,
    price24hChangePct: Number.isFinite(Number(t.price24hChangePercent ?? t.v24hChangePercent)) ? Number(t.price24hChangePercent ?? t.v24hChangePercent) : null,
    platform: "birdeye-trending"
  })).filter((x) => Boolean(x.mint));
  return { ok: true, items, status: res.status || 200, error: null, source: "birdeye:/defi/token_trending", endpointsCalled: ["birdeye:/defi/token_trending"] };
}

export function computeBirdeyeWashMetrics(overview, topTraders24h = []) {
  const traders = Array.isArray(topTraders24h) ? topTraders24h : [];
  const vol24h = Number(overview?.vol24hUsd);
  const uniqWallets = Number(overview?.uniqueWallet24h);
  const top5Vol = traders.slice(0, 5).reduce((s, t) => s + (Number(t?.volumeUsd) || 0), 0);
  const top5VolumeSharePct = Number.isFinite(vol24h) && vol24h > 0 && top5Vol > 0
    ? Math.min(100, Math.round((top5Vol / vol24h) * 10000) / 100)
    : null;
  const washChurnTraders = traders.filter((t) => {
    const bv = Number(t?.buyVolumeUsd || 0);
    const sv = Number(t?.sellVolumeUsd || 0);
    const tr = Number(t?.trades || 0);
    const hi = Math.max(bv, sv);
    const lo = Math.min(bv, sv);
    return tr >= 10 && hi >= 5000 && (lo / hi) >= 0.7;
  });
  const volPerUniqueWalletUsd = Number.isFinite(vol24h) && Number.isFinite(uniqWallets) && uniqWallets > 0
    ? Math.round((vol24h / uniqWallets) * 100) / 100
    : null;
  const vBuy = Number(overview?.vBuy24hUsd);
  const vSell = Number(overview?.vSell24hUsd);
  const buySellVolumeSkewPct = Number.isFinite(vBuy) && Number.isFinite(vSell) && (vBuy + vSell) > 0
    ? Math.round((Math.max(vBuy, vSell) / (vBuy + vSell)) * 10000) / 100
    : null;
  return {
    top5VolumeSharePct,
    washBotCount: washChurnTraders.length,
    washChurnTraders: washChurnTraders.map((t) => t.owner).slice(0, 5),
    uniqueWallet24h: Number.isFinite(uniqWallets) ? uniqWallets : null,
    volPerUniqueWalletUsd,
    buySellVolumeSkewPct,
    priceChange5mPct: Number.isFinite(Number(overview?.priceChange5mPct)) ? Number(overview.priceChange5mPct) : null
  };
}

export async function fetchBirdeyeTokenBundle(mint, opts = {}) {
  const fetchedAt = new Date().toISOString();
  const apiKey = opts.apiKey ?? getBirdeyeApiKey();
  if (!apiKey) {
    return {
      enabled: false,
      mode: "zero-key",
      fetchedAt,
      overview: null,
      security: null,
      holders: [],
      topTraders24h: [],
      washMetrics: null,
      provenance: [],
      endpointsCalled: []
    };
  }

  const reqOpts = { ...opts, apiKey };
  const [ovRes, secRes, holdRes, trdRes] = await Promise.all([
    birdeyeGet(`/defi/token_overview?address=${encodeURIComponent(mint)}`, reqOpts),
    birdeyeGet(`/defi/token_security?address=${encodeURIComponent(mint)}`, reqOpts),
    birdeyeGet(`/defi/v3/token/holder?address=${encodeURIComponent(mint)}&offset=0&limit=20&mode=wallet&ui_amount_mode=scaled`, reqOpts),
    birdeyeGet(`/defi/v2/tokens/top_traders?address=${encodeURIComponent(mint)}&time_frame=24h&sort_type=desc&sort_by=volume&offset=0&limit=10`, reqOpts)
  ]);

  const provenance = [ovRes, secRes, holdRes, trdRes].map((r) => ({
    source: "birdeye",
    tool: r.endpoint,
    fetchedAt: r.fetchedAt,
    ok: r.ok,
    latencyMs: r.latencyMs,
    reason: r.reason || null
  }));
  const endpointsCalled = provenance.filter((p) => p.ok).map((p) => p.tool);

  const strictNum = (v) => {
    if (typeof v !== "number" && typeof v !== "string") return null;
    if (typeof v === "string" && v.trim() === "") return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  const ov = ovRes.ok && ovRes.data ? {
    symbol: ovRes.data.symbol || null,
    name: ovRes.data.name || null,
    priceUsd: strictNum(ovRes.data.price),
    liquidityUsd: strictNum(ovRes.data.liquidity),
    mcapUsd: strictNum(ovRes.data.mc ?? ovRes.data.marketCap),
    vol24hUsd: strictNum(ovRes.data.v24hUSD),
    vBuy24hUsd: strictNum(ovRes.data.vBuy24hUSD),
    vSell24hUsd: strictNum(ovRes.data.vSell24hUSD),
    uniqueWallet24h: strictNum(ovRes.data.uniqueWallet24h),
    trade24h: strictNum(ovRes.data.trade24h),
    buy24h: strictNum(ovRes.data.buy24h),
    sell24h: strictNum(ovRes.data.sell24h),
    priceChange5mPct: strictNum(ovRes.data.priceChange5mPercent),
    numberMarkets: strictNum(ovRes.data.numberMarkets),
    supply: strictNum(ovRes.data.supply),
    holderCount: strictNum(ovRes.data.holder),
    priceChange24hPct: strictNum(ovRes.data.priceChange24hPercent),
    fetchedAt: ovRes.fetchedAt
  } : null;

  const sec = secRes.ok && secRes.data ? {
    creatorAddress: secRes.data.creatorAddress || null,
    creatorPercentage: strictNum(secRes.data.creatorPercentage),
    top10HolderPercent: strictNum(secRes.data.top10HolderPercent),
    freezeAuthority: secRes.data.freezeAuthority ?? null,
    mintAuthority: secRes.data.mintAuthority ?? null,
    isToken2022: Boolean(secRes.data.isToken2022),
    transferFeeEnable: Boolean(secRes.data.transferFeeEnable),
    mutableMetadata: secRes.data.mutableMetadata ?? null,
    fetchedAt: secRes.fetchedAt
  } : null;

  const rawItems = holdRes.ok && Array.isArray(holdRes.data?.items) ? holdRes.data.items : [];
  const ovSupply = ov?.supply && ov.supply > 0 ? ov.supply : null;
  const holders = rawItems.map((h) => {
    const uiAmt = strictNum(h.ui_amount);
    const rawPct = strictNum(h.percentage);
    const computedPct = rawPct !== null ? rawPct : (uiAmt !== null && ovSupply ? Math.min(100, Math.round((uiAmt / ovSupply) * 10000) / 100) : null);
    return {
      owner: h.owner || h.address || null,
      tokenAccount: h.token_account || null,
      amountRaw: h.amount !== undefined && h.amount !== null ? String(h.amount) : null,
      decimals: strictNum(h.decimals),
      uiAmount: uiAmt,
      pct: computedPct,
      label: h.label || null
    };
  }).filter((h) => Boolean(h.owner));

  const rawTraders = trdRes.ok && Array.isArray(trdRes.data?.items) ? trdRes.data.items : [];
  const topTraders24h = rawTraders.map((t) => ({
    owner: t.owner || null,
    volumeUsd: strictNum(t.volume),
    buyVolumeUsd: strictNum(t.volumeBuy),
    sellVolumeUsd: strictNum(t.volumeSell),
    trades: strictNum(t.trade),
    tradeBuy: strictNum(t.tradeBuy),
    tradeSell: strictNum(t.tradeSell),
    tags: Array.isArray(t.tags) ? t.tags : []
  })).filter((t) => Boolean(t.owner));
  const washMetrics = (ov || topTraders24h.length > 0) ? computeBirdeyeWashMetrics(ov, topTraders24h) : null;

  // v1.4.0 honest degrade: a configured key that failed (401/429/timeout) on EVERY call never reports "hybrid-birdeye".
  const anySucceeded = endpointsCalled.length > 0;
  const coreSucceeded = endpointsCalled.some((e) => e.includes("token_overview") || e.includes("token_security"));
  return {
    enabled: anySucceeded,
    mode: coreSucceeded ? "hybrid-birdeye" : anySucceeded ? "partial-birdeye" : "zero-key-fallback",
    keyConfigured: true,
    fetchedAt,
    overview: ov,
    security: sec,
    holders,
    topTraders24h,
    washMetrics,
    provenance,
    endpointsCalled
  };
}

export function buildMockBirdeyeBundle(mint = "So1MockBirdeye111111111111111111111111111111") {
  const fetchedAt = "2026-12-23T15:00:00.000Z";
  return {
    enabled: true,
    mode: "mock-birdeye",
    fetchedAt,
    overview: {
      symbol: "MOCKBE",
      name: "Mock Birdeye Cross-Check Token",
      priceUsd: 0.042,
      liquidityUsd: 145_000,
      mcapUsd: 4_200_000,
      vol24hUsd: 380_000,
      holderCount: 1840,
      priceChange24hPct: -14.2,
      fetchedAt
    },
    security: {
      creatorAddress: "CreatorMock111111111111111111111111111111111",
      creatorPercentage: 0.02,
      top10HolderPercent: 0.34,
      freezeAuthority: null,
      mintAuthority: null, // Deliberately missing from indexer to test raw RPC rescue
      isToken2022: true,
      transferFeeEnable: true,
      mutableMetadata: false,
      fetchedAt
    },
    holders: [
      { owner: "BinanceHotWallet1111111111111111111111111111", uiAmount: 11_000_000, pct: 11.0, label: "Binance Hot Wallet" },
      { owner: "WhaleAlpha1111111111111111111111111111111111", uiAmount: 6_200_000, pct: 6.2, label: null }
    ],
    topTraders24h: [
      { owner: "TraderOne11111111111111111111111111111111111", volumeUsd: 92_000, buyVolumeUsd: 21_000, sellVolumeUsd: 71_000, trades: 14 }
    ],
    washMetrics: computeBirdeyeWashMetrics(
      { vol24hUsd: 380_000, uniqueWallet24h: 420, vBuy24hUsd: 180_000, vSell24hUsd: 200_000 },
      [{ owner: "TraderOne11111111111111111111111111111111111", volumeUsd: 92_000, buyVolumeUsd: 21_000, sellVolumeUsd: 71_000, trades: 14 }]
    ),
    provenance: [
      { source: "birdeye", tool: "birdeye:/defi/token_overview", fetchedAt, ok: true, latencyMs: 42, reason: null },
      { source: "birdeye", tool: "birdeye:/defi/token_security", fetchedAt, ok: true, latencyMs: 38, reason: null }
    ],
    endpointsCalled: ["birdeye:/defi/token_overview", "birdeye:/defi/token_security"]
  };
}

// Cross-verify raw Solana RPC + DexScreener + Birdeye + Solscan
// Explicitly implements Dat's Slide #18 checks:
//  1) Flag liquidity divergence across providers & advise planning around the lower conservative figure.
//  2) Flag when raw RPC binary decode rescues an indexer field omitted by Birdeye/Solscan (e.g. mintAuthority).
export function detectSourceDivergence({ mintInfo, pools, birdeye, solscan }) {
  const findings = [];
  const liqPoints = [];
  const dexLiq = Number(pools?.totalLiquidityUsd);
  if (Number.isFinite(dexLiq) && dexLiq > 0) liqPoints.push({ source: "dexscreener", usd: dexLiq });
  const beLiq = Number(birdeye?.overview?.liquidityUsd);
  if (Number.isFinite(beLiq) && beLiq > 0) liqPoints.push({ source: "birdeye:/defi/token_overview", usd: beLiq });
  const ssLiq = Number(solscan?.statistic?.liquidityUsd);
  if (Number.isFinite(ssLiq) && ssLiq > 0) liqPoints.push({ source: "solscan:/token/statistic", usd: ssLiq });

  let conservativeLiquidityUsd = liqPoints.length > 0 ? Math.min(...liqPoints.map((x) => x.usd)) : null;
  let liquidityDivergenceRatio = null;

  if (liqPoints.length >= 2) {
    const hi = Math.max(...liqPoints.map((x) => x.usd));
    const lo = Math.min(...liqPoints.map((x) => x.usd));
    liquidityDivergenceRatio = lo > 0 ? Math.round((hi / lo) * 100) / 100 : null;
    if (liquidityDivergenceRatio !== null && liquidityDivergenceRatio >= 2.2) {
      findings.push({
        id: "liquidity-source-divergence",
        severity: "observation",
        title: `Liquidity sources diverge ${liquidityDivergenceRatio}x`,
        detail: `${liqPoints.map((p) => `${p.source}=$${Math.round(p.usd).toLocaleString("en-US")}`).join(" vs ")}. Plan execution sizing around the lower conservative bound ($${Math.round(lo).toLocaleString("en-US")}).`
      });
    }
  }

  if (birdeye?.security && mintInfo) {
    if (!birdeye.security.mintAuthority && mintInfo.mintAuthority) {
      findings.push({
        id: "rpc-rescued-mint-authority",
        severity: "alert",
        title: "Raw RPC binary decode caught active mintAuthority omitted by indexer",
        detail: `Birdeye token_security reported mintAuthority=null, but raw Solana RPC mint bytes show active MintAuthority ${mintInfo.mintAuthority}.`
      });
    }
    if (!birdeye.security.freezeAuthority && mintInfo.freezeAuthority) {
      findings.push({
        id: "rpc-rescued-freeze-authority",
        severity: "alert",
        title: "Raw RPC binary decode caught active freezeAuthority omitted by indexer",
        detail: `Birdeye token_security reported freezeAuthority=null, but raw Solana RPC mint bytes show active FreezeAuthority ${mintInfo.freezeAuthority}.`
      });
    }
  }

  return {
    sourcesCompared: liqPoints.map((p) => p.source),
    liquidityPoints: liqPoints,
    conservativeLiquidityUsd,
    liquidityDivergenceRatio,
    findings
  };
}

export function clearBirdeyeCache() {
  responseCache.clear();
}
