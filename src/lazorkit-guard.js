// Native LazorKit AI-Agent Smart-Wallet Policy Guardrail Adapter (zero dependencies).
// Produces deterministic ALLOW / LIMIT / BLOCK pre-execution decisions, safe USD caps,
// session-key scope recommendations, and a SHA-256 policy digest for auditability.

import { createHash } from "node:crypto";
import { analyzeWashVolume } from "./market-insights.js";
import { evaluatePolicy, getPolicyPreset } from "./policy-engine.js";
import {
  deriveExecutionVerdict,
  REGULATED_RWA_MINTS,
  REGULATED_STABLECOIN_MINTS,
  TRANSFER_TAX_FLOOR_BPS
} from "./risk-engine.js";

const VALID_ACTIONS = new Set(["swap", "transfer", "approve"]);

/**
 * Evaluate whether an autonomous AI agent (e.g. LazorKit smart wallet with session keys)
 * may execute an action on a Solana token mint without human approval.
 *
 * @param {object} report - SolScope inspectToken() report
 * @param {object} [opts]
 * @param {number} [opts.amountUsd=1000] - Intended trade/transfer size in USD
 * @param {"swap"|"transfer"|"approve"} [opts.action="swap"] - Intended wallet action
 * @param {string} [opts.preset="agent-wallet"] - Policy preset name
 */
export class GuardInputError extends Error {
  constructor(message) { super(message); this.name = "GuardInputError"; }
}

