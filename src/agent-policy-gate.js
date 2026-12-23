// SolScope v1.4.0 — Deterministic AI-Agent Signer Policy Gate.
//
// evaluateAgentPolicyGate(txReport, policyConfig, sessionState) turns a SolScope pre-sign firewall report into
// an ENFORCEABLE client-side signing decision: the agent's signer wrapper calls the gate and refuses to sign
// unless `allowSign === true`. Limits are evaluated in exact integer lamports.
//
// HONESTY CONTRACT (do not weaken):
//   - `advisoryOnly: true` + `enforcementMode: "client-signer-gate"` — enforcement happens in the client/agent
//     signer path that calls this gate. SolScope never holds keys and nothing here is enforced on-chain.
//   - The LazorKit policy spec exported by buildLazorKitPolicySpec() is an advisory policy PACKET
//     (`enforcementMode: "advisory-policy-packet"`, `onChainEnforcement: false`). It is NOT signed by a
//     LazorKit session key and makes no claim of on-chain LazorKit SDK enforcement.
//
// The browser mirrors this module line-for-line (`evaluateAgentPolicyGate` in docs/live-app.js); decisions,
// violation codes and the SHA-256 policyDigest are parity-tested in test/v14.test.js.

import { isValidSolanaAddress } from "./base58.js";
import { canonicalJson, sha256Hex } from "./canonical.js";

export const AGENT_POLICY_SCHEMA = "solscope.agent-policy-gate.v1";

export const DEFAULT_AGENT_POLICY = Object.freeze({
  maxSolPerTx: 1.0,
  dailySolCap: 5.0,
  minReserveFloorSol: 0.5,
  maxPriorityFeeLamports: 500000,
  blockUnknownPrograms: true,
  recipientAllowlist: Object.freeze([]),
  killSwitchActive: false
});

export class AgentPolicyInputError extends Error {
  constructor(message) {
    super(message);
    this.name = "AgentPolicyInputError";
  }
}

function solToLamports(sol) {
  return BigInt(Math.round(Number(sol) * 1e9));
}

function lamportsToSol(lamports) {
  const big = BigInt(lamports);
  const neg = big < 0n;
  const abs = neg ? -big : big;
  const n = Number(abs / 1_000_000_000n) + Number(abs % 1_000_000_000n) / 1e9;
  return neg ? -n : n;
}

function readNonNegative(obj, key, fallback) {
  if (obj[key] === undefined || obj[key] === null || obj[key] === "") return fallback;
  const n = Number(obj[key]);
  if (!Number.isFinite(n) || n < 0) throw new AgentPolicyInputError(`Invalid ${key} "${obj[key]}": must be a number >= 0`);
  return n;
}

/** Validate + normalize a (partial) policy config onto DEFAULT_AGENT_POLICY. Throws AgentPolicyInputError. */
export function normalizeAgentPolicy(policyConfig = {}) {
  const cfg = policyConfig && typeof policyConfig === "object" ? policyConfig : {};
  const rawList = cfg.recipientAllowlist === undefined || cfg.recipientAllowlist === null ? [] : cfg.recipientAllowlist;
  if (!Array.isArray(rawList)) throw new AgentPolicyInputError("recipientAllowlist must be an array of Base58 addresses");
  const allow = [];
  for (const a of rawList) {
    const addr = String(a || "").trim();
    if (!addr) continue;
    if (!isValidSolanaAddress(addr)) throw new AgentPolicyInputError(`recipientAllowlist contains an invalid Base58 address: "${addr.slice(0, 48)}"`);
    if (!allow.includes(addr)) allow.push(addr);
  }
  allow.sort();
  return {
    maxSolPerTx: readNonNegative(cfg, "maxSolPerTx", DEFAULT_AGENT_POLICY.maxSolPerTx),
    dailySolCap: readNonNegative(cfg, "dailySolCap", DEFAULT_AGENT_POLICY.dailySolCap),
    minReserveFloorSol: readNonNegative(cfg, "minReserveFloorSol", DEFAULT_AGENT_POLICY.minReserveFloorSol),
    maxPriorityFeeLamports: Math.floor(readNonNegative(cfg, "maxPriorityFeeLamports", DEFAULT_AGENT_POLICY.maxPriorityFeeLamports)),
    blockUnknownPrograms: cfg.blockUnknownPrograms === undefined ? DEFAULT_AGENT_POLICY.blockUnknownPrograms : Boolean(cfg.blockUnknownPrograms),
    recipientAllowlist: allow,
    killSwitchActive: Boolean(cfg.killSwitchActive)
  };
}

