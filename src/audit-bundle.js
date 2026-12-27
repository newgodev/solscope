// SolScope v1.4.0 — Hash-Linked Cross-Layer Audit Bundle (`solscope bundle`, MCP tool #9, GET /api/audit-bundle).
//
// buildAuditBundle() chains 5 cryptographically linked sections into ONE reproducible JSON proof packet:
//   1. mintLayer      — mint address, rawAccountSha256, Token-2022 TLV byte-offset table, Trade Ticket, risk
//   2. clusterLayer   — verdict, atMostEffectiveActors, funder/timing coverage, unresolvedWallets[]
//   3. executionLayer — optional tx firewall verdict (DRN-001..008) + agent policy gate (advisoryOnly: true)
//   4. partnerLayer   — Solscan v2 / Birdeye / RPC provider sections, each tagged with an explicit sourceMode
//   5. notConfirmed[] — machine-readable ledger of everything that could NOT be verified in this run
//
// Sealing: layerHash[i] = SHA-256(canonicalJson({ index, name, prevLayerHash, body })) with
// prevLayerHash[0] = 64 zeros, and bundleSha256 = SHA-256(canonicalJson({ schema, toolVersion, generatedAt,
// subject, layerHashes })). Any edit to any byte of any layer breaks the chain from that layer onward.
// docs/audit-bundle.js implements the identical seal + verifier in the browser (parity-tested).
//
// Zero raw BigInt: every large integer is carried as a decimal string (assertNoBigInt enforced before sealing).

import { createPublicKey, verify as cryptoVerify } from "node:crypto";
import { assertNoBigInt, canonicalJson, sha256BytesHex, sha256Hex } from "./canonical.js";
import { decodeBase58, isValidSolanaAddress } from "./core/base58.js";
import { decodeBase64Strict } from "./core/bytes.js";
import { buildTlvByteOffsetTable as buildTlvByteOffsetTableCore } from "./core/mint-decoder.js";
import { isRiskFactorActive, sanitizeUntrustedText } from "./report-utils.js";
import { deriveExecutionVerdict, tierFromScore } from "./risk-engine.js";
import { detectRpcProvider, redactRpcUrl } from "./rpc-client.js";
import { buildTradeTicket } from "./trade-ticket.js";
import { VERSION } from "./version.js";

export const AUDIT_BUNDLE_SCHEMA = "solscope.audit-bundle.v1";
export const AUDIT_BUNDLE_INTEGRITY_MODE_UNSIGNED = "hash-linked-unsigned";
export const AUDIT_BUNDLE_INTEGRITY_MODE_SIGNED = "hash-linked-ed25519-signed";
export const AUDIT_BUNDLE_TRUST_NOTE_UNSIGNED = "Unkeyed 5-layer SHA-256 integrity checksum: detects accidental mutation and cross-layer semantic inconsistency, NOT cryptographic publisher authenticity unless accompanied by a verified detached Ed25519 signature.";
const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");
export const GENESIS_HASH = "0".repeat(64);
export const AUDIT_LAYER_ORDER = Object.freeze(["mintLayer", "clusterLayer", "executionLayer", "partnerLayer", "notConfirmed"]);
export const DRN_RULE_IDS = Object.freeze(["DRN-001", "DRN-002", "DRN-003", "DRN-004", "DRN-005", "DRN-006", "DRN-007", "DRN-008", "DRN-009", "DRN-010", "DRN-011", "DRN-012", "DRN-013", "DRN-014"]);

export class AuditBundleInputError extends Error {
  constructor(message) { super(message); this.name = "AuditBundleInputError"; }
}
const OFFLINE_MARKER_RE = /offline|mock|fixture/i;
function safeStr(v) { return typeof v === "string" ? v : ""; }
function safeDisp(v) {
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean" || v === null || v === undefined) return String(v);
  return `[${typeof v}]`;
}
const STANDARD_OBJECT_PROTO_KEYS = new Set([
  "constructor", "__defineGetter__", "__defineSetter__", "hasOwnProperty",
  "__lookupGetter__", "__lookupSetter__", "isPrototypeOf", "propertyIsEnumerable",
  "toString", "valueOf", "__proto__", "toLocaleString"
]);
const REQUIRED_BUILTIN_PROTO_METHODS = [
  ["constructor", /^function\s+Object\s*\(\)\s*\{\s*\[native code\]\s*\}$/],
  ["hasOwnProperty", /^function\s+hasOwnProperty\s*\(\)\s*\{\s*\[native code\]\s*\}$/],
  ["isPrototypeOf", /^function\s+isPrototypeOf\s*\(\)\s*\{\s*\[native code\]\s*\}$/],
  ["propertyIsEnumerable", /^function\s+propertyIsEnumerable\s*\(\)\s*\{\s*\[native code\]\s*\}$/],
  ["toString", /^function\s+toString\s*\(\)\s*\{\s*\[native code\]\s*\}$/],
  ["valueOf", /^function\s+valueOf\s*\(\)\s*\{\s*\[native code\]\s*\}$/],
  ["toLocaleString", /^function\s+toLocaleString\s*\(\)\s*\{\s*\[native code\]\s*\}$/]
];
function isBuiltinObjectProto(proto) {
  if (proto === Object.prototype) return true;
  if (!proto || Object.getPrototypeOf(proto) !== null) return false;
  if (Object.keys(proto).length !== 0) return false;
  const ctorDesc = Object.getOwnPropertyDescriptor(proto, "constructor");
  if (!ctorDesc || ctorDesc.enumerable || typeof ctorDesc.value !== "function" || ctorDesc.value.name !== "Object" || ctorDesc.value.prototype !== proto) return false;
  for (const [m, re] of REQUIRED_BUILTIN_PROTO_METHODS) {
    const d = Object.getOwnPropertyDescriptor(proto, m);
    if (!d || d.enumerable || typeof d.value !== "function") return false;
    try {
      if (!re.test(Function.prototype.toString.call(d.value))) return false;
    } catch {
      return false;
    }
  }
  for (const k of Object.getOwnPropertyNames(proto)) {
    if (!STANDARD_OBJECT_PROTO_KEYS.has(k)) return false;
  }
  return Object.getOwnPropertySymbols(proto).length === 0;
}
function isPlainBundleObj(v) {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  if (Object.prototype.toString.call(v) !== "[object Object]") return false;
  const proto = Object.getPrototypeOf(v);
  return proto === null || isBuiltinObjectProto(proto);
}
export const MOCK_BUNDLE_TIMESTAMP = "2026-12-23T15:00:00.000Z";

const TOKEN_2022_PROGRAM_ID = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
const T22_NAMES = {
  1: "TransferFeeConfig", 2: "TransferFeeAmount", 3: "MintCloseAuthority", 4: "ConfidentialTransferMint",
  5: "ConfidentialTransferAccount", 6: "DefaultAccountState", 7: "ImmutableOwner", 8: "MemoTransfer",
  9: "NonTransferable", 10: "InterestBearingConfig", 11: "CpiGuard", 12: "PermanentDelegate",
  13: "NonTransferableAccount", 14: "TransferHook", 15: "TransferHookAccount", 16: "ConfidentialTransferFeeConfig",
  17: "ConfidentialTransferFeeAmount", 18: "MetadataPointer", 19: "TokenMetadata", 20: "GroupPointer",
  21: "TokenGroup", 22: "GroupMemberPointer", 23: "TokenGroupMember", 24: "ConfidentialMintBurn",
  25: "ScaledUiAmount", 26: "Pausable", 27: "PausableAccount", 28: "PermissionedBurn"
};

function hexOf(bytes, start, end) {
  let out = "";
  for (let i = start; i < end && i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, "0");
  return out;
}

/**
 * Byte-exact layout table of a raw SPL / Token-2022 mint account:
 *   0..82 Mint header | 82..165 padding | 165 AccountType | 166..EOF TLV blocks (u16 type, u16 length, payload).
 * Pure function over raw bytes — proves offsets without any SDK.
 */
export function buildTlvByteOffsetTable(rawBytes, ownerProgram, mintAddress = null) {
  return buildTlvByteOffsetTableCore(rawBytes, ownerProgram, mintAddress);
}

function tlvTableFromDecodedReport(mintInfo) {
  const exts = Array.isArray(mintInfo?.extensions) ? mintInfo.extensions : [];
  const entries = [];
  let cursor = 166;
  let derivable = Boolean(mintInfo?.isToken2022);
  exts.forEach((e, index) => {
    const name = typeof e === "string" ? e : e?.name || "Unknown";
    const length = typeof e === "object" && e && Number.isInteger(e.byteLength) ? e.byteLength : null;
    if (length === null) derivable = false;
    entries.push({
      index,
      typeId: typeof e === "object" && e && Number.isInteger(e.typeId) ? e.typeId : null,
      name,
      tlvOffset: derivable ? cursor : null,
      payloadOffset: derivable ? cursor + 4 : null,
      length,
      endOffset: derivable ? cursor + 4 + length : null,
      truncated: false,
      hexPreview: null
    });
    if (derivable) cursor += 4 + length;
  });
  return {
    accountBytes: mintInfo?.accountBytes ?? null,
    offsetsSource: "derived-from-decoded-lengths",
    regions: mintInfo?.isToken2022
      ? [
          { name: "MintHeader", start: 0, end: 82, length: 82 },
          { name: "Padding", start: 82, end: 165, length: 83 },
          { name: "AccountType", start: 165, end: 166, length: 1, value: 1 }
        ]
      : [{ name: "MintHeader", start: 0, end: 82, length: 82 }],
    entries
  };
}

