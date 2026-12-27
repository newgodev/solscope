// Thin pure-JS compatibility bindings for legacy Browser UI & VM test harnesses.
// Delegates 100% of parsing, scoring, verdict, firewall, replay, CSV, and policy logic to src/core/*.

import { decodeBase58, encodeBase58, isValidSolanaAddress } from "./base58.js";
import { computeExactSharePct, computeRoundTripLossBps, formatTokenAmount } from "./bigint-math.js";
import { decodeBase64, decodeBase64Strict, encodeBase64 } from "./bytes.js";
import { canonicalJson, sha256Bytes, sha256BytesHex, sha256Hex } from "./canonical.js";
import {
  CSV_AUDIT_LIMITS,
  auditAlertSignalsCsv,
  followerNetReturnPct,
  parseCsvRecords,
  parseTimestampSec
} from "./csv-audit.js";
import { deriveExtraAccountMetaListPda, isOnEd25519CurveSolana } from "./ed25519-curve.js";
import {
  decodePoolLpMint,
  evaluateLpSafety,
  evaluateLpSafetyFromMarkets
} from "./lp-verifier.js";
import { buildTlvByteOffsetTable, decodeExtraAccountMetaList, decodeMintBytes, evaluateTransferFeeSchedule } from "./mint-decoder.js";
import {
  ATOKEN_PROGRAM_ID,
  BPF_LOADER_UPGRADEABLE_PROGRAM_ID,
  COMPUTE_BUDGET_PROGRAM_ID,
  MEMO_V1_PROGRAM_ID,
  MEMO_V2_PROGRAM_ID,
  STAKE_PROGRAM_ID,
  SYSTEM_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  USDC_MINT,
  VERIFIED_PROTOCOL_REGISTRY,
  WSOL_MINT
} from "./program-ids.js";
import {
  decodeProgramDataAccount,
  decodeUpgradeableProgramAccount,
  inspectProgramCore
} from "./program-inspector-core.js";
import { runJudgeReplaySuiteSync } from "./replay-core.js";
import { sanitizeUntrustedText } from "./report-utils.js";
import {
  KNOWN_CANONICAL_VERIFIED,
  KNOWN_LST_MINTS,
  MAJOR_QUOTE_MINTS,
  MAX_MINT_ACCOUNT_BYTES,
  MAX_MINT_TLV_EXTENSIONS,
  REGULATED_RWA_MINTS,
  REGULATED_STABLECOIN_MINTS,
  classifyRegulatedIssuer,
  countUnknownExtensions,
  findExtensionByNameOrTypeId,
  isToken2022Mint,
  summarizeDexPools
} from "./risk-constants.js";
import {
  TRANSFER_TAX_FLOOR_BPS,
  computeExecutionRisk,
  deriveExecutionVerdict,
  evaluateLatentControl,
  feeCeilingBps,
  resolveNowUnixSec
} from "./risk-engine.js";
import { estimateConstantProductTrade, evaluateSlippageMetrics } from "./slippage-core.js";
import {
  HIDDEN_CPI_SIM_FIXTURE,
  KNOWN_PROGRAMS,
  TRUSTED_DEX_PROGRAMS,
  accountRowsToState,
  analyzeCompiledInstruction,
  analyzeParsedInstruction,
  analyzeParsedRpcTransaction,
  analyzeRawTransactionBase64Sync,
  applyCompiledSimulationResultCore,
  buildSimulationWatchPlan,
  computeFirewallDigest,
  decodeDexInstruction,
  decodeSolanaTransactionBytes,
  evaluateSimulatedBalanceDelta,
  extractDecodedOutflow,
  finalizeFirewallReport,
  simulationWatchList
} from "./tx-firewall.js";
import { VERSION } from "./version.js";

export const APP_VERSION = VERSION;
export const MAX_POLICY_SOL_BR = 1_000_000;
export function solToLamportsBig(sol) {
  if (sol === undefined || sol === null || sol === "") return 0n;
  const n = Number(sol);
  if (!Number.isFinite(n) || n < 0 || n > MAX_POLICY_SOL_BR) {
    throw new RangeError(`Invalid SOL amount: ${String(sol).slice(0, 32)}`);
  }
  return BigInt(Math.round(n * 1e9));
}

export class UnionFind {
  constructor(items = 0) {
    this.parent = new Map();
    if (typeof items === "number" && Number.isInteger(items) && items > 0) {
      for (let i = 0; i < items; i++) this.parent.set(i, i);
    } else if (items && typeof items[Symbol.iterator] === "function") {
      for (const item of items) this.parent.set(item, item);
    }
  }
  find(x) {
    if (!this.parent.has(x)) this.parent.set(x, x);
    let root = x;
    while (this.parent.get(root) !== root) root = this.parent.get(root);
    let cur = x;
    while (this.parent.get(cur) !== root) {
      const next = this.parent.get(cur);
      this.parent.set(cur, root);
      cur = next;
    }
    return root;
  }
  union(a, b) {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra === rb) return false;
    if (String(ra) < String(rb)) this.parent.set(rb, ra);
    else this.parent.set(ra, rb);
    return true;
  }
}
export const DRN_RULE_IDS = Object.freeze([
  "DRN-001", "DRN-002", "DRN-003", "DRN-004", "DRN-005", "DRN-006", "DRN-007",
  "DRN-008", "DRN-009", "DRN-010", "DRN-011", "DRN-012", "DRN-013", "DRN-014"
]);
export const TOKEN_2022_ID = TOKEN_2022_PROGRAM_ID;
export const SPL_TOKEN_ID = TOKEN_PROGRAM_ID;
export const SYSTEM_ID = SYSTEM_PROGRAM_ID;
export const STAKE_ID = STAKE_PROGRAM_ID;
export const COMPUTE_BUDGET_ID = COMPUTE_BUDGET_PROGRAM_ID;
export const BPF_UPGRADEABLE_LOADER = BPF_LOADER_UPGRADEABLE_PROGRAM_ID;
export const TRUSTED_DEX_SET_BR = TRUSTED_DEX_PROGRAMS;
export const REGULATED_STABLE_MINTS = REGULATED_STABLECOIN_MINTS;