function shortAddr(a) {
  const s = String(a || "");
  return s.length > 12 ? `${s.slice(0, 6)}...${s.slice(-4)}` : s;
}

/**
 * Pure decision core shared verbatim with the browser. `policy` MUST already be normalized.
 * Returns everything except the SHA-256 digest (hashing is runtime-specific).
 */
export function evaluateAgentPolicyCore(txReport, policy, sessionState) {
  const session = sessionState && typeof sessionState === "object" ? sessionState : {};
  const spentNum = Number(session.spentTodaySol ?? 0);
  const spentLam = solToLamports(Number.isFinite(spentNum) && spentNum > 0 ? spentNum : 0);
  const balRaw = session.walletSolBalance;
  const hasBalance = balRaw !== undefined && balRaw !== null && balRaw !== "" && Number.isFinite(Number(balRaw)) && Number(balRaw) >= 0;
  const balanceLam = hasBalance ? solToLamports(Number(balRaw)) : null;

  const out = txReport && typeof txReport === "object" ? txReport.decodedOutflow || null : null;
  const firewallVerdict = txReport && typeof txReport === "object" ? String(txReport.verdict || "UNKNOWN") : "MISSING";
  const findingIds = [...new Set(((txReport && txReport.findings) || []).map((f) => f.id))].sort();
  const solOutLam = out ? BigInt(out.solOutLamports || "0") : 0n;
  const feeLam = out ? BigInt(out.signatureFeeLamports || "0") + BigInt(out.priorityFeeLamports || "0") : 0n;
  const projectedLam = spentLam + solOutLam;
  const capLam = solToLamports(policy.dailySolCap);

  const violations = [];
  const warnings = [];
  const notEvaluated = [];
  const deny = (code, rule, message, limit, actual) => violations.push({ code, rule, message, limit, actual });

  if (policy.killSwitchActive) {
    deny("KILL_SWITCH_ACTIVE", "killSwitchActive", "Emergency kill switch is ACTIVE — every signing request is denied until an operator resets it.", false, true);
  } else if (!txReport || typeof txReport !== "object") {
    deny("FIREWALL_REPORT_MISSING", "firewall", "No pre-sign firewall report supplied (fail-closed).", "report", null);
  } else {
    if (firewallVerdict === "DRAINER_BLOCK") {
      deny("FIREWALL_DRAINER_BLOCK", "firewall", `Pre-sign firewall verdict DRAINER_BLOCK (${findingIds.join(", ") || "no rule id"}).`, "SAFE", firewallVerdict);
    }
    if (!out) {
      deny("OUTFLOW_NOT_DECODED", "firewall", "Transaction outflow could not be decoded from wire bytes (fail-closed).", "decodedOutflow", null);
    } else {
      const maxTxLam = solToLamports(policy.maxSolPerTx);
      if (solOutLam > maxTxLam) {
        deny("MAX_SOL_PER_TX", "maxSolPerTx", `Transaction moves ${lamportsToSol(solOutLam)} SOL, above the ${policy.maxSolPerTx} SOL per-transaction limit.`, policy.maxSolPerTx, lamportsToSol(solOutLam));
      }
      if (projectedLam > capLam) {
        deny("DAILY_SOL_CAP_EXCEEDED", "dailySolCap", `Cumulative spend would reach ${lamportsToSol(projectedLam)} SOL (already ${lamportsToSol(spentLam)} SOL today), above the ${policy.dailySolCap} SOL daily cap.`, policy.dailySolCap, lamportsToSol(projectedLam));
      }
      if (balanceLam === null) {
        notEvaluated.push({ rule: "minReserveFloorSol", reason: "wallet_balance_unknown" });
      } else {
        const afterLam = balanceLam - solOutLam - feeLam;
        if (afterLam < solToLamports(policy.minReserveFloorSol)) {
          deny("RESERVE_FLOOR_BREACH", "minReserveFloorSol", `Wallet would be left with ${lamportsToSol(afterLam)} SOL, below the ${policy.minReserveFloorSol} SOL reserve floor.`, policy.minReserveFloorSol, lamportsToSol(afterLam));
        }
      }
      const prio = BigInt(out.priorityFeeLamports || "0");
      if (prio > BigInt(policy.maxPriorityFeeLamports)) {
        deny("MAX_PRIORITY_FEE", "maxPriorityFeeLamports", `Priority fee ${prio.toString()} lamports exceeds the ${policy.maxPriorityFeeLamports} lamport limit.`, policy.maxPriorityFeeLamports, Number(prio));
      }
      if (policy.blockUnknownPrograms && (out.unknownPrograms || []).length > 0) {
        deny("UNKNOWN_PROGRAM", "blockUnknownPrograms", `Transaction invokes ${out.unknownPrograms.length} non-allowlisted program(s): ${out.unknownPrograms.map(shortAddr).join(", ")}.`, 0, out.unknownPrograms.length);
      }
      if (policy.recipientAllowlist.length > 0) {
        const unlisted = (out.recipients || []).filter((r) => !policy.recipientAllowlist.includes(r));
        if (unlisted.length > 0) {
          deny("RECIPIENT_NOT_ALLOWLISTED", "recipientAllowlist", `Transfer recipient(s) not on the allowlist: ${unlisted.map(shortAddr).join(", ")}.`, policy.recipientAllowlist.length, unlisted.length);
        }
      }
    }
    if (violations.length === 0 && (firewallVerdict !== "SAFE" || txReport.allowSign !== true)) {
      warnings.push({ code: "FIREWALL_WARN", message: `Pre-sign firewall verdict ${firewallVerdict} (${findingIds.join(", ") || "no rule id"}) requires human review before signing.` });
    }
  }

  const decision = violations.length > 0 ? "DENY" : warnings.length > 0 ? "WARN" : "ALLOW";
  const allowSign = decision === "ALLOW";
  const remainingLam = capLam - (allowSign ? projectedLam : spentLam);
  return {
    decision,
    decisionLabel: decision === "DENY" ? "POLICY_DENY" : decision === "WARN" ? "POLICY_WARN" : "POLICY_ALLOW",
    allowSign,
    killSwitchActive: policy.killSwitchActive,
    violations,
    warnings,
    notEvaluated,
    firewallVerdict,
    firewallFindingIds: findingIds,
    txSolOut: lamportsToSol(solOutLam),
    txSolOutLamports: solOutLam.toString(),
    spentTodaySol: lamportsToSol(spentLam),
    projectedDailySpendSol: lamportsToSol(projectedLam),
    remainingDailySol: lamportsToSol(remainingLam > 0n ? remainingLam : 0n),
    walletSolBalance: balanceLam === null ? null : lamportsToSol(balanceLam),
    projectedWalletBalanceSol: balanceLam === null || !out ? null : lamportsToSol(balanceLam - solOutLam - feeLam),
    recipients: out ? [...(out.recipients || [])] : []
  };
}

