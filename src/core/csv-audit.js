// Pure isomorphic RFC-4180 CSV parser & bounded sub-quadratic Sybil Signal-Alert Auditor.
// Shared identically by Node and Browser (closes V160-EV-23 O(W^2) OOM DoS).

import { utf8Encode } from "./bytes.js";

export const CSV_AUDIT_LIMITS = Object.freeze({
  maxInputBytes: 256 * 1024,
  maxSignalRows: 500,
  maxTradeRows: 5_000,
  maxColumns: 32,
  maxUniqueWallets: 500,
  maxPairEvaluations: 250_000,
  maxTrackedPairs: 50_000,
  maxTimeBudgetMs: 1_500
});

export class CsvAuditLimitError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "CsvAuditLimitError";
    this.code = code;
    this.httpStatus = 413;
  }
}

export class CsvAuditInputError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "CsvAuditInputError";
    this.code = code;
    this.httpStatus = 400;
  }
}

const IGNORED_PUBLIC_FUNDERS = new Set([
  "11111111111111111111111111111111",            // System Program
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", // SPL Token Program
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb", // Token-2022 Program
  "5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9", // Binance Hot Wallet 2
  "2ojv9BAiHUrvsm9gxDe7fJSzbNZSJcxZvf8dqmWGHG8S", // Binance Hot Wallet 1
  "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM", // Binance Cold
  "H8sMJSCQxfKiFTCfDR3DUMLPwcRbM61LGFJ8N4dK3WjS", // Coinbase 1
  "2AQdpHJ2JpcEgPiATUXjQxA8QmafFegfQwSLWSprPicm", // Coinbase 2
  "GJRs4FwHtemZ5ZE9x3FNvJ8TMwitKTh21yxdRPqn7npE", // Coinbase Hot
  "FWznbcNXWQuHTawe9RxvQ2LdCENssh12dsznf4RiouN5", // Kraken
  "AC5RDfQFmDS1deWZos921JfqscXdByf8BKHs5ACWjtW2", // Bybit
  "5VCwKtCXgCJ6kit5FybXjvriW3xELsFDhYrPSqtJNmcD", // OKX
  "ASTyfSima4LLAdDgoFGkgqoKowG1LZFDr9fAQrg7iaJZ", // MEXC
  "BmFdpraQhkiDQE6SnfG5omcA1VwzqfXrwtNYBwWTymy6", // KuCoin
  "u6PJ8DtQuPFnfmwHbGFULQ4u4EgjDiyYKjVEsynXq2w",  // Gate.io
  "AobVSwdW9BbpMdJvTqeCN4hPAmh4rHm7vwLnQ5ATSyrS", // Crypto.com
  "G2YxRa6wt1qePMwfJzdXZG62ej4qaTC7YURzuh2Lwd3t"  // ChangeNow Hot Wallet
]);