export const b64ToBytes = decodeBase64;
export const bytesToB64 = encodeBase64;
export const isValidBase58Address = isValidSolanaAddress;
export const isOnEd25519CurveBrowser = isOnEd25519CurveSolana;
export const sha256HexSync = sha256Hex;
export const computeUnifiedRisk = computeExecutionRisk;
export const buildTlvByteMap = buildTlvByteOffsetTable;
export const estimateCpTrade = estimateConstantProductTrade;
export const decodeDexInstructionBr = decodeDexInstruction;
export const analyzeRawBase64Browser = analyzeRawTransactionBase64Sync;
export const finalizeBrowserTxVerdict = finalizeFirewallReport;
export const parseTimestampSecBrowser = parseTimestampSec;
export const auditCsvBrowser = auditAlertSignalsCsv;
export const decodeProgramDataHeader = decodeProgramDataAccount;
export const runJudgeReplayCore = runJudgeReplaySuiteSync;

/**
 * Legacy browser mint decoder name -> delegates 100% to shared decodeMintBytes!
 */
export function decodeMintBinary(bytesOrB64, ownerProgram = TOKEN_2022_PROGRAM_ID, currentEpoch = null, mintAddress = "") {
  const realMint = typeof mintAddress === "string" && mintAddress.trim() ? mintAddress.trim() : null;
  const unified = decodeMintBytes(realMint, bytesOrB64, ownerProgram, { currentEpoch });
  const ext = unified.extensionSummary || {};
  const compatExts = (unified.extensions || []).map((e) => {
    const d = e?.data && typeof e.data === "object" ? e.data : null;
    if (!d) return { ...e };
    const extra = {
      paused: d.paused,
      authority: d.authority,
      delegate: d.delegate,
      programId: d.programId,
      state: d.state,
      accountState: d.state,
      closeAuthority: d.closeAuthority,
      configAuthority: d.transferFeeConfigAuthority,
      feeBps: e.name === "TransferFeeConfig" ? (ext.transferFeeBps ?? d.activeBasisPoints) : undefined,
      effectiveMultiplier: d.multiplier,
      pendingChange: e.name === "ScaledUiAmount" ? (d.newMultiplier != null && d.multiplier != null && d.newMultiplier !== d.multiplier) : undefined
    };
    if (e.name === "ScaledUiAmount") extra.active = Boolean(d.authority || (d.multiplier != null && d.multiplier !== 1) || (d.newMultiplier != null && d.newMultiplier !== d.multiplier));
    else if (e.name === "ConfidentialTransferMint") extra.active = d.isDormant === false || Boolean(d.authority || d.auditorElgamalPubkey || d.autoApproveNewAccounts === true);
    else if (e.name === "ConfidentialTransferFeeConfig") extra.active = Boolean(d.authority || d.harvestToMintEnabled || d.hasNonZeroWithheldAmount);
    else if (e.name === "ConfidentialMintBurn") extra.active = Boolean(d.supplyElgamalPubkey || d.hasNonZeroConfidentialSupply || d.hasNonZeroPendingBurn);
    else if (e.name === "Pausable") extra.active = Boolean(d.paused || d.authority);
    return { ...e, ...extra };
  });
  const displayMint = realMint || unified.mint || "UnknownMint11111111111111111111111111111111";
  return {
    ...unified,
    mint: displayMint,
    address: displayMint,
    extensions: compatExts,
    _unified: unified,
    standard: unified.tokenStandard,
    supplyFormatted: unified.supplyDisplay,
    transferFeeBps: ext.transferFeeBps !== undefined ? ext.transferFeeBps : 0,
    hasActiveTransferFee: Boolean(ext.hasActiveTransferFee),
    transferFeeConfigAuthority: ext.transferFeeConfigAuthority ?? null,
    withdrawWithheldAuthority: ext.withdrawWithheldAuthority ?? null,
    transferFeeSchedule: ext.transferFeeSchedule ?? null,
    permanentDelegate: ext.permanentDelegate ?? null,
    transferHookProgram: ext.transferHookProgram ?? null,
    transferHookAuthority: ext.transferHookAuthority ?? null,
    defaultAccountState: ext.defaultAccountState ?? null,
    mintCloseAuthority: ext.mintCloseAuthority ?? null,
    isPausable: Boolean(ext.isPausable),
    pausableAuthority: ext.pausableAuthority ?? null,
    isPaused: Boolean(ext.isPaused),
    isNonTransferable: Boolean(ext.isNonTransferable),
    scaledUiAmount: ext.scaledUiAmount ?? null,
    interestBearing: ext.interestBearing ?? null,
    confidentialTransfer: ext.confidentialTransfer ?? null,
    metadataPointer: ext.metadataPointer ?? null,
    permissionedBurnAuthority: ext.permissionedBurnAuthority ?? null,
    inlineMetadata: ext.inlineMetadata ?? null
  };
}

