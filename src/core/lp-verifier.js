// Pure isomorphic LP safety & lock-state verifier (shared Node === Browser).
// Implements R-05, R-20 (live LP acquisition & pool decoders), R-23 (monotonic unlocked-share scoring),
// and R-35 (fail-closed cancelable/expired lock verification).

import { encodeBase58, isValidSolanaAddress } from "./base58.js";
import { toBigIntAmount } from "./bigint-math.js";
import { decodeBase64 } from "./bytes.js";
import { isOnEd25519CurveSolana } from "./ed25519-curve.js";
import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from "./program-ids.js";
import { MAJOR_QUOTE_MINTS } from "./risk-constants.js";

export const INCINERATOR_ADDRESS = "1nc1nerator11111111111111111111111111111111";

export const KNOWN_LP_LOCKER_META = Object.freeze({
  LockrWmn6K5twhz3y9w1dQERbmgSaRkfnTeTKbpofwE: Object.freeze({ label: "Raydium Burn & Earn", permanentPrincipal: true, requiresStateVerification: false }),
  strmRqUCoQUgGUan5YhzUZa6KqdzwX5L6FpUxfmKg5m: Object.freeze({ label: "Streamflow", permanentPrincipal: false, requiresStateVerification: true }),
  LocpQgucEQHbqNABEYvBvwoxCPsSbG91A1QaQhQQqjn: Object.freeze({ label: "Jupiter Lock", permanentPrincipal: false, requiresStateVerification: true }),
  "24Uqj9JCLxUeoC3hGfh5W3s9FM9uCHDS2SG3LYwBpyTi": Object.freeze({ label: "Meteora Dynamic Vault", permanentPrincipal: false, requiresStateVerification: true }),
  FEESngU3neckdwib9X3KWqdL7Mjmqk9XNp3uh5JbP4KP: Object.freeze({ label: "Meteora Stake2Earn", permanentPrincipal: true, requiresStateVerification: false })
});

export const KNOWN_LP_LOCKERS = Object.freeze(
  Object.fromEntries(Object.entries(KNOWN_LP_LOCKER_META).map(([k, v]) => [k, v.label]))
);

export const CLMM_POOL_PROGRAMS = new Set([
  "CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK", // Raydium CLMM
  "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc", // Orca Whirlpool
  "LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo", // Meteora DLMM
  "cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG", // Meteora DAMM v2
  "PhoeNiXZ8ByJGLkxNfZRnkUfjvmuYqLR89jjFHGqdXY", // Phoenix
  "srmqPvymJeFKQ4zGQed1GFppgkRHL9kaELCbyksJtPX", // OpenBook v1
  "opnb2LAfJYbRMAHHvqjCwQxanZn7ReEHp1k81EohpZb", // OpenBook v2
  "2wT8Yq49kHgDzXuPxZSaeLaH1qbmGXtEyPy64bL7aD3c"  // Lifinity v2
]);

export const FUNGIBLE_POOL_PROGRAMS = Object.freeze({
  "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8": "raydium-amm-v4",
  CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C: "raydium-cpmm",
  pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA: "pumpswap",
  Eo7WjKq67rjJQSZxS6z3YkapzY3eMj6Xy8X5EQVn5UaB: "meteora-amm-v1"
});

const CLMM_MARKET_TYPE_RE = /(clmm|whirlpool|concentrated|\bwp\b|dlmm|damm_v2|dammv2|lifinity|phoenix|openbook|orderbook)/i;
const SYSTEM_ID = "11111111111111111111111111111111";

// Canonical Anchor account discriminators (sha256("account:<Name>")[0..8])
const DISC_POOL_STATE = [247, 237, 227, 245, 215, 195, 222, 70]; // Raydium CPMM & CLMM PoolState
const DISC_POOL = [241, 154, 109, 4, 17, 177, 109, 188];         // PumpSwap, Meteora AMM v1, Meteora DAMM v2 Pool
const DISC_WHIRLPOOL = [63, 149, 209, 12, 225, 128, 99, 9];      // Orca Whirlpool
const DISC_LB_PAIR = [33, 11, 49, 98, 181, 101, 177, 13];        // Meteora DLMM LbPair

function hasDisc(u8, disc) {
  if (u8.length < disc.length) return false;
  for (let i = 0; i < disc.length; i++) if (u8[i] !== disc[i]) return false;
  return true;
}

function readU64LE(u8, offset) {
  let v = 0n;
  for (let i = 7; i >= 0; i--) v = (v << 8n) | BigInt(u8[offset + i]);
  return v;
}

function hasNonZeroSlice(u8, start, end) {
  for (let i = start; i < end && i < u8.length; i++) if (u8[i] !== 0) return true;
  return false;
}

const parseNonNegativeBigIntOrNull = (val) => {
  if (val === null || val === undefined) return null;
  if (typeof val === "bigint") return val >= 0n ? val : null;
  if (typeof val === "number") {
    if (!Number.isSafeInteger(val) || val < 0) return null;
    return BigInt(val);
  }
  if (typeof val === "string") {
    const s = val.trim();
    if (!/^\d+$/.test(s)) return null;
    return BigInt(s);
  }
  return null;
};

const toBigIntSafe = (val) => parseNonNegativeBigIntOrNull(val) ?? 0n;

const floorPct = (num, den) => {
  if (den <= 0n || num <= 0n) return 0;
  return Number((num * 10000n) / den) / 100;
};

const ceilPct = (num, den) => {
  if (den <= 0n || num <= 0n) return 0;
  return Number((num * 10000n + den - 1n) / den) / 100;
};

/**
 * Decode LP mint pubkey from raw on-chain Solana AMM pool account bytes (zero RPC dependencies).
 */
export function decodePoolLpMint(bytesOrB64, ownerProgram, expectedMint = null) {
  const u8 = (ArrayBuffer.isView(bytesOrB64) && bytesOrB64.BYTES_PER_ELEMENT === 1)
    ? new Uint8Array(bytesOrB64.buffer, bytesOrB64.byteOffset, bytesOrB64.byteLength)
    : (typeof bytesOrB64 === "string" ? decodeBase64(bytesOrB64) : new Uint8Array(0));

  if (CLMM_POOL_PROGRAMS.has(ownerProgram)) {
    if (ownerProgram === "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc") {
      if (u8.length < 653) return { kind: "unknown", lpMint: null, protocol: "orca-whirlpool", error: "truncated_pool_state" };
      if (!hasDisc(u8, DISC_WHIRLPOOL)) return { kind: "unknown", lpMint: null, protocol: "orca-whirlpool", error: "invalid_discriminator" };
      const mintA = encodeBase58(u8.subarray(101, 133));
      const vaultA = encodeBase58(u8.subarray(133, 165));
      const mintB = encodeBase58(u8.subarray(181, 213));
      const vaultB = encodeBase58(u8.subarray(213, 245));
      if (mintA === SYSTEM_ID || mintB === SYSTEM_ID || mintA === mintB || vaultA === SYSTEM_ID || vaultB === SYSTEM_ID || vaultA === vaultB) {
        return { kind: "unknown", lpMint: null, protocol: "orca-whirlpool", error: "invalid_pool_mints_or_vaults" };
      }
      if (expectedMint && mintA !== expectedMint && mintB !== expectedMint) {
        return { kind: "unknown", lpMint: null, protocol: "orca-whirlpool", error: "mint_mismatch" };
      }
      return { kind: "concentrated-lp", lpMint: null, mintA, mintB, protocol: "orca-whirlpool" };
    }
    if (ownerProgram === "CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK") {
      if (u8.length < 1544) return { kind: "unknown", lpMint: null, protocol: "raydium-clmm", error: "truncated_pool_state" };
      if (!hasDisc(u8, DISC_POOL_STATE)) return { kind: "unknown", lpMint: null, protocol: "raydium-clmm", error: "invalid_discriminator" };
      const mintA = encodeBase58(u8.subarray(73, 105));
      const mintB = encodeBase58(u8.subarray(105, 137));
      const vaultA = encodeBase58(u8.subarray(137, 169));
      const vaultB = encodeBase58(u8.subarray(169, 201));
      if (mintA === SYSTEM_ID || mintB === SYSTEM_ID || mintA === mintB || vaultA === SYSTEM_ID || vaultB === SYSTEM_ID || vaultA === vaultB) {
        return { kind: "unknown", lpMint: null, protocol: "raydium-clmm", error: "invalid_pool_mints_or_vaults" };
      }
      if (expectedMint && mintA !== expectedMint && mintB !== expectedMint) {
        return { kind: "unknown", lpMint: null, protocol: "raydium-clmm", error: "mint_mismatch" };
      }
      return { kind: "concentrated-lp", lpMint: null, mintA, mintB, protocol: "raydium-clmm" };
    }
    if (ownerProgram === "LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo") {
      if (u8.length < 904) return { kind: "unknown", lpMint: null, protocol: "meteora-dlmm", error: "truncated_pool_state" };
      if (!hasDisc(u8, DISC_LB_PAIR)) return { kind: "unknown", lpMint: null, protocol: "meteora-dlmm", error: "invalid_discriminator" };
      const mintA = encodeBase58(u8.subarray(88, 120));
      const mintB = encodeBase58(u8.subarray(120, 152));
      const vaultA = encodeBase58(u8.subarray(152, 184));
      const vaultB = encodeBase58(u8.subarray(184, 216));
      if (mintA === SYSTEM_ID || mintB === SYSTEM_ID || mintA === mintB || vaultA === SYSTEM_ID || vaultB === SYSTEM_ID || vaultA === vaultB) {
        return { kind: "unknown", lpMint: null, protocol: "meteora-dlmm", error: "invalid_pool_mints_or_vaults" };
      }
      if (expectedMint && mintA !== expectedMint && mintB !== expectedMint) {
        return { kind: "unknown", lpMint: null, protocol: "meteora-dlmm", error: "mint_mismatch" };
      }
      return { kind: "concentrated-lp", lpMint: null, mintA, mintB, protocol: "meteora-dlmm" };
    }
    if (ownerProgram === "cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG") {
      if (u8.length < 500) return { kind: "unknown", lpMint: null, protocol: "meteora-damm-v2", error: "truncated_pool_state" };
      if (!hasDisc(u8, DISC_POOL)) return { kind: "unknown", lpMint: null, protocol: "meteora-damm-v2", error: "invalid_discriminator" };
      return { kind: "concentrated-lp", lpMint: null, protocol: "meteora-damm-v2" };
    }
    if (u8.length < 256 || !hasNonZeroSlice(u8, 0, 8) || !hasNonZeroSlice(u8, 8, 128)) {
      return { kind: "unknown", lpMint: null, protocol: "clmm-nft", error: "invalid_clmm_pool_state" };
    }
    return { kind: "concentrated-lp", lpMint: null, protocol: "clmm-nft" };
  }

  const kind = Object.hasOwn(FUNGIBLE_POOL_PROGRAMS, ownerProgram) ? FUNGIBLE_POOL_PROGRAMS[ownerProgram] : null;
  if (!kind) return { kind: "unknown", lpMint: null, protocol: null };

  let mintAOff = -1, mintBOff = -1, lpOff = -1, vaultAOff = -1, vaultBOff = -1, minLen = 0, exactLen = 0, disc = null;
  if (kind === "raydium-amm-v4") {
    exactLen = 752; minLen = 752; vaultAOff = 336; vaultBOff = 368; mintAOff = 400; mintBOff = 432; lpOff = 464;
  } else if (kind === "raydium-cpmm") {
    minLen = 637; disc = DISC_POOL_STATE; vaultAOff = 72; vaultBOff = 104; lpOff = 136; mintAOff = 168; mintBOff = 200;
  } else if (kind === "pumpswap") {
    minLen = 211; disc = DISC_POOL; mintAOff = 43; mintBOff = 75; lpOff = 107; vaultAOff = 139; vaultBOff = 171;
  } else if (kind === "meteora-amm-v1") {
    minLen = 200; disc = DISC_POOL; lpOff = 8; mintAOff = 40; mintBOff = 72; vaultAOff = 104; vaultBOff = 136;
  }

  if (u8.length < minLen || (exactLen > 0 && u8.length !== exactLen)) {
    return { kind: "unknown", lpMint: null, protocol: kind, error: "truncated_pool_state" };
  }
  if (disc && !hasDisc(u8, disc)) {
    return { kind: "unknown", lpMint: null, protocol: kind, error: "invalid_discriminator" };
  }
  if (kind === "raydium-amm-v4") {
    const status = readU64LE(u8, 0);
    const nonce = readU64LE(u8, 8);
    const baseDec = readU64LE(u8, 32);
    const quoteDec = readU64LE(u8, 40);
    if (status < 1n || status > 7n || nonce > 255n || baseDec > 18n || quoteDec > 18n) {
      return { kind: "unknown", lpMint: null, protocol: kind, error: "invalid_pool_status" };
    }
  }
  const vaultA = encodeBase58(u8.subarray(vaultAOff, vaultAOff + 32));
  const vaultB = encodeBase58(u8.subarray(vaultBOff, vaultBOff + 32));
  const mintA = encodeBase58(u8.subarray(mintAOff, mintAOff + 32));
  const mintB = encodeBase58(u8.subarray(mintBOff, mintBOff + 32));
  const lpMint = encodeBase58(u8.subarray(lpOff, lpOff + 32));
  if (vaultA === SYSTEM_ID || vaultB === SYSTEM_ID || vaultA === vaultB) {
    return { kind: "unknown", lpMint: null, protocol: kind, error: "invalid_pool_vaults" };
  }
  if (mintA === SYSTEM_ID || mintB === SYSTEM_ID || mintA === mintB) {
    return { kind: "unknown", lpMint: null, protocol: kind, error: "invalid_pool_mints" };
  }
  if (expectedMint && mintA !== expectedMint && mintB !== expectedMint) {
    return { kind: "unknown", lpMint: null, protocol: kind, error: "mint_mismatch" };
  }
  if (!lpMint || lpMint === SYSTEM_ID || lpMint === mintA || lpMint === mintB) {
    return { kind: "unknown", lpMint: null, protocol: kind, error: "invalid_lp_mint" };
  }
  return { kind: "fungible-lp", lpMint, mintA, mintB, vaultA, vaultB, protocol: kind };
}

