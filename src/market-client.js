// Zero-API-key public Solana market & indexed holder clients:
// - DexScreener public Solana DEX pairs API (incl. 5m/1h/24h txns & price deltas)
// - DexScreener public Solana boosted/latest token discovery + 30-mint batch endpoint
// - Raydium v3 public pools API (CLMM/CPMM/Standard pool types + exact LP fee rates)
// - Jupiter Lite Tokens v2 public API (verification, organic score, holder count, audit %)
// - RugCheck public API (indexed top-20 holders fallback when public RPC blocks getTokenLargestAccounts)
// - Jupiter Lite Swap v1 Quote API (live executable multi-hop Solana mainnet quotes)

import { VERSION } from "./version.js";

const DEFAULT_HEADERS = {
  Accept: "application/json",
  "User-Agent": `SolScope/${VERSION} (Solana Build Station Inspector)`
};

async function fetchJsonSafe(url, timeoutMs = 8000, maxRetries = 1) {
  const t0 = Date.now();
  let lastErr = { ok: false, status: 0, latencyMs: 0, data: null, error: "Request failed" };
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const res = await fetch(url, {
        headers: DEFAULT_HEADERS,
        redirect: "manual",
        signal: AbortSignal.timeout(timeoutMs)
      });
      const latencyMs = Date.now() - t0;
      if (res.status >= 300 && res.status < 400) {
        res.body?.cancel?.().catch?.(() => {});
        return { ok: false, status: res.status, latencyMs, data: null, error: `Blocked HTTP ${res.status} redirect` };
      }
      if (res.ok) {
        try {
          const data = await res.json();
          return { ok: true, status: res.status, latencyMs, data, error: null };
        } catch (parseErr) {
          return { ok: false, status: res.status, latencyMs, data: null, error: `Malformed JSON (${parseErr.message})` };
        }
      }
      const raHeader = res.headers?.get?.("retry-after");
      res.body?.cancel?.().catch?.(() => {});
      lastErr = { ok: false, status: res.status, latencyMs, data: null, error: `HTTP ${res.status}` };
      if ((res.status === 429 || res.status >= 500) && attempt < maxRetries) {
        let waitMs = 450 * (attempt + 1);
        if (res.status === 429 && raHeader) {
          const num = Number(raHeader);
          const raMs = Number.isFinite(num) && num >= 0 ? num * 1000 : (Number.isFinite(Date.parse(raHeader)) ? Math.max(0, Date.parse(raHeader) - Date.now()) : null);
          if (raMs !== null && raMs > 2000) return lastErr;
          if (raMs !== null) waitMs = Math.min(1500, Math.max(200, raMs));
        }
        await new Promise((r) => setTimeout(r, waitMs));
        continue;
      }
      return lastErr;
    } catch (err) {
      lastErr = {
        ok: false,
        status: 0,
        latencyMs: Date.now() - t0,
        data: null,
        error: err?.name === "TimeoutError" ? "Timeout" : err.message
      };
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 350));
        continue;
      }
    }
  }
  return lastErr;
}

