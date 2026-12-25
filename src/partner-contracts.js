// SolScope v1.4.0 — Offline Partner Contract Replay (Solscan Pro API v2.0 + Birdeye Data + RPC provider hint).
//
// Replays official-SHAPE offline fixtures (fixtures/partner-contracts/*.json) through the exact normalization
// SolScope applies to live keyed responses, so partner engineers can verify schema handling with zero keys:
//   Solscan : `routers` swap legs, ACTIVITY_TOKEN_SWAP + ACTIVITY_AGG_TOKEN_SWAP merge, `trans_id` dedup,
//             `platform` array normalization, exact `amount*_str` BigInt-string math, `funded_by` links.
//   Birdeye : `token_overview` + `token_security`, conservative LOWER-BOUND liquidity cross-check, and raw-RPC
//             binary rescue of a mint/freeze authority the indexer payload omits.
//
// Every section is tagged `sourceMode: "offline-contract-fixture"`; nothing here is a live API response.
// docs/audit-bundle.js mirrors these functions for Browser Tab 4 (parity-tested in test/v14.test.js).

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { encodeBase58 } from "./base58.js";
import { decodeBase64Strict } from "./core/bytes.js";
import { describeRpcEndpoint } from "./rpc-client.js";
import { normalizeSolscanAccountMetadata, normalizeSolscanDefiActivities } from "./solscan-client.js";
import { createHash } from "node:crypto";

const FIXTURE_DIR = resolve(fileURLToPath(new URL(".", import.meta.url)), "..", "fixtures", "partner-contracts");

export const LIQUIDITY_DIVERGENCE_THRESHOLD = 2.2;

// Exchange / infrastructure funders are never treated as a shared cabal funder.
const IGNORED_FUNDERS = new Set([
  "11111111111111111111111111111111",
  "5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9",
  "2ojv9BAiHUrvsm9gxDe7fJSzbNZSJcxZvf8dqmWGHG8S",
  "H8sMJSCQxfKiFTCfDR3DUMLPwcRbM61LGFJ8N4dK3WjS",
  "GJRs4FwHtemZ5ZE9x3FNvJ8TMwitKTh21yxdRPqn7npE",
  "5VCwKtCXgCJ6kit5FybXjvriW3xELsFDhYrPSqtJNmcD",
  "AC5RDfQFmDS1deWZos921JfqscXdByf8BKHs5ACWjtW2",
  "FWznbcNXWQuHTawe9RxvQ2LdCENssh12dsznf4RiouN5",
  "BmFdpraQhkiDQE6SnfG5omcA1VwzqfXrwtNYBwWTymy6"
]);

export function loadPartnerContractFixtures(dir = FIXTURE_DIR) {
  return {
    solscan: JSON.parse(readFileSync(resolve(dir, "solscan-v2-sample.json"), "utf8")),
    birdeye: JSON.parse(readFileSync(resolve(dir, "birdeye-v3-sample.json"), "utf8"))
  };
}

function round2(n) {
  return Math.round(Number(n || 0) * 100) / 100;
}

