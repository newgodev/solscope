// Zero-dependency Live Coordinated Wallet & Shared-Funder Cluster Forensics Engine (v0.7.0).
// Answers: "N top wallets bought or hold this token. Is that N independent actors, or 1 actor with N wallets?"
//
// Works in THREE modes:
//   1. Live Zero-API-Key Mode: Pure Solana JSON-RPC first-SOL funder + synchronized slot-window co-buying forensics.
//   2. Solscan Pro API v2 Hybrid Mode: Automatically merges Solscan funded_by + /token/defi/activities swap timing.
//   3. Offline CSV Signal-Alert Audit Mode: Deterministic co-buying Jaccard graph & actor collapse over signals.csv + trades.csv.

import { fetchParsedTransactionRpc, fetchSignaturesForAddressRpc } from "./rpc-client.js";
import { classifyHolderExclusionTags } from "./signal-engine.js";

export const CLUSTER_THRESHOLDS = Object.freeze({
  slotWindow: 30,             // ~12s on Solana (Jito bundle / sniper launch window)
  timeWindowSec: 15,          // 15s synchronized swap window when slots unavailable
  csvCoBuyWindowSec: 300,     // 5m co-buying window for historical wallet-alert audits
  minClusterWallets: 2,
  alertCombinedPct: 12,       // >=12% supply held by a single collapsed actor cluster -> CABAL_ALERT
  alertCollapseRatio: 0.35,   // >=35% of top non-pool wallets collapse into shared actors -> CABAL_ALERT
  maxRpcWallets: 8,           // bounded public-RPC probes to stay fast & polite
  rpcTimeBudgetMs: 5500,
  rpcConcurrency: 3
});