export function toUnifiedMintInfo(bm, mint) {
  if (!bm || typeof bm !== "object") return bm;
  const effMint = mint || bm.mint || bm.address || "";
  if (bm._unified) {
    const u = bm._unified;
    const isRealEffMint = Boolean(effMint && effMint !== "UnknownMint11111111111111111111111111111111");
    let nextSummary = u.extensionSummary;
    let nextExtensions = u.extensions;
    if (isRealEffMint && effMint !== u.mint) {
      if (Array.isArray(u.extensions) && u.extensions.some((e) => e && (e.typeId === 19 || e.typeId === 21 || e.typeId === 23))) {
        nextExtensions = u.extensions.map((e) => {
          if (!e || e.decodeError || !e.data) return e;
          if (e.typeId === 19 && e.data.mint && e.data.mint !== effMint) {
            return { ...e, decodeError: `TokenMetadata mint mismatch (${e.data.mint} != ${effMint})` };
          }
          if (e.typeId === 21 && e.data.mint && e.data.mint !== effMint) {
            return { ...e, decodeError: `TokenGroup mint mismatch (${e.data.mint} != ${effMint})` };
          }
          if (e.typeId === 23 && e.data.mint && e.data.mint !== effMint) {
            return { ...e, decodeError: `TokenGroupMember mint mismatch (${e.data.mint} != ${effMint})` };
          }
          return e;
        });
      }
      if (nextSummary) {
        nextSummary = { ...nextSummary };
        const metaExt = (nextExtensions || []).find((e) => e && e.name === "TokenMetadata");
        if (nextSummary.metadataPointer) {
          const ma = nextSummary.metadataPointer.metadataAddress;
          nextSummary.metadataPointer = {
            ...nextSummary.metadataPointer,
            isSelfContained: ma === effMint,
            isExternal: ma != null && ma !== effMint,
            mintMatchesPointer: metaExt?.data?.mint ? metaExt.data.mint === effMint : null
          };
        }
        if (nextSummary.groupPointer) {
          const ga = nextSummary.groupPointer.groupAddress;
          nextSummary.groupPointer = {
            ...nextSummary.groupPointer,
            isExternal: ga != null && ga !== effMint
          };
        }
        if (nextSummary.groupMemberPointer) {
          const gma = nextSummary.groupMemberPointer.memberAddress;
          nextSummary.groupMemberPointer = {
            ...nextSummary.groupMemberPointer,
            isExternal: gma != null && gma !== effMint
          };
        }
      }
    }
    return {
      ...u,
      mint: effMint,
      address: effMint,
      extensions: nextExtensions,
      isNativeWrappedSol: !u.isToken2022 && u.programId === TOKEN_PROGRAM_ID && effMint === WSOL_MINT && !u.mintAuthority && !u.freezeAuthority,
      extensionSummary: nextSummary
    };
  }
  const exts = Array.isArray(bm.extensions) ? bm.extensions : [];
  const es = bm.extensionSummary || {};
  const feeExt = findExtensionByNameOrTypeId(exts, "TransferFeeConfig", 1) || exts.find((e) => e && (e.name === "TransferFeeConfig" || e.typeId === 1));
  const pauseExt = findExtensionByNameOrTypeId(exts, "Pausable", 26);
  const scaleExt = findExtensionByNameOrTypeId(exts, "ScaledUiAmount", 25);
  const hookExt = findExtensionByNameOrTypeId(exts, "TransferHook", 14) || exts.find((e) => e && (e.name === "TransferHook" || e.typeId === 14));
  const closeExt = findExtensionByNameOrTypeId(exts, "MintCloseAuthority", 3);
  const permExt = findExtensionByNameOrTypeId(exts, "PermanentDelegate", 12);
  const burnExt = findExtensionByNameOrTypeId(exts, "PermissionedBurn", 28);
  const intExt = findExtensionByNameOrTypeId(exts, "InterestBearingConfig", 10);
  const defExt = findExtensionByNameOrTypeId(exts, "DefaultAccountState", 6);
  const nonTxExt = findExtensionByNameOrTypeId(exts, "NonTransferable", 9);
  const metaPtrExt = findExtensionByNameOrTypeId(exts, "MetadataPointer", 18);
  const confMintExt = findExtensionByNameOrTypeId(exts, "ConfidentialTransferMint", 4);
  const confFeeExt = findExtensionByNameOrTypeId(exts, "ConfidentialTransferFeeConfig", 16);
  const confMbExt = findExtensionByNameOrTypeId(exts, "ConfidentialMintBurn", 24);
  const grpPtrExt = findExtensionByNameOrTypeId(exts, "GroupPointer", 20);
  const grpExt = findExtensionByNameOrTypeId(exts, "TokenGroup", 21);
  const grpMemPtrExt = findExtensionByNameOrTypeId(exts, "GroupMemberPointer", 22);
  const grpMemExt = findExtensionByNameOrTypeId(exts, "TokenGroupMember", 23);
  const derivedMetaPtr = metaPtrExt?.data ? { authority: metaPtrExt.data.authority ?? null, metadataAddress: metaPtrExt.data.metadataAddress ?? null, isSelfContained: Boolean(effMint && metaPtrExt.data.metadataAddress === effMint), isExternal: Boolean(metaPtrExt.data.metadataAddress && effMint && metaPtrExt.data.metadataAddress !== effMint) } : null;
  const derivedConf = (confMintExt || confFeeExt || confMbExt) ? { authority: confMintExt?.data?.authority ?? null, feeAuthority: confFeeExt?.data?.authority ?? null, autoApproveNewAccounts: Boolean(confMintExt?.data?.autoApproveNewAccounts), auditorElgamalPubkey: confMintExt?.data?.auditorElgamalPubkey ?? null, hasConfidentialMintBurn: Boolean(confMbExt), hasConfidentialTransferFee: Boolean(confFeeExt) } : null;
  const derivedGrpPtr = grpPtrExt?.data ? { authority: grpPtrExt.data.authority ?? null, groupAddress: grpPtrExt.data.groupAddress ?? null, isExternal: Boolean(grpPtrExt.data.groupAddress && effMint && grpPtrExt.data.groupAddress !== effMint) } : null;
  const derivedGrpMemPtr = grpMemPtrExt?.data ? { authority: grpMemPtrExt.data.authority ?? null, memberAddress: grpMemPtrExt.data.memberAddress ?? null, isExternal: Boolean(grpMemPtrExt.data.memberAddress && effMint && grpMemPtrExt.data.memberAddress !== effMint) } : null;
  const rawFeeBps = es.transferFeeBps !== undefined ? es.transferFeeBps : (bm.transferFeeBps !== undefined ? bm.transferFeeBps : (feeExt && !feeExt.decodeError ? feeExt.data?.activeBasisPoints : 0));
  const activeFeeBps = rawFeeBps === null ? null : Number(rawFeeBps ?? 0);
  const feeSched = es.transferFeeSchedule ?? bm.transferFeeSchedule ?? (feeExt && !feeExt.decodeError ? evaluateTransferFeeSchedule(feeExt.data, null) : null);
  const effIsT22 = isToken2022Mint(bm) || activeFeeBps > 0;
  return {
    mint: effMint,
    address: effMint,
    programId: bm.programId || (effIsT22 ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID),
    tokenStandard: bm.tokenStandard || bm.standard || (effIsT22 ? "Token-2022" : "SPL Token"),
    isToken2022: effIsT22,
    isNativeWrappedSol: !effIsT22 && (bm.programId || TOKEN_PROGRAM_ID) === TOKEN_PROGRAM_ID && effMint === WSOL_MINT && !bm.mintAuthority && !bm.freezeAuthority,
    accountBytes: bm.accountBytes ?? (bm.isToken2022 ? 166 : 82),
    decimals: bm.decimals ?? 0,
    supplyRaw: String(bm.supplyRaw ?? "0"),
    supplyExact: bm.supplyExact ?? String(bm.supplyRaw ?? "0"),
    supplyDisplay: bm.supplyDisplay ?? bm.supplyFormatted ?? String(bm.supplyRaw ?? "0"),
    isInitialized: bm.isInitialized !== false,
    mintAuthority: bm.mintAuthority ?? null,
    freezeAuthority: bm.freezeAuthority ?? null,
    extensions: exts,
    extensionSummary: {
      names: Array.isArray(es.names) ? es.names : exts.map((e) => (typeof e === "string" ? e : e?.name)).filter(Boolean),
      hasActiveTransferFee: Boolean(es.hasActiveTransferFee ?? bm.hasActiveTransferFee ?? activeFeeBps > 0),
      transferFeeBps: activeFeeBps,
      transferFeeConfigAuthority: es.transferFeeConfigAuthority ?? bm.transferFeeConfigAuthority ?? feeExt?.data?.transferFeeConfigAuthority ?? null,
      withdrawWithheldAuthority: es.withdrawWithheldAuthority ?? bm.withdrawWithheldAuthority ?? feeExt?.data?.withdrawWithheldAuthority ?? null,
      transferFeeSchedule: feeSched,
      permanentDelegate: es.permanentDelegate ?? bm.permanentDelegate ?? permExt?.data?.delegate ?? null,
      transferHookProgram: es.transferHookProgram ?? bm.transferHookProgram ?? hookExt?.data?.programId ?? null,
      transferHookAuthority: es.transferHookAuthority ?? bm.transferHookAuthority ?? hookExt?.data?.authority ?? null,
      defaultAccountState: es.defaultAccountState ?? bm.defaultAccountState ?? defExt?.data?.state ?? null,
      mintCloseAuthority: es.mintCloseAuthority ?? bm.mintCloseAuthority ?? closeExt?.data?.closeAuthority ?? null,
      isPausable: Boolean(es.isPausable ?? bm.isPausable ?? (pauseExt && !pauseExt.decodeError)),
      pausableAuthority: es.pausableAuthority ?? bm.pausableAuthority ?? (pauseExt && !pauseExt.decodeError ? (pauseExt.data?.authority ?? pauseExt.authority ?? null) : null),
      isPaused: Boolean(es.isPaused ?? bm.isPaused ?? pauseExt?.data?.paused),
      unknownExtensionCount: Math.max(Number(es.unknownExtensionCount || 0) || 0, countUnknownExtensions(exts)),
      isNonTransferable: Boolean(es.isNonTransferable ?? bm.isNonTransferable ?? (nonTxExt && !nonTxExt.decodeError)),
      scaledUiAmount: es.scaledUiAmount ?? bm.scaledUiAmount ?? (scaleExt?.data && "multiplier" in scaleExt.data ? scaleExt.data : null),
      interestBearing: es.interestBearing ?? bm.interestBearing ?? (intExt?.data && "currentRateBps" in intExt.data ? intExt.data : null),
      confidentialTransfer: es.confidentialTransfer ?? bm.confidentialTransfer ?? derivedConf,
      metadataPointer: es.metadataPointer ?? bm.metadataPointer ?? derivedMetaPtr,
      groupPointer: es.groupPointer ?? bm.groupPointer ?? derivedGrpPtr,
      tokenGroup: es.tokenGroup ?? bm.tokenGroup ?? grpExt?.data ?? null,
      groupMemberPointer: es.groupMemberPointer ?? bm.groupMemberPointer ?? derivedGrpMemPtr,
      tokenGroupMember: es.tokenGroupMember ?? bm.tokenGroupMember ?? grpMemExt?.data ?? null,
      permissionedBurnAuthority: es.permissionedBurnAuthority ?? bm.permissionedBurnAuthority ?? burnExt?.data?.authority ?? null,
      inlineMetadata: es.inlineMetadata ?? bm.inlineMetadata ?? null
    }
  };
}

