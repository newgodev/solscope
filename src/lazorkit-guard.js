// Native LazorKit AI-Agent Smart-Wallet Policy Guardrail Adapter (zero dependencies).
// Produces deterministic ALLOW / LIMIT / BLOCK pre-execution decisions, safe USD caps,
// session-key scope recommendations, and a SHA-256 policy digest for auditability.

import { canonicalJson, sha256Hex } from "./canonical.js";
import { getExtensionNames, deepSanitizeJsonStrings, sanitizeUntrustedText, TRUST_BOUNDARY_NOTICE } from "./report-utils.js";
import { WASH_LIQUIDITY_HAIRCUT, classifyRegulatedIssuer, resolveT22Flags } from "./risk-constants.js";
import { analyzeWashVolume } from "./market-insights.js";
import { evaluatePolicy, getPolicyPreset } from "./policy-engine.js";
import { computeFirewallDigest } from "./core/tx-firewall.js";
import {
  deriveExecutionVerdict,
  tierFromScore,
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
const KNOWN_WASH_STATUSES = new Set(["NO_LIQUIDITY", "UNPROVEN", "SUSPECT_WASH", "ELEVATED", "CLEAN", "UNKNOWN"]);

export class GuardInputError extends Error {
  constructor(message) { super(message); this.name = "GuardInputError"; }
}

export function validateLazorKitGuardOpts(opts = {}) {
  if (opts === null || typeof opts !== "object" || Array.isArray(opts)) {
    throw new GuardInputError("Invalid guard options: expected an object");
  }
  let requestedAmountUsd = 1000;
  if (opts.amountUsd !== undefined && opts.amountUsd !== null && opts.amountUsd !== "") {
    const validAmtType = typeof opts.amountUsd === "number" || (typeof opts.amountUsd === "string" && /^\s*\d+(?:\.\d+)?\s*$/.test(opts.amountUsd));
    const n = validAmtType ? Number(opts.amountUsd) : NaN;
    if (!validAmtType || !Number.isFinite(n) || n <= 0) {
      throw new GuardInputError(`Invalid amountUsd "${sanitizeUntrustedText(String(opts.amountUsd), 48)}": must be a positive finite number`);
    }
    requestedAmountUsd = n;
  }
  const action = opts.action === undefined || opts.action === null || opts.action === "" ? "swap" : String(opts.action).trim();
  if (!VALID_ACTIONS.has(action)) {
    throw new GuardInputError(`Invalid action "${sanitizeUntrustedText(action, 48)}": expected swap, transfer, or approve`);
  }
  const presetName = opts.preset === undefined || opts.preset === null || opts.preset === "" ? "agent-wallet" : String(opts.preset).trim();
  let policy;
  try { policy = getPolicyPreset(presetName); }
  catch { throw new GuardInputError(`Unknown policy preset "${sanitizeUntrustedText(presetName, 48)}"`); }
  return { requestedAmountUsd, action, presetName, policy };
}

export function evaluateLazorKitGuard(report, opts = {}) {
  const { requestedAmountUsd, action, presetName, policy } = validateLazorKitGuardOpts(opts);

  const policyEval = evaluatePolicy(report, policy);
  const callerWash = report?.marketInsights?.washVolume && typeof report.marketInsights.washVolume === "object" ? report.marketInsights.washVolume : null;
  const recomputedWash = analyzeWashVolume(report?.pools, report?.solscan?.statistic || null, report?.birdeye || null);
  const washRank = (s) => (s === "NO_LIQUIDITY" ? 5 : s === "UNPROVEN" ? 4 : s === "SUSPECT_WASH" ? 3 : s === "ELEVATED" ? 2 : s === "CLEAN" ? 1 : 4);
  const chosenWash = callerWash && washRank(callerWash.status) > washRank(recomputedWash.status) ? callerWash : recomputedWash;
  const wash = {
    ...chosenWash,
    suspicious: Boolean(chosenWash?.suspicious || callerWash?.suspicious || recomputedWash?.suspicious)
  };
  const washStatusKnown = Boolean(wash?.status && Object.hasOwn(WASH_LIQUIDITY_HAIRCUT, wash.status));
  const rawScore = report?.risk?.score;
  const hasValidScore = typeof rawScore === "number" && Number.isFinite(rawScore) && rawScore >= 0 && rawScore <= 100;
  const score = hasValidScore ? rawScore : 100;
  let haircut = washStatusKnown ? WASH_LIQUIDITY_HAIRCUT[wash.status] : 0.25;
  if (wash.suspicious) haircut = Math.min(haircut, WASH_LIQUIDITY_HAIRCUT.SUSPECT_WASH);
  const rawTotalLiq = Number.isFinite(Number(report?.pools?.totalLiquidityUsd)) && Number(report.pools.totalLiquidityUsd) > 0 ? Number(report.pools.totalLiquidityUsd) : 0;
  const topPoolLiq = Number.isFinite(Number(report?.pools?.topPoolLiquidityUsd)) && Number(report.pools.topPoolLiquidityUsd) > 0 ? Number(report.pools.topPoolLiquidityUsd) : 0;
  const zeroRealMajorLiq = Boolean(report?.pools?.majorQuotePoolCount === 0 && (Number(report?.pools?.poolCount || 0) > 0 || rawTotalLiq > 0 || topPoolLiq <= 0));
  const baseLiq = zeroRealMajorLiq
    ? 0
    : (topPoolLiq > 0 && rawTotalLiq > 0 ? Math.min(rawTotalLiq, topPoolLiq) : (topPoolLiq > 0 ? topPoolLiq : rawTotalLiq));
  const rawOrganicCand = Number(wash?.organicLiquidityUsd);
  const rawOrganicLiq = Number.isFinite(rawOrganicCand) && rawOrganicCand >= 0 ? rawOrganicCand : Math.round(baseLiq * haircut);
  const organicLiq = Math.min(rawOrganicLiq, Math.round(baseLiq * haircut));

  // R-06/R-16: Conservative safe single-trade cap <= 1% of min(organicLiquidityUsd, topPoolLiquidityUsd).
  let maxSafeTradeUsd = organicLiq > 0 ? Math.floor(organicLiq * 0.01) : 0;

  const hardBlockReasons = [];
  const warnings = [];

  const mintAddr = report?.mint?.mint || report?.mint?.address || report?.identity?.mint || "unknown";
  const jupiterMeta = report?.jupiterMeta ?? (report?.risk?.jupiterVerified ? { isVerified: true } : null);
  const isRegulatedIssuer = classifyRegulatedIssuer(report?.mint || { mint: mintAddr }, { jupiterMeta }).isRegulatedIssuer;
  const execVerdict = deriveExecutionVerdict({
    risk: report?.risk,
    mintInfo: report?.mint,
    walletClusters: report?.walletClusters,
    transferHookProgram: report?.transferHookProgram,
    lpSafety: report?.lpSafety,
    pools: report?.pools,
    holders: report?.holders,
    slippage: report?.slippage,
    jupiterMeta,
    birdeye: report?.birdeye || null
  });

  const extNames = getExtensionNames(report);

  // Autonomous agents must never auto-interact with custody-draining or stuck Token-2022 extensions
  // unless regulated-issuer custody is explicitly handled as LIMIT (parity with deriveExecutionVerdict).
  const t22 = resolveT22Flags(report?.mint);
  const hasPermDel = Boolean(t22.permanentDelegate) || extNames.includes("PermanentDelegate");
  if (!(presetName === "regulated-stable" && isRegulatedIssuer) && hasPermDel) {
    if (isRegulatedIssuer && presetName === "agent-wallet") {
      warnings.push("Regulated issuer Token-2022 PermanentDelegate is active; enforce human approval or tight session cap.");
    } else {
      hardBlockReasons.push("Token-2022 PermanentDelegate allows issuer to debit/burn agent wallet balance at will.");
    }
  }
  if (extNames.includes("NonTransferable") || t22.isNonTransferable) hardBlockReasons.push("Token-2022 NonTransferable prevents the agent from exiting the position.");
  if (t22.isPaused === true) hardBlockReasons.push("Token-2022 Pausable mint is currently paused (transfers halted).");
  const isDefaultFrozen = t22.defaultAccountState === "Frozen";
  if (isDefaultFrozen) hardBlockReasons.push("Token-2022 DefaultAccountState=Frozen freezes newly created agent token accounts.");

  // Unified v1.6.0 parity hard-blocks: mirror EVERY deriveExecutionVerdict hard-block (never fail-open).
  const EXEC_HARD_BLOCK_REASONS = {
    "cabal-alert": "Wallet-cluster forensics flagged CABAL_ALERT (coordinated or creator-linked EOA cabal).",
    "t22-malformed-extension": "Malformed Token-2022 TLV extension failed strict binary decoding (fail-closed).",
    "liquidity-none": "No active DEX liquidity pools available for agent exit.",
    "slippage-cliff": "Severe exit slippage cliff (>=1500 bps / 15%) blocks safe autonomous execution.",
    "lp-deployer-withdrawable": "Single unlocked LP holder controls >=50% of pool liquidity, creating immediate rug risk.",
    "unverified-pda-young": "Unverified non-protocol PDA custody (>=10% on young/unproven token) blocks autonomous execution.",
    "concentration-extreme-young": "Extreme top-10 holder concentration (>=60% on young/unproven token) blocks autonomous execution.",
    "t22-latent-authorities": "Dormant/latent Token-2022 sleeper authorities can rewrite fees, pause, or seize supply post-entry.",
    "t22-fee-timebomb": "Scheduled Token-2022 transfer fee increase (>=500 bps) will trap exits on epoch activation.",
    "t22-excessive-transfer-fee": "Active Token-2022 transfer fee (>=500 bps) blocks autonomous execution.",
    "t22-transfer-hook-untrusted": "Untrusted or unverified Token-2022 TransferHook program can execute arbitrary transfer logic.",
    "t22-pausable-armed": "Armed Token-2022 Pausable authority can halt exits post-entry.",
    "t22-mint-close-authority": "Active Token-2022 MintCloseAuthority can close/reinitialize mint state.",
    "freeze-authority-active": "Active unexempted FreezeAuthority can freeze agent token accounts.",
    "mint-authority-active": "Active unexempted MintAuthority can inflate supply arbitrarily.",
    "lp-concentrated-withdrawable": "Concentrated withdrawable LP creates rug-pull exit risk.",
    "lp-safety-unverified": "LP lock/burn safety could not be verified (fail-closed).",
    "wash-volume-sybil": "Birdeye wash-bot volume ring combined with Sybil holder concentration blocks autonomous execution.",
    "invalid-risk-score": "Missing or non-finite execution risk score (fail-closed)."
  };
  for (const hb of execVerdict.hardBlocks || []) {
    if (hb === "t22-permanent-delegate" && presetName === "regulated-stable" && isRegulatedIssuer) continue;
    if (hb === "t22-permanent-delegate" || hb === "t22-non-transferable" || hb === "t22-paused" || hb === "t22-default-frozen") continue;
    const msg = EXEC_HARD_BLOCK_REASONS[hb] || `Execution risk engine hard-block triggered (${hb}).`;
    if (!hardBlockReasons.includes(msg)) hardBlockReasons.push(msg);
  }
  if (execVerdict.verdict === "BLOCK" && hardBlockReasons.length === 0) {
    hardBlockReasons.push(`Execution verdict BLOCK (risk score ${score}/100) blocks autonomous execution.`);
  }

  // Active TransferHook with upgradeable or non-executable program is a runtime arbitrary-code risk for session keys.
  if (report?.transferHookProgram?.executable === false) {
    hardBlockReasons.push("Token-2022 TransferHook program is not executable (executable=false).");
  }
  if (report?.transferHookProgram?.isUpgradeable ?? report?.transferHookProgram?.upgradeable) {
    hardBlockReasons.push("Mutable/upgradeable Token-2022 TransferHook program can alter transfer logic post-approval.");
  }

  // Policy gate failures become hard blocks or warnings depending on severity.
  const isRegulatedCustodyOnlyViolation = (v) => {
    if (!isRegulatedIssuer || presetName !== "agent-wallet") return false;
    if (v.rule === "failOnFlags") {
      if (v.subject) return v.subject === "t22-permanent-delegate";
      const m = String(v.message || "");
      return m.includes("t22-permanent-delegate") && !m.includes("missing");
    }
    if (v.rule === "denyExtensions") {
      if (v.subject === "PermanentDelegate") return true;
      if (v.subject === "Pausable") return t22.isPaused !== true;
      if (v.subject === "DefaultAccountState") return !isDefaultFrozen;
      if (v.subject) return false;
      const m = String(v.message || "");
      if (/telemetry|missing|unknown/i.test(m)) return false;
      if (m.includes("PermanentDelegate")) return true;
      if (m.includes("Pausable") && t22.isPaused !== true) return true;
      if (m.includes("DefaultAccountState") && !isDefaultFrozen) return true;
      return false;
    }
    return false;
  };
  for (const v of policyEval.violations || []) {
    const msg = sanitizeUntrustedText(`${v.rule}: ${v.message}`, 240);
    if (isRegulatedCustodyOnlyViolation(v)) {
      if (!warnings.includes(msg)) warnings.push(msg);
      continue;
    }
    if (
      v.rule === "denyExtensions" ||
      v.rule === "failOnFlags" ||
      v.rule === "requireImmutableTransferHook" ||
      v.rule === "blockExecutionHardBlocks" ||
      v.rule === "minLiquidityUsd" ||
      v.rule === "maxRiskScore"
    ) {
      if (!hardBlockReasons.includes(msg)) hardBlockReasons.push(msg);
    } else {
      warnings.push(msg);
    }
  }

  // Unified v1.6.0/v2.0.0 LIMIT floor: match Browser/CLI Trade Ticket on EVERY LIMIT trigger (never ALLOW when execVerdict=LIMIT).
  if (execVerdict.verdict === "LIMIT" && hardBlockReasons.length === 0) {
    if (execVerdict.activeFeeBps >= TRANSFER_TAX_FLOOR_BPS) {
      const feeMsg = `Active Token-2022 transfer tax (${execVerdict.activeFeeBps} bps >= ${TRANSFER_TAX_FLOOR_BPS} bps floor) forces LIMIT.`;
      if (!warnings.some((w) => /transfer/i.test(w))) warnings.push(feeMsg);
    } else if (execVerdict.transferTaxFloorApplied && !warnings.some((w) => /transfer/i.test(w))) {
      warnings.push(`Token-2022 transfer fee posture (active=${execVerdict.activeFeeBps} bps, pending=${execVerdict.pendingFeeBps} bps) forces LIMIT.`);
    }
    const uncoveredLimits = (Array.isArray(execVerdict.limitReasons) ? execVerdict.limitReasons : []).filter((lr) => {
      if (lr === "t22-transfer-fee" && warnings.some((w) => /transfer/i.test(w))) return false;
      if (lr === "volume-unproven" && wash?.status === "UNPROVEN") return false;
      return !warnings.some((w) => w.includes(lr));
    });
    if (uncoveredLimits.length > 0) {
      warnings.push(`Execution safety floor (${uncoveredLimits.join(", ")}) requires human-approved session cap (LIMIT).`);
    } else if (score >= 30 && warnings.length === 0) {
      warnings.push(`Elevated execution risk score (${score}/100, band 30-${policy.maxRiskScore ?? 49}) requires human-approved session cap (LIMIT).`);
    } else if (execVerdict.coverageFloorApplied && warnings.length === 0) {
      const safeMissingList = (execVerdict.missingTelemetry || []).map((x) => sanitizeUntrustedText(String(x ?? ""), 48)).filter(Boolean);
      warnings.push(`Missing live telemetry (${safeMissingList.join(", ")}) prevents ALLOW (fail-closed LIMIT).`);
    } else if (warnings.length === 0) {
      warnings.push(`Execution verdict LIMIT (risk score ${score}/100) requires human-approved session cap.`);
    }
  }

  const hcLabel = `${haircut.toFixed(2)}x`;
  if (wash.status === "NO_LIQUIDITY") {
    if (!hardBlockReasons.includes("No active DEX liquidity pools available for agent exit.")) {
      hardBlockReasons.push("No active DEX liquidity pools available for agent exit.");
    }
  } else if (wash.status === "UNPROVEN") {
    const botNote = wash.suspicious ? " + concentrated wash-bot activity" : "";
    warnings.push(`24h trading volume is zero or dust (UNPROVEN${botNote}); ${hcLabel} liquidity haircut applied and autonomous ALLOW disabled.`);
  } else if (wash.suspicious || wash.status === "SUSPECT_WASH") {
    const vtlNum = Number(wash?.volToLiqRatio);
    const vtlLabel = Number.isFinite(vtlNum) ? `${vtlNum}x` : "n/a";
    const botSuffix = Number(wash?.washBotCount || 0) > 0 ? `, ${wash.washBotCount} Birdeye wash-bot(s)` : "";
    const top5Suffix = typeof wash?.traderTop5VolumePct24h === "number" && wash.traderTop5VolumePct24h >= 50 ? `, top-5 ${wash.traderTop5VolumePct24h}%` : "";
    warnings.push(`Suspect wash volume detected (${vtlLabel} 24h vol/liq${botSuffix}${top5Suffix}); ${hcLabel} safe cap haircut applied.`);
  } else if (wash.status === "ELEVATED") {
    const vtlNum = Number(wash?.volToLiqRatio);
    const vtlLabel = Number.isFinite(vtlNum) ? `${vtlNum}x` : "n/a";
    warnings.push(`Elevated turnover/concentration detected (${vtlLabel} 24h vol/liq); ${hcLabel} liquidity haircut applied and autonomous ALLOW disabled.`);
  } else if (!washStatusKnown) {
    warnings.push(`Unrecognized wash-volume status (${sanitizeUntrustedText(String(wash?.status ?? "unknown"), 32)}); ${hcLabel} fail-closed liquidity haircut applied and autonomous ALLOW disabled.`);
  }

  // R-16: Approve actions NEVER return ALLOW; active freeze/delegate or unverified mints hard-block, others downgrade to LIMIT.
  if (action === "approve") {
    if (report?.mint?.freezeAuthority || hasPermDel || score >= 30) {
      hardBlockReasons.push("Autonomous token approval blocked on mint with active freeze/delegate authority or elevated risk.");
    } else {
      warnings.push("Autonomous token approval carries unlimited spender risk — downgraded to LIMIT requiring human confirmation.");
    }
  }
  if (opts.txReport !== undefined && opts.txReport !== null) {
    if (typeof opts.txReport !== "object" || Array.isArray(opts.txReport)) {
      hardBlockReasons.push("Attached transaction firewall report must be a valid object.");
    } else {
      const txFindings = Array.isArray(opts.txReport.findings) ? opts.txReport.findings : null;
      let digestOk = typeof opts.txReport.firewallDigest === "string" && /^[0-9a-f]{64}$/.test(opts.txReport.firewallDigest);
      if (digestOk) {
        try {
          digestOk = computeFirewallDigest(opts.txReport) === opts.txReport.firewallDigest;
        } catch {
          digestOk = false;
        }
      }
      const hasBadDigest = !digestOk;
      const hasUnsafeFinding = !txFindings || txFindings.length > 0;
      const sim = opts.txReport.simulation;
      let hasSimMismatch = false;
      if (sim !== undefined && sim !== null) {
        if (typeof sim !== "object" || Array.isArray(sim)) {
          hasSimMismatch = true;
        } else {
          if (sim.executed !== undefined && typeof sim.executed !== "boolean") hasSimMismatch = true;
          if (sim.ok !== undefined && sim.ok !== true) hasSimMismatch = true;
          if (sim.err !== undefined && sim.err !== null) hasSimMismatch = true;
          const bd = sim.balanceDelta;
          if (bd !== undefined && bd !== null) {
            if (typeof bd !== "object" || Array.isArray(bd)) {
              hasSimMismatch = true;
            } else {
              if (sim.executed === false && bd.evaluated === true) hasSimMismatch = true;
              if (bd.mismatch !== undefined && bd.mismatch !== false) hasSimMismatch = true;
              const rawUnexpLoss = bd.unexplainedSolLossLamports;
              if (rawUnexpLoss !== undefined && rawUnexpLoss !== null) {
                const zeroOk = (typeof rawUnexpLoss === "number" && rawUnexpLoss === 0) ||
                  (typeof rawUnexpLoss === "string" && /^0+$/.test(rawUnexpLoss));
                if (!zeroOk) hasSimMismatch = true;
              }
            }
          }
        }
      }
      if (opts.txReport.verdict !== "SAFE" || opts.txReport.allowSign !== true || hasBadDigest || hasUnsafeFinding || hasSimMismatch) {
        const safeTxV = sanitizeUntrustedText(opts.txReport.verdict || "UNSAFE", 32);
        hardBlockReasons.push(`Attached transaction firewall failed strict verification (verdict=${safeTxV}, allowSign=${Boolean(opts.txReport.allowSign)}, digestOk=${!hasBadDigest}, simMismatch=${hasSimMismatch}).`);
      }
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
    if (hardBlockReasons.length === 0 && maxSafeTradeUsd <= 0) {
      hardBlockReasons.push(score >= 70 ? `Critical risk score (${score}/100) zeros safe trade budget.` : "Insufficient safe trade budget (maxSafeTradeUsd <= 0).");
    }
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
  const safeMint = sanitizeUntrustedText(mint, 64) || "unknown";
  const rawSlot = report?.telemetry?.rpcSlot;
  const slot = (typeof rawSlot === "number" && Number.isSafeInteger(rawSlot) && rawSlot >= 0) ? rawSlot : 0;
  const clusterVerdict = report?.walletClusters?.verdict || null;
  const telemetryNote =
    clusterVerdict === "UNAVAILABLE"
      ? "Wallet-cluster genesis tracing was UNAVAILABLE in this run (set SOLSCAN_API_KEY for live Solscan Pro L2 creator/cabal tracing; web app also includes SHA-256 verified L2 captures)."
      : null;

  const recommendedSessionPolicy = {
    mint: safeMint,
    maxAmountUsd: maxSafeTradeUsd,
    allowedActions: decision === "BLOCK" ? [] : action === "approve" ? ["transfer", "swap"] : [action],
    maxSlippageBps: decision === "ALLOW" ? 100 : 50,
    requireHumanApproval: decision !== "ALLOW",
    ttlSeconds: decision === "ALLOW" ? 900 : 300
  };
  const safeSymbol = (sanitizeUntrustedText(report?.identity?.symbol || "", 24).replace(/[^A-Za-z0-9._$-]/g, "").slice(0, 16)) || safeMint.slice(0, 6);
  const digestInput = canonicalJson({
    schema: "solscope.lazorkit-guard.v1",
    mint: safeMint,
    slot,
    preset: presetName,
    action,
    requestedAmountUsd,
    decision,
    maxSafeTradeUsd,
    hardBlockReasons,
    warnings,
    recommendedSessionPolicy,
    txFirewallDigest: opts?.txReport?.firewallDigest || null
  });
  const policyDigest = sha256Hex(digestInput);

  return {
    schema: "solscope.lazorkit-guard.v1",
    advisoryOnly: true,
    mockMode: Boolean(report?.mockMode),
    clusterProvenance: report?.walletClusters?.provenance ? deepSanitizeJsonStrings(report.walletClusters.provenance) : null,
    enforcementMode: "advisory-policy-packet",
    mint: safeMint,
    symbol: safeSymbol,
    untrustedFields: ["symbol"],
    untrustedMetadataFields: ["symbol"],
    trustBoundary: TRUST_BOUNDARY_NOTICE,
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
        : `Agent preset "${presetName}" escalated ${execVerdict.verdict} -> ${decision} due to stricter agent policy limits (${(decision === "BLOCK" ? hardBlockReasons.slice(0, 2) : warnings.slice(0, 2)).join("; ") || warnings.slice(0, 2).join("; ") || `requested ${requestedAmountUsd} > maxSafe ${maxSafeTradeUsd}`}).`,
    presetThresholds: {
      allowMaxScore: 29,
      limitMaxScore: policy.maxRiskScore ?? 49,
      blockMinScore: (policy.maxRiskScore ?? 49) + 1,
      minLiquidityUsd: policy.minLiquidityUsd ?? null,
      maxTransferFeeBps: policy.maxTransferFeeBps ?? null
    },
    riskScore: score,
    riskTier: tierFromScore(score),
    maxSafeTradeUsd,
    washVolumeStatus: KNOWN_WASH_STATUSES.has(wash?.status) ? wash.status : (sanitizeUntrustedText(String(wash?.status || "UNKNOWN"), 32) || "UNKNOWN"),
    telemetryNote,
    hardBlockReasons,
    warnings,
    recommendedSessionPolicy,
    policyDigest
  };
}
