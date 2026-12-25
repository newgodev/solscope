// Multi-Size Slippage & Round-Trip Cost Estimator (v2.0.0 EV-07):
// 1) Analytical Constant-Product AMM Model (x * y = k) across $100, $1,000, $10,000
//    shared from src/core/slippage-core.js.
// 2) Live Jupiter Lite Mainnet Round-Trip Executable Quotes (USDC -> Token -> USDC,
//    or USDT -> USDC -> USDT when inspecting USDC to eliminate volatile WSOL drift)
//    with automatic single retry on negative spot-arb anomaly and strict >= 0 clamping.

import { computeRoundTripLossBps, pow10BigInt } from "./bigint-math.js";
import { fetchJupiterQuote } from "./market-client.js";
import { USDC_MINT } from "./presets.js";
import {
  TRADE_SIZES_USD,
  estimateConstantProductTrade,
  evaluateSlippageMetrics
} from "./core/slippage-core.js";

const USDT_MINT = "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB";

export { TRADE_SIZES_USD, estimateConstantProductTrade };

async function fetchOneRoundTrip(quoteMint, targetMint, inAmountRaw, quoteSymbol, tradeUsd) {
  const buy = await fetchJupiterQuote(quoteMint, targetMint, inAmountRaw, 150);
  if (!buy.ok) {
    return {
      tradeUsd,
      quoteSymbol,
      available: false,
      error: buy.error
    };
  }

  const sell = await fetchJupiterQuote(targetMint, quoteMint, buy.outAmount, 150);
  if (!sell.ok) {
    return {
      tradeUsd,
      quoteSymbol,
      available: false,
      buyOnly: true,
      buyPriceImpactPct: buy.priceImpactPct,
      buyRoute: buy.routeLabels,
      error: `Exit leg failed: ${sell.error}`
    };
  }

  const rt = computeRoundTripLossBps(inAmountRaw, sell.outAmount);
  const rawRoundTripBps = rt.lossBps;
  const quoteAnomaly = Number.isFinite(rawRoundTripBps) && rawRoundTripBps < 0;
  const safeRoundTripBps = quoteAnomaly ? 0 : rawRoundTripBps;
  const safeRoundTripPct = Math.round(safeRoundTripBps) / 100;
  const lossUsd = Math.round((tradeUsd * safeRoundTripBps) / 10000 * 100) / 100;

  return {
    tradeUsd,
    quoteSymbol,
    available: true,
    inAmountRaw: inAmountRaw.toString(),
    midTokenOutRaw: buy.outAmount,
    outAmountRaw: sell.outAmount,
    buyPriceImpactPct: Math.round(buy.priceImpactPct * 10000) / 10000,
    sellPriceImpactPct: Math.round(sell.priceImpactPct * 10000) / 10000,
    roundTripBps: safeRoundTripBps,
    rawRoundTripBps,
    quoteAnomaly,
    roundTripPct: safeRoundTripPct,
    roundTripLossUsd: lossUsd,
    buyRoute: buy.routeLabels,
    sellRoute: sell.routeLabels,
    latencyMs: buy.latencyMs + sell.latencyMs
  };
}

/**
 * Fetch live Jupiter Lite round-trip quotes across $100, $1,000, $10,000.
 * Uses USDC as quote asset for all tokens, and USDT when inspecting USDC itself.
 */
export async function estimateLiveJupiterRoundTrips(targetMint, opts = {}) {
  if (opts.enabled === false) {
    return TRADE_SIZES_USD.map((tradeUsd) => ({
      tradeUsd,
      available: false,
      skipped: true,
      error: "Skipped by --no-quotes"
    }));
  }

  const isUsdc = targetMint === USDC_MINT;
  const quoteMint = isUsdc ? USDT_MINT : USDC_MINT;
  const quoteSymbol = isUsdc ? "USDT" : "USDC";
  const quoteDecimals = 6;

  const tasks = TRADE_SIZES_USD.map(async (tradeUsd) => {
    const inAmountRaw = BigInt(tradeUsd) * pow10BigInt(quoteDecimals);
    let res = await fetchOneRoundTrip(quoteMint, targetMint, inAmountRaw, quoteSymbol, tradeUsd);
    // v2.0.0 EV-07: Retry once on negative spot-arb drift anomaly
    if (res.available && res.quoteAnomaly) {
      const retry = await fetchOneRoundTrip(quoteMint, targetMint, inAmountRaw, quoteSymbol, tradeUsd);
      if (retry.available && !retry.quoteAnomaly) {
        res = { ...retry, retriedFromAnomaly: true };
      }
    }
    return res;
  });

  return Promise.all(tasks);
}

/**
 * Combine Constant-Product AMM analytical model with Live Jupiter Round-Trip Quotes.
 */
export async function buildSlippageReport({
  mint,
  topPoolLiquidityUsd,
  topPoolFeeBps,
  transferFeeBps,
  solUsdPrice,
  enableLiveQuotes = true
}) {
  const lpFee = typeof topPoolFeeBps === "number" && topPoolFeeBps > 0 ? topPoolFeeBps : 25;
  const liveQuotes = await estimateLiveJupiterRoundTrips(mint, {
    solUsdPrice,
    enabled: enableLiveQuotes
  });

  const rows = TRADE_SIZES_USD.map((tradeUsd, idx) => {
    const model = estimateConstantProductTrade(tradeUsd, topPoolLiquidityUsd, lpFee, transferFeeBps);
    const live = liveQuotes[idx];
    let modelVsLiveDeltaBps = null;
    if (model.available && live?.available && !live.quoteAnomaly) {
      modelVsLiveDeltaBps = Math.round((live.roundTripBps - model.roundTripModelBps) * 100) / 100;
    }
    return {
      tradeUsd,
      constantProduct: model,
      jupiterLive: live,
      modelVsLiveDeltaBps
    };
  });

  const metrics = evaluateSlippageMetrics({
    rows,
    topPoolLiquidityUsd: topPoolLiquidityUsd || 0,
    lpFeeBps: lpFee,
    transferFeeBps: transferFeeBps || 0
  });

  return {
    lpFeeBpsUsed: lpFee,
    transferFeeBpsUsed: transferFeeBps || 0,
    topPoolLiquidityUsd: topPoolLiquidityUsd || 0,
    effective10kRoundTripBps: metrics.effective10kRoundTripBps,
    effective1kRoundTripBps: metrics.effective1kRoundTripBps,
    routeMismatch: metrics.routeMismatch,
    quoteAnomaly: metrics.quoteAnomaly,
    liveQuoteFailed: metrics.liveQuoteFailed,
    liveUnavailable: rows.every((r) => !r.jupiterLive?.available),
    rows
  };
}