/**
 * Exact 4-argument browser slippage adapter matching docs/live-app.js callers:
 *   buildBrowserSlippage(topPoolLiquidityUsd, transferFeeBps = 0, jupiterQuotes = null, lpFeeBps = 25)
 */
export function buildBrowserSlippage(topPoolLiquidityUsd, transferFeeBps = 0, jupiterQuotes = null, lpFeeBps = 25) {
  const sizes = [100, 1000, 10000];
  let rawFee = transferFeeBps;
  let jq = jupiterQuotes;
  if (transferFeeBps && typeof transferFeeBps === "object") {
    jq = transferFeeBps;
    rawFee = Math.max(Number(jq.transferFeeBps || 0) || 0, Number(jq.transferFeeBpsUsed || 0) || 0);
  }
  const nFee = Number(rawFee);
  const feeBps = Number.isFinite(nFee) && nFee > 0 ? Math.min(10000, nFee) : 0;
  const liveBySize = new Map();
  if (jq && Array.isArray(jq.rows)) {
    for (const r of jq.rows) {
      if (r && typeof r.tradeUsd === "number") liveBySize.set(r.tradeUsd, r);
    }
  }
  const rows = sizes.map((tradeUsd) => {
    const cp = estimateConstantProductTrade(tradeUsd, topPoolLiquidityUsd, lpFeeBps, feeBps);
    const lqRaw = liveBySize.get(tradeUsd) || null;
    const lq = lqRaw?.jupiterLive && typeof lqRaw.jupiterLive === "object" ? { ...lqRaw, ...lqRaw.jupiterLive } : lqRaw;
    const availExplicitFalse = lq?.available === false;
    let rawLive = null;
    if (lq && typeof lq.rawRoundTripBps === "number" && Number.isFinite(lq.rawRoundTripBps)) {
      if (!availExplicitFalse || lq.rawRoundTripBps < 0) rawLive = lq.rawRoundTripBps;
    } else if (lq && !availExplicitFalse && typeof lq.roundTripBps === "number" && Number.isFinite(lq.roundTripBps)) {
      rawLive = lq.roundTripBps;
    } else if (lq && !availExplicitFalse && typeof lq.liveBps === "number" && Number.isFinite(lq.liveBps)) {
      rawLive = lq.liveBps;
    } else if (tradeUsd === 1000 && typeof jq?.rt1kBps === "number" && Number.isFinite(jq.rt1kBps)) {
      rawLive = jq.rt1kBps;
    } else if (tradeUsd === 10000 && typeof jq?.rt10kBps === "number" && Number.isFinite(jq.rt10kBps)) {
      rawLive = jq.rt10kBps;
    }
    const isNeg = rawLive !== null && rawLive < 0;
    const invalidAvailLive = Boolean(lq?.available === true && rawLive === null);
    const isAnom = isNeg || invalidAvailLive || Boolean(lq?.quoteAnomaly || lqRaw?.quoteAnomaly);
    const isSkipped = Boolean(jq?.status === "skipped" || jq?.status === "pending" || lq?.skipped);
    const jqFailed = jq?.status === "unavailable" || jq?.status === "error" || jq?.status === "failed" || Boolean(jq?.liveQuoteFailed);
    const liveFailed = Boolean(!isSkipped && (rawLive === null || availExplicitFalse) && (lq?.error || jqFailed));
    const jupiterLive = (rawLive !== null && !availExplicitFalse)
      ? { available: true, roundTripBps: isNeg ? 0 : rawLive, rawRoundTripBps: rawLive, quoteAnomaly: isAnom }
      : { available: false, skipped: isSkipped, ...(isNeg ? { rawRoundTripBps: rawLive, quoteAnomaly: true } : {}), ...(invalidAvailLive ? { quoteAnomaly: true } : {}), error: liveFailed ? (lq?.error || jq?.reason || "unavailable") : undefined };
    return {
      tradeUsd,
      modelBps: cp.available ? cp.roundTripModelBps : null,
      liveBps: (jupiterLive.available && !isAnom) ? jupiterLive.roundTripBps : null,
      liveError: jupiterLive.error || null,
      quoteAnomaly: isAnom,
      constantProduct: cp,
      jupiterLive
    };
  });
  const metrics = evaluateSlippageMetrics({
    rows,
    topPoolLiquidityUsd,
    lpFeeBps,
    transferFeeBps: feeBps,
    quoteAnomaly: Boolean(jq?.quoteAnomaly),
    routeMismatch: Boolean(jq?.routeMismatch),
    liveQuoteFailed: Boolean(jq?.liveQuoteFailed)
  });
  const anyLive = rows.some((r) => r.jupiterLive?.available);
  const liveStatus = anyLive ? "live" : (jq?.status === "pending" ? "pending" : (jq?.status === "skipped" ? "skipped" : "unavailable"));
  return {
    rows,
    liveStatus,
    transferFeeBps: feeBps,
    transferFeeBpsUsed: feeBps,
    effective10kRoundTripBps: metrics.effective10kRoundTripBps,
    effective1kRoundTripBps: metrics.effective1kRoundTripBps,
    routeMismatch: metrics.routeMismatch,
    quoteAnomaly: metrics.quoteAnomaly,
    liveQuoteFailed: metrics.liveQuoteFailed
  };
}

