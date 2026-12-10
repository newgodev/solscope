// Main SolScope inspection orchestrator:
// Combines direct Solana Mainnet RPC raw-byte mint/Token-2022 decoding, 3-tier holder concentration
// (RPC live -> RugCheck indexed top-20 -> Jupiter Audit), DexScreener + Raydium v3 pool liquidity,
// Constant-Product vs Live Jupiter Round-Trip slippage, and deterministic 0-100 Execution Risk scoring.

import { isValidSolanaAddress } from "./base58.js";
import { addCommas, computeExactSharePct, formatTokenAmount, toBigIntAmount } from "./bigint-math.js";
import {
  fetchDexScreenerPools,
  fetchJupiterTokenMeta,
  fetchRaydiumPools,
  fetchRugCheckHolders
} from "./market-client.js";
import { decodeMintAccount } from "./mint-decoder.js";
import { resolveMintInput, WSOL_MINT } from "./presets.js";
import { inspectProgram } from "./program-inspector.js";
import { VERSION } from "./version.js";
import { computeExecutionRisk } from "./risk-engine.js";
import { fetchLargestAccountsRpc, fetchMintAccountRaw } from "./rpc-client.js";
import { buildSlippageReport } from "./slippage.js";

const CACHE_TTL_MS = 30_000;
const CACHE_MAX_ENTRIES = 200;
const reportCache = new Map();

/**
 * Best-effort upgradeability check of a Token-2022 TransferHook program. Never rejects:
 * an RPC failure yields an "unverified" record (immutable: null) so the token inspection still completes.
 */
async function inspectHookProgramSafe(programId, opts) {
  try {
    return await inspectProgram(programId, { rpcUrl: opts.rpcUrl });
  } catch (err) {
    return {
      programId,
      owner: null,
      executable: null,
      loaderType: "unknown",
      isUpgradeable: null,
      programDataAddress: null,
      lastDeploySlot: null,
      upgradeAuthority: null,
      immutable: null,
      error: err.message
    };
  }
}

/**
 * Resolve top-10 holder concentration with exact BigInt percentage against on-chain mint.supply.
 * Priority:
 *  1) Direct Solana RPC getTokenLargestAccounts (preferred when user supplies custom RPC or public allows)
 *  2) RugCheck indexed top-20 holders (recomputed with exact BigInt against live on-chain mint.supply!)
 *  3) Jupiter Tokens v2 audit.topHoldersPercentage summary (for ultra-large stablecoins like USDC/PYUSD)
 */