export function buildMintLayer(tokenReport, rawMintAccount = null) {
  const mintInfo = tokenReport?.mint || {};
  const effJupiterMeta = tokenReport?.jupiterMeta ?? (tokenReport?.risk?.jupiterVerified ? { isVerified: true } : null);
  const verdict = deriveExecutionVerdict({
    risk: tokenReport?.risk,
    mintInfo,
    walletClusters: tokenReport?.walletClusters,
    transferHookProgram: tokenReport?.transferHookProgram,
    lpSafety: tokenReport?.lpSafety,
    pools: tokenReport?.pools,
    holders: tokenReport?.holders,
    slippage: tokenReport?.slippage,
    jupiterMeta: effJupiterMeta
  });
  let rawAccountSha256;
  let rawAccountHashSource;
  let tlv;
  if (rawMintAccount && typeof rawMintAccount.base64 === "string" && rawMintAccount.base64) {
    let bytes;
    try {
      bytes = decodeBase64Strict(rawMintAccount.base64, { maxBytes: 65536 });
    } catch (err) {
      throw new AuditBundleInputError(`Invalid or oversized rawMintAccount.base64: ${safeDisp(err?.message || "decode failed")}`);
    }
    rawAccountSha256 = sha256BytesHex(bytes);
    rawAccountHashSource = "live-rpc-account-bytes";
    tlv = buildTlvByteOffsetTable(bytes, rawMintAccount.owner || mintInfo.programId, mintInfo.mint || null);
  } else {
    // No raw bytes captured (offline fixture): hash the canonical decoded mint so the layer is still reproducible.
    rawAccountSha256 = sha256Hex(canonicalJson({
      mint: mintInfo.mint || null,
      programId: mintInfo.programId || null,
      accountBytes: mintInfo.accountBytes ?? null,
      decimals: mintInfo.decimals ?? null,
      supplyRaw: mintInfo.supplyRaw ?? null,
      mintAuthority: mintInfo.mintAuthority ?? null,
      freezeAuthority: mintInfo.freezeAuthority ?? null,
      extensions: (mintInfo.extensions || []).map((e) => (typeof e === "string" ? e : e?.name || null))
    }));
    rawAccountHashSource = tokenReport?.mockMode ? "deterministic-fixture-canonical-json" : "decoded-report-canonical-json";
    tlv = tlvTableFromDecodedReport(mintInfo);
  }
  return {
    mint: mintInfo.mint || tokenReport?.identity?.mint || null,
    symbol: tokenReport?.identity?.symbol ? sanitizeUntrustedText(tokenReport.identity.symbol, 32) : null,
    name: tokenReport?.identity?.name ? sanitizeUntrustedText(tokenReport.identity.name, 96) : null,
    tokenStandard: mintInfo.tokenStandard || (mintInfo.isToken2022 ? "Token-2022" : "SPL Token"),
    programId: mintInfo.programId || null,
    accountBytes: mintInfo.accountBytes ?? null,
    slot: rawMintAccount?.slot ?? tokenReport?.telemetry?.rpcSlot ?? null,
    rawAccountSha256,
    rawAccountHashSource,
    decimals: mintInfo.decimals ?? null,
    supplyRaw: mintInfo.supplyRaw !== undefined && mintInfo.supplyRaw !== null ? String(mintInfo.supplyRaw) : null,
    mintAuthority: mintInfo.mintAuthority ?? null,
    freezeAuthority: mintInfo.freezeAuthority ?? null,
    tlvByteOffsetTable: tlv,
    tradeTicket: buildTradeTicket(tokenReport),
    risk: {
      score: tokenReport?.risk?.score ?? null,
      tier: typeof tokenReport?.risk?.score === "number" && Number.isFinite(tokenReport.risk.score) && tokenReport.risk.score >= 0 && tokenReport.risk.score <= 100 ? tierFromScore(tokenReport.risk.score) : (tokenReport?.risk?.tier || "UNKNOWN"),
      verdict: verdict.verdict,
      hardBlocks: verdict.hardBlocks,
      transferTaxFloorApplied: verdict.transferTaxFloorApplied,
      activeFactors: (tokenReport?.risk?.factors || []).filter(isRiskFactorActive).map((f) => ({ id: f.id, points: f.points }))
    }
  };
}

export function buildClusterLayer(clusterReport) {
  const c = clusterReport || null;
  if (!c) {
    return {
      verdict: "UNAVAILABLE",
      headline: "Wallet-cluster report not supplied",
      analyzedWalletCount: 0,
      effectiveActorCount: 0,
      atMostEffectiveActors: null,
      actorBoundStatement: null,
      funderCoverage: { covered: 0, total: 0, pct: 0 },
      timingCoverage: { covered: 0, total: 0, pct: 0 },
      unresolvedWallets: [],
      collapseRatio: 0,
      hhiDelta: 0,
      largestCluster: null
    };
  }
  const total = c.analyzedWalletCount ?? 0;
  const cov = (covered) => ({ covered, total, pct: total > 0 ? Math.round((covered / total) * 10000) / 100 : 0 });
  return {
    verdict: c.verdict || "UNAVAILABLE",
    headline: c.headline ? sanitizeUntrustedText(c.headline, 360) : null,
    analyzedWalletCount: total,
    effectiveActorCount: c.effectiveActorCount ?? 0,
    atMostEffectiveActors: c.atMostEffectiveActors ?? c.effectiveActorCount ?? null,
    actorBoundStatement: c.actorBoundStatement || null,
    funderCoverage: c.funderCoverage || cov(c.walletsWithFunder ?? 0),
    timingCoverage: c.timingCoverage || cov(c.walletsWithTiming ?? 0),
    walletsWithPublicFunder: c.walletsWithPublicFunder ?? 0,
    excludedPublicFunders: Array.isArray(c.excludedPublicFunders) ? c.excludedPublicFunders.slice(0, 8) : [],
    creatorLink: c.creatorLink
      ? {
          detected: Boolean(c.creatorLink.detected),
          unverifiedPdaWarning: Boolean(c.creatorLink.unverifiedPdaWarning),
          creator: c.creatorLink.creator || c.creatorLink.creatorAddress || null,
          linkedHolderCount: c.creatorLink.linkedHolderCount ?? 0,
          linkedPct: c.creatorLink.linkedPct ?? 0
        }
      : null,
    clusterCount: Array.isArray(c.clusters) ? c.clusters.length : (c.clusterCount ?? 0),
    clusters: Array.isArray(c.clusters)
      ? c.clusters.slice(0, 10).map((x) => ({
          actorId: x?.actorId || null,
          walletCount: x?.walletCount ?? 0,
          combinedPct: x?.combinedPct ?? 0
        }))
      : [],
    unresolvedWallets: Array.isArray(c.unresolvedWallets) ? c.unresolvedWallets.map((u) => ({ wallet: u.wallet, reason: u.reason })) : [],
    sourceMode: c.sourceMode || null,
    solscanSourceLabel: c.solscanSourceLabel || null,
    provenance: c.provenance
      ? {
          mode: c.provenance.mode || null,
          isCached: Boolean(c.provenance.isCached),
          capturedAtUtc: c.provenance.capturedAtUtc || null,
          packSha256: c.provenance.packSha256 || null,
          snapshotSha256: c.provenance.snapshotSha256 || null
        }
      : null,
    collapseRatio: c.collapseRatio ?? 0,
    hhiDelta: c.hhiDelta ?? 0,
    largestCluster: c.largestCluster
      ? {
          walletCount: c.largestCluster.walletCount,
          combinedPct: c.largestCluster.combinedPct,
          edgeTypes: c.largestCluster.edgeTypes || [],
          slotSpan: c.largestCluster.slotSpan ?? null
        }
      : null
  };
}

export function buildExecutionLayer(txReport, policyGate) {
  const tx = txReport || null;
  const gate = policyGate || null;
  const isOfflineTx = Boolean(
    tx &&
      (tx.mockMode === true ||
        Boolean(tx.mockPreset) ||
        OFFLINE_MARKER_RE.test(safeStr(tx.source)) ||
        OFFLINE_MARKER_RE.test(safeStr(tx.sourceMode)) ||
        OFFLINE_MARKER_RE.test(safeStr(tx.simulation?.source)) ||
        (tx.simulation?.executed && tx.simulation?.source !== "live-rpc"))
  );
  return {
    included: Boolean(tx),
    drnRulesEvaluated: tx ? [...DRN_RULE_IDS] : [],
    txFirewall: tx
      ? {
          source: tx.source || null,
          sourceMode: isOfflineTx ? "offline-fixture" : "live-tx",
          mockMode: isOfflineTx,
          mockPreset: tx.mockPreset || null,
          version: tx.version || null,
          byteLength: tx.byteLength ?? null,
          feePayer: tx.feePayer || null,
          instructionCount: tx.instructionCount ?? null,
          verdict: tx.verdict,
          allowSign: Boolean(tx.allowSign),
          riskScore: tx.riskScore ?? null,
          firewallDigest: tx.firewallDigest || null,
          rawTxSha256: tx.rawTxSha256 || null,
          messageSha256: tx.messageSha256 || null,
          findings: (tx.findings || []).map((f) => ({ id: f.id, code: f.code || null, severity: f.severity, points: f.points, title: f.title })),
          decodedOutflow: tx.decodedOutflow
            ? {
                solOutLamports: tx.decodedOutflow.solOutLamports,
                recipients: tx.decodedOutflow.recipients,
                tokenTransferCount: (tx.decodedOutflow.tokenTransfers || []).length,
                priorityFeeLamports: tx.decodedOutflow.priorityFeeLamports,
                unknownPrograms: tx.decodedOutflow.unknownPrograms
              }
            : null,
          simulation: tx.simulation
            ? {
                executed: Boolean(tx.simulation.executed),
                source: tx.simulation.source || (tx.simulation.executed ? "unknown" : "not-executed"),
                err: tx.simulation.err ? JSON.stringify(tx.simulation.err) : null,
                balanceDelta: tx.simulation.balanceDelta
                  ? {
                      evaluated: Boolean(tx.simulation.balanceDelta.evaluated),
                      mismatch: Boolean(tx.simulation.balanceDelta.mismatch),
                      decodedSolOutLamports: tx.simulation.balanceDelta.decodedSolOutLamports ?? null,
                      simulatedSolDeltaLamports: tx.simulation.balanceDelta.simulatedSolDeltaLamports ?? null,
                      unexplainedSolLossLamports: tx.simulation.balanceDelta.unexplainedSolLossLamports ?? null,
                      summary: tx.simulation.balanceDelta.summary || null
                    }
                  : null
              }
            : null
        }
      : null,
    agentPolicyGate: gate
      ? {
          schema: gate.schema,
          advisoryOnly: true,
          enforcementMode: gate.enforcementMode || "client-signer-gate",
          onChainEnforcement: false,
          decision: gate.decision,
          allowSign: Boolean(gate.allowSign),
          killSwitchActive: Boolean(gate.killSwitchActive),
          violationCodes: (gate.violations || []).map((v) => v.code),
          projectedDailySpendSol: gate.projectedDailySpendSol ?? null,
          remainingDailySol: gate.remainingDailySol ?? null,
          policy: gate.policy || null,
          policyDigest: gate.policyDigest || null
        }
      : null
  };
}