export function decodeTxBrowser(b64) {
  const raw = typeof b64 === "string"
    ? decodeBase64Strict(b64)
    : ((ArrayBuffer.isView(b64) && b64.BYTES_PER_ELEMENT === 1) ? new Uint8Array(b64.buffer, b64.byteOffset, b64.byteLength) : new Uint8Array(0));
  return decodeSolanaTransactionBytes(raw);
}

export function analyzeCompiledInnerIxBrowser(ix, feePayer, signers = new Set()) {
  const res = analyzeCompiledInstruction(ix, feePayer, signers, { isInnerCpi: true });
  return res.findings || [];
}

export function applySimulationToReport(report, preRows, simValue, source = "offline-fixture", endpoint = source) {
  if (!report || typeof report !== "object") return report;
  const ctx = report._simCtx || {};
  const decoded = ctx.decoded || report;
  const signerList = ctx.signers instanceof Set
    ? [...ctx.signers]
    : (Array.isArray(ctx.signers) ? ctx.signers : (report.feePayer ? [report.feePayer] : []));
  const signers = new Set(signerList.filter(Boolean));
  if (report.feePayer) signers.add(report.feePayer);
  const resolvedAltWritable = Array.isArray(ctx.resolvedAltWritable) ? ctx.resolvedAltWritable : [];
  const resolvedAltKeys = Array.isArray(ctx.resolvedAltKeys) ? ctx.resolvedAltKeys : [];
  const findings = Array.isArray(report.findings) ? [...report.findings] : [];
  const watchPlan = buildSimulationWatchPlan(decoded, report.decodedOutflow, { resolvedAltWritable });
  const simulation = applyCompiledSimulationResultCore({
    decoded,
    decodedOutflow: report.decodedOutflow,
    signers,
    findings,
    watchPlan,
    preRows,
    simValue,
    simSource: source,
    endpoint: endpoint || source,
    resolvedAltKeys
  });
  const finalized = finalizeFirewallReport({
    source: report.source || "raw-base64",
    version: report.version || "legacy",
    byteLength: report.byteLength || 0,
    rawTxSha256: report.rawTxSha256 || null,
    messageSha256: report.messageSha256 || null,
    recentBlockhash: report.recentBlockhash ?? decoded?.recentBlockhash ?? null,
    signature: report.signature ?? null,
    feePayer: report.feePayer || null,
    accountCount: report.accountCount ?? (Array.isArray(report.accountKeys) ? report.accountKeys.length : 0),
    accountKeys: report.accountKeys || [],
    instructions: report.instructions || report.rows || [],
    altCount: report.altCount || 0,
    resolvedAltKeys,
    decodedOutflow: report.decodedOutflow,
    simulation,
    findings
  });
  finalized._simCtx = report._simCtx;
  Object.assign(report, finalized);
  try { report.firewallDigest = computeFirewallDigest(report); } catch {}
  return report;
}

