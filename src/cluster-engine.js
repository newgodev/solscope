// Zero-dependency Live Coordinated Wallet & Shared-Funder Cluster Forensics Engine.
// Answers: "N top wallets bought or hold this token. Is that N independent actors, or 1 actor with N wallets?"
//
// Works in THREE modes:
//   1. Live Zero-API-Key Mode: Pure Solana JSON-RPC first-SOL funder + synchronized slot-window co-buying forensics.
//   2. Solscan Pro API v2 Hybrid Mode: Automatically merges Solscan funded_by + /token/defi/activities swap timing.
//   3. Offline CSV Signal-Alert Audit Mode: Deterministic co-buying Jaccard graph & actor collapse over signals.csv + trades.csv.

import { fetchParsedTransactionRpc, fetchSignaturesForAddressRpc } from "./rpc-client.js";
import { classifyHolderExclusionTags, IGNORED_FUNDER_ADDRESSES, isPublicInfrastructureFunder } from "./signal-engine.js";
import { isValidSolanaAddress } from "./core/base58.js";
import { isOnEd25519CurveSolana } from "./ed25519-curve.js";
import { isCancelableOrRevocableHolder, VERIFIED_PROTOCOL_REGISTRY, isRegistryVerifiedProtocolPda } from "./token-account-decoder.js";
import {
  CSV_AUDIT_LIMITS,
  CsvAuditLimitError,
  CsvAuditInputError,
  parseCsvRecords,
  parseTimestampSec,
  followerNetReturnPct,
  auditAlertSignalsCsv as auditAlertSignalsCsvCore
} from "./core/csv-audit.js";
export { CSV_AUDIT_LIMITS, CsvAuditLimitError, CsvAuditInputError, parseCsvRecords, parseTimestampSec, followerNetReturnPct };
import { VERSION } from "./version.js";

export const CLUSTER_THRESHOLDS = Object.freeze({
  slotWindow: 30,             // ~12s on Solana (Jito bundle / sniper launch window)
  timeWindowSec: 15,          // 15s synchronized swap window when slots unavailable
  csvCoBuyWindowSec: 300,     // 5m co-buying window for historical wallet-alert audits
  minClusterWallets: 2,
  alertCombinedPct: 12,       // >=12% supply held by a single collapsed actor cluster -> CABAL_ALERT
  alertCollapseRatio: 0.35,   // >=35% of top non-pool wallets collapse into shared actors -> CABAL_ALERT
  maxRpcWallets: 8,           // bounded public-RPC probes to stay fast & polite
  rpcTimeBudgetMs: 5500,
  rpcConcurrency: 3,
  followerFeePerSidePct: 2,   // v1.4.0 follower replay: 2% execution drag per side (~4% round trip)
  followerEntryDragWindowSec: 60
});

/** v1.4.0 — machine-readable reasons a wallet could not be resolved (never silently treated as independent). */
export const UNRESOLVED_REASONS = Object.freeze([
  "deep_history_skipped",
  "public_rpc_throttled",
  "exchange_wallet_excluded",
  "amm_pool_excluded",
  "invalid_timestamp",
  "no_funder_or_timing_telemetry",
  "only_post_signal_trades",
  "no_trade_history",
  "relay_upstream_unresolved"
]);

function actorBoundStatement(n, unresolvedCount, fullCoverage) {
  return fullCoverage && unresolvedCount === 0
    ? `At most ${n} effective actor${n === 1 ? "" : "s"} (full funder + timing coverage on analyzed wallets)`
    : `At most ${n} effective actor${n === 1 ? "" : "s"} — missing telemetry cannot prove independence`;
}

// Shared IGNORED_FUNDER_ADDRESSES imported from ./signal-engine.js (v1.4.5.2 single source of truth).
const PDA_OWNER_TYPES = new Set(["verified-protocol-pda", "multisig-pda", "unverified-pda"]);
function isOffCurvePdaWallet(wallet, meta) {
  // Cryptographic Ed25519 curve check is unconditionally authoritative for EVERY valid 32-byte Solana pubkey
  if (wallet && typeof wallet === "string" && isValidSolanaAddress(wallet)) {
    return !isOnEd25519CurveSolana(wallet);
  }
  if (meta?.ownerOnCurve === false) return true;
  if (meta?.ownerOnCurve === true) return false;
  if (meta?.ownerType && PDA_OWNER_TYPES.has(meta.ownerType)) return true;
  return false;
}

function round2(n) {
  return Math.round(Number(n || 0) * 100) / 100;
}

function shortAddr(addr) {
  const s = String(addr || "");
  return s.length > 12 ? `${s.slice(0, 6)}...${s.slice(-4)}` : s;
}

class UnionFind {
  constructor(items) {
    this.parent = new Map();
    for (const x of items) this.parent.set(x, x);
  }
  find(x) {
    if (!this.parent.has(x)) this.parent.set(x, x);
    let root = x;
    while (this.parent.get(root) !== root) root = this.parent.get(root);
    let cur = x;
    while (cur !== root) {
      const next = this.parent.get(cur);
      this.parent.set(cur, root);
      cur = next;
    }
    return root;
  }
  union(a, b) {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) {
      // Deterministic lexicographical tie-breaker
      if (ra < rb) this.parent.set(rb, ra);
      else this.parent.set(ra, rb);
      return true;
    }
    return false;
  }
}

/**
 * Extract the primary SOL funder of `targetWallet` from a Solana jsonParsed transaction.
 * Checks SystemProgram transfer / createAccount instructions + pre/post lamport deltas.
 */
export function extractFunderFromParsedTx(tx, targetWallet) {
  if (!tx || typeof tx !== "object" || !targetWallet) return null;
  if (Object.hasOwn(tx, "meta") && (!tx.meta || tx.meta.err !== null)) return null;
  const topIxs = Array.isArray(tx.transaction?.message?.instructions) ? tx.transaction.message.instructions : [];
  const innerIxs = Array.isArray(tx.meta?.innerInstructions)
    ? tx.meta.innerInstructions.flatMap((i) => (i && Array.isArray(i.instructions) ? i.instructions : []))
    : [];
  const instructions = [...topIxs, ...innerIxs].filter((ix) => ix && typeof ix === "object");

  let hasCloseAccountToTarget = false;
  for (const ix of instructions) {
    const parsed = ix?.parsed;
    if (!parsed || typeof parsed !== "object") continue;
    const type = parsed.type;
    const info = parsed.info || {};
    if (type === "closeAccount" && info.destination === targetWallet) {
      hasCloseAccountToTarget = true;
    }
    const badProgId = Boolean(ix.programId && ix.programId !== "11111111111111111111111111111111");
    const badProg = Boolean(ix.program && ix.program !== "system");
    if (badProgId || badProg) continue;
    const lamports = Number(info.lamports);
    if (
      (type === "transfer" || type === "createAccount" || type === "createAccountWithSeed" || type === "transferWithSeed") &&
      (info.destination === targetWallet || info.newAccount === targetWallet) &&
      info.source &&
      info.source !== targetWallet &&
      Number.isFinite(lamports) &&
      lamports > 0
    ) {
      return {
        funder: String(info.source),
        lamports,
        instructionType: type
      };
    }
  }

  if (!tx.meta || tx.meta.err !== null || hasCloseAccountToTarget) return null;
  const rawKeys = Array.isArray(tx.transaction?.message?.accountKeys) ? tx.transaction.message.accountKeys : [];
  const keys = rawKeys.map((k) => (typeof k === "string" ? k : k?.pubkey ?? null));
  const loaded = tx.meta?.loadedAddresses;
  if (loaded) {
    for (const k of loaded.writable || []) keys.push(k);
    for (const k of loaded.readonly || []) keys.push(k);
  }
  const targetIdx = keys.indexOf(targetWallet);
  if (targetIdx > 0 && Array.isArray(tx.meta?.preBalances) && Array.isArray(tx.meta?.postBalances)) {
    const pre = Number(tx.meta.preBalances[targetIdx]);
    const post = Number(tx.meta.postBalances[targetIdx]);
    const delta = Number.isFinite(pre) && Number.isFinite(post) ? post - pre : 0;
    if (delta > 0 && keys[0] && keys[0] !== targetWallet) {
      return {
        funder: String(keys[0]),
        lamports: delta,
        instructionType: "fee-payer-delta"
      };
    }
  }
  return null;
}

/**
 * Resolve first-SOL funder & earliest visible activity slot/time for top non-pool holders
 * via pure Solana JSON-RPC (zero API keys required, bounded latency & concurrency).
 */
