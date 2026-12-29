// Exact BigInt arithmetic utilities for SPL token balances, supply shares, and basis points.
// Prevents IEEE-754 float precision loss on 64-bit u64 Solana token amounts (up to 1.84e19)
// and supports the full SPL Token u8 decimals domain (0..255) without crashing.

export const MAX_SPL_DECIMALS = 255;

export function pow10BigInt(decimals) {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > MAX_SPL_DECIMALS) {
    throw new Error(`Invalid decimals: ${decimals}`);
  }
  return 10n ** BigInt(decimals);
}

export function toBigIntAmount(value) {
  if (typeof value === "bigint") return value;
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) {
      throw new Error(`Unsafe or non-integer numeric token amount (use bigint or decimal string): ${value}`);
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

export function formatTokenAmount(rawAmount, decimals, maxFractionDigits) {
  const amt = toBigIntAmount(rawAmount);
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > MAX_SPL_DECIMALS) {
    throw new Error(`Invalid decimals: ${decimals}`);
  }
  const negative = amt < 0n;
  const abs = negative ? -amt : amt;

  if (decimals === 0) {
    return (negative ? "-" : "") + abs.toString();
  }

  const digits = abs.toString();
  let wholeStr;
  let fracStr;
  if (digits.length <= decimals) {
    wholeStr = "0";
    fracStr = digits.padStart(decimals, "0");
  } else {
    const splitAt = digits.length - decimals;
    wholeStr = digits.slice(0, splitAt);
    fracStr = digits.slice(splitAt);
  }

  if (typeof maxFractionDigits === "number" && maxFractionDigits >= 0 && maxFractionDigits < fracStr.length) {
    fracStr = fracStr.slice(0, maxFractionDigits);
  }
  let fracEnd = fracStr.length;
  while (fracEnd > 0 && fracStr.charCodeAt(fracEnd - 1) === 48) fracEnd--;
  fracStr = fracStr.slice(0, fracEnd);

  const prefix = negative ? "-" : "";
  return fracStr.length > 0 ? `${prefix}${wholeStr}.${fracStr}` : `${prefix}${wholeStr}`;
}

export function addCommas(decimalStr) {
  const [whole, frac] = decimalStr.split(".");
  const sign = whole.startsWith("-") ? "-" : "";
  const digits = sign ? whole.slice(1) : whole;
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return frac !== undefined ? `${sign}${grouped}.${frac}` : `${sign}${grouped}`;
}

export function computeExactSharePct(partRaw, totalRaw) {
  const part = toBigIntAmount(partRaw);
  const total = toBigIntAmount(totalRaw);
  if (total <= 0n || part <= 0n) {
    return { pctNumber: 0, pctFormatted: "0.00%", bps: 0 };
  }

  const scaled = (part * 1_000_000n + total / 2n) / total;
  const wholePct = scaled / 10_000n;
  const fracPct = (scaled % 10_000n).toString().padStart(4, "0");
  const pctNumber = Number(`${wholePct.toString()}.${fracPct}`);

  const bpsScaled = (part * 10_000n + total / 2n) / total;
  const bps = Number(bpsScaled);
  const fmtWhole = bpsScaled / 100n;
  const fmtFrac = (bpsScaled % 100n).toString().padStart(2, "0");

  return {
    pctNumber,
    pctFormatted: `${fmtWhole.toString()}.${fmtFrac}%`,
    bps
  };
}

export function computeRoundTripLossBps(inRaw, outRaw) {
  const inAmt = toBigIntAmount(inRaw);
  const outAmt = toBigIntAmount(outRaw);
  if (inAmt <= 0n) {
    return { lossBps: 0, lossPct: 0, netOutRaw: outAmt.toString() };
  }
  const diff = inAmt - outAmt;
  const scaled = (diff * 1_000_000n) / inAmt;
  const lossBps = Number(scaled) / 100;
  const lossPct = lossBps / 100;
  return {
    lossBps: Math.round(lossBps * 100) / 100,
    lossPct: Math.round(lossPct * 10000) / 10000,
    netOutRaw: outAmt.toString()
  };
}

export function formatUsd(usd) {
  if (usd == null || !Number.isFinite(usd)) return "N/A";
  const abs = Math.abs(usd);
  if (abs >= 1e9) return `$${(usd / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `$${(usd / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `$${(usd / 1e3).toFixed(2)}K`;
  if (abs >= 1) return `$${usd.toFixed(2)}`;
  if (abs >= 0.0001) return `$${usd.toFixed(6)}`;
  return `$${usd.toExponential(2)}`;
}