export function innerInstructionFindings(innerGroupsOrIx, feePayer, outerIdx = 0) {
  const out = [];
  const signers = feePayer ? new Set([feePayer]) : undefined;
  const esc = (f, idxLabel) => {
    const up = f.id === "DRN-006" && f.severity === "MEDIUM" ? { ...f, severity: "HIGH", sev: "HIGH", points: 35, pts: 35 } : f;
    return { ...up, title: `[CPI] ${up.title}`, detail: `[CPI via instruction #${idxLabel}] ${up.detail}` };
  };
  if (innerGroupsOrIx && !Array.isArray(innerGroupsOrIx) && typeof innerGroupsOrIx === "object") {
    const res = analyzeParsedInstruction(innerGroupsOrIx, feePayer, { isInnerCpi: true, signers });
    for (const f of res.ixFindings) out.push(esc(f, outerIdx));
    return out;
  }
  for (const grp of Array.isArray(innerGroupsOrIx) ? innerGroupsOrIx : []) {
    for (const ix of grp?.instructions || []) {
      const res = analyzeParsedInstruction(ix, feePayer, { isInnerCpi: true, signers });
      for (const f of res.ixFindings) out.push(esc(f, grp.index ?? outerIdx));
    }
  }
  return out;
}

export function parseCsvRfc(text) {
  try {
    const records = parseCsvRecords(text, { maxRows: CSV_AUDIT_LIMITS.maxTradeRows });
    const headers = records.length > 0 ? Object.keys(records[0]) : [];
    return { headers, records };
  } catch {
    return { headers: [], records: [] };
  }
}