export async function enrichHoldersViaRpc(topHolders, opts = {}) {
  const maxWallets = Math.max(1, Math.min(12, Number(opts.maxWallets) || CLUSTER_THRESHOLDS.maxRpcWallets));
  const budgetMs = Math.max(1000, Number(opts.budgetMs) || CLUSTER_THRESHOLDS.rpcTimeBudgetMs);
  const concurrency = Math.max(1, Math.min(4, Number(opts.concurrency) || CLUSTER_THRESHOLDS.rpcConcurrency));
  const relayOnly = opts.relayOnly === true;
  const enableTwoHop = opts.enableTwoHop !== false;
  const maxRelayProbes = Math.max(0, Math.min(8, Number(opts.maxRelayProbes ?? 6)));
  const rpcUrl = opts.rpcUrl;
  const sigFetcher = opts.fetchSignatures || fetchSignaturesForAddressRpc;
  const txFetcher = opts.fetchTransaction || fetchParsedTransactionRpc;

  const t0 = Date.now();
  const candidates = [];
  const seenOwners = new Set();
  const posNum = (v) => (v !== null && v !== undefined && v !== "" && Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : null);

  for (const h of topHolders || []) {
    if (!h || typeof h !== "object") continue;
    const owner = h.owner || h.address;
    if (!owner || seenOwners.has(owner)) continue;
    const offCurve = isOffCurvePdaWallet(owner, h);
    if (offCurve) continue;
    // W6: Never skip on-curve EOAs via spoofed untrusted pool/CEX labels; only skip exact verified CEX/infrastructure addresses
    if (IGNORED_FUNDER_ADDRESSES.has(owner)) continue;
    seenOwners.add(owner);
    candidates.push({ holder: h, owner });
    if (candidates.length >= maxWallets) break;
  }

  const enrichedByOwner = new Map();
  const relayFunders = new Map();
  let walletsProbed = 0;
  let fundersResolved = 0;
  let timingResolved = 0;
  let skippedDeepHistory = 0;
  let relaysProbed = 0;
  let mastersResolved = 0;
  let unresolvedRelays = 0;
  const errors = [];

  let cursor = 0;
  async function worker() {
    while (cursor < candidates.length) {
      if (Date.now() - t0 >= budgetMs) break;
      const idx = cursor++;
      const { holder, owner } = candidates[idx];
      // If Solscan already provided fundedBy AND we already have timing, skip RPC probe
      const existingFunder = holder.fundedBy || null;
      const existingSlot = posNum(holder.firstSeenSlot);
      const existingTime = posNum(holder.firstSeenTime);
      if (relayOnly || (existingFunder && (existingSlot !== null || existingTime !== null))) {
        if (existingFunder || existingSlot !== null || existingTime !== null) {
          enrichedByOwner.set(owner, {
            owner,
            fundedBy: existingFunder,
            firstSeenSlot: existingSlot,
            firstSeenTime: existingTime,
            source: "solscan"
          });
        }
        continue;
      }

      walletsProbed += 1;
      let sigRes;
      try {
        sigRes = await sigFetcher(owner, { limit: 25, rpcUrl, timeoutMs: 3500 });
      } catch (err) {
        errors.push(`${shortAddr(owner)}: ${err?.message || "rpc error"}`);
        continue;
      }
      if (!sigRes || !sigRes.ok || !Array.isArray(sigRes.signatures) || sigRes.signatures.length === 0) {
        if (sigRes?.error) errors.push(`${shortAddr(owner)}: ${sigRes.error}`);
        continue;
      }

      const sigs = sigRes.signatures;
      const okSigs = sigs.filter((s) => s && s.err == null);
      const oldest = okSigs.length > 0 ? okSigs[okSigs.length - 1] : null;
      const slot = posNum(oldest?.slot);
      const blockTime = posNum(oldest?.blockTime);
      const isGenesisWindow = sigs.length < 25;

      const entry = {
        owner,
        fundedBy: existingFunder,
        firstSeenSlot: existingSlot ?? (isGenesisWindow ? slot : null),
        firstSeenTime: existingTime ?? (isGenesisWindow ? blockTime : null),
        txCountSampled: sigs.length,
        isGenesisWindow,
        source: existingFunder ? "solscan+rpc" : "solana-rpc"
      };
      if (entry.firstSeenSlot !== null || entry.firstSeenTime !== null) timingResolved += 1;

      if (!entry.fundedBy && isGenesisWindow && oldest?.signature && Date.now() - t0 < budgetMs - 400) {
        let txRes;
        try {
          txRes = await txFetcher(oldest.signature, { rpcUrl, timeoutMs: 3500 });
        } catch (err) {
          errors.push(`${shortAddr(owner)} tx: ${err?.message || "rpc error"}`);
          txRes = null;
        }
        if (txRes && txRes.ok && txRes.transaction) {
          const extracted = extractFunderFromParsedTx(txRes.transaction, owner);
          if (extracted?.funder) {
            entry.fundedBy = extracted.funder;
            entry.funderLamports = extracted.lamports;
            entry.funderInstruction = extracted.instructionType;
            fundersResolved += 1;
          }
        } else if (txRes?.error) {
          errors.push(`${shortAddr(owner)} tx: ${txRes.error}`);
        }
      } else if (!entry.fundedBy && !isGenesisWindow) {
        skippedDeepHistory += 1;
      }

      // v2.0.0 EV-26: Bounded ATA fallback for first-seen timing when owner wallet has deep history (>25 txs)
      if (
        entry.firstSeenSlot === null &&
        entry.firstSeenTime === null &&
        !isGenesisWindow &&
        holder.address &&
        holder.address !== owner &&
        Date.now() - t0 < budgetMs - 400
      ) {
        try {
          const ataRes = await sigFetcher(holder.address, { limit: 25, rpcUrl, timeoutMs: 2500 });
          if (ataRes.ok && Array.isArray(ataRes.signatures) && ataRes.signatures.length > 0 && ataRes.signatures.length < 25) {
            const okAtaSigs = ataRes.signatures.filter((s) => s && s.err == null);
            const ataOldest = okAtaSigs.length > 0 ? okAtaSigs[okAtaSigs.length - 1] : null;
            const ataSlot = posNum(ataOldest?.slot);
            const ataTime = posNum(ataOldest?.blockTime);
            if (ataSlot !== null || ataTime !== null) {
              entry.firstSeenSlot = ataSlot;
              entry.firstSeenTime = ataTime;
              entry.timingViaAtaFallback = true;
              timingResolved += 1;
            }
          }
        } catch {
          // Fail-closed: leave timing null
        }
      }

      enrichedByOwner.set(owner, entry);
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, Math.max(1, candidates.length)) }, () => worker()));

  // LP-05: 2-hop relay-to-master funding resolution through non-holder on-curve relays (excluding public CEX/bridge).
  if (enableTwoHop && maxRelayProbes > 0 && Date.now() - t0 < budgetMs - 250) {
    const relayCandidates = [];
    const relaySeen = new Set();
    const holderMetaByAddr = new Map();
    for (const h of topHolders || []) {
      if (!h || typeof h !== "object") continue;
      if (h.fundedBy && h.fundedByMeta && !holderMetaByAddr.has(h.fundedBy)) { holderMetaByAddr.set(h.fundedBy, h.fundedByMeta); }
    }
    const collectRelay = (funderAddr, meta) => {
      if (!funderAddr || typeof funderAddr !== "string" || !isValidSolanaAddress(funderAddr)) return;
      if (relaySeen.has(funderAddr) || seenOwners.has(funderAddr)) return;
      if (IGNORED_FUNDER_ADDRESSES.has(funderAddr)) return;
      if (isPublicInfrastructureFunder(funderAddr, meta || null).excluded) return;
      if (isOffCurvePdaWallet(funderAddr, meta || null)) return;
      relaySeen.add(funderAddr);
      relayCandidates.push(funderAddr);
    };
    for (const entry of enrichedByOwner.values()) {
      if (entry?.fundedBy) collectRelay(entry.fundedBy, holderMetaByAddr.get(entry.fundedBy));
    }
    for (const { holder } of candidates) {
      if (holder?.fundedBy) collectRelay(holder.fundedBy, holder.fundedByMeta || holderMetaByAddr.get(holder.fundedBy));
    }
    const targetRelays = relayCandidates.slice(0, maxRelayProbes);
    let relayCursor = 0;
    async function relayWorker() {
      while (relayCursor < targetRelays.length) {
        if (Date.now() - t0 >= budgetMs - 150) break;
        const rIdx = relayCursor++;
        const relay = targetRelays[rIdx];
        relaysProbed += 1;
        let sigRes;
        try {
          sigRes = await sigFetcher(relay, { limit: 25, rpcUrl, timeoutMs: 2800 });
        } catch (err) {
          errors.push(`relay ${shortAddr(relay)}: ${err?.message || "rpc error"}`);
          relayFunders.set(relay, { relay, fundedBy: null, resolved: false, reason: "public_rpc_throttled" });
          unresolvedRelays += 1;
          continue;
        }
        if (!sigRes || !sigRes.ok || !Array.isArray(sigRes.signatures) || sigRes.signatures.length === 0) {
          if (sigRes?.error) errors.push(`relay ${shortAddr(relay)}: ${sigRes.error}`);
          relayFunders.set(relay, { relay, fundedBy: null, resolved: false, reason: sigRes?.error ? "public_rpc_throttled" : "no_funder_or_timing_telemetry" });
          unresolvedRelays += 1;
          continue;
        }
        const sigs = sigRes.signatures;
        const okSigs = sigs.filter((s) => s && s.err == null);
        const oldest = okSigs.length > 0 ? okSigs[okSigs.length - 1] : null;
        const isGenesisWindow = sigs.length < 25;
        if (isGenesisWindow && oldest?.signature && Date.now() - t0 < budgetMs - 100) {
          let txRes = null;
          try {
            txRes = await txFetcher(oldest.signature, { rpcUrl, timeoutMs: 2800 });
          } catch (err) {
            errors.push(`relay ${shortAddr(relay)} tx: ${err?.message || "rpc error"}`);
            txRes = null;
          }
          if (txRes && txRes.ok && txRes.transaction) {
            const extracted = extractFunderFromParsedTx(txRes.transaction, relay);
            if (extracted?.funder) {
              const pubMaster = isPublicInfrastructureFunder(extracted.funder, holderMetaByAddr.get(extracted.funder) || null);
              const masterIgnored = Boolean(IGNORED_FUNDER_ADDRESSES.has(extracted.funder) || pubMaster.excluded);
              if (masterIgnored) {
                relayFunders.set(relay, {
                  relay,
                  fundedBy: null,
                  ignoredPublicMaster: extracted.funder,
                  ignoredPublicMasterLabel: pubMaster.label || "Known CEX/Bridge Hot Wallet",
                  fundedByTx: oldest.signature,
                  isGenesisWindow: true,
                  resolved: true
                });
              } else {
                relayFunders.set(relay, {
                  relay,
                  fundedBy: extracted.funder,
                  fundedByTx: oldest.signature,
                  lamports: extracted.lamports,
                  instructionType: extracted.instructionType,
                  isGenesisWindow: true,
                  resolved: true
                });
                mastersResolved += 1;
              }
              continue;
            }
          } else if (txRes?.error) {
            errors.push(`relay ${shortAddr(relay)} tx: ${txRes.error}`);
          }
          relayFunders.set(relay, { relay, fundedBy: null, resolved: false, isGenesisWindow: true, reason: "relay_upstream_unresolved" });
          unresolvedRelays += 1;
        } else {
          relayFunders.set(relay, { relay, fundedBy: null, resolved: false, isGenesisWindow: false, reason: "deep_history_skipped" });
          unresolvedRelays += 1;
        }
      }
    }
    if (targetRelays.length > 0) {
      await Promise.all(Array.from({ length: Math.min(concurrency, targetRelays.length) }, () => relayWorker()));
      for (const entry of enrichedByOwner.values()) {
        const rf = entry?.fundedBy ? relayFunders.get(entry.fundedBy) : null;
        if (rf?.fundedBy) {
          entry.funderFundedBy = rf.fundedBy;
          entry.funderFundedByTx = rf.fundedByTx || null;
        }
      }
    }
  }

  return {
    enrichedByOwner,
    relayFunders,
    telemetry: {
      source: fundersResolved > 0 || timingResolved > 0 || mastersResolved > 0 ? "solana-rpc" : "none",
      walletsTargeted: candidates.length,
      walletsProbed,
      fundersResolved,
      timingResolved,
      skippedDeepHistory,
      relaysProbed,
      mastersResolved,
      unresolvedRelays,
      elapsedMs: Date.now() - t0,
      errors: errors.slice(0, 5)
    }
  };
}

