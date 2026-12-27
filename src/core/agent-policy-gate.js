// SolScope v2.0.0 — Deterministic AI-Agent Signer Policy Gate (Pure Isomorphic Shared Core).
// Shared verbatim by Node and Browser (zero node:* / Buffer dependencies).
//
// HONESTY CONTRACT (do not weaken):
//   - `advisoryOnly: true` + `enforcementMode: "client-signer-gate"` — enforcement happens in the client/agent
//     signer path that calls this gate. SolScope never holds private keys and nothing here is enforced on-chain.
//   - `firewallDigest`, `policyDigest`, and `sessionDigest` are UNKEYED SHA-256 integrity/consistency checksums
//     (NOT keyed MACs or signatures). Cross-boundary authenticity against a report-forging adversary requires
//     in-process inspection / raw-tx binding inside the signer trust boundary or an external keyed MAC/Ed25519 envelope.
//   - The LazorKit policy spec exported by buildLazorKitPolicySpec() is an advisory policy PACKET
//     (`enforcementMode: "advisory-policy-packet"`, `onChainEnforcement: false`, `sessionKeySigned: false`).

import { isValidSolanaAddress } from "./base58.js";
import { canonicalJson, sha256Hex } from "./canonical.js";
import { MEV_TIP_ACCOUNTS, WSOL_MINT } from "./program-ids.js";
import { analyzeRawTransactionBase64Sync, computeFirewallDigest, decodeRawTxHashesSync } from "./tx-firewall.js";

export const AGENT_POLICY_SCHEMA = "solscope.agent-policy-gate.v1";
export const LAZORKIT_POLICY_SPEC_SCHEMA = "solscope.lazorkit-policy-spec.v2";

export const DEFAULT_AGENT_POLICY = Object.freeze({
  maxSolPerTx: 1.0,
  dailySolCap: 5.0,
  minReserveFloorSol: 0.5,
  maxPriorityFeeLamports: 500000,
  maxJitoTipLamports: 10_000_000,
  allowKnownMevTips: true,
  blockUnknownPrograms: true,
  blockOpaqueDex: true,
  requireVerifiedDexDestination: true,
  allowUnpricedDexSwaps: false,
  requireRawTxBinding: false,
  maxUsdPerTx: 1000,
  dailyUsdCap: 5000,
  solUsdPrice: null,
  tokenPrices: Object.freeze({}),
  mintAllowlist: Object.freeze([]),
  recipientAllowlist: Object.freeze([]),
  requireRecipientAllowlist: true,
  killSwitchActive: false
});

const ALLOWED_AGENT_POLICY_KEYS = Object.freeze(new Set([...Object.keys(DEFAULT_AGENT_POLICY), "schema"]));

const GATE_STABLE_MINTS = new Set([
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
  "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo",
  "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH",
  "USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA",
  "9zNQRsGLjNKwCUU5Gq5LR8beUCPzQMVMqKAi3SSZh54u"
]);
const GATE_WSOL_MINT = WSOL_MINT;
const GATE_DEFAULT_SOL_USD = 150;
const MIN_SOL_USD_PRICE = 1;
const MAX_POLICY_SOL = 9_000_000;
const MAX_POLICY_LAMPORTS = 9_000_000_000_000_000n;
const MAX_POLICY_USD = 1e12;
const MAX_POLICY_USD_MICRO = 1_000_000_000_000_000_000n;
const MAX_U64 = (1n << 64n) - 1n;
const MAX_U128 = (1n << 128n) - 1n;
const MAX_SAFE_NOW_MS = 8_640_000_000_000_000 - 86_400_000;
const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const VALID_FW_VERDICTS = new Set(["SAFE", "WARN", "DRAINER_BLOCK", "REJECTED"]);
const VALID_SEV_SET = new Set(["INFO", "LOW", "MEDIUM", "HIGH", "CRITICAL"]);
const VERDICT_RANK = Object.assign(Object.create(null), { SAFE: 0, WARN: 1, DRAINER_BLOCK: 2, REJECTED: 3 });
const SEV_RANK = Object.assign(Object.create(null), { INFO: 0, LOW: 1, MEDIUM: 2, HIGH: 3, CRITICAL: 4 });

export class AgentPolicyInputError extends Error {
  constructor(message) {
    super(message);
    this.name = "AgentPolicyInputError";
  }
}

const BUILTIN_OBJ_PROTO_KEYS = new Set(Object.getOwnPropertyNames(Object.prototype));
function isPlainObj(v) {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  if (proto === null || proto === Object.prototype) return true;
  if (Object.getPrototypeOf(proto) !== null) return false;
  if (Object.prototype.toString.call(v) !== "[object Object]") return false;
  if (Object.keys(proto).length !== 0 || Object.getOwnPropertySymbols(proto).length !== 0) return false;
  for (const k of Object.getOwnPropertyNames(proto)) {
    if (!BUILTIN_OBJ_PROTO_KEYS.has(k)) return false;
  }
  return true;
}

// v2.3.1 EX06: Reject own getter/setter accessors to eliminate TOCTOU flips during digest/policy evaluation
function hasAccessorPropertyDeep(obj, seen = new WeakSet(), depth = 0) {
  if (!obj || typeof obj !== "object" || depth > 24) return false;
  if (seen.has(obj)) return false;
  seen.add(obj);
  if (Array.isArray(obj)) {
    for (let i = 0; i < obj.length; i++) {
      const desc = Object.getOwnPropertyDescriptor(obj, i);
      if (desc && (desc.get !== undefined || desc.set !== undefined)) return true;
      if (hasAccessorPropertyDeep(obj[i], seen, depth + 1)) return true;
    }
    return false;
  }
  for (const k of Object.getOwnPropertyNames(obj)) {
    const desc = Object.getOwnPropertyDescriptor(obj, k);
    if (desc && (desc.get !== undefined || desc.set !== undefined)) return true;
    if (hasAccessorPropertyDeep(obj[k], seen, depth + 1)) return true;
  }
  return false;
}

const ALLOWLIST_WAIVABLE_LOW_CODES = new Set([
  "UNVERIFIED_SOL_OUTFLOW",
  "UNVERIFIED_CREATE_ACCOUNT_SOL",
  "UNVERIFIED_THIRD_PARTY_ATA_RENT"
]);
// TX-09: Explicitly allowlisted MEDIUM outflows (plain fee-payer <10 SOL or top-level priced <$1k SPL TransferChecked)
// may also auto-approve when every recipient is on recipientAllowlist and all SOL/USD caps pass. Never waives HIGH/CRITICAL or non-DRN-006!
const ALLOWLIST_WAIVABLE_MEDIUM_CODES = new Set([
  "LARGE_SOL_OUTFLOW",
  "VERIFIED_MINT_TOKEN_OUTFLOW"
]);
function isAllowlistSolWaivableFindings(findings) {
  return Array.isArray(findings) && findings.length > 0 && findings.every(
    (f) => f && f.id === "DRN-006" && (
      (f.severity === "LOW" && ALLOWLIST_WAIVABLE_LOW_CODES.has(f.code)) ||
      (f.severity === "MEDIUM" && ALLOWLIST_WAIVABLE_MEDIUM_CODES.has(f.code))
    )
  );
}

function findForbiddenKey(obj) {
  if (!obj || typeof obj !== "object") return null;
  for (const fk of FORBIDDEN_KEYS) {
    if (Object.hasOwn(obj, fk)) return fk;
  }
  return null;
}

function findForbiddenKeyDeep(obj, seen = new WeakSet(), depth = 0) {
  if (!obj || typeof obj !== "object" || depth > 24) return null;
  if (seen.has(obj)) return null;
  seen.add(obj);
  for (const fk of FORBIDDEN_KEYS) {
    if (Object.hasOwn(obj, fk)) return fk;
  }
  if (Array.isArray(obj)) {
    for (let i = 0; i < obj.length; i++) {
      const f = findForbiddenKeyDeep(obj[i], seen, depth + 1);
      if (f) return f;
    }
  } else {
    for (const k of Object.keys(obj)) {
      const f = findForbiddenKeyDeep(obj[k], seen, depth + 1);
      if (f) return f;
    }
  }
  return null;
}

function deepCloneSessionMaps(st) {
  if (!isPlainObj(st)) return st;
  const out = { ...st };
  if (isPlainObj(st.prices)) out.prices = { ...st.prices };
  if (isPlainObj(st.tokenAccounts)) {
    const ta = {};
    for (const [k, v] of Object.entries(st.tokenAccounts)) {
      ta[k] = isPlainObj(v) ? { ...v } : v;
    }
    out.tokenAccounts = ta;
  }
  return out;
}

function safeValStr(v, max = 48) {
  if (v === null) return "null";
  if (v === undefined) return "undefined";
  if (typeof v === "string") return v.slice(0, max);
  if (typeof v === "number" || typeof v === "boolean" || typeof v === "bigint") return String(v).slice(0, max);
  if (Array.isArray(v)) return `[array(${v.length})]`;
  return `[${typeof v}]`;
}

function parseStrictNonNegNum(raw) {
  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || Object.is(raw, -0) || raw < 0) return { ok: false, value: NaN };
    return { ok: true, value: raw };
  }
  if (typeof raw === "string") {
    const s = raw.trim();
    if (!/^\d+(\.\d+)?$/.test(s)) return { ok: false, value: NaN };
    const n = Number(s);
    if (!Number.isFinite(n) || n < 0) return { ok: false, value: NaN };
    return { ok: true, value: n };
  }
  return { ok: false, value: NaN };
}

function isSafeSeq(v) {
  return typeof v === "number" && Number.isSafeInteger(v) && v >= 0 && v < Number.MAX_SAFE_INTEGER;
}