export function parseCsvWithHeaders(csvText, opts = {}) {
  if (typeof csvText !== "string") {
    throw new CsvAuditInputError("INVALID_CSV_TYPE", "CSV input must be a string");
  }
  const o = opts && typeof opts === "object" && !Array.isArray(opts) ? opts : {};
  const maxRows = o.maxRows === undefined ? 5_000 : o.maxRows;
  const maxColumns = o.maxColumns === undefined ? CSV_AUDIT_LIMITS.maxColumns : o.maxColumns;
  const maxInputBytes = o.maxInputBytes === undefined ? 2 * 1024 * 1024 : o.maxInputBytes;
  const maxFieldLength = o.maxFieldLength === undefined ? 16_384 : o.maxFieldLength;
  const maxPhysicalLines = Math.max(maxRows * 4 + 256, 20_000);
  const deadlineMs = typeof o.deadlineMs === "number" && Number.isFinite(o.deadlineMs) ? o.deadlineMs : null;
  if (csvText.length > maxInputBytes) {
    throw new CsvAuditLimitError("CSV_MAX_BYTES_EXCEEDED", `CSV input (${csvText.length} chars) exceeds ${maxInputBytes}B limit`);
  }
  if (typeof maxRows !== "number" || !Number.isInteger(maxRows) || maxRows < 0 || maxRows > 100_000) {
    throw new CsvAuditInputError("INVALID_MAX_ROWS", "maxRows must be a finite integer in [0, 100000]");
  }
  if (typeof maxColumns !== "number" || !Number.isInteger(maxColumns) || maxColumns < 1 || maxColumns > 1000) {
    throw new CsvAuditInputError("INVALID_MAX_COLUMNS", "maxColumns must be a finite integer in [1, 1000]");
  }
  const rows = [];
  let cur = [];
  let field = "";
  let fieldHasNonWs = false;
  let inQuotes = false;
  let afterClosingQuote = false;
  let wasQuoted = false;
  let physicalLines = 1;
  const s = csvText.startsWith("\ufeff") ? csvText.slice(1) : csvText;
  for (let i = 0; i < s.length; i++) {
    if ((i & 4095) === 0 && deadlineMs !== null && Date.now() > deadlineMs) {
      throw new CsvAuditLimitError("CSV_TIME_BUDGET_EXCEEDED", `CSV parsing exceeded ${CSV_AUDIT_LIMITS.maxTimeBudgetMs}ms budget`);
    }
    const ch = s[i];
    if (inQuotes) {
      if (ch === "\"") {
        if (s[i + 1] === "\"") { field += "\""; i++; }
        else { inQuotes = false; afterClosingQuote = true; }
      } else {
        field += ch;
        if (field.length > maxFieldLength) {
          throw new CsvAuditLimitError("CSV_MAX_FIELD_EXCEEDED", `CSV field exceeds max ${maxFieldLength} characters`);
        }
      }
    } else if (afterClosingQuote) {
      if (ch === ",") {
        cur.push(field.trim());
        field = "";
        fieldHasNonWs = false;
        afterClosingQuote = false;
        wasQuoted = false;
        if (cur.length > maxColumns) {
          throw new CsvAuditLimitError("CSV_MAX_COLUMNS_EXCEEDED", `CSV row exceeds max ${maxColumns} columns`);
        }
      } else if (ch === "\n" || ch === "\r") {
        if (ch === "\r" && s[i + 1] === "\n") i++;
        if (++physicalLines > maxPhysicalLines) {
          throw new CsvAuditLimitError("CSV_MAX_ROWS_EXCEEDED", `CSV exceeds max ${maxPhysicalLines} physical lines`);
        }
        cur.push(field.trim());
        field = "";
        fieldHasNonWs = false;
        afterClosingQuote = false;
        wasQuoted = false;
        if (cur.length > maxColumns) {
          throw new CsvAuditLimitError("CSV_MAX_COLUMNS_EXCEEDED", `CSV row exceeds max ${maxColumns} columns`);
        }
        if (cur.some((c) => c.length > 0)) {
          rows.push(cur);
          if (rows.length > maxRows + 1) {
            throw new CsvAuditLimitError("CSV_MAX_ROWS_EXCEEDED", `CSV exceeds max ${maxRows} data rows`);
          }
        }
        cur = [];
      } else if (ch === " " || ch === "\t") {
        // trailing horizontal whitespace after closing quote is allowed before delimiter
      } else {
        throw new CsvAuditInputError("CSV_MALFORMED_QUOTE", "Unexpected character after closing quote in CSV field");
      }
    } else if (ch === "\"" && !wasQuoted && !fieldHasNonWs) {
      field = "";
      fieldHasNonWs = false;
      inQuotes = true;
      wasQuoted = true;
    } else if (ch === "\"") {
      throw new CsvAuditInputError("CSV_MALFORMED_QUOTE", "Unexpected double quote inside unquoted CSV field");
    } else if (ch === ",") {
      cur.push(field.trim());
      field = "";
      fieldHasNonWs = false;
      wasQuoted = false;
      if (cur.length > maxColumns) {
        throw new CsvAuditLimitError("CSV_MAX_COLUMNS_EXCEEDED", `CSV row exceeds max ${maxColumns} columns`);
      }
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && s[i + 1] === "\n") i++;
      if (++physicalLines > maxPhysicalLines) {
        throw new CsvAuditLimitError("CSV_MAX_ROWS_EXCEEDED", `CSV exceeds max ${maxPhysicalLines} physical lines`);
      }
      cur.push(field.trim());
      field = "";
      fieldHasNonWs = false;
      wasQuoted = false;
      if (cur.length > maxColumns) {
        throw new CsvAuditLimitError("CSV_MAX_COLUMNS_EXCEEDED", `CSV row exceeds max ${maxColumns} columns`);
      }
      if (cur.some((c) => c.length > 0)) {
        rows.push(cur);
        if (rows.length > maxRows + 1) {
          throw new CsvAuditLimitError("CSV_MAX_ROWS_EXCEEDED", `CSV exceeds max ${maxRows} data rows`);
        }
      }
      cur = [];
    } else {
      if (!fieldHasNonWs && ch !== " " && ch !== "\t" && ch !== "\v" && ch !== "\f") {
        fieldHasNonWs = true;
      }
      field += ch;
      if (field.length > maxFieldLength) {
        throw new CsvAuditLimitError("CSV_MAX_FIELD_EXCEEDED", `CSV field exceeds max ${maxFieldLength} characters`);
      }
    }
  }
  if (inQuotes) {
    throw new CsvAuditInputError("CSV_UNCLOSED_QUOTE", "Unclosed quoted field in CSV input");
  }
  if (field.length > 0 || cur.length > 0 || wasQuoted) {
    cur.push(field.trim());
    if (cur.length > maxColumns) {
      throw new CsvAuditLimitError("CSV_MAX_COLUMNS_EXCEEDED", `CSV row exceeds max ${maxColumns} columns`);
    }
    if (cur.some((c) => c.length > 0)) {
      rows.push(cur);
      if (rows.length > maxRows + 1) {
        throw new CsvAuditLimitError("CSV_MAX_ROWS_EXCEEDED", `CSV exceeds max ${maxRows} data rows`);
      }
    }
  }
  if (rows.length === 0) return { headers: [], records: [] };
  const header = rows[0].map((h) => h.trim().toLowerCase().replace(/^\ufeff/, ""));
  if (header.length > maxColumns) {
    throw new CsvAuditLimitError("CSV_MAX_COLUMNS_EXCEEDED", `CSV header exceeds max ${maxColumns} columns`);
  }
  if (rows.length < 2) return { headers: header, records: [] };
  const records = [];
  for (let r = 1; r < rows.length; r++) {
    const rec = Object.create(null);
    const cols = rows[r];
    for (let c = 0; c < header.length; c++) {
      const k = header[c];
      if (!k || k === "__proto__" || k === "constructor" || k === "prototype") continue;
      rec[k] = cols[c] ?? "";
    }
    records.push(rec);
  }
  return { headers: header, records };
}

export function parseCsvRecords(csvText, opts = {}) {
  return parseCsvWithHeaders(csvText, opts).records;
}

const STRICT_DATE_STR_RE = /^(?:\d{4}-\d{2}-\d{2}(?:[T\s]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?|(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun),?\s+\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{4}\s+\d{2}:\d{2}(?::\d{2})?(?:\s*(?:GMT|UTC|[+-]\d{4}))?|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{1,2},?\s+\d{4}(?:\s+\d{2}:\d{2}(?::\d{2})?(?:\s*(?:GMT|UTC|Z|[+-]\d{2}:?\d{2}))?)?)$/i;

export function parseTimestampSec(val) {
  if (val == null || val === "" || typeof val === "boolean") return null;
  if (typeof val !== "string" && typeof val !== "number") return null;
  const s = String(val).trim();
  if (!s) return null;
  if (/^[+-]?\d+(?:\.\d+)?$/.test(s)) {
    const n = Number(s);
    if (!Number.isFinite(n)) return null;
    const sec = n >= 100_000_000_000 ? Math.floor(n / 1000) : Math.floor(n);
    if (sec < 946_684_800 || sec > 4_102_444_800) return null;
    return sec;
  }
  if (!STRICT_DATE_STR_RE.test(s)) return null;
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})(?:([T\s])(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/i.exec(s);
  let parseStr = s;
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const mo = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    const checkDt = new Date(Date.UTC(y, mo - 1, d));
    if (checkDt.getUTCFullYear() !== y || checkDt.getUTCMonth() !== mo - 1 || checkDt.getUTCDate() !== d) {
      return null;
    }
    if (isoMatch[5] !== undefined) {
      const hh = Number(isoMatch[5]);
      const mm = Number(isoMatch[6]);
      const ss = isoMatch[7] !== undefined ? Number(isoMatch[7]) : 0;
      if (hh > 23 || mm > 59 || ss > 59) return null;
      parseStr = isoMatch[8] ? s.replace(" ", "T") : `${s.replace(" ", "T")}Z`;
    } else {
      parseStr = `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}T00:00:00Z`;
    }
  } else if (!/(?:GMT|UTC|Z|[+-]\d{2}:?\d{2})$/i.test(s)) {
    parseStr = `${s} UTC`;
  }
  const ms = Date.parse(parseStr);
  if (!Number.isFinite(ms)) return null;
  const sec = Math.floor(ms / 1000);
  if (sec < 946_684_800 || sec > 4_102_444_800) return null;
  return sec;
}