function normalizeTsSec(raw) {
  if (raw === null || raw === undefined || raw === "" || typeof raw === "boolean") return null;
  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || raw <= 0) return null;
    return raw > 1e12 ? Math.floor(raw / 1000) : Math.floor(raw);
  }
  const s = String(raw).trim();
  if (!s) return null;
  if (/^\d+(?:\.\d+)?$/.test(s)) {
    const n = Number(s);
    if (!Number.isFinite(n) || n <= 0) return null;
    return n > 1e12 ? Math.floor(n / 1000) : Math.floor(n);
  }
  if (/^\d{4}-\d{2}-\d{2}(?:[T\s]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/.test(s)) {
    const ms = Date.parse(s);
    if (Number.isFinite(ms) && ms > 0) return Math.floor(ms / 1000);
  }
  return null;
}

function isValidNonSystemAddress(addr) {
  return typeof addr === "string" && addr.length >= 32 && addr !== SYSTEM_ID && isValidSolanaAddress(addr);
}

function isCancelableOrRevocableObj(obj) {
  if (!obj || typeof obj !== "object") return false;
  if (
    obj.cancelable === true ||
    obj.cancellable === true ||
    obj.is_cancelable === true ||
    obj.isCancelable === true ||
    obj.revocable === true ||
    obj.can_cancel === true ||
    obj.pausable === true ||
    obj.cancelableBySender === true ||
    obj.cancelable_by_sender === true ||
    obj.cancelableByRecipient === true ||
    obj.cancelable_by_recipient === true ||
    obj.withdrawable === true ||
    obj.mutable === true
  ) {
    return true;
  }
  for (const authCandidate of [
    obj.cancelAuthority, obj.cancel_authority,
    obj.withdrawAuthority, obj.withdraw_authority,
    obj.lockAuthority, obj.lock_authority
  ]) {
    if (typeof authCandidate === "string") {
      const trimmed = authCandidate.trim();
      if (trimmed && trimmed !== INCINERATOR_ADDRESS && trimmed !== SYSTEM_ID) {
        return true;
      }
    }
  }
  return false;
}

function isOnCurveEoaOwner(owner, ownerOnCurveFlag) {
  if (!owner) return false;
  if (Object.hasOwn(KNOWN_LP_LOCKER_META, owner) || owner === INCINERATOR_ADDRESS) return false;
  if (ownerOnCurveFlag === true) return true;
  return isValidSolanaAddress(owner) && isOnEd25519CurveSolana(owner);
}

function validatePositionCustodyProof(proof, { nowSec = null, minLockSeconds = 0, requireVerifiedLockState = true } = {}) {
  if (!proof || typeof proof !== "object" || Array.isArray(proof)) {
    return { ok: false, sanitizedProof: null };
  }
  if (isCancelableOrRevocableObj(proof)) {
    return { ok: false, sanitizedProof: null };
  }
  const proofPid = String(proof.programId || proof.lockerProgram || "").trim();
  const suppliedAddrs = [proof.escrowAccount, proof.positionAccount, proof.vaultAccount, proof.positionMint]
    .filter((v) => v !== undefined && v !== null && String(v).trim().length > 0)
    .map((v) => String(v).trim());
  if (suppliedAddrs.length === 0 || suppliedAddrs.some((addr) => !isValidNonSystemAddress(addr))) {
    return { ok: false, sanitizedProof: null };
  }
  const proofEscrow = suppliedAddrs[0];
  if (proof.owner && isOnCurveEoaOwner(String(proof.owner).trim(), proof.ownerOnCurve)) {
    return { ok: false, sanitizedProof: null };
  }
  const now = normalizeTsSec(nowSec) ?? Math.floor(Date.now() / 1000);
  const rawUnlock = proof.unlockTs ?? proof.unlock_ts ?? proof.unlockTime ?? proof.unlock_time ?? proof.unlockDate ?? proof.unlock_date ?? proof.endTime ?? proof.end_time ?? proof.expiresAt ?? proof.expires_at ?? null;
  if (rawUnlock !== null && rawUnlock !== undefined && rawUnlock !== "") {
    const unlockSec = normalizeTsSec(rawUnlock);
    if (unlockSec === null || unlockSec <= now) {
      return { ok: false, sanitizedProof: null };
    }
    if (minLockSeconds > 0 && unlockSec < now + minLockSeconds) {
      return { ok: false, sanitizedProof: null };
    }
  }
  if (proofPid === INCINERATOR_ADDRESS) {
    return {
      ok: true,
      sanitizedProof: { programId: proofPid, escrowAccount: proofEscrow, nonCancelable: true }
    };
  }
  if (proofPid && Object.hasOwn(KNOWN_LP_LOCKER_META, proofPid)) {
    const lockerInfo = KNOWN_LP_LOCKER_META[proofPid];
    const senderFalse = proof.cancelableBySender === false || proof.cancelable_by_sender === false;
    const recipientFalse = proof.cancelableByRecipient === false || proof.cancelable_by_recipient === false;
    const normalizedProof = {
      ...proof,
      programId: proofPid,
      escrowAccount: proofEscrow,
      nonCancelable: proof.nonCancelable === true || (senderFalse && recipientFalse) || lockerInfo.permanentPrincipal === true
    };
    const pt = evaluateLockAccountTerms({
      ...proof,
      address: proofEscrow,
      ownerProgram: proofPid,
      lockProof: normalizedProof
    }, { nowSec: now, minLockSeconds, requireVerifiedLockState });
    if (pt.qualified) {
      return { ok: true, sanitizedProof: normalizedProof };
    }
  }
  return { ok: false, sanitizedProof: null };
}

/**
 * Evaluate whether a lock/escrow account has verified, non-cancelable, non-expired lock terms.
 */
export function evaluateLockAccountTerms(acc, { nowSec = null, minLockSeconds = 0, requireVerifiedLockState = true } = {}) {
  const now = normalizeTsSec(nowSec) ?? Math.floor(Date.now() / 1000);
  const reasons = [];
  if (!acc || typeof acc !== "object") return { qualified: false, reasons: ["invalid-account"] };

  const proofObj = (acc.lockProof && typeof acc.lockProof === "object" && !Array.isArray(acc.lockProof))
    ? acc.lockProof
    : ((acc.custodyProof && typeof acc.custodyProof === "object" && !Array.isArray(acc.custodyProof)) ? acc.custodyProof : null);

  if (isCancelableOrRevocableObj(acc) || isCancelableOrRevocableObj(proofObj)) {
    reasons.push("cancelable-lock");
  }

  const owner = String(acc.owner ?? "").trim();
  const ownerProg = String(acc.ownerProgram ?? acc.owner_program ?? "").trim();
  const ctrlProg = String(acc.pdaControllerProgram ?? proofObj?.programId ?? proofObj?.lockerProgram ?? "").trim();
  const ownerIsKnownLocker = Boolean(owner && Object.hasOwn(KNOWN_LP_LOCKER_META, owner));
  const ownerProgIsKnownLocker = Boolean(ownerProg && Object.hasOwn(KNOWN_LP_LOCKER_META, ownerProg));

  // Stage-1A BLOCKER 1A + Stage-2A S2A-2a: Reject non-empty invalid owners & on-curve EOA token owners fail-closed!
  if (owner && !ownerIsKnownLocker && owner !== INCINERATOR_ADDRESS && !isValidNonSystemAddress(owner)) {
    reasons.push("invalid-owner-not-locker");
  }
  if (isOnCurveEoaOwner(owner, acc.ownerOnCurve)) {
    reasons.push("eoa-owner-not-locker");
  }

  const lockerProgramId = ownerIsKnownLocker
    ? owner
    : (ownerProgIsKnownLocker
        ? ownerProg
        : (Object.hasOwn(KNOWN_LP_LOCKER_META, ctrlProg) ? ctrlProg : null));
  const lockerMeta = lockerProgramId ? KNOWN_LP_LOCKER_META[lockerProgramId] : null;

  if (!lockerMeta) {
    reasons.push("untrusted-locker-program");
  } else if (ownerProg && ownerProg !== TOKEN_PROGRAM_ID && ownerProg !== TOKEN_2022_PROGRAM_ID && ownerProg !== lockerProgramId) {
    reasons.push("untrusted-locker-program");
  }

  const rawUnlock = acc.unlockTs ?? acc.unlock_ts ?? acc.unlockTime ?? acc.unlock_time ?? acc.unlockDate ?? acc.unlock_date ?? acc.endTime ?? acc.end_time ?? acc.expiresAt ?? acc.expires_at ?? proofObj?.unlockTs ?? proofObj?.unlock_ts ?? proofObj?.unlockTime ?? proofObj?.unlock_time ?? proofObj?.unlockDate ?? proofObj?.unlock_date ?? proofObj?.endTime ?? proofObj?.end_time ?? proofObj?.expiresAt ?? proofObj?.expires_at ?? null;
  const unlockSec = normalizeTsSec(rawUnlock);
  if (rawUnlock !== null && rawUnlock !== undefined && rawUnlock !== "") {
    if (unlockSec === null || unlockSec <= now) {
      reasons.push("expired-lock");
    } else if (minLockSeconds > 0 && unlockSec < now + minLockSeconds) {
      reasons.push("expiring-soon");
    }
  } else if (lockerMeta && lockerMeta.permanentPrincipal === false && (requireVerifiedLockState || minLockSeconds > 0)) {
    reasons.push("unverified-lock-state");
  }

  // LP-07 + Stage-1A BLOCKER 1B: Strict structured custody/lock proof verification (rejects System Program & arbitrary vaultAccount bypasses!)
  const hasStructuredLockProof = (() => {
    if (!proofObj) return false;
    const pid = String(proofObj.programId || proofObj.lockerProgram || "").trim();
    const escrowCandidates = [proofObj.escrowAccount, proofObj.vaultAccount, proofObj.tokenAccount]
      .filter((v) => typeof v === "string" && v.trim().length > 0)
      .map((v) => v.trim());
    if (!pid || !Object.hasOwn(KNOWN_LP_LOCKER_META, pid)) return false;
    if (lockerProgramId && pid !== lockerProgramId) return false;
    if (escrowCandidates.length === 0) return false;
    if (escrowCandidates.some((addr) => !isValidNonSystemAddress(addr))) return false;
    const accAddrs = [acc.address, acc.tokenAccount, acc.owner]
      .filter((a) => typeof a === "string" && a.trim().length > 0)
      .map((a) => a.trim());
    if (accAddrs.length === 0 || !escrowCandidates.some((addr) => accAddrs.includes(addr))) return false;
    const senderFalse = proofObj.cancelableBySender === false || proofObj.cancelable_by_sender === false;
    const recipientFalse = proofObj.cancelableByRecipient === false || proofObj.cancelable_by_recipient === false;
    const nonCancelOk = proofObj.nonCancelable === true || (senderFalse && recipientFalse) || (lockerMeta?.permanentPrincipal === true && !isCancelableOrRevocableObj(proofObj));
    if (!nonCancelOk) return false;
    return true;
  })();
  if (
    lockerMeta &&
    ((requireVerifiedLockState && lockerMeta.requiresStateVerification) || (!ownerIsKnownLocker && !ownerProgIsKnownLocker)) &&
    !hasStructuredLockProof
  ) {
    reasons.push("unverified-lock-state");
  }

  const uniq = [...new Set(reasons)];
  return {
    qualified: uniq.length === 0,
    reasons: uniq,
    unlockSec,
    lockerLabel: lockerMeta ? lockerMeta.label : null
  };
}