// Known public infrastructure / CEX / bridge / program addresses that should NOT be treated as a single cabal funder
const IGNORED_FUNDER_ADDRESSES = new Set([
  "11111111111111111111111111111111",
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
  "5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9", // Binance 2
  "2ojv9BAiHUrvsm9gxDe7fJSzbNZSJcxZvf8dqmWGHG8S", // Binance 1
  "H8sMJSCQxfKiFTCfDR3DUMLPwcRbM61LGFJ8N4dK3WjS", // Coinbase 1
  "GJRs4FwHtemZ5ZE9x3FNvJ8TMwitKTh21yxdRPqn7npE", // Coinbase 2
  "2AQdpHJ2JpcEgPiATUXjQxA8QmafFegfQwSLWSprPicm", // Coinbase 3
  "5VCwKtCXgCJ6kit5FybXjvriW3xELsFDhYrPSqtJNmcD", // OKX
  "AC5RDfQFmDS1deWZos921JfqscXdByf8BKHs5ACWjtW2", // Bybit
  "FWznbcNXWQuHTawe9RxvQ2LdCENssh12dsznf4RiouN5", // Kraken
  "BmFdpraQhkiDQE6SnfG5omcA1VwzqfXrwtNYBwWTymy6"  // KuCoin
]);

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
    if (tags.isPool || tags.isCex) continue;
    const owner = h.owner || h.address;
    if (!owner || seenOwners.has(owner)) continue;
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
        firstSeenSlot: existingSlot ?? slot,
        firstSeenTime: existingTime ?? blockTime,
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
  for (const h of Array.isArray(topHolders) ? topHolders : []) {
    const tags = classifyHolderExclusionTags(h);
    if (excludePools && tags.isPoolOrDex) continue;
    if (excludeCex && tags.isCex) continue;
    const wallet = h.owner || h.address;
    if (!wallet) continue;
    const prev = byOwner.get(wallet);
    if (prev) {
      prev.pct = round2(Number(prev.pct || 0) + Number(h.pct || 0));
      prev.fundedBy = prev.fundedBy || h.fundedBy || null;
      prev.firstSeenSlot = prev.firstSeenSlot ?? h.firstSeenSlot ?? null;
      prev.firstSeenTime = prev.firstSeenTime ?? h.firstSeenTime ?? null;
      prev.isInsider = Boolean(prev.isInsider || h.isInsider);
      prev.label = prev.label || h.label || null;
    } else {
      byOwner.set(wallet, { ...h, pct: round2(Number(h.pct || 0)) });
    }
  }
  for (const [wallet, h] of byOwner.entries()) {

    const extra = enrichedMap.get(wallet) || {};
    const rawFunder = h.fundedBy || extra.fundedBy || null;
    const fundedBy = rawFunder && !IGNORED_FUNDER_ADDRESSES.has(rawFunder) ? rawFunder : null;
    const ignoredFunder = rawFunder && IGNORED_FUNDER_ADDRESSES.has(rawFunder) ? rawFunder : null;
    const toPosNum = (v) => (v !== null && v !== undefined && v !== "" && Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : null);
    const firstSeenSlot = toPosNum(h.firstSeenSlot) ?? toPosNum(extra.firstSeenSlot);
    const firstSeenTime = toPosNum(h.firstSeenTime) ?? toPosNum(extra.firstSeenTime) ?? swapEarliestByWallet.get(wallet) ?? null;

    nodes.push({
      wallet,
      short: shortAddr(wallet),
      pct: round2(Number(h.pct || 0)),
      fundedBy,
      ignoredFunder,
      firstSeenSlot,
      firstSeenTime,
      isInsider: Boolean(h.isInsider),
      label: h.label || null,
      source: h.fundedBy ? "solscan" : extra.source || (swapEarliestByWallet.has(wallet) ? "solscan-defi" : "none")
    });
  }

  const walletsWithFunder = nodes.filter((n) => n.fundedBy !== null).length;
  const walletsWithTiming = nodes.filter((n) => n.firstSeenSlot !== null || n.firstSeenTime !== null).length;
  const minTimeCov = Math.max(2, Math.ceil(nodes.length * 0.6));
  const hasAnyTelemetry = walletsWithFunder >= 2 || walletsWithTiming >= minTimeCov;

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
  let headline = "Wallet-cluster forensics unavailable (no funder or timing telemetry)";
  if (hasAnyTelemetry && analyzedWalletCount >= 2) {
    if (
      largestCluster &&
      (largestCluster.combinedPct >= CLUSTER_THRESHOLDS.alertCombinedPct ||
        collapseRatio >= CLUSTER_THRESHOLDS.alertCollapseRatio ||
        (largestCluster.walletCount >= 3 && largestCluster.edgeTypes.includes("shared-funder")))
    ) {
      verdict = "CABAL_ALERT";
      headline = `${analyzedWalletCount} top wallets collapse into ${effectiveActorCount} independent actors (${largestCluster.walletCount} wallets = ${largestCluster.combinedPct}% supply)`;
    } else if (largestCluster) {
      verdict = "COORDINATED_OBSERVATION";
      headline = `${largestCluster.walletCount} coordinated wallets detected (${largestCluster.combinedPct}% supply; ${analyzedWalletCount} wallets -> ${effectiveActorCount} actors)`;
    } else {
      verdict = "INDEPENDENT_PASS";
      headline = `${analyzedWalletCount} top wallets inspected: no shared-funder or <=30-slot co-buy links detected`;
    }
  }

  return {
    version: "0.7.0",
    verdict,
    headline,
    hasTelemetry: hasAnyTelemetry,
    analyzedWalletCount,
    effectiveActorCount,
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
  const num = Number(val);
  if (Number.isFinite(num) && num > 1_000_000_000) {
    return num > 10_000_000_000 ? Math.floor(num / 1000) : Math.floor(num);
  }
  const ms = Date.parse(String(val));
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
}

/**
 * Offline Signal-Alert & Co-Buying Auditor (strictly subsumes CSV-only wallet cluster detectors).
 * Given signals.csv (token,timestamp,wallets[,return_1h_pct,return_24h_pct]) and optional
 * trades.csv (wallet,token,timestamp[,funder]), detects repeat co-buying wallet clusters via
 * Jaccard co-occurrence + shared-funder edges and reports effective independent actors per alert.
 */