function buildHolderConcentration({ mintInfo, rpcLargest, rugCheck, jupiterMeta }) {
  if (mintInfo.isNativeWrappedSol || mintInfo.supplyRaw === "0") {
    return {
      source: "native-sol",
      sourceLabel: "Native Wrapped SOL (dynamic lamport supply)",
      rpcNote: "WSOL mint account stores supply=0 by protocol design; holder concentration is N/A.",
      totalHolders: jupiterMeta?.holderCount ?? null,
      top10Pct: null,
      top1Pct: null,
      topHolders: []
    };
  }

  const totalSupplyBig = toBigIntAmount(mintInfo.supplyRaw);

  // Tier 1: Direct RPC getTokenLargestAccounts
  if (rpcLargest.ok && rpcLargest.accounts.length > 0) {
    const top10Raw = rpcLargest.accounts.slice(0, 10);
    let sumTop10 = 0n;
    const topHolders = top10Raw.map((acct, i) => {
      const amtBig = toBigIntAmount(acct.amount);
      sumTop10 += amtBig;
      const share = computeExactSharePct(amtBig, totalSupplyBig);
      return {
        rank: i + 1,
        address: acct.address,
        owner: null,
        amountRaw: amtBig.toString(),
        amountDisplay: addCommas(formatTokenAmount(amtBig, mintInfo.decimals, Math.min(mintInfo.decimals, 2))),
        pct: share.pctNumber,
        pctFormatted: share.pctFormatted,
        knownLabel: null,
        insider: false
      };
    });
    const totalShare = computeExactSharePct(sumTop10, totalSupplyBig);
    return {
      source: "rpc-live",
      sourceLabel: `Solana RPC Live (${new URL(rpcLargest.endpoint).host})`,
      rpcNote: null,
      totalHolders: jupiterMeta?.holderCount ?? rugCheck.totalHolders ?? null,
      top10Pct: totalShare.pctNumber,
      top10PctFormatted: totalShare.pctFormatted,
      top1Pct: topHolders[0]?.pct ?? 0,
      topHolders
    };
  }

  // Tier 2: RugCheck indexed top-20 holders, recomputed with exact BigInt against live on-chain mint.supply!
  if (rugCheck.ok && rugCheck.holders.length > 0) {
    const top10Raw = rugCheck.holders.slice(0, 10);
    let sumTop10 = 0n;
    const topHolders = top10Raw.map((h, i) => {
      const amtBig = toBigIntAmount(h.amountRaw);
      sumTop10 += amtBig;
      // Recompute exact percentage using live RPC mint.supply BigInt (falls back to RugCheck pct only if supply < amt)
      const share =
        amtBig <= totalSupplyBig
          ? computeExactSharePct(amtBig, totalSupplyBig)
          : { pctNumber: h.reportedPct ?? 0, pctFormatted: `${(h.reportedPct ?? 0).toFixed(2)}%` };
      return {
        rank: i + 1,
        address: h.address,
        owner: h.owner,
        amountRaw: amtBig.toString(),
        amountDisplay: addCommas(formatTokenAmount(amtBig, mintInfo.decimals, Math.min(mintInfo.decimals, 2))),
        pct: share.pctNumber,
        pctFormatted: share.pctFormatted,
        knownLabel: h.knownLabel,
        insider: h.insider
      };
    });
    const totalShare =
      sumTop10 <= totalSupplyBig
        ? computeExactSharePct(sumTop10, totalSupplyBig)
        : {
            pctNumber: Math.min(100, topHolders.reduce((acc, h) => acc + h.pct, 0)),
            pctFormatted: `${Math.min(100, topHolders.reduce((acc, h) => acc + h.pct, 0)).toFixed(2)}%`
          };
    return {
      source: "rugcheck-indexed",
      sourceLabel: "Indexed Fallback: RugCheck + Exact On-Chain Supply BigInt",
      rpcNote: `Public RPC getTokenLargestAccounts throttled/blocked (${rpcLargest.reason}); set SOLANA_RPC_URL for direct RPC scan.`,
      totalHolders: jupiterMeta?.holderCount ?? rugCheck.totalHolders ?? null,
      top10Pct: totalShare.pctNumber,
      top10PctFormatted: totalShare.pctFormatted,
      top1Pct: topHolders[0]?.pct ?? 0,
      jupiterAuditTop10Pct: jupiterMeta?.topHoldersPctAudit ?? null,
      topHolders
    };
  }

  // Tier 3: Jupiter Tokens v2 Audit Percentage
  if (typeof jupiterMeta?.topHoldersPctAudit === "number") {
    return {
      source: "jupiter-audit",
      sourceLabel: "Indexed Fallback: Jupiter Tokens v2 Audit Summary",
      rpcNote: `Public RPC getTokenLargestAccounts throttled/blocked (${rpcLargest.reason}); set SOLANA_RPC_URL for per-account breakdown.`,
      totalHolders: jupiterMeta.holderCount ?? null,
      top10Pct: jupiterMeta.topHoldersPctAudit,
      top10PctFormatted: `${jupiterMeta.topHoldersPctAudit.toFixed(2)}%`,
      top1Pct: null,
      topHolders: []
    };
  }

  return {
    source: "unavailable",
    sourceLabel: "Unavailable on unauthenticated public RPC",
    rpcNote: `Public RPC getTokenLargestAccounts failed (${rpcLargest.reason}). Provide SOLANA_RPC_URL to enable.`,
    totalHolders: jupiterMeta?.holderCount ?? null,
    top10Pct: null,
    top10PctFormatted: "N/A",
    top1Pct: null,
    topHolders: []
  };
}

