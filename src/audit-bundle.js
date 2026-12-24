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

import { createHash } from "node:crypto";
import { assertNoBigInt, canonicalJson, sha256Hex } from "./canonical.js";
import { deriveExecutionVerdict } from "./risk-engine.js";
import { detectRpcProvider, redactRpcUrl } from "./rpc-client.js";
import { buildTradeTicket } from "./trade-ticket.js";
import { VERSION } from "./version.js";

export const AUDIT_BUNDLE_SCHEMA = "solscope.audit-bundle.v1";
export const GENESIS_HASH = "0".repeat(64);
export const AUDIT_LAYER_ORDER = Object.freeze(["mintLayer", "clusterLayer", "executionLayer", "partnerLayer", "notConfirmed"]);
export const DRN_RULE_IDS = Object.freeze(["DRN-001", "DRN-002", "DRN-003", "DRN-004", "DRN-005", "DRN-006", "DRN-007", "DRN-008"]);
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
export function buildTlvByteOffsetTable(rawBytes, ownerProgram) {
  const bytes = rawBytes instanceof Uint8Array ? rawBytes : new Uint8Array(rawBytes || []);
  const regions = [];
  const entries = [];
  if (bytes.length < 82) return { accountBytes: bytes.length, offsetsSource: "raw-account-bytes", regions, entries };
  regions.push({ name: "MintHeader", start: 0, end: 82, length: 82 });
  const isT22 = ownerProgram === TOKEN_2022_PROGRAM_ID && bytes.length > 165;
  if (isT22) {
    regions.push({ name: "Padding", start: 82, end: 165, length: 83 });
    regions.push({ name: "AccountType", start: 165, end: 166, length: 1, value: bytes[165] });
    let pos = 166;
    let index = 0;
    while (pos + 4 <= bytes.length) {
      const typeId = bytes[pos] | (bytes[pos + 1] << 8);
      const length = bytes[pos + 2] | (bytes[pos + 3] << 8);
      if (typeId === 0 && length === 0) break;
      const payloadOffset = pos + 4;
      const endOffset = payloadOffset + length;
      const truncated = endOffset > bytes.length;
      entries.push({
        index,
        typeId,
        name: T22_NAMES[typeId] || `Extension#${typeId}`,
        tlvOffset: pos,
        payloadOffset,
        length,
        endOffset: truncated ? bytes.length : endOffset,
        truncated,
        hexPreview: hexOf(bytes, payloadOffset, Math.min(payloadOffset + 16, truncated ? bytes.length : endOffset))
      });
      index += 1;
      if (truncated) break;
      pos = endOffset;
    }
    const tlvEnd = entries.length ? entries[entries.length - 1].endOffset : 166;
    regions.push({ name: "TlvBlocks", start: 166, end: tlvEnd, length: tlvEnd - 166 });
    if (tlvEnd < bytes.length) regions.push({ name: "TrailingPadding", start: tlvEnd, end: bytes.length, length: bytes.length - tlvEnd });
  }
  return { accountBytes: bytes.length, offsetsSource: "raw-account-bytes", regions, entries };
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
  const verdict = deriveExecutionVerdict({ risk: tokenReport?.risk, mintInfo, walletClusters: tokenReport?.walletClusters });
  let rawAccountSha256;
  let rawAccountHashSource;
  let tlv;
  if (rawMintAccount && typeof rawMintAccount.base64 === "string" && rawMintAccount.base64) {
    const bytes = new Uint8Array(Buffer.from(rawMintAccount.base64, "base64"));
    rawAccountSha256 = createHash("sha256").update(bytes).digest("hex");
    rawAccountHashSource = "live-rpc-account-bytes";
    tlv = buildTlvByteOffsetTable(bytes, rawMintAccount.owner || mintInfo.programId);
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
    rawAccountHashSource = "deterministic-fixture-canonical-json";
    tlv = tlvTableFromDecodedReport(mintInfo);
  }
  return {
    mint: mintInfo.mint || tokenReport?.identity?.mint || null,
    symbol: tokenReport?.identity?.symbol || null,
    name: tokenReport?.identity?.name || null,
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
      tier: tokenReport?.risk?.tier || "UNKNOWN",
      verdict: verdict.verdict,
      hardBlocks: verdict.hardBlocks,
      transferTaxFloorApplied: verdict.transferTaxFloorApplied,
      activeFactors: (tokenReport?.risk?.factors || []).filter((f) => Number(f.points) > 0).map((f) => ({ id: f.id, points: f.points }))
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
    headline: c.headline || null,
    analyzedWalletCount: total,
    effectiveActorCount: c.effectiveActorCount ?? 0,
    atMostEffectiveActors: c.atMostEffectiveActors ?? c.effectiveActorCount ?? null,
    actorBoundStatement: c.actorBoundStatement || null,
    funderCoverage: c.funderCoverage || cov(c.walletsWithFunder ?? 0),
    timingCoverage: c.timingCoverage || cov(c.walletsWithTiming ?? 0),
    unresolvedWallets: Array.isArray(c.unresolvedWallets) ? c.unresolvedWallets.map((u) => ({ wallet: u.wallet, reason: u.reason })) : [],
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
  return {
    included: Boolean(tx),
    drnRulesEvaluated: tx ? [...DRN_RULE_IDS] : [],
    txFirewall: tx
      ? {
          source: tx.source || null,
          mockPreset: tx.mockPreset || null,
          version: tx.version || null,
          byteLength: tx.byteLength ?? null,
          feePayer: tx.feePayer || null,
          instructionCount: tx.instructionCount ?? null,
          verdict: tx.verdict,
          allowSign: Boolean(tx.allowSign),
          riskScore: tx.riskScore ?? null,
          firewallDigest: tx.firewallDigest || null,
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
                source: tx.simulation.source || (tx.simulation.executed ? "live-rpc" : "not-executed"),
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
  return {
    serverSideKeysOnly: true,
    solscan: {
      partner: "solscan-pro-v2",
      sourceMode: liveSourceMode(tokenReport, "solscan"),
      mode: ss.mode || "zero-key-live",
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
  if (clusterLayer.unresolvedWallets.length > 0) add("cluster_wallets_unresolved", "clusterLayer", `${clusterLayer.unresolvedWallets.length} wallet(s) could not be resolved; atMostEffectiveActors is an upper bound, not proof of independence.`);
  if (partnerLayer.solscan?.sourceMode !== "live-keyed") add("genesis_funder_trace_requires_solscan_pro_v2", "partnerLayer", "Full genesis funded_by tracing needs a server-side SOLSCAN_API_KEY (Solscan Pro API v2); not executed live in this run.");
  if (partnerLayer.birdeye?.sourceMode !== "live-keyed") add("birdeye_token_security_not_fetched_live", "partnerLayer", "Birdeye token_overview / token_security were not fetched live (no server-side BIRDEYE_API_KEY in this run).");
  if (partnerReplay) add("partner_payloads_are_offline_contract_fixtures", "partnerLayer", "Solscan / Birdeye sections replay official-shape offline contract fixtures with synthetic values, not live API responses.");
  if (!executionLayer.included) add("tx_execution_layer_not_supplied", "executionLayer", "No transaction was supplied (--tx); the pre-sign firewall and policy gate were not evaluated.");
  else {
    const sim = executionLayer.txFirewall?.simulation;
    if (!sim || !sim.executed) add("simulate_transaction_not_executed", "executionLayer", "simulateTransaction was not executed; DRN-008 balance-delta diff was not evaluated.");
    else if (sim.source !== "live-rpc") add("simulate_transaction_offline_fixture", "executionLayer", "Simulation result is a deterministic offline fixture, not a live RPC simulateTransaction response.");
  }
  add("onchain_lazorkit_session_key_not_signed", "executionLayer", "SolScope policy packets are advisory (client-signer-gate). Nothing was signed or enforced on-chain by a LazorKit session key.");
  return out;
}

const FORBIDDEN_PROTO_KEYS = new Set(["__proto__", "constructor", "prototype"]);
function hasForbiddenProtoKey(obj) {
  if (!obj || typeof obj !== "object") return false;
  if (Array.isArray(obj)) return obj.some((x) => hasForbiddenProtoKey(x));
  for (const k of Object.keys(obj)) {
    if (FORBIDDEN_PROTO_KEYS.has(k)) return true;
    if (hasForbiddenProtoKey(obj[k])) return true;
  }
  return false;
}
function layerBody(layer) {
  const body = Object.create(null);
  for (const [k, v] of Object.entries(layer)) {
    if (FORBIDDEN_PROTO_KEYS.has(k)) throw new Error(`Forbidden prototype key "${k}" in bundle layer`);
    if (k !== "prevLayerHash" && k !== "layerHash") body[k] = v;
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
export function sealAuditBundle({ subject, generatedAt, toolVersion = VERSION, mintLayer, clusterLayer, executionLayer, partnerLayer, notConfirmed }) {
  const bodies = { mintLayer, clusterLayer, executionLayer, partnerLayer, notConfirmed: { items: notConfirmed } };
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
  return {
    schema: AUDIT_BUNDLE_SCHEMA,
    toolVersion,
    generatedAt,
    hashAlgorithm: "sha256",
    canonicalization: "json-sorted-keys-utf8",
    subject,
    mintLayer: { ...mintLayer, ...sealed.mintLayer },
    clusterLayer: { ...clusterLayer, ...sealed.clusterLayer },
    executionLayer: { ...executionLayer, ...sealed.executionLayer },
    partnerLayer: { ...partnerLayer, ...sealed.partnerLayer },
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
export function buildAuditBundle({ tokenReport, clusterReport, txReport = null, policyGate = null, partnerReplay = null, rawMintAccount = null, generatedAt } = {}) {
  if (!tokenReport || typeof tokenReport !== "object" || !tokenReport.mint) {
    throw new Error("buildAuditBundle requires a SolScope tokenReport");
  }
  const mintLayer = buildMintLayer(tokenReport, rawMintAccount);
  const clusterLayer = buildClusterLayer(clusterReport || tokenReport.walletClusters);
  const executionLayer = buildExecutionLayer(txReport, policyGate);
  const partnerLayer = buildPartnerLayer(tokenReport, partnerReplay);
  const notConfirmed = collectNotConfirmed({ tokenReport, mintLayer, clusterLayer, executionLayer, partnerLayer, partnerReplay });
  const ts = generatedAt || (tokenReport.mockMode ? MOCK_BUNDLE_TIMESTAMP : new Date().toISOString());
  return sealAuditBundle({
    subject: { mint: mintLayer.mint, symbol: mintLayer.symbol, mockMode: Boolean(tokenReport.mockMode) },
    generatedAt: ts,
    mintLayer,
    clusterLayer,
    executionLayer,
    partnerLayer,
    notConfirmed
  });
}

/**
 * Recompute every layer hash + the top-level bundleSha256 and report exactly where a chain breaks.
 * Never throws on malformed input — returns `{ ok: false, errors }`.
 */
export function verifyAuditBundle(bundle) {
  const errors = [];
  const layers = [];
  if (!bundle || typeof bundle !== "object") return { ok: false, bundleSha256Matches: false, brokenAt: "bundle", layers, errors: ["Bundle is not an object"] };
  let brokenAt = null;
  if (bundle.schema !== AUDIT_BUNDLE_SCHEMA) { errors.push(`Unexpected schema "${bundle.schema}"`); brokenAt = "schema"; }
  let prev = GENESIS_HASH;
  const recomputed = [];
  AUDIT_LAYER_ORDER.forEach((name, index) => {
    let body;
    let stored;
    let storedPrev;
    try {
      if (name === "notConfirmed") {
        body = { items: bundle.notConfirmed };
        stored = bundle.notConfirmedSeal?.layerHash;
        storedPrev = bundle.notConfirmedSeal?.prevLayerHash;
      } else {
        const layer = bundle[name];
        if (!layer || typeof layer !== "object") throw new Error(`Missing layer ${name}`);
        body = layerBody(layer);
        stored = layer.layerHash;
        storedPrev = layer.prevLayerHash;
      }
      const expected = computeLayerHash(index, name, prev, body);
      const ok = expected === stored && storedPrev === prev;
      layers.push({ index, name, ok, expectedHash: expected, storedHash: stored || null });
      if (!ok && brokenAt === null) {
        brokenAt = name;
        errors.push(`Layer "${name}" hash mismatch (expected hash != stored hash)`);
      }
      recomputed.push(expected);
      prev = expected;
    } catch (err) {
      layers.push({ index, name, ok: false, expectedHash: null, storedHash: null });
      if (brokenAt === null) brokenAt = name;
      errors.push(`${name}: ${err.message}`);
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
    errors.push(`bundleSha256: ${err.message}`);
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
  if (hasForbiddenProtoKey(bundle)) {
    errors.push("Forbidden prototype-polluting key detected in audit bundle");
    if (brokenAt === null) brokenAt = "prototype";
  }
  const chainOk = Array.isArray(bundle.chain) && bundle.chain.length === AUDIT_LAYER_ORDER.length && bundle.chain.every((c, i) => c && c.index === i && c.layerHash === recomputed[i] && c.name === AUDIT_LAYER_ORDER[i]);
  if (!chainOk && brokenAt === null) {
    brokenAt = "chain";
    errors.push("chain[] index does not match recomputed layer hashes");
  }
  const ok = errors.length === 0 && layers.every((l) => l.ok) && bundleSha256Matches && chainOk;
  return { ok, bundleSha256Matches, expectedBundleSha256: expectedBundle, brokenAt, layers, errors };
}