/**
 * Core deterministic wallet-cluster graph & effective-actor collapse engine.
 * Combines shared-funder edges + synchronized slot-window / time-window co-buying edges
 * via Union-Find to compute Effective Independent Actors & HHI concentration jump.
 */
export function buildWalletClusterGraph({
  topHolders = [],
  defiActivities = [],
  rpcEnrichment = null,
  creatorProfile = null,
  isRegulatedIssuer = false,
  slotWindow = CLUSTER_THRESHOLDS.slotWindow,
  timeWindowSec = CLUSTER_THRESHOLDS.timeWindowSec,
  excludePools = true,
  excludeCex = true,
  funderLineage = null,
  relayFunders = null
} = {}) {
  const enrichedMap = rpcEnrichment?.enrichedByOwner instanceof Map ? rpcEnrichment.enrichedByOwner : new Map();
  const relayParentMap = new Map();
  const unresolvedRelaySet = new Set();
  const ingestRelayEntry = (relayAddr, val) => {
    if (!relayAddr || typeof relayAddr !== "string" || !val) return;
    if (typeof val === "string") {
      if (val !== relayAddr) relayParentMap.set(relayAddr, { parent: val, parentMeta: null, tx: null, ignoredPublic: null, ignoredPublicLabel: null });
      return;
    }
    if (typeof val !== "object") return;
    if (val.resolved === false && !val.fundedBy && !val.ignoredPublicMaster) {
      unresolvedRelaySet.add(relayAddr);
      return;
    }
    if (val.ignoredPublicMaster) {
      relayParentMap.set(relayAddr, {
        parent: null,
        parentMeta: null,
        tx: val.fundedByTx || null,
        ignoredPublic: String(val.ignoredPublicMaster),
        ignoredPublicLabel: val.ignoredPublicMasterLabel || "Known CEX/Bridge Hot Wallet"
      });
      return;
    }
    const parent = val.fundedBy || val.master || val.parent || null;
    if (parent && typeof parent === "string" && parent !== relayAddr) {
      relayParentMap.set(relayAddr, {
        parent,
        parentMeta: val.fundedByMeta || val.parentMeta || null,
        tx: val.fundedByTx || val.tx || null,
        ignoredPublic: null,
        ignoredPublicLabel: null
      });
    }
  };
  const ingestRelaySource = (src) => {
    if (!src) return;
    if (src instanceof Map) {
      for (const [k, v] of src.entries()) ingestRelayEntry(k, v);
    } else if (Array.isArray(src)) {
      for (const item of src) {
        if (item && typeof item === "object" && (item.relay || item.wallet || item.address)) {
          ingestRelayEntry(item.relay || item.wallet || item.address, item);
        }
      }
    } else if (typeof src === "object") {
      for (const [k, v] of Object.entries(src)) ingestRelayEntry(k, v);
    }
  };
  ingestRelaySource(rpcEnrichment?.relayFunders);
  ingestRelaySource(relayFunders);
  ingestRelaySource(funderLineage);

  // Map earliest swap time per wallet from Solscan DeFi activities (if available)
  const swapEarliestByWallet = new Map();
  for (const act of Array.isArray(defiActivities) ? defiActivities : []) {
    const wallet = act.from_address || act.signer || act.wallet || act.owner;
    const t = Number(act.block_time || act.timestamp || act.time || 0);
    if (!wallet || !Number.isFinite(t) || t <= 0) continue;
    const prev = swapEarliestByWallet.get(wallet);
    if (prev === undefined || t < prev) swapEarliestByWallet.set(wallet, t);
  }

  // Deduplicate & normalize non-pool/non-CEX top holders
  const nodes = [];
  const byOwner = new Map();
  const unresolvedWallets = [];
  const unresolvedSeen = new Set();
  const markUnresolved = (wallet, reason) => {
    if (!wallet || unresolvedSeen.has(wallet)) return;
    unresolvedSeen.add(wallet);
    unresolvedWallets.push({ wallet, reason });
  };
  const knownMetaByAddr = new Map();
  for (const h of Array.isArray(topHolders) ? topHolders : []) {
    const w = h?.owner || h?.address;
    if (w && !knownMetaByAddr.has(w)) knownMetaByAddr.set(w, h);
    if (h?.fundedBy && h?.fundedByMeta && !knownMetaByAddr.has(h.fundedBy)) {
      knownMetaByAddr.set(h.fundedBy, h.fundedByMeta);
    }
    const hop2 = h?.funderFundedBy || h?.fundedByFunder || h?.fundedByMeta?.fundedBy || null;
    if (h?.fundedBy && hop2) {
      ingestRelayEntry(h.fundedBy, { fundedBy: hop2, fundedByMeta: h.funderFundedByMeta || h.fundedByMeta?.fundedByMeta || null, fundedByTx: h.funderFundedByTx || h.fundedByMeta?.fundedByTx || null });
    }
    if (Array.isArray(h?.fundingChain) && h.fundingChain.length >= 2) {
      for (let ci = 0; ci < h.fundingChain.length - 1; ci++) {
        const cur = h.fundingChain[ci];
        const par = h.fundingChain[ci + 1];
        if (typeof cur === "string" && typeof par === "string") ingestRelayEntry(cur, par);
      }
    }
  }
  for (const extra of enrichedMap.values()) {
    if (extra?.fundedBy && extra?.funderFundedBy) {
      ingestRelayEntry(extra.fundedBy, { fundedBy: extra.funderFundedBy, fundedByTx: extra.funderFundedByTx || null });
    }
  }
  if (creatorProfile?.address) knownMetaByAddr.set(String(creatorProfile.address), creatorProfile);
  if (creatorProfile?.fundedBy && creatorProfile?.fundedByMeta && !knownMetaByAddr.has(String(creatorProfile.fundedBy))) {
    knownMetaByAddr.set(String(creatorProfile.fundedBy), creatorProfile.fundedByMeta);
  }

  const rawTimingInvalid = new Set();
  const excludedPdaByWallet = new Map();
  const isBadTiming = (v) => v !== null && v !== undefined && v !== "" && !(Number.isFinite(Number(v)) && Number(v) > 0);
  const clampPosPct = (v) => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? round2(n) : 0;
  };
  const rawList = Array.isArray(topHolders) ? topHolders.filter((h) => h && typeof h === "object") : [];
  const taintedOwners = new Set();
  for (const h of rawList) {
    const w = h.owner || h.address;
    if (w && isCancelableOrRevocableHolder(h)) taintedOwners.add(w);
  }
  for (const h of rawList) {
    const tags = classifyHolderExclusionTags(h);
    const wAddr = h.owner || h.address;
    const isCancelOrRevoke = isCancelableOrRevocableHolder(h) || Boolean(wAddr && taintedOwners.has(wAddr));
    const offCurve = wAddr ? isOffCurvePdaWallet(wAddr, h) : false;
    const isVerifiedPoolPda = offCurve && !isCancelOrRevoke && (isRegistryVerifiedProtocolPda(h) || Boolean(wAddr && Object.hasOwn(VERIFIED_PROTOCOL_REGISTRY.signerPdas, wAddr)));
    if (excludePools && tags.isPoolOrDex && isVerifiedPoolPda) {
      if (wAddr && offCurve && h.fundedBy) {
        const prevPda = excludedPdaByWallet.get(wAddr);
        if (prevPda) {
          prevPda.pct = round2(Number(prevPda.pct || 0) + clampPosPct(h.pct));
          prevPda.cancelable = Boolean(prevPda.cancelable || isCancelOrRevoke);
          prevPda.revocable = Boolean(prevPda.revocable || h.revocable);
          prevPda.cancelableBySender = (prevPda.cancelableBySender === true || h.cancelableBySender === true) ? true : (prevPda.cancelableBySender === false && h.cancelableBySender === false ? false : null);
          prevPda.cancelableByRecipient = (prevPda.cancelableByRecipient === true || h.cancelableByRecipient === true) ? true : (prevPda.cancelableByRecipient === false && h.cancelableByRecipient === false ? false : null);
          prevPda.fundedByTx = prevPda.fundedByTx || h.fundedByTx || null;
        } else {
          excludedPdaByWallet.set(wAddr, {
            wallet: wAddr,
            short: shortAddr(wAddr),
            pct: clampPosPct(h.pct),
            fundedBy: h.fundedBy,
            fundedByTx: h.fundedByTx || null,
            ownerType: h.ownerType || "verified-protocol-pda",
            ownerOnCurve: false,
            cancelable: Boolean(isCancelOrRevoke),
            revocable: Boolean(h.revocable),
            cancelableBySender: h.cancelableBySender === true ? true : (h.cancelableBySender === false ? false : null),
            cancelableByRecipient: h.cancelableByRecipient === true ? true : (h.cancelableByRecipient === false ? false : null),
            pdaKind: h.pdaKind || "self-owned-token-escrow",
            pdaControllerProgram: h.pdaControllerProgram || null,
            pdaControllerLabel: h.pdaControllerLabel || null,
            verifiedViaTx: h.verifiedViaTx || h.fundedByTx || null
          });
        }
      }
      markUnresolved(wAddr, "amm_pool_excluded");
      continue;
    }
    const wallet = wAddr;
    if (!wallet) continue;
    const canExcludeCex = Boolean(IGNORED_FUNDER_ADDRESSES && typeof IGNORED_FUNDER_ADDRESSES.has === "function" && IGNORED_FUNDER_ADDRESSES.has(wallet));
    if (excludeCex && canExcludeCex && (tags.isCex || isPublicInfrastructureFunder(wallet, h).excluded)) {
      markUnresolved(wallet, "exchange_wallet_excluded");
      continue;
    }
    if (isBadTiming(h.firstSeenSlot) || isBadTiming(h.firstSeenTime)) rawTimingInvalid.add(wallet);
    const prev = byOwner.get(wallet);
    const posMin = (a, b) => {
      const na = a != null && a !== "" && Number.isFinite(Number(a)) && Number(a) > 0 ? Number(a) : null;
      const nb = b != null && b !== "" && Number.isFinite(Number(b)) && Number(b) > 0 ? Number(b) : null;
      if (na !== null && nb !== null) return Math.min(na, nb);
      return na ?? nb;
    };
    if (prev) {
      prev.pct = round2(Number(prev.pct || 0) + clampPosPct(h.pct));
      if (!prev.fundedBy && h.fundedBy) {
        prev.fundedBy = h.fundedBy;
        prev.fundedByMeta = h.fundedByMeta || null;
        prev.fundedByTx = h.fundedByTx || null;
      } else if (!h.fundedBy || h.fundedBy === prev.fundedBy) {
        prev.fundedByMeta = prev.fundedByMeta || h.fundedByMeta || null;
        prev.fundedByTx = prev.fundedByTx || h.fundedByTx || null;
      }
      prev.firstSeenSlot = posMin(prev.firstSeenSlot, h.firstSeenSlot);
      prev.firstSeenTime = posMin(prev.firstSeenTime, h.firstSeenTime);
      prev.isInsider = Boolean(prev.isInsider || h.isInsider || h.insider);
      prev.cancelable = Boolean(prev.cancelable || isCancelOrRevoke);
      prev.revocable = Boolean(prev.revocable || h.revocable);
      prev.cancelableBySender = (prev.cancelableBySender === true || h.cancelableBySender === true) ? true : (prev.cancelableBySender === false && h.cancelableBySender === false ? false : null);
      prev.cancelableByRecipient = (prev.cancelableByRecipient === true || h.cancelableByRecipient === true) ? true : (prev.cancelableByRecipient === false && h.cancelableByRecipient === false ? false : null);
      if (h.lockTermsVerified === false) prev.lockTermsVerified = false;
      else if (prev.lockTermsVerified !== false && h.lockTermsVerified === true) prev.lockTermsVerified = true;
      prev.withdrawable = Boolean(prev.withdrawable || h.withdrawable);
      prev.mutable = Boolean(prev.mutable || h.mutable);
      prev.label = prev.label || h.label || h.accountLabel || h.knownLabel || null;
    } else {
      byOwner.set(wallet, {
        ...h,
        pct: clampPosPct(h.pct),
        cancelable: Boolean(isCancelOrRevoke),
        revocable: Boolean(h.revocable),
        cancelableBySender: h.cancelableBySender === true ? true : (h.cancelableBySender === false ? false : null),
        cancelableByRecipient: h.cancelableByRecipient === true ? true : (h.cancelableByRecipient === false ? false : null),
        withdrawable: Boolean(h.withdrawable),
        mutable: Boolean(h.mutable)
      });
    }
  }
  const excludedVerifiedPdaHolders = [...excludedPdaByWallet.values()];
  for (const [wallet, h] of byOwner.entries()) {

    const extra = enrichedMap.get(wallet) || {};
    const rawFunder = h.fundedBy || extra.fundedBy || null;
    const funderMeta = h.fundedByMeta || null;
    const pubFunder = rawFunder ? isPublicInfrastructureFunder(rawFunder, funderMeta) : { excluded: false, label: null };
    const isIgnored = Boolean(rawFunder && (IGNORED_FUNDER_ADDRESSES.has(rawFunder) || pubFunder.excluded));
    const fundedBy = rawFunder && !isIgnored ? rawFunder : null;
    const ignoredFunder = isIgnored ? rawFunder : null;
    const ignoredFunderLabel = isIgnored ? (pubFunder.label || "Known CEX/Bridge Hot Wallet") : null;
    const toPosNum = (v) => (v !== null && v !== undefined && v !== "" && Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : null);
    const firstSeenSlot = toPosNum(h.firstSeenSlot) ?? toPosNum(extra.firstSeenSlot);
    const firstSeenTime = toPosNum(h.firstSeenTime) ?? toPosNum(extra.firstSeenTime) ?? swapEarliestByWallet.get(wallet) ?? null;

    const offCurvePda = isOffCurvePdaWallet(wallet, h);
    const safeOwnerType = offCurvePda
      ? (h.ownerType === "verified-protocol-pda" && !isCancelableOrRevocableHolder(h) && isRegistryVerifiedProtocolPda({ ...h, owner: wallet })
          ? "verified-protocol-pda"
          : (h.ownerType === "multisig-pda" ? "multisig-pda" : "unverified-pda"))
      : "eoa-wallet";
    // LP-05: Walk 2..3-hop funding lineage through non-holder relays (stopping at public CEX/bridge or off-curve PDAs)
    const fundingAncestors = [];
    let ignoredPublicAncestor = null;
    let ignoredPublicAncestorLabel = null;
    if (fundedBy && !offCurvePda) {
      let curAddr = fundedBy;
      const visited = new Set([wallet, fundedBy]);
      for (let hop = 2; hop <= 3; hop++) {
        const rel = relayParentMap.get(curAddr);
        if (!rel) break;
        if (rel.ignoredPublic) {
          ignoredPublicAncestor = rel.ignoredPublic;
          ignoredPublicAncestorLabel = rel.ignoredPublicLabel || "Known CEX/Bridge Hot Wallet";
          break;
        }
        const nextAddr = rel.parent;
        if (!nextAddr || visited.has(nextAddr)) break;
        visited.add(nextAddr);
        const nextMeta = rel.parentMeta || knownMetaByAddr.get(nextAddr) || null;
        const nextPub = isPublicInfrastructureFunder(nextAddr, nextMeta);
        if (IGNORED_FUNDER_ADDRESSES.has(nextAddr) || nextPub.excluded) {
          ignoredPublicAncestor = nextAddr;
          ignoredPublicAncestorLabel = nextPub.label || "Known CEX/Bridge Hot Wallet";
          break;
        }
        if (isOffCurvePdaWallet(nextAddr, nextMeta)) break;
        fundingAncestors.push({ addr: nextAddr, hop, relay: curAddr, tx: rel.tx || null });
        curAddr = nextAddr;
      }
    }
    const masterFunder = fundingAncestors.length > 0 ? fundingAncestors[0].addr : null;
    const hasUnresolvedRelay = Boolean(fundedBy && unresolvedRelaySet.has(fundedBy));

    nodes.push({
      wallet,
      short: shortAddr(wallet),
      pct: clampPosPct(h.pct),
      fundedBy,
      fundedByTx: h.fundedByTx || null,
      masterFunder,
      fundingAncestors,
      hasUnresolvedRelay,
      ignoredFunder,
      ignoredFunderLabel,
      ignoredPublicAncestor,
      ignoredPublicAncestorLabel,
      firstSeenSlot,
      firstSeenTime,
      isInsider: Boolean(h.isInsider),
      cancelable: Boolean(h.cancelable || isCancelableOrRevocableHolder(h)),
      revocable: Boolean(h.revocable),
      cancelableBySender: h.cancelableBySender === true ? true : (h.cancelableBySender === false ? false : null),
      cancelableByRecipient: h.cancelableByRecipient === true ? true : (h.cancelableByRecipient === false ? false : null),
      requiresLockTermsVerification: Boolean(h.requiresLockTermsVerification),
      lockTermsVerified: h.lockTermsVerified === true ? true : (h.lockTermsVerified === false ? false : null),
      lockTerms: h.lockTerms || null,
      label: h.label || null,
      ownerType: safeOwnerType,
      ownerOnCurve: !offCurvePda,
      pdaKind: h.pdaKind || null,
      pdaControllerProgram: h.pdaControllerProgram || null,
      pdaControllerLabel: h.pdaControllerLabel || null,
      verifiedViaTx: h.verifiedViaTx || null,
      source: h.fundedBy ? "solscan" : extra.source || (swapEarliestByWallet.has(wallet) ? "solscan-defi" : "none")
    });
  }

  const walletsWithFunder = nodes.filter((n) => n.fundedBy !== null).length;
  const walletsWithPublicFunder = nodes.filter((n) => n.ignoredFunder !== null || n.ignoredPublicAncestor !== null).length;
  const excludedPublicFundersMap = new Map();
  for (const n of nodes) {
    const pubAddr = n.ignoredFunder || n.ignoredPublicAncestor;
    if (!pubAddr) continue;
    const pubLbl = n.ignoredFunder ? (n.ignoredFunderLabel || "Public CEX/Bridge") : (n.ignoredPublicAncestorLabel || "Public CEX/Bridge (2-hop master)");
    const cur = excludedPublicFundersMap.get(pubAddr) || { funder: pubAddr, label: pubLbl, walletCount: 0 };
    cur.walletCount += 1;
    excludedPublicFundersMap.set(pubAddr, cur);
  }
  const excludedPublicFunders = [...excludedPublicFundersMap.values()].sort((a, b) => b.walletCount - a.walletCount);
  const walletsWithTiming = nodes.filter((n) => n.firstSeenSlot !== null || n.firstSeenTime !== null).length;
  const minTimeCov = Math.max(2, Math.ceil(nodes.length * 0.6));
  const hasAnyTelemetry = walletsWithFunder >= 2 || walletsWithTiming >= minTimeCov;

  // v1.4.0: every analyzed wallet with NO usable funder AND NO usable timing is listed with a reason code.
  // LP-05: also flag wallets whose 2-hop relay probe explicitly failed/timed out so partial relay coverage never certifies INDEPENDENT_PASS.
  const rpcErrors = Array.isArray(rpcEnrichment?.telemetry?.errors) ? rpcEnrichment.telemetry.errors : [];
  for (const n of nodes) {
    if (n.hasUnresolvedRelay) {
      markUnresolved(n.wallet, "relay_upstream_unresolved");
      continue;
    }
    if (n.fundedBy !== null || n.firstSeenSlot !== null || n.firstSeenTime !== null) continue;
    const extra = enrichedMap.get(n.wallet);
    const errLine = rpcErrors.find((e) => String(e).startsWith(`${n.short}`));
    let reason = "no_funder_or_timing_telemetry";
    if (rawTimingInvalid.has(n.wallet)) reason = "invalid_timestamp";
    else if (n.ignoredFunder) reason = "exchange_wallet_excluded";
    else if (extra && extra.isGenesisWindow === false) reason = "deep_history_skipped";
    else if (errLine && /429|rate|limit|timed out|timeout/i.test(String(errLine))) reason = "public_rpc_throttled";
    else if (rpcEnrichment && !extra) reason = rpcErrors.length > 0 ? "public_rpc_throttled" : "deep_history_skipped";
    markUnresolved(n.wallet, reason);
  }

  const uf = new UnionFind(nodes.map((n) => n.wallet));
  const edges = [];
  const edgeKeys = new Set();

  function addEdge(a, b, type, detail) {
    const [u, v] = a < b ? [a, b] : [b, a];
    const k = `${u}|${v}|${type}`;
    if (edgeKeys.has(k)) return;
    edgeKeys.add(k);
    uf.union(u, v);
    edges.push({ from: u, to: v, type, detail });
  }

  // 1. Shared-funder edges (strictly on-curve EOAs — off-curve PDAs never merge into EOA cabals)
  const byFunder = new Map();
  for (const n of nodes) {
    if (!n.fundedBy || !n.ownerOnCurve) continue;
    if (!byFunder.has(n.fundedBy)) byFunder.set(n.fundedBy, []);
    byFunder.get(n.fundedBy).push(n);
  }
  for (const [funder, group] of byFunder.entries()) {
    if (group.length < 2) continue;
    for (let i = 0; i < group.length - 1; i++) {
      addEdge(group[i].wallet, group[i + 1].wallet, "shared-funder", { funder, funderShort: shortAddr(funder) });
    }
  }

  // 1b. v1.4.5.2 — Parent-child direct holder-to-holder funding edges (strictly on-curve EOAs)
  const nodeByWallet = new Map(nodes.map((n) => [n.wallet, n]));
  for (const n of nodes) {
    if (!n.fundedBy || !n.ownerOnCurve) continue;
    const parent = nodeByWallet.get(n.fundedBy);
    if (parent && parent.wallet !== n.wallet && parent.ownerOnCurve) {
      addEdge(parent.wallet, n.wallet, "direct-funder-holder", {
        funder: parent.wallet,
        funderShort: shortAddr(parent.wallet),
        fundedByTx: n.fundedByTx || null
      });
    }
  }

  // 1c. LP-05 — 2-hop / multi-hop shared-master-funder edges through non-holder relays (strictly on-curve EOAs; public CEX/bridge excluded)
  let sharedMasterEdgeCount = 0;
  let indirectFunderEdgeCount = 0;
  const byMaster = new Map();
  for (const n of nodes) {
    if (!n.ownerOnCurve || !Array.isArray(n.fundingAncestors) || n.fundingAncestors.length === 0) continue;
    for (const anc of n.fundingAncestors) {
      if (!byMaster.has(anc.addr)) byMaster.set(anc.addr, []);
      byMaster.get(anc.addr).push({ node: n, hop: anc.hop, relay: anc.relay, tx: anc.tx || null });
    }
  }
  for (const [master, group] of byMaster.entries()) {
    const uniqByWallet = new Map();
    for (const item of group) {
      if (!uniqByWallet.has(item.node.wallet)) uniqByWallet.set(item.node.wallet, item);
    }
    const uniq = [...uniqByWallet.values()];
    if (uniq.length < 2) continue;
    for (let i = 0; i < uniq.length - 1; i++) {
      const before = edges.length;
      addEdge(uniq[i].node.wallet, uniq[i + 1].node.wallet, "shared-master-funder", {
        master,
        masterShort: shortAddr(master),
        hops: Math.max(uniq[i].hop, uniq[i + 1].hop),
        relays: [...new Set([uniq[i].relay, uniq[i + 1].relay].filter(Boolean))]
      });
      if (edges.length > before) sharedMasterEdgeCount += 1;
    }
  }

  // 1d. LP-05 — Indirect holder-to-holder funding via non-holder relay (holder A -> relay -> holder B)
  for (const n of nodes) {
    if (!n.ownerOnCurve || !Array.isArray(n.fundingAncestors) || n.fundingAncestors.length === 0) continue;
    for (const anc of n.fundingAncestors) {
      const ancNode = nodeByWallet.get(anc.addr);
      if (ancNode && ancNode.wallet !== n.wallet && ancNode.ownerOnCurve) {
        const before = edges.length;
        addEdge(ancNode.wallet, n.wallet, "indirect-funder-holder", {
          funder: ancNode.wallet,
          funderShort: shortAddr(ancNode.wallet),
          relay: anc.relay,
          relayShort: shortAddr(anc.relay),
          hops: anc.hop,
          fundedByTx: anc.tx || null
        });
        if (edges.length > before) indirectFunderEdgeCount += 1;
      }
    }
  }

  // 2. Synchronized slot-window co-buying edges (tighter than wall-clock, strictly on-curve EOAs)
  const slotSorted = nodes.filter((n) => n.ownerOnCurve && n.firstSeenSlot !== null).sort((a, b) => a.firstSeenSlot - b.firstSeenSlot);
  for (let i = 0; i < slotSorted.length; i++) {
    for (let j = i + 1; j < slotSorted.length; j++) {
      const diff = slotSorted[j].firstSeenSlot - slotSorted[i].firstSeenSlot;
      if (diff > slotWindow) break;
      addEdge(slotSorted[i].wallet, slotSorted[j].wallet, "co-buy-slot", { slotDelta: diff });
    }
  }

  // 3. Synchronized wall-clock co-buying edges (covers time-only AND mixed slot+time pairs, strictly on-curve EOAs)
  const timeSorted = nodes
    .filter((n) => n.ownerOnCurve && n.firstSeenTime !== null)
    .sort((a, b) => a.firstSeenTime - b.firstSeenTime);
  for (let i = 0; i < timeSorted.length; i++) {
    for (let j = i + 1; j < timeSorted.length; j++) {
      const diff = timeSorted[j].firstSeenTime - timeSorted[i].firstSeenTime;
      if (diff > timeWindowSec) break;
      if (timeSorted[i].firstSeenSlot !== null && timeSorted[j].firstSeenSlot !== null) continue;
      addEdge(timeSorted[i].wallet, timeSorted[j].wallet, "co-buy-time", { timeDeltaSec: diff });
    }
  }

  // 4. v1.4.5.2 — Direct Creator-to-Holder Dev-Link Detection + Ed25519 Off-Curve PDA/Vesting Escrow Guard
  let creatorLink = null;
  if (creatorProfile && creatorProfile.address) {
    const cAddr = String(creatorProfile.address);
    const creatorIsPda = isOffCurvePdaWallet(cAddr, { ownerOnCurve: creatorProfile.ownerOnCurve });
    const creatorIsPublicInfra = Boolean(
      IGNORED_FUNDER_ADDRESSES.has(cAddr) ||
        creatorIsPda ||
        creatorProfile.executable === true
    );

    const rawCFunder = creatorProfile.fundedBy || null;
    const cfPub = rawCFunder ? isPublicInfrastructureFunder(rawCFunder, creatorProfile.fundedByMeta || null) : { excluded: false, label: null };
    const cfIgnored = Boolean(rawCFunder && (IGNORED_FUNDER_ADDRESSES.has(rawCFunder) || cfPub.excluded));
    const creatorPrivateFunder = rawCFunder && !cfIgnored ? rawCFunder : null;
    const creatorIgnoredPublicFunder = cfIgnored ? rawCFunder : null;
    const creatorIgnoredPublicFunderLabel = cfIgnored ? (cfPub.label || "Known CEX/Bridge Hot Wallet") : null;

    const creatorNode = nodes.find((n) => n.wallet === cAddr) || null;
    const creatorInTopHolders = Boolean(creatorNode);
    const creatorHoldingPct = creatorNode ? creatorNode.pct : 0;

    // v1.4.6 — 2-Tier Off-Curve PDA Verification (Fail-Closed):
    // Tier A (verified-protocol-pda): owning/init program is verified in VERIFIED_PROTOCOL_REGISTRY (e.g. Streamflow, Squads, Jupiter Lock).
    // Tier B (unverified-off-curve-pda): custom/unknown program PDA — excluded from EOA merges, BUT flagged with an amber warning and NEVER green-washed!
    const isVerifiedProtocolPda = (n) => {
      if (isCancelableOrRevocableHolder(n)) return false;
      return isRegistryVerifiedProtocolPda(n);
    };
    const pdaCandidates = [...nodes, ...excludedVerifiedPdaHolders];
    const seenPdaWallets = new Set();
    const creatorFundedPdas = creatorIsPublicInfra
      ? []
      : pdaCandidates
          .filter((n) => {
            if (!n || n.wallet === cAddr || n.fundedBy !== cAddr || n.ownerOnCurve) return false;
            if (seenPdaWallets.has(n.wallet)) return false;
            seenPdaWallets.add(n.wallet);
            return true;
          })
          .map((n) => {
            const verified = isVerifiedProtocolPda(n);
            const pid = n.pdaControllerProgram || null;
            const progLabel =
              n.pdaControllerLabel ||
              (pid && (
                (Object.hasOwn(VERIFIED_PROTOCOL_REGISTRY.defiPrograms, pid) ? VERIFIED_PROTOCOL_REGISTRY.defiPrograms[pid] : null) ||
                (Object.hasOwn(VERIFIED_PROTOCOL_REGISTRY.multisigPrograms, pid) ? VERIFIED_PROTOCOL_REGISTRY.multisigPrograms[pid] : null)
              )) ||
              null;
            return {
              wallet: n.wallet,
              short: n.short,
              pct: n.pct,
              ownerType: verified ? (n.ownerType === "multisig-pda" ? "multisig-pda" : "verified-protocol-pda") : "unverified-pda",
              pdaVerificationStatus: verified ? "verified-protocol-pda" : "unverified-off-curve-pda",
              pdaKind: n.pdaKind || "off-curve-pda",
              pdaControllerProgram: pid,
              pdaControllerLabel: progLabel,
              verifiedViaTx: verified ? (n.verifiedViaTx || n.fundedByTx || null) : null,
              fundedByTx: n.fundedByTx || null,
              reason: verified ? "verified_protocol_pda_excluded" : "unverified_off_curve_pda_warning"
            };
          });
    const verifiedPdas = creatorFundedPdas.filter((p) => p.pdaVerificationStatus === "verified-protocol-pda");
    const unverifiedPdas = creatorFundedPdas.filter((p) => p.pdaVerificationStatus !== "verified-protocol-pda");
    const unverifiedPdaPct = round2(unverifiedPdas.reduce((acc, p) => acc + Number(p.pct || 0), 0));
    const unverifiedPdaWarning = unverifiedPdas.length > 0;

    const directFundedHolders = creatorIsPublicInfra
      ? []
      : nodes
          .filter((n) => n.wallet !== cAddr && n.fundedBy === cAddr && n.ownerOnCurve)
          .map((n) => ({ wallet: n.wallet, short: n.short, pct: n.pct, fundedByTx: n.fundedByTx || null }));

    const creatorRelayMasters = new Set();
    if (!creatorIsPublicInfra) {
      const cHop2 = creatorProfile.funderFundedBy || (creatorPrivateFunder ? relayParentMap.get(creatorPrivateFunder)?.parent : null) || null;
      if (cHop2 && !IGNORED_FUNDER_ADDRESSES.has(cHop2) && !isPublicInfrastructureFunder(cHop2, null).excluded && !isOffCurvePdaWallet(cHop2, null)) {
        creatorRelayMasters.add(cHop2);
      }
    }
    const sharedFunderHolders =
      creatorIsPublicInfra || (!creatorPrivateFunder && creatorRelayMasters.size === 0)
        ? []
        : nodes
            .filter((n) => {
              if (n.wallet === cAddr || !n.ownerOnCurve) return false;
              if (creatorPrivateFunder && (n.fundedBy === creatorPrivateFunder || n.wallet === creatorPrivateFunder)) return true;
              const ancAddrs = Array.isArray(n.fundingAncestors) ? n.fundingAncestors.map((a) => a.addr) : [];
              if (ancAddrs.includes(cAddr)) return true;
              if (creatorPrivateFunder && ancAddrs.includes(creatorPrivateFunder)) return true;
              if (creatorRelayMasters.size > 0 && (creatorRelayMasters.has(n.fundedBy) || ancAddrs.some((a) => creatorRelayMasters.has(a)))) return true;
              return false;
            })
            .map((n) => ({
              wallet: n.wallet,
              short: n.short,
              pct: n.pct,
              role: n.wallet === creatorPrivateFunder ? "creator-funder-holder" : ((Array.isArray(n.fundingAncestors) && n.fundingAncestors.some((a) => a.addr === cAddr)) ? "creator-relay-funded" : "shared-funder-sibling"),
              fundedBy: creatorPrivateFunder || n.masterFunder || n.fundedBy,
              fundedByTx: n.wallet === creatorPrivateFunder ? creatorProfile.fundedByTx || null : n.fundedByTx || null
            }));

    // v1.4.7 P1-7: Transitive closure over directed creator -> A -> B -> ... EOA funding chains!
    const transitiveFundedHolders = [];
    const seenLinkedWallets = new Set([
      ...(creatorNode && creatorNode.ownerOnCurve ? [creatorNode.wallet] : []),
      ...directFundedHolders.map((x) => x.wallet),
      ...sharedFunderHolders.map((x) => x.wallet)
    ]);
    if (!creatorIsPublicInfra && seenLinkedWallets.size > 0) {
      const frontier = [...seenLinkedWallets];
      while (frontier.length > 0) {
        const parentW = frontier.shift();
        if (IGNORED_FUNDER_ADDRESSES.has(parentW)) continue;
        for (const n of nodes) {
          if (!n.ownerOnCurve || n.wallet === cAddr || seenLinkedWallets.has(n.wallet)) continue;
          if (IGNORED_FUNDER_ADDRESSES.has(n.wallet)) continue;
          if (n.fundedBy === parentW) {
            seenLinkedWallets.add(n.wallet);
            frontier.push(n.wallet);
            transitiveFundedHolders.push({ wallet: n.wallet, short: n.short, pct: n.pct, fundedBy: parentW, fundedByTx: n.fundedByTx || null, role: "transitive-descendant" });
          }
        }
      }
    }
    const linkedEoaWallets = [...seenLinkedWallets];
    if (linkedEoaWallets.length >= 2) {
      const edgeType = directFundedHolders.length > 0 ? "creator-funded-holder" : "creator-shared-funder";
      for (let i = 0; i < linkedEoaWallets.length - 1; i++) {
        addEdge(linkedEoaWallets[i], linkedEoaWallets[i + 1], edgeType, {
          creator: cAddr,
          creatorShort: shortAddr(cAddr),
          funder: creatorPrivateFunder || cAddr
        });
      }
    }

    const detected = directFundedHolders.length > 0 || sharedFunderHolders.length > 0 || transitiveFundedHolders.length > 0;
    const uniqueLinkedMap = new Map();
    for (const x of [...directFundedHolders, ...sharedFunderHolders, ...transitiveFundedHolders]) uniqueLinkedMap.set(x.wallet, x.pct);
    const linkedPct = detected
      ? round2([...uniqueLinkedMap.values()].reduce((acc, v) => acc + v, creatorInTopHolders ? creatorHoldingPct : 0))
      : 0;
    const proofTxs = [
      ...new Set(
        [
          creatorProfile.createTx,
          creatorProfile.fundedByTx,
          ...directFundedHolders.map((x) => x.fundedByTx),
          ...sharedFunderHolders.map((x) => x.fundedByTx),
          ...transitiveFundedHolders.map((x) => x.fundedByTx),
          ...creatorFundedPdas.map((x) => x.fundedByTx)
        ].filter(Boolean)
      )
    ];

    creatorLink = {
      creator: cAddr,
      creatorShort: shortAddr(cAddr),
      createTx: creatorProfile.createTx || null,
      createdTime: creatorProfile.createdTime ?? null,
      accountLabel: creatorProfile.accountLabel || null,
      accountTags: Array.isArray(creatorProfile.accountTags) ? creatorProfile.accountTags : [],
      isSerialCreator: Boolean(creatorProfile.isSerialCreator),
      isRegulatedIssuer: Boolean(isRegulatedIssuer),
      activeAgeDays: creatorProfile.activeAgeDays ?? null,
      creatorIsPublicInfra,
      creatorFundedBy: creatorPrivateFunder,
      creatorFundedByTx: creatorProfile.fundedByTx || null,
      creatorIgnoredPublicFunder,
      creatorIgnoredPublicFunderLabel,
      creatorInTopHolders,
      creatorHoldingPct,
      creatorFundedPdas,
      verifiedPdas,
      unverifiedPdas,
      unverifiedPdaPct,
      unverifiedPdaWarning,
      directFundedHolders,
      sharedFunderHolders,
      transitiveFundedHolders,
      linkedHolderCount: uniqueLinkedMap.size,
      linkedPct,
      detected,
      severity: detected ? "CRITICAL" : (unverifiedPdaWarning || (creatorProfile.isSerialCreator && !isRegulatedIssuer)) ? "WARN" : "NONE",
      proofTxs
    };
  }

  // Build connected components (effective actors)
  const compMap = new Map();
  for (const n of nodes) {
    const root = uf.find(n.wallet);
    if (!compMap.has(root)) compMap.set(root, []);
    compMap.get(root).push(n);
  }

  const allActors = [];
  const multiWalletClusters = [];
  let actorCounter = 0;

  for (const [root, members] of compMap.entries()) {
    const combinedPct = round2(members.reduce((acc, m) => acc + m.pct, 0));
    const memberSet = new Set(members.map((m) => m.wallet));
    const compEdges = edges.filter((e) => memberSet.has(e.from) && memberSet.has(e.to));
    const edgeTypes = [...new Set(compEdges.map((e) => e.type))];
    const funders = [...new Set(members.map((m) => m.fundedBy).filter(Boolean))];
    const slots = members.map((m) => m.firstSeenSlot).filter((s) => s !== null);
    const slotSpan = slots.length >= 2 ? Math.max(...slots) - Math.min(...slots) : null;

    const actor = {
      root,
      walletCount: members.length,
      combinedPct,
      edgeTypes,
      funders,
      slotSpan,
      wallets: members.map((m) => ({
        wallet: m.wallet,
        short: m.short,
        pct: m.pct,
        fundedBy: m.fundedBy,
        fundedByTx: m.fundedByTx || null,
        firstSeenSlot: m.firstSeenSlot,
        firstSeenTime: m.firstSeenTime,
        label: m.label
      }))
    };
    allActors.push(actor);
    if (members.length >= CLUSTER_THRESHOLDS.minClusterWallets) {
      actorCounter += 1;
      multiWalletClusters.push({ actorId: `ACTOR-${actorCounter}`, ...actor });
    }
  }

  multiWalletClusters.sort((a, b) => b.combinedPct - a.combinedPct || b.walletCount - a.walletCount);
  multiWalletClusters.forEach((c, i) => {
    c.actorId = `ACTOR-${i + 1}`;
  });

  const analyzedWalletCount = nodes.length;
  const effectiveActorCount = allActors.length;
  const collapsedWallets = Math.max(0, analyzedWalletCount - effectiveActorCount);
  const collapseRatio = analyzedWalletCount > 0 ? round2(collapsedWallets / analyzedWalletCount) : 0;
  const rawTopPct = round2(nodes.reduce((acc, n) => acc + n.pct, 0));

  // HHI concentration before vs after collapsing sybil clusters (0 - 10,000 scale)
  const rawHhi = Math.round(nodes.reduce((acc, n) => acc + n.pct * n.pct, 0));
  const effectiveHhi = Math.round(allActors.reduce((acc, a) => acc + a.combinedPct * a.combinedPct, 0));
  const hhiDelta = Math.max(0, effectiveHhi - rawHhi);

  const largestCluster = multiWalletClusters[0] || null;
  const hasFundingEdge = (c) => Boolean(c && Array.isArray(c.edgeTypes) && (c.edgeTypes.includes("shared-funder") || c.edgeTypes.includes("direct-funder-holder") || c.edgeTypes.includes("shared-master-funder") || c.edgeTypes.includes("indirect-funder-holder")));
  const sharedFunderClusters = multiWalletClusters.filter((c) => hasFundingEdge(c));
  const synchronizedBuyClusters = multiWalletClusters.filter(
    (c) => c.edgeTypes.includes("co-buy-slot") || c.edgeTypes.includes("co-buy-time")
  );

  const pctOf = (covered) => (analyzedWalletCount > 0 ? round2((covered / analyzedWalletCount) * 100) : 0);
  const analyzedUnresolved = unresolvedWallets.filter((u) => nodes.some((n) => n.wallet === u.wallet)).length;
  const fullCoverage =
    analyzedWalletCount > 0 &&
    walletsWithFunder === analyzedWalletCount &&
    walletsWithTiming === analyzedWalletCount &&
    analyzedUnresolved === 0;

  let verdict = (walletsWithFunder >= 1 || walletsWithTiming >= 1 || excludedPublicFunders.length > 0) ? "INCONCLUSIVE" : "UNAVAILABLE";
  let headline = excludedPublicFunders.length > 0
    ? `INCONCLUSIVE (PARTIAL COVERAGE): ${walletsWithPublicFunder}/${nodes.length} wallet(s) funded via public CEX/bridge hot wallets (${excludedPublicFunders.slice(0, 4).map((x) => x.label).join(", ")}) — 0 false Sybil merges, independence unproven`
    : (verdict === "INCONCLUSIVE"
      ? `INCONCLUSIVE (PARTIAL COVERAGE): partial telemetry resolved (funder ${walletsWithFunder}/${analyzedWalletCount}, timing ${walletsWithTiming}/${analyzedWalletCount}, unresolved ${analyzedUnresolved}) — independence unproven`
      : "Wallet-cluster forensics unavailable (no funder or timing telemetry)");
  const actorWord = (n) => (n === 1 ? "independent actor" : "independent actors");
  const resolvedFunderCount = walletsWithFunder + walletsWithPublicFunder;
  const hasClusterOrTelemetry = hasAnyTelemetry || multiWalletClusters.length > 0;
  if (creatorLink?.detected) {
    verdict = "CABAL_ALERT";
    const nDirect = creatorLink.directFundedHolders.length;
    const nShared = creatorLink.sharedFunderHolders.length;
    const nTrans = (creatorLink.transitiveFundedHolders || []).length;
    const parts = [];
    if (nDirect > 0) parts.push(`${nDirect} directly funded`);
    if (nShared > 0) parts.push(`${nShared} via shared private funder`);
    if (nTrans > 0) parts.push(`${nTrans} via transitive chain`);
    const linkDesc =
      parts.length > 1 || nTrans > 0
        ? `linked to ${creatorLink.linkedHolderCount} top EOA holder(s) (${parts.join(" + ")})`
        : nDirect > 0
          ? `directly funded ${nDirect} top EOA holder(s)`
          : `shares a private EOA funder with ${nShared} top holder(s)`;
    headline = `CREATOR-LINKED CABAL: deployer ${creatorLink.creatorShort} ${linkDesc} (${creatorLink.linkedPct}% combined supply)`;
  } else if (creatorLink?.unverifiedPdaWarning && creatorLink.unverifiedPdaPct >= 10 && !largestCluster) {
    verdict = "COORDINATED_OBSERVATION";
    headline = `UNVERIFIED OFF-CURVE PDA: deployer ${creatorLink.creatorShort} initialized ${creatorLink.unverifiedPdas.length} unverified off-curve PDA(s) (${creatorLink.unverifiedPdaPct}% supply) — controlling program NOT verified as immutable vesting lock (custom withdraw authority not ruled out)`;
  } else if (hasClusterOrTelemetry && analyzedWalletCount >= 2) {
    if (
      largestCluster &&
      !(isRegulatedIssuer && !hasFundingEdge(largestCluster)) &&
      (largestCluster.combinedPct >= CLUSTER_THRESHOLDS.alertCombinedPct ||
        collapseRatio >= CLUSTER_THRESHOLDS.alertCollapseRatio ||
        (largestCluster.walletCount >= 3 && hasFundingEdge(largestCluster)))
    ) {
      verdict = "CABAL_ALERT";
      headline = `${analyzedWalletCount} top wallets collapse into ${effectiveActorCount} ${actorWord(effectiveActorCount)} (${largestCluster.walletCount} wallets = ${largestCluster.combinedPct}% supply)`;
    } else if (largestCluster) {
      verdict = "COORDINATED_OBSERVATION";
      headline = `${largestCluster.walletCount} coordinated wallets detected (${largestCluster.combinedPct}% supply; ${analyzedWalletCount} wallets -> ${effectiveActorCount} ${actorWord(effectiveActorCount)})`;
    } else if (creatorLink?.unverifiedPdaWarning && creatorLink.unverifiedPdaPct >= 10) {
      verdict = "COORDINATED_OBSERVATION";
      headline = `UNVERIFIED OFF-CURVE PDA: deployer ${creatorLink.creatorShort} initialized ${creatorLink.unverifiedPdas.length} unverified off-curve PDA(s) (${creatorLink.unverifiedPdaPct}% supply) — controlling program NOT verified as immutable vesting lock (custom withdraw authority not ruled out)`;
    } else if (
      fullCoverage &&
      walletsWithPublicFunder === 0 &&
      !creatorLink?.unverifiedPdaWarning &&
      !nodes.some((n) => !n.ownerOnCurve && !isRegistryVerifiedProtocolPda(n))
    ) {
      verdict = "INDEPENDENT_PASS";
      const vPdas = creatorLink?.verifiedPdas || [];
      const vLabels = [...new Set(vPdas.map((p) => p.pdaControllerLabel).filter(Boolean))].join(", ");
      const pdaNote = vPdas.length
        ? ` (${vPdas.length} verified ${vLabels || "protocol"} PDA excluded from EOA cabal checks)`
        : "";
      headline = `${analyzedWalletCount} top wallets inspected (funder ${walletsWithFunder}/${analyzedWalletCount}, timing ${walletsWithTiming}/${analyzedWalletCount}): no shared-funder or <=30-slot co-buy links detected${pdaNote}`;
    } else if (resolvedFunderCount >= 1 || walletsWithTiming >= 1 || excludedPublicFunders.length > 0) {
      const nodeUnvPdas = nodes.filter((n) => n && !n.ownerOnCurve && !isRegistryVerifiedProtocolPda(n));
      const nodeUnvPdaPct = Math.round(nodeUnvPdas.reduce((s, n) => s + Number(n.pct || 0), 0) * 100) / 100;
      const vPdas = creatorLink?.verifiedPdas || [];
      const uPdas = creatorLink?.unverifiedPdas || [];
      if (nodeUnvPdas.length > 0 && fullCoverage && walletsWithPublicFunder === 0) {
        verdict = nodeUnvPdaPct >= 10 ? "COORDINATED_OBSERVATION" : "INCONCLUSIVE";
        headline = `UNVERIFIED OFF-CURVE PDA: ${nodeUnvPdas.length} unverified off-curve PDA(s) hold ${nodeUnvPdaPct}% supply (controlling program not verified as immutable vesting lock) — independence unproven`;
      } else {
        verdict = "INCONCLUSIVE";
        const totalUnvCount = Math.max(uPdas.length, nodeUnvPdas.length);
        const pdaNote = totalUnvCount
          ? `; ${totalUnvCount} unverified off-curve PDA flagged`
          : vPdas.length
            ? `; ${vPdas.length} verified protocol PDA excluded`
            : "";
        headline = `INCONCLUSIVE (PARTIAL COVERAGE): no links found across observed wallets, but coverage is incomplete (funder ${walletsWithFunder}/${analyzedWalletCount}, CEX-filtered ${walletsWithPublicFunder}, timing ${walletsWithTiming}/${analyzedWalletCount}, unresolved ${analyzedUnresolved}${pdaNote}) — independence unproven`;
      }
    } else {
      verdict = "UNAVAILABLE";
      headline = `Insufficient funder telemetry (funder ${walletsWithFunder}/${analyzedWalletCount}, timing ${walletsWithTiming}/${analyzedWalletCount} — fail-closed)`;
    }
  }

  return {
    version: VERSION,
    verdict,
    headline,
    hasTelemetry: hasAnyTelemetry,
    analyzedWalletCount,
    effectiveActorCount,
    // v1.4.0 evidence bound: the collapse count is an UPPER bound — unlinked wallets are "not proven linked",
    // never "proven independent".
    atMostEffectiveActors: effectiveActorCount,
    actorBound: "at_most",
    actorBoundStatement: actorBoundStatement(effectiveActorCount, analyzedUnresolved, fullCoverage),
    funderCoverage: { covered: walletsWithFunder, total: analyzedWalletCount, pct: pctOf(walletsWithFunder) },
    timingCoverage: { covered: walletsWithTiming, total: analyzedWalletCount, pct: pctOf(walletsWithTiming) },
    walletsWithPublicFunder,
    excludedPublicFunders,
    creatorLink,
    unresolvedWallets,
    collapsedWallets,
    collapseRatio,
    rawTopPct,
    rawHhi,
    effectiveHhi,
    hhiDelta,
    walletsWithFunder,
    walletsWithTiming,
    coverage: { analyzedWalletCount, walletsWithFunder, walletsWithTiming, funderCoveragePct: analyzedWalletCount > 0 ? round2((walletsWithFunder / analyzedWalletCount) * 100) : 0, timingCoveragePct: analyzedWalletCount > 0 ? round2((walletsWithTiming / analyzedWalletCount) * 100) : 0 },
    edgeCount: edges.length,
    clusterCount: multiWalletClusters.length,
    sharedFunderClusterCount: sharedFunderClusters.length,
    synchronizedBuyClusterCount: synchronizedBuyClusters.length,
    largestCluster,
    clusters: multiWalletClusters,
    edges: edges.slice(0, 60),
    nodes,
    twoHopSummary: {
      relaysInspected: relayParentMap.size + unresolvedRelaySet.size,
      mastersResolved: nodes.filter((n) => n.masterFunder !== null).length,
      sharedMasterEdgeCount,
      indirectFunderEdgeCount,
      unresolvedRelayCount: unresolvedRelaySet.size
    },
    telemetry: rpcEnrichment?.telemetry || null
  };
}