function liveSourceMode(tokenReport, partner) {
  if (tokenReport?.mockMode) return "offline-contract-fixture";
  const t = tokenReport?.telemetry || {};
  if (partner === "solscan") return t.solscanSucceeded || (tokenReport?.solscan?.enabled && tokenReport?.solscan?.mode === "hybrid-solscan") ? "live-keyed" : "zero-key-public";
  return t.birdeyeSucceeded || (tokenReport?.birdeye?.enabled && tokenReport?.birdeye?.mode === "hybrid-birdeye") ? "live-keyed" : "zero-key-public";
}

export function buildPartnerLayer(tokenReport, partnerReplay = null) {
  const t = tokenReport?.telemetry || {};
  const rpcFromReport = {
    provider: t.rpcProvider || detectRpcProvider(t.rpcEndpoint || ""),
    endpoint: redactRpcUrl(t.rpcEndpoint || ""),
    latencyMs: typeof t.rpcMintLatencyMs === "number" ? t.rpcMintLatencyMs : null,
    sourceMode: tokenReport?.mockMode ? "offline-contract-fixture" : "zero-key-public"
  };
  if (!tokenReport?.mockMode && rpcFromReport.provider !== "Solana Public RPC") rpcFromReport.sourceMode = "live-keyed";

  if (partnerReplay) {
    return {
      serverSideKeysOnly: true,
      solscan: partnerReplay.solscan,
      birdeye: partnerReplay.birdeye,
      rpc: tokenReport && !tokenReport.mockMode ? rpcFromReport : { ...partnerReplay.rpc, endpoint: redactRpcUrl(partnerReplay.rpc?.endpoint || "") }
    };
  }

  const ss = tokenReport?.solscan || {};
  const be = tokenReport?.birdeye || {};
  const cc = tokenReport?.crossCheck || {};
  const cluIsCachedL2 = Boolean(
    tokenReport?.walletClusters?.provenance?.isCached ||
    tokenReport?.walletClusters?.provenance?.mode === "cached-solscan-l2" ||
    tokenReport?.walletClusters?.sourceMode === "verified-solscan-l2-capture" ||
    tokenReport?.walletClusters?.sourceMode === "cached-solscan-l2"
  );
  const rawSolscanMode = liveSourceMode(tokenReport, "solscan");
  const effSolscanMode = rawSolscanMode !== "live-keyed" && cluIsCachedL2 ? "cached-solscan-l2" : rawSolscanMode;
  return {
    serverSideKeysOnly: true,
    solscan: {
      partner: "solscan-pro-v2",
      sourceMode: effSolscanMode,
      mode: cluIsCachedL2 && (!ss.mode || ss.mode === "zero-key-live") ? "cached-solscan-l2" : (ss.mode || "zero-key-live"),
      endpointsCalled: (t.endpointsCalled || []).filter((e) => /solscan|^mock:\/v2\.0/.test(String(e))),
      statistic: ss.statistic ? { liquidityUsd: ss.statistic.liquidityUsd ?? null, traderTop5VolumePct24h: ss.statistic.traderTop5VolumePct24h ?? null, platform: ss.statistic.platform ?? null } : null,
      topTraders: ss.topTraders1h ? { uniqueTraders: ss.topTraders1h.uniqueTraders ?? null, totalVolumeUsd: ss.topTraders1h.totalVolumeUsd ?? null, totalSwaps: ss.topTraders1h.totalSwaps ?? null } : null,
      fundedBy: { walletsWithFunder: tokenReport?.walletClusters?.walletsWithFunder ?? 0, walletsAnalyzed: tokenReport?.walletClusters?.analyzedWalletCount ?? 0 }
    },
    birdeye: {
      partner: "birdeye-data",
      sourceMode: liveSourceMode(tokenReport, "birdeye"),
      mode: be.mode || "zero-key",
      overview: be.overview ? { symbol: be.overview.symbol ?? null, liquidityUsd: be.overview.liquidityUsd ?? null, vol24hUsd: be.overview.vol24hUsd ?? null } : null,
      security: be.security ? { mintAuthority: be.security.mintAuthority ?? null, freezeAuthority: be.security.freezeAuthority ?? null, top10HolderPercent: be.security.top10HolderPercent ?? null, isToken2022: Boolean(be.security.isToken2022) } : null,
      liquidityCrossCheck: {
        points: cc.liquidityPoints || [],
        conservativeLiquidityUsd: cc.conservativeLiquidityUsd ?? null,
        divergenceRatio: cc.liquidityDivergenceRatio ?? null
      },
      findings: (cc.findings || []).map((f) => ({ id: f.id, severity: f.severity, title: f.title }))
    },
    rpc: rpcFromReport
  };
}

export function collectNotConfirmed({ tokenReport, mintLayer, clusterLayer, executionLayer, partnerLayer, partnerReplay }) {
  const out = [];
  const add = (code, layer, detail) => out.push({ code, layer, detail });
  if (tokenReport?.mockMode) add("live_mainnet_state_not_queried_mock_mode", "mintLayer", "Deterministic offline fixture run; no Solana RPC account was fetched.");
  if (mintLayer.rawAccountHashSource !== "live-rpc-account-bytes") add("raw_mint_account_bytes_not_captured", "mintLayer", "rawAccountSha256 hashes the canonical decoded fixture, not raw on-chain account bytes.");
  const ex = mintLayer.tradeTicket?.exitCost;
  if (!ex || ex.live?.source !== "jupiter-lite-quote") add("jupiter_clmm_quote_unavailable", "mintLayer", "No live Jupiter CLMM round-trip quote in this run; exit cost uses the x*y=k model or an offline fixture quote.");
  if (clusterLayer.verdict === "UNAVAILABLE") add("cluster_telemetry_unavailable", "clusterLayer", "Insufficient funder/timing coverage to prove or rule out coordinated wallets (fail-closed).");
  if (clusterLayer.provenance?.isCached || clusterLayer.sourceMode === "verified-solscan-l2-capture" || clusterLayer.sourceMode === "cached-solscan-l2") {
    add("cluster_from_cached_l2_snapshot", "clusterLayer", `Cluster graph used verified historical Solscan Pro L2 snapshot (${clusterLayer.provenance?.capturedAtUtc || "cached"}), not live server-side Solscan Pro API call.`);
  }
  if (clusterLayer.unresolvedWallets.length > 0) add("cluster_wallets_unresolved", "clusterLayer", `${clusterLayer.unresolvedWallets.length} wallet(s) could not be resolved; atMostEffectiveActors is an upper bound, not proof of independence.`);
  if (partnerLayer.solscan?.sourceMode !== "live-keyed") add("genesis_funder_trace_requires_solscan_pro_v2", "partnerLayer", "Full genesis funded_by tracing needs a server-side SOLSCAN_API_KEY (Solscan Pro API v2); not executed live in this run.");
  if (partnerLayer.birdeye?.sourceMode !== "live-keyed") add("birdeye_token_security_not_fetched_live", "partnerLayer", "Birdeye token_overview / token_security were not fetched live (no server-side BIRDEYE_API_KEY in this run).");
  if (partnerReplay) add("partner_payloads_are_offline_contract_fixtures", "partnerLayer", "Solscan / Birdeye sections replay official-shape offline contract fixtures with synthetic values, not live API responses.");
  if (!executionLayer.included) add("tx_execution_layer_not_supplied", "executionLayer", "No transaction was supplied (--tx); the pre-sign firewall and policy gate were not evaluated.");
  else {
    if (executionLayer.txFirewall?.mockMode || executionLayer.txFirewall?.source === "mock-fixture") {
      add("tx_firewall_verdict_from_offline_fixture", "executionLayer", "Transaction firewall result is from an offline synthetic fixture, not a live signed/unsigned transaction.");
    }
    const sim = executionLayer.txFirewall?.simulation;
    if (!sim || !sim.executed) add("simulate_transaction_not_executed", "executionLayer", "simulateTransaction was not executed; DRN-008 balance-delta diff was not evaluated.");
    else if (sim.source !== "live-rpc") add("simulate_transaction_offline_fixture", "executionLayer", "Simulation result is a deterministic offline fixture, not a live RPC simulateTransaction response.");
  }
  add("onchain_lazorkit_session_key_not_signed", "executionLayer", "SolScope policy packets are advisory (client-signer-gate). Nothing was signed or enforced on-chain by a LazorKit session key.");
  return out;
}

const FORBIDDEN_PROTO_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const BUNDLE_TOP_KEYS = new Set([
  "schema", "toolVersion", "generatedAt", "hashAlgorithm", "canonicalization",
  "integrityMode", "trustNote", "signature",
  "subject", "mintLayer", "clusterLayer", "executionLayer", "partnerLayer",
  "notConfirmed", "notConfirmedSeal", "chain", "bundleSha256",
  "verification", "untrustedFields", "trustBoundary"
]);
const SIGNATURE_KEYS = new Set(["algorithm", "publicKey", "signatureBase64"]);
const SEAL_KEYS = new Set(["prevLayerHash", "layerHash"]);
const CHAIN_ITEM_KEYS = new Set(["index", "name", "layerHash"]);

