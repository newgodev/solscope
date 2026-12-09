// Zero-API-key public Solana market & indexed holder clients:
// - DexScreener public Solana DEX pairs API
// - Raydium v3 public pools API (CLMM/CPMM/Standard pool types + exact LP fee rates)
// - Jupiter Lite Tokens v2 public API (verification, organic score, holder count, audit %)
// - RugCheck public API (indexed top-20 holders fallback when public RPC blocks getTokenLargestAccounts)
// - Jupiter Lite Swap v1 Quote API (live executable multi-hop Solana mainnet quotes)

const DEFAULT_HEADERS = {
  Accept: "application/json",
  "User-Agent": "SolScope/0.1.0 (Solana Build Station Inspector)"
};

async function fetchJsonSafe(url, timeoutMs = 8000, maxRetries = 1) {
  const t0 = Date.now();
  let lastErr = { ok: false, status: 0, latencyMs: 0, data: null, error: "Request failed" };
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const res = await fetch(url, {
        headers: DEFAULT_HEADERS,
        signal: AbortSignal.timeout(timeoutMs)
      });
      const latencyMs = Date.now() - t0;
      if (res.ok) {
        const data = await res.json();
        return { ok: true, status: res.status, latencyMs, data, error: null };
      }
      lastErr = { ok: false, status: res.status, latencyMs, data: null, error: `HTTP ${res.status}` };
      if ((res.status === 429 || res.status >= 500) && attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 450 * (attempt + 1)));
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
    .filter((p) => p.chainId === "solana")
    .map((p) => {
      const isBase = p.baseToken?.address === mint;
      const counter = isBase ? p.quoteToken : p.baseToken;
      const target = isBase ? p.baseToken : p.quoteToken;
      const liqUsd = Number(p.liquidity?.usd || 0);
      const vol24hUsd = Number(p.volume?.h24 || 0);
      const priceUsd = isBase ? Number(p.priceUsd || 0) : null;
      const buys24h = Number(p.txns?.h24?.buys || 0);
      const sells24h = Number(p.txns?.h24?.sells || 0);
      return {
        source: "dexscreener",
        dexId: p.dexId || "unknown",
        labels: Array.isArray(p.labels) ? p.labels : [],
        pairAddress: p.pairAddress,
        url: p.url || `https://dexscreener.com/solana/${p.pairAddress}`,
        baseSymbol: target?.symbol || "",
        baseName: target?.name || "",
        quoteSymbol: counter?.symbol || "",
        quoteAddress: counter?.address || "",
        priceUsd: Number.isFinite(priceUsd) && priceUsd > 0 ? priceUsd : null,
        liquidityUsd: Number.isFinite(liqUsd) ? liqUsd : 0,
        volume24hUsd: Number.isFinite(vol24hUsd) ? vol24hUsd : 0,
        fdvUsd: Number.isFinite(Number(p.fdv)) ? Number(p.fdv) : null,
        marketCapUsd: Number.isFinite(Number(p.marketCap)) ? Number(p.marketCap) : null,
        priceChange24h: Number.isFinite(Number(p.priceChange?.h24)) ? Number(p.priceChange.h24) : null,
        buys24h,
        sells24h,
        pairCreatedAt: p.pairCreatedAt || null,
        poolType: Array.isArray(p.labels) && p.labels.length > 0 ? p.labels.join("/") : "AMM",
        feeRateBps: null
      };
    })
    .sort((a, b) => b.liquidityUsd - a.liquidityUsd);

  return { ok: true, pools: solanaPairs, latencyMs: res.latencyMs };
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
      mintB: p.mintB?.address
    };
    if (p.id) byId.set(p.id, item);
    return item;
  });

  return { ok: true, pools, byId, latencyMs: res.latencyMs };
}

/**
 * Fetch token metadata, verification, organic score, and audit summary from Jupiter Lite Tokens v2.
 */
export async function fetchJupiterTokenMeta(mint) {
  const res = await fetchJsonSafe(
    `https://lite-api.jup.ag/tokens/v2/search?query=${encodeURIComponent(mint)}`,
    8000
  );
  if (!res.ok || !Array.isArray(res.data) || res.data.length === 0) {
    return { ok: false, token: null, latencyMs: res.latencyMs, error: res.error || "Not indexed" };
  }
  const exact = res.data.find((t) => t.id === mint) || null;
  if (!exact) {
    return { ok: false, token: null, latencyMs: res.latencyMs, error: "Exact mint not found" };
  }
  return {
    ok: true,
    latencyMs: res.latencyMs,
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
    // Ensure safe integer string for BigInt math (RugCheck returns integer numbers; Math.trunc guards floats)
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

  return {
    ok: holders.length > 0,
    holders,
    totalHolders: typeof res.data.totalHolders === "number" && res.data.totalHolders > 0 ? res.data.totalHolders : null,
    latencyMs: res.latencyMs,
    error: holders.length === 0 ? "RugCheck returned no topHolders for this mint" : null
  };
}

/**
 * Fetch a live executable swap quote from Jupiter Lite v1 (zero API key!).
 * @param {string} inputMint
 * @param {string} outputMint
 * @param {string | bigint} amountRaw
 * @param {number} [slippageBps=100]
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
