// SolScope v0.6.0 — 5-State Transparent Signal Engine ("Signals, not just a score")
// Inspired by Superteam Vietnam x Solscan Build Station architecture:
//   - Every rule returns one of 5 explicit states:
//       "alert" | "observation" | "pass" | "unavailable" | "not_applicable"
//   - Missing or failed upstream data is NEVER treated as 0 or safe.
//   - Pure, zero-dependency, deterministic functions shared across CLI, API, MCP, and Web UI.

import { classifyRegulatedIssuer } from "./risk-constants.js";
import { isOnEd25519CurveSolana } from "./ed25519-curve.js";
import { isValidSolanaAddress } from "./base58.js";
import { isCancelableOrRevocableHolder, isRegistryVerifiedProtocolPda } from "./token-account-decoder.js";
import { KNOWN_LST_MINTS, REGULATED_STABLECOIN_MINTS, REGULATED_RWA_MINTS } from "./risk-constants.js";

export const SIGNAL_STATES = Object.freeze([
  "alert",
  "observation",
  "pass",
  "unavailable",
  "not_applicable"
]);

export const SIGNAL_THRESHOLDS = Object.freeze({
  maxSingleHolderPct: 20,
  minLiquidityUsd: 10_000,
  minLiqToMcapRatio: 0.1,
  liqToMcapSmallCapCeilingUsd: 1_000_000,
  maxTop5TradersVolumePct24h: 50,
  dump5mSellToBuyRatio: 2.5,
  dump5mPriceDropPct: -50,
  newTokenObservationHours: 24,
  holdersDropAlertPct: -10,
  volumeCollapseRatio: 0.25,
  supplyMoveAlertPct: 1,
  priceDrawdownAlertPct: -70,
  minClusterFunders: 2
});

const REGULATED_STABLES = REGULATED_STABLECOIN_MINTS;
const REGULATED_RWA = REGULATED_RWA_MINTS;

// Invisible / zero-width / bidi RTL override / C0-C1 control characters & deceptive verification badges
const INVISIBLE_OR_BIDI_RE = /[\u0000-\u001F\u007F-\u009F\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180E\u200B-\u200F\u202A-\u202E\u2060-\u206F\u3164\uFEFF\uFFA0]/g;
const FAKE_BADGE_RE = /[\u2713\u2714\u2705\u2611]/g;

const POOL_DEX_LABEL_RE = /\b(pool|amm|clmm|cpmm|dlmm|vault|liquidity|lp|raydium|orca|whirlpool|meteora|fluxbeam|pump[\s.]?fun|pumpfun|lifinity|phoenix|openbook|serum|dex|market|bonding)\b/i;
const CEX_LABEL_RE = /\b(binance|coinbase|kraken|okx|bybit|kucoin|gate\.?io|huobi|htx|bitget|mexc|crypto\.com|upbit|bithumb|bitfinex|robinhood|cex|exchange|hot wallet|cold wallet)\b/i;
const PUBLIC_FUNDER_RE = /\b(binance|coinbase|kraken|okx|bybit|kucoin|gate\.?io|gate hot|huobi|htx|bitget|mexc|crypto\.com|upbit|bithumb|bitfinex|robinhood|changenow|sideshift|fixedfloat|simpleswap|relay:?\s*solver|relay_link|wormhole|debridge|mayan|bridge|solver|cex|exchange|hot wallet|cold wallet|treasury|custody)\b/i;
export const KNOWN_CEX_OWNERS = new Map([
  ["9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM", "Binance Hot Wallet 2"],
  ["5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9", "Binance Hot Wallet"],
  ["2ojv9BAiHUrvsm9gxDe7fJSzbNZSJcxZvf8dqmWGHG8S", "Binance Cold Wallet"],
  ["H8sMJSCQxfKiFTCfDR3DUMLPwcRbM61LGFJ8N4dK3WjS", "Coinbase Hot Wallet"],
  ["GJRs4FwHtemZ5ZE9x3FNvJ8TMwitKTh21yxdRPqn7npE", "Coinbase Hot Wallet 2"],
  ["2AQdpHJ2JpcEgPiATUXjQxA8QmafFegfQwSLWSprPicm", "Coinbase Hot Wallet 3"],
  ["5VCwKtCXgCJ6kit5FybXjvriW3xELsFDhYrPSqtJNmcD", "OKX Hot Wallet"],
  ["AC5RDfQFmDS1deWZos921JfqscXdByf8BKHs5ACWjtW2", "Bybit Hot Wallet"],
  ["G2YxRa6wt1qePMwfJzdXZG62ej4qaTC7YURzuh2Lwd3t", "ChangeNow Hot Wallet"],
  ["FWznbcNXWQuHTawe9RxvQ2LdCENssh12dsznf4RiouN5", "Kraken Hot Wallet"],
  ["BmFdpraQhkiDQE6SnfG5omcA1VwzqfXrwtNYBwWTymy6", "KuCoin Hot Wallet"],
  ["u6PJ8DtQuPFnfmwHbGFULQ4u4EgjDiyYKjVEsynXq2w", "Gate.io Hot Wallet"]
]);
export const IGNORED_FUNDER_ADDRESSES = new Set([
  "11111111111111111111111111111111",
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
  ...KNOWN_CEX_OWNERS.keys()
,
  "G2YxRa6wt1qePMwfJzdXZG62ej4qaTC7YURzuh2Lwd3t" // ChangeNow Hot Wallet
]);
const TEAM_BLOCK_RE = /\b(team|founder|dev|creator|insider|marketing)\b/i;