/** Canonical digest input — identical in Node and browser so policyDigest is reproducible across runtimes. */
export function agentPolicyDigestInput(core, policy) {
  return {
    schema: AGENT_POLICY_SCHEMA,
    policy,
    decision: core.decision,
    violationCodes: core.violations.map((v) => v.code),
    firewallVerdict: core.firewallVerdict,
    firewallFindingIds: core.firewallFindingIds,
    txSolOutLamports: core.txSolOutLamports,
    spentTodaySol: core.spentTodaySol,
    walletSolBalance: core.walletSolBalance,
    recipients: core.recipients
  };
}

/**
 * Evaluate the Agent Signer Policy Gate.
 * @param {object} txReport      SolScope tx-firewall report (must carry `decodedOutflow`)
 * @param {object} [policyConfig] partial policy (see DEFAULT_AGENT_POLICY)
 * @param {object} [sessionState] { spentTodaySol?: number, walletSolBalance?: number }
 */
export function evaluateAgentPolicyGate(txReport, policyConfig = {}, sessionState = {}) {
  const policy = normalizeAgentPolicy(policyConfig);
  const core = evaluateAgentPolicyCore(txReport, policy, sessionState);
  const policyDigest = sha256Hex(canonicalJson(agentPolicyDigestInput(core, policy)));
  return {
    schema: AGENT_POLICY_SCHEMA,
    advisoryOnly: true,
    enforcementMode: "client-signer-gate",
    onChainEnforcement: false,
    decision: core.decision,
    decisionLabel: core.decisionLabel,
    allowSign: core.allowSign,
    killSwitchActive: core.killSwitchActive,
    violations: core.violations,
    warnings: core.warnings,
    notEvaluated: core.notEvaluated,
    firewallVerdict: core.firewallVerdict,
    firewallFindingIds: core.firewallFindingIds,
    txSolOut: core.txSolOut,
    spentTodaySol: core.spentTodaySol,
    projectedDailySpendSol: core.projectedDailySpendSol,
    remainingDailySol: core.remainingDailySol,
    walletSolBalance: core.walletSolBalance,
    projectedWalletBalanceSol: core.projectedWalletBalanceSol,
    recipients: core.recipients,
    policy,
    policyDigest
  };
}