/**
 * Strictly monotonic LP risk delta (0..18) in unlockedPct and unlocked concentration.
 * Eliminates the v1.6.0 status='partial' 0-pt cliff and 0.01% dust-burn cliff.
 */
export function computeLpRiskDelta({
  status = "unknown",
  unlockedPct = 0,
  top1LpPct = 0,
  top3LpPct = 0,
  top5LpPct = 0,
  poolLiquidityUsd = null
} = {}) {
  if (status === "unknown" || status === "clmm-nft-liquidity" || status === "concentrated-lp") return 0;
  const unl = Number(unlockedPct);
  if (!Number.isFinite(unl) || unl <= 20) return 0;
  const isSmallPool = typeof poolLiquidityUsd === "number" && Number.isFinite(poolLiquidityUsd) && poolLiquidityUsd < 250_000;
  let base = 0;
  if (unl > 70) base = isSmallPool ? 12 : 6;
  else if (unl > 50) base = isSmallPool ? 10 : 6;
  else base = isSmallPool ? 6 : 4;

  const t1 = Number(top1LpPct || 0);
  const t3 = Number(top3LpPct || 0);
  const t5 = Number(top5LpPct || 0);
  let concBonus = 0;
  if (t1 >= 50 || t3 >= 70 || t5 >= 80) concBonus = 6;
  else if (t1 >= 30 || t3 >= 50) concBonus = 3;

  return Math.min(18, base + concBonus);
}

/**
 * Normalize caller/report lpSafety defensively so spoofed status='burned' or stale riskDelta=0
 * cannot bypass monotonic unlocked-share math.
 */
const finitePct = (v, fb = 0) => {
  if (v === null || v === undefined || v === "" || typeof v === "boolean") return fb;
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : fb;
};

const parsePctOrNull = (v) => {
  if (v === null || v === undefined || v === "" || typeof v === "boolean") return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : null;
};

export function normalizeLpMetrics(lpSafety, poolLiquidityUsd = null, nowUnixSec = null) {
  if (!lpSafety || typeof lpSafety !== "object") return null;
  const parsedUnlocked = parsePctOrNull(lpSafety.unlockedPct);
  const parsedTop1 = parsePctOrNull(lpSafety.top1LpPct);
  const parsedTop3 = parsePctOrNull(lpSafety.top3LpPct);
  const parsedTop5 = parsePctOrNull(lpSafety.top5LpPct);
  const hasExplicitUnlocked = parsedUnlocked !== null && parsedUnlocked > 0;
  const hasExplicitTop = (parsedTop1 !== null && parsedTop1 > 0) || (parsedTop3 !== null && parsedTop3 > 0) || (parsedTop5 !== null && parsedTop5 > 0);
  const isClmmArchitecture = (
    lpSafety.status === "clmm-nft-unverified" ||
    lpSafety.status === "clmm-nft-verified" ||
    lpSafety.status === "clmm-nft-liquidity" ||
    lpSafety.status === "concentrated-lp" ||
    lpSafety.poolArchitecture === "clmm-nft-positions" ||
    lpSafety.poolArchitecture === "position-nft"
  );
  if (isClmmArchitecture && lpSafety.isFungibleLp !== true) {
    const hasDisqLockers = Array.isArray(lpSafety.disqualifiedLockers) && lpSafety.disqualifiedLockers.length > 0;
    const parsedBurnedC = parsePctOrNull(lpSafety.burnedPct);
    const parsedLockedC = parsePctOrNull(lpSafety.lockedPct);
    const parsedSecuredC = parsePctOrNull(lpSafety.securedPct);
    const contradictsZeroSecured = (parsedBurnedC === 0 && parsedLockedC === 0 && parsedSecuredC === 0 && lpSafety.positionCustodyVerified !== true);
    // Stage-2A S2A-1: Never allow untrusted lpSafety.evaluatedAtSec to backdate clock and bypass expired CLMM locks!
    const effNowSec = normalizeTsSec(nowUnixSec) ?? Math.floor(Date.now() / 1000);
    const validatedClmm = validatePositionCustodyProof(lpSafety.positionCustodyProof, {
      nowSec: effNowSec,
      requireVerifiedLockState: true
    });
    const hasValidClmmProof = validatedClmm.ok;
    const custodyVerified = !hasDisqLockers && !contradictsZeroSecured && hasValidClmmProof && (lpSafety.positionCustodyVerified === true || lpSafety.status === "clmm-nft-verified");
    if (custodyVerified && !hasExplicitUnlocked && !hasExplicitTop) {
      return {
        ...lpSafety,
        status: "clmm-nft-verified",
        positionCustodyVerified: true,
        unlockedPct: 0,
        top1LpPct: null,
        top3LpPct: null,
        top5LpPct: null,
        riskDelta: 0
      };
    }
    const clmmTop1 = parsedTop1 !== null ? parsedTop1 : null;
    const singleDominant = clmmTop1 !== null && clmmTop1 >= 50;
    return {
      ...lpSafety,
      status: "clmm-nft-unverified",
      positionCustodyVerified: false,
      unlockedPct: hasExplicitUnlocked ? parsedUnlocked : (singleDominant ? clmmTop1 : null),
      top1LpPct: clmmTop1,
      top3LpPct: parsedTop3,
      top5LpPct: parsedTop5,
      isAggregateOnly: clmmTop1 === null,
      top1LpKnown: clmmTop1 !== null,
      riskDelta: singleDominant ? 16 : Math.max(8, typeof lpSafety.riskDelta === "number" && Number.isFinite(lpSafety.riskDelta) ? lpSafety.riskDelta : 8)
    };
  }
  if (
    lpSafety.status === "unknown" &&
    lpSafety.isFungibleLp !== true &&
    !hasExplicitUnlocked &&
    !hasExplicitTop
  ) {
    return {
      ...lpSafety,
      status: "unknown",
      unlockedPct: null,
      top1LpPct: null,
      top3LpPct: null,
      top5LpPct: null,
      riskDelta: 0
    };
  }
  const parsedBurned = parsePctOrNull(lpSafety.burnedPct);
  const parsedLocked = parsePctOrNull(lpSafety.lockedPct);
  const parsedSecured = parsePctOrNull(lpSafety.securedPct);
  const hasBurned = parsedBurned !== null;
  const hasLocked = parsedLocked !== null;
  const hasExplicitSecured = parsedSecured !== null;
  const burnedPct = hasBurned ? parsedBurned : 0;
  const lockedPct = hasLocked ? parsedLocked : 0;
  let securedPct = hasExplicitSecured
    ? parsedSecured
    : Math.min(100, burnedPct + lockedPct);
  if (hasBurned && hasLocked) {
    securedPct = Math.min(securedPct, burnedPct + lockedPct);
  } else if (hasBurned && !hasLocked && hasExplicitSecured) {
    if (!(Array.isArray(lpSafety.lockersUsed) && lpSafety.lockersUsed.length > 0)) {
      securedPct = Math.min(securedPct, burnedPct);
    }
  } else if (!hasBurned && hasLocked && hasExplicitSecured) {
    securedPct = Math.min(securedPct, lockedPct);
  }

  const explicitUnlocked = parsedUnlocked ?? 0;
  const derivedUnlocked = Number(Math.max(0, 100 - securedPct).toFixed(2));
  const unlockedPct = Math.max(explicitUnlocked, derivedUnlocked, parsedTop1 ?? 0, parsedTop3 ?? 0, parsedTop5 ?? 0);
  const effSecuredPct = Math.min(securedPct, Number(Math.max(0, 100 - unlockedPct).toFixed(2)));
  const effBurnedPct = Math.min(burnedPct, effSecuredPct);

  const hasConcreteTop = parsedTop1 !== null || parsedTop3 !== null || parsedTop5 !== null;
  const isAggregateOnly = !hasConcreteTop || (Boolean(lpSafety.isAggregateOnly || lpSafety.top1LpKnown === false) && !hasExplicitTop);
  const rawTop1 = isAggregateOnly ? null : Math.min(unlockedPct, parsedTop1 ?? 0);
  const rawTop3 = isAggregateOnly ? null : Math.min(unlockedPct, Math.max(rawTop1 ?? 0, parsedTop3 ?? (rawTop1 ?? 0)));
  const rawTop5 = isAggregateOnly ? null : Math.min(unlockedPct, Math.max(rawTop3 ?? 0, parsedTop5 ?? (rawTop3 ?? 0)));

  const status = effBurnedPct >= 90 ? "burned"
    : effSecuredPct >= 80 ? "locked"
    : effSecuredPct >= 30 ? "partial"
    : "unlocked";

  const computedDelta = computeLpRiskDelta({
    status,
    unlockedPct,
    top1LpPct: rawTop1 ?? 0,
    top3LpPct: rawTop3 ?? 0,
    top5LpPct: rawTop5 ?? 0,
    poolLiquidityUsd
  });
  const callerDelta = typeof lpSafety.riskDelta === "number" && Number.isFinite(lpSafety.riskDelta) ? lpSafety.riskDelta : 0;
  const riskDelta = unlockedPct > 20 ? Math.max(computedDelta, Math.min(18, callerDelta)) : 0;

  const effLockedPct = Math.min(lockedPct, Number(Math.max(0, effSecuredPct - effBurnedPct).toFixed(2)));
  return {
    ...lpSafety,
    status,
    burnedPct: Number(effBurnedPct.toFixed(2)),
    lockedPct: Number(effLockedPct.toFixed(2)),
    securedPct: Number(effSecuredPct.toFixed(2)),
    unlockedPct: Number(unlockedPct.toFixed(2)),
    top1LpPct: rawTop1 === null ? null : Number(rawTop1.toFixed(2)),
    top3LpPct: rawTop3 === null ? null : Number(rawTop3.toFixed(2)),
    top5LpPct: rawTop5 === null ? null : Number(rawTop5.toFixed(2)),
    isAggregateOnly,
    top1LpKnown: !isAggregateOnly,
    riskDelta
  };
}

