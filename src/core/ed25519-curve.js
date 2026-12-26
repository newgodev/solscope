// Pure zero-dependency RFC 8032 Ed25519 curve decompression and Solana PDA derivation.
// Uses pure-JS SHA-256 and Uint8Array so Node and Browser execute identical PDA/ATA math offline.

import { decodeBase58, encodeBase58 } from "./base58.js";
import { concatBytes, utf8Encode } from "./bytes.js";
import { sha256Bytes } from "./canonical.js";
import { ATOKEN_PROGRAM_ID, TOKEN_PROGRAM_ID } from "./program-ids.js";

const P = (1n << 255n) - 19n;
const D = 37095705934669439343138083508754565189542113879843219016388785533085940283555n;
const SQRT_M1 = 19681161376707505956807079304988542015446066515923890162744021073123829784752n;
const MASK_255 = (1n << 255n) - 1n;
const CURVE_CACHE = new Map();
const MAX_CURVE_CACHE = 4096;

const PDA_MARKER = utf8Encode("ProgramDerivedAddress");
const EXTRA_ACCOUNT_METAS_SEED = utf8Encode("extra-account-metas");

export const ASSOCIATED_TOKEN_PROGRAM_ID = ATOKEN_PROGRAM_ID;

export class OnCurveAddressError extends Error {
  constructor(message) {
    super(message);
    this.name = "OnCurveAddressError";
  }
}

function modP(x) {
  let r = (x & MASK_255) + (x >> 255n) * 19n;
  r = (r & MASK_255) + (r >> 255n) * 19n;
  return r >= P ? r - P : r;
}

function sqN(a, n) {
  let r = a;
  for (let i = 0; i < n; i++) r = modP(r * r);
  return r;
}

/** RFC 8032 §5.1.3 addition chain for z^(2^252 - 3) mod (2^255 - 19) — 251 squarings + 11 muls, zero BigInt division. */
function pow2523(z) {
  const t0 = modP(z * z);
  const t1a = modP(modP(t0 * t0) * modP(t0 * t0));
  const t2a = modP(t1a * z);
  const t0b = modP(t0 * t2a);
  const t1b = modP(modP(t0b * t0b) * t2a); // 2^5 - 1
  const t1c = modP(sqN(t1b, 5) * t1b);     // 2^10 - 1
  const t2b = modP(sqN(t1c, 10) * t1c);    // 2^20 - 1
  const t2c = modP(sqN(t2b, 20) * t2b);    // 2^40 - 1
  const t1d = modP(sqN(t2c, 10) * t1c);    // 2^50 - 1
  const t2d = modP(sqN(t1d, 50) * t1d);    // 2^100 - 1
  const t2e = modP(sqN(t2d, 100) * t2d);   // 2^200 - 1
  const t1e = modP(sqN(t2e, 50) * t1d);    // 2^250 - 1
  return modP(sqN(t1e, 2) * z);            // 2^252 - 3
}

function isUint8ArrayLike(v) {
  return v instanceof Uint8Array || (ArrayBuffer.isView(v) && Object.prototype.toString.call(v) === "[object Uint8Array]");
}

function toPubkeyBytes32(value, label) {
  if (isUint8ArrayLike(value)) {
    if (value.length !== 32) {
      throw new TypeError(`Invalid ${label}: expected 32 bytes, got ${value.length}`);
    }
    return value instanceof Uint8Array ? value : new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }
  if (typeof value === "string") {
    if (value.length < 32 || value.length > 44) {
      throw new TypeError(`Invalid ${label}: expected 32-byte Solana pubkey`);
    }
    const decoded = decodeBase58(value, { maxChars: 44 });
    if (!(decoded instanceof Uint8Array) || decoded.length !== 32 || encodeBase58(decoded) !== value) {
      throw new TypeError(`Invalid ${label}: expected 32-byte Solana pubkey`);
    }
    return decoded;
  }
  throw new TypeError(`Invalid ${label}: expected 32-byte Solana pubkey`);
}

function evalEd25519OnCurve(bytes, solanaDalekMode) {
  const sign = (bytes[31] >> 7) & 1;
  let y = 0n;
  for (let i = 31; i >= 0; i--) {
    const byte = i === 31 ? bytes[i] & 0x7f : bytes[i];
    y = (y << 8n) | BigInt(byte);
  }
  if (!solanaDalekMode && y >= P) return false;
  const yMod = solanaDalekMode ? modP(y) : y;

  const y2 = modP(yMod * yMod);
  const u = y2 >= 1n ? y2 - 1n : y2 - 1n + P;
  const v = modP(D * y2 + 1n);
  const v3 = modP(modP(v * v) * v);
  const v7 = modP(modP(v3 * v3) * v);

  let x = modP(modP(u * v3) * pow2523(modP(u * v7)));
  const vx2 = modP(modP(v * x) * x);
  let onCurve = true;
  if (vx2 === u) {
    // valid square root
  } else if (vx2 === (u === 0n ? 0n : P - u)) {
    x = modP(x * SQRT_M1);
  } else {
    onCurve = false;
  }
  if (onCurve && !solanaDalekMode && x === 0n && sign === 1) onCurve = false;
  return onCurve;
}