function mapDexPair(p, mint) {
  const isBase = p.baseToken?.address === mint;
  const counter = isBase ? p.quoteToken : p.baseToken;
  const target = isBase ? p.baseToken : p.quoteToken;
  const liqUsd = Number(p.liquidity?.usd || 0);
  const vol24hUsd = Number(p.volume?.h24 || 0);
  const vol5mUsd = Number(p.volume?.m5);
  const priceUsd = isBase ? Number(p.priceUsd || 0) : null;
  const buys24h = Number(p.txns?.h24?.buys || 0);
  const sells24h = Number(p.txns?.h24?.sells || 0);
  const buys5m = p.txns?.m5?.buys !== undefined ? Number(p.txns.m5.buys) : null;
  const sells5m = p.txns?.m5?.sells !== undefined ? Number(p.txns.m5.sells) : null;
  const priceChange5m = p.priceChange?.m5 !== undefined ? Number(p.priceChange.m5) : null;
  const priceChange1h = p.priceChange?.h1 !== undefined ? Number(p.priceChange.h1) : null;
  return {
    source: "dexscreener",
    dexId: p.dexId || "unknown",
    labels: Array.isArray(p.labels) ? p.labels : [],
    pairAddress: p.pairAddress,
    url: p.url || `https://dexscreener.com/solana/${p.pairAddress}`,
    baseAddress: target?.address || mint || "",
    baseMint: target?.address || mint || "",
    baseSymbol: target?.symbol || "",
    baseName: target?.name || "",
    quoteSymbol: counter?.symbol || "",
    quoteAddress: counter?.address || "",
    quoteMint: counter?.address || "",
    priceUsd: Number.isFinite(priceUsd) && priceUsd > 0 ? priceUsd : null,
    liquidityUsd: Number.isFinite(liqUsd) ? liqUsd : 0,
    volume24hUsd: Number.isFinite(vol24hUsd) ? vol24hUsd : 0,
    volume5mUsd: Number.isFinite(vol5mUsd) ? vol5mUsd : null,
    fdvUsd: Number.isFinite(Number(p.fdv)) ? Number(p.fdv) : null,
    marketCapUsd: Number.isFinite(Number(p.marketCap)) ? Number(p.marketCap) : null,
    priceChange24h: Number.isFinite(Number(p.priceChange?.h24)) ? Number(p.priceChange.h24) : null,
    priceChange1h: Number.isFinite(priceChange1h) ? priceChange1h : null,
    priceChange5m: Number.isFinite(priceChange5m) ? priceChange5m : null,
    buys24h,
    sells24h,
    buys5m: Number.isFinite(buys5m) ? buys5m : null,
    sells5m: Number.isFinite(sells5m) ? sells5m : null,
    pairCreatedAt: p.pairCreatedAt || null,
    poolType: Array.isArray(p.labels) && p.labels.length > 0 ? p.labels.join("/") : "AMM",
    feeRateBps: null
  };
}

/**
 * Fetch Solana DEX pairs from DexScreener public API.
 */
export async function fetchDexScreenerPools(mint) {
  const res = await fetchJsonSafe(
    `https://api.dexscreener.com/latest/dex/tokens/${encodeURIComponent(mint)}`,
    9000
  );
  if (!res.ok || !Array.isArray(res.data?.pairs)) {
    return { ok: false, pools: [], latencyMs: res.latencyMs, error: res.error || "No pairs" };
  }

  const solanaPairs = res.data.pairs
    .filter((p) => p && typeof p === "object" && p.chainId === "solana")
    .map((p) => mapDexPair(p, mint))
    .sort((a, b) => b.liquidityUsd - a.liquidityUsd);

  return { ok: true, pools: solanaPairs, latencyMs: res.latencyMs };
}

/**
 * Discover active/newly-profiled Solana tokens via DexScreener zero-key public feeds,
 * then batch-enrich up to 30 mints in a single /tokens/v1/solana/ call.
 */
