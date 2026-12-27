import { getExtensionNames, getRoundTripBps, sanitizeUntrustedText } from "./report-utils.js";
import { deriveExecutionVerdict, feeCeilingBps, resolveEffectiveTop10Pct, tierFromScore } from "./risk-engine.js";
import { MAJOR_QUOTE_MINTS, WASH_LIQUIDITY_HAIRCUT, evaluateVolumeProvenance, isToken2022Mint } from "./risk-constants.js";
// Wash-volume forensics, multi-pool organic exit depth, explainable evidence bullets,
// and plain-language safety verdicts (zero external dependencies).
// v0.6.0: Augmented with Solscan Top-5 trader share (trader_top_5_volume_pct_24h),
// 5-minute dump detection, name-spoofing alerts, and funding-cluster evidence.

function round2(n) {
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

function fmtUsdShort(v) {
  const n = Number(v || 0);
  if (!Number.isFinite(n) || n <= 0) return "$0";
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  return `$${Math.round(n)}`;
}

/**
 * Detect suspicious wash trading & liquidity illusions across up to 5 DEX pools.
 * Combines volume-to-liquidity ratio, buy/sell skew, single-pool dominance,
 * plus optional Solscan Top-5 trader 24h volume share when available.
 */
export function analyzeWashVolume(poolsSummary, solscanStat = null, birdeyeWash = null) {
  const rawPools = Array.isArray(poolsSummary?.topPools) ? poolsSummary.topPools.filter((p) => p && typeof p === "object").slice(0, 10) : [];
  const isMajorPoolRow = (p) => {
    if (p.isMajorQuote === false) return false;
    if (p.isMajorQuote === true) return true;
    const qm = p.quoteToken?.address || p.quoteMint || p.quoteAddress || "";
    const bm = p.baseToken?.address || p.baseMint || p.baseAddress || "";
    if (MAJOR_QUOTE_MINTS.has(qm)) return true;
    if (MAJOR_QUOTE_MINTS.has(bm) && qm && !MAJOR_QUOTE_MINTS.has(qm)) return true;
    return false;
  };
  const majorSub = rawPools.filter(isMajorPoolRow);
  const poolsHasQuoteMeta = rawPools.length > 0 && rawPools.every((p) => p.isMajorQuote !== undefined || p.quoteMint || p.quoteAddress || p.quoteToken?.address);
  const pools = (majorSub.length > 0 ? majorSub : rawPools).slice(0, 5);
  const posFin = (v) => {
    if (typeof v !== "number" && typeof v !== "string") return null;
    if (typeof v === "string" && v.trim() === "") return null;
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? n : null;
  };
  const rawTotalLiq = posFin(poolsSummary?.totalLiquidityUsd);
  const rawTotalVol = posFin(poolsSummary?.totalVolume24hUsd);
  const majorQuoteLiq = posFin(poolsSummary?.majorQuoteLiquidityUsd);
  const majorQuoteVol = posFin(poolsSummary?.majorPoolVolume24hUsd);
  const topPoolLiq = posFin(poolsSummary?.topPoolLiquidityUsd) ?? (posFin(pools[0]?.liquidityUsd) ?? 0);
  const derivedZeroMajor = Boolean(poolsSummary?.majorQuotePoolCount === undefined && majorQuoteLiq === null && poolsHasQuoteMeta && majorSub.length === 0);
  const zeroRealMajorLiq = Boolean(derivedZeroMajor || (poolsSummary?.majorQuotePoolCount === 0 && (Number(poolsSummary?.poolCount || 0) > 0 || (rawTotalLiq ?? 0) > 0 || topPoolLiq <= 0)));
  const majorSubLiq = majorSub.reduce((s, p) => s + (posFin(p.liquidityUsd) ?? 0), 0);
  const majorSubVol = majorSub.reduce((s, p) => s + (posFin(p.volume24hUsd) ?? 0), 0);
  const totalLiq = majorQuoteLiq !== null
    ? majorQuoteLiq
    : (majorSub.length > 0 ? majorSubLiq : (rawTotalLiq ?? 0));
  const totalVol = majorQuoteVol !== null
    ? majorQuoteVol
    : (majorSub.length > 0 ? majorSubVol : (rawTotalVol ?? 0));
  // LP-08: Consume Birdeye wash-bot metrics passed either as full birdeye bundle, washMetrics object (3rd arg), or inline on 2nd arg!
  const rawBe = (birdeyeWash && typeof birdeyeWash === "object")
    ? (birdeyeWash.washMetrics && typeof birdeyeWash.washMetrics === "object" ? birdeyeWash.washMetrics : birdeyeWash)
    : null;
  const beSrc = rawBe || (solscanStat && typeof solscanStat === "object"
    ? (solscanStat.washMetrics && typeof solscanStat.washMetrics === "object" ? solscanStat.washMetrics : solscanStat)
    : null);
  const solscanTop5Pct =
    typeof solscanStat?.traderTop5VolumePct24h === "number" && Number.isFinite(solscanStat.traderTop5VolumePct24h)
      ? round2(solscanStat.traderTop5VolumePct24h)
      : null;
  const birdeyeTop5Pct =
    typeof beSrc?.top5VolumeSharePct === "number" && Number.isFinite(beSrc.top5VolumeSharePct)
      ? round2(Math.max(0, Math.min(100, beSrc.top5VolumeSharePct)))
      : null;
  const traderTop5Pct =
    solscanTop5Pct !== null && birdeyeTop5Pct !== null
      ? Math.max(solscanTop5Pct, birdeyeTop5Pct)
      : (solscanTop5Pct ?? birdeyeTop5Pct);
  const washBotCount =
    typeof beSrc?.washBotCount === "number" && Number.isFinite(beSrc.washBotCount) && beSrc.washBotCount >= 0
      ? Math.floor(beSrc.washBotCount)
      : null;
  const birdeyeSkewPct =
    typeof beSrc?.buySellVolumeSkewPct === "number" && Number.isFinite(beSrc.buySellVolumeSkewPct)
      ? round2(Math.max(0, Math.min(100, beSrc.buySellVolumeSkewPct)))
      : null;
  const volPerUniqueWalletUsd =
    typeof beSrc?.volPerUniqueWalletUsd === "number" && Number.isFinite(beSrc.volPerUniqueWalletUsd)
      ? round2(beSrc.volPerUniqueWalletUsd)
      : null;
  const uniqueWallet24h =
    typeof beSrc?.uniqueWallet24h === "number" && Number.isFinite(beSrc.uniqueWallet24h)
      ? Math.floor(beSrc.uniqueWallet24h)
      : null;

  const hasAnyPool = pools.length > 0 || (poolsSummary?.poolCount !== 0 && totalLiq > 0);
  if (totalLiq <= 0 || !hasAnyPool || zeroRealMajorLiq) {
    const nonMajorPoolCount = Number(poolsSummary?.poolCount || rawPools.length || 0);
    const hasNonMajorTracked = Boolean(zeroRealMajorLiq && (rawTotalLiq ?? 0) > 0 && nonMajorPoolCount > 0);
    const sampleQuote = rawPools[0]?.quoteSymbol ? ` (quoted in ${sanitizeUntrustedText(String(rawPools[0].quoteSymbol), 16)})` : "";
    return {
      status: "NO_LIQUIDITY",
      noMajorQuoteExit: hasNonMajorTracked,
      nonMajorLiquidityUsd: hasNonMajorTracked ? round2(rawTotalLiq) : 0,
      nonMajorPoolCount: hasNonMajorTracked ? nonMajorPoolCount : 0,
      suspicious: true,
      score: 100,
      volToLiqRatio: 0,
      buySellSkewPct: birdeyeSkewPct,
      topPoolDominancePct: 0,
      traderTop5VolumePct24h: traderTop5Pct,
      washBotCount,
      poolsAnalyzed: hasNonMajorTracked ? nonMajorPoolCount : 0,
      organicLiquidityUsd: 0,
      signals: [hasNonMajorTracked
        ? `No major-quote exit route (${fmtUsdShort(rawTotalLiq)} tracked across ${nonMajorPoolCount} non-major pool(s)${sampleQuote}; $0 SOL/USDC/USDT depth).`
        : "No active Solana DEX liquidity pools detected across DexScreener/Raydium."]
    };
  }

  const volToLiqRatio = round2(totalVol / Math.max(totalLiq, 1));
  const topPoolDominancePct = round2((topPoolLiq / Math.max(totalLiq, 1)) * 100);

  let totalBuys = 0;
  let totalSells = 0;
  for (const p of pools) {
    if (!p || typeof p !== "object") continue;
    totalBuys += Number(p.buys24h ?? p.txns24h?.buys ?? p.txns?.h24?.buys ?? 0) || 0;
    totalSells += Number(p.sells24h ?? p.txns24h?.sells ?? p.txns?.h24?.sells ?? 0) || 0;
  }
  const totalTxns = totalBuys + totalSells;
  const buySellSkewPct =
    totalTxns >= 20 ? round2((Math.max(totalBuys, totalSells) / totalTxns) * 100) : null;

  const signals = [];
  let suspicion = 0;

  // High turnover relative to shallow liquidity is a classic wash-volume signature.
  if (volToLiqRatio >= 20 && totalLiq < 2_000_000) {
    suspicion += 55;
    signals.push(
      `Extreme 24h volume/liquidity ratio (${volToLiqRatio}x on ${fmtUsdShort(totalLiq)} TVL) indicates probable wash trading.`
    );
  } else if (volToLiqRatio >= 10 && totalLiq < 500_000) {
    suspicion += 35;
    signals.push(
      `Elevated 24h volume/liquidity ratio (${volToLiqRatio}x on shallow ${fmtUsdShort(totalLiq)} TVL).`
    );
  } else if (volToLiqRatio >= 6 && totalLiq < 100_000) {
    suspicion += 25;
    signals.push(`High turnover (${volToLiqRatio}x) concentrated in sub-$100K liquidity.`);
  }

  // v0.6.0 + LP-08: Solscan / Birdeye Top-5 trader 24h volume concentration & wash-bot churn proof
  if (traderTop5Pct !== null) {
    if (traderTop5Pct >= 80) {
      suspicion += 45;
      signals.push(`Top 5 wallets generated ${traderTop5Pct}% of 24h volume (extreme bot/wash concentration).`);
    } else if (traderTop5Pct > 50) {
      suspicion += 25;
      signals.push(`Top 5 wallets generated ${traderTop5Pct}% of 24h volume (above 50% concentration threshold).`);
    }
  }
  if (washBotCount !== null && washBotCount >= 1) {
    suspicion += washBotCount >= 3 ? 40 : 25;
    signals.push(`Birdeye wash-bot forensics flagged ${washBotCount} high-churn cycling trader(s) in 24h top traders.`);
  }
  if (volPerUniqueWalletUsd !== null && volPerUniqueWalletUsd >= 100_000 && uniqueWallet24h !== null && uniqueWallet24h > 0 && uniqueWallet24h <= 25) {
    suspicion += 20;
    signals.push(`Extreme volume per unique wallet (${fmtUsdShort(volPerUniqueWalletUsd)}/wallet across ${uniqueWallet24h} unique 24h wallets).`);
  }
  if (birdeyeSkewPct !== null && birdeyeSkewPct >= 90 && (buySellSkewPct === null || buySellSkewPct < 90)) {
    suspicion += 25;
    signals.push(`Birdeye 24h volume skew is extreme (${birdeyeSkewPct}% one-sided).`);
  } else if (birdeyeSkewPct !== null && birdeyeSkewPct >= 82 && (buySellSkewPct === null || buySellSkewPct < 82)) {
    suspicion += 15;
    signals.push(`Birdeye 24h volume skew is elevated (${birdeyeSkewPct}% one-sided).`);
  }

  // One-sided transaction skew (e.g., >88% buys or sells with high volume) flags honeypot or bot cycling.
  if (buySellSkewPct !== null && buySellSkewPct >= 90 && totalTxns >= 40) {
    suspicion += 30;
    const dominant = totalBuys >= totalSells ? "buys" : "sells";
    signals.push(`Severe order-flow skew: ${buySellSkewPct}% ${dominant} across ${totalTxns} 24h trades.`);
  } else if (buySellSkewPct !== null && buySellSkewPct >= 82 && totalTxns >= 40) {
    suspicion += 15;
    const dominant = totalBuys >= totalSells ? "buys" : "sells";
    signals.push(`Notable order-flow skew: ${buySellSkewPct}% ${dominant} (${totalTxns} txns).`);
  }

  // Single-pool concentration risk when liquidity isn't deep.
  const safeDexId = sanitizeUntrustedText(pools[0]?.dexId || "DEX", 32) || "DEX";
  if (pools.length === 1 && totalLiq < 250_000) {
    suspicion += 15;
    signals.push(`Single-pool exit dependency (${safeDexId}, ${fmtUsdShort(totalLiq)}).`);
  } else if (topPoolDominancePct >= 95 && totalLiq < 500_000) {
    suspicion += 10;
    signals.push(`${topPoolDominancePct}% of liquidity sits in a single pool (${safeDexId}).`);
  }

  suspicion = Math.min(100, suspicion);
  const volProv = evaluateVolumeProvenance({
    ...(poolsSummary && typeof poolsSummary === "object" ? poolsSummary : {}),
    totalLiquidityUsd: totalLiq,
    totalVolume24hUsd: totalVol,
    majorPoolVolume24hUsd: majorQuoteVol !== null ? majorQuoteVol : (majorSub.length > 0 ? majorSubVol : poolsSummary?.majorPoolVolume24hUsd)
  });
  const isUnproven = volProv.isVolumeUnproven || totalVol <= 0;
  const status =
    isUnproven
      ? "UNPROVEN"
      : suspicion >= 50
        ? "SUSPECT_WASH"
        : suspicion >= 20
          ? "ELEVATED"
          : "CLEAN";
  if (isUnproven) {
    signals.unshift(
      totalVol <= 0
        ? "Zero 24h trading volume — organic market liquidity is unproven (0.25x haircut applied)."
        : `Dust 24h trading volume (${fmtUsdShort(totalVol)} on ${fmtUsdShort(totalLiq)} TVL) — organic market liquidity is unproven (0.25x haircut applied).`
    );
  }

  const haircut = Object.hasOwn(WASH_LIQUIDITY_HAIRCUT, status) ? WASH_LIQUIDITY_HAIRCUT[status] : 1.0;
  const organicLiquidityUsd = Math.round(totalLiq * haircut);

  if (signals.length === 0) {
    const t5Note = traderTop5Pct !== null ? `; top-5 traders ${traderTop5Pct}% of 24h vol` : "";
    signals.push(
      `Organic multi-pool profile: ${volToLiqRatio}x vol/liq across ${pools.length} DEX pool(s) (${fmtUsdShort(totalLiq)} TVL${t5Note}).`
    );
  }

  return {
    status,
    suspicious: status === "SUSPECT_WASH" || suspicion >= 50,
    score: suspicion,
    volToLiqRatio,
    buySellSkewPct: buySellSkewPct ?? birdeyeSkewPct,
    topPoolDominancePct,
    traderTop5VolumePct24h: traderTop5Pct,
    washBotCount,
    birdeyeTop5VolumeSharePct: birdeyeTop5Pct,
    birdeyeBuySellVolumeSkewPct: birdeyeSkewPct,
    poolsAnalyzed: pools.length,
    organicLiquidityUsd,
    signals
  };
}

/**
 * Build explainable human-readable evidence bullets + plain-language safety verdict.
 */
export function buildMarketInsights({ identity, mintInfo, mint = null, holders, pools, slippage, risk, solscan = null, birdeye = null, signals = null, walletClusters = null, transferHookProgram = null, lpSafety = null, jupiterMeta = null }) {
  const effMintInfo = mintInfo || mint || null;
  const washVolume = analyzeWashVolume(pools, solscan?.statistic || null, birdeye?.washMetrics || null);
  const rawScore = risk?.score;
  const scoreMissing = rawScore === undefined || rawScore === null;
  const hasValidScore = typeof rawScore === "number" && Number.isFinite(rawScore) && rawScore >= 0 && rawScore <= 100;
  const score = hasValidScore ? rawScore : null;
  const scoreLabel = hasValidScore ? String(score) : "?";
  const tier = hasValidScore ? tierFromScore(score) : (sanitizeUntrustedText(risk?.tier || "UNKNOWN", 24) || "UNKNOWN");
  const mintPrefix = sanitizeUntrustedText(effMintInfo?.mint || effMintInfo?.address || identity?.mint || "", 12).slice(0, 8) || "UNKNOWN";
  const tokenRef = `Token (${mintPrefix})`;
  const isT22 = isToken2022Mint(effMintInfo);
  const extNames = getExtensionNames({ mint: effMintInfo }).map((n) => sanitizeUntrustedText(n, 48)).filter(Boolean);

  const evidence = [];

  const checkAuth = (key) => {
    if (!effMintInfo || typeof effMintInfo !== "object" || !Object.hasOwn(effMintInfo, key)) return "unverified";
    const v = effMintInfo[key];
    if (v === null) return "revoked";
    if (typeof v === "string" && v.trim().length > 0) return "active";
    return "unverified";
  };
  const mintAuthState = checkAuth("mintAuthority");
  const freezeAuthState = checkAuth("freezeAuthority");
  const authTelemetryMissing = mintAuthState === "unverified" || freezeAuthState === "unverified";
  const activeAuths = [];
  if (mintAuthState === "active") activeAuths.push("MintAuthority");
  if (freezeAuthState === "active") activeAuths.push("FreezeAuthority");
  if (activeAuths.length > 0) {
    evidence.push({
      category: "authority",
      severity: "warn",
      text: `Active on-chain authority: ${activeAuths.join(" & ")} can alter supply or freeze accounts.`
    });
  } else if (authTelemetryMissing) {
    evidence.push({
      category: "authority",
      severity: "warn",
      text: "Mint/Freeze authority telemetry is missing or incomplete (unverified — fail-closed)."
    });
  } else {
    evidence.push({
      category: "authority",
      severity: "ok",
      text: "Both Mint Authority and Freeze Authority are revoked (immutable supply, non-freezable)."
    });
  }

  // 2. Token-2022 Extensions evidence
  const feeInfo = effMintInfo ? feeCeilingBps(effMintInfo) : { feeNow: 0, feeNext: 0 };
  const dangerExts = extNames.filter((n) =>
    ["PermanentDelegate", "TransferHook", "NonTransferable", "Pausable", "DefaultAccountState"].includes(n)
  );
  if (dangerExts.length > 0) {
    evidence.push({
      category: "token-2022",
      severity: "critical",
      text: `Token-2022 high-privilege extension(s) active: ${dangerExts.join(", ")}.`
    });
  }
  if (isT22 && (feeInfo.feeNow > 0 || feeInfo.feeNext > 0)) {
    const maxFeeBps = Math.max(feeInfo.feeNow, feeInfo.feeNext);
    const feeParts = [];
    if (feeInfo.feeNow > 0) feeParts.push(`${(feeInfo.feeNow / 100).toFixed(2)}% active (${feeInfo.feeNow} bps)`);
    if (feeInfo.feeNext > feeInfo.feeNow) feeParts.push(`${(feeInfo.feeNext / 100).toFixed(2)}% scheduled (${feeInfo.feeNext} bps)`);
    evidence.push({
      category: "token-2022",
      severity: maxFeeBps >= 500 ? "critical" : "warn",
      text: `Token-2022 TransferFeeConfig withholding: ${feeParts.join(" -> ")}.`
    });
  } else if (isT22 && dangerExts.length === 0) {
    evidence.push({
      category: "token-2022",
      severity: "info",
      text: `Token-2022 mint with ${extNames.length} standard extension(s) (${extNames.slice(0, 4).join(", ") || "none"}).`
    });
  }

  // 3. Explainable Holder Concentration & 1-Hop PDA Classification (W6: parity with resolveEffectiveTop10Pct + finite validation!)
  const resolvedTop10 = resolveEffectiveTop10Pct(holders);
  const effTop10 = resolvedTop10;
  const pdaCount = Number(holders?.verifiedProtocolVaultCount ?? holders?.classification?.verifiedProtocolPda ?? 0);
  const eoaCount = Number(holders?.eoaWalletCount ?? holders?.classification?.eoaWallet ?? 0);
  if (resolvedTop10 !== null) {
    const pct = resolvedTop10;
    const sev = pct >= 70 ? "critical" : pct >= 45 ? "warn" : "ok";
    const pdaNote =
      pdaCount > 0 || eoaCount > 0
        ? ` (1-hop PDA check: ${pdaCount} verified protocol PDA(s), ${eoaCount} EOA wallet(s))`
        : "";
    evidence.push({
      category: "holders",
      severity: sev,
      text: `Effective top-10 holder concentration is ${round2(pct)}%${pdaNote}.`
    });
  }

  // 4. Liquidity & Wash-Volume evidence
  const liqSev =
    washVolume.status === "NO_LIQUIDITY" || washVolume.status === "SUSPECT_WASH" || (washVolume.status === "UNPROVEN" && washVolume.score >= 50)
      ? "critical"
      : washVolume.status === "ELEVATED" || washVolume.status === "UNPROVEN"
        ? "warn"
        : "ok";
  evidence.push({
    category: "liquidity",
    severity: liqSev,
    text: washVolume.signals.slice(0, 2).join(" ")
  });

  // 5. Exit Slippage evidence
  const rt1k = getRoundTripBps({ mint: effMintInfo, slippage }, 1000);
  if (rt1k && typeof rt1k.bps === "number" && Number.isFinite(rt1k.bps)) {
    const pct = round2(rt1k.bps / 100);
    evidence.push({
      category: "slippage",
      severity: rt1k.bps >= 500 ? "critical" : rt1k.bps >= 150 ? "warn" : "ok",
      text: `Estimated $1,000 round-trip exit slippage: ${pct}% (${Math.round(rt1k.bps)} bps via ${rt1k.source}).`
    });
  }

  // 6. v0.6.0 Critical Signal Highlights (name spoofing, 5m dump, funding cluster)
  const criticalSigIds = new Set(["name-spoofing", "dump-5m", "funding-cluster", "top-traders"]);
  const highSignalAlerts = (Array.isArray(signals?.items) ? signals.items : []).filter((s) => s && typeof s === "object" && s.state === "alert" && criticalSigIds.has(s.id));
  for (const sig of highSignalAlerts) {
    const safeCat = sanitizeUntrustedText(sig.category || "signal", 48) || "signal";
    const safeTitle = sanitizeUntrustedText(sig.title || sig.id || "signal", 120);
    const safeDetail = sanitizeUntrustedText(sig.detail || "", 240);
    evidence.push({
      category: safeCat,
      severity: "critical",
      text: sanitizeUntrustedText(`${safeTitle}: ${safeDetail}`, 320)
    });
  }

  // Plain-language executive verdict aligned strictly with deriveExecutionVerdict (never contradicts BLOCK/LIMIT)
  const execVerdict = deriveExecutionVerdict({
    risk,
    mintInfo: effMintInfo,
    walletClusters,
    transferHookProgram,
    lpSafety,
    pools,
    holders,
    slippage,
    jupiterMeta,
    birdeye
  });
  let verdictLabel;
  let plainSummary;
  const hasSpoofOrDump = highSignalAlerts.some((s) => s.id === "name-spoofing" || s.id === "dump-5m");
  const nonScoreHardBlocks = (execVerdict.hardBlocks || []).filter((hb) => hb !== "invalid-risk-score");
  const isHardBlock = !hasValidScore || nonScoreHardBlocks.length > 0 || execVerdict.verdict === "BLOCK" || score >= 50 || washVolume.status === "NO_LIQUIDITY" || hasSpoofOrDump;
  if (isHardBlock) {
    verdictLabel = "HIGH RISK — AVOID AUTO-EXECUTION";
    const topIssue =
      !hasValidScore
        ? "missing or invalid execution risk score (fail-closed)"
        : hasSpoofOrDump
          ? sanitizeUntrustedText(String(highSignalAlerts[0].title || highSignalAlerts[0].id || "signal"), 120).toLowerCase()
          : nonScoreHardBlocks.length > 0
            ? `hard-block trigger(s): ${nonScoreHardBlocks.join(", ")}`
            : dangerExts.length > 0
              ? `privileged Token-2022 extension(s) (${dangerExts.join(", ")})`
              : washVolume.status === "NO_LIQUIDITY"
                ? (washVolume.nonMajorLiquidityUsd > 0
                    ? `no major-quote exit route (${fmtUsdShort(washVolume.nonMajorLiquidityUsd)} tracked across ${washVolume.nonMajorPoolCount} non-major pool(s))`
                    : "no verifiable DEX exit liquidity")
                : washVolume.status === "UNPROVEN"
                  ? `unproven 24h trading volume${washVolume.suspicious ? " with wash-bot concentration" : ""} (0.25x liquidity haircut)`
                  : washVolume.suspicious
                    ? `suspect wash volume (${washVolume.volToLiqRatio}x vol/liq)`
                    : `elevated execution risk (${scoreLabel}/100)`;
    plainSummary = `${tokenRef} scores ${scoreLabel}/100 (${tier}): ${topIssue}. Block automated agent swaps and require manual review.`;
  } else if (authTelemetryMissing || execVerdict.verdict === "LIMIT" || (hasValidScore && score >= 30) || washVolume.suspicious || washVolume.status === "UNPROVEN" || washVolume.status === "ELEVATED" || activeAuths.length > 0 || highSignalAlerts.length > 0 || dangerExts.length > 0) {
    verdictLabel = "CAUTION — APPLY TRADE CAPS";
    const caveats = [];
    if (authTelemetryMissing) caveats.push("mint/freeze authority telemetry unverified");
    if (activeAuths.length > 0) caveats.push(activeAuths.join("/") + " active");
    if (dangerExts.length > 0) caveats.push(dangerExts.join(", "));
    if (feeInfo.feeNow > 0 || feeInfo.feeNext > 0) caveats.push(`transfer tax ${Math.max(feeInfo.feeNow, feeInfo.feeNext)} bps`);
    if (washVolume.status === "UNPROVEN") caveats.push(`unproven 24h volume${washVolume.suspicious ? " + wash-bot concentration" : ""} (0.25x liquidity haircut)`);
    else if (washVolume.suspicious) caveats.push(`wash-volume signal (${washVolume.volToLiqRatio}x)`);
    else if (washVolume.status === "ELEVATED") caveats.push(`elevated turnover (${washVolume.volToLiqRatio}x)`);
    if (highSignalAlerts.length > 0) caveats.push(highSignalAlerts.map((s) => s.id).join(", "));
    if (typeof effTop10 === "number" && effTop10 >= 45) caveats.push(`top-10 ${round2(effTop10)}%`);
    plainSummary = `${tokenRef} scores ${scoreLabel}/100 (${tier}) with ${fmtUsdShort(pools?.totalLiquidityUsd)} DEX liquidity; watch ${caveats.join("; ") || "moderate risk factors"}.`;
  } else {
    verdictLabel = "SAFE FOR LIQUID EXECUTION";
    plainSummary = `${tokenRef} scores ${scoreLabel}/100 (${tier}): clean authority posture, ${fmtUsdShort(pools?.totalLiquidityUsd)} across ${pools?.poolCount || 0} DEX pool(s), and organic volume (${washVolume.volToLiqRatio}x vol/liq).`;
  }

  return {
    verdictLabel,
    plainSummary: sanitizeUntrustedText(plainSummary, 400),
    washVolume,
    evidence: evidence.map((ev) => ({
      ...ev,
      category: sanitizeUntrustedText(ev.category || "signal", 48),
      text: sanitizeUntrustedText(ev.text || "", 360)
    }))
  };
}
