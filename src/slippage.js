// Multi-Size Slippage & Round-Trip Cost Estimator:
// 1) Analytical Constant-Product AMM Model (x * y = k) across $100, $1,000, $10,000
//    incorporating pool USD reserve depth, LP fee tier, and Token-2022 transferFeeBps (2x on round-trip).
// 2) Live Jupiter Lite Mainnet Round-Trip Executable Quotes (USDC -> Token -> USDC,
//    or WSOL -> USDC -> WSOL when inspecting USDC) computed with exact BigInt arithmetic.

import { computeRoundTripLossBps, pow10BigInt } from "./bigint-math.js";
import { fetchJupiterQuote } from "./market-client.js";
import { USDC_MINT, WSOL_MINT } from "./presets.js";

export const TRADE_SIZES_USD = [100, 1000, 10000];

/**
 * Pure analytical constant-product (x*y=k) single-pool buy + immediate sell round-trip estimator.
 *
 * Given total pool USD liquidity L, each side holds R = L / 2 USD value.
 * For an input trade of size d (USD), LP fee f = feeBps / 10000, and Token-2022 transfer fee t = transferFeeBps / 10000:
 *   Buy leg:
 *     effectiveIn = d * (1 - f)
 *     priceImpactBuy = effectiveIn / (R + effectiveIn)
 *     tokenValOutBeforeTax = (R * effectiveIn) / (R + effectiveIn)  (in quote-USD units at pre-trade mid)
 *     actually in x*y=k units (normalized mid price = 1, R_x = R, R_y = R):
 *       newR_x = R + effectiveIn
 *       tokensOutRaw = R - (R * R) / newR_x = (R * effectiveIn) / (R + effectiveIn)
 *       tokensReceived = tokensOutRaw * (1 - t)   [Token-2022 transfer fee withheld on receipt]
 *   Sell leg (immediate unwind against post-buy reserves):
 *     tokensSentToPool = tokensReceived * (1 - t) [Token-2022 transfer fee withheld on send]
 *     effectiveTokens = tokensSentToPool * (1 - f)
 *     postR_y = R - tokensOutRaw
 *     usdOut = (newR_x * effectiveTokens) / (postR_y + effectiveTokens)
 *
 * Note: Selling immediately back into the SAME pool recovers your own temporary price impact!
 * Wait — what if a trader buys into pool A and exits later against independent market impact (worst-case),
 * OR unwinds immediately in a single-block round-trip?
 * Let's compute BOTH:
 *   - buyPriceImpactBps: one-way execution price impact on entry (d / (R + d))
 *   - roundTripFeeAndTaxBps: irreducible round-trip friction (2x LP fee + 2x Token-2022 transfer fee)
 *   - stressedRoundTripBps: conservative round-trip cost if exit hits fresh pool depth of equal liquidity
 *     (2 * one-way impact + 2 * LP fee + 2 * transfer fee), which is what traders actually lose when
 *     entering & exiting across separate blocks after arbitrageurs rebalance the pool!
 *
 * @param {number} tradeUsd
 * @param {number} poolLiquidityUsd
 * @param {number} [lpFeeBps=30]
 * @param {number} [transferFeeBps=0]
 */
export function estimateConstantProductTrade(tradeUsd, poolLiquidityUsd, lpFeeBps = 30, transferFeeBps = 0) {
  if (!Number.isFinite(poolLiquidityUsd) || poolLiquidityUsd <= 0) {
    return {
      tradeUsd,
      available: false,
      oneWayImpactBps: null,
      roundTripModelBps: null,
      roundTripLossUsd: null,
      lpFeeBps,
      transferFeeBps
    };
  }

  const R = poolLiquidityUsd / 2; // Quote reserve USD (50/50 virtual depth)
  const f = Math.max(0, lpFeeBps) / 10000;
  const t = Math.max(0, Math.min(9999, transferFeeBps)) / 10000;

  // Buy leg against reserve R
  const effIn = tradeUsd * (1 - f);
  const buySlippageFrac = effIn / (R + effIn);
  const tokensBoughtValue = (R * effIn) / (R + effIn);
  const afterBuyTransfer = tokensBoughtValue * (1 - t);

  // Independent-block exit leg (after arb rebalances pool back to R, selling afterBuyTransfer)
  const afterSellTransfer = afterBuyTransfer * (1 - t);
  const effSell = afterSellTransfer * (1 - f);
  const usdReturned = (R * effSell) / (R + effSell);

  const roundTripLossFrac = Math.max(0, (tradeUsd - usdReturned) / tradeUsd);
  const oneWayImpactBps = Math.round(buySlippageFrac * 10000 * 100) / 100;
  const roundTripModelBps = Math.round(roundTripLossFrac * 10000 * 100) / 100;
  const roundTripLossUsd = Math.round((tradeUsd - usdReturned) * 100) / 100;

  return {
    tradeUsd,
    available: true,
    oneWayImpactBps,
    oneWayImpactPct: Math.round(oneWayImpactBps) / 100,
    roundTripModelBps,
    roundTripModelPct: Math.round(roundTripModelBps) / 100,
    roundTripLossUsd,
    lpFeeBps,
    transferFeeBps
  };
}

