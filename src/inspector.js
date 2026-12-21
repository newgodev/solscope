// Main SolScope inspection orchestrator:
// Combines direct Solana Mainnet RPC raw-byte mint/Token-2022 decoding, 3-tier holder concentration
// (RPC live -> RugCheck indexed top-20 -> Jupiter Audit), DexScreener + Raydium v3 pool liquidity,
// Constant-Product vs Live Jupiter Round-Trip slippage, and deterministic 0-100 Execution Risk scoring.

import { isValidSolanaAddress } from "./base58.js";
import { addCommas, computeExactSharePct, formatTokenAmount, toBigIntAmount } from "./bigint-math.js";
import { deriveExtraAccountMetaListPda, isOnEd25519Curve } from "./ed25519-curve.js";
import { buildIntegrationReadiness } from "./integration-readiness.js";
import { evaluateLazorKitGuard } from "./lazorkit-guard.js";
import { buildMarketInsights } from "./market-insights.js";
import { buildMicroscopeAlert } from "./microscope-adapter.js";
import {
  fetchDexScreenerPools,
  fetchJupiterTokenMeta,
  fetchRaydiumPools,
  fetchRugCheckHolders
} from "./market-client.js";
import { decodeMintAccount, evaluateTransferFeeSchedule } from "./mint-decoder.js";
import { resolveMintInput, WSOL_MINT } from "./presets.js";
import { inspectProgram } from "./program-inspector.js";
import { computeExecutionRisk } from "./risk-engine.js";
import {
  fetchAccountRaw,
  fetchEpochInfo,
  fetchLargestAccountsRpc,
  fetchMintAccountRaw,
  fetchMultipleAccountsRaw
} from "./rpc-client.js";
import { buildSlippageReport } from "./slippage.js";
import {
  classifyHolderOwner,
  decodeExtraAccountMetaList,
  decodeTokenAccount
} from "./token-account-decoder.js";
import { VERSION } from "./version.js";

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
 * Best-effort binary inspection of a Token-2022 TransferHook ExtraAccountMetaList PDA. Never rejects.
 */
async function inspectExtraAccountMetaListSafe(mint, hookProgramId, opts) {
  let derived;
  try {
    derived = deriveExtraAccountMetaListPda(mint, hookProgramId);
  } catch (err) {
    return {
      pda: null,
      bump: null,
      exists: null,
      owner: null,
      ownerMatchesHook: null,
      dataBytes: null,
      executeEntryFound: null,
      extraAccountCount: null,
      staticAccountCount: null,
      dynamicPdaCount: null,
      externalPdaCount: null,
      pubkeyDataCount: null,
      writableCount: null,
      signerCount: null,
      staticPubkeys: [],
      decodeError: err.message
    };
  }
  try {
    const raw = await fetchAccountRaw(derived.address, { rpcUrl: opts.rpcUrl });
    return decodeExtraAccountMetaList(raw?.base64 ?? null, {
      pda: derived.address,
      bump: derived.bump,
      owner: raw?.owner ?? null,
      hookProgramId
    });
  } catch (err) {
    return {
      pda: derived.address,
      bump: derived.bump,
      exists: null,
      owner: null,
      ownerMatchesHook: null,
      dataBytes: null,
      executeEntryFound: null,
      extraAccountCount: null,
      staticAccountCount: null,
      dynamicPdaCount: null,
      externalPdaCount: null,
      pubkeyDataCount: null,
      writableCount: null,
      signerCount: null,
      staticPubkeys: [],
      decodeError: err.message
    };
  }
}

function emptyHolderClassificationSummary(unknownCount = 0) {
  return {
    verifiedProtocolVaultCount: 0,
    verifiedProtocolVaultPct: null,
    verifiedProtocolVaultPctFormatted: "N/A",
    multisigPdaCount: 0,
    multisigPdaPct: null,
    unverifiedPdaCount: 0,
    unverifiedPdaPct: null,
    eoaWalletCount: 0,
    eoaTop10Pct: null,
    eoaTop10PctFormatted: "N/A",
    unknownOwnerCount: unknownCount,
    effectiveTop10Pct: null,
    effectiveTop10PctFormatted: "N/A",
    distinctOwnerCount: null,
    topOwnerPct: null,
    topOwnerPctFormatted: "N/A"
  };
}

/**
 * Enrich top-10 holders (Tier 1 rpc-live and Tier 2 rugcheck-indexed) using batched raw account
 * decoding + 1-hop PDA controller verification and pure-BigInt effective concentration math.
 */
