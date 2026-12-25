// Shared, defensive accessors over a SolScope report. Reports can arrive from disk or over HTTP
// (`solscope diff`, `POST /api/policy`), so nothing here assumes a field exists or has the right type.

export function num(v) {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

export function getMintAddress(report) {
  const v = report?.mint?.address ?? report?.mint?.mint ?? report?.identity?.mint;
  return typeof v === "string" && v ? v : null;
}

export function getExtensions(report) {
  return Array.isArray(report?.mint?.extensions) ? report.mint.extensions.filter((e) => e && typeof e === "object") : [];
}

export function getExtensionNames(report) {
  const names = new Set();
  for (const e of getExtensions(report)) if (typeof e.name === "string") names.add(e.name);
  const summaryNames = report?.mint?.extensionSummary?.names;
  if (Array.isArray(summaryNames)) for (const n of summaryNames) if (typeof n === "string") names.add(n);
  return [...names];
}

export function findExtension(report, name) {
  return getExtensions(report).find((e) => e.name === name) || null;
}

export function getTransferFeeBps(report) {
  return (
    num(report?.mint?.extensionSummary?.transferFeeBps) ??
    num(findExtension(report, "TransferFeeConfig")?.data?.activeBasisPoints) ??
    0
  );
}

export function getHookProgramId(report) {
  const v = report?.mint?.extensionSummary?.transferHookProgram ?? findExtension(report, "TransferHook")?.data?.programId;
  return typeof v === "string" && v ? v : null;
}

export function getHookAuthority(report) {
  const v =
    report?.mint?.extensionSummary?.transferHookAuthority ??
    findExtension(report, "TransferHook")?.data?.authority;
  return typeof v === "string" && v ? v : null;
}

export function getScaledUiAmount(report) {
  const fromSummary = report?.mint?.extensionSummary?.scaledUiAmount;
  if (fromSummary && typeof fromSummary === "object") return fromSummary;
  const data = findExtension(report, "ScaledUiAmount")?.data;
  return data && typeof data === "object" && "multiplier" in data ? data : null;
}

/**
 * Round-trip execution cost for a trade size: live Jupiter quote when available, else the analytical
 * constant-product model. Returns null when neither exists (no pool depth).
 * @returns {{ bps: number, source: "jupiter-live" | "constant-product-model" } | null}
 */
export function getRoundTripBps(report, tradeUsd) {
  const rows = report?.slippage?.rows;
  if (!Array.isArray(rows)) return null;
  const row = rows.find((r) => r?.tradeUsd === tradeUsd);
  if (!row) return null;
  const live = row.jupiterLive;
  if (live?.available && num(live.roundTripBps) !== null) {
    return { bps: live.roundTripBps, source: "jupiter-live" };
  }
  const cp = row.constantProduct;
  if (cp?.available && num(cp.roundTripModelBps) !== null) {
    return { bps: cp.roundTripModelBps, source: "constant-product-model" };
  }
  return null;
}

export function getActiveFactors(report) {
  const factors = report?.risk?.factors;
  if (!Array.isArray(factors)) return [];
  return factors.filter((f) => f && typeof f.id === "string" && num(f.points) !== null && f.points > 0);
}

/** Flat, comparison-friendly digest of a report (used by compare, batch and the Markdown reporters). */
export function summarizeReport(report) {
  const hookId = getHookProgramId(report);
  const hook = report?.transferHookProgram;
  const rt1k = getRoundTripBps(report, 1000);
  const rt10k = getRoundTripBps(report, 10000);
  return {
    mint: getMintAddress(report),
    symbol: typeof report?.identity?.symbol === "string" ? report.identity.symbol : null,
    name: typeof report?.identity?.name === "string" ? report.identity.name : null,
    tokenStandard: typeof report?.mint?.tokenStandard === "string" ? report.mint.tokenStandard : null,
    riskScore: num(report?.risk?.score),
    riskTier: typeof report?.risk?.tier === "string" ? report.risk.tier : null,
    activeFlags: getActiveFactors(report).map((f) => f.id),
    mintAuthority: report?.mint?.mintAuthority ?? null,
    freezeAuthority: report?.mint?.freezeAuthority ?? null,
    extensionNames: getExtensionNames(report),
    transferFeeBps: getTransferFeeBps(report),
    transferHook: hookId
      ? {
          programId: hookId,
          immutable: typeof hook?.immutable === "boolean" ? hook.immutable : null,
          upgradeAuthority: hook?.upgradeAuthority ?? null
        }
      : null,
    scaledUiAmount: getScaledUiAmount(report),
    isPaused: Boolean(report?.mint?.extensionSummary?.isPaused),
    priceUsd: num(report?.identity?.priceUsd),
    totalLiquidityUsd: num(report?.pools?.totalLiquidityUsd),
    topPoolLiquidityUsd: num(report?.pools?.topPoolLiquidityUsd),
    top10Pct: num(report?.holders?.top10Pct),
    effectiveTop10Pct: num(report?.holders?.effectiveTop10Pct),
    verifiedProtocolVaultPct: num(report?.holders?.verifiedProtocolVaultPct),
    verifiedProtocolVaultCount: num(report?.holders?.verifiedProtocolVaultCount),
    roundTrip1kBps: rt1k?.bps ?? null,
    roundTrip1kSource: rt1k?.source ?? null,
    roundTrip10kBps: rt10k?.bps ?? null
  };
}

// ---- Markdown-safe & LLM-safe formatting (token names/symbols are attacker-controlled on-chain metadata) ----

const ANSI_ESCAPE_RE = /\x1b(?:\[[0-9;?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)?|[PX^_][^\x1b]*\x1b\\|[@-Z\\-_])/g;
const UNTRUSTED_CTRL_BIDI_RE = /[\u0000-\u001F\u007F-\u009F\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]+/g;

/**
 * R-09: Strip ANSI escapes, C0/C1 control chars, newlines, tabs, zero-width & bidi overrides,
 * collapse whitespace to single spaces, and bound length so attacker-controlled on-chain metadata
 * can never inject Markdown headings, fake tool outputs, or terminal escape sequences.
 */
export function sanitizeUntrustedText(value, maxLen = 64) {
  if (value === null || value === undefined) return "";
  const cap = Math.max(1, Math.min(512, Number(maxLen) || 64));
  return String(value)
    .replace(ANSI_ESCAPE_RE, " ")
    .replace(UNTRUSTED_CTRL_BIDI_RE, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, cap);
}

/** Escape text so it cannot break out of a table cell or inject Markdown/HTML into a PR comment or LLM brief. */
export function mdEscape(value, maxLen = 240) {
  return sanitizeUntrustedText(value, maxLen)
    .replace(/[\\`*_{}[\]<>|#~()!]/g, (ch) => `\\${ch}`)
    .slice(0, maxLen);
}

/** Inline code span for addresses/IDs. */
export function mdCode(value) {
  const clean = String(value ?? "").replace(/[`|\r\n\t]/g, "").slice(0, 120);
  return clean ? `\`${clean}\`` : "—";
}

export function fmtUsd(n) {
  const v = num(n);
  if (v === null) return "N/A";
  const abs = Math.abs(v);
  const sign = v < 0 ? "-" : "";
  if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${sign}$${(abs / 1e3).toFixed(2)}K`;
  return `${sign}$${abs.toFixed(2)}`;
}

export function fmtBps(n) {
  const v = num(n);
  return v === null ? "N/A" : `${v.toFixed(1)} bps`;
}

export function fmtPct(n) {
  const v = num(n);
  return v === null ? "N/A" : `${v.toFixed(2)}%`;
}

export function fmtSigned(n, digits = 2, suffix = "") {
  const v = num(n);
  if (v === null) return "N/A";
  return `${v > 0 ? "+" : ""}${v.toFixed(digits)}${suffix}`;
}
