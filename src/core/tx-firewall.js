// SolScope v2.0.0 — Pure Isomorphic Pre-Sign Transaction Drainer Firewall Core (Node === Browser).
// Zero node:* / Buffer / RPC dependencies. Shared verbatim across Node CLI/HTTP/MCP and Browser Web UI.
// Closes EV-01, EV-09, EV-10, EV-11, EV-12, EV-28, GUARD-1, GUARD-2, GUARD-3.

import { decodeBase58, encodeBase58, isValidSolanaAddress } from "./base58.js";
import {
  concatBytes,
  decodeBase64,
  decodeBase64Strict,
  encodeBase64,
  readU16LE,
  readU32LE,
  readU64LE,
  utf8Encode,
  writeU32LE,
  writeU64LE
} from "./bytes.js";
import { canonicalJson, isPlainCanonicalObject, sha256BytesHex, sha256Hex } from "./canonical.js";
import { deriveAssociatedTokenAddress, isOnEd25519CurveSolana } from "./ed25519-curve.js";
import {
  ADDRESS_LOOKUP_TABLE_PROGRAM_ID,
  ATOKEN_PROGRAM_ID,
  BPF_LOADER_2_PROGRAM_ID,
  BPF_LOADER_UPGRADEABLE_PROGRAM_ID,
  BPF_LOADER_V4_PROGRAM_ID,
  COMPUTE_BUDGET_PROGRAM_ID,
  MEMO_V1_PROGRAM_ID,
  MEMO_V2_PROGRAM_ID,
  MEV_TIP_ACCOUNTS,
  MEV_TIP_PROGRAMS,
  STAKE_PROGRAM_ID,
  SYSTEM_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  VOTE_PROGRAM_ID,
  WSOL_MINT
} from "./program-ids.js";

const SYSTEM_PROGRAM = SYSTEM_PROGRAM_ID;
const TOKEN_PROGRAMS = new Set([TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID]);
const STAKE_PROGRAM = STAKE_PROGRAM_ID;
const COMPUTE_BUDGET_PROGRAM = COMPUTE_BUDGET_PROGRAM_ID;
const ATOKEN_PROGRAM = ATOKEN_PROGRAM_ID;
const JUPITER_V6_PROGRAM = "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4";
const RAYDIUM_AMM_V4_PROGRAM = "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8";
const RAYDIUM_CLMM_PROGRAM = "CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK";
const RAYDIUM_CPMM_PROGRAM = "CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C";
const ORCA_WHIRLPOOL_PROGRAM = "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc";
const METEORA_DLMM_PROGRAM = "LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo";
const PUMPSWAP_PROGRAM = "pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA";

const ED25519_PRECOMPILE = "Ed25519SigVerify111111111111111111111111111";
const SECP256K1_PRECOMPILE = "KeccakSecp256k11111111111111111111111111111";
const SECP256R1_PRECOMPILE = "Secp256r1SigVerify1111111111111111111111111";

export const MAX_TX_WIRE_BYTES = 4096;
const BUILTIN_CU_PROGRAMS = new Set([
  SYSTEM_PROGRAM,
  COMPUTE_BUDGET_PROGRAM,
  ED25519_PRECOMPILE,
  SECP256K1_PRECOMPILE,
  SECP256R1_PRECOMPILE,
  VOTE_PROGRAM_ID
]);

function asByteView(v) {
  if (v instanceof Uint8Array) return v;
  if (ArrayBuffer.isView(v) && v.BYTES_PER_ELEMENT === 1) {
    return new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
  }
  return null;
}

// v2.3.1 V231-10: Bounded SIMD-0266 / p-token TokenInstruction::Batch (op=255) unpacker (fail-closed)
function unpackTokenBatchInstruction(ix) {
  const data = asByteView(ix?.data) || new Uint8Array(0);
  if (data.length < 2 || data[0] !== 255) return { ok: false, reason: "invalid_batch_header", subInstructions: [] };
  const accts = Array.isArray(ix?.accounts) ? ix.accounts : [];
  const subInstructions = [];
  let off = 1;
  let acctCursor = 0;
  let count = 0;
  while (off < data.length) {
    if (++count > 32) return { ok: false, reason: "batch_exceeds_max_subinstructions", subInstructions };
    if (off + 2 > data.length) return { ok: false, reason: "truncated_batch_sub_header", subInstructions };
    const numAccts = data[off++];
    const subLen = data[off++];
    if (subLen === 0 || off + subLen > data.length) return { ok: false, reason: "truncated_or_empty_batch_sub_data", subInstructions };
    if (acctCursor + numAccts > accts.length) return { ok: false, reason: "batch_account_slice_oob", subInstructions };
    const subData = data.subarray(off, off + subLen);
    if (subData[0] === 255) return { ok: false, reason: "nested_token_batch_forbidden", subInstructions };
    const subAccts = accts.slice(acctCursor, acctCursor + numAccts);
    off += subLen;
    acctCursor += numAccts;
    subInstructions.push({
      index: ix.index,
      programId: ix.programId,
      accounts: subAccts,
      data: subData
    });
  }
  if (subInstructions.length === 0) return { ok: false, reason: "empty_token_batch", subInstructions: [] };
  return { ok: true, reason: null, subInstructions };
}

export const KNOWN_PROGRAMS = Object.freeze({
  [SYSTEM_PROGRAM]: { name: "System Program", trusted: true },
  [TOKEN_PROGRAM_ID]: { name: "SPL Token Program", trusted: true },
  [TOKEN_2022_PROGRAM_ID]: { name: "SPL Token-2022 Program", trusted: true },
  [ATOKEN_PROGRAM]: { name: "Associated Token Program", trusted: true },
  [COMPUTE_BUDGET_PROGRAM]: { name: "Compute Budget Program", trusted: true },
  [MEMO_V1_PROGRAM_ID]: { name: "SPL Memo v1", trusted: true },
  [MEMO_V2_PROGRAM_ID]: { name: "SPL Memo v2", trusted: true },
  [STAKE_PROGRAM]: { name: "Stake Program", trusted: true },
  [JUPITER_V6_PROGRAM]: { name: "Jupiter v6 Aggregator", trusted: true },
  [RAYDIUM_AMM_V4_PROGRAM]: { name: "Raydium AMM v4", trusted: true },
  [RAYDIUM_CLMM_PROGRAM]: { name: "Raydium CLMM", trusted: true },
  [RAYDIUM_CPMM_PROGRAM]: { name: "Raydium CPMM", trusted: true },
  [ORCA_WHIRLPOOL_PROGRAM]: { name: "Orca Whirlpool", trusted: true },
  [METEORA_DLMM_PROGRAM]: { name: "Meteora DLMM", trusted: true },
  [PUMPSWAP_PROGRAM]: { name: "PumpSwap AMM", trusted: true }
});

export const TRUSTED_DEX_PROGRAMS = new Set([
  JUPITER_V6_PROGRAM,
  RAYDIUM_AMM_V4_PROGRAM,
  RAYDIUM_CLMM_PROGRAM,
  RAYDIUM_CPMM_PROGRAM,
  ORCA_WHIRLPOOL_PROGRAM,
  METEORA_DLMM_PROGRAM,
  PUMPSWAP_PROGRAM
]);

const HIGH_MAGNITUDE_RAW_TOKEN_UNITS = 10_000_000_000n;
const UNLIMITED_APPROVE_THRESHOLD = 1_000_000_000_000_000n;
const LARGE_SOL_LAMPORTS = 1_000_000_000n;
const VERY_LARGE_SOL_LAMPORTS = 10_000_000_000n;
const CRITICAL_SOL_LAMPORTS = 50_000_000_000n;
const SEEDED_SOL_WARN_LAMPORTS = 100_000_000n;
const JITO_TIP_WARN_LAMPORTS = 50_000_000n;
const JITO_TIP_BLOCK_LAMPORTS = 250_000_000n;
const PRIORITY_FEE_WARN_LAMPORTS = 50_000_000n;
const PRIORITY_FEE_BLOCK_LAMPORTS = 250_000_000n;
const CREATE_ACCOUNT_SAFE_OWNERS = new Set([
  SYSTEM_PROGRAM,
  TOKEN_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  STAKE_PROGRAM,
  ATOKEN_PROGRAM
]);

const KNOWN_USD_STABLE_MINTS = new Set([
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
  "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo",
  "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH",
  "USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA",
  "9zNQRsGLjNKwCUU5Gq5LR8beUCPzQMVMqKAi3SSZh54u"
]);
const WSOL_MINT_ADDR = WSOL_MINT;
const REF_SOL_USD = 150;

function formatUsdInt(n) {
  return String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

// EV-11: Zero blanket tolerance! Rent allowance is granted ONLY for cryptographically proven ATA creations.
export const SIM_DELTA_TOLERANCE_LAMPORTS = 0n;
const BASE_SIG_FEE_LAMPORTS = 5_000n;
const DEFAULT_CU_LIMIT_PER_IX = 200_000n;
const BUILTIN_CU_LIMIT_PER_IX = 3_000n;
const MAX_TX_CU_LIMIT = 1_400_000n;
const MAX_WATCH_ACCOUNTS = 64;

const JUP_SWAP_DISCS = new Set([
  "e517cb977ae3ad2a", // route
  "c1209b3341d69c81", // shared_accounts_route
  "d033ef977b2bed5c", // exact_out_route
  "b0d169a89a7d453e", // shared_accounts_exact_out_route
  "96564774a75d0e68", // route_with_token_ledger
  "e6798f50779f6aaa"  // shared_accounts_route_with_token_ledger
]);
const JUP_SHARED_DISCS = new Set(["c1209b3341d69c81", "b0d169a89a7d453e", "e6798f50779f6aaa"]);
const JUP_EXACT_OUT_DISCS = new Set(["d033ef977b2bed5c", "b0d169a89a7d453e"]);
const JUP_LEDGER_DISCS = new Set(["96564774a75d0e68", "e6798f50779f6aaa"]);

const RAYDIUM_CLMM_SWAP_DISCS = new Set([
  "f8c69e91e17587c8", // swap (Raydium CLMM)
  "2b04ed0b1ac91e62"  // swap_v2 (Raydium CLMM)
]);
const ORCA_SWAP_DISCS = new Set([
  "f8c69e91e17587c8", // swap (Orca Whirlpool)
  "2b04ed0b1ac91e62", // swap_v2 (Orca Whirlpool)
  "c360ed6c44a2dbe6", // two_hop_swap (Orca)
  "ba8fd11dfe02c275"  // two_hop_swap_v2 (Orca)
]);
const METEORA_SWAP_DISCS = new Set([
  "f8c69e91e17587c8", // swap
  "fa49652126cf4bb8", // swap_exact_out
  "414b3f4ceb5b5b88", // swap2 (Token-2022)
  "2bd7f784893cf351"  // swap_exact_out2
]);
const METEORA_PRICE_IMPACT_DISCS = new Set([
  "38ade6d0ade49ccd", // swap_with_price_impact
  "4a62c0d6b1334b33"  // swap_with_price_impact2
]);
const RAY_CPMM_DISCS = new Set([
  "8fbe5adac41e33de", // swap_base_input
  "37d96256a34ab4ad"  // swap_base_output
]);
const RAY_CPMM_WITHDRAW_DISC = "b712469c946da122"; // withdraw
const PUMPSWAP_DISCS = new Set([
  "66063d1201daebea", // buy
  "33e685a4017f83ad"  // sell
]);
const LP_WITHDRAW_DISCS = new Set([
  "a026d06f685b2c01", // decrease_liquidity
  "3a7fbc3e4f52c460", // decrease_liquidity_v2
  "7b86510031446262", // close_position
  "01b6873b9b1963df", // close_position_with_token_extensions
  "ae5a2373ba2893e2", // close_position2
  "3b7cd4765b986e9d", // close_position_if_empty
  "5055d14818ceb16c", // remove_liquidity
  "e6d7527ff165e392", // remove_liquidity2
  "0a333d2370691855", // remove_all_liquidity
  "1a526698f04a691a", // remove_liquidity_by_range
  "cc02c391359191cd"  // remove_liquidity_by_range2
]);

// Exact Jupiter v6 Swap enum Borsh extra payload byte sizes (tag -> extra bytes after 1B discriminant, -1 = variable RemainingAccountsInfo)
const JUP_SWAP_EXTRA_BYTES = Object.freeze({
  0: 0, 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0,
  8: 1, 9: 0, 10: 0, 11: 0, 12: 1, 13: 0, 14: 0, 15: 1,
  16: 1, 17: 1, 18: 1, 19: 0, 20: 0, 21: 1, 22: 0, 23: 1,
  24: 1, 25: 0, 26: 0, 27: 1, 28: 1, 29: 16, 30: 0, 31: 0,
  32: 0, 33: 4, 34: 0, 35: 0, 36: 0, 37: 0, 38: 0, 39: 1,
  40: 0, 41: 4, 42: 3, 43: 10, 44: 5, 45: 5, 46: 0, 47: -2,
  48: 0, 49: 0, 50: 0, 51: 0, 52: 0, 53: 0, 54: 0, 55: 0,
  56: 0, 57: 0, 58: 1, 59: 0, 60: 1, 61: 1, 62: 0, 63: 0,
  64: 1, 65: 0, 66: 0, 67: 0, 68: 0, 69: 0, 70: 0, 71: 2,
  72: 0, 73: 0, 74: 0, 75: -1, 76: 0, 77: 0, 78: 0, 79: 0,
  80: 0, 81: 8, 82: 8, 83: 0, 84: 0, 85: 1, 86: 2, 87: 9,
  88: 0, 89: 1, 90: 0, 91: 0, 92: 0, 93: 0, 94: 1, 95: 1,
  96: 0, 97: 0, 98: 0, 99: 0, 100: 0
});
const JUP_SWAP_BOOL_TAGS = new Set([8, 12, 15, 16, 17, 18, 21, 23, 24, 27, 28, 39, 58, 60, 61, 64, 85, 89, 94, 95]);

function parseJupiterRoutePlanBorsh(bytes, vecOff, tailSize) {
  if (bytes.length < vecOff + 4 + tailSize) return { ok: false };
  const vecLen = readU32LE(bytes, vecOff);
  if (vecLen < 1 || vecLen > 16) return { ok: false };
  let cursor = vecOff + 4;
  for (let i = 0; i < vecLen; i++) {
    if (cursor >= bytes.length) return { ok: false };
    const tag = bytes[cursor++];
    if (!Object.hasOwn(JUP_SWAP_EXTRA_BYTES, tag)) return { ok: false };
    const extra = JUP_SWAP_EXTRA_BYTES[tag];
    if (extra >= 0) {
      if (cursor + extra > bytes.length) return { ok: false };
      if (JUP_SWAP_BOOL_TAGS.has(tag) && bytes[cursor] > 1) return { ok: false };
      if (tag === 42 && (bytes[cursor + 1] > 1 || bytes[cursor + 2] > 1)) return { ok: false };
      if (tag === 86 && bytes[cursor] > 1) return { ok: false };
      if (tag === 87 && bytes[cursor + 8] > 1) return { ok: false };
      cursor += extra;
    } else if (extra === -2) {
      // WhirlpoolSwapV2 { a_to_b: bool, remaining_accounts_info: Option<RemainingAccountsInfo> }
      if (cursor + 2 > bytes.length || bytes[cursor] > 1) return { ok: false };
      const optTag = bytes[cursor + 1];
      cursor += 2;
      if (optTag === 1) {
        if (cursor + 4 > bytes.length) return { ok: false };
        const slicesLen = readU32LE(bytes, cursor);
        cursor += 4;
        if (slicesLen > 32 || cursor + slicesLen * 2 > bytes.length) return { ok: false };
        cursor += slicesLen * 2;
      } else if (optTag !== 0) {
        return { ok: false };
      }
    } else if (extra === -1) {
      // MeteoraDlmmSwapV2 { remaining_accounts_info: RemainingAccountsInfo }
      if (cursor + 4 > bytes.length) return { ok: false };
      const slicesLen = readU32LE(bytes, cursor);
      cursor += 4;
      if (slicesLen > 32 || cursor + slicesLen * 2 > bytes.length) return { ok: false };
      cursor += slicesLen * 2;
    }
    // RoutePlanStep trailing fields: percent (u8 1..100), input_index (u8), output_index (u8)
    if (cursor + 3 > bytes.length) return { ok: false };
    const pct = bytes[cursor];
    if (pct === 0 || pct > 100) return { ok: false };
    cursor += 3;
  }
  if (cursor + tailSize > bytes.length) return { ok: false };
  return {
    ok: true,
    vecLen,
    tailOff: cursor,
    hasTrailingBytes: cursor + tailSize < bytes.length,
    trailingBytes: bytes.length - (cursor + tailSize)
  };
}

// GUARD-1: 8-byte spl_token_group_interface / spl_token_metadata_interface discriminators
const T22_INTERFACE_AUTH_DISCS = new Set([
  "79716c2736330004", // initialize_group
  "a1695801edddd8cb", // update_group_authority
  "9820deb0dfed7486", // update_group_max_size (alt)
  "6c25ab8ff81e126e", // spl_token_group_interface:update_group_max_size
  "d2e11ea258b84d8d", // initialize_metadata
  "dde9312db5cadcc8", // update_metadata_authority
  "d7e4a6e45464567b", // update_metadata_field
  "ea122038598d25b5"  // spl_token_metadata_interface:remove_key_ix
]);

function shortAddr(a) {
  const s = String(a || "");
  return s.length > 12 ? `${s.slice(0, 6)}...${s.slice(-4)}` : s;
}

function hexSlice(bytes, n) {
  let out = "";
  for (let i = 0; i < n && i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, "0");
  return out;
}

function lamportsToSolNumber(lamports) {
  const big = BigInt(lamports);
  const neg = big < 0n;
  const abs = neg ? -big : big;
  const sol = Number(abs / 1_000_000_000n) + Number(abs % 1_000_000_000n) / 1e9;
  return neg ? -sol : sol;
}

export function computeRentExemptMinimumLamports(spaceBytes) {
  const n = Number(spaceBytes);
  const sp = Number.isFinite(n) && n > 0 ? BigInt(Math.floor(n)) : 0n;
  return (128n + sp) * 6960n;
}

function safeParseBigInt(val, fallback = 0n) {
  if (typeof val === "bigint") return val;
  if (typeof val === "number") return Number.isFinite(val) && Number.isInteger(val) ? BigInt(val) : fallback;
  const s = typeof val === "string" ? val.trim() : "";
  if (/^-?\d+$/.test(s)) {
    try { return BigInt(s); } catch { return fallback; }
  }
  return fallback;
}

function normalizeFinding(f) {
  const sev = String(f.severity || f.sev || "MEDIUM").toUpperCase();
  const pts = Number(f.points ?? f.pts ?? 0);
  return {
    ...f,
    severity: sev,
    sev,
    points: pts,
    pts
  };
}

/**
 * BigInt-safe USD estimate for known canonical mints (supports arbitrary u8 decimals without 10**d overflow).
 */
function estimateKnownTokenUsd(mint, amountBig, decimals) {
  if (!mint || decimals == null || !Number.isInteger(decimals) || decimals < 0 || decimals > 18) return null;
  const price = KNOWN_USD_STABLE_MINTS.has(mint) ? 1 : mint === WSOL_MINT_ADDR ? REF_SOL_USD : null;
  if (price === null) return null;
  const scale = 10n ** BigInt(decimals);
  const whole = Number(amountBig / scale);
  const frac = Number(amountBig % scale) / Number(scale);
  return (whole + frac) * price;
}

/**
 * EV-01: Cliff-free dust/ratio check eliminating the v1.6.0 `outAmt <= 100n` bypass cliff!
 * Returns "CRITICAL" | "HIGH" | null.
 */
function classifyDustMinOut(inAmt, outAmt) {
  if (outAmt === 0n) return "CRITICAL";
  if (inAmt >= 1_000_000n && outAmt < 10_000n && (inAmt / outAmt) >= 10_000n) return "CRITICAL";
  if (inAmt >= 100_000_000n && (inAmt / outAmt) >= 100_000_000n) return "CRITICAL";
  if (inAmt >= 1_000_000n && (inAmt / outAmt) >= 100_000n) return "HIGH";
  return null;
}

/**
 * Offline canonical ATA match check (uses pure RFC-8032 Ed25519 PDA derivation — 0 RPC calls).
 */
function isCanonicalAtaOf(candidateAddr, ownerAddr, mintAddr) {
  if (!candidateAddr || !ownerAddr || !mintAddr) return false;
  if (isOnEd25519CurveSolana(candidateAddr)) return false;
  try {
    const splAta = deriveAssociatedTokenAddress(ownerAddr, mintAddr, TOKEN_PROGRAM_ID).address;
    if (candidateAddr === splAta) return true;
    const t22Ata = deriveAssociatedTokenAddress(ownerAddr, mintAddr, TOKEN_2022_PROGRAM_ID).address;
    return candidateAddr === t22Ata;
  } catch {
    return false;
  }
}

/**
 * EV-01 + GUARD-3: Protocol-strict DEX instruction decoder covering all 7 trusted Solana DEXes
 * (Jupiter v6, Raydium AMM v4, Raydium CLMM, Raydium CPMM, Orca Whirlpool, Meteora DLMM, PumpSwap).
 * Extracts exact account roles (authority, sourceAccount, destinationAccount, inputMint, outputMint)
 * and verifies destination ownership against offline canonical ATAs, same-tx ATAs, or pre-sim state.
 */
export function decodeDexInstruction(programId, data, accounts = [], signers = new Set(), ctx = {}) {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(0);
  const accts = Array.isArray(accounts) ? accounts : [];
  const signerSet = signers instanceof Set ? signers : new Set(Array.isArray(signers) ? signers : []);
  const progInfo = KNOWN_PROGRAMS[programId] || { name: shortAddr(programId), trusted: false };
  if (!TRUSTED_DEX_PROGRAMS.has(programId)) {
    const f = normalizeFinding({
      id: "DRN-007",
      severity: "HIGH",
      points: 35,
      title: `Untrusted Program Passed to DEX Decoder (${progInfo.name})`,
      detail: `Program ${shortAddr(programId)} is not in TRUSTED_DEX_PROGRAMS — fail-closed opaque.`
    });
    return { decoded: false, opaque: true, action: `${progInfo.name}::UntrustedDex`, detail: f.detail, findings: [f] };
  }
  const isInnerCpi = Boolean(ctx?.isInnerCpi);
  const sameTxAtas = ctx?.sameTxAtas || null;
  const tokenAccountMeta = ctx?.tokenAccountMeta || null;
  const feePayer = ctx?.feePayer || null;
  const findings = [];

  const checkDestAndEmit = ({ action, detail, inAmount, minOut, slippageBps = null, sourceAccount = null, destinationAccount = null, extraDest = null, explicitExtraDest = false, authority = null, inputMint = null, outputMint = null, candidateOutputMints = null, intermediateDest = null, intermediateSrc = null, dynamicInput = false }) => {
    const effAuth = authority || (accts.find((a) => signerSet.has(a)) || null);
    const authorityIsSigner = isInnerCpi
      ? true
      : (signerSet.size === 0 || Boolean(authority ? signerSet.has(authority) : accts.some((a) => signerSet.has(a))));
    if (!authorityIsSigner) {
      findings.push(normalizeFinding({
        id: "DRN-009",
        severity: "CRITICAL",
        points: 60,
        title: `${progInfo.name} Swap Authority Not a Signer`,
        detail: `Decoded ${action} expected authority ${shortAddr(authority || "missing")} to be a transaction signer.`
      }));
    }

    // Resolve inputMint / outputMint from candidateOutputMints (e.g. Meteora DLMM token_x_mint / token_y_mint) when omitted
    let resolvedInMint = inputMint || null;
    let resolvedOutMint = outputMint || null;
    const candMints = Array.isArray(candidateOutputMints) ? candidateOutputMints.filter(Boolean) : [];
    const effDest = extraDest || destinationAccount || null;
    let effDestCheckedCandMints = false;
    if (!resolvedOutMint && candMints.length > 0 && effAuth) {
      if (effDest) {
        effDestCheckedCandMints = true;
        const matchedOut = candMints.find((m) => isCanonicalAtaOf(effDest, effAuth, m));
        if (matchedOut) {
          resolvedOutMint = matchedOut;
          if (!resolvedInMint && candMints.length === 2) resolvedInMint = candMints.find((m) => m !== matchedOut) || null;
        }
      }
      if (!resolvedInMint && sourceAccount) {
        const matchedIn = candMints.find((m) => isCanonicalAtaOf(sourceAccount, effAuth, m));
        if (matchedIn) {
          resolvedInMint = matchedIn;
          if (!resolvedOutMint && candMints.length === 2) resolvedOutMint = candMints.find((m) => m !== matchedIn) || null;
        }
      }
    }

    // v2.3.1 V231-05: Bind allowedOwners to source account owner when known (prevents co-signer/delegate DEX swap hijack!)
    const srcMetaEarly = sourceAccount ? (tokenAccountMeta?.[sourceAccount] || sameTxAtas?.[sourceAccount] || null) : null;
    const srcOwnerEarly = srcMetaEarly?.owner || null;
    let allowedOwners = new Set(srcOwnerEarly ? [srcOwnerEarly] : (effAuth ? [effAuth] : (feePayer ? [feePayer] : [])));
    const isRedirectSlot = Boolean((extraDest && destinationAccount && extraDest !== destinationAccount) || (explicitExtraDest && extraDest));
    let destOwnerVerified = false;
    let destOwnerMismatch = false;
    let resolvedDestOwner = null;
    if (srcOwnerEarly && effAuth && effAuth !== srcOwnerEarly) {
      destOwnerMismatch = true;
      findings.push(normalizeFinding({
        id: "DRN-014",
        severity: "CRITICAL",
        points: 60,
        title: `${progInfo.name} Delegate / Co-Signer Swap Hijack`,
        detail: `${action} authority ${shortAddr(effAuth)} does not own source token account ${shortAddr(sourceAccount)} (owner=${shortAddr(srcOwnerEarly)}).`
      }));
    } else if (!srcOwnerEarly && effAuth && feePayer && effAuth !== feePayer && sourceAccount) {
      const srcIsOtherSignerAta = resolvedInMint && [...signerSet].some((s) => s !== effAuth && isCanonicalAtaOf(sourceAccount, s, resolvedInMint));
      if (srcIsOtherSignerAta) {
        destOwnerMismatch = true;
        findings.push(normalizeFinding({
          id: "DRN-014",
          severity: "CRITICAL",
          points: 60,
          title: `${progInfo.name} Co-Signer Swap Routing Other Signer's ATA`,
          detail: `${action} authority ${shortAddr(effAuth)} attempts to swap from another signer's canonical ATA ${shortAddr(sourceAccount)}.`
        }));
      } else {
        findings.push(normalizeFinding({
          id: "DRN-014",
          severity: "HIGH",
          points: 35,
          title: `${progInfo.name} Multi-Signer Swap Authority Differs From Fee Payer`,
          detail: `${action} uses co-signer authority ${shortAddr(effAuth)} (!= feePayer ${shortAddr(feePayer)}) without pre-verified source account ownership — simulation required.`
        }));
      }
    }

    const verifyDestSlot = (slotAddr, isShadowSlot) => {
      if (!slotAddr) return { verified: false, mismatch: false, owner: null };
      const meta = tokenAccountMeta?.[slotAddr] || sameTxAtas?.[slotAddr] || null;
      if (meta && meta.owner) {
        if (allowedOwners.size > 0 && !allowedOwners.has(meta.owner)) {
          return { verified: false, mismatch: true, owner: meta.owner };
        }
        return { verified: true, mismatch: false, owner: meta.owner };
      }
      if (resolvedOutMint && effAuth) {
        if (isCanonicalAtaOf(slotAddr, effAuth, resolvedOutMint)) return { verified: true, mismatch: false, owner: effAuth };
        if (isRedirectSlot && !isShadowSlot) return { verified: false, mismatch: true, owner: null };
        findings.push(normalizeFinding({
          id: "DRN-014",
          severity: "HIGH",
          points: 35,
          title: `${progInfo.name} Swap Destination Is Not Authority's Canonical ATA`,
          detail: `${action} routes output mint ${shortAddr(resolvedOutMint)} to ${shortAddr(slotAddr)}, which is not ${shortAddr(effAuth)}'s canonical ATA.`
        }));
        return { verified: false, mismatch: false, owner: null };
      }
      if (candMints.length > 0 && effAuth) {
        if (!(effDestCheckedCandMints && slotAddr === effDest) && candMints.some((m) => isCanonicalAtaOf(slotAddr, effAuth, m))) return { verified: true, mismatch: false, owner: effAuth };
        findings.push(normalizeFinding({
          id: "DRN-014",
          severity: "HIGH",
          points: 35,
          title: `${progInfo.name} Swap Destination Is Not Authority's Canonical ATA`,
          detail: `${action} destination ${shortAddr(slotAddr)} does not match ${shortAddr(effAuth)}'s canonical ATA for either pool mint.`
        }));
        return { verified: false, mismatch: false, owner: null };
      }
      if (extraDest && destinationAccount && extraDest !== destinationAccount && !isShadowSlot) {
        return { verified: false, mismatch: true, owner: null };
      }
      if (!isInnerCpi && !isShadowSlot) {
        findings.push(normalizeFinding({
          id: "DRN-014",
          severity: "MEDIUM",
          points: 20,
          title: `${progInfo.name} Swap Destination Owner Unverified Offline`,
          detail: `${action} destination ${shortAddr(slotAddr)} lacks wire outputMint and pre-simulation account state — verify ATA ownership or run simulation before signing.`
        }));
      }
      return { verified: false, mismatch: false, owner: null };
    };

    if (effDest) {
      const primaryRes = verifyDestSlot(effDest, false);
      destOwnerVerified = primaryRes.verified;
      destOwnerMismatch = primaryRes.mismatch;
      resolvedDestOwner = primaryRes.owner;
      // W4-01: When Jupiter route provides BOTH slot-3 user_destination_token_account AND slot-4 destination_token_account and they differ, also verify slot-3!
      if (extraDest && destinationAccount && extraDest !== destinationAccount) {
        const shadowRes = verifyDestSlot(destinationAccount, true);
        if (shadowRes.mismatch) {
          destOwnerMismatch = true;
          resolvedDestOwner = shadowRes.owner || resolvedDestOwner;
          destOwnerVerified = false;
        } else if (!shadowRes.verified) {
          destOwnerVerified = false;
          if (!findings.some((f) => f.id === "DRN-014")) {
            findings.push(normalizeFinding({
              id: "DRN-014",
              severity: "HIGH",
              points: 35,
              title: `${progInfo.name} Primary User Destination Account Unverified`,
              detail: `${action} has distinct slot-3 user_destination_token_account (${shortAddr(destinationAccount)}) and slot-4 destination_token_account (${shortAddr(extraDest)}); slot-3 ownership is unverified.`
            }));
          }
        }
      }
    }

    // W4-03: Orca two_hop_swap V1 intermediate hop diversion check
    if (intermediateDest) {
      const imMeta = tokenAccountMeta?.[intermediateDest] || sameTxAtas?.[intermediateDest] || null;
      if (imMeta && imMeta.owner && allowedOwners.size > 0 && !allowedOwners.has(imMeta.owner)) {
        destOwnerMismatch = true;
        resolvedDestOwner = imMeta.owner;
        destOwnerVerified = false;
      } else if (intermediateSrc && intermediateDest !== intermediateSrc) {
        findings.push(normalizeFinding({
          id: "DRN-014",
          severity: "CRITICAL",
          points: 60,
          title: `${progInfo.name} Two-Hop Intermediate Account Split / Diversion`,
          detail: `${action} Hop-1 output account ${shortAddr(intermediateDest)} differs from Hop-2 input account ${shortAddr(intermediateSrc)} — potential intermediate token diversion.`
        }));
        destOwnerVerified = false;
      } else if (!imMeta && !isInnerCpi && !findings.some((f) => f.id === "DRN-014")) {
        findings.push(normalizeFinding({
          id: "DRN-014",
          severity: "MEDIUM",
          points: 20,
          title: `${progInfo.name} Two-Hop Intermediate Account Owner Unverified`,
          detail: `${action} intermediate hop account ${shortAddr(intermediateDest)} owner cannot be verified offline.`
        }));
      }
    }

    if (destOwnerMismatch) {
      findings.push(normalizeFinding({
        id: "DRN-014",
        severity: "CRITICAL",
        points: 60,
        title: `${progInfo.name} Swap Output Routed to Third-Party Owner`,
        detail: `${action} routes swap output to ${shortAddr(effDest)}${resolvedDestOwner ? ` (owned by ${shortAddr(resolvedDestOwner)})` : ""}, NOT signer ${shortAddr(effAuth || feePayer || "?")}.`
      }));
    }

    // Resolve inputMint / inputDecimals from tokenAccountMeta or sameTxAtas if missing on wire (strictly preserves fail-closed null for policy gate)
    const srcMeta = sourceAccount ? (tokenAccountMeta?.[sourceAccount] || sameTxAtas?.[sourceAccount] || null) : null;
    const finalInputMint = resolvedInMint || srcMeta?.mint || null;
    const finalOutputMint = resolvedOutMint || (effDest ? (tokenAccountMeta?.[effDest]?.mint || sameTxAtas?.[effDest]?.mint || null) : null);
    const finalInputDecimals = Number.isInteger(srcMeta?.decimals) ? srcMeta.decimals : null;

    // EXT-07: For DRN-010 fair-value floor ONLY, also resolve missing mints via zero-RPC canonical ATA PDA match (never weakens policy-gate fail-closed checks)
    let fvInputMint = finalInputMint;
    let fvOutputMint = finalOutputMint;
    const ataCheckOwners = [];
    if (effAuth) ataCheckOwners.push(effAuth);
    if (feePayer && feePayer !== effAuth) ataCheckOwners.push(feePayer);
    if (ataCheckOwners.length > 0) {
      if ((!fvInputMint || !fvOutputMint) && Array.isArray(candidateOutputMints) && candidateOutputMints.length === 2 && candidateOutputMints[0] && candidateOutputMints[1] && candidateOutputMints[0] !== candidateOutputMints[1]) {
        const [m0, m1] = candidateOutputMints;
        for (const own of ataCheckOwners) {
          if (!fvInputMint && sourceAccount) {
            if (isCanonicalAtaOf(sourceAccount, own, m0)) { fvInputMint = m0; if (!fvOutputMint) fvOutputMint = m1; break; }
            if (isCanonicalAtaOf(sourceAccount, own, m1)) { fvInputMint = m1; if (!fvOutputMint) fvOutputMint = m0; break; }
          }
          if (!fvOutputMint && effDest) {
            if (isCanonicalAtaOf(effDest, own, m0)) { fvOutputMint = m0; if (!fvInputMint) fvInputMint = m1; break; }
            if (isCanonicalAtaOf(effDest, own, m1)) { fvOutputMint = m1; if (!fvInputMint) fvInputMint = m0; break; }
          }
        }
      }
      if ((!fvInputMint && sourceAccount) || (!fvOutputMint && effDest)) {
        const pricedMints = [WSOL_MINT_ADDR, ...KNOWN_USD_STABLE_MINTS];
        for (const own of ataCheckOwners) {
          if (!fvInputMint && sourceAccount) {
            for (const pm of pricedMints) {
              if (isCanonicalAtaOf(sourceAccount, own, pm)) { fvInputMint = pm; break; }
            }
          }
          if (!fvOutputMint && effDest) {
            for (const pm of pricedMints) {
              if (isCanonicalAtaOf(effDest, own, pm)) { fvOutputMint = pm; break; }
            }
          }
          if (fvInputMint && fvOutputMint) break;
        }
      }
    }
    // RT-01 + EXT-07: Fair-value swap output floor check for priced pairs (closes raw-unit decimal-offset dust bypass across all DEXes)
    const inDecP = finalInputDecimals ?? inferKnownMintDecimals(fvInputMint);
    const outDecP = (effDest && Number.isInteger(tokenAccountMeta?.[effDest]?.decimals) ? tokenAccountMeta[effDest].decimals : null) ?? inferKnownMintDecimals(fvOutputMint);
    const inUsdP = estimateKnownTokenUsd(fvInputMint, inAmount, inDecP);
    const outUsdP = estimateKnownTokenUsd(fvOutputMint, minOut, outDecP);
    if (!dynamicInput && action !== "MeteoraDLMM::SwapWithPriceImpact" && inUsdP !== null && outUsdP !== null && inUsdP > 0 && !findings.some((f) => f.id === "DRN-010" && f.severity === "CRITICAL")) {
      const lossBps = Math.round((1 - outUsdP / inUsdP) * 10000);
      const bothStable = KNOWN_USD_STABLE_MINTS.has(fvInputMint) && KNOWN_USD_STABLE_MINTS.has(fvOutputMint);
      // Exact peg for stable-to-stable (10% WARN / 50% BLOCK); wider tolerance for static REF_SOL_USD pairs (50% WARN / 75% BLOCK) to prevent false positives across SOL volatility
      const warnBps = bothStable ? 1000 : 5000;
      const critBps = bothStable ? 5000 : 7500;
      if (lossBps >= warnBps) {
        const crit = lossBps >= critBps;
        findings.push(normalizeFinding({
          id: "DRN-010",
          code: "MIN_OUT_BELOW_FAIR_VALUE",
          severity: crit ? "CRITICAL" : "HIGH",
          points: crit ? 60 : 35,
          title: `${progInfo.name} Swap Output Floor ${(lossBps / 100).toFixed(1)}% Below Input Value`,
          detail: `${action} risks ~${formatUsdInt(inUsdP)} of input for a guaranteed minimum of ~${outUsdP.toFixed(2)}.`
        }));
      }
    }

    return {
      decoded: true,
      opaque: false,
      action,
      detail,
      inAmountRaw: inAmount.toString(),
      minOutRaw: minOut.toString(),
      slippageBps,
      sourceAccount,
      destinationAccount: effDest,
      authority: effAuth,
      authorityIsSigner,
      inputMint: finalInputMint,
      outputMint: finalOutputMint,
      inputDecimals: finalInputDecimals,
      destOwnerVerified,
      destOwnerMismatch,
      dynamicInput: Boolean(dynamicInput),
      accounts: [...accts],
      findings
    };
  };

  // 1. Jupiter v6 Aggregator (forward Borsh Vec<RoutePlanStep> decoder — rejects trailing decoy bytes & supports 4B/5B/6B+ mainnet routes)
  if (programId === JUPITER_V6_PROGRAM) {
    const disc = bytes.length >= 8 ? hexSlice(bytes, 8) : "";
    const isShared = JUP_SHARED_DISCS.has(disc);
    const isExactOut = JUP_EXACT_OUT_DISCS.has(disc);
    const isLedger = JUP_LEDGER_DISCS.has(disc);
    const vecOff = isShared ? 9 : 8;
    const tailSize = isLedger ? 11 : 19; // ledger routes omit in_amount (8B)
    const minAccts = isShared ? 9 : 4;

    if (JUP_SWAP_DISCS.has(disc) && accts.length >= minAccts) {
      const parsedPlan = parseJupiterRoutePlanBorsh(bytes, vecOff, tailSize);
      if (parsedPlan.ok) {
        const { vecLen, tailOff, hasTrailingBytes, trailingBytes } = parsedPlan;
        let inAmount, minOut, slippageBps, platformFeeBps;
        if (isLedger) {
          inAmount = 0n;
          minOut = readU64LE(bytes, tailOff);
          slippageBps = readU16LE(bytes, tailOff + 8);
          platformFeeBps = bytes[tailOff + 10];
        } else {
          const tailA = readU64LE(bytes, tailOff);
          const tailB = readU64LE(bytes, tailOff + 8);
          inAmount = isExactOut ? tailB : tailA;
          minOut = isExactOut ? tailA : tailB;
          slippageBps = readU16LE(bytes, tailOff + 16);
          platformFeeBps = bytes[tailOff + 18];
        }

        if (hasTrailingBytes) {
          findings.push(normalizeFinding({
            id: "DRN-007",
            severity: "CRITICAL",
            points: 60,
            title: `Trailing Decoy Bytes After Jupiter v6 Route Payload (+${trailingBytes}B)`,
            detail: `Jupiter v6 Borsh payload ends at byte ${tailOff + tailSize} but carries ${trailingBytes} unparsed trailing byte(s) — classic tail-offset decoy spoofing attempt.`
          }));
        }

        const authority = isShared ? accts[2] : accts[1];
        const sourceAccount = isShared ? accts[3] : accts[2];
        const destinationAccount = isShared ? accts[6] : accts[3];
        const hasExplicitSlot4 = !isShared && accts.length >= 5 && Boolean(accts[4]) && accts[4] !== JUPITER_V6_PROGRAM;
        const slot4 = hasExplicitSlot4 ? accts[4] : null;
        const inputMint = isShared ? accts[7] : (isExactOut && accts.length >= 7 ? accts[5] : null);
        const outputMint = isShared ? accts[8] : (isExactOut ? (accts.length >= 7 ? accts[6] : null) : (accts.length >= 6 ? accts[5] : null));

        const effectiveMinOut = isExactOut ? minOut : (minOut * BigInt(Math.max(0, 10000 - slippageBps))) / 10000n;
        const effectiveIn = isExactOut ? (inAmount * BigInt(10000 + slippageBps)) / 10000n : inAmount;
        const dustSev = isLedger
          ? (effectiveMinOut <= 100n ? "CRITICAL" : "HIGH")
          : (effectiveMinOut === 0n && effectiveIn > 0n ? "CRITICAL" : classifyDustMinOut(effectiveIn, effectiveMinOut));
        if (effectiveIn >= UNLIMITED_APPROVE_THRESHOLD || dustSev === "CRITICAL" || slippageBps >= 5000) {
          findings.push(normalizeFinding({
            id: "DRN-010",
            code: isLedger ? "DYNAMIC_INPUT_LEDGER_SWAP" : undefined,
            severity: "CRITICAL",
            points: 60,
            title: isLedger
              ? `Unbounded Jupiter TokenLedger Swap (dynamic input, dust minOut=${minOut.toString()}, slippage=${slippageBps} bps)`
              : `Unbounded Jupiter Swap Slippage (in=${inAmount.toString()}, minOut=${minOut.toString()}, slippage=${slippageBps} bps)`,
            detail: isLedger
              ? `Jupiter v6 TokenLedger swap draws dynamic input from source token balance with dust minOut=${minOut.toString()} or >=50% slippage (${slippageBps} bps).`
              : `Jupiter v6 ${isExactOut ? "exact-out " : ""}swap specifies zero/dust minimum output, extreme input magnitude, or >=50% slippage (${slippageBps} bps).`
          }));
        } else if (isLedger || dustSev === "HIGH" || slippageBps > 500) {
          findings.push(normalizeFinding({
            id: "DRN-010",
            code: isLedger ? "DYNAMIC_INPUT_LEDGER_SWAP" : undefined,
            severity: "HIGH",
            points: 35,
            title: isLedger
              ? `Jupiter TokenLedger Swap Has Dynamic Unknown Input (minOut=${minOut.toString()}, slippage=${slippageBps} bps)`
              : `High Jupiter Swap Slippage / Extreme Ratio (slippage=${slippageBps} bps)`,
            detail: isLedger
              ? "Jupiter v6 TokenLedger route omits in_amount on wire and can drain up to 100% of the source token account — live simulation required."
              : `Jupiter v6 swap specifies ${slippageBps} bps slippage or extreme in/minOut ratio on inAmount=${inAmount.toString()}.`
          }));
        }
        // GUARD-3: Jupiter platform_fee_bps check (u8 0..255 bps -> >=200 CRITICAL, >=100 HIGH) (DRN-012)
        if (platformFeeBps >= 200) {
          findings.push(normalizeFinding({
            id: "DRN-012",
            severity: "CRITICAL",
            points: 60,
            title: `Excessive Jupiter Platform Fee (${platformFeeBps} bps)`,
            detail: `Jupiter v6 swap diverts ${platformFeeBps} bps (>=2%) as an integrator platform fee.`
          }));
        } else if (platformFeeBps >= 100) {
          findings.push(normalizeFinding({
            id: "DRN-012",
            severity: "HIGH",
            points: 35,
            title: `Elevated Jupiter Platform Fee (${platformFeeBps} bps)`,
            detail: `Jupiter v6 swap diverts ${platformFeeBps} bps (>=1%) as an integrator platform fee.`
          }));
        }
        return checkDestAndEmit({
          action: isExactOut ? "Jupiter::ExactOutRoute" : (isLedger ? "Jupiter::TokenLedgerRoute" : "Jupiter::Route"),
          detail: `Jupiter v6 swap in=${isLedger ? "DYNAMIC_LEDGER" : inAmount.toString()} minOut=${minOut.toString()} slippage=${slippageBps}bps fee=${platformFeeBps}bps (${vecLen} hop(s))`,
          inAmount: effectiveIn,
          minOut,
          slippageBps,
          sourceAccount,
          destinationAccount,
          extraDest: slot4,
          explicitExtraDest: hasExplicitSlot4,
          authority,
          inputMint,
          outputMint,
          dynamicInput: isLedger
        });
      }
    }
    const f = normalizeFinding({
      id: "DRN-007",
      severity: "HIGH",
      points: 35,
      title: `Opaque / Undecoded Trusted DEX Instruction (${progInfo.name})`,
      detail: `Trusted program ${progInfo.name} received undecodable or truncated payload (${bytes.length}B, ${accts.length} accts, disc=${disc || "none"}) — fail-closed.`
    });
    findings.push(f);
    return { decoded: false, opaque: true, reason: "undecodable_jupiter_route", action: "Jupiter::OpaqueInstruction", detail: f.detail, accounts: [...accts], findings };
  }

  // 2. Raydium AMM v4
  if (programId === RAYDIUM_AMM_V4_PROGRAM) {
    const op = bytes.length >= 1 ? bytes[0] : -1;
    if ((op === 9 || op === 11) && bytes.length >= 17) {
      const a1 = readU64LE(bytes, 1);
      const a2 = readU64LE(bytes, 9);
      // Both SwapBaseIn (op=9: amount_in, min_out) and SwapBaseOut (op=11: max_amount_in, amount_out) encode input FIRST at offset 1
      const inAmt = a1;
      const minOut = a2;
      const preDustSev = classifyDustMinOut(inAmt, minOut);
      if (accts.length < 17) {
        if (inAmt >= UNLIMITED_APPROVE_THRESHOLD || preDustSev === "CRITICAL") {
          const cf = normalizeFinding({
            id: "DRN-010",
            severity: "CRITICAL",
            points: 60,
            title: `Unbounded Raydium AMM v4 Swap (in=${inAmt.toString()}, minOut=${minOut.toString()})`,
            detail: `Raydium AMM v4 swap specifies zero/dust minimum output or extreme input (${accts.length} accts).`
          });
          findings.push(cf);
          return { decoded: true, opaque: true, reason: "truncated_unbounded_raydium_swap", action: "RaydiumAMM::Swap", detail: cf.detail, inAmountRaw: inAmt.toString(), minOutRaw: minOut.toString(), accounts: [...accts], findings };
        }
        const f = normalizeFinding({
          id: "DRN-007",
          severity: "HIGH",
          points: 35,
          title: `Opaque / Truncated Raydium AMM v4 Account Layout (${accts.length} < 17)`,
          detail: `Raydium AMM v4 swap carries only ${accts.length} accounts (expected >=17) — fail-closed.`
        });
        findings.push(f);
        return { decoded: false, opaque: true, reason: "truncated_raydium_accounts", action: "RaydiumAMM::OpaqueSwap", detail: f.detail, accounts: [...accts], findings };
      }
      const off = accts.length === 17 ? 14 : 15;
      const sourceAccount = accts[off];
      const destinationAccount = accts[off + 1];
      const authority = accts[off + 2];

      const dustSev = classifyDustMinOut(inAmt, minOut);
      if (inAmt >= UNLIMITED_APPROVE_THRESHOLD || dustSev === "CRITICAL") {
        findings.push(normalizeFinding({
          id: "DRN-010",
          severity: "CRITICAL",
          points: 60,
          title: `Unbounded Raydium AMM v4 Swap (in=${inAmt.toString()}, minOut=${minOut.toString()})`,
          detail: `Raydium AMM v4 op=${op} sets zero/dust output floor or extreme input amount, exposing wallet balance to drain.`
        }));
      } else if (dustSev === "HIGH") {
        findings.push(normalizeFinding({
          id: "DRN-010",
          severity: "HIGH",
          points: 35,
          title: `Extreme Raydium AMM v4 Swap Ratio (in=${inAmt.toString()}, minOut=${minOut.toString()})`,
          detail: `Raydium AMM v4 op=${op} sets suspiciously wide in/minOut ratio.`
        }));
      }
      return checkDestAndEmit({
        action: op === 9 ? "RaydiumAMM::SwapBaseIn" : "RaydiumAMM::SwapBaseOut",
        detail: `Raydium AMM v4 op=${op} in=${inAmt.toString()} minOut=${minOut.toString()}`,
        inAmount: inAmt,
        minOut,
        sourceAccount,
        destinationAccount,
        authority
      });
    }
    // TX-04: Raydium AMM v4 canonical SwapBaseInV2 (tag 16) & SwapBaseOutV2 (tag 17), 8-account layout:
    // [0: token_program, 1: amm, 2: amm_authority, 3: pool_coin_vault, 4: pool_pc_vault, 5: user_source, 6: user_dest, 7: user_owner]
    if ((op === 16 || op === 17) && bytes.length >= 17) {
      const a1 = readU64LE(bytes, 1);
      const a2 = readU64LE(bytes, 9);
      // Both SwapBaseInV2 (op=16: amount_in, min_out) and SwapBaseOutV2 (op=17: max_amount_in, amount_out) encode input FIRST at offset 1
      const inAmt = a1;
      const minOut = a2;
      const preDustSev = classifyDustMinOut(inAmt, minOut);
      if (accts.length < 8) {
        if (inAmt >= UNLIMITED_APPROVE_THRESHOLD || preDustSev === "CRITICAL") {
          const cf = normalizeFinding({
            id: "DRN-010",
            severity: "CRITICAL",
            points: 60,
            title: `Unbounded Raydium AMM v4 V2 Swap (in=${inAmt.toString()}, minOut=${minOut.toString()})`,
            detail: `Raydium AMM v4 V2 swap specifies zero/dust minimum output or extreme input (${accts.length} accts).`
          });
          findings.push(cf);
          return { decoded: true, opaque: true, reason: "truncated_unbounded_raydium_swap_v2", action: "RaydiumAMM::SwapV2", detail: cf.detail, inAmountRaw: inAmt.toString(), minOutRaw: minOut.toString(), accounts: [...accts], findings };
        }
        const f = normalizeFinding({
          id: "DRN-007",
          severity: "HIGH",
          points: 35,
          title: `Opaque / Truncated Raydium AMM v4 V2 Account Layout (${accts.length} < 8)`,
          detail: `Raydium AMM v4 V2 swap carries only ${accts.length} accounts (expected >=8) — fail-closed.`
        });
        findings.push(f);
        return { decoded: false, opaque: true, reason: "truncated_raydium_v2_accounts", action: "RaydiumAMM::OpaqueSwap", detail: f.detail, accounts: [...accts], findings };
      }
      const sourceAccount = accts[5];
      const destinationAccount = accts[6];
      const authority = accts[7];
      const dustSev = classifyDustMinOut(inAmt, minOut);
      if (inAmt >= UNLIMITED_APPROVE_THRESHOLD || dustSev === "CRITICAL") {
        findings.push(normalizeFinding({
          id: "DRN-010",
          severity: "CRITICAL",
          points: 60,
          title: `Unbounded Raydium AMM v4 V2 Swap (in=${inAmt.toString()}, minOut=${minOut.toString()})`,
          detail: `Raydium AMM v4 op=${op} sets zero/dust output floor or extreme input amount, exposing wallet balance to drain.`
        }));
      } else if (dustSev === "HIGH") {
        findings.push(normalizeFinding({
          id: "DRN-010",
          severity: "HIGH",
          points: 35,
          title: `Extreme Raydium AMM v4 V2 Swap Ratio (in=${inAmt.toString()}, minOut=${minOut.toString()})`,
          detail: `Raydium AMM v4 op=${op} sets suspiciously wide in/minOut ratio.`
        }));
      }
      return checkDestAndEmit({
        action: op === 16 ? "RaydiumAMM::SwapBaseInV2" : "RaydiumAMM::SwapBaseOutV2",
        detail: `Raydium AMM v4 V2 op=${op} in=${inAmt.toString()} minOut=${minOut.toString()}`,
        inAmount: inAmt,
        minOut,
        sourceAccount,
        destinationAccount,
        authority
      });
    }
    if (op === 4) {
      const hasSigner = signerSet.size === 0 || accts.some((a) => signerSet.has(a));
      const f = normalizeFinding({
        id: "DRN-013",
        severity: hasSigner ? "HIGH" : "CRITICAL",
        points: hasSigner ? 35 : 60,
        title: "Raydium AMM LP Withdrawal",
        detail: `Raydium AMM v4 withdraw LP instruction (${bytes.length}B, ${accts.length} accts). Verify LP destination before signing.`
      });
      findings.push(f);
      return { decoded: true, opaque: false, action: "RaydiumAMM::WithdrawLP", detail: f.detail, accounts: [...accts], findings };
    }
    const f = normalizeFinding({
      id: "DRN-007",
      severity: "HIGH",
      points: 35,
      title: `Opaque / Undecoded Trusted DEX Instruction (${progInfo.name})`,
      detail: `Trusted program ${progInfo.name} received unrecognized opcode ${op} (${bytes.length}B, ${accts.length} accts) — fail-closed.`
    });
    findings.push(f);
    return { decoded: false, opaque: true, reason: "undecodable_raydium_amm", action: "RaydiumAMM::OpaqueInstruction", detail: f.detail, accounts: [...accts], findings };
  }

  // 3. Raydium CPMM (GUARD-3)
  if (programId === RAYDIUM_CPMM_PROGRAM) {
    const disc = bytes.length >= 8 ? hexSlice(bytes, 8) : "";
    if (disc === RAY_CPMM_WITHDRAW_DISC) {
      const hasSigner = signerSet.size === 0 || accts.some((a) => signerSet.has(a));
      const f = normalizeFinding({
        id: "DRN-013",
        severity: hasSigner ? "HIGH" : "CRITICAL",
        points: hasSigner ? 35 : 60,
        title: "Raydium CPMM LP Withdrawal",
        detail: `Raydium CPMM withdraw LP instruction (disc=${disc}, ${accts.length} accts). Verify proceeds destination before signing.`
      });
      findings.push(f);
      return { decoded: true, opaque: false, action: "RaydiumCPMM::WithdrawLP", detail: f.detail, accounts: [...accts], findings };
    }
    if (RAY_CPMM_DISCS.has(disc) && bytes.length >= 24 && accts.length < 12) {
      const inAmtP = readU64LE(bytes, 8);
      const outAmtP = readU64LE(bytes, 16);
      if (inAmtP >= UNLIMITED_APPROVE_THRESHOLD || classifyDustMinOut(inAmtP, outAmtP) === "CRITICAL") {
        const cf = normalizeFinding({ id: "DRN-010", severity: "CRITICAL", points: 60, title: `Unbounded Truncated Raydium CPMM Swap (in=${inAmtP.toString()}, minOut=${outAmtP.toString()})`, detail: `Raydium CPMM swap omits required accounts (${accts.length} < 12) while specifying zero/dust output floor.` });
        findings.push(cf);
        return { decoded: false, opaque: true, reason: "truncated_unbounded_raydium_cpmm", action: "RaydiumCPMM::UnboundedSwap", detail: cf.detail, accounts: [...accts], findings };
      }
    }
    if (RAY_CPMM_DISCS.has(disc) && bytes.length >= 24 && accts.length >= 12) {
      const isBaseIn = disc === "8fbe5adac41e33de";
      const inAmt = readU64LE(bytes, 8);
      const outAmt = readU64LE(bytes, 16);
      const dustSev = classifyDustMinOut(inAmt, outAmt);
      if (inAmt >= UNLIMITED_APPROVE_THRESHOLD || dustSev === "CRITICAL") {
        findings.push(normalizeFinding({
          id: "DRN-010",
          severity: "CRITICAL",
          points: 60,
          title: `Unbounded Raydium CPMM Swap (in=${inAmt.toString()}, minOut=${outAmt.toString()})`,
          detail: "Raydium CPMM swap specifies zero/dust output floor or extreme input magnitude."
        }));
      } else if (dustSev === "HIGH") {
        findings.push(normalizeFinding({
          id: "DRN-010",
          severity: "HIGH",
          points: 35,
          title: "Extreme Raydium CPMM Swap Ratio",
          detail: `Raydium CPMM swap specifies extreme in/minOut ratio (in=${inAmt.toString()}, minOut=${outAmt.toString()}).`
        }));
      }
      return checkDestAndEmit({
        action: isBaseIn ? "RaydiumCPMM::SwapBaseInput" : "RaydiumCPMM::SwapBaseOutput",
        detail: `Raydium CPMM in=${inAmt.toString()} minOut=${outAmt.toString()}`,
        inAmount: inAmt,
        minOut: outAmt,
        authority: accts[0],
        sourceAccount: accts[4],
        destinationAccount: accts[5],
        inputMint: accts[10],
        outputMint: accts[11]
      });
    }
    const f = normalizeFinding({
      id: "DRN-007",
      severity: "HIGH",
      points: 35,
      title: "Opaque / Undecoded Trusted DEX Instruction (Raydium CPMM)",
      detail: `Raydium CPMM received undecodable payload (${bytes.length}B, ${accts.length} accts, disc=${disc || "none"}) — fail-closed.`
    });
    findings.push(f);
    return { decoded: false, opaque: true, reason: "undecodable_raydium_cpmm", action: "RaydiumCPMM::OpaqueInstruction", detail: f.detail, accounts: [...accts], findings };
  }

  // 4. PumpSwap AMM (GUARD-3)
  if (programId === PUMPSWAP_PROGRAM) {
    const disc = bytes.length >= 8 ? hexSlice(bytes, 8) : "";
    if (PUMPSWAP_DISCS.has(disc) && bytes.length >= 24 && accts.length < 11) {
      const isBuyP = disc === "66063d1201daebea";
      const a1p = readU64LE(bytes, 8);
      const a2p = readU64LE(bytes, 16);
      const inP = isBuyP ? a2p : a1p;
      const minOutP = isBuyP ? a1p : a2p;
      if (inP >= UNLIMITED_APPROVE_THRESHOLD || classifyDustMinOut(inP, minOutP) === "CRITICAL") {
        const cf = normalizeFinding({ id: "DRN-010", severity: "CRITICAL", points: 60, title: `Unbounded Truncated PumpSwap ${isBuyP ? "Buy" : "Sell"} (in=${inP.toString()}, minOut=${minOutP.toString()})`, detail: `PumpSwap swap omits required accounts (${accts.length} < 11) while specifying zero/dust output floor.` });
        findings.push(cf);
        return { decoded: false, opaque: true, reason: "truncated_unbounded_pumpswap", action: "PumpSwap::UnboundedSwap", detail: cf.detail, accounts: [...accts], findings };
      }
    }
    if (PUMPSWAP_DISCS.has(disc) && bytes.length >= 24 && accts.length >= 11) {
      const isBuy = disc === "66063d1201daebea";
      const a1 = readU64LE(bytes, 8);
      const a2 = readU64LE(bytes, 16);
      const inAmt = isBuy ? a2 : a1;
      const minOut = isBuy ? a1 : a2;
      const dustSev = classifyDustMinOut(inAmt, minOut);
      if (inAmt >= UNLIMITED_APPROVE_THRESHOLD || dustSev === "CRITICAL") {
        findings.push(normalizeFinding({
          id: "DRN-010",
          severity: "CRITICAL",
          points: 60,
          title: `Unbounded PumpSwap ${isBuy ? "Buy" : "Sell"} (in=${inAmt.toString()}, minOut=${minOut.toString()})`,
          detail: "PumpSwap swap sets zero/dust output floor or extreme input."
        }));
      } else if (dustSev === "HIGH") {
        findings.push(normalizeFinding({
          id: "DRN-010",
          severity: "HIGH",
          points: 35,
          title: "Extreme PumpSwap Ratio",
          detail: `PumpSwap swap sets suspicious in/minOut ratio (in=${inAmt.toString()}, minOut=${minOut.toString()}).`
        }));
      }
      return checkDestAndEmit({
        action: isBuy ? "PumpSwap::Buy" : "PumpSwap::Sell",
        detail: `PumpSwap ${isBuy ? "buy" : "sell"} in=${inAmt.toString()} minOut=${minOut.toString()}`,
        inAmount: inAmt,
        minOut,
        authority: accts[1],
        sourceAccount: isBuy ? accts[6] : accts[5],
        destinationAccount: isBuy ? accts[5] : accts[6],
        inputMint: isBuy ? accts[4] : accts[3],
        outputMint: isBuy ? accts[3] : accts[4]
      });
    }
    const f = normalizeFinding({
      id: "DRN-007",
      severity: "HIGH",
      points: 35,
      title: "Opaque / Undecoded Trusted DEX Instruction (PumpSwap AMM)",
      detail: `PumpSwap received undecodable payload (${bytes.length}B, ${accts.length} accts, disc=${disc || "none"}) — fail-closed.`
    });
    findings.push(f);
    return { decoded: false, opaque: true, reason: "undecodable_pumpswap", action: "PumpSwap::OpaqueInstruction", detail: f.detail, accounts: [...accts], findings };
  }

  // 5. Raydium CLMM, Orca Whirlpool, Meteora DLMM
  const disc = bytes.length >= 8 ? hexSlice(bytes, 8) : "";
  if (LP_WITHDRAW_DISCS.has(disc)) {
    const hasSigner = signerSet.size === 0 || accts.some((a) => signerSet.has(a));
    const f = normalizeFinding({
      id: "DRN-013",
      severity: hasSigner ? "HIGH" : "CRITICAL",
      points: hasSigner ? 35 : 60,
      title: `DEX Liquidity Removal / Position Close (${progInfo.name})`,
      detail: `${progInfo.name} liquidity withdrawal or position close (disc=${disc}, ${accts.length} accts). Verify proceeds destination before signing.`
    });
    findings.push(f);
    return { decoded: true, opaque: false, action: `${progInfo.name.replace(/\s+/g, "")}::WithdrawOrClosePosition`, detail: f.detail, accounts: [...accts], findings };
  }

  const isMeteora = programId === METEORA_DLMM_PROGRAM;
  const isOrca = programId === ORCA_WHIRLPOOL_PROGRAM;
  const isOrcaTwoHopV1 = isOrca && disc === "c360ed6c44a2dbe6";
  const isOrcaTwoHopV2 = isOrca && disc === "ba8fd11dfe02c275";
  const isOrcaTwoHop = isOrcaTwoHopV1 || isOrcaTwoHopV2;
  const isMeteoraV2 = isMeteora && (disc === "414b3f4ceb5b5b88" || disc === "2bd7f784893cf351" || disc === "4a62c0d6b1334b33");
  const isSwapDisc = isMeteora
    ? METEORA_SWAP_DISCS.has(disc)
    : isOrca
      ? ORCA_SWAP_DISCS.has(disc)
      : RAYDIUM_CLMM_SWAP_DISCS.has(disc);

  // GUARD-3: Meteora swap_with_price_impact / swap_with_price_impact2 Option<i32> + u16 max_price_impact_bps (terminal branch — never falls through!)
  if (isMeteora && METEORA_PRICE_IMPACT_DISCS.has(disc)) {
    if (bytes.length >= 19 && accts.length >= 14) {
      const inAmt = readU64LE(bytes, 8);
      const optTag = bytes[16];
      const bpsOff = optTag === 0 ? 17 : (optTag === 1 ? 21 : -1);
      let v2RemOk = true;
      if (bpsOff > 0 && bytes.length >= bpsOff + 2) {
        if (isMeteoraV2) {
          const remOff = bpsOff + 2;
          if (bytes.length < remOff + 4) v2RemOk = false;
          else {
            const slicesLen = readU32LE(bytes, remOff);
            if (slicesLen > 32 || bytes.length < remOff + 4 + slicesLen * 2) v2RemOk = false;
          }
        }
        if (v2RemOk) {
          const maxImpactBps = readU16LE(bytes, bpsOff);
          if (inAmt >= UNLIMITED_APPROVE_THRESHOLD || maxImpactBps >= 5000) {
            findings.push(normalizeFinding({
              id: "DRN-010",
              severity: "CRITICAL",
              points: 60,
              title: `Unbounded Meteora DLMM Price Impact (${maxImpactBps} bps)`,
              detail: `Meteora DLMM swap_with_price_impact allows ${maxImpactBps} bps (>=50%) price impact on inAmount=${inAmt.toString()}.`
            }));
          } else if (maxImpactBps > 500) {
            findings.push(normalizeFinding({
              id: "DRN-010",
              severity: "HIGH",
              points: 35,
              title: `High Meteora DLMM Price Impact (${maxImpactBps} bps)`,
              detail: `Meteora DLMM swap_with_price_impact allows ${maxImpactBps} bps (>5%) price impact.`
            }));
          } else if (optTag === 0) {
            findings.push(normalizeFinding({
              id: "DRN-010",
              severity: "HIGH",
              points: 35,
              title: "Unanchored Meteora DLMM SwapWithPriceImpact (active_id=None)",
              detail: `Meteora DLMM swap_with_price_impact omits active_id anchor (Option::None), exposing swap to sandwich price manipulation.`
            }));
          }
          return checkDestAndEmit({
            action: "MeteoraDLMM::SwapWithPriceImpact",
            detail: `Meteora DLMM swap in=${inAmt.toString()} maxPriceImpact=${maxImpactBps}bps`,
            inAmount: inAmt,
            minOut: 1n,
            slippageBps: maxImpactBps,
            authority: accts[10],
            sourceAccount: accts[4],
            destinationAccount: accts[5],
            candidateOutputMints: [accts[6], accts[7]]
          });
        }
      }
    }
    if (bytes.length >= 19) {
      const inAmtP = readU64LE(bytes, 8);
      const optP = bytes[16];
      const bpsOffP = optP === 0 ? 17 : (optP === 1 ? 21 : -1);
      const impP = bpsOffP > 0 && bytes.length >= bpsOffP + 2 ? readU16LE(bytes, bpsOffP) : 0;
      if (inAmtP >= UNLIMITED_APPROVE_THRESHOLD || impP >= 5000) {
        const cf = normalizeFinding({ id: "DRN-010", severity: "CRITICAL", points: 60, title: `Unbounded Truncated Meteora DLMM Price Impact (${impP} bps)`, detail: `Meteora DLMM swap_with_price_impact specifies unbounded impact/input with truncated layout (${bytes.length}B, ${accts.length} accts).` });
        findings.push(cf);
        return { decoded: false, opaque: true, reason: "truncated_unbounded_meteora_price_impact", action: "MeteoraDLMM::UnboundedSwap", detail: cf.detail, accounts: [...accts], findings };
      }
    }
    const f = normalizeFinding({
      id: "DRN-007",
      severity: "HIGH",
      points: 35,
      title: "Opaque / Malformed Meteora DLMM SwapWithPriceImpact",
      detail: `Meteora DLMM swap_with_price_impact has invalid Option tag or truncated layout (${bytes.length}B, ${accts.length} accts) — fail-closed.`
    });
    findings.push(f);
    return { decoded: false, opaque: true, reason: "malformed_meteora_price_impact", action: "MeteoraDLMM::OpaqueInstruction", detail: f.detail, accounts: [...accts], findings };
  }

  // EV-01 OBS-01: Fix Orca single-hop minBytes=42 & split TwoHop V1 (59B/12 accts) vs TwoHop V2 (60B/15 accts)
  const isOrcaSwapV2 = isOrca && disc === "2b04ed0b1ac91e62";
  const minBytes = isMeteoraV2 ? 28 : isMeteora ? 24 : isOrcaTwoHopV2 ? 60 : isOrcaTwoHopV1 ? 59 : isOrcaSwapV2 ? 43 : (isOrca ? 42 : 41);
  const minAccts = isMeteora ? 14 : isOrcaTwoHopV2 ? 15 : isOrcaTwoHopV1 ? 12 : (isOrca ? 11 : 10);
  const flagOff = isOrcaTwoHop ? 24 : 40;

  // Never downgrade a CRITICAL Meteora/Orca/CLMM/TwoHop unbounded drain to opaque WARN just because trailing byte or extra acct was omitted
  if (isSwapDisc && isMeteora && bytes.length >= 24 && (bytes.length < minBytes || accts.length < minAccts)) {
    const inP = readU64LE(bytes, 8);
    const minOutP = readU64LE(bytes, 16);
    if (inP >= UNLIMITED_APPROVE_THRESHOLD || classifyDustMinOut(inP, minOutP) === "CRITICAL") {
      const cf = normalizeFinding({ id: "DRN-010", severity: "CRITICAL", points: 60, title: `Unbounded Truncated Meteora DLMM Swap (in=${inP.toString()}, minOut=${minOutP.toString()})`, detail: `Meteora DLMM swap specifies zero/dust minOut or extreme input with truncated layout (${bytes.length}B, ${accts.length} accts).` });
      findings.push(cf);
      return { decoded: false, opaque: true, reason: "truncated_unbounded_meteora", action: "MeteoraDLMM::UnboundedSwap", detail: cf.detail, accounts: [...accts], findings };
    }
  }
  const preMinB = isOrcaTwoHop ? 59 : 41;
  if (isSwapDisc && !isMeteora && bytes.length >= preMinB && (bytes.length < minBytes || accts.length < minAccts)) {
    const a1p = readU64LE(bytes, 8);
    const a2p = readU64LE(bytes, 16);
    const isExactInP = bytes[flagOff] === 1;
    const inP = isExactInP ? a1p : a2p;
    const minOutP = isExactInP ? a2p : a1p;
    const dustP = classifyDustMinOut(inP, minOutP);
    if (bytes[flagOff] <= 1 && (inP >= UNLIMITED_APPROVE_THRESHOLD || dustP === "CRITICAL")) {
      const cf = normalizeFinding({
        id: "DRN-010",
        severity: "CRITICAL",
        points: 60,
        title: `Unbounded ${progInfo.name} Swap (in=${inP.toString()}, minOut=${minOutP.toString()})`,
        detail: `${progInfo.name} swap specifies zero/dust minimum output or extreme max-in (${bytes.length}B, ${accts.length} accts).`
      });
      findings.push(cf);
      return { decoded: true, opaque: true, reason: "truncated_unbounded_swap", action: `${progInfo.name.replace(/\s+/g, "")}::Swap`, detail: cf.detail, inAmountRaw: inP.toString(), minOutRaw: minOutP.toString(), accounts: [...accts], findings };
    }
  }

  if (isSwapDisc && bytes.length >= minBytes && accts.length >= minAccts) {
    const badBoolFlag = !isMeteora && (
      bytes[flagOff] > 1 ||
      (isOrca && !isOrcaTwoHop && bytes[41] > 1) ||
      (isOrcaTwoHop && (bytes[25] > 1 || bytes[26] > 1))
    );
    if (badBoolFlag) {
      const f = normalizeFinding({
        id: "DRN-007",
        severity: "HIGH",
        points: 35,
        title: `Opaque / Malformed ${progInfo.name} Swap Flag`,
        detail: `${progInfo.name} swap carries non-boolean direction/input flag byte — fail-closed.`
      });
      findings.push(f);
      return { decoded: false, opaque: true, reason: "malformed_clmm_flag", action: `${progInfo.name.replace(/\s+/g, "")}::OpaqueInstruction`, detail: f.detail, accounts: [...accts], findings };
    }
    const a1 = readU64LE(bytes, 8);
    const a2 = readU64LE(bytes, 16);
    // Meteora DLMM swap, swap2, swap_exact_out, and swap_exact_out2 ALL place input/max_in_amount at bytes 8..16 and min_out/out_amount at bytes 16..24
    const isExactIn = isMeteora ? true : bytes[flagOff] === 1;
    const inAmt = isExactIn ? a1 : a2;
    const minOut = isExactIn ? a2 : a1;

    const dustSev = classifyDustMinOut(inAmt, minOut);
    if (inAmt >= UNLIMITED_APPROVE_THRESHOLD || dustSev === "CRITICAL") {
      findings.push(normalizeFinding({
        id: "DRN-010",
        severity: "CRITICAL",
        points: 60,
        title: `Unbounded ${progInfo.name} Swap (in=${inAmt.toString()}, minOut=${minOut.toString()})`,
        detail: `${progInfo.name} swap specifies zero/dust minimum output or extreme input amount, allowing sandwich/drain extraction.`
      }));
    } else if (dustSev === "HIGH") {
      findings.push(normalizeFinding({
        id: "DRN-010",
        severity: "HIGH",
        points: 35,
        title: `Extreme ${progInfo.name} Swap Ratio (in=${inAmt.toString()}, minOut=${minOut.toString()})`,
        detail: `${progInfo.name} swap specifies suspiciously wide in/minOut ratio.`
      }));
    }

    if (isMeteoraV2) {
      const slicesLen = readU32LE(bytes, 24);
      if (slicesLen > 32 || bytes.length < 28 + slicesLen * 2) {
        const f = normalizeFinding({ id: "DRN-007", severity: "HIGH", points: 35, title: "Truncated Meteora DLMM v2 RemainingAccountsInfo", detail: `Meteora DLMM v2 swap has truncated RemainingAccountsInfo (${bytes.length}B, slices=${slicesLen}).` });
        findings.push(f);
        return { decoded: false, opaque: true, reason: "truncated_meteora_v2", action: "MeteoraDLMM::OpaqueInstruction", detail: f.detail, accounts: [...accts], findings };
      }
    }
    if (isOrcaSwapV2 || isOrcaTwoHopV2) {
      const optOff = isOrcaTwoHopV2 ? 59 : 42;
      const optTag = bytes[optOff];
      let badOpt = optTag > 1;
      if (!badOpt && optTag === 1) {
        if (bytes.length < optOff + 5) {
          badOpt = true;
        } else {
          const slicesLen = readU32LE(bytes, optOff + 1);
          if (slicesLen > 32 || bytes.length < optOff + 5 + slicesLen * 2) badOpt = true;
        }
      }
      if (badOpt) {
        const label = isOrcaTwoHopV2 ? "Orca TwoHopSwapV2" : "Orca SwapV2";
        const f = normalizeFinding({ id: "DRN-007", severity: "HIGH", points: 35, title: `Malformed ${label} RemainingAccountsInfo Option`, detail: `${label} carries invalid or truncated Option<RemainingAccountsInfo> at byte ${optOff} (tag=${optTag}, len=${bytes.length}B).` });
        findings.push(f);
        return { decoded: false, opaque: true, reason: "malformed_orca_v2", action: "OrcaWhirlpool::OpaqueInstruction", detail: f.detail, accounts: [...accts], findings };
      }
    }
    let authority = null, sourceAccount = null, destinationAccount = null, inputMint = null, outputMint = null, candidateOutputMints = null, intermediateDest = null, intermediateSrc = null;
    if (isMeteora) {
      authority = accts[10];
      sourceAccount = accts[4];
      destinationAccount = accts[5];
      candidateOutputMints = [accts[6], accts[7]];
    } else if (programId === RAYDIUM_CLMM_PROGRAM) {
      authority = accts[0];
      sourceAccount = accts[3];
      destinationAccount = accts[4];
      if (disc === "2b04ed0b1ac91e62" && accts.length >= 13) {
        inputMint = accts[11];
        outputMint = accts[12];
      }
    } else if (isOrca) {
      if (isOrcaTwoHopV2) {
        // Verified against official orca_whirlpools_client 2.0.2 / instructions/v2/two_hop_swap.rs:
        // 0 whirlpool_one, 1 whirlpool_two, 2 token_mint_input, 3 token_mint_intermediate, 4 token_mint_output,
        // 5 token_program_input, 6 token_program_intermediate, 7 token_program_output, 8 token_owner_account_input,
        // 9 token_vault_one_input, 10 token_vault_one_intermediate, 11 token_vault_two_intermediate,
        // 12 token_vault_two_output, 13 token_owner_account_output, 14 token_authority (signer)
        authority = accts[14];
        sourceAccount = accts[8];
        destinationAccount = accts[13];
        inputMint = accts[2];
        outputMint = accts[4];
      } else if (isOrcaTwoHopV1) {
        const aToBOne = bytes[25] === 1;
        const aToBTwo = bytes[26] === 1;
        authority = accts[1];
        sourceAccount = aToBOne ? accts[4] : accts[6];
        intermediateDest = aToBOne ? accts[6] : accts[4];
        intermediateSrc = aToBTwo ? accts[8] : accts[10];
        destinationAccount = aToBTwo ? accts[10] : accts[8];
      } else {
        const isV2 = disc === "2b04ed0b1ac91e62";
        const aToB = bytes[41] === 1;
        if (isV2 && accts.length >= 11) {
          authority = accts[3];
          sourceAccount = aToB ? accts[7] : accts[9];
          destinationAccount = aToB ? accts[9] : accts[7];
          inputMint = aToB ? accts[5] : accts[6];
          outputMint = aToB ? accts[6] : accts[5];
        } else {
          authority = accts[1];
          sourceAccount = aToB ? accts[3] : accts[5];
          destinationAccount = aToB ? accts[5] : accts[3];
        }
      }
    }

    return checkDestAndEmit({
      action: `${progInfo.name.replace(/\s+/g, "")}::${isOrcaTwoHop ? "TwoHopSwap" : "Swap"}`,
      detail: `${progInfo.name} swap in=${inAmt.toString()} minOut=${minOut.toString()}`,
      inAmount: inAmt,
      minOut,
      sourceAccount,
      destinationAccount,
      authority,
      inputMint,
      outputMint,
      candidateOutputMints,
      intermediateDest,
      intermediateSrc
    });
  }

  const f = normalizeFinding({
    id: "DRN-007",
    severity: "HIGH",
    points: 35,
    title: `Opaque / Undecoded Trusted DEX Instruction (${progInfo.name})`,
    detail: `Trusted program ${progInfo.name} received undecodable or truncated payload (${bytes.length}B, ${accts.length} accts, disc=${disc || "none"}) — fail-closed.`
  });
  findings.push(f);
  return { decoded: false, opaque: true, reason: "undecodable_dex_instruction", action: `${progInfo.name.replace(/\s+/g, "")}::OpaqueInstruction`, detail: f.detail, accounts: [...accts], findings };
}

/**
 * EV-10 / EV-11: Decode full SPL / Token-2022 Token Account metadata (mint, owner, amount, delegate, state, closeAuthority).
 */
export function decodeTokenAccountMeta(base64OrBytes) {
  if (!base64OrBytes) return null;
  let u8 = asByteView(base64OrBytes);
  if (!u8) {
    if (typeof base64OrBytes === "string") u8 = decodeBase64(base64OrBytes);
    else if (Array.isArray(base64OrBytes) && typeof base64OrBytes[0] === "string") u8 = decodeBase64(base64OrBytes[0]);
    else return null;
  }
  if (u8.length < 72 || u8.length === 82 || u8.length === 355) return null;
  if (u8.length >= 166 && u8[165] !== 2) return null;
  const mint = encodeBase58(u8.subarray(0, 32));
  const tokenOwner = encodeBase58(u8.subarray(32, 64));
  const amountRaw = readU64LE(u8, 64).toString();
  let delegate = null;
  let hasDelegate = false;
  let delegatedAmountRaw = "0";
  let state = null;
  let closeAuthority = null;
  if (u8.length >= 109) {
    const delTag = readU32LE(u8, 72);
    if (delTag === 1) {
      hasDelegate = true;
      delegate = encodeBase58(u8.subarray(76, 108));
      if (u8.length >= 129) delegatedAmountRaw = readU64LE(u8, 121).toString();
    }
    state = u8[108];
  }
  if (u8.length >= 165) {
    const closeTag = readU32LE(u8, 129);
    if (closeTag === 1) closeAuthority = encodeBase58(u8.subarray(133, 165));
  }
  const decimals = inferKnownMintDecimals(mint);
  return {
    mint,
    owner: tokenOwner,
    tokenOwner,
    decimals,
    amountRaw,
    hasDelegate,
    delegate,
    delegatedAmountRaw,
    state,
    closeAuthority,
    dataLength: u8.length
  };
}

export function inferKnownMintDecimals(mint) {
  if (typeof mint !== "string" || !mint) return null;
  if (KNOWN_USD_STABLE_MINTS.has(mint)) return 6;
  if (mint === WSOL_MINT_ADDR) return 9;
  return null;
}

export function decodeTokenAmountFromAccountData(base64Data) {
  const meta = decodeTokenAccountMeta(base64Data);
  return meta ? meta.amountRaw : null;
}

/**
 * Pure-JS Solana Address Lookup Table account decoder (56B header + N*32B pubkeys).
 */
export function decodeAddressLookupTableBytes(base64OrBytes) {
  let u8 = asByteView(base64OrBytes) || new Uint8Array(0);
  if (u8.length > 0) { /* cross-realm byte view accepted */ }
  else if (typeof base64OrBytes === "string") {
    try { u8 = decodeBase64(base64OrBytes); } catch { return []; }
  }
  if (u8.length < 56 || (u8.length - 56) % 32 !== 0) return [];
  if (readU32LE(u8, 0) !== 1) return [];
  const count = (u8.length - 56) / 32;
  if (count > 256) return [];
  const addrs = [];
  for (let i = 0; i < count; i++) {
    addrs.push(encodeBase58(u8.subarray(56 + i * 32, 56 + (i + 1) * 32)));
  }
  return addrs;
}

/**
 * EV-01 / EV-11 / GUARD-2: Extract complete decoded outflow, Jito MEV tips, ATA creations,
 * WSOL self-wraps, Agave SIMD-0170 CU fees, and DEX swap roles.
 */
export function extractDecodedOutflow(decoded, opts = {}) {
  const keys = decoded?.accountKeys || [];
  const numSigners = Number(decoded?.header?.numRequiredSignatures || 1);
  const signers = new Set(keys.slice(0, Math.max(1, numSigners)));
  const feePayer = decoded?.feePayer || keys[0] || null;
  const tokenAccountMeta = opts?.tokenAccountMeta || null;

  // First pass: capture same-tx AToken::Create / CreateIdempotent creations so DEX destination checks see them!
  const sameTxAtas = {};
  const accountCreations = [];
  for (const ix of decoded?.instructions || []) {
    const data = ix.data instanceof Uint8Array ? ix.data : new Uint8Array(0);
    if (ix.programId === ATOKEN_PROGRAM && (data.length === 0 || (data.length === 1 && (data[0] === 0 || data[0] === 1))) && (ix.accounts || []).length >= 4) {
      const payer = ix.accounts[0] || null;
      const account = ix.accounts[1] || null;
      const walletOwner = ix.accounts[2] || null;
      const mint = ix.accounts[3] || null;
      const tokenProgram = ix.accounts[5] || TOKEN_PROGRAM_ID;
      if (account && walletOwner && mint && isCanonicalAtaOf(account, walletOwner, mint)) {
        sameTxAtas[account] = { owner: walletOwner, mint, tokenProgram };
        accountCreations.push({
          kind: data.length === 0 || data[0] === 0 ? "AToken::Create" : "AToken::CreateIdempotent",
          ixIndex: ix.index,
          payer,
          account,
          walletOwner,
          mint,
          tokenProgram
        });
      }
    }
  }

  let solOut = 0n;
  let feePayerSolOut = 0n;
  let feePayerSolIn = 0n;
  let jitoTipLamports = 0n;
  let selfWsolWrapLamports = 0n;
  const signerSolOutByAddress = {};
  const signerSolInByAddress = {};
  const mevTipRecipients = [];
  let estimatedThirdPartyAtaRentLamports = 0n;
  let estimatedSelfAtaRentLamports = 0n;
  const thirdPartyAtaOwners = [];
  for (const c of accountCreations) {
    if (!c.payer || !signers.has(c.payer)) continue;
    const estRent = computeRentExemptMinimumLamports(c.tokenProgram === TOKEN_2022_PROGRAM_ID ? 2048 : 165);
    if (c.walletOwner && c.walletOwner !== c.payer && !signers.has(c.walletOwner)) {
      estimatedThirdPartyAtaRentLamports += estRent;
      if (!thirdPartyAtaOwners.includes(c.walletOwner)) thirdPartyAtaOwners.push(c.walletOwner);
    } else if (c.walletOwner === feePayer && c.payer === feePayer) {
      estimatedSelfAtaRentLamports += estRent;
    }
  }
  let cuLimit = null;
  let cuPriceMicro = null;
  let builtinIxCount = 0;
  let nonBuiltinIxCount = 0;
  let precompileSigCount = 0;

  const solTransfers = [];
  const tokenTransfers = [];
  const tokenBurns = [];
  const tokenCloses = [];
  const tokenApprovals = [];
  const tokenCloseAuthoritySets = [];
  let computeBudgetUnitsSeen = 0;
  let computeBudgetPriceSeen = 0;
  let computeBudgetLegacySeen = 0;
  let computeBudgetMalformed = false;
  const unknownPrograms = [];
  const opaqueDexInstructions = [];
  const decodedDexSwaps = [];
  const programs = [];
  const unparsedSystemOpcodes = [];
  let unresolvedAltRefs = 0;
  const KNOWN_SYSTEM_OPCODES = new Set([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);

  // Detect SyncNative accounts for WSOL double-count suppression
  const syncNativeAccounts = new Set();
  for (const ix of decoded?.instructions || []) {
    const data = ix.data instanceof Uint8Array ? ix.data : new Uint8Array(0);
    if ((ix.programId === TOKEN_PROGRAM_ID || ix.programId === TOKEN_2022_PROGRAM_ID) && data.length === 1 && data[0] === 17 && ix.accounts?.[0]) {
      syncNativeAccounts.add(ix.accounts[0]);
    }
  }

  for (const ix of decoded?.instructions || []) {
    const data = ix.data instanceof Uint8Array ? ix.data : new Uint8Array(0);
    const info = KNOWN_PROGRAMS[ix.programId];
    if (!programs.includes(ix.programId)) programs.push(ix.programId);
    if (!(info && info.trusted) && !unknownPrograms.includes(ix.programId)) unknownPrograms.push(ix.programId);

    if (BUILTIN_CU_PROGRAMS.has(ix.programId)) builtinIxCount += 1;
    else nonBuiltinIxCount += 1;

    if ((ix.programId === ED25519_PRECOMPILE || ix.programId === SECP256K1_PRECOMPILE || ix.programId === SECP256R1_PRECOMPILE) && data.length >= 1) {
      precompileSigCount += data[0];
    }

    if (String(ix.programId || "").startsWith("ALT_INDEX_") || (ix.accounts || []).some((a) => String(a || "").startsWith("ALT_INDEX_"))) {
      unresolvedAltRefs += 1;
    }

    if (TRUSTED_DEX_PROGRAMS.has(ix.programId)) {
      const dexDec = decodeDexInstruction(ix.programId, data, ix.accounts || [], signers, { sameTxAtas, tokenAccountMeta, feePayer });
      if (dexDec.opaque) {
        opaqueDexInstructions.push({ index: ix.index, programId: ix.programId, reason: dexDec.reason || "opaque", accounts: [...(ix.accounts || [])] });
      } else if (dexDec.decoded && dexDec.inAmountRaw !== undefined) {
        decodedDexSwaps.push({
          index: ix.index,
          programId: ix.programId,
          action: dexDec.action,
          inAmountRaw: dexDec.inAmountRaw,
          minOutRaw: dexDec.minOutRaw,
          slippageBps: dexDec.slippageBps ?? null,
          sourceAccount: dexDec.sourceAccount || null,
          destinationAccount: dexDec.destinationAccount || null,
          authority: dexDec.authority || null,
          inputMint: dexDec.inputMint || null,
          outputMint: dexDec.outputMint || null,
          inputDecimals: Number.isInteger(dexDec.inputDecimals) ? dexDec.inputDecimals : null,
          destOwnerVerified: Boolean(dexDec.destOwnerVerified),
          destOwnerMismatch: Boolean(dexDec.destOwnerMismatch),
          dynamicInput: Boolean(dexDec.dynamicInput),
          accounts: [...(ix.accounts || [])]
        });
      }
    }

    if (ix.programId === COMPUTE_BUDGET_PROGRAM) {
      if (data.length < 1) {
        computeBudgetMalformed = true;
      } else if (data[0] === 0 && data.length === 9) {
        computeBudgetLegacySeen += 1;
        cuLimit = BigInt(readU32LE(data, 1));
        const addFee = BigInt(readU32LE(data, 5));
        if (addFee > 0n && cuLimit > 0n) cuPriceMicro = (addFee * 1_000_000n) / cuLimit;
      } else if (data[0] === 2 && data.length === 5) {
        computeBudgetUnitsSeen += 1;
        cuLimit = BigInt(readU32LE(data, 1));
      } else if (data[0] === 3 && data.length === 9) {
        computeBudgetPriceSeen += 1;
        cuPriceMicro = readU64LE(data, 1);
      } else if ((data[0] === 1 && data.length === 5) || (data[0] === 4 && data.length === 5)) {
        // RequestHeapFrame (1) / SetLoadedAccountsDataSizeLimit (4)
      } else {
        computeBudgetMalformed = true;
      }
    } else if (ix.programId === SYSTEM_PROGRAM) {
      if (data.length < 4) {
        unparsedSystemOpcodes.push("truncated");
      } else {
        const disc = readU32LE(data, 0);
        const addSolFlow = (kind, from, to, lamports, counted) => {
          if (counted) {
            solOut += lamports;
            if (from === feePayer) feePayerSolOut += lamports;
            if (from && signers.has(from)) {
              signerSolOutByAddress[from] = ((signerSolOutByAddress[from] ? BigInt(signerSolOutByAddress[from]) : 0n) + lamports).toString();
            }
            if (to && from !== to) {
              if (to === feePayer) feePayerSolIn += lamports;
              if (signers.has(to)) {
                signerSolInByAddress[to] = ((signerSolInByAddress[to] ? BigInt(signerSolInByAddress[to]) : 0n) + lamports).toString();
              }
            }
            if (to && MEV_TIP_ACCOUNTS.has(to)) {
              jitoTipLamports += lamports;
              if (!mevTipRecipients.includes(to)) mevTipRecipients.push(to);
            }
            if (to && syncNativeAccounts.has(to)) {
              const meta = sameTxAtas[to] || tokenAccountMeta?.[to] || null;
              if (meta && meta.mint === WSOL_MINT_ADDR && signers.has(meta.owner)) {
                selfWsolWrapLamports += lamports;
              }
            }
          }
          solTransfers.push({ kind, from, to, lamports: lamports.toString(), countedAsOutflow: counted });
        };

        if (disc === 2 && data.length >= 12) {
          const lamports = readU64LE(data, 4);
          const from = ix.accounts[0] || null;
          const to = ix.accounts[1] || null;
          addSolFlow("System::Transfer", from, to, lamports, Boolean(signers.has(from) && to && from !== to));
        } else if (disc === 0 && data.length >= 52) {
          const lamports = readU64LE(data, 4);
          const from = ix.accounts[0] || null;
          const to = ix.accounts[1] || null;
          addSolFlow("System::CreateAccount", from, to, lamports, Boolean(from && to && from !== to));
        } else if (disc === 3) {
          let parsed = false;
          if (data.length >= 44) {
            const seedLenBig = readU64LE(data, 36);
            if (seedLenBig <= 64n) {
              const lamOff = 44 + Number(seedLenBig);
              if (data.length >= lamOff + 8) {
                const lamports = readU64LE(data, lamOff);
                const from = ix.accounts[0] || null;
                const to = ix.accounts[1] || null;
                addSolFlow("System::CreateAccountWithSeed", from, to, lamports, Boolean(from && to && from !== to));
                parsed = true;
              }
            }
          }
          if (!parsed) unparsedSystemOpcodes.push(3);
        } else if (disc === 5 && data.length >= 12) {
          const lamports = readU64LE(data, 4);
          const from = ix.accounts[0] || null;
          const to = ix.accounts[1] || null;
          addSolFlow("System::WithdrawNonceAccount", from, to, lamports, Boolean(from && to && from !== to));
        } else if (disc === 11 && data.length >= 12) {
          const lamports = readU64LE(data, 4);
          const from = ix.accounts[0] || null;
          const to = ix.accounts[2] || ix.accounts[1] || null;
          addSolFlow("System::TransferWithSeed", from, to, lamports, Boolean(from && to && from !== to));
        } else if (!KNOWN_SYSTEM_OPCODES.has(disc) || (disc === 0 && data.length < 52) || (disc === 2 && data.length < 12) || ((disc === 5 || disc === 11) && data.length < 12)) {
          unparsedSystemOpcodes.push(disc);
        }
      }
    } else if ((ix.programId === TOKEN_PROGRAM_ID || ix.programId === TOKEN_2022_PROGRAM_ID) && data.length >= 1) {
      const tokSubList = data[0] === 255
        ? (unpackTokenBatchInstruction(ix).ok ? unpackTokenBatchInstruction(ix).subInstructions : [])
        : [ix];
      for (const tix of tokSubList) {
      const tdata = asByteView(tix.data) || new Uint8Array(0);
      if (tdata.length < 1) continue;
      const op = tdata[0];
      if (op === 9 && tdata.length === 1) {
        tokenCloses.push({
          account: tix.accounts[0] || null,
          destination: tix.accounts[1] || null,
          authority: tix.accounts[2] || null
        });
      } else if (tix.programId === TOKEN_2022_PROGRAM_ID && op === 38) {
        tokenCloses.push({
          kind: "Token2022::WithdrawExcessLamports",
          account: tix.accounts[0] || null,
          destination: tix.accounts[1] || null,
          authority: tix.accounts[2] || null
        });
      } else if ((op === 4 && tdata.length >= 9) || (op === 13 && tdata.length >= 10)) {
        tokenApprovals.push({
          source: tix.accounts[0] || null,
          delegate: op === 4 ? (tix.accounts[1] || null) : (tix.accounts[2] || null),
          amountRaw: readU64LE(tdata, 1).toString()
        });
      } else if (op === 6 && tdata.length >= 3 && tdata[1] === 3) {
        const newAuth = tdata[2] === 1 && tdata.length >= 35 ? encodeBase58(tdata.subarray(3, 35)) : null;
        tokenCloseAuthoritySets.push({
          account: tix.accounts[0] || null,
          newAuthority: newAuth
        });
      } else if (op === 3 && tdata.length >= 9) {
        const src = tix.accounts[0] || null;
        const dest = tix.accounts[1] || null;
        const auth = tix.accounts[2] || null;
        const srcMeta = src ? (tokenAccountMeta?.[src] || sameTxAtas[src] || null) : null;
        const destMeta = dest ? (tokenAccountMeta?.[dest] || sameTxAtas[dest] || null) : null;
        const isSelfTransfer = Boolean(
          (src && dest && src === dest) ||
          (srcMeta?.owner && destMeta?.owner && srcMeta.owner === destMeta.owner && signers.has(srcMeta.owner) && (!srcMeta?.mint || !destMeta?.mint || srcMeta.mint === destMeta.mint))
        );
        tokenTransfers.push({
          kind: "SPL::Transfer",
          source: src,
          destination: dest,
          authority: auth,
          mint: srcMeta?.mint || null,
          decimals: Number.isInteger(srcMeta?.decimals) ? srcMeta.decimals : null,
          mintProvenance: srcMeta?.mint ? "rpc-account" : "unresolved",
          sourceOwner: srcMeta?.owner || null,
          destinationOwner: destMeta?.owner || null,
          isSelfTransfer,
          amountRaw: readU64LE(tdata, 1).toString()
        });
      } else if (op === 12 && tdata.length >= 10) {
        const src = tix.accounts[0] || null;
        const mint = tix.accounts[1] || null;
        const dest = tix.accounts[2] || null;
        const auth = tix.accounts[3] || null;
        const srcMeta = src ? (tokenAccountMeta?.[src] || sameTxAtas[src] || null) : null;
        const destMeta = dest ? (tokenAccountMeta?.[dest] || sameTxAtas[dest] || null) : null;
        const isSelfTransfer = Boolean(
          (src && dest && src === dest) ||
          (srcMeta?.owner && destMeta?.owner && srcMeta.owner === destMeta.owner && signers.has(srcMeta.owner) && (!srcMeta?.mint || srcMeta.mint === mint) && (!destMeta?.mint || destMeta.mint === mint))
        );
        tokenTransfers.push({
          kind: "SPL::TransferChecked",
          source: src,
          mint,
          destination: dest,
          authority: auth,
          decimals: tdata[9],
          mintProvenance: "wire",
          sourceOwner: srcMeta?.owner || null,
          destinationOwner: destMeta?.owner || null,
          isSelfTransfer,
          amountRaw: readU64LE(tdata, 1).toString()
        });
      } else if (tix.programId === TOKEN_2022_PROGRAM_ID && op === 26 && tdata.length >= 19 && tdata[1] === 1) {
        const src = tix.accounts[0] || null;
        const mint = tix.accounts[1] || null;
        const dest = tix.accounts[2] || null;
        const auth = tix.accounts[3] || null;
        const srcMeta = src ? (tokenAccountMeta?.[src] || sameTxAtas[src] || null) : null;
        const destMeta = dest ? (tokenAccountMeta?.[dest] || sameTxAtas[dest] || null) : null;
        const isSelfTransfer = Boolean(
          (src && dest && src === dest) ||
          (srcMeta?.owner && destMeta?.owner && srcMeta.owner === destMeta.owner && signers.has(srcMeta.owner) && (!srcMeta?.mint || srcMeta.mint === mint) && (!destMeta?.mint || destMeta.mint === mint))
        );
        tokenTransfers.push({
          kind: "Token2022::TransferCheckedWithFee",
          source: src,
          mint,
          destination: dest,
          authority: auth,
          decimals: tdata[10],
          mintProvenance: "wire",
          sourceOwner: srcMeta?.owner || null,
          destinationOwner: destMeta?.owner || null,
          isSelfTransfer,
          amountRaw: readU64LE(tdata, 2).toString(),
          feeRaw: readU64LE(tdata, 11).toString()
        });
      } else if ((op === 8 && tdata.length >= 9) || (op === 15 && tdata.length >= 10)) {
        const src = tix.accounts[0] || null;
        const mint = tix.accounts[1] || null;
        tokenBurns.push({
          kind: op === 8 ? "SPL::Burn" : "SPL::BurnChecked",
          source: src,
          mint,
          decimals: op === 15 ? tdata[9] : (tokenAccountMeta?.[src]?.decimals ?? null),
          amountRaw: readU64LE(tdata, 1).toString()
        });
      }
      } // end tokSubList
    } else if (ix.programId === VOTE_PROGRAM_ID && data.length >= 12) {
      const vDisc = readU32LE(data, 0);
      if (vDisc === 3) {
        const lam = readU64LE(data, 4);
        const from = ix.accounts[0] || null;
        const to = ix.accounts[1] || null;
        if (lam > 0n) {
          solOut += lam;
          if (to && MEV_TIP_ACCOUNTS.has(to)) {
            jitoTipLamports += lam;
            if (!mevTipRecipients.includes(to)) mevTipRecipients.push(to);
          }
          if (to && from !== to) {
            if (to === feePayer) feePayerSolIn += lam;
            if (signers.has(to)) signerSolInByAddress[to] = ((signerSolInByAddress[to] ? BigInt(signerSolInByAddress[to]) : 0n) + lam).toString();
          }
          solTransfers.push({ kind: "Vote::Withdraw", from, to, lamports: lam.toString(), countedAsOutflow: true });
        }
      }
    } else if (ix.programId === STAKE_PROGRAM && data.length >= 12) {
      const sDisc = readU32LE(data, 0);
      if (sDisc === 4 || sDisc === 3 || sDisc === 16 || sDisc === 17) {
        const lam = readU64LE(data, 4);
        const from = ix.accounts[0] || null;
        const to = ix.accounts[1] || null;
        if (lam > 0n) {
          solOut += lam;
          if (from === feePayer) feePayerSolOut += lam;
          if (to && MEV_TIP_ACCOUNTS.has(to)) {
            jitoTipLamports += lam;
            if (!mevTipRecipients.includes(to)) mevTipRecipients.push(to);
          }
          if (sDisc === 4 && to && from !== to) {
            if (to === feePayer) feePayerSolIn += lam;
            if (signers.has(to)) signerSolInByAddress[to] = ((signerSolInByAddress[to] ? BigInt(signerSolInByAddress[to]) : 0n) + lam).toString();
          }
          solTransfers.push({
            kind: sDisc === 4 ? "Stake::Withdraw" : sDisc === 3 ? "Stake::Split" : sDisc === 16 ? "Stake::MoveStake" : "Stake::MoveLamports",
            from,
            to,
            lamports: lam.toString(),
            countedAsOutflow: true
          });
        }
      }
    }
  }

  // Agave SIMD-0170 default CU estimation + clamped explicit CU limit (Agave caps SetComputeUnitLimit at 1,400,000 CU)
  const defaultCu = BigInt(builtinIxCount) * BUILTIN_CU_LIMIT_PER_IX + BigInt(nonBuiltinIxCount) * DEFAULT_CU_LIMIT_PER_IX;
  const cappedDefaultCu = defaultCu > MAX_TX_CU_LIMIT ? MAX_TX_CU_LIMIT : (defaultCu > 0n ? defaultCu : DEFAULT_CU_LIMIT_PER_IX);
  const clampedExplicitCu = cuLimit !== null ? (cuLimit > MAX_TX_CU_LIMIT ? MAX_TX_CU_LIMIT : cuLimit) : null;
  const effCuLimit = clampedExplicitCu !== null ? clampedExplicitCu : cappedDefaultCu;
  const priorityFeeLamports = cuPriceMicro !== null ? (effCuLimit * cuPriceMicro + 999_999n) / 1_000_000n : 0n;
  const signatureFeeLamports = BigInt(Math.max(1, numSigners) + precompileSigCount) * BASE_SIG_FEE_LAMPORTS;
  const nonBenignCloseDests = tokenCloses
    .filter((tc) => {
      if (!tc || !tc.destination) return false;
      const acctMeta = tc.account ? (tokenAccountMeta?.[tc.account] || sameTxAtas[tc.account] || null) : null;
      const isBenign = Boolean(
        tc.kind !== "Token2022::WithdrawExcessLamports" &&
        tc.destination === tc.authority &&
        signers.has(tc.destination) &&
        (acctMeta?.owner ? acctMeta.owner === tc.destination : tc.destination === feePayer)
      );
      return !isBenign;
    })
    .map((tc) => tc.destination);
  const recipients = [...new Set([
    ...solTransfers.filter((t) => t.countedAsOutflow && t.to).map((t) => t.to),
    ...tokenTransfers.filter((t) => !t.isSelfTransfer && t.destination).map((t) => t.destination),
    ...thirdPartyAtaOwners,
    ...nonBenignCloseDests
  ])];

  return {
    feePayer,
    solOutLamports: solOut.toString(),
    feePayerSolOutLamports: feePayerSolOut.toString(),
    feePayerSolInLamports: feePayerSolIn.toString(),
    signerSolOutByAddress,
    signerSolInByAddress,
    estimatedThirdPartyAtaRentLamports: estimatedThirdPartyAtaRentLamports.toString(),
    estimatedSelfAtaRentLamports: estimatedSelfAtaRentLamports.toString(),
    solOutSol: lamportsToSolNumber(solOut),
    signatureFeeLamports: signatureFeeLamports.toString(),
    priorityFeeLamports: priorityFeeLamports.toString(),
    jitoTipLamports: jitoTipLamports.toString(),
    mevTipRecipients,
    selfWsolWrapLamports: selfWsolWrapLamports.toString(),
    accountCreations,
    sameTxAtas,
    programs,
    unknownPrograms,
    opaqueDexInstructions,
    decodedDexSwaps,
    recipients,
    solTransfers,
    tokenTransfers,
    tokenBurns,
    tokenCloses,
    tokenApprovals,
    tokenCloseAuthoritySets,
    computeBudgetAnomaly: computeBudgetMalformed || computeBudgetUnitsSeen > 1 || computeBudgetPriceSeen > 1 || computeBudgetLegacySeen > 0,
    unparsedSystemOpcodes,
    unresolvedAltRefs
  };
}

export function accountRowsToState(rows) {
  const lamportsByAddress = {};
  const tokenAmountByAddress = {};
  const accountMetaByAddress = {};
  for (const r of Array.isArray(rows) ? rows : []) {
    if (!r || !r.address) continue;
    if (r.closed === true) {
      lamportsByAddress[r.address] = "0";
      tokenAmountByAddress[r.address] = "0";
      accountMetaByAddress[r.address] = { lamports: "0", owner: null, exists: false, closed: true, dataLength: 0, tokenMint: null, tokenOwner: null, delegate: null, tokenState: null, hasDelegate: false, closeAuthority: null };
      continue;
    }
    if (r.lamports !== undefined && r.lamports !== null) lamportsByAddress[r.address] = String(r.lamports);
    const b64 = Array.isArray(r.data) ? r.data[0] : (typeof r.data === "string" ? r.data : null);
    const meta = b64 ? decodeTokenAccountMeta(b64) : null;
    if (meta && (r.owner === TOKEN_PROGRAM_ID || r.owner === TOKEN_2022_PROGRAM_ID || !r.owner)) {
      tokenAmountByAddress[r.address] = meta.amountRaw;
    }
    if (r.tokenAmountRaw !== undefined && r.tokenAmountRaw !== null) tokenAmountByAddress[r.address] = String(r.tokenAmountRaw);
    accountMetaByAddress[r.address] = {
      lamports: r.lamports !== undefined && r.lamports !== null ? String(r.lamports) : "0",
      owner: r.owner || null,
      exists: Boolean(r.owner && BigInt(String(r.lamports ?? "0")) > 0n),
      closed: false,
      dataLength: meta ? meta.dataLength : (b64 ? decodeBase64(b64).length : 0),
      tokenMint: meta ? meta.mint : null,
      tokenOwner: meta ? meta.tokenOwner : null,
      delegate: meta ? meta.delegate : null,
      hasDelegate: meta ? meta.hasDelegate : false,
      delegatedAmount: meta ? (meta.delegatedAmountRaw || "0") : "0",
      tokenState: meta ? meta.state : null,
      closeAuthority: meta ? meta.closeAuthority : null
    };
  }
  return { lamportsByAddress, tokenAmountByAddress, accountMetaByAddress };
}

/**
 * EV-10 + EV-11: Exact zero-blanket-tolerance simulated balance-delta checker.
 * Grants rent credit ONLY for cryptographically proven ATA creations (Track 3A top-level AToken::Create*,
 * Track 3B trusted-DEX CPI self-ATA) and enforces signer-owned token & co-signer SOL deltas.
 */
export function evaluateSimulatedBalanceDelta({
  decodedOutflow,
  pre,
  post,
  signers = null,
  innerInstructions = null,
  loadedKeys = null,
  simSource = "offline-fixture",
  decoded = null,
  toleranceLamports = SIM_DELTA_TOLERANCE_LAMPORTS
} = {}) {
  const feePayer = decodedOutflow?.feePayer || null;
  const preLam = pre?.lamportsByAddress?.[feePayer];
  const postLam = post?.lamportsByAddress?.[feePayer];
  if (!feePayer || preLam === undefined || postLam === undefined) {
    return { evaluated: false, reason: "fee_payer_pre_or_post_balance_unavailable", mismatch: false, tokenMismatches: [], signerMismatches: [] };
  }
  const signerSet = signers instanceof Set ? signers : new Set(Array.isArray(signers) ? signers : [feePayer]);
  const preBig = BigInt(preLam);
  const postBig = BigInt(postLam);
  const decodedFeePayerSol = BigInt(decodedOutflow.feePayerSolOutLamports ?? decodedOutflow.solOutLamports ?? "0");
  const fees = BigInt(decodedOutflow.signatureFeeLamports || "5000") + BigInt(decodedOutflow.priorityFeeLamports || "0");
  const tol = BigInt(toleranceLamports);

  // Track 3A: Cryptographically proven top-level AToken::Create / CreateIdempotent rent credit
  let provenRentLamports = 0n;
  let thirdPartyProvenRentLamports = 0n;
  const provenCreations = [];
  const credited = new Set();

  // Sum ALL top-level SOL transfers into each recipient account (prevents cross-signer ATA double-credit & round-trip CloseAccount laundering!)
  const preCreditedToAcct = new Map();
  const totalSolFundedToAcct = new Map();
  for (const st of decodedOutflow.solTransfers || []) {
    if (st && st.from && st.to) {
      const lamVal = safeParseBigInt(st.lamports, 0n);
      if (lamVal > 0n) {
        totalSolFundedToAcct.set(st.to, (totalSolFundedToAcct.get(st.to) || 0n) + lamVal);
        if (st.countedAsOutflow) {
          const key = `${st.from}:${st.to}`;
          preCreditedToAcct.set(key, (preCreditedToAcct.get(key) || 0n) + lamVal);
        }
      }
    }
  }

  // Track 3A: Top-level canonical AToken::Create/CreateIdempotent rent (feePayer OR co-signer creating its own ATA — W5-02 #16)
  const provenRentBySigner = new Map();
  for (const c of decodedOutflow.accountCreations || []) {
    if (!c || !c.payer || !c.account || credited.has(c.account)) continue;
    const isFeePayer = c.payer === feePayer;
    const isCosignerSelf = !isFeePayer && signerSet.has(c.payer) && c.walletOwner === c.payer;
    if (!isFeePayer && !isCosignerSelf) continue;
    if (!c.walletOwner || !c.mint || !isCanonicalAtaOf(c.account, c.walletOwner, c.mint)) continue;
    const preMeta = pre?.accountMetaByAddress?.[c.account] || null;
    const postMeta = post?.accountMetaByAddress?.[c.account] || null;
    if (!postMeta || !postMeta.exists) continue;
    const preOwnerOk = Boolean(preMeta) && (!preMeta.exists || preMeta.owner === null || preMeta.owner === SYSTEM_PROGRAM);
    const postOwnerOk = postMeta.owner === TOKEN_PROGRAM_ID || postMeta.owner === TOKEN_2022_PROGRAM_ID;
    const lenOk = postMeta.owner === TOKEN_PROGRAM_ID
      ? postMeta.dataLength === 165
      : (postMeta.dataLength >= 165 && postMeta.dataLength <= 2048);
    const stateOk = postMeta.tokenState === 1 || postMeta.tokenState === 2;
    const ownerMatch = postMeta.tokenOwner === c.walletOwner && postMeta.tokenMint === c.mint;
    const safeDelegate = !postMeta.hasDelegate && (postMeta.closeAuthority === null || postMeta.closeAuthority === c.walletOwner);
    if (preOwnerOk && postOwnerOk && lenOk && stateOk && ownerMatch && safeDelegate) {
      const preAcctLam = BigInt(preMeta.lamports || "0");
      const postAcctLam = BigInt(postMeta.lamports || "0");
      const exactRent = computeRentExemptMinimumLamports(postMeta.dataLength);
      const rentNeeded = exactRent > preAcctLam ? exactRent - preAcctLam : 0n;
      const actualGain = postAcctLam > preAcctLam ? postAcctLam - preAcctLam : 0n;
      const alreadyDecoded = totalSolFundedToAcct.get(c.account) || preCreditedToAcct.get(`${c.payer}:${c.account}`) || 0n;
      const uncreditedGain = actualGain > alreadyDecoded ? actualGain - alreadyDecoded : 0n;
      const credit = uncreditedGain < rentNeeded ? uncreditedGain : rentNeeded;
      if (credit > 0n) {
        credited.add(c.account);
        if (isFeePayer) {
          provenRentLamports += credit;
          if (c.walletOwner !== feePayer) thirdPartyProvenRentLamports += credit;
        } else {
          provenRentBySigner.set(c.payer, (provenRentBySigner.get(c.payer) || 0n) + credit);
        }
        provenCreations.push({ account: c.account, kind: c.kind, lamports: credit.toString(), walletOwner: c.walletOwner, payer: c.payer });
      }
    }
  }

  // Track 3B: Trusted-DEX / AToken CPI self-ATA creation (strictly feePayer canonical ATA, <= 2 per tx, exact rent)
  let cpiSelfCount = 0;
  const outerProgByIdx = new Map();
  for (const oix of decoded?.instructions || []) outerProgByIdx.set(oix.index, oix.programId);
  const opaqueIdxSet = new Set((decodedOutflow.opaqueDexInstructions || []).map((o) => o.index));
  if (Array.isArray(innerInstructions) && Array.isArray(loadedKeys) && post?.accountMetaByAddress && outerProgByIdx.size > 0) {
    for (const grp of innerInstructions) {
      const outerPid = outerProgByIdx.get(grp?.index) || null;
      const outerAllowed = outerPid === ATOKEN_PROGRAM || (TRUSTED_DEX_PROGRAMS.has(outerPid) && !opaqueIdxSet.has(grp?.index));
      if (!outerAllowed) continue;
      for (const ix of grp?.instructions || []) {
        if (cpiSelfCount >= 2) break;
        if (!ix || typeof ix.programIdIndex !== "number") continue;
        const pid = loadedKeys[ix.programIdIndex];
        if (pid !== SYSTEM_PROGRAM) continue;
        const cData = decodeCompiledInnerData(ix.data, { preferBase64: simSource !== "live-rpc", programId: SYSTEM_PROGRAM });
        if (cData.length < 52 || readU32LE(cData, 0) !== 0) continue;
        const from = loadedKeys[ix.accounts?.[0]];
        const newAcct = loadedKeys[ix.accounts?.[1]];
        const cpiLam = readU64LE(cData, 4);
        const space = readU64LE(cData, 12);
        const owner = encodeBase58(cData.subarray(20, 52));
        if (from !== feePayer || !newAcct || credited.has(newAcct)) continue;
        if (owner !== TOKEN_PROGRAM_ID && owner !== TOKEN_2022_PROGRAM_ID) continue;
        const preMeta = pre?.accountMetaByAddress?.[newAcct];
        const postMeta = post?.accountMetaByAddress?.[newAcct];
        if (!preMeta || preMeta.exists || !postMeta || !postMeta.exists) continue;
        if (postMeta.owner !== owner || BigInt(postMeta.dataLength) !== space) continue;
        const cpiLenOk = owner === TOKEN_PROGRAM_ID
          ? postMeta.dataLength === 165
          : (postMeta.dataLength >= 165 && postMeta.dataLength <= 2048);
        const cpiStateOk = postMeta.tokenState === 1 || postMeta.tokenState === 2;
        if (!cpiLenOk || !cpiStateOk) continue;
        if (postMeta.tokenOwner !== feePayer || !postMeta.tokenMint || !isCanonicalAtaOf(newAcct, feePayer, postMeta.tokenMint)) continue;
        if (postMeta.hasDelegate || (postMeta.closeAuthority && postMeta.closeAuthority !== feePayer)) continue;
        const exactRent = computeRentExemptMinimumLamports(postMeta.dataLength);
        const preAcctLam = BigInt(preMeta.lamports || "0");
        if (preAcctLam > 0n && preMeta.owner !== SYSTEM_PROGRAM) continue;
        const postAcctLam = BigInt(postMeta.lamports || "0");
        const actualGain = postAcctLam > preAcctLam ? postAcctLam - preAcctLam : 0n;
        const alreadyDecoded = totalSolFundedToAcct.get(newAcct) || 0n;
        const uncreditedGain = actualGain > alreadyDecoded ? actualGain - alreadyDecoded : 0n;
        const rentNeeded = exactRent > preAcctLam ? exactRent - preAcctLam : 0n;
        const credit = [cpiLam, rentNeeded, uncreditedGain].reduce((a, b) => (a < b ? a : b));
        if (credit > 0n) {
          credited.add(newAcct);
          provenRentLamports += credit;
          cpiSelfCount++;
          provenCreations.push({ account: newAcct, kind: "CPI::SelfATA", lamports: credit.toString(), walletOwner: feePayer });
        }
      }
    }
  }

  const decodedFeePayerSolIn = BigInt(decodedOutflow.feePayerSolInLamports || "0");
  const netDecodedFeePayerSol = decodedFeePayerSol - decodedFeePayerSolIn;
  const simulatedLoss = preBig - postBig;
  const unexplained = simulatedLoss - netDecodedFeePayerSol - fees - provenRentLamports;
  let solMismatch = unexplained > tol;

  // Check co-signer SOL balance mismatches AND post-sim program-owner (System::Assign) hijacks on ALL signers!
  const signerMismatches = [];
  for (const sAddr of signerSet) {
    const sPreMeta = pre?.accountMetaByAddress?.[sAddr] || null;
    const sPostMeta = post?.accountMetaByAddress?.[sAddr] || null;
    const expectedSignerOwner = sPreMeta?.owner || SYSTEM_PROGRAM;
    if (sPostMeta?.owner && sPostMeta.owner !== expectedSignerOwner) {
      signerMismatches.push({
        signer: sAddr,
        decodedOutLamports: "0",
        simulatedLossLamports: "0",
        unexplainedLamports: "0",
        reason: "post_sim_signer_owner_hijack"
      });
      if (sAddr === feePayer) solMismatch = true;
      continue;
    }
    if (sAddr === feePayer) continue;
    const sPre = pre?.lamportsByAddress?.[sAddr];
    const sPost = post?.lamportsByAddress?.[sAddr];
    if (sPre === undefined || sPost === undefined) continue;
    const sLoss = BigInt(sPre) - BigInt(sPost);
    const sDecoded = BigInt(decodedOutflow.signerSolOutByAddress?.[sAddr] || "0");
    const sDecodedIn = BigInt(decodedOutflow.signerSolInByAddress?.[sAddr] || "0");
    const sProvenRent = provenRentBySigner.get(sAddr) || 0n;
    const sAllowed = sDecoded - sDecodedIn + sProvenRent;
    if (sLoss - sAllowed > tol) {
      signerMismatches.push({
        signer: sAddr,
        decodedOutLamports: sAllowed.toString(),
        simulatedLossLamports: sLoss.toString(),
        unexplainedLamports: (sLoss - sAllowed).toString()
      });
    }
  }

  // Token balance mismatches (W7: verify post-sim dest ownership/mint, subtract non-self/SyncNative/DEX credits from dest gain!)
  const tokenMismatches = [];
  const decodedBySource = new Map();
  const nonSelfInboundToDest = new Map();
  for (const t of decodedOutflow.tokenTransfers || []) {
    if (t && !t.isSelfTransfer && t.destination && t.source !== t.destination) {
      const a = safeParseBigInt(t.amountRaw, 0n);
      if (a > 0n) nonSelfInboundToDest.set(t.destination, (nonSelfInboundToDest.get(t.destination) || 0n) + a);
    }
  }
  for (const ds of decodedOutflow.decodedDexSwaps || []) {
    if (ds && ds.destinationAccount && ds.minOutRaw) {
      const mo = safeParseBigInt(ds.minOutRaw, 0n);
      if (mo > 0n) nonSelfInboundToDest.set(ds.destinationAccount, (nonSelfInboundToDest.get(ds.destinationAccount) || 0n) + mo);
    }
  }
  const remainingSelfGainByDest = new Map();
  for (const t of decodedOutflow.tokenTransfers || []) {
    if (!t.source) continue;
    const amt = safeParseBigInt(t.amountRaw, 0n);
    if (amt <= 0n) continue;
    if (t.destination && t.source === t.destination) continue;
    if (t.isSelfTransfer) {
      let availDestGain = 0n;
      const srcPreMeta = pre?.accountMetaByAddress?.[t.source] || null;
      const destPostMeta = t.destination ? (post?.accountMetaByAddress?.[t.destination] || null) : null;
      const destOwnerOk = Boolean(
        destPostMeta &&
        (destPostMeta.owner === TOKEN_PROGRAM_ID || destPostMeta.owner === TOKEN_2022_PROGRAM_ID) &&
        Boolean(srcPreMeta?.tokenOwner && destPostMeta.tokenOwner === srcPreMeta.tokenOwner) &&
        Boolean(!srcPreMeta?.tokenMint || !destPostMeta.tokenMint || destPostMeta.tokenMint === srcPreMeta.tokenMint) &&
        (!destPostMeta.hasDelegate || destPostMeta.delegate === srcPreMeta?.tokenOwner) &&
        (!destPostMeta.closeAuthority || destPostMeta.closeAuthority === srcPreMeta?.tokenOwner)
      );
      if (t.destination && destOwnerOk) {
        if (remainingSelfGainByDest.has(t.destination)) {
          availDestGain = remainingSelfGainByDest.get(t.destination);
        } else {
          const destPreMeta = pre?.accountMetaByAddress?.[t.destination] || null;
          const dPre = pre?.tokenAmountByAddress?.[t.destination] !== undefined
            ? safeParseBigInt(pre.tokenAmountByAddress[t.destination], 0n)
            : ((destPreMeta && (destPreMeta.exists === false || destPreMeta.closed === true)) ? 0n : null);
          const dPost = post?.tokenAmountByAddress?.[t.destination] !== undefined ? safeParseBigInt(post.tokenAmountByAddress[t.destination], 0n) : null;
          let rawGain = (dPre !== null && dPost !== null && dPost > dPre) ? (dPost - dPre) : 0n;
          const otherIn = nonSelfInboundToDest.get(t.destination) || 0n;
          const isDexSwapDest = (decodedOutflow.decodedDexSwaps || []).some((ds) => ds && ds.destinationAccount === t.destination);
          if (isDexSwapDest) {
            availDestGain = 0n;
          } else {
            const syncWrapIn = destPostMeta.tokenMint === WSOL_MINT_ADDR ? (totalSolFundedToAcct.get(t.destination) || 0n) : 0n;
            const deduct = otherIn + syncWrapIn;
            let candGain = rawGain > deduct ? (rawGain - deduct) : 0n;
            if (destPostMeta.tokenMint === WSOL_MINT_ADDR && destPreMeta && destPostMeta) {
              const preDL = BigInt(destPreMeta.lamports || "0");
              const postDL = BigInt(destPostMeta.lamports || "0");
              const destLamGain = postDL > preDL ? (postDL - preDL) : 0n;
              const netWsolLamGain = destLamGain > syncWrapIn ? (destLamGain - syncWrapIn) : 0n;
              if (netWsolLamGain < candGain) candGain = netWsolLamGain;
            }
            availDestGain = candGain;
          }
          remainingSelfGainByDest.set(t.destination, availDestGain);
        }
      }
      const allowedSelfDebit = availDestGain < amt ? availDestGain : amt;
      if (allowedSelfDebit > 0n) {
        decodedBySource.set(t.source, (decodedBySource.get(t.source) || 0n) + allowedSelfDebit);
        if (t.destination) remainingSelfGainByDest.set(t.destination, availDestGain - allowedSelfDebit);
      }
      continue;
    }
    decodedBySource.set(t.source, (decodedBySource.get(t.source) || 0n) + amt);
  }
  for (const b of decodedOutflow.tokenBurns || []) {
    if (!b.source) continue;
    const amt = safeParseBigInt(b.amountRaw, 0n);
    if (amt > 0n) decodedBySource.set(b.source, (decodedBySource.get(b.source) || 0n) + amt);
  }
  for (const ds of decodedOutflow.decodedDexSwaps || []) {
    if (!ds.sourceAccount || !ds.inAmountRaw || ds.destOwnerMismatch) continue;
    const sPreM = pre?.accountMetaByAddress?.[ds.sourceAccount] || null;
    if (sPreM?.tokenOwner && ds.authority && sPreM.tokenOwner !== ds.authority) continue;
    if (ds.destinationAccount && sPreM?.tokenOwner) {
      const dMeta = post?.accountMetaByAddress?.[ds.destinationAccount] || pre?.accountMetaByAddress?.[ds.destinationAccount] || decodedOutflow.sameTxAtas?.[ds.destinationAccount] || null;
      const dOwn = dMeta?.tokenOwner || dMeta?.owner || null;
      if (dOwn && dOwn !== sPreM.tokenOwner && dOwn !== SYSTEM_PROGRAM) continue;
    }
    decodedBySource.set(ds.sourceAccount, (decodedBySource.get(ds.sourceAccount) || 0n) + safeParseBigInt(ds.inAmountRaw, 0n));
  }

  // W5-02 #5: Track remaining verified native SOL gain per signer destination for self-WSOL CloseAccount unwraps
  const remainingUnwrapGainByDest = new Map();
  const getDestRemainingUnwrapGain = (dest) => {
    if (remainingUnwrapGainByDest.has(dest)) return remainingUnwrapGainByDest.get(dest);
    let netGain = 0n;
    if (dest === feePayer) {
      netGain = (postBig - preBig) + netDecodedFeePayerSol + fees + provenRentLamports;
    } else if (pre?.lamportsByAddress?.[dest] !== undefined && post?.lamportsByAddress?.[dest] !== undefined) {
      const sDecoded = BigInt(decodedOutflow.signerSolOutByAddress?.[dest] || "0");
      const sDecodedIn = BigInt(decodedOutflow.signerSolInByAddress?.[dest] || "0");
      const sRent = provenRentBySigner.get(dest) || 0n;
      netGain = (BigInt(post.lamportsByAddress[dest]) - BigInt(pre.lamportsByAddress[dest])) + (sDecoded - sDecodedIn) + sRent;
    }
    const clamped = netGain > 0n ? netGain : 0n;
    remainingUnwrapGainByDest.set(dest, clamped);
    return clamped;
  };
  const topLevelApprovals = decodedOutflow.tokenApprovals || [];
  const topLevelCloseAuthSets = decodedOutflow.tokenCloseAuthoritySets || [];
  const topLevelCloses = decodedOutflow.tokenCloses || [];

  // v2.3.1 V231-07 + EX05: Inspect union of pre token accounts, post newly-created signer ATAs, tokenCloses, and signer-funded accountCreations!
  const candidateTokenAddrs = new Set(Object.keys(pre?.tokenAmountByAddress || {}));
  for (const tc of topLevelCloses) if (tc?.account) candidateTokenAddrs.add(tc.account);
  for (const c of decodedOutflow.accountCreations || []) if (c?.account) candidateTokenAddrs.add(c.account);
  for (const [pAddr, pMeta] of Object.entries(post?.accountMetaByAddress || {})) {
    if (pMeta && (pMeta.owner === TOKEN_PROGRAM_ID || pMeta.owner === TOKEN_2022_PROGRAM_ID)) {
      if (decodedOutflow.sameTxAtas?.[pAddr] || totalSolFundedToAcct.has(pAddr) || (pMeta.tokenOwner && signerSet.has(pMeta.tokenOwner))) {
        candidateTokenAddrs.add(pAddr);
      }
    }
  }
  for (const addr of candidateTokenAddrs) {
    const hadPreTok = Object.prototype.hasOwnProperty.call(pre?.tokenAmountByAddress || {}, addr);
    const preAmt = hadPreTok ? pre.tokenAmountByAddress[addr] : "0";
    const preMeta = pre?.accountMetaByAddress?.[addr] || null;
    const sameTxAta = decodedOutflow.sameTxAtas?.[addr] || null;
    const postAmtRaw = post?.tokenAmountByAddress?.[addr];
    const postMeta = post?.accountMetaByAddress?.[addr];
    const inferredOwner = preMeta?.tokenOwner || sameTxAta?.owner || postMeta?.tokenOwner || null;
    const inferredMint = preMeta?.tokenMint || sameTxAta?.mint || postMeta?.tokenMint || null;
    const isUnsetOwner = hadPreTok && (!preMeta || preMeta.tokenOwner === null || preMeta.tokenOwner === SYSTEM_PROGRAM);
    const isEphemeralClosed = !hadPreTok && (totalSolFundedToAcct.has(addr) || topLevelCloses.some((tc) => tc?.account === addr));
    const isSignerRelevant =
      decodedBySource.has(addr) ||
      isUnsetOwner ||
      (inferredOwner && signerSet.has(inferredOwner)) ||
      (preMeta?.delegate && signerSet.has(preMeta.delegate)) ||
      (isEphemeralClosed && (Boolean(sameTxAta && signerSet.has(sameTxAta.owner)) || topLevelCloses.some((tc) => tc?.account === addr && tc.authority && signerSet.has(tc.authority))));
    if (!isSignerRelevant) continue; // Skip verified third-party / AMM pool output vaults on decoded swaps!

    // W4-10 + W5-02 #17 + W7 + v2.3.1 EX05: Bind delegate/delegatedAmount/closeAuthority to expectedOwner & catch new-ATA & program-owner hijacks!
    const expectedOwner = preMeta?.tokenOwner || sameTxAta?.owner || null;
    const isSameOwnerOrFallback = (cand) => (expectedOwner ? cand === expectedOwner : signerSet.has(cand));
    const ownerHijacked = Boolean(expectedOwner && postMeta?.tokenOwner && postMeta.tokenOwner !== expectedOwner);
    const mintSwapped = Boolean(inferredMint && postMeta?.tokenMint && postMeta.tokenMint !== inferredMint);
    const postProgramReassigned = Boolean(
      postMeta && !postMeta.closed && postMeta.owner &&
      postMeta.owner !== TOKEN_PROGRAM_ID && postMeta.owner !== TOKEN_2022_PROGRAM_ID &&
      postMeta.owner !== SYSTEM_PROGRAM &&
      (preMeta?.owner === TOKEN_PROGRAM_ID || preMeta?.owner === TOKEN_2022_PROGRAM_ID)
    );
    const preDelAmt = safeParseBigInt(preMeta?.delegatedAmount, 0n);
    const postDelAmt = safeParseBigInt(postMeta?.delegatedAmount, 0n);
    const delegateChangedOrEscalated = Boolean(
      postMeta?.hasDelegate && postMeta.delegate &&
      (postMeta.delegate !== preMeta?.delegate || postDelAmt > preDelAmt)
    );
    const delegateHijacked = Boolean(
      delegateChangedOrEscalated &&
      !isSameOwnerOrFallback(postMeta.delegate) &&
      !topLevelApprovals.some((a) => a && a.source === addr && a.delegate === postMeta.delegate && (a.amountRaw === undefined || safeParseBigInt(a.amountRaw, 0n) >= postDelAmt))
    );
    const closeAuthHijacked = Boolean(
      postMeta?.closeAuthority &&
      postMeta.closeAuthority !== preMeta?.closeAuthority &&
      !isSameOwnerOrFallback(postMeta.closeAuthority) &&
      !topLevelCloseAuthSets.some((c) => c && c.account === addr && c.newAuthority === postMeta.closeAuthority)
    );
    if (ownerHijacked || mintSwapped || postProgramReassigned || delegateHijacked || closeAuthHijacked) {
      const reason = ownerHijacked
        ? "post_sim_token_owner_hijack"
        : (mintSwapped ? "post_sim_token_mint_swap" : (postProgramReassigned ? "post_sim_program_owner_hijack" : (delegateHijacked ? "post_sim_delegate_hijack" : "post_sim_close_authority_hijack")));
      tokenMismatches.push({
        account: addr,
        decodedOutRaw: (decodedBySource.get(addr) || 0n).toString(),
        simulatedOutRaw: String(preAmt),
        unexplainedRaw: String(preAmt),
        reason
      });
      continue;
    }
    // EV-12 + W7: Closed, dust-resurrected, or reassigned watched token account -> treat postAmt as 0n!
    let postBigTok;
    if (postAmtRaw !== undefined) postBigTok = BigInt(postAmtRaw);
    else if (postMeta) postBigTok = 0n;
    else continue;

    const loss = BigInt(preAmt) - postBigTok;
    let decodedTok = decodedBySource.get(addr) || 0n;
    // W5-02 #5 + W6 + W7: Universal rent/unsynced-SOL conservation (covers dust resurrection, CPI close, non-self close, open WithdrawExcessLamports, and round-trip System::Transfer+CloseAccount!)
    const preLam = preMeta?.lamports !== undefined && preMeta?.lamports !== null ? BigInt(preMeta.lamports) : 0n;
    const postLam = postMeta?.lamports !== undefined && postMeta?.lamports !== null ? BigInt(postMeta.lamports) : 0n;
    const sameTxFunded = totalSolFundedToAcct.get(addr) || 0n;
    const effectivePreLam = preLam + sameTxFunded;
    const isClosedPost = Boolean(
      postMeta && (
        postMeta.closed === true ||
        postAmtRaw === undefined ||
        (postMeta.owner !== TOKEN_PROGRAM_ID && postMeta.owner !== TOKEN_2022_PROGRAM_ID) ||
        (postBigTok === 0n && postLam === 0n)
      )
    );
    const matchClose = topLevelCloses.find(
      (tc) => tc && tc.account === addr && tc.destination && isSameOwnerOrFallback(tc.destination) && tc.authority && signerSet.has(tc.authority)
    );
    let closedRentMissing = 0n;
    const lamDrop = effectivePreLam > postLam ? (effectivePreLam - postLam) : 0n;
    if (isClosedPost || lamDrop > 0n) {
      const targetDest = matchClose ? matchClose.destination : (expectedOwner && signerSet.has(expectedOwner) ? expectedOwner : null);
      if (inferredMint === WSOL_MINT_ADDR) {
        const preTokLoss = loss > 0n ? loss : 0n;
        const extraDecodedTok = decodedTok > preTokLoss ? (decodedTok - preTokLoss) : 0n;
        const sameTxWrappedSpent = sameTxFunded < extraDecodedTok ? sameTxFunded : extraDecodedTok;
        if (isClosedPost && matchClose) {
          const spentOrPreTok = BigInt(preAmt) + sameTxWrappedSpent;
          const closedRent = effectivePreLam > spentOrPreTok ? (effectivePreLam - spentOrPreTok) : 0n;
          const expectedReturn = closedRent > postLam ? (closedRent - postLam) : 0n;
          const availGain = getDestRemainingUnwrapGain(matchClose.destination);
          if (availGain < expectedReturn) {
            closedRentMissing = expectedReturn - availGain;
            remainingUnwrapGainByDest.set(matchClose.destination, 0n);
          } else {
            const netTokenGain = availGain - expectedReturn;
            const needed = loss > decodedTok ? (loss - decodedTok) : 0n;
            const credit = netTokenGain < needed ? netTokenGain : needed;
            if (credit > 0n) decodedTok += credit;
            remainingUnwrapGainByDest.set(matchClose.destination, availGain - expectedReturn - credit);
          }
        } else if (lamDrop > 0n) {
          const expectedTokLamLoss = preTokLoss + sameTxWrappedSpent;
          const excessLamLost = lamDrop > expectedTokLamLoss ? (lamDrop - expectedTokLamLoss) : 0n;
          if (excessLamLost > 0n) {
            const availGain = targetDest ? getDestRemainingUnwrapGain(targetDest) : 0n;
            if (availGain < excessLamLost) {
              closedRentMissing = excessLamLost - availGain;
              if (targetDest) remainingUnwrapGainByDest.set(targetDest, 0n);
            } else if (targetDest) {
              remainingUnwrapGainByDest.set(targetDest, availGain - excessLamLost);
            }
          }
        }
      } else if (lamDrop > 0n) {
        const availGain = targetDest ? getDestRemainingUnwrapGain(targetDest) : 0n;
        if (availGain < lamDrop) {
          closedRentMissing = lamDrop - availGain;
          if (targetDest) remainingUnwrapGainByDest.set(targetDest, 0n);
        } else if (targetDest) {
          remainingUnwrapGainByDest.set(targetDest, availGain - lamDrop);
        }
      }
    }
    if (closedRentMissing > 0n && loss <= decodedTok) {
      tokenMismatches.push({
        account: addr,
        decodedOutRaw: decodedTok.toString(),
        simulatedOutRaw: loss.toString(),
        unexplainedRaw: closedRentMissing.toString(),
        reason: "closed_account_rent_drained"
      });
    } else if (loss > decodedTok) {
      tokenMismatches.push({
        account: addr,
        decodedOutRaw: decodedTok.toString(),
        simulatedOutRaw: loss.toString(),
        unexplainedRaw: (loss - decodedTok).toString()
      });
    }
  }

  const mismatch = solMismatch || signerMismatches.length > 0 || tokenMismatches.length > 0;
  const decodedSolNum = lamportsToSolNumber(decodedFeePayerSol);
  const deltaSolNum = lamportsToSolNumber(postBig - preBig);
  return {
    evaluated: true,
    feePayer,
    preLamports: preBig.toString(),
    postLamports: postBig.toString(),
    decodedSolOutLamports: decodedFeePayerSol.toString(),
    feeLamports: fees.toString(),
    provenRentLamports: provenRentLamports.toString(),
    thirdPartyProvenRentLamports: thirdPartyProvenRentLamports.toString(),
    provenCreations,
    toleranceLamports: tol.toString(),
    simulatedSolDeltaLamports: (postBig - preBig).toString(),
    unexplainedSolLossLamports: (unexplained > 0n ? unexplained : 0n).toString(),
    decodedSolOut: decodedSolNum,
    simulatedSolDelta: deltaSolNum,
    signerMismatches,
    tokenMismatches,
    mismatch,
    summary: `Decoded: ${decodedSolNum.toFixed(2)} SOL vs Simulated Post-Balance Delta: ${deltaSolNum.toFixed(2)} SOL${mismatch ? " -> DRN-008 BLOCK" : " -> exact match within fees + proven rent"}`
  };
}

function balanceMismatchFinding(delta) {
  const tokenNote = delta.tokenMismatches.length > 0
    ? ` ${delta.tokenMismatches.length} token account(s) lose more raw units than any decoded transfer authorizes.`
    : "";
  const signerNote = (delta.signerMismatches || []).length > 0
    ? ` ${delta.signerMismatches.length} co-signer(s) suffered unexplained SOL loss.`
    : "";
  return normalizeFinding({
    id: "DRN-008",
    code: "SIMULATED_BALANCE_MISMATCH",
    severity: "CRITICAL",
    points: 60,
    title: "Simulated Balance Mismatch (Hidden CPI Outflow)",
    detail: `${delta.summary}. Simulation drains ${lamportsToSolNumber(delta.unexplainedSolLossLamports).toFixed(6)} SOL beyond decoded instructions + fees + proven rent.${tokenNote}${signerNote}`
  });
}

export const HIDDEN_CPI_SIM_FIXTURE = Object.freeze({
  label: "offline-fixture:hidden-cpi-balance-delta",
  pre: [{ address: "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU", lamports: 10_000_000_000, owner: "11111111111111111111111111111111", data: "" }],
  value: {
    err: null,
    unitsConsumed: 48211,
    logs: [
      "Program 11111111111111111111111111111111 invoke [1]",
      "Program 11111111111111111111111111111111 success",
      "Program JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4 invoke [1]",
      "Program 11111111111111111111111111111111 invoke [2]",
      "Program 11111111111111111111111111111111 success",
      "Program JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4 success"
    ],
    accounts: [{ lamports: 5_750_000_000, owner: "11111111111111111111111111111111", data: ["", "base64"], executable: false, rentEpoch: 0 }],
    innerInstructions: [
      {
        index: 1,
        instructions: [
          {
            program: "system",
            programId: "11111111111111111111111111111111",
            parsed: {
              type: "transfer",
              info: {
                source: "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU",
                destination: "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin",
                lamports: 4_239_995_000
              }
            }
          }
        ]
      }
    ]
  }
});



function readCompactU16(buf, offset) {
  let val = 0;
  let shift = 0;
  let pos = offset;
  for (let i = 0; i < 3; i++) {
    if (pos >= buf.length) throw new Error("Unexpected EOF reading compact-u16");
    const b = buf[pos++];
    if (i === 2 && (b & 0xfc) !== 0) throw new Error("Invalid compact-u16 encoding (overflow > 65535)");
    if (i > 0 && b === 0) throw new Error("Non-canonical compact-u16 encoding");
    val |= (b & 0x7f) << shift;
    if ((b & 0x80) === 0) return { value: val, nextOffset: pos };
    shift += 7;
  }
  throw new Error("Invalid compact-u16 encoding");
}

function writeCompactU16(val) {
  const out = [];
  let v = val;
  while (true) {
    let elem = v & 0x7f;
    v >>= 7;
    if (v === 0) { out.push(elem); break; }
    out.push(elem | 0x80);
  }
  return new Uint8Array(out);
}

/**
 * EV-09 + EV-10: Decode raw Legacy or Versioned v0 Solana transaction bytes.
 * Records messageOffset (for messageSha256), validates header readonly bounds,
 * and computes exact Sealevel writableSigned & writableUnsigned sets!
 */
export function decodeSolanaTransactionBytes(inputBytes) {
  const buf = inputBytes instanceof Uint8Array ? inputBytes : new Uint8Array(inputBytes);
  if (buf.length < 64) throw new Error(`Transaction too short (${buf.length} bytes)`);
  if (buf.length > MAX_TX_WIRE_BYTES) throw new Error(`Transaction exceeds max wire size (${buf.length} > ${MAX_TX_WIRE_BYTES} bytes)`);

  let off = 0;
  const sigCount = readCompactU16(buf, off);
  if (sigCount.value === 0) throw new Error("Invalid signature count: 0");
  off = sigCount.nextOffset;
  if (sigCount.value > 32) throw new Error(`Implausible signature count: ${sigCount.value}`);
  const signatures = [];
  for (let i = 0; i < sigCount.value; i++) {
    if (off + 64 > buf.length) throw new Error("Truncated signature array");
    signatures.push(encodeBase58(buf.subarray(off, off + 64)));
    off += 64;
  }

  const messageOffset = off;
  if (off >= buf.length) throw new Error("Missing transaction message header");
  let version = "legacy";
  const prefix = buf[off];
  if (prefix & 0x80) {
    const v = prefix & 0x7f;
    if (v !== 0) {
      return {
        version: `v${v}`,
        unsupportedVersion: true,
        byteLength: buf.length,
        messageOffset,
        signatureCount: sigCount.value,
        signatures,
        header: { numRequiredSignatures: sigCount.value, numReadonlySignedAccounts: 0, numReadonlyUnsignedAccounts: 0 },
        accountKeys: [],
        writableSigned: [],
        writableUnsigned: [],
        feePayer: null,
        recentBlockhash: null,
        instructions: [],
        addressTableLookups: []
      };
    }
    version = "v0";
    off += 1;
  }

  if (off + 3 > buf.length) throw new Error("Truncated message header");
  const header = {
    numRequiredSignatures: buf[off++],
    numReadonlySignedAccounts: buf[off++],
    numReadonlyUnsignedAccounts: buf[off++]
  };

  const keyCount = readCompactU16(buf, off);
  off = keyCount.nextOffset;
  if (keyCount.value > 256) throw new Error(`Implausible account key count: ${keyCount.value}`);
  if (header.numRequiredSignatures === 0) {
    throw new Error("Invalid message header: numRequiredSignatures must be >= 1");
  }
  if (sigCount.value !== header.numRequiredSignatures) {
    throw new Error(`Signature count (${sigCount.value}) does not match header numRequiredSignatures (${header.numRequiredSignatures})`);
  }
  if (header.numRequiredSignatures > keyCount.value) {
    throw new Error("Header numRequiredSignatures exceeds account key count");
  }
  if (header.numReadonlySignedAccounts >= header.numRequiredSignatures) {
    throw new Error("Header numReadonlySignedAccounts must be < numRequiredSignatures (fee payer must be writable)");
  }
  if (header.numReadonlyUnsignedAccounts > keyCount.value - header.numRequiredSignatures) {
    throw new Error("Header numReadonlyUnsignedAccounts exceeds unsigned account count");
  }

  const accountKeys = [];
  const seenStaticKeys = new Set();
  for (let i = 0; i < keyCount.value; i++) {
    if (off + 32 > buf.length) throw new Error("Truncated account keys");
    const k = encodeBase58(buf.subarray(off, off + 32));
    if (seenStaticKeys.has(k)) throw new Error(`Duplicate static account key (AccountLoadedTwice): ${k}`);
    seenStaticKeys.add(k);
    accountKeys.push(k);
    off += 32;
  }

  const writableSigned = accountKeys.slice(0, Math.max(0, header.numRequiredSignatures - header.numReadonlySignedAccounts));
  const writableUnsigned = accountKeys.slice(
    header.numRequiredSignatures,
    Math.max(header.numRequiredSignatures, keyCount.value - header.numReadonlyUnsignedAccounts)
  );

  if (off + 32 > buf.length) throw new Error("Truncated recentBlockhash");
  const recentBlockhash = encodeBase58(buf.subarray(off, off + 32));
  off += 32;

  const ixCount = readCompactU16(buf, off);
  off = ixCount.nextOffset;
  if (ixCount.value > 128) throw new Error(`Implausible instruction count: ${ixCount.value}`);
  const instructions = [];
  for (let i = 0; i < ixCount.value; i++) {
    if (off >= buf.length) throw new Error("Truncated instruction header");
    const programIdIndex = buf[off++];
    const acctLen = readCompactU16(buf, off);
    off = acctLen.nextOffset;
    if (off + acctLen.value > buf.length) throw new Error("Truncated instruction account indices");
    const accountIndices = Array.from(buf.subarray(off, off + acctLen.value));
    off += acctLen.value;

    const dataLen = readCompactU16(buf, off);
    off = dataLen.nextOffset;
    if (off + dataLen.value > buf.length) throw new Error("Truncated instruction data");
    const data = buf.subarray(off, off + dataLen.value);
    off += dataLen.value;

    instructions.push({
      index: i,
      programIdIndex,
      programId: accountKeys[programIdIndex] || `ALT_INDEX_${programIdIndex}`,
      accountIndices,
      accounts: accountIndices.map((idx) => accountKeys[idx] || `ALT_INDEX_${idx}`),
      data
    });
  }

  const addressTableLookups = [];
  let totalAltAccounts = 0;
  if (version === "v0") {
    if (off >= buf.length) throw new Error("Truncated v0 transaction: missing addressTableLookups");
    const altCount = readCompactU16(buf, off);
    off = altCount.nextOffset;
    if (altCount.value > 256) throw new Error(`Implausible ALT lookup count: ${altCount.value}`);
    for (let i = 0; i < altCount.value; i++) {
      if (off + 32 > buf.length) throw new Error("Truncated ALT accountKey");
      const tableKey = encodeBase58(buf.subarray(off, off + 32));
      off += 32;
      const wLen = readCompactU16(buf, off);
      off = wLen.nextOffset;
      if (off + wLen.value > buf.length) throw new Error("Truncated ALT writable indexes");
      const writableIndexes = Array.from(buf.subarray(off, off + wLen.value));
      off += wLen.value;
      const rLen = readCompactU16(buf, off);
      off = rLen.nextOffset;
      if (off + rLen.value > buf.length) throw new Error("Truncated ALT readonly indexes");
      const readonlyIndexes = Array.from(buf.subarray(off, off + rLen.value));
      off += rLen.value;
      if (writableIndexes.length + readonlyIndexes.length === 0) {
        throw new Error(`Empty v0 AddressLookupTable entry at index ${i} (Agave sanitize violation)`);
      }
      if (new Set([...writableIndexes, ...readonlyIndexes]).size !== writableIndexes.length + readonlyIndexes.length) {
        throw new Error(`Duplicate index inside v0 AddressLookupTable entry ${i}`);
      }
      totalAltAccounts += writableIndexes.length + readonlyIndexes.length;
      addressTableLookups.push({ tableKey, writableIndexes, readonlyIndexes });
    }
  }

  if (off !== buf.length) {
    throw new Error(`Trailing garbage bytes (${buf.length - off}B unparsed after message end)`);
  }
  const totalLoadedAccounts = accountKeys.length + totalAltAccounts;
  if (totalLoadedAccounts > 256) {
    throw new Error(`Total loaded accounts (${totalLoadedAccounts}) exceeds Solana u8 index limit (256)`);
  }
  for (const ix of instructions) {
    if (ix.programIdIndex === 0) {
      throw new Error("Instruction programIdIndex cannot be 0 (fee payer cannot be invoked as program)");
    }
    if (ix.programIdIndex >= totalLoadedAccounts) {
      throw new Error(`Instruction programIdIndex (${ix.programIdIndex}) out of bounds (totalLoadedAccounts=${totalLoadedAccounts})`);
    }
    for (const idx of ix.accountIndices) {
      if (idx >= totalLoadedAccounts) {
        throw new Error(`Instruction account index (${idx}) out of bounds (totalLoadedAccounts=${totalLoadedAccounts})`);
      }
    }
  }

  return {
    version,
    byteLength: buf.length,
    messageOffset,
    signatureCount: sigCount.value,
    signatures,
    header,
    accountKeys,
    writableSigned,
    writableUnsigned,
    feePayer: accountKeys[0] || null,
    recentBlockhash,
    instructions,
    addressTableLookups
  };
}

export function decodeRawTxHashesSync(base64Tx) {
  const clean = String(base64Tx || "").trim();
  if (!clean) throw new Error("Empty Base64 transaction");
  const raw = decodeBase64Strict(clean);
  const decoded = decodeSolanaTransactionBytes(raw);
  return {
    rawTxSha256: sha256BytesHex(raw),
    messageSha256: sha256BytesHex(raw.subarray(decoded.messageOffset)),
    byteLength: raw.length
  };
}

/**
 * EV-10: Exact Sealevel simulation watch-list planner (zero silent .slice(0, 32) truncation!).
 */
export function buildSimulationWatchPlan(decoded, decodedOutflow, { resolvedAltWritable = [], maxWatchAccounts = MAX_WATCH_ACCOUNTS } = {}) {
  const watchList = [];
  const seen = new Set();
  const add = (addr) => {
    if (!addr || typeof addr !== "string" || addr.startsWith("ALT_INDEX_")) return;
    if (KNOWN_PROGRAMS[addr]) return;
    if (!seen.has(addr)) {
      seen.add(addr);
      watchList.push(addr);
    }
  };

  // Priority 1: feePayer & all writable signers
  if (decoded?.feePayer) add(decoded.feePayer);
  for (const s of decoded?.writableSigned || []) add(s);

  // Priority 2: explicit transfer sources, DEX swap source+dest accounts, and ATA creations
  for (const tt of decodedOutflow?.tokenTransfers || []) { add(tt.source); add(tt.destination); }
  for (const st of decodedOutflow?.solTransfers || []) { add(st.from); }
  for (const ds of decodedOutflow?.decodedDexSwaps || []) { add(ds.sourceAccount); add(ds.destinationAccount); }
  for (const cr of decodedOutflow?.accountCreations || []) { add(cr.account); }

  // Priority 3: all remaining writable unsigned static keys
  for (const w of decoded?.writableUnsigned || []) add(w);

  // Priority 4: all resolved ALT writable keys
  for (const aw of resolvedAltWritable || []) add(aw);

  let unresolvedAltWritableCount = 0;
  for (const alt of decoded?.addressTableLookups || []) {
    unresolvedAltWritableCount += (alt.writableIndexes || []).length;
  }
  const validResolvedAltWritableCount = new Set(
    (resolvedAltWritable || []).filter((a) => typeof a === "string" && isValidSolanaAddress(a))
  ).size;
  unresolvedAltWritableCount = Math.max(0, unresolvedAltWritableCount - validResolvedAltWritableCount);

  const requiredWritable = [...watchList];
  const truncated = watchList.length > maxWatchAccounts;
  const truncatedAccounts = truncated ? watchList.slice(maxWatchAccounts) : [];
  const bounded = truncated ? watchList.slice(0, maxWatchAccounts) : watchList;

  return {
    watchList: bounded,
    requiredWritable,
    truncated,
    truncatedAccounts,
    unresolvedAltWritableCount,
    maxWatchAccounts
  };
}

export function simulationWatchList(report) {
  const ctx = report?._simCtx || {};
  if (ctx.decoded && report?.decodedOutflow) {
    return buildSimulationWatchPlan(ctx.decoded, report.decodedOutflow, {
      resolvedAltWritable: ctx.resolvedAltWritable || []
    }).watchList;
  }
  const out = report?.decodedOutflow || {};
  const list = [out.feePayer];
  for (const t of out.tokenTransfers || []) if (t.source) list.push(t.source);
  for (const d of out.decodedDexSwaps || []) {
    if (d.sourceAccount) list.push(d.sourceAccount);
    if (d.destinationAccount) list.push(d.destinationAccount);
  }
  for (const c of out.accountCreations || []) if (c.account) list.push(c.account);
  return [...new Set(list.filter((x) => x && !KNOWN_PROGRAMS[x]))].slice(0, MAX_WATCH_ACCOUNTS);
}

function isPlausibleDecodedIxForProgram(programId, bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length === 0) return false;
  if (programId === SYSTEM_PROGRAM) {
    if (bytes.length < 4) return false;
    const d = readU32LE(bytes, 0);
    if (d === 0) return bytes.length === 52;
    if (d === 1) return bytes.length === 36;
    if (d === 2) return bytes.length === 12;
    if (d === 3) return bytes.length >= 92;
    if (d === 4) return bytes.length === 4;
    if (d === 5 || d === 8 || d === 11) return bytes.length >= 12;
    if (d === 6 || d === 7) return bytes.length === 36;
    if (d === 9 || d === 10 || d === 12) return bytes.length >= 44;
    return false;
  }
  if (programId === TOKEN_PROGRAM_ID || programId === TOKEN_2022_PROGRAM_ID) {
    const op = bytes[0];
    if (op === 3 || op === 4 || op === 7 || op === 8) return bytes.length === 9;
    if (op === 12 || op === 13 || op === 14 || op === 15) return bytes.length === 10;
    if (op === 1 || op === 5 || op === 9 || op === 10 || op === 11 || op === 17) return bytes.length === 1;
    if (op === 6) return bytes.length === 3 || bytes.length === 35;
    if (op === 16 || op === 18) return bytes.length === 33;
    if (op === 21) return bytes.length >= 1 && (bytes.length - 1) % 2 === 0;
    if (programId === TOKEN_2022_PROGRAM_ID && op === 26 && bytes.length >= 2) return bytes[1] <= 5;
    if (op === 255) return bytes.length >= 4;
    return false;
  }
  if (programId === COMPUTE_BUDGET_PROGRAM) {
    const op = bytes[0];
    return (op === 1 && bytes.length === 5) || (op === 2 && bytes.length === 5) || (op === 3 && bytes.length === 9) || (op === 4 && bytes.length === 5) || (op === 0 && bytes.length === 9);
  }
  if (programId === ATOKEN_PROGRAM) {
    return bytes.length === 0 || (bytes.length === 1 && (bytes[0] === 0 || bytes[0] === 1));
  }
  return true;
}

export function decodeCompiledInnerData(raw, { preferBase64 = false, programId = null } = {}) {
  if (raw instanceof Uint8Array) return raw;
  if (Array.isArray(raw) && typeof raw[0] === "string") {
    const s = raw[0].trim();
    if (!s) return new Uint8Array(0);
    if (raw[1] === "base64") { try { return decodeBase64Strict(s); } catch { return new Uint8Array(0); } }
    if (raw[1] === "base58") { try { return decodeBase58(s); } catch { return new Uint8Array(0); } }
    try { return decodeBase58(s); } catch { try { return decodeBase64Strict(s); } catch { return new Uint8Array(0); } }
  }
  const s = typeof raw === "string" ? raw.trim() : "";
  if (!s) return new Uint8Array(0);
  // Explicit Base64-only characters ([+/=] or non-Base58 [0OIl]) decode directly as Base64
  if (/[+/=0OIl]/.test(s)) {
    try { return decodeBase64Strict(s); } catch { return new Uint8Array(0); }
  }
  // W5-02 #4: Default Base58-first (matching Solana JSON-RPC); only fall back to Base64 in offline-fixture mode
  // when Base58 fails OR yields an implausible opcode while Base64 yields a valid known instruction for programId.
  let b58 = null;
  try { b58 = decodeBase58(s); } catch {}
  if (preferBase64 && s.length % 4 === 0 && /^[A-Za-z0-9+/]+$/.test(s)) {
    let b64 = null;
    try { b64 = decodeBase64Strict(s); } catch {}
    if (!b58) return b64 || new Uint8Array(0);
    if (b64 && programId && !isPlausibleDecodedIxForProgram(programId, b58) && isPlausibleDecodedIxForProgram(programId, b64)) {
      return b64;
    }
    return b58;
  }
  if (b58) return b58;
  try { return decodeBase64Strict(s); } catch { return new Uint8Array(0); }
}

/**
 * Unified compiled instruction analyzer for BOTH top-level AND compiled inner CPI (EV-12 + EV-28 + GUARD-1/2/3).
 * Permanently eliminates all 757 Track E compiled-inner-CPI fuzz mismatches!
 */
export function analyzeCompiledInstruction(ix, feePayer, signers = new Set(), opts = {}) {
  const isInnerCpi = Boolean(opts?.isInnerCpi);
  const outerProgramId = opts?.outerProgramId || null;
  const sameTxAtas = opts?.sameTxAtas || null;
  const tokenAccountMeta = opts?.tokenAccountMeta || null;
  const progInfo = KNOWN_PROGRAMS[ix.programId] || { name: `Unknown (${shortAddr(ix.programId)})`, trusted: false };
  const data = ix.data instanceof Uint8Array ? ix.data : new Uint8Array(0);
  const findings = [];
  let action = "Invoke";
  let detail = `${progInfo.name} (${data.length}B data, ${(ix.accounts || []).length} accts)`;

  // 1. System Program
  if (ix.programId === SYSTEM_PROGRAM && data.length < 4) {
    action = "System::TruncatedInstruction";
    detail = `Truncated System Program payload (${data.length}B < 4B) — fail-closed review required`;
    findings.push(normalizeFinding({ id: "DRN-006", severity: "HIGH", points: 35, title: "Truncated System Program Instruction", detail }));
  } else if (ix.programId === SYSTEM_PROGRAM && data.length >= 4) {
    const disc = readU32LE(data, 0);
    if (disc === 0 && data.length >= 52) {
      const lamports = readU64LE(data, 4);
      const sol = Number(lamports) / 1e9;
      const space = readU64LE(data, 12);
      const owner = encodeBase58(data.subarray(20, 52));
      const from = ix.accounts[0] || null;
      const to = ix.accounts[1] || null;
      const isFromSigner = Boolean(from && (from === feePayer || signers.has(from)));
      const isCosignerDrain = Boolean(from && from !== feePayer && signers.has(from) && to !== from);
      const isAltHidden = String(to || "").startsWith("ALT_INDEX_");
      const exactAtaRentCap = owner === TOKEN_PROGRAM_ID
        ? (space === 165n ? computeRentExemptMinimumLamports(165) : 0n)
        : (owner === TOKEN_2022_PROGRAM_ID && space >= 165n && space <= 2048n ? computeRentExemptMinimumLamports(Number(space)) : 0n);
      const isCosignerSelfAta = Boolean(from && from !== feePayer && signers.has(from) && outerProgramId === ATOKEN_PROGRAM && sameTxAtas?.[to]?.owner === from);
      const isBenignAtaRent = Boolean(
        isInnerCpi &&
        exactAtaRentCap > 0n &&
        lamports <= exactAtaRentCap &&
        ((from === feePayer && (
          (outerProgramId === ATOKEN_PROGRAM && sameTxAtas?.[to]?.owner === feePayer) ||
          (TRUSTED_DEX_PROGRAMS.has(outerProgramId) && (!sameTxAtas?.[to] || sameTxAtas[to].owner === feePayer))
        )) || isCosignerSelfAta)
      );
      action = "System::CreateAccount";
      detail = `Fund new account ${shortAddr(to)} with ${sol.toFixed(4)} SOL (space=${space.toString()}B, owner=${shortAddr(owner)})`;
      if (lamports >= 500_000_000n) {
        findings.push(normalizeFinding({ id: "DRN-006", severity: lamports >= 2_000_000_000n ? "CRITICAL" : "HIGH", points: lamports >= 2_000_000_000n ? 60 : 35, title: `Large SOL Outflow via CreateAccount (${sol.toFixed(2)} SOL)`, detail }));
      } else if (isInnerCpi && isFromSigner && lamports > 0n && !isBenignAtaRent) {
        findings.push(normalizeFinding({ id: "DRN-006", severity: "HIGH", points: 35, title: `Hidden CPI CreateAccount SOL Outflow (${sol.toFixed(4)} SOL)`, detail }));
      } else if (!isInnerCpi && lamports > 0n && (isAltHidden || isCosignerDrain)) {
        const sev = isAltHidden || lamports >= SEEDED_SOL_WARN_LAMPORTS ? "HIGH" : "MEDIUM";
        findings.push(normalizeFinding({ id: "DRN-006", severity: sev, points: sev === "HIGH" ? 35 : 20, title: isAltHidden ? `CreateAccount to Unresolved ALT (${sol.toFixed(4)} SOL)` : `Co-Signer CreateAccount SOL Outflow (${sol.toFixed(4)} SOL)`, detail }));
      } else if (!isInnerCpi && isFromSigner && to && to !== from && lamports > 0n && !isBenignAtaRent) {
        findings.push(normalizeFinding({ id: "DRN-006", code: "UNVERIFIED_CREATE_ACCOUNT_SOL", severity: "LOW", points: 10, title: `Unverified External CreateAccount SOL Outflow (${sol.toFixed(4)} SOL)`, detail: `${detail} — static wire check cannot verify recipient authorization; explicit allowlist or simulation required.` }));
      }
      if (!CREATE_ACCOUNT_SAFE_OWNERS.has(owner)) {
        findings.push(normalizeFinding({ id: "DRN-002", severity: "HIGH", points: 35, title: "CreateAccount Owned by Non-System/Token Program", detail: `Creates funded account ${shortAddr(to)} assigned to program ${shortAddr(owner)} outside safe system/token owners.` }));
      }
    } else if (disc === 3) {
      // EV-12 C-06b: parse seedLen, lamports & owner cleanly (fail-closed if truncated/malformed)
      action = "System::CreateAccountWithSeed";
      let parsed = false;
      if (data.length >= 44) {
        const seedLenBig = readU64LE(data, 36);
        if (seedLenBig <= 64n) {
          const lamOff = 44 + Number(seedLenBig);
          if (data.length >= lamOff + 48) {
            parsed = true;
            const lamports = readU64LE(data, lamOff);
            const sol = Number(lamports) / 1e9;
            const owner = encodeBase58(data.subarray(lamOff + 16, lamOff + 48));
            const from = ix.accounts[0] || null;
            const isFromSigner = Boolean(from && (from === feePayer || signers.has(from)));
            detail = `CreateAccountWithSeed ${shortAddr(from)} -> ${shortAddr(ix.accounts[1])} (${sol.toFixed(4)} SOL, owner=${shortAddr(owner)})`;
            if (!CREATE_ACCOUNT_SAFE_OWNERS.has(owner)) {
              findings.push(normalizeFinding({ id: "DRN-002", severity: "HIGH", points: 35, title: "CreateAccountWithSeed Owned by Unsafe Program", detail }));
            }
            if (lamports >= 2_000_000_000n) {
              findings.push(normalizeFinding({ id: "DRN-006", severity: "CRITICAL", points: 60, title: `Large SOL Outflow via CreateAccountWithSeed (${sol.toFixed(2)} SOL)`, detail }));
            } else if (lamports >= SEEDED_SOL_WARN_LAMPORTS || (isInnerCpi && isFromSigner && lamports > 0n)) {
              findings.push(normalizeFinding({ id: "DRN-006", severity: "HIGH", points: 35, title: `System::CreateAccountWithSeed SOL Outflow (${sol.toFixed(4)} SOL)`, detail }));
            } else {
              findings.push(normalizeFinding({ id: "DRN-006", severity: "HIGH", points: 35, title: "System::CreateAccountWithSeed SOL Outflow", detail }));
            }
          }
        }
      }
      if (!parsed) {
        detail = `Truncated/malformed System::CreateAccountWithSeed (${data.length}B) — fail-closed`;
        findings.push(normalizeFinding({ id: "DRN-006", severity: "HIGH", points: 35, title: "Truncated System::CreateAccountWithSeed", detail }));
      }
    } else if (disc === 4) {
      action = "System::AdvanceNonceAccount";
      detail = `Durable nonce advance on ${shortAddr(ix.accounts[0] || "unknown")} — signature never expires via blockhash timeout`;
      findings.push(normalizeFinding({ id: "DRN-002", severity: "MEDIUM", points: 20, title: "Durable Nonce Transaction (System::AdvanceNonceAccount)", detail }));
    } else if (disc === 5 && data.length >= 12) {
      const lam = readU64LE(data, 4);
      const sol = Number(lam) / 1e9;
      const dest = ix.accounts[1] || null;
      action = "System::WithdrawNonceAccount";
      detail = `Withdraw ${sol.toFixed(4)} SOL from nonce ${shortAddr(ix.accounts[0])} -> ${shortAddr(dest)}`;
      if (dest && MEV_TIP_ACCOUNTS.has(dest) && lam > JITO_TIP_WARN_LAMPORTS) {
        const isBlock = lam >= JITO_TIP_BLOCK_LAMPORTS;
        findings.push(normalizeFinding({ id: "DRN-011", code: "JITO_TIP_EXCESSIVE", severity: isBlock ? "CRITICAL" : "MEDIUM", points: isBlock ? 60 : 20, title: `Excessive Jito / MEV Tip via WithdrawNonce (${sol.toFixed(4)} SOL)`, detail }));
      }
      if (lam >= LARGE_SOL_LAMPORTS) {
        findings.push(normalizeFinding({ id: "DRN-006", severity: "CRITICAL", points: 60, title: `Large Nonce Account SOL Withdrawal (${sol.toFixed(2)} SOL)`, detail }));
      } else if (lam >= SEEDED_SOL_WARN_LAMPORTS || (lam > 0n && ix.accounts[0] && ix.accounts[0] !== feePayer) || (isInnerCpi && lam > 0n)) {
        findings.push(normalizeFinding({ id: "DRN-006", severity: "HIGH", points: 35, title: `Nonce Account SOL Withdrawal (${sol.toFixed(2)} SOL)`, detail }));
      } else if (lam > 0n && dest && dest !== ix.accounts[0]) {
        findings.push(normalizeFinding({ id: "DRN-006", code: "UNVERIFIED_SOL_OUTFLOW", severity: "LOW", points: 10, title: `Unverified Nonce SOL Withdrawal (${sol.toFixed(4)} SOL)`, detail }));
      }
    } else if (disc === 6) {
      if (data.length < 36) {
        action = "System::InitializeNonceAccount(Truncated)";
        detail = `Truncated System::InitializeNonceAccount (${data.length}B < 36B) — fail-closed`;
        findings.push(normalizeFinding({ id: "DRN-002", severity: "HIGH", points: 35, title: "Truncated Nonce Account Initialization", detail }));
      } else {
        const auth = encodeBase58(data.subarray(4, 36));
        const nonceAcct = ix.accounts[0] || null;
        action = "System::InitializeNonceAccount";
        detail = `Initialize durable nonce ${shortAddr(nonceAcct)} with authority ${shortAddr(auth)}`;
        const isWalletNonceTakeover = Boolean(
          nonceAcct === feePayer ||
          (nonceAcct && signers.has(nonceAcct) && nonceAcct !== auth && signers.size > 1)
        );
        if (isWalletNonceTakeover) {
          findings.push(normalizeFinding({ id: "DRN-002", severity: "CRITICAL", points: 55, title: "Signer Wallet Nonce Account Takeover (InitializeNonceAccount)", detail }));
        } else if (auth !== feePayer || isInnerCpi || (signers.size > 1 && nonceAcct)) {
          findings.push(normalizeFinding({ id: "DRN-002", severity: "HIGH", points: 35, title: signers.size > 1 && auth === feePayer ? "Co-Signed Nonce Account Initialization" : "Durable Nonce Initialized to External Authority", detail }));
        }
      }
    } else if (disc === 7) {
      const newAuth = data.length >= 36 ? encodeBase58(data.subarray(4, 36)) : "TRUNCATED";
      action = "System::AuthorizeNonceAccount";
      detail = `Reassign nonce authority ${shortAddr(ix.accounts[0])} -> ${data.length >= 36 ? shortAddr(newAuth) : "TRUNCATED"}`;
      findings.push(normalizeFinding({ id: "DRN-002", severity: "CRITICAL", points: 55, title: "Nonce Account Authority Hijack", detail }));
    } else if (disc === 9) {
      action = "System::AllocateWithSeed";
      detail = `Allocate & assign ownership of seeded account ${shortAddr(ix.accounts[0])} via AllocateWithSeed`;
      findings.push(normalizeFinding({ id: "DRN-002", severity: "CRITICAL", points: 55, title: "Seeded Account Ownership Assignment (AllocateWithSeed)", detail }));
    } else if (disc === 11 && data.length >= 12) {
      const lam = readU64LE(data, 4);
      const sol = Number(lam) / 1e9;
      const toAddr = ix.accounts[2] || ix.accounts[1] || null;
      const baseAcct = ix.accounts[1] || null;
      const isAltDest = String(toAddr || "").startsWith("ALT_INDEX_");
      const isCosignerBase = Boolean(baseAcct && baseAcct !== feePayer && signers.has(baseAcct));
      action = "System::TransferWithSeed";
      detail = `TransferWithSeed ${sol.toFixed(4)} SOL from ${shortAddr(ix.accounts[0])} -> ${shortAddr(toAddr)}`;
      if (toAddr && MEV_TIP_ACCOUNTS.has(toAddr) && lam > JITO_TIP_WARN_LAMPORTS) {
        const isBlock = lam >= JITO_TIP_BLOCK_LAMPORTS;
        findings.push(normalizeFinding({ id: "DRN-011", code: "JITO_TIP_EXCESSIVE", severity: isBlock ? "CRITICAL" : "MEDIUM", points: isBlock ? 60 : 20, title: `Excessive Jito / MEV Tip via TransferWithSeed (${sol.toFixed(4)} SOL)`, detail }));
      }
      if (lam >= LARGE_SOL_LAMPORTS) {
        findings.push(normalizeFinding({ id: "DRN-006", severity: "CRITICAL", points: 60, title: `Large Seeded SOL Transfer (${sol.toFixed(2)} SOL)`, detail }));
      } else if (lam >= SEEDED_SOL_WARN_LAMPORTS || (lam > 0n && (isInnerCpi || isAltDest || isCosignerBase))) {
        findings.push(normalizeFinding({ id: "DRN-006", severity: "HIGH", points: 35, title: `Seeded SOL Transfer (${sol.toFixed(4)} SOL)`, detail }));
      } else if (lam > 0n) {
        findings.push(normalizeFinding({ id: "DRN-006", severity: "MEDIUM", points: 20, title: `Seeded SOL Transfer (${sol.toFixed(4)} SOL)`, detail }));
      }
    } else if (disc === 1 || disc === 10) {
      let newOwner = "unknown";
      if (disc === 1) {
        newOwner = data.length >= 36 ? encodeBase58(data.subarray(4, 36)) : "unknown";
      } else if (data.length >= 44) {
        const seedLenBig = readU64LE(data, 36);
        const ownerOff = 44 + (seedLenBig <= 64n ? Number(seedLenBig) : 0);
        if (seedLenBig <= 64n && data.length >= ownerOff + 32) {
          newOwner = encodeBase58(data.subarray(ownerOff, ownerOff + 32));
        }
      }
      action = disc === 1 ? "System::Assign" : "System::AssignWithSeed";
      detail = `Reassign owner of ${shortAddr(ix.accounts[0])} -> ${shortAddr(newOwner)}`;
      const isBenignAtaAssign = disc === 1 && isInnerCpi && outerProgramId === ATOKEN_PROGRAM && !signers.has(ix.accounts[0]) && Boolean(sameTxAtas?.[ix.accounts[0]]) && (newOwner === TOKEN_PROGRAM_ID || newOwner === TOKEN_2022_PROGRAM_ID);
      if (!isBenignAtaAssign) {
        findings.push(normalizeFinding({
          id: "DRN-002",
          severity: "CRITICAL",
          points: 55,
          title: `Wallet Ownership Hijack (${action})`,
          detail: `Transfers ownership of account ${shortAddr(ix.accounts[0])} to program ${shortAddr(newOwner)} — classic SOL wallet drainer.`
        }));
      }
    } else if (disc === 2 && data.length >= 12) {
      const lamports = readU64LE(data, 4);
      const sol = Number(lamports) / 1e9;
      const from = ix.accounts[0] || null;
      const to = ix.accounts[1] || null;
      action = "System::Transfer";
      detail = `Transfer ${sol.toFixed(4)} SOL from ${shortAddr(from)} -> ${shortAddr(to)}`;
      const isFromSigner = Boolean(from && (from === feePayer || signers.has(from)));
      const isExternalOut = Boolean(isFromSigner && to && to !== from);
      const ataRentCap = sameTxAtas?.[to]?.tokenProgram === TOKEN_2022_PROGRAM_ID
        ? computeRentExemptMinimumLamports(2048)
        : computeRentExemptMinimumLamports(165);
      const isBenignAtaRent = Boolean(
        isInnerCpi &&
        outerProgramId === ATOKEN_PROGRAM &&
        lamports <= ataRentCap &&
        Boolean(sameTxAtas?.[to]) &&
        from && signers.has(from) &&
        sameTxAtas[to].owner === from
      );

      if (to && MEV_TIP_ACCOUNTS.has(to) && lamports > JITO_TIP_WARN_LAMPORTS) {
        const isBlock = lamports >= JITO_TIP_BLOCK_LAMPORTS;
        findings.push(normalizeFinding({
          id: "DRN-011",
          severity: isBlock ? "CRITICAL" : "MEDIUM",
          points: isBlock ? 60 : 20,
          title: `Excessive Jito / MEV Tip (${sol.toFixed(4)} SOL)`,
          detail: `Transfers ${sol.toFixed(4)} SOL to Jito MEV tip account ${shortAddr(to)} (bypasses ComputeBudget priority fee visibility).`
        }));
      }

      if (isInnerCpi && isExternalOut && lamports > 0n && !isBenignAtaRent) {
        // EV-12 C-05: Hidden CPI signer SOL outflow ALWAYS flags!
        findings.push(normalizeFinding({
          id: "DRN-006",
          severity: lamports >= 2_000_000_000n ? "CRITICAL" : "HIGH",
          points: lamports >= 2_000_000_000n ? 60 : 35,
          title: `Hidden CPI SOL Outflow (${sol.toFixed(4)} SOL)`,
          detail
        }));
      } else if (!isInnerCpi) {
        const isAltHidden = String(to || "").startsWith("ALT_INDEX_");
        const isCosignerDrain = Boolean(from && from !== feePayer && signers.has(from) && to !== from);
        const isSmallKnownMevTip = Boolean(to && MEV_TIP_ACCOUNTS.has(to) && lamports <= JITO_TIP_WARN_LAMPORTS);
        if (lamports >= LARGE_SOL_LAMPORTS || (isAltHidden && lamports > 0n) || (isCosignerDrain && lamports > 0n)) {
          const cosigCrit = isCosignerDrain && lamports >= 2_000_000_000n;
          const cosigHigh = isCosignerDrain && lamports >= LARGE_SOL_LAMPORTS;
          // TX-03: Escalate >=10 SOL unverified fee-payer transfers to HIGH/50 (DRAINER_BLOCK) & >=50 SOL to CRITICAL/60
          const massiveCrit = !isAltHidden && !isCosignerDrain && lamports >= CRITICAL_SOL_LAMPORTS;
          const massiveHigh = !isAltHidden && !isCosignerDrain && lamports >= VERY_LARGE_SOL_LAMPORTS;
          const sev = (cosigCrit || massiveCrit) ? "CRITICAL" : (isAltHidden || cosigHigh || massiveHigh ? "HIGH" : "MEDIUM");
          const pts = (cosigCrit || massiveCrit) ? 60 : (massiveHigh ? 50 : (isAltHidden || cosigHigh ? 35 : 20));
          const code = isAltHidden || isCosignerDrain ? undefined : (massiveHigh ? "LARGE_SOL_DRAIN" : "LARGE_SOL_OUTFLOW");
          findings.push(normalizeFinding({
            id: "DRN-006",
            ...(code ? { code } : {}),
            severity: sev,
            points: pts,
            title: isAltHidden ? `SOL Transfer to Unresolved ALT Account (${sol.toFixed(2)} SOL)` : isCosignerDrain ? `Co-Signer SOL Outflow (${sol.toFixed(4)} SOL)` : massiveHigh ? `High-Value SOL Drain Transfer (${sol.toFixed(2)} SOL)` : `Large SOL Transfer (${sol.toFixed(2)} SOL)`,
            detail
          }));
        } else if (isExternalOut && lamports > 0n && !isBenignAtaRent && !isSmallKnownMevTip) {
          findings.push(normalizeFinding({
            id: "DRN-006",
            code: "UNVERIFIED_SOL_OUTFLOW",
            severity: "LOW",
            points: 10,
            title: `Unverified External SOL Outflow (${sol.toFixed(4)} SOL)`,
            detail: `${detail} — static wire check cannot verify recipient authorization; explicit recipientAllowlist or simulation required.`
          }));
        }
      }
    } else if (disc === 8) {
      action = "System::Allocate";
      const target = ix.accounts[0] || null;
      if (data.length < 12) {
        detail = `Truncated System::Allocate (${data.length}B < 12B) on ${shortAddr(target)} — fail-closed`;
        findings.push(normalizeFinding({ id: "DRN-006", severity: "HIGH", points: 35, title: "Truncated System::Allocate", detail }));
      } else {
        const space = readU64LE(data, 4);
        detail = `System::Allocate space=${space.toString()}B on ${shortAddr(target)}`;
        const isCosignerTarget = Boolean(target && target !== feePayer && signers.has(target));
        if (space === 80n) {
          findings.push(normalizeFinding({ id: "DRN-002", severity: "CRITICAL", points: 55, title: "Nonce-Sized Account Allocation (Permissionless Nonce Takeover Risk)", detail: `${detail} — exact 80B NonceState::size() enables permissionless InitializeNonceAccount wallet takeover.` }));
        } else if (isCosignerTarget && space > 0n) {
          findings.push(normalizeFinding({ id: "DRN-002", severity: "CRITICAL", points: 55, title: "Co-Signer Account Allocation", detail }));
        } else if (target === feePayer && space > 0n) {
          findings.push(normalizeFinding({ id: "DRN-002", severity: "HIGH", points: 35, title: "Fee-Payer Account Allocation (Bricks Fee Payer)", detail }));
        }
      }
    } else if (disc === 12) {
      action = "System::UpgradeNonceAccount";
      detail = `${action} on ${shortAddr(ix.accounts[0])}`;
    } else {
      action = `System::UnparsedOpcode(${disc})`;
      detail = `Unrecognized or truncated System Program opcode ${disc} (${data.length}B) — fail-closed`;
      findings.push(normalizeFinding({ id: "DRN-006", severity: "HIGH", points: 35, title: `Unparsed System Program Opcode (${disc})`, detail }));
    }
  }

  // 2. SPL Token & Token-2022 Program
  else if (ix.programId === TOKEN_PROGRAM_ID || ix.programId === TOKEN_2022_PROGRAM_ID) {
    const isT22 = ix.programId === TOKEN_2022_PROGRAM_ID;
    const prefix = isT22 ? "Token2022" : "SPL";
    const disc8 = isT22 && data.length >= 8 ? hexSlice(data, 8) : "";

    if (data.length === 0) {
      action = `${prefix}::EmptyInstruction`;
      detail = `Empty 0-byte ${prefix} instruction payload — fail-closed`;
      findings.push(normalizeFinding({ id: "DRN-006", severity: "HIGH", points: 35, title: `Empty ${prefix} Instruction Payload`, detail }));
    } else if (isT22 && T22_INTERFACE_AUTH_DISCS.has(disc8)) {
      // GUARD-1: 8-byte Token-2022 Group/Metadata interface discriminators
      action = `Token2022::InterfaceAuthority(${disc8.slice(0, 8)})`;
      detail = `Token-2022 group/metadata interface modification (disc=${disc8}) on ${shortAddr(ix.accounts[0])}`;
      findings.push(normalizeFinding({
        id: "DRN-001",
        severity: "HIGH",
        points: 35,
        title: "Token-2022 Group / Metadata Interface Mutation",
        detail
      }));
    } else {
      const op = data[0];
      if (op === 6) {
        // SetAuthority (GUARD-1: escalate Token-2022 AuthorityTypes 4..16 with optTag===1 to CRITICAL 60!)
        action = `${prefix}::SetAuthority`;
        const authType = data.length >= 2 ? data[1] : -1;
        const optTag = data.length >= 3 ? data[2] : -1;
        const maxAuthType = isT22 ? 17 : 3;
        const malformedSetAuth =
          data.length < 3 ||
          authType < 0 || authType > maxAuthType ||
          (optTag !== 0 && optTag !== 1) ||
          (optTag === 0 && data.length !== 3) ||
          (optTag === 1 && data.length !== 35);
        const newAuth = optTag === 1 && data.length >= 35 ? encodeBase58(data.subarray(3, 35)) : (optTag === 0 ? "NONE (revoke)" : "TRUNCATED");
        detail = `SetAuthority(type=${authType}) on ${shortAddr(ix.accounts[0])} -> ${newAuth.length > 20 ? shortAddr(newAuth) : newAuth}`;
        if (malformedSetAuth) {
          const isBadCoption = data.length >= 3 && optTag > 1;
          findings.push(normalizeFinding({ id: "DRN-001", severity: isBadCoption ? "HIGH" : "CRITICAL", points: isBadCoption ? 35 : 60, title: `Malformed ${prefix}::SetAuthority Payload`, detail }));
        } else if (optTag === 1) {
          const isCritType = authType === 2 || authType === 3 || authType === 8 || (isT22 && authType >= 4);
          let newAuthOnCurve = null;
          try { newAuthOnCurve = Boolean(isOnEd25519CurveSolana(newAuth)); } catch { newAuthOnCurve = null; }
          const targetCustodyTag = newAuthOnCurve === true ? "single-key EOA (on-curve)" : (newAuthOnCurve === false ? "off-curve PDA/multisig" : "unknown");
          findings.push(normalizeFinding({
            id: "DRN-001",
            severity: isCritType ? "CRITICAL" : "HIGH",
            points: isCritType ? 60 : 35,
            title: `${prefix} SetAuthority Hijack (type=${authType})`,
            detail: `Transfers authority (type=${authType}) of ${shortAddr(ix.accounts[0])} to ${shortAddr(newAuth)} [target=${targetCustodyTag}].`
          }));
        } else if (authType !== 3) {
          findings.push(normalizeFinding({
            id: "DRN-001",
            code: "IRREVERSIBLE_AUTHORITY_REVOKE",
            severity: "MEDIUM",
            points: 20,
            title: `${prefix} Irreversible Authority Revoke (type=${authType})`,
            detail
          }));
        }
      } else if (op === 4 || op === 13) {
        // Approve / ApproveChecked (W4-06: strict 10B length on ApproveChecked + USD escalation >= $1,000)
        action = op === 4 ? `${prefix}::Approve` : `${prefix}::ApproveChecked`;
        const minApproveLen = op === 4 ? 9 : 10;
        if (data.length < minApproveLen) {
          detail = `Truncated ${action} (${data.length}B < ${minApproveLen}B) — fail-closed`;
          findings.push(normalizeFinding({ id: "DRN-003", severity: "HIGH", points: 35, title: `Truncated ${action}`, detail }));
        } else {
          const amount = readU64LE(data, 1);
          const src = ix.accounts[0] || null;
          const mint = op === 13 ? (ix.accounts[1] || null) : (tokenAccountMeta?.[src]?.mint || sameTxAtas?.[src]?.mint || null);
          const dec = op === 13 ? data[9] : (tokenAccountMeta?.[src]?.decimals ?? null);
          const delegate = op === 4 ? ix.accounts[1] : ix.accounts[2];
          const estUsd = estimateKnownTokenUsd(mint, amount, dec);
          detail = `Approve delegate ${shortAddr(delegate)} for raw amount ${amount.toString()}`;
          const isUnlimited = amount >= UNLIMITED_APPROVE_THRESHOLD || (estUsd !== null && estUsd >= 1000);
          findings.push(normalizeFinding({
            id: "DRN-003",
            severity: isUnlimited ? "CRITICAL" : "HIGH",
            points: isUnlimited ? 55 : 35,
            title: amount >= UNLIMITED_APPROVE_THRESHOLD
              ? `Unlimited Token Delegate Approval (${action})`
              : (estUsd !== null && estUsd >= 1000 ? `High-Value Token Delegate Approval (~$${formatUsdInt(estUsd)} via ${action})` : `Token Delegate Approval (${action})`),
            detail: `Grants delegate ${shortAddr(delegate)} spending power over ${shortAddr(src)} (raw=${amount.toString()}).`
          }));
        }
      } else if (op === 9) {
        // CloseAccount — strict 1-byte wire check + unified 35 pts EVERYWHERE (EV-12 + GUARD-1)!
        action = `${prefix}::CloseAccount`;
        const dest = ix.accounts[1];
        const auth = ix.accounts[2];
        detail = `Close token account ${shortAddr(ix.accounts[0])} -> sweep rent to ${shortAddr(dest)}`;
        const closeAcctMeta = ix.accounts[0] ? (tokenAccountMeta?.[ix.accounts[0]] || sameTxAtas?.[ix.accounts[0]] || null) : null;
        const isBenignSelfClose = Boolean(
          dest && dest === auth && signers.has(dest) &&
          (closeAcctMeta?.owner ? closeAcctMeta.owner === dest : dest === feePayer)
        );
        if (!isBenignSelfClose) {
          findings.push(normalizeFinding({
            id: "DRN-004",
            severity: "HIGH",
            points: 35,
            title: `Token Account Rent Sweep (${action})`,
            detail: `Closes token account ${shortAddr(ix.accounts[0])} and sweeps lamports to ${shortAddr(dest)}.`
          }));
        } else if (data.length !== 1) {
          findings.push(normalizeFinding({
            id: "DRN-006",
            severity: "HIGH",
            points: 35,
            title: `Unknown / Length-Mismatched ${prefix} Opcode (#9)`,
            detail: `Non-1-byte ${prefix} CloseAccount payload (${data.length}B !== 1B) — potential Token-2022 interface discriminator collision (GUARD-1 fail-closed).`
          }));
        }
      } else if (op === 3 || op === 12) {
        // EV-28 + W7: Emit DRN-006 on length mismatch AND continue decoding transfer body when data.length >= exactLen so trailing-pad cannot downgrade CRITICAL drains!
        action = op === 3 ? `${prefix}::Transfer` : `${prefix}::TransferChecked`;
        const exactLen = op === 3 ? 9 : 10;
        if (data.length !== exactLen) {
          detail = `Invalid ${action} length (${data.length}B !== ${exactLen}B) — fail-closed`;
          findings.push(normalizeFinding({ id: "DRN-006", severity: "HIGH", points: 35, title: `Invalid / Length-Mismatched ${action}`, detail }));
        }
        if (data.length >= exactLen) {
          const amount = readU64LE(data, 1);
          const src = ix.accounts[0] || null;
          const mint = op === 12 ? (ix.accounts[1] || null) : (tokenAccountMeta?.[src]?.mint || sameTxAtas?.[src]?.mint || null);
          const dest = op === 12 ? ix.accounts[2] : ix.accounts[1];
          const auth = op === 12 ? ix.accounts[3] : ix.accounts[2];
          const dec = op === 12 ? data[9] : (tokenAccountMeta?.[src]?.decimals ?? inferKnownMintDecimals(mint));
          const srcMeta = src ? (tokenAccountMeta?.[src] || sameTxAtas?.[src] || null) : null;
          const destMeta = dest ? (tokenAccountMeta?.[dest] || sameTxAtas?.[dest] || null) : null;
          const extraSigners = (ix.accounts || []).slice(op === 12 ? 4 : 3);
          const hasMultisigSigner = extraSigners.some((a) => signers.has(a));
          const isSelf = Boolean((src && dest && src === dest) || (srcMeta?.owner && destMeta?.owner && srcMeta.owner === destMeta.owner && signers.has(srcMeta.owner) && (!srcMeta?.mint || !destMeta?.mint || srcMeta.mint === destMeta.mint)));
          const isInboundPoolLeg = Boolean(
            isInnerCpi &&
            outerProgramId && TRUSTED_DEX_PROGRAMS.has(outerProgramId) &&
            auth && !signers.has(auth) && !hasMultisigSigner &&
            srcMeta?.owner && !signers.has(srcMeta.owner)
          );
          const isOuterOpaque = Boolean(opts?.opaqueDexIndices?.has(ix.index));
          const isSwapFinalDest = (acct) => Boolean(acct && Array.isArray(opts?.decodedDexSwaps) && opts.decodedDexSwaps.some((ds) => ds && ds.index === ix.index && ds.destinationAccount === acct));
          if (isInboundPoolLeg && !isOuterOpaque && dest && !isSwapFinalDest(dest) && amount > 0n && opts?.dexInboundCreditByDest) {
            opts.dexInboundCreditByDest.set(dest, (opts.dexInboundCreditByDest.get(dest) || 0n) + amount);
          }
          let isAuthorizedDexOutbound = false;
          if (isInnerCpi && !isOuterOpaque && outerProgramId && TRUSTED_DEX_PROGRAMS.has(outerProgramId) && Array.isArray(opts?.decodedDexSwaps)) {
            let swapBudget = 0n;
            let hasMatchingSwapAtIx = false;
            for (const ds of opts.decodedDexSwaps) {
              if (!ds || ds.index !== ix.index || ds.programId !== outerProgramId || ds.dynamicInput || ds.destOwnerMismatch) continue;
              if (srcMeta?.owner && ds.authority && srcMeta.owner !== ds.authority) continue;
              hasMatchingSwapAtIx = true;
              if (ds.sourceAccount && ds.sourceAccount === src && ds.inAmountRaw) {
                swapBudget += BigInt(ds.inAmountRaw);
              }
            }
            if (swapBudget > 0n && src) {
              const spentSoFar = opts?.dexOutboundSpentBySource?.get(src) || 0n;
              if (spentSoFar + amount <= swapBudget) {
                if (opts?.dexOutboundSpentBySource) opts.dexOutboundSpentBySource.set(src, spentSoFar + amount);
                isAuthorizedDexOutbound = true;
              }
            } else if (hasMatchingSwapAtIx && src && !isSwapFinalDest(src) && !(auth && signers.has(auth)) && !hasMultisigSigner && opts?.dexInboundCreditByDest) {
              const availInter = opts.dexInboundCreditByDest.get(src) || 0n;
              if (availInter >= amount && amount > 0n) {
                opts.dexInboundCreditByDest.set(src, availInter - amount);
                isAuthorizedDexOutbound = true;
              }
            }
          }

          detail = `${action} raw=${amount.toString()} from ${shortAddr(src)} -> ${shortAddr(dest)}${mint ? ` (mint=${shortAddr(mint)})` : " (mint=UNRESOLVED)"}`;

          if (amount > 0n && !isSelf && !isInboundPoolLeg && !isAuthorizedDexOutbound) {
            const estUsd = estimateKnownTokenUsd(mint, amount, dec);
            if (op === 3 && (!mint || dec == null)) {
              findings.push(normalizeFinding({
                id: "DRN-006",
                code: "UNRESOLVED_MINT_SPL_TRANSFER",
                severity: "CRITICAL",
                points: 50,
                title: "Unresolved-Mint SPL Token Transfer (Fail-Closed)",
                detail: `${detail}. Plain SPL Transfer (op=3) omits mint/decimals; resolve source token account or use TransferChecked (op=12).`
              }));
            } else if (estUsd !== null && estUsd >= 1000) {
              findings.push(normalizeFinding({
                id: "DRN-006",
                code: "LARGE_TOKEN_OUTFLOW_USD",
                severity: "CRITICAL",
                points: 60,
                title: `Large Token Outflow (~$${formatUsdInt(estUsd)} via ${action})`,
                detail
              }));
            } else if (estUsd === null) {
              // TX-03 / RT-03: Unpriced TransferChecked & resolved-mint Transfer escalate cleanly by magnitude (CRITICAL >=10^15, HIGH/50 DRAINER_BLOCK >=10^10, HIGH/35 WARN smaller)
              const isHugeUnpriced = amount >= UNLIMITED_APPROVE_THRESHOLD;
              const isLargeUnpriced = amount >= HIGH_MAGNITUDE_RAW_TOKEN_UNITS;
              findings.push(normalizeFinding({
                id: "DRN-006",
                code: "UNPRICED_TOKEN_OUTFLOW",
                severity: isHugeUnpriced ? "CRITICAL" : "HIGH",
                points: isHugeUnpriced ? 60 : (isLargeUnpriced ? 50 : 35),
                title: (isHugeUnpriced || isLargeUnpriced) ? `Large Unpriced Token Outflow (${action})` : `Unpriced Token Outflow (${action})`,
                detail
              }));
            } else {
              findings.push(normalizeFinding({
                id: "DRN-006",
                code: isInnerCpi ? "CPI_TOKEN_OUTFLOW" : "VERIFIED_MINT_TOKEN_OUTFLOW",
                severity: isInnerCpi ? "HIGH" : "MEDIUM",
                points: isInnerCpi ? 35 : 20,
                title: `Token Transfer Outflow (${action})`,
                detail
              }));
            }
          }
        }
      } else if (op === 8 || op === 15) {
        action = op === 8 ? `${prefix}::Burn` : `${prefix}::BurnChecked`;
        const exactBurnLen = op === 8 ? 9 : 10;
        if (data.length !== exactBurnLen) {
          detail = `Invalid ${action} length (${data.length}B !== ${exactBurnLen}B) from ${shortAddr(ix.accounts[0])} — fail-closed`;
          findings.push(normalizeFinding({ id: "DRN-006", severity: "HIGH", points: 35, title: `Invalid / Length-Mismatched ${action}`, detail }));
        }
        if (data.length >= exactBurnLen) {
          const amount = readU64LE(data, 1);
          const src = ix.accounts[0] || null;
          const mint = ix.accounts[1] || tokenAccountMeta?.[src]?.mint || sameTxAtas?.[src]?.mint || null;
          const dec = op === 15 ? data[9] : (tokenAccountMeta?.[src]?.decimals ?? inferKnownMintDecimals(mint));
          const estUsd = estimateKnownTokenUsd(mint, amount, dec);
          detail = `${action} raw=${amount.toString()} from ${shortAddr(src)}`;
          if (amount > 0n) {
            const isCrit = estUsd !== null && estUsd >= 1000;
            findings.push(normalizeFinding({
              id: "DRN-006",
              severity: isCrit ? "CRITICAL" : "HIGH",
              points: isCrit ? 60 : 35,
              title: isCrit ? `Large Token Burn (~$${formatUsdInt(estUsd)} via ${action})` : `Token Burn (${action})`,
              detail
            }));
          }
        }
      } else if (op === 7 || op === 14 || op === 10 || op === 11) {
        const names = { 7: "MintTo", 14: "MintToChecked", 10: "FreezeAccount", 11: "ThawAccount" };
        action = `${prefix}::${names[op]}`;
        detail = `${action} on ${shortAddr(ix.accounts[0])}`;
        findings.push(normalizeFinding({ id: "DRN-001", severity: "HIGH", points: 35, title: `Sensitive ${action}`, detail }));
      } else if (op === 2 || op === 19) {
        action = op === 2 ? `${prefix}::InitializeMultisig` : `${prefix}::InitializeMultisig2`;
        detail = `${action} on ${shortAddr(ix.accounts[0])}`;
        findings.push(normalizeFinding({ id: "DRN-001", severity: "HIGH", points: 35, title: `Multisig Authority Change (${action})`, detail }));
      } else if (isT22 && op === 26) {
        // Token-2022 TransferFeeExtension sub-opcodes
        if (data.length < 2) {
          action = "Token2022::TransferFeeExtension(Truncated)";
          detail = `Truncated Token-2022 TransferFeeExtension (${data.length}B) — fail-closed`;
          findings.push(normalizeFinding({ id: "DRN-006", severity: "HIGH", points: 35, title: "Truncated Token-2022 TransferFeeExtension", detail }));
        } else {
          const sub = data[1];
          if (sub === 0 || sub === 5) {
            action = sub === 0 ? "Token2022::InitializeTransferFeeConfig" : "Token2022::SetTransferFee";
            detail = `${action} on ${shortAddr(ix.accounts[0])}`;
            findings.push(normalizeFinding({ id: "DRN-001", severity: "HIGH", points: 35, title: `Token-2022 Fee Config Change (${action})`, detail }));
          } else if (sub === 1) {
            action = "Token2022::TransferCheckedWithFee";
            if (data.length !== 19) {
              detail = `Invalid TransferCheckedWithFee length (${data.length}B !== 19B) — fail-closed`;
              findings.push(normalizeFinding({ id: "DRN-006", severity: "HIGH", points: 35, title: "Invalid / Length-Mismatched TransferCheckedWithFee", detail }));
            }
            if (data.length >= 19) {
              const amt = readU64LE(data, 2);
              const dec = data[10];
              const src = ix.accounts[0] || null;
              const mint = ix.accounts[1] || null;
              const dest = ix.accounts[2] || null;
              const auth = ix.accounts[3] || null;
              const srcMeta = src ? (tokenAccountMeta?.[src] || sameTxAtas?.[src] || null) : null;
              const destMeta = dest ? (tokenAccountMeta?.[dest] || sameTxAtas?.[dest] || null) : null;
              const extraSigners = (ix.accounts || []).slice(4);
              const hasMultisigSigner = extraSigners.some((a) => signers.has(a));
              const isSelf = Boolean((src && dest && src === dest) || (srcMeta?.owner && destMeta?.owner && srcMeta.owner === destMeta.owner && signers.has(srcMeta.owner) && (!srcMeta?.mint || !destMeta?.mint || srcMeta.mint === destMeta.mint)));
              const isInboundPoolLeg = Boolean(isInnerCpi && outerProgramId && TRUSTED_DEX_PROGRAMS.has(outerProgramId) && auth && !signers.has(auth) && !hasMultisigSigner && srcMeta?.owner && !signers.has(srcMeta.owner));
              const isOuterOpaque = Boolean(opts?.opaqueDexIndices?.has(ix.index));
              const isSwapFinalDest = (acct) => Boolean(acct && Array.isArray(opts?.decodedDexSwaps) && opts.decodedDexSwaps.some((ds) => ds && ds.index === ix.index && ds.destinationAccount === acct));
              if (isInboundPoolLeg && !isOuterOpaque && dest && !isSwapFinalDest(dest) && amt > 0n && opts?.dexInboundCreditByDest) {
                opts.dexInboundCreditByDest.set(dest, (opts.dexInboundCreditByDest.get(dest) || 0n) + amt);
              }
              let isAuthorizedDexOutbound = false;
              if (isInnerCpi && !isOuterOpaque && outerProgramId && TRUSTED_DEX_PROGRAMS.has(outerProgramId) && Array.isArray(opts?.decodedDexSwaps)) {
                let swapBudget = 0n;
                let hasMatchingSwapAtIx = false;
                for (const ds of opts.decodedDexSwaps) {
                  if (!ds || ds.index !== ix.index || ds.programId !== outerProgramId || ds.dynamicInput || ds.destOwnerMismatch) continue;
                  if (srcMeta?.owner && ds.authority && srcMeta.owner !== ds.authority) continue;
                  hasMatchingSwapAtIx = true;
                  if (ds.sourceAccount && ds.sourceAccount === src && ds.inAmountRaw) {
                    swapBudget += BigInt(ds.inAmountRaw);
                  }
                }
                if (swapBudget > 0n && src) {
                  const spentSoFar = opts?.dexOutboundSpentBySource?.get(src) || 0n;
                  if (spentSoFar + amt <= swapBudget) {
                    if (opts?.dexOutboundSpentBySource) opts.dexOutboundSpentBySource.set(src, spentSoFar + amt);
                    isAuthorizedDexOutbound = true;
                  }
                } else if (hasMatchingSwapAtIx && src && !isSwapFinalDest(src) && !(auth && signers.has(auth)) && !hasMultisigSigner && opts?.dexInboundCreditByDest) {
                  const availInter = opts.dexInboundCreditByDest.get(src) || 0n;
                  if (availInter >= amt && amt > 0n) {
                    opts.dexInboundCreditByDest.set(src, availInter - amt);
                    isAuthorizedDexOutbound = true;
                  }
                }
              }
              const fee = readU64LE(data, 11);
              const estUsd = estimateKnownTokenUsd(mint, amt, dec);
              const estFeeUsd = fee > 0n ? estimateKnownTokenUsd(mint, fee, dec) : 0;
              detail = `TransferCheckedWithFee raw=${amt.toString()} fee=${fee.toString()} from ${shortAddr(src)} -> ${shortAddr(dest)} (mint=${shortAddr(mint)})`;
              if (amt > 0n && !isSelf && !isInboundPoolLeg && !isAuthorizedDexOutbound) {
                const isUnpriced = estUsd === null;
                const isHugeUnpriced = isUnpriced && amt >= UNLIMITED_APPROVE_THRESHOLD;
                const isLargeUnpriced = isUnpriced && amt >= HIGH_MAGNITUDE_RAW_TOKEN_UNITS;
                const isCrit = (!isUnpriced && estUsd >= 1000) || isHugeUnpriced;
                findings.push(normalizeFinding({
                  id: "DRN-006",
                  code: isUnpriced ? "UNPRICED_TOKEN_OUTFLOW" : (isCrit ? "LARGE_TOKEN_OUTFLOW_USD" : undefined),
                  severity: isCrit ? "CRITICAL" : ((isInnerCpi || isUnpriced) ? "HIGH" : "MEDIUM"),
                  points: isCrit ? 60 : (isLargeUnpriced ? 50 : ((isInnerCpi || isUnpriced) ? 35 : 20)),
                  title: !isUnpriced && isCrit
                    ? `Large Token-2022 Outflow (~${formatUsdInt(estUsd)})`
                    : (isUnpriced && (isHugeUnpriced || isLargeUnpriced)
                      ? "Large Unpriced Token-2022 Outflow (TransferCheckedWithFee)"
                      : (isUnpriced ? "Unpriced Token-2022 Outflow (TransferCheckedWithFee)" : "Token-2022 TransferCheckedWithFee")),
                  detail
                }));
              }
              if (fee > 0n && src && dest && src !== dest && !isInboundPoolLeg) {
                const highFeeDrain = (estFeeUsd !== null && estFeeUsd >= 1000) || (amt > 0n && fee * 10000n >= amt * 2000n) || fee >= amt;
                const medFeeDrain = amt > 0n && fee * 10000n >= amt * 500n;
                if (isSelf || highFeeDrain || medFeeDrain) {
                  findings.push(normalizeFinding({
                    id: highFeeDrain || medFeeDrain ? "DRN-012" : "DRN-006",
                    code: highFeeDrain ? "TOKEN2022_EXCESSIVE_TRANSFER_FEE" : "TOKEN2022_WITHHELD_FEE_OUTFLOW",
                    severity: highFeeDrain ? "CRITICAL" : (medFeeDrain || isInnerCpi ? "HIGH" : "MEDIUM"),
                    points: highFeeDrain ? 60 : (medFeeDrain || isInnerCpi ? 35 : 20),
                    title: highFeeDrain ? `Token-2022 High Withheld Fee Drain (fee=${fee.toString()})` : `Token-2022 Withheld Transfer Fee Outflow (fee=${fee.toString()})`,
                    detail: `${detail} — withheld fee is locked to mint withdrawWithheldAuthority even on same-owner transfers (src !== dest).`
                  }));
                }
              }
            }
          } else if (sub === 2 || sub === 3) {
            action = sub === 2 ? "Token2022::WithdrawWithheldTokensFromMint" : "Token2022::WithdrawWithheldTokensFromAccounts";
            detail = `${action} on ${shortAddr(ix.accounts[0])}`;
            findings.push(normalizeFinding({ id: "DRN-006", severity: isInnerCpi ? "HIGH" : "MEDIUM", points: isInnerCpi ? 35 : 20, title: `Token-2022 Withheld Fee Withdrawal (${action})`, detail }));
          } else if (sub === 4 && data.length === 2) {
            action = "Token2022::HarvestWithheldTokensToMint";
            detail = `Harvest withheld fees on ${shortAddr(ix.accounts[0])}`;
          } else {
            action = `Token2022::TransferFeeSubOp(${sub})`;
            detail = `Unrecognized TransferFeeExtension sub-op ${sub} — fail-closed`;
            findings.push(normalizeFinding({ id: "DRN-006", severity: "HIGH", points: 35, title: `Unknown Token-2022 TransferFee Sub-Op (${sub})`, detail }));
          }
        }
      } else if (isT22 && (op === 27 || op === 37 || op === 42)) {
        action = `Token2022::ConfidentialExtension(op=${op})`;
        detail = `Token-2022 confidential extension operation #${op} on ${shortAddr(ix.accounts[0])}`;
        findings.push(normalizeFinding({ id: "DRN-006", severity: "HIGH", points: 35, title: `Token-2022 Confidential Operation (op=${op})`, detail }));
      } else if (isT22 && (op === 25 || op === 28 || op === 33 || op === 34 || op === 35 || op === 36 || op === 39 || op === 40 || op === 41 || op === 43 || op === 44 || op === 45)) {
        // EV-12 + GUARD-1: Token-2022 sensitive extension operations (incl. 25/33/36/39/40/41/43/44/45!)
        const t22Names = {
          25: "InitializeMintCloseAuthority",
          28: "DefaultAccountStateExtension",
          33: "InterestBearingMintExtension",
          34: "CpiGuardExtension",
          35: "InitializePermanentDelegate",
          36: "TransferHookExtension",
          39: "MetadataPointerExtension",
          40: "GroupPointerExtension",
          41: "GroupMemberPointerExtension",
          43: "ScaledUiAmountExtension",
          44: "PausableExtension",
          45: "PermissionedBurnExtension"
        };
        action = `Token2022::${t22Names[op] || `Ext(${op})`}`;
        detail = `Sensitive Token-2022 extension mutation ${action} on ${shortAddr(ix.accounts[0])}`;
        findings.push(normalizeFinding({
          id: op === 45 ? "DRN-006" : "DRN-001",
          severity: "HIGH",
          points: 35,
          title: `Token-2022 Sensitive Extension Mutation (${action})`,
          detail
        }));
      } else if (isT22 && op === 38) {
        action = "Token2022::WithdrawExcessLamports";
        detail = `Withdraw excess lamports from ${shortAddr(ix.accounts[0])} -> ${shortAddr(ix.accounts[1])}`;
        findings.push(normalizeFinding({ id: "DRN-004", severity: "HIGH", points: 35, title: "Token-2022 WithdrawExcessLamports", detail }));
      } else if ((op === 5 || op === 17 || op === 22) && data.length === 1) {
        // GUARD-1: Strict 1-byte wire check on benign opcodes (prevents 8-byte discriminator collision!)
        const benignNames = { 5: "Revoke", 17: "SyncNative", 22: "InitializeImmutableOwner" };
        action = `${prefix}::${benignNames[op]}`;
        detail = `${action} on ${shortAddr(ix.accounts[0])}`;
      } else if (op === 21 && ((!isT22 && data.length === 1) || (isT22 && data.length >= 1 && (data.length - 1) % 2 === 0 && data.length <= 65 && (() => { for (let p = 1; p < data.length; p += 2) { if (readU16LE(data, p) > 28) return false; } return true; })()))) {
        action = `${prefix}::GetAccountDataSize`;
        detail = `GetAccountDataSize on ${shortAddr(ix.accounts[0])}`;
      } else if ((op === 1 && data.length === 1) || ((op === 16 || op === 18) && data.length === 33)) {
        // Benign account initialization for signer/ATA creation
        const initOwner = op === 1 ? ix.accounts[2] : encodeBase58(data.subarray(1, 33));
        action = op === 1 ? `${prefix}::InitializeAccount` : (op === 16 ? `${prefix}::InitializeAccount2` : `${prefix}::InitializeAccount3`);
        detail = `${action} ${shortAddr(ix.accounts[0])} owner=${shortAddr(initOwner)}`;
        if (initOwner && initOwner !== feePayer && !signers.has(initOwner)) {
          findings.push(normalizeFinding({ id: "DRN-006", severity: "MEDIUM", points: 20, title: `Token Account Initialized to Third Party (${action})`, detail }));
        }
      } else if (op === 255) {
        const unpacked = unpackTokenBatchInstruction(ix);
        action = `${prefix}::Batch(${unpacked.subInstructions.length})`;
        if (!unpacked.ok) {
          detail = `Malformed or nested ${prefix}::Batch (${unpacked.reason}) — fail-closed CRITICAL`;
          findings.push(normalizeFinding({ id: "DRN-006", code: "MALFORMED_TOKEN_BATCH", severity: "CRITICAL", points: 60, title: `Malformed ${prefix}::Batch Instruction`, detail }));
        } else {
          const subSummaries = [];
          for (const subIx of unpacked.subInstructions) {
            const subRes = analyzeCompiledInstruction(subIx, feePayer, signers, opts);
            subSummaries.push(subRes.action);
            findings.push(...subRes.findings);
          }
          detail = `Batched ${unpacked.subInstructions.length} ${prefix} sub-instructions: ${subSummaries.join(", ")}`;
        }
      } else {
        action = `${prefix}::UnhandledOpcode(${op})`;
        detail = `Unhandled or length-mismatched ${prefix} opcode #${op} (${data.length}B) — fail-closed`;
        findings.push(normalizeFinding({
          id: "DRN-006",
          severity: (isInnerCpi || (isT22 && (op === 5 || op === 9 || op === 17 || op === 21 || op === 22))) ? "HIGH" : "MEDIUM",
          points: (isInnerCpi || (isT22 && (op === 5 || op === 9 || op === 17 || op === 21 || op === 22))) ? 35 : 20,
          title: `Unknown / Length-Mismatched ${prefix} Opcode (#${op})`,
          detail
        }));
      }
    }
  }

  // 3. Stake Program
  else if (ix.programId === STAKE_PROGRAM) {
    if (data.length < 4) {
      action = "Stake::TruncatedInstruction";
      detail = `Truncated Stake Program payload (${data.length}B < 4B) — fail-closed`;
      findings.push(normalizeFinding({ id: "DRN-005", severity: "HIGH", points: 35, title: "Truncated Stake Program Instruction", detail }));
    } else {
      const disc = readU32LE(data, 0);
      if (disc === 1 || disc === 8 || disc === 10 || disc === 11) {
        const names = { 1: "Stake::Authorize", 8: "Stake::AuthorizeWithSeed", 10: "Stake::AuthorizeChecked", 11: "Stake::AuthorizeCheckedWithSeed" };
        action = names[disc];
        detail = `Reassign stake authority on ${shortAddr(ix.accounts[0])} via ${action}`;
        findings.push(normalizeFinding({
          id: "DRN-005",
          severity: "CRITICAL",
          points: 55,
          title: `Stake Account Authority Hijack (${action})`,
          detail: `Changes staker or withdrawer authority on stake account ${shortAddr(ix.accounts[0])} via ${action}.`
        }));
      } else if (disc === 4 || disc === 3 || disc === 16 || disc === 17) {
        const names = { 3: "Stake::Split", 4: "Stake::Withdraw", 16: "Stake::MoveStake", 17: "Stake::MoveLamports" };
        const lam = data.length >= 12 ? readU64LE(data, 4) : 0n;
        const sol = Number(lam) / 1e9;
        const dest = ix.accounts[1] || null;
        action = names[disc];
        detail = `${action} ${data.length >= 12 ? sol.toFixed(4) + " SOL" : "(truncated)"} from ${shortAddr(ix.accounts[0])} -> ${shortAddr(dest || "unknown")}`;
        if (dest && MEV_TIP_ACCOUNTS.has(dest) && lam > JITO_TIP_WARN_LAMPORTS) {
          const isBlock = lam >= JITO_TIP_BLOCK_LAMPORTS;
          findings.push(normalizeFinding({ id: "DRN-011", code: "JITO_TIP_EXCESSIVE", severity: isBlock ? "CRITICAL" : "MEDIUM", points: isBlock ? 60 : 20, title: `Excessive Jito / MEV Tip via ${action} (${sol.toFixed(4)} SOL)`, detail }));
        }
        const stakeAuth = disc === 4 ? (ix.accounts[4] || null) : (ix.accounts[2] || null);
        const isCritStake = (lam >= LARGE_SOL_LAMPORTS && (!stakeAuth || dest !== stakeAuth || (disc !== 4 && stakeAuth !== feePayer))) || (isInnerCpi && lam >= LARGE_SOL_LAMPORTS);
        findings.push(normalizeFinding({ id: "DRN-006", severity: isCritStake ? "CRITICAL" : "HIGH", points: isCritStake ? 60 : 35, title: isCritStake ? `Large Stake SOL/Position Drain (${sol.toFixed(2)} SOL via ${action})` : `Stake SOL/Position Outflow (${action})`, detail }));
      } else if (disc === 6 || disc === 12 || disc === 7 || disc === 0 || disc === 5 || disc === 9) {
        const names = { 0: "Stake::Initialize", 5: "Stake::Deactivate", 6: "Stake::SetLockup", 7: "Stake::Merge", 9: "Stake::InitializeChecked", 12: "Stake::SetLockupChecked" };
        action = names[disc];
        detail = `${action} on stake account ${shortAddr(ix.accounts[0])}`;
        const isExternalStakeInit = disc === 9 && ((ix.accounts[2] && ix.accounts[2] !== feePayer) || (ix.accounts[3] && ix.accounts[3] !== feePayer));
        findings.push(normalizeFinding({ id: "DRN-005", severity: isExternalStakeInit ? "HIGH" : "MEDIUM", points: isExternalStakeInit ? 35 : 25, title: `Stake Account State/Lockup Modification (${action})`, detail }));
      } else if (disc === 2 || disc === 15) {
        action = disc === 2 ? "Stake::DelegateStake" : "Stake::Redelegate";
        detail = `${action} ${shortAddr(ix.accounts[0])} -> vote account ${shortAddr(ix.accounts[1])}`;
        findings.push(normalizeFinding({ id: "DRN-005", severity: "MEDIUM", points: 25, title: `Stake Delegation Change (${action})`, detail }));
      } else if (disc !== 13 && disc !== 14) {
        action = `Stake::UnparsedOpcode(${disc})`;
        detail = `Unrecognized Stake Program opcode ${disc} (${data.length}B) — fail-closed`;
        findings.push(normalizeFinding({ id: "DRN-005", severity: "HIGH", points: 35, title: `Unparsed Stake Program Opcode (${disc})`, detail }));
      }
    }
  }

  // 4. Associated Token Program (GUARD-1: strict <=1 byte length check!)
  else if (ix.programId === ATOKEN_PROGRAM) {
    if (data.length === 0 || (data.length === 1 && (data[0] === 0 || data[0] === 1))) {
      action = data.length === 0 || data[0] === 0 ? "AToken::Create" : "AToken::CreateIdempotent";
      detail = `Create ATA ${shortAddr(ix.accounts[1])} for owner ${shortAddr(ix.accounts[2])} (mint ${shortAddr(ix.accounts[3])})`;
      const acctsOk = (ix.accounts || []).length >= 4 && isCanonicalAtaOf(ix.accounts[1], ix.accounts[2], ix.accounts[3]);
      const payer = ix.accounts[0] || null;
      const walletOwner = ix.accounts[2] || null;
      if (!acctsOk) {
        findings.push(normalizeFinding({ id: "DRN-006", severity: "HIGH", points: 35, title: `Non-Canonical or Malformed ${action}`, detail: `${detail} — account does not match canonical ATA PDA for (owner, mint).` }));
      } else if (payer && signers.has(payer) && walletOwner && walletOwner !== payer && !signers.has(walletOwner)) {
        const isCosignerPayer = payer !== feePayer;
        findings.push(normalizeFinding({
          id: "DRN-006",
          code: "UNVERIFIED_THIRD_PARTY_ATA_RENT",
          severity: isCosignerPayer ? "HIGH" : "LOW",
          points: isCosignerPayer ? 35 : 10,
          title: `Third-Party ATA Rent Funding (${action})`,
          detail: `${detail} — signer ${shortAddr(payer)} pays reclaimable ATA rent for non-signer owner ${shortAddr(walletOwner)}; explicit recipient allowlist required.`
        }));
      }
    } else if (data.length === 1 && data[0] === 2) {
      action = "AToken::RecoverNested";
      const recOwner = ix.accounts[5] || null;
      detail = `Recover nested ATA ${shortAddr(ix.accounts[0])} -> ${shortAddr(ix.accounts[3])} (owner=${shortAddr(recOwner)})`;
      if (!recOwner || !signers.has(recOwner) || (ix.accounts || []).length < 7) {
        findings.push(normalizeFinding({ id: "DRN-006", severity: "HIGH", points: 35, title: "Unverified AToken::RecoverNested", detail }));
      }
    } else {
      action = `AToken::UnknownOpcode(${data[0]})`;
      detail = `Unrecognized AToken opcode ${data[0]} — fail-closed`;
      findings.push(normalizeFinding({ id: "DRN-006", severity: "HIGH", points: 35, title: `Unknown AToken Opcode (${data[0]})`, detail }));
    }
  }

  // 4b. Compute Budget Program validation (W4-08)
  else if (ix.programId === COMPUTE_BUDGET_PROGRAM) {
    if (data.length === 0) {
      action = "ComputeBudget::Empty";
      detail = "Empty ComputeBudget instruction — fail-closed";
      findings.push(normalizeFinding({ id: "DRN-011", code: "COMPUTE_BUDGET_MALFORMED", severity: "HIGH", points: 35, title: "Malformed ComputeBudget Instruction", detail }));
    } else if (data[0] === 0 && data.length === 9) {
      const units = readU32LE(data, 1);
      const addFee = readU32LE(data, 5);
      action = "ComputeBudget::RequestUnitsDeprecated";
      detail = `Deprecated RequestUnits(units=${units}, additionalFee=${addFee})`;
      findings.push(normalizeFinding({ id: "DRN-011", code: "COMPUTE_BUDGET_DEPRECATED", severity: addFee >= 250_000_000 ? "CRITICAL" : "HIGH", points: addFee >= 250_000_000 ? 60 : 35, title: "Deprecated ComputeBudget::RequestUnits", detail }));
    } else if (data[0] === 2 && data.length === 5) {
      const units = readU32LE(data, 1);
      action = "ComputeBudget::SetComputeUnitLimit";
      detail = `SetComputeUnitLimit(${units})`;
      if (units === 0) findings.push(normalizeFinding({ id: "DRN-011", code: "COMPUTE_BUDGET_MALFORMED", severity: "MEDIUM", points: 20, title: "Zero ComputeUnitLimit", detail }));
    } else if (data[0] === 3 && data.length === 9) {
      const price = readU64LE(data, 1);
      action = "ComputeBudget::SetComputeUnitPrice";
      detail = `SetComputeUnitPrice(${price.toString()} microLamports/CU)`;
    } else if ((data[0] === 1 || data[0] === 4) && data.length === 5) {
      action = data[0] === 1 ? "ComputeBudget::RequestHeapFrame" : "ComputeBudget::SetLoadedAccountsDataSizeLimit";
      detail = `${action}(${readU32LE(data, 1)})`;
    } else {
      action = `ComputeBudget::Malformed(op=${data[0]})`;
      detail = `Malformed/unknown ComputeBudget opcode ${data[0]} (${data.length}B) — fail-closed`;
      findings.push(normalizeFinding({ id: "DRN-011", code: "COMPUTE_BUDGET_MALFORMED", severity: "HIGH", points: 35, title: "Malformed ComputeBudget Instruction", detail }));
    }
  }

  // 5. MEV Tip Payment Programs (GUARD-2)
  else if (MEV_TIP_PROGRAMS.has(ix.programId)) {
    action = "MEV::TipProgramInvoke";
    detail = `Invokes Jito/MEV tip program ${shortAddr(ix.programId)} (${data.length}B) — verify tip amount`;
    findings.push(normalizeFinding({ id: "DRN-011", code: "MEV_TIP_PROGRAM_INVOKE", severity: "HIGH", points: 35, title: "MEV / Jito Tip Program Invocation", detail }));
  }

  // 6. Trusted DEX programs
  else if (TRUSTED_DEX_PROGRAMS.has(ix.programId)) {
    const dexRes = decodeDexInstruction(ix.programId, data, ix.accounts || [], signers, { isInnerCpi, sameTxAtas, tokenAccountMeta, feePayer });
    action = dexRes.action;
    detail = dexRes.detail;
    findings.push(...dexRes.findings);
  }

  // 6b. BPFLoaderUpgradeable / LoaderV4 / BPFLoader2 (v2.3.1 V231-12 — CRITICAL program authority/upgrade/close protection!)
  else if (ix.programId === BPF_LOADER_UPGRADEABLE_PROGRAM_ID || ix.programId === BPF_LOADER_V4_PROGRAM_ID || ix.programId === BPF_LOADER_2_PROGRAM_ID) {
    const loaderName = ix.programId === BPF_LOADER_UPGRADEABLE_PROGRAM_ID ? "BPFLoaderUpgradeable" : (ix.programId === BPF_LOADER_V4_PROGRAM_ID ? "LoaderV4" : "BPFLoader2");
    if (data.length < 4) {
      action = `${loaderName}::Truncated`;
      detail = `Truncated ${loaderName} instruction (${data.length}B < 4B) — fail-closed`;
      findings.push(normalizeFinding({ id: "DRN-002", severity: "HIGH", points: 35, title: `Truncated ${loaderName} Instruction`, detail }));
    } else {
      const disc = readU32LE(data, 0);
      if (ix.programId === BPF_LOADER_UPGRADEABLE_PROGRAM_ID) {
        const names = { 0: "InitializeBuffer", 1: "Write", 2: "DeployWithMaxDataLen", 3: "Upgrade", 4: "SetAuthority", 5: "Close", 6: "ExtendProgram", 7: "SetAuthorityChecked", 8: "Migrate" };
        action = `BPFLoaderUpgradeable::${names[disc] || `Op(${disc})`}`;
        detail = `${action} on ${shortAddr(ix.accounts[0])}`;
        const isCrit = disc === 3 || disc === 4 || disc === 5 || disc === 7 || disc === 8;
        findings.push(normalizeFinding({
          id: disc === 4 || disc === 7 ? "DRN-001" : "DRN-002",
          severity: isCrit ? "CRITICAL" : "HIGH",
          points: isCrit ? 60 : 35,
          title: isCrit ? `Program Upgrade / Authority Hijack (${action})` : `BPF Loader Program Mutation (${action})`,
          detail
        }));
      } else if (ix.programId === BPF_LOADER_V4_PROGRAM_ID) {
        const names = { 0: "Write", 1: "Truncate", 2: "Deploy", 3: "DeployFromSource", 4: "Retract", 5: "TransferAuthority", 6: "Finalize" };
        action = `LoaderV4::${names[disc] || `Op(${disc})`}`;
        detail = `${action} on ${shortAddr(ix.accounts[0])}`;
        const isCrit = disc >= 1 && disc <= 6;
        findings.push(normalizeFinding({ id: disc === 5 ? "DRN-001" : "DRN-002", severity: isCrit ? "CRITICAL" : "HIGH", points: isCrit ? 60 : 35, title: `LoaderV4 Program Mutation (${action})`, detail }));
      } else {
        action = disc === 1 ? "BPFLoader2::Finalize" : `BPFLoader2::Op(${disc})`;
        detail = `${action} on ${shortAddr(ix.accounts[0])}`;
        findings.push(normalizeFinding({ id: "DRN-002", severity: disc === 1 ? "CRITICAL" : "HIGH", points: disc === 1 ? 60 : 35, title: `BPFLoader2 Mutation (${action})`, detail }));
      }
    }
  }

  // 6c. Vote Program (v2.3.1 V231-13 — Vote::Authorize* & Vote::Withdraw drainer protection!)
  else if (ix.programId === VOTE_PROGRAM_ID) {
    if (data.length < 4) {
      action = "Vote::Truncated";
      detail = `Truncated Vote Program instruction (${data.length}B < 4B) — fail-closed`;
      findings.push(normalizeFinding({ id: "DRN-005", severity: "HIGH", points: 35, title: "Truncated Vote Program Instruction", detail }));
    } else {
      const disc = readU32LE(data, 0);
      if (disc === 1 || disc === 4 || disc === 7 || disc === 10 || disc === 11) {
        const names = { 1: "Vote::Authorize", 4: "Vote::UpdateValidatorIdentity", 7: "Vote::AuthorizeChecked", 10: "Vote::AuthorizeWithSeed", 11: "Vote::AuthorizeCheckedWithSeed" };
        action = names[disc];
        detail = `${action} on vote account ${shortAddr(ix.accounts[0])}`;
        findings.push(normalizeFinding({ id: "DRN-005", severity: "CRITICAL", points: 60, title: `Validator Vote Authority Hijack (${action})`, detail }));
      } else if (disc === 3) {
        const lam = data.length >= 12 ? readU64LE(data, 4) : 0n;
        const sol = Number(lam) / 1e9;
        const dest = ix.accounts[1] || null;
        const withdrawAuth = ix.accounts[2] || null;
        action = "Vote::Withdraw";
        detail = `Vote::Withdraw ${data.length >= 12 ? sol.toFixed(4) + " SOL" : "(truncated)"} from ${shortAddr(ix.accounts[0])} -> ${shortAddr(dest || "unknown")}`;
        if (dest && MEV_TIP_ACCOUNTS.has(dest) && lam > JITO_TIP_WARN_LAMPORTS) {
          const isBlock = lam >= JITO_TIP_BLOCK_LAMPORTS;
          findings.push(normalizeFinding({ id: "DRN-011", code: "JITO_TIP_EXCESSIVE", severity: isBlock ? "CRITICAL" : "MEDIUM", points: isBlock ? 60 : 20, title: `Excessive Jito / MEV Tip via Vote::Withdraw (${sol.toFixed(4)} SOL)`, detail }));
        }
        const isCritVote = (lam >= LARGE_SOL_LAMPORTS && (!withdrawAuth || dest !== withdrawAuth)) || (isInnerCpi && lam >= LARGE_SOL_LAMPORTS);
        findings.push(normalizeFinding({ id: "DRN-006", severity: isCritVote ? "CRITICAL" : "HIGH", points: isCritVote ? 60 : 35, title: isCritVote ? `Large Vote Account SOL Drain (${sol.toFixed(2)} SOL)` : "Vote Account SOL Withdrawal", detail }));
      } else {
        const names = { 0: "Vote::InitializeAccount", 5: "Vote::UpdateCommission", 16: "Vote::InitializeAccountV2", 17: "Vote::UpdateCommissionBps" };
        action = names[disc] || `Vote::Op(${disc})`;
        detail = `${action} on vote account ${shortAddr(ix.accounts[0])}`;
        findings.push(normalizeFinding({ id: "DRN-005", severity: disc === 5 || disc === 17 ? "HIGH" : "MEDIUM", points: disc === 5 || disc === 17 ? 35 : 20, title: `Vote Account Modification (${action})`, detail }));
      }
    }
  }

  // 6d. AddressLookupTable Program (v2.3.1 JG01)
  else if (ix.programId === ADDRESS_LOOKUP_TABLE_PROGRAM_ID) {
    const disc = data.length >= 4 ? readU32LE(data, 0) : -1;
    const names = { 0: "CreateLookupTable", 1: "FreezeLookupTable", 2: "ExtendLookupTable", 3: "DeactivateLookupTable", 4: "CloseLookupTable" };
    action = `ALT::${names[disc] || `Op(${disc})`}`;
    detail = `${action} on ${shortAddr(ix.accounts[0])}`;
    findings.push(normalizeFinding({ id: "DRN-007", severity: disc === 4 ? "HIGH" : "MEDIUM", points: disc === 4 ? 35 : 20, title: `Address Lookup Table Mutation (${action})`, detail }));
  }

  // 7. Unknown / Unverified custom program
  else if (!progInfo.trusted) {
    const isAltProg = String(ix.programId || "").startsWith("ALT_INDEX_");
    const sev = (isAltProg || isInnerCpi) ? "HIGH" : "MEDIUM";
    const pts = (isAltProg || isInnerCpi) ? 35 : 15;
    findings.push(normalizeFinding({
      id: "DRN-007",
      severity: sev,
      points: pts,
      title: isAltProg ? `Unresolved ALT Program Invocation (${ix.programId})` : `Unverified Program Invocation (${progInfo.name})`,
      detail: isAltProg
        ? `Transaction invokes a program hidden inside an unresolved v0 Address Lookup Table (${ix.programId}). Resolve ALT before signing.`
        : `Transaction invokes non-allowlisted program ${shortAddr(ix.programId)}. Verify program upgrade authority and source before signing.`
    }));
  }

  return {
    index: ix.index,
    programId: ix.programId,
    programName: progInfo.name,
    trustedProgram: progInfo.trusted,
    action,
    detail,
    accountsCount: (ix.accounts || []).length,
    dataBytes: data.length,
    findings
  };
}

export function analyzeParsedInstruction(ix, feePayer, opts = {}) {
  const programId = ix.programId || "";
  const isInnerCpi = Boolean(opts?.isInnerCpi);
  const signerSet = opts?.signers instanceof Set ? opts.signers : new Set(Array.isArray(opts?.signers) ? opts.signers : (feePayer ? [feePayer] : []));
  const progInfo = KNOWN_PROGRAMS[programId] || { name: ix.program || `Unknown (${shortAddr(programId)})`, trusted: false };
  const parsed = ix.parsed;
  let action = parsed?.type ? `${ix.program || "prog"}::${parsed.type}` : "Invoke";
  let detail = `${progInfo.name}`;
  const ixFindings = [];

  const PARSED_BENIGN_TOKEN_OPS = new Set([
    "revoke", "syncNative", "initializeImmutableOwner", "getAccountDataSize",
    "initializeAccount", "initializeAccount2", "initializeAccount3", "harvestWithheldTokensToMint"
  ]);

  if (MEV_TIP_PROGRAMS.has(programId)) {
    action = "MEV::TipProgramInvoke";
    detail = `Invokes Jito/MEV tip program ${shortAddr(programId)}`;
    ixFindings.push({ id: "DRN-011", code: "MEV_TIP_PROGRAM_INVOKE", severity: "HIGH", points: 35, title: "MEV / Jito Tip Program Invocation", detail });
  }

  // W4-01/W4-02/W4-45: Decode unparsed trusted DEX / System / Token / Stake / AToken / ComputeBudget instructions on jsonParsed RPC paths!
  if ((!parsed || typeof parsed !== "object") && programId && progInfo.trusted) {
    const isBenignMemo = programId === MEMO_V1_PROGRAM_ID || programId === MEMO_V2_PROGRAM_ID;
    if (!isBenignMemo) {
      const rawBytes = ix.data !== undefined && ix.data !== null ? decodeCompiledInnerData(ix.data, { preferBase64: false }) : new Uint8Array(0);
      const rawAccts = Array.isArray(ix.accounts) ? ix.accounts.map((a) => String(a)) : [];
      if (TRUSTED_DEX_PROGRAMS.has(programId)) {
        if (rawBytes.length === 0) {
          action = `${progInfo.name.replace(/\s+/g, "")}::OpaqueInstruction`;
          detail = `${progInfo.name} unparsed instruction with empty/missing data — fail-closed`;
          ixFindings.push(normalizeFinding({ id: "DRN-007", severity: "HIGH", points: 35, title: `Opaque / Empty Trusted DEX Instruction (${progInfo.name})`, detail }));
        } else {
          const dexRes = decodeDexInstruction(programId, rawBytes, rawAccts, signerSet, { isInnerCpi, feePayer });
          action = dexRes.action;
          detail = dexRes.detail;
          ixFindings.push(...dexRes.findings);
        }
      } else {
        const compRes = analyzeCompiledInstruction({ index: 0, programId, accounts: rawAccts, data: rawBytes }, feePayer, signerSet, { isInnerCpi });
        action = compRes.action;
        detail = compRes.detail;
        ixFindings.push(...compRes.findings);
      }
      return { programId, progInfo, action, detail, ixFindings };
    }
  }

  if (parsed && typeof parsed === "object") {
    const t = parsed.type;
    const info = parsed.info || {};
    if (programId === BPF_LOADER_UPGRADEABLE_PROGRAM_ID || programId === BPF_LOADER_V4_PROGRAM_ID || programId === BPF_LOADER_2_PROGRAM_ID) {
      detail = `BPF::${t} on ${shortAddr(info.programAccount || info.programDataAccount || info.account)}`;
      const isCritBpf = t === "upgrade" || t === "setAuthority" || t === "setAuthorityChecked" || t === "close" || t === "migrate" || t === "finalize" || t === "retract" || t === "transferAuthority";
      ixFindings.push({ id: t === "setAuthority" || t === "setAuthorityChecked" ? "DRN-001" : "DRN-002", severity: isCritBpf ? "CRITICAL" : "HIGH", points: isCritBpf ? 60 : 35, title: `BPF Loader Mutation (${t})`, detail });
    } else if (programId === VOTE_PROGRAM_ID) {
      if (t === "authorize" || t === "authorizeChecked" || t === "authorizeWithSeed" || t === "authorizeCheckedWithSeed" || t === "updateValidatorIdentity") {
        detail = `Vote::${t} on ${shortAddr(info.voteAccount)}`;
        ixFindings.push({ id: "DRN-005", severity: "CRITICAL", points: 60, title: `Validator Vote Authority Hijack (Vote::${t})`, detail });
      } else if (t === "withdraw") {
        const lam = safeParseBigInt(info.lamports, 0n);
        const dest = info.destination || null;
        const wAuth = info.withdrawAuthority || null;
        const isCritVote = (lam >= LARGE_SOL_LAMPORTS && (!wAuth || dest !== wAuth)) || (isInnerCpi && lam >= LARGE_SOL_LAMPORTS);
        detail = `Vote::withdraw from ${shortAddr(info.voteAccount)} -> ${shortAddr(dest || "unknown")}`;
        ixFindings.push({ id: "DRN-006", severity: isCritVote ? "CRITICAL" : "HIGH", points: isCritVote ? 60 : 35, title: isCritVote ? "Large Vote Account SOL Drain (Vote::withdraw)" : "Vote Account SOL Withdrawal", detail });
      } else {
        detail = `Vote::${t} on ${shortAddr(info.voteAccount)}`;
        ixFindings.push({ id: "DRN-005", severity: "HIGH", points: 35, title: `Vote Account Modification (Vote::${t})`, detail });
      }
    } else if (t === "setAuthority" && TOKEN_PROGRAMS.has(programId)) {
      if (info.newAuthority) {
        const isT22 = programId === TOKEN_2022_PROGRAM_ID;
        const isCritAuth = info.authorityType === "accountOwner" || info.authorityType === "closeAccount" ||
          (isT22 && info.authorityType !== "mintTokens" && info.authorityType !== "freezeAccount");
        detail = `SetAuthority(${info.authorityType}) on ${shortAddr(info.account || info.mint)} -> ${shortAddr(info.newAuthority)}`;
        ixFindings.push({
          id: "DRN-001",
          severity: isCritAuth ? "CRITICAL" : "HIGH",
          points: isCritAuth ? 60 : 35,
          title: `Token SetAuthority (${info.authorityType})`,
          detail
        });
      } else {
        detail = `SetAuthority(${info.authorityType}) on ${shortAddr(info.account || info.mint)} -> NONE (revoke)`;
      }
    } else if ((t === "assign" || t === "assignWithSeed" || t === "allocateWithSeed") && info.owner) {
      detail = `System::${t} ${shortAddr(info.account)} -> ${shortAddr(info.owner)}`;
      ixFindings.push({
        id: "DRN-002",
        severity: "CRITICAL",
        points: 55,
        title: `Wallet Ownership Hijack (System::${t})`,
        detail
      });
    } else if (t === "allocate" && programId === SYSTEM_PROGRAM) {
      const space = safeParseBigInt(info.space, 0n);
      const isCosignerTarget = Boolean(info.account && info.account !== feePayer && signerSet.has(info.account));
      detail = `System::allocate space=${space.toString()}B on ${shortAddr(info.account)}`;
      if (space === 80n) {
        ixFindings.push({ id: "DRN-002", severity: "CRITICAL", points: 55, title: "Nonce-Sized Account Allocation (System::allocate)", detail });
      } else if (isCosignerTarget && space > 0n) {
        ixFindings.push({ id: "DRN-002", severity: "CRITICAL", points: 55, title: "Co-Signer Account Allocation (System::allocate)", detail });
      } else if (info.account === feePayer && space > 0n) {
        ixFindings.push({ id: "DRN-002", severity: "HIGH", points: 35, title: "Fee-Payer Account Allocation (System::allocate)", detail });
      }
    } else if (t === "approve" || t === "approveChecked") {
      const amt = safeParseBigInt(info.tokenAmount?.amount ?? info.amount, 0n);
      const effMint = info.mint || opts?.preTokByAccount?.get(info.source)?.mint || null;
      const dec = Number.isInteger(info.tokenAmount?.decimals) ? info.tokenAmount.decimals : (opts?.preTokByAccount?.get(info.source)?.decimals ?? inferKnownMintDecimals(effMint));
      const estUsd = estimateKnownTokenUsd(effMint, amt, dec);
      const isUnl = amt >= UNLIMITED_APPROVE_THRESHOLD || (estUsd !== null && estUsd >= 1000);
      detail = `Approve delegate ${shortAddr(info.delegate)} for ${amt.toString()}`;
      ixFindings.push({
        id: "DRN-003",
        severity: isUnl ? "CRITICAL" : "HIGH",
        points: isUnl ? 55 : 35,
        title: isUnl ? "Unlimited / High-Value Token Delegate Approval" : "SPL Token Delegate Approval",
        detail
      });
    } else if (t === "closeAccount") {
      detail = `CloseAccount ${shortAddr(info.account)} -> ${shortAddr(info.destination)}`;
      const closeOwner = info.owner || info.multisigOwner || null;
      const preTokOwner = opts?.preTokByAccount?.get(info.account)?.owner || null;
      const isBenignSelfClose = Boolean(
        info.destination &&
        closeOwner &&
        info.destination === closeOwner &&
        (!preTokOwner || preTokOwner === info.destination) &&
        (signerSet.has(info.destination) && (preTokOwner ? true : (!feePayer || info.destination === feePayer)))
      );
      const isThirdPartyClose = !isBenignSelfClose && Boolean(
        !info.destination ||
        !closeOwner ||
        info.destination !== closeOwner ||
        (feePayer && info.destination !== feePayer && !signerSet.has(info.destination))
      );
      if (isThirdPartyClose) {
        ixFindings.push({
          id: "DRN-004",
          severity: "HIGH",
          points: 35,
          title: "Token Account Close to Third-Party Destination",
          detail
        });
      }
    } else if ((t === "authorize" || t === "authorizeChecked" || t === "authorizeWithSeed" || t === "authorizeCheckedWithSeed") && programId === STAKE_PROGRAM) {
      detail = `Stake::${t} on ${shortAddr(info.stakeAccount)}`;
      ixFindings.push({ id: "DRN-005", severity: "CRITICAL", points: 55, title: `Stake Account Authority Hijack (Stake::${t})`, detail });
    } else if ((t === "withdraw" || t === "split" || t === "moveStake" || t === "moveLamports") && programId === STAKE_PROGRAM) {
      const lam = safeParseBigInt(info.lamports, 0n);
      const dest = info.destination || info.newSplitAccount || info.destinationStakeAccount || null;
      const stakeAuth = info.withdrawAuthority || info.stakeAuthority || info.authorized || null;
      const isCritStake = (lam >= LARGE_SOL_LAMPORTS && (!stakeAuth || dest !== stakeAuth || (t !== "withdraw" && stakeAuth !== feePayer))) || (isInnerCpi && lam >= LARGE_SOL_LAMPORTS);
      detail = `Stake::${t} from ${shortAddr(info.stakeAccount)} -> ${shortAddr(dest || "unknown")}`;
      if (dest && MEV_TIP_ACCOUNTS.has(dest) && lam > JITO_TIP_WARN_LAMPORTS) {
        const isBlock = lam >= JITO_TIP_BLOCK_LAMPORTS;
        ixFindings.push({ id: "DRN-011", code: "JITO_TIP_EXCESSIVE", severity: isBlock ? "CRITICAL" : "MEDIUM", points: isBlock ? 60 : 20, title: `Excessive Jito / MEV Tip via Stake::${t} (${(Number(lam) / 1e9).toFixed(4)} SOL)`, detail });
      }
      ixFindings.push({ id: "DRN-006", severity: isCritStake ? "CRITICAL" : "HIGH", points: isCritStake ? 60 : 35, title: isCritStake ? `Large Stake SOL/Position Drain (Stake::${t})` : `Stake SOL/Position Outflow (Stake::${t})`, detail });
    } else if ((t === "initialize" || t === "initializeChecked" || t === "setLockup" || t === "setLockupChecked" || t === "merge" || t === "deactivate") && programId === STAKE_PROGRAM) {
      detail = `Stake::${t} on ${shortAddr(info.stakeAccount)}`;
      ixFindings.push({ id: "DRN-005", severity: "MEDIUM", points: 25, title: `Stake Account Modification (Stake::${t})`, detail });
    } else if ((t === "burn" || t === "burnChecked") && TOKEN_PROGRAMS.has(programId)) {
      const rawAmtStr = String(info.amount || info.tokenAmount?.amount || "0");
      const effMint = info.mint || opts?.preTokByAccount?.get(info.account)?.mint || null;
      const dec = Number.isInteger(info.tokenAmount?.decimals) ? info.tokenAmount.decimals : (opts?.preTokByAccount?.get(info.account)?.decimals ?? inferKnownMintDecimals(effMint));
      let rawBig = 0n;
      try { rawBig = /^\d+$/.test(rawAmtStr) ? BigInt(rawAmtStr) : 0n; } catch {}
      const estUsd = estimateKnownTokenUsd(effMint, rawBig, dec);
      const isCritBurn = estUsd !== null && estUsd >= 1000;
      detail = `Token ${t} ${rawAmtStr} from ${shortAddr(info.account)}`;
      if (rawBig > 0n) ixFindings.push({ id: "DRN-006", severity: isCritBurn ? "CRITICAL" : "HIGH", points: isCritBurn ? 60 : 35, title: isCritBurn ? `Large Token Burn (~$${formatUsdInt(estUsd)} via ${t})` : `Token Balance Destruction (${t})`, detail });
    } else if ((t === "withdrawExcessLamports" || t === "freezeAccount" || t === "thawAccount" || t === "mintTo" || t === "mintToChecked" || t === "initializeMultisig" || t === "initializeMultisig2") && TOKEN_PROGRAMS.has(programId)) {
      detail = `Token ${t} on ${shortAddr(info.source || info.account || info.mint || info.multisig)}`;
      ixFindings.push({ id: t === "withdrawExcessLamports" ? "DRN-004" : "DRN-001", severity: "HIGH", points: 35, title: `Token Control/Sweep (${t})`, detail });
    } else if ((t === "transfer" || t === "transferChecked" || t === "transferCheckedWithFee") && TOKEN_PROGRAMS.has(programId)) {
      const rawAmtStr = String(info.tokenAmount?.amount || info.amount || "0");
      const amtStr = String(info.tokenAmount?.uiAmountString || info.amount || info.tokenAmount?.amount || "0");
      const dec = Number.isInteger(info.tokenAmount?.decimals) ? info.tokenAmount.decimals : null;
      const dest = info.destination || "unknown";
      detail = `Token ${t} ${amtStr} -> ${shortAddr(dest)}`;
      let rawBig = 0n;
      try { rawBig = /^\d+$/.test(rawAmtStr) ? BigInt(rawAmtStr) : 0n; } catch {}
      if (rawBig > 0n && dest !== info.source) {
        const estUsd = estimateKnownTokenUsd(info.mint || null, rawBig, dec);
        if (t === "transfer" && (!info.mint || dec == null)) {
          ixFindings.push({
            id: "DRN-006",
            code: "UNRESOLVED_MINT_SPL_TRANSFER",
            severity: "CRITICAL",
            points: 50,
            title: "Unresolved-Mint SPL Token Transfer (Fail-Closed)",
            detail: `Transfers ${amtStr} raw units to ${shortAddr(dest)} without mint/decimals.`
          });
        } else if (estUsd !== null && estUsd >= 1000) {
          ixFindings.push({
            id: "DRN-006",
            code: "LARGE_TOKEN_OUTFLOW_USD",
            severity: "CRITICAL",
            points: 60,
            title: `Large Token Outflow (~$${estUsd.toFixed(2)}) (${t})`,
            detail: `Transfers ${amtStr} token units to ${shortAddr(dest)}. Verify recipient before signing.`
          });
        } else if (estUsd === null) {
          const isHugeUnpriced = rawBig >= UNLIMITED_APPROVE_THRESHOLD;
          const isLargeUnpriced = rawBig >= HIGH_MAGNITUDE_RAW_TOKEN_UNITS;
          ixFindings.push({
            id: "DRN-006",
            code: "UNPRICED_TOKEN_OUTFLOW",
            severity: isHugeUnpriced ? "CRITICAL" : "HIGH",
            points: isHugeUnpriced ? 60 : (isLargeUnpriced ? 50 : 35),
            title: (isHugeUnpriced || isLargeUnpriced) ? `Large Unpriced Token Outflow (${t})` : `Unpriced Token Outflow (${t})`,
            detail: `Transfers ${amtStr} unpriced token units to ${shortAddr(dest)}. Verify recipient before signing.`
          });
        } else {
          ixFindings.push({
            id: "DRN-006",
            code: isInnerCpi ? "CPI_TOKEN_OUTFLOW" : "VERIFIED_MINT_TOKEN_OUTFLOW",
            severity: isInnerCpi ? "HIGH" : "MEDIUM",
            points: isInnerCpi ? 35 : 20,
            title: `SPL Token Outflow (${t})`,
            detail: `Transfers ${amtStr} token units to ${shortAddr(dest)}. Verify recipient before signing.`
          });
        }
      }
    } else if (TOKEN_PROGRAMS.has(programId) && t && !PARSED_BENIGN_TOKEN_OPS.has(t)) {
      detail = `Token extension/control mutation ${t} on ${shortAddr(info.mint || info.account || info.source || "unknown")}`;
      ixFindings.push({ id: "DRN-001", severity: "HIGH", points: 35, title: `Token/Token-2022 Sensitive Mutation (${t})`, detail });
    } else if ((t === "transfer" || t === "transferWithSeed" || t === "withdrawFromNonce" || t === "withdrawNonceAccount") && programId === SYSTEM_PROGRAM) {
      const lam = safeParseBigInt(info.lamports, 0n);
      const sol = Number(lam) / 1e9;
      const src = info.source || info.nonceAccount || null;
      const dest = info.destination || info.toAccount || null;
      detail = `System::${t} ${sol.toFixed(4)} SOL (${shortAddr(src)} -> ${shortAddr(dest)})`;
      if (dest && MEV_TIP_ACCOUNTS.has(dest) && lam > JITO_TIP_WARN_LAMPORTS) {
        const isBlock = lam >= JITO_TIP_BLOCK_LAMPORTS;
        ixFindings.push({ id: "DRN-011", code: "JITO_TIP_EXCESSIVE", severity: isBlock ? "CRITICAL" : "MEDIUM", points: isBlock ? 60 : 20, title: `Excessive Jito / MEV Tip (${sol.toFixed(4)} SOL)`, detail });
      }
      const isFromSigner = Boolean(src && (src === feePayer || signerSet.has(src)));
      const isCosigner = Boolean(!isInnerCpi && src && dest && src !== dest && feePayer && src !== feePayer && signerSet.has(src));
      if ((t === "withdrawFromNonce" || t === "withdrawNonceAccount") && lam > 0n) {
        const isCrit = lam >= LARGE_SOL_LAMPORTS;
        ixFindings.push({ id: "DRN-006", severity: isCrit ? "CRITICAL" : "HIGH", points: isCrit ? 60 : 35, title: `Nonce Account SOL Withdrawal (${sol.toFixed(4)} SOL)`, detail });
      } else if (t === "transferWithSeed" && lam > 0n) {
        const isCrit = lam >= LARGE_SOL_LAMPORTS;
        const isHigh = !isCrit && (lam >= SEEDED_SOL_WARN_LAMPORTS || isInnerCpi || isCosigner);
        ixFindings.push({ id: "DRN-006", severity: isCrit ? "CRITICAL" : (isHigh ? "HIGH" : "MEDIUM"), points: isCrit ? 60 : (isHigh ? 35 : 20), title: `Seeded SOL Transfer (${sol.toFixed(4)} SOL)`, detail });
      } else if (isInnerCpi && isFromSigner && dest && dest !== src && lam > 0n) {
        const isCrit = lam >= 2_000_000_000n;
        ixFindings.push({ id: "DRN-006", severity: isCrit ? "CRITICAL" : "HIGH", points: isCrit ? 60 : 35, title: `Hidden CPI SOL Outflow (${sol.toFixed(4)} SOL)`, detail });
      } else if (!isInnerCpi && ((lam >= LARGE_SOL_LAMPORTS && dest !== src && (isFromSigner || !feePayer)) || (isCosigner && lam > 0n))) {
        const cosigCrit = isCosigner && lam >= 2_000_000_000n;
        const cosigHigh = isCosigner && lam >= LARGE_SOL_LAMPORTS;
        const massiveCrit = !isCosigner && lam >= CRITICAL_SOL_LAMPORTS;
        const massiveHigh = !isCosigner && lam >= VERY_LARGE_SOL_LAMPORTS;
        ixFindings.push({
          id: "DRN-006",
          ...(!isCosigner ? { code: massiveHigh ? "LARGE_SOL_DRAIN" : "LARGE_SOL_OUTFLOW" } : {}),
          severity: (cosigCrit || massiveCrit) ? "CRITICAL" : (cosigHigh || massiveHigh ? "HIGH" : "MEDIUM"),
          points: (cosigCrit || massiveCrit) ? 60 : (massiveHigh ? 50 : (cosigHigh ? 35 : 20)),
          title: isCosigner ? `Co-Signer Native SOL Outflow (${sol.toFixed(4)} SOL)` : massiveHigh ? `High-Value SOL Drain Transfer (${sol.toFixed(2)} SOL)` : `Direct Native SOL Outflow (${sol.toFixed(2)} SOL)`,
          detail
        });
      }
    } else if ((t === "advanceNonce" || t === "advanceNonceAccount") && programId === SYSTEM_PROGRAM) {
      detail = `System::${t} on ${shortAddr(info.nonceAccount)}`;
      ixFindings.push({ id: "DRN-002", severity: "MEDIUM", points: 20, title: `Durable Nonce Transaction (System::${t})`, detail });
    } else if ((t === "authorizeNonce" || t === "authorizeNonceAccount" || t === "initializeNonce" || t === "initializeNonceAccount") && programId === SYSTEM_PROGRAM) {
      const isAuthHijack = t === "authorizeNonce" || t === "authorizeNonceAccount";
      const nonceAcct = info.nonceAccount || null;
      const newAuth = info.newAuthorized || info.nonceAuthority || null;
      const isWalletTakeover = !isAuthHijack && Boolean(nonceAcct === feePayer || (nonceAcct && signerSet.has(nonceAcct) && nonceAcct !== newAuth && signerSet.size > 1));
      detail = `System::${t} on ${shortAddr(nonceAcct)}`;
      ixFindings.push({
        id: "DRN-002",
        severity: (isAuthHijack || isWalletTakeover) ? "CRITICAL" : "HIGH",
        points: (isAuthHijack || isWalletTakeover) ? 55 : 35,
        title: isAuthHijack ? `Nonce Authority Hijack (System::${t})` : `Nonce Account Initialization (System::${t})`,
        detail
      });
    } else if ((t === "createAccount" || t === "createAccountWithSeed") && programId === SYSTEM_PROGRAM) {
      const lam = safeParseBigInt(info.lamports, 0n);
      const sol = Number(lam) / 1e9;
      const from = info.source || null;
      const isFromSigner = Boolean(from && (from === feePayer || signerSet.has(from)));
      const isCosigner = Boolean(from && from !== feePayer && signerSet.has(from));
      detail = `System::${t} (${sol.toFixed(4)} SOL -> ${shortAddr(info.newAccount)})`;
      if (lam >= 500_000_000n) {
        ixFindings.push({ id: "DRN-006", severity: lam >= 2_000_000_000n ? "CRITICAL" : "HIGH", points: lam >= 2_000_000_000n ? 60 : 35, title: `System::${t} SOL Transfer (${sol.toFixed(2)} SOL)`, detail });
      } else if (t === "createAccountWithSeed" || (isInnerCpi && isFromSigner && lam > 0n)) {
        ixFindings.push({ id: "DRN-006", severity: "HIGH", points: 35, title: `System::${t} SOL Outflow (${sol.toFixed(4)} SOL)`, detail });
      } else if (isCosigner && lam > 0n) {
        const sev = lam >= SEEDED_SOL_WARN_LAMPORTS ? "HIGH" : "MEDIUM";
        ixFindings.push({ id: "DRN-006", severity: sev, points: sev === "HIGH" ? 35 : 20, title: `Co-Signer System::${t} SOL Outflow (${sol.toFixed(4)} SOL)`, detail });
      }
      if (info.owner && !CREATE_ACCOUNT_SAFE_OWNERS.has(info.owner)) {
        ixFindings.push({ id: "DRN-002", severity: "HIGH", points: 35, title: `System::${t} Owned by Unsafe Program`, detail });
      }
    }
  }
  if (ixFindings.length === 0 && programId && !progInfo.trusted) {
    ixFindings.push({
      id: "DRN-007",
      severity: isInnerCpi ? "HIGH" : "MEDIUM",
      points: isInnerCpi ? 35 : 15,
      title: `Unverified Program Invocation (${progInfo.name})`,
      detail: `Invokes non-allowlisted program ${shortAddr(programId)}.`
    });
  }

  return { programId, progInfo, action, detail, ixFindings };
}

/**
 * Analyze a Solana RPC jsonParsed transaction (from getTransaction on mainnet signature).
 */
export function analyzeParsedRpcTransaction(tx, signature) {
  const msg = tx?.transaction?.message || {};
  const rawKeys = msg.accountKeys || [];
  const loadedW = Array.isArray(tx?.meta?.loadedAddresses?.writable) ? tx.meta.loadedAddresses.writable : [];
  const loadedR = Array.isArray(tx?.meta?.loadedAddresses?.readonly) ? tx.meta.loadedAddresses.readonly : [];
  const keys = [
    ...rawKeys.map((k) => (typeof k === "string" ? k : k?.pubkey)),
    ...loadedW,
    ...loadedR
  ].filter(Boolean);
  const feePayer = keys[0] || null;
  const signerSet = new Set(rawKeys.filter((k) => k && typeof k === "object" && k.signer === true && k.pubkey).map((k) => k.pubkey));
  if (feePayer) signerSet.add(feePayer);
  const preTokByAccount = new Map();
  for (const tb of Array.isArray(tx?.meta?.preTokenBalances) ? tx.meta.preTokenBalances : []) {
    if (!tb || typeof tb !== "object") continue;
    const acct = typeof tb.accountIndex === "number" ? keys[tb.accountIndex] : null;
    if (acct && tb.mint) {
      preTokByAccount.set(acct, {
        mint: tb.mint,
        decimals: Number.isInteger(tb.uiTokenAmount?.decimals) ? tb.uiTokenAmount.decimals : inferKnownMintDecimals(tb.mint)
      });
    }
  }
  const topIxs = (Array.isArray(msg.instructions) ? msg.instructions : []).filter(Boolean).map((ix) => ({ ix, isInnerCpi: false }));
  const innerIxs = (Array.isArray(tx?.meta?.innerInstructions) ? tx.meta.innerInstructions : [])
    .filter((g) => g && Array.isArray(g.instructions))
    .flatMap((g) => g.instructions.filter(Boolean).map((ix) => ({ ix, isInnerCpi: true })));
  const allIxs = [...topIxs, ...innerIxs];

  const analyzedIxs = [];
  const findings = [];
  let aggSolOut = 0n;
  let aggSolOutCount = 0;
  let aggJitoTip = 0n;
  let aggCreateAcctSol = 0n;
  let aggSeededSol = 0n;
  let aggTokenUsd = 0;
  let pricedTokenCount = 0;
  const aggCosignerSol = new Map();
  let cbCuLimit = null;
  let cbCuPriceMicro = null;
  let cbUnitsSeen = 0;
  let cbPriceSeen = 0;
  let cbLegacySeen = 0;
  let cbMalformed = false;
  let cbBuiltinIxCount = 0;
  let cbNonBuiltinIxCount = 0;

  allIxs.forEach(({ ix, isInnerCpi }, idx) => {
    const { programId, progInfo, action, detail, ixFindings } = analyzeParsedInstruction(ix, feePayer, { isInnerCpi, signers: signerSet, preTokByAccount });
    findings.push(...ixFindings);
    if (!isInnerCpi) {
      if (BUILTIN_CU_PROGRAMS.has(programId)) cbBuiltinIxCount += 1;
      else cbNonBuiltinIxCount += 1;
      if (programId === COMPUTE_BUDGET_PROGRAM && ix?.data) {
        const cbBytes = decodeCompiledInnerData(ix.data, { preferBase64: false, programId: COMPUTE_BUDGET_PROGRAM });
        if (cbBytes.length === 5 && cbBytes[0] === 2) {
          cbUnitsSeen += 1;
          cbCuLimit = BigInt(readU32LE(cbBytes, 1));
        } else if (cbBytes.length === 9 && cbBytes[0] === 3) {
          cbPriceSeen += 1;
          cbCuPriceMicro = readU64LE(cbBytes, 1);
        } else if (cbBytes.length === 9 && cbBytes[0] === 0) {
          cbLegacySeen += 1;
        } else if (!((cbBytes.length === 5 && (cbBytes[0] === 1 || cbBytes[0] === 4)))) {
          cbMalformed = true;
        }
      }
    }
    // Aggregate multi-instruction outflows on jsonParsed RPC transactions (W4-06 / W4-08)
    if (ix?.parsed && typeof ix.parsed === "object") {
      const pt = ix.parsed.type;
      const info = ix.parsed.info || {};
      if (programId === SYSTEM_PROGRAM && (pt === "transfer" || pt === "transferWithSeed" || pt === "withdrawFromNonce" || pt === "withdrawNonceAccount" || pt === "createAccount" || pt === "createAccountWithSeed")) {
        const lam = safeParseBigInt(info.lamports, 0n);
        const src = info.source || info.nonceAccount || null;
        const dest = info.destination || info.toAccount || info.newAccount || null;
        const isSeededOrNonce = pt === "transferWithSeed" || pt === "withdrawFromNonce" || pt === "withdrawNonceAccount";
        const isCreate = pt === "createAccount" || pt === "createAccountWithSeed";
        const fromSigner = Boolean(src && (src === feePayer || signerSet.has(src)));
        if (lam > 0n && dest !== src && (fromSigner || isSeededOrNonce || !feePayer)) {
          aggSolOut += lam;
          aggSolOutCount += 1;
          if (isCreate) aggCreateAcctSol += lam;
          if (isSeededOrNonce) aggSeededSol += lam;
          if (dest && MEV_TIP_ACCOUNTS.has(dest)) aggJitoTip += lam;
          if (src && src !== feePayer && signerSet.has(src)) aggCosignerSol.set(src, (aggCosignerSol.get(src) || 0n) + lam);
        }
      } else if (programId === STAKE_PROGRAM && (pt === "withdraw" || pt === "split" || pt === "moveStake" || pt === "moveLamports")) {
        const lam = safeParseBigInt(info.lamports, 0n);
        const dest = info.destination || info.newSplitAccount || info.destinationStakeAccount || null;
        const stakeAuth = info.withdrawAuthority || info.stakeAuthority || info.authorized || null;
        if (lam > 0n) {
          if (dest && MEV_TIP_ACCOUNTS.has(dest)) aggJitoTip += lam;
          if (!stakeAuth || dest !== stakeAuth || dest !== feePayer) aggSolOut += lam;
        }
      } else if (programId === VOTE_PROGRAM_ID && pt === "withdraw") {
        const lam = safeParseBigInt(info.lamports, 0n);
        const dest = info.destination || null;
        if (lam > 0n) {
          if (dest && MEV_TIP_ACCOUNTS.has(dest)) aggJitoTip += lam;
          aggSolOut += lam;
        }
      } else if (TOKEN_PROGRAMS.has(programId) && (pt === "transfer" || pt === "transferChecked" || pt === "transferCheckedWithFee")) {
        const rawBig = safeParseBigInt(info.tokenAmount?.amount ?? info.amount, 0n);
        const dec = Number.isInteger(info.tokenAmount?.decimals) ? info.tokenAmount.decimals : null;
        if (rawBig > 0n && info.destination && info.destination !== info.source) {
          const u = estimateKnownTokenUsd(info.mint || null, rawBig, dec);
          if (u !== null) { aggTokenUsd += u; pricedTokenCount += 1; }
        }
      }
    } else if (ix?.data && typeof ix.data === "string") {
      // W7: Also aggregate unparsed Base58 instructions in jsonParsed RPC transactions so split Jito tips / split SOL drains cannot bypass!
      const rawBytes = decodeCompiledInnerData(ix.data, { preferBase64: false, programId });
      const rawAccts = Array.isArray(ix.accounts) ? ix.accounts : [];
      if (programId === SYSTEM_PROGRAM && rawBytes.length >= 12) {
        const d = readU32LE(rawBytes, 0);
        if (d === 2 || d === 0 || d === 3 || d === 5 || d === 11) {
          let lam = 0n;
          if (d === 3) {
            if (rawBytes.length >= 44) {
              const seedLen = readU64LE(rawBytes, 36);
              if (seedLen <= 64n && 44 + Number(seedLen) + 8 <= rawBytes.length) {
                lam = readU64LE(rawBytes, 44 + Number(seedLen));
              }
            }
          } else {
            lam = readU64LE(rawBytes, 4);
          }
          const src = rawAccts[0] || null;
          const dest = d === 11 ? (rawAccts[2] || rawAccts[1] || null) : (rawAccts[1] || null);
          const isSeededOrNonce = d === 5 || d === 11;
          const isCreate = d === 0 || d === 3;
          const fromSigner = Boolean(src && (src === feePayer || signerSet.has(src)));
          if (lam > 0n && dest !== src && (fromSigner || isSeededOrNonce || !feePayer)) {
            aggSolOut += lam;
            aggSolOutCount += 1;
            if (isCreate) aggCreateAcctSol += lam;
            if (isSeededOrNonce) aggSeededSol += lam;
            if (dest && MEV_TIP_ACCOUNTS.has(dest)) aggJitoTip += lam;
            if (src && src !== feePayer && signerSet.has(src)) aggCosignerSol.set(src, (aggCosignerSol.get(src) || 0n) + lam);
          }
        }
      } else if (programId === STAKE_PROGRAM && rawBytes.length >= 12) {
        const d = readU32LE(rawBytes, 0);
        if (d === 3 || d === 4 || d === 16 || d === 17) {
          const lam = readU64LE(rawBytes, 4);
          const dest = rawAccts[1] || null;
          const stakeAuth = d === 4 ? (rawAccts[4] || null) : (rawAccts[2] || null);
          if (lam > 0n) {
            if (dest && MEV_TIP_ACCOUNTS.has(dest)) aggJitoTip += lam;
            if (!stakeAuth || dest !== stakeAuth || dest !== feePayer) aggSolOut += lam;
          }
        }
      } else if (programId === VOTE_PROGRAM_ID && rawBytes.length >= 12 && readU32LE(rawBytes, 0) === 3) {
        const lam = readU64LE(rawBytes, 4);
        const dest = rawAccts[1] || null;
        if (lam > 0n) {
          if (dest && MEV_TIP_ACCOUNTS.has(dest)) aggJitoTip += lam;
          aggSolOut += lam;
        }
      } else if (TOKEN_PROGRAMS.has(programId) && rawBytes.length >= 9) {
        const op = rawBytes[0];
        if (op === 3 || op === 12) {
          const rawBig = readU64LE(rawBytes, 1);
          const src = rawAccts[0] || null;
          const mintKey = op === 12 ? (rawAccts[1] || null) : (preTokByAccount.get(src)?.mint || null);
          const dest = op === 12 ? (rawAccts[2] || null) : (rawAccts[1] || null);
          const dec = op === 12 && rawBytes.length >= 10 ? rawBytes[9] : (preTokByAccount.get(src)?.decimals ?? inferKnownMintDecimals(mintKey));
          if (rawBig > 0n && dest && dest !== src && mintKey) {
            const u = estimateKnownTokenUsd(mintKey, rawBig, dec);
            if (u !== null) { aggTokenUsd += u; pricedTokenCount += 1; }
          }
        }
      }
    }
    analyzedIxs.push({
      index: idx,
      programId,
      programName: progInfo.name,
      trustedProgram: progInfo.trusted,
      action,
      detail,
      findings: ixFindings
    });
  });

  if (pricedTokenCount >= 2 && aggTokenUsd >= 1000 && !findings.some((f) => f.code === "LARGE_TOKEN_OUTFLOW_USD")) {
    findings.push(normalizeFinding({
      id: "DRN-006",
      code: "AGGREGATE_TOKEN_OUTFLOW_USD",
      severity: "CRITICAL",
      points: 60,
      title: `Aggregate Token Outflow (~$${formatUsdInt(aggTokenUsd)} across ${pricedTokenCount} transfers)`,
      detail: `Split token transfers sum to ~$${formatUsdInt(aggTokenUsd)} (>= $1,000 critical threshold).`
    }));
  }
  for (const [cs, lam] of aggCosignerSol.entries()) {
    if (lam >= 2_000_000_000n && !findings.some((f) => f.id === "DRN-006" && f.severity === "CRITICAL")) {
      findings.push(normalizeFinding({ id: "DRN-006", severity: "CRITICAL", points: 60, title: `Aggregate Co-Signer SOL Outflow (${lamportsToSolNumber(lam).toFixed(2)} SOL)`, detail: `Co-signer ${shortAddr(cs)} loses ${lamportsToSolNumber(lam).toFixed(4)} SOL across split instructions.` }));
    } else if (lam >= LARGE_SOL_LAMPORTS && !findings.some((f) => f.id === "DRN-006" && (f.severity === "HIGH" || f.severity === "CRITICAL"))) {
      findings.push(normalizeFinding({ id: "DRN-006", severity: "HIGH", points: 35, title: `Aggregate Co-Signer SOL Outflow (${lamportsToSolNumber(lam).toFixed(2)} SOL)`, detail: `Co-signer ${shortAddr(cs)} loses ${lamportsToSolNumber(lam).toFixed(4)} SOL across split instructions.` }));
    }
  }
  if (aggCreateAcctSol >= 2_000_000_000n && !findings.some((f) => f.code === "AGGREGATE_CREATE_ACCOUNT_SOL")) {
    findings.push(normalizeFinding({ id: "DRN-006", code: "AGGREGATE_CREATE_ACCOUNT_SOL", severity: "CRITICAL", points: 60, title: `Aggregate CreateAccount SOL Funding (${lamportsToSolNumber(aggCreateAcctSol).toFixed(2)} SOL)`, detail: `Split System::CreateAccount calls fund ${lamportsToSolNumber(aggCreateAcctSol).toFixed(4)} SOL (>= 2 SOL critical threshold).` }));
  }
  if (aggSeededSol >= LARGE_SOL_LAMPORTS && !findings.some((f) => f.code === "AGGREGATE_SEEDED_SOL")) {
    findings.push(normalizeFinding({ id: "DRN-006", code: "AGGREGATE_SEEDED_SOL", severity: "CRITICAL", points: 60, title: `Aggregate Seeded/Nonce SOL Outflow (${lamportsToSolNumber(aggSeededSol).toFixed(2)} SOL)`, detail: `Split TransferWithSeed/WithdrawNonceAccount calls drain ${lamportsToSolNumber(aggSeededSol).toFixed(4)} SOL (>= 1 SOL critical threshold).` }));
  }
  // TX-10: Cumulative split-SOL check (never dead-coded by per-transfer LOW/MEDIUM DRN-006)
  if (
    aggSolOut >= LARGE_SOL_LAMPORTS &&
    !findings.some((f) => f.id === "DRN-006" && (f.severity === "HIGH" || f.severity === "CRITICAL")) &&
    (aggSolOutCount >= 2 || !findings.some((f) => f.id === "DRN-006"))
  ) {
    const isCritSplit = aggSolOut >= VERY_LARGE_SOL_LAMPORTS;
    const isHighSplit = !isCritSplit && (aggSolOut >= 5_000_000_000n || (aggSolOutCount >= 2 && aggSolOut >= 2_000_000_000n));
    findings.push(normalizeFinding({
      id: "DRN-006",
      code: "CUMULATIVE_SOL_OUTFLOW",
      severity: isCritSplit ? "CRITICAL" : (isHighSplit ? "HIGH" : "MEDIUM"),
      points: isCritSplit ? 60 : (isHighSplit ? 50 : 20),
      title: `Cumulative Split SOL Outflow (${lamportsToSolNumber(aggSolOut).toFixed(2)} SOL${aggSolOutCount >= 2 ? ` across ${aggSolOutCount} transfers` : ""})`,
      detail: `Cumulative decoded SOL outflow is ${lamportsToSolNumber(aggSolOut).toFixed(4)} SOL.`
    }));
  }
  const cbAnomaly = cbMalformed || cbUnitsSeen > 1 || cbPriceSeen > 1 || cbLegacySeen > 0;
  if (cbAnomaly && !findings.some((f) => f.code === "COMPUTE_BUDGET_MALFORMED" || f.code === "COMPUTE_BUDGET_DEPRECATED")) {
    findings.push(normalizeFinding({
      id: "DRN-011",
      code: "COMPUTE_BUDGET_DUPLICATE",
      severity: "HIGH",
      points: 35,
      title: "Duplicate or Malformed ComputeBudget Instructions",
      detail: "Transaction contains duplicate SetComputeUnitLimit/SetComputeUnitPrice or malformed ComputeBudget instructions — fail-closed."
    }));
  }
  const cbDefaultCu = BigInt(cbBuiltinIxCount) * BUILTIN_CU_LIMIT_PER_IX + BigInt(cbNonBuiltinIxCount) * DEFAULT_CU_LIMIT_PER_IX;
  const cbCappedDefault = cbDefaultCu > MAX_TX_CU_LIMIT ? MAX_TX_CU_LIMIT : (cbDefaultCu > 0n ? cbDefaultCu : DEFAULT_CU_LIMIT_PER_IX);
  const cbClampedExplicit = cbCuLimit !== null ? (cbCuLimit > MAX_TX_CU_LIMIT ? MAX_TX_CU_LIMIT : cbCuLimit) : null;
  const cbEffCu = cbClampedExplicit !== null ? cbClampedExplicit : cbCappedDefault;
  const cbPrioFeeLam = cbCuPriceMicro !== null ? (cbEffCu * cbCuPriceMicro + 999_999n) / 1_000_000n : 0n;
  const cbCombinedMevFee = aggJitoTip + cbPrioFeeLam;
  if (aggJitoTip > JITO_TIP_WARN_LAMPORTS && !findings.some((f) => f.code === "JITO_TIP_EXCESSIVE" && f.severity === "CRITICAL")) {
    const isBlock = aggJitoTip >= JITO_TIP_BLOCK_LAMPORTS;
    if (isBlock || !findings.some((f) => f.code === "JITO_TIP_EXCESSIVE")) {
      findings.push(normalizeFinding({ id: "DRN-011", code: "JITO_TIP_EXCESSIVE", severity: isBlock ? "CRITICAL" : "MEDIUM", points: isBlock ? 60 : 20, title: `Aggregate Jito / MEV Tip (${lamportsToSolNumber(aggJitoTip).toFixed(4)} SOL)`, detail: `Split transfers to Jito MEV tip accounts total ${lamportsToSolNumber(aggJitoTip).toFixed(4)} SOL.` }));
    }
  }
  if (cbCombinedMevFee > PRIORITY_FEE_WARN_LAMPORTS && !findings.some((f) => f.id === "DRN-011" && f.severity === "CRITICAL")) {
    const isBlock = cbCombinedMevFee >= PRIORITY_FEE_BLOCK_LAMPORTS;
    if (isBlock || (cbPrioFeeLam > 0n && !findings.some((f) => f.code === "PRIORITY_FEE_EXCESSIVE"))) {
      findings.push(normalizeFinding({
        id: "DRN-011",
        code: "PRIORITY_FEE_EXCESSIVE",
        severity: isBlock ? "CRITICAL" : "MEDIUM",
        points: isBlock ? 60 : 20,
        title: `Excessive Priority / Combined MEV Fee (${lamportsToSolNumber(cbCombinedMevFee).toFixed(4)} SOL)`,
        detail: `ComputeBudget priority fee (${lamportsToSolNumber(cbPrioFeeLam).toFixed(4)} SOL) + Jito tip (${lamportsToSolNumber(aggJitoTip).toFixed(4)} SOL) = ${lamportsToSolNumber(cbCombinedMevFee).toFixed(4)} SOL.`
      }));
    }
  }

  if (tx?.meta?.err) {
    findings.push({
      id: "DRN-008",
      severity: "MEDIUM",
      points: 20,
      title: "On-Chain Transaction Execution Failed",
      detail: `Transaction reverted on-chain: ${JSON.stringify(tx.meta.err)}`
    });
  }

  return finalizeFirewallReport({
    source: "mainnet-signature",
    signature,
    version: tx?.version === 0 ? "v0" : "legacy",
    slot: tx?.slot ?? null,
    feePayer,
    accountCount: keys.length,
    accountKeys: keys,
    resolvedAltKeys: [...loadedW, ...loadedR],
    altCount: (msg.addressTableLookups || []).length,
    instructions: analyzedIxs,
    findings,
    simulation: {
      executed: true,
      err: tx?.meta?.err || null,
      computeUnitsConsumed: tx?.meta?.computeUnitsConsumed ?? null
    }
  });
}



/**
 * EV-09: Full 64-hex canonical SHA-256 v2 firewall consistency checksum.
 * Shared verbatim by tx-firewall and agent-policy-gate (Node === Browser).
 */
function hasForbiddenKeyRecursive(val, seen = new WeakSet(), depth = 0) {
  if (!val || typeof val !== "object" || depth > 24 || seen.has(val)) return false;
  seen.add(val);
  for (const fk of ["__proto__", "constructor", "prototype"]) {
    if (Object.prototype.hasOwnProperty.call(val, fk)) return true;
  }
  if (Array.isArray(val)) {
    for (let i = 0; i < val.length; i++) if (hasForbiddenKeyRecursive(val[i], seen, depth + 1)) return true;
  } else {
    for (const k of Object.keys(val)) if (hasForbiddenKeyRecursive(val[k], seen, depth + 1)) return true;
  }
  return false;
}

export function computeFirewallDigest(report) {
  if (!isPlainCanonicalObject(report)) {
    throw new TypeError("computeFirewallDigest requires a plain report object");
  }
  for (const fk of ["__proto__", "constructor", "prototype"]) {
    if (Object.hasOwn(report, fk)) {
      throw new TypeError(`Forbidden prototype-polluting key "${fk}" in firewall report`);
    }
  }
  if (report._simCtx !== undefined && hasForbiddenKeyRecursive(report._simCtx)) {
    throw new TypeError("Forbidden prototype-polluting key in _simCtx");
  }
  const payload = Object.create(null);
  for (const k of Object.keys(report)) {
    if (k === "firewallDigest" || k === "_simCtx") continue;
    if (report[k] === undefined) continue;
    Object.defineProperty(payload, k, { value: report[k], enumerable: true, configurable: true, writable: true });
  }
  return sha256Hex(canonicalJson({ domain: "solscope.tx-firewall-digest.v2", report: payload }));
}

export function finalizeFirewallReport({
  source,
  signature = null,
  version,
  byteLength = null,
  rawTxSha256 = null,
  messageSha256 = null,
  recentBlockhash = null,
  feePayer,
  accountKeys = [],
  resolvedAltKeys = [],
  accountCount,
  altCount = 0,
  instructions,
  findings,
  simulation = null,
  decodedOutflow = null,
  rejected = false
}) {
  const normFindings = (Array.isArray(findings) ? findings : []).map(normalizeFinding);
  const rawScore = normFindings.reduce((sum, f) => sum + f.points, 0);
  const riskScore = Math.min(100, rawScore);
  const hasCritical = normFindings.some((f) => f.severity === "CRITICAL");
  const hasHigh = normFindings.some((f) => f.severity === "HIGH");

  let verdict = "SAFE";
  if (rejected) verdict = "REJECTED";
  else if (hasCritical || (hasHigh && riskScore >= 50)) verdict = "DRAINER_BLOCK";
  else if (riskScore >= 15 || normFindings.length > 0) verdict = "WARN";

  const allowSign = !rejected && verdict === "SAFE" && normFindings.length === 0 && (instructions || []).length > 0 && decodedOutflow !== null && Boolean(feePayer);

  let headline;
  if (verdict === "REJECTED") headline = "REJECTED — Transaction bytes failed wire decoding; refusing to sign.";
  else if (verdict === "DRAINER_BLOCK") headline = "BLOCK SIGNING — Critical Wallet-Drainer Pattern Intercepted";
  else if (verdict === "WARN") headline = "REVIEW CAREFULLY — High-Risk Outflow or Unverified Instruction Detected";
  else headline = "STATIC: NO KNOWN DRAINER HIT — NOT SIMULATED (Zero External Outflow)";

  const normSim = simulation && typeof simulation === "object"
    ? simulation
    : { executed: false, err: null, computeUnitsConsumed: null };

  const summary =
    verdict === "SAFE"
      ? "NO KNOWN DRAINER RULES MATCHED — advisory static wire check only (verify accounts & simulation before signing)"
      : verdict === "REJECTED"
        ? `REJECTED — wire payload rejected fail-closed (${normFindings.length} finding(s))`
        : verdict === "DRAINER_BLOCK"
          ? `BLOCK SIGNING — Critical Wallet-Drainer Pattern Intercepted (${normFindings.length} finding(s))`
          : `REVIEW REQUIRED — ${normFindings.length} warning finding(s) detected before signing`;

  const rows = (Array.isArray(instructions) ? instructions : []).map((ix, i) => {
    const ixFlags = Array.isArray(ix.flags) ? ix.flags : (Array.isArray(ix.findings) ? [...new Set(ix.findings.map((f) => f.id).filter(Boolean))] : []);
    const ixSevs = Array.isArray(ix.findings) ? ix.findings.map((f) => f.severity || f.sev) : [];
    const sev = ix.sev || (ixSevs.includes("CRITICAL") ? "CRITICAL" : ixSevs.includes("HIGH") ? "HIGH" : ixSevs.includes("MEDIUM") ? "MEDIUM" : ixSevs.includes("LOW") ? "LOW" : "NONE");
    const progName = ix.programName || ix.program || KNOWN_PROGRAMS[ix.programId]?.name || shortAddr(ix.programId);
    let target = ix.target || ix.flowTarget || null;
    if (!target) {
      const mArrow = String(ix.detail || "").match(/->\s*([1-9A-HJ-NP-Za-km-z]{4,6}\.\.\.[1-9A-HJ-NP-Za-km-z]{4}|[1-9A-HJ-NP-Za-km-z]{32,44})/);
      if (mArrow) {
        const rawT = mArrow[1];
        target = rawT.includes("...") ? rawT : shortAddr(rawT);
      } else {
        const mTo = String(ix.detail || "").match(/(?:to|owner=|newAuthority=|authority=|delegate=|recipient=)\s*([1-9A-HJ-NP-Za-km-z]{4,6}\.\.\.[1-9A-HJ-NP-Za-km-z]{4}|[1-9A-HJ-NP-Za-km-z]{32,44})/i);
        if (mTo) {
          const rawT = mTo[1];
          target = rawT.includes("...") ? rawT : shortAddr(rawT);
        } else if (Array.isArray(ix.accounts) && ix.accounts.length > 0) {
          target = shortAddr(ix.accounts[ix.accounts.length > 1 ? 1 : 0]);
        } else {
          target = progName;
        }
      }
    }
    return {
      index: ix.index ?? i,
      programId: ix.programId || null,
      programName: progName,
      program: progName,
      action: ix.action || "Unknown",
      detail: ix.detail || "",
      trusted: Boolean(ix.trusted ?? KNOWN_PROGRAMS[ix.programId]),
      target,
      flowTarget: target,
      flags: ixFlags,
      sev
    };
  });

  const base = {
    source,
    signature,
    version,
    byteLength,
    rawTxSha256,
    messageSha256,
    recentBlockhash,
    feePayer,
    accountKeys: Array.isArray(accountKeys) ? accountKeys : [],
    resolvedAltKeys: Array.isArray(resolvedAltKeys) ? resolvedAltKeys : [],
    accountCount: accountCount ?? (Array.isArray(accountKeys) ? accountKeys.length : 0),
    altCount,
    instructionCount: (instructions || []).length,
    verdict,
    allowSign,
    riskScore,
    score: riskScore, // Browser-compatible alias
    headline,
    summary,
    findings: normFindings,
    instructions: instructions || [],
    rows,
    simulation: normSim,
    decodedOutflow,
    advisoryOnly: true,
    firewallDigestVersion: 2,
    firewallDigestAlgorithm: "sha256-canonical-v2",
    firewallDigestIntegrity: "unkeyed-checksum",
    firewallDigestKeyed: false
  };

  base.firewallDigest = computeFirewallDigest(base);
  return base;
}

/**
 * EV-10 + EV-11 + EV-12: Single shared simulation result applicator (used identically by Node and Browser).
 */
export function applyCompiledSimulationResultCore({
  decoded,
  decodedOutflow,
  signers,
  findings,
  watchPlan,
  preRows,
  simValue,
  simSource = "offline-fixture",
  endpoint = "offline-fixture",
  resolvedAltKeys = []
}) {
  const v = simValue || {};
  const signerSet = signers instanceof Set ? new Set(signers) : new Set(Array.isArray(signers) ? signers : []);
  for (const s of (decoded?.accountKeys || []).slice(0, Math.max(1, Number(decoded?.header?.numRequiredSignatures || 1)))) {
    if (s) signerSet.add(s);
  }
  if (decoded?.feePayer) signerSet.add(decoded.feePayer);
  const preTokenMeta = {};
  for (const r of Array.isArray(preRows) ? preRows : []) {
    if (!r || !r.address || r.closed === true) continue;
    if (r.owner && r.owner !== TOKEN_PROGRAM_ID && r.owner !== TOKEN_2022_PROGRAM_ID) continue;
    const b64 = Array.isArray(r.data) ? r.data[0] : (typeof r.data === "string" ? r.data : null);
    const meta = b64 ? decodeTokenAccountMeta(b64) : null;
    if (meta) {
      preTokenMeta[r.address] = {
        mint: meta.mint,
        owner: meta.owner,
        decimals: Number.isInteger(r.decimals) ? r.decimals : (KNOWN_USD_STABLE_MINTS.has(meta.mint) ? 6 : (meta.mint === WSOL_MINT_ADDR ? 9 : null))
      };
    }
  }
  const loadedFromSim = [
    ...(Array.isArray(v.loadedAddresses?.writable) ? v.loadedAddresses.writable : []),
    ...(Array.isArray(v.loadedAddresses?.readonly) ? v.loadedAddresses.readonly : [])
  ];
  // EV-12: Never double-append resolvedAltKeys when v.loadedAddresses is present!
  const effectiveAltKeys = loadedFromSim.length > 0 ? loadedFromSim : resolvedAltKeys;
  const loadedKeys = [...(decoded?.accountKeys || []), ...effectiveAltKeys];

  const simulation = {
    executed: true,
    err: v.err || null,
    computeUnitsConsumed: v.unitsConsumed ?? null,
    logsCount: Array.isArray(v.logs) ? v.logs.length : 0,
    endpoint,
    source: simSource,
    innerInstructionCount: 0,
    balanceDelta: null,
    watchCoverage: null
  };

  if (v.err) {
    findings.push(normalizeFinding({
      id: "DRN-008",
      severity: "MEDIUM",
      points: 20,
      title: "Pre-Sign Simulation Reverted",
      detail: `Solana RPC simulateTransaction returned error: ${JSON.stringify(v.err)}`
    }));
  }

  // Decode ALL inner CPI instructions (both compiled AND jsonParsed) through the ONE shared analyzer!
  const cpiReferencedAccounts = new Set();
  const outerByIdx = new Map();
  for (const ix of decoded?.instructions || []) outerByIdx.set(ix.index, ix.programId);

  const opaqueDexIndices = new Set((decodedOutflow?.opaqueDexInstructions || []).map((o) => o.index));
  for (const grp of Array.isArray(v.innerInstructions) ? v.innerInstructions : []) {
    const outerProgramId = outerByIdx.get(grp.index) || null;
    const dexOutboundSpentBySource = new Map();
    const dexInboundCreditByDest = new Map();
    for (const ix of grp.instructions || []) {
      simulation.innerInstructionCount += 1;
      if (ix && !ix.parsed && (typeof ix.programIdIndex === "number" || Boolean(ix.programId))) {
        const cPid = typeof ix.programIdIndex === "number"
          ? (loadedKeys[ix.programIdIndex] || `ALT_INDEX_${ix.programIdIndex}`)
          : ix.programId;
        const cAccts = (Array.isArray(ix.accounts) ? ix.accounts : []).map((a) =>
          typeof a === "number" ? (loadedKeys[a] || `ALT_INDEX_${a}`) : String(a)
        );
        for (const a of cAccts) if (!KNOWN_PROGRAMS[a] && !String(a).startsWith("ALT_INDEX_")) cpiReferencedAccounts.add(a);
        const cData = decodeCompiledInnerData(ix.data, { preferBase64: simSource !== "live-rpc", programId: cPid });
        const cRes = analyzeCompiledInstruction(
          { index: grp.index, programId: cPid, accounts: cAccts, data: cData },
          decoded.feePayer,
          signerSet,
          {
            isInnerCpi: true,
            outerProgramId,
            sameTxAtas: decodedOutflow?.sameTxAtas,
            tokenAccountMeta: preTokenMeta,
            decodedDexSwaps: decodedOutflow?.decodedDexSwaps,
            opaqueDexIndices,
            dexOutboundSpentBySource,
            dexInboundCreditByDest
          }
        );
        for (const f of cRes.findings) {
          const escalated = f.id === "DRN-006" && f.severity === "MEDIUM" ? { ...f, severity: "HIGH", sev: "HIGH", points: 35, pts: 35 } : f;
          findings.push(normalizeFinding({ ...escalated, title: `[CPI] ${escalated.title}`, detail: `[CPI via instruction #${grp.index}] ${escalated.detail}` }));
        }
      } else {
        if (ix?.parsed?.info && typeof ix.parsed.info === "object") {
          for (const v of Object.values(ix.parsed.info)) {
            if (typeof v === "string" && isValidSolanaAddress(v) && !Object.hasOwn(KNOWN_PROGRAMS, v)) cpiReferencedAccounts.add(v);
          }
        }
        const res = analyzeParsedInstruction(ix, decoded.feePayer, { isInnerCpi: true, signers: signerSet });
        for (const f of res.ixFindings) {
          const escalated = f.id === "DRN-006" && f.severity === "MEDIUM" ? { ...f, severity: "HIGH", sev: "HIGH", points: 35, pts: 35 } : f;
          findings.push(normalizeFinding({ ...escalated, title: `[CPI] ${escalated.title}`, detail: `[CPI via instruction #${grp.index}] ${escalated.detail}` }));
        }
      }
    }
  }

  // EV-10 + EV-12: Mandatory fail-closed watch-coverage & post-account verification!
  const watch = watchPlan?.watchList || [];
  const preAddrSet = new Set((Array.isArray(preRows) ? preRows : []).filter((r) => r && r.address).map((r) => r.address));
  const hasPostArr = Array.isArray(v.accounts);
  const postCount = hasPostArr ? v.accounts.length : 0;

  // W5-02 #15: Compute actualAddrList once so postRows mapping and watchCoverage/unwatchedCpiWritable always agree
  const actualAddrList = (simSource === "offline-fixture" && Array.isArray(preRows) && hasPostArr && preRows.length === v.accounts.length)
    ? preRows.map((r, idx) => r?.address || watch[idx])
    : watch;

  // Map postRows preserving null -> closed account distinction (within returned slice) vs truncated beyond postCount
  let delta = null;
  if (!v.err && hasPostArr && Array.isArray(preRows)) {
    const postRows = [];
    for (let i = 0; i < actualAddrList.length && i < v.accounts.length; i++) {
      const address = actualAddrList[i];
      const acc = v.accounts[i];
      if (acc) postRows.push({ address, lamports: acc.lamports, owner: acc.owner, data: acc.data });
      else postRows.push({ address, lamports: 0, owner: null, data: "", closed: true });
    }
    delta = evaluateSimulatedBalanceDelta({
      decodedOutflow,
      pre: accountRowsToState(preRows),
      post: accountRowsToState(postRows),
      signers: signerSet,
      innerInstructions: v.innerInstructions,
      loadedKeys,
      simSource,
      decoded
    });
    simulation.balanceDelta = delta;
    if (delta.evaluated && delta.mismatch) findings.push(balanceMismatchFinding(delta));
    const tpRentSim = safeParseBigInt(delta.thirdPartyProvenRentLamports, 0n);
    if (delta.evaluated && tpRentSim > 0n && !findings.some((f) => f.code === "UNVERIFIED_THIRD_PARTY_ATA_RENT" || f.code === "EXCESSIVE_THIRD_PARTY_ATA_RENT")) {
      const isCritTp = tpRentSim >= 2_000_000_000n;
      const isHighTp = tpRentSim >= 500_000_000n;
      findings.push(normalizeFinding({
        id: "DRN-006",
        code: isHighTp ? "EXCESSIVE_THIRD_PARTY_ATA_RENT" : "UNVERIFIED_THIRD_PARTY_ATA_RENT",
        severity: isCritTp ? "CRITICAL" : (isHighTp ? "HIGH" : "LOW"),
        points: isCritTp ? 60 : (isHighTp ? 35 : 10),
        title: `Simulated Third-Party ATA Rent Outflow (${lamportsToSolNumber(tpRentSim).toFixed(4)} SOL)`,
        detail: `Simulation confirmed ${lamportsToSolNumber(tpRentSim).toFixed(4)} SOL of ATA rent transferred to non-signer owners.`
      }));
    }
  } else if (!v.err) {
    simulation.balanceDelta = {
      evaluated: false,
      reason: preRows ? "rpc_did_not_return_post_simulation_accounts" : "pre_simulation_balances_unavailable",
      mismatch: false,
      tokenMismatches: [],
      signerMismatches: []
    };
  }

  if (!v.err) {
    const watchedSet = new Set(actualAddrList.slice(0, postCount));
    const missingPre = (watchPlan?.requiredWritable || []).filter((a) => !preAddrSet.has(a));
    const missingPost = (watchPlan?.requiredWritable || []).filter((a) => !watchedSet.has(a));
    const unwatchedCpiWritable = [...cpiReferencedAccounts].filter((a) => (watchPlan?.requiredWritable || []).includes(a) && !watchedSet.has(a));
    const truncatedCount = (watchPlan?.truncatedAccounts || []).length;
    const unresolvedAltWritableCount = Number(watchPlan?.unresolvedAltWritableCount || 0);
    const complete =
      Boolean(simulation.balanceDelta?.evaluated) &&
      truncatedCount === 0 &&
      unresolvedAltWritableCount === 0 &&
      unwatchedCpiWritable.length === 0 &&
      (simSource === "offline-fixture" ? missingPost.length === 0 : (missingPre.length === 0 && missingPost.length === 0));

    simulation.watchCoverage = {
      complete,
      requiredCount: (watchPlan?.requiredWritable || []).length,
      watchedCount: watchedSet.size,
      truncatedCount,
      unresolvedAltWritableCount,
      missingPreCount: missingPre.length,
      missingPostCount: missingPost.length,
      unwatchedCpiWritableCount: unwatchedCpiWritable.length
    };

    if (!simulation.balanceDelta?.evaluated) {
      findings.push(normalizeFinding({
        id: "DRN-008",
        code: "SIMULATION_POST_STATE_UNAVAILABLE",
        severity: "HIGH",
        points: 35,
        title: "Simulation Post-Account State Unavailable (Fail-Closed)",
        detail: `Simulation executed without verifiable pre/post account balances (${simulation.balanceDelta?.reason || "missing_accounts"}) — cannot certify zero hidden CPI drain.`
      }));
    } else if (truncatedCount > 0 || unresolvedAltWritableCount > 0 || unwatchedCpiWritable.length > 0) {
      findings.push(normalizeFinding({
        id: "DRN-008",
        code: "SIMULATION_COVERAGE_INCOMPLETE",
        severity: "CRITICAL",
        points: 60,
        title: "Simulation Watch-List Coverage Incomplete (Fail-Closed)",
        detail: `Simulation omitted writable/CPI accounts (truncated=${truncatedCount}, unresolvedAlt=${unresolvedAltWritableCount}, unwatchedCpi=${unwatchedCpiWritable.length}) — cannot rule out hidden drains.`
      }));
    } else if (missingPost.length > 0 || (missingPre.length > 0 && simSource !== "offline-fixture")) {
      findings.push(normalizeFinding({
        id: "DRN-008",
        code: "SIMULATION_COVERAGE_INCOMPLETE",
        severity: "HIGH",
        points: 35,
        title: "Simulation Pre/Post Account Coverage Incomplete (Fail-Closed)",
        detail: `Simulation missing required writable account state (missingPre=${missingPre.length}, missingPost=${missingPost.length} of ${(watchPlan?.requiredWritable || []).length}).`
      }));
    }
  }

  return simulation;
}

/**
 * Synchronous pure-core raw transaction analyzer shared verbatim by Browser (analyzeRawBase64Browser)
 * and Node (inspectRawTransactionBase64 offline/fixture path).
 */
export function analyzeRawTransactionBase64Sync(base64Tx, { simulationFixture = null, resolvedAltKeys = [], resolvedAltWritable = [], tokenAccountMeta = null } = {}) {
  const clean = String(base64Tx || "").trim();
  if (!clean) {
    return finalizeFirewallReport({
      source: "raw-base64",
      version: "invalid",
      byteLength: 0,
      feePayer: null,
      instructions: [],
      findings: [{ id: "DRN-006", severity: "CRITICAL", points: 100, title: "Empty Transaction Input", detail: "No Base64 transaction bytes provided." }],
      rejected: true
    });
  }

  const raw = decodeBase64Strict(clean);
  const decoded = decodeSolanaTransactionBytes(raw);

  const rawTxSha256 = sha256BytesHex(raw);
  const messageSha256 = sha256BytesHex(raw.subarray(decoded.messageOffset));

  if (decoded.unsupportedVersion) {
    return finalizeFirewallReport({
      source: "raw-base64",
      version: decoded.version,
      byteLength: decoded.byteLength,
      rawTxSha256,
      messageSha256,
      feePayer: null,
      instructions: [],
      decodedOutflow: null,
      findings: [{ id: "DRN-007", severity: "HIGH", points: 35, title: `Unsupported Transaction Version (${decoded.version})`, detail: "SolScope only allows legacy and v0 Solana messages; unknown future versions fail closed." }],
      rejected: false
    });
  }

  // Apply resolved ALT keys (if provided) before decoding instructions
  const altProgramIndices = decoded.instructions.filter((ix) => ix.programIdIndex >= decoded.accountKeys.length).map((ix) => ix.programIdIndex);
  let duplicateLoadedKeyDetected = false;
  if (Array.isArray(resolvedAltKeys) && resolvedAltKeys.length > 0) {
    const totalExpectedAlt = (decoded.addressTableLookups || []).reduce((s, l) => s + (l.writableIndexes?.length || 0) + (l.readonlyIndexes?.length || 0), 0);
    const boundedAlt = totalExpectedAlt > 0 ? resolvedAltKeys.slice(0, totalExpectedAlt) : resolvedAltKeys;
    const seenLoaded = new Set(decoded.accountKeys);
    for (const k of boundedAlt) {
      if (typeof k === "string" && isValidSolanaAddress(k)) {
        if (seenLoaded.has(k)) duplicateLoadedKeyDetected = true;
        seenLoaded.add(k);
      }
    }
    const allKeys = [...decoded.accountKeys, ...boundedAlt];
    for (const ix of decoded.instructions) {
      if (ix.programIdIndex >= decoded.accountKeys.length) {
        ix.programId = allKeys[ix.programIdIndex] || `ALT_INDEX_${ix.programIdIndex}`;
      }
      ix.accounts = ix.accountIndices.map((idx) => allKeys[idx] || `ALT_INDEX_${idx}`);
    }
  }

  const signers = new Set(decoded.accountKeys.slice(0, Math.max(1, decoded.header.numRequiredSignatures)));
  const decodedOutflow = extractDecodedOutflow(decoded, { tokenAccountMeta });

  const findings = [];
  if (altProgramIndices.length > 0) {
    findings.push(normalizeFinding({
      id: "DRN-007",
      code: "ALT_PROGRAM_ID_FORBIDDEN",
      severity: "CRITICAL",
      points: 60,
      title: "Agave Sanitize Violation: Instruction Invokes v0 ALT-Loaded Program ID",
      detail: `Instruction programIdIndex (${altProgramIndices.join(", ")}) references a v0 Address Lookup Table account (>= staticKeys=${decoded.accountKeys.length}), which Solana Agave forbids.`
    }));
  }
  if (duplicateLoadedKeyDetected) {
    findings.push(normalizeFinding({
      id: "DRN-007",
      code: "ACCOUNT_LOADED_TWICE",
      severity: "CRITICAL",
      points: 60,
      title: "Agave Sanitize Violation: Duplicate Account Key Across Static/ALT Keys",
      detail: "Resolved v0 Address Lookup Table contains a duplicate pubkey (AccountLoadedTwice) — fail-closed."
    }));
  }
  if (decoded.addressTableLookups && decoded.addressTableLookups.length > 0) {
    const totalExpectedAltKeys = decoded.addressTableLookups.reduce((s, l) => s + (l.writableIndexes?.length || 0) + (l.readonlyIndexes?.length || 0), 0);
    const validResolvedCount = (Array.isArray(resolvedAltKeys) ? resolvedAltKeys.slice(0, totalExpectedAltKeys) : []).filter((k) => typeof k === "string" && isValidSolanaAddress(k)).length;
    const hasResolved = totalExpectedAltKeys > 0 && validResolvedCount >= totalExpectedAltKeys && decodedOutflow.unresolvedAltRefs === 0;
    findings.push(normalizeFinding({
      id: "DRN-007",
      severity: hasResolved ? "LOW" : "MEDIUM",
      points: hasResolved ? 5 : 15,
      title: `Versioned v0 Transaction Uses ${decoded.addressTableLookups.length} Address Lookup Table(s)`,
      detail: hasResolved
        ? `Resolved ${validResolvedCount}/${totalExpectedAltKeys} ALT account(s) across ${decoded.addressTableLookups.length} lookup table(s).`
        : `Unresolved ALT table(s) (${validResolvedCount}/${totalExpectedAltKeys} resolved): ${decoded.addressTableLookups.map((l) => l.tableKey).join(", ")} — hidden accounts may be referenced.`
    }));
  }
  const analyzedIxs = [];
  if (decoded.instructions.length === 0) {
    findings.push(normalizeFinding({ id: "DRN-007", code: "EMPTY_TRANSACTION", severity: "MEDIUM", points: 20, title: "Empty Transaction (0 Instructions)", detail: "Transaction contains zero instructions — fail-closed." }));
  }
  for (const ix of decoded.instructions) {
    const res = analyzeCompiledInstruction(ix, decoded.feePayer, signers, { sameTxAtas: decodedOutflow.sameTxAtas, tokenAccountMeta });
    analyzedIxs.push(res);
    findings.push(...res.findings);
  }

  // W4-06/W4-07: Split SOL outflow escalation across co-signers, CreateAccount, TransferWithSeed, WithdrawNonceAccount, and total SOL!
  for (const [sAddr, sLamStr] of Object.entries(decodedOutflow.signerSolOutByAddress || {})) {
    if (sAddr === decoded.feePayer) continue;
    const sLam = safeParseBigInt(sLamStr, 0n);
    if (sLam >= 2_000_000_000n && !findings.some((f) => f.id === "DRN-006" && f.severity === "CRITICAL")) {
      findings.push(normalizeFinding({ id: "DRN-006", code: "AGGREGATE_COSIGNER_SOL", severity: "CRITICAL", points: 60, title: `Aggregate Co-Signer SOL Outflow (${lamportsToSolNumber(sLam).toFixed(2)} SOL)`, detail: `Split instructions drain ${lamportsToSolNumber(sLam).toFixed(4)} SOL from co-signer ${shortAddr(sAddr)}.` }));
    } else if (sLam >= LARGE_SOL_LAMPORTS && !findings.some((f) => f.id === "DRN-006" && (f.severity === "HIGH" || f.severity === "CRITICAL"))) {
      findings.push(normalizeFinding({ id: "DRN-006", code: "AGGREGATE_COSIGNER_SOL", severity: "HIGH", points: 35, title: `Aggregate Co-Signer SOL Outflow (${lamportsToSolNumber(sLam).toFixed(2)} SOL)`, detail: `Split instructions drain ${lamportsToSolNumber(sLam).toFixed(4)} SOL from co-signer ${shortAddr(sAddr)}.` }));
    }
  }
  let aggCreateAcctSol = 0n;
  let aggSeededSol = 0n;
  for (const st of decodedOutflow.solTransfers || []) {
    if (!st.countedAsOutflow) continue;
    const lam = safeParseBigInt(st.lamports, 0n);
    if (st.kind === "System::CreateAccount" || st.kind === "System::CreateAccountWithSeed") {
      aggCreateAcctSol += lam;
    } else if (st.kind === "System::TransferWithSeed" || st.kind === "System::WithdrawNonceAccount") {
      aggSeededSol += lam;
    }
  }
  if (aggCreateAcctSol >= 2_000_000_000n && !findings.some((f) => f.id === "DRN-006" && f.severity === "CRITICAL")) {
    findings.push(normalizeFinding({ id: "DRN-006", code: "AGGREGATE_CREATE_ACCOUNT_SOL", severity: "CRITICAL", points: 60, title: `Aggregate CreateAccount SOL Outflow (${lamportsToSolNumber(aggCreateAcctSol).toFixed(2)} SOL)`, detail: `Split System::CreateAccount/CreateAccountWithSeed instructions total ${lamportsToSolNumber(aggCreateAcctSol).toFixed(4)} SOL.` }));
  } else if (aggCreateAcctSol >= 500_000_000n && !findings.some((f) => f.id === "DRN-006" && (f.severity === "HIGH" || f.severity === "CRITICAL"))) {
    findings.push(normalizeFinding({ id: "DRN-006", code: "AGGREGATE_CREATE_ACCOUNT_SOL", severity: "HIGH", points: 35, title: `Aggregate CreateAccount SOL Outflow (${lamportsToSolNumber(aggCreateAcctSol).toFixed(2)} SOL)`, detail: `Split System::CreateAccount/CreateAccountWithSeed instructions total ${lamportsToSolNumber(aggCreateAcctSol).toFixed(4)} SOL.` }));
  }
  if (aggSeededSol >= LARGE_SOL_LAMPORTS && !findings.some((f) => f.id === "DRN-006" && f.severity === "CRITICAL")) {
    findings.push(normalizeFinding({ id: "DRN-006", code: "AGGREGATE_SEEDED_SOL", severity: "CRITICAL", points: 60, title: `Aggregate Seeded/Nonce SOL Outflow (${lamportsToSolNumber(aggSeededSol).toFixed(2)} SOL)`, detail: `Split TransferWithSeed/WithdrawNonceAccount instructions total ${lamportsToSolNumber(aggSeededSol).toFixed(4)} SOL.` }));
  } else if (aggSeededSol >= SEEDED_SOL_WARN_LAMPORTS && !findings.some((f) => f.id === "DRN-006" && (f.severity === "HIGH" || f.severity === "CRITICAL"))) {
    findings.push(normalizeFinding({ id: "DRN-006", code: "AGGREGATE_SEEDED_SOL", severity: "HIGH", points: 35, title: `Aggregate Seeded/Nonce SOL Outflow (${lamportsToSolNumber(aggSeededSol).toFixed(2)} SOL)`, detail: `Split TransferWithSeed/WithdrawNonceAccount instructions total ${lamportsToSolNumber(aggSeededSol).toFixed(4)} SOL.` }));
  }
  // TX-10: Cumulative split SOL outflow >= 1 SOL (catches split-sweep transfers like 3 x 0.45 = 1.35 SOL or 10 x 0.99 = 9.9 SOL).
  // Never dead-coded by per-transfer LOW/MEDIUM DRN-006 findings!
  const cumSolLam = BigInt(decodedOutflow.solOutLamports || "0");
  const splitSolXferCount = (decodedOutflow.solTransfers || []).filter((st) => st && st.countedAsOutflow && safeParseBigInt(st.lamports, 0n) > 0n).length;
  if (
    cumSolLam >= LARGE_SOL_LAMPORTS &&
    !findings.some((f) => f.id === "DRN-006" && (f.severity === "HIGH" || f.severity === "CRITICAL")) &&
    (splitSolXferCount >= 2 || !findings.some((f) => f.id === "DRN-006"))
  ) {
    const cumSol = Number(cumSolLam) / 1e9;
    const isCritSplit = cumSolLam >= VERY_LARGE_SOL_LAMPORTS;
    const isHighSplit = !isCritSplit && (cumSolLam >= 5_000_000_000n || (splitSolXferCount >= 2 && cumSolLam >= 2_000_000_000n));
    findings.push(normalizeFinding({
      id: "DRN-006",
      code: "CUMULATIVE_SOL_OUTFLOW",
      severity: isCritSplit ? "CRITICAL" : (isHighSplit ? "HIGH" : "MEDIUM"),
      points: isCritSplit ? 60 : (isHighSplit ? 50 : 20),
      title: `Cumulative Split SOL Outflow (${cumSol.toFixed(2)} SOL${splitSolXferCount >= 2 ? ` across ${splitSolXferCount} transfers` : ""})`,
      detail: `Cumulative decoded SOL outflow across instructions is ${cumSol.toFixed(4)} SOL (>= 1.00 SOL threshold). Verify all recipients before signing.`
    }));
  }

  // v2.3.1 V231-02: Cumulative third-party ATA rent escalation
  const estTpAtaRent = safeParseBigInt(decodedOutflow.estimatedThirdPartyAtaRentLamports, 0n);
  if (estTpAtaRent >= 500_000_000n || (decodedOutflow.accountCreations || []).filter((c) => c.payer && signers.has(c.payer) && c.walletOwner && c.walletOwner !== c.payer && !signers.has(c.walletOwner)).length >= 3) {
    const isCritTp = estTpAtaRent >= 2_000_000_000n;
    findings.push(normalizeFinding({
      id: "DRN-006",
      code: "EXCESSIVE_THIRD_PARTY_ATA_RENT",
      severity: isCritTp ? "CRITICAL" : "HIGH",
      points: isCritTp ? 60 : 35,
      title: `Batched Third-Party ATA Rent Outflow (~${lamportsToSolNumber(estTpAtaRent).toFixed(4)} SOL)`,
      detail: `Batched third-party ATA creations transfer ~${lamportsToSolNumber(estTpAtaRent).toFixed(4)} SOL in reclaimable rent to non-signer owners.`
    }));
  }

  // EV-28 + v2.3.1 V231-09: Aggregate priced token outflow (including withheld feeRaw on same-owner TransferCheckedWithFee!)
  let totalPricedTokenUsd = 0;
  let pricedTokenTransferCount = 0;
  for (const tt of decodedOutflow.tokenTransfers) {
    const rawBig = tt.isSelfTransfer
      ? (tt.kind === "Token2022::TransferCheckedWithFee" && tt.source && tt.destination && tt.source !== tt.destination ? safeParseBigInt(tt.feeRaw, 0n) : 0n)
      : BigInt(tt.amountRaw || "0");
    if (rawBig <= 0n) continue;
    const u = estimateKnownTokenUsd(tt.mint, rawBig, tt.decimals);
    if (u !== null) {
      totalPricedTokenUsd += u;
      pricedTokenTransferCount++;
    }
  }
  if (pricedTokenTransferCount >= 2 && totalPricedTokenUsd >= 1000 && !findings.some((f) => f.code === "LARGE_TOKEN_OUTFLOW_USD")) {
    findings.push(normalizeFinding({
      id: "DRN-006",
      code: "AGGREGATE_TOKEN_OUTFLOW_USD",
      severity: "CRITICAL",
      points: 60,
      title: `Aggregate Token Outflow (~$${formatUsdInt(totalPricedTokenUsd)} across ${pricedTokenTransferCount} transfers)`,
      detail: `Split token transfers sum to ~$${formatUsdInt(totalPricedTokenUsd)} (>= $1,000 critical threshold).`
    }));
  }

  // GUARD-2 + W4-08: Aggregate Jito / MEV tip AND ComputeBudget priority fee (individually & combined) + duplicate ComputeBudget anomaly!
  if (decodedOutflow.computeBudgetAnomaly && !findings.some((f) => f.code === "COMPUTE_BUDGET_MALFORMED" || f.code === "COMPUTE_BUDGET_DEPRECATED")) {
    findings.push(normalizeFinding({
      id: "DRN-011",
      code: "COMPUTE_BUDGET_DUPLICATE",
      severity: "HIGH",
      points: 35,
      title: "Duplicate or Malformed ComputeBudget Instructions",
      detail: "Transaction contains duplicate SetComputeUnitLimit/SetComputeUnitPrice or malformed ComputeBudget instructions — fail-closed."
    }));
  }
  const aggJitoTip = BigInt(decodedOutflow.jitoTipLamports || "0");
  const prioFeeLam = BigInt(decodedOutflow.priorityFeeLamports || "0");
  const combinedMevFee = aggJitoTip + prioFeeLam;
  if (aggJitoTip > JITO_TIP_WARN_LAMPORTS && !findings.some((f) => f.id === "DRN-011" && f.code !== "MEV_TIP_PROGRAM_INVOKE" && f.severity === "CRITICAL")) {
    const isBlock = aggJitoTip >= JITO_TIP_BLOCK_LAMPORTS;
    if (isBlock || !findings.some((f) => f.id === "DRN-011" && f.code !== "MEV_TIP_PROGRAM_INVOKE")) {
      findings.push(normalizeFinding({
        id: "DRN-011",
        code: "JITO_TIP_EXCESSIVE",
        severity: isBlock ? "CRITICAL" : "MEDIUM",
        points: isBlock ? 60 : 20,
        title: `Aggregate Jito / MEV Tip (${lamportsToSolNumber(aggJitoTip).toFixed(4)} SOL)`,
        detail: `Total SOL transferred to known Jito MEV tip accounts reaches ${lamportsToSolNumber(aggJitoTip).toFixed(4)} SOL.`
      }));
    }
  }
  if (combinedMevFee > PRIORITY_FEE_WARN_LAMPORTS && !findings.some((f) => f.id === "DRN-011" && f.severity === "CRITICAL")) {
    const isBlock = combinedMevFee >= PRIORITY_FEE_BLOCK_LAMPORTS;
    if (isBlock || (prioFeeLam > 0n && !findings.some((f) => f.code === "PRIORITY_FEE_EXCESSIVE"))) {
      findings.push(normalizeFinding({
        id: "DRN-011",
        code: "PRIORITY_FEE_EXCESSIVE",
        severity: isBlock ? "CRITICAL" : "MEDIUM",
        points: isBlock ? 60 : 20,
        title: `Excessive Priority / Combined MEV Fee (${lamportsToSolNumber(combinedMevFee).toFixed(4)} SOL)`,
        detail: `ComputeBudget priority fee (${lamportsToSolNumber(prioFeeLam).toFixed(4)} SOL) + Jito tip (${lamportsToSolNumber(aggJitoTip).toFixed(4)} SOL) = ${lamportsToSolNumber(combinedMevFee).toFixed(4)} SOL.`
      }));
    }
  }

  // Unresolved v0 ALT warning/block
  if (decoded.addressTableLookups.length > 0 && decodedOutflow.unresolvedAltRefs > 0) {
    findings.push(normalizeFinding({
      id: "DRN-007",
      severity: "HIGH",
      points: 35,
      title: `Unresolved v0 Address Lookup Table (${decoded.addressTableLookups.length} table(s), ${decodedOutflow.unresolvedAltRefs} ref(s))`,
      detail: "Transaction references accounts inside v0 Address Lookup Tables that were not resolved prior to signing."
    }));
  }

  let simulation = null;
  const watchPlan = buildSimulationWatchPlan(decoded, decodedOutflow, { resolvedAltWritable });
  if (simulationFixture) {
    const preRows = Array.isArray(simulationFixture.pre) ? simulationFixture.pre : null;
    const simVal = simulationFixture.value || simulationFixture;
    // For synthetic offline fixtures whose pre[] explicitly lists specific accounts, align watch list with fixture rows when complete
    const fixtureWatchPlan = preRows && !watchPlan.truncated && preRows.every((r) => r && r.address) && simVal?.accounts && preRows.length === simVal.accounts.length
      ? {
          ...watchPlan,
          watchList: preRows.map((r) => r.address),
          requiredWritable: watchPlan.requiredWritable.filter((a) => preRows.some((r) => r.address === a) || (decoded.writableSigned || []).includes(a) || a === decoded.feePayer)
        }
      : watchPlan;
    simulation = applyCompiledSimulationResultCore({
      decoded,
      decodedOutflow,
      signers,
      findings,
      watchPlan: fixtureWatchPlan,
      preRows,
      simValue: simVal,
      simSource: "offline-fixture",
      endpoint: simulationFixture.label || "offline-fixture",
      resolvedAltKeys
    });
  }

  const report = finalizeFirewallReport({
    source: "raw-base64",
    version: decoded.version,
    byteLength: decoded.byteLength,
    rawTxSha256,
    messageSha256,
    recentBlockhash: decoded.recentBlockhash,
    feePayer: decoded.feePayer,
    accountKeys: decoded.accountKeys,
    resolvedAltKeys,
    accountCount: decoded.accountKeys.length,
    altCount: decoded.addressTableLookups.length,
    instructions: analyzedIxs,
    findings,
    simulation,
    decodedOutflow
  });
  report._simCtx = {
    decoded,
    signers: [...signers],
    keys: decoded.accountKeys,
    numSigners: decoded.header.numRequiredSignatures,
    resolvedAltKeys,
    resolvedAltWritable
  };
  return report;
}

export function buildSyntheticTransactionBase64(kind = "drainer") {
  const victim = decodeBase58("7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU");
  const attacker = decodeBase58("9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin");
  const tokenAcct = decodeBase58("3emsAVdmGKERbHjmGfQ6oZ1e35dkf5iYcS6U4CPKFVaa");
  const tokenProg = decodeBase58("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
  const sysProg = decodeBase58("11111111111111111111111111111111");
  const memoProg = decodeBase58("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");
  const zeroSig = new Uint8Array(64);
  const blockhash = new Uint8Array(32).fill(7);

  const chunks = [];
  chunks.push(writeCompactU16(1), zeroSig);

  if (kind === "safe") {
    // v2.3.0 F-01: Truly zero-outflow signed Memo (no arbitrary external SOL transfer!)
    const keys = [victim, memoProg];
    const header = Uint8Array.from([1, 0, 1]);
    const memoBytes = utf8Encode("SolScope verified zero-outflow demo");
    const ix1 = Uint8Array.from([1, 1, 0, memoBytes.length, ...memoBytes]);
    chunks.push(header, writeCompactU16(keys.length), ...keys, blockhash, writeCompactU16(1), ix1);
    return encodeBase64(concatBytes(chunks.map((c) => (c instanceof Uint8Array ? c : new Uint8Array(c)))));
  }

  if (kind === "allowlisted-transfer" || kind === "safe-transfer-0.01") {
    // Legacy Memo + tiny 0.01 SOL transfer (requires explicit recipientAllowlist in Agent Policy Gate)
    const keys = [victim, attacker, sysProg, memoProg];
    const header = Uint8Array.from([1, 0, 2]);
    const ix1Data = new Uint8Array(12);
    ix1Data[0] = 2; // Transfer
    const dv = new DataView(ix1Data.buffer);
    dv.setBigUint64(4, 10_000_000n, true);
    const ix1 = Uint8Array.from([2, 2, 0, 1, ix1Data.length, ...ix1Data]);
    const memoBytes = utf8Encode("SolScope verified allowlisted transfer demo");
    const ix2 = Uint8Array.from([3, 1, 0, memoBytes.length, ...memoBytes]);
    chunks.push(header, writeCompactU16(keys.length), ...keys, blockhash, writeCompactU16(2), ix1, ix2);
    return encodeBase64(concatBytes(chunks.map((c) => (c instanceof Uint8Array ? c : new Uint8Array(c)))));
  }

  if (kind === "v0-approve") {
    // Versioned v0 transaction with Unlimited SPL Approve + ALT
    const keys = [victim, tokenAcct, attacker, tokenProg];
    const header = Uint8Array.from([0x80, 1, 0, 1]); // v0 prefix + header
    const ixData = new Uint8Array(9);
    ixData[0] = 4; // Approve
    new DataView(ixData.buffer).setBigUint64(1, 0xffff_ffff_ffff_ffffn, true); // u64::MAX
    const ix1 = Uint8Array.from([3, 3, 1, 2, 0, ixData.length, ...ixData]);
    const lut = Uint8Array.from([1, ...attacker, 1, 0, 1, 1]);
    chunks.push(header, writeCompactU16(keys.length), ...keys, blockhash, writeCompactU16(1), ix1, lut);
    return encodeBase64(concatBytes(chunks.map((c) => (c instanceof Uint8Array ? c : new Uint8Array(c)))));
  }

  if (kind === "hidden-cpi") {
    // v1.4.0 Judge Replay #12: looks innocent to a static decoder (0.01 SOL transfer + opaque call into an
    // allowlisted aggregator), but simulation shows a hidden CPI draining 4.24 SOL -> DRN-008.
    const jupProg = decodeBase58("JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4");
    const keys = [victim, attacker, sysProg, jupProg];
    const header = Uint8Array.from([1, 0, 2]);
    const ix1Data = new Uint8Array(12);
    ix1Data[0] = 2;
    new DataView(ix1Data.buffer).setBigUint64(4, 10_000_000n, true);
    const ix1 = Uint8Array.from([2, 2, 0, 1, ix1Data.length, ...ix1Data]);
    const routeData = Uint8Array.from([0xe5, 0x17, 0xcb, 0x97, 0x7a, 0xe3, 0xad, 0x2a, 0x01, 0x00]);
    const ix2 = Uint8Array.from([3, 2, 0, 1, routeData.length, ...routeData]);
    chunks.push(header, writeCompactU16(keys.length), ...keys, blockhash, writeCompactU16(2), ix1, ix2);
    return encodeBase64(concatBytes(chunks.map((c) => (c instanceof Uint8Array ? c : new Uint8Array(c)))));
  }

  if (kind === "sol-transfer-0.9" || kind === "daily-0.9") {
    // v1.4.0 Judge Replay #10: clean 0.9 SOL transfer (statically SAFE) used to prove the cumulative daily cap.
    const keys = [victim, attacker, sysProg];
    const header = Uint8Array.from([1, 0, 1]);
    const ixData = new Uint8Array(12);
    ixData[0] = 2;
    new DataView(ixData.buffer).setBigUint64(4, 900_000_000n, true);
    const ix1 = Uint8Array.from([2, 2, 0, 1, ixData.length, ...ixData]);
    chunks.push(header, writeCompactU16(keys.length), ...keys, blockhash, writeCompactU16(1), ix1);
    return encodeBase64(concatBytes(chunks.map((c) => (c instanceof Uint8Array ? c : new Uint8Array(c)))));
  }

  if (kind === "spl-transfer") {
    // v1.4.0 Judge Replay #9: SPL TransferChecked of 500.000000 units (6 decimals) signed by the fee payer.
    const tokenSrc = decodeBase58("5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1");
    const usdcMint = decodeBase58("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
    const keys = [victim, tokenSrc, usdcMint, attacker, tokenProg];
    const header = Uint8Array.from([1, 0, 1]);
    const ixData = new Uint8Array(10);
    ixData[0] = 12;
    new DataView(ixData.buffer).setBigUint64(1, 500_000_000n, true);
    ixData[9] = 6;
    const ix1 = Uint8Array.from([4, 4, 1, 2, 3, 0, ixData.length, ...ixData]);
    chunks.push(header, writeCompactU16(keys.length), ...keys, blockhash, writeCompactU16(1), ix1);
    return encodeBase64(concatBytes(chunks.map((c) => (c instanceof Uint8Array ? c : new Uint8Array(c)))));
  }

  // Default: "drainer" — Multi-instruction SPL SetAuthority(AccountOwner) + System::Assign wallet hijack!
  const keys = [victim, tokenAcct, attacker, tokenProg, sysProg];
  const header = Uint8Array.from([1, 0, 2]);
  // ix1: SPL Token SetAuthority(AccountOwner=2, Some(attacker))
  const ix1Data = new Uint8Array(35);
  ix1Data[0] = 6; // SetAuthority
  ix1Data[1] = 2; // AccountOwner
  ix1Data[2] = 1; // Some
  ix1Data.set(attacker, 3);
  const ix1 = Uint8Array.from([3, 2, 1, 0, ix1Data.length, ...ix1Data]);
  // ix2: System::Assign(victim -> attacker program)
  const ix2Data = new Uint8Array(36);
  ix2Data[0] = 1; // Assign
  ix2Data.set(attacker, 4);
  const ix2 = Uint8Array.from([4, 1, 0, ix2Data.length, ...ix2Data]);

  chunks.push(header, writeCompactU16(keys.length), ...keys, blockhash, writeCompactU16(2), ix1, ix2);
  return encodeBase64(concatBytes(chunks.map((c) => (c instanceof Uint8Array ? c : new Uint8Array(c)))));
}

/**
 * Unified entry point: inspect a live mainnet tx signature, a raw Base64 tx, OR a deterministic --mock fixture.
 */

