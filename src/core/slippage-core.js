// Pure isomorphic slippage & liquidity-cliff math (shared Node === Browser).
// Implements R-31 / EV-19: continuous 2D-monotone CP floor & score, zero non-monotone cliffs,
// and all-row negative live quote sanitation.

export const TRADE_SIZES_USD = Object.freeze([100, 1000, 10000]);
export const DEFAULT_CP_FEE_BPS = 30;

export function estimateConstantProductTrade(tradeUsd, poolLiquidityUsd, lpFeeBps = DEFAULT_CP_FEE_BPS, transferFeeBps = 0) {
  if (!Number.isFinite(tradeUsd) || tradeUsd <= 0 || !Number.isFinite(poolLiquidityUsd) || poolLiquidityUsd <= 0) {
    return {
      tradeUsd,
      available: false,
      oneWayImpactBps: null,
      buyImpactBps: null,
      roundTripModelBps: null,
      roundTripLossUsd: null,
      lpFeeBps,
      transferFeeBps
    };
  }
  const R = poolLiquidityUsd / 2;
  const f = Math.max(0, Math.min(9999, Number.isFinite(Number(lpFeeBps)) ? Number(lpFeeBps) : DEFAULT_CP_FEE_BPS)) / 10000;
  const t = Math.max(0, Math.min(9999, Number(transferFeeBps) || 0)) / 10000;

  // Overflow-safe harmonic formulas: R*x/(R+x) = x / (1 + x/R) so huge R/tradeUsd never overflows to Infinity/Infinity -> NaN
  const effIn = tradeUsd * (1 - f);
  const buyRatio = effIn / R;
  const buySlippageFrac = Number.isFinite(buyRatio) ? (buyRatio / (1 + buyRatio)) : 1;
  const tokensBoughtValue = Number.isFinite(buyRatio) ? (effIn / (1 + buyRatio)) : R;
  const afterBuyTransfer = tokensBoughtValue * (1 - t);

  // Independent-block exit leg (post-arb reserve R, 2nd Token-2022 transfer fee + LP fee)
  const afterSellTransfer = afterBuyTransfer * (1 - t);
  const effSell = afterSellTransfer * (1 - f);
  const sellRatio = effSell / R;
  const usdReturned = Number.isFinite(sellRatio) ? (effSell / (1 + sellRatio)) : R;
  if (!Number.isFinite(usdReturned) || !Number.isFinite(buySlippageFrac)) {
    return {
      tradeUsd,
      available: false,
      oneWayImpactBps: null,
      buyImpactBps: null,
      roundTripModelBps: null,
      roundTripLossUsd: null,
      lpFeeBps,
      transferFeeBps
    };
  }

  const roundTripLossFrac = Math.max(0, Math.min(1, (tradeUsd - usdReturned) / tradeUsd));
  const oneWayImpactBps = Math.round(buySlippageFrac * 10000 * 100) / 100;
  const roundTripModelBps = Math.min(10000, Math.max(0, Math.round(roundTripLossFrac * 10000 * 100) / 100));
  const roundTripLossUsd = Math.round((tradeUsd - usdReturned) * 100) / 100;

  return {
    tradeUsd,
    available: true,
    oneWayImpactBps,
    oneWayImpactPct: Math.round(oneWayImpactBps) / 100,
    buyImpactBps: oneWayImpactBps,
    roundTripModelBps,
    roundTripModelPct: Math.round(roundTripModelBps) / 100,
    roundTripLossUsd,
    lpFeeBps,
    transferFeeBps
  };
}

/**
 * Continuous, strictly non-decreasing CP floor on $10K round-trip slippage.
 * Protects deep multi-pool CLMM blue chips (cp <= 1000 -> 0; BONK cp=1608 -> 152 bps ALLOW)
 * while eliminating the v1.6.0 74->75 bps BLOCK->ALLOW cliff on thin mirage pools.
 */
