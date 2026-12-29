import { evaluateAuthorityCustody } from "./authority-custody.js";
// Transparent, deterministic 0-100 Execution Risk Score & Verdict Engine (shared Node === Browser).
// Closes EV-02, EV-03, EV-06, EV-08, EV-13, EV-17, EV-18, EV-19, EV-20, EV-25, EV-27, GUARD-1.

import {
  AUDITED_TRANSFER_HOOK_PROGRAMS,
  KNOWN_CANONICAL_VERIFIED,
  KNOWN_LST_MINTS,
  KNOWN_PROTOCOL_MINT_AUTHORITY_MINTS,
  MAJOR_QUOTE_MINTS,
  PINNED_LST_MINT_PROFILES,
  PINNED_PROTOCOL_MINT_PROFILES,
  REGULATED_RWA_MINTS,
  REGULATED_STABLECOIN_MINTS,
  VALID_TRANSFER_HOOK_LOADERS,
  classifyRegulatedIssuer,
  countUnknownExtensions,
  evaluateVolumeProvenance,
  findExtensionByNameOrTypeId,
  findExtensionsByNameOrTypeId,
  hasConsistentMintAddress,
  hasDuplicateExtensions,
  isToken2022Mint,
  nonEmptyStr,
  resolveT22Flags
} from "./risk-constants.js";

function formatUsdInt(n) {
  return String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}
import { isValidSolanaAddress } from "./base58.js";
import { isOnEd25519CurveSolana } from "./ed25519-curve.js";
import { TOKEN_2022_PROGRAM_ID, VERIFIED_PROTOCOL_REGISTRY, WSOL_MINT } from "./program-ids.js";
import { normalizeLpMetrics } from "./lp-verifier.js";
import { computeSlippageScorePoints, evaluateSlippageMetrics } from "./slippage-core.js";

export {
  REGULATED_STABLECOIN_MINTS,
  REGULATED_RWA_MINTS,
  KNOWN_LST_MINTS,
  KNOWN_CANONICAL_VERIFIED,
  KNOWN_PROTOCOL_MINT_AUTHORITY_MINTS,
  VALID_TRANSFER_HOOK_LOADERS,
  AUDITED_TRANSFER_HOOK_PROGRAMS
};

export const RISK_FACTOR_CATALOG = Object.freeze({
  "concentration-elevated": { severity: "medium", description: "Top-10 holders control 40-60% of supply" },
  "concentration-extreme": { severity: "high", description: "Top-10 holders control 60%+ of supply" },
  "concentration-healthy": { severity: "info", description: "Top-10 holder concentration below 25%" },
  "concentration-moderate": { severity: "low", description: "Top-10 holders control 25-40% of supply" },
  "concentration-sybil-split": { severity: "high", description: "Supply split across many mid-sized wallets below top-10 thresholds (Sybil/cabal pattern)" },
  "holder-coverage-top10-only": { severity: "medium", description: "Holder sample covers fewer than 15 accounts without deep top-20/top-50 coverage" },
  "freeze-authority-active": { severity: "high", description: "Freeze authority can freeze holder token accounts" },
  "freeze-authority-regulated": { severity: "medium", description: "Freeze authority held by a regulated issuer" },
  "freeze-authority-revoked": { severity: "info", description: "Freeze authority is revoked" },
  "liquidity-deep": { severity: "info", description: "Deepest pool holds $500K+ liquidity" },
  "liquidity-mid": { severity: "low", description: "Deepest pool holds $100K-$500K liquidity" },
  "liquidity-none": { severity: "critical", description: "No indexed Solana DEX liquidity" },
  "liquidity-nonmajor-quote-only": { severity: "critical", description: "Indexed pools are paired exclusively with non-major quote tokens ($0 SOL/USD exit depth)" },
  "liquidity-shallow": { severity: "medium", description: "Deepest pool holds $25K-$100K liquidity" },
  "liquidity-thin": { severity: "high", description: "Deepest pool holds under $25K liquidity" },
  "lp-clmm-unverified": { severity: "medium", description: "Concentrated-liquidity position NFTs have unverified custody and may be withdrawn by deployer" },
  "lp-partial-unlocked": { severity: "high", description: "Significant portion (20-70%) of liquidity pool tokens remains unlocked and withdrawable" },
  "lp-unlocked": { severity: "high", description: "Liquidity pool tokens are unlocked and withdrawable by LP holders" },
  "mint-authority-active": { severity: "high", description: "Mint authority can inflate supply" },
  "mint-authority-regulated": { severity: "medium", description: "Mint authority held by a regulated issuer or LST stake pool" },
  "mint-authority-revoked": { severity: "info", description: "Mint authority is revoked" },
  "slippage-high": { severity: "medium", description: "$10K round-trip costs 200-500 bps" },
  "slippage-moderate": { severity: "low", description: "$10K round-trip costs 50-200 bps" },
  "slippage-route-mismatch": { severity: "high", description: "Live quote conflicts sharply with constant-product depth (liquidity cliff/mirage)" },
  "slippage-severe": { severity: "high", description: "$10K round-trip costs 500+ bps" },
  "slippage-tight": { severity: "info", description: "$10K round-trip costs under 50 bps" },
  "t22-close-authority": { severity: "low", description: "Token-2022 MintCloseAuthority is set" },
  "t22-confidential-transfer": { severity: "medium", description: "Token-2022 confidential transfer extension encrypts balances/transfers" },
  "t22-default-frozen": { severity: "high", description: "Token-2022 accounts are frozen by default" },
  "t22-group-mutable-or-external": { severity: "medium", description: "Token-2022 Group/Member pointer or update authority is mutable or points externally" },
  "t22-interest-bearing": { severity: "low", description: "Token-2022 InterestBearingConfig rescales UI display balances over time" },
  "t22-latent-authorities": { severity: "high", description: "Multiple live dormant Token-2022 control authorities can activate traps post-launch" },
  "t22-malformed-extension": { severity: "critical", description: "Token-2022 TLV extension header or payload failed binary decoding" },
  "t22-non-transferable": { severity: "critical", description: "Token-2022 mint is non-transferable" },
  "t22-pausable-authority": { severity: "medium", description: "Token-2022 Pausable authority is live and can halt transfers at any time" },
  "t22-paused": { severity: "critical", description: "Token-2022 mint is currently paused" },
  "t22-permanent-delegate": { severity: "critical", description: "Token-2022 permanent delegate can move or burn any balance" },
  "t22-permissioned-burn": { severity: "medium", description: "Token-2022 PermissionedBurn requires authority co-signature to burn tokens" },
  "t22-scaled-ui-amount": { severity: "medium", description: "Token-2022 ScaledUiAmount multiplier rescales displayed balances" },
  "t22-scaled-ui-extreme": { severity: "medium", description: "Token-2022 ScaledUiAmount applies an extreme (>100x or <0.01x) display balance multiplier" },
  "t22-scaled-ui-pending-change": { severity: "high", description: "Token-2022 ScaledUiAmount has a future multiplier change scheduled" },
  "t22-transfer-fee": { severity: "high", description: "Token-2022 transfer fee withheld on every transfer" },
  "t22-transfer-fee-mutable": { severity: "medium", description: "Token-2022 transfer fee config authority can change fee rates" },
  "t22-transfer-fee-pending-increase": { severity: "high", description: "Token-2022 transfer fee is scheduled to increase at a future epoch" },
  "t22-transfer-hook": { severity: "medium", description: "Token-2022 transfer hook program executes on every transfer" },
  "t22-transfer-hook-authority": { severity: "medium", description: "Token-2022 TransferHook authority is live and can attach an arbitrary hook program" },
  "t22-transfer-hook-immutable": { severity: "info", description: "Token-2022 transfer hook program is immutable (loader immutability alone does not prove safety)" },
  "t22-transfer-hook-untrusted": { severity: "critical", description: "Active Token-2022 transfer hook is non-executable, upgradeable, unallowlisted, has mutable hook authority, or failed ExtraAccountMetaList verification" },
  "t22-transfer-hook-upgradeable": { severity: "high", description: "Token-2022 transfer hook program has a live upgrade authority" },
  "t22-unknown-extension": { severity: "medium", description: "Token-2022 mint carries an unrecognized TLV extension type" },
  "authority-custody-downgrade": { severity: "critical", description: "Control authority downgraded from multisig/PDA/pinned issuer to a single-key EOA — prior trust rating invalidated" },
  "authority-rotated": { severity: "high", description: "Live mint/freeze/Token-2022 control authority rotated to a new address — prior trust rating invalidated" },
  "unverified-token": { severity: "medium", description: "Token is not on Jupiter's verified token list" },
  "volume-unproven": { severity: "medium", description: "DEX pools report zero or negligible 24h trading volume (organic liquidity unproven)" }
});

export const RISK_FACTOR_IDS = Object.freeze(Object.keys(RISK_FACTOR_CATALOG).sort());
export const TRANSFER_TAX_FLOOR_BPS = 100;

function resolveHookProgramId(mintInfo) {
  if (!isToken2022Mint(mintInfo)) return null;
  const ext = mintInfo?.extensionSummary || {};
  const exts = Array.isArray(mintInfo?.extensions) ? mintInfo.extensions : [];
  const hookExts = findExtensionsByNameOrTypeId(exts, "TransferHook", 14);
  return nonEmptyStr(ext.transferHookProgram, ...hookExts.map((e) => e?.data?.programId));
}