/** Advance a session after a decision: only an ALLOWed (signed) transaction consumes daily budget. */
export function applyGateToSession(sessionState = {}, gate) {
  const spent = Number(sessionState.spentTodaySol ?? 0) || 0;
  const bal = sessionState.walletSolBalance;
  if (!gate || gate.allowSign !== true) return { ...sessionState, spentTodaySol: spent };
  const next = { ...sessionState, spentTodaySol: Math.round((spent + gate.txSolOut) * 1e9) / 1e9 };
  if (bal !== undefined && bal !== null && gate.projectedWalletBalanceSol !== null) next.walletSolBalance = gate.projectedWalletBalanceSol;
  return next;
}

/**
 * Advisory LazorKit policy packet for copy/paste into an agent wallet integration.
 * It documents intent; it is NOT an on-chain LazorKit policy and is NOT signed by a session key.
 */
export function buildLazorKitPolicySpec(policyConfig = {}) {
  const policy = normalizeAgentPolicy(policyConfig);
  const body = {
    schema: "solscope.lazorkit-policy-spec.v1",
    advisoryOnly: true,
    enforcementMode: "advisory-policy-packet",
    onChainEnforcement: false,
    sessionKeySigned: false,
    note: "Advisory policy packet generated by SolScope. Enforce it in your client/agent signer path (SolScope client-signer-gate); it is not an on-chain LazorKit policy and is not signed by a LazorKit session key.",
    limits: {
      maxSolPerTx: policy.maxSolPerTx,
      dailySolCap: policy.dailySolCap,
      minReserveFloorSol: policy.minReserveFloorSol,
      maxPriorityFeeLamports: policy.maxPriorityFeeLamports
    },
    blockUnknownPrograms: policy.blockUnknownPrograms,
    recipientAllowlist: policy.recipientAllowlist,
    killSwitchActive: policy.killSwitchActive
  };
  return { ...body, policyDigest: sha256Hex(canonicalJson(body)) };
}