async function enrichHoldersWithPdaClassification(holders, mintInfo, opts) {
  if (!holders || !Array.isArray(holders.topHolders) || holders.topHolders.length === 0) {
    return { ...holders, ...emptyHolderClassificationSummary(0) };
  }

  const top10 = holders.topHolders.slice(0, 10).map((h) => ({ ...h, accountFrozen: null }));

  // Step A: decode raw SPL/Token-2022 token accounts for any holder missing h.owner
  const missingOwnerIdxs = [];
  for (let i = 0; i < top10.length; i++) {
    if (!top10[i].owner && top10[i].address) missingOwnerIdxs.push(i);
  }
  if (missingOwnerIdxs.length > 0) {
    const addrs = missingOwnerIdxs.map((i) => top10[i].address);
    const resA = await fetchMultipleAccountsRaw(addrs, { rpcUrl: opts.rpcUrl });
    if (resA.ok && resA.accounts.length > 0) {
      for (let j = 0; j < missingOwnerIdxs.length; j++) {
        const acct = resA.accounts[j];
        if (!acct?.base64 || !acct?.owner) continue;
        const idx = missingOwnerIdxs[j];
        try {
          const decoded = decodeTokenAccount(top10[idx].address, acct.base64, acct.owner);
          top10[idx].owner = decoded.owner;
          top10[idx].accountFrozen = Boolean(decoded.isFrozen);
        } catch {
          // Leave owner null / accountFrozen null on malformed account
        }
      }
    }
  }

  // Step B: 1-hop owner account fetch for unique off-curve PDA owners
  const offCurveOwners = [];
  const offCurveSet = new Set();
  for (const h of top10) {
    if (h.owner && !isOnEd25519Curve(h.owner) && !offCurveSet.has(h.owner)) {
      offCurveSet.add(h.owner);
      offCurveOwners.push(h.owner);
    }
  }

  const ownerAccountMap = new Map();
  if (offCurveOwners.length > 0) {
    const resB = await fetchMultipleAccountsRaw(offCurveOwners, { rpcUrl: opts.rpcUrl });
    if (resB.ok && resB.accounts.length > 0) {
      for (let i = 0; i < offCurveOwners.length; i++) {
        ownerAccountMap.set(offCurveOwners[i], resB.accounts[i] ?? null);
      }
    }
  }

  // Classify each holder in top10
  for (const h of top10) {
    const cls = classifyHolderOwner({
      owner: h.owner,
      knownLabel: h.knownLabel,
      ownerAccount: h.owner ? (ownerAccountMap.get(h.owner) ?? null) : null
    });
    Object.assign(h, cls);
  }

  const totalSupplyBig = toBigIntAmount(mintInfo.supplyRaw);
  const classifiedCount = top10.filter((h) => h.ownerType !== "unknown").length;
  if (classifiedCount === 0 || totalSupplyBig <= 0n) {
    return {
      ...holders,
      topHolders: top10,
      ...emptyHolderClassificationSummary(top10.length)
    };
  }

  let sumTop10Big = 0n;
  let verifiedSumBig = 0n;
  let multisigSumBig = 0n;
  let unverifiedSumBig = 0n;
  let eoaSumBig = 0n;
  let verifiedCount = 0;
  let multisigCount = 0;
  let unverifiedCount = 0;
  let eoaCount = 0;
  let unknownCount = 0;
  const ownerTotals = new Map();

  for (const h of top10) {
    const amt = toBigIntAmount(h.amountRaw);
    sumTop10Big += amt;
    if (h.ownerType === "verified-protocol-pda") {
      verifiedCount += 1;
      verifiedSumBig += amt;
    } else if (h.ownerType === "multisig-pda") {
      multisigCount += 1;
      multisigSumBig += amt;
    } else if (h.ownerType === "unverified-pda") {
      unverifiedCount += 1;
      unverifiedSumBig += amt;
    } else if (h.ownerType === "eoa-wallet") {
      eoaCount += 1;
      eoaSumBig += amt;
    } else {
      unknownCount += 1;
    }
    if (h.owner) {
      ownerTotals.set(h.owner, (ownerTotals.get(h.owner) ?? 0n) + amt);
    }
  }

  const pctOf = (partBig) => {
    if (partBig <= 0n) return { pctNumber: 0, pctFormatted: "0.00%" };
    if (sumTop10Big <= totalSupplyBig) {
      return computeExactSharePct(partBig, totalSupplyBig);
    }
    const baseTop10 = typeof holders.top10Pct === "number" ? Math.min(100, holders.top10Pct) : 100;
    const ratio = Number((partBig * 1_000_000n) / sumTop10Big) / 1_000_000;
    const num = Math.min(100, Math.round(baseTop10 * ratio * 10000) / 10000);
    return { pctNumber: num, pctFormatted: `${num.toFixed(2)}%` };
  };

  const verifiedShare = pctOf(verifiedSumBig);
  const multisigShare = pctOf(multisigSumBig);
  const unverifiedShare = pctOf(unverifiedSumBig);
  const eoaShare = pctOf(eoaSumBig);
  const effectiveShare = pctOf(sumTop10Big - verifiedSumBig);

  let topOwnerBig = 0n;
  for (const v of ownerTotals.values()) {
    if (v > topOwnerBig) topOwnerBig = v;
  }
  const topOwnerShare = ownerTotals.size > 0 ? pctOf(topOwnerBig) : null;

  return {
    ...holders,
    topHolders: top10,
    verifiedProtocolVaultCount: verifiedCount,
    verifiedProtocolVaultPct: verifiedShare.pctNumber,
    verifiedProtocolVaultPctFormatted: verifiedShare.pctFormatted,
    multisigPdaCount: multisigCount,
    multisigPdaPct: multisigShare.pctNumber,
    unverifiedPdaCount: unverifiedCount,
    unverifiedPdaPct: unverifiedShare.pctNumber,
    eoaWalletCount: eoaCount,
    eoaTop10Pct: eoaShare.pctNumber,
    eoaTop10PctFormatted: eoaShare.pctFormatted,
    unknownOwnerCount: unknownCount,
    effectiveTop10Pct: effectiveShare.pctNumber,
    effectiveTop10PctFormatted: effectiveShare.pctFormatted,
    distinctOwnerCount: ownerTotals.size > 0 ? ownerTotals.size : null,
    topOwnerPct: topOwnerShare ? topOwnerShare.pctNumber : null,
    topOwnerPctFormatted: topOwnerShare ? topOwnerShare.pctFormatted : "N/A"
  };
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

  // Stage 2 concurrent tasks:
  // - TransferHook program upgradeability + ExtraAccountMetaList PDA (only when hookProgramId != null)
  // - Live epoch lookup (ONLY for Token-2022 mints carrying TransferFeeConfig; 0 extra RPC for SPL tokens)
  // - 1-hop PDA controller enrichment on top-10 holders (Tier 1 rpc-live & Tier 2 rugcheck-indexed)
  const hookProgramId = mintInfo.isToken2022 ? mintInfo.extensionSummary.transferHookProgram : null;
  const hookPromise = hookProgramId ? inspectHookProgramSafe(hookProgramId, opts) : Promise.resolve(null);
  const extraMetaPromise = hookProgramId
    ? inspectExtraAccountMetaListSafe(mint, hookProgramId, opts)
    : Promise.resolve(null);

  const transferFeeExt = mintInfo.isToken2022
    ? mintInfo.extensions.find((e) => e.name === "TransferFeeConfig")
    : null;
  const epochPromise = transferFeeExt ? fetchEpochInfo({ rpcUrl: opts.rpcUrl }) : Promise.resolve(null);

  // Holder concentration (3-tier provenance) + concurrent 1-hop PDA controller enrichment
  const baseHolders = buildHolderConcentration({
    mintInfo,
    rpcLargest,
    rugCheck: rugRes,
    jupiterMeta: jupMetaRes.token
  });
  const holdersPromise = enrichHoldersWithPdaClassification(baseHolders, mintInfo, opts);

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

  // Resolve live epoch BEFORE slippage so TransferFeeConfig uses the true epoch-active bps
  const currentEpoch = await epochPromise;
  if (currentEpoch != null && transferFeeExt?.data) {
    const schedule = evaluateTransferFeeSchedule(transferFeeExt.data, currentEpoch);
    if (schedule) {
      mintInfo.extensionSummary.transferFeeSchedule = schedule;
      mintInfo.extensionSummary.transferFeeBps = schedule.effectiveBasisPoints;
      mintInfo.extensionSummary.hasActiveTransferFee = schedule.effectiveBasisPoints > 0;
      transferFeeExt.data.activeBasisPoints = schedule.effectiveBasisPoints;
    }
  }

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

  const [rawHookProgram, extraAccountMetaList, holders] = await Promise.all([
    hookPromise,
    extraMetaPromise,
    holdersPromise
  ]);
  const transferHookProgram = rawHookProgram
    ? { ...rawHookProgram, extraAccountMetaList }
    : null;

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
  report.integrationReadiness = buildIntegrationReadiness(report);
  report.marketInsights = buildMarketInsights({
    identity,
    mintInfo,
    holders,
    pools: poolsSummary,
    slippage,
    risk
  });
  report.lazorkitGuard = evaluateLazorKitGuard(report, { amountUsd: 1000, action: "swap", preset: "agent-wallet" });
  report.microscopeAlert = buildMicroscopeAlert(report);

  // Bounded cache: evict oldest entries so a long-running server cannot grow without limit.
  while (reportCache.size >= CACHE_MAX_ENTRIES) {
    reportCache.delete(reportCache.keys().next().value);
  }
  reportCache.set(cacheKey, { ts: Date.now(), report });
  return report;
}
