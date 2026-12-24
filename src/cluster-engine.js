// Zero-dependency Live Coordinated Wallet & Shared-Funder Cluster Forensics Engine.
// Answers: "N top wallets bought or hold this token. Is that N independent actors, or 1 actor with N wallets?"
//
// Works in THREE modes:
//   1. Live Zero-API-Key Mode: Pure Solana JSON-RPC first-SOL funder + synchronized slot-window co-buying forensics.
//   2. Solscan Pro API v2 Hybrid Mode: Automatically merges Solscan funded_by + /token/defi/activities swap timing.
//   3. Offline CSV Signal-Alert Audit Mode: Deterministic co-buying Jaccard graph & actor collapse over signals.csv + trades.csv.

import { fetchParsedTransactionRpc, fetchSignaturesForAddressRpc } from "./rpc-client.js";
import { classifyHolderExclusionTags, IGNORED_FUNDER_ADDRESSES, isPublicInfrastructureFunder } from "./signal-engine.js";
import { isOnEd25519Curve } from "./ed25519-curve.js";
import { VERIFIED_PROTOCOL_REGISTRY } from "./token-account-decoder.js";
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
  "no_trade_history"
]);

function actorBoundStatement(n, unresolvedCount, fullCoverage) {
  return fullCoverage && unresolvedCount === 0
    ? `At most ${n} effective actor${n === 1 ? "" : "s"} (full funder + timing coverage on analyzed wallets)`
    : `At most ${n} effective actor${n === 1 ? "" : "s"} — missing telemetry cannot prove independence`;
}

