// Exact BigInt arithmetic utilities for SPL token balances, supply shares, and basis points.
// Prevents IEEE-754 float precision loss on 64-bit u64 Solana token amounts (up to 1.84e19).

/**
 * Compute 10n ** BigInt(decimals)
 * @param {number} decimals
 * @returns {bigint}
 */
export function pow10BigInt(decimals) {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 18) {
    throw new Error(`Invalid decimals: ${decimals}`);
  }
  return 10n ** BigInt(decimals);
}

/**
 * Convert raw integer token amount (string | bigint | number) to exact BigInt.
 * Rejects floats / scientific notation strings safely.
 * @param {bigint | string | number} value
 * @returns {bigint}
 */
export function toBigIntAmount(value) {
  if (typeof value === "bigint") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value) || !Number.isInteger(value)) {
      throw new Error(`Non-integer numeric token amount: ${value}`);
    }
    return BigInt(value);
  }
  if (typeof value === "string") {
    const s = value.trim();
    if (!/^-?\d+$/.test(s)) {
      throw new Error(`Invalid integer string amount: "${value}"`);
    }
    return BigInt(s);
  }
  throw new Error(`Unsupported amount type: ${typeof value}`);
}

/**
 * Format a raw BigInt token amount into an exact decimal string without float conversion.
 * @param {bigint | string} rawAmount
 * @param {number} decimals
 * @param {number} [maxFractionDigits] Optional truncation for display (keeps full exact if omitted)
 * @returns {string}
 */
export function formatTokenAmount(rawAmount, decimals, maxFractionDigits) {
  const amt = toBigIntAmount(rawAmount);
  const negative = amt < 0n;
  const abs = negative ? -amt : amt;

  if (decimals === 0) {
    return (negative ? "-" : "") + abs.toString();
  }

  const scale = pow10BigInt(decimals);
  const whole = abs / scale;
  const frac = abs % scale;

  let fracStr = frac.toString().padStart(decimals, "0");
  if (typeof maxFractionDigits === "number" && maxFractionDigits >= 0 && maxFractionDigits < fracStr.length) {
    fracStr = fracStr.slice(0, maxFractionDigits);
  }
  fracStr = fracStr.replace(/0+$/, "");

  const prefix = negative ? "-" : "";
  return fracStr.length > 0 ? `${prefix}${whole.toString()}.${fracStr}` : `${prefix}${whole.toString()}`;
}

/**
 * Format an exact decimal string with thousand separators for readability.
 * @param {string} decimalStr
 * @returns {string}
 */
export function addCommas(decimalStr) {
  const [whole, frac] = decimalStr.split(".");
  const sign = whole.startsWith("-") ? "-" : "";
  const digits = sign ? whole.slice(1) : whole;
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return frac !== undefined ? `${sign}${grouped}.${frac}` : `${sign}${grouped}`;
}

/**
 * Compute exact percentage in 1/100th of a basis point (100% = 1_000_000 micro-percent / 10_000 bps)
 * using pure BigInt math: floor((part * 10_000_000n) / total) / 100_000 -> 4 decimal pct precision.
 * Returns { pctNumber, pctFormatted, bpsExact } with zero float precision loss on large u64 supplies.
 * @param {bigint | string} partRaw
 * @param {bigint | string} totalRaw
 * @returns {{ pctNumber: number, pctFormatted: string, bps: number }}
 */
export function computeExactSharePct(partRaw, totalRaw) {
  const part = toBigIntAmount(partRaw);
  const total = toBigIntAmount(totalRaw);
  if (total <= 0n || part <= 0n) {
    return { pctNumber: 0, pctFormatted: "0.00%", bps: 0 };
  }

  // Scale by 10^6 so 100% = 1_000_000 (4 decimal places of percentage, e.g., 24.9715%)
  const scaled = (part * 1_000_000n + total / 2n) / total;
  const wholePct = scaled / 10_000n;
  const fracPct = (scaled % 10_000n).toString().padStart(4, "0");
  const pctNumber = Number(wholePct) + Number(fracPct) / 10_000;

  // Basis points: 100% = 10_000 bps
  const bpsScaled = (part * 10_000n + total / 2n) / total;
  const bps = Number(bpsScaled);

  return {
    pctNumber,
    pctFormatted: `${wholePct.toString()}.${fracPct.slice(0, 2)}%`,
    bps
  };
}

/**
 * Compute exact round-trip loss in basis points using BigInt:
 * lossBps = ((inAmount - outAmount) * 10_000_00n) / inAmount / 100 -> 2-decimal bps
 * @param {bigint | string} inRaw
 * @param {bigint | string} outRaw
 * @returns {{ lossBps: number, lossPct: number, netOutRaw: string }}
 */
export function computeRoundTripLossBps(inRaw, outRaw) {
  const inAmt = toBigIntAmount(inRaw);
  const outAmt = toBigIntAmount(outRaw);
  if (inAmt <= 0n) {
    return { lossBps: 0, lossPct: 0, netOutRaw: outAmt.toString() };
  }
  const diff = inAmt - outAmt;
  // Compute in 0.01 bps precision (scale = 1_000_000n -> 100% = 1_000_000 -> /100 = bps)
  const scaled = (diff * 1_000_000n) / inAmt;
  const lossBps = Number(scaled) / 100;
  const lossPct = lossBps / 100;
  return {
    lossBps: Math.round(lossBps * 100) / 100,
    lossPct: Math.round(lossPct * 10000) / 10000,
    netOutRaw: outAmt.toString()
  };
}

/**
 * Format USD compactly ($1.24M, $342.1K, $12.40).
 * @param {number} usd
 * @returns {string}
 */
export function formatUsd(usd) {
  if (typeof usd !== "number" || !Number.isFinite(usd)) return "N/A";
  const abs = Math.abs(usd);
  const sign = usd < 0 ? "-" : "";
  if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${sign}$${(abs / 1e3).toFixed(2)}K`;
  if (abs >= 1) return `${sign}$${abs.toFixed(2)}`;
  if (abs >= 0.01) return `${sign}$${abs.toFixed(4)}`;
  return `${sign}$${abs.toPrecision(4)}`;
}