export function evaluateLazorKitGuard(report, opts = {}) {
  let requestedAmountUsd = 1000;
  if (opts.amountUsd !== undefined && opts.amountUsd !== null && opts.amountUsd !== "") {
    const n = Number(opts.amountUsd);
    if (!Number.isFinite(n) || n <= 0) throw new GuardInputError(`Invalid amountUsd "${opts.amountUsd}": must be > 0`);
    requestedAmountUsd = n;
  }
  const action = opts.action === undefined || opts.action === null || opts.action === "" ? "swap" : String(opts.action).trim();
  if (!VALID_ACTIONS.has(action)) throw new GuardInputError(`Invalid action "${action}": expected swap, transfer, or approve`);
  const presetName = opts.preset === undefined || opts.preset === null || opts.preset === "" ? "agent-wallet" : String(opts.preset).trim();

  let policy;
  try { policy = getPolicyPreset(presetName); }
  catch { throw new GuardInputError(`Unknown policy preset "${presetName}"`); }

  const policyEval = evaluatePolicy(report, policy);
  const wash = report?.marketInsights?.washVolume || analyzeWashVolume(report?.pools);
  const rawScore = Number(report?.risk?.score ?? 100);
  const score = Number.isFinite(rawScore) ? rawScore : 100;
  const rawOrganicLiq = Number(wash?.organicLiquidityUsd ?? report?.pools?.totalLiquidityUsd ?? 0);
  const topPoolLiq = Number(report?.pools?.topPoolLiquidityUsd ?? 0);
  const organicLiq = topPoolLiq > 0 ? Math.min(rawOrganicLiq, topPoolLiq) : rawOrganicLiq;

  // R-06/R-16: Conservative safe single-trade cap <= 1% of min(organicLiquidityUsd, topPoolLiquidityUsd).
  let maxSafeTradeUsd = organicLiq > 0 ? Math.floor(organicLiq * 0.01) : 0;

  const hardBlockReasons = [];
  const warnings = [];

  const mintAddr = report?.mint?.mint || "unknown";
  const isRegulatedIssuer = REGULATED_STABLECOIN_MINTS.has(mintAddr) || REGULATED_RWA_MINTS.has(mintAddr);
  const execVerdict = deriveExecutionVerdict({
    risk: report?.risk,
    mintInfo: report?.mint,
    walletClusters: report?.walletClusters,
    transferHookProgram: report?.transferHookProgram,
    lpSafety: report?.lpSafety,
    pools: report?.pools,
    holders: report?.holders,
    slippage: report?.slippage
  });

  const extNames = (report?.mint?.extensions || [])
    .map((e) => (typeof e === "string" ? e : e?.name))
    .filter(Boolean);

  // Autonomous agents must never auto-interact with custody-draining or stuck Token-2022 extensions
  // unless regulated-issuer custody is explicitly handled as LIMIT (parity with deriveExecutionVerdict).
  const extSum = report?.mint?.extensionSummary || {};
  const hasPermDel = extSum.permanentDelegate !== undefined ? Boolean(extSum.permanentDelegate) : extNames.includes("PermanentDelegate");
  if (presetName !== "regulated-stable" && hasPermDel) {
    if (isRegulatedIssuer && presetName === "agent-wallet") {
      warnings.push("Regulated issuer Token-2022 PermanentDelegate is active; enforce human approval or tight session cap.");
    } else {
      hardBlockReasons.push("Token-2022 PermanentDelegate allows issuer to debit/burn agent wallet balance at will.");
    }
  }
  if (extNames.includes("NonTransferable") || extSum.isNonTransferable) hardBlockReasons.push("Token-2022 NonTransferable prevents the agent from exiting the position.");
  if (extSum.isPaused === true) hardBlockReasons.push("Token-2022 Pausable mint is currently paused (transfers halted).");
  if (extSum.defaultAccountState === "Frozen") hardBlockReasons.push("Token-2022 DefaultAccountState=Frozen freezes newly created agent token accounts.");

  // Unified v1.6.0 parity hard-blocks: mirror EVERY deriveExecutionVerdict hard-block (never fail-open).
  const EXEC_HARD_BLOCK_REASONS = {
    "cabal-alert": "Wallet-cluster forensics flagged CABAL_ALERT (coordinated or creator-linked EOA cabal).",
    "t22-malformed-extension": "Malformed Token-2022 TLV extension failed strict binary decoding (fail-closed).",
    "liquidity-none": "No active DEX liquidity pools available for agent exit.",
    "slippage-cliff": "Severe exit slippage cliff (>=1500 bps / 15%) blocks safe autonomous execution.",
    "lp-deployer-withdrawable": "Deployer-withdrawable unlocked LP (>=80% single holder, 0% burned/locked) creates immediate rug risk.",
    "unverified-pda-young": "Unverified non-protocol PDA custody (>=10% on young/unproven token) blocks autonomous execution.",
    "concentration-extreme-young": "Extreme top-10 holder concentration (>=60% on young/unproven token) blocks autonomous execution.",
    "t22-latent-authorities": "Dormant/latent Token-2022 sleeper authorities can rewrite fees, pause, or seize supply post-entry.",
    "t22-fee-timebomb": "Scheduled Token-2022 transfer fee increase (>=500 bps) will trap exits on epoch activation.",
    "t22-excessive-transfer-fee": "Active Token-2022 transfer fee (>=500 bps) blocks autonomous execution.",
    "t22-transfer-hook-untrusted": "Untrusted or unverified Token-2022 TransferHook program can execute arbitrary transfer logic."
  };
  for (const hb of execVerdict.hardBlocks || []) {
    if (hb === "t22-permanent-delegate" && presetName === "regulated-stable") continue;
    if (hb === "t22-permanent-delegate" || hb === "t22-non-transferable" || hb === "t22-paused" || hb === "t22-default-frozen") continue;
    const msg = EXEC_HARD_BLOCK_REASONS[hb] || `Execution risk engine hard-block triggered (${hb}).`;
    if (!hardBlockReasons.includes(msg)) hardBlockReasons.push(msg);
  }
  if (execVerdict.verdict === "BLOCK" && hardBlockReasons.length === 0) {
    hardBlockReasons.push(`Execution verdict BLOCK (risk score ${score}/100) blocks autonomous execution.`);
  }

  // Active TransferHook with upgradeable program is a runtime arbitrary-code risk for session keys.
  if (report?.transferHookProgram?.isUpgradeable ?? report?.transferHookProgram?.upgradeable) {
    hardBlockReasons.push("Mutable/upgradeable Token-2022 TransferHook program can alter transfer logic post-approval.");
  }

  // Policy gate failures become hard blocks or warnings depending on severity.
  const isRegulatedCustodyOnlyViolation = (v) => {
    if (!isRegulatedIssuer || presetName !== "agent-wallet") return false;
    if (v.rule === "failOnFlags") return String(v.message || "").includes("t22-permanent-delegate");
    if (v.rule === "denyExtensions") {
      const m = String(v.message || "");
      const hasHard = m.includes("NonTransferable") || (m.includes("Pausable") && extSum.isPaused === true) || (m.includes("DefaultAccountState") && extSum.defaultAccountState === "Frozen");
      return !hasHard;
    }
    return false;
  };
  for (const v of policyEval.violations || []) {
    const msg = `${v.rule}: ${v.message}`;
    if (isRegulatedCustodyOnlyViolation(v)) {
      if (!warnings.includes(msg)) warnings.push(msg);
      continue;
    }
    if (
      v.rule === "denyExtensions" ||
      v.rule === "failOnFlags" ||
      v.rule === "requireImmutableTransferHook" ||
      v.rule === "minLiquidityUsd" ||
      v.rule === "maxRiskScore"
    ) {
      if (!hardBlockReasons.includes(msg)) hardBlockReasons.push(msg);
    } else {
      warnings.push(msg);
    }
  }

  // Unified v1.6.0 LIMIT floor: match Browser/CLI Trade Ticket on EVERY LIMIT trigger (never ALLOW when execVerdict=LIMIT).
  if (execVerdict.verdict === "LIMIT" && hardBlockReasons.length === 0) {
    if (execVerdict.activeFeeBps >= TRANSFER_TAX_FLOOR_BPS) {
      const feeMsg = `Active Token-2022 transfer tax (${execVerdict.activeFeeBps} bps >= ${TRANSFER_TAX_FLOOR_BPS} bps floor) forces LIMIT.`;
      if (!warnings.some((w) => w.includes("transfer"))) warnings.push(feeMsg);
    } else if (execVerdict.transferTaxFloorApplied && warnings.length === 0) {
      warnings.push(`Token-2022 transfer fee posture (active=${execVerdict.activeFeeBps} bps, pending=${execVerdict.pendingFeeBps} bps) forces LIMIT.`);
    } else if (Array.isArray(execVerdict.limitReasons) && execVerdict.limitReasons.length > 0 && warnings.length === 0) {
      warnings.push(`Execution safety floor (${execVerdict.limitReasons.join(", ")}) requires human-approved session cap (LIMIT).`);
    } else if (score >= 30 && warnings.length === 0) {
      warnings.push(`Elevated execution risk score (${score}/100, band 30-${policy.maxRiskScore ?? 49}) requires human-approved session cap (LIMIT).`);
    } else if (execVerdict.coverageFloorApplied && warnings.length === 0) {
      warnings.push(`Missing live telemetry (${execVerdict.missingTelemetry.join(", ")}) prevents ALLOW (fail-closed LIMIT).`);
    } else if (warnings.length === 0) {
      warnings.push(`Execution verdict LIMIT (risk score ${score}/100) requires human-approved session cap.`);
    }
  }

  if (wash.status === "NO_LIQUIDITY") {
    if (!hardBlockReasons.includes("No active DEX liquidity pools available for agent exit.")) {
      hardBlockReasons.push("No active DEX liquidity pools available for agent exit.");
    }
  } else if (wash.suspicious) {
    const vtlLabel = Number.isFinite(Number(wash?.volToLiqRatio)) ? `${wash.volToLiqRatio}x` : "n/a";
    warnings.push(`Suspect wash volume detected (${vtlLabel} 24h vol/liq); safe cap haircut applied.`);
    maxSafeTradeUsd = Math.floor(maxSafeTradeUsd * 0.5);
  }

  // R-16: Approve actions NEVER return ALLOW; active freeze/delegate or unverified mints hard-block, others downgrade to LIMIT.
  if (action === "approve") {
    if (report?.mint?.freezeAuthority || extNames.includes("PermanentDelegate") || score >= 30) {
      hardBlockReasons.push("Autonomous token approval blocked on mint with active freeze/delegate authority or elevated risk.");
    } else {
      warnings.push("Autonomous token approval carries unlimited spender risk — downgraded to LIMIT requiring human confirmation.");
    }
  }
  if (opts.txReport && typeof opts.txReport === "object") {
    if (opts.txReport.verdict !== "SAFE" || opts.txReport.allowSign !== true) {
      hardBlockReasons.push(`Attached transaction firewall verdict is ${opts.txReport.verdict || "UNSAFE"} (allowSign=${opts.txReport.allowSign}).`);
    }
  }

  // Clamp maxSafeTradeUsd on high risk scores.
  if (score >= 70) {
    maxSafeTradeUsd = 0;
  } else if (score >= 45) {
    maxSafeTradeUsd = Math.min(maxSafeTradeUsd, 250);
  }

  let decision;
  let allow;
  if (hardBlockReasons.length > 0 || maxSafeTradeUsd <= 0) {
    decision = "BLOCK";
    allow = false;
    maxSafeTradeUsd = 0;
  } else if (requestedAmountUsd > maxSafeTradeUsd || warnings.length > 0) {
    decision = "LIMIT";
    allow = false;
  } else {
    decision = "ALLOW";
    allow = true;
  }

  const mint = mintAddr;
  const slot = report?.telemetry?.rpcSlot ?? 0;
  const clusterVerdict = report?.walletClusters?.verdict || null;
  const telemetryNote =
    clusterVerdict === "UNAVAILABLE"
      ? "Wallet-cluster genesis tracing was UNAVAILABLE in this run (set SOLSCAN_API_KEY for live Solscan Pro L2 creator/cabal tracing; web app also includes SHA-256 verified L2 captures)."
      : null;

  const recommendedSessionPolicy = {
    mint,
    maxAmountUsd: maxSafeTradeUsd,
    allowedActions: decision === "BLOCK" ? [] : action === "approve" ? ["transfer", "swap"] : [action],
    maxSlippageBps: decision === "ALLOW" ? 100 : 50,
    requireHumanApproval: decision !== "ALLOW",
    ttlSeconds: decision === "ALLOW" ? 900 : 300
  };

  const digestInput = JSON.stringify({
    schema: "solscope.lazorkit-guard.v1",
    mint,
    slot,
    preset: presetName,
    action,
    decision,
    maxSafeTradeUsd,
    hardBlockReasons
  });
  const policyDigest = createHash("sha256").update(digestInput).digest("hex");

  return {
    schema: "solscope.lazorkit-guard.v1",
    advisoryOnly: true,
    enforcementMode: "advisory-policy-packet",
    mint,
    symbol: report?.identity?.symbol || mint.slice(0, 6),
    preset: presetName,
    action,
    requestedAmountUsd,
    decision,
    allow,
    executionVerdict: execVerdict.verdict,
    verdictParity: decision === execVerdict.verdict,
    parityNote:
      decision === execVerdict.verdict
        ? null
        : `Agent preset "${presetName}" escalated ${execVerdict.verdict} -> ${decision} due to stricter agent policy limits (${warnings.slice(0, 2).join("; ") || `requested ${requestedAmountUsd} > maxSafe ${maxSafeTradeUsd}`}).`,
    presetThresholds: {
      allowMaxScore: 29,
      limitMaxScore: policy.maxRiskScore ?? 49,
      blockMinScore: (policy.maxRiskScore ?? 49) + 1,
      minLiquidityUsd: policy.minLiquidityUsd ?? null,
      maxTransferFeeBps: policy.maxTransferFeeBps ?? null
    },
    riskScore: score,
    riskTier: report?.risk?.tier || "UNKNOWN",
    maxSafeTradeUsd,
    washVolumeStatus: wash.status,
    telemetryNote,
    hardBlockReasons,
    warnings,
    recommendedSessionPolicy,
    policyDigest
  };
}