function hasForbiddenProtoKey(obj, seen = new WeakSet(), depth = 0) {
  if (!obj || typeof obj !== "object") return false;
  if (depth > 64) throw new Error("Audit bundle nesting exceeds maximum depth");
  if (seen.has(obj)) return false;
  seen.add(obj);
  if (Object.getOwnPropertySymbols(obj).length > 0) throw new Error("Unexpected own Symbol property in audit bundle");
  if (Array.isArray(obj)) {
    const names = Object.getOwnPropertyNames(obj);
    if (names.length !== obj.length + 1) throw new Error("Array contains non-index own property in audit bundle");
    for (let i = 0; i < obj.length; i++) {
      const d = Object.getOwnPropertyDescriptor(obj, String(i));
      if (!d || !d.enumerable || d.get !== undefined || d.set !== undefined) throw new Error("Sparse or accessor array element in audit bundle");
      if (hasForbiddenProtoKey(d.value, seen, depth + 1)) return true;
    }
    return false;
  }
  if (!isPlainBundleObj(obj)) throw new Error("Non-plain object or custom prototype in audit bundle");
  for (const k of Object.getOwnPropertyNames(obj)) {
    if (FORBIDDEN_PROTO_KEYS.has(k)) return true;
    const d = Object.getOwnPropertyDescriptor(obj, k);
    if (!d || !d.enumerable || d.get !== undefined || d.set !== undefined) {
      throw new Error(`Non-enumerable or accessor property "${k}" in audit bundle`);
    }
    if (hasForbiddenProtoKey(d.value, seen, depth + 1)) return true;
  }
  return false;
}
function layerBody(layer) {
  const body = Object.create(null);
  if (Object.getOwnPropertySymbols(layer).length > 0) throw new Error("Unexpected Symbol key in bundle layer");
  for (const k of Object.getOwnPropertyNames(layer)) {
    if (FORBIDDEN_PROTO_KEYS.has(k)) throw new Error(`Forbidden prototype key "${k}" in bundle layer`);
    const d = Object.getOwnPropertyDescriptor(layer, k);
    if (!d || !d.enumerable || d.get !== undefined || d.set !== undefined) throw new Error(`Non-enumerable or accessor property "${k}" in bundle layer`);
    if (k !== "prevLayerHash" && k !== "layerHash") body[k] = d.value;
  }
  return body;
}

export function computeLayerHash(index, name, prevLayerHash, body) {
  return sha256Hex(canonicalJson({ index, name, prevLayerHash, body }));
}

export function computeBundleSha256({ schema, toolVersion, generatedAt, subject, layerHashes }) {
  return sha256Hex(canonicalJson({ schema, toolVersion, generatedAt, subject, layerHashes }));
}

/** Seal pre-built layer bodies into a hash-linked bundle (generic; mirrored by docs/audit-bundle.js). */
export function sealAuditBundle({ subject, generatedAt, toolVersion = VERSION, mintLayer, clusterLayer, executionLayer, partnerLayer, notConfirmed, signature = undefined }) {
  if (!isPlainBundleObj(subject)) throw new AuditBundleInputError("sealAuditBundle requires a plain subject object");
  if (!Array.isArray(notConfirmed)) throw new AuditBundleInputError("sealAuditBundle requires a notConfirmed array");
  const cleanLayer = (l, name) => {
    if (!isPlainBundleObj(l)) throw new AuditBundleInputError(`sealAuditBundle requires a plain ${name} object`);
    return layerBody(l);
  };
  const bodies = {
    mintLayer: cleanLayer(mintLayer, "mintLayer"),
    clusterLayer: cleanLayer(clusterLayer, "clusterLayer"),
    executionLayer: cleanLayer(executionLayer, "executionLayer"),
    partnerLayer: cleanLayer(partnerLayer, "partnerLayer"),
    notConfirmed: { items: notConfirmed }
  };
  assertNoBigInt(bodies);
  let prev = GENESIS_HASH;
  const chain = [];
  const sealed = {};
  AUDIT_LAYER_ORDER.forEach((name, index) => {
    const hash = computeLayerHash(index, name, prev, bodies[name]);
    sealed[name] = { prevLayerHash: prev, layerHash: hash };
    chain.push({ index, name, layerHash: hash });
    prev = hash;
  });
  const bundleSha256 = computeBundleSha256({
    schema: AUDIT_BUNDLE_SCHEMA,
    toolVersion,
    generatedAt,
    subject,
    layerHashes: chain.map((c) => c.layerHash)
  });
  const hasSig = signature !== undefined && signature !== null;
  return {
    schema: AUDIT_BUNDLE_SCHEMA,
    toolVersion,
    generatedAt,
    hashAlgorithm: "sha256",
    canonicalization: "json-sorted-keys-utf8",
    integrityMode: hasSig ? AUDIT_BUNDLE_INTEGRITY_MODE_SIGNED : AUDIT_BUNDLE_INTEGRITY_MODE_UNSIGNED,
    trustNote: hasSig
      ? "5-layer SHA-256 hash chain with detached Ed25519 signature over bundleSha256 (verify signature against trusted issuer publicKey)."
      : AUDIT_BUNDLE_TRUST_NOTE_UNSIGNED,
    ...(hasSig ? { signature } : {}),
    subject,
    mintLayer: { ...bodies.mintLayer, ...sealed.mintLayer },
    clusterLayer: { ...bodies.clusterLayer, ...sealed.clusterLayer },
    executionLayer: { ...bodies.executionLayer, ...sealed.executionLayer },
    partnerLayer: { ...bodies.partnerLayer, ...sealed.partnerLayer },
    notConfirmed,
    notConfirmedSeal: sealed.notConfirmed,
    chain,
    bundleSha256
  };
}

/**
 * Build the cross-layer audit bundle.
 * @param {object} args
 * @param {object} args.tokenReport     inspectToken() report (required)
 * @param {object} [args.clusterReport] wallet-cluster report (defaults to tokenReport.walletClusters)
 * @param {object} [args.txReport]      tx-firewall report (optional execution layer)
 * @param {object} [args.policyGate]    evaluateAgentPolicyGate() result (optional)
 * @param {object} [args.partnerReplay] buildPartnerReplay() result (offline contract fixtures)
 * @param {object} [args.rawMintAccount] { base64, owner, slot } raw account evidence for rawAccountSha256
 * @param {string} [args.generatedAt]   ISO timestamp (mock runs default to a pinned fixture timestamp)
 */
function deepSanitizeBundleVal(val, depth = 0) {
  if (depth > 16 || val === null || val === undefined) return val;
  if (typeof val === "string") return sanitizeUntrustedText(val, 2000);
  if (Array.isArray(val)) return val.map((item) => deepSanitizeBundleVal(item, depth + 1));
  if (typeof val === "object") {
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      if (FORBIDDEN_PROTO_KEYS.has(k)) continue;
      out[k] = deepSanitizeBundleVal(v, depth + 1);
    }
    return out;
  }
  return val;
}

export function buildAuditBundle(opts = {}) {
  if (!opts || typeof opts !== "object" || Array.isArray(opts)) {
    throw new AuditBundleInputError("buildAuditBundle requires an options object containing tokenReport");
  }
  const { tokenReport, clusterReport, txReport = null, policyGate = null, partnerReplay = null, rawMintAccount = null, generatedAt, signature = undefined } = opts;
  if (!tokenReport || typeof tokenReport !== "object" || !tokenReport.mint) {
    throw new AuditBundleInputError("buildAuditBundle requires a SolScope tokenReport");
  }
  if (policyGate && !txReport) {
    throw new AuditBundleInputError("Cannot attach policyGate to an audit bundle without txReport.");
  }
  const isLiveMint = !tokenReport.mockMode;
  const txIsFixture = Boolean(
    txReport &&
      (txReport.mockMode === true ||
        Boolean(txReport.mockPreset) ||
        OFFLINE_MARKER_RE.test(safeStr(txReport.source)) ||
        OFFLINE_MARKER_RE.test(safeStr(txReport.sourceMode)) ||
        OFFLINE_MARKER_RE.test(safeStr(txReport.simulation?.source)) ||
        (txReport.simulation?.executed && txReport.simulation?.source !== "live-rpc"))
  );
  if (isLiveMint && txIsFixture) {
    throw new AuditBundleInputError("Cannot attach an offline fixture transaction to a live mainnet mint audit bundle (use mock=true for offline bundles).");
  }
  const effClusterInput = clusterReport || tokenReport.walletClusters || null;
  if (isLiveMint && effClusterInput && (effClusterInput.mockMode === true || effClusterInput.provenance?.mockMode === true || OFFLINE_MARKER_RE.test(safeStr(effClusterInput.sourceMode)) || OFFLINE_MARKER_RE.test(safeStr(effClusterInput.provenance?.mode)) || OFFLINE_MARKER_RE.test(safeStr(effClusterInput.provenance?.sourceMode)))) {
    throw new AuditBundleInputError("Cannot attach an offline fixture clusterReport to a live mainnet mint audit bundle.");
  }
  if (!isLiveMint && effClusterInput && (/^live-/i.test(safeStr(effClusterInput.sourceMode)) || /^live-/i.test(safeStr(effClusterInput.provenance?.mode)) || /^live-/i.test(safeStr(effClusterInput.provenance?.sourceMode)))) {
    throw new AuditBundleInputError("Cannot attach a live clusterReport to an offline mock audit bundle.");
  }
  if (isLiveMint && partnerReplay) {
    throw new AuditBundleInputError("Cannot attach offline partner contract fixtures to a live mainnet mint audit bundle (use mock=true for offline bundles).");
  }
  if (!isLiveMint && txReport && (!txIsFixture || txReport.mockMode === false || txReport.source === "mainnet-signature" || txReport.simulation?.source === "live-rpc")) {
    throw new AuditBundleInputError("Cannot attach a live mainnet/raw-base64 transaction or live-rpc simulation to an offline mock audit bundle.");
  }
  if (!isLiveMint && rawMintAccount) {
    throw new AuditBundleInputError("Cannot attach live rawMintAccount bytes to an offline mock audit bundle.");
  }
  const effTokenReport = clusterReport ? { ...tokenReport, walletClusters: effClusterInput } : tokenReport;
  const mintLayer = deepSanitizeBundleVal(buildMintLayer(effTokenReport, rawMintAccount));
  const clusterLayer = deepSanitizeBundleVal(buildClusterLayer(effClusterInput));
  const executionLayer = deepSanitizeBundleVal(buildExecutionLayer(txReport, policyGate));
  const partnerLayer = deepSanitizeBundleVal(buildPartnerLayer(effTokenReport, partnerReplay));
  const notConfirmed = deepSanitizeBundleVal(collectNotConfirmed({ tokenReport, mintLayer, clusterLayer, executionLayer, partnerLayer, partnerReplay }));
  const ts = generatedAt || (tokenReport.mockMode ? MOCK_BUNDLE_TIMESTAMP : new Date().toISOString());
  return sealAuditBundle({
    subject: deepSanitizeBundleVal({ mint: mintLayer.mint, symbol: mintLayer.symbol, mockMode: Boolean(tokenReport.mockMode) }),
    generatedAt: ts,
    mintLayer,
    clusterLayer,
    executionLayer,
    partnerLayer,
    notConfirmed,
    ...(signature !== undefined ? { signature } : {})
  });
}