/**
 * Inspect any Solana mainnet SPL Token or Token-2022 mint.
 * @param {string} mintOrSymbol
 * @param {{ rpcUrl?: string, enableLiveQuotes?: boolean, fresh?: boolean }} [opts]
 */
export async function inspectToken(mintOrSymbol, opts = {}) {
  const { mint, preset } = resolveMintInput(mintOrSymbol);
  if (!isValidSolanaAddress(mint)) {
    throw new Error(`Invalid Solana mint address or preset symbol: "${mintOrSymbol}"`);
  }

  const cacheKey = `${mint}|${opts.rpcUrl || ""}|${opts.enableLiveQuotes !== false}`;
  if (!opts.fresh) {
    const cached = reportCache.get(cacheKey);
    if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
      return { ...cached.report, fromCache: true };
    }
  }

  const t0 = Date.now();

  // Stage 1: Fire RPC Mint decode + Largest Accounts + DexScreener + Raydium + Jupiter Meta + RugCheck concurrently
  const [rawMint, rpcLargest, dexRes, raydiumRes, jupMetaRes, rugRes] = await Promise.all([
    fetchMintAccountRaw(mint, { rpcUrl: opts.rpcUrl }),
    fetchLargestAccountsRpc(mint, { rpcUrl: opts.rpcUrl }),
    fetchDexScreenerPools(mint),
    fetchRaydiumPools(mint),
    fetchJupiterTokenMeta(mint),
    fetchRugCheckHolders(mint)
  ]);

  // Decode raw base64 SPL / Token-2022 bytes
  const mintInfo = decodeMintAccount(mint, rawMint.base64, rawMint.owner);

  // v0.2.0: whenever a Token-2022 mint has a live TransferHook, check whether the hook program is upgradeable
  // (runs concurrently with the slippage stage; non-fatal on RPC failure).
  const hookProgramId = mintInfo.isToken2022 ? mintInfo.extensionSummary.transferHookProgram : null;
  const hookPromise = hookProgramId ? inspectHookProgramSafe(hookProgramId, opts) : Promise.resolve(null);

  // Merge DexScreener pools with Raydium v3 feeRate & poolType enrichment
  const enrichedPools = dexRes.pools.map((p) => {
    const ray = raydiumRes.byId.get(p.pairAddress);
    if (ray) {
      return {
        ...p,
        poolType: ray.poolType || p.poolType,
        feeRateBps: ray.feeRateBps ?? p.feeRateBps
      };
    }
    return p;
  });

  const topPools = enrichedPools.slice(0, 8);
  const totalLiquidityUsd = enrichedPools.reduce((sum, p) => sum + (p.liquidityUsd || 0), 0);
  const totalVolume24hUsd = enrichedPools.reduce((sum, p) => sum + (p.volume24hUsd || 0), 0);
  const topPool = topPools[0] || null;

  // Estimate SOL USD price (needed only when quoting USDC against WSOL)
  let solUsdPrice = 150;
  if (mint === "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v") {
    const wsolMeta = await fetchJupiterTokenMeta(WSOL_MINT);
    if (wsolMeta.ok && wsolMeta.token?.usdPrice) {
      solUsdPrice = wsolMeta.token.usdPrice;
    } else {
      const wsolDex = await fetchDexScreenerPools(WSOL_MINT);
      const p = wsolDex.pools.find((x) => x.priceUsd)?.priceUsd;
      if (p) solUsdPrice = p;
    }
  }

  // Stage 2: Build Constant-Product + Live Jupiter Round-Trip Slippage Report
  const slippage = await buildSlippageReport({
    mint,
    topPoolLiquidityUsd: topPool?.liquidityUsd || 0,
    topPoolFeeBps: topPool?.feeRateBps || 25,
    transferFeeBps: mintInfo.extensionSummary.transferFeeBps,
    solUsdPrice,
    enableLiveQuotes: opts.enableLiveQuotes !== false
  });

  // Holder concentration (3-tier provenance)
  const holders = buildHolderConcentration({
    mintInfo,
    rpcLargest,
    rugCheck: rugRes,
    jupiterMeta: jupMetaRes.token
  });

  // Resolve clean display identity (Token-2022 inline metadata -> Jupiter -> DexScreener -> Preset)
  const inlineMeta = mintInfo.extensionSummary.inlineMetadata;
  const dexTop = topPools.find((p) => p.baseSymbol);
  const resolvedPrice = jupMetaRes.token?.usdPrice ?? topPool?.priceUsd ?? null;
  const onChainFdv =
    !mintInfo.isNativeWrappedSol && typeof resolvedPrice === "number" && resolvedPrice > 0
      ? Number(mintInfo.supplyExact) * resolvedPrice
      : null;
  const identity = {
    mint,
    symbol:
      jupMetaRes.token?.symbol ||
      inlineMeta?.symbol ||
      dexTop?.baseSymbol ||
      preset?.symbol ||
      mint.slice(0, 6),
    name:
      jupMetaRes.token?.name ||
      inlineMeta?.name ||
      dexTop?.baseName ||
      preset?.name ||
      "Unknown Solana Token",
    icon: jupMetaRes.token?.icon || null,
    isVerified: jupMetaRes.token?.isVerified ?? (preset ? true : false),
    organicScore: jupMetaRes.token?.organicScore ?? null,
    priceUsd: resolvedPrice,
    mcapUsd: jupMetaRes.token?.mcapUsd ?? onChainFdv ?? topPool?.marketCapUsd ?? null,
    fdvUsd: jupMetaRes.token?.fdvUsd ?? onChainFdv ?? topPool?.fdvUsd ?? null,
    priceChange24h: topPool?.priceChange24h ?? null
  };

  const poolsSummary = {
    poolCount: enrichedPools.length,
    totalLiquidityUsd: Math.round(totalLiquidityUsd),
    totalVolume24hUsd: Math.round(totalVolume24hUsd),
    topPoolLiquidityUsd: Math.round(topPool?.liquidityUsd || 0),
    topPoolDex: topPool?.dexId || null,
    topPools
  };

  const transferHookProgram = await hookPromise;

  // Stage 3: Deterministic 0-100 Execution Risk Score
  const risk = computeExecutionRisk({
    transferHookProgram,
    mintInfo,
    holders,
    pools: poolsSummary,
    slippage,
    jupiterMeta: jupMetaRes.token
  });

  const report = {
    schemaVersion: "1.0.0",
    toolVersion: VERSION,
    inspectedAt: new Date().toISOString(),
    elapsedMs: Date.now() - t0,
    fromCache: false,
    identity,
    mint: mintInfo,
    transferHookProgram,
    holders,
    pools: poolsSummary,
    slippage,
    risk,
    telemetry: {
      rpcEndpoint: rawMint.endpoint,
      rpcSlot: rawMint.slot,
      rpcMintLatencyMs: rawMint.latencyMs,
      dexScreenerOk: dexRes.ok,
      dexScreenerLatencyMs: dexRes.latencyMs,
      raydiumOk: raydiumRes.ok,
      jupiterMetaOk: jupMetaRes.ok,
      rugCheckOk: rugRes.ok
    }
  };

  // Bounded cache: evict oldest entries so a long-running server cannot grow without limit.
  while (reportCache.size >= CACHE_MAX_ENTRIES) {
    reportCache.delete(reportCache.keys().next().value);
  }
  reportCache.set(cacheKey, { ts: Date.now(), report });
  return report;
}