/**
 * v2.0.0 EV-26: Normalize any cached/captured cluster report against the strict 5-verdict taxonomy
 * (never allows INDEPENDENT_PASS when funder or timing coverage is partial or CEX-filtered wallets exist).
 */
export function reclassifyClusterVerdict(cluster) {
  if (!cluster || typeof cluster !== "object") return cluster;
  const total = Number(cluster.analyzedWalletCount ?? cluster.funderCoverage?.total ?? 0);
  const fCov = Number(cluster.walletsWithFunder ?? cluster.funderCoverage?.covered ?? 0);
  const tCov = Number(cluster.walletsWithTiming ?? cluster.timingCoverage?.covered ?? 0);
  const pubF = Math.max(Number(cluster.walletsWithPublicFunder ?? 0), Array.isArray(cluster.excludedPublicFunders) ? cluster.excludedPublicFunders.length : 0);
  const EXCLUDED_UNRES_REASONS = new Set(["amm_pool_excluded", "exchange_wallet_excluded", "protocol_pda_excluded"]);
  const nodeWallets = Array.isArray(cluster.nodes) && cluster.nodes.length > 0 ? new Set(cluster.nodes.map((n) => n?.wallet).filter(Boolean)) : null;
  const unres = Array.isArray(cluster.unresolvedWallets)
    ? cluster.unresolvedWallets.filter((u) => {
        if (!u || typeof u !== "object") return true;
        if (EXCLUDED_UNRES_REASONS.has(u.reason)) return false;
        if (nodeWallets && u.wallet && !nodeWallets.has(u.wallet)) return false;
        return true;
      }).length
    : 0;
  const hasNodeUnvPda = Array.isArray(cluster.nodes) && cluster.nodes.some((n) => {
    if (!n || typeof n !== "object") return false;
    const addr = n.wallet || n.owner || n.address || null;
    return (isOffCurvePdaWallet(addr, n) || n.ownerType === "unverified-pda" || n.ownerType === "multisig-pda" || n.ownerType === "verified-protocol-pda") && !isRegistryVerifiedProtocolPda(n);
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
  const hasFullCoverage = total >= 2 && fCov === total && tCov === total && unres === 0 && pubF === 0 && !hasUnvPda && !hasCollapseEvidence;
  const hasPartial = fCov > 0 || tCov > 0 || pubF > 0;

  if (cluster.verdict === "INDEPENDENT_PASS" && hasCollapseEvidence) {
    return {
      ...cluster,
      verdict: cluster.creatorLink?.detected || Number(cluster.collapseRatio || 0) >= 0.3 || Number(cluster.collapsePct || 0) >= 30 ? "CABAL_ALERT" : "COORDINATED_OBSERVATION",
      headline: "Contradictory cluster collapse evidence detected (cannot certify INDEPENDENT_PASS — fail-closed)."
    };
  }
  if (cluster.verdict === "INDEPENDENT_PASS" && !hasFullCoverage) {
    const nextVerdict = hasPartial ? "INCONCLUSIVE" : "UNAVAILABLE";
    const nextHeadline = nextVerdict === "UNAVAILABLE"
      ? `Wallet-cluster forensics unavailable (funder ${fCov}/${total}, timing ${tCov}/${total} — fail-closed)`
      : `INCONCLUSIVE (PARTIAL COVERAGE): no links found across observed wallets, but coverage is incomplete (funder ${fCov}/${total}, CEX-filtered ${pubF}, timing ${tCov}/${total}, unresolved ${unres}) — independence unproven`;
    return {
      ...cluster,
      verdict: nextVerdict,
      headline: nextHeadline,
      actorBoundStatement: actorBoundStatement(cluster.effectiveActorCount ?? total, Math.max(unres, total - Math.min(fCov, tCov)), false)
    };
  }
  if (cluster.verdict === "UNAVAILABLE" && hasPartial) {
    return {
      ...cluster,
      verdict: "INCONCLUSIVE",
      headline: `INCONCLUSIVE (PARTIAL COVERAGE): no links found across observed wallets, but coverage is incomplete (funder ${fCov}/${total}, CEX-filtered ${pubF}, timing ${tCov}/${total}, unresolved ${unres}) — independence unproven`,
      actorBoundStatement: actorBoundStatement(cluster.effectiveActorCount ?? total, Math.max(unres, total - Math.min(fCov, tCov)), false)
    };
  }
  return cluster;
}

/**
 * Audited O(W) CSV Alert-Signal & Follower-Outcome Forensics (delegates to shared src/core/csv-audit.js).
 */
export function auditAlertSignalsCsv(opts = {}) {
  if (opts === null || typeof opts !== "object" || Array.isArray(opts)) {
    throw new CsvAuditInputError("INVALID_INPUT", "Invalid CSV audit options: expected an object");
  }
  return auditAlertSignalsCsvCore({
    ...opts,
    funderCheckFn: opts.funderCheckFn || isPublicInfrastructureFunder
  });
}

/**
 * Deterministic mock wallet-cluster graph for ?mock=1 & offline demos:
 * Demonstrates "5 wallets -> 1 coordinated actor (38.4% supply)" via shared funder + 4-slot Jito bundle.
 */
export function buildMockClusterReport(symbol = "SOLC") {
  const isSafe = String(symbol || "").toUpperCase() === "PYUSD" || String(symbol || "").toUpperCase() === "USDC";
  const graph = isSafe
    ? buildWalletClusterGraph({
        topHolders: [
          { owner: "3WMvAFtT9RxFCh9SJLNQp2PdNa9e8GvkVFpyEtv3rSAE", pct: 4.2, fundedBy: "FundA11111111111111111111111111111111111111", firstSeenSlot: 310000100 },
          { owner: "AfWsrv9Rf9HGZFMqPG9P2J41u4LWRqjWQXhJ2iDWDzSe", pct: 3.8, fundedBy: "FundB22222222222222222222222222222222222222", firstSeenSlot: 310005400 },
          { owner: "9jAiUgkxv7NFxnz5a9eJiUJH4h57yj1g5PxEiAcECMqw", pct: 3.1, fundedBy: "FundC33333333333333333333333333333333333333", firstSeenSlot: 310012900 },
          { owner: "F47898aF949eWktkFB2TkTgAuesevF74GjVCxgA7SU8V", pct: 2.6, fundedBy: "FundD44444444444444444444444444444444444444", firstSeenSlot: 310040200 }
        ]
      })
    : buildWalletClusterGraph({
        topHolders: [
          { owner: "7sezGQvN8R67ynXdEQv3G7g1w3F5Xa6mWMZJqgcCm15R", pct: 9.4, fundedBy: "MasterFunder9999999999999999999999999999999", firstSeenSlot: 328401100, label: "Sniper #1" },
          { owner: "4AYHaRspt7zc4PJHR51DLLUVTvL2CQSNdWGJbuzfhdnF", pct: 8.6, fundedBy: "MasterFunder9999999999999999999999999999999", firstSeenSlot: 328401101, label: "Sniper #2" },
          { owner: "2ZAS1dvB8Lu3utXYfFAudAgKoh3JmtHXHVEyreqZxTiu", pct: 7.8, fundedBy: "MasterFunder9999999999999999999999999999999", firstSeenSlot: 328401102, label: "Sniper #3" },
          { owner: "7tK1rKpneDnw8w9j3N79fB3NBUqRi6YSNHgAr59gQTvC", pct: 6.9, fundedBy: "MasterFunder9999999999999999999999999999999", firstSeenSlot: 328401104, label: "Sniper #4" },
          { owner: "3kqevmkFgYaacwpDFPRk6F6Ha9abqh7UAPQJMqM2qi43", pct: 5.7, fundedBy: "AltRelay88888888888888888888888888888888888", firstSeenSlot: 328401104, label: "Bundle #5" },
          { owner: "4ShVk3LX9SaMNcUFjhipaocPXM35pmV1KcuiS6zdeqeY", pct: 2.1, fundedBy: "IndepFunderA1111111111111111111111111111111", firstSeenSlot: 328409200 },
          { owner: "A23RqWyAB2UMmE6R5Dg6CQNRS6azf8MjHcuH69NKRhDA", pct: 1.8, fundedBy: "IndepFunderB2222222222222222222222222222222", firstSeenSlot: 328418500 }
        ]
      });
  return {
    ...graph,
    mockMode: true,
    sourceMode: "offline-fixture",
    provenance: {
      mode: "offline-fixture",
      isCached: false,
      capturedAtUtc: null,
      packSha256: null,
      snapshotSha256: null
    }
  };
}