function median(arr) {
  const fin = arr.filter((x) => typeof x === "number" && Number.isFinite(x));
  if (!fin.length) return null;
  const s = [...fin].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  const out = s.length % 2 ? s[m] : s[m - 1] / 2 + s[m] / 2;
  return Number.isFinite(out) ? out : null;
}

function mean(arr) {
  const fin = arr.filter((x) => typeof x === "number" && Number.isFinite(x));
  if (!fin.length) return null;
  const n = fin.length;
  const out = fin.reduce((a, b) => a + b / n, 0);
  return Number.isFinite(out) ? out : null;
}

/**
 * Compute union size of two sorted unique tokenId arrays filtered by firstTs < cutoff using two pointers (0 allocations).
 */
function unionSizeBefore(tA, tsA, tB, tsB, cutoff) {
  let i = 0, j = 0, count = 0;
  const lenA = tA.length, lenB = tB.length;
  while (i < lenA || j < lenB) {
    while (i < lenA && cutoff !== null && tsA[i] >= cutoff) i++;
    while (j < lenB && cutoff !== null && tsB[j] >= cutoff) j++;
    if (i >= lenA && j >= lenB) break;
    if (i >= lenA) { count++; j++; }
    else if (j >= lenB) { count++; i++; }
    else if (tA[i] === tB[j]) { count++; i++; j++; }
    else if (tA[i] < tB[j]) { count++; i++; }
    else { count++; j++; }
  }
  return count;
}


export function followerNetReturnPct(grossPct, opts = {}) {
  const o = opts && typeof opts === "object" && !Array.isArray(opts) ? opts : {};
  const feePerSidePct = o.feePerSidePct === undefined ? 1 : o.feePerSidePct;
  const entryDragPct = o.entryDragPct === undefined ? 0 : o.entryDragPct;
  if (grossPct === null || grossPct === undefined || typeof grossPct === "boolean" || (typeof grossPct !== "number" && (typeof grossPct !== "string" || grossPct.trim() === ""))) {
    return null;
  }
  const g = Number(grossPct);
  if (!Number.isFinite(g) || Math.abs(g) > 1e9) return null;
  let rawF = 1;
  if (feePerSidePct !== null && feePerSidePct !== undefined) {
    if (typeof feePerSidePct === "boolean" || (typeof feePerSidePct !== "number" && (typeof feePerSidePct !== "string" || feePerSidePct.trim() === ""))) return null;
    rawF = Number(feePerSidePct);
    if (Number.isNaN(rawF) || rawF === -Infinity || rawF < 0) return null;
  }
  const clampedF = Math.min(100, Math.max(0, rawF));
  let rawD = 0;
  if (entryDragPct !== null && entryDragPct !== undefined) {
    if (typeof entryDragPct === "boolean" || (typeof entryDragPct !== "number" && (typeof entryDragPct !== "string" || entryDragPct.trim() === ""))) return null;
    rawD = Number(entryDragPct);
    if (!Number.isFinite(rawD) || Math.abs(rawD) > 1e9) return null;
  }
  const f = clampedF / 100;
  const d = Math.max(0, rawD) / 100;
  const net = ((1 + g / 100) / (1 + d)) * (1 - f) * (1 - f) - 1;
  const rounded = Math.round(net * 10000) / 100;
  return Number.isFinite(rounded) ? rounded : null;
}