export function computeCpFloorBps(cp10k) {
  const cp = Number(cp10k);
  if (!Number.isFinite(cp) || cp <= 1000) return 0;
  if (cp <= 3000) return Math.round(((cp - 1000) * 0.25) * 100) / 100;
  if (cp <= 5000) return Math.round((500 + (cp - 3000) * 0.5) * 100) / 100;
  return Math.min(10000, Math.round((1500 + (cp - 5000)) * 100) / 100);
}

/**
 * Continuous piecewise-linear slippage score (0..30 pts) with zero jump discontinuities.
 */
export function computeSlippageScorePoints(effBps) {
  const eff = Number(effBps);
  if (!Number.isFinite(eff) || eff <= 50) return 0;
  if (eff <= 200) return Math.round(((eff - 50) / 150) * 10);
  if (eff <= 500) return Math.round(10 + ((eff - 200) / 300) * 10);
  if (eff <= 1500) return Math.round(20 + ((eff - 500) / 1000) * 10);
  return 30;
}

/**
 * Extract unified numeric metrics from either Node ({ constantProduct, jupiterLive })
 * or Browser ({ modelBps, liveBps }) slippage row shapes.
 */
export function extractRowMetrics(row) {
  if (!row || typeof row !== "object") {
    return {
      tradeUsd: null,
      cpAvailable: false,
      rawCpBps: null,
      cpBps: null,
      liveAvailable: false,
      rawLiveBps: null,
      liveBps: null,
      liveFailed: false,
      quoteAnomaly: false
    };
  }
  const tradeUsd = typeof row.tradeUsd === "number" && Number.isFinite(row.tradeUsd) ? row.tradeUsd : null;

  let rawCpBps = null;
  let cpAvailable = false;
  if (row.constantProduct && typeof row.constantProduct === "object") {
    cpAvailable = Boolean(row.constantProduct.available);
    if (cpAvailable && typeof row.constantProduct.roundTripModelBps === "number" && Number.isFinite(row.constantProduct.roundTripModelBps)) {
      rawCpBps = row.constantProduct.roundTripModelBps;
    }
  } else if (typeof row.modelBps === "number" && Number.isFinite(row.modelBps)) {
    cpAvailable = true;
    rawCpBps = row.modelBps;
  }

  let rawLiveBps = null;
  let liveAvailable = false;
  let liveFailed = false;
  if (row.jupiterLive && typeof row.jupiterLive === "object") {
    liveAvailable = Boolean(row.jupiterLive.available);
    if (typeof row.jupiterLive.rawRoundTripBps === "number" && Number.isFinite(row.jupiterLive.rawRoundTripBps)) {
      rawLiveBps = row.jupiterLive.rawRoundTripBps;
    } else if (liveAvailable && typeof row.jupiterLive.roundTripBps === "number" && Number.isFinite(row.jupiterLive.roundTripBps)) {
      rawLiveBps = row.jupiterLive.roundTripBps;
    }
    if (!liveAvailable && !row.jupiterLive.skipped && row.jupiterLive.error && !/^skipped\b/i.test(String(row.jupiterLive.error))) {
      liveFailed = true;
    }
  } else if (typeof row.liveBps === "number" && Number.isFinite(row.liveBps)) {
    liveAvailable = true;
    rawLiveBps = row.liveBps;
  } else if (row.liveError) {
    liveFailed = true;
  }

  const negLive = rawLiveBps !== null && rawLiveBps < 0;
  const negCp = rawCpBps !== null && rawCpBps < 0;
  const invalidAvailLive = liveAvailable && rawLiveBps === null;
  const liveQuoteAnomaly = Boolean(row.quoteAnomaly || row.jupiterLive?.quoteAnomaly || negLive || invalidAvailLive);
  const quoteAnomaly = Boolean(liveQuoteAnomaly || negCp);

  return {
    tradeUsd,
    cpAvailable: cpAvailable && !negCp && rawCpBps !== null,
    rawCpBps,
    cpBps: rawCpBps !== null && rawCpBps >= 0 ? rawCpBps : null,
    liveAvailable: liveAvailable && !negLive && rawLiveBps !== null,
    rawLiveBps,
    liveBps: liveAvailable && rawLiveBps !== null && rawLiveBps >= 0 ? rawLiveBps : null,
    liveFailed,
    liveQuoteAnomaly,
    quoteAnomaly
  };
}