export function reclassifyClusterVerdict(cluster) {
  if (!cluster || typeof cluster !== "object") return cluster;
  const total = Number(cluster.analyzedWalletCount ?? cluster.funderCoverage?.total ?? 0);
  const fCov = Number(cluster.walletsWithFunder ?? cluster.funderCoverage?.covered ?? 0);
  const tCov = Number(cluster.walletsWithTiming ?? cluster.timingCoverage?.covered ?? 0);
  const pubF = Math.max(
    Number(cluster.walletsWithPublicFunder ?? 0),
    Array.isArray(cluster.excludedPublicFunders) ? cluster.excludedPublicFunders.length : 0
  );
  const nodeWallets = Array.isArray(cluster.nodes) && cluster.nodes.length > 0 ? new Set(cluster.nodes.map((n) => n?.wallet).filter(Boolean)) : null;
  const unres = Array.isArray(cluster.unresolvedWallets)
    ? cluster.unresolvedWallets.filter((u) => {
        if (!u || typeof u !== "object") return true;
        if (u.reason === "amm_pool_excluded" || u.reason === "exchange_wallet_excluded" || u.reason === "protocol_pda_excluded") return false;
        if (nodeWallets && u.wallet && !nodeWallets.has(u.wallet)) return false;
        return true;
      }).length
    : 0;
  const isVerifiedNodePda = (n) => {
    if (!n || n.ownerType !== "verified-protocol-pda") return false;
    if (n.ownerOnCurve === true) return false;
    if (
      n.cancelable === true || n.cancellable === true || n.revocable === true ||
      n.cancelableBySender === true || n.cancelableByRecipient === true ||
      n.withdrawable === true || n.mutable === true ||
      Boolean(n.cancelAuthority) || Boolean(n.withdrawAuthority)
    ) return false;
    if (n.owner && n.wallet && n.owner !== n.wallet) return false;
    const ownerAddrs = [n.owner, n.wallet].filter((a) => a !== undefined && a !== null && a !== "");
    const addrs = ownerAddrs.length > 0
      ? ownerAddrs
      : [n.address].filter((a) => a !== undefined && a !== null && a !== "");
    if (addrs.length === 0) return false;
    for (const a of addrs) {
      if (typeof a !== "string" || !isValidSolanaAddress(a) || isOnEd25519CurveSolana(a)) return false;
    }
    const addr = addrs[0];
    const prog = n.pdaControllerProgram || null;
    if (prog && Object.hasOwn(VERIFIED_PROTOCOL_REGISTRY.defiPrograms, prog)) return true;
    if (Object.hasOwn(VERIFIED_PROTOCOL_REGISTRY.signerPdas, addr)) return true;
    return false;
  };
  const isNodeOffCurvePda = (n) => {
    if (!n || typeof n !== "object") return false;
    const addr = n.wallet || n.owner || n.address || null;
    if (typeof addr === "string" && isValidSolanaAddress(addr)) {
      return !isOnEd25519CurveSolana(addr);
    }
    return n.ownerOnCurve === false || n.ownerType === "unverified-pda" || n.ownerType === "multisig-pda" || n.ownerType === "verified-protocol-pda";
  };
  const hasNodeUnvPda = Array.isArray(cluster.nodes) && cluster.nodes.some((n) => {
    if (!n) return false;
    if (isVerifiedNodePda(n)) return false;
    return isNodeOffCurvePda(n) || n.ownerType === "unverified-pda" || n.ownerType === "multisig-pda" || n.ownerType === "verified-protocol-pda";
  });
  const hasUnvPda = Boolean(cluster.creatorLink?.unverifiedPdaWarning || hasNodeUnvPda);
  const hasCollapseEvidence = Boolean(
    cluster.creatorLink?.detected ||
    (Array.isArray(cluster.clusters) && cluster.clusters.length > 0) ||
    Number(cluster.largestCluster?.walletCount || 0) >= 2 ||
    (cluster.effectiveActorCount !== null && cluster.effectiveActorCount !== undefined && typeof cluster.effectiveActorCount !== "boolean" && String(cluster.effectiveActorCount).trim() !== "" && Number.isFinite(Number(cluster.effectiveActorCount)) && Number(cluster.effectiveActorCount) < total) ||
    Number(cluster.collapseRatio || 0) > 0 ||
    Number(cluster.collapsePct || 0) > 0 ||
    Number(cluster.hhiDelta || 0) > 0
  );
  const hasFull = total >= 2 && fCov === total && tCov === total && unres === 0 && pubF === 0 && !hasUnvPda && !hasCollapseEvidence;
  const hasPartial = fCov > 0 || tCov > 0 || pubF > 0;
  const effActors = Number(cluster.effectiveActorCount ?? total);
  if (cluster.verdict === "INDEPENDENT_PASS" && hasCollapseEvidence) {
    return {
      ...cluster,
      verdict: cluster.creatorLink?.detected || Number(cluster.collapseRatio || 0) >= 0.3 || Number(cluster.collapsePct || 0) >= 30 ? "CABAL_ALERT" : "COORDINATED_OBSERVATION",
      headline: "Contradictory cluster collapse evidence detected (cannot certify INDEPENDENT_PASS — fail-closed)."
    };
  }
  if (cluster.verdict === "INDEPENDENT_PASS" && !hasFull) {
    const nextVerdict = hasPartial ? "INCONCLUSIVE" : "UNAVAILABLE";
    const headline = nextVerdict === "UNAVAILABLE"
      ? `UNAVAILABLE: no funder or timing telemetry resolved across ${total} analyzed wallet(s) — independence unproven`
      : `INCONCLUSIVE (PARTIAL COVERAGE): no links found across observed wallets, but coverage is incomplete (funder ${fCov}/${total}, CEX-filtered ${pubF}, timing ${tCov}/${total}, unresolved ${unres}) — independence unproven`;
    const next = { ...cluster, verdict: nextVerdict, headline };
    if (cluster.actorBoundStatement !== undefined) {
      next.actorBoundStatement = nextVerdict === "UNAVAILABLE"
        ? `At most ${effActors} effective actor(s) across ${total} wallet(s) (0/${total} funder, 0/${total} timing telemetry resolved — independence unproven).`
        : `At most ${effActors} effective actor(s) observed across ${total} wallet(s) (partial coverage: funder ${fCov}/${total}, timing ${tCov}/${total}, CEX-filtered ${pubF}, unresolved ${unres} — lower bound unproven).`;
    }
    return next;
  }
  if (cluster.verdict === "UNAVAILABLE" && hasPartial) {
    const headline = `INCONCLUSIVE (PARTIAL COVERAGE): partial telemetry observed (funder ${fCov}/${total}, CEX-filtered ${pubF}, timing ${tCov}/${total}, unresolved ${unres}) — independence unproven`;
    const next = { ...cluster, verdict: "INCONCLUSIVE", headline };
    if (cluster.actorBoundStatement !== undefined) {
      next.actorBoundStatement = `At most ${effActors} effective actor(s) observed across ${total} wallet(s) (partial coverage: funder ${fCov}/${total}, timing ${tCov}/${total}, CEX-filtered ${pubF}, unresolved ${unres} — lower bound unproven).`;
    }
    return next;
  }
  return cluster;
}