export const evaluateLpSafety = ({
  lpSupplyRaw = null,
  lpMaxSupplyRaw = null,
  largestLpAccounts = [],
  poolLiquidityUsd = null,
  poolArchitecture = null,
  nowUnixSec = null,
  nowSec = null,
  minLockSeconds = 0,
  requireVerifiedLockState = true,
  source = "lp-accounts",
  lpMint = null,
  verifiedPositionCustody = false,
  positionCustodyProof = null,
  top1PositionPct = null
} = {}) => {
  if (poolArchitecture === "clmm-nft-positions" || poolArchitecture === "position-nft") {
    const t1 = parsePctOrNull(top1PositionPct);
    // LP-06 + Stage-1A BLOCKER 2: Reject bare verifiedPositionCustody:true, System Program, or invalid/cancelable/expired custody proofs!
    const clmmProofRes = validatePositionCustodyProof(positionCustodyProof, {
      nowSec: normalizeTsSec(nowUnixSec ?? nowSec) ?? undefined,
      minLockSeconds,
      requireVerifiedLockState
    });
    const proofOk = clmmProofRes.ok;
    const sanitizedProof = clmmProofRes.sanitizedProof;
    const custVerified = verifiedPositionCustody === true && proofOk && !(t1 !== null && t1 >= 50);
    const singleDominant = !custVerified && t1 !== null && t1 >= 50;
    return {
      status: custVerified ? "clmm-nft-verified" : "clmm-nft-unverified",
      poolArchitecture: "clmm-nft-positions",
      positionCustodyVerified: custVerified,
      positionCustodyProof: custVerified ? sanitizedProof : null,
      isFungibleLp: false,
      burnedPct: 0,
      lockedPct: custVerified ? 100 : 0,
      securedPct: custVerified ? 100 : 0,
      unlockedPct: custVerified ? 0 : (singleDominant ? t1 : null),
      top1LpPct: t1,
      top3LpPct: null,
      top5LpPct: null,
      top1LpKnown: t1 !== null,
      isAggregateOnly: t1 === null,
      lockersUsed: [],
      disqualifiedLockers: [],
      riskDelta: custVerified ? 0 : (singleDominant ? 16 : 8),
      source,
      lpMint: null,
      summary: custVerified
        ? "Concentrated liquidity / position-NFT pool (position custody lock/burn verified)"
        : "Concentrated liquidity / position-NFT pool — position NFT ownership & lock status NOT verified (deployer may withdraw)"
    };
  }

  const effectiveNow = normalizeTsSec(nowUnixSec ?? nowSec) ?? Math.floor(Date.now() / 1000);
  const parsedCurrent = parseNonNegativeBigIntOrNull(lpSupplyRaw);
  const parsedMax = parseNonNegativeBigIntOrNull(lpMaxSupplyRaw);
  const currentSupply = parsedCurrent ?? 0n;
  const maxSupply = parsedMax ?? 0n;
  const list = Array.isArray(largestLpAccounts) ? largestLpAccounts : [];
  const hasPositiveNonIncinerator = list.some((acc) => {
    if (!acc || typeof acc !== "object") return false;
    const amt = parseNonNegativeBigIntOrNull(acc.amountRaw ?? acc.amount) ?? 0n;
    return amt > 0n && String(acc.owner ?? "") !== INCINERATOR_ADDRESS;
  });

  // Direct SPL Token::Burn supply reduction (all LP tokens burned on an active pool >= $1k TVL)
  if (
    parsedCurrent === 0n &&
    !hasPositiveNonIncinerator &&
    typeof poolLiquidityUsd === "number" &&
    poolLiquidityUsd >= 1000
  ) {
    return {
      status: "burned",
      poolArchitecture: "fungible-lp",
      isFungibleLp: true,
      burnedPct: 100,
      lockedPct: 0,
      securedPct: 100,
      unlockedPct: 0,
      top1LpPct: 0,
      top3LpPct: 0,
      top5LpPct: 0,
      top1LpKnown: true,
      isAggregateOnly: false,
      lockersUsed: [],
      disqualifiedLockers: [],
      riskDelta: 0,
      source,
      lpMint,
      summary: "100.0% of LP supply permanently burned via SPL Token::Burn"
    };
  }

  let incineratorBurned = 0n;
  let observedSupply = 0n;
  let locked = 0n;
  let cancelableLocked = 0n;
  let expiredLocked = 0n;
  let unverifiedLocked = 0n;
  const usedSet = new Set();
  const disqualifiedLockers = [];
  const unlockedByOwner = new Map();
  const seenAccounts = new Set();

  for (let idx = 0; idx < list.length; idx++) {
    const acc = list[idx];
    if (!acc || typeof acc !== "object") continue;
    const dedupKey = acc.address || acc.tokenAccount || null;
    if (dedupKey) {
      if (seenAccounts.has(dedupKey)) continue;
      seenAccounts.add(dedupKey);
    }
    const amt = toBigIntSafe(acc.amountRaw ?? acc.amount);
    if (amt <= 0n) continue;
    observedSupply += amt;

    const owner = String(acc.owner ?? "");
    const ownerProgram = String(acc.ownerProgram ?? acc.owner_program ?? "");
    const ctrlProgram = String(acc.pdaControllerProgram ?? acc.lockProof?.programId ?? acc.lockProof?.lockerProgram ?? "");
    const isIncinerator = owner === INCINERATOR_ADDRESS;
    const lockerLabel = Object.hasOwn(KNOWN_LP_LOCKERS, owner)
      ? KNOWN_LP_LOCKERS[owner]
      : (Object.hasOwn(KNOWN_LP_LOCKERS, ownerProgram)
          ? KNOWN_LP_LOCKERS[ownerProgram]
          : (Object.hasOwn(KNOWN_LP_LOCKERS, ctrlProgram) ? KNOWN_LP_LOCKERS[ctrlProgram] : null));
    const isSelfOwnedTokenEscrowPda = Boolean(
      !lockerLabel &&
      owner &&
      isValidSolanaAddress(owner) &&
      !isOnEd25519CurveSolana(owner) &&
      (ownerProgram === TOKEN_PROGRAM_ID || ownerProgram === TOKEN_2022_PROGRAM_ID)
    );

    if (isIncinerator) {
      incineratorBurned += amt;
      continue;
    }

    if (lockerLabel) {
      const terms = evaluateLockAccountTerms(acc, { nowSec: effectiveNow, minLockSeconds, requireVerifiedLockState });
      if (terms.qualified) {
        locked += amt;
        usedSet.add(lockerLabel);
        continue;
      }
      const onlyUnverifiedState = terms.reasons.length > 0 && terms.reasons.every((r) => r === "unverified-lock-state");
      if (terms.reasons.includes("cancelable-lock")) cancelableLocked += amt;
      else if (terms.reasons.includes("expired-lock") || terms.reasons.includes("expiring-soon")) expiredLocked += amt;
      else unverifiedLocked += amt;
      disqualifiedLockers.push({
        locker: lockerLabel,
        owner: owner || ownerProgram || ctrlProgram,
        reasons: terms.reasons
      });
      if (onlyUnverifiedState) {
        // LP-07: Unverified locker escrow stays unlocked/LIMIT fail-closed without falsely flagging as confirmed EOA deployer-withdrawable BLOCK
        continue;
      }
    } else if (isSelfOwnedTokenEscrowPda) {
      const hasExplicitCancel = Boolean(
        acc.cancelable === true || acc.cancellable === true || acc.is_cancelable === true ||
        acc.cancelableBySender === true || acc.cancelableByRecipient === true ||
        acc.revocable === true || acc.withdrawable === true || acc.cancelAuthority || acc.withdrawAuthority
      );
      if (!hasExplicitCancel) {
        unverifiedLocked += amt;
        disqualifiedLockers.push({
          locker: "Self-owned SPL Token Escrow PDA",
          owner,
          reasons: ["unverified-lock-state"]
        });
        continue;
      }
    }

    // Unlocked or disqualified LP: aggregate by controller/owner so multi-ATA splits cannot evade concentration checks
    let ctrlKey = "";
    for (const c of [acc.lockAuthority, acc.cancelAuthority, acc.withdrawAuthority]) {
      if (typeof c === "string") {
        const t = c.trim();
        if (t && t !== SYSTEM_ID && t !== INCINERATOR_ADDRESS) { ctrlKey = t; break; }
      }
    }
    const ownerKey = ctrlKey || (owner && owner.trim() ? owner.trim() : `__anon_${idx}`);
    unlockedByOwner.set(ownerKey, (unlockedByOwner.get(ownerKey) || 0n) + amt);
  }

  // EXT-06: Missing, malformed/negative, or unverified zero lpSupplyRaw must NEVER fabricate 100% burned from lpMaxSupplyRaw (valid active-pool SPL burns already returned above).
  if (parsedCurrent === null || parsedCurrent === 0n) {
    return {
      status: "unknown",
      poolArchitecture: "unknown",
      isFungibleLp: false,
      burnedPct: 0,
      lockedPct: 0,
      securedPct: 0,
      unlockedPct: 0,
      top1LpPct: null,
      top3LpPct: null,
      top5LpPct: null,
      top1LpKnown: false,
      isAggregateOnly: true,
      lockersUsed: [],
      disqualifiedLockers: [],
      riskDelta: 0,
      source,
      lpMint,
      summary: "LP safety could not be determined"
    };
  }

  // v2.3.1 EX09: When live circulating LP > 0, never count historical peak (maxSupply - currentSupply) withdrawals as burned!
  const effectiveCurrent = currentSupply > observedSupply ? currentSupply : observedSupply;
  const denomSupply = effectiveCurrent;
  let burned = incineratorBurned;
  if (burned > denomSupply) burned = denomSupply;
  const securedRaw = burned + locked > denomSupply ? denomSupply : (burned + locked);
  const burnedPct = floorPct(burned, denomSupply);
  const lockedPct = floorPct(locked, denomSupply);
  const securedPct = Math.min(100, floorPct(securedRaw, denomSupply));
  const unlockedPct = denomSupply > 0n && list.length > 0 ? Number(Math.max(0, 100 - securedPct).toFixed(2)) : 0;

  const sortedUnlocked = [...unlockedByOwner.values()].sort((a, b) => (b > a ? 1 : b < a ? -1 : 0));
  const top1Raw = sortedUnlocked[0] || 0n;
  const top3Raw = sortedUnlocked.slice(0, 3).reduce((s, v) => s + v, 0n);
  const top5Raw = sortedUnlocked.slice(0, 5).reduce((s, v) => s + v, 0n);

  const unverifiedEscrowOnly = unlockedByOwner.size === 0 && unverifiedLocked > 0n;
  const top1LpPctVal = Math.min(unlockedPct, ceilPct(top1Raw, denomSupply));
  const top3LpPctVal = Math.min(unlockedPct, ceilPct(top3Raw, denomSupply));
  const top5LpPctVal = Math.min(unlockedPct, ceilPct(top5Raw, denomSupply));
  const top1LpKnown = denomSupply > 0n && list.length > 0 && !unverifiedEscrowOnly;
  const top1LpPct = top1LpKnown ? Number(top1LpPctVal.toFixed(2)) : null;
  const top3LpPct = top1LpKnown ? Number(top3LpPctVal.toFixed(2)) : null;
  const top5LpPct = top1LpKnown ? Number(top5LpPctVal.toFixed(2)) : null;

  let status = "unknown";
  if (burnedPct >= 90) status = "burned";
  else if (securedPct >= 80) status = "locked";
  else if (securedPct >= 30) status = "partial";
  else if (denomSupply > 0n && list.length > 0) status = "unlocked";

  const riskDelta = computeLpRiskDelta({
    status,
    unlockedPct,
    top1LpPct: top1LpPct ?? 0,
    top3LpPct: top3LpPct ?? 0,
    top5LpPct: top5LpPct ?? 0,
    poolLiquidityUsd
  });

  const lockersUsed = Array.from(usedSet).sort();
  let summary = "";
  if (status === "burned") {
    summary = `${burnedPct.toFixed(1)}% of LP supply permanently burned`;
  } else if (status === "locked") {
    summary = `${securedPct.toFixed(1)}% LP secured`;
    if (lockersUsed.length > 0) summary += ` (${lockersUsed.join(", ")})`;
  } else if (status === "partial") {
    summary = `${securedPct.toFixed(1)}% LP burned/locked (${unlockedPct.toFixed(1)}% unlocked)`;
    if (lockersUsed.length > 0) summary += ` [${lockersUsed.join(", ")}]`;
  } else if (status === "unlocked") {
    summary = unverifiedEscrowOnly
      ? `LP escrow lock state unverified (${disqualifiedLockers.map((d) => d.locker).join(", ")}; fail-closed LIMIT)`
      : disqualifiedLockers.length > 0
        ? `LP tokens withdrawable (${disqualifiedLockers.map((d) => d.reasons.join("/")).join(", ")}; top1 ${(top1LpPct ?? 0).toFixed(1)}%)`
        : `LP tokens unlocked (${unlockedPct.toFixed(1)}% circulating; top1 ${(top1LpPct ?? 0).toFixed(1)}%)`;
  } else {
    summary = "LP safety could not be determined";
  }

  const unlockedSharesByOwner = {};
  for (const [k, v] of unlockedByOwner.entries()) {
    const safeKey = (k === "__proto__" || k === "constructor" || k === "prototype") ? `__owner_${k}` : k;
    unlockedSharesByOwner[safeKey] = Math.min(unlockedPct, ceilPct(v, denomSupply));
  }
  return {
    status,
    poolArchitecture: status === "unknown" ? "unknown" : "fungible-lp",
    isFungibleLp: status !== "unknown",
    burnedPct: Number(burnedPct.toFixed(2)),
    lockedPct: Number(lockedPct.toFixed(2)),
    securedPct: Number(securedPct.toFixed(2)),
    unlockedPct: Number(unlockedPct.toFixed(2)),
    cancelableLockedPct: Number(floorPct(cancelableLocked, denomSupply).toFixed(2)),
    expiredLockedPct: Number(floorPct(expiredLocked, denomSupply).toFixed(2)),
    unverifiedLockedPct: Number(floorPct(unverifiedLocked, denomSupply).toFixed(2)),
    top1LpPct,
    top3LpPct,
    top5LpPct,
    top1LpKnown,
    isAggregateOnly: !top1LpKnown,
    unlockedHolderCount: unlockedByOwner.size,
    unlockedSharesByOwner,
    lockersUsed,
    disqualifiedLockers,
    riskDelta,
    source,
    lpMint,
    evaluatedAtSec: effectiveNow,
    summary
  };
};

