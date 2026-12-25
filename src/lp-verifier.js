export const INCINERATOR_ADDRESS = "1nc1nerator11111111111111111111111111111111";

export const KNOWN_LP_LOCKERS = Object.freeze({
  "LocpQgucEQHbqNABEYvBvwoxCPsSbG91A1QaQhQQqjn": "Jupiter Lock",
  "strmRqUCoQUgGUan5YhzUZa6KqdzwX5L6FpUxfmKg5m": "Streamflow",
  "LockrWmn6K5twhz3y9w1dQERbmgSaRkfnTeTKbpofwE": "Raydium Burn & Earn",
  "FEESngU3neckdwib9X3KWqdL7Mjmqk9XNp3uh5JbP4KP": "Meteora Stake2Earn"
});

const toBigInt = (v) => {
  if (v == null) return 0n;
  try {
    if (typeof v === "bigint") return v;
    if (typeof v === "string") return BigInt(v.trim() || "0");
    if (typeof v === "number" && Number.isFinite(v)) return BigInt(Math.trunc(v));
    return 0n;
  } catch {
    return 0n;
  }
};

const calculatePct = (numerator, denominator) => {
  if (denominator <= 0n) return 0;
  const scaled = (numerator * 10000n) / denominator;
  return Number(scaled) / 100;
};

export const evaluateLpSafety = ({
  lpSupplyRaw = null,
  largestLpAccounts = [],
  poolLiquidityUsd = null
}) => {
  const totalSupply = toBigInt(lpSupplyRaw);
  let burned = 0n;
  let locked = 0n;
  let maxUnlocked = 0n;
  const usedSet = new Set();

  for (const acc of largestLpAccounts) {
    if (!acc || typeof acc !== "object") continue;
    const amt = toBigInt(acc.amountRaw ?? acc.amount);
    if (amt <= 0n) continue;

    const owner = acc.owner ?? "";
    const ownerProgram = acc.ownerProgram ?? "";

    if (owner === INCINERATOR_ADDRESS) {
      burned += amt;
    } else if (KNOWN_LP_LOCKERS[owner] !== undefined) {
      locked += amt;
      usedSet.add(KNOWN_LP_LOCKERS[owner]);
    } else if (KNOWN_LP_LOCKERS[ownerProgram] !== undefined) {
      locked += amt;
      usedSet.add(KNOWN_LP_LOCKERS[ownerProgram]);
    }
  }

  for (const acc of largestLpAccounts) {
    if (!acc || typeof acc !== "object") continue;
    const amt = toBigInt(acc.amountRaw ?? acc.amount);
    const owner = acc.owner ?? "";
    const ownerProgram = acc.ownerProgram ?? "";
    if (amt > maxUnlocked && owner !== INCINERATOR_ADDRESS && KNOWN_LP_LOCKERS[owner] === undefined && KNOWN_LP_LOCKERS[ownerProgram] === undefined) {
      maxUnlocked = amt;
    }
  }
  const top1LpPct = calculatePct(maxUnlocked, totalSupply);
  const burnedPct = calculatePct(burned, totalSupply);
  const lockedPct = calculatePct(locked, totalSupply);
  const securedPct = burnedPct + lockedPct;

  let status = "unknown";
  if (burnedPct >= 90) {
    status = "burned";
  } else if (securedPct >= 80) {
    status = "locked";
  } else if (securedPct >= 30) {
    status = "partial";
  } else if (totalSupply > 0n && largestLpAccounts.length > 0) {
    status = "unlocked";
  }

  let riskDelta = 0;
  if (status === "unlocked") {
    riskDelta = 6;
    if (typeof poolLiquidityUsd === "number" && poolLiquidityUsd < 250000) {
      riskDelta = 12;
    }
  }

  const lockersUsed = Array.from(usedSet).sort();

  let summary = "";
  if (status === "burned") {
    summary = `${burnedPct.toFixed(1)}% of LP supply permanently burned`;
  } else if (status === "locked") {
    summary = `${securedPct.toFixed(1)}% LP secured`;
    if (lockersUsed.length > 0) summary += ` (${lockersUsed.join(", ")})`;
  } else if (status === "partial") {
    summary = `${securedPct.toFixed(1)}% LP burned or locked`;
    if (lockersUsed.length > 0) summary += ` (${lockersUsed.join(", ")})`;
  } else if (status === "unlocked") {
    summary = "LP tokens fully unlocked and circulating";
  } else {
    summary = "LP safety could not be determined";
  }

  return {
    status,
    burnedPct: Number(burnedPct.toFixed(2)),
    lockedPct: Number(lockedPct.toFixed(2)),
    securedPct: Number(securedPct.toFixed(2)),
    top1LpPct: Number(top1LpPct.toFixed(2)),
    lockersUsed,
    riskDelta,
    summary
  };
};

const escapeXml = (unsafe) => String(unsafe)
  .replace(/&/g, "&amp;")
  .replace(/</g, "&lt;")
  .replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;")
  .replace(/'/g, "&apos;");

export const renderRiskBadgeSvg = ({
  symbol = "TOKEN",
  score = 0,
  band = "LOW",
  version = "0.4.0"
}) => {
  const safeSymbol = escapeXml(symbol);
  const safeBand = escapeXml(band);
  const safeScore = escapeXml(String(score));

  const leftText = "SolScope";
  const rightText = `${safeSymbol} ${safeBand} ${safeScore}/100`;

  const leftWidth = 68;
  const rightWidth = Math.max(110, Math.ceil(rightText.length * 6.8) + 16);
  const totalWidth = leftWidth + rightWidth;

  let color = "#10b981";
  const numScore = Number(score) || 0;
  if (numScore > 25 && numScore <= 60) {
    color = "#f59e0b";
  } else if (numScore > 60) {
    color = "#ef4444";
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${totalWidth}" height="20" viewBox="0 0 ${totalWidth} 20"><defs><linearGradient id="l" x1="0" y1="0" x2="0" y2="20"><stop offset="0%" stop-color="#334155"/><stop offset="100%" stop-color="#1e2937"/></linearGradient></defs><rect width="${leftWidth}" height="20" fill="url(#l)"/><rect x="${leftWidth}" width="${rightWidth}" height="20" fill="${color}"/><text x="5" y="13.5" font-family="Arial,sans-serif" font-size="11" font-weight="700" fill="#f8fafc" textLength="58">${leftText}</text><text x="${leftWidth + 6}" y="13.5" font-family="Arial,sans-serif" font-size="11" font-weight="700" fill="#f8fafc" textLength="${rightWidth - 14}">${rightText}</text></svg>`;
};