export function auditAlertSignalsCsv({
  signalsCsv,
  tradesCsv = "",
  coBuyWindowSec = CLUSTER_THRESHOLDS.csvCoBuyWindowSec,
  minSharedTokens = 2,
  minJaccard = 0.4
} = {}) {
  const signalRows = parseCsvRecords(signalsCsv);
  const tradeRows = tradesCsv ? parseCsvRecords(tradesCsv) : [];

  // Index wallet -> Set(token) & token -> [{wallet, ts}] + optional funder
  const walletTokens = new Map();
  const tokenEvents = new Map();
  const walletFunder = new Map();

  for (const tr of tradeRows) {
    const wallet = tr.wallet || tr.address || tr.trader;
    const token = tr.token || tr.mint;
    const ts = parseTimestampSec(tr.timestamp || tr.block_time || tr.time);
    if (!wallet || !token) continue;
    if (!walletTokens.has(wallet)) walletTokens.set(wallet, new Set());
    walletTokens.get(wallet).add(token);
    if (!tokenEvents.has(token)) tokenEvents.set(token, []);
    tokenEvents.get(token).push({ wallet, ts });
    if (tr.funder) walletFunder.set(wallet, tr.funder);
  }

  // Count co-buying pairs across trades
  const pairCoBuys = new Map();
  for (const [token, evs] of tokenEvents.entries()) {
    for (let i = 0; i < evs.length; i++) {
      for (let j = i + 1; j < evs.length; j++) {
        if (evs[i].wallet === evs[j].wallet) continue;
        if (evs[i].ts !== null && evs[j].ts !== null && Math.abs(evs[i].ts - evs[j].ts) > coBuyWindowSec) continue;
        const [a, b] = evs[i].wallet < evs[j].wallet ? [evs[i].wallet, evs[j].wallet] : [evs[j].wallet, evs[i].wallet];
        const key = `${a}|${b}`;
        if (!pairCoBuys.has(key)) pairCoBuys.set(key, new Set());
        pairCoBuys.get(key).add(token);
      }
    }
  }

  // Build global wallet-cluster Union-Find from historical trades + funders
  const allWallets = new Set(walletTokens.keys());
  for (const s of signalRows) {
    const ws = String(s.wallets || "").split(/[;| ]+/).map((w) => w.trim()).filter(Boolean);
    ws.forEach((w) => allWallets.add(w));
  }
  const uf = new UnionFind([...allWallets]);
  const strongPairs = [];

  for (const [key, sharedSet] of pairCoBuys.entries()) {
    const [a, b] = key.split("|");
    const shared = sharedSet.size;
    if (shared < minSharedTokens) continue;
    const unionSize = new Set([...(walletTokens.get(a) || []), ...(walletTokens.get(b) || [])]).size;
    const jaccard = unionSize > 0 ? round2(shared / unionSize) : 0;
    if (jaccard >= minJaccard) {
      uf.union(a, b);
      strongPairs.push({ walletA: a, walletB: b, sharedTokens: shared, jaccard });
    }
  }

  // Shared funders in trades.csv
  const funderMap = new Map();
  for (const [w, f] of walletFunder.entries()) {
    if (IGNORED_FUNDER_ADDRESSES.has(f)) continue;
    if (!funderMap.has(f)) funderMap.set(f, []);
    funderMap.get(f).push(w);
  }
  for (const ws of funderMap.values()) {
    for (let i = 0; i < ws.length - 1; i++) uf.union(ws[i], ws[i + 1]);
  }

  const auditedAlerts = signalRows.map((row, index) => {
    const wallets = [...new Set(String(row.wallets || "").split(/[;| ]+/).map((w) => w.trim()).filter(Boolean))];
    const actors = new Set(wallets.map((w) => uf.find(w)));
    const effectiveActors = actors.size;
    const collapsedCount = Math.max(0, wallets.length - effectiveActors);
    const sybilSuspected = wallets.length >= 2 && effectiveActors < wallets.length;
    const ret1h = row.return_1h_pct !== undefined && row.return_1h_pct !== "" ? Number(row.return_1h_pct) : null;
    const ret24h = row.return_24h_pct !== undefined && row.return_24h_pct !== "" ? Number(row.return_24h_pct) : null;
    return {
      index: index + 1,
      token: row.token || row.mint || "unknown",
      timestamp: row.timestamp || null,
      alertedWallets: wallets.length,
      effectiveActors,
      collapsedCount,
      sybilSuspected,
      verdict: sybilSuspected ? "SYBIL_CLUSTER" : "INDEPENDENT",
      return1hPct: Number.isFinite(ret1h) ? round2(ret1h) : null,
      return24hPct: Number.isFinite(ret24h) ? round2(ret24h) : null
    };
  });

  const sybilAlertCount = auditedAlerts.filter((a) => a.sybilSuspected).length;
  const r1h = auditedAlerts.map((a) => a.return1hPct).filter((v) => v !== null);
  const r24h = auditedAlerts.map((a) => a.return24hPct).filter((v) => v !== null);
  const avg = (arr) => (arr.length ? round2(arr.reduce((s, v) => s + v, 0) / arr.length) : null);

  return {
    mode: "offline-csv-audit",
    totalAlerts: auditedAlerts.length,
    sybilAlertCount,
    sybilAlertPct: auditedAlerts.length ? round2((sybilAlertCount / auditedAlerts.length) * 100) : 0,
    strongCoBuyPairs: strongPairs.sort((a, b) => b.jaccard - a.jaccard || b.sharedTokens - a.sharedTokens),
    avgReturn1hPct: avg(r1h),
    avgReturn24hPct: avg(r24h),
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
