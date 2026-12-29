// Pure isomorphic Authority Custody Classification & Rotation/Downgrade Detection (v2.3.3 EXT-08).
// Classifies every live SPL Token / Token-2022 control authority into custody tiers
// (multisig-governance, pinned-issuer, program-pda, single-eoa, revoked) and flags
// trust-basis invalidations when an authority rotates or downgrades from multisig/PDA to single-key EOA.

import { SYSTEM_PROGRAM_ID } from "./program-ids.js";
import { isOnEd25519CurveSolana } from "./ed25519-curve.js";
import { classifyRegulatedIssuer } from "./risk-constants.js";

export const KNOWN_MULTISIG_GOVERNANCE_PROGRAMS = Object.freeze({
  SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf: "Squads v4 Multisig",
  SMPLecH534NA9acpos4G6x7uf3LWbCAwZQE9e8ZekMu: "Squads v3 Multisig",
  GovER5Lthms3bLBqWub97yVrMmEogzX7xNjdXpPPCVZw: "SPL Governance",
  GovHgfDPyQ1GwazJTDY2avSVY8GGcpmCapmmCsymRaGe: "Realms Governance",
  GokivDYuQXPZCWRkwMhdH2h91LPuetXNh7M1H513V5tY: "Goki Smart Wallet",
  SPoo1Ku8WFXoNDMHPsrGSTSG1Y47rzgn41SLUNakuHy: "SPL Stake Pool"
});

export const AUTHORITY_ROLES = Object.freeze([
  "mintAuthority",
  "freezeAuthority",
  "permanentDelegate",
  "transferFeeConfigAuthority",
  "withdrawWithheldAuthority",
  "pausableAuthority",
  "transferHookAuthority",
  "mintCloseAuthority",
  "permissionedBurnAuthority"
]);

// Lower rank = stronger custody control.
// 0 = revoked, 1 = multisig-governance / pinned-issuer, 2 = program-pda (off-curve or non-system program owner), 3 = single-eoa
export const CUSTODY_RANK = Object.freeze({
  "revoked": 0,
  "multisig-governance": 1,
  "pinned-issuer": 1,
  "program-pda": 2,
  "single-eoa": 3
});

function nonEmptyAuthorityStr(...vals) {
  for (const v of vals) {
    if (typeof v === "string" && v.trim().length >= 32) return v.trim();
  }
  return null;
}

/**
 * Extract all live SPL Token + Token-2022 control authority pubkeys from a decoded mintInfo object.
 */
export function extractMintAuthorities(mintInfo) {
  const ext = mintInfo?.extensionSummary || {};
  const exts = Array.isArray(mintInfo?.extensions) ? mintInfo.extensions : [];
  const findAll = (name, tid) => exts.filter((e) => e && (e.name === name || e.typeId === tid));

  const feeExts = findAll("TransferFeeConfig", 1);
  const permExts = findAll("PermanentDelegate", 12);
  const hookExts = findAll("TransferHook", 14);
  const closeExts = findAll("MintCloseAuthority", 3);
  const pauseExts = findAll("Pausable", 26);
  const burnExts = findAll("PermissionedBurn", 28);

  return {
    mintAuthority: nonEmptyAuthorityStr(mintInfo?.mintAuthority),
    freezeAuthority: nonEmptyAuthorityStr(mintInfo?.freezeAuthority),
    permanentDelegate: nonEmptyAuthorityStr(ext.permanentDelegate, ...permExts.map((e) => e?.data?.delegate)),
    transferFeeConfigAuthority: nonEmptyAuthorityStr(ext.transferFeeConfigAuthority, ...feeExts.map((e) => e?.data?.transferFeeConfigAuthority)),
    withdrawWithheldAuthority: nonEmptyAuthorityStr(ext.withdrawWithheldAuthority, ...feeExts.map((e) => e?.data?.withdrawWithheldAuthority)),
    pausableAuthority: nonEmptyAuthorityStr(ext.pausableAuthority, ...pauseExts.map((e) => e?.data?.authority)),
    transferHookAuthority: nonEmptyAuthorityStr(ext.transferHookAuthority, ...hookExts.map((e) => e?.data?.authority)),
    mintCloseAuthority: nonEmptyAuthorityStr(ext.mintCloseAuthority, ...closeExts.map((e) => e?.data?.closeAuthority)),
    permissionedBurnAuthority: nonEmptyAuthorityStr(ext.permissionedBurnAuthority, ...burnExts.map((e) => e?.data?.authority))
  };
}

/**
 * Classify a single Solana authority pubkey using pure Ed25519 curve math plus optional RPC account metadata.
 */