function isValidCalendarUtcDay(s) {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function parseTodayUtcFromIso(nowIso) {
  if (nowIso === null || nowIso === undefined) return new Date().toISOString().slice(0, 10);
  if (typeof nowIso !== "string" || !nowIso.trim()) throw new AgentPolicyInputError("nowIso must be a valid ISO-8601 UTC timestamp");
  const d = new Date(nowIso);
  if (Number.isNaN(d.getTime())) throw new AgentPolicyInputError(`Invalid nowIso "${safeValStr(nowIso)}"`);
  const yr = d.getUTCFullYear();
  if (yr < 1970 || yr > 9999) {
    throw new AgentPolicyInputError(`Out-of-range nowIso year ${yr} (must be 1970..9999)`);
  }
  const isoDay = d.toISOString().slice(0, 10);
  if (!isValidCalendarUtcDay(isoDay)) {
    throw new AgentPolicyInputError(`Invalid calendar UTC day from nowIso "${safeValStr(nowIso)}"`);
  }
  return isoDay;
}

/**
 * Exact base-10 decimal-string to BigInt scaled integer (0 float ULP drift up to 9,000,000 SOL).
 * Handles scientific notation (e.g. 1e-9) and rounds half-away-from-zero on the (decimals+1)th digit.
 */
function decimalToScaledBigInt(val, scaleDecimals, maxWhole, label) {
  const parsed = parseStrictNonNegNum(val);
  if (!parsed.ok) {
    throw new AgentPolicyInputError(`${label} "${safeValStr(val)}" must be a finite non-negative base-10 number`);
  }
  const sRaw = typeof val === "string" ? val.trim() : String(val);
  const n = parsed.value;
  if (n > maxWhole) {
    throw new AgentPolicyInputError(`${label} "${safeValStr(val)}" out of safe range (0..${maxWhole})`);
  }
  if (n === 0) return 0n;

  // Expand scientific notation cleanly from canonical string representation
  let canon = typeof val === "string" && /^\d+(\.\d+)?$/.test(sRaw) ? sRaw : n.toString();
  if (/[eE]/.test(canon)) {
    const [mant, expStr] = canon.toLowerCase().split("e");
    const exp = parseInt(expStr, 10);
    const [iPart, fPart = ""] = mant.split(".");
    const digits = iPart + fPart;
    const decPos = iPart.length + exp;
    if (decPos <= 0) {
      canon = "0." + "0".repeat(-decPos) + digits;
    } else if (decPos >= digits.length) {
      canon = digits + "0".repeat(decPos - digits.length);
    } else {
      canon = digits.slice(0, decPos) + "." + digits.slice(decPos);
    }
  }
  const [intPartRaw, fracPartRaw = ""] = canon.split(".");
  const intPart = intPartRaw.replace(/^0+(?=\d)/, "") || "0";
  const paddedFrac = fracPartRaw.padEnd(scaleDecimals + 1, "0");
  const keepFrac = paddedFrac.slice(0, scaleDecimals);
  const roundDigit = Number(paddedFrac[scaleDecimals] || "0");
  let scaled = BigInt(intPart + keepFrac);
  if (roundDigit >= 5) scaled += 1n;
  return scaled;
}

export function solToLamports(sol) {
  const scaled = decimalToScaledBigInt(sol, 9, MAX_POLICY_SOL, "SOL amount");
  if (scaled < 0n || scaled > MAX_POLICY_LAMPORTS) {
    throw new AgentPolicyInputError(`SOL amount "${sol}" exceeds safe lamport cap`);
  }
  return scaled;
}

export function lamportsToSol(lamports) {
  if (lamports === null || lamports === undefined) {
    throw new AgentPolicyInputError("lamportsToSol requires an integer lamport amount (got null/undefined)");
  }
  if (typeof lamports === "number" && (!Number.isFinite(lamports) || !Number.isInteger(lamports))) {
    throw new AgentPolicyInputError(`lamportsToSol requires an integer lamport amount (got ${lamports})`);
  }
  if (typeof lamports === "string" && !/^-?\d+$/.test(lamports.trim())) {
    throw new AgentPolicyInputError(`lamportsToSol requires an integer lamport string (got "${lamports}")`);
  }
  if (typeof lamports !== "bigint" && typeof lamports !== "number" && typeof lamports !== "string") {
    throw new AgentPolicyInputError(`lamportsToSol requires bigint, integer number, or decimal integer string (got ${typeof lamports})`);
  }
  const big = BigInt(typeof lamports === "string" ? lamports.trim() : lamports);
  const neg = big < 0n;
  const abs = neg ? -big : big;
  const n = Number(abs / 1_000_000_000n) + Number(abs % 1_000_000_000n) / 1e9;
  return neg ? -n : n;
}

export function usdToMicro(usd) {
  const scaled = decimalToScaledBigInt(usd, 6, MAX_POLICY_USD, "USD amount");
  if (scaled < 0n || scaled > MAX_POLICY_USD_MICRO) {
    throw new AgentPolicyInputError(`USD amount "${safeValStr(usd)}" exceeds safe micro-USD cap`);
  }
  return scaled;
}

export function microToUsd(micro) {
  if (micro === null || micro === undefined || (typeof micro !== "bigint" && typeof micro !== "number" && typeof micro !== "string")) {
    throw new AgentPolicyInputError("microToUsd requires an integer micro-USD amount");
  }
  if (typeof micro === "number" && (!Number.isFinite(micro) || !Number.isInteger(micro))) {
    throw new AgentPolicyInputError(`microToUsd requires an integer micro-USD amount (got ${micro})`);
  }
  if (typeof micro === "string" && !/^-?\d+$/.test(micro.trim())) {
    throw new AgentPolicyInputError(`microToUsd requires an integer micro-USD string (got "${safeValStr(micro)}")`);
  }
  const big = BigInt(typeof micro === "string" ? micro.trim() : micro);
  const neg = big < 0n;
  const abs = neg ? -big : big;
  const n = Number(abs / 1_000_000n) + Number(abs % 1_000_000n) / 1e6;
  return neg ? -n : n;
}

function solLamportsToUsdMicro(lamportsBig, solUsdPrice) {
  if (lamportsBig <= 0n) return 0n;
  const priceMicro = usdToMicro(solUsdPrice);
  // Ceiling division so positive SOL outflows never round down to 0 micro-USD
  return (lamportsBig * priceMicro + 999_999_999n) / 1_000_000_000n;
}

function tokenRawToUsdMicro(rawBig, decimals, priceUsd) {
  if (rawBig <= 0n) return 0n;
  const parsed = parseStrictNonNegNum(priceUsd);
  if (!parsed.ok || parsed.value <= 0 || parsed.value > MAX_POLICY_USD) {
    throw new AgentPolicyInputError(`token USD price "${safeValStr(priceUsd)}" must be in (0, ${MAX_POLICY_USD}]`);
  }
  // Exact mantissa * 10^exp10 BigInt scaling (sub-5e-19 prices never truncate to 0n!)
  const canon = typeof priceUsd === "string" && /^\d+(\.\d+)?$/.test(priceUsd.trim())
    ? priceUsd.trim()
    : parsed.value.toString();
  const [mantStr, expStr = "0"] = canon.toLowerCase().split("e");
  const [iPart, fPart = ""] = mantStr.split(".");
  const digits = (iPart + fPart).replace(/^0+(?=\d)/, "") || "0";
  const mantBig = BigInt(digits);
  if (mantBig <= 0n) return 0n;
  const exp10 = parseInt(expStr, 10) - fPart.length;
  const netExp = 6 + exp10 - decimals;
  let micro;
  if (netExp >= 0) {
    micro = rawBig * mantBig * (10n ** BigInt(netExp));
  } else {
    const denom = 10n ** BigInt(-netExp);
    micro = (rawBig * mantBig + denom - 1n) / denom;
  }
  return micro > 0n ? micro : 1n;
}

function readNonNegative(obj, key, fallback, { maxVal = MAX_POLICY_SOL } = {}) {
  const raw = obj[key];
  if (raw === undefined || raw === null) return fallback;
  if (typeof raw === "string" && raw.trim() === "") return fallback;
  const parsed = parseStrictNonNegNum(raw);
  if (!parsed.ok || parsed.value > maxVal) {
    throw new AgentPolicyInputError(`Invalid ${key} "${safeValStr(raw)}": must be a finite base-10 number in [0, ${maxVal}]`);
  }
  return parsed.value === 0 ? 0 : parsed.value;
}

function readStrictBoolean(obj, key, fallback) {
  if (obj[key] === undefined || obj[key] === null) return fallback;
  if (typeof obj[key] !== "boolean") throw new AgentPolicyInputError(`Invalid ${key} "${safeValStr(obj[key])}": must be a boolean`);
  return obj[key];
}

function readAllowlist(obj, key) {
  const raw = obj[key];
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw new AgentPolicyInputError(`${key} must be an array of Solana addresses`);
  if (raw.length > 256) throw new AgentPolicyInputError(`${key} exceeds max 256 entries`);
  const out = [];
  for (const item of raw) {
    if (typeof item !== "string") throw new AgentPolicyInputError(`Invalid address in ${key}: expected string`);
    const trimmed = item.trim();
    if (!isValidSolanaAddress(trimmed)) throw new AgentPolicyInputError(`Invalid Base58 Solana address "${trimmed.slice(0, 48)}" in ${key}`);
    if (!out.includes(trimmed)) out.push(trimmed);
  }
  return out;
}

function normalizePriceMap(raw, label, { throwOnError = true } = {}) {
  if (raw === undefined || raw === null) return { ok: true, map: {} };
  if (!isPlainObj(raw)) {
    if (throwOnError) throw new AgentPolicyInputError(`${label} must be a plain object mapping Base58 mint -> positive USD price`);
    return { ok: false, map: {}, error: `${label} must be a plain object` };
  }
  const fkTop = findForbiddenKey(raw);
  if (fkTop) {
    if (throwOnError) throw new AgentPolicyInputError(`Forbidden key "${fkTop}" in ${label}`);
    return { ok: false, map: {}, error: `Forbidden key "${fkTop}" in ${label}` };
  }
  const keys = Object.keys(raw);
  if (keys.length > 256) {
    if (throwOnError) throw new AgentPolicyInputError(`${label} exceeds max 256 entries`);
    return { ok: false, map: {}, error: `${label} exceeds max 256 entries` };
  }
  const sorted = {};
  for (const k of keys.sort()) {
    if (FORBIDDEN_KEYS.has(k) || !isValidSolanaAddress(k)) {
      if (throwOnError) throw new AgentPolicyInputError(`Invalid mint key "${k.slice(0, 48)}" in ${label}`);
      return { ok: false, map: {}, error: `Invalid mint key in ${label}` };
    }
    const v = raw[k];
    const parsed = parseStrictNonNegNum(v);
    const n = parsed.value;
    if (!parsed.ok || n <= 0 || n > MAX_POLICY_USD) {
      if (throwOnError) throw new AgentPolicyInputError(`Price for ${k} in ${label} must be in (0, ${MAX_POLICY_USD}]`);
      return { ok: false, map: {}, error: `Out-of-range price for ${k}` };
    }
    sorted[k] = n;
  }
  return { ok: true, map: sorted };
}

function normalizeTokenAccountsMap(raw, label, { throwOnError = true } = {}) {
  if (raw === undefined || raw === null) return { ok: true, map: {} };
  if (!isPlainObj(raw)) {
    if (throwOnError) throw new AgentPolicyInputError(`${label} must be a plain object mapping Base58 account -> { mint, decimals }`);
    return { ok: false, map: {}, error: `${label} must be a plain object` };
  }
  for (const fk of FORBIDDEN_KEYS) {
    if (Object.hasOwn(raw, fk)) {
      if (throwOnError) throw new AgentPolicyInputError(`Forbidden key "${fk}" in ${label}`);
      return { ok: false, map: {}, error: `Forbidden key "${fk}" in ${label}` };
    }
  }
  const keys = Object.keys(raw);
  if (keys.length > 128) {
    if (throwOnError) throw new AgentPolicyInputError(`${label} exceeds max 128 entries`);
    return { ok: false, map: {}, error: `${label} exceeds max 128 entries` };
  }
  const sorted = {};
  for (const k of keys.sort()) {
    if (FORBIDDEN_KEYS.has(k) || !isValidSolanaAddress(k)) {
      if (throwOnError) throw new AgentPolicyInputError(`Invalid account key "${k.slice(0, 48)}" in ${label}`);
      return { ok: false, map: {}, error: `Invalid account key in ${label}` };
    }
    const entry = raw[k];
    if (!isPlainObj(entry)) {
      if (throwOnError) throw new AgentPolicyInputError(`Entry for ${k} in ${label} must be a plain object`);
      return { ok: false, map: {}, error: `Invalid entry for ${k}` };
    }
    for (const fk of FORBIDDEN_KEYS) {
      if (Object.hasOwn(entry, fk)) {
        if (throwOnError) throw new AgentPolicyInputError(`Forbidden key "${fk}" in ${label}[${k}]`);
        return { ok: false, map: {}, error: `Forbidden key "${fk}" in ${label}[${k}]` };
      }
    }
    let mint = null;
    if (entry.mint !== undefined && entry.mint !== null && entry.mint !== "") {
      if (typeof entry.mint !== "string" || !isValidSolanaAddress(entry.mint.trim())) {
        if (throwOnError) throw new AgentPolicyInputError(`Invalid mint in ${label}[${k}]`);
        return { ok: false, map: {}, error: `Invalid mint in ${label}[${k}]` };
      }
      mint = entry.mint.trim();
    }
    let decimals = null;
    if (entry.decimals !== undefined && entry.decimals !== null) {
      if (typeof entry.decimals !== "number" || !Number.isInteger(entry.decimals) || entry.decimals < 0 || entry.decimals > 18) {
        if (throwOnError) throw new AgentPolicyInputError(`Invalid decimals in ${label}[${k}] (must be integer 0..18)`);
        return { ok: false, map: {}, error: `Invalid decimals in ${label}[${k}]` };
      }
      decimals = entry.decimals;
    }
    if (mint === null && decimals === null) {
      if (throwOnError) throw new AgentPolicyInputError(`Empty metadata entry in ${label}[${k}]`);
      return { ok: false, map: {}, error: `Empty metadata entry in ${label}[${k}]` };
    }
    sorted[k] = { mint, decimals };
  }
  return { ok: true, map: sorted };
}

function isDecimalUintStr(v) {
  return typeof v === "string" && /^\d+$/.test(v);
}

function parseBoundedUintStr(v, maxBig = MAX_U64) {
  if (!isDecimalUintStr(v) || v.length > 40) return null;
  const big = BigInt(v);
  if (big < 0n || big > maxBig) return null;
  return big;
}

function shortAddr(a) {
  const s = typeof a === "string" ? a : safeValStr(a, 16);
  return s.length > 12 ? `${s.slice(0, 6)}...${s.slice(-4)}` : s;
}

/**
 * Parse and strictly verify an advisory LazorKit policy spec packet (v2).
 * Rejects legacy v1 packets (which silently omitted maxUsdPerTx/dailyUsdCap/mintAllowlist/blockOpaqueDex)
 * and rejects any tampered policyDigest or projection-vs-policy drift fail-closed.
 */
export function parseLazorKitPolicySpec(spec) {
  if (!isPlainObj(spec)) {
    throw new AgentPolicyInputError("LazorKit policy spec must be a plain object");
  }
  if (spec.schema === "solscope.lazorkit-policy-spec.v1") {
    throw new AgentPolicyInputError("Legacy solscope.lazorkit-policy-spec.v1 packets omit USD/DEX/mint controls and are rejected fail-closed; re-export as v2");
  }
  const fkSpec = findForbiddenKey(spec);
  if (fkSpec) throw new AgentPolicyInputError(`Forbidden key "${fkSpec}" in LazorKit policy spec`);
  if (spec.schema !== LAZORKIT_POLICY_SPEC_SCHEMA) {
    throw new AgentPolicyInputError(`Unsupported policy spec schema "${safeValStr(spec.schema)}"`);
  }
  if (typeof spec.policyDigest !== "string" || !/^[0-9a-f]{64}$/.test(spec.policyDigest)) {
    throw new AgentPolicyInputError("LazorKit policy spec missing valid 64-hex policyDigest");
  }
  const { policyDigest, ...body } = spec;
  let expectedDigest;
  try {
    expectedDigest = sha256Hex(canonicalJson(body));
  } catch (err) {
    throw new AgentPolicyInputError(`LazorKit policy spec contains non-canonical or forbidden payload: ${err.message}`);
  }
  if (expectedDigest !== policyDigest) {
    throw new AgentPolicyInputError("LazorKit policy spec policyDigest mismatch (tampered packet rejected)");
  }
  if (
    body.policySchema !== AGENT_POLICY_SCHEMA ||
    body.advisoryOnly !== true ||
    body.enforcementMode !== "advisory-policy-packet" ||
    body.onChainEnforcement !== false ||
    body.sessionKeySigned !== false
  ) {
    throw new AgentPolicyInputError("LazorKit policy spec missing or altered v2 Honesty Contract metadata (advisoryOnly/enforcementMode/onChainEnforcement/sessionKeySigned/policySchema)");
  }
  if (!isPlainObj(body.policy)) {
    throw new AgentPolicyInputError("LazorKit policy spec missing canonical policy object");
  }
  if (Object.hasOwn(body.policy, "schema")) {
    throw new AgentPolicyInputError("LazorKit policy spec body.policy must not contain nested schema key");
  }
  for (const k of Object.keys(DEFAULT_AGENT_POLICY)) {
    if (!Object.hasOwn(body.policy, k)) {
      throw new AgentPolicyInputError(`LazorKit policy spec policy.${k} is required (no silent default backfill)`);
    }
    const pv = body.policy[k];
    if (pv === undefined || pv === "" || (pv === null && k !== "solUsdPrice")) {
      throw new AgentPolicyInputError(`LazorKit policy spec policy.${k} cannot be null, undefined, or empty`);
    }
  }
  const norm = normalizeAgentPolicy(body.policy);
  // Cross-check projected limits & flags against canonical policy
  if (!isPlainObj(body.limits)) {
    throw new AgentPolicyInputError("LazorKit policy spec missing required limits projection object");
  }
  const expectedLimits = {
    maxSolPerTx: norm.maxSolPerTx,
    dailySolCap: norm.dailySolCap,
    maxUsdPerTx: norm.maxUsdPerTx,
    dailyUsdCap: norm.dailyUsdCap,
    minReserveFloorSol: norm.minReserveFloorSol,
    maxPriorityFeeLamports: norm.maxPriorityFeeLamports,
    maxJitoTipLamports: norm.maxJitoTipLamports
  };
  try {
    if (canonicalJson(body.limits) !== canonicalJson(expectedLimits)) {
      throw new AgentPolicyInputError("LazorKit policy spec limits projection disagrees with canonical policy");
    }
    for (const field of ["blockUnknownPrograms", "blockOpaqueDex", "requireVerifiedDexDestination", "allowUnpricedDexSwaps", "allowKnownMevTips", "requireRawTxBinding", "requireRecipientAllowlist", "mintAllowlist", "recipientAllowlist", "killSwitchActive"]) {
      if (!Object.hasOwn(body, field) || body[field] === undefined) {
        throw new AgentPolicyInputError(`LazorKit policy spec missing required ${field} projection field`);
      }
      if (canonicalJson(body[field]) !== canonicalJson(norm[field])) {
        throw new AgentPolicyInputError(`LazorKit policy spec ${field} projection disagrees with canonical policy`);
      }
    }
  } catch (err) {
    if (err instanceof AgentPolicyInputError) throw err;
    throw new AgentPolicyInputError(`LazorKit policy spec projection verification failed: ${err.message}`);
  }
  return norm;
}

export function normalizeAgentPolicy(policyConfig = {}) {
  if (policyConfig === null || policyConfig === undefined) policyConfig = {};
  if (!isPlainObj(policyConfig)) {
    throw new AgentPolicyInputError("Policy config must be a plain object");
  }
  const fkPol = findForbiddenKey(policyConfig);
  if (fkPol) {
    throw new AgentPolicyInputError(`Forbidden key "${fkPol}" in policy config`);
  }
  if (policyConfig.schema !== undefined) {
    return parseLazorKitPolicySpec(policyConfig);
  }
  const cfg = policyConfig;
  // v2.3.1 F-07 + EX06: Fail-closed on ANY unknown/non-enumerable/symbol/accessor policy key
  if (Object.getOwnPropertySymbols(cfg).length > 0) {
    throw new AgentPolicyInputError("Policy config must not contain symbol keys (fail-closed)");
  }
  for (const k of Object.getOwnPropertyNames(cfg)) {
    const desc = Object.getOwnPropertyDescriptor(cfg, k);
    if (desc && (desc.get !== undefined || desc.set !== undefined)) {
      throw new AgentPolicyInputError(`Accessor property "${safeValStr(k)}" is not allowed in policy config (fail-closed)`);
    }
    if (!ALLOWED_AGENT_POLICY_KEYS.has(k)) {
      throw new AgentPolicyInputError(`Unknown policy key "${safeValStr(k)}" (fail-closed; check exact key names in DEFAULT_AGENT_POLICY)`);
    }
  }
  let solUsdPrice = null;
  if (cfg.solUsdPrice !== undefined && cfg.solUsdPrice !== null && cfg.solUsdPrice !== "") {
    const parsed = parseStrictNonNegNum(cfg.solUsdPrice);
    const p = parsed.value;
    if (!parsed.ok || p < MIN_SOL_USD_PRICE || p >= 1e7) {
      throw new AgentPolicyInputError(`Invalid solUsdPrice "${safeValStr(cfg.solUsdPrice)}": must be a base-10 number in [${MIN_SOL_USD_PRICE}, 1e7)`);
    }
    solUsdPrice = p;
  }
  const tokenPrices = normalizePriceMap(cfg.tokenPrices, "policy.tokenPrices", { throwOnError: true }).map;
  const maxPriorityFeeLamports = readNonNegative(cfg, "maxPriorityFeeLamports", DEFAULT_AGENT_POLICY.maxPriorityFeeLamports, { maxVal: 1_000_000_000_000 });
  if (!Number.isInteger(maxPriorityFeeLamports)) {
    throw new AgentPolicyInputError("maxPriorityFeeLamports must be a whole integer number of lamports");
  }
  const maxJitoTipLamports = readNonNegative(cfg, "maxJitoTipLamports", DEFAULT_AGENT_POLICY.maxJitoTipLamports, { maxVal: 1_000_000_000_000 });
  if (!Number.isInteger(maxJitoTipLamports)) {
    throw new AgentPolicyInputError("maxJitoTipLamports must be a whole integer number of lamports");
  }
  return {
    maxSolPerTx: readNonNegative(cfg, "maxSolPerTx", DEFAULT_AGENT_POLICY.maxSolPerTx),
    dailySolCap: readNonNegative(cfg, "dailySolCap", DEFAULT_AGENT_POLICY.dailySolCap),
    minReserveFloorSol: readNonNegative(cfg, "minReserveFloorSol", DEFAULT_AGENT_POLICY.minReserveFloorSol),
    maxPriorityFeeLamports,
    maxJitoTipLamports,
    allowKnownMevTips: readStrictBoolean(cfg, "allowKnownMevTips", DEFAULT_AGENT_POLICY.allowKnownMevTips),
    blockUnknownPrograms: readStrictBoolean(cfg, "blockUnknownPrograms", DEFAULT_AGENT_POLICY.blockUnknownPrograms),
    blockOpaqueDex: readStrictBoolean(cfg, "blockOpaqueDex", DEFAULT_AGENT_POLICY.blockOpaqueDex),
    requireVerifiedDexDestination: readStrictBoolean(cfg, "requireVerifiedDexDestination", DEFAULT_AGENT_POLICY.requireVerifiedDexDestination),
    allowUnpricedDexSwaps: readStrictBoolean(cfg, "allowUnpricedDexSwaps", DEFAULT_AGENT_POLICY.allowUnpricedDexSwaps),
    requireRawTxBinding: readStrictBoolean(cfg, "requireRawTxBinding", DEFAULT_AGENT_POLICY.requireRawTxBinding),
    maxUsdPerTx: readNonNegative(cfg, "maxUsdPerTx", DEFAULT_AGENT_POLICY.maxUsdPerTx, { maxVal: MAX_POLICY_USD }),
    dailyUsdCap: readNonNegative(cfg, "dailyUsdCap", DEFAULT_AGENT_POLICY.dailyUsdCap, { maxVal: MAX_POLICY_USD }),
    solUsdPrice,
    tokenPrices,
    mintAllowlist: readAllowlist(cfg, "mintAllowlist"),
    recipientAllowlist: readAllowlist(cfg, "recipientAllowlist"),
    requireRecipientAllowlist: readStrictBoolean(cfg, "requireRecipientAllowlist", DEFAULT_AGENT_POLICY.requireRecipientAllowlist),
    killSwitchActive: readStrictBoolean(cfg, "killSwitchActive", false)
  };
}

/**
 * Canonical sessionDigest v2 preimage covering ALL security-relevant session fields
 * (closes EV-07 walletSolBalance/solUsdPrice/prices tampering and E-2 float drift).
 */
export function agentSessionDigestInput({
  prevDigest = "0".repeat(64),
  utcDay,
  spentTodayLamports = "0",
  spentTodaySol = 0,
  spentTodayUsd = 0,
  spentTodayUsdMicro = null,
  walletSolBalance = null,
  solUsdPrice = null,
  prices = {},
  tokenAccounts = {},
  sessionSeq = 0,
  killSwitchActive = false,
  policyDigest = null
}) {
  return {
    v: 2,
    prevDigest,
    utcDay,
    spentTodayLamports: String(spentTodayLamports),
    spentTodaySol,
    spentTodayUsd,
    spentTodayUsdMicro: spentTodayUsdMicro !== null && spentTodayUsdMicro !== undefined ? String(spentTodayUsdMicro) : usdToMicro(spentTodayUsd).toString(),
    walletSolBalance,
    solUsdPrice,
    prices: isPlainObj(prices) ? prices : {},
    tokenAccounts: isPlainObj(tokenAccounts) ? tokenAccounts : {},
    sessionSeq,
    killSwitchActive: Boolean(killSwitchActive),
    policyDigest
  };
}

function parseSessionNum(raw, { min = 0, max = MAX_POLICY_SOL, allowZero = true, exclusiveMax = false } = {}) {
  if (raw === undefined || raw === null || raw === "") return { present: false, ok: true, value: null };
  const parsed = parseStrictNonNegNum(raw);
  const aboveMax = exclusiveMax ? parsed.value >= max : parsed.value > max;
  if (!parsed.ok || (allowZero ? parsed.value < min : parsed.value <= min) || aboveMax) {
    return { present: true, ok: false, value: null };
  }
  return { present: true, ok: true, value: parsed.value === 0 ? 0 : parsed.value };
}

function resolveEffectiveSolUsdPrice(policy, storedSolUsdPrice, { allowCallerPrices = true, trustedPrices = null } = {}) {
  const trustedSolPrice = trustedPrices && typeof trustedPrices.solUsdPrice === "number" && Number.isFinite(trustedPrices.solUsdPrice) && trustedPrices.solUsdPrice >= MIN_SOL_USD_PRICE && trustedPrices.solUsdPrice < 1e7
    ? trustedPrices.solUsdPrice
    : null;
  const policySolUsd = allowCallerPrices && typeof policy?.solUsdPrice === "number" && Number.isFinite(policy.solUsdPrice) && policy.solUsdPrice >= MIN_SOL_USD_PRICE && policy.solUsdPrice < 1e7 ? policy.solUsdPrice : null;
  const sessionSolUsd = allowCallerPrices && typeof storedSolUsdPrice === "number" && Number.isFinite(storedSolUsdPrice) && storedSolUsdPrice >= MIN_SOL_USD_PRICE && storedSolUsdPrice < 1e7 ? storedSolUsdPrice : null;
  const refSolUsd = trustedSolPrice ?? policySolUsd ?? GATE_DEFAULT_SOL_USD;
  const effectiveSolUsdPrice = sessionSolUsd !== null ? Math.max(refSolUsd, sessionSolUsd) : refSolUsd;
  let priceSource = "default";
  if (sessionSolUsd !== null && sessionSolUsd > refSolUsd) {
    priceSource = "session";
  } else if (trustedSolPrice !== null) {
    priceSource = String(trustedPrices.source || "trusted-oracle");
  } else if (policySolUsd !== null) {
    priceSource = "policy";
  } else if (sessionSolUsd !== null && sessionSolUsd >= GATE_DEFAULT_SOL_USD) {
    priceSource = "session";
  }
  return { trustedSolPrice, policySolUsd, sessionSolUsd, refSolUsd, effectiveSolUsdPrice, priceSource };
}

export function evaluateAgentPolicyCore(txReport, policy, sessionState, options = {}) {
  const violations = [];
  const warnings = [];
  const notEvaluated = [];
  const deny = (code, rule, message, limit, actual) => violations.push({ code, rule, message, limit, actual });

  const opts = isPlainObj(options) ? options : {};
  const allowCallerPrices = opts.allowCallerPrices !== false;
  const trustedPrices = isPlainObj(opts.trustedPrices) ? opts.trustedPrices : null;
  const trustedTokenAccounts = isPlainObj(opts.trustedTokenAccounts)
    ? normalizeTokenAccountsMap(opts.trustedTokenAccounts, "trustedTokenAccounts", { throwOnError: false }).map
    : {};
  const todayUtc = opts.nowIso !== undefined && opts.nowIso !== null ? parseTodayUtcFromIso(opts.nowIso) : new Date().toISOString().slice(0, 10);

  if (!allowCallerPrices) {
    if (policy.solUsdPrice !== null) {
      deny("UNTRUSTED_PRICE_OVERRIDE", "maxUsdPerTx", "Caller-supplied policy.solUsdPrice is rejected on untrusted API/MCP boundaries.", "server-trusted-oracle", policy.solUsdPrice);
    }
    if (Object.keys(policy.tokenPrices).length > 0) {
      deny("UNTRUSTED_PRICE_OVERRIDE", "maxUsdPerTx", "Caller-supplied policy.tokenPrices is rejected on untrusted API/MCP boundaries.", "server-trusted-oracle", Object.keys(policy.tokenPrices).length);
    }
  }

  const session = sessionState === undefined
    ? {}
    : (isPlainObj(sessionState) ? sessionState : null);

  let spentLam = 0n;
  let storedSpentLam = 0n;
  let spentTodayUsdMicro = 0n;
  let storedSpentUsdMicro = 0n;
  let balanceLam = null;
  let storedSolUsdPrice = null;
  let sessionPrices = {};
  let sessionPriceParseOk = true;
  let sessionTokenAccounts = {};
  let sessionTokenAccountsParseOk = true;
  let spentUsdExplicit = false;
  let sessionSeq = 0;
  let sessionKillSwitch = false;
  let rolledOver = false;
  let utcDayValid = true;

  if (session === null || findForbiddenKey(session)) {
    deny("MALFORMED_SESSION", "session", "Session state must be a plain object with no forbidden prototype keys (fail-closed).", "object", findForbiddenKey(session) || typeof sessionState);
  } else {
    if (session.utcDay !== undefined && session.utcDay !== null && session.utcDay !== "") {
      if (!isValidCalendarUtcDay(session.utcDay)) {
        utcDayValid = false;
        deny("MALFORMED_SESSION", "dailySolCap", `Invalid session.utcDay "${safeValStr(session.utcDay)}" (expected valid YYYY-MM-DD).`, "YYYY-MM-DD", safeValStr(session.utcDay));
      } else if (session.utcDay > todayUtc) {
        deny("MALFORMED_SESSION", "dailySolCap", `Future session.utcDay "${session.utcDay}" > "${todayUtc}" rejected fail-closed.`, `<= ${todayUtc}`, session.utcDay);
      } else if (session.utcDay < todayUtc) {
        rolledOver = true;
      }
    }

    // Exact spentTodayLamports (primary) + spentTodaySol validation
    const hasLamField = session.spentTodayLamports !== undefined && session.spentTodayLamports !== null && session.spentTodayLamports !== "";
    const parsedSol = parseSessionNum(session.spentTodaySol, { min: 0, max: MAX_POLICY_SOL });
    if (hasLamField) {
      const lamStr = typeof session.spentTodayLamports === "string" ? session.spentTodayLamports : (typeof session.spentTodayLamports === "number" && Number.isSafeInteger(session.spentTodayLamports) && session.spentTodayLamports >= 0 ? String(session.spentTodayLamports) : "");
      if (!isDecimalUintStr(lamStr) || BigInt(lamStr) > MAX_POLICY_LAMPORTS) {
        deny("MALFORMED_SESSION", "dailySolCap", `Invalid spentTodayLamports "${safeValStr(session.spentTodayLamports)}".`, `0..${MAX_POLICY_LAMPORTS}`, safeValStr(session.spentTodayLamports));
      } else {
        storedSpentLam = BigInt(lamStr);
        if (session.spentTodaySol === "") {
          deny("MALFORMED_SESSION", "dailySolCap", "Empty spentTodaySol alongside spentTodayLamports is malformed (fail-closed).", lamportsToSol(storedSpentLam), "");
        } else if (parsedSol.present) {
          if (!parsedSol.ok || (solToLamports(parsedSol.value) !== storedSpentLam && parsedSol.value !== lamportsToSol(storedSpentLam))) {
            deny("SESSION_DIGEST_TAMPERED", "dailySolCap", "Session spentTodaySol disagrees with canonical spentTodayLamports (tampered state).", lamportsToSol(storedSpentLam), safeValStr(session.spentTodaySol));
          }
        }
        spentLam = rolledOver ? 0n : storedSpentLam;
      }
    } else if (parsedSol.present) {
      if (!parsedSol.ok) {
        deny("MALFORMED_SESSION", "dailySolCap", `Invalid spentTodaySol "${safeValStr(session.spentTodaySol)}".`, `0..${MAX_POLICY_SOL}`, safeValStr(session.spentTodaySol));
      } else {
        storedSpentLam = solToLamports(parsedSol.value);
        spentLam = rolledOver ? 0n : storedSpentLam;
      }
    }

    // walletSolBalance
    const parsedBal = parseSessionNum(session.walletSolBalance, { min: 0, max: MAX_POLICY_SOL });
    if (parsedBal.present) {
      if (!parsedBal.ok) {
        deny("MALFORMED_SESSION", "minReserveFloorSol", `Invalid walletSolBalance "${safeValStr(session.walletSolBalance)}".`, `0..${MAX_POLICY_SOL}`, safeValStr(session.walletSolBalance));
      } else {
        balanceLam = solToLamports(parsedBal.value);
      }
    }

    // Exact spentTodayUsdMicro (primary) + spentTodayUsd validation
    const hasUsdMicroField = session.spentTodayUsdMicro !== undefined && session.spentTodayUsdMicro !== null && session.spentTodayUsdMicro !== "";
    const parsedUsd = parseSessionNum(session.spentTodayUsd, { min: 0, max: MAX_POLICY_USD });
    if (hasUsdMicroField) {
      const usdStr = typeof session.spentTodayUsdMicro === "string" ? session.spentTodayUsdMicro : (typeof session.spentTodayUsdMicro === "number" && Number.isSafeInteger(session.spentTodayUsdMicro) && session.spentTodayUsdMicro >= 0 ? String(session.spentTodayUsdMicro) : "");
      if (!isDecimalUintStr(usdStr) || BigInt(usdStr) > MAX_POLICY_USD_MICRO) {
        deny("MALFORMED_SESSION", "dailyUsdCap", `Invalid spentTodayUsdMicro "${safeValStr(session.spentTodayUsdMicro)}".`, `0..${MAX_POLICY_USD_MICRO}`, safeValStr(session.spentTodayUsdMicro));
      } else {
        spentUsdExplicit = true;
        storedSpentUsdMicro = BigInt(usdStr);
        if (session.spentTodayUsd === "") {
          deny("MALFORMED_SESSION", "dailyUsdCap", "Empty spentTodayUsd alongside spentTodayUsdMicro is malformed (fail-closed).", microToUsd(storedSpentUsdMicro), "");
        } else if (parsedUsd.present) {
          if (!parsedUsd.ok || (usdToMicro(parsedUsd.value) !== storedSpentUsdMicro && parsedUsd.value !== microToUsd(storedSpentUsdMicro))) {
            deny("SESSION_DIGEST_TAMPERED", "dailyUsdCap", "Session spentTodayUsd disagrees with canonical spentTodayUsdMicro (tampered state).", microToUsd(storedSpentUsdMicro), safeValStr(session.spentTodayUsd));
          }
        }
        spentTodayUsdMicro = rolledOver ? 0n : storedSpentUsdMicro;
      }
    } else if (parsedUsd.present) {
      if (!parsedUsd.ok) {
        deny("MALFORMED_SESSION", "dailyUsdCap", `Invalid spentTodayUsd "${safeValStr(session.spentTodayUsd)}".`, `0..${MAX_POLICY_USD}`, safeValStr(session.spentTodayUsd));
      } else {
        spentUsdExplicit = true;
        storedSpentUsdMicro = usdToMicro(parsedUsd.value);
        spentTodayUsdMicro = rolledOver ? 0n : storedSpentUsdMicro;
      }
    }

    // solUsdPrice (strict validation — never assign invalid/out-of-range value into storedSolUsdPrice!)
    if (session.solUsdPrice !== undefined && session.solUsdPrice !== null && session.solUsdPrice !== "") {
      const pSolUsd = parseSessionNum(session.solUsdPrice, { min: MIN_SOL_USD_PRICE, max: 1e7, exclusiveMax: true });
      if (!pSolUsd.ok) {
        deny("MALFORMED_SESSION", "maxUsdPerTx", `Invalid session.solUsdPrice "${safeValStr(session.solUsdPrice)}" (must be in [${MIN_SOL_USD_PRICE}, 1e7)).`, `${MIN_SOL_USD_PRICE}..1e7`, safeValStr(session.solUsdPrice));
      } else if (!allowCallerPrices) {
        storedSolUsdPrice = pSolUsd.value;
        deny("UNTRUSTED_PRICE_OVERRIDE", "maxUsdPerTx", "Caller-supplied session.solUsdPrice is rejected on untrusted API/MCP boundaries.", "server-trusted-oracle", pSolUsd.value);
      } else {
        storedSolUsdPrice = pSolUsd.value;
      }
    }

    // session.prices (strict validation)
    if (session.prices !== undefined && session.prices !== null) {
      const pm = normalizePriceMap(session.prices, "session.prices", { throwOnError: false });
      if (!pm.ok) {
        sessionPriceParseOk = false;
        deny("MALFORMED_SESSION", "maxUsdPerTx", `Invalid session.prices: ${pm.error}.`, "valid mint->USD map", "malformed");
      } else if (!allowCallerPrices && Object.keys(pm.map).length > 0) {
        sessionPrices = pm.map;
        deny("UNTRUSTED_PRICE_OVERRIDE", "maxUsdPerTx", "Caller-supplied session.prices is rejected on untrusted API/MCP boundaries.", "server-trusted-oracle", Object.keys(pm.map).length);
      } else {
        sessionPrices = pm.map;
      }
    }

    // session.tokenAccounts (strict validation + EV-07 digest coverage + untrusted boundary rejection)
    if (session.tokenAccounts !== undefined && session.tokenAccounts !== null) {
      const tam = normalizeTokenAccountsMap(session.tokenAccounts, "session.tokenAccounts", { throwOnError: false });
      if (!tam.ok) {
        sessionTokenAccountsParseOk = false;
        deny("MALFORMED_SESSION", "maxUsdPerTx", `Invalid session.tokenAccounts: ${tam.error}.`, "valid tokenAccounts map", "malformed");
      } else if (!allowCallerPrices && Object.keys(tam.map).length > 0) {
        sessionTokenAccounts = tam.map;
        deny("UNTRUSTED_PRICE_OVERRIDE", "maxUsdPerTx", "Caller-supplied session.tokenAccounts is rejected on untrusted API/MCP boundaries.", "server-trusted-metadata", Object.keys(tam.map).length);
      } else {
        sessionTokenAccounts = tam.map;
      }
    }

    if (session.sessionSeq !== undefined && session.sessionSeq !== null) {
      if (!isSafeSeq(session.sessionSeq)) {
        deny("MALFORMED_SESSION", "session", "session.sessionSeq must be a safe non-negative integer.", `0..${Number.MAX_SAFE_INTEGER - 1}`, safeValStr(session.sessionSeq));
      } else {
        sessionSeq = session.sessionSeq;
      }
    }
    if (session.killSwitchActive !== undefined && session.killSwitchActive !== null) {
      if (typeof session.killSwitchActive !== "boolean") {
        deny("MALFORMED_SESSION", "killSwitchActive", `session.killSwitchActive must be a boolean (got ${typeof session.killSwitchActive}).`, "boolean", safeValStr(session.killSwitchActive));
        sessionKillSwitch = Boolean(session.killSwitchActive);
      } else {
        sessionKillSwitch = session.killSwitchActive;
      }
    }

    // Verify full-coverage sessionDigest (EV-07: covers walletSolBalance, solUsdPrice, prices, tokenAccounts, spentTodayLamports, spentTodayUsd/Micro, sessionSeq, killSwitchActive!)
    const hasChainMetadata =
      sessionSeq > 0 ||
      (session.prevSessionDigest !== undefined && session.prevSessionDigest !== null && session.prevSessionDigest !== "") ||
      (session.lastPolicyDigest !== undefined && session.lastPolicyDigest !== null && session.lastPolicyDigest !== "");
    const badPrevType = session.prevSessionDigest !== undefined && session.prevSessionDigest !== null && typeof session.prevSessionDigest !== "string";
    const lastPolRaw = session.lastPolicyDigest;
    const validLastPol = lastPolRaw === undefined || lastPolRaw === null || (typeof lastPolRaw === "string" && /^[0-9a-f]{64}$/.test(lastPolRaw));
    if (session.sessionDigest === "" || ((session.sessionDigest === undefined || session.sessionDigest === null) && hasChainMetadata)) {
      deny("SESSION_DIGEST_TAMPERED", "dailySolCap", "Missing or blank sessionDigest on hash-chained session (fail-closed).", "64-hex SHA-256", safeValStr(session.sessionDigest ?? "missing"));
    } else if (session.sessionDigest !== undefined && session.sessionDigest !== null) {
      const sDig = typeof session.sessionDigest === "string" ? session.sessionDigest : "";
      const prevDig = badPrevType ? "" : (typeof session.prevSessionDigest === "string" ? session.prevSessionDigest : "0".repeat(64));
      const hasValidExplicitUtcDay = isValidCalendarUtcDay(session.utcDay);
      if (!/^[0-9a-f]{64}$/.test(sDig) || !/^[0-9a-f]{64}$/.test(prevDig) || !validLastPol || !utcDayValid || !hasValidExplicitUtcDay || !sessionPriceParseOk || !sessionTokenAccountsParseOk) {
        deny("SESSION_DIGEST_TAMPERED", "dailySolCap", "Session digest format or covered fields are malformed (fail-closed).", "64-hex SHA-256", sDig.slice(0, 24));
      } else {
        try {
          const expectedV2 = sha256Hex(canonicalJson(agentSessionDigestInput({
            prevDigest: prevDig,
            utcDay: session.utcDay || todayUtc,
            spentTodayLamports: storedSpentLam.toString(),
            spentTodaySol: lamportsToSol(storedSpentLam),
            spentTodayUsd: microToUsd(storedSpentUsdMicro),
            spentTodayUsdMicro: storedSpentUsdMicro.toString(),
            walletSolBalance: balanceLam === null ? null : lamportsToSol(balanceLam),
            solUsdPrice: storedSolUsdPrice,
            prices: sessionPrices,
            tokenAccounts: sessionTokenAccounts,
            sessionSeq,
            killSwitchActive: sessionKillSwitch,
            policyDigest: lastPolRaw ?? null
          })));
          if (sDig !== expectedV2) {
            deny("SESSION_DIGEST_TAMPERED", "dailySolCap", "Session state hash chain mismatch — spentTodaySol, walletSolBalance, prices, tokenAccounts, or rollover state was modified out of band.", expectedV2.slice(0, 16), sDig.slice(0, 16));
          }
        } catch (err) {
          deny("SESSION_DIGEST_TAMPERED", "dailySolCap", `Session digest canonicalization failed (fail-closed): ${err.message}`, "valid canonical session", "malformed");
        }
      }
    }
  }

  // Authoritative SOL USD price resolution (shared helper — untrusted session.solUsdPrice can only tighten!)
  const trustedTokenPrices = trustedPrices && isPlainObj(trustedPrices.prices)
    ? normalizePriceMap(trustedPrices.prices, "trustedPrices.prices", { throwOnError: false }).map
    : {};
  const { effectiveSolUsdPrice, priceSource } = resolveEffectiveSolUsdPrice(policy, storedSolUsdPrice, { allowCallerPrices, trustedPrices });

  // Floor omitted/zeroed/under-reported spentTodayUsd so SOL spend can never claim < MIN_SOL_USD_PRICE per SOL!
  if (!rolledOver && spentLam > 0n) {
    if (!spentUsdExplicit || spentTodayUsdMicro === 0n) {
      const solFloorUsdMicro = solLamportsToUsdMicro(spentLam, effectiveSolUsdPrice);
      if (solFloorUsdMicro > spentTodayUsdMicro) spentTodayUsdMicro = solFloorUsdMicro;
    } else {
      const minSolFloorUsdMicro = solLamportsToUsdMicro(spentLam, MIN_SOL_USD_PRICE);
      if (minSolFloorUsdMicro > spentTodayUsdMicro) spentTodayUsdMicro = minSolFloorUsdMicro;
    }
  }

  const effectiveKillSwitch = Boolean(policy.killSwitchActive || sessionKillSwitch);
  if (effectiveKillSwitch) {
    deny("KILL_SWITCH_ACTIVE", "killSwitchActive", "Emergency kill switch is active — all autonomous signing is halted.", false, true);
  }

  // Caller raw-tx cryptographic binding (EV-09)
  let boundRawTxSha256 = typeof txReport?.rawTxSha256 === "string" && /^[0-9a-f]{64}$/.test(txReport.rawTxSha256) ? txReport.rawTxSha256 : null;
  let boundMessageSha256 = typeof txReport?.messageSha256 === "string" && /^[0-9a-f]{64}$/.test(txReport.messageSha256) ? txReport.messageSha256 : null;
  let boundFirewallDigest = typeof txReport?.firewallDigest === "string" ? txReport.firewallDigest : null;
  let rawTxBindingVerified = false;

  if (opts.rawTxBase64 !== undefined && opts.rawTxBase64 !== null) {
    try {
      const baseWireRep = analyzeRawTransactionBase64Sync(opts.rawTxBase64);
      const trustedAlts = baseWireRep.altCount > 0 && Array.isArray(opts.resolvedAltKeys) && opts.resolvedAltKeys.length > 0
        ? opts.resolvedAltKeys
        : null;
      const trustedTokenMeta = opts.tokenAccountMeta && typeof opts.tokenAccountMeta === "object" && !Array.isArray(opts.tokenAccountMeta)
        ? opts.tokenAccountMeta
        : null;
      const wireRep = (trustedAlts || trustedTokenMeta)
        ? analyzeRawTransactionBase64Sync(opts.rawTxBase64, {
          ...(trustedAlts ? { resolvedAltKeys: trustedAlts } : {}),
          ...(trustedTokenMeta ? { tokenAccountMeta: trustedTokenMeta } : {})
        })
        : baseWireRep;
      const hashMismatch = !boundRawTxSha256 || !boundMessageSha256 || wireRep.rawTxSha256 !== boundRawTxSha256 || wireRep.messageSha256 !== boundMessageSha256;
      const wOut = wireRep.decodedOutflow;
      const rOut = txReport?.decodedOutflow;
      const wRank = typeof wireRep.verdict === "string" && Object.hasOwn(VERDICT_RANK, wireRep.verdict) ? VERDICT_RANK[wireRep.verdict] : 3;
      const rRank = typeof txReport?.verdict === "string" && Object.hasOwn(VERDICT_RANK, txReport.verdict) ? VERDICT_RANK[txReport.verdict] : -1;
      const rFindings = Array.isArray(txReport?.findings) ? txReport.findings : [];
      const sevRankOf = (v) => (typeof v === "string" && Object.hasOwn(SEV_RANK, v.toUpperCase()) ? SEV_RANK[v.toUpperCase()] : -1);
      const missingWireFinding = (wireRep.findings || []).some((wf) => {
        if (!wf || typeof wf.id !== "string" || !wf.id) return false;
        const wfCode = wf.code ?? null;
        const wfSevRank = Math.max(0, sevRankOf(wf.severity ?? wf.sev));
        return !rFindings.some((rf) =>
          rf &&
          typeof rf === "object" &&
          rf.id === wf.id &&
          (wfCode === null || (rf.code ?? null) === wfCode) &&
          sevRankOf(rf.severity ?? rf.sev) >= wfSevRank
        );
      });
      const wireMetaMismatch = Boolean(
        txReport?.version !== wireRep.version ||
        txReport?.recentBlockhash !== wireRep.recentBlockhash ||
        txReport?.feePayer !== wireRep.feePayer ||
        txReport?.altCount !== wireRep.altCount ||
        txReport?.instructionCount !== wireRep.instructionCount ||
        canonicalJson(Array.isArray(txReport?.accountKeys) ? txReport.accountKeys : null) !== canonicalJson(wireRep.accountKeys)
      );
      const OUTFLOW_WIRE_KEYS = [
        "feePayer",
        "solOutLamports",
        "feePayerSolOutLamports",
        "signerSolOutByAddress",
        "signatureFeeLamports",
        "priorityFeeLamports",
        "jitoTipLamports",
        "mevTipRecipients",
        "selfWsolWrapLamports",
        "programs",
        "unknownPrograms",
        "opaqueDexInstructions",
        "recipients",
        "unparsedSystemOpcodes",
        "unresolvedAltRefs",
        "computeBudgetAnomaly",
        "solTransfers",
        "tokenBurns",
        "tokenTransfers",
        "decodedDexSwaps",
        "accountCreations",
        "tokenCloses"
      ];
      let outflowMismatch = Boolean(wOut) !== Boolean(rOut);
      if (!outflowMismatch && wOut && rOut) {
        for (const k of OUTFLOW_WIRE_KEYS) {
          const wv = wOut[k] === undefined ? null : wOut[k];
          const rv = rOut[k] === undefined ? null : rOut[k];
          if (canonicalJson(wv) !== canonicalJson(rv)) {
            outflowMismatch = true;
            break;
          }
        }
      }
      const semanticMismatch = Boolean(
        wireMetaMismatch ||
        rRank < wRank ||
        (wireRep.allowSign === false && txReport?.allowSign === true) ||
        missingWireFinding ||
        outflowMismatch
      );
      if (hashMismatch || semanticMismatch) {
        deny("RAW_TX_BINDING_MISMATCH", "requireRawTxBinding", hashMismatch ? "Caller raw transaction bytes do not match txReport rawTxSha256/messageSha256." : "txReport metadata, verdict, findings, or decodedOutflow disagrees with raw wire bytes (forged report rejected).", wireRep.rawTxSha256?.slice(0, 16) || "wire", (boundRawTxSha256 || "missing").slice(0, 16));
      } else {
        rawTxBindingVerified = true;
      }
    } catch (err) {
      deny("RAW_TX_BINDING_MISMATCH", "requireRawTxBinding", `Invalid caller rawTxBase64: ${err.message}`, "valid base64 tx", "invalid");
    }
  } else if (opts.expectedRawTxSha256 || opts.expectedMessageSha256) {
    const rawOk = !opts.expectedRawTxSha256 || (boundRawTxSha256 && boundRawTxSha256 === opts.expectedRawTxSha256);
    const msgOk = !opts.expectedMessageSha256 || (boundMessageSha256 && boundMessageSha256 === opts.expectedMessageSha256);
    if (!rawOk || !msgOk) {
      deny("RAW_TX_BINDING_MISMATCH", "requireRawTxBinding", "Expected transaction hash does not match txReport.", safeValStr(opts.expectedRawTxSha256 || opts.expectedMessageSha256, 16), safeValStr(boundRawTxSha256 || boundMessageSha256 || "missing", 16));
    } else {
      rawTxBindingVerified = true;
    }
  } else if (policy.requireRawTxBinding) {
    deny("RAW_TX_BINDING_REQUIRED", "requireRawTxBinding", "Policy requires rawTxBase64 or expectedRawTxSha256/expectedMessageSha256 binding.", "bound", "unbound");
  }

  const maxTxLam = solToLamports(policy.maxSolPerTx);
  const capLam = solToLamports(policy.dailySolCap);
  const floorLam = solToLamports(policy.minReserveFloorSol);
  const maxPrioLam = BigInt(policy.maxPriorityFeeLamports);
  const maxJitoTipLam = BigInt(policy.maxJitoTipLamports);
  const maxUsdPerTxMicro = usdToMicro(policy.maxUsdPerTx);
  const dailyUsdCapMicro = usdToMicro(policy.dailyUsdCap);

  const rawVerdict = txReport?.verdict;
  const firewallVerdict = typeof rawVerdict === "string" && rawVerdict ? rawVerdict : "UNKNOWN";
  const findings = Array.isArray(txReport?.findings) ? txReport.findings : [];
  const findingIds = [...new Set(findings.map((f) => (typeof f?.id === "string" ? f.id : null)).filter(Boolean))];
  const out = txReport?.decodedOutflow || null;
  let solOutLam = 0n;
  let feeLam = 0n;
  let prioLam = 0n;
  let jitoTipLam = 0n;
  let uncountedJitoLamOut = 0n;
  let ownProvenRentLamOut = 0n;
  let projectedLam = spentLam;
  let tokenOutflowUsdMicro = 0n;
  let dexOutflowUsdMicro = 0n;
  let txTotalUsdMicro = 0n;
  let unpricedDexSwapCount = 0;
  let unpricedTokenCount = 0;
  const pricesUsed = {};

  const fkTx = txReport && typeof txReport === "object" ? findForbiddenKeyDeep(txReport) : null;
  if (!txReport || !isPlainObj(txReport) || fkTx) {
    deny("MISSING_FIREWALL_REPORT", "firewall", "No valid pre-sign firewall report supplied or forbidden prototype key detected (fail-closed).", "valid report", fkTx || "missing");
  } else if (typeof rawVerdict !== "string" || !VALID_FW_VERDICTS.has(rawVerdict)) {
    deny("FIREWALL_REPORT_INCONSISTENT", "firewall", "Firewall report verdict must be one of SAFE|WARN|DRAINER_BLOCK|REJECTED (fail-closed).", "SAFE|WARN|DRAINER_BLOCK|REJECTED", safeValStr(rawVerdict));
  } else if (firewallVerdict === "REJECTED") {
    deny("FIREWALL_REJECTED", "firewall", "Transaction failed wire-format decoding and was rejected by the firewall.", "SAFE", "REJECTED");
  } else if (firewallVerdict === "DRAINER_BLOCK") {
    // W5-48: Populate decoded SOL outflow / projected spend context even on DRAINER_BLOCK so UI never claims "Tx SOL out 0" for a 5 SOL drain!
    if (isPlainObj(out)) {
      try {
        if (isDecimalUintStr(out.solOutLamports)) {
          const parsedBig = BigInt(out.solOutLamports);
          solOutLam = parsedBig <= MAX_POLICY_LAMPORTS ? parsedBig : MAX_POLICY_LAMPORTS;
        }
        const sFeeRaw = isDecimalUintStr(out.signatureFeeLamports) ? BigInt(out.signatureFeeLamports) : 0n;
        const pFeeRaw = isDecimalUintStr(out.priorityFeeLamports) ? BigInt(out.priorityFeeLamports) : 0n;
        const sFee = sFeeRaw <= MAX_POLICY_LAMPORTS ? sFeeRaw : MAX_POLICY_LAMPORTS;
        const pFee = pFeeRaw <= MAX_POLICY_LAMPORTS ? pFeeRaw : MAX_POLICY_LAMPORTS;
        feeLam = sFee + pFee;
        prioLam = pFee;
        projectedLam = spentLam + solOutLam + feeLam;
      } catch {}
    }
    deny("FIREWALL_DRAINER_BLOCK", "firewall", `Pre-sign firewall blocked transaction (${findingIds.join(", ") || "critical drainer pattern"}).`, "SAFE", "DRAINER_BLOCK");
  } else if (!isPlainObj(out)) {
    deny("NO_DECODED_OUTFLOW", "firewall", "Transaction has no raw-wire decoded outflow; refusing autonomous signing fail-closed.", "raw-wire decodedOutflow", "null");
  } else {
    // W7: Strict findings[] validation matching finalizeFirewallReport (plain objects, valid id + severity, no findings on SAFE, no CRITICAL on WARN)
    const rawFindings = txReport.findings;
    if (rawFindings !== undefined && !Array.isArray(rawFindings)) {
      deny("FIREWALL_REPORT_INCONSISTENT", "firewall", "Firewall findings field is malformed (not an array) — fail-closed.", "array", typeof rawFindings);
    } else if (Array.isArray(rawFindings)) {
      const badEntry = rawFindings.some((f) => {
        if (!isPlainObj(f)) return true;
        if (typeof f.id !== "string" || !f.id.trim()) return true;
        const sv1 = typeof f.severity === "string" ? f.severity.toUpperCase() : null;
        const sv2 = typeof f.sev === "string" ? f.sev.toUpperCase() : null;
        if (f.severity !== undefined && (!sv1 || !VALID_SEV_SET.has(sv1))) return true;
        if (f.sev !== undefined && (!sv2 || !VALID_SEV_SET.has(sv2))) return true;
        if (sv1 === null && sv2 === null) return true;
        if (sv1 !== null && sv2 !== null && sv1 !== sv2) return true;
        return false;
      });
      if (badEntry) {
        deny("FIREWALL_REPORT_INCONSISTENT", "firewall", "Firewall findings array contains malformed entry (requires plain object with valid id and severity) — fail-closed.", "finding objects", "malformed");
      } else if ((firewallVerdict === "SAFE" || txReport.allowSign === true) && rawFindings.length > 0) {
        deny("FIREWALL_REPORT_INCONSISTENT", "firewall", "Firewall report claims SAFE/allowSign=true while carrying findings (tampered report rejected).", "SAFE with 0 findings", `${firewallVerdict} with ${rawFindings.length} finding(s)`);
      } else if (firewallVerdict === "WARN") {
        const hasCritical = rawFindings.some((f) => {
          const sv = (typeof f.severity === "string" ? f.severity : f.sev || "").toUpperCase();
          return sv === "CRITICAL";
        });
        if (hasCritical) {
          deny("FIREWALL_REPORT_INCONSISTENT", "firewall", "Firewall report claims WARN while carrying CRITICAL drainer findings (tampered report rejected).", "DRAINER_BLOCK", "WARN with CRITICAL");
        }
      }
    }

    // v2.3.1 EX06: Reject accessor getter TOCTOU on txReport
    if (hasAccessorPropertyDeep(txReport)) {
      deny("FIREWALL_REPORT_INCONSISTENT", "firewall", "Firewall report contains dynamic getter/setter accessors (TOCTOU rejected fail-closed).", "plain data snapshot", "accessor");
    }

    // EV-09 + v2.3.1 V231-01: Full 64-hex firewallDigest + rawTxSha256 consistency verification for SAFE AND allowlist-waivable WARN candidates!
    const rawDigest = txReport.firewallDigest;
    const onlyUnverifiedSolOutflowEarly = isAllowlistSolWaivableFindings(txReport.findings);
    const isAllowlistSolCandidate = Boolean(firewallVerdict === "WARN" && onlyUnverifiedSolOutflowEarly && policy.recipientAllowlist.length > 0);
    const isAllowCandidate = firewallVerdict === "SAFE" || txReport.allowSign === true || isAllowlistSolCandidate;
    if (rawDigest === "") {
      deny("FIREWALL_DIGEST_MISMATCH", "firewall", "Empty firewallDigest string is invalid (fail-closed).", "64-hex SHA-256", "empty");
    } else if (rawDigest !== undefined && rawDigest !== null) {
      if (typeof rawDigest !== "string" || !/^[0-9a-f]{64}$/.test(rawDigest)) {
        deny("FIREWALL_DIGEST_MISMATCH", "firewall", "Firewall integrity checksum must be a valid 64-hex SHA-256 digest (fail-closed).", "64-hex SHA-256", safeValStr(rawDigest, 24));
      } else {
        try {
          const expectedDig = computeFirewallDigest(txReport);
          if (rawDigest !== expectedDig) {
            deny("FIREWALL_DIGEST_MISMATCH", "firewall", "Firewall report does not match its v2 canonical consistency checksum (report fields modified out of band).", expectedDig.slice(0, 16), rawDigest.slice(0, 16));
          }
        } catch (err) {
          deny("FIREWALL_DIGEST_MISMATCH", "firewall", `Malformed firewall report failed digest computation: ${err.message}`, "valid report", "malformed");
        }
      }
    } else if (isAllowCandidate) {
      deny("FIREWALL_DIGEST_MISSING", "firewall", "Allow-candidate firewall report is missing its mandatory 64-hex consistency checksum (fail-closed).", "64-hex firewallDigest", "missing");
    }

    if (isAllowCandidate && (!boundRawTxSha256 || !boundMessageSha256 || !Array.isArray(txReport.accountKeys) || txReport.accountKeys.length === 0)) {
      deny("FIREWALL_RAW_TX_HASH_MISSING", "firewall", "Allow-candidate firewall report is missing rawTxSha256, messageSha256, or accountKeys binding.", "rawTxSha256 + messageSha256", "missing");
    }
    if (txReport.simulation?.executed === true && txReport.simulation?.watchCoverage?.complete === false) {
      deny("SIMULATION_COVERAGE_INCOMPLETE", "firewall", "Simulation watch coverage is incomplete (fail-closed).", "complete=true", "complete=false");
    }

    // EV-11 + W4-18 + W5-06: Strict simulation schema & balance-delta defense-in-depth
    if (txReport.simulation !== undefined && txReport.simulation !== null) {
      if (typeof txReport.simulation !== "object" || Array.isArray(txReport.simulation) || typeof txReport.simulation.executed !== "boolean") {
        deny("FIREWALL_REPORT_INCONSISTENT", "firewall", "Report simulation.executed must be a strict boolean (tampered report rejected).", "boolean", typeof txReport.simulation?.executed);
      } else if (txReport.simulation.balanceDelta !== undefined && txReport.simulation.balanceDelta !== null) {
        const bd = txReport.simulation.balanceDelta;
        if (typeof bd !== "object" || Array.isArray(bd) || (bd.evaluated !== undefined && typeof bd.evaluated !== "boolean") || (bd.mismatch !== undefined && typeof bd.mismatch !== "boolean")) {
          deny("FIREWALL_REPORT_INCONSISTENT", "firewall", "Report simulation.balanceDelta evaluated/mismatch must be strict booleans (tampered report rejected).", "boolean", typeof bd?.evaluated);
        }
      }
    }
    const simExecuted = txReport.simulation?.executed === true;
    const simDelta = simExecuted ? txReport.simulation?.balanceDelta : null;
    if (!simExecuted && txReport.simulation?.balanceDelta?.evaluated) {
      deny("FIREWALL_REPORT_INCONSISTENT", "firewall", "Report carries simulation.balanceDelta while simulation.executed !== true (tampered report rejected).", "executed=true", "executed=false");
    }
    let simDeltaMalformed = false;
    let thirdPartyRentParsed = 0n;
    let totalProvenRentParsed = 0n;
    if (simDelta?.evaluated) {
      const rawUnexp = simDelta.unexplainedSolLossLamports;
      const unexpBig = rawUnexp === undefined || rawUnexp === null
        ? 0n
        : parseBoundedUintStr(typeof rawUnexp === "number" && Number.isSafeInteger(rawUnexp) && rawUnexp >= 0 ? String(rawUnexp) : rawUnexp, MAX_U64);
      if (unexpBig === null) {
        simDeltaMalformed = true;
      } else if (simDelta.mismatch || unexpBig > 0n) {
        deny("SIMULATED_BALANCE_MISMATCH", "firewall", "Simulation revealed unexplained SOL or token balance loss beyond decoded instructions.", "0 unexplained loss", unexpBig.toString());
      }
      const rawTpRent = simDelta.thirdPartyProvenRentLamports;
      const tpParsed = rawTpRent === undefined || rawTpRent === null
        ? 0n
        : parseBoundedUintStr(typeof rawTpRent === "number" && Number.isSafeInteger(rawTpRent) && rawTpRent >= 0 ? String(rawTpRent) : rawTpRent, MAX_U64);
      const rawTotRent = simDelta.provenRentLamports;
      const totParsed = rawTotRent === undefined || rawTotRent === null
        ? 0n
        : parseBoundedUintStr(typeof rawTotRent === "number" && Number.isSafeInteger(rawTotRent) && rawTotRent >= 0 ? String(rawTotRent) : rawTotRent, MAX_U64);
      if (tpParsed === null || totParsed === null) {
        simDeltaMalformed = true;
      } else {
        thirdPartyRentParsed = tpParsed;
        totalProvenRentParsed = totParsed;
      }
    }

    const unparsedValid =
      out.unparsedSystemOpcodes === undefined ||
      Array.isArray(out.unparsedSystemOpcodes) ||
      (Number.isInteger(out.unparsedSystemOpcodes) && out.unparsedSystemOpcodes >= 0);
    const solOutParsed = parseBoundedUintStr(out.solOutLamports, MAX_U64);
    const sigFeeParsed = out.signatureFeeLamports === undefined ? 0n : parseBoundedUintStr(out.signatureFeeLamports, MAX_U64);
    const prioFeeParsed = out.priorityFeeLamports === undefined ? 0n : parseBoundedUintStr(out.priorityFeeLamports, MAX_U64);
    const jitoRawVal = out.jitoTipLamports === undefined
      ? "0"
      : (typeof out.jitoTipLamports === "number" && Number.isSafeInteger(out.jitoTipLamports) && out.jitoTipLamports >= 0 ? String(out.jitoTipLamports) : out.jitoTipLamports);
    const jitoParsed = parseBoundedUintStr(jitoRawVal, MAX_U64);
    const selfWrapRawVal = out.selfWsolWrapLamports === undefined || out.selfWsolWrapLamports === null
      ? "0"
      : (typeof out.selfWsolWrapLamports === "number" && Number.isSafeInteger(out.selfWsolWrapLamports) && out.selfWsolWrapLamports >= 0 ? String(out.selfWsolWrapLamports) : out.selfWsolWrapLamports);
    const selfWrapParsed = parseBoundedUintStr(selfWrapRawVal, MAX_U64);
    const malformedOutflow =
      simDeltaMalformed ||
      solOutParsed === null ||
      sigFeeParsed === null ||
      prioFeeParsed === null ||
      jitoParsed === null ||
      selfWrapParsed === null ||
      !Array.isArray(out.unknownPrograms) ||
      out.unknownPrograms.some((p) => typeof p !== "string") ||
      !Array.isArray(out.recipients) ||
      out.recipients.some((r) => typeof r !== "string") ||
      (out.mevTipRecipients !== undefined && (!Array.isArray(out.mevTipRecipients) || out.mevTipRecipients.some((r) => typeof r !== "string"))) ||
      (out.opaqueDexInstructions !== undefined && !Array.isArray(out.opaqueDexInstructions)) ||
      (out.decodedDexSwaps !== undefined && !Array.isArray(out.decodedDexSwaps)) ||
      (out.tokenTransfers !== undefined && !Array.isArray(out.tokenTransfers)) ||
      (out.accountCreations !== undefined && (!Array.isArray(out.accountCreations) || out.accountCreations.some((c) => !isPlainObj(c) || (c.walletOwner !== null && c.walletOwner !== undefined && typeof c.walletOwner !== "string")))) ||
      (out.tokenCloses !== undefined && (!Array.isArray(out.tokenCloses) || out.tokenCloses.some((c) => !isPlainObj(c) || (c.destination !== null && c.destination !== undefined && typeof c.destination !== "string")))) ||
      !unparsedValid ||
      (out.unresolvedAltRefs !== undefined && (!Number.isInteger(out.unresolvedAltRefs) || out.unresolvedAltRefs < 0));

    if (malformedOutflow) {
      deny("MALFORMED_OUTFLOW", "firewall", "decodedOutflow contains missing, out-of-range, or non-canonical fields (fail-closed).", "canonical decimal strings & arrays", "malformed");
    } else {
      // v2.3.1 V231-03: In static mode (!simDelta?.evaluated), charge conservative minimum rent for signer-funded ATA creations
      let staticTpRentLam = 0n;
      let staticSelfRentLam = 0n;
      if (!simDelta?.evaluated && Array.isArray(out.accountCreations) && out.accountCreations.length > 0) {
        const feePayerAddr = out.feePayer || txReport.feePayer || null;
        for (const c of out.accountCreations) {
          if (!c || !c.payer) continue;
          const isT22 = c.tokenProgram === "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
          const estRent = isT22 ? 15_144_960n : 2_039_280n;
          if (c.walletOwner && c.walletOwner !== c.payer) {
            staticTpRentLam += estRent;
          } else if (!feePayerAddr || c.walletOwner === feePayerAddr) {
            staticSelfRentLam += estRent;
          }
        }
      }
      const thirdPartyRentLam = simDelta?.evaluated ? thirdPartyRentParsed : staticTpRentLam;
      const totalProvenRentLam = simDelta?.evaluated ? totalProvenRentParsed : (staticTpRentLam + staticSelfRentLam);

      const rawWireSolOutLam = solOutParsed;
      const rawSolOutLam = rawWireSolOutLam + thirdPartyRentLam;
      const sigFeeLam = sigFeeParsed;
      prioLam = prioFeeParsed;
      feeLam = sigFeeLam + prioLam;
      jitoTipLam = jitoParsed;
      // out.solOutLamports already includes MEV/Jito tips decoded in-tx; only add uncounted excess if synthetic report omits it from solOutLamports
      const uncountedJitoLam = jitoTipLam > rawWireSolOutLam ? jitoTipLam - rawWireSolOutLam : 0n;
      const ownProvenRentLam = totalProvenRentLam > thirdPartyRentLam ? totalProvenRentLam - thirdPartyRentLam : 0n;
      uncountedJitoLamOut = uncountedJitoLam;
      ownProvenRentLamOut = ownProvenRentLam;

      // GUARD-2: Count SOL outflow + priority fees (+ any uncounted Jito tip) toward daily SOL cap without double-counting!
      solOutLam = rawSolOutLam;
      const dailyBudgetSolLam = solOutLam + prioLam + uncountedJitoLam;
      const effectiveSolSpendLam = solOutLam + feeLam + uncountedJitoLam;
      projectedLam = spentLam + dailyBudgetSolLam;

      if (Number(out.unresolvedAltRefs || 0) > 0) {
        deny("UNRESOLVED_ALT_ACCOUNTS", "firewall", `Transaction references ${out.unresolvedAltRefs} unresolved v0 Address Lookup Table account(s).`, 0, out.unresolvedAltRefs);
      }
      const unparsedCount = Array.isArray(out.unparsedSystemOpcodes) ? out.unparsedSystemOpcodes.length : Number(out.unparsedSystemOpcodes || 0);
      if (unparsedCount > 0) {
        deny("UNPARSED_SYSTEM_OPCODE", "firewall", `Transaction contains ${unparsedCount} unparsed/malformed System instruction(s).`, 0, unparsedCount);
      }

      const opaqueDex = Array.isArray(out.opaqueDexInstructions) ? out.opaqueDexInstructions : [];
      if (policy.blockOpaqueDex && opaqueDex.length > 0) {
        deny("OPAQUE_DEX_INSTRUCTION", "blockOpaqueDex", `Transaction invokes ${opaqueDex.length} undecoded/opaque trusted DEX instruction(s) (fail-closed).`, 0, opaqueDex.length);
      }

      // Token transfer accounting (EV-28: NO 10^10 raw cliff — fail closed on unresolved mint or unpriced token!)
      let totalUnpricedTokenRaw = 0n;
      for (const tt of (Array.isArray(out.tokenTransfers) ? out.tokenTransfers : [])) {
        const rawBig = isPlainObj(tt) ? parseBoundedUintStr(tt.amountRaw, MAX_U128) : null;
        const badTt = !isPlainObj(tt) ||
          rawBig === null ||
          (tt.isSelfTransfer !== undefined && typeof tt.isSelfTransfer !== "boolean") ||
          (tt.mint !== undefined && tt.mint !== null && typeof tt.mint !== "string");
        if (badTt) {
          deny("MALFORMED_OUTFLOW", "maxUsdPerTx", "Malformed tokenTransfers entry (non-boolean isSelfTransfer, invalid mint, or out-of-range amountRaw).", "canonical tokenTransfer", "malformed");
          continue;
        }
        const feeBig = tt.feeRaw !== undefined && tt.feeRaw !== null ? parseBoundedUintStr(tt.feeRaw, MAX_U128) : 0n;
        if (feeBig === null) {
          deny("MALFORMED_OUTFLOW", "maxUsdPerTx", "Malformed tokenTransfers.feeRaw.", "canonical uint", "malformed");
          continue;
        }
        const effectiveRawBig = tt.isSelfTransfer === true
          ? (tt.kind === "Token2022::TransferCheckedWithFee" && tt.source && tt.destination && tt.source !== tt.destination ? feeBig : 0n)
          : rawBig;
        if (effectiveRawBig === 0n) continue;

        if (tt.mint && policy.mintAllowlist.length > 0 && !policy.mintAllowlist.includes(tt.mint)) {
          deny("MINT_NOT_ALLOWLISTED", "mintAllowlist", `Token transfer mint ${shortAddr(tt.mint)} is not on mintAllowlist.`, policy.mintAllowlist.length, tt.mint);
        }
        if (!tt.mint || tt.decimals == null) {
          if (policy.mintAllowlist.length > 0) {
            deny("MINT_NOT_ALLOWLISTED", "mintAllowlist", "Plain SPL Transfer omits mint address; cannot verify against mintAllowlist.", policy.mintAllowlist.length, "unknown-mint");
          }
          unpricedTokenCount++;
          totalUnpricedTokenRaw += effectiveRawBig;
          deny("UNRESOLVED_TOKEN_MINT", "maxUsdPerTx", `External SPL Transfer of ${effectiveRawBig.toString()} raw units omits mint/decimals (use TransferChecked or resolve account metadata).`, "resolved mint + decimals", "unresolved");
          continue;
        }
        if (!Number.isInteger(tt.decimals) || tt.decimals < 0 || tt.decimals > 18) {
          deny("MALFORMED_OUTFLOW", "maxUsdPerTx", `Token transfer decimals (${safeValStr(tt.decimals)}) outside 0..18 USD valuation domain.`, "0..18", safeValStr(tt.decimals));
          continue;
        }
        const policyTokenPrice = allowCallerPrices && Object.hasOwn(policy.tokenPrices, tt.mint) ? policy.tokenPrices[tt.mint] : null;
        const trustedPrice = GATE_STABLE_MINTS.has(tt.mint)
          ? 1
          : tt.mint === GATE_WSOL_MINT
            ? effectiveSolUsdPrice
            : (Object.hasOwn(trustedTokenPrices, tt.mint) ? trustedTokenPrices[tt.mint] : policyTokenPrice);
        const untrustedPrice = allowCallerPrices && Object.hasOwn(sessionPrices, tt.mint) ? sessionPrices[tt.mint] : null;

        if (trustedPrice !== null) {
          pricesUsed[tt.mint] = trustedPrice;
          tokenOutflowUsdMicro += tokenRawToUsdMicro(effectiveRawBig, tt.decimals, trustedPrice);
        } else {
          if (untrustedPrice !== null) {
            // Untrusted session price can tighten USD cap upward, NEVER waive EV-28 UNPRICED_TOKEN_OUTFLOW!
            pricesUsed[tt.mint] = untrustedPrice;
            tokenOutflowUsdMicro += tokenRawToUsdMicro(effectiveRawBig, tt.decimals, untrustedPrice);
          }
          unpricedTokenCount++;
          totalUnpricedTokenRaw += effectiveRawBig;
          deny("UNPRICED_TOKEN_OUTFLOW", "maxUsdPerTx", `External token transfer of ${effectiveRawBig.toString()} raw units (${shortAddr(tt.mint)}) has no trusted USD price.`, "trusted USD price", tt.mint);
        }
      }

      // DEX Swap accounting & destination ownership enforcement (EV-01!)
      const dexSwaps = Array.isArray(out.decodedDexSwaps) ? out.decodedDexSwaps : [];
      const selfWsolWrapLam = selfWrapParsed;
      let wsolCreditLam = selfWsolWrapLam;
      let totalUnpricedDexInRaw = 0n;

      for (const ds of dexSwaps) {
        const inBig = isPlainObj(ds) ? parseBoundedUintStr(ds.inAmountRaw, MAX_U128) : null;
        const badBoolFlags = (
          (ds?.destOwnerVerified !== undefined && typeof ds.destOwnerVerified !== "boolean") ||
          (ds?.destOwnerMismatch !== undefined && typeof ds.destOwnerMismatch !== "boolean") ||
          (ds?.dynamicInput !== undefined && typeof ds.dynamicInput !== "boolean") ||
          (ds?.action !== undefined && typeof ds.action !== "string") ||
          (ds?.destinationAccount !== undefined && ds.destinationAccount !== null && typeof ds.destinationAccount !== "string") ||
          (ds?.sourceAccount !== undefined && ds.sourceAccount !== null && typeof ds.sourceAccount !== "string") ||
          (ds?.inputMint !== undefined && ds.inputMint !== null && typeof ds.inputMint !== "string") ||
          (ds?.outputMint !== undefined && ds.outputMint !== null && typeof ds.outputMint !== "string")
        );
        if (!isPlainObj(ds) || badBoolFlags || inBig === null || !Array.isArray(ds.accounts) || ds.accounts.length === 0) {
          deny("MALFORMED_OUTFLOW", "maxUsdPerTx", "Malformed decodedDexSwaps entry (missing/out-of-range inAmountRaw, invalid strings/accounts, or non-boolean flags).", "canonical decodedDexSwap", "malformed");
          continue;
        }
        const destAcct = ds.destinationAccount || null;

        // 1. Destination ownership verification (EV-01 C-01!)
        if (ds.destOwnerMismatch === true) {
          deny("DEX_DESTINATION_THIRD_PARTY", "requireVerifiedDexDestination", `DEX swap (${ds.action}) routes output to a third-party owned account (${shortAddr(destAcct || "?")}).`, "authority-owned destination", destAcct || "third-party");
        } else if (
          policy.requireVerifiedDexDestination &&
          ds.destOwnerVerified !== true &&
          !(destAcct && policy.recipientAllowlist.includes(destAcct))
        ) {
          deny("DEX_DESTINATION_UNVERIFIED", "requireVerifiedDexDestination", `DEX swap (${ds.action}) destination owner could not be verified offline or via simulation.`, "verified self-ATA", destAcct || "unverified");
        }

        // 2. Allowlists for DEX swaps
        if (policy.recipientAllowlist.length > 0) {
          if (ds.destOwnerVerified !== true && (!destAcct || !policy.recipientAllowlist.includes(destAcct))) {
            deny("DEX_SWAP_RECIPIENT_UNVERIFIED", "recipientAllowlist", `DEX swap (${ds.action}) destination ${shortAddr(destAcct || "unknown")} is not verified or allowlisted.`, policy.recipientAllowlist.length, destAcct || "unknown");
          } else if (destAcct && ds.destOwnerVerified !== true && !policy.recipientAllowlist.includes(destAcct)) {
            deny("RECIPIENT_NOT_ALLOWLISTED", "recipientAllowlist", `DEX swap destination ${shortAddr(destAcct)} is not on recipientAllowlist.`, policy.recipientAllowlist.length, destAcct);
          }
        }
        if (policy.mintAllowlist.length > 0) {
          const inM = ds.inputMint || null;
          const outM = ds.outputMint || null;
          if (!inM || !outM) {
            deny("DEX_SWAP_MINT_UNVERIFIED", "mintAllowlist", `DEX swap (${ds.action}) cannot verify both input & output mints against mintAllowlist.`, policy.mintAllowlist.length, `${inM || "?"}->${outM || "?"}`);
          } else if (!policy.mintAllowlist.includes(inM) || !policy.mintAllowlist.includes(outM)) {
            deny("MINT_NOT_ALLOWLISTED", "mintAllowlist", `DEX swap mint pair (${shortAddr(inM)} -> ${shortAddr(outM)}) includes non-allowlisted mint.`, policy.mintAllowlist.length, `${inM}->${outM}`);
          }
        }

        // 3. DEX USD valuation & aggregate unpriced cap (EV-01 C-02 + dynamic TokenLedger unconditionally denied!)
        if (ds.dynamicInput === true) {
          unpricedDexSwapCount++;
          if (inBig > 0n) totalUnpricedDexInRaw += inBig;
          deny("DYNAMIC_INPUT_DEX_SWAP", "maxUsdPerTx", `DEX swap (${ds.action}) uses dynamic ledger input without a wire-bounded amount (fail-closed).`, "bounded wire input", "dynamicInput=true");
          continue;
        }
        // W4-20: Only server-trusted trustedTokenAccounts can supply mint/decimals outside wire truth — untrusted session.tokenAccounts NEVER waives UNPRICED_DEX_SWAP_BLOCKED!
        const trustedMeta = ds.sourceAccount && Object.hasOwn(trustedTokenAccounts, ds.sourceAccount) ? trustedTokenAccounts[ds.sourceAccount] : null;
        const inMint = ds.inputMint || (isPlainObj(trustedMeta) ? trustedMeta.mint : null) || null;
        const canonicalDec = inMint && GATE_STABLE_MINTS.has(inMint) ? 6 : (inMint === GATE_WSOL_MINT ? 9 : null);
        const inDec = canonicalDec !== null
          ? canonicalDec
          : (Number.isInteger(ds.inputDecimals) && ds.inputDecimals >= 0 && ds.inputDecimals <= 18
            ? ds.inputDecimals
            : (Number.isInteger(trustedMeta?.decimals) && trustedMeta.decimals >= 0 && trustedMeta.decimals <= 18 ? trustedMeta.decimals : null));

        const policyDexPrice = inMint && allowCallerPrices && Object.hasOwn(policy.tokenPrices, inMint) ? policy.tokenPrices[inMint] : null;
        const trustedDexPrice = inMint
          ? (GATE_STABLE_MINTS.has(inMint)
              ? 1
              : inMint === GATE_WSOL_MINT
                ? effectiveSolUsdPrice
                : (Object.hasOwn(trustedTokenPrices, inMint) ? trustedTokenPrices[inMint] : policyDexPrice))
          : null;

        if (inMint && inDec !== null && inDec >= 0 && inDec <= 18 && trustedDexPrice !== null) {
          pricesUsed[inMint] = trustedDexPrice;
          let effInBig = inBig;
          // Deduct same-tx self WSOL wrap already counted in solOutLam to prevent double-counting
          if (inMint === GATE_WSOL_MINT && wsolCreditLam > 0n) {
            const deduct = effInBig < wsolCreditLam ? effInBig : wsolCreditLam;
            effInBig -= deduct;
            wsolCreditLam -= deduct;
          }
          if (effInBig > 0n) {
            dexOutflowUsdMicro += tokenRawToUsdMicro(effInBig, inDec, trustedDexPrice);
          }
        } else {
          unpricedDexSwapCount++;
          totalUnpricedDexInRaw += inBig;
        }
      }

      // Exact micro-USD valuation covering native SOL + fees + SPL tokens + DEX swaps (EV-05: UNCONDITIONAL!)
      const solUsdMicro = solLamportsToUsdMicro(effectiveSolSpendLam, effectiveSolUsdPrice);
      const pricedTxUsdMicro = solUsdMicro + tokenOutflowUsdMicro + dexOutflowUsdMicro;
      // W4-20: Subtract current tx priced USD FIRST before computing conservative raw cap & charge conservative debit when allowUnpricedDexSwaps=true!
      const remTxUsdMicro = maxUsdPerTxMicro > pricedTxUsdMicro ? maxUsdPerTxMicro - pricedTxUsdMicro : 0n;
      const remDailyAfterPriced = dailyUsdCapMicro > (spentTodayUsdMicro + pricedTxUsdMicro) ? dailyUsdCapMicro - (spentTodayUsdMicro + pricedTxUsdMicro) : 0n;
      const effUsdLimitMicro = remTxUsdMicro < remDailyAfterPriced ? remTxUsdMicro : remDailyAfterPriced;
      const conservativeRawCap = effUsdLimitMicro > 0n ? effUsdLimitMicro : 1n;
      if (totalUnpricedDexInRaw > 0n && totalUnpricedDexInRaw >= conservativeRawCap) {
        deny("UNPRICED_LARGE_DEX_SWAP", "maxUsdPerTx", `Aggregate unpriced DEX input (${totalUnpricedDexInRaw.toString()} raw units across ${unpricedDexSwapCount} swap(s)) exceeds remaining conservative cap (${conservativeRawCap.toString()}).`, conservativeRawCap.toString(), totalUnpricedDexInRaw.toString());
      }
      if (unpricedDexSwapCount > 0 && !policy.allowUnpricedDexSwaps) {
        deny("UNPRICED_DEX_SWAP_BLOCKED", "maxUsdPerTx", `${unpricedDexSwapCount} DEX swap(s) lack verified input mint/USD pricing (fail-closed).`, "priced DEX swap", `${unpricedDexSwapCount} unpriced`);
        notEvaluated.push({ code: "UNPRICED_DEX_USD", count: unpricedDexSwapCount });
      }
      if (totalUnpricedTokenRaw > 0n && totalUnpricedTokenRaw >= conservativeRawCap && !violations.some((v) => v.code === "UNRESOLVED_TOKEN_MINT" || v.code === "UNPRICED_TOKEN_OUTFLOW")) {
        deny("UNPRICED_LARGE_TOKEN_OUTFLOW", "maxUsdPerTx", `Aggregate unpriced token outflow (${totalUnpricedTokenRaw.toString()} raw units) exceeds conservative policy cap.`, conservativeRawCap.toString(), totalUnpricedTokenRaw.toString());
      }
      // Conservative micro-USD debit for allowed unpriced DEX swaps (prevents unbounded cross-tx spend under allowUnpricedDexSwaps=true!)
      const unpricedDexConservativeUsdMicro = policy.allowUnpricedDexSwaps && totalUnpricedDexInRaw > 0n ? totalUnpricedDexInRaw : 0n;
      txTotalUsdMicro = pricedTxUsdMicro + unpricedDexConservativeUsdMicro;
      const projectedUsdMicro = spentTodayUsdMicro + txTotalUsdMicro;

      // Enforce USD caps unconditionally (fixes EV-05 native SOL USD bypass & zero-cap fail-closed!)
      if (txTotalUsdMicro > maxUsdPerTxMicro) {
        deny("MAX_USD_PER_TX", "maxUsdPerTx", `Total transaction outflow ($${microToUsd(txTotalUsdMicro).toFixed(2)}) exceeds maxUsdPerTx ($${policy.maxUsdPerTx}).`, policy.maxUsdPerTx, microToUsd(txTotalUsdMicro));
      }
      if (projectedUsdMicro > dailyUsdCapMicro) {
        deny("DAILY_USD_CAP_EXCEEDED", "dailyUsdCap", `Projected daily USD outflow ($${microToUsd(projectedUsdMicro).toFixed(2)}) exceeds dailyUsdCap ($${policy.dailyUsdCap}).`, policy.dailyUsdCap, microToUsd(projectedUsdMicro));
      }

      // Enforce SOL limits
      if (solOutLam > maxTxLam) {
        deny("MAX_SOL_PER_TX", "maxSolPerTx", `Decoded SOL outflow (${lamportsToSol(solOutLam)} SOL) exceeds maxSolPerTx (${policy.maxSolPerTx} SOL).`, policy.maxSolPerTx, lamportsToSol(solOutLam));
      }
      if (projectedLam > capLam) {
        deny("DAILY_SOL_CAP_EXCEEDED", "dailySolCap", `Projected daily spend (${lamportsToSol(projectedLam)} SOL) exceeds dailySolCap (${policy.dailySolCap} SOL).`, policy.dailySolCap, lamportsToSol(projectedLam));
      }
      if (balanceLam !== null) {
        const projectedBalanceLam = balanceLam - effectiveSolSpendLam - ownProvenRentLam;
        if (projectedBalanceLam < floorLam) {
          deny("RESERVE_FLOOR_BREACHED", "minReserveFloorSol", `Post-tx balance (${lamportsToSol(projectedBalanceLam)} SOL) drops below minReserveFloorSol (${policy.minReserveFloorSol} SOL).`, policy.minReserveFloorSol, lamportsToSol(projectedBalanceLam));
        }
      } else if (floorLam > 0n) {
        deny("RESERVE_BALANCE_UNKNOWN", "minReserveFloorSol", "walletSolBalance is required when minReserveFloorSol > 0 (fail-closed).", policy.minReserveFloorSol, "unknown");
      }

      // Priority fee & Jito / MEV tip enforcement (GUARD-2)
      if (prioLam > maxPrioLam) {
        deny("MAX_PRIORITY_FEE", "maxPriorityFeeLamports", `ComputeBudget priority fee (${prioLam.toString()} lamports) exceeds cap (${policy.maxPriorityFeeLamports}).`, policy.maxPriorityFeeLamports, Number(prioLam));
      }
      if (!policy.allowKnownMevTips && jitoTipLam > 0n) {
        deny("MEV_TIP_DISALLOWED", "allowKnownMevTips", `MEV/Jito tip (${jitoTipLam.toString()} lamports) is disallowed by policy.allowKnownMevTips=false.`, false, Number(jitoTipLam));
      }
      if (jitoTipLam > maxJitoTipLam) {
        deny("MAX_JITO_TIP", "maxJitoTipLamports", `MEV/Jito tip (${jitoTipLam.toString()} lamports) exceeds maxJitoTipLamports (${policy.maxJitoTipLamports}).`, policy.maxJitoTipLamports, Number(jitoTipLam));
      }
      if (prioLam + jitoTipLam > maxPrioLam + maxJitoTipLam) {
        deny("MAX_EFFECTIVE_FEE", "maxPriorityFeeLamports", `Combined priority fee + MEV tip (${(prioLam + jitoTipLam).toString()} lamports) exceeds fee budget.`, Number(maxPrioLam + maxJitoTipLam), Number(prioLam + jitoTipLam));
      }

      if (policy.blockUnknownPrograms && out.unknownPrograms.length > 0) {
        deny("UNKNOWN_PROGRAM", "blockUnknownPrograms", `Transaction invokes ${out.unknownPrograms.length} non-allowlisted program(s): ${out.unknownPrograms.map(shortAddr).join(", ")}.`, 0, out.unknownPrograms.length);
      }

      const extraRecips = [];
      for (const c of Array.isArray(out.accountCreations) ? out.accountCreations : []) {
        if (c && c.walletOwner && c.payer && c.walletOwner !== c.payer) extraRecips.push(c.walletOwner);
      }
      const allRecips = [...new Set([...out.recipients, ...extraRecips])];
      const mevSolRecipients = new Set(Array.isArray(out.mevTipRecipients) ? out.mevTipRecipients : []);
      const nonMevRecipients = allRecips.filter((r) => !(policy.allowKnownMevTips && MEV_TIP_ACCOUNTS.has(r) && mevSolRecipients.has(r) && jitoTipLam <= maxJitoTipLam));
      if (policy.recipientAllowlist.length > 0) {
        const unlisted = nonMevRecipients.filter((r) => !policy.recipientAllowlist.includes(r));
        if (unlisted.length > 0) {
          deny("RECIPIENT_NOT_ALLOWLISTED", "recipientAllowlist", `Transfer recipient(s) not on the allowlist: ${unlisted.map(shortAddr).join(", ")}.`, policy.recipientAllowlist.length, unlisted.length);
        }
      } else if (policy.requireRecipientAllowlist && nonMevRecipients.length > 0) {
        deny("RECIPIENT_ALLOWLIST_REQUIRED", "recipientAllowlist", `Fail-closed default policy denies external outflow to ${nonMevRecipients.map(shortAddr).join(", ")} until recipientAllowlist is explicitly configured.`, "non-empty recipientAllowlist", nonMevRecipients.length);
      }
    }

    const allowlistVerifiedOutflow = Boolean(
      isAllowlistSolCandidate &&
      violations.length === 0 &&
      Boolean(boundRawTxSha256 && boundMessageSha256 && Array.isArray(txReport.accountKeys) && txReport.accountKeys.length > 0)
    );
    if (violations.length === 0 && !allowlistVerifiedOutflow && (firewallVerdict !== "SAFE" || txReport.allowSign !== true)) {
      warnings.push({ code: "FIREWALL_WARN", message: `Pre-sign firewall verdict ${firewallVerdict} (${findingIds.join(", ") || "no rule id"}) requires human review before signing.` });
    }
  }

  const decision = violations.length > 0 ? "DENY" : warnings.length > 0 ? "WARN" : "ALLOW";
  const allowSign = decision === "ALLOW";
  const remainingLam = capLam - (allowSign ? projectedLam : spentLam);
  const projectedUsdMicroFinal = spentTodayUsdMicro + txTotalUsdMicro;
  const remainingUsdMicro = dailyUsdCapMicro - (allowSign ? projectedUsdMicroFinal : spentTodayUsdMicro);

  return {
    decision,
    decisionLabel: decision === "DENY" ? "POLICY_DENY" : decision === "WARN" ? "POLICY_WARN" : "POLICY_ALLOW",
    allowSign,
    killSwitchActive: effectiveKillSwitch,
    violations,
    warnings,
    notEvaluated,
    firewallVerdict,
    firewallFindingIds: findingIds,
    txSolOut: lamportsToSol(solOutLam),
    txSolOutLamports: solOutLam.toString(),
    txFeeLamports: feeLam.toString(),
    txBudgetFeeLamports: (prioLam + uncountedJitoLamOut).toString(),
    txOwnRentLamports: ownProvenRentLamOut.toString(),
    txJitoTipLamports: jitoTipLam.toString(),
    txTotalUsd: microToUsd(txTotalUsdMicro),
    txTotalUsdMicro: txTotalUsdMicro.toString(),
    dexOutflowUsd: microToUsd(dexOutflowUsdMicro),
    unpricedDexSwapCount,
    unpricedTokenCount,
    txTotalUsdComplete: unpricedDexSwapCount === 0 && unpricedTokenCount === 0,
    effectiveSolUsdPrice,
    priceSource,
    pricesUsed,
    spentTodaySol: lamportsToSol(spentLam),
    spentTodayLamports: spentLam.toString(),
    spentTodayUsd: microToUsd(spentTodayUsdMicro),
    projectedDailySpendSol: lamportsToSol(projectedLam),
    projectedDailySpendUsd: microToUsd(projectedUsdMicroFinal),
    remainingDailySol: lamportsToSol(remainingLam > 0n ? remainingLam : 0n),
    remainingDailyUsd: microToUsd(remainingUsdMicro > 0n ? remainingUsdMicro : 0n),
    walletSolBalance: balanceLam === null ? null : lamportsToSol(balanceLam),
    projectedWalletBalanceSol: balanceLam === null || !out ? null : lamportsToSol(balanceLam - solOutLam - feeLam - uncountedJitoLamOut - ownProvenRentLamOut),
    recipients: Array.isArray(out?.recipients) ? out.recipients.filter((r) => typeof r === "string") : [],
    boundRawTxSha256,
    boundMessageSha256,
    boundFirewallDigest,
    rawTxBindingVerified,
    sessionSeq
  };
}

export function agentPolicyDigestInput(core, policy) {
  return {
    digestVersion: 2,
    schema: AGENT_POLICY_SCHEMA,
    policy,
    decision: core.decision,
    allowSign: core.allowSign,
    violationCodes: core.violations.map((v) => v.code),
    warningCodes: core.warnings.map((w) => w.code),
    firewallVerdict: core.firewallVerdict,
    firewallFindingIds: core.firewallFindingIds,
    txSolOutLamports: core.txSolOutLamports,
    txFeeLamports: core.txFeeLamports,
    txBudgetFeeLamports: core.txBudgetFeeLamports,
    spentTodaySol: core.spentTodaySol,
    txTotalUsd: core.txTotalUsd,
    spentTodayUsd: core.spentTodayUsd,
    projectedDailySpendUsd: core.projectedDailySpendUsd,
    effectiveSolUsdPrice: core.effectiveSolUsdPrice,
    priceSource: core.priceSource,
    pricesUsed: core.pricesUsed,
    walletSolBalance: core.walletSolBalance,
    projectedWalletBalanceSol: core.projectedWalletBalanceSol,
    recipients: core.recipients,
    boundRawTxSha256: core.boundRawTxSha256,
    boundMessageSha256: core.boundMessageSha256,
    boundFirewallDigest: core.boundFirewallDigest
  };
}

export function evaluateAgentPolicyGate(txReport, policyConfig = {}, sessionState = {}, options = {}) {
  const policy = normalizeAgentPolicy(policyConfig);
  const core = evaluateAgentPolicyCore(txReport, policy, sessionState, options);
  let policyDigest;
  try {
    policyDigest = sha256Hex(canonicalJson(agentPolicyDigestInput(core, policy)));
  } catch {
    const finOr = (v, fb = 0) => (typeof v === "number" && Number.isFinite(v) ? v : fb);
    core.decision = "DENY";
    core.decisionLabel = "POLICY_DENY";
    core.allowSign = false;
    core.recipients = [];
    core.firewallFindingIds = [];
    core.pricesUsed = {};
    core.txSolOut = finOr(core.txSolOut, 0);
    core.txTotalUsd = finOr(core.txTotalUsd, 0);
    core.dexOutflowUsd = finOr(core.dexOutflowUsd, 0);
    core.spentTodaySol = finOr(core.spentTodaySol, 0);
    core.spentTodayUsd = finOr(core.spentTodayUsd, 0);
    core.projectedDailySpendSol = finOr(core.projectedDailySpendSol, 0);
    core.projectedDailySpendUsd = finOr(core.projectedDailySpendUsd, 0);
    core.remainingDailySol = finOr(core.remainingDailySol, 0);
    core.remainingDailyUsd = finOr(core.remainingDailyUsd, 0);
    core.walletSolBalance = core.walletSolBalance === null ? null : finOr(core.walletSolBalance, null);
    core.projectedWalletBalanceSol = core.projectedWalletBalanceSol === null ? null : finOr(core.projectedWalletBalanceSol, null);
    core.effectiveSolUsdPrice = finOr(core.effectiveSolUsdPrice, GATE_DEFAULT_SOL_USD);
    core.violations.push({
      code: "MALFORMED_OUTFLOW",
      rule: "firewall",
      message: "Firewall report contained non-canonical or non-finite values during policy digest computation (fail-closed).",
      limit: "canonical finite report",
      actual: "malformed"
    });
    policyDigest = sha256Hex(canonicalJson(agentPolicyDigestInput(core, policy)));
  }
  return {
    schema: AGENT_POLICY_SCHEMA,
    advisoryOnly: true,
    enforcementMode: "client-signer-gate",
    onChainEnforcement: false,
    digestIntegrity: "unkeyed-checksum",
    digestKeyed: false,
    decision: core.decision,
    decisionLabel: core.decisionLabel,
    allowSign: core.allowSign,
    killSwitchActive: core.killSwitchActive,
    violations: core.violations,
    warnings: core.warnings,
    notEvaluated: core.notEvaluated,
    firewallVerdict: core.firewallVerdict,
    firewallFindingIds: core.firewallFindingIds,
    txSolOut: core.txSolOut,
    txSolOutLamports: core.txSolOutLamports,
    txFeeLamports: core.txFeeLamports,
    txBudgetFeeLamports: core.txBudgetFeeLamports,
    txOwnRentLamports: core.txOwnRentLamports,
    txJitoTipLamports: core.txJitoTipLamports,
    txTotalUsd: core.txTotalUsd,
    txTotalUsdMicro: core.txTotalUsdMicro,
    dexOutflowUsd: core.dexOutflowUsd,
    unpricedDexSwapCount: core.unpricedDexSwapCount,
    unpricedTokenCount: core.unpricedTokenCount,
    txTotalUsdComplete: core.txTotalUsdComplete,
    effectiveSolUsdPrice: core.effectiveSolUsdPrice,
    priceSource: core.priceSource,
    pricesUsed: core.pricesUsed,
    spentTodaySol: core.spentTodaySol,
    spentTodayLamports: core.spentTodayLamports,
    spentTodayUsd: core.spentTodayUsd,
    projectedDailySpendSol: core.projectedDailySpendSol,
    projectedDailySpendUsd: core.projectedDailySpendUsd,
    remainingDailySol: core.remainingDailySol,
    remainingDailyUsd: core.remainingDailyUsd,
    walletSolBalance: core.walletSolBalance,
    projectedWalletBalanceSol: core.projectedWalletBalanceSol,
    recipients: core.recipients,
    boundRawTxSha256: core.boundRawTxSha256,
    boundMessageSha256: core.boundMessageSha256,
    boundFirewallDigest: core.boundFirewallDigest,
    rawTxBindingVerified: core.rawTxBindingVerified,
    sessionSeq: core.sessionSeq,
    policy,
    policyDigest
  };
}

export function applyGateToSession(sessionState = {}, gate, nowIso = null) {
  if (sessionState === null || (sessionState !== undefined && !isPlainObj(sessionState))) {
    throw new AgentPolicyInputError("sessionState must be a plain object");
  }
  const st = sessionState || {};
  const fkSt = findForbiddenKey(st);
  if (fkSt) throw new AgentPolicyInputError(`Forbidden key "${fkSt}" in sessionState`);
  const todayUtc = parseTodayUtcFromIso(nowIso);
  let rolledOver = false;
  if (st.utcDay !== undefined && st.utcDay !== null && st.utcDay !== "") {
    if (!isValidCalendarUtcDay(st.utcDay)) {
      throw new AgentPolicyInputError(`Invalid sessionState.utcDay "${safeValStr(st.utcDay)}" (expected valid YYYY-MM-DD)`);
    }
    if (st.utcDay > todayUtc) {
      throw new AgentPolicyInputError(`Future sessionState.utcDay "${safeValStr(st.utcDay)}" > "${todayUtc}" rejected`);
    }
    rolledOver = st.utcDay < todayUtc;
  }

  let storedSpentLam = 0n;
  if (st.spentTodayLamports !== undefined && st.spentTodayLamports !== null && st.spentTodayLamports !== "") {
    const lamStr = typeof st.spentTodayLamports === "string" ? st.spentTodayLamports : (typeof st.spentTodayLamports === "number" && Number.isSafeInteger(st.spentTodayLamports) && st.spentTodayLamports >= 0 ? String(st.spentTodayLamports) : "");
    if (!isDecimalUintStr(lamStr) || BigInt(lamStr) > MAX_POLICY_LAMPORTS) {
      throw new AgentPolicyInputError("sessionState.spentTodayLamports must be a valid decimal integer string");
    }
    storedSpentLam = BigInt(lamStr);
    if (st.spentTodaySol === "") {
      throw new AgentPolicyInputError("sessionState.spentTodaySol cannot be blank alongside spentTodayLamports");
    } else if (st.spentTodaySol !== undefined && st.spentTodaySol !== null) {
      const p = parseSessionNum(st.spentTodaySol, { min: 0, max: MAX_POLICY_SOL });
      if (!p.ok || (solToLamports(p.value) !== storedSpentLam && p.value !== lamportsToSol(storedSpentLam))) {
        throw new AgentPolicyInputError("sessionState.spentTodaySol disagrees with spentTodayLamports");
      }
    }
  } else if (st.spentTodaySol !== undefined && st.spentTodaySol !== null && st.spentTodaySol !== "") {
    const p = parseSessionNum(st.spentTodaySol, { min: 0, max: MAX_POLICY_SOL });
    if (!p.ok) throw new AgentPolicyInputError("sessionState.spentTodaySol must be a finite non-negative number");
    storedSpentLam = solToLamports(p.value);
  }

  let storedSpentUsdMicro = 0n;
  if (st.spentTodayUsdMicro !== undefined && st.spentTodayUsdMicro !== null && st.spentTodayUsdMicro !== "") {
    const usdStr = typeof st.spentTodayUsdMicro === "string" ? st.spentTodayUsdMicro : (typeof st.spentTodayUsdMicro === "number" && Number.isSafeInteger(st.spentTodayUsdMicro) && st.spentTodayUsdMicro >= 0 ? String(st.spentTodayUsdMicro) : "");
    if (!isDecimalUintStr(usdStr) || BigInt(usdStr) > MAX_POLICY_USD_MICRO) {
      throw new AgentPolicyInputError("sessionState.spentTodayUsdMicro must be a valid decimal integer string");
    }
    storedSpentUsdMicro = BigInt(usdStr);
    if (st.spentTodayUsd === "") {
      throw new AgentPolicyInputError("sessionState.spentTodayUsd cannot be blank alongside spentTodayUsdMicro");
    } else if (st.spentTodayUsd !== undefined && st.spentTodayUsd !== null) {
      const p = parseSessionNum(st.spentTodayUsd, { min: 0, max: MAX_POLICY_USD });
      if (!p.ok || (usdToMicro(p.value) !== storedSpentUsdMicro && p.value !== microToUsd(storedSpentUsdMicro))) {
        throw new AgentPolicyInputError("sessionState.spentTodayUsd disagrees with spentTodayUsdMicro");
      }
    }
  } else if (st.spentTodayUsd !== undefined && st.spentTodayUsd !== null && st.spentTodayUsd !== "") {
    const p = parseSessionNum(st.spentTodayUsd, { min: 0, max: MAX_POLICY_USD });
    if (!p.ok) throw new AgentPolicyInputError("sessionState.spentTodayUsd must be a finite non-negative number");
    storedSpentUsdMicro = usdToMicro(p.value);
  }

  let normBal = null;
  if (st.walletSolBalance !== undefined && st.walletSolBalance !== null && st.walletSolBalance !== "") {
    const p = parseSessionNum(st.walletSolBalance, { min: 0, max: MAX_POLICY_SOL });
    if (!p.ok) throw new AgentPolicyInputError("sessionState.walletSolBalance must be a finite non-negative number");
    normBal = lamportsToSol(solToLamports(p.value));
  }

  let normSolUsd = null;
  if (st.solUsdPrice !== undefined && st.solUsdPrice !== null && st.solUsdPrice !== "") {
    const p = parseSessionNum(st.solUsdPrice, { min: MIN_SOL_USD_PRICE, max: 1e7, exclusiveMax: true });
    if (!p.ok) throw new AgentPolicyInputError("sessionState.solUsdPrice must be in [1, 1e7)");
    normSolUsd = p.value;
  }
  const normPrices = normalizePriceMap(st.prices, "sessionState.prices", { throwOnError: true }).map;
  const normTokenAccounts = normalizeTokenAccountsMap(st.tokenAccounts, "sessionState.tokenAccounts", { throwOnError: true }).map;
  if (st.sessionSeq !== undefined && st.sessionSeq !== null && !isSafeSeq(st.sessionSeq)) {
    throw new AgentPolicyInputError("sessionState.sessionSeq must be a safe non-negative integer");
  }
  const seq = isSafeSeq(st.sessionSeq) ? st.sessionSeq : 0;
  if (st.killSwitchActive !== undefined && st.killSwitchActive !== null && typeof st.killSwitchActive !== "boolean") {
    throw new AgentPolicyInputError("sessionState.killSwitchActive must be a boolean");
  }
  const ks = Boolean(st.killSwitchActive);

  // Verify incoming sessionDigest before rollover/apply (W4-21/W4-22: reject ANY non-string sessionDigest!)
  const hasIncomingChain = seq > 0 || (st.prevSessionDigest !== undefined && st.prevSessionDigest !== null && st.prevSessionDigest !== "") || (st.lastPolicyDigest !== undefined && st.lastPolicyDigest !== null && st.lastPolicyDigest !== "");
  if (st.sessionDigest === "" || ((st.sessionDigest === undefined || st.sessionDigest === null) && hasIncomingChain)) {
    throw new AgentPolicyInputError("Missing or blank sessionState.sessionDigest on hash-chained session");
  }
  if (st.sessionDigest !== undefined && st.sessionDigest !== null) {
    if (!isValidCalendarUtcDay(st.utcDay)) {
      throw new AgentPolicyInputError("Hash-chained sessionState must carry a valid explicit utcDay (YYYY-MM-DD)");
    }
    if (typeof st.sessionDigest !== "string" || !/^[0-9a-f]{64}$/.test(st.sessionDigest)) {
      throw new AgentPolicyInputError("sessionState.sessionDigest must be a valid 64-hex SHA-256 string");
    }
    if (st.prevSessionDigest !== undefined && st.prevSessionDigest !== null && (typeof st.prevSessionDigest !== "string" || !/^[0-9a-f]{64}$/.test(st.prevSessionDigest))) {
      throw new AgentPolicyInputError("sessionState.prevSessionDigest must be a valid 64-hex SHA-256 string");
    }
    if (st.lastPolicyDigest !== undefined && st.lastPolicyDigest !== null && (typeof st.lastPolicyDigest !== "string" || !/^[0-9a-f]{64}$/.test(st.lastPolicyDigest))) {
      throw new AgentPolicyInputError("sessionState.lastPolicyDigest must be null or a valid 64-hex SHA-256 string");
    }
    const prevD = typeof st.prevSessionDigest === "string" ? st.prevSessionDigest : "0".repeat(64);
    let expectedIncoming;
    try {
      expectedIncoming = sha256Hex(canonicalJson(agentSessionDigestInput({
        prevDigest: prevD,
        utcDay: st.utcDay,
        spentTodayLamports: storedSpentLam.toString(),
        spentTodaySol: lamportsToSol(storedSpentLam),
        spentTodayUsd: microToUsd(storedSpentUsdMicro),
        spentTodayUsdMicro: storedSpentUsdMicro.toString(),
        walletSolBalance: normBal,
        solUsdPrice: normSolUsd,
        prices: normPrices,
        tokenAccounts: normTokenAccounts,
        sessionSeq: seq,
        killSwitchActive: ks,
        policyDigest: st.lastPolicyDigest ?? null
      })));
    } catch (err) {
      throw new AgentPolicyInputError(`Incoming sessionState contains non-canonical payload: ${err.message}`);
    }
    if (st.sessionDigest !== expectedIncoming) {
      throw new AgentPolicyInputError("Incoming sessionState.sessionDigest mismatch (tampered session cannot be advanced or rolled over)");
    }
  }

  if (gate !== undefined && gate !== null) {
    if (!isPlainObj(gate)) {
      throw new AgentPolicyInputError("gate must be a plain object");
    }
    const fkGate = findForbiddenKeyDeep(gate);
    if (fkGate) throw new AgentPolicyInputError(`Forbidden key "${fkGate}" in gate`);
  }

  const spentLam = rolledOver ? 0n : storedSpentLam;
  let spentUsdMicro = rolledOver ? 0n : storedSpentUsdMicro;
  if (!rolledOver && spentLam > 0n) {
    if (spentUsdMicro === 0n) {
      const floorSolUsd = (typeof gate?.effectiveSolUsdPrice === "number" && Number.isFinite(gate.effectiveSolUsdPrice) && gate.effectiveSolUsdPrice >= MIN_SOL_USD_PRICE && gate.effectiveSolUsdPrice < 1e7)
        ? gate.effectiveSolUsdPrice
        : (normSolUsd ?? GATE_DEFAULT_SOL_USD);
      spentUsdMicro = solLamportsToUsdMicro(spentLam, floorSolUsd);
    } else {
      const minFloor = solLamportsToUsdMicro(spentLam, MIN_SOL_USD_PRICE);
      if (minFloor > spentUsdMicro) spentUsdMicro = minFloor;
    }
  }

  if (!gate || gate.allowSign !== true) {
    if (typeof st.sessionDigest === "string" && /^[0-9a-f]{64}$/.test(st.sessionDigest)) {
      if (!rolledOver) return deepCloneSessionMaps(st);
      if (seq >= Number.MAX_SAFE_INTEGER - 1) {
        throw new AgentPolicyInputError("sessionState.sessionSeq overflow (cannot advance beyond MAX_SAFE_INTEGER - 1)");
      }
      const prevDigest = st.sessionDigest;
      const nextSeq = seq + 1;
      const nextRoll = {
        ...st,
        utcDay: todayUtc,
        spentTodayLamports: "0",
        spentTodaySol: 0,
        spentTodayUsd: 0,
        spentTodayUsdMicro: "0",
        walletSolBalance: normBal,
        sessionSeq: nextSeq,
        killSwitchActive: ks,
        prevSessionDigest: prevDigest,
        lastPolicyDigest: null
      };
      if (normSolUsd !== null) nextRoll.solUsdPrice = normSolUsd;
      if (Object.keys(normPrices).length > 0) nextRoll.prices = normPrices;
      if (Object.keys(normTokenAccounts).length > 0) nextRoll.tokenAccounts = normTokenAccounts;
      nextRoll.sessionDigest = sha256Hex(canonicalJson(agentSessionDigestInput({
        prevDigest,
        utcDay: todayUtc,
        spentTodayLamports: "0",
        spentTodaySol: 0,
        spentTodayUsd: 0,
        spentTodayUsdMicro: "0",
        walletSolBalance: normBal,
        solUsdPrice: normSolUsd,
        prices: normPrices,
        tokenAccounts: normTokenAccounts,
        sessionSeq: nextSeq,
        killSwitchActive: ks,
        policyDigest: null
      })));
      return nextRoll;
    }
    return { ...st, utcDay: todayUtc, spentTodayLamports: spentLam.toString(), spentTodaySol: lamportsToSol(spentLam), spentTodayUsd: microToUsd(spentUsdMicro), spentTodayUsdMicro: spentUsdMicro.toString() };
  }

  if (seq >= Number.MAX_SAFE_INTEGER - 1) {
    throw new AgentPolicyInputError("sessionState.sessionSeq overflow (cannot advance beyond MAX_SAFE_INTEGER - 1)");
  }
  if (gate.policyDigest !== undefined && gate.policyDigest !== null && (typeof gate.policyDigest !== "string" || !/^[0-9a-f]{64}$/.test(gate.policyDigest))) {
    throw new AgentPolicyInputError("gate.policyDigest must be null/undefined or a valid 64-hex SHA-256 string");
  }
  const parseGateUintField = (val, label, maxBig) => {
    if (val === undefined || val === null) return null;
    const rawStr = typeof val === "string" ? val : (typeof val === "number" && Number.isSafeInteger(val) && val >= 0 ? String(val) : null);
    const parsed = rawStr !== null ? parseBoundedUintStr(rawStr, maxBig) : null;
    if (parsed === null) throw new AgentPolicyInputError(`Invalid gate.${label} "${safeValStr(val)}"`);
    return parsed;
  };
  // Exact BigInt lamports & BigInt micro-USD accumulation (strict validation — never silent 0 fallback on corrupted gate!)
  let addOutLam = parseGateUintField(gate.txSolOutLamports, "txSolOutLamports", MAX_POLICY_LAMPORTS);
  if (addOutLam === null) {
    addOutLam = gate.txSolOut === undefined || gate.txSolOut === null ? 0n : solToLamports(gate.txSolOut);
  }
  const addFeeLam = parseGateUintField(gate.txBudgetFeeLamports, "txBudgetFeeLamports", MAX_POLICY_LAMPORTS) ?? 0n;
  const nextSpentLam = spentLam + addOutLam + addFeeLam;
  if (nextSpentLam > MAX_POLICY_LAMPORTS) {
    throw new AgentPolicyInputError("Accumulated spentTodayLamports exceeds safe session cap");
  }
  const nextSpentSol = lamportsToSol(nextSpentLam);

  let addUsdMicro = parseGateUintField(gate.txTotalUsdMicro, "txTotalUsdMicro", MAX_POLICY_USD_MICRO);
  if (addUsdMicro === null) {
    addUsdMicro = gate.txTotalUsd === undefined || gate.txTotalUsd === null ? 0n : usdToMicro(gate.txTotalUsd);
  }
  const nextSpentUsdMicro = spentUsdMicro + addUsdMicro;
  if (nextSpentUsdMicro > MAX_POLICY_USD_MICRO) {
    throw new AgentPolicyInputError("Accumulated spentTodayUsdMicro exceeds safe session cap");
  }
  const nextSpentUsd = microToUsd(nextSpentUsdMicro);

  // Decrement walletSolBalance incrementally (never clobber concurrent reservations with stale snapshot!)
  const addTotalFeeLam = parseGateUintField(gate.txFeeLamports, "txFeeLamports", MAX_POLICY_LAMPORTS) ?? addFeeLam;
  const addOwnRentLam = parseGateUintField(gate.txOwnRentLamports, "txOwnRentLamports", MAX_POLICY_LAMPORTS) ?? 0n;
  const parsedJitoLam = parseGateUintField(gate.txJitoTipLamports, "txJitoTipLamports", MAX_POLICY_LAMPORTS) ?? 0n;
  const addUncountedJitoLam = parsedJitoLam > addOutLam ? parsedJitoLam - addOutLam : 0n;
  let nextBal = normBal;
  if (normBal !== null) {
    const balLam = solToLamports(normBal);
    const debitLam = addOutLam + addTotalFeeLam + addUncountedJitoLam + addOwnRentLam;
    if (debitLam > 0n) {
      nextBal = lamportsToSol(balLam > debitLam ? balLam - debitLam : 0n);
    }
  }

  const prevDigest = typeof st.sessionDigest === "string" && /^[0-9a-f]{64}$/.test(st.sessionDigest) ? st.sessionDigest : "0".repeat(64);
  const lastPolicyDigest = gate.policyDigest ?? null;
  const nextSeq = seq + 1;

  const next = {
    ...st,
    utcDay: todayUtc,
    spentTodayLamports: nextSpentLam.toString(),
    spentTodaySol: nextSpentSol,
    spentTodayUsd: nextSpentUsd,
    spentTodayUsdMicro: nextSpentUsdMicro.toString(),
    sessionSeq: nextSeq,
    killSwitchActive: ks,
    prevSessionDigest: prevDigest,
    lastPolicyDigest
  };
  if (nextBal !== null) next.walletSolBalance = nextBal;
  if (normSolUsd !== null) next.solUsdPrice = normSolUsd;
  if (Object.keys(normPrices).length > 0) next.prices = { ...normPrices };
  if (Object.keys(normTokenAccounts).length > 0) next.tokenAccounts = deepCloneSessionMaps({ tokenAccounts: normTokenAccounts }).tokenAccounts;

  next.sessionDigest = sha256Hex(canonicalJson(agentSessionDigestInput({
    prevDigest,
    utcDay: todayUtc,
    spentTodayLamports: nextSpentLam.toString(),
    spentTodaySol: nextSpentSol,
    spentTodayUsd: nextSpentUsd,
    spentTodayUsdMicro: nextSpentUsdMicro.toString(),
    walletSolBalance: nextBal,
    solUsdPrice: normSolUsd,
    prices: normPrices,
    tokenAccounts: normTokenAccounts,
    sessionSeq: nextSeq,
    killSwitchActive: ks,
    policyDigest: lastPolicyDigest
  })));
  return next;
}

/**
 * GUARD-4: In-memory atomic multi-tx reservation coordinator (defeats concurrent Promise.all double-spend races).
 */
export function createSessionReservationManager(initialSession = {}, managerOpts = {}) {
  let state = isPlainObj(initialSession) ? deepCloneSessionMaps(initialSession) : initialSession;
  const pending = new Map();
  const seenTxHashes = new Set();
  const committedTxHashes = new Set();
  const mOpts = isPlainObj(managerOpts) ? managerOpts : {};
  const clockFn = typeof mOpts.clockFn === "function" ? mOpts.clockFn : () => Date.now();
  const useTrustedClock = mOpts.useTrustedClock === true;
  const trustCallerNowIso = mOpts.trustCallerNowIso === true;
  const maxForwardSkewMs = typeof mOpts.maxForwardSkewMs === "number" && Number.isFinite(mOpts.maxForwardSkewMs) && mOpts.maxForwardSkewMs >= 0
    ? mOpts.maxForwardSkewMs
    : 5 * 60 * 1000;
  let lastNowMs = 0;
  let nextReservationSeq = 0;
  let anchorWallMs = null;
  let anchorCallerTsMs = null;
  let killSwitchReason = null;
  let maxSeenUtcDay = isPlainObj(initialSession) && isValidCalendarUtcDay(initialSession.utcDay) ? initialSession.utcDay : null;
  let lockChain = Promise.resolve();

  const latchKillSwitchState = (active, reason = null) => {
    const nextKs = Boolean(active);
    killSwitchReason = nextKs ? (typeof reason === "string" && reason.trim() ? reason.trim().slice(0, 200) : "operator_kill_switch") : null;
    if (!isPlainObj(state)) return;
    if (typeof state.sessionDigest === "string" && /^[0-9a-f]{64}$/.test(state.sessionDigest)) {
      const todayUtc = isValidCalendarUtcDay(state.utcDay) ? state.utcDay : new Date(clockFn()).toISOString().slice(0, 10);
      const integrity = validateBaseState(state, todayUtc);
      if (integrity.ok) {
        const prevDigest = state.sessionDigest;
        const nextSeq = (isSafeSeq(state.sessionSeq) ? state.sessionSeq : 0) + 1;
        const pm = normalizePriceMap(state.prices, "session.prices", { throwOnError: false }).map;
        const tam = normalizeTokenAccountsMap(state.tokenAccounts, "session.tokenAccounts", { throwOnError: false }).map;
        const nextState = {
          ...deepCloneSessionMaps(state),
          utcDay: state.utcDay || todayUtc,
          sessionSeq: nextSeq,
          killSwitchActive: nextKs,
          prevSessionDigest: prevDigest,
          lastPolicyDigest: null
        };
        nextState.sessionDigest = sha256Hex(canonicalJson(agentSessionDigestInput({
          prevDigest,
          utcDay: nextState.utcDay,
          spentTodayLamports: integrity.storedLam.toString(),
          spentTodaySol: lamportsToSol(integrity.storedLam),
          spentTodayUsd: microToUsd(integrity.storedUsdMicro),
          spentTodayUsdMicro: integrity.storedUsdMicro.toString(),
          walletSolBalance: integrity.balLam === null ? null : lamportsToSol(integrity.balLam),
          solUsdPrice: integrity.normSolUsd,
          prices: pm,
          tokenAccounts: tam,
          sessionSeq: nextSeq,
          killSwitchActive: nextKs,
          policyDigest: null
        })));
        state = deepCloneSessionMaps(nextState);
        return;
      }
    }
    state = { ...deepCloneSessionMaps(state), killSwitchActive: nextKs };
  };

  const withLock = (fn) => {
    const run = lockChain.then(fn, fn);
    lockChain = run.catch(() => {});
    return run;
  };

  const expireStale = (nowMs) => {
    for (const [id, r] of pending.entries()) {
      if (nowMs > r.expiresAtMs) {
        pending.delete(id);
        for (const rk of (r.replayKeys || (r.txHash ? [r.txHash] : []))) {
          if (!committedTxHashes.has(rk)) seenTxHashes.delete(rk);
        }
      }
    }
  };

  const validateBaseState = (st, todayUtc) => {
    if (!isPlainObj(st)) {
      return { ok: false, code: "MALFORMED_SESSION", message: "Reservation manager state must be a plain object." };
    }
    if (st.utcDay !== undefined && st.utcDay !== null && st.utcDay !== "") {
      if (!isValidCalendarUtcDay(st.utcDay) || st.utcDay > todayUtc) {
        return { ok: false, code: "MALFORMED_SESSION", message: `Invalid or future session.utcDay "${safeValStr(st.utcDay)}".` };
      }
    }
    let storedLam = 0n;
    const hasLam = st.spentTodayLamports !== undefined && st.spentTodayLamports !== null && st.spentTodayLamports !== "";
    if (findForbiddenKey(st)) {
      return { ok: false, code: "MALFORMED_SESSION", message: `Forbidden prototype key "${findForbiddenKey(st)}" in session.` };
    }
    if (hasLam) {
      const lamStr = typeof st.spentTodayLamports === "string" ? st.spentTodayLamports : (typeof st.spentTodayLamports === "number" && Number.isSafeInteger(st.spentTodayLamports) && st.spentTodayLamports >= 0 ? String(st.spentTodayLamports) : "");
      if (!isDecimalUintStr(lamStr) || BigInt(lamStr) > MAX_POLICY_LAMPORTS) {
        return { ok: false, code: "MALFORMED_SESSION", message: `Invalid spentTodayLamports "${safeValStr(st.spentTodayLamports)}".` };
      }
      storedLam = BigInt(lamStr);
      const pSol = parseSessionNum(st.spentTodaySol, { min: 0, max: MAX_POLICY_SOL });
      if (st.spentTodaySol === "" || (pSol.present && (!pSol.ok || (solToLamports(pSol.value) !== storedLam && pSol.value !== lamportsToSol(storedLam))))) {
        return { ok: false, code: "SESSION_DIGEST_TAMPERED", message: "spentTodaySol disagrees with spentTodayLamports." };
      }
    } else {
      const pSol = parseSessionNum(st.spentTodaySol, { min: 0, max: MAX_POLICY_SOL });
      if (pSol.present) {
        if (!pSol.ok) return { ok: false, code: "MALFORMED_SESSION", message: `Invalid spentTodaySol "${safeValStr(st.spentTodaySol)}".` };
        storedLam = solToLamports(pSol.value);
      }
    }

    let storedUsdMicro = 0n;
    const hasUsdMicro = st.spentTodayUsdMicro !== undefined && st.spentTodayUsdMicro !== null && st.spentTodayUsdMicro !== "";
    if (hasUsdMicro) {
      const usdStr = typeof st.spentTodayUsdMicro === "string" ? st.spentTodayUsdMicro : (typeof st.spentTodayUsdMicro === "number" && Number.isSafeInteger(st.spentTodayUsdMicro) && st.spentTodayUsdMicro >= 0 ? String(st.spentTodayUsdMicro) : "");
      if (!isDecimalUintStr(usdStr) || BigInt(usdStr) > MAX_POLICY_USD_MICRO) {
        return { ok: false, code: "MALFORMED_SESSION", message: `Invalid spentTodayUsdMicro "${safeValStr(st.spentTodayUsdMicro)}".` };
      }
      storedUsdMicro = BigInt(usdStr);
      const pUsd = parseSessionNum(st.spentTodayUsd, { min: 0, max: MAX_POLICY_USD });
      if (st.spentTodayUsd === "" || (pUsd.present && (!pUsd.ok || (usdToMicro(pUsd.value) !== storedUsdMicro && pUsd.value !== microToUsd(storedUsdMicro))))) {
        return { ok: false, code: "SESSION_DIGEST_TAMPERED", message: "spentTodayUsd disagrees with spentTodayUsdMicro." };
      }
    } else {
      const pUsd = parseSessionNum(st.spentTodayUsd, { min: 0, max: MAX_POLICY_USD });
      if (pUsd.present) {
        if (!pUsd.ok) return { ok: false, code: "MALFORMED_SESSION", message: `Invalid spentTodayUsd "${safeValStr(st.spentTodayUsd)}".` };
        storedUsdMicro = usdToMicro(pUsd.value);
      }
    }

    let balLam = null;
    const pBal = parseSessionNum(st.walletSolBalance, { min: 0, max: MAX_POLICY_SOL });
    if (pBal.present) {
      if (!pBal.ok) return { ok: false, code: "MALFORMED_SESSION", message: `Invalid walletSolBalance "${safeValStr(st.walletSolBalance)}".` };
      balLam = solToLamports(pBal.value);
    }

    let normSolUsd = null;
    if (st.solUsdPrice !== undefined && st.solUsdPrice !== null && st.solUsdPrice !== "") {
      const pSolUsd = parseSessionNum(st.solUsdPrice, { min: MIN_SOL_USD_PRICE, max: 1e7, exclusiveMax: true });
      if (!pSolUsd.ok) return { ok: false, code: "MALFORMED_SESSION", message: `Invalid solUsdPrice "${safeValStr(st.solUsdPrice)}".` };
      normSolUsd = pSolUsd.value;
    }

    const pm = normalizePriceMap(st.prices, "session.prices", { throwOnError: false });
    if (!pm.ok) return { ok: false, code: "MALFORMED_SESSION", message: `Invalid session.prices: ${pm.error}` };
    const tam = normalizeTokenAccountsMap(st.tokenAccounts, "session.tokenAccounts", { throwOnError: false });
    if (!tam.ok) return { ok: false, code: "MALFORMED_SESSION", message: `Invalid session.tokenAccounts: ${tam.error}` };

    if (st.sessionSeq !== undefined && st.sessionSeq !== null && !isSafeSeq(st.sessionSeq)) {
      return { ok: false, code: "MALFORMED_SESSION", message: "Invalid sessionSeq." };
    }
    const seq = isSafeSeq(st.sessionSeq) ? st.sessionSeq : 0;
    if (st.killSwitchActive !== undefined && st.killSwitchActive !== null && typeof st.killSwitchActive !== "boolean") {
      return { ok: false, code: "MALFORMED_SESSION", message: "killSwitchActive must be a boolean." };
    }
    const ks = Boolean(st.killSwitchActive);
    const hasChain = seq > 0 || (st.prevSessionDigest !== undefined && st.prevSessionDigest !== null && st.prevSessionDigest !== "") || (st.lastPolicyDigest !== undefined && st.lastPolicyDigest !== null && st.lastPolicyDigest !== "");
    if (st.sessionDigest === "" || ((st.sessionDigest === undefined || st.sessionDigest === null) && hasChain)) {
      return { ok: false, code: "SESSION_DIGEST_TAMPERED", message: "Missing or blank sessionDigest on hash-chained session." };
    }
    if (st.sessionDigest !== undefined && st.sessionDigest !== null) {
      if (!isValidCalendarUtcDay(st.utcDay)) {
        return { ok: false, code: "SESSION_DIGEST_TAMPERED", message: "Hash-chained session missing explicit valid utcDay." };
      }
      if (typeof st.sessionDigest !== "string" || !/^[0-9a-f]{64}$/.test(st.sessionDigest)) {
        return { ok: false, code: "SESSION_DIGEST_TAMPERED", message: "Malformed non-string or non-hex sessionDigest." };
      }
      if (st.prevSessionDigest !== undefined && st.prevSessionDigest !== null && (typeof st.prevSessionDigest !== "string" || !/^[0-9a-f]{64}$/.test(st.prevSessionDigest))) {
        return { ok: false, code: "SESSION_DIGEST_TAMPERED", message: "Malformed prevSessionDigest format." };
      }
      if (st.lastPolicyDigest !== undefined && st.lastPolicyDigest !== null && (typeof st.lastPolicyDigest !== "string" || !/^[0-9a-f]{64}$/.test(st.lastPolicyDigest))) {
        return { ok: false, code: "SESSION_DIGEST_TAMPERED", message: "Malformed lastPolicyDigest format." };
      }
      const prevDig = typeof st.prevSessionDigest === "string" ? st.prevSessionDigest : "0".repeat(64);
      let expected;
      try {
        expected = sha256Hex(canonicalJson(agentSessionDigestInput({
          prevDigest: prevDig,
          utcDay: st.utcDay || todayUtc,
          spentTodayLamports: storedLam.toString(),
          spentTodaySol: lamportsToSol(storedLam),
          spentTodayUsd: microToUsd(storedUsdMicro),
          spentTodayUsdMicro: storedUsdMicro.toString(),
          walletSolBalance: balLam === null ? null : lamportsToSol(balLam),
          solUsdPrice: normSolUsd,
          prices: pm.map,
          tokenAccounts: tam.map,
          sessionSeq: seq,
          killSwitchActive: ks,
          policyDigest: st.lastPolicyDigest ?? null
        })));
      } catch (err) {
        return { ok: false, code: "SESSION_DIGEST_TAMPERED", message: `Session canonicalization failed: ${err.message}` };
      }
      if (st.sessionDigest !== expected) {
        return { ok: false, code: "SESSION_DIGEST_TAMPERED", message: "Session digest mismatch in reservation manager (tampered state rejected)." };
      }
    }
    return { ok: true, storedLam, storedUsdMicro, balLam, normSolUsd };
  };

  return {
    getState: () => ({
      ...(isPlainObj(state) ? deepCloneSessionMaps(state) : {}),
      ...(killSwitchReason ? { killSwitchReason } : {}),
      pendingReservationCount: pending.size
    }),
    evaluateAndReserve(txReport, policyConfig = {}, reserveOpts = {}) {
      const ro = isPlainObj(reserveOpts) ? reserveOpts : {};
      const baseOptions = isPlainObj(ro.options) ? ro.options : {};
      const { nowMs = clockFn(), ttlMs = 60_000, nowIso = null } = ro;
      // TX-01: Forward rawTxBase64 / resolvedAltKeys / tokenAccountMeta / expected hash bindings from top-level reserveOpts!
      const forwardedGateOpts = {
        ...baseOptions,
        ...(ro.rawTxBase64 !== undefined ? { rawTxBase64: ro.rawTxBase64 } : {}),
        ...(ro.resolvedAltKeys !== undefined ? { resolvedAltKeys: ro.resolvedAltKeys } : {}),
        ...(ro.tokenAccountMeta !== undefined ? { tokenAccountMeta: ro.tokenAccountMeta } : {}),
        ...(ro.expectedRawTxSha256 !== undefined ? { expectedRawTxSha256: ro.expectedRawTxSha256 } : {}),
        ...(ro.expectedMessageSha256 !== undefined ? { expectedMessageSha256: ro.expectedMessageSha256 } : {})
      };
      return withLock(() => {
        if (typeof nowMs !== "number" || !Number.isFinite(nowMs) || nowMs < 0 || nowMs > MAX_SAFE_NOW_MS) {
          throw new AgentPolicyInputError(`Invalid reservation nowMs "${safeValStr(nowMs)}" (expected finite number in [0, ${MAX_SAFE_NOW_MS}])`);
        }
        if (typeof ttlMs !== "number" || !Number.isFinite(ttlMs) || ttlMs <= 0 || ttlMs > 86_400_000) {
          throw new AgentPolicyInputError(`Invalid reservation ttlMs "${safeValStr(ttlMs)}" (expected finite positive number <= 86400000)`);
        }
        if (nowMs > lastNowMs) lastNowMs = nowMs;
        expireStale(nowMs);
        // TX-08: Latch kill switch onto persistent session state before any early-deny check so an emergency halt never fails to persist.
        const policyKillSwitchRequested = isPlainObj(policyConfig) && policyConfig.killSwitchActive === true;
        if (policyKillSwitchRequested && isPlainObj(state) && state.killSwitchActive !== true) {
          latchKillSwitchState(true, "policy_kill_switch_latched");
        }
        const killSwitchViolationIfActive = () =>
          (policyKillSwitchRequested || (isPlainObj(state) && state.killSwitchActive === true))
            ? [{ code: "KILL_SWITCH_ACTIVE", rule: "killSwitchActive", message: "Emergency kill switch is active — all autonomous signing is halted.", limit: false, actual: true }]
            : [];
        const wallMs = clockFn();
        const trustedTodayUtc = new Date(wallMs).toISOString().slice(0, 10);
        // TX-02 + Stage-1A BLOCKER 3: Trusted monotonic clock defense blocking forward, backward, midnight-straddle & backdate-then-omit daily-cap resets.
        const callerNowIso = useTrustedClock ? null : (nowIso ?? baseOptions?.nowIso ?? null);
        const effNowIso = callerNowIso !== null ? callerNowIso : new Date(wallMs).toISOString();
        const todayUtc = parseTodayUtcFromIso(effNowIso);
        if (maxSeenUtcDay && todayUtc < maxSeenUtcDay) {
          return {
            decision: "DENY",
            decisionLabel: "POLICY_DENY",
            allowSign: false,
            reservationId: null,
            violations: [
              ...killSwitchViolationIfActive(),
              { code: "MALFORMED_SESSION", rule: "session", message: `Pre-commit UTC clock rollback rejected (${todayUtc} < ${maxSeenUtcDay}).`, limit: `>= ${maxSeenUtcDay}`, actual: todayUtc }
            ]
          };
        }
        if (callerNowIso !== null && !trustCallerNowIso) {
          if (todayUtc > trustedTodayUtc) {
            return {
              decision: "DENY",
              decisionLabel: "POLICY_DENY",
              allowSign: false,
              reservationId: null,
              violations: [
                ...killSwitchViolationIfActive(),
                { code: "CLOCK_FORWARD_SKEW_REJECTED", rule: "session", message: `Caller-supplied future UTC day (${todayUtc} > trusted ${trustedTodayUtc}) rejected fail-closed.`, limit: `<= ${trustedTodayUtc}`, actual: todayUtc }
              ]
            };
          }
          if (todayUtc < trustedTodayUtc) {
            return {
              decision: "DENY",
              decisionLabel: "POLICY_DENY",
              allowSign: false,
              reservationId: null,
              violations: [
                ...killSwitchViolationIfActive(),
                { code: "CLOCK_SKEW_REJECTED", rule: "session", message: `Caller-supplied past UTC day (${todayUtc} < trusted ${trustedTodayUtc}) rejected fail-closed to prevent backdate-then-rollover daily-cap reset.`, limit: `== ${trustedTodayUtc}`, actual: todayUtc }
              ]
            };
          }
          const callerTsMs = Date.parse(effNowIso);
          if (Math.abs(callerTsMs - wallMs) > maxForwardSkewMs) {
            const skewCode = callerTsMs > wallMs ? "CLOCK_FORWARD_SKEW_REJECTED" : "CLOCK_SKEW_REJECTED";
            return {
              decision: "DENY",
              decisionLabel: "POLICY_DENY",
              allowSign: false,
              reservationId: null,
              violations: [
                ...killSwitchViolationIfActive(),
                { code: skewCode, rule: "session", message: `Caller-supplied nowIso skewed ${Math.round(Math.abs(callerTsMs - wallMs) / 1000)}s from trusted wall clock — rejected fail-closed.`, limit: `<= ${Math.round(maxForwardSkewMs / 1000)}s skew`, actual: effNowIso }
              ]
            };
          }
          if (anchorCallerTsMs !== null && anchorWallMs !== null) {
            const elapsedWall = Math.max(0, wallMs - anchorWallMs);
            if (callerTsMs > anchorCallerTsMs + elapsedWall + maxForwardSkewMs) {
              return {
                decision: "DENY",
                decisionLabel: "POLICY_DENY",
                allowSign: false,
                reservationId: null,
                violations: [
                  ...killSwitchViolationIfActive(),
                  { code: "CLOCK_FORWARD_SKEW_REJECTED", rule: "session", message: `Caller-supplied nowIso jumped ${Math.round((callerTsMs - (anchorCallerTsMs + elapsedWall)) / 1000)}s ahead of elapsed monotonic wall time — daily cap rollover manipulation rejected fail-closed.`, limit: `<= ${Math.round(maxForwardSkewMs / 1000)}s skew`, actual: effNowIso }
                ]
              };
            }
          } else {
            anchorWallMs = wallMs;
            anchorCallerTsMs = callerTsMs;
          }
        }
        const integrity = validateBaseState(state, todayUtc);
        if (!integrity.ok) {
          return {
            decision: "DENY",
            decisionLabel: "POLICY_DENY",
            allowSign: false,
            reservationId: null,
            violations: [{ code: integrity.code, rule: "session", message: integrity.message, limit: "valid session", actual: "tampered/malformed" }]
          };
        }
        const rawTxH = typeof txReport?.rawTxSha256 === "string" && txReport.rawTxSha256 ? txReport.rawTxSha256 : null;
        const rawMsgH = typeof txReport?.messageSha256 === "string" && txReport.messageSha256 ? txReport.messageSha256 : null;
        const rawFwD = typeof txReport?.firewallDigest === "string" && txReport.firewallDigest ? txReport.firewallDigest : null;
        const txHash = rawTxH || rawMsgH || rawFwD || null;
        const preReplayKeys = [];
        if (rawTxH) preReplayKeys.push(`raw:${rawTxH}`);
        if (rawMsgH) preReplayKeys.push(`msg:${rawMsgH}`);
        if (rawFwD) preReplayKeys.push(`fw:${rawFwD}`);
        const hitPreReplay = preReplayKeys.find((k) => seenTxHashes.has(k));
        if (hitPreReplay) {
          return {
            decision: "DENY",
            decisionLabel: "POLICY_DENY",
            allowSign: false,
            reservationId: null,
            violations: [{ code: "TX_REPLAY_DETECTED", rule: "session", message: "Identical transaction or signed message hash was already committed or reserved.", limit: "unique txHash/messageSha256", actual: hitPreReplay.slice(0, 20) }]
          };
        }
        let reservedLam = 0n;
        let reservedUsdMicro = 0n;
        let reservedWalletDebitLam = 0n;
        for (const r of pending.values()) {
          if (r.utcDay === todayUtc) {
            reservedLam += r.lamports;
            reservedUsdMicro += r.usdMicro;
          }
          reservedWalletDebitLam += r.walletDebitLamports;
        }
        const normPolForFloor = normalizeAgentPolicy(policyConfig);
        // TX-08: Latch kill switch onto persistent session state when triggered via policyConfig.
        if (normPolForFloor.killSwitchActive && state.killSwitchActive !== true) {
          latchKillSwitchState(true, "policy_kill_switch_latched");
        }
        const { effectiveSolUsdPrice: floorSolUsd } = resolveEffectiveSolUsdPrice(normPolForFloor, integrity.normSolUsd, {
          allowCallerPrices: baseOptions?.allowCallerPrices !== false,
          trustedPrices: isPlainObj(baseOptions?.trustedPrices) ? baseOptions.trustedPrices : null
        });
        const stateRolledOver = Boolean(state.utcDay && state.utcDay < todayUtc);
        const baseSpentLam = stateRolledOver ? 0n : integrity.storedLam;
        let baseSpentUsdMicro = stateRolledOver ? 0n : integrity.storedUsdMicro;
        if (!stateRolledOver && baseSpentLam > 0n && baseSpentUsdMicro === 0n) {
          baseSpentUsdMicro = solLamportsToUsdMicro(baseSpentLam, floorSolUsd);
        }
        const effBalSol = integrity.balLam === null
          ? state.walletSolBalance
          : lamportsToSol(integrity.balLam > reservedWalletDebitLam ? integrity.balLam - reservedWalletDebitLam : 0n);
        const effSession = {
          ...state,
          utcDay: todayUtc,
          spentTodayLamports: (baseSpentLam + reservedLam).toString(),
          spentTodaySol: lamportsToSol(baseSpentLam + reservedLam),
          spentTodayUsd: microToUsd(baseSpentUsdMicro + reservedUsdMicro),
          spentTodayUsdMicro: (baseSpentUsdMicro + reservedUsdMicro).toString(),
          walletSolBalance: effBalSol,
          sessionSeq: 0,
          sessionDigest: undefined,
          prevSessionDigest: undefined,
          lastPolicyDigest: undefined
        };
        const gate = evaluateAgentPolicyGate(txReport, policyConfig, effSession, { ...forwardedGateOpts, nowIso: effNowIso });
        if (!gate.allowSign) return { ...gate, reservationId: null };
        const replayKeySet = new Set(preReplayKeys);
        if (typeof gate.boundRawTxSha256 === "string" && gate.boundRawTxSha256) replayKeySet.add(`raw:${gate.boundRawTxSha256}`);
        if (typeof gate.boundMessageSha256 === "string" && gate.boundMessageSha256) replayKeySet.add(`msg:${gate.boundMessageSha256}`);
        if (typeof gate.boundFirewallDigest === "string" && gate.boundFirewallDigest) replayKeySet.add(`fw:${gate.boundFirewallDigest}`);
        const replayKeys = [...replayKeySet];
        const effTxHash = txHash || gate.boundRawTxSha256 || gate.boundMessageSha256 || gate.boundFirewallDigest || null;
        if (!effTxHash || replayKeys.length === 0) {
          return {
            ...gate,
            decision: "DENY",
            decisionLabel: "POLICY_DENY",
            allowSign: false,
            reservationId: null,
            violations: [...(gate.violations || []), { code: "TX_HASH_MISSING", rule: "session", message: "Approved reservation requires rawTxSha256, messageSha256, or firewallDigest for replay protection (fail-closed).", limit: "64-hex hash", actual: "null" }]
          };
        }
        const hitPostReplay = replayKeys.find((k) => seenTxHashes.has(k));
        if (hitPostReplay) {
          return {
            ...gate,
            decision: "DENY",
            decisionLabel: "POLICY_DENY",
            allowSign: false,
            reservationId: null,
            violations: [...(gate.violations || []), { code: "TX_REPLAY_DETECTED", rule: "session", message: "Identical transaction or signed message hash was already committed or reserved.", limit: "unique txHash/messageSha256", actual: hitPostReplay.slice(0, 20) }]
          };
        }

        const addOutLam = BigInt(gate.txSolOutLamports || "0");
        const addBudgetFeeLam = BigInt(gate.txBudgetFeeLamports || "0");
        const addTotalFeeLam = BigInt(gate.txFeeLamports || "0");
        const addOwnRentLam = BigInt(gate.txOwnRentLamports || "0");
        const addUncountedJitoLam = BigInt(gate.txJitoTipLamports || "0") > addOutLam
          ? BigInt(gate.txJitoTipLamports || "0") - addOutLam
          : 0n;
        const addLam = addOutLam + addBudgetFeeLam;
        const addUsdMicro = isDecimalUintStr(String(gate.txTotalUsdMicro || ""))
          ? BigInt(gate.txTotalUsdMicro)
          : usdToMicro(Number(gate.txTotalUsd || 0));
        const walletDebitLamports = addOutLam + addTotalFeeLam + addUncountedJitoLam + addOwnRentLam;
        const reservationId = sha256Hex(`${nowMs}|${effTxHash}|${++nextReservationSeq}|${state.sessionSeq || 0}`).slice(0, 20);
        if (pending.has(reservationId)) {
          return {
            ...gate,
            decision: "DENY",
            decisionLabel: "POLICY_DENY",
            allowSign: false,
            reservationId: null,
            violations: [...(gate.violations || []), { code: "RESERVATION_ID_COLLISION", rule: "session", message: "Duplicate reservationId rejected fail-closed.", limit: "unique", actual: reservationId }]
          };
        }
        if (!maxSeenUtcDay || todayUtc > maxSeenUtcDay) maxSeenUtcDay = todayUtc;
        pending.set(reservationId, {
          id: reservationId,
          txHash: effTxHash,
          replayKeys,
          utcDay: todayUtc,
          nowIso: effNowIso ?? `${todayUtc}T00:00:00.000Z`,
          lamports: addLam,
          usdMicro: addUsdMicro,
          walletDebitLamports,
          gate,
          createdAtMs: nowMs,
          expiresAtMs: nowMs + ttlMs
        });
        for (const rk of replayKeys) seenTxHashes.add(rk);
        return { ...gate, reservationId };
      });
    },
    commitReservation(reservationId, nowIso = null, nowMs = undefined) {
      return withLock(() => {
        if (nowMs !== undefined && nowMs !== null) {
          if (typeof nowMs !== "number" || !Number.isFinite(nowMs) || nowMs < 0 || nowMs > MAX_SAFE_NOW_MS) {
            throw new AgentPolicyInputError(`Invalid commit nowMs "${safeValStr(nowMs)}"`);
          }
          if (nowMs > lastNowMs) lastNowMs = nowMs;
          expireStale(nowMs);
        } else {
          const preR = pending.get(reservationId);
          const effCheckMs = preR && preR.createdAtMs > 1_000_000_000_000 ? Math.max(lastNowMs, clockFn()) : lastNowMs;
          expireStale(effCheckMs);
        }
        const r = pending.get(reservationId);
        if (!r) throw new AgentPolicyInputError(`Unknown or expired reservation "${safeValStr(reservationId)}"`);
        if (isPlainObj(state) && state.killSwitchActive === true) {
          throw new AgentPolicyInputError("Emergency kill switch is active — cannot commit reservation");
        }
        const commitWallMs = clockFn();
        const commitIso = useTrustedClock ? new Date(commitWallMs).toISOString() : (nowIso !== undefined && nowIso !== null ? nowIso : r.nowIso);
        const commitUtcDay = parseTodayUtcFromIso(commitIso);
        // W5-05: Reject stale pre-reservation timestamps that would erase same-day spend
        if (commitUtcDay < r.utcDay) {
          throw new AgentPolicyInputError(`Cannot commit reservation "${safeValStr(reservationId)}" from ${r.utcDay} with earlier timestamp ${commitUtcDay}`);
        }
        if (!trustCallerNowIso && !useTrustedClock && nowIso !== undefined && nowIso !== null) {
          const trustedCommitToday = new Date(commitWallMs).toISOString().slice(0, 10);
          if (commitUtcDay !== trustedCommitToday) {
            throw new AgentPolicyInputError(`Cannot commit reservation "${safeValStr(reservationId)}" with skewed UTC day ${commitUtcDay} !== trusted ${trustedCommitToday}`);
          }
          const commitTsMs = Date.parse(commitIso);
          if (Math.abs(commitTsMs - commitWallMs) > maxForwardSkewMs) {
            throw new AgentPolicyInputError(`Cannot commit reservation "${safeValStr(reservationId)}" with skewed timestamp ${commitIso}`);
          }
        }
        let nextState;
        if (state.utcDay && r.utcDay < state.utcDay) {
          // W4-21 / W5-05: Out-of-order cross-UTC-midnight commit: debit walletSolBalance on current state.utcDay without bleeding Day-1 spend into Day-2 caps
          const priorDayGate = { ...r.gate, txSolOut: 0, txSolOutLamports: "0", txBudgetFeeLamports: "0", txTotalUsd: 0, txTotalUsdMicro: "0", txFeeLamports: r.walletDebitLamports.toString(), txOwnRentLamports: "0", txJitoTipLamports: "0" };
          nextState = applyGateToSession(state, priorDayGate, `${state.utcDay}T00:00:00.000Z`);
        } else {
          nextState = applyGateToSession(state, r.gate, `${r.utcDay}T00:00:00.000Z`);
        }
        // W5-05: If commit timestamp crossed into a newer UTC day, perform zero-spend rollover re-chain so Day-1 spend stays isolated from Day-2
        if (nextState.utcDay && commitUtcDay > nextState.utcDay) {
          nextState = applyGateToSession(nextState, { allowSign: false }, `${commitUtcDay}T00:00:00.000Z`);
        }
        state = deepCloneSessionMaps(nextState);
        pending.delete(reservationId);
        for (const rk of (r.replayKeys || (r.txHash ? [r.txHash] : []))) {
          seenTxHashes.add(rk);
          committedTxHashes.add(rk);
        }
        return deepCloneSessionMaps(state);
      });
    },
    releaseReservation(reservationId) {
      return withLock(() => {
        const r = pending.get(reservationId);
        if (!r) return false;
        pending.delete(reservationId);
        for (const rk of (r.replayKeys || (r.txHash ? [r.txHash] : []))) {
          if (!committedTxHashes.has(rk)) seenTxHashes.delete(rk);
        }
        return true;
      });
    },
    // TX-08: Stateful latchable Emergency Kill Switch controls (re-chains sessionDigest when hash-chained)
    setKillSwitch(active, reason = null) {
      return withLock(() => {
        if (typeof active !== "boolean") {
          throw new AgentPolicyInputError("setKillSwitch(active) requires a boolean");
        }
        latchKillSwitchState(active, reason);
        return deepCloneSessionMaps(state);
      });
    },
    activateKillSwitch(reason = "operator_kill_switch") {
      return withLock(() => {
        latchKillSwitchState(true, reason);
        return deepCloneSessionMaps(state);
      });
    },
    deactivateKillSwitch() {
      return withLock(() => {
        latchKillSwitchState(false, null);
        return deepCloneSessionMaps(state);
      });
    }
  };
}

/**
 * EV-22: Complete Advisory LazorKit Policy Packet (v2) serializing ALL policy controls
 * (including maxUsdPerTx, dailyUsdCap, mintAllowlist, blockOpaqueDex, maxJitoTipLamports, etc.).
 */
export function buildLazorKitPolicySpec(policyConfig = {}) {
  const policy = normalizeAgentPolicy(policyConfig);
  const policySnapshot = {
    ...policy,
    tokenPrices: { ...policy.tokenPrices },
    mintAllowlist: [...policy.mintAllowlist],
    recipientAllowlist: [...policy.recipientAllowlist]
  };
  const body = {
    schema: LAZORKIT_POLICY_SPEC_SCHEMA,
    policySchema: AGENT_POLICY_SCHEMA,
    advisoryOnly: true,
    enforcementMode: "advisory-policy-packet",
    onChainEnforcement: false,
    sessionKeySigned: false,
    note: "Advisory policy packet generated by SolScope. Enforce it in your client/agent signer path (SolScope client-signer-gate); it is not an on-chain LazorKit policy and is not signed by a LazorKit session key.",
    limits: {
      maxSolPerTx: policy.maxSolPerTx,
      dailySolCap: policy.dailySolCap,
      maxUsdPerTx: policy.maxUsdPerTx,
      dailyUsdCap: policy.dailyUsdCap,
      minReserveFloorSol: policy.minReserveFloorSol,
      maxPriorityFeeLamports: policy.maxPriorityFeeLamports,
      maxJitoTipLamports: policy.maxJitoTipLamports
    },
    blockUnknownPrograms: policy.blockUnknownPrograms,
    blockOpaqueDex: policy.blockOpaqueDex,
    requireVerifiedDexDestination: policy.requireVerifiedDexDestination,
    allowUnpricedDexSwaps: policy.allowUnpricedDexSwaps,
    allowKnownMevTips: policy.allowKnownMevTips,
    requireRawTxBinding: policy.requireRawTxBinding,
    requireRecipientAllowlist: policy.requireRecipientAllowlist,
    mintAllowlist: [...policy.mintAllowlist],
    recipientAllowlist: [...policy.recipientAllowlist],
    killSwitchActive: policy.killSwitchActive,
    policy: policySnapshot
  };
  return { ...body, policyDigest: sha256Hex(canonicalJson(body)) };
}