export async function fetchDexScreenerRecentSolanaTokens(limit = 25) {
  const [boostsRes, profilesRes] = await Promise.all([
    fetchJsonSafe("https://api.dexscreener.com/token-boosts/latest/v1", 8000, 0),
    fetchJsonSafe("https://api.dexscreener.com/token-profiles/latest/v1", 8000, 0)
  ]);

  const seen = new Set();
  const candidates = [];
  const collect = (arr) => {
    if (!Array.isArray(arr)) return;
    for (const item of arr) {
      if (item?.chainId !== "solana" || !item?.tokenAddress) continue;
      const addr = String(item.tokenAddress).trim();
      if (!addr || seen.has(addr)) continue;
      seen.add(addr);
      candidates.push({ mint: addr, icon: item.icon || null });
      if (candidates.length >= Math.min(30, Math.max(10, limit + 10))) break;
    }
  };
  collect(boostsRes.data);
  collect(profilesRes.data);

  if (candidates.length === 0) {
    return {
      ok: false,
      tokens: [],
      endpoints: ["/token-boosts/latest/v1", "/token-profiles/latest/v1"],
      error: boostsRes.error || profilesRes.error || "No Solana tokens returned"
    };
  }

  const iconByMint = new Map(candidates.map((c) => [c.mint, c.icon]));
  const batchMints = candidates.slice(0, 30).map((c) => c.mint).join(",");
  const pairsRes = await fetchJsonSafe(
    `https://api.dexscreener.com/tokens/v1/solana/${encodeURIComponent(batchMints)}`,
    9000,
    1
  );
  if (!pairsRes.ok || !Array.isArray(pairsRes.data)) {
    return {
      ok: false,
      tokens: [],
      endpoints: ["/token-boosts/latest/v1", "/token-profiles/latest/v1", "/tokens/v1/solana/:mints"],
      error: pairsRes.error || "Batch pair lookup failed"
    };
  }

  // Group pairs by base token address
  const grouped = new Map();
  for (const p of pairsRes.data) {
    if (p?.chainId !== "solana" || !p?.baseToken?.address) continue;
    const mint = p.baseToken.address;
    const mapped = mapDexPair(p, mint);
    const list = grouped.get(mint) || [];
    list.push(mapped);
    grouped.set(mint, list);
  }

  const tokens = [];
  for (const [mint, list] of grouped.entries()) {
    list.sort((a, b) => b.liquidityUsd - a.liquidityUsd);
    const top = list[0];
    const totalLiq = list.reduce((s, x) => s + x.liquidityUsd, 0);
    const totalVol = list.reduce((s, x) => s + x.volume24hUsd, 0);
    let earliestMs = Infinity;
    for (const x of list) {
      if (typeof x.pairCreatedAt === "number" && x.pairCreatedAt > 1_500_000_000) {
        const ms = x.pairCreatedAt > 1e12 ? x.pairCreatedAt : x.pairCreatedAt * 1000;
        if (ms < earliestMs) earliestMs = ms;
      }
    }
    tokens.push({
      mint,
      symbol: top.baseSymbol || mint.slice(0, 6),
      name: top.baseName || top.baseSymbol || "Unknown Token",
      icon: iconByMint.get(mint) || null,
      platform: top.dexId,
      priceUsd: top.priceUsd,
      liquidityUsd: totalLiq,
      volume24hUsd: totalVol,
      marketCapUsd: top.marketCapUsd ?? top.fdvUsd ?? null,
      priceChange24h: top.priceChange24h,
      priceChange5m: top.priceChange5m,
      buys5m: top.buys5m,
      sells5m: top.sells5m,
      firstListingMs: Number.isFinite(earliestMs) ? earliestMs : null,
      poolCount: list.length
    });
  }

  return {
    ok: true,
    tokens,
    endpoints: [
      "dexscreener:/token-boosts/latest/v1",
      "dexscreener:/token-profiles/latest/v1",
      "dexscreener:/tokens/v1/solana/:batch"
    ]
  };
}

/**
 * Fetch Raydium v3 pool metadata to enrich LP feeRate & pool architecture (Standard/Concentrated/CPMM).
 */
export async function fetchRaydiumPools(mint) {
  const url =
    `https://api-v3.raydium.io/pools/info/mint?mint1=${encodeURIComponent(mint)}` +
    `&poolType=all&poolSortField=liquidity&sortType=desc&pageSize=8&page=1`;
  const res = await fetchJsonSafe(url, 8000);
  const rows = res.data?.data?.data;
  if (!res.ok || !Array.isArray(rows)) {
    return { ok: false, pools: [], byId: new Map(), latencyMs: res.latencyMs, error: res.error };
  }

  const byId = new Map();
  const pools = rows.map((p) => {
    const feeRateBps = typeof p.feeRate === "number" ? Math.round(p.feeRate * 10000 * 100) / 100 : null;
    const item = {
      id: p.id,
      poolType: p.type || "Standard",
      tvlUsd: Number(p.tvl || 0),
      feeRateBps,
      dayVolumeUsd: Number(p.day?.volume || 0),
      mintA: p.mintA?.address,
      mintB: p.mintB?.address,
      lpMint: p.lpMint?.address || null,
      burnPercent: typeof p.burnPercent === "number" && Number.isFinite(p.burnPercent) ? p.burnPercent : null
    };
    if (p.id) byId.set(p.id, item);
    return item;
  });

  return { ok: true, pools, byId, latencyMs: res.latencyMs };
}

/**
 * Fetch token metadata, verification, organic score, and audit summary from Jupiter Lite Tokens v2.
 */
const JUP_META_CACHE = new Map();
const JUP_META_TTL_MS = 5 * 60 * 1000;