function round2(n) {
  return typeof n === "number" && Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

function fmtUsdShort(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return "N/A";
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  return `$${Math.round(n)}`;
}

/**
 * Inspect token name & symbol for hidden Unicode, zero-width spaces, RTL overrides, or fake checkmarks.
 */
export function detectSuspiciousNameChars(name, symbol) {
  const findings = [];
  const check = (field, raw) => {
    if (typeof raw !== "string" || raw.length === 0) return;
    const invisMatches = raw.match(INVISIBLE_OR_BIDI_RE) || [];
    if (invisMatches.length > 0) {
      const codes = [...new Set(invisMatches.map((ch) => `U+${ch.codePointAt(0).toString(16).toUpperCase().padStart(4, "0")}`))];
      findings.push({ field, kind: "invisible-or-bidi", count: invisMatches.length, codePoints: codes });
    }
    const badgeMatches = raw.match(FAKE_BADGE_RE) || [];
    if (badgeMatches.length > 0) {
      const codes = [...new Set(badgeMatches.map((ch) => `U+${ch.codePointAt(0).toString(16).toUpperCase().padStart(4, "0")}`))];
      findings.push({ field, kind: "fake-badge", count: badgeMatches.length, codePoints: codes });
    }
  };
  check("name", name);
  check("symbol", symbol);
  return {
    suspicious: findings.length > 0,
    findings
  };
}

/**
 * Classify whether a holder row is a recognized DEX/Pool account or CEX custody account.
 * Unlabelled accounts always return false for both (fail-closed, never excluded).
 */
/**
 * v1.4.4 — Identify public CEX, instant-swap, bridge, or solver hot wallets acting as genesis funders.
 * Two retail wallets both withdrawing SOL from Gate.io, ChangeNow, SideShift, or Relay Solver are NOT a Sybil cabal.
 */
export function isPublicInfrastructureFunder(funderAddress, funderMeta = null) {
  if (!funderAddress) return { excluded: false, label: null, reason: null };
  const knownName = KNOWN_CEX_OWNERS.get(funderAddress) || null;
  const label = String(funderMeta?.accountLabel || funderMeta?.label || knownName || "").trim();
  const tags = Array.isArray(funderMeta?.accountTags || funderMeta?.tags)
    ? (funderMeta?.accountTags || funderMeta?.tags).map((t) => String(t).toLowerCase())
    : [];
  const isTeam = TEAM_BLOCK_RE.test(label) || tags.some((t) => TEAM_BLOCK_RE.test(t));
  if (isTeam) return { excluded: false, label: label || null, reason: null };
  const tagHit = tags.some((t) =>
    t.includes("exchange") || t.includes("cex") || t.includes("dex_wallet") || t.includes("relay") || t.includes("sideshift") || t.includes("changenow") || t.includes("bridge") || t.includes("gate") || t.includes("binance") || t.includes("coinbase") || t.includes("okx") || t.includes("kraken") || t.includes("bybit")
  );
  if (knownName || tagHit || PUBLIC_FUNDER_RE.test(label)) {
    return { excluded: true, label: label || knownName || "Public CEX/Bridge Funder", reason: "public_infrastructure_funder" };
  }
  return { excluded: false, label: label || null, reason: null };
}

export function classifyHolderExclusionTags(holder) {
  const knownCexName = KNOWN_CEX_OWNERS.get(holder?.owner) || KNOWN_CEX_OWNERS.get(holder?.address) || "";
  const label = String(holder?.accountLabel || holder?.knownLabel || knownCexName || "");
  const tags = Array.isArray(holder?.accountTags) ? holder.accountTags.map((t) => String(t).toLowerCase()) : [];
  const ownerType = String(holder?.ownerType || "");
  const isTeamTagged = TEAM_BLOCK_RE.test(label) || tags.some((t) => TEAM_BLOCK_RE.test(t));

  const ownerAddr = holder?.owner || holder?.wallet || null;
  const targetAddr = ownerAddr || holder?.address || null;
  const hasValidOwnerAddr = typeof ownerAddr === "string" && isValidSolanaAddress(ownerAddr);
  const hasValidTargetAddr = typeof targetAddr === "string" && isValidSolanaAddress(targetAddr);
  const addrOnCurve = hasValidTargetAddr && isOnEd25519CurveSolana(targetAddr);
  const verifiedPdaOk =
    ownerType === "verified-protocol-pda" &&
    holder?.ownerOnCurve !== true &&
    hasValidTargetAddr &&
    !addrOnCurve &&
    isRegistryVerifiedProtocolPda(holder);
  const isBlockedPdaOrCancelable =
    ownerType === "unverified-pda" ||
    ownerType === "multisig-pda" ||
    isCancelableOrRevocableHolder(holder) ||
    (ownerType === "verified-protocol-pda" && !verifiedPdaOk) ||
    (holder?.ownerOnCurve === false && !verifiedPdaOk);
  const isOnCurveEoa = ownerType === "eoa-wallet" || holder?.ownerOnCurve === true || (hasValidOwnerAddr && isOnEd25519CurveSolana(ownerAddr));

  const isCex =
    !isTeamTagged &&
    (Boolean(knownCexName) ||
      (!isBlockedPdaOrCancelable && (tags.some((t) => t.includes("cex") || t.includes("exchange")) || CEX_LABEL_RE.test(label))));

  const isPoolOrDex =
    !isTeamTagged &&
    !isCex &&
    !isBlockedPdaOrCancelable &&
    (verifiedPdaOk ||
      (!isOnCurveEoa && (tags.some((t) => t.includes("pool") || t.includes("dex") || t.includes("amm") || t.includes("liquidity")) ||
      POOL_DEX_LABEL_RE.test(label))));

  return { isPoolOrDex, isCex };
}

/**
 * Pure zero-request holder concentration recalculation when toggling Exclude Pools/DEX or Exclude CEX.
 */
export function recomputeHoldersWithFilters(topHolders, { excludePools = true, excludeCex = false } = {}) {
  const list = Array.isArray(topHolders) ? topHolders : [];
  let includedTop10Pct = 0;
  let excludedPoolPct = 0;
  let excludedCexPct = 0;
  let excludedPoolCount = 0;
  let excludedCexCount = 0;
  let largestIncludedHolder = null;

  const rows = list.map((h) => {
    const recomputed = classifyHolderExclusionTags(h);
    const hOwnerType = String(h?.ownerType || "");
    const hOwnerAddr = h?.owner || h?.wallet || null;
    const hTargetAddr = hOwnerAddr || h?.address || null;
    const hHasValidOwner = typeof hOwnerAddr === "string" && isValidSolanaAddress(hOwnerAddr);
    const hHasValidTarget = typeof hTargetAddr === "string" && isValidSolanaAddress(hTargetAddr);
    const hAddrOnCurve = hHasValidTarget && isOnEd25519CurveSolana(hTargetAddr);
    const hLabel = String(h?.accountLabel || h?.knownLabel || "");
    const hTags = Array.isArray(h?.accountTags) ? h.accountTags.map((t) => String(t).toLowerCase()) : [];
    const hIsTeamTagged = TEAM_BLOCK_RE.test(hLabel) || hTags.some((t) => TEAM_BLOCK_RE.test(t));
    const hVerifiedPdaOk =
      hOwnerType === "verified-protocol-pda" &&
      h?.ownerOnCurve !== true &&
      hHasValidTarget &&
      !hAddrOnCurve &&
      isRegistryVerifiedProtocolPda(h);
    const isBlockedPda =
      hOwnerType === "unverified-pda" ||
      hOwnerType === "multisig-pda" ||
      isCancelableOrRevocableHolder(h) ||
      (hOwnerType === "verified-protocol-pda" && !hVerifiedPdaOk) ||
      (h?.ownerOnCurve === false && !hVerifiedPdaOk);
    const hKnownCex = Boolean(KNOWN_CEX_OWNERS.get(h?.owner) || KNOWN_CEX_OWNERS.get(h?.address));
    const hExplicitEoa = hOwnerType === "eoa-wallet" || h?.ownerOnCurve === true;
    const hOnCurveEoa = hExplicitEoa || (hHasValidOwner && isOnEd25519CurveSolana(hOwnerAddr));
    const isCex = hIsTeamTagged ? false : (hKnownCex ? true : (isBlockedPda ? false : (typeof h.isCex === "boolean" ? (h.isCex && (!hOnCurveEoa || recomputed.isCex)) : recomputed.isCex)));
    const isPoolOrDex = (hIsTeamTagged || isBlockedPda || hOnCurveEoa) ? false : (typeof h.isPoolOrDex === "boolean" ? h.isPoolOrDex : recomputed.isPoolOrDex);
    const pct = typeof h.pct === "number" && Number.isFinite(h.pct) ? h.pct : 0;
    const excludedByPool = excludePools && isPoolOrDex;
    const excludedByCex = excludeCex && isCex;
    const excluded = excludedByPool || excludedByCex;

    if (excludedByPool) {
      excludedPoolPct += pct;
      excludedPoolCount += 1;
    } else if (excludedByCex) {
      excludedCexPct += pct;
      excludedCexCount += 1;
    } else {
      includedTop10Pct += pct;
      if (!largestIncludedHolder || pct > largestIncludedHolder.pct) {
        largestIncludedHolder = {
          rank: h.rank,
          address: h.address,
          owner: h.owner || null,
          pct: round2(pct),
          label: h.accountLabel || h.knownLabel || null,
          ownerType: h.ownerType || "unknown"
        };
      }
    }

    return {
      ...h,
      isPoolOrDex,
      isCex,
      excluded,
      excludedReason: excludedByPool ? "pool/dex" : excludedByCex ? "cex" : null
    };
  });

  return {
    excludePools,
    excludeCex,
    includedTop10Pct: round2(Math.min(100, includedTop10Pct)),
    excludedPoolPct: round2(excludedPoolPct),
    excludedCexPct: round2(excludedCexPct),
    excludedPoolCount,
    excludedCexCount,
    largestIncludedHolder,
    rows
  };
}

/**
 * Deduplicate Solscan Token DeFi Activities (aggregator swaps split into multiple rows with same trans_id)
 * keeping the single largest USD row per trans_id, then rank top traders over the window.
 */
export function aggregateTopTraders1h(activities, maxTraders = 10) {
  if (!Array.isArray(activities) || activities.length === 0) {
    return {
      totalSwaps: 0,
      uniqueTraders: 0,
      totalVolumeUsd: 0,
      coverageMinutes: null,
      truncatedAtLimit: false,
      traders: []
    };
  }

  // Deduplicate by trans_id -> keep largest USD value per transaction (aggregator split protection)
  const byTx = new Map();
  let minTs = Infinity;
  let maxTs = -Infinity;

  for (const act of activities) {
    if (!act || typeof act !== "object") continue;
    const txId = String(act.trans_id || act.tx_hash || "");
    const rArr = Array.isArray(act.routers) ? act.routers.filter((r) => r && typeof r === "object") : (act.routers && typeof act.routers === "object" ? [act.routers] : []);
    let routerVal = 0;
    for (const r of rArr) {
      const rv = Number(r.value ?? r.amount_usd ?? 0);
      if (Number.isFinite(rv) && rv > 0) routerVal += rv;
    }
    if (routerVal === 0) {
      for (const r of rArr) {
        const parseDec = (d) => (d !== null && d !== undefined && typeof d !== "boolean" && String(d).trim() !== "" ? Number(d) : NaN);
        for (const [tok, rawA, dec] of [[r.token1, r.amount1_str ?? r.amount1, parseDec(r.token1_decimals)], [r.token2, r.amount2_str ?? r.amount2, parseDec(r.token2_decimals)]]) {
          if (REGULATED_STABLES.has(String(tok || "")) && rawA != null && Number.isInteger(dec) && dec >= 0 && dec <= 12) {
            const v = Number(rawA) / (10 ** dec);
            if (Number.isFinite(v) && v > 0) { routerVal = v; break; }
          }
        }
        if (routerVal > 0) break;
      }
    }
    const rawVal = Number(act.value ?? act.amount_usd ?? (routerVal > 0 ? routerVal : 0));
    const usd = Number.isFinite(rawVal) && rawVal > 0 ? rawVal : 0;
    const bt = Number(act.block_time || 0);
    if (Number.isFinite(bt) && bt > 0) {
      if (bt < minTs) minTs = bt;
      if (bt > maxTs) maxTs = bt;
    }
    if (!txId) continue;
    const existing = byTx.get(txId);
    if (!existing || usd > existing.usd) {
      let side = String(act.side || act.trade_type || "").toLowerCase();
      const firstR = rArr[0] || null;
      const lastR = rArr[rArr.length - 1] || null;
      if (!side && firstR && lastR && (firstR.token1 || lastR.token2)) {
        const bases = new Set(["So11111111111111111111111111111111111111112", "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB"]);
        if (bases.has(String(firstR.token1 || "")) && !bases.has(String(lastR.token2 || ""))) side = "buy";
        else if (bases.has(String(lastR.token2 || "")) && !bases.has(String(firstR.token1 || ""))) side = "sell";
      }
      byTx.set(txId, {
        transId: txId,
        trader: String(act.from_address || act.signer || (Array.isArray(act.signers) ? act.signers[0] : null) || "unknown"),
        usd,
        side: side === "buy" || side === "sell" ? side : "swap",
        blockTime: bt || null
      });
    }
  }

  const traderMap = new Map();
  let totalVolumeUsd = 0;
  for (const row of byTx.values()) {
    totalVolumeUsd += row.usd;
    const prev = traderMap.get(row.trader) || {
      address: row.trader,
      swaps: 0,
      buyUsd: 0,
      sellUsd: 0,
      volumeUsd: 0
    };
    prev.swaps += 1;
    prev.volumeUsd += row.usd;
    if (row.side === "buy") prev.buyUsd += row.usd;
    else if (row.side === "sell") prev.sellUsd += row.usd;
    traderMap.set(row.trader, prev);
  }

  const traders = [...traderMap.values()]
    .sort((a, b) => b.volumeUsd - a.volumeUsd)
    .slice(0, maxTraders)
    .map((t) => ({
      address: t.address,
      swaps: t.swaps,
      buyUsd: round2(t.buyUsd),
      sellUsd: round2(t.sellUsd),
      volumeUsd: round2(t.volumeUsd),
      sharePct: totalVolumeUsd > 0 ? round2((t.volumeUsd / totalVolumeUsd) * 100) : 0
    }));

  const coverageMinutes =
    Number.isFinite(minTs) && Number.isFinite(maxTs) && maxTs >= minTs
      ? Math.max(1, Math.round((maxTs - minTs) / 60))
      : null;

  return {
    totalSwaps: byTx.size,
    uniqueTraders: traderMap.size,
    totalVolumeUsd: round2(totalVolumeUsd),
    coverageMinutes,
    truncatedAtLimit: activities.length >= 200,
    traders
  };
}

/**
 * Detect launchpad platform from Solscan platform field, mint suffix, or DexScreener DEX ID.
 */
export function detectLaunchpadPlatform({ mint, pools, solscanPlatform }) {
  const raw = String(solscanPlatform || "").trim().toLowerCase();
  if (raw) {
    if (raw.includes("pump")) return { id: "pumpfun", label: "Pump.fun", source: "solscan" };
    if (raw.includes("raydium") && raw.includes("launch")) return { id: "raydium_launchlab", label: "Raydium LaunchLab", source: "solscan" };
    if (raw.includes("meteora")) return { id: "meteora", label: "Meteora", source: "solscan" };
    if (raw.includes("moonshot")) return { id: "moonshot", label: "Moonshot", source: "solscan" };
    if (raw.includes("bonk")) return { id: "letsbonk", label: "LetsBonk", source: "solscan" };
    return { id: raw, label: solscanPlatform, source: "solscan" };
  }
  const m = String(mint || "");
  if (m.endsWith("pump")) return { id: "pumpfun", label: "Pump.fun", source: "mint-suffix" };
  if (m.endsWith("bonk")) return { id: "letsbonk", label: "LetsBonk", source: "mint-suffix" };
  const topPools = Array.isArray(pools?.topPools) ? pools.topPools : [];
  for (const p of topPools) {
    const d = String(p?.dexId || "").toLowerCase();
    if (d === "pumpswap" || d === "pumpfun") return { id: "pumpfun", label: "Pump.fun", source: "dexscreener" };
    if (d === "launchlab") return { id: "raydium_launchlab", label: "Raydium LaunchLab", source: "dexscreener" };
    if (d === "moonshot") return { id: "moonshot", label: "Moonshot", source: "dexscreener" };
  }
  return null;
}

/**
 * Detect insider funding clusters across top non-pool holders using Solscan funded_by or RugCheck insider flags.
 */
export function detectFundingClusters(topHolders) {
  const list = Array.isArray(topHolders) ? topHolders : [];
  const funderMap = new Map();
  const insiderHolders = [];

  for (const h of list) {
    const { isPoolOrDex, isCex } = classifyHolderExclusionTags(h);
    if (isPoolOrDex || isCex) continue;
    if (h.insider) insiderHolders.push(h.address);
    const funder = h.fundedBy ? String(h.fundedBy).trim() : "";
    const pubFunder = funder ? isPublicInfrastructureFunder(funder, h.fundedByMeta) : { excluded: false };
    if (funder && !pubFunder.excluded && !IGNORED_FUNDER_ADDRESSES.has(funder)) {
      const arr = funderMap.get(funder) || [];
      arr.push({ address: h.address, owner: h.owner || null, pct: Number(h.pct || 0) });
      funderMap.set(funder, arr);
    }
  }

  const clusters = [];
  for (const [funder, members] of funderMap.entries()) {
    if (members.length >= SIGNAL_THRESHOLDS.minClusterFunders) {
      clusters.push({
        funder,
        holderCount: members.length,
        combinedPct: round2(members.reduce((s, m) => s + m.pct, 0)),
        members: members.map((m) => m.address)
      });
    }
  }
  clusters.sort((a, b) => b.combinedPct - a.combinedPct);

  let nonExcludedCount = 0;
  let nonExcludedFundedCount = 0;
  for (const h of list) {
    const { isPoolOrDex, isCex } = classifyHolderExclusionTags(h);
    if (isPoolOrDex || isCex) continue;
    nonExcludedCount += 1;
    if (typeof h.fundedBy === "string" && h.fundedBy.trim()) nonExcludedFundedCount += 1;
  }
  return {
    hasFunderData: nonExcludedFundedCount > 0,
    hasCompleteFunderData: nonExcludedCount >= 2 && nonExcludedFundedCount === nonExcludedCount,
    nonExcludedCount,
    nonExcludedFundedCount,
    clusters,
    insiderCount: insiderHolders.length,
    insiderHolders
  };
}

/**
 * Resolve earliest listing timestamp (in ms) from Solscan first_listing_time or DexScreener pairCreatedAt.
 */
export function resolveFirstListingMs({ pools, solscanStat, nowMs = Date.now() }) {
  const ssSec = Number(solscanStat?.firstListingTime);
  if (Number.isFinite(ssSec) && ssSec > 1_500_000_000) {
    return ssSec > 1e12 ? ssSec : ssSec * 1000;
  }
  const allPools = Array.isArray(pools?.topPools) ? pools.topPools : [];
  const topLiq = Number(pools?.topPoolLiquidityUsd || 0);
  // W5-04 #15: Filter out old dust pools (<$1000 or <5% of top pool) when meaningful pools exist
  const minMeaningfulLiq = Math.max(1000, topLiq * 0.05);
  const meaningful = allPools.filter((p) => Number(p?.liquidityUsd || 0) >= minMeaningfulLiq && Number.isFinite(Number(p?.pairCreatedAt)) && Number(p?.pairCreatedAt) > 1_500_000_000);
  const poolSet = meaningful.length > 0 ? meaningful : allPools;
  let earliest = Infinity;
  for (const p of poolSet) {
    const t = Number(p?.pairCreatedAt);
    if (Number.isFinite(t) && t > 1_500_000_000) {
      const ms = t > 1e12 ? t : t * 1000;
      if (ms < earliest) earliest = ms;
    }
  }
  if (Number.isFinite(earliest)) return earliest;
  const ageDays = pools?.deepPoolAgeDays ?? pools?.majorTopPoolAgeDays;
  if (topLiq >= 10_000 && typeof ageDays === "number" && Number.isFinite(ageDays) && ageDays >= 0) {
    return Math.round(nowMs - ageDays * 86_400_000);
  }
  return null;
}

/**
 * Build the complete 16-rule 5-state Signal Matrix for a SolScope token inspection report.
 */
export function evaluateTokenSignals({
  identity,
  mintInfo,
  holders,
  pools,
  solscan = null,
  birdeye = null,
  walletClusters = null,
  nowMs = Date.now(),
  excludePools = true,
  excludeCex = false
}) {
  const items = [];
  const push = (id, category, state, title, detail, meta = {}) => {
    items.push({
      id,
      category,
      state,
      title,
      detail,
      value: meta.value ?? null,
      unit: meta.unit ?? null,
      window: meta.window ?? null,
      threshold: meta.threshold ?? null,
      source: meta.source ?? "on-chain"
    });
  };

  const regProfile = mintInfo ? classifyRegulatedIssuer(mintInfo) : { isRegulatedIssuer: false };
  const isStable = Boolean(regProfile.isRegulatedIssuer);
  const isLst = KNOWN_LST_MINTS.has(mintInfo?.mint);
  const stat = solscan?.statistic || null;
  const hist = solscan?.history || null;

  // 1. Mint Authority
  if (mintInfo == null || mintInfo.mintAuthority === undefined) {
    push("mint-authority", "permissions", "unavailable", "Mint authority unknown", "On-chain mint account could not be decoded.", {
      source: "solana-rpc"
    });
  } else if (mintInfo.mintAuthority) {
    push(
      "mint-authority",
      "permissions",
      isStable || isLst ? "observation" : "alert",
      isStable ? "Mint authority enabled (regulated issuer)" : isLst ? "Stake-pool withdraw authority (LST)" : "Mint authority enabled",
      isLst ? `Stake-pool withdraw authority ${String(mintInfo.mintAuthority).slice(0, 8)}... mints LST against staked SOL.` : `Authority ${String(mintInfo.mintAuthority).slice(0, 8)}... can mint additional supply.`,
      { value: mintInfo.mintAuthority, threshold: "revoked (null)", source: "solana-rpc" }
    );
  } else {
    push("mint-authority", "permissions", "pass", "Mint authority revoked", "On-chain mint_authority is null (fixed supply).", {
      value: "revoked",
      threshold: "revoked (null)",
      source: "solana-rpc"
    });
  }

  // 2. Freeze Authority
  if (mintInfo == null || mintInfo.freezeAuthority === undefined) {
    push("freeze-authority", "permissions", "unavailable", "Freeze authority unknown", "On-chain freeze authority could not be verified.", {
      source: "solana-rpc"
    });
  } else if (mintInfo.freezeAuthority) {
    push(
      "freeze-authority",
      "permissions",
      isStable ? "observation" : "alert",
      isStable ? "Freeze authority enabled (regulated issuer)" : "Freeze authority enabled",
      `Authority ${String(mintInfo.freezeAuthority).slice(0, 8)}... can freeze holder accounts.`,
      { value: mintInfo.freezeAuthority, threshold: "revoked (null)", source: "solana-rpc" }
    );
  } else {
    push("freeze-authority", "permissions", "pass", "Freeze authority revoked", "On-chain freeze_authority is null.", {
      value: "revoked",
      threshold: "revoked (null)",
      source: "solana-rpc"
    });
  }

  // 3. Name / Symbol Unicode Spoofing
  const nameVal = identity?.name;
  const symVal = identity?.symbol;
  if (!nameVal && !symVal) {
    push("name-spoofing", "metadata", "unavailable", "Token name/symbol missing", "Neither on-chain metadata nor indexed symbol was returned.", {
      source: "metadata"
    });
  } else {
    const spoof = detectSuspiciousNameChars(nameVal || "", symVal || "");
    if (spoof.suspicious) {
      const desc = spoof.findings
        .map((f) => `${f.field}: ${f.kind} (${f.codePoints.join(", ")})`)
        .join("; ");
      push(
        "name-spoofing",
        "metadata",
        "alert",
        "Hidden or deceptive characters in name/symbol",
        `Suspicious Unicode detected (${desc}). Often used to impersonate verified assets.`,
        { value: spoof.findings.length, unit: "findings", threshold: "0 hidden/RTL/fake-badge chars", source: "metadata" }
      );
    } else {
      push("name-spoofing", "metadata", "pass", "No hidden characters in name", "Name and symbol contain only visible, non-deceptive characters.", {
        value: 0,
        unit: "findings",
        threshold: "0 hidden/RTL/fake-badge chars",
        source: "metadata"
      });
    }
  }

  // 4. Largest Non-Excluded Holder (20% threshold after Pool/DEX & optional CEX exclusion)
  if (mintInfo?.isNativeWrappedSol) {
    push("top-holder", "ownership", "not_applicable", "Top holder check not applicable", "Wrapped SOL stores supply=0 dynamically by protocol design.", {
      source: "solana-rpc"
    });
  } else if (Array.isArray(holders?.topHolders) && holders.topHolders.length > 0) {
    const filtered = recomputeHoldersWithFilters(holders.topHolders, { excludePools, excludeCex });
    const largest = filtered.largestIncludedHolder;
    if (!largest) {
      push("top-holder", "ownership", "pass", "All top holders are excluded pools/exchanges", "No unlabelled or EOA holder remains in the top list after filters.", {
        value: 0,
        unit: "%",
        threshold: `<=${SIGNAL_THRESHOLDS.maxSingleHolderPct}%`,
        source: holders.source || "holders"
      });
    } else if (largest.pct > SIGNAL_THRESHOLDS.maxSingleHolderPct) {
      push(
        "top-holder",
        "ownership",
        "alert",
        `Largest non-pool holder controls ${largest.pct}%`,
        `Holder ${(largest.address || largest.owner) ? `${String(largest.address || largest.owner).slice(0, 6)}...${String(largest.address || largest.owner).slice(-4)}` : "unknown"} owns ${largest.pct}% of supply after excluding ${filtered.excludedPoolCount} pool/DEX account(s) (${filtered.excludedPoolPct}%). Unlabelled wallets stay included.`,
        {
          value: largest.pct,
          unit: "%",
          threshold: `<=${SIGNAL_THRESHOLDS.maxSingleHolderPct}%`,
          source: holders.source || "holders"
        }
      );
    } else {
      push(
        "top-holder",
        "ownership",
        "pass",
        `Top holder below threshold (${largest.pct}%)`,
        `Largest non-excluded holder owns ${largest.pct}% of supply (excluded ${filtered.excludedPoolCount} pool/DEX totaling ${filtered.excludedPoolPct}%).`,
        {
          value: largest.pct,
          unit: "%",
          threshold: `<=${SIGNAL_THRESHOLDS.maxSingleHolderPct}%`,
          source: holders.source || "holders"
        }
      );
    }
  } else {
    push("top-holder", "ownership", "unavailable", "Per-holder distribution unavailable", holders?.rpcNote || "Top holder list not returned by RPC or indexers.", {
      threshold: `<=${SIGNAL_THRESHOLDS.maxSingleHolderPct}%`,
      source: holders?.source || "unavailable"
    });
  }

  // 5. Liquidity Absolute & MCap Ratio (< $10K, or < 10% of MCap under $1M)
  const totalLiq = typeof stat?.liquidityUsd === "number" && Number.isFinite(stat.liquidityUsd) ? Math.max(stat.liquidityUsd, typeof pools?.totalLiquidityUsd === "number" && Number.isFinite(pools.totalLiquidityUsd) ? pools.totalLiquidityUsd : 0) : pools?.totalLiquidityUsd;
  const mcapUsd = identity?.mcapUsd ?? stat?.marketCapUsd ?? null;
  if (typeof totalLiq !== "number" || !Number.isFinite(totalLiq)) {
    push("liquidity", "liquidity", "unavailable", "Liquidity unavailable", "DEX pool liquidity could not be fetched.", {
      threshold: `>=$${SIGNAL_THRESHOLDS.minLiquidityUsd.toLocaleString()} and >=10% of MCap (<$1M)`,
      source: "dexscreener"
    });
  } else {
    const liqRatio = typeof mcapUsd === "number" && mcapUsd > 0 ? totalLiq / mcapUsd : null;
    const thinAbs = totalLiq < SIGNAL_THRESHOLDS.minLiquidityUsd;
    const thinRatio =
      typeof mcapUsd === "number" &&
      mcapUsd > 0 &&
      mcapUsd < SIGNAL_THRESHOLDS.liqToMcapSmallCapCeilingUsd &&
      liqRatio !== null &&
      liqRatio < SIGNAL_THRESHOLDS.minLiqToMcapRatio;
    if (thinAbs || thinRatio) {
      const reason = thinAbs
        ? `Liquidity ${fmtUsdShort(totalLiq)} is below the ${fmtUsdShort(SIGNAL_THRESHOLDS.minLiquidityUsd)} floor`
        : `Liquidity ${fmtUsdShort(totalLiq)} is only ${(liqRatio * 100).toFixed(1)}% of ${fmtUsdShort(mcapUsd)} market cap (<10% rule for sub-$1M tokens)`;
      push("liquidity", "liquidity", "alert", "Thin liquidity", `${reason}.`, {
        value: Math.round(totalLiq),
        unit: "USD",
        threshold: `>=$10K & >=10% MCap (<$1M)`,
        source: stat ? "solscan+dexscreener" : "dexscreener"
      });
    } else {
      const ratioTxt = liqRatio !== null ? ` (${(liqRatio * 100).toFixed(1)}% of ${fmtUsdShort(mcapUsd)} MCap)` : "";
      push("liquidity", "liquidity", "pass", "Liquidity above threshold", `Total DEX liquidity ${fmtUsdShort(totalLiq)}${ratioTxt} meets safety floor.`, {
        value: Math.round(totalLiq),
        unit: "USD",
        threshold: `>=$10K & >=10% MCap (<$1M)`,
        source: stat ? "solscan+dexscreener" : "dexscreener"
      });
    }
  }

  // 6. Top 5 Traders Share of 24h Volume (> 50%) — Solscan Pro L2 or Birdeye topTraders24h washMetrics
  const ssTop5Pct = typeof stat?.traderTop5VolumePct24h === "number" ? round2(stat.traderTop5VolumePct24h) : null;
  const beTop5Pct = typeof birdeye?.washMetrics?.top5VolumeSharePct === "number" ? round2(birdeye.washMetrics.top5VolumeSharePct) : null;
  const beWashBots = typeof birdeye?.washMetrics?.washBotCount === "number" ? birdeye.washMetrics.washBotCount : 0;
  const top5Pct = ssTop5Pct !== null && beTop5Pct !== null ? Math.max(ssTop5Pct, beTop5Pct) : (ssTop5Pct ?? beTop5Pct);
  const top5Source = ssTop5Pct !== null && beTop5Pct !== null ? "solscan+birdeye" : (beTop5Pct !== null ? "birdeye" : "solscan");
  if (top5Pct === null && beWashBots <= 0) {
    push(
      "top-traders",
      "trading",
      "unavailable",
      "Top-5 trader share unavailable",
      "Requires Solscan Pro API or Birdeye API (top-5 trader volume share); never assumed safe when missing.",
      { window: "24h", threshold: `<=${SIGNAL_THRESHOLDS.maxTop5TradersVolumePct24h}%`, source: "solscan-optional" }
    );
  } else if ((top5Pct !== null && top5Pct > SIGNAL_THRESHOLDS.maxTop5TradersVolumePct24h) || beWashBots > 0) {
    const botTag = beWashBots > 0 ? ` (${beWashBots} Birdeye wash-churn bot(s))` : "";
    push(
      "top-traders",
      "trading",
      "alert",
      `24h volume concentrated in few wallets (${top5Pct ?? "?"}%${botTag})`,
      `Top 5 traders generated ${top5Pct ?? "?"}% of 24h trading volume (threshold ${SIGNAL_THRESHOLDS.maxTop5TradersVolumePct24h}%)${botTag}. Strong wash-trading or insider-bot signal.`,
      { value: top5Pct ?? beWashBots, unit: top5Pct !== null ? "%" : "bots", window: "24h", threshold: `<=${SIGNAL_THRESHOLDS.maxTop5TradersVolumePct24h}%`, source: top5Source }
    );
  } else {
    push(
      "top-traders",
      "trading",
      "pass",
      `24h volume spread across traders (${top5Pct}%)`,
      `Top 5 traders accounted for ${top5Pct}% of 24h volume (below ${SIGNAL_THRESHOLDS.maxTop5TradersVolumePct24h}% alert threshold).`,
      { value: top5Pct, unit: "%", window: "24h", threshold: `<=${SIGNAL_THRESHOLDS.maxTop5TradersVolumePct24h}%`, source: top5Source }
    );
  }

  // 7. 5-Minute Active Dump Check (5m sells > 2.5x buys AND 5m price change < -50%)
  const allPools = Array.isArray(pools?.topPools) ? pools.topPools : [];
  const topPool = allPools[0] || null;
  const isFinNum = (v) => typeof v === "number" && Number.isFinite(v);
  const poolsWithFlow5m = allPools.filter((p) => isFinNum(p?.buys5m) || isFinNum(p?.sells5m));
  const poolWithPrice5m = allPools.find((p) => isFinNum(p?.priceChange5m)) || null;
  const useSolscanFlow5m = isFinNum(stat?.buyVolume5m) && isFinNum(stat?.sellVolume5m);
  const buy5m = useSolscanFlow5m ? stat.buyVolume5m : isFinNum(topPool?.buys5m) ? topPool.buys5m : poolsWithFlow5m.length ? poolsWithFlow5m.reduce((s, p) => s + (isFinNum(p.buys5m) ? p.buys5m : 0), 0) : null;
  const sell5m = useSolscanFlow5m ? stat.sellVolume5m : isFinNum(topPool?.sells5m) ? topPool.sells5m : poolsWithFlow5m.length ? poolsWithFlow5m.reduce((s, p) => s + (isFinNum(p.sells5m) ? p.sells5m : 0), 0) : null;
  const price5m = isFinNum(stat?.price5mChangePct) ? stat.price5mChangePct : isFinNum(topPool?.priceChange5m) ? topPool.priceChange5m : poolWithPrice5m ? poolWithPrice5m.priceChange5m : null;
  const dumpSource = useSolscanFlow5m ? "solscan" : "dexscreener";

  if (buy5m === null || sell5m === null || price5m === null) {
    push("dump-5m", "trading", "unavailable", "5-minute sell pressure unavailable", "5m buy/sell flow or 5m price delta not available for this mint.", {
      window: "5m",
      threshold: "sells > 2.5x buys & price < -50%",
      source: dumpSource
    });
  } else {
    const ratio = buy5m > 0 ? sell5m / buy5m : sell5m > 0 ? Infinity : 0;
    const isDump = ratio > SIGNAL_THRESHOLDS.dump5mSellToBuyRatio && price5m < SIGNAL_THRESHOLDS.dump5mPriceDropPct;
    const ratioLabel = Number.isFinite(ratio) ? `${ratio.toFixed(1)}x` : "all sells";
    if (isDump) {
      push(
        "dump-5m",
        "trading",
        "alert",
        `Active 5m dump detected (${price5m.toFixed(1)}%)`,
        `Last 5m sells (${sell5m}) exceeded 2.5x buys (${buy5m}, ${ratioLabel}) while price fell ${price5m.toFixed(1)}%.`,
        { value: round2(price5m), unit: "%", window: "5m", threshold: "sells > 2.5x buys & price < -50%", source: dumpSource }
      );
    } else {
      push(
        "dump-5m",
        "trading",
        "pass",
        "No extreme 5m dump",
        `Last 5m sells vs buys: ${sell5m} / ${buy5m} (${ratioLabel}), 5m price change ${price5m >= 0 ? "+" : ""}${price5m.toFixed(1)}%.`,
        { value: round2(price5m), unit: "%", window: "5m", threshold: "sells > 2.5x buys & price < -50%", source: dumpSource }
      );
    }
  }

  // 8. Token Age (< 24h observation)
  const firstListingMs = resolveFirstListingMs({ pools, solscanStat: stat, nowMs });
  const ageHours = firstListingMs !== null ? Math.max(0, (nowMs - firstListingMs) / 3_600_000) : null;
  if (ageHours === null) {
    push("token-age", "lifecycle", "unavailable", "Listing age unavailable", "Neither Solscan first_listing_time nor DexScreener pairCreatedAt was present.", {
      threshold: ">=24h",
      source: "dexscreener"
    });
  } else if (ageHours < SIGNAL_THRESHOLDS.newTokenObservationHours) {
    push(
      "token-age",
      "lifecycle",
      "observation",
      `Recently listed (${ageHours < 1 ? "<1h" : `${Math.round(ageHours)}h`} old)`,
      `First indexed pool appeared ${ageHours.toFixed(1)} hours ago (<24h); early tokens carry elevated rug & volatility risk.`,
      { value: round2(ageHours), unit: "hours", threshold: ">=24h", source: stat?.firstListingTime ? "solscan" : "dexscreener" }
    );
  } else {
    const days = Math.floor(ageHours / 24);
    push(
      "token-age",
      "lifecycle",
      "pass",
      `Listed ${days} day${days === 1 ? "" : "s"} ago`,
      `Token has traded on-chain for ${days} day(s), beyond the 24-hour new-launch window.`,
      { value: days, unit: "days", threshold: ">=24h", source: stat?.firstListingTime ? "solscan" : "dexscreener" }
    );
  }

  // 9. Launchpad Platform Origin
  const platform = detectLaunchpadPlatform({ mint: mintInfo?.mint, pools, solscanPlatform: stat?.platform });
  if (platform) {
    push(
      "launchpad-platform",
      "lifecycle",
      "observation",
      `Launched on ${platform.label}`,
      `Launchpad tokens (${platform.label}) often experience rapid early rotation; verify creator wallet and liquidity migration.`,
      { value: platform.id, source: platform.source }
    );
  } else {
    const lpTitle = ageHours !== null && ageHours < 168 ? "Standard deployment (no launchpad)" : "Non-launchpad / established deployment";
    push("launchpad-platform", "lifecycle", "pass", lpTitle, "No bonding-curve launchpad origin flagged.", {
      value: "standard",
      source: "on-chain"
    });
  }

  // 10. Funding Cluster / Insider Detection (Solscan funded_by OR zero-API-key Solana RPC funder graph)
  const funding = detectFundingClusters(holders?.topHolders || []);
  const rpcSharedCluster =
    walletClusters?.clusters?.find((c) => Array.isArray(c.edgeTypes) && (c.edgeTypes.includes("shared-funder") || c.edgeTypes.includes("direct-funder-holder"))) || null;
  if (walletClusters?.creatorLink?.detected) {
    const cl = walletClusters.creatorLink;
    push(
      "funding-cluster",
      "ownership",
      "alert",
      `Creator-linked funding cluster (${cl.linkedHolderCount} holder(s) = ${cl.linkedPct}%)`,
      walletClusters.headline,
      { value: cl.linkedPct, unit: "%", threshold: "0 creator-funded EOA holders", source: "solscan" }
    );
  } else if (funding.clusters.length > 0) {
    const topC = funding.clusters[0];
    push(
      "funding-cluster",
      "ownership",
      "alert",
      `Shared funder cluster (${topC.holderCount} top holders = ${topC.combinedPct}%)`,
      `${topC.holderCount} top non-pool holders share funder ${topC.funder.slice(0, 6)}...${topC.funder.slice(-4)}, combining for ${topC.combinedPct}% of supply (coordinated sybil/insider risk).`,
      { value: topC.combinedPct, unit: "%", threshold: "<2 holders per funder", source: "solscan" }
    );
  } else if (rpcSharedCluster) {
    const fAddr = rpcSharedCluster.funders?.[0] || "shared-origin";
    const fLabel = fAddr.length > 12 ? `${fAddr.slice(0, 6)}...${fAddr.slice(-4)}` : fAddr;
    push(
      "funding-cluster",
      "ownership",
      "alert",
      `Shared funder cluster (${rpcSharedCluster.walletCount} top holders = ${rpcSharedCluster.combinedPct}%)`,
      `${rpcSharedCluster.walletCount} top non-pool holders share SOL funder ${fLabel}, combining for ${rpcSharedCluster.combinedPct}% of supply (on-chain funder graph).`,
      { value: rpcSharedCluster.combinedPct, unit: "%", threshold: "<2 holders per funder", source: walletClusters?.telemetry?.source || "solana-rpc" }
    );
  } else if (funding.insiderCount > 0) {
    push(
      "funding-cluster",
      "ownership",
      "alert",
      `${funding.insiderCount} insider-flagged top holder(s)`,
      `Indexed holder telemetry flagged ${funding.insiderCount} top holder account(s) as insiders.`,
      { value: funding.insiderCount, unit: "wallets", threshold: "0 insiders", source: "rugcheck" }
    );
  } else if (walletClusters?.verdict === "INCONCLUSIVE") {
    push(
      "funding-cluster",
      "ownership",
      "observation",
      "Funder-graph coverage partial (inconclusive)",
      walletClusters.headline || "Partial funder/timing coverage detected; cannot prove holder independence (fail-closed).",
      {
        value: walletClusters.walletsWithFunder ?? 0,
        unit: "wallets",
        threshold: "100% funder + timing coverage",
        source: walletClusters?.provenance?.mode || walletClusters?.telemetry?.source || "solana-rpc"
      }
    );
  } else if (
    (walletClusters && walletClusters.verdict === "INDEPENDENT_PASS") ||
    (!walletClusters && funding.hasCompleteFunderData)
  ) {
    push("funding-cluster", "ownership", "pass", "No shared funder cluster detected", "Top non-pool holders have distinct funding sources.", {
      value: 0,
      unit: "clusters",
      threshold: "<2 holders per funder",
      source: funding.hasFunderData ? "solscan" : walletClusters?.telemetry?.source || "solana-rpc"
    });
  } else if (!walletClusters && funding.hasFunderData) {
    push(
      "funding-cluster",
      "ownership",
      "observation",
      `Partial funder coverage (${funding.nonExcludedFundedCount}/${funding.nonExcludedCount} holders)`,
      `Funder origin was only available for ${funding.nonExcludedFundedCount} of ${funding.nonExcludedCount} non-pool holders — cannot prove full independence (fail-closed).`,
      {
        value: funding.nonExcludedFundedCount,
        unit: "wallets",
        threshold: "100% funder coverage",
        source: "solscan"
      }
    );
  } else {
    push(
      "funding-cluster",
      "ownership",
      "unavailable",
      "Funder-graph clustering unavailable",
      "Top holder first-SOL funder was not resolved (deep history or RPC rate limit; optional Solscan Pro API v2 funded_by accelerates this).",
      { threshold: "<2 holders per funder", source: "rpc/solscan-optional" }
    );
  }

  // 11-14. Historical Trend Signals (1D / 7D / 30D)
  const histWindow = hist?.window || (ageHours !== null && ageHours >= 720 ? "30D" : ageHours !== null && ageHours >= 168 ? "7D" : ageHours !== null && ageHours >= 24 ? "1D" : null);
  const tooYoungFor7d = ageHours !== null && ageHours < 168;
  const tooYoungFor1d = ageHours !== null && ageHours < 24;

  // 11. Holders Trend (7D/30D)
  if (tooYoungFor7d) {
    push("holders-trend", "history", "not_applicable", "Holder count trend not applicable", "Token is under 7 days old; 7D/30D holder retention requires >=7 days of history.", {
      window: "7D/30D",
      threshold: ">-10%",
      source: "history"
    });
  } else if (isFinNum(hist?.holdersChangePct)) {
    const ch = round2(hist.holdersChangePct);
    const alert = ch < SIGNAL_THRESHOLDS.holdersDropAlertPct;
    push(
      "holders-trend",
      "history",
      alert ? "alert" : "pass",
      alert ? `Holder count dropped ${ch}% (${histWindow})` : `Holder count stable (${ch >= 0 ? "+" : ""}${ch}% over ${histWindow})`,
      `Holders moved from ${Number(hist.holdersStart || 0).toLocaleString()} to ${Number(hist.holdersEnd || 0).toLocaleString()} over ${histWindow}.`,
      { value: ch, unit: "%", window: histWindow, threshold: ">-10%", source: "solscan" }
    );
  } else {
    push("holders-trend", "history", "unavailable", "Holder count trend unavailable", "Enable SOLSCAN_API_KEY (/token/historical-data) or ?mock=1 to evaluate 7D/30D holder retention.", {
      window: histWindow || "7D/30D",
      threshold: ">-10%",
      source: "solscan-optional"
    });
  }

  // 12. Volume Trend (recent avg vs earlier avg < 25%)
  if (tooYoungFor1d) {
    push("volume-trend", "history", "not_applicable", "Volume trend not applicable", "Token is under 24 hours old; historical volume decay requires >=1 day of candles.", {
      window: "1D/7D/30D",
      threshold: ">=25% of earlier avg",
      source: "history"
    });
  } else if (isFinNum(hist?.volumeRecentToEarlierRatio)) {
    const pct = round2(hist.volumeRecentToEarlierRatio * 100);
    const alert = hist.volumeRecentToEarlierRatio < SIGNAL_THRESHOLDS.volumeCollapseRatio;
    push(
      "volume-trend",
      "history",
      alert ? "alert" : "pass",
      alert ? `Trading volume collapsed (${pct}% of earlier avg)` : `Trading volume steady (${pct}% of earlier avg)`,
      `Recent average daily volume ${fmtUsdShort(hist.volumeRecentAvgUsd)} vs earlier average ${fmtUsdShort(hist.volumeEarlierAvgUsd)} (${histWindow}).`,
      { value: pct, unit: "%", window: histWindow, threshold: ">=25%", source: "solscan" }
    );
  } else {
    push("volume-trend", "history", "unavailable", "Historical volume trend unavailable", "Enable SOLSCAN_API_KEY (/token/historical-data + /token/price-ohlcv) or ?mock=1 to evaluate volume decay.", {
      window: histWindow || "7D/30D",
      threshold: ">=25%",
      source: "solscan-optional"
    });
  }

  // 13. Supply Trend (supply moved > 1% in 7D/30D)
  if (tooYoungFor7d) {
    push("supply-trend", "history", "not_applicable", "Supply trend not applicable", "Token is under 7 days old; supply drift requires >=7 days of history.", {
      window: "7D/30D",
      threshold: "<=1% change",
      source: "history"
    });
  } else if (isFinNum(hist?.supplyChangePct)) {
    const ch = round2(hist.supplyChangePct);
    const alert = Math.abs(ch) > SIGNAL_THRESHOLDS.supplyMoveAlertPct;
    const state = alert ? (ch > 0 ? "alert" : "observation") : "pass";
    push(
      "supply-trend",
      "history",
      state,
      alert ? `Supply ${ch > 0 ? "expanded" : "decreased"} ${ch >= 0 ? "+" : ""}${ch}% (${histWindow})` : `Supply stable (${ch >= 0 ? "+" : ""}${ch}% over ${histWindow})`,
      `Total token supply changed by ${ch >= 0 ? "+" : ""}${ch}% across the ${histWindow} window (threshold +/-1%).`,
      { value: ch, unit: "%", window: histWindow, threshold: "<=1%", source: "solscan" }
    );
  } else {
    push("supply-trend", "history", "unavailable", "Historical supply trend unavailable", "Enable SOLSCAN_API_KEY (/token/historical-data) or ?mock=1 to track 7D/30D mint/burn drift.", {
      window: histWindow || "7D/30D",
      threshold: "<=1%",
      source: "solscan-optional"
    });
  }

  // 14. Price Drawdown Trend (latest close > 70% below highest close in window)
  if (tooYoungFor1d) {
    push("price-trend", "history", "not_applicable", "Price drawdown trend not applicable", "Token is under 24 hours old; candle drawdown requires >=1 day of OHLCV history.", {
      window: "1D/7D/30D",
      threshold: ">-70% from high",
      source: "history"
    });
  } else if (isFinNum(hist?.priceDrawdownPct)) {
    const dd = round2(hist.priceDrawdownPct);
    const alert = dd < SIGNAL_THRESHOLDS.priceDrawdownAlertPct;
    push(
      "price-trend",
      "history",
      alert ? "alert" : "pass",
      alert ? `Severe price drawdown (${dd}% from ${histWindow} high)` : `Price drawdown within threshold (${dd}% from ${histWindow} high)`,
      `Latest close is ${Math.abs(dd).toFixed(1)}% below the ${histWindow} peak close (alert threshold -70%).`,
      { value: dd, unit: "%", window: histWindow, threshold: ">-70%", source: "solscan" }
    );
  } else {
    push("price-trend", "history", "unavailable", "Price drawdown trend unavailable", "Enable SOLSCAN_API_KEY (/token/price-ohlcv) or ?mock=1 to track 1D/7D/30D drawdown.", {
      window: histWindow || "7D/30D",
      threshold: ">-70%",
      source: "solscan-optional"
    });
  }

  // 15. Coordinated Co-Buyer Slot/Time Window Cluster (v0.7.0)
  if (walletClusters && walletClusters.walletsWithTiming >= 2) {
    const syncClusters = (walletClusters.clusters || []).filter(
      (c) => c.edgeTypes.includes("co-buy-slot") || c.edgeTypes.includes("co-buy-time")
    );
    if (syncClusters.length > 0) {
      const topSync = syncClusters[0];
      const isAlert = topSync.walletCount >= 3 || topSync.combinedPct >= 10;
      const spanTxt = topSync.slotSpan !== null ? `within ${topSync.slotSpan} slot(s)` : "within synchronized 15s window";
      push(
        "coordinated-co-buyers",
        "ownership",
        isAlert ? "alert" : "observation",
        `Synchronized co-buyers (${topSync.walletCount} wallets = ${topSync.combinedPct}%)`,
        `${topSync.walletCount} top non-pool holders entered ${spanTxt}, combining for ${topSync.combinedPct}% of supply (bundle/sniper coordination risk).`,
        {
          value: topSync.walletCount,
          unit: "wallets",
          window: "<=30 slots / 15s",
          threshold: "<2 co-buyers",
          source: walletClusters.telemetry?.source || "cluster-engine"
        }
      );
    } else {
      push(
        "coordinated-co-buyers",
        "ownership",
        "pass",
        "No synchronized co-buyer bundle detected",
        `Analyzed ${walletClusters.walletsWithTiming} top holders with timing telemetry; entries are spread across distinct slot windows.`,
        { value: 0, unit: "clusters", window: "<=30 slots / 15s", threshold: "<2 co-buyers", source: walletClusters.telemetry?.source || "cluster-engine" }
      );
    }
  } else {
    push(
      "coordinated-co-buyers",
      "ownership",
      "unavailable",
      "Co-buyer timing telemetry unavailable",
      "Requires >=2 top non-pool holders with first-seen slot or swap timestamp telemetry.",
      { window: "<=30 slots / 15s", threshold: "<2 co-buyers", source: "rpc/solscan-optional" }
    );
  }

  // 16. Effective Independent Actor Collapse & HHI Jump (v0.7.0 + v1.4.5 creator-link elevation)
  if (
    walletClusters &&
    (((walletClusters.hasTelemetry || walletClusters.verdict === "CABAL_ALERT" || walletClusters.verdict === "INCONCLUSIVE" || walletClusters.verdict === "COORDINATED_OBSERVATION") && walletClusters.analyzedWalletCount >= 2) ||
      walletClusters.creatorLink?.detected)
  ) {
    const state =
      walletClusters.verdict === "CABAL_ALERT" || walletClusters.creatorLink?.detected
        ? "alert"
        : walletClusters.verdict === "COORDINATED_OBSERVATION" || walletClusters.verdict === "INCONCLUSIVE"
          ? "observation"
          : walletClusters.verdict === "INDEPENDENT_PASS"
            ? "pass"
            : "unavailable";
    const serialNote = (walletClusters.creatorLink?.isSerialCreator && !walletClusters.creatorLink?.isRegulatedIssuer) ? ` [Solscan tag: serial_token_creator (${walletClusters.creatorLink.creatorShort})]` : "";
    const titleText = walletClusters.creatorLink?.detected
      ? `Creator-linked cabal (${walletClusters.creatorLink.linkedHolderCount} linked holder(s), ${walletClusters.creatorLink.linkedPct}% supply)`
      : state === "pass"
        ? `Independent holders (${walletClusters.analyzedWalletCount} wallets = ${walletClusters.effectiveActorCount} actors)`
        : state === "unavailable"
          ? "Effective actor collapse unavailable"
          : walletClusters.verdict === "INCONCLUSIVE"
            ? `Actor independence unproven (partial coverage: ${walletClusters.analyzedWalletCount} wallets, funder ${walletClusters.walletsWithFunder ?? 0}/${walletClusters.analyzedWalletCount}, timing ${walletClusters.walletsWithTiming ?? 0}/${walletClusters.analyzedWalletCount})`
            : `Actor collapse (${walletClusters.analyzedWalletCount} wallets -> ${walletClusters.effectiveActorCount} actors, HHI +${walletClusters.hhiDelta})`;
    push(
      "effective-actor-collapse",
      "ownership",
      state,
      titleText,
      `${walletClusters.headline}${serialNote}`,
      {
        value:
          walletClusters.creatorLink?.detected && Number(walletClusters.collapseRatio || 0) === 0
            ? walletClusters.creatorLink.linkedPct
            : round2(walletClusters.collapseRatio * 100),
        unit: walletClusters.creatorLink?.detected && Number(walletClusters.collapseRatio || 0) === 0 ? "% supply" : "% collapse",
        threshold: "<35% wallet collapse",
        source: walletClusters.telemetry?.source || "cluster-engine"
      }
    );
  } else {
    push(
      "effective-actor-collapse",
      "ownership",
      "unavailable",
      "Effective actor collapse unavailable",
      "Insufficient funder or entry-slot telemetry to collapse top wallets into independent actors.",
      { threshold: "<35% wallet collapse", source: "rpc/solscan-optional" }
    );
  }

  const counts = { alert: 0, observation: 0, pass: 0, unavailable: 0, notApplicable: 0 };
  for (const it of items) {
    if (it.state === "alert") counts.alert += 1;
    else if (it.state === "observation") counts.observation += 1;
    else if (it.state === "pass") counts.pass += 1;
    else if (it.state === "unavailable") counts.unavailable += 1;
    else counts.notApplicable += 1;
  }

  return {
    schema: "solscope.signals.v1",
    philosophy: "Signals, not just a score: missing data is marked unavailable and never counted as 0 or safe.",
    counts,
    completedCount: counts.alert + counts.observation + counts.pass,
    totalCount: items.length,
    ageHours: ageHours !== null ? round2(ageHours) : null,
    platform,
    fundingClusters: funding,
    items
  };
}

/**
 * Compact 9-rule scanner evaluation for bulk new-token screening (Launchpad Radar Tab).
 */
export function evaluateScanCandidate(c, nowMs = Date.now()) {
  const alerts = [];
  const observations = [];
  let passed = 0;
  let unavailable = 0;

  // 1. Mint authority
  if (c.mintAuthority === undefined) unavailable += 1;
  else if (c.mintAuthority) alerts.push("Mint authority active");
  else passed += 1;

  // 2. Freeze authority
  if (c.freezeAuthority === undefined) unavailable += 1;
  else if (c.freezeAuthority) alerts.push("Freeze authority active");
  else passed += 1;

  // 3. Name spoofing
  const spoof = detectSuspiciousNameChars(c.name || "", c.symbol || "");
  if (!c.name && !c.symbol) unavailable += 1;
  else if (spoof.suspicious) alerts.push("Hidden/spoof chars in name");
  else passed += 1;

  // 4. Liquidity floor & ratio
  const liq = Number(c.liquidityUsd);
  const mcap = typeof c.marketCapUsd === "number" && c.marketCapUsd > 0 ? c.marketCapUsd : null;
  if (!Number.isFinite(liq)) unavailable += 1;
  else if (liq < SIGNAL_THRESHOLDS.minLiquidityUsd || (mcap && mcap < 1_000_000 && liq / mcap < 0.1)) {
    alerts.push("Thin liquidity");
  } else {
    passed += 1;
  }

  // 5. Top holder concentration (unverified raw top-1 when from list-v2)
  if (typeof c.topHolderPct === "number" && Number.isFinite(c.topHolderPct)) {
    if (c.topHolderPct > SIGNAL_THRESHOLDS.maxSingleHolderPct) alerts.push(`Top holder ${c.topHolderPct.toFixed(1)}%`);
    else passed += 1;
  } else {
    unavailable += 1;
  }

  // 6. Top 5 traders 24h volume share
  if (typeof c.traderTop5VolumePct24h === "number" && Number.isFinite(c.traderTop5VolumePct24h)) {
    if (c.traderTop5VolumePct24h > SIGNAL_THRESHOLDS.maxTop5TradersVolumePct24h) {
      alerts.push(`24h vol concentrated (${c.traderTop5VolumePct24h.toFixed(0)}% in top 5)`);
    } else {
      passed += 1;
    }
  } else {
    unavailable += 1;
  }

  // 7. 5m dump
  if (typeof c.buys5m === "number" && Number.isFinite(c.buys5m) && typeof c.sells5m === "number" && Number.isFinite(c.sells5m) && typeof c.priceChange5m === "number" && Number.isFinite(c.priceChange5m)) {
    const ratio = c.buys5m > 0 ? c.sells5m / c.buys5m : c.sells5m > 0 ? Infinity : 0;
    if (ratio > SIGNAL_THRESHOLDS.dump5mSellToBuyRatio && c.priceChange5m < SIGNAL_THRESHOLDS.dump5mPriceDropPct) {
      alerts.push(`5m dump (${c.priceChange5m.toFixed(0)}%)`);
    } else {
      passed += 1;
    }
  } else {
    unavailable += 1;
  }

  // 8. Token age
  if (typeof c.firstListingMs === "number" && Number.isFinite(c.firstListingMs)) {
    const ageH = (nowMs - c.firstListingMs) / 3_600_000;
    if (ageH < 24) observations.push(`New (${Math.max(1, Math.round(ageH))}h)`);
    else passed += 1;
  } else {
    unavailable += 1;
  }

  // 9. Launchpad platform
  const plat = detectLaunchpadPlatform({ mint: c.mint, solscanPlatform: c.platform });
  if (plat) observations.push(plat.label);
  else passed += 1;

  return {
    mint: c.mint,
    symbol: c.symbol || c.mint.slice(0, 6),
    name: c.name || "Unknown Token",
    icon: c.icon || null,
    platform: plat?.id || "standard",
    platformLabel: plat?.label || "DEX",
    priceUsd: c.priceUsd ?? null,
    liquidityUsd: Number.isFinite(liq) ? Math.round(liq) : 0,
    volume24hUsd: Number.isFinite(Number(c.volume24hUsd)) ? Math.round(Number(c.volume24hUsd)) : 0,
    marketCapUsd: mcap ? Math.round(mcap) : null,
    topHolderPct: typeof c.topHolderPct === "number" ? round2(c.topHolderPct) : null,
    traderTop5VolumePct24h: typeof c.traderTop5VolumePct24h === "number" ? round2(c.traderTop5VolumePct24h) : null,
    priceChange24h: typeof c.priceChange24h === "number" ? round2(c.priceChange24h) : null,
    counts: {
      alert: alerts.length,
      observation: observations.length,
      pass: passed,
      unavailable
    },
    alerts,
    observations
  };
}
