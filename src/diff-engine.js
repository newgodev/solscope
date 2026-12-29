// Snapshot regression diff: compare two SolScope JSON reports of the same mint (two saved snapshots,
// or a saved snapshot vs a live inspection) and surface what got worse.

import {
  findExtension,
  fmtBps,
  fmtPct,
  fmtSigned,
  fmtUsd,
  getExtensionNames,
  getHookProgramId,
  getMintAddress,
  getRoundTripBps,
  getScaledUiAmount,
  mdCode,
  mdEscape,
  num
} from "./report-utils.js";
import { diffAuthorityCustody, evaluateAuthorityCustody } from "./core/authority-custody.js";

export const DIFF_THRESHOLDS = Object.freeze({
  liquidityDropPct: 20,
  riskIncrease: 10,
  slippage1kIncreaseBps: 100,
  top10IncreasePct: 10
});

const TIER_ORDER = ["LOW", "MODERATE", "ELEVATED", "HIGH", "CRITICAL"];

function round(n, digits = 2) {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

function authorityChange(field, before, after) {
  const b = before ?? null;
  const a = after ?? null;
  if (b === a) return null;
  return { field, before: b, after: a, change: b === null ? "enabled" : a === null ? "revoked" : "rotated" };
}

/** Hook upgrade authority is only comparable when each side either has no hook or a verified hook program. */
function hookAuthorityState(report) {
  const hookId = getHookProgramId(report);
  if (!hookId) return { known: true, authority: null };
  const hook = report?.transferHookProgram;
  if (typeof hook?.immutable !== "boolean") return { known: false, authority: null };
  return { known: true, authority: hook.immutable ? null : hook.upgradeAuthority ?? "unknown-authority" };
}

function transferFeeState(report) {
  const data = findExtension(report, "TransferFeeConfig")?.data;
  if (!data || typeof data !== "object") return null;
  return {
    activeBps: num(data.activeBasisPoints) ?? 0,
    newerBps: num(data.newerTransferFee?.transferFeeBasisPoints) ?? 0
  };
}

/**
 * Diff two reports. Pure and offline: works on any two parsed JSON snapshots.
 */
export function diffReports(beforeReport, afterReport) {
  const mintBefore = getMintAddress(beforeReport);
  const mintAfter = getMintAddress(afterReport);
  const warnings = [];
  const regressions = [];
  const addRegression = (type, severity, message, before, after) =>
    regressions.push({ type, severity, message, before, after });

  if (mintBefore && mintAfter && mintBefore !== mintAfter) {
    warnings.push(`Snapshots describe different mints (${mintBefore} vs ${mintAfter}); deltas are not a regression signal.`);
  }

  // --- Risk ---
  const riskBefore = num(beforeReport?.risk?.score);
  const riskAfter = num(afterReport?.risk?.score);
  const riskDelta = riskBefore !== null && riskAfter !== null ? riskAfter - riskBefore : null;
  const tierBefore = typeof beforeReport?.risk?.tier === "string" ? beforeReport.risk.tier : null;
  const tierAfter = typeof afterReport?.risk?.tier === "string" ? afterReport.risk.tier : null;
  if (riskDelta !== null && riskDelta >= DIFF_THRESHOLDS.riskIncrease) {
    addRegression("risk-score-increase", "critical", `Risk score rose by ${riskDelta} points (${riskBefore} → ${riskAfter}).`, riskBefore, riskAfter);
  } else if (TIER_ORDER.indexOf(tierAfter) > TIER_ORDER.indexOf(tierBefore) && TIER_ORDER.includes(tierBefore)) {
    addRegression("risk-tier-worsened", "medium", `Risk tier worsened from ${tierBefore} to ${tierAfter}.`, tierBefore, tierAfter);
  }

  // --- Authorities ---
  const authorityChanges = [];
  const mintAuth = authorityChange("mintAuthority", beforeReport?.mint?.mintAuthority, afterReport?.mint?.mintAuthority);
  const freezeAuth = authorityChange("freezeAuthority", beforeReport?.mint?.freezeAuthority, afterReport?.mint?.freezeAuthority);
  const hookBefore = hookAuthorityState(beforeReport);
  const hookAfter = hookAuthorityState(afterReport);
  let hookAuth = null;
  if (hookBefore.known && hookAfter.known) {
    hookAuth = authorityChange("transferHookUpgradeAuthority", hookBefore.authority, hookAfter.authority);
  } else {
    warnings.push("Transfer hook upgrade authority was not verified in both snapshots; that comparison was skipped.");
  }
  for (const change of [mintAuth, freezeAuth, hookAuth]) {
    if (!change) continue;
    authorityChanges.push(change);
    if (change.change === "enabled") {
      addRegression("authority-enabled", "critical", `${change.field} was newly enabled (${change.after}).`, change.before, change.after);
    } else if (change.change === "rotated") {
      addRegression("authority-rotated", "medium", `${change.field} changed from ${change.before} to ${change.after}.`, change.before, change.after);
    }
  }

  // v2.3.3 EXT-08: Authority custody downgrade (multisig/PDA/pinned -> single-key EOA) & T22 control rotations
  const custodyBefore = beforeReport?.risk?.authorityCustody || (beforeReport?.mint ? evaluateAuthorityCustody({ mintInfo: beforeReport.mint }) : null);
  const custodyAfter = afterReport?.risk?.authorityCustody || (afterReport?.mint ? evaluateAuthorityCustody({ mintInfo: afterReport.mint }) : null);
  const authorityCustodyDiff = diffAuthorityCustody(custodyBefore, custodyAfter);
  for (const alert of authorityCustodyDiff.alerts) {
    if (alert.code === "authority-custody-downgrade") {
      addRegression("authority-custody-downgrade", "critical", alert.detail, { pubkey: alert.fromPubkey, custody: alert.fromCustody }, { pubkey: alert.toPubkey, custody: alert.toCustody });
    } else if (alert.code === "authority-rearmed" && !["mintAuthority", "freezeAuthority", "permanentDelegate"].includes(alert.role)) {
      addRegression("authority-enabled", "critical", alert.detail, alert.fromPubkey, alert.toPubkey);
    } else if (alert.code === "authority-rotated" && !["mintAuthority", "freezeAuthority", "permanentDelegate"].includes(alert.role)) {
      addRegression("authority-rotated", alert.severity === "critical" ? "critical" : "high", alert.detail, alert.fromPubkey, alert.toPubkey);
    }
  }

  // --- Token-2022 extensions ---
  const namesBefore = getExtensionNames(beforeReport);
  const namesAfter = getExtensionNames(afterReport);
  const added = namesAfter.filter((n) => !namesBefore.includes(n));
  const removed = namesBefore.filter((n) => !namesAfter.includes(n));
  for (const name of added) {
    const sev = (name === "PermanentDelegate" || name === "TransferHook" || name === "NonTransferable") ? "critical" : "medium";
    addRegression("extension-added", sev, `Token-2022 extension ${name} was added.`, null, name);
  }
  // v2.3.1 JG09: Detect TransferHook programId swaps, PermanentDelegate rotation, DefaultAccountState Frozen flip, LP unlock, Cabal & Verdict regressions
  const hookIdBefore = getHookProgramId(beforeReport);
  const hookIdAfter = getHookProgramId(afterReport);
  if (hookIdBefore !== hookIdAfter && hookIdAfter) {
    addRegression("transfer-hook-program-changed", "critical", hookIdBefore ? `TransferHook program swapped (${hookIdBefore} -> ${hookIdAfter}).` : `TransferHook program activated (${hookIdAfter}).`, hookIdBefore, hookIdAfter);
  }
  const permBefore = beforeReport?.mint?.extensionSummary?.permanentDelegate ?? findExtension(beforeReport, "PermanentDelegate")?.data?.delegate ?? null;
  const permAfter = afterReport?.mint?.extensionSummary?.permanentDelegate ?? findExtension(afterReport, "PermanentDelegate")?.data?.delegate ?? null;
  if (permBefore !== permAfter && permAfter) {
    addRegression("permanent-delegate-changed", "critical", permBefore ? `PermanentDelegate rotated (${permBefore} -> ${permAfter}).` : `PermanentDelegate enabled (${permAfter}).`, permBefore, permAfter);
  }
  const defStateBefore = beforeReport?.mint?.extensionSummary?.defaultAccountState ?? findExtension(beforeReport, "DefaultAccountState")?.data?.state ?? null;
  const defStateAfter = afterReport?.mint?.extensionSummary?.defaultAccountState ?? findExtension(afterReport, "DefaultAccountState")?.data?.state ?? null;
  if (defStateBefore !== "Frozen" && defStateAfter === "Frozen") {
    addRegression("default-account-state-frozen", "critical", "DefaultAccountState changed to Frozen.", defStateBefore, defStateAfter);
  }
  const lpBefore = beforeReport?.lpSafety?.status || null;
  const lpAfter = afterReport?.lpSafety?.status || null;
  if ((lpBefore === "burned" || lpBefore === "locked") && (lpAfter === "unlocked" || lpAfter === "partial")) {
    addRegression("lp-safety-degraded", "critical", `LP safety degraded from ${lpBefore} to ${lpAfter}.`, lpBefore, lpAfter);
  }
  const clBefore = beforeReport?.walletClusters?.verdict || null;
  const clAfter = afterReport?.walletClusters?.verdict || null;
  if (clBefore !== "CABAL_ALERT" && clAfter === "CABAL_ALERT") {
    addRegression("cabal-alert-escalated", "critical", `Wallet cluster verdict escalated to CABAL_ALERT (from ${clBefore || "none"}).`, clBefore, clAfter);
  }
  const vOrder = { ALLOW: 0, LIMIT: 1, BLOCK: 2 };
  const vBefore = beforeReport?.tradeTicket?.verdict || beforeReport?.executionVerdict || null;
  const vAfter = afterReport?.tradeTicket?.verdict || afterReport?.executionVerdict || null;
  if (vBefore && vAfter && vOrder[vAfter] > vOrder[vBefore]) {
    addRegression("execution-verdict-worsened", vAfter === "BLOCK" ? "critical" : "medium", `Execution verdict worsened from ${vBefore} to ${vAfter}.`, vBefore, vAfter);
  }

  const feeBefore = transferFeeState(beforeReport);
  const feeAfter = transferFeeState(afterReport);
  let transferFee = null;
  if (feeBefore || feeAfter) {
    const b = feeBefore || { activeBps: 0, newerBps: 0 };
    const a = feeAfter || { activeBps: 0, newerBps: 0 };
    transferFee = {
      activeBpsBefore: b.activeBps,
      activeBpsAfter: a.activeBps,
      activeBpsDelta: a.activeBps - b.activeBps,
      newerBpsBefore: b.newerBps,
      newerBpsAfter: a.newerBps,
      newerBpsDelta: a.newerBps - b.newerBps
    };
    if (transferFee.activeBpsDelta > 0) {
      addRegression("transfer-fee-hike", "critical", `Transfer fee rose from ${b.activeBps} to ${a.activeBps} bps.`, b.activeBps, a.activeBps);
    } else if (transferFee.newerBpsDelta > 0) {
      addRegression("transfer-fee-hike", "critical", `A scheduled transfer fee increase was queued (${b.newerBps} → ${a.newerBps} bps).`, b.newerBps, a.newerBps);
    }
  }

  const scaledBefore = getScaledUiAmount(beforeReport);
  const scaledAfter = getScaledUiAmount(afterReport);
  let scaledUiAmount = null;
  if (scaledBefore || scaledAfter) {
    const mb = num(scaledBefore?.multiplier);
    const ma = num(scaledAfter?.multiplier);
    scaledUiAmount = {
      multiplierBefore: mb,
      multiplierAfter: ma,
      multiplierDelta: mb !== null && ma !== null ? ma - mb : null
    };
    if (mb !== null && ma !== null && mb !== ma) {
      addRegression("scaled-ui-multiplier-changed", "medium", `ScaledUiAmount multiplier changed from ${mb} to ${ma}.`, mb, ma);
    }
  }

  const pausedBefore = Boolean(beforeReport?.mint?.extensionSummary?.isPaused);
  const pausedAfter = Boolean(afterReport?.mint?.extensionSummary?.isPaused);
  const pausable = { before: pausedBefore, after: pausedAfter, flipped: pausedBefore !== pausedAfter };
  if (!pausedBefore && pausedAfter) {
    addRegression("paused", "critical", "Mint was paused — transfers are halted.", false, true);
  }

  // --- Market ---
  const liquidityBefore = num(beforeReport?.pools?.totalLiquidityUsd);
  const liquidityAfter = num(afterReport?.pools?.totalLiquidityUsd);
  const liquidityDeltaPct =
    liquidityBefore !== null && liquidityAfter !== null && liquidityBefore > 0
      ? round(((liquidityAfter - liquidityBefore) / liquidityBefore) * 100)
      : null;
  if (liquidityDeltaPct !== null && liquidityDeltaPct <= -DIFF_THRESHOLDS.liquidityDropPct) {
    addRegression(
      "liquidity-drop",
      "critical",
      `Total DEX liquidity fell ${Math.abs(liquidityDeltaPct).toFixed(2)}% (${fmtUsd(liquidityBefore)} → ${fmtUsd(liquidityAfter)}).`,
      liquidityBefore,
      liquidityAfter
    );
  }

  const slipBefore = getRoundTripBps(beforeReport, 1000);
  const slipAfter = getRoundTripBps(afterReport, 1000);
  const slippage1kDeltaBps = slipBefore && slipAfter ? round(slipAfter.bps - slipBefore.bps) : null;
  if (slippage1kDeltaBps !== null && slippage1kDeltaBps >= DIFF_THRESHOLDS.slippage1kIncreaseBps) {
    addRegression(
      "slippage-1k-increase",
      "critical",
      `$1,000 round-trip cost rose by ${slippage1kDeltaBps.toFixed(1)} bps (${slipBefore.bps.toFixed(1)} → ${slipAfter.bps.toFixed(1)}).`,
      slipBefore.bps,
      slipAfter.bps
    );
  } else if (slipBefore && !slipAfter) {
    addRegression("slippage-1k-unavailable", "medium", "A $1,000 round-trip estimate existed before but is no longer available.", slipBefore.bps, null);
  }

  const top10Before = num(beforeReport?.holders?.top10Pct);
  const top10After = num(afterReport?.holders?.top10Pct);
  const top10DeltaPct = top10Before !== null && top10After !== null ? round(top10After - top10Before) : null;
  if (top10DeltaPct !== null && top10DeltaPct >= DIFF_THRESHOLDS.top10IncreasePct) {
    addRegression("top10-concentration-increase", "medium", `Top-10 holder share rose by ${top10DeltaPct.toFixed(2)} points.`, top10Before, top10After);
  }

  return {
    schemaVersion: "1.0.0",
    mint: mintAfter ?? mintBefore,
    symbol: afterReport?.identity?.symbol ?? beforeReport?.identity?.symbol ?? null,
    sameMint: !(mintBefore && mintAfter && mintBefore !== mintAfter),
    inspectedAtBefore: beforeReport?.inspectedAt ?? null,
    inspectedAtAfter: afterReport?.inspectedAt ?? null,
    riskBefore,
    riskAfter,
    riskDelta,
    tierBefore,
    tierAfter,
    authorityChanges,
    authorityCustodyDiff,
    extensionChanges: { added, removed, transferFee, scaledUiAmount, pausable },
    liquidityBefore,
    liquidityAfter,
    liquidityDeltaPct,
    slippage1kBefore: slipBefore?.bps ?? null,
    slippage1kAfter: slipAfter?.bps ?? null,
    slippage1kDeltaBps,
    top10Before,
    top10After,
    top10DeltaPct,
    regressions,
    hasCriticalRegression: regressions.some((r) => r.severity === "critical"),
    warnings
  };
}

function diffRows(diff) {
  return [
    ["Risk score", diff.riskBefore ?? "N/A", diff.riskAfter ?? "N/A", fmtSigned(diff.riskDelta, 0)],
    ["Risk tier", diff.tierBefore ?? "N/A", diff.tierAfter ?? "N/A", diff.tierBefore === diff.tierAfter ? "—" : "changed"],
    ["Total DEX liquidity", fmtUsd(diff.liquidityBefore), fmtUsd(diff.liquidityAfter), fmtSigned(diff.liquidityDeltaPct, 2, "%")],
    ["$1K round trip", fmtBps(diff.slippage1kBefore), fmtBps(diff.slippage1kAfter), fmtSigned(diff.slippage1kDeltaBps, 1, " bps")],
    ["Top-10 holders", fmtPct(diff.top10Before), fmtPct(diff.top10After), fmtSigned(diff.top10DeltaPct, 2, " pts")]
  ];
}

/** Plain-text (terminal) rendering of a diff. */
export function formatDiffPretty(diff) {
  const out = [];
  out.push(`SolScope diff — ${diff.symbol ?? "token"} (${diff.mint ?? "unknown mint"})`);
  out.push(`  ${diff.inspectedAtBefore ?? "before"}  →  ${diff.inspectedAtAfter ?? "after"}`);
  out.push("");
  for (const [label, before, after, delta] of diffRows(diff)) {
    out.push(`  ${label.padEnd(22)} ${String(before).padEnd(14)} → ${String(after).padEnd(14)} ${delta}`);
  }
  for (const c of diff.authorityChanges) {
    out.push(`  ${c.field.padEnd(22)} ${c.change.toUpperCase()}: ${c.before ?? "null"} → ${c.after ?? "null"}`);
  }
  const ec = diff.extensionChanges;
  if (ec.added.length) out.push(`  Extensions added       ${ec.added.join(", ")}`);
  if (ec.removed.length) out.push(`  Extensions removed     ${ec.removed.join(", ")}`);
  if (ec.transferFee && (ec.transferFee.activeBpsDelta !== 0 || ec.transferFee.newerBpsDelta !== 0)) {
    out.push(`  Transfer fee           ${ec.transferFee.activeBpsBefore} → ${ec.transferFee.activeBpsAfter} bps (scheduled ${ec.transferFee.newerBpsBefore} → ${ec.transferFee.newerBpsAfter})`);
  }
  out.push("");
  if (diff.regressions.length === 0) {
    out.push("  No regressions detected.");
  } else {
    out.push(`  Regressions (${diff.regressions.length}):`);
    for (const r of diff.regressions) {
      out.push(`   [${r.severity.toUpperCase()}] ${r.type}: ${r.message}`);
    }
  }
  for (const w of diff.warnings) out.push(`  Note: ${w}`);
  out.push("");
  out.push(diff.hasCriticalRegression ? "  RESULT: CRITICAL REGRESSION" : "  RESULT: no critical regression");
  return out.join("\n");
}

/** GitHub-ready Markdown rendering of a diff. */
export function formatDiffMarkdown(diff) {
  const out = [];
  out.push(`## SolScope diff — ${mdEscape(diff.symbol ?? "token")}`);
  out.push("");
  out.push(diff.hasCriticalRegression ? "> ❌ **Critical regression detected**" : "> ✅ **No critical regression**");
  out.push("");
  out.push(`Mint: ${mdCode(diff.mint)}`);
  out.push("");
  out.push("| Metric | Before | After | Delta |");
  out.push("|---|---|---|---|");
  for (const [label, before, after, delta] of diffRows(diff)) {
    out.push(`| ${label} | ${mdEscape(before)} | ${mdEscape(after)} | ${mdEscape(delta)} |`);
  }
  for (const c of diff.authorityChanges) {
    out.push(`| ${mdEscape(c.field)} | ${c.before ? mdCode(c.before) : "none"} | ${c.after ? mdCode(c.after) : "none"} | ${c.change} |`);
  }
  const ec = diff.extensionChanges;
  if (ec.added.length || ec.removed.length) {
    out.push(`| Extensions | ${ec.removed.map((n) => mdEscape(n)).join(", ") || "—"} removed | ${ec.added.map((n) => mdEscape(n)).join(", ") || "—"} added | changed |`);
  }
  out.push("");
  out.push(`### Regressions (${diff.regressions.length})`);
  out.push("");
  if (diff.regressions.length === 0) {
    out.push("None.");
  } else {
    out.push("| Severity | Type | Detail |");
    out.push("|---|---|---|");
    for (const r of diff.regressions) {
      out.push(`| ${mdEscape(r.severity)} | ${mdCode(r.type)} | ${mdEscape(r.message)} |`);
    }
  }
  for (const w of diff.warnings) {
    out.push("");
    out.push(`_${mdEscape(w)}_`);
  }
  out.push("");
  return out.join("\n");
}