function finiteOrNull(v) {
  if (v === undefined || v === null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** Replay the Solscan Pro v2 contract fixture through SolScope's normalization. Pure + deterministic. */
export function replaySolscanContract(sample) {
  const eps = (sample && sample.endpoints) || {};
  const defiRows = Array.isArray(eps["/v2.0/token/defi/activities"]?.data) ? eps["/v2.0/token/defi/activities"].data : [];
  const metaRows = Array.isArray(eps["/v2.0/account/metadata/multi"]?.data) ? eps["/v2.0/account/metadata/multi"].data : [];
  const holderRows = Array.isArray(eps["/v2.0/token/holders"]?.data?.items) ? eps["/v2.0/token/holders"].data.items : [];

  const norm = normalizeSolscanDefiActivities(defiRows);
  const routers = norm.activities.map((a) => ({
    transId: a.transId,
    activityType: a.activityType,
    isAggregated: a.isAggregated,
    fromAddress: a.fromAddress,
    platforms: a.platforms,
    sources: a.sources,
    token1: a.router ? a.router.token1 : null,
    amount1Raw: a.router ? a.router.amount1Raw : null,
    amount1Ui: a.router ? a.router.amount1Ui : null,
    token2: a.router ? a.router.token2 : null,
    amount2Raw: a.router ? a.router.amount2Raw : null,
    amount2Ui: a.router ? a.router.amount2Ui : null,
    childRouterCount: a.router ? a.router.childRouterCount : 0,
    valueUsd: a.valueUsd
  }));
  let exactAmountLegs = 0;
  let beyondSafeIntegerLegs = 0;
  for (const a of norm.activities) {
    if (!a.router) continue;
    for (const raw of [a.router.amount1Exact ? a.router.amount1Raw : null, a.router.amount2Exact ? a.router.amount2Raw : null]) {
      if (raw === null) continue;
      exactAmountLegs += 1;
      if (raw.length > 16 || Number(raw) > Number.MAX_SAFE_INTEGER) beyondSafeIntegerLegs += 1;
    }
  }

  // Top traders from trans_id-deduped activity (so aggregator hops are never double counted)
  const byTrader = new Map();
  for (const a of norm.activities) {
    const k = a.fromAddress || "unknown";
    const prev = byTrader.get(k) || { address: k, swaps: 0, volumeUsd: 0 };
    prev.swaps += 1;
    prev.volumeUsd = round2(prev.volumeUsd + (a.valueUsd || 0));
    byTrader.set(k, prev);
  }
  const traders = [...byTrader.values()].sort((x, y) => y.volumeUsd - x.volumeUsd || (x.address < y.address ? -1 : 1));

  // funded_by links -> shared-funder groups (exchange funders excluded, wallets without funder stay unresolved)
  const meta = normalizeSolscanAccountMetadata(metaRows);
  const metaByAddr = new Map(meta.map((m) => [m.address, m]));
  const owners = [];
  for (const h of holderRows) {
    const o = h.owner || h.address;
    if (o && !owners.includes(o)) owners.push(o);
  }
  const links = [];
  const unresolvedWallets = [];
  const groups = new Map();
  for (const wallet of owners) {
    const m = metaByAddr.get(wallet);
    if (!m || !m.fundedBy) {
      unresolvedWallets.push({ wallet, reason: "funded_by_missing_in_solscan_metadata" });
      continue;
    }
    if (IGNORED_FUNDERS.has(m.fundedBy) || m.accountTags.includes("exchange_wallet")) {
      unresolvedWallets.push({ wallet, reason: "exchange_wallet_excluded" });
      continue;
    }
    links.push({ wallet, fundedBy: m.fundedBy, txHash: m.fundedByTx, blockTime: m.fundedByBlockTime });
    if (!groups.has(m.fundedBy)) groups.set(m.fundedBy, []);
    groups.get(m.fundedBy).push(wallet);
  }
  const sharedFunderGroups = [...groups.entries()]
    .filter(([, ws]) => ws.length >= 2)
    .map(([funder, wallets]) => ({ funder, walletCount: wallets.length, wallets }))
    .sort((x, y) => y.walletCount - x.walletCount || (x.funder < y.funder ? -1 : 1));
  // Upper bound on independent actors: one per funder group + one per wallet we could not resolve.
  const atMostEffectiveActors = groups.size + unresolvedWallets.length;

  return {
    partner: "solscan-pro-v2",
    sourceMode: "offline-contract-fixture",
    subjectMint: sample?.mint || null,
    endpointsReplayed: Object.keys(eps).sort(),
    defi: {
      rawCount: norm.rawCount,
      rawByType: norm.rawByType,
      dedupedCount: norm.dedupedCount,
      duplicateTransIds: norm.duplicateTransIds,
      duplicateRowsDropped: norm.duplicateRowsDropped,
      aggregatedSwapCount: norm.aggregatedSwapCount,
      plainSwapCount: norm.plainSwapCount,
      totalSwapUsd: norm.totalSwapUsd,
      exactAmountLegs,
      beyondSafeIntegerLegs,
      routers
    },
    topTraders: { uniqueTraders: traders.length, totalVolumeUsd: norm.totalSwapUsd, traders },
    fundedBy: {
      walletsAnalyzed: owners.length,
      walletsWithFunder: links.length,
      links,
      sharedFunderGroups,
      unresolvedWallets,
      atMostEffectiveActors
    }
  };
}

/** Decode only the two COption authorities from a raw SPL / Token-2022 mint header (first 82 bytes). */
export function decodeMintHeaderAuthorities(bytes) {
  if (!bytes || bytes.length < 82) return null;
  const u32 = (o) => (bytes[o] | (bytes[o + 1] << 8) | (bytes[o + 2] << 16) | (bytes[o + 3] << 24)) >>> 0;
  const mintTag = u32(0);
  const freezeTag = u32(46);
  if ((mintTag !== 0 && mintTag !== 1) || (freezeTag !== 0 && freezeTag !== 1) || bytes[45] !== 1) return null;
  return {
    mintAuthority: mintTag === 1 ? encodeBase58(bytes.subarray(4, 36)) : null,
    freezeAuthority: freezeTag === 1 ? encodeBase58(bytes.subarray(50, 82)) : null,
    decimals: bytes[44],
    accountBytes: bytes.length
  };
}

/** Replay the Birdeye contract fixture: overview/security normalization + cross-source checks. */
export function replayBirdeyeContract(sample) {
  const eps = (sample && sample.endpoints) || {};
  const ov = eps["/defi/token_overview"]?.data || null;
  const sec = eps["/defi/token_security"]?.data || null;
  const cross = (sample && sample.crossSources) || {};

  const overview = ov
    ? {
        symbol: ov.symbol || null,
        name: ov.name || null,
        priceUsd: finiteOrNull(ov.price),
        liquidityUsd: finiteOrNull(ov.liquidity),
        mcapUsd: finiteOrNull(ov.mc ?? ov.marketCap),
        vol24hUsd: finiteOrNull(ov.v24hUSD),
        holderCount: finiteOrNull(ov.holder)
      }
    : null;

  const authorityFieldsOmitted = [];
  if (sec) {
    for (const k of ["mintAuthority", "freezeAuthority"]) {
      if (!Object.prototype.hasOwnProperty.call(sec, k)) authorityFieldsOmitted.push(k);
    }
  }
  const security = sec
    ? {
        creatorAddress: sec.creatorAddress || null,
        top10HolderPercent: finiteOrNull(sec.top10HolderPercent),
        mintAuthority: sec.mintAuthority ?? null,
        freezeAuthority: sec.freezeAuthority ?? null,
        isToken2022: Boolean(sec.isToken2022),
        transferFeeEnable: sec.transferFeeEnable === null || sec.transferFeeEnable === undefined ? null : Boolean(sec.transferFeeEnable),
        mutableMetadata: sec.mutableMetadata ?? null,
        authorityFieldsOmitted
      }
    : null;

  // 1) Conservative lower-bound liquidity cross-check
  const points = [];
  const dexLiq = finiteOrNull(cross.dexscreener?.totalLiquidityUsd);
  if (dexLiq !== null && dexLiq > 0) points.push({ source: "dexscreener", usd: dexLiq });
  if (overview && overview.liquidityUsd !== null && overview.liquidityUsd > 0) points.push({ source: "birdeye:/defi/token_overview", usd: overview.liquidityUsd });
  const lo = points.length ? Math.min(...points.map((p) => p.usd)) : null;
  const hi = points.length ? Math.max(...points.map((p) => p.usd)) : null;
  const divergenceRatio = points.length >= 2 && lo > 0 ? round2(hi / lo) : null;
  const diverges = divergenceRatio !== null && divergenceRatio >= LIQUIDITY_DIVERGENCE_THRESHOLD;

  // 2) Raw-RPC binary rescue of authorities the indexer omitted / nulled
  let rpcAuthorityRescue = { evaluated: false, rescuedFields: [], rpcMintAuthority: null, rpcFreezeAuthority: null, rawAccountSha256: null, rawAccountBytes: null };
  const rawB64 = cross.rawRpcMint?.dataBase64;
  if (typeof rawB64 === "string" && rawB64) {
    const bytes = decodeBase64Strict(rawB64, { maxBytes: 65536 });
    const hdr = decodeMintHeaderAuthorities(bytes);
    if (hdr) {
      const rescuedFields = [];
      if (hdr.mintAuthority && !(security && security.mintAuthority)) rescuedFields.push("mintAuthority");
      if (hdr.freezeAuthority && !(security && security.freezeAuthority)) rescuedFields.push("freezeAuthority");
      rpcAuthorityRescue = {
        evaluated: true,
        rescuedFields,
        rpcMintAuthority: hdr.mintAuthority,
        rpcFreezeAuthority: hdr.freezeAuthority,
        rawAccountSha256: createHash("sha256").update(bytes).digest("hex"),
        rawAccountBytes: hdr.accountBytes
      };
    }
  }

  const findings = [];
  if (diverges) {
    findings.push({
      id: "liquidity-source-divergence",
      severity: "observation",
      title: `Liquidity sources diverge ${divergenceRatio}x`,
      detail: `${points.map((p) => `${p.source}=$${Math.round(p.usd).toLocaleString("en-US")}`).join(" vs ")}. Size execution against the lower conservative bound ($${Math.round(lo).toLocaleString("en-US")}).`
    });
  }
  for (const f of rpcAuthorityRescue.rescuedFields) {
    findings.push({
      id: f === "mintAuthority" ? "rpc-rescued-mint-authority" : "rpc-rescued-freeze-authority",
      severity: "alert",
      title: `Raw RPC binary decode caught active ${f} omitted by indexer`,
      detail: `token_security carried no usable ${f}, but the raw mint account bytes decode an ACTIVE ${f} ${f === "mintAuthority" ? rpcAuthorityRescue.rpcMintAuthority : rpcAuthorityRescue.rpcFreezeAuthority}.`
    });
  }

  return {
    partner: "birdeye-data",
    sourceMode: "offline-contract-fixture",
    subjectMint: sample?.mint || null,
    endpointsReplayed: Object.keys(eps).sort(),
    overview,
    security,
    liquidityCrossCheck: { points, conservativeLiquidityUsd: lo, divergenceRatio, threshold: LIQUIDITY_DIVERGENCE_THRESHOLD, diverges },
    rpcAuthorityRescue,
    findings
  };
}

/**
 * Combine both partner replays + a redacted RPC provider descriptor into one `partnerReplay` object
 * consumed by buildAuditBundle(). `rpcUrl` is ONLY used to derive a redacted label + provider hint.
 */
export function buildPartnerReplay({ solscan, birdeye, rpcUrl = "", rpcLatencyMs = null } = {}) {
  const rpc = describeRpcEndpoint(rpcUrl || process.env.SOLANA_RPC_URL || "");
  return {
    schema: "solscope.partner-replay.v1",
    sourceMode: "offline-contract-fixture",
    serverSideKeysOnly: true,
    solscan: solscan ? replaySolscanContract(solscan) : null,
    birdeye: birdeye ? replayBirdeyeContract(birdeye) : null,
    rpc: {
      provider: rpc.provider,
      endpoint: rpc.endpoint || "https://solana-rpc.publicnode.com",
      latencyMs: rpcLatencyMs,
      sourceMode: rpcLatencyMs === null ? "not-probed-offline" : "live-rpc"
    }
  };
}