export function evaluateAggregateLpSafety({
  lpLockedPct = 0,
  lpBurnedPct = null,
  poolLiquidityUsd = null,
  source = "rugcheck-markets",
  lpMint = null
} = {}) {
  const locked = Number.isFinite(Number(lpLockedPct)) ? Math.max(0, Math.min(100, Number(lpLockedPct))) : 0;
  const burned = lpBurnedPct !== null && Number.isFinite(Number(lpBurnedPct)) ? Math.max(0, Math.min(100, Number(lpBurnedPct))) : 0;
  const securedPct = Math.min(100, Math.max(locked, burned));
  const unlockedPct = Number(Math.max(0, 100 - securedPct).toFixed(2));
  const status = burned >= 90 ? "burned" : securedPct >= 80 ? "locked" : securedPct >= 30 ? "partial" : "unlocked";
  const riskDelta = computeLpRiskDelta({ status, unlockedPct, poolLiquidityUsd });
  return {
    status,
    poolArchitecture: "fungible-lp",
    isFungibleLp: true,
    burnedPct: Number(burned.toFixed(2)),
    lockedPct: Number(Math.max(0, securedPct - burned).toFixed(2)),
    securedPct: Number(securedPct.toFixed(2)),
    unlockedPct,
    top1LpPct: null,
    top3LpPct: null,
    top5LpPct: null,
    top1LpKnown: false,
    isAggregateOnly: true,
    lockersUsed: [],
    disqualifiedLockers: [],
    riskDelta,
    source,
    lpMint,
    summary: status === "burned"
      ? `${burned.toFixed(1)}% LP burned (indexed)`
      : status === "locked"
        ? `${securedPct.toFixed(1)}% LP locked/secured (indexed)`
        : status === "partial"
          ? `${securedPct.toFixed(1)}% LP secured, ${unlockedPct.toFixed(1)}% unlocked (indexed)`
          : `${unlockedPct.toFixed(1)}% LP unlocked (indexed; per-holder split unverified)`
  };
}

/**
 * Shared Node === Browser Tier-1 LP safety resolver from RugCheck markets + DexScreener + Raydium pools.
 * Distinguishes CLMM/DLMM/orderbook position-NFT pools from fungible-LP AMM pools and never fabricates top1LpPct.
 */