export async function fetchJupiterTokenMeta(mint) {
  const hit = JUP_META_CACHE.get(mint);
  if (hit && Date.now() - hit.ts < JUP_META_TTL_MS) return hit.val;
  const t0 = Date.now();
  const url = `https://lite-api.jup.ag/tokens/v2/search?query=${encodeURIComponent(mint)}`;
  let res = await fetchJsonSafe(url, 4000, 0);
  if (!res.ok && res.status === 429) {
    await new Promise((r) => setTimeout(r, 650));
    res = await fetchJsonSafe(url, 4000, 0);
  }
  const totalLatencyMs = Date.now() - t0;
  if (!res.ok) {
    return { ok: false, status: "unavailable", unavailable: true, token: null, latencyMs: totalLatencyMs, error: res.error || `HTTP ${res.status}` };
  }
  if (!Array.isArray(res.data)) {
    return { ok: false, status: "unavailable", unavailable: true, token: null, latencyMs: totalLatencyMs, error: "Malformed Jupiter response (expected array)" };
  }
  if (res.data.length === 0) {
    return { ok: false, status: "unverified", unavailable: false, token: null, latencyMs: totalLatencyMs, error: "Not indexed" };
  }
  const exact = res.data.find((t) => t && t.id === mint) || null;
  if (!exact) {
    return { ok: false, status: "unverified", unavailable: false, token: null, latencyMs: totalLatencyMs, error: "Exact mint not found" };
  }
  const out = {
    ok: true,
    status: exact.isVerified ? "verified" : "unverified",
    unavailable: false,
    latencyMs: totalLatencyMs,
    token: {
      mint: exact.id,
      symbol: exact.symbol || null,
      name: exact.name || null,
      icon: exact.icon || null,
      decimals: exact.decimals ?? null,
      usdPrice: typeof exact.usdPrice === "number" ? exact.usdPrice : null,
      liquidityUsd: typeof exact.liquidity === "number" ? exact.liquidity : null,
      mcapUsd: typeof exact.mcap === "number" ? exact.mcap : null,
      fdvUsd: typeof exact.fdv === "number" ? exact.fdv : null,
      holderCount: typeof exact.holderCount === "number" ? exact.holderCount : null,
      isVerified: Boolean(exact.isVerified),
      organicScore: typeof exact.organicScore === "number" ? Math.round(exact.organicScore * 10) / 10 : null,
      topHoldersPctAudit:
        typeof exact.audit?.topHoldersPercentage === "number"
          ? Math.round(exact.audit.topHoldersPercentage * 100) / 100
          : null,
      devBalancePct:
        typeof exact.audit?.devBalancePercentage === "number"
          ? exact.audit.devBalancePercentage
          : null
    }
  };
  if (JUP_META_CACHE.size > 200) JUP_META_CACHE.clear();
  JUP_META_CACHE.set(mint, { ts: Date.now(), val: out });
  return out;
}

/**
 * Fetch indexed top-20 holders from RugCheck public API as provenance-tagged fallback
 * when unauthenticated public Solana RPCs throttle/block getTokenLargestAccounts.
 */