export function classifyAuthorityAccount(pubkey, accountInfo = null, { isPinnedIssuer = false } = {}) {
  const addr = nonEmptyAuthorityStr(pubkey);
  if (!addr) {
    return {
      pubkey: null,
      custody: "revoked",
      custodyRank: 0,
      onCurve: null,
      ownerProgram: null,
      programLabel: null
    };
  }

  let onCurve = null;
  try {
    onCurve = Boolean(isOnEd25519CurveSolana(addr));
  } catch {
    onCurve = null;
  }

  const owner = nonEmptyAuthorityStr(accountInfo?.owner);
  const multisigLabel = owner && Object.hasOwn(KNOWN_MULTISIG_GOVERNANCE_PROGRAMS, owner)
    ? KNOWN_MULTISIG_GOVERNANCE_PROGRAMS[owner]
    : null;

  if (multisigLabel) {
    return {
      pubkey: addr,
      custody: "multisig-governance",
      custodyRank: CUSTODY_RANK["multisig-governance"],
      onCurve,
      ownerProgram: owner,
      programLabel: multisigLabel
    };
  }

  if (owner && owner !== SYSTEM_PROGRAM_ID) {
    return {
      pubkey: addr,
      custody: "program-pda",
      custodyRank: CUSTODY_RANK["program-pda"],
      onCurve,
      ownerProgram: owner,
      programLabel: "Program-Owned Account"
    };
  }

  if (onCurve === false) {
    return {
      pubkey: addr,
      custody: "program-pda",
      custodyRank: CUSTODY_RANK["program-pda"],
      onCurve: false,
      ownerProgram: owner || null,
      programLabel: "Off-Curve PDA / Vault"
    };
  }

  if (isPinnedIssuer) {
    return {
      pubkey: addr,
      custody: "pinned-issuer",
      custodyRank: CUSTODY_RANK["pinned-issuer"],
      onCurve,
      ownerProgram: owner || null,
      programLabel: "Pinned Regulated Issuer"
    };
  }

  return {
    pubkey: addr,
    custody: "single-eoa",
    custodyRank: CUSTODY_RANK["single-eoa"],
    onCurve,
    ownerProgram: owner || null,
    programLabel: "Single-Key EOA"
  };
}

function normalizePreviousRoleEntry(raw) {
  if (!raw) return null;
  if (typeof raw === "string") {
    return classifyAuthorityAccount(raw, null);
  }
  if (typeof raw === "object") {
    const pubkey = nonEmptyAuthorityStr(raw.pubkey, raw.address);
    if (!pubkey) {
      return { pubkey: null, custody: "revoked", custodyRank: 0, onCurve: null, ownerProgram: null, programLabel: null };
    }
    const custody = typeof raw.custody === "string" && Object.hasOwn(CUSTODY_RANK, raw.custody)
      ? raw.custody
      : classifyAuthorityAccount(pubkey, raw.ownerProgram ? { owner: raw.ownerProgram } : null).custody;
    return {
      pubkey,
      custody,
      custodyRank: CUSTODY_RANK[custody],
      onCurve: typeof raw.onCurve === "boolean" ? raw.onCurve : null,
      ownerProgram: nonEmptyAuthorityStr(raw.ownerProgram),
      programLabel: typeof raw.programLabel === "string" ? raw.programLabel : null
    };
  }
  return null;
}

function extractSnapshotRoles(prev) {
  if (!prev || typeof prev !== "object") return null;
  const src = prev.authorities || prev.roles || prev.snapshot?.roles || prev;
  if (!src || typeof src !== "object") return null;
  const out = {};
  let anyRoleKey = false;
  for (const role of AUTHORITY_ROLES) {
    if (Object.hasOwn(src, role)) {
      anyRoleKey = true;
      out[role] = normalizePreviousRoleEntry(src[role]);
    }
  }
  if (anyRoleKey) return out;
  if (prev.authorities || prev.roles || prev.snapshot?.roles) return out;
  return null;
}

/**
 * Diff two authority custody states (before vs after) and detect rotations, custody downgrades
 * (e.g. multisig/PDA/pinned-issuer -> single-key EOA), and unexpected re-arming.
 */