export { decodeExtraAccountMetaList };

export {
  decodeBase58, encodeBase58, isValidSolanaAddress, deriveExtraAccountMetaListPda,
  decodeBase64, decodeBase64Strict, encodeBase64,
  computeExactSharePct, computeRoundTripLossBps, formatTokenAmount,
  canonicalJson, sha256Bytes, sha256BytesHex, sha256Hex,
  CSV_AUDIT_LIMITS, auditAlertSignalsCsv, followerNetReturnPct, parseCsvRecords, parseTimestampSec,
  decodePoolLpMint, evaluateLpSafety, evaluateLpSafetyFromMarkets,
  ATOKEN_PROGRAM_ID, COMPUTE_BUDGET_PROGRAM_ID, MEMO_V1_PROGRAM_ID, MEMO_V2_PROGRAM_ID, USDC_MINT, WSOL_MINT,
  decodeProgramDataAccount, decodeUpgradeableProgramAccount, inspectProgramCore,
  sanitizeUntrustedText,
  KNOWN_CANONICAL_VERIFIED, KNOWN_LST_MINTS, MAJOR_QUOTE_MINTS,
  MAX_MINT_ACCOUNT_BYTES, MAX_MINT_TLV_EXTENSIONS,
  REGULATED_RWA_MINTS, REGULATED_STABLECOIN_MINTS, classifyRegulatedIssuer, summarizeDexPools,
  TRANSFER_TAX_FLOOR_BPS, computeExecutionRisk, deriveExecutionVerdict, evaluateLatentControl, feeCeilingBps, resolveNowUnixSec, VERIFIED_PROTOCOL_REGISTRY,
  HIDDEN_CPI_SIM_FIXTURE, KNOWN_PROGRAMS, accountRowsToState, analyzeCompiledInstruction, analyzeParsedRpcTransaction,
  evaluateSimulatedBalanceDelta, extractDecodedOutflow, simulationWatchList
};
