// Zero-dependency Ed25519 curve decompression (RFC 8032 §5.1.3 / @solana/web3.js v1 parity)
// and canonical Solana Program Derived Address (PDA) derivation using node:crypto + BigInt.

import { createHash } from "node:crypto";
import { decodeBase58, encodeBase58 } from "./base58.js";
import { TOKEN_PROGRAM_ID } from "./presets.js";

export const ASSOCIATED_TOKEN_PROGRAM_ID = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";

const PDA_MARKER = Buffer.from("ProgramDerivedAddress");
const EXTRA_ACCOUNT_METAS_SEED = Buffer.from("extra-account-metas");

// Field prime p = 2^255 - 19 and Edwards25519 curve constants (RFC 8032 §5.1)
const P = (1n << 255n) - 19n;
const D = 37095705934669439343138083508754565189542113879843219016388785533085940283555n;
const SQRT_M1 = 19681161376707505956807079304988542015446066515923890162744021073123829784752n;
const EXP_P_MINUS_5_DIV_8 = (P - 5n) / 8n;

export class OnCurveAddressError extends Error {
  constructor(message = "Invalid seeds, address must fall off the curve") {
    super(message);
    this.name = "OnCurveAddressError";
  }
}

function modPow(base, exp, mod) {
  let result = 1n;
  let b = ((base % mod) + mod) % mod;
  let e = exp;
  while (e > 0n) {
    if ((e & 1n) === 1n) result = (result * b) % mod;
    b = (b * b) % mod;
    e >>= 1n;
  }
  return result;
}

/**
 * Normalize a 32-byte Uint8Array/Buffer or canonical Base58 Solana public key to a 32-byte Buffer.
 * Throws TypeError for any invalid or non-32-byte input.
 */
function toPubkeyBytes32(value, label = "pubkey") {
  if (value instanceof Uint8Array) {
    if (value.length !== 32) {
      throw new TypeError(`Invalid ${label}: expected 32-byte Solana pubkey`);
    }
    return Buffer.from(value);
  }
  if (typeof value === "string" && value.length > 0) {
    let decoded;
    try {
      decoded = decodeBase58(value);
    } catch {
      throw new TypeError(`Invalid ${label}: expected 32-byte Solana pubkey`);
    }
    if (!(decoded instanceof Uint8Array) || decoded.length !== 32 || encodeBase58(decoded) !== value) {
      throw new TypeError(`Invalid ${label}: expected 32-byte Solana pubkey`);
    }
    return Buffer.from(decoded);
  }
  throw new TypeError(`Invalid ${label}: expected 32-byte Solana pubkey`);
}

/**
 * Determine whether a 32-byte public key (Uint8Array/Buffer or Base58 string) lies on the Ed25519 curve.
 *
 * Implements canonical RFC 8032 §5.1.3 / `@solana/web3.js` v1 `PublicKey.isOnCurve` decompression.
 * Never throws on malformed input (returns `false`).
 *
 * Note: Matches `@solana/web3.js` v1 strictly. Differs from `curve25519-dalek`
 * `CompressedEdwardsY::decompress` only on two non-canonical encodings (`y >= p` and `x = 0, sign = 1`),
 * which occur with probability `~3e-76` on SHA-256 outputs.
 *
 * @param {Uint8Array | string} pubkeyBytesOrBase58
 * @returns {boolean}
 */
export function isOnEd25519Curve(pubkeyBytesOrBase58) {
  let bytes;
  try {
    bytes = toPubkeyBytes32(pubkeyBytesOrBase58, "pubkey");
  } catch {
    return false;
  }

  const sign = (bytes[31] >> 7) & 1;
  let y = 0n;
  for (let i = 31; i >= 0; i--) {
    const byte = i === 31 ? bytes[i] & 0x7f : bytes[i];
    y = (y << 8n) | BigInt(byte);
  }
  if (y >= P) return false;

  const y2 = (y * y) % P;
  const u = (y2 - 1n + P) % P;
  const v = (D * y2 + 1n) % P;
  const v3 = (((v * v) % P) * v) % P;
  const v7 = (((v3 * v3) % P) * v) % P;

  let x = (((u * v3) % P) * modPow((u * v7) % P, EXP_P_MINUS_5_DIV_8, P)) % P;
  const vx2 = (((v * x) % P) * x) % P;
  if (vx2 === u) {
    // valid square root
  } else if (vx2 === (P - u) % P) {
    x = (x * SQRT_M1) % P;
  } else {
    return false;
  }

  if (x === 0n && sign === 1) return false;
  return true;
}