export function isOnEd25519Curve(pubkeyBytesOrBase58, { mode = "rfc8032" } = {}) {
  const solanaDalekMode = mode === "solana-dalek";
  const strKey = typeof pubkeyBytesOrBase58 === "string" ? (solanaDalekMode ? `d:${pubkeyBytesOrBase58}` : pubkeyBytesOrBase58) : null;
  if (strKey) {
    const hit = CURVE_CACHE.get(strKey);
    if (hit !== undefined) return hit;
  }
  let bytes;
  try {
    bytes = toPubkeyBytes32(pubkeyBytesOrBase58, "pubkey");
  } catch {
    return false;
  }
  const onCurve = evalEd25519OnCurve(bytes, solanaDalekMode);
  if (strKey) {
    if (CURVE_CACHE.size >= MAX_CURVE_CACHE) CURVE_CACHE.clear();
    CURVE_CACHE.set(strKey, onCurve);
  }
  return onCurve;
}

export function isOnEd25519CurveSolana(pubkeyBytesOrBase58) {
  return isOnEd25519Curve(pubkeyBytesOrBase58, { mode: "solana-dalek" });
}

function validateSeeds(seeds, maxCount) {
  if (!Array.isArray(seeds)) {
    throw new TypeError("PDA seeds must be an array of Uint8Array");
  }
  if (seeds.length > maxCount) {
    throw new TypeError(`PDA seeds length ${seeds.length} exceeds maximum of ${maxCount}`);
  }
  const normalized = [];
  for (let i = 0; i < seeds.length; i++) {
    const s = seeds[i];
    if (!isUint8ArrayLike(s)) {
      throw new TypeError(`PDA seed[${i}] must be a Uint8Array`);
    }
    if (s.length > 32) {
      throw new TypeError(`PDA seed[${i}] length ${s.length} exceeds maximum of 32 bytes`);
    }
    normalized.push(s instanceof Uint8Array ? s : new Uint8Array(s.buffer, s.byteOffset, s.byteLength));
  }
  return normalized;
}

export function createProgramAddressSync(seeds, programId) {
  const validSeeds = validateSeeds(seeds, 16);
  const programIdBytes = toPubkeyBytes32(programId, "programId");

  const digest = sha256Bytes(concatBytes([...validSeeds, programIdBytes, PDA_MARKER]));
  if (isOnEd25519CurveSolana(digest)) {
    throw new OnCurveAddressError("Invalid seeds, address must fall off the curve");
  }
  return encodeBase58(digest);
}

export function findProgramAddressSync(seeds, programId) {
  const validSeeds = validateSeeds(seeds, 15);
  const programIdBytes = toPubkeyBytes32(programId, "programId");

  for (let bump = 255; bump >= 1; bump--) {
    const bumpBuf = new Uint8Array([bump]);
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

const ATA_DERIVE_CACHE = new Map();
const MAX_ATA_DERIVE_CACHE = 4096;

export function deriveAssociatedTokenAddress(owner, mint, tokenProgramId = TOKEN_PROGRAM_ID) {
  const cacheKey = (typeof owner === "string" && typeof mint === "string" && typeof tokenProgramId === "string")
    ? `${owner}|${mint}|${tokenProgramId}`
    : null;
  if (cacheKey) {
    const hit = ATA_DERIVE_CACHE.get(cacheKey);
    if (hit) return { address: hit.address, bump: hit.bump };
  }
  const ownerBytes = toPubkeyBytes32(owner, "owner");
  const tokenProgramBytes = toPubkeyBytes32(tokenProgramId, "tokenProgramId");
  const mintBytes = toPubkeyBytes32(mint, "mint");
  const derived = findProgramAddressSync([ownerBytes, tokenProgramBytes, mintBytes], ASSOCIATED_TOKEN_PROGRAM_ID);
  if (cacheKey) {
    if (ATA_DERIVE_CACHE.size >= MAX_ATA_DERIVE_CACHE) ATA_DERIVE_CACHE.clear();
    ATA_DERIVE_CACHE.set(cacheKey, { address: derived.address, bump: derived.bump });
  }
  return derived;
}

export function deriveExtraAccountMetaListPda(mint, hookProgramId) {
  const mintBytes = toPubkeyBytes32(mint, "mint");
  const hookBytes = toPubkeyBytes32(hookProgramId, "hookProgramId");
  return findProgramAddressSync([EXTRA_ACCOUNT_METAS_SEED, mintBytes], hookBytes);
}