// Shared IGNORED_FUNDER_ADDRESSES imported from ./signal-engine.js (v1.4.5.2 single source of truth).
const PDA_OWNER_TYPES = new Set(["verified-protocol-pda", "multisig-pda", "unverified-pda"]);
function isOffCurvePdaWallet(wallet, meta) {
  if (meta?.ownerOnCurve === false) return true;
  if (meta?.ownerType && PDA_OWNER_TYPES.has(meta.ownerType)) return true;
  if (meta?.ownerOnCurve === true) return false;
  if (!wallet || typeof wallet !== "string") return false;
  // Only run Ed25519 curve check on valid Solana Base58 pubkeys (32-44 chars), skipping short/repeated test stubs
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(wallet)) return false;
  if (/1{12,}|2{12,}|3{12,}/.test(wallet)) return false;
  return !isOnEd25519Curve(wallet);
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
  if (!tx || !targetWallet) return null;
  const instructions = [
    ...(tx.transaction?.message?.instructions || []),
    ...((tx.meta?.innerInstructions || []).flatMap((i) => i.instructions || []))
  ];

  for (const ix of instructions) {
    const parsed = ix?.parsed;
    if (!parsed || typeof parsed !== "object") continue;
    const type = parsed.type;
    const info = parsed.info || {};
    if (
      (type === "transfer" || type === "createAccount" || type === "transferWithSeed") &&
      (info.destination === targetWallet || info.newAccount === targetWallet) &&
      info.source &&
      info.source !== targetWallet
    ) {
      return {
        funder: String(info.source),
        lamports: Number(info.lamports || 0),
        instructionType: type
      };
    }
  }

  // Fallback: fee payer (accountKeys[0]) if target gained positive lamports and fee payer != target
  const rawKeys = tx.transaction?.message?.accountKeys || [];
  const keys = rawKeys.map((k) => (typeof k === "string" ? k : k?.pubkey)).filter(Boolean);
  const targetIdx = keys.indexOf(targetWallet);
  if (targetIdx > 0 && Array.isArray(tx.meta?.preBalances) && Array.isArray(tx.meta?.postBalances)) {
    const delta = Number(tx.meta.postBalances[targetIdx] || 0) - Number(tx.meta.preBalances[targetIdx] || 0);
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
  const rpcUrl = opts.rpcUrl;
  const sigFetcher = opts.fetchSignatures || fetchSignaturesForAddressRpc;
  const txFetcher = opts.fetchTransaction || fetchParsedTransactionRpc;

  const t0 = Date.now();
  const candidates = [];
  const seenOwners = new Set();

  for (const h of topHolders || []) {
    const tags = classifyHolderExclusionTags(h);
    if (tags.isPoolOrDex || tags.isCex) continue;
    const owner = h.owner || h.address;
    if (!owner || seenOwners.has(owner)) continue;
    if (isOffCurvePdaWallet(owner, h)) continue;
    seenOwners.add(owner);
    candidates.push({ holder: h, owner });
    if (candidates.length >= maxWallets) break;
  }

  const enrichedByOwner = new Map();
  let walletsProbed = 0;
  let fundersResolved = 0;
  let timingResolved = 0;
  let skippedDeepHistory = 0;
  const errors = [];

  let cursor = 0;
  async function worker() {
    while (cursor < candidates.length) {
      if (Date.now() - t0 >= budgetMs) break;
      const idx = cursor++;
      const { holder, owner } = candidates[idx];
      // If Solscan already provided fundedBy AND we already have timing, skip RPC probe
      const existingFunder = holder.fundedBy || null;
      const posNum = (v) => (v !== null && v !== undefined && v !== "" && Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : null);
      const existingSlot = posNum(holder.firstSeenSlot);
      const existingTime = posNum(holder.firstSeenTime);
      if (existingFunder && (existingSlot !== null || existingTime !== null)) {
        enrichedByOwner.set(owner, {
          owner,
          fundedBy: existingFunder,
          firstSeenSlot: existingSlot,
          firstSeenTime: existingTime,
          source: "solscan"
        });
        continue;
      }

      walletsProbed += 1;
      const sigRes = await sigFetcher(owner, { limit: 25, rpcUrl, timeoutMs: 3500 });
      if (!sigRes.ok || !Array.isArray(sigRes.signatures) || sigRes.signatures.length === 0) {
        if (sigRes.error) errors.push(`${shortAddr(owner)}: ${sigRes.error}`);
        continue;
      }

      const sigs = sigRes.signatures;
      const oldest = sigs[sigs.length - 1];
      const slot = Number.isFinite(Number(oldest?.slot)) ? Number(oldest.slot) : null;
      const blockTime = Number.isFinite(Number(oldest?.blockTime)) ? Number(oldest.blockTime) : null;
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
        const txRes = await txFetcher(oldest.signature, { rpcUrl, timeoutMs: 3500 });
        if (txRes.ok && txRes.transaction) {
          const extracted = extractFunderFromParsedTx(txRes.transaction, owner);
          if (extracted?.funder) {
            entry.fundedBy = extracted.funder;
            entry.funderLamports = extracted.lamports;
            entry.funderInstruction = extracted.instructionType;
            fundersResolved += 1;
          }
        } else if (txRes.error) {
          errors.push(`${shortAddr(owner)} tx: ${txRes.error}`);
        }
      } else if (!entry.fundedBy && !isGenesisWindow) {
        skippedDeepHistory += 1;
      }

      enrichedByOwner.set(owner, entry);
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, Math.max(1, candidates.length)) }, () => worker()));

  return {
    enrichedByOwner,
    telemetry: {
      source: fundersResolved > 0 || timingResolved > 0 ? "solana-rpc" : "none",
      walletsTargeted: candidates.length,
      walletsProbed,
      fundersResolved,
      timingResolved,
      skippedDeepHistory,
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
  excludeCex = true
} = {}) {
  const enrichedMap = rpcEnrichment?.enrichedByOwner instanceof Map ? rpcEnrichment.enrichedByOwner : new Map();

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
  const rawTimingInvalid = new Set();
  const excludedVerifiedPdaHolders = [];
  const isBadTiming = (v) => v !== null && v !== undefined && v !== "" && !(Number.isFinite(Number(v)) && Number(v) > 0);
  for (const h of Array.isArray(topHolders) ? topHolders : []) {
    const tags = classifyHolderExclusionTags(h);
    if (excludePools && tags.isPoolOrDex) {
      const wAddr = h.owner || h.address;
      if (wAddr && isOffCurvePdaWallet(wAddr, h) && h.fundedBy) {
        excludedVerifiedPdaHolders.push({
          wallet: wAddr,
          short: shortAddr(wAddr),
          pct: round2(Number(h.pct || 0)),
          fundedBy: h.fundedBy,
          fundedByTx: h.fundedByTx || null,
          ownerType: h.ownerType || "verified-protocol-pda",
          ownerOnCurve: false,
          pdaKind: h.pdaKind || "self-owned-token-escrow",
          pdaControllerProgram: h.pdaControllerProgram || null,
          pdaControllerLabel: h.pdaControllerLabel || null,
          verifiedViaTx: h.verifiedViaTx || h.fundedByTx || null
        });
      }
      markUnresolved(wAddr, "amm_pool_excluded");
      continue;
    }
    const wallet = h.owner || h.address;
    if (!wallet) continue;
    if (excludeCex && (tags.isCex || isPublicInfrastructureFunder(wallet, h).excluded)) {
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
      prev.pct = round2(Number(prev.pct || 0) + Number(h.pct || 0));
      if (!prev.fundedBy && h.fundedBy) {
        prev.fundedBy = h.fundedBy;
        prev.fundedByMeta = h.fundedByMeta || prev.fundedByMeta || null;
        prev.fundedByTx = h.fundedByTx || prev.fundedByTx || null;
      } else {
        prev.fundedByMeta = prev.fundedByMeta || h.fundedByMeta || null;
        prev.fundedByTx = prev.fundedByTx || h.fundedByTx || null;
      }
      prev.firstSeenSlot = posMin(prev.firstSeenSlot, h.firstSeenSlot);
      prev.firstSeenTime = posMin(prev.firstSeenTime, h.firstSeenTime);
      prev.isInsider = Boolean(prev.isInsider || h.isInsider || h.insider);
      prev.label = prev.label || h.label || h.accountLabel || h.knownLabel || null;
    } else {
      byOwner.set(wallet, { ...h, pct: round2(Number(h.pct || 0)) });
    }
  }
  for (const [wallet, h] of byOwner.entries()) {

    const extra = enrichedMap.get(wallet) || {};
    const rawFunder = h.fundedBy || extra.fundedBy || null;
    const funderMeta = h.fundedByMeta || byOwner.get(rawFunder) || null;
    const pubFunder = rawFunder ? isPublicInfrastructureFunder(rawFunder, funderMeta) : { excluded: false, label: null };
    const isIgnored = Boolean(rawFunder && (IGNORED_FUNDER_ADDRESSES.has(rawFunder) || pubFunder.excluded));
    const fundedBy = rawFunder && !isIgnored ? rawFunder : null;
    const ignoredFunder = isIgnored ? rawFunder : null;
    const ignoredFunderLabel = isIgnored ? (pubFunder.label || "Known CEX/Bridge Hot Wallet") : null;
    const toPosNum = (v) => (v !== null && v !== undefined && v !== "" && Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : null);
    const firstSeenSlot = toPosNum(h.firstSeenSlot) ?? toPosNum(extra.firstSeenSlot);
    const firstSeenTime = toPosNum(h.firstSeenTime) ?? toPosNum(extra.firstSeenTime) ?? swapEarliestByWallet.get(wallet) ?? null;

    const offCurvePda = isOffCurvePdaWallet(wallet, h);
    nodes.push({
      wallet,
      short: shortAddr(wallet),
      pct: round2(Number(h.pct || 0)),
      fundedBy,
      fundedByTx: h.fundedByTx || null,
      ignoredFunder,
      ignoredFunderLabel,
      firstSeenSlot,
      firstSeenTime,
      isInsider: Boolean(h.isInsider),
      label: h.label || null,
      ownerType: h.ownerType || (offCurvePda ? "unverified-pda" : "eoa-wallet"),
      ownerOnCurve: !offCurvePda,
      pdaKind: h.pdaKind || null,
      pdaControllerProgram: h.pdaControllerProgram || null,
      pdaControllerLabel: h.pdaControllerLabel || null,
      verifiedViaTx: h.verifiedViaTx || null,
      source: h.fundedBy ? "solscan" : extra.source || (swapEarliestByWallet.has(wallet) ? "solscan-defi" : "none")
    });
  }

  const walletsWithFunder = nodes.filter((n) => n.fundedBy !== null).length;
  const walletsWithPublicFunder = nodes.filter((n) => n.ignoredFunder !== null).length;
  const excludedPublicFundersMap = new Map();
  for (const n of nodes) {
    if (!n.ignoredFunder) continue;
    const cur = excludedPublicFundersMap.get(n.ignoredFunder) || { funder: n.ignoredFunder, label: n.ignoredFunderLabel || "Public CEX/Bridge", walletCount: 0 };
    cur.walletCount += 1;
    excludedPublicFundersMap.set(n.ignoredFunder, cur);
  }
  const excludedPublicFunders = [...excludedPublicFundersMap.values()].sort((a, b) => b.walletCount - a.walletCount);
  const walletsWithTiming = nodes.filter((n) => n.firstSeenSlot !== null || n.firstSeenTime !== null).length;
  const minTimeCov = Math.max(2, Math.ceil(nodes.length * 0.6));
  const hasAnyTelemetry = walletsWithFunder >= 2 || walletsWithTiming >= minTimeCov;

  // v1.4.0: every analyzed wallet with NO usable funder AND NO usable timing is listed with a reason code.
  const rpcErrors = Array.isArray(rpcEnrichment?.telemetry?.errors) ? rpcEnrichment.telemetry.errors : [];
  for (const n of nodes) {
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

  // 1. Shared-funder edges
  const byFunder = new Map();
  for (const n of nodes) {
    if (!n.fundedBy) continue;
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

  // 2. Synchronized slot-window co-buying edges (tighter than wall-clock)
  const slotSorted = nodes.filter((n) => n.firstSeenSlot !== null).sort((a, b) => a.firstSeenSlot - b.firstSeenSlot);
  for (let i = 0; i < slotSorted.length; i++) {
    for (let j = i + 1; j < slotSorted.length; j++) {
      const diff = slotSorted[j].firstSeenSlot - slotSorted[i].firstSeenSlot;
      if (diff > slotWindow) break;
      addEdge(slotSorted[i].wallet, slotSorted[j].wallet, "co-buy-slot", { slotDelta: diff });
    }
  }

  // 3. Synchronized wall-clock co-buying edges (when slots absent)
  const timeSorted = nodes
    .filter((n) => n.firstSeenSlot === null && n.firstSeenTime !== null)
    .sort((a, b) => a.firstSeenTime - b.firstSeenTime);
  for (let i = 0; i < timeSorted.length; i++) {
    for (let j = i + 1; j < timeSorted.length; j++) {
      const diff = timeSorted[j].firstSeenTime - timeSorted[i].firstSeenTime;
      if (diff > timeWindowSec) break;
      addEdge(timeSorted[i].wallet, timeSorted[j].wallet, "co-buy-time", { timeDeltaSec: diff });
    }
  }

  // 4. v1.4.5.2 — Direct Creator-to-Holder Dev-Link Detection + Ed25519 Off-Curve PDA/Vesting Escrow Guard
  let creatorLink = null;
  if (creatorProfile && creatorProfile.address) {
    const cAddr = String(creatorProfile.address);
    const cPub = isPublicInfrastructureFunder(cAddr, {
      accountLabel: creatorProfile.accountLabel || null,
      accountTags: creatorProfile.accountTags || [],
      accountType: creatorProfile.accountType || null
    });
    const creatorIsPda = isOffCurvePdaWallet(cAddr, { ownerOnCurve: creatorProfile.ownerOnCurve });
    const creatorIsPublicInfra = Boolean(
      IGNORED_FUNDER_ADDRESSES.has(cAddr) ||
        cPub.excluded ||
        creatorIsPda ||
        creatorProfile.accountType === "program"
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
      // v1.4.7 P0-4: NEVER trust a bare ownerType string alone ??require a verified registry program ID or known signer PDA!
      if (n.wallet && Object.hasOwn(VERIFIED_PROTOCOL_REGISTRY.signerPdas, n.wallet)) return true;
      const pid = n.pdaControllerProgram;
      if (pid && Object.hasOwn(VERIFIED_PROTOCOL_REGISTRY.defiPrograms, pid)) {
        return true;
      }
      return false;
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
              (pid && (VERIFIED_PROTOCOL_REGISTRY.defiPrograms[pid] || VERIFIED_PROTOCOL_REGISTRY.multisigPrograms[pid])) ||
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

    const sharedFunderHolders =
      creatorIsPublicInfra || !creatorPrivateFunder
        ? []
        : nodes
            .filter((n) => n.wallet !== cAddr && n.ownerOnCurve && (n.fundedBy === creatorPrivateFunder || n.wallet === creatorPrivateFunder))
            .map((n) => ({
              wallet: n.wallet,
              short: n.short,
              pct: n.pct,
              role: n.wallet === creatorPrivateFunder ? "creator-funder-holder" : "shared-funder-sibling",
              fundedBy: creatorPrivateFunder,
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
        if (IGNORED_FUNDER_ADDRESSES.has(parentW) || isPublicInfrastructureFunder(parentW, null).excluded) continue;
        for (const n of nodes) {
          if (!n.ownerOnCurve || n.wallet === cAddr || seenLinkedWallets.has(n.wallet)) continue;
          if (IGNORED_FUNDER_ADDRESSES.has(n.wallet) || isPublicInfrastructureFunder(n.wallet, null).excluded) continue;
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
  const sharedFunderClusters = multiWalletClusters.filter((c) => c.edgeTypes.includes("shared-funder"));
  const synchronizedBuyClusters = multiWalletClusters.filter(
    (c) => c.edgeTypes.includes("co-buy-slot") || c.edgeTypes.includes("co-buy-time")
  );

  let verdict = "UNAVAILABLE";
  let headline = excludedPublicFunders.length > 0
    ? `Wallet-cluster forensics inconclusive (${walletsWithPublicFunder}/${nodes.length} funded via public CEX/bridge hot wallets: ${excludedPublicFunders.slice(0, 4).map((x) => x.label).join(", ")} — 0 false Sybil merges)`
    : "Wallet-cluster forensics unavailable (no funder or timing telemetry)";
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
      (largestCluster.combinedPct >= CLUSTER_THRESHOLDS.alertCombinedPct ||
        collapseRatio >= CLUSTER_THRESHOLDS.alertCollapseRatio ||
        (largestCluster.walletCount >= 3 && largestCluster.edgeTypes.includes("shared-funder")))
    ) {
      verdict = "CABAL_ALERT";
      headline = `${analyzedWalletCount} top wallets collapse into ${effectiveActorCount} ${actorWord(effectiveActorCount)} (${largestCluster.walletCount} wallets = ${largestCluster.combinedPct}% supply)`;
    } else if (largestCluster) {
      verdict = "COORDINATED_OBSERVATION";
      headline = `${largestCluster.walletCount} coordinated wallets detected (${largestCluster.combinedPct}% supply; ${analyzedWalletCount} wallets -> ${effectiveActorCount} ${actorWord(effectiveActorCount)})`;
    } else if (creatorLink?.unverifiedPdaWarning && creatorLink.unverifiedPdaPct >= 10) {
      verdict = "COORDINATED_OBSERVATION";
      headline = `UNVERIFIED OFF-CURVE PDA: deployer ${creatorLink.creatorShort} initialized ${creatorLink.unverifiedPdas.length} unverified off-curve PDA(s) (${creatorLink.unverifiedPdaPct}% supply) — controlling program NOT verified as immutable vesting lock (custom withdraw authority not ruled out)`;
    } else if (walletsWithFunder >= 2 && resolvedFunderCount >= Math.max(2, Math.ceil(analyzedWalletCount * 0.5))) {
      verdict = "INDEPENDENT_PASS";
      const vPdas = creatorLink?.verifiedPdas || [];
      const uPdas = creatorLink?.unverifiedPdas || [];
      const vLabels = [...new Set(vPdas.map((p) => p.pdaControllerLabel).filter(Boolean))].join(", ");
      const pdaNote = vPdas.length
        ? ` (${vPdas.length} verified ${vLabels || "protocol"} PDA excluded from EOA cabal checks${uPdas.length ? `; ${uPdas.length} unverified off-curve PDA flagged` : ""})`
        : uPdas.length
          ? ` (${uPdas.length} unverified off-curve PDA flagged — controller program unverified)`
          : "";
      headline = `${analyzedWalletCount} top wallets inspected (funder ${walletsWithFunder}/${analyzedWalletCount}, CEX-filtered ${walletsWithPublicFunder}, timing ${walletsWithTiming}/${analyzedWalletCount}): no shared-funder or <=30-slot co-buy links detected${pdaNote}`;
    } else {
      verdict = "UNAVAILABLE";
      headline = `Insufficient funder telemetry (funder ${walletsWithFunder}/${analyzedWalletCount}, timing ${walletsWithTiming}/${analyzedWalletCount} — fail-closed)`;
    }
  }

  const pctOf = (covered) => (analyzedWalletCount > 0 ? round2((covered / analyzedWalletCount) * 100) : 0);
  const analyzedUnresolved = unresolvedWallets.filter((u) => nodes.some((n) => n.wallet === u.wallet)).length;
  const fullCoverage = analyzedWalletCount > 0 && walletsWithFunder === analyzedWalletCount && walletsWithTiming === analyzedWalletCount;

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
    telemetry: rpcEnrichment?.telemetry || null
  };
}

/**
 * Minimal RFC-4180 CSV parser (zero dependencies, handles quoted commas & CRLF/LF).
 */
export function parseCsvRecords(csvText) {
  const rows = [];
  const text = String(csvText || "").replace(/^\uFEFF/, "");
  let row = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field.trim());
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i += 1;
      row.push(field.trim());
      if (row.some((cell) => cell !== "")) rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  if (field !== "" || row.length > 0) {
    row.push(field.trim());
    if (row.some((cell) => cell !== "")) rows.push(row);
  }
  if (rows.length < 2) return [];
  const headers = rows[0].map((h) => h.toLowerCase().trim());
  return rows.slice(1).map((vals) => {
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h] = vals[idx] ?? "";
    });
    return obj;
  });
}

function parseTimestampSec(val) {
  if (val === undefined || val === null || val === "") return null;
  const s = String(val).trim();
  if (!s) return null;
  if (/^[+-]?\d+(?:\.\d+)?$/.test(s)) {
    const num = Number(s);
    if (!Number.isFinite(num) || num <= 1_000_000_000) return null;
    return num > 10_000_000_000 ? Math.floor(num / 1000) : Math.floor(num);
  }
  const ms = Date.parse(s);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
}

function medianOf(values) {
  const arr = values.filter((v) => typeof v === "number" && Number.isFinite(v)).sort((x, y) => x - y);
  if (arr.length === 0) return null;
  const mid = Math.floor(arr.length / 2);
  return round2(arr.length % 2 === 1 ? arr[mid] : (arr[mid - 1] + arr[mid]) / 2);
}

function winRatePct(values) {
  const arr = values.filter((v) => typeof v === "number" && Number.isFinite(v));
  if (arr.length === 0) return null;
  return round2((arr.filter((v) => v > 0).length / arr.length) * 100);
}

/**
 * v1.4.0 — Fee-adjusted follower return: what a wallet COPYING the alert actually keeps.
 *   net = (1 + gross) / (1 + entryDrag) x (1 - feePerSide)^2 - 1
 * `entryDragPct` is the optional measured price move during the entry-delay window (default 60s).
 */
export function followerNetReturnPct(grossPct, { feePerSidePct = CLUSTER_THRESHOLDS.followerFeePerSidePct, entryDragPct = null } = {}) {
  if (typeof grossPct !== "number" || !Number.isFinite(grossPct)) return null;
  const fee = Math.max(0, Number(feePerSidePct) || 0) / 100;
  const drag = typeof entryDragPct === "number" && Number.isFinite(entryDragPct) && entryDragPct > -100 ? entryDragPct / 100 : 0;
  return round2((((1 + grossPct / 100) / (1 + drag)) * (1 - fee) * (1 - fee) - 1) * 100);
}

function readPctCell(v) {
  if (v === undefined || v === null || String(v).trim() === "") return null;
  const n = Number(String(v).trim().replace(/^\+/, ""));
  return Number.isFinite(n) ? round2(n) : null;
}

/**
 * Offline Signal-Alert & Co-Buying Auditor (strictly subsumes CSV-only wallet cluster detectors).
 * Given signals.csv (token,timestamp,wallets[,return_1h_pct,return_24h_pct,entry_drag_60s_pct]) and optional
 * trades.csv (wallet,token,timestamp[,funder]), detects repeat co-buying wallet clusters via
 * Jaccard co-occurrence + shared-funder edges and reports effective independent actors per alert.
 *
 * v1.4.0 evidence bounds:
 *   - Co-buy links are NEVER created from a row with a missing / invalid timestamp.
 *   - Strict pre-signal gating: for each alert only trades STRICTLY BEFORE `alert.timestamp` count toward
 *     co-buy edges and Jaccard (no current-alert data leakage from followers piling in after the signal).
 *   - `atMostEffectiveActors` + `unresolvedWallets[]` per alert (reason-coded).
 *   - Fee-adjusted follower outcome replay comparing SYBIL_CLUSTER vs ORGANIC_UNLINKED alerts.
 */
export function auditAlertSignalsCsv({
  signalsCsv,
  tradesCsv = "",
  coBuyWindowSec = CLUSTER_THRESHOLDS.csvCoBuyWindowSec,
  minSharedTokens = 2,
  minJaccard = 0.4,
  preSignalGating = true,
  feePerSidePct = CLUSTER_THRESHOLDS.followerFeePerSidePct,
  entryDragWindowSec = CLUSTER_THRESHOLDS.followerEntryDragWindowSec
} = {}) {
  const signalRows = parseCsvRecords(signalsCsv);
  const tradeRows = tradesCsv ? parseCsvRecords(tradesCsv) : [];

  // Index trades: wallet -> token -> earliest VALID timestamp; token -> [{wallet, ts}] (valid ts only)
  const walletTokenFirstTs = new Map();
  const walletTokensAll = new Map();
  const tokenEvents = new Map();
  const walletFunder = new Map();
  const walletInvalidTs = new Map();
  const walletRowCount = new Map();
  let invalidTimestampRows = 0;

  for (const tr of tradeRows) {
    const wallet = tr.wallet || tr.address || tr.trader;
    const token = tr.token || tr.mint;
    if (!wallet || !token) continue;
    walletRowCount.set(wallet, (walletRowCount.get(wallet) || 0) + 1);
    if (walletRowCount.size > 1500) throw new Error("CSV exceeds Node safety cap (1,500 unique wallets).");
    if (tr.funder) walletFunder.set(wallet, tr.funder);
    const ts = parseTimestampSec(tr.timestamp || tr.block_time || tr.time);
    if (ts === null) {
      // v1.4.0 (was cluster-engine.js:585): an untimed row can never prove a synchronized co-buy.
      invalidTimestampRows += 1;
      walletInvalidTs.set(wallet, (walletInvalidTs.get(wallet) || 0) + 1);
      continue;
    }
    if (!walletTokensAll.has(wallet)) walletTokensAll.set(wallet, new Set());
    walletTokensAll.get(wallet).add(token);
    if (!walletTokenFirstTs.has(wallet)) walletTokenFirstTs.set(wallet, new Map());
    const m = walletTokenFirstTs.get(wallet);
    if (!m.has(token) || ts < m.get(token)) m.set(token, ts);
    if (!tokenEvents.has(token)) tokenEvents.set(token, []);
    tokenEvents.get(token).push({ wallet, ts });
  }

  // For every wallet pair + token: the earliest moment a synchronized co-buy was ESTABLISHED (max of the 2 buys)
  const pairTokenEstablished = new Map();
  for (const [token, evs] of tokenEvents.entries()) {
    evs.sort((x, y) => x.ts - y.ts || (x.wallet < y.wallet ? -1 : 1));
    for (let i = 0; i < evs.length; i++) {
      for (let j = i + 1; j < evs.length; j++) {
        if (evs[j].ts - evs[i].ts > coBuyWindowSec) break;
        if (evs[i].wallet === evs[j].wallet) continue;
        const [a, b] = evs[i].wallet < evs[j].wallet ? [evs[i].wallet, evs[j].wallet] : [evs[j].wallet, evs[i].wallet];
        const key = `${a}|${b}`;
        if (!pairTokenEstablished.has(key)) pairTokenEstablished.set(key, new Map());
        const tm = pairTokenEstablished.get(key);
        const established = evs[j].ts;
        if (!tm.has(token) || established < tm.get(token)) tm.set(token, established);
      }
    }
  }

  const allWallets = new Set([...walletRowCount.keys()]);
  for (const s of signalRows) {
    String(s.wallets || "").split(/[;| ]+/).map((w) => w.trim()).filter(Boolean).forEach((w) => allWallets.add(w));
  }
  const walletList = [...allWallets].sort();

  // Shared funders in trades.csv (a funding relation is a static fact, so it is not time-gated)
  const funderMap = new Map();
  for (const [w, f] of walletFunder.entries()) {
    if (IGNORED_FUNDER_ADDRESSES.has(f)) continue;
    if (!funderMap.has(f)) funderMap.set(f, []);
    funderMap.get(f).push(w);
  }

  const tokensBefore = (wallet, cutoff) => {
    const m = walletTokenFirstTs.get(wallet);
    const out = new Set();
    if (m) for (const [tok, ts] of m.entries()) if (ts < cutoff) out.add(tok);
    return out;
  };

  /** Strong co-buy pairs using only evidence established strictly before `cutoff` (Infinity = ungated). */
  const strongPairsBefore = (cutoff) => {
    const pairs = [];
    for (const [key, tm] of pairTokenEstablished.entries()) {
      let shared = 0;
      for (const est of tm.values()) if (est < cutoff) shared += 1;
      if (shared < minSharedTokens) continue;
      const [a, b] = key.split("|");
      const unionSize = new Set([...tokensBefore(a, cutoff), ...tokensBefore(b, cutoff)]).size;
      const jaccard = unionSize > 0 ? round2(shared / unionSize) : 0;
      if (jaccard >= minJaccard) pairs.push({ walletA: a, walletB: b, sharedTokens: shared, jaccard });
    }
    return pairs;
  };

  const buildUf = (pairs) => {
    const uf = new UnionFind(walletList);
    for (const p of pairs) uf.union(p.walletA, p.walletB);
    for (const ws of funderMap.values()) for (let i = 0; i < ws.length - 1; i++) uf.union(ws[i], ws[i + 1]);
    return uf;
  };

  const strongPairs = strongPairsBefore(Infinity);
  let alertsGated = 0;
  let alertsUngated = 0;
  let tradesExcludedAsLeakage = 0;
  const unresolvedUnion = new Map();

  const auditedAlerts = signalRows.map((row, index) => {
    const wallets = [...new Set(String(row.wallets || "").split(/[;| ]+/).map((w) => w.trim()).filter(Boolean))];
    const alertTs = parseTimestampSec(row.timestamp);
    const gated = Boolean(preSignalGating) && alertTs !== null;
    if (gated) alertsGated += 1;
    else alertsUngated += 1;
    const cutoff = gated ? alertTs : Infinity;
    const pairs = gated ? strongPairsBefore(cutoff) : strongPairs;
    const uf = buildUf(pairs);

    const actors = new Set(wallets.map((w) => uf.find(w)));
    const effectiveActors = actors.size;
    const collapsedCount = Math.max(0, wallets.length - effectiveActors);
    const sybilSuspected = wallets.length >= 2 && effectiveActors < wallets.length;

    // Leakage accounting + reason-coded unresolved wallets
    let excluded = 0;
    const unresolvedWallets = [];
    for (const w of wallets) {
      const m = walletTokenFirstTs.get(w);
      let pre = 0;
      let post = 0;
      if (m) for (const ts of m.values()) { if (ts < cutoff) pre += 1; else post += 1; }
      excluded += post;
      const funder = walletFunder.get(w) || null;
      const usableFunder = funder && !IGNORED_FUNDER_ADDRESSES.has(funder);
      if (pre > 0 || usableFunder) continue;
      let reason = "no_trade_history";
      if ((walletInvalidTs.get(w) || 0) > 0) reason = "invalid_timestamp";
      else if (funder && IGNORED_FUNDER_ADDRESSES.has(funder)) reason = "exchange_wallet_excluded";
      else if (post > 0) reason = "only_post_signal_trades";
      unresolvedWallets.push({ wallet: w, reason });
      if (!unresolvedUnion.has(w)) unresolvedUnion.set(w, reason);
    }
    tradesExcludedAsLeakage += excluded;

    const ret1h = readPctCell(row.return_1h_pct);
    const ret24h = readPctCell(row.return_24h_pct);
    const entryDragPct = readPctCell(row.entry_drag_60s_pct ?? row.entry_drag_pct);
    const netOpts = { feePerSidePct, entryDragPct };
    const alertPairs = pairs.filter((p) => wallets.includes(p.walletA) && wallets.includes(p.walletB)).length;

    return {
      index: index + 1,
      token: row.token || row.mint || "unknown",
      timestamp: row.timestamp || null,
      alertedWallets: wallets.length,
      effectiveActors,
      atMostEffectiveActors: effectiveActors,
      actorBoundStatement: actorBoundStatement(effectiveActors, unresolvedWallets.length, false),
      collapsedCount,
      sybilSuspected,
      verdict: sybilSuspected ? "SYBIL_CLUSTER" : "INDEPENDENT",
      cohort: sybilSuspected ? "SYBIL_CLUSTER" : "ORGANIC_UNLINKED",
      preSignalGated: gated,
      preSignalCoBuyPairs: alertPairs,
      tradesAtOrAfterSignalExcluded: gated ? excluded : 0,
      unresolvedWallets,
      return1hPct: ret1h,
      return24hPct: ret24h,
      followerOutcome: {
        entryDragPct,
        gross1hPct: ret1h,
        net1hPct: followerNetReturnPct(ret1h, netOpts),
        gross24hPct: ret24h,
        net24hPct: followerNetReturnPct(ret24h, netOpts)
      }
    };
  });

  const sybilAlertCount = auditedAlerts.filter((a) => a.sybilSuspected).length;
  const r1h = auditedAlerts.map((a) => a.return1hPct).filter((v) => v !== null);
  const r24h = auditedAlerts.map((a) => a.return24hPct).filter((v) => v !== null);
  const avg = (arr) => (arr.length ? round2(arr.reduce((s, v) => s + v, 0) / arr.length) : null);

  const cohortStats = (name) => {
    const rows = auditedAlerts.filter((a) => a.cohort === name);
    const g1 = rows.map((a) => a.followerOutcome.gross1hPct);
    const n1 = rows.map((a) => a.followerOutcome.net1hPct);
    const g24 = rows.map((a) => a.followerOutcome.gross24hPct);
    const n24 = rows.map((a) => a.followerOutcome.net24hPct);
    return {
      alerts: rows.length,
      withReturns1h: g1.filter((v) => v !== null).length,
      withReturns24h: g24.filter((v) => v !== null).length,
      grossMedian1hPct: medianOf(g1),
      netMedian1hPct: medianOf(n1),
      grossWinRate1hPct: winRatePct(g1),
      netWinRate1hPct: winRatePct(n1),
      grossMedian24hPct: medianOf(g24),
      netMedian24hPct: medianOf(n24),
      grossWinRate24hPct: winRatePct(g24),
      netWinRate24hPct: winRatePct(n24)
    };
  };
  const sybilStats = cohortStats("SYBIL_CLUSTER");
  const organicStats = cohortStats("ORGANIC_UNLINKED");
  const fee = Math.max(0, Number(feePerSidePct) || 0) / 100;
  const dragApplied = auditedAlerts.some((a) => a.followerOutcome.entryDragPct !== null);
  let outcomeVerdict = "INSUFFICIENT_RETURN_DATA";
  if (sybilStats.netMedian24hPct !== null && organicStats.netMedian24hPct !== null) {
    outcomeVerdict = sybilStats.netMedian24hPct < organicStats.netMedian24hPct ? "SYBIL_ALERTS_UNDERPERFORM" : "NO_SYBIL_PENALTY_DETECTED";
  }

  return {
    mode: "offline-csv-audit",
    totalAlerts: auditedAlerts.length,
    sybilAlertCount,
    sybilAlertPct: auditedAlerts.length ? round2((sybilAlertCount / auditedAlerts.length) * 100) : 0,
    strongCoBuyPairs: strongPairs.sort((a, b) => b.jaccard - a.jaccard || b.sharedTokens - a.sharedTokens),
    avgReturn1hPct: avg(r1h),
    avgReturn24hPct: avg(r24h),
    preSignalGating: {
      enabled: Boolean(preSignalGating),
      rule: "co-buy edges only count trades strictly before alert.timestamp",
      alertsGated,
      alertsUngated,
      tradesExcludedAsLeakage,
      invalidTimestampRows
    },
    atMostEffectiveActors: auditedAlerts.reduce((s, a) => s + a.atMostEffectiveActors, 0),
    unresolvedWallets: [...unresolvedUnion.entries()].map(([wallet, reason]) => ({ wallet, reason })),
    followerOutcomeReplay: {
      model: {
        feePerSidePct: round2(fee * 100),
        nominalRoundTripPct: round2(fee * 200),
        compoundedRoundTripPct: round2((1 - (1 - fee) * (1 - fee)) * 100),
        entryDragWindowSec,
        entryDragColumn: "entry_drag_60s_pct",
        entryDragApplied: dragApplied,
        formula: "net = (1 + gross) / (1 + entryDrag) x (1 - feePerSide)^2 - 1"
      },
      cohorts: { SYBIL_CLUSTER: sybilStats, ORGANIC_UNLINKED: organicStats },
      verdict: outcomeVerdict
    },
    alerts: auditedAlerts
  };
}

/**
 * Deterministic mock wallet-cluster graph for ?mock=1 & offline demos:
 * Demonstrates "5 wallets -> 1 coordinated actor (38.4% supply)" via shared funder + 4-slot Jito bundle.
 */
export function buildMockClusterReport(symbol = "SOLC") {
  const isSafe = String(symbol || "").toUpperCase() === "PYUSD" || String(symbol || "").toUpperCase() === "USDC";
  if (isSafe) {
    return buildWalletClusterGraph({
      topHolders: [
        { owner: "SafeCustody11111111111111111111111111111111", pct: 4.2, fundedBy: "FundA11111111111111111111111111111111111111", firstSeenSlot: 310000100 },
        { owner: "SafeCustody22222222222222222222222222222222", pct: 3.8, fundedBy: "FundB22222222222222222222222222222222222222", firstSeenSlot: 310005400 },
        { owner: "SafeCustody33333333333333333333333333333333", pct: 3.1, fundedBy: "FundC33333333333333333333333333333333333333", firstSeenSlot: 310012900 },
        { owner: "SafeCustody44444444444444444444444444444444", pct: 2.6, fundedBy: "FundD44444444444444444444444444444444444444", firstSeenSlot: 310040200 }
      ]
    });
  }
  return buildWalletClusterGraph({
    topHolders: [
      { owner: "CabalW1111111111111111111111111111111111111", pct: 9.4, fundedBy: "MasterFunder9999999999999999999999999999999", firstSeenSlot: 328401100, label: "Sniper #1" },
      { owner: "CabalW2222222222222222222222222222222222222", pct: 8.6, fundedBy: "MasterFunder9999999999999999999999999999999", firstSeenSlot: 328401101, label: "Sniper #2" },
      { owner: "CabalW3333333333333333333333333333333333333", pct: 7.8, fundedBy: "MasterFunder9999999999999999999999999999999", firstSeenSlot: 328401102, label: "Sniper #3" },
      { owner: "CabalW4444444444444444444444444444444444444", pct: 6.9, fundedBy: "MasterFunder9999999999999999999999999999999", firstSeenSlot: 328401104, label: "Sniper #4" },
      { owner: "CabalW5555555555555555555555555555555555555", pct: 5.7, fundedBy: "AltRelay88888888888888888888888888888888888", firstSeenSlot: 328401104, label: "Bundle #5" },
      { owner: "RetailA666666666666666666666666666666666666", pct: 2.1, fundedBy: "IndepFunderA1111111111111111111111111111111", firstSeenSlot: 328409200 },
      { owner: "RetailB777777777777777777777777777777777777", pct: 1.8, fundedBy: "IndepFunderB2222222222222222222222222222222", firstSeenSlot: 328418500 }
    ]
  });
}