/**
 * Fetch live Jupiter Lite round-trip quotes across $100, $1,000, $10,000.
 * Uses USDC as quote asset for all tokens, and WSOL when inspecting USDC itself.
 *
 * @param {string} targetMint
 * @param {{ solUsdPrice?: number, enabled?: boolean }} [opts]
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
  const quoteMint = isUsdc ? WSOL_MINT : USDC_MINT;
  const quoteSymbol = isUsdc ? "SOL" : "USDC";
  const quoteDecimals = isUsdc ? 9 : 6;
  const solUsd = opts.solUsdPrice && opts.solUsdPrice > 1 ? opts.solUsdPrice : 150;

  const tasks = TRADE_SIZES_USD.map(async (tradeUsd) => {
    // Compute exact integer input amount for quoteMint
    const inAmountRaw = isUsdc
      ? BigInt(Math.max(1, Math.round((tradeUsd / solUsd) * 1e9)))
      : BigInt(tradeUsd) * pow10BigInt(quoteDecimals);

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

    // Exact BigInt round-trip loss computation
    const rt = computeRoundTripLossBps(inAmountRaw, sell.outAmount);
    const lossUsd = Math.round((tradeUsd * rt.lossBps) / 10000 * 100) / 100;

    return {
      tradeUsd,
      quoteSymbol,
      available: true,
      inAmountRaw: inAmountRaw.toString(),
      midTokenOutRaw: buy.outAmount,
      outAmountRaw: sell.outAmount,
      buyPriceImpactPct: Math.round(buy.priceImpactPct * 10000) / 10000,
      sellPriceImpactPct: Math.round(sell.priceImpactPct * 10000) / 10000,
      roundTripBps: rt.lossBps,
      roundTripPct: rt.lossPct,
      roundTripLossUsd: lossUsd,
      buyRoute: buy.routeLabels,
      sellRoute: sell.routeLabels,
      latencyMs: buy.latencyMs + sell.latencyMs
    };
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
    if (model.available && live?.available) {
      modelVsLiveDeltaBps = Math.round((live.roundTripBps - model.roundTripModelBps) * 100) / 100;
    }
    return {
      tradeUsd,
      constantProduct: model,
      jupiterLive: live,
      modelVsLiveDeltaBps
    };
  });

  // R-07 (v1.6.0): Monotonic slippage — clamp negative spot arbitrage bps to 0 and detect liquidity-cliff routeMismatch.
  const row10k = rows.find((r) => r.tradeUsd === 10000);
  const rawLive10k = row10k?.jupiterLive?.available ? row10k.jupiterLive.roundTripBps : null;
  const quoteAnomaly = typeof rawLive10k === "number" && Number.isFinite(rawLive10k) && rawLive10k < 0;
  const live10k = typeof rawLive10k === "number" && Number.isFinite(rawLive10k) ? Math.max(0, rawLive10k) : null;
  const rawCp10k = row10k?.constantProduct?.available ? row10k.constantProduct.roundTripModelBps : null;
  const cp10k = typeof rawCp10k === "number" && Number.isFinite(rawCp10k) ? Math.max(0, rawCp10k) : null;
  const routeMismatch = cp10k !== null && live10k !== null && cp10k >= 1500 && live10k < 75;
  const effective10kRoundTripBps =
    live10k !== null && !routeMismatch
      ? live10k
      : cp10k !== null
        ? Math.max(cp10k, live10k ?? 0)
        : null;

  return {
    lpFeeBpsUsed: lpFee,
    transferFeeBpsUsed: transferFeeBps || 0,
    topPoolLiquidityUsd: topPoolLiquidityUsd || 0,
    effective10kRoundTripBps,
    routeMismatch,
    quoteAnomaly,
    liveUnavailable: live10k === null,
    rows
  };
}