export function evaluateLpSafetyFromMarkets({
  markets = [],
  dexPools = [],
  raydiumPools = [],
  lockers = null,
  poolLiquidityUsd = null,
  nowUnixSec = null
} = {}) {
  const effectiveNow = nowUnixSec ?? Math.floor(Date.now() / 1000);
  const dexByPair = new Map();
  for (const p of (Array.isArray(dexPools) ? dexPools : [])) {
    if (p?.pairAddress) dexByPair.set(p.pairAddress, p);
  }
  const rayByPair = new Map();
  for (const p of (Array.isArray(raydiumPools) ? raydiumPools : [])) {
    if (p?.id) rayByPair.set(p.id, p);
  }

  const rawMarkets = (Array.isArray(markets) ? markets : []).filter((m) => m && typeof m === "object");
  if (rawMarkets.length === 0) {
    // Check if DexScreener top pools themselves indicate CLMM/DLMM/Whirlpool or Raydium burnPercent
    const rawDList = (Array.isArray(dexPools) ? dexPools : [])
      .filter((p) => p && Number(p.liquidityUsd || 0) > 0)
      .sort((a, b) => Number(b.liquidityUsd || 0) - Number(a.liquidityUsd || 0));
    const isDexMajor = (p) => Boolean(
      p?.isMajorQuote === true ||
      [p?.quoteToken?.address, p?.quoteAddress, p?.quoteMint, p?.baseToken?.address, p?.baseAddress, p?.baseMint]
        .some((a) => typeof a === "string" && MAJOR_QUOTE_MINTS.has(a))
    );
    const majorDList = rawDList.filter(isDexMajor);
    const dList = majorDList.length > 0 ? majorDList : rawDList;
    if (dList.length > 0) {
      const isDexClmm = (p) => {
        const labels = Array.isArray(p.labels) ? p.labels.join(" ") : "";
        return CLMM_MARKET_TYPE_RE.test(`${p.dexId || ""} ${p.poolType || ""} ${labels}`);
      };
      const totalDexLiq = dList.reduce((s, p) => s + Number(p.liquidityUsd || 0), 0);
      const clmmLiq = dList.filter(isDexClmm).reduce((s, p) => s + Number(p.liquidityUsd || 0), 0);
      if (totalDexLiq > 0 && (clmmLiq / totalDexLiq) >= 0.7) {
        return {
          lpSafety: evaluateLpSafety({ poolArchitecture: "clmm-nft-positions", source: "dexscreener-pool-model" }),
          needsRpcVerification: false,
          candidatePoolAddress: null,
          candidateLpMint: null
        };
      }
      // W7: Aggregate liquidity-weighted burnPercent across ALL non-CLMM fungible pools
      const fungibleDex = dList.filter((p) => !isDexClmm(p));
      const topDex = fungibleDex[0] || dList[0];
      const rayMatch = topDex?.pairAddress ? rayByPair.get(topDex.pairAddress) : null;
      const anyRayBurn = fungibleDex.some((p) => {
        const rm = p?.pairAddress ? rayByPair.get(p.pairAddress) : null;
        return rm && typeof rm.burnPercent === "number" && Number.isFinite(rm.burnPercent);
      });
      if (anyRayBurn) {
        let wBurn = 0;
        let wTot = clmmLiq > 0 ? clmmLiq : 0;
        let probeDex = topDex;
        let probeRay = rayMatch;
        let probeUnburnedPicked = false;
        for (const p of fungibleDex) {
          const w = Number(p.liquidityUsd || 0) || 1;
          const rm = p?.pairAddress ? rayByPair.get(p.pairAddress) : null;
          const b = (rm && typeof rm.burnPercent === "number" && Number.isFinite(rm.burnPercent)) ? Math.max(0, Math.min(100, rm.burnPercent)) : 0;
          if (b < 80 && !probeUnburnedPicked) {
            probeDex = p;
            probeRay = rm;
            probeUnburnedPicked = true;
          }
          wBurn += b * w;
          wTot += w;
        }
        const clmmSharePctDex = wTot > 0 && clmmLiq > 0 ? (clmmLiq / wTot) * 100 : 0;
        const weightedBurn = wTot > 0 ? Math.min(100 - clmmSharePctDex, wBurn / wTot) : 0;
        const resolvedProbeLpMint = probeRay?.lpMint || (probeDex === topDex ? rayMatch?.lpMint : null) || null;
        const agg = evaluateAggregateLpSafety({
          lpLockedPct: weightedBurn,
          lpBurnedPct: weightedBurn,
          poolLiquidityUsd: poolLiquidityUsd ?? wTot ?? topDex.liquidityUsd ?? null,
          source: "raydium-v3",
          lpMint: resolvedProbeLpMint
        });
        if (clmmSharePctDex > 20) {
          agg.unlockedPct = Number(Math.max(agg.unlockedPct, clmmSharePctDex).toFixed(2));
          agg.securedPct = Number(Math.min(agg.securedPct, Math.max(0, 100 - agg.unlockedPct)).toFixed(2));
          if (agg.status === "burned" || agg.status === "locked") agg.status = agg.securedPct >= 30 ? "partial" : "unlocked";
          agg.riskDelta = Math.max(agg.riskDelta || 0, 8);
          agg.unverifiedClmmSharePct = Number(clmmSharePctDex.toFixed(2));
        }
        agg.multiPoolCount = fungibleDex.length + (clmmLiq > 0 ? dList.filter(isDexClmm).length : 0);
        return {
          lpSafety: agg,
          needsRpcVerification: Boolean((resolvedProbeLpMint || probeDex?.pairAddress) && agg.securedPct < 80),
          candidatePoolAddress: probeDex?.pairAddress || null,
          candidateLpMint: resolvedProbeLpMint
        };
      }
      return {
        lpSafety: {
          status: "unknown",
          poolArchitecture: "unknown",
          isFungibleLp: false,
          burnedPct: 0,
          lockedPct: 0,
          securedPct: 0,
          unlockedPct: 0,
          top1LpPct: null,
          top3LpPct: null,
          top5LpPct: null,
          top1LpKnown: false,
          isAggregateOnly: true,
          lockersUsed: [],
          disqualifiedLockers: [],
          riskDelta: 0,
          source: "unavailable",
          lpMint: null,
          summary: "LP safety not indexed; eligible for on-chain RPC pool probe"
        },
        needsRpcVerification: Boolean(topDex?.pairAddress),
        candidatePoolAddress: topDex?.pairAddress || null,
        candidateLpMint: rayMatch?.lpMint || null
      };
    }
    return {
      lpSafety: {
        status: "unknown",
        poolArchitecture: "unknown",
        isFungibleLp: false,
        burnedPct: 0,
        lockedPct: 0,
        securedPct: 0,
        unlockedPct: 0,
        top1LpPct: null,
        top3LpPct: null,
        top5LpPct: null,
        top1LpKnown: false,
        isAggregateOnly: true,
        lockersUsed: [],
        disqualifiedLockers: [],
        riskDelta: 0,
        source: "unavailable",
        lpMint: null,
        summary: "LP safety could not be determined"
      },
      needsRpcVerification: false,
      candidatePoolAddress: null,
      candidateLpMint: null
    };
  }

  const parseNonNegNumOrNull = (v) => {
    if (v === null || v === undefined || v === "" || typeof v === "boolean") return null;
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? n : null;
  };
  const expandNonNegDecimal = (val) => {
    if (val === null || val === undefined || typeof val === "boolean") return null;
    if (typeof val === "bigint") return val >= 0n ? { int: val.toString(), frac: "" } : null;
    let s = typeof val === "number"
      ? (Number.isFinite(val) && val >= 0 ? val.toString() : null)
      : (typeof val === "string" ? val.trim() : null);
    if (!s) return null;
    if (/^\d+$/.test(s)) return { int: s.replace(/^0+(?=\d)/, ""), frac: "" };
    const m = /^(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(s);
    if (!m) return null;
    let digits = (m[1] || "0") + (m[2] || "");
    const fracLen = (m[2] || "").length;
    const exp = m[3] ? Number.parseInt(m[3], 10) : 0;
    if (!Number.isFinite(exp) || Math.abs(exp) > 60) return null;
    const shift = exp - fracLen;
    if (shift >= 0) {
      return { int: (digits + "0".repeat(shift)).replace(/^0+(?=\d)/, ""), frac: "" };
    }
    const split = digits.length + shift;
    const trimTrailingZeros = (str) => {
      let end = str.length;
      while (end > 0 && str.charCodeAt(end - 1) === 48) end--;
      return str.slice(0, end);
    };
    if (split <= 0) {
      const frac = trimTrailingZeros("0".repeat(-split) + digits);
      return { int: "0", frac };
    }
    const intPart = digits.slice(0, split).replace(/^0+(?=\d)/, "") || "0";
    const fracPart = trimTrailingZeros(digits.slice(split));
    return { int: intPart, frac: fracPart };
  };
  const scaleDecToRawStr = (dec, scaleDecimals) => {
    if (!dec) return "0";
    const padded = (dec.frac + "0".repeat(scaleDecimals)).slice(0, scaleDecimals);
    const raw = (dec.int + padded).replace(/^0+(?=\d)/, "");
    return raw || "0";
  };

  const enriched = rawMarkets.map((m) => {
    const dex = m.pubkey ? dexByPair.get(m.pubkey) : null;
    const ray = m.pubkey ? rayByPair.get(m.pubkey) : null;
    const lp = m.lp && typeof m.lp === "object" ? m.lp : {};
    const dexLiqVal = parseNonNegNumOrNull(dex?.liquidityUsd);
    const mLiqVal = parseNonNegNumOrNull(m.liquidityUsd);
    const sideLiqVal = Math.max(0, Number(lp.baseUSD || 0)) + Math.max(0, Number(lp.quoteUSD || 0));
    const rawLiq = (dexLiqVal !== null && dexLiqVal > 0)
      ? dexLiqVal
      : ((mLiqVal !== null && mLiqVal > 0) ? mLiqVal : (sideLiqVal > 0 ? sideLiqVal : (dexLiqVal ?? mLiqVal ?? 0)));
    const mType = String(m.marketType || dex?.dexId || "");
    const dexLabels = Array.isArray(dex?.labels) ? dex.labels.join(" ") : "";
    const lpMint = m.mintLP && m.mintLP !== SYSTEM_ID ? m.mintLP : (ray?.lpMint || null);
    const rawCurrentSupply = parseNonNegNumOrNull(lp.lpCurrentSupply ?? lp.lpTotalSupply);
    const rawMaxSupply = parseNonNegNumOrNull(lp.lpMaxSupply);
    const hasCurrentSupply = rawCurrentSupply !== null;
    const hasMaxSupply = rawMaxSupply !== null;
    const lpCurrentSupply = hasCurrentSupply ? rawCurrentSupply : 0;
    const lpMaxSupply = hasMaxSupply ? rawMaxSupply : 0;
    const isClmm = Boolean(
      CLMM_MARKET_TYPE_RE.test(`${mType} ${dex?.poolType || ""} ${dexLabels} ${ray?.poolType || ""}`) ||
      (m.programId && CLMM_POOL_PROGRAMS.has(m.programId))
    );
    const baseSideMint = m.mintA || m.baseMint || m.baseAddress || ray?.mintA?.address || ray?.mintA || null;
    const quoteSideMint = m.mintB || m.quoteMint || m.quoteAddress || ray?.mintB?.address || ray?.mintB || null;
    const baseIsMajor = Boolean(baseSideMint && MAJOR_QUOTE_MINTS.has(baseSideMint));
    const quoteIsMajor = Boolean(quoteSideMint && MAJOR_QUOTE_MINTS.has(quoteSideMint));
    const hasSideUsd =
      lp.baseUSD !== undefined && lp.baseUSD !== null &&
      lp.quoteUSD !== undefined && lp.quoteUSD !== null &&
      Number.isFinite(Number(lp.baseUSD)) && Number.isFinite(Number(lp.quoteUSD));
    let clmmRealSideUsd = null;
    if (isClmm && hasSideUsd) {
      const bUsd = Math.max(0, Number(lp.baseUSD));
      const qUsd = Math.max(0, Number(lp.quoteUSD));
      if (baseIsMajor && !quoteIsMajor) {
        clmmRealSideUsd = bUsd;
      } else if (quoteIsMajor && !baseIsMajor) {
        clmmRealSideUsd = qUsd;
      } else if (!baseIsMajor && !quoteIsMajor) {
        clmmRealSideUsd = Math.min(bUsd, qUsd);
      }
    }
    const liq = (isClmm && clmmRealSideUsd !== null)
      ? Math.min(rawLiq, clmmRealSideUsd * 2)
      : rawLiq;
    const quoteMints = [
      m.mintA, m.mintB, m.quoteMint, m.quoteAddress, m.baseMint, m.baseAddress,
      dex?.quoteToken?.address, dex?.quoteAddress, dex?.quoteMint,
      dex?.baseToken?.address, dex?.baseAddress, dex?.baseMint,
      ray?.mintA?.address || ray?.mintA, ray?.mintB?.address || ray?.mintB
    ].filter((q) => typeof q === "string" && q.length > 0);
    const hasQuoteMeta = Boolean(dex?.isMajorQuote !== undefined || quoteMints.length > 0);
    const isMajorQuote = Boolean(
      dex?.isMajorQuote === true ||
      quoteMints.some((q) => MAJOR_QUOTE_MINTS.has(q))
    );
    return {
      m, dex, ray, lp, liq, mType, lpMint,
      lpCurrentSupply, lpMaxSupply, hasCurrentSupply, hasMaxSupply,
      rawCurrentSupplyInput: lp.lpCurrentSupply ?? lp.lpTotalSupply ?? null,
      rawMaxSupplyInput: lp.lpMaxSupply ?? null,
      isClmm,
      hasQuoteMeta,
      isMajorQuote
    };
  }).sort((a, b) => b.liq - a.liq);

  // W6: Filter out fake-quote CLMM/burned pools when real major-quote pools exist (prevents $0-cost wash-pool dilution!)
  const majorPoolSubset = enriched.filter((e) => e.isMajorQuote);
  const scopedEnriched = majorPoolSubset.length > 0 ? majorPoolSubset : enriched;

  const totalLiq = scopedEnriched.reduce((s, e) => s + e.liq, 0);
  let activeSet = scopedEnriched;
  if (totalLiq > 0) {
    const primary = scopedEnriched.filter((e) => e.liq >= 1000 && (e.liq / totalLiq) >= 0.05);
    const coveredLiq = primary.reduce((s, e) => s + e.liq, 0);
    if (primary.length > 0 && (coveredLiq / totalLiq) >= 0.95) {
      activeSet = primary;
    } else {
      const cum = [];
      let acc = 0;
      for (const e of scopedEnriched) {
        cum.push(e);
        acc += e.liq;
        if (acc / totalLiq >= 0.95 && e.liq < 1000) break;
      }
      activeSet = cum.length > 0 ? cum : scopedEnriched;
    }
  }
  const activeLiq = activeSet.reduce((s, e) => s + e.liq, 0);
  const clmmLiq = activeSet.filter((e) => e.isClmm).reduce((s, e) => s + e.liq, 0);

  if (activeSet.every((e) => e.isClmm)) {
    return {
      lpSafety: evaluateLpSafety({ poolArchitecture: "clmm-nft-positions", source: "rugcheck-markets" }),
      needsRpcVerification: false,
      candidatePoolAddress: null,
      candidateLpMint: null
    };
  }

  const fungible = activeSet.filter((e) => !e.isClmm);
  const clmmDominant = Boolean(activeLiq > 0 && (clmmLiq / activeLiq) >= 0.7);
  const best = fungible[0];
  const lp = best.lp;
  const effLiq = poolLiquidityUsd ?? best.liq ?? null;

  // Index external lockers separately by exact account vs non-program owner (W5-04: prevent owner-overwrite masking!)
  let expiredLockerCount = 0;
  let disqualifiedExternalLockerCount = 0;
  const disqualifiedExternalReasons = [];
  const lockerByAccount = new Map();
  const lockerByOwner = new Map();
  const isLockerProgramId = (id) => Object.hasOwn(KNOWN_LP_LOCKER_META, id) || id === SYSTEM_ID;
  if (lockers && typeof lockers === "object") {
    const entries = Array.isArray(lockers)
      ? lockers.map((lk) => [null, lk])
      : Object.entries(lockers);
    for (const [k, lk] of entries) {
      if (!lk || typeof lk !== "object") continue;
      const uSec = normalizeTsSec(lk.unlockDate ?? lk.unlockTs ?? lk.unlockTime ?? lk.endTime ?? lk.expiresAt);
      if (uSec !== null && uSec <= effectiveNow) expiredLockerCount++;
      const termEval = evaluateLockAccountTerms({
        ...lk,
        owner: lk.owner || lk.address || "",
        ownerProgram: lk.ownerProgram || lk.programID || lk.programId || ""
      }, { nowSec: effectiveNow, requireVerifiedLockState: true });
      if (!termEval.qualified) {
        disqualifiedExternalLockerCount++;
        for (const r of termEval.reasons) if (!disqualifiedExternalReasons.includes(r)) disqualifiedExternalReasons.push(r);
      }
      const entryObj = { lk, qualified: termEval.qualified, reasons: termEval.reasons };
      for (const id of [k, lk.tokenAccount, lk.address, lk.pubkey]) {
        if (typeof id === "string" && id.trim() && !isLockerProgramId(id.trim())) {
          const clean = id.trim();
          if (!lockerByAccount.has(clean)) lockerByAccount.set(clean, []);
          lockerByAccount.get(clean).push(entryObj);
        }
      }
      if (typeof lk.owner === "string" && lk.owner.trim() && !isLockerProgramId(lk.owner.trim())) {
        const cleanOwn = lk.owner.trim();
        if (!lockerByOwner.has(cleanOwn)) lockerByOwner.set(cleanOwn, []);
        lockerByOwner.get(cleanOwn).push(entryObj);
      }
    }
  }

  const resolveMatchedLocker = (addr, own) => {
    // v2.3.1 EX09 V7: Match external lockers strictly by exact tokenAccount/address (never by beneficiary EOA owner!)
    if (addr && lockerByAccount.has(addr)) {
      const list = lockerByAccount.get(addr);
      const disq = list.find((e) => !e.qualified);
      return disq ? disq.lk : list[0].lk;
    }
    return null;
  };

  // Evaluate a single fungible market (Case 1 holders -> Case 2 direct zero burn -> Case 3 aggregate)
  const evalSingleFungiblePool = (item, poolLiqArg) => {
    const itemLp = item.lp;
    const validHolders = Array.isArray(itemLp.holders)
      ? itemLp.holders.filter((h) => h && typeof h === "object")
      : [];
    const getHolderAmtDec = (h) => expandNonNegDecimal(h.amountRaw ?? h.amount ?? h.uiAmountString ?? h.uiAmount ?? 0);
    const isPosDec = (d) => d !== null && (d.int !== "0" || d.frac.length > 0);
    const getHolderPct = (h) => {
      const raw = h.pct ?? h.sharePct;
      if (raw === null || raw === undefined || raw === "" || typeof raw === "boolean") return 0;
      const p = Number(raw);
      return Number.isFinite(p) && p > 0 ? Math.min(100, p) : 0;
    };
    const holderDecs = validHolders.map(getHolderAmtDec);
    const holderPcts = validHolders.map(getHolderPct);
    const hasExplicitAmountHolder = holderDecs.some(isPosDec);
    const hasAnyPctHolder = holderPcts.some((p) => p > 0);
    const hasPctOnlyRow = validHolders.some((_, i) => !isPosDec(holderDecs[i]) && holderPcts[i] > 0);
    const hasPositiveHolder = hasExplicitAmountHolder || hasAnyPctHolder;
    const isDirectZeroBurn = Boolean(
      item.hasMaxSupply && item.lpMaxSupply > 0 &&
      item.hasCurrentSupply && item.lpCurrentSupply === 0 &&
      !hasPositiveHolder && item.liq >= 1000
    );
    const pctToScaledBigInt = (pctVal) => {
      const dec = expandNonNegDecimal(Math.max(0, Math.min(100, pctVal)));
      return BigInt(scaleDecToRawStr(dec || { int: "0", frac: "" }, 6));
    };
    if (
      !isDirectZeroBurn &&
      hasPositiveHolder &&
      ((item.hasCurrentSupply && item.lpCurrentSupply > 0) || (item.hasMaxSupply && item.lpMaxSupply > 0) || hasAnyPctHolder)
    ) {
      let supplyRaw = null;
      let maxRaw = null;
      let holderRawStrs = [];
      const usePctScale = !hasExplicitAmountHolder || (!(item.hasCurrentSupply && item.lpCurrentSupply > 0) && !(item.hasMaxSupply && item.lpMaxSupply > 0));
      if (usePctScale) {
        const holderBIs = holderPcts.map(pctToScaledBigInt);
        const pctSumBI = holderBIs.reduce((s, v) => s + v, 0n);
        const base100BI = 100_000_000n;
        const curDenomBI = pctSumBI > base100BI ? pctSumBI : base100BI;
        supplyRaw = curDenomBI.toString();
        if (item.hasMaxSupply && item.lpMaxSupply > 0 && item.hasCurrentSupply && item.lpCurrentSupply > 0 && item.lpMaxSupply > item.lpCurrentSupply) {
          const ratioDec = expandNonNegDecimal(item.lpMaxSupply / item.lpCurrentSupply);
          if (ratioDec) {
            const ratioScaled = BigInt(scaleDecToRawStr(ratioDec, 6));
            maxRaw = ((curDenomBI * ratioScaled) / 1_000_000n).toString();
          }
        }
        holderRawStrs = holderBIs.map((v) => v.toString());
      } else {
        const supplyDec = (item.hasCurrentSupply && item.lpCurrentSupply > 0)
          ? expandNonNegDecimal(item.rawCurrentSupplyInput)
          : expandNonNegDecimal(item.rawMaxSupplyInput);
        const maxDec = item.hasMaxSupply ? expandNonNegDecimal(item.rawMaxSupplyInput) : null;
        const scaleDecimals = Math.min(18, Math.max(
          supplyDec?.frac.length || 0,
          maxDec?.frac.length || 0,
          ...holderDecs.map((d) => d?.frac.length || 0)
        ));
        supplyRaw = supplyDec ? scaleDecToRawStr(supplyDec, scaleDecimals) : null;
        maxRaw = maxDec ? scaleDecToRawStr(maxDec, scaleDecimals) : null;
        const supplyBI = BigInt(supplyRaw || "0");
        holderRawStrs = validHolders.map((_, i) => {
          if (isPosDec(holderDecs[i])) return scaleDecToRawStr(holderDecs[i], scaleDecimals);
          if (hasPctOnlyRow && holderPcts[i] > 0 && supplyBI > 0n) {
            const pBI = pctToScaledBigInt(holderPcts[i]);
            return ((supplyBI * pBI) / 100_000_000n).toString();
          }
          return "0";
        });
      }
      const evalRes = evaluateLpSafety({
        lpSupplyRaw: supplyRaw,
        lpMaxSupplyRaw: maxRaw,
        largestLpAccounts: validHolders.map((h, idx) => {
          const addr = h.address || h.tokenAccount || null;
          const own = h.owner || h.address || "";
          const matchedLocker = resolveMatchedLocker(addr, own);
          return {
            address: addr,
            owner: own,
            ownerProgram: h.ownerProgram || matchedLocker?.programID || matchedLocker?.programId || matchedLocker?.ownerProgram || "",
            amountRaw: holderRawStrs[idx],
            cancelable: h.cancelable ?? matchedLocker?.cancelable,
            cancellable: h.cancellable ?? matchedLocker?.cancellable,
            can_cancel: h.can_cancel ?? matchedLocker?.can_cancel,
            pausable: h.pausable ?? matchedLocker?.pausable,
            cancelableBySender: h.cancelableBySender ?? h.cancelable_by_sender ?? matchedLocker?.cancelableBySender ?? matchedLocker?.cancelable_by_sender,
            cancelableByRecipient: h.cancelableByRecipient ?? h.cancelable_by_recipient ?? matchedLocker?.cancelableByRecipient ?? matchedLocker?.cancelable_by_recipient,
            revocable: h.revocable ?? matchedLocker?.revocable,
            withdrawable: h.withdrawable ?? matchedLocker?.withdrawable,
            mutable: h.mutable ?? matchedLocker?.mutable,
            cancelAuthority: h.cancelAuthority ?? h.cancel_authority ?? matchedLocker?.cancelAuthority ?? matchedLocker?.cancel_authority,
            withdrawAuthority: h.withdrawAuthority ?? h.withdraw_authority ?? matchedLocker?.withdrawAuthority ?? matchedLocker?.withdraw_authority,
            lockAuthority: h.lockAuthority ?? h.lock_authority ?? matchedLocker?.lockAuthority ?? matchedLocker?.lock_authority,
            unlockDate: h.unlockDate ?? h.unlock_date ?? matchedLocker?.unlockDate ?? matchedLocker?.unlock_date,
            unlockTs: h.unlockTs ?? h.unlock_ts ?? matchedLocker?.unlockTs ?? matchedLocker?.unlock_ts,
            unlockTime: h.unlockTime ?? h.unlock_time ?? matchedLocker?.unlockTime ?? matchedLocker?.unlock_time,
            endTime: h.endTime ?? h.end_time ?? matchedLocker?.endTime ?? matchedLocker?.end_time,
            expiresAt: h.expiresAt ?? h.expires_at ?? matchedLocker?.expiresAt ?? matchedLocker?.expires_at,
            lockProof: h.lockProof ?? matchedLocker?.lockProof ?? null
          };
        }),
        poolLiquidityUsd: poolLiqArg,
        nowUnixSec: effectiveNow,
        requireVerifiedLockState: true,
        source: "rugcheck-lp-holders",
        lpMint: item.lpMint
      });
      return { kind: "holders", res: evalRes };
    }
    if (item.hasMaxSupply && item.lpMaxSupply > 0 && item.hasCurrentSupply && item.lpCurrentSupply === 0 && item.liq >= 1000) {
      const maxDec = expandNonNegDecimal(item.rawMaxSupplyInput);
      const maxScale = Math.min(12, maxDec?.frac.length || 0);
      const res = evaluateLpSafety({
        lpSupplyRaw: "0",
        lpMaxSupplyRaw: maxDec ? scaleDecToRawStr(maxDec, maxScale) : null,
        poolLiquidityUsd: poolLiqArg,
        nowUnixSec: effectiveNow,
        source: "rugcheck-markets",
        lpMint: item.lpMint
      });
      return { kind: "zero-burn", res };
    }
    return { kind: "aggregate", res: null };
  };

  // v2.3.1 EX09: When clmmDominant (>=70% CLMM), still check fungible pools for deployer-withdrawable LP before returning clmm-nft-unverified!
  if (clmmDominant) {
    let worstFungibleDeployerTop1 = 0;
    let worstFungiblePool = null;
    for (const fItem of fungible) {
      const fEv = evalSingleFungiblePool(fItem, fItem.liq || effLiq);
      const fTop1 = fEv.res && !fEv.res.isAggregateOnly ? Number(fEv.res.top1LpPct || 0) : 0;
      if (fTop1 >= 50 && fTop1 > worstFungibleDeployerTop1) {
        worstFungibleDeployerTop1 = fTop1;
        worstFungiblePool = fItem;
      }
    }
    const fungibleLiqTotal = fungible.reduce((s, e) => s + e.liq, 0);
    if (!worstFungiblePool || (activeLiq > 0 && (fungibleLiqTotal / activeLiq) < 0.2)) {
      return {
        lpSafety: evaluateLpSafety({ poolArchitecture: "clmm-nft-positions", source: "rugcheck-markets" }),
        needsRpcVerification: false,
        candidatePoolAddress: null,
        candidateLpMint: null
      };
    }
    // Significant fungible pool (>=20% TVL) is deployer-withdrawable -> preserve hard-block alongside unverified CLMM!
    const clmmPlusFungible = {
      status: "unlocked",
      poolArchitecture: "fungible-lp",
      isFungibleLp: true,
      isAggregateOnly: false,
      top1LpKnown: true,
      multiPoolCount: activeSet.length,
      burnedPct: 0,
      lockedPct: 0,
      securedPct: 0,
      unlockedPct: 100,
      top1LpPct: Number(Math.max(50, worstFungibleDeployerTop1 * (fungibleLiqTotal / activeLiq)).toFixed(2)),
      top3LpPct: Number(Math.max(50, worstFungibleDeployerTop1 * (fungibleLiqTotal / activeLiq)).toFixed(2)),
      top5LpPct: Number(Math.max(50, worstFungibleDeployerTop1 * (fungibleLiqTotal / activeLiq)).toFixed(2)),
      unverifiedClmmSharePct: Number(((clmmLiq / activeLiq) * 100).toFixed(2)),
      lockersUsed: [],
      disqualifiedLockers: [],
      riskDelta: 18,
      lpMint: worstFungiblePool.lpMint,
      source: "rugcheck-lp-holders-multi",
      expiredLockersCount: expiredLockerCount,
      summary: `Unverified CLMM (${((clmmLiq / activeLiq) * 100).toFixed(1)}%) + deployer-withdrawable fungible AMM LP (${worstFungibleDeployerTop1.toFixed(1)}% top1).`
    };
    return {
      lpSafety: clmmPlusFungible,
      needsRpcVerification: Boolean(worstFungiblePool.lpMint || worstFungiblePool.m.pubkey),
      candidatePoolAddress: worstFungiblePool.m.pubkey || null,
      candidateLpMint: worstFungiblePool.lpMint
    };
  }

  // Single-pool fast path preserves exact Case 1 / Case 2 behavior ONLY when zero CLMM TVL exists (V231-04)!
  if (fungible.length === 1 && clmmLiq <= 0) {
    const single = evalSingleFungiblePool(best, effLiq);
    if (single.kind === "holders") {
      single.res.expiredLockersCount = expiredLockerCount;
      return {
        lpSafety: single.res,
        needsRpcVerification: Boolean(single.res.disqualifiedLockers?.some((d) => d.reasons?.includes("unverified-lock-state"))),
        candidatePoolAddress: best.m.pubkey || null,
        candidateLpMint: best.lpMint
      };
    }
    if (single.kind === "zero-burn") {
      single.res.expiredLockersCount = expiredLockerCount;
      return {
        lpSafety: single.res,
        needsRpcVerification: false,
        candidatePoolAddress: best.m.pubkey || null,
        candidateLpMint: best.lpMint
      };
    }
  } else if (fungible.some((item) => evalSingleFungiblePool(item, item.liq || effLiq).kind !== "aggregate")) {
    let wSum = clmmLiq > 0 ? clmmLiq : 0;
    let wBurned = 0;
    let wLocked = 0;
    let wSecured = 0;
    let wUnlocked = 0;
    let wCancelable = 0;
    let wAggUnlocked = 0;
    let anyHolders = false;
    let anyNeedsRpc = false;
    const allDisq = [];
    const lockersSet = new Set();
    const crossPoolOwnerPct = new Map();
    const evals = fungible.map((item, poolIdx) => {
      const w = item.liq > 0 ? item.liq : 1;
      wSum += w;
      const ev = evalSingleFungiblePool(item, item.liq || effLiq);
      if (ev.res) {
        if (ev.kind === "holders") anyHolders = true;
        for (const lk of ev.res.lockersUsed || []) lockersSet.add(lk);
        if (ev.res.disqualifiedLockers?.length) {
          allDisq.push(...ev.res.disqualifiedLockers);
          if (ev.res.disqualifiedLockers.some((d) => d.reasons?.includes("unverified-lock-state"))) anyNeedsRpc = true;
        }
        return { item, poolIdx, w, res: ev.res, isAgg: Boolean(ev.res.isAggregateOnly) };
      }
      const lockedPct = Number.isFinite(Number(item.lp.lpLockedPct)) ? Math.max(0, Math.min(100, Number(item.lp.lpLockedPct))) : 0;
      let burnedPct = 0;
      if (item.hasMaxSupply && item.lpMaxSupply > 0 && item.hasCurrentSupply && item.lpCurrentSupply === 0) {
        burnedPct = 100;
      } else if (Number.isFinite(Number(item.lp.lpBurned)) && Number(item.lp.lpTotalSupply || 0) > 0) {
        burnedPct = (Number(item.lp.lpBurned) / Number(item.lp.lpTotalSupply)) * 100;
      } else if (item.ray && typeof item.ray.burnPercent === "number" && Number.isFinite(item.ray.burnPercent)) {
        burnedPct = item.ray.burnPercent;
      }
      burnedPct = Math.max(0, Math.min(100, burnedPct));
      const effLocked = disqualifiedExternalLockerCount > 0 ? burnedPct : Math.max(lockedPct, burnedPct);
      const aggItem = evaluateAggregateLpSafety({ lpLockedPct: effLocked, lpBurnedPct: burnedPct, poolLiquidityUsd: item.liq || effLiq, source: "rugcheck-markets", lpMint: item.lpMint });
      return { item, poolIdx, w, res: aggItem, isAgg: true };
    });
    for (const { poolIdx, w, res, isAgg } of evals) {
      const share = wSum > 0 ? w / wSum : 0;
      wBurned += Number(res.burnedPct || 0) * share;
      wLocked += Number(res.lockedPct || 0) * share;
      wSecured += Number(res.securedPct || 0) * share;
      wUnlocked += Number(res.unlockedPct || 0) * share;
      wCancelable += Number(res.cancelableLockedPct || 0) * share;
      if (isAgg) {
        wAggUnlocked += Number(res.unlockedPct || 0) * share;
      } else if (res.unlockedSharesByOwner && typeof res.unlockedSharesByOwner === "object") {
        // W6: Aggregate unlocked LP exposure by owner/controller across ALL fungible pools!
        for (const [ownerKey, pct] of Object.entries(res.unlockedSharesByOwner)) {
          const effKey = ownerKey.startsWith("__anon_") ? `__pool${poolIdx}_${ownerKey}` : ownerKey;
          crossPoolOwnerPct.set(effKey, (crossPoolOwnerPct.get(effKey) || 0) + Number(pct || 0) * share);
        }
      }
    }
    const clmmSharePct = wSum > 0 && clmmLiq > 0 ? (clmmLiq / wSum) * 100 : 0;
    if (clmmSharePct > 0) {
      wUnlocked += clmmSharePct;
      wAggUnlocked += clmmSharePct;
    }
    const burnedPct = Math.round(Math.min(100 - clmmSharePct, wBurned) * 100) / 100;
    const lockedPct = Math.round(Math.min(100 - clmmSharePct, wLocked) * 100) / 100;
    const securedPct = Math.round(Math.min(100 - clmmSharePct, wSecured) * 100) / 100;
    const unlockedPct = Math.round(Math.max(clmmSharePct, Math.max(0, 100 - securedPct)) * 100) / 100;
    const cancelableLockedPct = Math.round(wCancelable * 100) / 100;
    const sortedOwners = [...crossPoolOwnerPct.values()].sort((a, b) => b - a);
    const aggTop1 = sortedOwners[0] || 0;
    const aggTop3 = sortedOwners.slice(0, 3).reduce((s, v) => s + v, 0);
    const aggTop5 = sortedOwners.slice(0, 5).reduce((s, v) => s + v, 0);
    // If aggregate-only or unverified-CLMM unlocked pools dominate (>20%) and no known holder already crosses hard-block, stay aggregate-only so top1LpPct=0 doesn't mask unknown unlocked exposure!
    const dominantAggregateMask = Boolean((wAggUnlocked > 20 || clmmSharePct > 20) && aggTop1 < 50 && aggTop3 < 70 && aggTop5 < 80);
    const isAggregateOnly = !anyHolders || dominantAggregateMask;
    const top1LpPct = isAggregateOnly ? null : Math.min(unlockedPct, Math.round(aggTop1 * 100) / 100);
    const top3LpPct = isAggregateOnly ? null : Math.min(unlockedPct, Math.round(aggTop3 * 100) / 100);
    const top5LpPct = isAggregateOnly ? null : Math.min(unlockedPct, Math.round(aggTop5 * 100) / 100);
    // Align status cutoffs identically with evaluateLpSafety & normalizeLpMetrics (90 / 80 / 30); never mark burned/locked when >20% TVL is unverified CLMM (V231-04)
    let status = burnedPct >= 90 ? "burned" : securedPct >= 80 ? "locked" : securedPct >= 30 ? "partial" : "unlocked";
    if (clmmSharePct > 20 && (status === "burned" || status === "locked")) {
      status = securedPct >= 30 ? "partial" : "unlocked";
    }
    const baseRiskDelta = computeLpRiskDelta({ status, unlockedPct, top1LpPct: top1LpPct ?? 0, top3LpPct: top3LpPct ?? 0, top5LpPct: top5LpPct ?? 0, poolLiquidityUsd: effLiq });
    const riskDelta = clmmSharePct > 20 ? Math.max(baseRiskDelta, 8) : baseRiskDelta;
    // Target the deepest UNSECURED / UNVERIFIED fungible pool for Tier-3 RPC probing (never an already-burned pool!)
    const targetPool = evals.find((e) => Number(e.res.securedPct || 0) < 80 || (e.res.disqualifiedLockers || []).some((d) => d.reasons?.includes("unverified-lock-state")))?.item || best;
    const multiUnlockedSharesByOwner = {};
    for (const [k, v] of crossPoolOwnerPct.entries()) {
      const safeKey = (k === "__proto__" || k === "constructor" || k === "prototype") ? `__owner_${k}` : k;
      multiUnlockedSharesByOwner[safeKey] = Math.min(unlockedPct, Math.round(v * 100) / 100);
    }
    const multiRes = {
      status,
      poolArchitecture: "fungible-lp",
      isFungibleLp: true,
      isAggregateOnly,
      top1LpKnown: !isAggregateOnly,
      multiPoolCount: fungible.length,
      burnedPct,
      lockedPct,
      securedPct,
      unlockedPct,
      cancelableLockedPct,
      top1LpPct,
      top3LpPct,
      top5LpPct,
      unlockedSharesByOwner: multiUnlockedSharesByOwner,
      lockersUsed: [...lockersSet].sort(),
      riskDelta,
      lpMint: targetPool.lpMint,
      source: anyHolders ? "rugcheck-lp-holders-multi" : "rugcheck-markets",
      expiredLockersCount: expiredLockerCount,
      disqualifiedLockers: allDisq,
      summary: `Multi-pool weighted LP (${fungible.length} fungible pools): ${securedPct.toFixed(1)}% secured (${burnedPct.toFixed(1)}% burned, ${lockedPct.toFixed(1)}% locked), ${unlockedPct.toFixed(1)}% unlocked.`
    };
    return {
      lpSafety: multiRes,
      needsRpcVerification: Boolean(anyNeedsRpc || (securedPct < 80 && Boolean(targetPool.lpMint || targetPool.m.pubkey))),
      candidatePoolAddress: targetPool.m.pubkey || null,
      candidateLpMint: targetPool.lpMint
    };
  }

  // Case 3: Liquidity-weighted aggregate across meaningful markets (including unverified CLMM in denominator!)
  let wLocked = 0;
  let wBurned = 0;
  let wSum = clmmLiq > 0 ? clmmLiq : 0;
  for (const item of fungible) {
    const w = item.liq > 0 ? item.liq : 1;
    const lockedPct = Number.isFinite(Number(item.lp.lpLockedPct)) ? Math.max(0, Math.min(100, Number(item.lp.lpLockedPct))) : 0;
    let burnedPct = 0;
    if (item.hasMaxSupply && item.lpMaxSupply > 0 && item.hasCurrentSupply && item.lpCurrentSupply === 0) {
      burnedPct = 100;
    } else if (Number.isFinite(Number(item.lp.lpBurned)) && Number(item.lp.lpTotalSupply || 0) > 0) {
      burnedPct = (Number(item.lp.lpBurned) / Number(item.lp.lpTotalSupply)) * 100;
    } else if (item.ray && typeof item.ray.burnPercent === "number" && Number.isFinite(item.ray.burnPercent)) {
      burnedPct = item.ray.burnPercent;
    }
    burnedPct = Math.max(0, Math.min(100, burnedPct));
    wLocked += Math.max(lockedPct, burnedPct) * w;
    wBurned += burnedPct * w;
    wSum += w;
  }
  const clmmSharePctC3 = wSum > 0 && clmmLiq > 0 ? (clmmLiq / wSum) * 100 : 0;
  const aggBurned = wSum > 0 ? Math.min(100 - clmmSharePctC3, wBurned / wSum) : 0;
  // W4-14: If external lockers exist and ANY is expired/cancelable/unverified, do NOT credit unverified RugCheck aggregate lpLockedPct above proven aggBurned!
  const rawAggLocked = wSum > 0 ? Math.min(100 - clmmSharePctC3, wLocked / wSum) : 0;
  const aggLocked = disqualifiedExternalLockerCount > 0 ? aggBurned : rawAggLocked;
  const agg = evaluateAggregateLpSafety({
    lpLockedPct: aggLocked,
    lpBurnedPct: aggBurned,
    poolLiquidityUsd: effLiq,
    source: "rugcheck-markets",
    lpMint: best.lpMint
  });
  if (clmmSharePctC3 > 20) {
    agg.unlockedPct = Number(Math.max(agg.unlockedPct, clmmSharePctC3).toFixed(2));
    agg.securedPct = Number(Math.min(agg.securedPct, Math.max(0, 100 - agg.unlockedPct)).toFixed(2));
    if (agg.status === "burned" || agg.status === "locked") agg.status = agg.securedPct >= 30 ? "partial" : "unlocked";
    agg.riskDelta = Math.max(agg.riskDelta || 0, 8);
    agg.unverifiedClmmSharePct = Number(clmmSharePctC3.toFixed(2));
  }
  agg.expiredLockersCount = expiredLockerCount;
  if (disqualifiedExternalLockerCount > 0) {
    agg.disqualifiedLockers = disqualifiedExternalReasons.map((r) => ({ reasons: [r] }));
  }

  agg.multiPoolCount = fungible.length;
  const aggTarget = fungible.find((item) => {
    const lpPct = Number.isFinite(Number(item.lp.lpLockedPct)) ? Math.max(0, Math.min(100, Number(item.lp.lpLockedPct))) : 0;
    let bPct = 0;
    if (item.hasMaxSupply && item.lpMaxSupply > 0 && item.hasCurrentSupply && item.lpCurrentSupply >= 0 && item.lpCurrentSupply <= item.lpMaxSupply) {
      bPct = ((item.lpMaxSupply - item.lpCurrentSupply) / item.lpMaxSupply) * 100;
    } else if (Number.isFinite(Number(item.lp.lpBurned)) && Number(item.lp.lpTotalSupply || 0) > 0) {
      bPct = (Number(item.lp.lpBurned) / Number(item.lp.lpTotalSupply)) * 100;
    } else if (item.ray && typeof item.ray.burnPercent === "number" && Number.isFinite(item.ray.burnPercent)) {
      bPct = item.ray.burnPercent;
    }
    bPct = Math.max(0, Math.min(100, bPct));
    const effSec = disqualifiedExternalLockerCount > 0 ? bPct : Math.max(lpPct, bPct);
    return effSec < 80;
  }) || best;
  return {
    lpSafety: agg,
    needsRpcVerification: Boolean((aggTarget.lpMint || aggTarget.m.pubkey) && (agg.securedPct < 80 || expiredLockerCount > 0)),
    candidatePoolAddress: aggTarget.m.pubkey || null,
    candidateLpMint: aggTarget.lpMint
  };
}

const escapeXml = (unsafe) => String(unsafe)
  .replace(/&/g, "&amp;")
  .replace(/</g, "&lt;")
  .replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;")
  .replace(/'/g, "&apos;");

export const renderRiskBadgeSvg = ({
  symbol = "TOKEN",
  score = 0,
  band = "LOW"
}) => {
  const safeSymbol = escapeXml(symbol);
  const safeBand = escapeXml(band);
  const numRaw = Number(score);
  const validScore = typeof score !== "boolean" && score !== null && score !== "" && Number.isFinite(numRaw) && numRaw >= 0 && numRaw <= 100;
  const numScore = validScore ? Math.round(numRaw) : 100;
  const safeScore = validScore ? String(numScore) : "INVALID";
  const leftText = "SolScope";
  const rightText = `${safeSymbol} ${validScore ? safeBand : "CRITICAL"} ${safeScore}/100`;
  const leftWidth = 68;
  const rightWidth = Math.max(110, Math.ceil(rightText.length * 6.8) + 16);
  const totalWidth = leftWidth + rightWidth;
  let color = validScore ? "#10b981" : "#ef4444";
  if (numScore > 25 && numScore <= 60) color = "#f59e0b";
  else if (numScore > 60) color = "#ef4444";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${totalWidth}" height="20" viewBox="0 0 ${totalWidth} 20"><defs><linearGradient id="l" x1="0" y1="0" x2="0" y2="20"><stop offset="0%" stop-color="#334155"/><stop offset="100%" stop-color="#1e2937"/></linearGradient></defs><rect width="${leftWidth}" height="20" fill="url(#l)"/><rect x="${leftWidth}" width="${rightWidth}" height="20" fill="${color}"/><text x="5" y="13.5" font-family="Arial,sans-serif" font-size="11" font-weight="700" fill="#f8fafc" textLength="58">${leftText}</text><text x="${leftWidth + 6}" y="13.5" font-family="Arial,sans-serif" font-size="11" font-weight="700" fill="#f8fafc" textLength="${rightWidth - 14}">${rightText}</text></svg>`;
};