/**
 * Recompute every layer hash + the top-level bundleSha256 and report exactly where a chain breaks.
 * Never throws on malformed input — returns `{ ok: false, errors }`.
 */
export function verifyAuditBundle(bundle) {
  const errors = [];
  const layers = [];
  if (!isPlainBundleObj(bundle)) return { ok: false, bundleSha256Matches: false, brokenAt: "bundle", layers, errors: ["Bundle is not an object"] };
  let brokenAt = null;
  if (bundle.schema !== AUDIT_BUNDLE_SCHEMA) { errors.push(`Unexpected schema "${safeDisp(bundle.schema)}"`); brokenAt = "schema"; }
  let prev = GENESIS_HASH;
  const recomputed = [];
  AUDIT_LAYER_ORDER.forEach((name, index) => {
    let body;
    let stored;
    let storedPrev;
    try {
      if (name === "notConfirmed") {
        if (!isPlainBundleObj(bundle.notConfirmedSeal)) throw new Error("Missing or non-plain notConfirmedSeal");
        body = { items: bundle.notConfirmed };
        stored = bundle.notConfirmedSeal.layerHash;
        storedPrev = bundle.notConfirmedSeal.prevLayerHash;
      } else {
        const layer = bundle[name];
        if (!isPlainBundleObj(layer)) throw new Error(`Missing or non-plain layer ${name}`);
        body = layerBody(layer);
        stored = layer.layerHash;
        storedPrev = layer.prevLayerHash;
      }
      const expected = computeLayerHash(index, name, prev, body);
      const ok = expected === stored && storedPrev === prev;
      layers.push({ index, name, ok, expectedHash: expected, storedHash: typeof stored === "string" ? stored : null });
      if (!ok && brokenAt === null) {
        brokenAt = name;
        errors.push(`Layer "${name}" hash mismatch (expected hash != stored hash)`);
      }
      recomputed.push(expected);
      prev = expected;
    } catch (err) {
      layers.push({ index, name, ok: false, expectedHash: null, storedHash: null });
      if (brokenAt === null) brokenAt = name;
      errors.push(`${name}: ${safeDisp(err?.message || "layer error")}`);
      recomputed.push(null);
    }
  });
  let expectedBundle = null;
  try {
    expectedBundle = computeBundleSha256({
      schema: bundle.schema,
      toolVersion: bundle.toolVersion,
      generatedAt: bundle.generatedAt,
      subject: bundle.subject,
      layerHashes: recomputed
    });
  } catch (err) {
    errors.push(`bundleSha256: ${safeDisp(err?.message || "hash error")}`);
  }
  const bundleSha256Matches = expectedBundle !== null && expectedBundle === bundle.bundleSha256;
  if (!bundleSha256Matches && brokenAt === null) {
    brokenAt = "bundleSha256";
    errors.push("Top-level bundleSha256 mismatch");
  }
  if (bundle.hashAlgorithm !== "sha256" || bundle.canonicalization !== "json-sorted-keys-utf8") {
    errors.push("Invalid bundle hashAlgorithm or canonicalization metadata");
    if (brokenAt === null) brokenAt = "metadata";
  }
  if (bundle.integrityMode !== undefined && bundle.integrityMode !== AUDIT_BUNDLE_INTEGRITY_MODE_UNSIGNED && bundle.integrityMode !== AUDIT_BUNDLE_INTEGRITY_MODE_SIGNED) {
    errors.push(`Invalid bundle integrityMode "${safeDisp(bundle.integrityMode)}"`);
    if (brokenAt === null) brokenAt = "metadata";
  }
  if (bundle.integrityMode === AUDIT_BUNDLE_INTEGRITY_MODE_SIGNED && !bundle.signature) {
    errors.push("Bundle claims hash-linked-ed25519-signed integrityMode without a detached signature");
    if (brokenAt === null) brokenAt = "signature";
  }
  if (bundle.trustNote !== undefined && typeof bundle.trustNote !== "string") {
    errors.push("Bundle trustNote must be a string when present");
    if (brokenAt === null) brokenAt = "metadata";
  }
  let signatureVerified = false;
  if (bundle.signature !== undefined && bundle.signature !== null) {
    if (!isPlainBundleObj(bundle.signature)) {
      errors.push("Bundle signature must be a plain object");
      if (brokenAt === null) brokenAt = "signature";
    } else {
      const sigKeys = Object.getOwnPropertyNames(bundle.signature);
      if (sigKeys.length !== SIGNATURE_KEYS.size || sigKeys.some((k) => !SIGNATURE_KEYS.has(k))) {
        errors.push("Bundle signature must contain exact keys: algorithm, publicKey, signatureBase64");
        if (brokenAt === null) brokenAt = "signature";
      } else if (bundle.signature.algorithm !== "ed25519" || !isValidSolanaAddress(bundle.signature.publicKey) || typeof bundle.signature.signatureBase64 !== "string") {
        errors.push("Bundle signature requires algorithm='ed25519', valid Solana Base58 publicKey, and signatureBase64");
        if (brokenAt === null) brokenAt = "signature";
      } else if (bundleSha256Matches) {
        try {
          const pubRaw = decodeBase58(bundle.signature.publicKey);
          const sigRaw = decodeBase64Strict(bundle.signature.signatureBase64, { maxBytes: 128 });
          if (pubRaw.length !== 32 || sigRaw.length !== 64) {
            throw new Error(`Invalid Ed25519 key/signature length (${pubRaw.length}B/${sigRaw.length}B)`);
          }
          const keyObj = createPublicKey({ key: Buffer.concat([ED25519_SPKI_PREFIX, Buffer.from(pubRaw)]), format: "der", type: "spki" });
          const validSig = cryptoVerify(null, Buffer.from(bundle.bundleSha256, "utf8"), keyObj, Buffer.from(sigRaw));
          if (!validSig) {
            errors.push("Detached Ed25519 signature verification failed against bundleSha256");
            if (brokenAt === null) brokenAt = "signature";
          } else {
            signatureVerified = true;
          }
        } catch (err) {
          errors.push(`Detached Ed25519 signature error: ${safeDisp(err?.message || "verify failed")}`);
          if (brokenAt === null) brokenAt = "signature";
        }
      }
    }
  }
  if (typeof bundle.toolVersion !== "string" || !/^\d+\.\d+\.\d+(?:-[A-Za-z0-9.-]+)?$/.test(bundle.toolVersion)) {
    errors.push("Invalid or missing bundle toolVersion");
    if (brokenAt === null) brokenAt = "metadata";
  }
  if (typeof bundle.generatedAt !== "string" || !/^\d{4}-\d{2}-\d{2}T/.test(bundle.generatedAt) || Number.isNaN(Date.parse(bundle.generatedAt))) {
    errors.push("Invalid or missing bundle generatedAt ISO timestamp");
    if (brokenAt === null) brokenAt = "metadata";
  }
  const topKeys = Object.getOwnPropertyNames(bundle);
  if (topKeys.some((k) => !BUNDLE_TOP_KEYS.has(k))) {
    errors.push("Unexpected unhashed top-level key(s) in audit bundle");
    if (brokenAt === null) brokenAt = "schema";
  }
  if (isPlainBundleObj(bundle.notConfirmedSeal)) {
    const sealKeys = Object.getOwnPropertyNames(bundle.notConfirmedSeal);
    if (sealKeys.length !== SEAL_KEYS.size || sealKeys.some((k) => !SEAL_KEYS.has(k))) {
      errors.push("Unexpected unhashed key(s) in notConfirmedSeal");
      if (brokenAt === null) brokenAt = "notConfirmed";
    }
  }
  try {
    if (hasForbiddenProtoKey(bundle)) {
      errors.push("Forbidden prototype-polluting key detected in audit bundle");
      if (brokenAt === null) brokenAt = "prototype";
    }
  } catch (err) {
    errors.push(`Prototype/structure scan failed: ${safeDisp(err?.message || "invalid object graph")}`);
    if (brokenAt === null) brokenAt = "prototype";
  }
  const chainOk = Array.isArray(bundle.chain) && bundle.chain.length === AUDIT_LAYER_ORDER.length && bundle.chain.every((c, i) => {
    if (!isPlainBundleObj(c)) return false;
    const ck = Object.getOwnPropertyNames(c);
    if (ck.length !== CHAIN_ITEM_KEYS.size || ck.some((k) => !CHAIN_ITEM_KEYS.has(k))) return false;
    return c.index === i && c.layerHash === recomputed[i] && c.name === AUDIT_LAYER_ORDER[i];
  });
  if (!chainOk && brokenAt === null) {
    brokenAt = "chain";
    errors.push("chain[] index does not match recomputed layer hashes");
  }
  const hashChainOk = errors.length === 0 && layers.every((l) => l.ok) && bundleSha256Matches && chainOk;
  let semanticErrors;
  try {
    semanticErrors = validateAuditBundleSemantics(bundle);
  } catch (err) {
    semanticErrors = [`Semantic validation failed: ${safeDisp(err?.message || "malformed bundle")}`];
  }
  const semanticOk = semanticErrors.length === 0;
  if (!semanticOk) {
    for (const se of semanticErrors) errors.push(se);
    if (brokenAt === null) brokenAt = "semantics";
  }
  const ok = hashChainOk && semanticOk;
  const trustLevel = !ok
    ? "INVALID"
    : bundle.subject?.mockMode
      ? "HASH_AND_SEMANTICS_VERIFIED_OFFLINE_MOCK"
      : signatureVerified
        ? "HASH_SEMANTICS_AND_ED25519_VERIFIED"
        : "HASH_AND_SEMANTICS_VERIFIED_UNSIGNED";
  const integrityMode = signatureVerified ? AUDIT_BUNDLE_INTEGRITY_MODE_SIGNED : AUDIT_BUNDLE_INTEGRITY_MODE_UNSIGNED;
  const trustNote = signatureVerified
    ? "5-layer SHA-256 hash chain, cross-layer semantics, and detached Ed25519 signature verified over bundleSha256."
    : AUDIT_BUNDLE_TRUST_NOTE_UNSIGNED;
  return {
    ok,
    hashChainOk,
    semanticOk,
    integrityMode,
    signatureVerified,
    trustNote,
    trustLevel,
    bundleSha256Matches,
    expectedBundleSha256: expectedBundle,
    brokenAt,
    layers,
    errors,
    semanticErrors
  };
}