export function auditAlertSignalsCsv(opts = {}) {
  if (!opts || typeof opts !== "object" || Array.isArray(opts)) {
    throw new CsvAuditInputError("INVALID_INPUT", "auditAlertSignalsCsv requires an options object");
  }
  const {
    signalsCsv,
    tradesCsv = "",
    coBuyWindowSec = 180,
    minSharedTokens = 2,
    minJaccard = 0.25,
    preSignalGating = true,
    feePerSidePct = 2,
    entryDragWindowSec = 60,
    roundTripCostPct = null,
    funderCheckFn = null
  } = opts;
  let effFeePerSide = 2;
  if (feePerSidePct !== null && feePerSidePct !== undefined) {
    if (typeof feePerSidePct !== "number" || !Number.isFinite(feePerSidePct) || feePerSidePct < 0 || feePerSidePct > 100) {
      throw new CsvAuditInputError("INVALID_FEE_PER_SIDE", "feePerSidePct must be a finite number in [0, 100]");
    }
    effFeePerSide = feePerSidePct;
  }
  const effEntryDragWindowSec = entryDragWindowSec === undefined ? 60 : entryDragWindowSec;
  if (typeof effEntryDragWindowSec !== "number" || !Number.isFinite(effEntryDragWindowSec) || effEntryDragWindowSec < 0) {
    throw new CsvAuditInputError("INVALID_ENTRY_DRAG_WINDOW", "entryDragWindowSec must be a finite number >= 0");
  }
  let effRoundTripPct;
  if (roundTripCostPct !== null && roundTripCostPct !== undefined) {
    if (typeof roundTripCostPct !== "number" || !Number.isFinite(roundTripCostPct) || roundTripCostPct < 0 || roundTripCostPct > 100) {
      throw new CsvAuditInputError("INVALID_ROUND_TRIP_COST", "roundTripCostPct must be a finite number in [0, 100]");
    }
    const derivedFromFee = (1 - (1 - effFeePerSide / 100) * (1 - effFeePerSide / 100)) * 100;
    if (Object.hasOwn(opts, "feePerSidePct") && opts.feePerSidePct !== null && opts.feePerSidePct !== undefined && Math.abs(derivedFromFee - roundTripCostPct) > 0.1) {
      throw new CsvAuditInputError("CONFLICTING_FEE_PARAMS", "Cannot pass contradictory feePerSidePct and roundTripCostPct simultaneously");
    }
    effRoundTripPct = roundTripCostPct;
    effFeePerSide = (1 - Math.sqrt(Math.max(0, 1 - effRoundTripPct / 100))) * 100;
  } else {
    effRoundTripPct = Math.round((1 - (1 - effFeePerSide / 100) * (1 - effFeePerSide / 100)) * 10000) / 100;
  }
  const t0 = Date.now();
  if (typeof coBuyWindowSec !== "number" || !Number.isFinite(coBuyWindowSec) || coBuyWindowSec < 0) {
    throw new CsvAuditInputError("INVALID_COBUY_WINDOW", "coBuyWindowSec must be a finite number >= 0");
  }
  if (typeof minSharedTokens !== "number" || !Number.isInteger(minSharedTokens) || minSharedTokens < 1) {
    throw new CsvAuditInputError("INVALID_MIN_SHARED_TOKENS", "minSharedTokens must be an integer >= 1");
  }
  if (typeof minJaccard !== "number" || !Number.isFinite(minJaccard) || minJaccard < 0 || minJaccard > 1) {
    throw new CsvAuditInputError("INVALID_MIN_JACCARD", "minJaccard must be a finite number in [0, 1]");
  }
  if (typeof signalsCsv !== "string" || !signalsCsv.trim()) {
    throw new CsvAuditInputError("SIGNALS_CSV_REQUIRED", "signalsCsv must be a non-empty string");
  }
  if (tradesCsv !== undefined && tradesCsv !== null && typeof tradesCsv !== "string") {
    throw new CsvAuditInputError("INVALID_TRADES_CSV_TYPE", "tradesCsv must be a string");
  }
  const tradesStr = tradesCsv || "";
  if (signalsCsv.length + tradesStr.length > CSV_AUDIT_LIMITS.maxInputBytes) {
    throw new CsvAuditLimitError(
      "CSV_MAX_BYTES_EXCEEDED",
      `CSV payload (${signalsCsv.length + tradesStr.length} chars) exceeds ${CSV_AUDIT_LIMITS.maxInputBytes}B limit`
    );
  }
  const totalBytes = utf8Encode(signalsCsv).length + utf8Encode(tradesStr).length;
  if (totalBytes > CSV_AUDIT_LIMITS.maxInputBytes) {
    throw new CsvAuditLimitError(
      "CSV_MAX_BYTES_EXCEEDED",
      `CSV payload (${totalBytes}B) exceeds ${CSV_AUDIT_LIMITS.maxInputBytes}B limit`
    );
  }

  const deadlineMs = t0 + CSV_AUDIT_LIMITS.maxTimeBudgetMs;
  const signals = parseCsvRecords(signalsCsv, { maxRows: CSV_AUDIT_LIMITS.maxSignalRows, deadlineMs });
  const trades = tradesStr.trim() ? parseCsvRecords(tradesStr, { maxRows: CSV_AUDIT_LIMITS.maxTradeRows, deadlineMs }) : [];

  const isPublicFunder = (addr) => {
    if (!addr) return true;
    if (IGNORED_PUBLIC_FUNDERS.has(addr)) return true;
    if (typeof funderCheckFn === "function") {
      try {
        const res = funderCheckFn(addr);
        return typeof res === "boolean" ? res : Boolean(res && res.excluded);
      } catch {
        return false;
      }
    }
    return false;
  };

  // Assign compact integer IDs to ALL unique wallets (trades + signals) enforcing unified 500-wallet cap
  const walletSet = new Set();
  const addWalletBounded = (w) => {
    walletSet.add(w);
    if (walletSet.size > CSV_AUDIT_LIMITS.maxUniqueWallets) {
      throw new CsvAuditLimitError("CSV_MAX_WALLETS_EXCEEDED", `CSV exceeds max ${CSV_AUDIT_LIMITS.maxUniqueWallets} unique wallets`);
    }
  };
  const firstNonEmpty = (...vals) => {
    for (const v of vals) {
      if (v !== undefined && v !== null && String(v).trim() !== "") return v;
    }
    return undefined;
  };
  const parsedTrades = [];
  const untimedFunderByWallet = new Map();
  const excludedPublicFunders = new Set();
  let invalidTimestampRows = 0;
  const MAX_ID_LEN = 128;
  const cleanIdent = (v, label) => {
    const s = String(v ?? "").trim();
    if (!s) return "";
    if (s.length > MAX_ID_LEN) {
      throw new CsvAuditLimitError("CSV_IDENTIFIER_TOO_LONG", `${label} exceeds max ${MAX_ID_LEN} characters`);
    }
    return s.replace(/[\x00-\x1f\x7f-\x9f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "").trim();
  };
  for (const r of trades) {
    const wallet = cleanIdent(r.wallet || r.trader || r.address || "", "wallet");
    const token = cleanIdent(r.token || r.mint || r.symbol || "", "token");
    const rawTs = firstNonEmpty(r.timestamp, r.ts, r.time, r.block_time);
    const ts = parseTimestampSec(rawTs);
    const funder = cleanIdent(r.funder || r.funded_by || "", "funder") || null;
    if (!wallet || !token) continue;
    if (ts === null) {
      const hasCorruptTs = rawTs !== undefined && rawTs !== null && String(rawTs).trim() !== "";
      if (hasCorruptTs) {
        invalidTimestampRows++;
        continue;
      }
      if (funder) {
        if (isPublicFunder(funder)) {
          excludedPublicFunders.add(funder);
        } else {
          addWalletBounded(wallet);
          if (!untimedFunderByWallet.has(wallet)) untimedFunderByWallet.set(wallet, funder);
        }
      }
      continue;
    }
    addWalletBounded(wallet);
    parsedTrades.push({ wallet, token, ts, funder });
  }

  const parsedSignals = [];
  for (let i = 0; i < signals.length; i++) {
    const r = signals[i];
    const token = cleanIdent(r.token || r.mint || r.symbol || "", "token") || `ROW_${i + 1}`;
    const rawAlertTs = firstNonEmpty(r.alert_ts, r.timestamp, r.ts, r.time);
    const ts = parseTimestampSec(rawAlertTs);
    const hasInvalidTs = rawAlertTs !== undefined && rawAlertTs !== null && String(rawAlertTs).trim() !== "" && ts === null;
    const rawWallets = String(r.wallets || r.traders || r.trigger_wallets || "")
      .split(/[;|\s]+/)
      .map((w) => cleanIdent(w, "wallet"))
      .filter(Boolean);
    const uniqWallets = [...new Set(rawWallets)];
    for (const w of uniqWallets) {
      walletSet.add(w);
      if (walletSet.size > CSV_AUDIT_LIMITS.maxUniqueWallets) {
        throw new CsvAuditLimitError("CSV_MAX_WALLETS_EXCEEDED", `CSV exceeds max ${CSV_AUDIT_LIMITS.maxUniqueWallets} unique wallets`);
      }
    }
    const parseBoundedPct = (raw) => {
      if (raw === "" || raw === null || raw === undefined) return null;
      const n = Number(raw);
      return Number.isFinite(n) && Math.abs(n) <= 1e9 ? n : null;
    };
    const ret24hRaw = firstNonEmpty(r.ret_24h_pct, r.return_24h_pct, r.ret24h, r.return_24h, r.follower_24h_pct) ?? "";
    const ret24h = parseBoundedPct(ret24hRaw);
    const ret1hRaw = firstNonEmpty(r.ret_1h_pct, r.return_1h_pct, r.ret1h) ?? "";
    const ret1h = parseBoundedPct(ret1hRaw);
    const dragRaw = firstNonEmpty(r.entry_drag_60s_pct, r.entry_drag_pct) ?? "";
    const dragVal = parseBoundedPct(dragRaw);
    const entryDragPct = dragVal !== null ? Math.max(0, dragVal) : 0;
    const rawMinW = Number(r.min_wallets || r.threshold || 0);
    const minWallets = Number.isInteger(rawMinW) && rawMinW > 0 && rawMinW <= CSV_AUDIT_LIMITS.maxUniqueWallets ? rawMinW : 0;
    parsedSignals.push({
      index: i + 1,
      id: cleanIdent(r.alert_id || r.id || "", "alert_id") || `alert_${i + 1}`,
      token,
      ts,
      hasInvalidTs,
      wallets: uniqWallets,
      minWallets,
      ret1h,
      ret24h,
      entryDragPct
    });
  }

  const sortedWallets = [...walletSet].sort();
  const W = sortedWallets.length;
  const walletToId = new Map();
  for (let i = 0; i < W; i++) walletToId.set(sortedWallets[i], i);

  // Map tokens -> compact IDs & build per-wallet first-seen token timestamps + funder map
  const tokenToId = new Map();
  const walletTokenFirst = Array.from({ length: W }, () => new Map());
  const eventsByToken = [];
  const funderByWallet = new Array(W).fill(null);
  const funderEarliestTsByWallet = new Float64Array(W).fill(Infinity);
  const untimedFunderIdByWallet = new Array(W).fill(null);

  for (const tr of parsedTrades) {
    const wId = walletToId.get(tr.wallet);
    let tId = tokenToId.get(tr.token);
    if (tId === undefined) {
      tId = tokenToId.size;
      tokenToId.set(tr.token, tId);
      eventsByToken.push([]);
    }
    eventsByToken[tId].push({ wId, ts: tr.ts });
    const prevFirst = walletTokenFirst[wId].get(tId);
    if (prevFirst === undefined || tr.ts < prevFirst) {
      walletTokenFirst[wId].set(tId, tr.ts);
    }
    if (tr.funder) {
      if (isPublicFunder(tr.funder)) {
        excludedPublicFunders.add(tr.funder);
      } else if (tr.ts < funderEarliestTsByWallet[wId] || !funderByWallet[wId]) {
        funderByWallet[wId] = tr.funder;
        funderEarliestTsByWallet[wId] = tr.ts;
      }
    }
  }
  for (const [wAddr, fAddr] of untimedFunderByWallet.entries()) {
    const wId = walletToId.get(wAddr);
    if (wId !== undefined) {
      untimedFunderIdByWallet[wId] = fAddr;
      if (!funderByWallet[wId]) funderByWallet[wId] = fAddr;
    }
  }

  // Build sorted parallel (tokenId, firstTs) arrays per wallet for zero-alloc two-pointer Jaccard
  const walletTokIds = new Array(W);
  const walletTokTs = new Array(W);
  const eligible = new Uint8Array(W);
  for (let w = 0; w < W; w++) {
    const entries = [...walletTokenFirst[w].entries()].sort((a, b) => a[0] - b[0]);
    const ids = new Int32Array(entries.length);
    const tss = new Float64Array(entries.length);
    for (let k = 0; k < entries.length; k++) {
      ids[k] = entries[k][0];
      tss[k] = entries[k][1];
    }
    walletTokIds[w] = ids;
    walletTokTs[w] = tss;
    if (entries.length >= minSharedTokens) eligible[w] = 1;
  }

  // Filter & sort events per token strictly over eligible wallets (single-token flood -> 0 eligible wallets -> O(1)!)
  const eligibleTokens = [];
  const allTradeTimestamps = parsedTrades.map((tr) => tr.ts).sort((a, b) => a - b);
  for (let tId = 0; tId < eventsByToken.length; tId++) {
    const rawEv = eventsByToken[tId];
    const filt = [];
    for (let k = 0; k < rawEv.length; k++) {
      if (eligible[rawEv[k].wId]) filt.push(rawEv[k]);
    }
    if (filt.length < 2) continue;
    filt.sort((a, b) => (a.ts - b.ts) || (a.wId - b.wId));
    // Deduplicate identical (wId, ts)
    const dedup = [filt[0]];
    for (let k = 1; k < filt.length; k++) {
      if (filt[k].wId !== filt[k - 1].wId || filt[k].ts !== filt[k - 1].ts) {
        dedup.push(filt[k]);
      }
    }
    if (dedup.length >= 2) {
      eligibleTokens.push({ tId, events: dedup });
    }
  }

  if (W > CSV_AUDIT_LIMITS.maxUniqueWallets) {
    throw new CsvAuditLimitError("CSV_MAX_WALLETS_EXCEEDED", `CSV exceeds max ${CSV_AUDIT_LIMITS.maxUniqueWallets} unique wallets`);
  }
  // Pass 1: Flat TypedArray pair counting (W <= 500 -> W*W <= 250,000 entries, <= 1.5 MiB total, ZERO inner Maps!)
  const pairCounts = W > 0 ? new Uint16Array(W * W) : new Uint16Array(0);
  const lastTokenSeen = W > 0 ? new Int32Array(W * W).fill(-1) : new Int32Array(0);
  let pairEvaluations = 0;

  for (let idx = 0; idx < eligibleTokens.length; idx++) {
    if (Date.now() - t0 > CSV_AUDIT_LIMITS.maxTimeBudgetMs) {
      throw new CsvAuditLimitError("CSV_TIME_BUDGET_EXCEEDED", `CSV audit exceeded ${CSV_AUDIT_LIMITS.maxTimeBudgetMs}ms budget`);
    }
    const { tId, events } = eligibleTokens[idx];
    const activeCount = new Map();
    let left = 0;
    for (let right = 0; right < events.length; right++) {
      const ev = events[right];
      while (left < right && ev.ts - events[left].ts > coBuyWindowSec) {
        const lw = events[left].wId;
        const c = activeCount.get(lw) - 1;
        if (c <= 0) activeCount.delete(lw);
        else activeCount.set(lw, c);
        left++;
      }
      for (const u of activeCount.keys()) {
        if (u === ev.wId) continue;
        pairEvaluations++;
        if (pairEvaluations > CSV_AUDIT_LIMITS.maxPairEvaluations) {
          throw new CsvAuditLimitError("CSV_PAIR_EVAL_BUDGET_EXCEEDED", `CSV co-buy pair evaluations exceeded ${CSV_AUDIT_LIMITS.maxPairEvaluations}`);
        }
        const a = u < ev.wId ? u : ev.wId;
        const b = u < ev.wId ? ev.wId : u;
        const pk = a * W + b;
        if (lastTokenSeen[pk] !== tId) {
          lastTokenSeen[pk] = tId;
          pairCounts[pk]++;
        }
      }
      activeCount.set(ev.wId, (activeCount.get(ev.wId) || 0) + 1);
    }
  }

  // Identify surviving pairs with >= minSharedTokens co-buys
  const survivingA = [];
  const survivingB = [];
  lastTokenSeen.fill(-1); // Reuse as pk -> dense surviving index
  for (let a = 0; a < W; a++) {
    const rowOff = a * W;
    for (let b = a + 1; b < W; b++) {
      const pk = rowOff + b;
      if (pairCounts[pk] >= minSharedTokens) {
        const denseIdx = survivingA.length;
        if (denseIdx >= CSV_AUDIT_LIMITS.maxTrackedPairs) {
          throw new CsvAuditLimitError("CSV_MAX_PAIRS_EXCEEDED", `CSV surviving co-buy pairs exceeded ${CSV_AUDIT_LIMITS.maxTrackedPairs}`);
        }
        lastTokenSeen[pk] = denseIdx;
        survivingA.push(a);
        survivingB.push(b);
      }
    }
  }

  // Pass 2: Record earliest established timestamp per (survivingPair, token) into flat arrays
  const Q = survivingA.length;
  const pairEstTs = Array.from({ length: Q }, () => []);
  const pairLastTok = new Int32Array(Q).fill(-1);

  if (Q > 0) {
    for (let idx = 0; idx < eligibleTokens.length; idx++) {
      if (Date.now() - t0 > CSV_AUDIT_LIMITS.maxTimeBudgetMs) {
        throw new CsvAuditLimitError("CSV_TIME_BUDGET_EXCEEDED", `CSV audit exceeded ${CSV_AUDIT_LIMITS.maxTimeBudgetMs}ms budget`);
      }
      const { tId, events } = eligibleTokens[idx];
      const activeCount = new Map();
      let left = 0;
      for (let right = 0; right < events.length; right++) {
        const ev = events[right];
        while (left < right && ev.ts - events[left].ts > coBuyWindowSec) {
          const lw = events[left].wId;
          const c = activeCount.get(lw) - 1;
          if (c <= 0) activeCount.delete(lw);
          else activeCount.set(lw, c);
          left++;
        }
        for (const u of activeCount.keys()) {
          if (u === ev.wId) continue;
          const a = u < ev.wId ? u : ev.wId;
          const b = u < ev.wId ? ev.wId : u;
          const denseIdx = lastTokenSeen[a * W + b];
          if (denseIdx >= 0 && pairLastTok[denseIdx] !== tId) {
            pairLastTok[denseIdx] = tId;
            pairEstTs[denseIdx].push(ev.ts);
          }
        }
        activeCount.set(ev.wId, (activeCount.get(ev.wId) || 0) + 1);
      }
    }
    for (let p = 0; p < Q; p++) pairEstTs[p].sort((x, y) => x - y);
  }

  // Base Union-Find for shared non-public funders
  const baseParent = new Int32Array(W);
  for (let i = 0; i < W; i++) baseParent[i] = i;
  const ufFind = (parent, x) => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };
  const ufUnion = (parent, a, b) => {
    const ra = ufFind(parent, a);
    const rb = ufFind(parent, b);
    if (ra !== rb) parent[rb] = ra;
  };

  const walletsByFunder = new Map();
  for (let w = 0; w < W; w++) {
    const f = funderByWallet[w];
    if (!f) continue;
    if (!walletsByFunder.has(f)) walletsByFunder.set(f, []);
    walletsByFunder.get(f).push(w);
  }
  for (const list of walletsByFunder.values()) {
    for (let i = 1; i < list.length; i++) ufUnion(baseParent, list[0], list[i]);
  }

  // Binary search trade epoch index for cutoff caching
  const tradeEpochIndex = (cutoff) => {
    if (cutoff === null) return allTradeTimestamps.length;
    let lo = 0, hi = allTradeTimestamps.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (allTradeTimestamps[mid] < cutoff) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };

  const evalSurvivingPairAtCutoff = (p, cutoff) => {
    const est = pairEstTs[p];
    if (est.length < minSharedTokens) return null;
    if (cutoff !== null && est[minSharedTokens - 1] >= cutoff) return null;
    let shared = 0;
    if (cutoff === null) {
      shared = est.length;
    } else {
      for (let k = 0; k < est.length && est[k] < cutoff; k++) shared++;
    }
    if (shared < minSharedTokens) return null;
    const a = survivingA[p];
    const b = survivingB[p];
    const unionSize = unionSizeBefore(walletTokIds[a], walletTokTs[a], walletTokIds[b], walletTokTs[b], cutoff);
    const jaccard = unionSize > 0 ? shared / unionSize : 0;
    if (jaccard < minJaccard) return null;
    return { a, b, shared, jaccard: Math.round(jaccard * 1000) / 1000 };
  };

  const hasPreSignalFunder = (wId, cutoff) => {
    if (cutoff === null) return Boolean(funderByWallet[wId]);
    if (untimedFunderIdByWallet[wId]) return true;
    return Boolean(funderByWallet[wId] && funderEarliestTsByWallet[wId] < cutoff);
  };
  const MAX_EPOCH_CACHE = 64;
  const epochUfCache = new Map();
  const getEpochParent = (cutoff) => {
    const epochKey = cutoff === null ? "final" : (cutoff < 0 ? "invalid" : tradeEpochIndex(cutoff));
    if (epochUfCache.has(epochKey)) return epochUfCache.get(epochKey);
    const parent = cutoff === null ? baseParent.slice() : Int32Array.from({ length: W }, (_, idx) => idx);
    if (cutoff !== null) {
      const byF = new Map();
      for (let w = 0; w < W; w++) {
        const f = funderEarliestTsByWallet[w] < cutoff ? funderByWallet[w] : untimedFunderIdByWallet[w];
        if (!f) continue;
        if (!byF.has(f)) byF.set(f, w);
        else ufUnion(parent, byF.get(f), w);
      }
    }
    for (let p = 0; p < Q; p++) {
      if ((p & 1023) === 0 && Date.now() - t0 > CSV_AUDIT_LIMITS.maxTimeBudgetMs) {
        throw new CsvAuditLimitError("CSV_TIME_BUDGET_EXCEEDED", `CSV audit exceeded ${CSV_AUDIT_LIMITS.maxTimeBudgetMs}ms budget`);
      }
      const hit = evalSurvivingPairAtCutoff(p, cutoff);
      if (hit) ufUnion(parent, hit.a, hit.b);
    }
    if (epochUfCache.size >= MAX_EPOCH_CACHE) {
      const oldestKey = epochUfCache.keys().next().value;
      epochUfCache.delete(oldestKey);
    }
    epochUfCache.set(epochKey, parent);
    return parent;
  };

  const auditedAlerts = [];
  const sybilGross24 = [], sybilNet24 = [];
  const organicGross24 = [], organicNet24 = [];
  let alertsGated = 0;
  let tradesExcludedAsLeakage = 0;
  let dragApplied = false;
  const unresolvedUnion = new Map();

  for (const sig of parsedSignals) {
    if (Date.now() - t0 > CSV_AUDIT_LIMITS.maxTimeBudgetMs) {
      throw new CsvAuditLimitError("CSV_TIME_BUDGET_EXCEEDED", `CSV audit exceeded ${CSV_AUDIT_LIMITS.maxTimeBudgetMs}ms budget`);
    }
    const cutoff = preSignalGating ? (sig.ts !== null ? sig.ts : (sig.hasInvalidTs ? -1 : null)) : null;
    if (cutoff !== null) {
      alertsGated++;
      const idxBefore = tradeEpochIndex(cutoff);
      tradesExcludedAsLeakage += Math.max(0, allTradeTimestamps.length - idxBefore);
    }
    const parent = getEpochParent(cutoff);
    const roots = new Set();
    const alertWIds = [];
    const alertUnresolved = [];
    for (const w of sig.wallets) {
      const wId = walletToId.get(w);
      if (wId === undefined) {
        alertUnresolved.push({ wallet: w, reason: "no_trades_or_funder" });
        unresolvedUnion.set(w, "no_trades_or_funder");
        roots.add(`unresolved:${w}`);
        continue;
      }
      alertWIds.push(wId);
      if (walletTokIds[wId].length === 0 && !hasPreSignalFunder(wId, cutoff)) {
        alertUnresolved.push({ wallet: w, reason: "no_trades_or_funder" });
        unresolvedUnion.set(w, "no_trades_or_funder");
      } else if (preSignalGating && cutoff !== null && !hasPreSignalFunder(wId, cutoff)) {
        const tss = walletTokTs[wId];
        let hasPreSignalTrade = false;
        for (let ti = 0; ti < tss.length; ti++) {
          if (tss[ti] < cutoff) {
            hasPreSignalTrade = true;
            break;
          }
        }
        if (!hasPreSignalTrade) {
          alertUnresolved.push({ wallet: w, reason: "only_post_signal_trades" });
          if (!unresolvedUnion.has(w)) unresolvedUnion.set(w, "only_post_signal_trades");
        }
      }
      roots.add(ufFind(parent, wId));
    }
    const rawCount = sig.wallets.length;
    const effectiveActors = roots.size;
    const collapsed = Math.max(0, rawCount - effectiveActors);
    let strongLinksInAlert = 0;
    if (Q > 0 && alertWIds.length >= 2) {
      alertWIds.sort((x, y) => x - y);
      for (let ii = 0; ii < alertWIds.length; ii++) {
        const a = alertWIds[ii];
        const rowOff = a * W;
        for (let jj = ii + 1; jj < alertWIds.length; jj++) {
          const b = alertWIds[jj];
          const denseIdx = lastTokenSeen[rowOff + b];
          if (denseIdx >= 0 && evalSurvivingPairAtCutoff(denseIdx, cutoff)) {
            strongLinksInAlert++;
          }
        }
      }
    }
    const isSybil = collapsed > 0 && (sig.minWallets > 0 ? effectiveActors < sig.minWallets : (effectiveActors <= Math.max(1, Math.floor(rawCount / 2)) || collapsed >= 2 || strongLinksInAlert > 0));
    const verdict = isSybil ? "SYBIL_CLUSTER" : "INDEPENDENT";
    const classification = isSybil ? "SYBIL_CLUSTER" : (collapsed > 0 ? "PARTIAL_COLLAPSE" : "ORGANIC_UNLINKED");
    if (sig.entryDragPct > 0) dragApplied = true;
    const net24 = sig.ret24h !== null
      ? followerNetReturnPct(sig.ret24h, { feePerSidePct: effFeePerSide, entryDragPct: sig.entryDragPct })
      : null;

    if (sig.ret24h !== null) {
      if (isSybil) { sybilGross24.push(sig.ret24h); sybilNet24.push(net24); }
      else { organicGross24.push(sig.ret24h); organicNet24.push(net24); }
    }

    auditedAlerts.push({
      index: sig.index,
      id: sig.id,
      token: sig.token,
      timestamp: sig.ts,
      alertedWallets: rawCount,
      rawWallets: rawCount,
      effectiveActors,
      atMostEffectiveActors: effectiveActors,
      collapsedWallets: collapsed,
      minWallets: sig.minWallets || Math.max(2, Math.ceil(rawCount * 0.5)),
      unresolvedWallets: alertUnresolved,
      strongLinksInAlert,
      verdict,
      classification,
      sybilSuspected: isSybil,
      isSybil,
      ret1hPct: sig.ret1h,
      ret24hGrossPct: sig.ret24h,
      ret24hNetPct: net24,
      followerOutcome: {
        gross24hPct: sig.ret24h,
        net24hPct: net24,
        entryDragPct: sig.entryDragPct
      }
    });
  }

  const finalParent = baseParent.slice();
  const finalStrongPairs = [];
  for (let p = 0; p < Q; p++) {
    if ((p & 1023) === 0 && Date.now() - t0 > CSV_AUDIT_LIMITS.maxTimeBudgetMs) {
      throw new CsvAuditLimitError("CSV_TIME_BUDGET_EXCEEDED", `CSV audit exceeded ${CSV_AUDIT_LIMITS.maxTimeBudgetMs}ms budget`);
    }
    const hit = evalSurvivingPairAtCutoff(p, null);
    if (hit) {
      ufUnion(finalParent, hit.a, hit.b);
      finalStrongPairs.push(hit);
    }
  }
  const compMap = new Map();
  for (let w = 0; w < W; w++) {
    const r = ufFind(finalParent, w);
    if (!compMap.has(r)) compMap.set(r, []);
    compMap.get(r).push(sortedWallets[w]);
  }
  const clusters = [...compMap.values()]
    .filter((ws) => ws.length >= 2)
    .sort((a, b) => b.length - a.length)
    .map((wallets, idx) => ({ id: `cluster_${idx + 1}`, size: wallets.length, wallets }));

  const winRate = (arr) => arr.length ? Math.round((arr.filter((x) => x > 0).length / arr.length) * 1000) / 10 : null;
  const round2 = (v) => {
    if (v === null || v === undefined || !Number.isFinite(v)) return null;
    const r = Math.round(v * 100) / 100;
    return Number.isFinite(r) ? r : null;
  };
  const totalAlerts = auditedAlerts.length;
  const sybilAlertCount = auditedAlerts.filter((a) => a.isSybil).length;
  const sybilAlertPct = totalAlerts > 0 ? Math.round((sybilAlertCount / totalAlerts) * 10000) / 100 : 0;
  const MAX_RETURNED_PAIRS = 1000;
  const sortedStrongPairs = finalStrongPairs.length > MAX_RETURNED_PAIRS
    ? [...finalStrongPairs].sort((x, y) => (y.shared - x.shared) || (y.jaccard - x.jaccard))
    : finalStrongPairs;
  const strongCoBuyPairsTruncated = Math.max(0, finalStrongPairs.length - MAX_RETURNED_PAIRS);
  const strongCoBuyPairs = sortedStrongPairs.slice(0, MAX_RETURNED_PAIRS).map((p) => ({
    walletA: sortedWallets[p.a],
    walletB: sortedWallets[p.b],
    sharedTokens: p.shared,
    jaccard: p.jaccard
  }));
  const sybilStats = {
    alerts: sybilAlertCount,
    withReturns24h: sybilGross24.length,
    grossMedian24hPct: round2(median(sybilGross24)),
    netMedian24hPct: round2(median(sybilNet24)),
    netWinRate24hPct: winRate(sybilNet24)
  };
  const organicStats = {
    alerts: totalAlerts - sybilAlertCount,
    withReturns24h: organicGross24.length,
    grossMedian24hPct: round2(median(organicGross24)),
    netMedian24hPct: round2(median(organicNet24)),
    netWinRate24hPct: winRate(organicNet24)
  };
  const outcomeVerdict =
    sybilNet24.length > 0 && organicNet24.length > 0
      ? (median(sybilNet24) < 0 && median(organicNet24) > median(sybilNet24)
          ? "SYBIL_ALERTS_UNDERPERFORM"
          : "NO_SIGNIFICANT_SYBIL_SPREAD")
      : "INSUFFICIENT_RETURN_DATA";
  const feeFrac = effFeePerSide / 100;

  return {
    schema: "solscope.csv-audit.v2",
    params: { coBuyWindowSec, minSharedTokens, minJaccard, roundTripCostPct: effRoundTripPct },
    limits: CSV_AUDIT_LIMITS,
    totalAlerts,
    sybilAlertCount,
    sybilAlertPct,
    strongCoBuyPairs,
    strongCoBuyPairsTruncated,
    preSignalGating: {
      enabled: Boolean(preSignalGating),
      rule: preSignalGating
        ? "co-buy links use only trades strictly before alert timestamp (trade.ts < signal.ts)"
        : "disabled — all trades included",
      alertsGated,
      tradesExcludedAsLeakage,
      invalidTimestampRows
    },
    atMostEffectiveActors: auditedAlerts.reduce((acc, a) => acc + a.atMostEffectiveActors, 0),
    unresolvedWallets: [...unresolvedUnion.entries()].map(([wallet, reason]) => ({ wallet, reason })),
    followerOutcomeReplay: {
      model: {
        feePerSidePct: round2(effFeePerSide),
        nominalRoundTripPct: round2(effFeePerSide * 2),
        compoundedRoundTripPct: round2((1 - (1 - feeFrac) * (1 - feeFrac)) * 100),
        entryDragWindowSec: effEntryDragWindowSec,
        entryDragColumn: "entry_drag_60s_pct",
        entryDragApplied: dragApplied,
        formula: "net = (1 + gross) / (1 + entryDrag) x (1 - feePerSide)^2 - 1"
      },
      cohorts: { SYBIL_CLUSTER: sybilStats, ORGANIC_UNLINKED: organicStats },
      verdict: outcomeVerdict
    },
    summary: {
      totalAlerts,
      totalTradeRows: parsedTrades.length,
      uniqueWallets: W,
      sybilAlertCount,
      organicAlertCount: totalAlerts - sybilAlertCount,
      strongPairCount: finalStrongPairs.length,
      clusterCount: clusters.length,
      excludedPublicFunderCount: excludedPublicFunders.size,
      sybil24hMeanGrossPct: round2(mean(sybilGross24)),
      sybil24hMedianGrossPct: round2(median(sybilGross24)),
      sybil24hMeanNetPct: round2(mean(sybilNet24)),
      sybil24hWinRateNetPct: winRate(sybilNet24),
      organic24hMeanGrossPct: round2(mean(organicGross24)),
      organic24hMedianGrossPct: round2(median(organicGross24)),
      organic24hMeanNetPct: round2(mean(organicNet24)),
      organic24hWinRateNetPct: winRate(organicNet24),
      alphaSpreadNet24hPct:
        organicNet24.length && sybilNet24.length
          ? round2(mean(organicNet24) - mean(sybilNet24))
          : null,
    },
    clusters,
    alerts: auditedAlerts
  };
}