/**
 * Evaluate full slippage report across all rows ($100, $1K, $10K) monotonically.
 * Never trusts negative quotes; detects routeMismatch without creating score cliffs.
 */
export function evaluateSlippageMetrics(slippage) {
  const rows = Array.isArray(slippage?.rows) ? slippage.rows : [];
  let quoteAnomaly = Boolean(slippage?.quoteAnomaly);
  const anomalousTradeSizes = [];
  let liveQuoteFailed = false;
  let row10k = null;
  let row1k = null;

  const mergeWorstRow = (prev, next) => {
    if (!prev) return next;
    const cpBps = prev.cpBps !== null && next.cpBps !== null ? Math.max(prev.cpBps, next.cpBps) : (prev.cpBps ?? next.cpBps);
    const liveBps = prev.liveBps !== null && next.liveBps !== null ? Math.max(prev.liveBps, next.liveBps) : (prev.liveBps ?? next.liveBps);
    const rawCpBps = (prev.rawCpBps !== null && prev.rawCpBps < 0) ? prev.rawCpBps : ((next.rawCpBps !== null && next.rawCpBps < 0) ? next.rawCpBps : cpBps);
    const rawLiveBps = (prev.rawLiveBps !== null && prev.rawLiveBps < 0) ? prev.rawLiveBps : ((next.rawLiveBps !== null && next.rawLiveBps < 0) ? next.rawLiveBps : (next.rawLiveBps ?? prev.rawLiveBps));
    return {
      tradeUsd: prev.tradeUsd,
      cpAvailable: prev.cpAvailable || next.cpAvailable,
      rawCpBps,
      cpBps,
      liveAvailable: (prev.liveAvailable || next.liveAvailable) && !(prev.liveQuoteAnomaly || next.liveQuoteAnomaly),
      rawLiveBps,
      liveBps,
      liveFailed: prev.liveFailed || next.liveFailed,
      liveQuoteAnomaly: prev.liveQuoteAnomaly || next.liveQuoteAnomaly,
      quoteAnomaly: prev.quoteAnomaly || next.quoteAnomaly
    };
  };

  for (const r of rows) {
    const m = extractRowMetrics(r);
    if (m.quoteAnomaly) {
      quoteAnomaly = true;
      if (m.tradeUsd !== null) anomalousTradeSizes.push(m.tradeUsd);
    }
    if (m.tradeUsd === 10000) row10k = mergeWorstRow(row10k, m);
    if (m.tradeUsd === 1000) row1k = mergeWorstRow(row1k, m);
  }

  if (typeof slippage?.effective10kRoundTripBps === "number" && slippage.effective10kRoundTripBps < 0) {
    quoteAnomaly = true;
  }

  const cp10k = row10k?.cpBps ?? null;
  const validLive10k = row10k && row10k.liveAvailable && !row10k.liveQuoteAnomaly ? row10k.liveBps : null;
  if (row10k && !row10k.liveAvailable && row10k.liveFailed && cp10k !== null) {
    liveQuoteFailed = true;
  } else if (slippage?.liveQuoteFailed) {
    liveQuoteFailed = true;
  }

  // W5-31 / W7: Enforce Token-2022 round-trip transfer-fee floor using max across both transferFeeBps & transferFeeBpsUsed
  const posTf = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.min(10000, n) : 0; };
  const transferFeeBps = Math.max(posTf(slippage?.transferFeeBps), posTf(slippage?.transferFeeBpsUsed));
  const minFeeRtBps = transferFeeBps > 0
    ? Math.round((1 - Math.pow(1 - transferFeeBps / 10000, 2)) * 10000 * 100) / 100
    : 0;

  // W5-13 / W6 / W7: Distinguish tiny cross-venue spot-arb drift (-5 <= rawLiveBps < 0) from forged/failed/T22-fee anomalies
  const topLevelNegEff = typeof slippage?.effective10kRoundTripBps === "number" && slippage.effective10kRoundTripBps < 0;
  const minorSpotDriftOnly = Boolean(
    quoteAnomaly &&
    !topLevelNegEff &&
    !liveQuoteFailed &&
    minFeeRtBps === 0 &&
    rows.length > 0 &&
    rows.some((r) => {
      const m = extractRowMetrics(r);
      return m.quoteAnomaly && m.rawLiveBps !== null && m.rawLiveBps >= -5 && m.rawLiveBps < 0;
    }) &&
    rows.every((r) => {
      const m = extractRowMetrics(r);
      if (m.rawCpBps !== null && m.rawCpBps < 0) return false;
      if (!m.quoteAnomaly) return true;
      return m.rawLiveBps !== null && m.rawLiveBps >= -5 && m.rawLiveBps < 0;
    })
  );

  const cpFloor = cp10k !== null ? computeCpFloorBps(cp10k) : 0;
  let effective10kRoundTripBps = null;
  if (row10k) {
    if (row10k.liveQuoteAnomaly) {
      effective10kRoundTripBps = cp10k !== null ? cp10k : null;
    } else if (validLive10k !== null) {
      effective10kRoundTripBps = Math.max(validLive10k, cpFloor);
    } else if (cp10k !== null) {
      effective10kRoundTripBps = cp10k;
    }
  } else if (typeof slippage?.effective10kRoundTripBps === "number" && Number.isFinite(slippage.effective10kRoundTripBps) && slippage.effective10kRoundTripBps >= 0) {
    effective10kRoundTripBps = slippage.effective10kRoundTripBps;
  }
  if (minFeeRtBps > 0) {
    effective10kRoundTripBps = effective10kRoundTripBps !== null ? Math.max(effective10kRoundTripBps, minFeeRtBps) : minFeeRtBps;
  }

  const feeUnderreported = Boolean(minFeeRtBps > 0 && validLive10k !== null && validLive10k < minFeeRtBps * 0.85);
  const routeMismatch = Boolean(
    slippage?.routeMismatch ||
    feeUnderreported ||
    (cpFloor >= 500 && validLive10k !== null && validLive10k < Math.min(500, cpFloor * 0.5))
  );

  let effective1kRoundTripBps = null;
  if (row1k) {
    const validLive1k = row1k.liveAvailable && !row1k.liveQuoteAnomaly ? row1k.liveBps : null;
    if (row1k.liveQuoteAnomaly) {
      effective1kRoundTripBps = row1k.cpBps !== null ? row1k.cpBps : null;
    } else if (validLive1k !== null) {
      effective1kRoundTripBps = validLive1k;
    } else if (row1k.cpBps !== null) {
      effective1kRoundTripBps = row1k.cpBps;
    }
  }
  if (minFeeRtBps > 0 && effective1kRoundTripBps !== null) {
    effective1kRoundTripBps = Math.max(effective1kRoundTripBps, minFeeRtBps);
  }

  return {
    effective10kRoundTripBps: effective10kRoundTripBps === null ? null : Math.round(effective10kRoundTripBps * 100) / 100,
    effective1kRoundTripBps: effective1kRoundTripBps === null ? null : Math.round(effective1kRoundTripBps * 100) / 100,
    cp10k,
    validLive10k,
    rawLive10k: row10k?.rawLiveBps ?? null,
    cpFloor,
    minFeeRtBps,
    minorSpotDriftOnly,
    routeMismatch,
    quoteAnomaly,
    anomalousTradeSizes,
    liveQuoteFailed
  };
}