/**
 * v2.0.0 EV-24: Semantic & cross-layer consistency verification.
 * Catches forged/self-sealed bundles with impossible score/tier/verdict combinations,
 * mixed live+fixture provenance, or invalid executionLayer / clusterLayer claims.
 */
export function validateAuditBundleSemantics(bundle) {
  const errs = [];
  if (!isPlainBundleObj(bundle)) return ["Bundle is not an object"];
  if (!isPlainBundleObj(bundle.subject)) {
    errs.push("Bundle subject must be a non-null plain object");
  } else if (typeof bundle.subject.mockMode !== "boolean") {
    errs.push("Bundle subject.mockMode must be a boolean");
  }
  if (!Array.isArray(bundle.notConfirmed)) {
    errs.push("Bundle notConfirmed must be an array");
  }
  const ml = bundle.mintLayer;
  const cl = bundle.clusterLayer;
  const el = bundle.executionLayer;
  const pl = bundle.partnerLayer;
  const isMock = bundle.subject?.mockMode === true;
  const VALID_VERDICTS = new Set(["ALLOW", "LIMIT", "BLOCK"]);
  const VALID_CL_VERDICTS = new Set(["CABAL_ALERT", "COORDINATED_OBSERVATION", "INDEPENDENT_PASS", "INCONCLUSIVE", "UNAVAILABLE"]);
  const VALID_FW_VERDICTS = new Set(["SAFE", "WARN", "DRAINER_BLOCK", "REJECTED"]);
  const VALID_FW_SEVS = new Set(["CRITICAL", "HIGH", "MEDIUM", "LOW", "INFO"]);
  const VALID_GATE_DECISIONS = new Set(["ALLOW", "WARN", "DENY"]);

  const _subjMintRaw = typeof bundle.subject?.mint === "string" ? bundle.subject.mint : "";
  if (_subjMintRaw !== _subjMintRaw.trim()) {
    errs.push("subject.mint must not contain leading or trailing whitespace");
  }
  const _subjMint = _subjMintRaw.trim();
  const _hasMintClaims = Boolean(
    isPlainBundleObj(ml) &&
    (ml.included === true || ml.risk !== undefined || ml.mint != null || ml.tradeTicket !== undefined || ml.rawAccountHashSource !== undefined || ml.rawAccountSha256 != null || /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(_subjMint))
  );
  if (isPlainBundleObj(ml) && ml.included === false && _hasMintClaims) {
    errs.push("mintLayer.included=false cannot coexist with mint/risk/tradeTicket/subject.mint claims");
  }
  const UNCONDITIONAL_HARDBLOCK_FACTORS = new Set([
    "t22-paused",
    "t22-non-transferable",
    "t22-default-frozen",
    "t22-malformed-extension",
    "t22-transfer-hook-untrusted",
    "liquidity-none"
  ]);
  const FORBIDDEN_LIVE_NOT_CONFIRMED = new Set([
    "live_mainnet_state_not_queried_mock_mode",
    "partner_payloads_are_offline_contract_fixtures",
    "tx_firewall_verdict_from_offline_fixture",
    "simulate_transaction_offline_fixture"
  ]);

  if (!isMock && Array.isArray(bundle.notConfirmed)) {
    for (const nc of bundle.notConfirmed) {
      const code = typeof nc === "string" ? nc : (nc && typeof nc === "object" && typeof nc.code === "string" ? nc.code : null);
      if (code && FORBIDDEN_LIVE_NOT_CONFIRMED.has(code)) {
        errs.push(`Live audit bundle cannot contain offline/mock notConfirmed marker "${code}"`);
      }
    }
  }
  if (isMock && ml?.tradeTicket?.provenance?.sourceMode === "live-rpc") {
    errs.push("Mock audit bundle cannot claim tradeTicket.provenance.sourceMode=live-rpc");
  }
  if (
    !isMock &&
    isPlainBundleObj(ml) &&
    (ml.mockMode === true ||
      OFFLINE_MARKER_RE.test(safeStr(ml.sourceMode)) ||
      OFFLINE_MARKER_RE.test(safeStr(ml.tlvByteOffsetTable?.offsetsSource)) ||
      ml.tradeTicket?.mockMode === true ||
      ml.tradeTicket?.provenance?.mockMode === true ||
      OFFLINE_MARKER_RE.test(safeStr(ml.tradeTicket?.provenance?.sourceMode)) ||
      OFFLINE_MARKER_RE.test(safeStr(ml.tradeTicket?.provenance?.mode)) ||
      /^FIXTURE\b/i.test(safeStr(ml.tradeTicket?.exitCost?.value)))
  ) {
    errs.push("Live audit bundle cannot carry offline/mock mintLayer or tradeTicket provenance markers");
  }

  const _isRealMint = Boolean(isPlainBundleObj(ml) && ml.included !== false && _hasMintClaims);
  if (_isRealMint) {
    if (_subjMint && ml.mint !== _subjMint) {
      errs.push(`mintLayer.mint "${safeDisp(ml.mint)}" disagrees with subject.mint "${_subjMint}"`);
    } else if (!_subjMint && typeof ml.mint === "string" && ml.mint.length > 0) {
      errs.push(`mintLayer.mint "${ml.mint}" requires matching subject.mint`);
    }
    if (ml.rawAccountSha256 !== undefined && ml.rawAccountSha256 !== null) {
      if (typeof ml.rawAccountSha256 !== "string" || !/^[0-9a-f]{64}$/.test(ml.rawAccountSha256)) {
        errs.push("mintLayer.rawAccountSha256 must be a valid 64-character lowercase hex SHA-256 string");
      }
    }
    const r = isPlainBundleObj(ml.risk) ? ml.risk : {};
    const score = typeof r.score === "number" && Number.isFinite(r.score) ? r.score : null;
    let roundedScore = null;
    if (score === null || score < 0 || score > 100) {
      errs.push("mintLayer.risk.score must be a finite number in 0..100");
    } else {
      roundedScore = Math.max(0, Math.min(100, Math.round(score)));
      const expectedTier = roundedScore >= 70 ? "CRITICAL" : roundedScore >= 50 ? "HIGH" : roundedScore >= 30 ? "ELEVATED" : roundedScore >= 15 ? "MODERATE" : "LOW";
      if (typeof r.tier !== "string" || r.tier !== expectedTier) {
        errs.push(`mintLayer.risk.tier "${safeDisp(r.tier)}" contradicts score ${score} (expected ${expectedTier})`);
      }
      if (typeof r.verdict !== "string" || !VALID_VERDICTS.has(r.verdict)) {
        errs.push(`mintLayer.risk.verdict "${safeDisp(r.verdict)}" must be one of ALLOW, LIMIT, BLOCK`);
      } else {
        if (roundedScore >= 50 && r.verdict !== "BLOCK") {
          errs.push(`mintLayer.risk.verdict "${r.verdict}" contradicts rounded score ${roundedScore} (must be BLOCK)`);
        }
        if (roundedScore >= 30 && roundedScore < 50 && r.verdict !== "LIMIT" && r.verdict !== "BLOCK") {
          errs.push(`mintLayer.risk.verdict "${r.verdict}" contradicts rounded score ${roundedScore} (must be LIMIT or BLOCK)`);
        }
      }
    }
    if (isPlainBundleObj(ml.tlvByteOffsetTable)) {
      const tlvEntries = Array.isArray(ml.tlvByteOffsetTable.entries) ? ml.tlvByteOffsetTable.entries : [];
      const hasMalformedTlv = Boolean(ml.tlvByteOffsetTable.decodeError) || tlvEntries.some((te) => te && typeof te === "object" && (te.truncated === true || Boolean(te.decodeError)));
      if (hasMalformedTlv && r.verdict !== "BLOCK") {
        errs.push(`mintLayer.risk.verdict "${safeDisp(r.verdict)}" contradicts malformed/truncated TLV table (must be BLOCK)`);
      }
    }
    const hasValidHardBlocks = Array.isArray(r.hardBlocks) && r.hardBlocks.length > 0;
    if (r.hardBlocks !== undefined && !Array.isArray(r.hardBlocks)) {
      errs.push("mintLayer.risk.hardBlocks must be an array when present");
    } else if (Array.isArray(r.hardBlocks)) {
      if (r.hardBlocks.some((hb) => typeof hb !== "string" || hb.trim().length === 0)) {
        errs.push("mintLayer.risk.hardBlocks elements must be non-empty strings");
      }
      if (r.hardBlocks.length > 0 && r.verdict !== "BLOCK") {
        errs.push(`mintLayer.risk.verdict "${safeDisp(r.verdict)}" contradicts active hardBlocks [${r.hardBlocks.map(safeDisp).join(", ")}]`);
      }
    }
    if (r.transferTaxFloorApplied === true && r.verdict === "ALLOW") {
      errs.push("mintLayer.risk.verdict ALLOW contradicts transferTaxFloorApplied=true");
    }
    let hasUnconditionalHbFactor = false;
    if (r.activeFactors !== undefined && !Array.isArray(r.activeFactors)) {
      errs.push("mintLayer.risk.activeFactors must be an array when present");
    } else if (Array.isArray(r.activeFactors) && score !== null) {
      let factorSum = 0;
      let badFactor = false;
      for (const f of r.activeFactors) {
        if (!f || typeof f !== "object" || Array.isArray(f) || typeof f.points !== "number" || !Number.isFinite(f.points) || f.points < 0) {
          badFactor = true;
          break;
        }
        if (typeof f.id === "string" && UNCONDITIONAL_HARDBLOCK_FACTORS.has(f.id)) {
          hasUnconditionalHbFactor = true;
        }
        factorSum += f.points;
      }
      if (badFactor) {
        errs.push("mintLayer.risk.activeFactors contains non-finite or negative points");
      } else if (Math.min(100, factorSum) > score + 1 && score < 100) {
        errs.push(`mintLayer.risk.score (${score}) is lower than sum of activeFactors (${factorSum})`);
      }
      if (hasUnconditionalHbFactor && r.verdict !== "BLOCK") {
        errs.push(`mintLayer.risk.verdict "${safeDisp(r.verdict)}" contradicts unconditional hard-block factor in activeFactors (must be BLOCK)`);
      }
    }
    if (r.verdict === "BLOCK" && roundedScore !== null && roundedScore < 50 && !hasValidHardBlocks && !hasUnconditionalHbFactor && cl?.verdict !== "CABAL_ALERT") {
      errs.push(`mintLayer.risk.verdict "BLOCK" with score ${score} < 50 requires non-empty hardBlocks or CABAL_ALERT`);
    }
    if (ml.tradeTicket !== undefined && ml.tradeTicket !== null) {
      if (!isPlainBundleObj(ml.tradeTicket)) {
        errs.push("mintLayer.tradeTicket must be a plain object when present");
      } else {
        const tt = ml.tradeTicket;
        if (typeof tt.mint === "string" && typeof ml.mint === "string" && tt.mint !== ml.mint) {
          errs.push(`mintLayer.tradeTicket.mint "${tt.mint}" disagrees with mintLayer.mint "${ml.mint}"`);
        }
        if ("verdict" in tt && (!tt.verdict || typeof tt.verdict !== "string" || (r.verdict && tt.verdict !== r.verdict))) {
          errs.push(`mintLayer.tradeTicket.verdict "${safeDisp(tt.verdict)}" disagrees with mintLayer.risk.verdict "${safeDisp(r.verdict)}"`);
        }
        if ("executionVerdict" in tt && (!tt.executionVerdict || typeof tt.executionVerdict !== "string" || (r.verdict && tt.executionVerdict !== r.verdict))) {
          errs.push(`mintLayer.tradeTicket.executionVerdict "${safeDisp(tt.executionVerdict)}" disagrees with mintLayer.risk.verdict "${safeDisp(r.verdict)}"`);
        }
        if ("riskScore" in tt && (typeof tt.riskScore !== "number" || !Number.isFinite(tt.riskScore) || (score !== null && tt.riskScore !== score))) {
          errs.push(`mintLayer.tradeTicket.riskScore (${safeDisp(tt.riskScore)}) disagrees with mintLayer.risk.score (${score})`);
        }
        if ("riskTier" in tt && (!tt.riskTier || typeof tt.riskTier !== "string" || (r.tier && tt.riskTier !== r.tier))) {
          errs.push(`mintLayer.tradeTicket.riskTier "${safeDisp(tt.riskTier)}" disagrees with mintLayer.risk.tier "${safeDisp(r.tier)}"`);
        }
        if ("hardBlocks" in tt) {
          if (!Array.isArray(tt.hardBlocks) || tt.hardBlocks.some((hb) => typeof hb !== "string" || hb.trim().length === 0)) {
            errs.push("mintLayer.tradeTicket.hardBlocks must be an array of non-empty strings when present");
          } else if (tt.hardBlocks.length > 0 && r.verdict !== "BLOCK") {
            errs.push(`mintLayer.tradeTicket.hardBlocks [${tt.hardBlocks.map(safeDisp).join(", ")}] contradicts mintLayer.risk.verdict "${safeDisp(r.verdict)}"`);
          }
        }
        if (r.verdict === "ALLOW" && (tt.drain?.status === "danger" || tt.cabal?.status === "danger" || tt.tax?.status === "danger" || tt.exitCost?.status === "danger")) {
          errs.push("mintLayer.risk.verdict ALLOW contradicts danger drain/cabal/tax/exitCost status in tradeTicket");
        }
      }
    }
    if (isMock && ml.rawAccountHashSource === "live-rpc-account-bytes") {
      errs.push("Mock audit bundle cannot claim rawAccountHashSource=live-rpc-account-bytes");
    }
    if (!isMock && (ml.mockMode === true || OFFLINE_MARKER_RE.test(safeStr(ml.rawAccountHashSource)) || OFFLINE_MARKER_RE.test(safeStr(ml.tradeTicket?.exitCost?.live?.source)))) {
      errs.push(`Live audit bundle cannot carry offline/mock mintLayer markers (${safeDisp(ml.rawAccountHashSource || "mockMode")})`);
    }
  }

  if (isPlainBundleObj(cl)) {
    const clHasClaims = Boolean(cl.verdict !== undefined || (Array.isArray(cl.clusters) && cl.clusters.length > 0) || cl.largestCluster != null || cl.creatorLink?.detected === true);
    if (cl.included === false && clHasClaims) {
      errs.push("clusterLayer.included=false cannot coexist with cluster verdict or cluster findings");
    } else if (cl.included !== false) {
      if (typeof cl.verdict !== "string" || !VALID_CL_VERDICTS.has(cl.verdict)) {
        errs.push(`clusterLayer.verdict "${safeDisp(cl.verdict)}" must be one of CABAL_ALERT, COORDINATED_OBSERVATION, INDEPENDENT_PASS, INCONCLUSIVE, UNAVAILABLE`);
      }
    }
    if (!isMock && (cl.mockMode === true || cl.provenance?.mockMode === true || OFFLINE_MARKER_RE.test(safeStr(cl.sourceMode)) || OFFLINE_MARKER_RE.test(safeStr(cl.provenance?.mode)) || OFFLINE_MARKER_RE.test(safeStr(cl.provenance?.sourceMode)) || OFFLINE_MARKER_RE.test(safeStr(cl.solscanSourceLabel)))) {
      errs.push("Live audit bundle mixes an offline-fixture clusterLayer");
    }
    if (isMock && (/^live-/i.test(safeStr(cl.sourceMode)) || /^live-/i.test(safeStr(cl.provenance?.mode)) || /^live-/i.test(safeStr(cl.provenance?.sourceMode)))) {
      errs.push("Mock audit bundle cannot claim live clusterLayer provenance");
    }
    const lcCount = cl.largestCluster && typeof cl.largestCluster === "object" && typeof cl.largestCluster.walletCount === "number" && Number.isFinite(cl.largestCluster.walletCount) ? cl.largestCluster.walletCount : 0;
    const hasCollapseEvidence =
      lcCount >= 2 ||
      (typeof cl.collapseRatio === "number" && Number.isFinite(cl.collapseRatio) && cl.collapseRatio > 0) ||
      (typeof cl.collapsePct === "number" && Number.isFinite(cl.collapsePct) && cl.collapsePct > 0) ||
      (typeof cl.hhiDelta === "number" && Number.isFinite(cl.hhiDelta) && cl.hhiDelta > 0) ||
      (Array.isArray(cl.clusters) && cl.clusters.length > 0) ||
      cl.creatorLink?.detected === true;
    if ((cl.verdict === "UNAVAILABLE" || cl.verdict === "INCONCLUSIVE") && hasCollapseEvidence) {
      errs.push(`clusterLayer claims ${cl.verdict} despite creatorLink/cluster collapse evidence`);
    }
    if (cl.verdict === "INDEPENDENT_PASS") {
      const total = cl.analyzedWalletCount;
      const fc = cl.funderCoverage?.covered;
      const fcTotal = cl.funderCoverage?.total;
      const tc = cl.timingCoverage?.covered;
      const tcTotal = cl.timingCoverage?.total;
      const rawPubF = cl.walletsWithPublicFunder === undefined ? 0 : cl.walletsWithPublicFunder;
      const pubF = typeof rawPubF === "number" && Number.isFinite(rawPubF)
        ? Math.max(rawPubF, Array.isArray(cl.excludedPublicFunders) ? cl.excludedPublicFunders.length : 0)
        : rawPubF;
      const unresOk = Array.isArray(cl.unresolvedWallets);
      const EXCL_REASONS = new Set(["amm_pool_excluded", "protocol_pda_excluded"]);
      const unres = unresOk
        ? cl.unresolvedWallets.filter((u) => {
            if (!u || typeof u !== "object" || Array.isArray(u)) return true;
            if (typeof u.reason === "string" && EXCL_REASONS.has(u.reason)) return false;
            return true;
          }).length
        : -1;
      const hasNodeUnvPda = Array.isArray(cl.nodes) && cl.nodes.some((n) => n && typeof n === "object" && (n.ownerOnCurve === false || n.ownerType === "unverified-pda" || n.ownerType === "multisig-pda") && !n.verifiedProtocol);
      const hasUnvPda = Boolean(cl.creatorLink?.unverifiedPdaWarning || hasNodeUnvPda);
      const actorsMatch =
        Number.isInteger(cl.effectiveActorCount) &&
        cl.effectiveActorCount === total &&
        (cl.atMostEffectiveActors === undefined || cl.atMostEffectiveActors === null || (Number.isInteger(cl.atMostEffectiveActors) && cl.atMostEffectiveActors === total));
      if (
        !Number.isInteger(total) || !Number.isInteger(fc) || !Number.isInteger(tc) ||
        fcTotal !== total || tcTotal !== total ||
        typeof pubF !== "number" || !Number.isFinite(pubF) || pubF !== 0 ||
        !unresOk || total < 2 || fc !== total || tc !== total || unres > 0 || hasUnvPda || hasCollapseEvidence || !actorsMatch
      ) {
        errs.push(`clusterLayer claims INDEPENDENT_PASS with incomplete coverage or contradictory cluster collapse (funder ${safeDisp(fc)}/${safeDisp(fcTotal ?? total)}, timing ${safeDisp(tc)}/${safeDisp(tcTotal ?? total)}, CEX-filtered ${safeDisp(pubF)}, unresolved ${unres})`);
      }
    }
    if (cl.verdict === "CABAL_ALERT" && _isRealMint && ml?.risk?.verdict !== "BLOCK") {
      errs.push(`mintLayer verdict "${safeDisp(ml?.risk?.verdict)}" contradicts clusterLayer CABAL_ALERT (must be BLOCK)`);
    }
  }

  if (el !== undefined && el !== null && !isPlainBundleObj(el)) {
    errs.push("executionLayer must be a plain object");
  } else if (isPlainBundleObj(el)) {
    if (el.included !== true && (el.txFirewall != null || el.agentPolicyGate != null)) {
      errs.push("executionLayer.included must be true when txFirewall or agentPolicyGate payloads are present");
    } else if (el.included === true) {
      const fw = el.txFirewall;
      const gate = el.agentPolicyGate;
      if (!isPlainBundleObj(fw)) {
        errs.push("executionLayer.included=true requires txFirewall plain object payload");
      } else {
        if (typeof fw.verdict !== "string" || !VALID_FW_VERDICTS.has(fw.verdict)) {
          errs.push(`executionLayer.txFirewall.verdict "${safeDisp(fw.verdict)}" must be one of SAFE, WARN, DRAINER_BLOCK, REJECTED`);
        }
        if (fw.riskScore !== undefined && fw.riskScore !== null && (typeof fw.riskScore !== "number" || !Number.isFinite(fw.riskScore) || fw.riskScore < 0 || fw.riskScore > 100)) {
          errs.push(`executionLayer.txFirewall.riskScore (${safeDisp(fw.riskScore)}) must be a finite number in 0..100`);
        }
        if (fw.allowSign === true && fw.verdict !== "SAFE") {
          errs.push(`executionLayer.txFirewall has verdict "${safeDisp(fw.verdict)}" with allowSign=true (only SAFE may allow signing)`);
        }
        let fwFindings = [];
        let hasFwCrit = false;
        let hasFwHigh = false;
        let ptsSum = 0;
        if (fw.findings !== undefined) {
          if (!Array.isArray(fw.findings)) {
            errs.push("executionLayer.txFirewall.findings must be an array when present");
          } else {
            fwFindings = fw.findings;
            let badFinding = false;
            for (const f of fwFindings) {
              if (!isPlainBundleObj(f)) { badFinding = true; break; }
              const sev = safeStr(f.severity ?? f.sev).trim().toUpperCase();
              if (!VALID_FW_SEVS.has(sev)) { badFinding = true; break; }
              if (sev === "CRITICAL") hasFwCrit = true;
              if (sev === "HIGH") hasFwHigh = true;
              if (f.points !== undefined && f.points !== null) {
                if (typeof f.points !== "number" || !Number.isFinite(f.points) || f.points < 0) { badFinding = true; break; }
                ptsSum += f.points;
              }
            }
            if (badFinding) {
              errs.push("executionLayer.txFirewall.findings contains invalid finding object, severity, or points");
            } else if (typeof fw.riskScore === "number" && Number.isFinite(fw.riskScore) && Math.min(100, ptsSum) > fw.riskScore + 1 && fw.riskScore < 100) {
              errs.push(`executionLayer.txFirewall.riskScore (${fw.riskScore}) is lower than sum of findings points (${ptsSum})`);
            }
          }
        }
        const hasSimErr = Boolean(fw.simulation && typeof fw.simulation === "object" && fw.simulation.err !== undefined && fw.simulation.err !== null);
        const hasSimMismatch = Boolean(fw.simulation?.balanceDelta?.mismatch === true);
        const rawUnexpLoss = fw.simulation?.balanceDelta?.unexplainedSolLossLamports;
        const hasUnexpLoss = (typeof rawUnexpLoss === "number" && Number.isFinite(rawUnexpLoss) && rawUnexpLoss > 0) || (typeof rawUnexpLoss === "string" && /^\d+$/.test(rawUnexpLoss) && BigInt(rawUnexpLoss) > 0n);
        const hasSimContradiction = Boolean(fw.simulation?.executed === false && fw.simulation?.balanceDelta?.evaluated === true);
        const fwOutSol = fw.decodedOutflow && typeof fw.decodedOutflow.solOutLamports === "string" && /^\d+$/.test(fw.decodedOutflow.solOutLamports) ? BigInt(fw.decodedOutflow.solOutLamports) : 0n;
        const fwHasExtOut = Boolean((fwOutSol > 0n && Array.isArray(fw.decodedOutflow?.recipients) && fw.decodedOutflow.recipients.length > 0) || (Array.isArray(fw.decodedOutflow?.unknownPrograms) && fw.decodedOutflow.unknownPrograms.length > 0));
        if ((fw.verdict === "SAFE" || fw.allowSign === true) && (fwFindings.length > 0 || fwHasExtOut || (typeof fw.riskScore === "number" && fw.riskScore >= 15) || hasSimErr || hasSimMismatch || hasUnexpLoss || hasSimContradiction)) {
          errs.push(`executionLayer.txFirewall claims verdict="${safeDisp(fw.verdict)}" / allowSign=${safeDisp(fw.allowSign)} despite riskScore=${safeDisp(fw.riskScore)}, findings=${fwFindings.length}, simErr=${hasSimErr}, balanceMismatch=${hasSimMismatch}`);
        }
        if (fw.verdict === "WARN" && (hasFwCrit || (hasFwHigh && (typeof fw.riskScore !== "number" || !Number.isFinite(fw.riskScore) || fw.riskScore >= 50 || ptsSum >= 50)) || hasSimMismatch || hasUnexpLoss)) {
          errs.push("executionLayer.txFirewall claims WARN despite CRITICAL/HIGH>=50 finding or simulation balance-delta mismatch");
        }
        if (
          !isMock &&
          (fw.mockMode === true ||
            OFFLINE_MARKER_RE.test(safeStr(fw.source)) ||
            OFFLINE_MARKER_RE.test(safeStr(fw.sourceMode)) ||
            Boolean(fw.mockPreset) ||
            OFFLINE_MARKER_RE.test(safeStr(fw.simulation?.source)) ||
            (fw.simulation?.executed && fw.simulation?.source !== "live-rpc"))
        ) {
          errs.push("Live audit bundle mixes an offline fixture txFirewall or simulation into executionLayer");
        }
        const hasPosOfflineTx = Boolean(fw.mockMode === true || (typeof fw.mockPreset === "string" && fw.mockPreset.length > 0) || OFFLINE_MARKER_RE.test(safeStr(fw.source)) || OFFLINE_MARKER_RE.test(safeStr(fw.sourceMode)));
        if (
          isMock &&
          (!hasPosOfflineTx ||
            fw.mockMode === false ||
            fw.source === "mainnet-signature" ||
            fw.sourceMode === "live-tx" ||
            fw.sourceMode === "live-rpc-signature" ||
            fw.simulation?.source === "live-rpc" ||
            (fw.source === "raw-base64" && !fw.mockMode && !fw.mockPreset && !OFFLINE_MARKER_RE.test(safeStr(fw.sourceMode))))
        ) {
          errs.push("Mock audit bundle cannot mix live mainnet/raw-base64 executionLayer or live-rpc simulation");
        }
        if (gate !== undefined && gate !== null) {
          if (!isPlainBundleObj(gate)) {
            errs.push("executionLayer.agentPolicyGate must be a plain object when present");
          } else {
            if (typeof gate.decision !== "string" || !VALID_GATE_DECISIONS.has(gate.decision)) {
              errs.push(`executionLayer.agentPolicyGate.decision "${safeDisp(gate.decision)}" must be one of ALLOW, WARN, DENY`);
            }
            if (gate.allowSign === true && fw.allowSign !== true) {
              errs.push("executionLayer.agentPolicyGate allows signing when txFirewall did not approve signing");
            }
            if (gate.allowSign === true && gate.decision !== "ALLOW") {
              errs.push(`executionLayer.agentPolicyGate has decision="${safeDisp(gate.decision)}" with allowSign=true (only ALLOW may allow signing)`);
            }
            const killActive = gate.killSwitchActive === true || gate.policy?.killSwitchActive === true || gate.policy?.killSwitch === true;
            if (gate.decision === "ALLOW" && (gate.allowSign !== true || killActive || fw.allowSign !== true || fw.verdict !== "SAFE")) {
              errs.push("executionLayer.agentPolicyGate decision=ALLOW contradicts allowSign/killSwitchActive/txFirewall state");
            }
            if (gate.decision === "WARN" && (killActive || fw.verdict === "DRAINER_BLOCK" || fw.verdict === "REJECTED")) {
              errs.push("executionLayer.agentPolicyGate decision=WARN contradicts killSwitchActive or DRAINER_BLOCK/REJECTED txFirewall verdict");
            }
            if (killActive && gate.allowSign === true) {
              errs.push("executionLayer.agentPolicyGate allows signing while killSwitchActive=true");
            }
            if (gate.violationCodes !== undefined) {
              if (!Array.isArray(gate.violationCodes) || gate.violationCodes.some((vc) => typeof vc !== "string" || vc.trim().length === 0)) {
                errs.push("executionLayer.agentPolicyGate.violationCodes must be an array of non-empty strings when present");
              } else if (gate.violationCodes.length > 0 && (gate.decision === "ALLOW" || gate.allowSign === true)) {
                errs.push("executionLayer.agentPolicyGate cannot ALLOW signing with non-empty violationCodes");
              }
            }
            if (gate.onChainEnforcement !== false || gate.advisoryOnly !== true) {
              errs.push("executionLayer.agentPolicyGate must declare advisoryOnly=true and onChainEnforcement=false");
            }
          }
        }
      }
    }
  }

  if (isPlainBundleObj(pl)) {
    const partnerSections = [pl.solscan, pl.birdeye, pl.rpc, pl.solscanL2Capture].filter((s) => s && typeof s === "object");
    if (!isMock) {
      const hasOfflinePartner =
        partnerSections.some((sec) =>
          sec.mockMode === true ||
          OFFLINE_MARKER_RE.test(safeStr(sec.sourceMode)) ||
          OFFLINE_MARKER_RE.test(safeStr(sec.mode)) ||
          OFFLINE_MARKER_RE.test(safeStr(sec.provider)) ||
          (Array.isArray(sec.endpointsCalled) && sec.endpointsCalled.some((ep) => /^mock:/i.test(safeStr(ep).trim())))
        ) ||
        /^mock:\/\//i.test(safeStr(pl.rpc?.endpoint).trim());
      if (hasOfflinePartner) {
        errs.push("Live audit bundle mixes offline-contract-fixture partner/RPC payloads");
      }
    } else {
      const hasLiveKeyedPartner = partnerSections.some((sec) => sec.sourceMode === "live-keyed");
      if (hasLiveKeyedPartner) {
        errs.push("Mock audit bundle cannot claim live-keyed partnerLayer payloads");
      }
    }
  }

  return errs;
}