export async function fetchRugCheckHolders(mint) {
  const res = await fetchJsonSafe(
    `https://api.rugcheck.xyz/v1/tokens/${encodeURIComponent(mint)}/report`,
    9000
  );
  if (!res.ok || !res.data) {
    return { ok: false, holders: [], totalHolders: null, latencyMs: res.latencyMs, error: res.error };
  }
  const known = res.data.knownAccounts || {};
  const rawHolders = Array.isArray(res.data.topHolders) ? res.data.topHolders : [];
  const holders = rawHolders.slice(0, 20).map((h) => ({
    address: h.address,
    owner: h.owner || null,
    amountRaw:
      typeof h.amount === "string"
        ? h.amount
        : Number.isFinite(h.amount)
        ? BigInt(Math.trunc(h.amount)).toString()
        : "0",
    decimals: h.decimals,
    reportedPct: typeof h.pct === "number" ? h.pct : null,
    insider: Boolean(h.insider),
    knownLabel: known[h.owner]?.name || known[h.address]?.name || null,
    knownType: known[h.owner]?.type || known[h.address]?.type || null
  }));

  const rawMarkets = Array.isArray(res.data.markets) ? res.data.markets : [];
  const markets = rawMarkets
    .filter((m) => m && typeof m === "object")
    .map((m) => {
      const lp = m.lp && typeof m.lp === "object" ? m.lp : {};
      const liqUsd = Number(lp.baseUSD || 0) + Number(lp.quoteUSD || 0);
      return {
        pubkey: m.pubkey || null,
        programId: m.programId || m.programID || null,
        marketType: m.marketType || null,
        mintA: m.mintA || null,
        mintB: m.mintB || null,
        mintLP: m.mintLP || null,
        liquidityUsd: Number.isFinite(liqUsd) ? liqUsd : 0,
        lp: {
          baseUSD: typeof lp.baseUSD === "number" && Number.isFinite(lp.baseUSD) ? lp.baseUSD : null,
          quoteUSD: typeof lp.quoteUSD === "number" && Number.isFinite(lp.quoteUSD) ? lp.quoteUSD : null,
          lpLockedPct: typeof lp.lpLockedPct === "number" ? lp.lpLockedPct : null,
          lpLocked: typeof lp.lpLocked === "number" ? lp.lpLocked : null,
          lpLockedUSD: typeof lp.lpLockedUSD === "number" ? lp.lpLockedUSD : null,
          lpUnlocked: typeof lp.lpUnlocked === "number" ? lp.lpUnlocked : null,
          lpBurned: typeof lp.lpBurned === "number" ? lp.lpBurned : null,
          lpMaxSupply: typeof lp.lpMaxSupply === "number" ? lp.lpMaxSupply : null,
          lpCurrentSupply: typeof lp.lpCurrentSupply === "number" ? lp.lpCurrentSupply : null,
          lpTotalSupply: typeof lp.lpTotalSupply === "number" ? lp.lpTotalSupply : null,
          holders: Array.isArray(lp.holders) ? lp.holders.slice(0, 20) : null
        }
      };
    })
    .sort((a, b) => (b.liquidityUsd || 0) - (a.liquidityUsd || 0))
    .slice(0, 16);

  const rawLockers = res.data.lockers && typeof res.data.lockers === "object" ? res.data.lockers : null;
  const lockers = rawLockers
    ? (Array.isArray(rawLockers) ? rawLockers.map((lk) => [null, lk]) : Object.entries(rawLockers))
        .slice(0, 32)
        .filter(([, lk]) => lk && typeof lk === "object")
        .map(([key, lk]) => ({
          ...lk,
          pubkey: lk.pubkey || key || null,
          address: lk.address || key || null,
          programId: lk.programID || lk.programId || lk.ownerProgram || null,
          ownerProgram: lk.ownerProgram || lk.programID || lk.programId || null,
          tokenAccount: lk.tokenAccount || null,
          owner: lk.owner || null,
          type: lk.type || null,
          unlockDate: lk.unlockDate ?? null,
          usdcLocked: typeof lk.usdcLocked === "number" ? lk.usdcLocked : null
        }))
    : [];

  return {
    ok: holders.length > 0,
    reportOk: true,
    marketsOk: markets.length > 0,
    holders,
    markets,
    lockers,
    knownAccounts: known,
    totalMarketLiquidity: typeof res.data.totalMarketLiquidity === "number" ? res.data.totalMarketLiquidity : null,
    totalHolders: typeof res.data.totalHolders === "number" && res.data.totalHolders > 0 ? res.data.totalHolders : null,
    latencyMs: res.latencyMs,
    error: holders.length === 0 ? "RugCheck returned no topHolders for this mint" : null
  };
}

/**
 * Fetch a live executable swap quote from Jupiter Lite v1 (zero API key!).
 */
export async function fetchJupiterQuote(inputMint, outputMint, amountRaw, slippageBps = 100) {
  const url =
    `https://lite-api.jup.ag/swap/v1/quote?inputMint=${encodeURIComponent(inputMint)}` +
    `&outputMint=${encodeURIComponent(outputMint)}` +
    `&amount=${encodeURIComponent(String(amountRaw))}` +
    `&slippageBps=${slippageBps}`;
  const res = await fetchJsonSafe(url, 8000);
  if (!res.ok || !res.data || !res.data.outAmount) {
    return {
      ok: false,
      latencyMs: res.latencyMs,
      error: res.data?.error || res.error || "No route"
    };
  }
  const routeLabels = (res.data.routePlan || []).map((step) => {
    const lbl = step.swapInfo?.label || "DEX";
    const pct = step.percent ?? 100;
    return pct < 100 ? `${lbl} (${pct}%)` : lbl;
  });
  return {
    ok: true,
    latencyMs: res.latencyMs,
    inAmount: String(res.data.inAmount),
    outAmount: String(res.data.outAmount),
    priceImpactPct: Number(res.data.priceImpactPct || 0),
    routeLabels: [...new Set(routeLabels)],
    hops: (res.data.routePlan || []).length
  };
}
