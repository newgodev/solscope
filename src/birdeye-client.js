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
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(`${BIRDEYE_BASE}${pathWithQuery}`, {
      method: "GET",
      headers: {
        Accept: "application/json",
        "X-API-KEY": cleanKey,
        "x-chain": chain,
        "User-Agent": `SolScope/${VERSION}`
      },
      signal: controller.signal
    });
    const latencyMs = Date.now() - t0;
    if (!res.ok) {
      return { ok: false, data: null, status: res.status, reason: `HTTP ${res.status}`, source: "birdeye", endpoint, fetchedAt, latencyMs };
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
}

export async function fetchBirdeyeMultiPrice(mints, opts = {}) {
  const clean = (mints || []).filter(Boolean).slice(0, 20);
  if (clean.length === 0) return { ok: false, data: null, reason: "No mints provided", source: "birdeye", endpoint: "birdeye:/defi/multi_price", fetchedAt: new Date().toISOString(), latencyMs: 0 };
  return birdeyeGet(`/defi/multi_price?list_address=${encodeURIComponent(clean.join(","))}`, opts);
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
      provenance: [],
      endpointsCalled: []
    };
  }

  const reqOpts = { ...opts, apiKey };
  const [ovRes, secRes, holdRes, trdRes] = await Promise.all([
    birdeyeGet(`/defi/token_overview?address=${encodeURIComponent(mint)}`, reqOpts),
    birdeyeGet(`/defi/token_security?address=${encodeURIComponent(mint)}`, reqOpts),
    birdeyeGet(`/defi/v3/token/holder?address=${encodeURIComponent(mint)}&offset=0&limit=10`, reqOpts),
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
  const holders = rawItems.map((h) => ({
    owner: h.owner || h.address || null,
    uiAmount: strictNum(h.ui_amount),
    pct: strictNum(h.percentage),
    label: h.label || null
  })).filter((h) => Boolean(h.owner));

  const rawTraders = trdRes.ok && Array.isArray(trdRes.data?.items) ? trdRes.data.items : [];
  const topTraders24h = rawTraders.map((t) => ({
    owner: t.owner || null,
    volumeUsd: strictNum(t.volume),
    buyVolumeUsd: strictNum(t.volumeBuy),
    sellVolumeUsd: strictNum(t.volumeSell),
    trades: strictNum(t.trade)
  })).filter((t) => Boolean(t.owner));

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