export function diffAuthorityCustody(beforeState, afterState) {
  const prevRoles = extractSnapshotRoles(beforeState);
  const currRoles = extractSnapshotRoles(afterState);
  const alerts = [];
  if (!prevRoles || !currRoles) {
    return {
      compared: false,
      custodyDowngraded: false,
      authorityRotated: false,
      rotatedToSingleEoa: false,
      authorityRearmed: false,
      alerts
    };
  }

  let custodyDowngraded = false;
  let authorityRotated = false;
  let rotatedToSingleEoa = false;
  let authorityRearmed = false;

  for (const role of AUTHORITY_ROLES) {
    const prev = prevRoles[role] || { pubkey: null, custody: "revoked", custodyRank: 0 };
    const curr = currRoles[role] || { pubkey: null, custody: "revoked", custodyRank: 0 };

    if (!prev.pubkey && curr.pubkey) {
      authorityRearmed = true;
      alerts.push({
        code: "authority-rearmed",
        role,
        severity: "critical",
        fromPubkey: null,
        toPubkey: curr.pubkey,
        fromCustody: "revoked",
        toCustody: curr.custody,
        detail: `${role} became active (${curr.pubkey}, ${curr.custody}) after previously being revoked.`
      });
      continue;
    }

    if (prev.pubkey && !curr.pubkey) {
      continue; // Authority revoked — security improvement, not a downgrade.
    }

    if (prev.pubkey && curr.pubkey) {
      const pubkeyChanged = prev.pubkey !== curr.pubkey;
      const downgradedToSingleEoa =
        (prev.custody === "multisig-governance" || prev.custody === "pinned-issuer" || prev.custody === "program-pda") &&
        curr.custody === "single-eoa";
      const downgradedFromMultisig =
        prev.custody === "multisig-governance" &&
        curr.custody !== "multisig-governance" &&
        curr.custody !== "revoked";

      if (downgradedToSingleEoa || downgradedFromMultisig) {
        custodyDowngraded = true;
        if (pubkeyChanged) authorityRotated = true;
        if (curr.custody === "single-eoa") rotatedToSingleEoa = true;
        alerts.push({
          code: "authority-custody-downgrade",
          role,
          severity: "critical",
          fromPubkey: prev.pubkey,
          toPubkey: curr.pubkey,
          fromCustody: prev.custody,
          toCustody: curr.custody,
          detail: `${role} downgraded from ${prev.custody} (${prev.pubkey}) to ${curr.custody} (${curr.pubkey}) — prior trust rating invalidated.`
        });
      } else if (pubkeyChanged) {
        authorityRotated = true;
        if (curr.custody === "single-eoa") rotatedToSingleEoa = true;
        alerts.push({
          code: "authority-rotated",
          role,
          severity: curr.custody === "single-eoa" ? "critical" : "high",
          fromPubkey: prev.pubkey,
          toPubkey: curr.pubkey,
          fromCustody: prev.custody,
          toCustody: curr.custody,
          detail: `${role} rotated from ${prev.pubkey} (${prev.custody}) to ${curr.pubkey} (${curr.custody}) — prior trust rating invalidated.`
        });
      }
    }
  }

  return {
    compared: true,
    custodyDowngraded,
    authorityRotated,
    rotatedToSingleEoa,
    authorityRearmed,
    alerts
  };
}

/**
 * Evaluate full authority custody posture for a mint and optionally compare against a previous snapshot.
 */
export function evaluateAuthorityCustody({
  mintInfo,
  authorityAccounts = null,
  previousSnapshot = null,
  jupiterMeta = null
} = {}) {
  const issuer = classifyRegulatedIssuer(mintInfo, { jupiterMeta });
  const rawRoles = extractMintAuthorities(mintInfo);
  const acctMap = authorityAccounts && typeof authorityAccounts === "object" ? authorityAccounts : {};

  const authorities = {};
  let activeCount = 0;
  let singleEoaCount = 0;
  let multisigCount = 0;
  let pdaCount = 0;
  let pinnedIssuerCount = 0;

  for (const role of AUTHORITY_ROLES) {
    const pubkey = rawRoles[role];
    if (!pubkey) continue;
    const acct = Object.hasOwn(acctMap, pubkey) ? acctMap[pubkey] : null;
    const classified = classifyAuthorityAccount(pubkey, acct, {
      isPinnedIssuer: Boolean(issuer.isRegulatedIssuer)
    });
    authorities[role] = classified;
    activeCount += 1;
    if (classified.custody === "single-eoa") singleEoaCount += 1;
    else if (classified.custody === "multisig-governance") multisigCount += 1;
    else if (classified.custody === "program-pda") pdaCount += 1;
    else if (classified.custody === "pinned-issuer") pinnedIssuerCount += 1;
  }

  const diff = previousSnapshot
    ? diffAuthorityCustody(previousSnapshot, { authorities })
    : {
        compared: false,
        custodyDowngraded: false,
        authorityRotated: false,
        rotatedToSingleEoa: false,
        authorityRearmed: false,
        alerts: []
      };

  return {
    authorities,
    activeCount,
    singleEoaCount,
    multisigCount,
    pdaCount,
    pinnedIssuerCount,
    comparedToBaseline: diff.compared,
    custodyDowngraded: diff.custodyDowngraded,
    authorityRotated: diff.authorityRotated,
    rotatedToSingleEoa: diff.rotatedToSingleEoa,
    authorityRearmed: diff.authorityRearmed,
    alerts: diff.alerts
  };
}