function posFinOrZero(v) {
  if (v === null || v === undefined || v === "" || typeof v === "boolean") return 0;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function safeAuthPrefix(v) {
  return String(v ?? "").slice(0, 8);
}

export function isCleanNativeWsol(mintInfo) {
  if (!mintInfo || typeof mintInfo !== "object") return false;
  const mA = mintInfo.mint;
  const mB = mintInfo.address;
  const addrOk = Boolean((mA === WSOL_MINT || mB === WSOL_MINT) && (!mA || mA === WSOL_MINT) && (!mB || mB === WSOL_MINT));
  return Boolean(
    addrOk &&
    Boolean(mintInfo.isNativeWrappedSol) &&
    !isToken2022Mint(mintInfo) &&
    (!mintInfo.programId || mintInfo.programId === "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA") &&
    !mintInfo.mintAuthority &&
    !mintInfo.freezeAuthority &&
    (!Array.isArray(mintInfo.extensions) || mintInfo.extensions.length === 0)
  );
}

const LOCK_TERMS_REQUIRED_PROGRAMS_CORE = new Set([
  "strmRqUCoQUgGUan5YhzUZa6KqdzwX5L6FpUxfmKg5m",
  "LocpQgucEQHbqNABEYvBvwoxCPsSbG91A1QaQhQQqjn"
]);

function hasCancelablePdaFlagCore(obj) {
  if (!obj || typeof obj !== "object") return false;
  if (
    obj.cancelable === true || obj.cancellable === true || obj.is_cancelable === true ||
    obj.isCancelable === true || obj.can_cancel === true || obj.pausable === true ||
    obj.revocable === true || obj.withdrawable === true || obj.mutable === true ||
    obj.cancelableBySender === true || obj.cancelable_by_sender === true ||
    obj.cancelableByRecipient === true || obj.cancelable_by_recipient === true
  ) {
    return true;
  }
  for (const cand of [
    obj.cancelAuthority, obj.cancel_authority,
    obj.withdrawAuthority, obj.withdraw_authority,
    obj.lockAuthority, obj.lock_authority
  ]) {
    if (typeof cand === "string") {
      const t = cand.trim();
      if (t && t !== "11111111111111111111111111111111" && t !== "1nc1nerator11111111111111111111111111111111") return true;
    }
  }
  return false;
}

function isExpiredPdaLockCore(obj, nowSec) {
  if (!obj || typeof obj !== "object") return false;
  const raw = obj.unlockTs ?? obj.unlock_ts ?? obj.unlockTime ?? obj.unlock_time ?? obj.unlockDate ?? obj.unlock_date ?? obj.endTime ?? obj.end_time ?? obj.expiresAt ?? obj.expires_at ?? null;
  if (raw === null || raw === undefined || raw === "") return false;
  if (typeof raw === "boolean") return true;
  const n = typeof raw === "number" ? raw : (/^\d+(?:\.\d+)?$/.test(String(raw).trim()) ? Number(String(raw).trim()) : Date.parse(String(raw).trim()));
  if (!Number.isFinite(n) || n <= 0) return true;
  const sec = n > 1e12 ? Math.floor(n / 1000) : Math.floor(n);
  return sec <= nowSec;
}

export function isRegistryVerifiedProtocolPdaCore(h, nowUnixSec = null) {
  if (!h || typeof h !== "object") return false;
  if (h.ownerType !== "verified-protocol-pda") return false;
  if (h.ownerOnCurve === true) return false;
  if (hasCancelablePdaFlagCore(h)) return false;
  const ownerAddr = nonEmptyStr(h.owner, h.address);
  if (ownerAddr) {
    if (!isValidSolanaAddress(ownerAddr)) return false;
    if (isOnEd25519CurveSolana(ownerAddr)) return false;
  }
  const ctrlProg = nonEmptyStr(h.pdaControllerProgram, h.ownerProgram);
  if (ctrlProg && VERIFIED_PROTOCOL_REGISTRY.defiPrograms && Object.hasOwn(VERIFIED_PROTOCOL_REGISTRY.defiPrograms, ctrlProg)) {
    if (LOCK_TERMS_REQUIRED_PROGRAMS_CORE.has(ctrlProg)) {
      if (h.lockTermsVerified === false) return false;
      const lt = h.lockTerms && typeof h.lockTerms === "object" ? h.lockTerms : h;
      if (lt.lockTermsVerified === false) return false;
      if (hasCancelablePdaFlagCore(lt)) return false;
      const proofObj = (lt.lockProof && typeof lt.lockProof === "object" && !Array.isArray(lt.lockProof))
        ? lt.lockProof
        : ((h.lockProof && typeof h.lockProof === "object" && !Array.isArray(h.lockProof)) ? h.lockProof : lt);
      if (hasCancelablePdaFlagCore(proofObj)) return false;
      const nowSec = typeof nowUnixSec === "number" && Number.isFinite(nowUnixSec) && nowUnixSec > 0 ? Math.floor(nowUnixSec) : Math.floor(Date.now() / 1000);
      if (isExpiredPdaLockCore(h, nowSec) || isExpiredPdaLockCore(lt, nowSec) || isExpiredPdaLockCore(proofObj, nowSec)) return false;
      const proofPid = nonEmptyStr(proofObj?.programId, proofObj?.lockerProgram, lt.programId, ctrlProg);
      const escrow = nonEmptyStr(proofObj?.escrowAccount, proofObj?.streamAccount, proofObj?.vaultAccount, lt.escrowAccount, lt.streamAccount);
      const hasEscrow = Boolean(escrow && escrow !== "11111111111111111111111111111111" && isValidSolanaAddress(escrow));
      const nonCancelBoth = (proofObj?.cancelableBySender === false || proofObj?.cancelable_by_sender === false || lt.cancelableBySender === false || lt.cancelable_by_sender === false) &&
        (proofObj?.cancelableByRecipient === false || proofObj?.cancelable_by_recipient === false || lt.cancelableByRecipient === false || lt.cancelable_by_recipient === false);
      const verifiedStream = Boolean(proofPid === ctrlProg && hasEscrow && (proofObj?.nonCancelable === true || nonCancelBoth));
      if (!verifiedStream) return false;
    }
    return true;
  }
  if (ownerAddr && VERIFIED_PROTOCOL_REGISTRY.signerPdas && Object.hasOwn(VERIFIED_PROTOCOL_REGISTRY.signerPdas, ownerAddr)) {
    return true;
  }
  return false;
}

function computeSpoofedPdaPct(holders) {
  const rawList = Array.isArray(holders?.topHolders) ? holders.topHolders : [];
  let spoofed = 0;
  for (const h of rawList) {
    if (h && typeof h === "object" && h.ownerType === "verified-protocol-pda" && !isRegistryVerifiedProtocolPdaCore(h)) {
      const p = Number(h.pct || 0);
      if (Number.isFinite(p) && p > 0) spoofed += p;
    }
  }
  return spoofed;
}

export function resolveEffectiveTop10Pct(holders) {
  if (!holders || typeof holders !== "object") return null;
  const clampPctOrFail = (v) => {
    if (typeof v !== "number" || !Number.isFinite(v) || v < 0) return null;
    // Allow tiny rounding sums (e.g. 100.01%) clamped to 100, but fail closed on gross corruption (>105%) or negatives
    if (v > 105) return null;
    return Math.min(100, v);
  };
  const rawList = Array.isArray(holders.topHolders) ? holders.topHolders : [];
  const hasSpoofedPda = rawList.some((h) => h && typeof h === "object" && h.ownerType === "verified-protocol-pda" && !isRegistryVerifiedProtocolPdaCore(h));
  const recomputedNonProtoTop10 = hasSpoofedPda
    ? Math.min(100, rawList.filter((h) => h && typeof h === "object" && !isRegistryVerifiedProtocolPdaCore(h)).slice(0, 10).reduce((s, h) => s + (Number(h.pct) || 0), 0))
    : null;
  let base = null;
  if (holders.ownerTop10Pct !== undefined && holders.ownerTop10Pct !== null) {
    base = clampPctOrFail(holders.ownerTop10Pct);
  } else if ((holders.verifiedProtocolVaultCount ?? 0) > 0 && holders.effectiveTop10Pct !== undefined && holders.effectiveTop10Pct !== null) {
    base = clampPctOrFail(holders.effectiveTop10Pct);
  } else if (holders.top10Pct !== undefined && holders.top10Pct !== null) {
    base = clampPctOrFail(holders.top10Pct);
  }
  if (recomputedNonProtoTop10 !== null) {
    return base === null ? recomputedNonProtoTop10 : Math.max(base, recomputedNonProtoTop10);
  }
  return base;
}

function isPinnedLstMintClean(mintInfo) {
  if (!mintInfo || typeof mintInfo !== "object") return false;
  if (!hasConsistentMintAddress(mintInfo)) return false;
  const mint = nonEmptyStr(mintInfo.mint, mintInfo.address) || "";
  if (!KNOWN_LST_MINTS.has(mint)) return false;
  if (isToken2022Mint(mintInfo) || mintInfo.freezeAuthority) return false;
  const prof = Object.hasOwn(PINNED_LST_MINT_PROFILES, mint) ? PINNED_LST_MINT_PROFILES[mint] : null;
  if (!prof) return !mintInfo.mintAuthority;
  if (mintInfo.mintAuthority) {
    return prof.mintAuthorities.includes(mintInfo.mintAuthority);
  }
  return true;
}

export function tierFromScore(score) {
  if (typeof score !== "number" || !Number.isFinite(score)) return "CRITICAL";
  const s = Math.max(0, Math.min(100, Math.round(score)));
  return s >= 70 ? "CRITICAL" : s >= 50 ? "HIGH" : s >= 30 ? "ELEVATED" : s >= 15 ? "MODERATE" : "LOW";
}

export function resolveNowUnixSec(nowUnixSec) {
  if (nowUnixSec != null && typeof nowUnixSec !== "boolean") {
    const n = Number(nowUnixSec);
    if (Number.isFinite(n)) return Math.floor(n);
  }
  return Math.floor(Date.now() / 1000);
}

/**
 * Deterministic ScaledUiAmount multiplier evaluation using explicit nowUnixSec + BigInt i64 comparison.
 * Closes E-3 / EV-20 wall-clock drift between Node and Browser.
 */
export function effectiveScaledMultiplier(scaled, nowUnixSec = null) {
  if (!scaled || typeof scaled !== "object") return 1;
  const effSec = resolveNowUnixSec(nowUnixSec);
  const tsRaw = scaled.newMultiplierEffectiveTimestamp;
  if (tsRaw != null && /^-?\d+$/.test(String(tsRaw))) {
    const tsBig = BigInt(String(tsRaw));
    if (BigInt(effSec) >= tsBig && typeof scaled.newMultiplier === "number" && Number.isFinite(scaled.newMultiplier)) {
      return scaled.newMultiplier;
    }
  }
  return typeof scaled.multiplier === "number" && Number.isFinite(scaled.multiplier) ? scaled.multiplier : 1;
}

/**
 * R-32 / EV-17: Fail-closed TransferHook trust verification (shared Node === Browser).
 * Immutability of a non-hook or malicious program (e.g. SPL Token program, TA-04) is NEVER benign;
 * non-executable accounts (e.g. USDC mint, TA-05) are NEVER immutable.
 */
export function evaluateTransferHookTrust({ mintInfo, transferHookProgram = null, trustedHookPrograms = null } = {}) {
  const ext = mintInfo?.extensionSummary || {};
  const hookId = resolveHookProgramId(mintInfo);
  if (!hookId) {
    return { active: false, trusted: false, untrusted: false, simulationVerified: false, reasons: [] };
  }
  const exts = Array.isArray(mintInfo?.extensions) ? mintInfo.extensions : [];
  const hookExts = findExtensionsByNameOrTypeId(exts, "TransferHook", 14);
  const hookAuth = nonEmptyStr(ext.transferHookAuthority, ...hookExts.map((e) => e?.data?.authority));
  const allowlist = trustedHookPrograms instanceof Map
    ? trustedHookPrograms
    : (Array.isArray(trustedHookPrograms) || trustedHookPrograms instanceof Set)
      ? new Map([...trustedHookPrograms].map((id) => [String(id), { name: String(id), requireExtraAccountMetaList: false }]))
      : AUDITED_TRANSFER_HOOK_PROGRAMS;
  const entry = allowlist.get(hookId) || null;
  const meta = transferHookProgram?.extraAccountMetaList ?? null;

  const reasons = [];
  if (!transferHookProgram || Boolean(transferHookProgram.error)) {
    reasons.push("hook-unverified");
  } else {
    if (transferHookProgram.programId && transferHookProgram.programId !== hookId) {
      reasons.push("hook-program-mismatch");
    }
    if (transferHookProgram.executable !== true) {
      reasons.push("hook-not-executable");
    }
    if (transferHookProgram.loaderType !== undefined && transferHookProgram.loaderType !== null && !VALID_TRANSFER_HOOK_LOADERS.has(transferHookProgram.loaderType)) {
      reasons.push("hook-invalid-loader");
    }
    if (transferHookProgram.upgradeAuthority != null) {
      reasons.push("hook-upgradeable");
    }
    if (transferHookProgram.immutable !== true || transferHookProgram.isUpgradeable === true) {
      reasons.push(transferHookProgram.immutable === false ? "hook-upgradeable" : "hook-immutability-unverified");
    }
  }
  if (hookAuth != null) {
    reasons.push("hook-authority-mutable");
  }
  if (!entry) {
    reasons.push("hook-not-allowlisted");
  }
  if (meta) {
    if (meta.decodeError) reasons.push("hook-extra-meta-decode-error");
    if ((meta.signerCount ?? 0) > 0) reasons.push("hook-extra-meta-signer-required");
    if (meta.exists === true && meta.ownerMatchesHook === false) reasons.push("hook-extra-meta-owner-mismatch");
    if (meta.exists === true && meta.executeEntryFound === false) reasons.push("hook-extra-meta-missing-execute");
    if (entry?.requireExtraAccountMetaList === true && meta.exists !== true) reasons.push("hook-extra-meta-uninitialized");
  } else if (entry?.requireExtraAccountMetaList === true) {
    reasons.push("hook-extra-meta-uninitialized");
  }

  const simulationVerified = Boolean(
    transferHookProgram?.transferSimulation?.passed === true &&
    (!transferHookProgram.transferSimulation.programId || transferHookProgram.transferSimulation.programId === hookId)
  );
  const untrusted = reasons.length > 0;
  return {
    active: true,
    programId: hookId,
    trusted: !untrusted,
    untrusted,
    simulationVerified,
    reasons
  };
}

/**
 * R-01 + R-25 / EV-08 + GUARD-1: Unified Authority-Liveness Matrix (ALM) across SPL Token AND Token-2022.
 * Evaluates base mintAuthority & freezeAuthority alongside all Token-2022 control & Group/Member authorities
 * with strict scoped pinned exemptions (Regulated issuers, LST stake-pool mint-only, pinned ORCA/JLP governance).
 */
export function evaluateLatentControl(mintInfo, { jupiterMeta = null } = {}) {
  const consistentAddr = hasConsistentMintAddress(mintInfo);
  const mint = consistentAddr ? (nonEmptyStr(mintInfo?.mint, mintInfo?.address) || "") : "";
  const isWsol = isCleanNativeWsol(mintInfo);
  const issuer = classifyRegulatedIssuer(mintInfo, { jupiterMeta });
  const isToken2022 = isToken2022Mint(mintInfo);
  const ext = mintInfo?.extensionSummary || {};
  const exts = Array.isArray(mintInfo?.extensions) ? mintInfo.extensions : [];
  const findAll = (name, tid) => findExtensionsByNameOrTypeId(exts, name, tid);

  const feeExts = findAll("TransferFeeConfig", 1);
  const pauseExts = findAll("Pausable", 26);
  const scaleExts = findAll("ScaledUiAmount", 25);
  const hookExts = findAll("TransferHook", 14);
  const closeExts = findAll("MintCloseAuthority", 3);
  const burnExts = findAll("PermissionedBurn", 28);
  const intExts = findAll("InterestBearingConfig", 10);
  const confExts = findAll("ConfidentialTransferMint", 4);
  const confFeeExts = findAll("ConfidentialTransferFeeConfig", 16);
  const groupPtrExts = findAll("GroupPointer", 20);
  const groupMemberPtrExts = findAll("GroupMemberPointer", 22);
  const tokenGroupExts = findAll("TokenGroup", 21);
  const tokenGroupMemberExts = findAll("TokenGroupMember", 23);
  const metaPtrExts = findAll("MetadataPointer", 18);
  const tokenMetaExts = findAll("TokenMetadata", 19);

  const metaPtrExternal = Boolean(
    ext.metadataPointer?.isExternal ||
    (ext.metadataPointer?.metadataAddress && mint && ext.metadataPointer.metadataAddress !== mint) ||
    metaPtrExts.some((e) => e?.data?.metadataAddress && mint && e.data.metadataAddress !== mint)
  );
  const groupPtrExternal = Boolean(
    ext.groupPointer?.isExternal ||
    (ext.groupPointer?.groupAddress && mint && ext.groupPointer.groupAddress !== mint) ||
    groupPtrExts.some((e) => e?.data?.groupAddress && mint && e.data.groupAddress !== mint)
  );
  const groupMemberPtrExternal = Boolean(
    ext.groupMemberPointer?.isExternal ||
    (ext.groupMemberPointer?.memberAddress && mint && ext.groupMemberPointer.memberAddress !== mint) ||
    groupMemberPtrExts.some((e) => e?.data?.memberAddress && mint && e.data.memberAddress !== mint)
  );

  const t22Latent = resolveT22Flags(mintInfo);
  const bits = {
    mint: Boolean(mintInfo?.mintAuthority),
    freeze: Boolean(mintInfo?.freezeAuthority),
    permDel: Boolean(isToken2022 && t22Latent.permanentDelegate),
    fee: Boolean(isToken2022 && nonEmptyStr(ext.transferFeeConfigAuthority, ...feeExts.map((e) => e?.data?.transferFeeConfigAuthority))),
    pause: Boolean(isToken2022 && nonEmptyStr(ext.pausableAuthority, ...pauseExts.map((e) => e?.data?.authority))),
    scale: Boolean(isToken2022 && nonEmptyStr(ext.scaledUiAmount?.authority, ...scaleExts.map((e) => e?.data?.authority))),
    hookProgram: Boolean(isToken2022 && nonEmptyStr(ext.transferHookProgram, ...hookExts.map((e) => e?.data?.programId))),
    hookAuth: Boolean(isToken2022 && nonEmptyStr(ext.transferHookAuthority, ...hookExts.map((e) => e?.data?.authority))),
    permBurn: Boolean(isToken2022 && nonEmptyStr(ext.permissionedBurnAuthority, ...burnExts.map((e) => e?.data?.authority))),
    interest: Boolean(isToken2022 && nonEmptyStr(ext.interestBearing?.rateAuthority, ...intExts.map((e) => e?.data?.rateAuthority))),
    confAuth: Boolean(isToken2022 && nonEmptyStr(ext.confidentialTransfer?.authority, ext.confidentialTransfer?.feeAuthority, ...confExts.map((e) => e?.data?.authority), ...confFeeExts.map((e) => e?.data?.authority))),
    close: Boolean(isToken2022 && nonEmptyStr(ext.mintCloseAuthority, ...closeExts.map((e) => e?.data?.closeAuthority))),
    groupPtr: Boolean(isToken2022 && (nonEmptyStr(ext.groupPointer?.authority, ...groupPtrExts.map((e) => e?.data?.authority)) || groupPtrExternal)),
    groupMemberPtr: Boolean(isToken2022 && (nonEmptyStr(ext.groupMemberPointer?.authority, ...groupMemberPtrExts.map((e) => e?.data?.authority)) || groupMemberPtrExternal || ext.tokenGroupMember || tokenGroupMemberExts.length > 0)),
    groupUpdate: Boolean(isToken2022 && nonEmptyStr(ext.tokenGroup?.updateAuthority, ...tokenGroupExts.map((e) => e?.data?.updateAuthority))),
    metadataPtr: Boolean(isToken2022 && (metaPtrExternal || nonEmptyStr(ext.metadataPointer?.authority, ...metaPtrExts.map((e) => e?.data?.authority)))),
    metadataUpdate: Boolean(isToken2022 && nonEmptyStr(ext.inlineMetadata?.updateAuthority, ext.tokenMetadata?.updateAuthority, ...tokenMetaExts.map((e) => e?.data?.updateAuthority)))
  };

  const T22_LATENT_KEYS = ["fee", "pause", "scale", "hookAuth", "close", "permBurn", "interest", "confAuth", "groupPtr", "groupMemberPtr", "groupUpdate", "metadataPtr", "metadataUpdate"];
  const HIGH_CONTROL_KEYS = ["permDel", "freeze", "pause", "hookProgram", "hookAuth", "permBurn", "confAuth", "mint", "fee", "scale", "interest"];

  const activeKeys = Object.keys(bits).filter((k) => bits[k]);
  const t22ActiveKeys = T22_LATENT_KEYS.filter((k) => bits[k]);

  // Scoped exemptions (never address-only bypass on forged T22 payloads or alien LST mintAuthority!)
  const isKnownLstClean = Boolean(isPinnedLstMintClean(mintInfo) && !isToken2022 && !bits.freeze && t22ActiveKeys.length === 0);
  const protoProfile = Object.hasOwn(PINNED_PROTOCOL_MINT_PROFILES, mint) ? PINNED_PROTOCOL_MINT_PROFILES[mint] : null;
  const isPinnedProtoFreezeMatch = Boolean(
    protoProfile?.freezeAuthority && bits.freeze && mintInfo?.freezeAuthority === protoProfile.freezeAuthority
  );
  const isPinnedProtoMint = Boolean(
    protoProfile &&
    !isToken2022 &&
    bits.mint &&
    Boolean(protoProfile.mintAuthority) &&
    mintInfo?.mintAuthority === protoProfile.mintAuthority &&
    t22ActiveKeys.length === 0 &&
    (protoProfile.freezeAuthority ? (!bits.freeze || isPinnedProtoFreezeMatch) : !bits.freeze)
  );

  const exemptKeys = new Set();
  if (issuer.isRegulatedIssuer) {
    for (const k of activeKeys) exemptKeys.add(k);
  } else if (isKnownLstClean) {
    exemptKeys.add("mint");
  } else if (isPinnedProtoMint && isPinnedProtoFreezeMatch) {
    exemptKeys.add("freeze");
  }

  const effectiveKeys = activeKeys.filter((k) => !exemptKeys.has(k));
  const effectiveT22Keys = t22ActiveKeys.filter((k) => !exemptKeys.has(k));
  const highControlKeys = HIGH_CONTROL_KEYS.filter((k) => bits[k] && !exemptKeys.has(k));

  const soloHardBlockKeys = [];
  if (!isWsol && !issuer.isRegulatedIssuer) {
    if (bits.permDel && !exemptKeys.has("permDel")) soloHardBlockKeys.push("permDel");
    if (bits.freeze && !exemptKeys.has("freeze")) soloHardBlockKeys.push("freeze");
    if (bits.mint && !exemptKeys.has("mint") && !isPinnedProtoMint) soloHardBlockKeys.push("mint");
  }

  // Weighted score strictly for Token-2022 dormant extension authorities (avoids double-counting mint/freeze/permDel)
  const t22Weights = {
    fee: 4, pause: 5, scale: 3, hookAuth: 4, permBurn: 4,
    interest: 2, confAuth: 3, close: 2, groupPtr: 3, groupMemberPtr: 3, groupUpdate: 3, metadataPtr: 3, metadataUpdate: 3
  };
  let weighted = 0;
  for (const k of effectiveT22Keys) weighted += (t22Weights[k] || 2);

  const pairHardBlock = !isWsol && !issuer.isRegulatedIssuer && highControlKeys.length >= 2;
  const t22TripleHardBlock = !isWsol && !issuer.isRegulatedIssuer && effectiveT22Keys.length >= 3;
  const hardBlock = !isWsol && !issuer.isRegulatedIssuer && (soloHardBlockKeys.length > 0 || pairHardBlock || t22TripleHardBlock);
  const limitFloor = !isWsol && !issuer.isRegulatedIssuer && !hardBlock && (effectiveKeys.length >= 1);

  return {
    bits,
    activeKeys,
    effectiveKeys,
    highControlKeys,
    soloHardBlockKeys,
    // Backward-compatible count = number of T22 latent authorities when T22, else effective base count
    count: isToken2022 ? t22ActiveKeys.length : effectiveKeys.length,
    effectiveCount: effectiveKeys.length,
    highControlCount: highControlKeys.length,
    t22ExtCount: effectiveT22Keys.length,
    weighted,
    exempt: Boolean(isWsol || issuer.isRegulatedIssuer || isKnownLstClean),
    pinnedProtocolMintOnly: isPinnedProtoMint,
    pairHardBlock,
    hardBlock,
    limitFloor
  };
}

/**
 * R-02: Compute active and pending fee ceilings monotonically from TransferFeeConfig & transferFeeSchedule.
 */
export function feeCeilingBps(mintInfo) {
  const ext = mintInfo?.extensionSummary || {};
  const sched = ext.transferFeeSchedule || null;
  const exts = Array.isArray(mintInfo?.extensions) ? mintInfo.extensions : [];
  const allFeeExts = exts.filter((e) => e && typeof e === "object" && (e.name === "TransferFeeConfig" || e.typeId === 1));
  if (allFeeExts.length > 1 || allFeeExts.some((e) => Boolean(e.decodeError))) {
    return { feeNow: 10000, feeNext: 10000, ceiling: 10000, olderBps: 10000, newerBps: 10000 };
  }
  const feeData = allFeeExts[0]?.data || null;
  const cleanBps = (v, fb = 0) => {
    if (v === undefined || v === null || v === "") return fb;
    if (typeof v === "boolean") return 10000;
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? Math.min(10000, n) : 10000;
  };
  const olderBps = Math.max(cleanBps(sched?.olderBasisPoints, 0), cleanBps(feeData?.olderTransferFee?.transferFeeBasisPoints, 0));
  const newerBps = Math.max(cleanBps(sched?.newerBasisPoints, 0), cleanBps(feeData?.newerTransferFee?.transferFeeBasisPoints, 0));
  const activeRaw = Math.max(cleanBps(ext.transferFeeBps, 0), cleanBps(feeData?.activeBasisPoints, 0));
  const isUint = (x) => x !== null && x !== undefined && /^\d+$/.test(String(x));
  const curEp = sched?.currentEpoch ?? null;
  const newerEp = sched?.newerEpoch ?? feeData?.newerTransferFee?.epoch ?? null;
  const validEpochs = isUint(curEp) && isUint(newerEp);
  const epochPending = validEpochs && BigInt(String(curEp)) < BigInt(String(newerEp));
  const epochActiveConfirmed = Boolean(sched?.epochKnown === true && validEpochs && !epochPending);
  let feeNow = epochActiveConfirmed
    ? Math.max(cleanBps(sched.effectiveBasisPoints, activeRaw), newerBps)
    : (sched?.epochKnown === true && validEpochs && epochPending
        ? Math.max(olderBps, cleanBps(sched.effectiveBasisPoints, olderBps))
        : activeRaw);
  let feeNext = 0;
  if (sched) {
    if (sched.pendingIncrease === true || sched.pendingIncrease === null || sched.epochKnown !== true || !validEpochs || epochPending) {
      feeNext = Math.max(olderBps, newerBps);
    }
  } else if (feeData?.newerTransferFee || feeData?.olderTransferFee) {
    feeNow = Math.max(feeNow, olderBps);
    feeNext = Math.max(olderBps, newerBps);
  }
  const ceiling = Math.max(feeNow, feeNext);
  return { feeNow, feeNext, ceiling, olderBps, newerBps };
}

function isCanonicalBlueChipClean(mintInfo, issuer, latent) {
  if (isCleanNativeWsol(mintInfo)) return true;
  if (!hasConsistentMintAddress(mintInfo)) return false;
  const mint = nonEmptyStr(mintInfo?.mint, mintInfo?.address) || "";
  if (issuer?.isPinnedRegulated) return true;
  if (KNOWN_LST_MINTS.has(mint)) {
    return Boolean(isPinnedLstMintClean(mintInfo) && !latent?.hardBlock);
  }
  if (REGULATED_STABLECOIN_MINTS.has(mint) || REGULATED_RWA_MINTS.has(mint)) {
    return false;
  }
  if (KNOWN_CANONICAL_VERIFIED.has(mint)) {
    return Boolean(
      !isToken2022Mint(mintInfo) &&
      ((!mintInfo?.mintAuthority && !mintInfo?.freezeAuthority && !latent?.hardBlock && !latent?.limitFloor) ||
        Boolean(latent?.pinnedProtocolMintOnly))
    );
  }
  return false;
}

function isLpSafetyExempt({ mintInfo, pools, jupiterMeta, issuer, latent, lpNorm }) {
  if (isCleanNativeWsol(mintInfo)) return true;
  // Explicit verified single-entity LP custody (>=80% single holder & >20% unlocked) overrides blue-chip exemption (TA-03 / TA-07 + EX09 V5)
  if (lpNorm && !lpNorm.isAggregateOnly && lpNorm.top1LpPct >= 80 && lpNorm.unlockedPct > 20) {
    return false;
  }
  if (isCanonicalBlueChipClean(mintInfo, issuer, latent)) {
    return true;
  }
  // LP-01: Missing or unknown LP safety on non-canonical mints is NEVER exempted!
  if (!lpNorm || lpNorm.status === "unknown") {
    return false;
  }
  // Proven fungible unlocked LP (>20% unlocked) OR unverified CLMM position-NFT custody on non-canonical mints is NEVER exempted by age/multi-pool!
  if (lpNorm.unlockedPct > 20 || lpNorm.status === "clmm-nft-unverified") {
    return false;
  }
  const rawAge = pools?.deepPoolAgeDays !== undefined ? pools.deepPoolAgeDays : pools?.tokenAgeDays;
  const ageDays = typeof rawAge === "number" && Number.isFinite(rawAge) ? rawAge : null;
  const topLiq = posFinOrZero(pools?.topPoolLiquidityUsd);
  const totalLiq = posFinOrZero(pools?.majorQuoteLiquidityUsd ?? pools?.totalLiquidityUsd);
  const poolCount = posFinOrZero(pools?.poolCount);
  const majorCount = pools?.majorQuoteNonDustPoolCount !== undefined
    ? posFinOrZero(pools.majorQuoteNonDustPoolCount)
    : (pools?.majorQuotePoolCount !== undefined ? posFinOrZero(pools.majorQuotePoolCount) : poolCount);
  const volProv = evaluateVolumeProvenance(pools, mintInfo);
  const isCleanMultiPool = Boolean(
    jupiterMeta?.isVerified === true &&
    ageDays !== null && ageDays >= 90 &&
    totalLiq >= 500_000 && topLiq >= 250_000 && poolCount >= 3 && majorCount >= 2 &&
    !volProv.isVolumeUnproven &&
    !mintInfo?.mintAuthority && !mintInfo?.freezeAuthority &&
    !latent?.hardBlock && !latent?.limitFloor
  );
  return isCleanMultiPool;
}

/**
 * Multi-factor organic established market predicate (replaces EV-02 single-signal tokenAgeDays >= 30).
 * ONLY softens concentration-extreme-young & unverified-pda-young; NEVER exempts LP withdrawability,
 * CABAL_ALERT, or volume-unproven!
 */
export function evaluateSybilSplit({ holders, effTop10 = null, mintInfo, issuer, latent }) {
  if (!holders || typeof holders !== "object") {
    return { detected: false, extTop20: null, extTop25: null, extTop50: null, splitPct: 0, walletCount: 0 };
  }
  const isCanonicalClean = isCanonicalBlueChipClean(mintInfo, issuer, latent);
  if (isCanonicalClean || issuer?.isRegulatedIssuer || isCleanNativeWsol(mintInfo)) {
    return { detected: false, extTop20: null, extTop25: null, extTop50: null, splitPct: 0, walletCount: 0 };
  }
  const finNonNegPct = (v) => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 105;
  const maxFin = (a, b) => {
    const aOk = finNonNegPct(a);
    const bOk = finNonNegPct(b);
    if (aOk && bOk) return Math.max(a, b);
    return aOk ? a : (bOk ? b : null);
  };
  const rawList = Array.isArray(holders.topHolders) ? holders.topHolders : [];
  const nonProtoList = rawList.filter((h) => h && typeof h === "object" && !isRegistryVerifiedProtocolPdaCore(h));
  const listTop20 = rawList.length >= 15 ? nonProtoList.slice(0, 20).reduce((s, h) => s + (Number(h.pct) || 0), 0) : null;
  const listTop25 = rawList.length >= 20 ? nonProtoList.slice(0, 25).reduce((s, h) => s + (Number(h.pct) || 0), 0) : null;
  const listTop50 = rawList.length >= 30 ? nonProtoList.slice(0, 50).reduce((s, h) => s + (Number(h.pct) || 0), 0) : null;
  const extTop20 = maxFin(holders.top20Pct, listTop20);
  const extTop25 = maxFin(holders.top25Pct, listTop25);
  const extTop50 = maxFin(holders.top50Pct, listTop50);
  const inspectedCount = Math.max(Number(holders.inspectedHolderCount || 0) || 0, rawList.length);
  const pct = typeof effTop10 === "number" && Number.isFinite(effTop10) ? effTop10 : (resolveEffectiveTop10Pct(holders) ?? 0);
  const nonProtoPcts = nonProtoList.map((h) => Number(h.pct || 0)).filter((p) => Number.isFinite(p) && p > 0);

  // 1) Mid-sized Sybil wallets (>= 0.75% up to 6.0%, >= 12 wallets summing >= 35%)
  const flatMidWallets = nonProtoPcts.filter((p) => p >= 0.75 && p <= 6.0);
  const flatMidSum = flatMidWallets.reduce((s, p) => s + p, 0);
  const midBandHit = flatMidWallets.length >= 12 && flatMidSum >= 35;

  // 2) Sliding-window equal-bucket cluster (>= 12 consecutive wallets >= 0.5%, tight uniformity <= 35%, sum >= 15%)
  let slidingClusterHit = false;
  let slidingClusterSum = 0;
  if (nonProtoPcts.length >= 12) {
    const sortedDesc = [...nonProtoPcts].sort((a, b) => b - a);
    for (let i = 0; i <= sortedDesc.length - 12; i++) {
      const win = sortedDesc.slice(i, i + 12);
      const wMin = win[win.length - 1];
      const wMax = win[0];
      if (wMin >= 0.5 && wMax <= 8.0 && (wMax - wMin) / Math.max(wMin, 0.01) <= 0.35) {
        const wSum = win.reduce((s, p) => s + p, 0);
        if (wSum >= 15) {
          slidingClusterHit = true;
          slidingClusterSum = Math.max(slidingClusterSum, wSum);
          break;
        }
      }
    }
  }

  // 3) Flat boxcar top-20 decay check (20-account RPC ceiling)
  const sortedTop = [...nonProtoPcts].sort((a, b) => b - a);
  const boxcarTop20 = Boolean(
    sortedTop.length >= 18 &&
    (listTop20 ?? 0) >= 18 &&
    sortedTop[0] > 0 &&
    (sortedTop[17] / sortedTop[0]) >= 0.55
  );

  // 4) Broadened top-10 plateau (catches 40x2.4%, 40x1.4%, 50x1.2% even with only 10 wallets visible)
  const top10Slice = sortedTop.slice(0, 10);
  const t10Min = top10Slice.length === 10 ? top10Slice[9] : 0;
  const t10Max = top10Slice.length === 10 ? top10Slice[0] : 0;
  const flatTop10Plateau = Boolean(
    top10Slice.length === 10 &&
    t10Min >= 1.0 &&
    t10Max <= 5.0 &&
    (t10Max - t10Min) / Math.max(t10Min, 0.01) <= 0.35 &&
    pct >= 12
  );

  // 5) LP-04: Cumulative non-uniform split detection (catches skewed whale-head + uniform-tail splits like 4x8.5% + 30x1.0% = 64%)
  const totalNonProtoSum = nonProtoPcts.reduce((s, p) => s + p, 0);
  const midTailWallets = nonProtoPcts.filter((p) => p >= 0.5 && p <= 10.0);
  const midTailSum = midTailWallets.reduce((s, p) => s + p, 0);
  let uniformTailHit = false;
  if (sortedTop.length >= 15 && totalNonProtoSum >= 45) {
    for (let i = 0; i <= sortedTop.length - 15; i++) {
      const win = sortedTop.slice(i, i + 15);
      const wMin = win[win.length - 1];
      const wMax = win[0];
      if (wMin >= 0.5 && wMax <= 6.0 && (wMax - wMin) / Math.max(wMin, 0.01) <= 0.35) {
        uniformTailHit = true;
        break;
      }
    }
  }
  const nonUniformSplitHit = Boolean(
    (midTailWallets.length >= 20 && midTailSum >= 50) ||
    uniformTailHit
  );
  const broadTailHit = Boolean(
    (extTop25 !== null && extTop25 >= 55 && inspectedCount >= 25) ||
    (extTop50 !== null && extTop50 >= 60 && inspectedCount >= 30)
  );

  const detected = Boolean(
    (extTop20 !== null && extTop20 >= 55) ||
    (extTop25 !== null && extTop25 >= 60) ||
    (extTop50 !== null && extTop50 >= 65) ||
    midBandHit ||
    slidingClusterHit ||
    boxcarTop20 ||
    flatTop10Plateau ||
    nonUniformSplitHit ||
    broadTailHit
  );
  const splitPct = Math.max(extTop25 ?? 0, extTop20 ?? 0, extTop50 ?? 0, flatMidSum, slidingClusterSum, midTailSum, totalNonProtoSum, pct);
  return {
    detected,
    nonUniformSplitHit,
    broadTailHit,
    extTop20,
    extTop25,
    extTop50,
    splitPct,
    walletCount: Math.max(inspectedCount, flatMidWallets.length, midTailWallets.length, 10)
  };
}

function evaluateBirdeyeWashSignal(birdeye = null, washMetrics = null) {
  const wm = (washMetrics && typeof washMetrics === "object")
    ? washMetrics
    : (birdeye?.washMetrics && typeof birdeye.washMetrics === "object" ? birdeye.washMetrics : null);
  if (!wm) {
    return { available: false, suspectWash: false, elevatedWash: false, washBotCount: null, top5VolumeSharePct: null, buySellVolumeSkewPct: null, volPerUniqueWalletUsd: null, uniqueWallet24h: null, reasons: [] };
  }
  const finNum = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const washBotCount = finNum(wm.washBotCount);
  const top5Share = finNum(wm.top5VolumeSharePct);
  const skew = finNum(wm.buySellVolumeSkewPct);
  const volPerWallet = finNum(wm.volPerUniqueWalletUsd);
  const uniqWallets = finNum(wm.uniqueWallet24h);
  const reasons = [];
  let suspectWash = false;
  let elevatedWash = false;
  if (washBotCount !== null && washBotCount >= 1) {
    reasons.push(`${washBotCount} Birdeye wash-churn bot(s)`);
    elevatedWash = true;
    if (washBotCount >= 2 || (top5Share !== null && top5Share >= 80)) suspectWash = true;
  }
  if (top5Share !== null && top5Share >= 80) {
    reasons.push(`top-5 traders = ${top5Share}% of 24h volume`);
    suspectWash = true;
  } else if (top5Share !== null && top5Share > 50) {
    reasons.push(`top-5 traders = ${top5Share}% of 24h volume`);
    elevatedWash = true;
  }
  if (volPerWallet !== null && volPerWallet >= 100_000 && uniqWallets !== null && uniqWallets > 0 && uniqWallets <= 25) {
    reasons.push(`$${Math.round(volPerWallet)}/unique wallet across ${uniqWallets} wallets`);
    suspectWash = true;
  }
  if (skew !== null && skew >= 90) {
    reasons.push(`${skew}% one-sided 24h volume skew`);
    elevatedWash = true;
  }
  return {
    available: true,
    suspectWash,
    elevatedWash,
    washBotCount,
    top5VolumeSharePct: top5Share,
    buySellVolumeSkewPct: skew,
    volPerUniqueWalletUsd: volPerWallet,
    uniqueWallet24h: uniqWallets,
    reasons
  };
}

export function isEstablishedOrganicMarket({ mintInfo, pools, jupiterMeta, issuer, latent, lpNorm, slipMetrics, walletClusters, birdeye = null, washMetrics = null }) {
  if (isCleanNativeWsol(mintInfo)) return true;

  // Hard structural disqualifiers apply even to canonical mints
  if (walletClusters?.verdict === "CABAL_ALERT") return false;
  if (lpNorm && lpNorm.unlockedPct > 20 && !lpNorm.isAggregateOnly && (lpNorm.top1LpPct >= 50 || lpNorm.top3LpPct >= 70 || lpNorm.top5LpPct >= 80)) {
    return false;
  }
  // W5-13 #6: Canonical / pinned regulated / clean LST / pinned governance mints remain established even on holiday/weekend volume dips
  // (deriveExecutionVerdict still enforces volume-unproven LIMIT floor unconditionally; CABAL_ALERT & concentrated unlocked LP remain above!)
  if (isCanonicalBlueChipClean(mintInfo, issuer, latent)) {
    return true;
  }

  // W6 + LP-01 + LP-08: Non-canonical markets MUST be Jupiter-verified, have verified LP (not unknown / >20% unlocked), and no Birdeye suspect wash ring!
  if (jupiterMeta?.isVerified !== true) return false;
  if (lpNorm && (lpNorm.status === "unknown" || lpNorm.unlockedPct > 20)) return false;
  if (evaluateBirdeyeWashSignal(birdeye, washMetrics).suspectWash) return false;

  const volProv = evaluateVolumeProvenance(pools, mintInfo);
  if (!volProv.hasVolumeTelemetry || volProv.isVolumeUnproven) return false;
  if (!issuer?.isPinnedRegulated && slipMetrics?.effective10kRoundTripBps !== null && slipMetrics?.effective10kRoundTripBps >= 1500) {
    return false;
  }

  // Non-canonical adverse signals (fail-closed if slippage telemetry is missing!)
  if (walletClusters?.verdict === "COORDINATED_OBSERVATION") return false;
  if (slipMetrics?.liveQuoteFailed || slipMetrics?.quoteAnomaly) return false;
  if (typeof slipMetrics?.effective10kRoundTripBps !== "number" || !Number.isFinite(slipMetrics.effective10kRoundTripBps)) return false;
  if (slipMetrics.effective10kRoundTripBps >= 500) return false;

  // Non-canonical organic market requires multi-factor depth + age + multi-pool + non-dust organic major-quote volume + clean authorities
  if (mintInfo?.mintAuthority || mintInfo?.freezeAuthority || latent?.hardBlock || latent?.limitFloor) return false;
  const topPoolsArr = Array.isArray(pools?.topPools) ? pools.topPools.filter((p) => p && typeof p === "object") : [];
  const selfMintForPool = nonEmptyStr(mintInfo?.mint, mintInfo?.address) || null;
  const isMajorPool = (p) => {
    if (p.isMajorQuote === false) return false;
    if (p.isMajorQuote === true) return true;
    const bAddr = p.baseToken?.address || p.baseAddress || p.baseMint || null;
    const qAddr = p.quoteToken?.address || p.quoteAddress || p.quoteMint || null;
    const other = selfMintForPool && bAddr === selfMintForPool ? qAddr : (selfMintForPool && qAddr === selfMintForPool ? bAddr : (qAddr || bAddr));
    return Boolean(other && MAJOR_QUOTE_MINTS.has(other));
  };
  const majorTopPools = topPoolsArr.filter(isMajorPool);
  const nonDustMajorTopPools = majorTopPools.filter((p) => posFinOrZero(p.liquidityUsd) >= 5_000);
  const nowMsEst = Date.now();
  const poolAgeDaysOf = (p) => {
    const rawTs = Number(p?.pairCreatedAt);
    if (!Number.isFinite(rawTs) || rawTs <= 0) return null;
    const ms = rawTs > 1e12 ? rawTs : rawTs * 1000;
    if (ms < 1_500_000_000_000 || ms > nowMsEst + 60_000) return null;
    return Math.max(0, (nowMsEst - ms) / 86_400_000);
  };
  let derivedDeepAge = undefined;
  let derivedTopAge = undefined;
  if (majorTopPools.length > 0 && (pools?.deepPoolAgeDays === undefined || pools?.majorTopPoolAgeDays === undefined)) {
    const sortedMajor = [...majorTopPools].sort((a, b) => posFinOrZero(b.liquidityUsd) - posFinOrZero(a.liquidityUsd));
    const deepCandidates = sortedMajor.filter((p) => posFinOrZero(p.liquidityUsd) >= 50_000);
    if (deepCandidates.some((p) => p.pairCreatedAt !== undefined)) {
      const ages = deepCandidates.map(poolAgeDaysOf).filter((a) => a !== null);
      derivedDeepAge = ages.length > 0 ? Math.max(...ages) : null;
    }
    if (sortedMajor[0] && sortedMajor[0].pairCreatedAt !== undefined) {
      derivedTopAge = poolAgeDaysOf(sortedMajor[0]);
    }
  }
  const rawAge = pools?.deepPoolAgeDays !== undefined ? pools.deepPoolAgeDays : (derivedDeepAge !== undefined ? derivedDeepAge : pools?.tokenAgeDays);
  const ageDays = typeof rawAge === "number" && Number.isFinite(rawAge) ? rawAge : null;
  const rawTopAge = pools?.majorTopPoolAgeDays !== undefined ? pools.majorTopPoolAgeDays : derivedTopAge;
  if (rawTopAge === null) return false;
  const topAge = typeof rawTopAge === "number" && Number.isFinite(rawTopAge) ? rawTopAge : null;
  if (topAge !== null && topAge < 90) return false;

  const effTotalLiq = pools?.majorQuoteLiquidityUsd !== undefined
    ? posFinOrZero(pools.majorQuoteLiquidityUsd)
    : (topPoolsArr.length > 0 ? majorTopPools.reduce((s, p) => s + posFinOrZero(p.liquidityUsd), 0) : posFinOrZero(pools?.totalLiquidityUsd));
  const topLiq = posFinOrZero(pools?.topPoolLiquidityUsd);
  const poolCount = posFinOrZero(pools?.poolCount);
  const majorNonDustCount = pools?.majorQuoteNonDustPoolCount !== undefined
    ? posFinOrZero(pools.majorQuoteNonDustPoolCount)
    : (topPoolsArr.length > 0 ? nonDustMajorTopPools.length : (pools?.majorQuotePoolCount !== undefined ? posFinOrZero(pools.majorQuotePoolCount) : poolCount));
  const nonDustMajorVol = topPoolsArr.length > 0
    ? nonDustMajorTopPools.reduce((s, p) => s + posFinOrZero(p.volume24hUsd), 0)
    : null;
  const effVol24h = typeof pools?.deepPoolVolume24hUsd === "number" && Number.isFinite(pools.deepPoolVolume24hUsd)
    ? pools.deepPoolVolume24hUsd
    : (nonDustMajorVol !== null
        ? nonDustMajorVol
        : (typeof pools?.majorPoolVolume24hUsd === "number" && Number.isFinite(pools.majorPoolVolume24hUsd)
            ? pools.majorPoolVolume24hUsd
            : volProv.totalVolume24hUsd));
  const volOk = Number.isFinite(effVol24h) && effVol24h >= 25_000;

  return Boolean(
    ageDays !== null && ageDays >= 90 &&
    topLiq >= 250_000 &&
    effTotalLiq >= 500_000 &&
    poolCount >= 3 &&
    majorNonDustCount >= 2 &&
    volOk
  );
}

export function computeExecutionRisk({
  mintInfo,
  holders,
  pools,
  slippage,
  jupiterMeta,
  transferHookProgram = null,
  lpSafety = null,
  walletClusters = null,
  birdeye = null,
  washMetrics = null,
  trustedHookPrograms = null,
  nowUnixSec = null,
  authorityAccounts = null,
  previousAuthoritySnapshot = null
}) {
  // E-6 parity: identical fail-closed TypeError on null/missing mintInfo or pools in both Node and Browser
  if (!mintInfo || typeof mintInfo !== "object") {
    throw new TypeError("computeExecutionRisk requires a valid mintInfo object");
  }
  if (!pools || typeof pools !== "object") {
    throw new TypeError("computeExecutionRisk requires a valid pools object");
  }

  const effectiveNowSec = resolveNowUnixSec(nowUnixSec);
  const nowBig = BigInt(effectiveNowSec);
  const factors = [];
  let score = 0;

  const issuer = classifyRegulatedIssuer(mintInfo, { jupiterMeta });
  const isRegulatedStable = issuer.isRegulatedStable;
  const isRegulatedRwa = issuer.isRegulatedRwa;
  const isRegulatedIssuer = issuer.isRegulatedIssuer;
  const isWsol = isCleanNativeWsol(mintInfo);
  const mintAddr = hasConsistentMintAddress(mintInfo) ? (nonEmptyStr(mintInfo.mint, mintInfo.address) || "") : "";
  const isKnownLst = isPinnedLstMintClean(mintInfo);
  const latent = evaluateLatentControl(mintInfo, { jupiterMeta });
  const hookTrust = evaluateTransferHookTrust({ mintInfo, transferHookProgram, trustedHookPrograms });

  const addFactor = (id, severity, points, title, detail) => {
    score += points;
    factors.push({ id, severity, points, title, detail });
  };

  // 1. Mint Authority
  if (mintInfo.mintAuthority) {
    if (isRegulatedIssuer) {
      addFactor(
        "mint-authority-regulated",
        "medium",
        isRegulatedRwa ? 5 : 7,
        isRegulatedRwa ? "Active Mint Authority (Regulated RWA Issuer)" : "Active Mint Authority (Regulated Issuer)",
        isRegulatedRwa
          ? `Mint authority ${safeAuthPrefix(mintInfo.mintAuthority)}... can mint/redeem tokenized-equity supply (expected for regulated Backed xStocks RWA, still carries issuer custody risk).`
          : `Mint authority ${safeAuthPrefix(mintInfo.mintAuthority)}... can mint supply. Expected for fiat-backed stablecoins, but still represents issuer custody risk.`
      );
    } else if (isKnownLst) {
      addFactor(
        "mint-authority-regulated",
        "low",
        4,
        "Stake-Pool Withdraw Authority (Liquid Staking Token)",
        `Authority ${safeAuthPrefix(mintInfo.mintAuthority)}... is a known Solana LST stake-pool withdraw authority (mints/burns on stake deposit/withdrawal), not an arbitrary token-team inflation key.`
      );
    } else if (latent.pinnedProtocolMintOnly) {
      addFactor(
        "mint-authority-regulated",
        "medium",
        6,
        "Pinned Protocol Governance Mint Authority",
        `Authority ${safeAuthPrefix(mintInfo.mintAuthority)}... matches pinned on-chain protocol DAO/pool mint governance (still enforces LIMIT review floor).`
      );
    } else {
      addFactor(
        "mint-authority-active",
        "high",
        20,
        "Active Mint Authority",
        `Authority ${safeAuthPrefix(mintInfo.mintAuthority)}... can arbitrarily inflate supply at any time.`
      );
    }
  } else {
    addFactor(
      "mint-authority-revoked",
      "info",
      0,
      "Mint Authority Revoked",
      "Fixed on-chain mint authority is null — supply cannot be inflated."
    );
  }

  // 2. Freeze Authority
  if (mintInfo.freezeAuthority) {
    if (isRegulatedIssuer) {
      addFactor(
        "freeze-authority-regulated",
        "medium",
        isRegulatedRwa ? 5 : 7,
        isRegulatedRwa ? "Active Freeze Authority (Regulated RWA Compliance)" : "Active Freeze Authority (Compliance Control)",
        isRegulatedRwa
          ? `Freeze authority ${safeAuthPrefix(mintInfo.freezeAuthority)}... can freeze holder token accounts (standard compliance control for regulated tokenized stocks).`
          : `Freeze authority ${safeAuthPrefix(mintInfo.freezeAuthority)}... can freeze holder token accounts (standard for regulated stablecoins).`
      );
    } else if (latent.pinnedProtocolMintOnly && !latent.effectiveKeys.includes("freeze")) {
      addFactor(
        "freeze-authority-regulated",
        "medium",
        6,
        "Pinned Protocol Governance Freeze Authority",
        `Authority ${safeAuthPrefix(mintInfo.freezeAuthority)}... matches pinned on-chain protocol governance freeze control.`
      );
    } else {
      addFactor(
        "freeze-authority-active",
        "high",
        15,
        "Active Freeze Authority",
        `Authority ${safeAuthPrefix(mintInfo.freezeAuthority)}... can freeze user token accounts and block exits (honeypot vector).`
      );
    }
  } else {
    addFactor(
      "freeze-authority-revoked",
      "info",
      0,
      "Freeze Authority Revoked",
      "No account can freeze user token balances."
    );
  }

  // 3. Token-2022 Extensions Audit (W5-14: resolveT22Flags reads extensionSummary AND falls back to non-errored extensions[])
  const ext = mintInfo.extensionSummary || {};
  const t22 = resolveT22Flags(mintInfo);
  const feeInfoTop = feeCeilingBps(mintInfo);
  const extensions = Array.isArray(mintInfo.extensions) ? mintInfo.extensions : [];
  if (isToken2022Mint(mintInfo)) {
    if (t22.permanentDelegate) {
      const pts = isRegulatedRwa ? 6 : (isRegulatedIssuer ? 8 : 18);
      addFactor(
        "t22-permanent-delegate",
        isRegulatedIssuer ? "medium" : "critical",
        pts,
        isRegulatedRwa ? "Token-2022 Permanent Delegate (Regulated RWA Custody)" : "Token-2022 Permanent Delegate",
        isRegulatedRwa
          ? `Delegate ${safeAuthPrefix(t22.permanentDelegate)}... holds compliance clawback/burn authority for this regulated tokenized stock (expected for Backed xStocks, not a meme rug honeypot).`
          : `Delegate ${safeAuthPrefix(t22.permanentDelegate)}... has protocol-level authority to transfer or burn tokens from any holder account.`
      );
    }
    if (feeInfoTop.feeNow > 0) {
      const bps = feeInfoTop.feeNow;
      const pts = bps >= 500 ? 20 : bps >= 100 ? 12 : 6;
      addFactor(
        "t22-transfer-fee",
        bps >= 500 ? "high" : "medium",
        pts,
        `Token-2022 Transfer Fee (${(bps / 100).toFixed(2)}% / ${bps} bps)`,
        `Protocol withholds ${bps} bps on every transfer — doubled (~${(bps * 2 / 100).toFixed(2)}%) on a buy+sell DEX round trip.`
      );
    }
    if (t22.transferHookProgram) {
      addFactor(
        "t22-transfer-hook",
        "medium",
        10,
        "Token-2022 Transfer Hook Program",
        `Custom hook program ${safeAuthPrefix(t22.transferHookProgram)}... executes on every transfer; verify program audit before trading.`
      );
      const validImmutableHook = Boolean(
        transferHookProgram?.immutable === true &&
        !transferHookProgram?.error &&
        transferHookProgram?.executable === true &&
        (!transferHookProgram.programId || transferHookProgram.programId === t22.transferHookProgram) &&
        (!transferHookProgram.loaderType || VALID_TRANSFER_HOOK_LOADERS.has(transferHookProgram.loaderType))
      );
      if (transferHookProgram?.isUpgradeable === true && transferHookProgram?.immutable === false) {
        const auth = transferHookProgram.upgradeAuthority;
        addFactor(
          "t22-transfer-hook-upgradeable",
          "high",
          12,
          "Transfer Hook Program Is Upgradeable",
          `Upgrade authority ${auth ? `${String(auth).slice(0, 8)}...` : "(unknown)"} can replace the hook's bytecode at any time, changing transfer rules after you buy.`
        );
      } else if (validImmutableHook) {
        addFactor(
          "t22-transfer-hook-immutable",
          "info",
          0,
          "Transfer Hook Program Is Immutable",
          "Hook program has no upgrade authority — loader immutability alone does not prove benign hook logic."
        );
      }
      if (hookTrust.untrusted) {
        const severeHookFail = hookTrust.reasons.some((r) =>
          r === "hook-not-executable" ||
          r === "hook-invalid-loader" ||
          r === "hook-program-mismatch" ||
          r.startsWith("hook-extra-meta-")
        );
        const hookPts = severeHookFail ? 25 : (transferHookProgram?.isUpgradeable === true && transferHookProgram?.immutable === false ? 8 : 15);
        addFactor(
          "t22-transfer-hook-untrusted",
          "critical",
          hookPts,
          transferHookProgram?.executable === false ? "Non-Executable Token-2022 Transfer Hook" : "Untrusted Token-2022 Transfer Hook",
          `Active TransferHook failed fail-closed trust checks (${hookTrust.reasons.join(", ")}).`
        );
      }
    } else if (!isRegulatedIssuer && t22.transferHookAuthority) {
      addFactor(
        "t22-transfer-hook-authority",
        "medium",
        6,
        "Token-2022 TransferHook Authority Live (Can Attach Hook)",
        "Mint has no active TransferHook program yet, but a live TransferHook authority can attach an arbitrary hook program in a single transaction."
      );
    }
    if (t22.defaultAccountState === "Frozen") {
      addFactor(
        "t22-default-frozen",
        "high",
        15,
        "Token-2022 DefaultAccountState = Frozen",
        "Newly created token accounts start frozen until thawed by the freeze authority."
      );
    }
    if (t22.isNonTransferable) {
      addFactor(
        "t22-non-transferable",
        "critical",
        25,
        "Token-2022 Non-Transferable (Soulbound)",
        "Tokens cannot be transferred or sold on secondary DEX markets."
      );
    }
    if (t22.isPaused) {
      addFactor(
        "t22-paused",
        "critical",
        25,
        "Token-2022 Mint Currently Paused",
        "Pausable extension is active and transfers are currently halted."
      );
    } else if (!isRegulatedIssuer && t22.pausableAuthority) {
      addFactor(
        "t22-pausable-authority",
        "medium",
        6,
        "Token-2022 Pausable Authority Live (Can Halt Transfers)",
        "Mint is not paused yet, but a live Pausable authority can freeze all transfers in a single transaction."
      );
    }
    if (t22.mintCloseAuthority && !isRegulatedIssuer) {
      addFactor(
        "t22-close-authority",
        "low",
        4,
        "Token-2022 MintCloseAuthority",
        `Authority ${safeAuthPrefix(t22.mintCloseAuthority)}... may close the mint when supply reaches zero.`
      );
    }

    const feeExt = findExtensionByNameOrTypeId(extensions, "TransferFeeConfig", 1);
    const feeSchedule = ext.transferFeeSchedule ?? null;
    const feeInfo = feeCeilingBps(mintInfo);
    if (feeSchedule?.pendingIncrease === true || (feeInfo.feeNext > 0 && feeInfo.feeNext > feeInfo.feeNow)) {
      const nextBps = Number(feeSchedule?.newerBasisPoints ?? feeInfo.feeNext);
      const isBomb = nextBps >= 500;
      addFactor(
        "t22-transfer-fee-pending-increase",
        isBomb ? "critical" : "high",
        isBomb ? 20 : 14,
        `Pending Token-2022 Transfer Fee Increase (to ${nextBps} bps${feeSchedule?.newerEpoch != null ? ` at epoch ${feeSchedule.newerEpoch}` : ""})`,
        `Scheduled fee increase to ${nextBps} bps (${(nextBps / 100).toFixed(2)}%)${feeSchedule?.newerEpoch != null ? ` activates at epoch ${feeSchedule.newerEpoch}` : ""}; trades across the epoch boundary can face higher withholding.`
      );
    }
    const feeConfigAuth = nonEmptyStr(ext.transferFeeConfigAuthority, feeExt?.data?.transferFeeConfigAuthority);
    if (
      feeConfigAuth != null &&
      !(isRegulatedIssuer && (ext.transferFeeBps || 0) === 0 && feeSchedule?.pendingIncrease !== true && feeInfo.feeNext === 0)
    ) {
      addFactor(
        "t22-transfer-fee-mutable",
        "medium",
        6,
        "Mutable Token-2022 Transfer Fee Authority",
        `Fee config authority ${safeAuthPrefix(feeConfigAuth)}... can change transfer fee rates or maximum fees in future epochs.`
      );
    }

    const scaledExt = findExtensionByNameOrTypeId(extensions, "ScaledUiAmount", 25);
    const scaled =
      ext.scaledUiAmount || (scaledExt?.data && "multiplier" in scaledExt.data ? scaledExt.data : null);
    if (scaled) {
      const effMult = effectiveScaledMultiplier(scaled, effectiveNowSec);
      if (scaled.authority != null) {
        addFactor(
          "t22-scaled-ui-amount",
          "medium",
          isRegulatedRwa ? 5 : 10,
          isRegulatedRwa
            ? `Token-2022 Scaled UI Amount (${effMult}x · Regulated RWA Corporate Actions)`
            : `Token-2022 Scaled UI Amount (multiplier ${effMult}x, live authority)`,
          `Authority ${String(scaled.authority).slice(0, 8)}... can rescale displayed balances independently of raw token amounts.`
        );
      } else if (effMult !== 1) {
        addFactor(
          "t22-scaled-ui-amount",
          "low",
          4,
          `Token-2022 Scaled UI Amount (${effMult}x, immutable)`,
          `UI amounts are permanently scaled by ${effMult}x relative to raw on-chain units.`
        );
      }
      const effTsRaw = scaled.newMultiplierEffectiveTimestamp;
      if (
        effTsRaw != null &&
        /^-?\d+$/.test(String(effTsRaw)) &&
        BigInt(String(effTsRaw)) > nowBig &&
        typeof scaled.newMultiplier === "number" &&
        Number.isFinite(scaled.newMultiplier) &&
        scaled.newMultiplier !== scaled.multiplier
      ) {
        addFactor(
          "t22-scaled-ui-pending-change",
          isRegulatedRwa ? "low" : "high",
          isRegulatedRwa ? 2 : 12,
          `Scheduled Scaled UI Multiplier Change (${scaled.multiplier}x -> ${scaled.newMultiplier}x)`,
          `Displayed balance multiplier is scheduled to change at Unix timestamp ${effTsRaw}.`
        );
      }
    }

    const interestExt = findExtensionByNameOrTypeId(extensions, "InterestBearingConfig", 10);
    const rawInterestData = interestExt?.data && typeof interestExt.data === "object" ? interestExt.data : null;
    const interest = (ext.interestBearing || (rawInterestData && ("currentRateBps" in rawInterestData || "preUpdateAverageRateBps" in rawInterestData)))
      ? { ...(rawInterestData || {}), ...(ext.interestBearing || {}) }
      : null;
    const interestCurBps = Number(interest?.currentRateBps || 0);
    const interestPreBps = Number(interest?.preUpdateAverageRateBps || 0);
    if (interest && (interest.rateAuthority != null || interestCurBps !== 0 || interestPreBps !== 0)) {
      const initTs = Number(interest.initializationTimestamp ?? 0);
      const lastTs = Number(interest.lastUpdateTimestamp ?? 0);
      const preSec = Number.isFinite(initTs) && Number.isFinite(lastTs) && lastTs > initTs ? (lastTs - initTs) : 0;
      const accruedScale = preSec > 0 && interestPreBps !== 0 ? Math.exp((interestPreBps / 10000) * (preSec / 31_556_736)) : 1;
      const hasAccruedDistortion = Math.abs(accruedScale - 1) >= 0.01;
      addFactor(
        "t22-interest-bearing",
        hasAccruedDistortion && interestCurBps === 0 ? "medium" : "low",
        hasAccruedDistortion && interestCurBps === 0 ? 6 : 4,
        interestCurBps !== 0
          ? `Token-2022 InterestBearingConfig (${interestCurBps} bps)`
          : `Token-2022 InterestBearingConfig (0 bps current; pre-update ${interestPreBps} bps${hasAccruedDistortion ? `, ~${accruedScale.toFixed(2)}x UI scale` : ""})`,
        interestCurBps === 0 && interestPreBps !== 0
          ? `Pre-update average rate (${interestPreBps} bps) accrued a permanent UI display multiplier${hasAccruedDistortion ? ` (~${accruedScale.toFixed(2)}x raw balance)` : ""} even after current rate was set to 0 bps.`
          : "UI balances continuously accrue interest independently of raw ledger balances."
      );
    }

    const confMintExt = findExtensionByNameOrTypeId(extensions, "ConfidentialTransferMint", 4);
    const confFeeExt = findExtensionByNameOrTypeId(extensions, "ConfidentialTransferFeeConfig", 16);
    const confMbExt = findExtensionByNameOrTypeId(extensions, "ConfidentialMintBurn", 24);
    const ct = ext.confidentialTransfer && typeof ext.confidentialTransfer === "object" ? ext.confidentialTransfer : null;
    const conf = (ct || confMintExt || confFeeExt || confMbExt)
      ? {
          authority: ct?.authority ?? confMintExt?.data?.authority ?? null,
          feeAuthority: ct?.feeAuthority ?? confFeeExt?.data?.authority ?? null,
          auditorElgamalPubkey: ct?.auditorElgamalPubkey ?? confMintExt?.data?.auditorElgamalPubkey ?? null,
          autoApproveNewAccounts: ct?.autoApproveNewAccounts === true || confMintExt?.data?.autoApproveNewAccounts === true,
          hasConfidentialMintBurn: Boolean(ct?.hasConfidentialMintBurn || confMbExt),
          hasConfidentialTransferFee: Boolean(ct?.hasConfidentialTransferFee || confFeeExt)
        }
      : null;
    if (conf && !isRegulatedIssuer) {
      const confFeeActive = Boolean(
        conf.feeAuthority ||
        confFeeExt?.data?.withdrawWithheldAuthorityElgamalPubkey ||
        confFeeExt?.data?.harvestToMintEnabled === true ||
        confFeeExt?.data?.hasNonZeroWithheldAmount === true ||
        ct?.withdrawWithheldAuthorityElgamalPubkey ||
        ct?.harvestToMintEnabled === true ||
        ct?.hasNonZeroWithheldAmount === true
      );
      const confMbActive = Boolean(
        confMbExt?.data?.supplyElgamalPubkey ||
        confMbExt?.data?.hasNonZeroConfidentialSupply === true ||
        confMbExt?.data?.hasNonZeroPendingBurn === true ||
        ct?.hasConfidentialMintBurn === true
      );
      const confActive = Boolean(conf.authority || conf.auditorElgamalPubkey || conf.autoApproveNewAccounts === true || confMbActive || confFeeActive || (conf.hasConfidentialTransferFee && !confFeeExt));
      if (confActive) {
        addFactor(
          "t22-confidential-transfer",
          "medium",
          (conf.autoApproveNewAccounts === true || confMbActive) ? 12 : 6,
          "Token-2022 Confidential Transfer Enabled",
          "Encrypted balances/transfers reduce public holder & flow auditability."
        );
      }
    }

    const permBurnExt = findExtensionByNameOrTypeId(extensions, "PermissionedBurn", 28);
    const permBurnAuthVal = nonEmptyStr(ext.permissionedBurnAuthority, permBurnExt?.data?.authority);
    if (permBurnAuthVal && !isRegulatedIssuer) {
      addFactor(
        "t22-permissioned-burn",
        "medium",
        8,
        "Token-2022 PermissionedBurn Authority Live",
        `Authority ${safeAuthPrefix(permBurnAuthVal)}... controls token burning permissions.`
      );
    }

    // GUARD-1 + TR-01/TR-02: Token-2022 Group/Member or MetadataPointer/TokenMetadata mutable or external control
    if (!isRegulatedIssuer && (latent.bits.groupPtr || latent.bits.groupMemberPtr || latent.bits.groupUpdate || latent.bits.metadataPtr || latent.bits.metadataUpdate)) {
      addFactor(
        "t22-group-mutable-or-external",
        "medium",
        8,
        "Mutable or External Token-2022 Group/Metadata Authority",
        "Mint retains live Group/Member, MetadataPointer, or TokenMetadata update authority (or points externally)."
      );
    }

    // R-01 + R-25: Latent authority scoring (Token-2022 dormant controls)
    if (!latent.exempt && (latent.t22ExtCount >= 2 || (latent.t22ExtCount >= 1 && latent.pairHardBlock))) {
      addFactor(
        "t22-latent-authorities",
        latent.hardBlock ? "critical" : "medium",
        Math.max(latent.weighted, latent.pairHardBlock ? 6 : 0),
        `Multiple Latent Control Authorities (${latent.effectiveCount} active)`,
        `Mint retains ${latent.effectiveCount} live control authorities (${latent.effectiveKeys.join(", ")}) that can activate post-launch traps.`
      );
    }

    const unknownExtCount = Math.max(Number(ext.unknownExtensionCount || 0) || 0, countUnknownExtensions(extensions));
    if (unknownExtCount > 0) {
      addFactor(
        "t22-unknown-extension",
        "medium",
        Math.min(25, 8 + Math.max(0, unknownExtCount - 1) * 4),
        `Unknown Token-2022 TLV Extension (${unknownExtCount})`,
        `Mint carries ${unknownExtCount} unrecognized Token-2022 TLV extension(s) — fail-closed LIMIT until extension schema is audited.`
      );
    }
  }

  // 4. Top-10 Holder Concentration
  const resolvedTop10 = resolveEffectiveTop10Pct(holders);
  if (!isWsol && resolvedTop10 !== null) {
    const finNonNegPct = (v) => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 105;
    const useOwnerAgg = finNonNegPct(holders?.ownerTop10Pct);
    const useEffective = !useOwnerAgg && finNonNegPct(holders?.effectiveTop10Pct) && (holders.verifiedProtocolVaultCount ?? 0) > 0;
    const pct = resolvedTop10;
    const unvPdaVal = typeof holders?.unverifiedPdaPct === "number" && Number.isFinite(holders.unverifiedPdaPct) ? holders.unverifiedPdaPct : 0;
    const rawTop10Str = finNonNegPct(holders?.top10Pct) ? `${Math.min(100, holders.top10Pct).toFixed(2)}%` : `${pct.toFixed(2)}%`;
    const vaultPctVal = typeof holders?.verifiedProtocolVaultPct === "number" && Number.isFinite(holders.verifiedProtocolVaultPct) ? holders.verifiedProtocolVaultPct : 0;
    const unverifiedNote =
      useEffective && unvPdaVal >= 20
        ? ` Unverified off-curve PDAs (${unvPdaVal.toFixed(2)}%) are NOT discounted.`
        : "";
    const detailBase = useEffective
      ? `Raw top-10 is ${rawTop10Str}, of which ${vaultPctVal.toFixed(2)}% sits in ${holders.verifiedProtocolVaultCount} verified protocol PDA vault(s); effective non-protocol concentration is ${pct.toFixed(2)}%.${unverifiedNote}`
      : null;

    if (pct >= 60) {
      addFactor(
        "concentration-extreme",
        isRegulatedIssuer ? "medium" : "high",
        isRegulatedIssuer ? 8 : 18,
        useEffective ? `High Effective Top-10 Concentration (${pct.toFixed(2)}%)` : `High Top-10 Concentration (${pct.toFixed(2)}%)`,
        detailBase || (isRegulatedIssuer
          ? `Top 10 accounts hold ${pct.toFixed(2)}% of supply (${holders.sourceLabel}) — typical for regulated issuer custody/AP treasury vaults.`
          : `Top 10 accounts hold ${pct.toFixed(2)}% of supply (${holders.sourceLabel}). Check whether large wallets are exchange/DAO/vesting vaults.`)
      );
    } else if (pct >= 40) {
      addFactor(
        "concentration-elevated",
        "medium",
        isRegulatedIssuer ? 6 : 12,
        useEffective ? `Elevated Effective Top-10 Concentration (${pct.toFixed(2)}%)` : `Elevated Top-10 Concentration (${pct.toFixed(2)}%)`,
        detailBase || `Top 10 accounts control ${pct.toFixed(2)}% of total supply (${holders.sourceLabel}).`
      );
    } else if (pct >= 25) {
      addFactor(
        "concentration-moderate",
        "low",
        isRegulatedIssuer ? 3 : 5,
        useEffective ? `Moderate Effective Top-10 Concentration (${pct.toFixed(2)}%)` : `Moderate Top-10 Concentration (${pct.toFixed(2)}%)`,
        detailBase || `Top 10 accounts hold ${pct.toFixed(2)}% of supply (${holders.sourceLabel}).`
      );
    } else {
      addFactor(
        "concentration-healthy",
        "info",
        0,
        useEffective ? `Distributed Effective Top-10 Holders (${pct.toFixed(2)}%)` : `Distributed Top-10 Holders (${pct.toFixed(2)}%)`,
        detailBase || `Top 10 concentration is ${pct.toFixed(2)}% (${holders.sourceLabel}).`
      );
    }

    // v2.3.1 F-04 + EX08: Shared Sybil multi-wallet supply-split detector (reconciles summary vs list, sub-1.5% clusters & boxcar plateaus)
    const sybil = evaluateSybilSplit({ holders, effTop10: pct, mintInfo, issuer, latent });
    if (sybil.detected) {
      addFactor(
        "concentration-sybil-split",
        "high",
        16,
        `Sybil Multi-Wallet Supply Split Detected (${sybil.splitPct.toFixed(1)}% across ${sybil.walletCount}+ wallets)`,
        "Supply is evenly split across many mid-sized wallets below top-10 thresholds — classic Sybil/cabal distribution bypassing top-10 caps."
      );
    }
  }

  // 5. Pool Liquidity Depth
  const poolsUnfetched = pools.totalLiquidityUsd === null && pools.poolCount === null;
  const totalLiq = posFinOrZero(pools.totalLiquidityUsd);
  const topLiq = posFinOrZero(pools.topPoolLiquidityUsd);
  const hasExplicitMajorLiq = pools.majorQuoteLiquidityUsd !== undefined && pools.majorQuoteLiquidityUsd !== null;
  const hasExplicitTopLiq = pools.topPoolLiquidityUsd !== undefined && pools.topPoolLiquidityUsd !== null;
  const topPoolsRisk = Array.isArray(pools.topPools) ? pools.topPools.filter((p) => p && typeof p === "object") : [];
  const topPoolsHasQuoteInfo = topPoolsRisk.length > 0 && topPoolsRisk.every((p) => p.isMajorQuote !== undefined || p.quoteMint || p.quoteAddress || p.quoteToken?.address);
  const topPoolsAnyMajor = topPoolsRisk.some((p) => {
    if (p.isMajorQuote === true) return true;
    if (p.isMajorQuote === false) return false;
    const bAddr = p.baseToken?.address || p.baseAddress || p.baseMint || null;
    const qAddr = p.quoteToken?.address || p.quoteAddress || p.quoteMint || null;
    const other = mintAddr && bAddr === mintAddr ? qAddr : (mintAddr && qAddr === mintAddr ? bAddr : (qAddr || bAddr));
    return Boolean(other && MAJOR_QUOTE_MINTS.has(other));
  });
  const derivedZeroMajorFromTopPools = Boolean(
    pools.majorQuotePoolCount === undefined && !hasExplicitMajorLiq && topPoolsHasQuoteInfo && !topPoolsAnyMajor && (posFinOrZero(pools.poolCount) > 0 || totalLiq > 0)
  );
  const zeroRealMajorLiq = Boolean(
    derivedZeroMajorFromTopPools ||
    (pools.majorQuotePoolCount === 0 && (posFinOrZero(pools.poolCount) > 0 || totalLiq > 0 || topLiq === 0)) ||
    (hasExplicitMajorLiq && posFinOrZero(pools.majorQuoteLiquidityUsd) <= 0 && (posFinOrZero(pools.poolCount) > 0 || totalLiq > 0)) ||
    (pools.majorQuotePoolCount > 0 && hasExplicitTopLiq && topLiq <= 0 && totalLiq > 0)
  );
  if (poolsUnfetched) {
    // Mint-only check without DEX payload: do not falsely claim zero liquidity.
  } else if (zeroRealMajorLiq && posFinOrZero(pools.poolCount) > 0 && totalLiq > 0) {
    const sampleQuote = Array.isArray(pools.topPools) && pools.topPools[0]?.quoteSymbol ? String(pools.topPools[0].quoteSymbol) : "non-major";
    addFactor(
      "liquidity-nonmajor-quote-only",
      "critical",
      30,
      `Non-Major-Quote DEX Liquidity Only ($${formatUsdInt(totalLiq)} total; $0 SOL/USD Depth)`,
      `Indexed pool(s) hold $${formatUsdInt(totalLiq)} across ${pools.poolCount} pool(s) (quoted in ${sampleQuote}), but $0 sits in major SOL/USDC/USDT quote pools — direct major-asset exit depth is unverified.`
    );
  } else if (totalLiq <= 0 || zeroRealMajorLiq) {
    addFactor(
      "liquidity-none",
      "critical",
      30,
      "No Indexed Solana DEX Liquidity",
      "No active Solana DEX liquidity pools found on DexScreener."
    );
  } else if (topLiq < 25000) {
    addFactor(
      "liquidity-thin",
      "high",
      24,
      `Thin Top Pool Depth ($${formatUsdInt(topLiq)})`,
      "Deepest pool has under $25K liquidity — even small trades suffer heavy slippage."
    );
  } else if (topLiq < 100000) {
    addFactor(
      "liquidity-shallow",
      "medium",
      14,
      `Shallow Top Pool Depth ($${formatUsdInt(topLiq)})`,
      "Deepest single pool is below $100K; $10K swaps require aggregator routing."
    );
  } else if (topLiq < 500000) {
    addFactor(
      "liquidity-mid",
      "low",
      6,
      `Moderate Pool Depth ($${formatUsdInt(topLiq)})`,
      "Usable for retail sizes; monitor slippage above $10K."
    );
  } else {
    addFactor(
      "liquidity-deep",
      "info",
      0,
      `Deep DEX Liquidity ($${formatUsdInt(totalLiq)} total)`,
      `Deepest single pool holds $${formatUsdInt(topLiq)} across ${pools.poolCount} active Solana pools.`
    );
  }

  // 5b. LP Safety (EV-03 / EV-06 / EV-25 + v2.3.0 F-03 unverified CLMM position-NFT guard)
  const lpNorm = normalizeLpMetrics(lpSafety, topLiq, nowUnixSec);
  const lpExempt = isLpSafetyExempt({ mintInfo, pools, jupiterMeta, issuer, latent, lpNorm });
  if (!lpExempt && lpNorm && lpNorm.status === "clmm-nft-unverified") {
    const singleDom = !lpNorm.isAggregateOnly && typeof lpNorm.top1LpPct === "number" && lpNorm.top1LpPct >= 50;
    addFactor(
      singleDom ? "lp-unlocked" : "lp-clmm-unverified",
      singleDom ? "high" : "medium",
      lpNorm.riskDelta || (singleDom ? 16 : 8),
      singleDom
        ? `Deployer-Concentrated CLMM Position NFT (${lpNorm.top1LpPct.toFixed(1)}% Single Owner)`
        : "Unverified CLMM / DLMM Position-NFT Custody",
      lpNorm.summary || "Concentrated-liquidity position NFTs are not verified as locked or burned — deployer could withdraw liquidity."
    );
  } else if (!lpExempt && lpNorm && lpNorm.unlockedPct > 20 && lpNorm.riskDelta > 0) {
    const isFullUnlocked = lpNorm.unlockedPct > 70;
    const sev = (isFullUnlocked || (!lpNorm.isAggregateOnly && (lpNorm.top1LpPct >= 50 || lpNorm.top3LpPct >= 70 || lpNorm.top5LpPct >= 80))) ? "high" : "medium";
    addFactor(
      isFullUnlocked ? "lp-unlocked" : "lp-partial-unlocked",
      sev,
      lpNorm.riskDelta,
      isFullUnlocked
        ? `Unlocked Liquidity Pool (${lpNorm.unlockedPct.toFixed(1)}% Unlocked)`
        : `Partially Unlocked Liquidity Pool (${lpNorm.unlockedPct.toFixed(1)}% Unlocked)`,
      lpNorm.summary || "Significant LP token share remains unlocked and withdrawable."
    );
  }

  // 5c. Volume Provenance + LP-08 Birdeye Wash-Bot Forensics
  const volProv = evaluateVolumeProvenance(pools, mintInfo);
  const birdeyeWash = evaluateBirdeyeWashSignal(birdeye, washMetrics);
  if (birdeyeWash.suspectWash || birdeyeWash.elevatedWash) {
    const washPts = birdeyeWash.suspectWash ? 12 : 6;
    const washSev = birdeyeWash.suspectWash ? "high" : "medium";
    const extraVolNote = volProv.isVolumeUnproven ? `; 24h DEX volume $${Math.round(volProv.totalVolume24hUsd)} also below organic floor` : "";
    addFactor(
      "volume-unproven",
      washSev,
      washPts,
      birdeyeWash.suspectWash ? "Birdeye Wash-Bot / Concentrated Volume Ring Detected" : "Birdeye Elevated Wash-Volume Concentration",
      `Birdeye top-trader forensics flagged non-organic volume (${birdeyeWash.reasons.join("; ")}${extraVolNote}) — organic liquidity unproven.`
    );
  } else if (volProv.isVolumeUnproven) {
    addFactor(
      "volume-unproven",
      "medium",
      0,
      `Unproven 24h Trading Volume ($${Math.round(volProv.totalVolume24hUsd)})`,
      `DEX pools report $${Math.round(volProv.totalVolume24hUsd)} 24h volume (below $${Math.round(volProv.minProvenVolUsd)} organic floor) — LIMIT floor enforced.`
    );
  }

  // 6. Realized $10K Round-Trip Slippage (EV-19 + W5-13: canonical multi-pool CP fallback & transient spot-arb drift calibration)
  const isCanonicalVerified = isCanonicalBlueChipClean(mintInfo, issuer, latent);
  const majorPoolsCount = Number(pools?.majorQuotePoolCount ?? pools?.poolCount ?? 0);
  const deepCanonicalMultiPool = Boolean(isCanonicalVerified && totalLiq >= 250_000 && majorPoolsCount >= 2);
  const mintFeeNow = feeCeilingBps(mintInfo).feeNow;
  const slipWithMintFee = slippage && typeof slippage === "object"
    ? { ...slippage, transferFeeBps: Math.max(posFinOrZero(slippage.transferFeeBps), posFinOrZero(slippage.transferFeeBpsUsed), mintFeeNow) }
    : slippage;
  const rawSlipMetrics = evaluateSlippageMetrics(slipWithMintFee);
  const attenuateCpFallback = Boolean(
    deepCanonicalMultiPool &&
    rawSlipMetrics.validLive10k === null &&
    rawSlipMetrics.cp10k !== null &&
    (!rawSlipMetrics.quoteAnomaly || rawSlipMetrics.minorSpotDriftOnly)
  );
  const eff10k = attenuateCpFallback
    ? Math.round(Math.max(rawSlipMetrics.cpFloor, rawSlipMetrics.minFeeRtBps || 0) * 100) / 100
    : rawSlipMetrics.effective10kRoundTripBps;
  const slipMetrics = attenuateCpFallback
    ? { ...rawSlipMetrics, effective10kRoundTripBps: eff10k }
    : rawSlipMetrics;
  if (slipMetrics.quoteAnomaly) {
    const isBenignCanonicalDrift = Boolean(deepCanonicalMultiPool && slipMetrics.minorSpotDriftOnly);
    addFactor(
      "slippage-route-mismatch",
      isBenignCanonicalDrift ? "medium" : "high",
      isBenignCanonicalDrift ? 0 : 12,
      isBenignCanonicalDrift ? "Transient Cross-Venue Spot-Arb Drift" : "Anomalous Negative Live Quote",
      isBenignCanonicalDrift
        ? "Sub-5 bps cross-venue spot drift between buy/sell Jupiter quotes on deep canonical pools; LIMIT floor enforced without false BLOCK."
        : "Live DEX quote reported negative round-trip slippage; conservatively reverted to constant-product depth with LIMIT floor."
    );
  }
  if (eff10k !== null) {
    const totalSlipPts = computeSlippageScorePoints(eff10k);
    if (slipMetrics.routeMismatch && !slipMetrics.quoteAnomaly && totalSlipPts >= 20) {
      const mismatchPts = Math.floor(totalSlipPts * 0.4);
      const severePts = totalSlipPts - mismatchPts;
      addFactor(
        "slippage-route-mismatch",
        "high",
        mismatchPts,
        `Liquidity Cliff / Route Mismatch (CP ${Math.round(slipMetrics.cp10k || 0)} bps vs Live ${Math.round(slipMetrics.validLive10k || 0)} bps)`,
        `Live quote disagrees sharply with constant-product depth; continuous floor (${eff10k.toFixed(1)} bps) applied.`
      );
      addFactor(
        "slippage-severe",
        "high",
        severePts,
        `Severe $10K Round-Trip Slippage (${eff10k.toFixed(1)} bps)`,
        "Effective $10K round-trip exit cost exceeds 500 bps."
      );
    } else if (eff10k >= 500) {
      addFactor(
        "slippage-severe",
        "high",
        totalSlipPts,
        `Severe $10K Round-Trip Slippage (${eff10k.toFixed(1)} bps)`,
        "Buying and immediately selling $10K loses over 5% to slippage/fees."
      );
    } else if (eff10k >= 200) {
      addFactor(
        "slippage-high",
        "medium",
        totalSlipPts,
        `Elevated $10K Round-Trip Slippage (${eff10k.toFixed(1)} bps)`,
        "Significant price impact on $10K exits; consider splitting orders."
      );
    } else if (eff10k > 50) {
      addFactor(
        "slippage-moderate",
        "low",
        totalSlipPts,
        `Moderate $10K Round-Trip Slippage (${eff10k.toFixed(1)} bps)`,
        "Normal execution cost for mid-cap Solana tokens."
      );
    } else if (!slipMetrics.quoteAnomaly) {
      addFactor(
        "slippage-tight",
        "info",
        0,
        `Tight $10K Round-Trip Slippage (${eff10k.toFixed(1)} bps)`,
        "Deep CLMM/aggregator routing keeps $10K round-trip cost under 0.50%."
      );
    }
  }

  // 7. Token Verification Metadata (EV-13: 3-state Jupiter status + canonical mint 429 guard)
  const rawJupStatus = jupiterMeta?.status;
  const jupStatus = (rawJupStatus && rawJupStatus !== "ok")
    ? rawJupStatus
    : (jupiterMeta?.isVerified === true ? "verified"
        : (jupiterMeta?.unavailable || jupiterMeta == null) ? "unavailable"
        : "unverified");
  const jupUnavailable = jupStatus === "unavailable";
  if (jupStatus !== "verified" && !isWsol && !isCanonicalVerified) {
    addFactor(
      "unverified-token",
      "medium",
      8,
      jupUnavailable ? "Jupiter Verification Unavailable (Fail-Closed)" : "Unverified on Jupiter Token List",
      jupUnavailable
        ? "Jupiter token verification endpoint was unreachable or rate-limited; scored conservatively."
        : "Mint is not in Jupiter's verified registry — verify contract address carefully."
    );
  }

  // 8. Malformed Token-2022 Extension Fail-Closed Penalty
  const isT22Core = isToken2022Mint(mintInfo);
  const hasMalformedExtension = Boolean(isT22Core && (extensions.some((e) => Boolean(e && e.decodeError)) || hasDuplicateExtensions(extensions)));
  if (hasMalformedExtension) {
    const errNames = extensions.filter((e) => e && e.decodeError).map((e) => e.name).join(", ");
    addFactor(
      "t22-malformed-extension",
      "critical",
      Math.max(25, 55 - score),
      `Malformed Token-2022 TLV Extension (${errNames})`,
      "One or more Token-2022 TLV extensions failed canonical binary validation — fail-closed BLOCK."
    );
  }

  // Telemetry Coverage Accounting
  const missingTelemetry = [];
  const degradedOptional = [];
  if (!isWsol && resolvedTop10 === null) missingTelemetry.push("holders");
  if (!isWsol && poolsUnfetched) missingTelemetry.push("pools");
  if (!isWsol && jupUnavailable) {
    if (isCanonicalVerified) degradedOptional.push("jupiter-meta");
    else missingTelemetry.push("jupiter-meta");
  }
  if (!isWsol && totalLiq > 0 && eff10k === null) missingTelemetry.push("slippage");
  if (isT22Core && (ext.transferHookProgram || resolveHookProgramId(mintInfo)) && (!transferHookProgram || transferHookProgram.error)) {
    missingTelemetry.push("transfer-hook-program");
  }
  // LP-01: Unknown LP safety on any non-exempt token with liquidity MUST be mandatory missingTelemetry (never optional or silent ALLOW)!
  if (!isWsol && !lpExempt && !poolsUnfetched && totalLiq > 0 && lpNorm && lpNorm.status === "unknown") {
    missingTelemetry.push("lp-safety");
  }

  // v2.3.3 EXT-08: Authority custody classification + multisig/PDA -> single-EOA downgrade & rotation alert
  const authorityCustody = evaluateAuthorityCustody({
    mintInfo,
    authorityAccounts,
    previousSnapshot: previousAuthoritySnapshot,
    jupiterMeta
  });
  if (authorityCustody.custodyDowngraded || authorityCustody.authorityRearmed) {
    const summaryDetail = authorityCustody.alerts.map((a) => a.detail).join(" | ");
    addFactor("authority-custody-downgrade", "critical", 45, "Authority Custody Downgraded (Prior Rating Invalidated)", summaryDetail);
  } else if (authorityCustody.authorityRotated) {
    const summaryDetail = authorityCustody.alerts.map((a) => a.detail).join(" | ");
    addFactor("authority-rotated", "high", authorityCustody.rotatedToSingleEoa ? 35 : 25, "Control Authority Rotated (Prior Rating Invalidated)", summaryDetail);
  }

  const clampedScore = Math.max(0, Math.min(100, Math.round(score)));
  const tier = tierFromScore(clampedScore);

  const established = isEstablishedOrganicMarket({
    mintInfo, pools, jupiterMeta, issuer, latent, lpNorm, slipMetrics, walletClusters, birdeye, washMetrics
  });
  const isYoungOrMutable = Boolean(!established && !isWsol);

  return {
    score: clampedScore,
    tier,
    factors,
    activeFactorCount: factors.filter((f) => f.points > 0 || f.severity === "medium" || f.severity === "high" || f.severity === "critical").length,
    activeRiskFlagsCount: factors.filter((f) => f.points > 0 || f.severity === "medium" || f.severity === "high" || f.severity === "critical").length,
    effectiveConcentrationPct: resolvedTop10,
    isRegulatedStable,
    isRegulatedRwa,
    isRegulatedIssuer,
    issuerProfile: issuer,
    isKnownLst,
    isMatureBlueChip: established,
    isEstablishedMarket: established,
    isYoungOrMutable,
    isLpExempt: lpExempt,
    jupiterVerified: jupStatus === "verified",
    hasMalformedExtension,
    unknownExtensionCount: isT22Core ? Math.max(Number(ext.unknownExtensionCount || 0) || 0, countUnknownExtensions(extensions)) : 0,
    latentControl: latent,
    authorityCustody,
    hookTrust,
    hookUntrusted: hookTrust.untrusted,
    feeCeiling: feeCeilingBps(mintInfo),
    lpSafety: lpNorm || null,
    volumeUnproven: Boolean(volProv.isVolumeUnproven || birdeyeWash.suspectWash),
    washBotDetected: Boolean(birdeyeWash.suspectWash || birdeyeWash.elevatedWash),
    birdeyeWashMetrics: birdeyeWash.available ? (washMetrics || birdeye?.washMetrics || null) : null,
    liquidityNone: !isWsol && !poolsUnfetched && (pools.poolCount === 0 || totalLiq === 0 || zeroRealMajorLiq),
    effective10kRoundTripBps: eff10k,
    routeMismatch: slipMetrics.routeMismatch,
    quoteAnomaly: slipMetrics.quoteAnomaly,
    liveQuoteFailed: slipMetrics.liveQuoteFailed,
    unverifiedPdaPct: typeof holders?.unverifiedPdaPct === "number" ? holders.unverifiedPdaPct : null,
    telemetryCoverage: {
      complete: missingTelemetry.length === 0,
      missing: missingTelemetry,
      degradedOptional
    }
  };
}

/**
 * Unified Node === Browser Pre-Execution Verdict Engine.
 * Enforces all R-01..R-37 hard-block and LIMIT invariants identically across CLI, Policy Engine, Guard, and Browser.
 */
export function deriveExecutionVerdict({
  risk,
  mintInfo,
  walletClusters = null,
  transferHookProgram = null,
  lpSafety = null,
  pools = null,
  holders = null,
  slippage = null,
  jupiterMeta = null,
  birdeye = null,
  washMetrics = null,
  trustedHookPrograms = null,
  nowUnixSec = null
}) {
  const rawScore = risk?.score;
  const invalidScore = !(typeof rawScore === "number" && Number.isFinite(rawScore) && rawScore >= 0 && rawScore <= 100);
  const score = invalidScore ? 100 : rawScore;
  const ext = mintInfo?.extensionSummary || {};
  const effJupiterMeta = jupiterMeta ?? (risk?.jupiterVerified ? { isVerified: true } : null);
  // W6: Always recompute issuer classification from mintInfo (never blindly trust stale/forged risk.issuerProfile!)
  const issuer = classifyRegulatedIssuer(mintInfo, { jupiterMeta: effJupiterMeta });
  const isRegulatedIssuer = Boolean(issuer.isRegulatedIssuer);
  const isWsol = isCleanNativeWsol(mintInfo);

  const latent = evaluateLatentControl(mintInfo, { jupiterMeta: effJupiterMeta });
  const feeInfo = feeCeilingBps(mintInfo);
  const activeFeeBps = feeInfo.feeNow;
  const pendingFeeBps = feeInfo.feeNext;

  const slipMetrics = slippage
    ? evaluateSlippageMetrics({ ...slippage, transferFeeBps: Math.max(posFinOrZero(slippage.transferFeeBps), posFinOrZero(slippage.transferFeeBpsUsed), activeFeeBps) })
    : null;
  const riskEffRtNeg = typeof risk?.effective10kRoundTripBps === "number" && risk.effective10kRoundTripBps < 0;
  const minMintFeeRt = activeFeeBps > 0 ? Math.round((1 - Math.pow(1 - Math.min(10000, activeFeeBps) / 10000, 2)) * 10000 * 100) / 100 : 0;
  const rawEffRt10k = slipMetrics?.effective10kRoundTripBps ?? (typeof risk?.effective10kRoundTripBps === "number" && Number.isFinite(risk.effective10kRoundTripBps) && risk.effective10kRoundTripBps >= 0 ? risk.effective10kRoundTripBps : null);
  const effRt10k = rawEffRt10k !== null && minMintFeeRt > 0 ? Math.max(rawEffRt10k, minMintFeeRt) : rawEffRt10k;
  const effTop10 = resolveEffectiveTop10Pct(holders) ?? (typeof risk?.effectiveConcentrationPct === "number" && Number.isFinite(risk.effectiveConcentrationPct) && risk.effectiveConcentrationPct >= 0 && risk.effectiveConcentrationPct <= 105 ? Math.min(100, risk.effectiveConcentrationPct) : null);

  const effLp = lpSafety ?? risk?.lpSafety ?? null;
  const lpNorm = normalizeLpMetrics(effLp, posFinOrZero(pools?.topPoolLiquidityUsd) || null, nowUnixSec);
  // W7: Always recompute lpExempt & established from primary inputs — never trust forged risk.isLpExempt / risk.isEstablishedMarket!
  const lpExempt = isLpSafetyExempt({ mintInfo, pools, jupiterMeta: effJupiterMeta, issuer, latent, lpNorm });

  const effBirdeyeWash = evaluateBirdeyeWashSignal(birdeye, washMetrics || risk?.birdeyeWashMetrics || null);
  const established = isEstablishedOrganicMarket({
    mintInfo,
    pools,
    jupiterMeta: effJupiterMeta,
    issuer,
    latent,
    lpNorm,
    slipMetrics: slipMetrics || {
      effective10kRoundTripBps: effRt10k,
      liveQuoteFailed: Boolean(risk?.liveQuoteFailed),
      routeMismatch: Boolean(risk?.routeMismatch),
      quoteAnomaly: Boolean(risk?.quoteAnomaly || riskEffRtNeg)
    },
    walletClusters,
    birdeye,
    washMetrics: washMetrics || risk?.birdeyeWashMetrics || null
  });

  const hardBlocks = [];
  if (invalidScore) hardBlocks.push("invalid-risk-score");
  const limitReasons = [];

  if (walletClusters?.verdict === "CABAL_ALERT") hardBlocks.push("cabal-alert");

  // R-06 / R-07 / EV-19: Liquidity & Slippage floors (sanitize non-finite / negative liquidity!)
  const vPoolsUnfetched = Boolean(pools && pools.totalLiquidityUsd === null && pools.poolCount === null);
  const vTotalLiq = pools ? posFinOrZero(pools.totalLiquidityUsd) : null;
  const vTopLiq = pools ? posFinOrZero(pools.topPoolLiquidityUsd) : null;
  const vHasExplicitMajorLiq = Boolean(pools && pools.majorQuoteLiquidityUsd !== undefined && pools.majorQuoteLiquidityUsd !== null);
  const vHasExplicitTopLiq = Boolean(pools && pools.topPoolLiquidityUsd !== undefined && pools.topPoolLiquidityUsd !== null);
  const vMintAddr = nonEmptyStr(mintInfo?.mint, mintInfo?.address) || "";
  const vTopPoolsArr = Array.isArray(pools?.topPools) ? pools.topPools.filter((p) => p && typeof p === "object") : [];
  const vTopPoolsHasQuote = vTopPoolsArr.length > 0 && vTopPoolsArr.every((p) => p.isMajorQuote !== undefined || p.quoteMint || p.quoteAddress || p.quoteToken?.address);
  const vTopPoolsAnyMajor = vTopPoolsArr.some((p) => {
    if (p.isMajorQuote === true) return true;
    if (p.isMajorQuote === false) return false;
    const bAddr = p.baseToken?.address || p.baseAddress || p.baseMint || null;
    const qAddr = p.quoteToken?.address || p.quoteAddress || p.quoteMint || null;
    const other = vMintAddr && bAddr === vMintAddr ? qAddr : (vMintAddr && qAddr === vMintAddr ? bAddr : (qAddr || bAddr));
    return Boolean(other && MAJOR_QUOTE_MINTS.has(other));
  });
  const vDerivedZeroMajor = Boolean(pools && pools.majorQuotePoolCount === undefined && !vHasExplicitMajorLiq && vTopPoolsHasQuote && !vTopPoolsAnyMajor && (posFinOrZero(pools.poolCount) > 0 || vTotalLiq > 0));
  const vZeroMajor = Boolean(
    pools && (
      vDerivedZeroMajor ||
      (pools.majorQuotePoolCount === 0 && (posFinOrZero(pools.poolCount) > 0 || vTotalLiq > 0 || vTopLiq === 0)) ||
      (vHasExplicitMajorLiq && posFinOrZero(pools.majorQuoteLiquidityUsd) <= 0 && (posFinOrZero(pools.poolCount) > 0 || vTotalLiq > 0)) ||
      (pools.majorQuotePoolCount > 0 && vHasExplicitTopLiq && vTopLiq <= 0 && vTotalLiq > 0)
    )
  );
  const vNonMajorOnly = Boolean(!isWsol && pools && !vPoolsUnfetched && vZeroMajor && posFinOrZero(pools.poolCount) > 0 && vTotalLiq > 0);
  if (vNonMajorOnly || (risk?.factors || []).some((f) => f && f.id === "liquidity-nonmajor-quote-only")) {
    hardBlocks.push("liquidity-nonmajor-quote-only");
  } else if (risk?.liquidityNone || (!isWsol && pools && !vPoolsUnfetched && (pools.poolCount === 0 || vTotalLiq <= 0 || vZeroMajor))) {
    hardBlocks.push("liquidity-none");
  }
  const canonicalMultiPoolCheck = Boolean(
    isCanonicalBlueChipClean(mintInfo, issuer, latent) &&
    Number(pools?.totalLiquidityUsd || 0) >= 250_000 &&
    Number(pools?.majorQuotePoolCount ?? pools?.poolCount ?? 0) >= 2
  );
  const attenuatedNoQuoteFallback = Boolean(
    canonicalMultiPoolCheck &&
    slipMetrics &&
    slipMetrics.validLive10k === null &&
    slipMetrics.cp10k !== null &&
    (!slipMetrics.quoteAnomaly || slipMetrics.minorSpotDriftOnly)
  );
  const verdictEffRt10k = attenuatedNoQuoteFallback
    ? Math.round(Math.max(slipMetrics.cpFloor, slipMetrics.minFeeRtBps || 0) * 100) / 100
    : effRt10k;
  if (!isRegulatedIssuer && typeof verdictEffRt10k === "number") {
    if (verdictEffRt10k >= 1500) hardBlocks.push("slippage-cliff");
    else if (verdictEffRt10k >= 500) limitReasons.push("slippage-severe");
    else if (verdictEffRt10k >= 300) limitReasons.push("slippage-high");
  }
  if (!isRegulatedIssuer && (risk?.routeMismatch || slipMetrics?.routeMismatch || slippage?.routeMismatch)) {
    limitReasons.push("slippage-route-mismatch");
  }
  if (risk?.quoteAnomaly || riskEffRtNeg || slipMetrics?.quoteAnomaly || slippage?.quoteAnomaly) limitReasons.push("slippage-quote-anomaly");

  // W5-13 / W7 + EX10: Regulated issuers with ANY live issuer custody/control authority MUST stay LIMIT (check extensions[] too!).
  const regT22 = resolveT22Flags(mintInfo);
  const hasScaledExt = Boolean(mintInfo?.extensionSummary?.scaledUiAmount || findExtensionByNameOrTypeId(mintInfo?.extensions, "ScaledUiAmount", 25));
  const regConfAuth = Boolean(
    mintInfo?.extensionSummary?.confidentialTransfer?.authority ||
    mintInfo?.extensionSummary?.confidentialTransfer?.feeAuthority ||
    findExtensionByNameOrTypeId(mintInfo?.extensions, "ConfidentialTransferMint", 4)?.data?.authority ||
    findExtensionByNameOrTypeId(mintInfo?.extensions, "ConfidentialTransferFeeConfig", 16)?.data?.authority
  );
  if (isRegulatedIssuer && (
    regT22.permanentDelegate || mintInfo?.freezeAuthority || mintInfo?.mintAuthority || hasScaledExt ||
    regT22.pausableAuthority || regT22.transferFeeConfigAuthority || regT22.transferHookAuthority || regT22.mintCloseAuthority || regConfAuth
  )) {
    limitReasons.push("regulated-issuer-custody");
  }

  // EV-02: liveQuoteFailed & COORDINATED_OBSERVATION & volume-unproven are NEVER exempted by age!
  const isCanonicalNonMutable = isCanonicalBlueChipClean(mintInfo, issuer, latent);
  if (!isCanonicalNonMutable && (risk?.liveQuoteFailed || slipMetrics?.liveQuoteFailed)) {
    limitReasons.push("slippage-live-failed");
  }
  if (!isCanonicalNonMutable && walletClusters?.verdict === "COORDINATED_OBSERVATION") {
    limitReasons.push("cabal-coordinated-young");
  }
  const volUnproven = Boolean(risk?.volumeUnproven) || evaluateVolumeProvenance(pools, mintInfo).isVolumeUnproven;
  if (volUnproven) {
    limitReasons.push("volume-unproven");
  }

  // EV-03 / EV-06 / R-23 + v2.3.0 F-03: Unconditional unlocked-LP & unverified-CLMM enforcement
  // LP-01: Unknown LP safety on any non-exempt token with liquidity fails closed (never ALLOW)!
  if (!lpExempt && !isWsol && lpNorm && lpNorm.status === "unknown" && (!pools || (!vPoolsUnfetched && vTotalLiq > 0))) {
    limitReasons.push("lp-safety-unverified");
  } else if (!lpExempt && lpNorm && lpNorm.status === "clmm-nft-unverified") {
    const singleDominant = !lpNorm.isAggregateOnly && typeof lpNorm.top1LpPct === "number" && lpNorm.top1LpPct >= 50;
    if (singleDominant) hardBlocks.push("lp-deployer-withdrawable");
    else limitReasons.push("lp-clmm-unverified");
  } else if (!lpExempt && lpNorm && lpNorm.unlockedPct > 20) {
    const singleDominant = !lpNorm.isAggregateOnly && lpNorm.top1LpPct >= 50;
    const groupDominant = !lpNorm.isAggregateOnly && (lpNorm.top3LpPct >= 70 || lpNorm.top5LpPct >= 80);
    if (singleDominant) hardBlocks.push("lp-deployer-withdrawable");
    else if (groupDominant) hardBlocks.push("lp-concentrated-withdrawable");
    else limitReasons.push(lpNorm.unlockedPct > 70 ? "lp-unlocked" : "lp-partial-unlocked");
  }

  // EV-02 / R-04: Concentration & Unverified-PDA (only softened by multi-factor established organic market!)
  if (!established && !isWsol) {
    const finNonNeg = (v) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);
    const unvPdaPct = Math.max(
      finNonNeg(walletClusters?.creatorLink?.unverifiedPdaPct),
      finNonNeg(holders?.unverifiedPdaPct),
      finNonNeg(risk?.unverifiedPdaPct),
      computeSpoofedPdaPct(holders)
    );
    if (unvPdaPct >= 10) hardBlocks.push("unverified-pda-young");
    if (typeof effTop10 === "number") {
      if (effTop10 >= 60) hardBlocks.push("concentration-extreme-young");
      else if (effTop10 >= 45) limitReasons.push("concentration-high-young");
    }
  } else if (!isCanonicalNonMutable && !isWsol && typeof effTop10 === "number" && effTop10 >= 60) {
    // Established non-canonical high concentration (e.g. GTR) stays LIMIT, never silent ALLOW
    limitReasons.push("concentration-high-established");
  }
  // v2.3.2 LP-04 + F-04 + EX08 + EX20: Recompute Sybil split directly from holders (including non-uniform splits) & close [11..14] dead zone!
  let sybilDetectedForWash = false;
  if (!isCanonicalNonMutable && !isWsol && !isRegulatedIssuer) {
    const sybilV = evaluateSybilSplit({ holders, effTop10, mintInfo, issuer, latent });
    const hasSybilFactor = sybilV.detected || (risk?.factors || []).some((f) => f && f.id === "concentration-sybil-split");
    if (hasSybilFactor) {
      sybilDetectedForWash = true;
      const ext25 = sybilV.extTop25 ?? 0;
      const ext50 = sybilV.extTop50 ?? 0;
      const splitPct = sybilV.splitPct ?? 0;
      if ((!established && (ext25 >= 65 || ext50 >= 75)) || (sybilV.nonUniformSplitHit && splitPct >= 60)) hardBlocks.push("concentration-sybil-split");
      else limitReasons.push("concentration-sybil-split");
    } else if (holders && typeof effTop10 === "number" && effTop10 >= 10 && (100 - effTop10) >= 20) {
      const rawCount = Math.max(Number(holders.inspectedHolderCount || 0) || 0, Array.isArray(holders.topHolders) ? holders.topHolders.length : 0);
      const hasDeepPct = (
        (typeof holders.top20Pct === "number" && Number.isFinite(holders.top20Pct)) ||
        (typeof holders.top25Pct === "number" && Number.isFinite(holders.top25Pct)) ||
        (typeof holders.top50Pct === "number" && Number.isFinite(holders.top50Pct))
      );
      if (rawCount > 0 && rawCount < 15 && !hasDeepPct) {
        limitReasons.push("holder-coverage-top10-only");
      }
    }
  }

  // LP-08: Birdeye wash-bot / concentrated volume ring verdict enforcement
  if (!isWsol && (effBirdeyeWash.suspectWash || effBirdeyeWash.elevatedWash || risk?.washBotDetected)) {
    const combinedWithSybil = effBirdeyeWash.suspectWash && (sybilDetectedForWash || walletClusters?.verdict === "COORDINATED_OBSERVATION" || (!established && typeof effTop10 === "number" && effTop10 >= 45));
    if (combinedWithSybil) hardBlocks.push("wash-volume-sybil");
    else limitReasons.push("wash-volume-detected");
  }

  // EV-08 / R-25: Base SPL + Token-2022 ALM outside isToken2022 gate!
  if (latent.soloHardBlockKeys.includes("freeze")) hardBlocks.push("freeze-authority-active");
  if (latent.soloHardBlockKeys.includes("mint")) hardBlocks.push("mint-authority-active");
  if (latent.pinnedProtocolMintOnly && latent.limitFloor) limitReasons.push("mint-authority-protocol");

  // Token-2022 Hard-Blocks & LIMIT Floors (W4-11/W4-12/W4-17 + W5-14 resolveT22Flags fallback)
  if (isToken2022Mint(mintInfo)) {
    const t22v = resolveT22Flags(mintInfo);
    if (t22v.isNonTransferable) hardBlocks.push("t22-non-transferable");
    if (t22v.isPaused) hardBlocks.push("t22-paused");
    if (t22v.defaultAccountState === "Frozen") hardBlocks.push("t22-default-frozen");
    if (t22v.permanentDelegate && !isRegulatedIssuer) hardBlocks.push("t22-permanent-delegate");
    if ((Array.isArray(mintInfo?.extensions) && (mintInfo.extensions.some((e) => Boolean(e && e.decodeError)) || hasDuplicateExtensions(mintInfo.extensions))) || risk?.hasMalformedExtension) {
      hardBlocks.push("t22-malformed-extension");
    }
    if (latent.hardBlock && (latent.t22ExtCount >= 1 || latent.pairHardBlock)) {
      hardBlocks.push("t22-latent-authorities");
    }
    if (pendingFeeBps >= 500) hardBlocks.push("t22-fee-timebomb");
    if (activeFeeBps >= 500) hardBlocks.push("t22-excessive-transfer-fee");

    const activeHookId = resolveHookProgramId(mintInfo);
    // W7: Never accept forged risk.hookTrust as trusted when transferHookProgram is absent; only reuse cached hookTrust if it is untrusted or no active hook exists!
    const computedHookTrust = evaluateTransferHookTrust({ mintInfo, transferHookProgram, trustedHookPrograms });
    const callerProvidedHookOverride = Boolean(transferHookProgram || trustedHookPrograms);
    const hookTrust = (!callerProvidedHookOverride && activeHookId && risk?.hookTrust?.active === true && risk.hookTrust.programId === activeHookId && risk.hookTrust.untrusted === true)
      ? risk.hookTrust
      : computedHookTrust;
    if (hookTrust.untrusted) hardBlocks.push("t22-transfer-hook-untrusted");
    else if (hookTrust.active && !hookTrust.simulationVerified) limitReasons.push("t22-transfer-hook-active");

    if (latent.limitFloor && latent.t22ExtCount >= 1) limitReasons.push("t22-latent-authorities");
    if (!isRegulatedIssuer && (activeFeeBps > 0 || pendingFeeBps > 0)) limitReasons.push("t22-transfer-fee");
    const scaledObj = ext.scaledUiAmount || findExtensionByNameOrTypeId(mintInfo?.extensions, "ScaledUiAmount", 25)?.data || null;
    const hasPendingScaledFromMint = (() => {
      if (!scaledObj || typeof scaledObj !== "object") return false;
      const tsRaw = scaledObj.newMultiplierEffectiveTimestamp;
      if (tsRaw == null || !/^-?\d+$/.test(String(tsRaw))) return false;
      const tsBig = BigInt(String(tsRaw));
      const effSec = BigInt(resolveNowUnixSec(nowUnixSec));
      const curM = Number(scaledObj.multiplier);
      const newM = Number(scaledObj.newMultiplier);
      return tsBig > effSec && Number.isFinite(curM) && Number.isFinite(newM) && newM !== curM;
    })();
    if (!isRegulatedIssuer && (hasPendingScaledFromMint || (risk?.factors || []).some((f) => f && f.id === "t22-scaled-ui-pending-change"))) {
      limitReasons.push("t22-scaled-ui-pending-change");
    }
    if (!isRegulatedIssuer && scaledObj) {
      const effScaledMult = effectiveScaledMultiplier(scaledObj, nowUnixSec);
      if (Number.isFinite(effScaledMult) && (effScaledMult > 100 || effScaledMult < 0.01)) {
        limitReasons.push("t22-scaled-ui-extreme");
      }
    }
    // TR-03: Accrued pre-update interest distortion stays LIMIT even when currentRateBps === 0 and authority is revoked!
    if (!isRegulatedIssuer) {
      const vIntExtData = findExtensionByNameOrTypeId(mintInfo?.extensions, "InterestBearingConfig", 10)?.data || null;
      const vIntObj = (ext.interestBearing || vIntExtData) ? { ...(vIntExtData || {}), ...(ext.interestBearing || {}) } : null;
      if (vIntObj && typeof vIntObj === "object") {
        const vCur = Number(vIntObj.currentRateBps || 0);
        const vPre = Number(vIntObj.preUpdateAverageRateBps || 0);
        const vInit = Number(vIntObj.initializationTimestamp ?? 0);
        const vLast = Number(vIntObj.lastUpdateTimestamp ?? 0);
        const vSec = Number.isFinite(vInit) && Number.isFinite(vLast) && vLast > vInit ? (vLast - vInit) : 0;
        const vScale = vSec > 0 && vPre !== 0 ? Math.exp((vPre / 10000) * (vSec / 31_556_736)) : 1;
        if ((vCur === 0 && vPre !== 0 && Math.abs(vScale - 1) >= 0.01) || Math.abs(vScale - 1) >= 0.1) {
          limitReasons.push("t22-interest-bearing-accrued");
        }
      }
    }
    // v2.3.1 EX07: Active non-regulated confidential extensions stay LIMIT even after config authority is revoked!
    if (!isRegulatedIssuer) {
      const vConfMintExt = findExtensionByNameOrTypeId(mintInfo?.extensions, "ConfidentialTransferMint", 4);
      const vConfFeeExt = findExtensionByNameOrTypeId(mintInfo?.extensions, "ConfidentialTransferFeeConfig", 16);
      const vConfMbExt = findExtensionByNameOrTypeId(mintInfo?.extensions, "ConfidentialMintBurn", 24);
      const vCt = ext.confidentialTransfer || null;
      const vConfActive = Boolean(
        vCt?.autoApproveNewAccounts === true || vConfMintExt?.data?.autoApproveNewAccounts === true ||
        nonEmptyStr(vCt?.auditorElgamalPubkey, vConfMintExt?.data?.auditorElgamalPubkey) ||
        vConfMbExt?.data?.supplyElgamalPubkey || vConfMbExt?.data?.hasNonZeroConfidentialSupply === true || vConfMbExt?.data?.hasNonZeroPendingBurn === true ||
        vCt?.hasConfidentialMintBurn === true ||
        vConfFeeExt?.data?.harvestToMintEnabled === true || vConfFeeExt?.data?.hasNonZeroWithheldAmount === true || vConfFeeExt?.data?.withdrawWithheldAuthorityElgamalPubkey != null ||
        vCt?.harvestToMintEnabled === true || vCt?.hasNonZeroWithheldAmount === true || vCt?.withdrawWithheldAuthorityElgamalPubkey != null
      );
      if (vConfActive) {
        limitReasons.push("t22-confidential-transfer");
      }
    }
    const unkExt = Math.max(
      Number(risk?.unknownExtensionCount || 0) || 0,
      Number(ext.unknownExtensionCount || 0) || 0,
      countUnknownExtensions(mintInfo?.extensions)
    );
    if (unkExt > 0) limitReasons.push("t22-unknown-extension");
  }

  // v2.3.3 EXT-08: Authority custody downgrade / rotation invalidates prior trust rating
  const ac = risk?.authorityCustody || null;
  if (ac?.custodyDowngraded || ac?.authorityRearmed || ac?.rotatedToSingleEoa) {
    hardBlocks.push("authority-custody-downgrade");
  } else if (ac?.authorityRotated) {
    limitReasons.push("authority-rotated");
  }

  const roundedScore = Math.max(0, Math.min(100, Math.round(score)));
  const uniqHardBlocks = [...new Set(hardBlocks)];
  const uniqLimitReasons = [...new Set(limitReasons)];
  const missingTelemetry = Array.isArray(risk?.telemetryCoverage?.missing) ? risk.telemetryCoverage.missing : [];
  const transferTaxFloorApplied = (activeFeeBps >= TRANSFER_TAX_FLOOR_BPS || (!isRegulatedIssuer && (activeFeeBps > 0 || pendingFeeBps > 0))) && uniqHardBlocks.length === 0 && roundedScore < 50;
  const latentFloorApplied = uniqLimitReasons.length > 0 && uniqHardBlocks.length === 0 && roundedScore < 30;
  const coverageFloorApplied = missingTelemetry.length > 0 && uniqHardBlocks.length === 0 && roundedScore < 30 && !transferTaxFloorApplied;

  const verdict =
    uniqHardBlocks.length > 0 || roundedScore >= 50
      ? "BLOCK"
      : roundedScore >= 30 || transferTaxFloorApplied || latentFloorApplied || coverageFloorApplied
        ? "LIMIT"
        : "ALLOW";

  return {
    verdict,
    hardBlocks: uniqHardBlocks,
    limitReasons: uniqLimitReasons,
    transferTaxFloorApplied,
    latentFloorApplied,
    coverageFloorApplied,
    missingTelemetry,
    activeFeeBps,
    pendingFeeBps
  };
}