function validateSeeds(seeds, maxCount) {
  if (!Array.isArray(seeds)) {
    throw new TypeError("PDA seeds must be an array of Uint8Array/Buffer");
  }
  if (seeds.length > maxCount) {
    throw new TypeError(`PDA seeds length ${seeds.length} exceeds maximum of ${maxCount}`);
  }
  const normalized = [];
  for (let i = 0; i < seeds.length; i++) {
    const s = seeds[i];
    if (!(s instanceof Uint8Array)) {
      throw new TypeError(`PDA seed[${i}] must be a Uint8Array or Buffer`);
    }
    if (s.length > 32) {
      throw new TypeError(`PDA seed[${i}] length ${s.length} exceeds maximum of 32 bytes`);
    }
    normalized.push(s);
  }
  return normalized;
}

/**
 * Derive a Solana Program Derived Address synchronously from explicit seeds (max 16 seeds, <=32B each).
 * Throws OnCurveAddressError if the resulting SHA-256 digest falls on the Ed25519 curve.
 *
 * @param {Uint8Array[]} seeds
 * @param {string | Uint8Array} programId
 * @returns {string}
 */
export function createProgramAddressSync(seeds, programId) {
  const validSeeds = validateSeeds(seeds, 16);
  const programIdBytes = toPubkeyBytes32(programId, "programId");

  const hash = createHash("sha256");
  for (const s of validSeeds) hash.update(s);
  hash.update(programIdBytes);
  hash.update(PDA_MARKER);
  const digest = hash.digest();

  if (isOnEd25519Curve(digest)) {
    throw new OnCurveAddressError("Invalid seeds, address must fall off the curve");
  }
  return encodeBase58(digest);
}

/**
 * Find the canonical Solana PDA and bump seed (iterating strictly bump = 255..1, never 0,
 * matching solana-sdk / @solana/web3.js / @solana/addresses).
 *
 * @param {Uint8Array[]} seeds
 * @param {string | Uint8Array} programId
 * @returns {{ address: string, bump: number }}
 */
export function findProgramAddressSync(seeds, programId) {
  const validSeeds = validateSeeds(seeds, 15);
  const programIdBytes = toPubkeyBytes32(programId, "programId");

  for (let bump = 255; bump >= 1; bump--) {
    const bumpBuf = Buffer.from([bump]);
    try {
      const address = createProgramAddressSync([...validSeeds, bumpBuf], programIdBytes);
      return { address, bump };
    } catch (err) {
      if (err instanceof OnCurveAddressError) continue;
      throw err;
    }
  }
  throw new Error("Unable to find a viable program address nonce");
}

/**
 * Derive the canonical Associated Token Account (ATA) PDA for (owner, mint, tokenProgramId).
 */
export function deriveAssociatedTokenAddress(owner, mint, tokenProgramId = TOKEN_PROGRAM_ID) {
  const ownerBytes = toPubkeyBytes32(owner, "owner");
  const tokenProgramBytes = toPubkeyBytes32(tokenProgramId, "tokenProgramId");
  const mintBytes = toPubkeyBytes32(mint, "mint");
  return findProgramAddressSync([ownerBytes, tokenProgramBytes, mintBytes], ASSOCIATED_TOKEN_PROGRAM_ID);
}

/**
 * Derive the canonical SPL Transfer Hook ExtraAccountMetaList PDA for (mint, hookProgramId).
 */
export function deriveExtraAccountMetaListPda(mint, hookProgramId) {
  const mintBytes = toPubkeyBytes32(mint, "mint");
  const hookBytes = toPubkeyBytes32(hookProgramId, "hookProgramId");
  return findProgramAddressSync([EXTRA_ACCOUNT_METAS_SEED, mintBytes], hookBytes);
}
