// CI/CD policy gate + GitHub-ready reporters (Markdown, SARIF 2.1.0, GitHub Actions Annotations).
// Policies are plain JSON (see solscope.policy.json). They are untrusted input: only whitelisted keys
// are read, every value is type-checked, and the sanitized policy lives on a null-prototype object.

import { RISK_FACTOR_CATALOG, deriveExecutionVerdict, resolveEffectiveTop10Pct, tierFromScore } from "./risk-engine.js";
import { REGULATED_RWA_MINTS, REGULATED_STABLECOIN_MINTS, classifyRegulatedIssuer } from "./core/risk-constants.js";
import {
  fmtBps,
  fmtPct,
  fmtUsd,
  getActiveFactors,
  getExtensionNames,
  getHookAuthority,
  getHookProgramId,
  getMintAddress,
  getRoundTripBps,
  getTransferFeeBps,
  hasExtensionTelemetry,
  isCanonicalWrappedSol,
  resolveTransferFeeBps,
  resolveTransferHookState,
  deepSanitizeJsonStrings,
  stripControlRoleTagsLinear,
  mdCode,
  mdEscape,
  num,
  sanitizeUntrustedText,
  summarizeReport
} from "./report-utils.js";

const VALID_TRANSFER_HOOK_LOADERS = new Set(["bpf-loader-upgradeable", "bpf-loader-2", "bpf-loader-1-deprecated"]);
import { INFORMATION_URI, VERSION } from "./version.js";

export const ALLOWED_POLICY_KEYS = Object.freeze([
  "name",
  "description",
  "maxRiskScore",
  "failOnFlags",
  "denyExtensions",
  "maxTransferFeeBps",
  "maxSlippageBps1k",
  "minLiquidityUsd",
  "maxTop10Pct",
  "maxEffectiveTop10Pct",
  "requireRevokedMint",
  "requireRevokedFreeze",
  "requireImmutableTransferHook",
  "blockExecutionHardBlocks",
  "maxExecutionVerdict",
  "maxSlippageBps10k"
]);

/** The eleven enforceable rules (the remaining allowed keys are descriptive metadata). */
export const POLICY_RULE_KEYS = Object.freeze(
  ALLOWED_POLICY_KEYS.filter((k) => k !== "name" && k !== "description")
);

const POLICY_SCHEMA = Object.freeze({
  name: { type: "string", maxLength: 200 },
  description: { type: "string", maxLength: 2000 },
  maxRiskScore: { type: "number", min: 0, max: 100 },
  failOnFlags: { type: "string[]" },
  denyExtensions: { type: "string[]" },
  maxTransferFeeBps: { type: "number", min: 0, max: 10000 },
  maxSlippageBps1k: { type: "number", min: 0, max: 10000 },
  minLiquidityUsd: { type: "number", min: 0, max: Number.MAX_SAFE_INTEGER },
  maxTop10Pct: { type: "number", min: 0, max: 100 },
  maxEffectiveTop10Pct: { type: "number", min: 0, max: 100 },
  requireRevokedMint: { type: "boolean" },
  requireRevokedFreeze: { type: "boolean" },
  requireImmutableTransferHook: { type: "boolean" },
  blockExecutionHardBlocks: { type: "boolean" },
  maxExecutionVerdict: { type: "enum", values: ["ALLOW", "LIMIT"] },
  maxSlippageBps10k: { type: "number", min: 0, max: 10000 }
});

export const POLICY_PRESET_NAMES = Object.freeze([
  "strict-listing",
  "defi-collateral",
  "regulated-stable",
  "agent-wallet"
]);

export const POLICY_PRESETS = Object.freeze({
  "strict-listing": Object.freeze({
    name: "Strict Token Listing Gate",
    description: "Balanced guardrails for DEX/wallet token listings.",
    maxRiskScore: 45,
    failOnFlags: Object.freeze([
      "t22-permanent-delegate",
      "t22-non-transferable",
      "t22-paused",
      "t22-default-frozen",
      "t22-transfer-hook-upgradeable",
      "t22-transfer-hook-untrusted",
      "t22-transfer-fee-pending-increase",
      "t22-malformed-extension",
      "liquidity-none"
    ]),
    denyExtensions: Object.freeze([
      "PermanentDelegate",
      "NonTransferable",
      "Pausable",
      "DefaultAccountState"
    ]),
    maxTransferFeeBps: 50,
    maxSlippageBps1k: 150,
    minLiquidityUsd: 100000,
    maxEffectiveTop10Pct: 65,
    requireImmutableTransferHook: true,
    blockExecutionHardBlocks: true
  }),
  "defi-collateral": Object.freeze({
    name: "Permissionless DeFi Collateral Gate",
    description: "Strict non-custodial collateral rules (use regulated-stable for USDC/PYUSD).",
    maxRiskScore: 35,
    failOnFlags: Object.freeze([
      "t22-permanent-delegate",
      "t22-non-transferable",
      "t22-paused",
      "t22-default-frozen",
      "t22-transfer-hook-upgradeable",
      "t22-transfer-hook-untrusted",
      "t22-transfer-fee-pending-increase",
      "t22-scaled-ui-pending-change",
      "t22-malformed-extension",
      "liquidity-none"
    ]),
    denyExtensions: Object.freeze([
      "PermanentDelegate",
      "NonTransferable",
      "Pausable",
      "TransferHook",
      "ScaledUiAmount",
      "DefaultAccountState",
      "ConfidentialTransferMint",
      "ConfidentialMintBurn",
      "PermissionedBurn"
    ]),
    maxTransferFeeBps: 0,
    maxSlippageBps1k: 100,
    minLiquidityUsd: 500000,
    maxEffectiveTop10Pct: 55,
    requireRevokedMint: true,
    requireRevokedFreeze: true,
    requireImmutableTransferHook: true,
    blockExecutionHardBlocks: true
  }),
  "regulated-stable": Object.freeze({
    name: "Regulated Stablecoin Integration Gate",
    description:
      "Allows issuer mint/freeze/delegate controls while enforcing deep liquidity and zero transfer fees (passes USDC/PYUSD).",
    maxRiskScore: 49,
    failOnFlags: Object.freeze([
      "t22-non-transferable",
      "t22-paused",
      "t22-default-frozen",
      "t22-transfer-hook-upgradeable",
      "t22-transfer-hook-untrusted",
      "t22-transfer-fee-pending-increase",
      "t22-malformed-extension",
      "liquidity-none"
    ]),
    denyExtensions: Object.freeze(["NonTransferable", "Pausable", "ScaledUiAmount"]),
    maxTransferFeeBps: 0,
    maxSlippageBps1k: 50,
    minLiquidityUsd: 1000000,
    requireImmutableTransferHook: true,
    blockExecutionHardBlocks: true
  }),
  "agent-wallet": Object.freeze({
    name: "Autonomous AI Agent Wallet Gate (LazorKit)",
    description:
      "Unified pre-execution guardrails aligned 1:1 with SolScope Browser/CLI Trade Ticket (ALLOW <30, LIMIT 30-49, BLOCK >=50 or hard-block).",
    maxRiskScore: 49,
    failOnFlags: Object.freeze([
      "t22-permanent-delegate",
      "t22-non-transferable",
      "t22-paused",
      "t22-default-frozen",
      "t22-transfer-hook-upgradeable",
      "t22-transfer-hook-untrusted",
      "t22-transfer-fee-pending-increase",
      "t22-malformed-extension",
      "liquidity-none"
    ]),
    denyExtensions: Object.freeze([
      "PermanentDelegate",
      "NonTransferable",
      "Pausable",
      "DefaultAccountState"
    ]),
    maxTransferFeeBps: 50,
    maxSlippageBps1k: 120,
    minLiquidityUsd: 15000,
    maxEffectiveTop10Pct: 60,
    requireImmutableTransferHook: true,
    blockExecutionHardBlocks: true
  })
});

const MAX_LIST_ITEMS = 64;
const MAX_ITEM_LENGTH = 64;

export class PolicyValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = "PolicyValidationError";
  }
}

export function getPolicyPreset(name) {
  if (typeof name !== "string" || !Object.hasOwn(POLICY_PRESETS, name)) {
    throw new PolicyValidationError(
      `Unknown policy preset "${name}". Valid presets: ${POLICY_PRESET_NAMES.join(", ")}`
    );
  }
  return structuredClone(POLICY_PRESETS[name]);
}

export function listPolicyPresets() {
  return POLICY_PRESET_NAMES.map((id) => ({
    id,
    name: POLICY_PRESETS[id].name,
    description: POLICY_PRESETS[id].description,
    policy: structuredClone(POLICY_PRESETS[id])
  }));
}

/** `T22_PERMANENT_DELEGATE` and ` t22-permanent-delegate ` both become `t22-permanent-delegate`. */
export function normalizeFactorId(id) {
  return String(id ?? "").trim().toLowerCase().replace(/_/g, "-");
}

/** Case- and separator-insensitive extension key: `TransferHook`, `transfer_hook`, `TRANSFER-HOOK` all match. */
export function normalizeExtensionName(name) {
  return String(name ?? "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");
}

function isPlainObject(v) {
  if (v === null || typeof v !== "object" || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === null || proto === Object.prototype;
}

/** Keys present on a raw policy that will be ignored (unknown keys, `__proto__`, `constructor`, `prototype`). */
export function listRejectedPolicyKeys(rawObj) {
  if (!isPlainObject(rawObj)) return [];
  return Object.keys(rawObj).filter((k) => !ALLOWED_POLICY_KEYS.includes(k));
}

/**
 * Validate and sanitize an untrusted policy object.
 * Unknown and prototype-polluting keys are stripped; a wrong type or out-of-range value throws PolicyValidationError.
 * @returns {object} null-prototype policy containing only whitelisted, validated keys
 */
export function parsePolicyObject(rawObj) {
  const policy = Object.create(null);
  if (rawObj === undefined || rawObj === null) return policy;
  if (!isPlainObject(rawObj)) {
    throw new PolicyValidationError("Policy must be a JSON object");
  }

  for (const key of ALLOWED_POLICY_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(rawObj, key)) continue;
    const value = rawObj[key];
    if (value === undefined) continue;
    if (value === null) {
      throw new PolicyValidationError(`Policy "${key}" cannot be null (omit the key to disable a rule)`);
    }
    const spec = POLICY_SCHEMA[key];

    if (spec.type === "number") {
      if (typeof value !== "number" || !Number.isFinite(value) || value < spec.min || value > spec.max) {
        throw new PolicyValidationError(`Policy "${key}" must be a number between ${spec.min} and ${spec.max}`);
      }
      policy[key] = value;
    } else if (spec.type === "boolean") {
      if (typeof value !== "boolean") {
        throw new PolicyValidationError(`Policy "${key}" must be true or false`);
      }
      policy[key] = value;
    } else if (spec.type === "enum") {
      if (typeof value !== "string" || !spec.values.includes(value)) {
        throw new PolicyValidationError(`Policy "${key}" must be one of: ${spec.values.join(", ")}`);
      }
      policy[key] = value;
    } else if (spec.type === "string") {
      if (typeof value !== "string" || value.length > spec.maxLength) {
        throw new PolicyValidationError(`Policy "${key}" must be a string of at most ${spec.maxLength} characters`);
      }
      policy[key] = value;
    } else {
      if (!Array.isArray(value) || value.length > MAX_LIST_ITEMS) {
        throw new PolicyValidationError(`Policy "${key}" must be an array of at most ${MAX_LIST_ITEMS} strings`);
      }
      const seen = new Set();
      const out = [];
      for (const item of value) {
        if (typeof item !== "string" || !item.trim() || item.length > MAX_ITEM_LENGTH) {
          throw new PolicyValidationError(`Policy "${key}" entries must be non-empty strings (max ${MAX_ITEM_LENGTH} chars)`);
        }
        const clean = key === "failOnFlags" ? normalizeFactorId(item) : item.trim();
        const dedupeKey = key === "failOnFlags" ? clean : normalizeExtensionName(clean);
        if (seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);
        out.push(clean);
      }
      policy[key] = out;
    }
  }
  return policy;
}

/** True when the policy contains at least one enforceable (non-no-op) rule. */
export function hasPolicyRules(policy) {
  const p = parsePolicyObject(policy);
  return POLICY_RULE_KEYS.some((k) => {
    if (!(k in p)) return false;
    const v = p[k];
    if (Array.isArray(v)) return v.length > 0;
    if (typeof v === "boolean") return v === true;
    return v !== undefined && v !== null;
  });
}

/** Linear-time O(N*M) wildcard matcher with zero ReDoS backtracking risk. */
function globMatchLinear(pattern, text) {
  const p = pattern.replace(/\*+/g, "*");
  let pi = 0;
  let ti = 0;
  let starIdx = -1;
  let matchIdx = 0;
  while (ti < text.length) {
    if (pi < p.length && p[pi] === text[ti]) {
      pi += 1;
      ti += 1;
    } else if (pi < p.length && p[pi] === "*") {
      starIdx = pi;
      matchIdx = ti;
      pi += 1;
    } else if (starIdx !== -1) {
      pi = starIdx + 1;
      matchIdx += 1;
      ti = matchIdx;
    } else {
      return false;
    }
  }
  while (pi < p.length && p[pi] === "*") pi += 1;
  return pi === p.length;
}

function flagMatcher(flag) {
  if (!flag.includes("*")) return (factor) => normalizeFactorId(factor.id) === flag;
  // Wildcards (`t22-*`, `liquidity-*`, `volume-*`) match any active risk factor (points > 0 OR medium/high/critical severity).
  return (factor) => {
    const sev = typeof factor.severity === "string" ? factor.severity.toLowerCase() : "";
    const active = num(factor.points) > 0 || sev === "medium" || sev === "high" || sev === "critical";
    return active && globMatchLinear(flag, normalizeFactorId(factor.id));
  };
}

/**
 * Evaluate a report against a policy.
 */
export function evaluatePolicy(report, policy) {
  const p = parsePolicyObject(policy);
  const violations = [];
  const skipped = [];
  const rulesEvaluated = POLICY_RULE_KEYS.filter((k) => k in p);

  const addViolation = (rule, expected, actual, message, subject) => {
    const v = { rule, severity: "error", expected, actual, message };
    if (subject) v.subject = subject;
    violations.push(v);
  };

  const mint = report?.mint && typeof report.mint === "object" ? report.mint : null;
  const hasFactors = Array.isArray(report?.risk?.factors);
  const factors = hasFactors
    ? report.risk.factors.filter((f) => f && typeof f.id === "string")
    : [];
  const isWsol = isCanonicalWrappedSol(report);
  const hasExtTelemetry = hasExtensionTelemetry(report);

  if ("maxRiskScore" in p) {
    const score = num(report?.risk?.score);
    if (score === null || score < 0 || score > 100) {
      addViolation("maxRiskScore", `<= ${p.maxRiskScore}`, score, "Risk score is missing or out of valid [0, 100] range (fail-closed).");
    } else if (score > p.maxRiskScore) {
      addViolation("maxRiskScore", `<= ${p.maxRiskScore}`, score, `Risk score ${score}/100 exceeds the maximum of ${p.maxRiskScore}.`);
    }
  }

  if ("failOnFlags" in p) {
    if (!hasFactors && p.failOnFlags.length > 0) {
      addViolation("failOnFlags", "risk.factors[] present", null, "Risk factors array is missing from the report (fail-closed).");
    } else {
      const hit = new Set();
      for (const flag of p.failOnFlags) {
        const matches = flagMatcher(flag);
        for (const f of factors) {
          if (!matches(f) || hit.has(f.id)) continue;
          hit.add(f.id);
          addViolation(
            "failOnFlags",
            `absent: ${flag}`,
            f.id,
            `Blocked risk factor "${f.id}" is present${f.title ? `: ${f.title}` : ""}${num(f.points) > 0 ? ` (+${f.points} pts)` : ""}.`,
            f.id
          );
        }
      }
    }
  }

  if ("denyExtensions" in p) {
    if (!hasExtTelemetry && p.denyExtensions.length > 0) {
      addViolation("denyExtensions", "mint extension telemetry present", null, "Token-2022 extension telemetry is missing from the report (fail-closed).");
    } else {
      const present = getExtensionNames(report);
      for (const denied of p.denyExtensions) {
        const key = normalizeExtensionName(denied);
        const found = present.find((n) => normalizeExtensionName(n) === key);
        if (found) {
          addViolation("denyExtensions", `absent: ${denied}`, found, `Denied Token-2022 extension "${found}" is present on the mint.`, found);
        }
      }
    }
  }

  if ("maxTransferFeeBps" in p) {
    const rawExts = Array.isArray(mint?.extensions) ? mint.extensions : [];
    const malformedFeeExt = rawExts.some((e) => e && typeof e === "object" && (e.name === "TransferFeeConfig" || e.typeId === 1) && Boolean(e.decodeError));
    const bps = malformedFeeExt ? null : resolveTransferFeeBps(report);
    if (bps === null) {
      addViolation("maxTransferFeeBps", `<= ${p.maxTransferFeeBps}`, null, "Transfer fee telemetry is missing or undecodable from the report (fail-closed).");
    } else if (bps > p.maxTransferFeeBps) {
      addViolation("maxTransferFeeBps", `<= ${p.maxTransferFeeBps}`, bps, `Transfer fee of ${bps} bps exceeds the maximum of ${p.maxTransferFeeBps} bps.`);
    }
  }

  if ("maxSlippageBps1k" in p) {
    const rt = getRoundTripBps(report, 1000);
    if (!rt) {
      addViolation(
        "maxSlippageBps1k",
        `<= ${p.maxSlippageBps1k}`,
        null,
        "No $1,000 round-trip estimate is available (no live quote and no pool depth), so the token cannot be shown to trade within the limit."
      );
    } else if (rt.bps > p.maxSlippageBps1k) {
      addViolation(
        "maxSlippageBps1k",
        `<= ${p.maxSlippageBps1k}`,
        rt.bps,
        `$1,000 round-trip cost of ${rt.bps.toFixed(1)} bps (${rt.source}) exceeds the maximum of ${p.maxSlippageBps1k} bps.`
      );
    }
  }

  if ("maxSlippageBps10k" in p) {
    const rt10 = getRoundTripBps(report, 10000);
    if (!rt10) {
      addViolation(
        "maxSlippageBps10k",
        `<= ${p.maxSlippageBps10k}`,
        null,
        "No $10,000 round-trip estimate is available (no live quote and no pool depth), so the token cannot be shown to trade within the limit."
      );
    } else if (rt10.bps > p.maxSlippageBps10k) {
      addViolation(
        "maxSlippageBps10k",
        `<= ${p.maxSlippageBps10k}`,
        rt10.bps,
        `$10,000 round-trip cost of ${rt10.bps.toFixed(1)} bps (${rt10.source}) exceeds the maximum of ${p.maxSlippageBps10k} bps.`
      );
    }
  }

  if ("minLiquidityUsd" in p) {
    const totalLiq = num(report?.pools?.totalLiquidityUsd);
    const topLiq = num(report?.pools?.topPoolLiquidityUsd);
    const liq = topLiq !== null && totalLiq !== null ? Math.min(totalLiq, topLiq) : (topLiq ?? totalLiq ?? 0);
    if (liq < p.minLiquidityUsd) {
      addViolation("minLiquidityUsd", `>= ${p.minLiquidityUsd}`, liq, `Effective top-pool DEX liquidity ${fmtUsd(liq)} is below the minimum of ${fmtUsd(p.minLiquidityUsd)}.`);
    }
  }

  if ("maxTop10Pct" in p) {
    const rawPct = num(report?.holders?.top10Pct);
    const rawOwner = num(report?.holders?.ownerTop10Pct);
    const validPctVal = (v) => (v !== null && v >= 0 && v <= 105 ? Math.min(100, v) : null);
    const pct = validPctVal(rawPct);
    const ownerPct = validPctVal(rawOwner);
    const ownerInvalid = report?.holders?.ownerTop10Pct !== undefined && report?.holders?.ownerTop10Pct !== null && ownerPct === null;
    if (pct === null || ownerInvalid) {
      if (isWsol) {
        skipped.push({
          rule: "maxTop10Pct",
          reason: "Top-10 holder concentration is not applicable to canonical native Wrapped SOL (WSOL)."
        });
      } else {
        addViolation("maxTop10Pct", `<= ${p.maxTop10Pct}`, ownerInvalid ? rawOwner : rawPct, (ownerInvalid || rawPct !== null) ? `Top-10 holder concentration (${ownerInvalid ? rawOwner : rawPct}%) is outside valid [0, 100] bounds (fail-closed).` : "Top-10 holder concentration telemetry is missing from the report (fail-closed).");
      }
    } else {
      const effMaxTop10 = ownerPct !== null ? Math.max(pct, ownerPct) : pct;
      if (effMaxTop10 > p.maxTop10Pct) {
        addViolation("maxTop10Pct", `<= ${p.maxTop10Pct}`, effMaxTop10, `Top-10 holders control ${effMaxTop10.toFixed(2)}% of supply, above the maximum of ${p.maxTop10Pct}%.`);
      }
    }
  }

  if ("maxEffectiveTop10Pct" in p) {
    const ownerTop10 = num(report?.holders?.ownerTop10Pct);
    const effPct = num(report?.holders?.effectiveTop10Pct);
    const verifiedVaultCount = num(report?.holders?.verifiedProtocolVaultCount) ?? 0;
    const validOwnerTop10 = ownerTop10 !== null && ownerTop10 >= 0 && ownerTop10 <= 105;
    const pct = resolveEffectiveTop10Pct(report?.holders);
    if (pct === null) {
      if (isWsol) {
        skipped.push({
          rule: "maxEffectiveTop10Pct",
          reason: "Effective non-protocol Top-10 holder concentration is not applicable to canonical native Wrapped SOL (WSOL)."
        });
      } else {
        addViolation(
          "maxEffectiveTop10Pct",
          `<= ${p.maxEffectiveTop10Pct}`,
          null,
          "Holder concentration telemetry (ownerTop10Pct / effectiveTop10Pct / top10Pct) is missing or out of bounds (fail-closed)."
        );
      }
    } else if (pct > p.maxEffectiveTop10Pct) {
      const labelSrc = validOwnerTop10 ? "Owner-normalized" : (effPct !== null && effPct >= 0 && effPct <= 105 && verifiedVaultCount > 0 ? "Effective non-protocol" : "Raw fallback");
      addViolation(
        "maxEffectiveTop10Pct",
        `<= ${p.maxEffectiveTop10Pct}`,
        pct,
        `${labelSrc} Top-10 concentration is ${pct.toFixed(2)}%, above the maximum of ${p.maxEffectiveTop10Pct}%.`
      );
    }
  }

  if (p.requireRevokedMint === true) {
    if (!mint || !Object.hasOwn(mint, "mintAuthority") || mint.mintAuthority === undefined) {
      addViolation("requireRevokedMint", null, "unavailable", "Mint authority field is missing from the report (fail-closed).");
    } else if (mint.mintAuthority !== null) {
      addViolation("requireRevokedMint", null, mint.mintAuthority, `Mint authority is still active (${mint.mintAuthority}).`);
    }
  }

  if (p.requireRevokedFreeze === true) {
    if (!mint || !Object.hasOwn(mint, "freezeAuthority") || mint.freezeAuthority === undefined) {
      addViolation("requireRevokedFreeze", null, "unavailable", "Freeze authority field is missing from the report (fail-closed).");
    } else if (mint.freezeAuthority !== null) {
      addViolation("requireRevokedFreeze", null, mint.freezeAuthority, `Freeze authority is still active (${mint.freezeAuthority}).`);
    }
  }

  if (p.requireImmutableTransferHook === true) {
    const rawExts = Array.isArray(mint?.extensions) ? mint.extensions : [];
    const malformedHookExt = rawExts.some((e) => e && typeof e === "object" && (e.name === "TransferHook" || e.typeId === 14) && Boolean(e.decodeError));
    const hookState = resolveTransferHookState(report);
    if (!hasExtTelemetry || malformedHookExt || hookState.status === "missing-telemetry") {
      addViolation("requireImmutableTransferHook", "immutable", "unavailable", "Token-2022 TransferHook extension telemetry is missing or malformed (fail-closed).");
    } else {
      const hookId = hookState.programId || getHookProgramId(report);
      const hook = report?.transferHookProgram;
      const hookAuthority = hookState.authority ?? getHookAuthority(report);
      const mintAddr = getMintAddress(report);
      const isRegulatedDormantHook = Boolean(classifyRegulatedIssuer(report?.mint || { mint: mintAddr }, { jupiterMeta: report?.jupiterMeta }).isRegulatedIssuer);
      if (hookAuthority != null && !hookId && !isRegulatedDormantHook) {
        addViolation(
          "requireImmutableTransferHook",
          "immutable",
          "mutable-authority",
          `Dormant Token-2022 TransferHook extension retains mutable authority ${hookAuthority} that can set an arbitrary hook program.`
        );
      } else if (hookId) {
        if (!hook || typeof hook !== "object" || Boolean(hook.error)) {
          addViolation(
            "requireImmutableTransferHook",
            "immutable",
            "unverified",
            `Transfer hook program ${hookId} could not be verified as immutable${hook?.error ? ` (${hook.error})` : ""}.`
          );
        } else if (hook.programId && hook.programId !== hookId) {
          addViolation(
            "requireImmutableTransferHook",
            "immutable",
            "program-mismatch",
            `Transfer hook program metadata (${hook.programId}) does not match mint hook program ${hookId}.`
          );
        } else if (hook.executable !== true) {
          addViolation(
            "requireImmutableTransferHook",
            "immutable",
            "not-executable",
            `Transfer hook program ${hookId} is not executable (executable=${String(hook.executable)}).`
          );
        } else if (hook.loaderType && !VALID_TRANSFER_HOOK_LOADERS.has(hook.loaderType)) {
          addViolation(
            "requireImmutableTransferHook",
            "immutable",
            "invalid-loader",
            `Transfer hook program ${hookId} uses non-BPF loader "${hook.loaderType}" (fail-closed).`
          );
        } else if (hook.immutable !== true || hook.isUpgradeable === true || hook.upgradeAuthority != null) {
          const upgradeable = hook.immutable === false || hook.isUpgradeable === true || hook.upgradeAuthority != null;
          addViolation(
            "requireImmutableTransferHook",
            "immutable",
            upgradeable ? "upgradeable" : "unverified",
            upgradeable
              ? `Transfer hook program ${hookId} is upgradeable (authority ${hook.upgradeAuthority ?? "unknown"}).`
              : `Transfer hook program ${hookId} could not be verified as immutable.`
          );
        } else if (hookAuthority != null) {
          addViolation(
            "requireImmutableTransferHook",
            "immutable",
            "mutable-authority",
            `Transfer hook program ${hookId} has mutable extension authority ${hookAuthority} that can replace the hook program ID.`
          );
        }
      }
    }
  }

  if (p.blockExecutionHardBlocks === true || "maxExecutionVerdict" in p) {
    const rawScore = num(report?.risk?.score);
    const hasValidScore = rawScore !== null && rawScore >= 0 && rawScore <= 100;
    const hasMintObj = Boolean(mint && !Array.isArray(mint));
    const hasMintAuthorities = isWsol || Boolean(hasMintObj && Object.hasOwn(mint, "mintAuthority") && mint.mintAuthority !== undefined && Object.hasOwn(mint, "freezeAuthority") && mint.freezeAuthority !== undefined);
    const pObj = report?.pools;
    const noNegPoolField = pObj && typeof pObj === "object" && !Array.isArray(pObj) &&
      (pObj.poolCount === undefined || pObj.poolCount === null || (num(pObj.poolCount) !== null && num(pObj.poolCount) >= 0)) &&
      (pObj.totalLiquidityUsd === undefined || pObj.totalLiquidityUsd === null || (num(pObj.totalLiquidityUsd) !== null && num(pObj.totalLiquidityUsd) >= 0)) &&
      (pObj.topPoolLiquidityUsd === undefined || pObj.topPoolLiquidityUsd === null || (num(pObj.topPoolLiquidityUsd) !== null && num(pObj.topPoolLiquidityUsd) >= 0));
    const hasPoolsObj = isWsol || Boolean(
      noNegPoolField &&
      !pObj.error && !pObj.unavailable &&
      ((num(pObj.poolCount) !== null && num(pObj.poolCount) >= 0) ||
        (num(pObj.totalLiquidityUsd) !== null && num(pObj.totalLiquidityUsd) >= 0) ||
        (num(pObj.topPoolLiquidityUsd) !== null && num(pObj.topPoolLiquidityUsd) >= 0))
    );
    if (!hasMintObj || !hasMintAuthorities || !hasExtTelemetry || !hasValidScore || !hasPoolsObj) {
      const missingParts = [];
      if (!hasMintObj) missingParts.push("mint");
      if (!hasMintAuthorities) missingParts.push("mintAuthority/freezeAuthority");
      if (!hasExtTelemetry) missingParts.push("mint extensions");
      if (!hasValidScore) missingParts.push("valid risk.score");
      if (!hasPoolsObj) missingParts.push("pools");
      const detail = `Required execution telemetry missing (${missingParts.join(", ")}) — failing closed.`;
      if (p.blockExecutionHardBlocks === true) {
        addViolation("blockExecutionHardBlocks", "complete telemetry + no hard-blocks", "missing-telemetry", detail, "missing-telemetry");
      }
      if ("maxExecutionVerdict" in p) {
        addViolation("maxExecutionVerdict", `<= ${p.maxExecutionVerdict}`, "BLOCK", detail);
      }
    } else {
      const effJupiterMeta = report?.jupiterMeta ?? (report?.risk?.jupiterVerified ? { isVerified: true } : null);
      const exec = deriveExecutionVerdict({
        risk: report?.risk,
        mintInfo: report?.mint,
        walletClusters: report?.walletClusters,
        transferHookProgram: report?.transferHookProgram,
        lpSafety: report?.lpSafety,
        pools: report?.pools,
        holders: report?.holders,
        slippage: report?.slippage,
        jupiterMeta: effJupiterMeta
      });
      if (p.blockExecutionHardBlocks === true && Array.isArray(exec.hardBlocks) && exec.hardBlocks.length > 0) {
        for (const hb of exec.hardBlocks) {
          addViolation(
            "blockExecutionHardBlocks",
            "no execution hard-blocks",
            hb,
            `Execution risk engine hard-block "${hb}" is active.`,
            hb
          );
        }
      }
      if ("maxExecutionVerdict" in p) {
        const rank = { ALLOW: 0, LIMIT: 1, BLOCK: 2 };
        const maxRank = rank[p.maxExecutionVerdict] ?? 0;
        const curRank = rank[exec.verdict] ?? 2;
        if (curRank > maxRank) {
          addViolation(
            "maxExecutionVerdict",
            `<= ${p.maxExecutionVerdict}`,
            exec.verdict,
            `Execution verdict ${exec.verdict} exceeds policy maximum ${p.maxExecutionVerdict}.`
          );
        }
      }
    }
  }

  const passed = violations.length === 0;
  const s = summarizeReport(report);
  const safeLabelName = sanitizeUntrustedText(String(s.symbol ?? s.mint ?? "token"), 64) || "token";
  const safeTier = s.riskTier ? sanitizeUntrustedText(String(s.riskTier), 32) : "";
  const label = `${safeLabelName} (risk ${s.riskScore ?? "?"}/100${safeTier ? ` ${safeTier}` : ""})`;
  const rulesText = `${rulesEvaluated.length} rule${rulesEvaluated.length === 1 ? "" : "s"}`;
  const cleanViolations = violations.map((v) => ({
    ...v,
    expected: typeof v.expected === "string" ? sanitizeUntrustedText(v.expected, 160) : deepSanitizeJsonStrings(v.expected),
    actual: typeof v.actual === "string" ? sanitizeUntrustedText(v.actual, 160) : deepSanitizeJsonStrings(v.actual),
    message: sanitizeUntrustedText(String(v.message ?? ""), 320),
    ...(v.subject !== undefined ? { subject: sanitizeUntrustedText(String(v.subject), 80) } : {})
  }));
  const summary = sanitizeUntrustedText(
    passed
      ? `PASS — ${label} satisfies ${rulesText}${skipped.length ? `; ${skipped.length} could not be checked` : ""}`
      : `FAIL — ${label} has ${cleanViolations.length} policy violation${cleanViolations.length === 1 ? "" : "s"}: ${[...new Set(cleanViolations.map((v) => v.rule))].join(", ")}`,
    360
  );

  return { passed, exitCode: passed ? 0 : 2, violations: cleanViolations, skipped, rulesEvaluated, summary };
}

// ---------------------------------------------------------------------------------------------
// Markdown reporter
// ---------------------------------------------------------------------------------------------

function authorityCell(value) {
  if (value === undefined) return "Unverified";
  if (value === null) return "Revoked";
  return typeof value === "string" && value.trim() ? `ACTIVE ${mdCode(value)}` : "Unverified";
}

/**
 * GitHub PR-ready Markdown summary of a report (plus the policy verdict when one was evaluated).
 */
export function formatMarkdownReport(report, policyResult) {
  const s = summarizeReport(report);
  const lines = [];
  lines.push(`## SolScope — ${mdEscape(s.symbol ?? "Unknown")}${s.name ? ` (${mdEscape(s.name)})` : ""}`);
  lines.push("");

  if (policyResult) {
    lines.push(
      policyResult.passed
        ? `> ✅ **Policy: PASS** — ${policyResult.rulesEvaluated?.length ?? 0} rule(s) checked`
        : `> ❌ **Policy: FAIL** — ${policyResult.violations.length} violation(s)`
    );
    lines.push("");
  }

  lines.push(`Mint: ${mdCode(s.mint)}`);
  lines.push("");
  lines.push("| Metric | Value |");
  lines.push("|---|---|");
  lines.push(`| Risk score | **${s.riskScore ?? "N/A"}/100** (${mdEscape(s.riskTier ?? "N/A")}) |`);
  lines.push(`| Standard | ${mdEscape(s.tokenStandard ?? "N/A")} |`);
  lines.push(`| Mint authority | ${authorityCell(s.mintAuthority)} |`);
  lines.push(`| Freeze authority | ${authorityCell(s.freezeAuthority)} |`);
  if (s.extensionNames.length > 0) {
    lines.push(`| Token-2022 extensions | ${s.extensionNames.map((n) => mdEscape(n)).join(", ")} |`);
    lines.push(`| Transfer fee | ${s.transferFeeBps} bps |`);
  }
  if (s.transferHook) {
    const state =
      s.transferHook.immutable === true
        ? "IMMUTABLE"
        : s.transferHook.immutable === false
          ? "UPGRADEABLE"
          : "UNVERIFIED";
    lines.push(`| Transfer hook | ${mdCode(s.transferHook.programId)} — **${state}** |`);
  }
  if (s.scaledUiAmount) {
    lines.push(
      `| Scaled UI amount | multiplier ${mdEscape(s.scaledUiAmount.multiplier)}×, authority ${s.scaledUiAmount.authority ? mdCode(s.scaledUiAmount.authority) : "none"} |`
    );
  }
  lines.push(`| Total DEX liquidity | ${fmtUsd(s.totalLiquidityUsd)} |`);
  lines.push(`| Top-10 holders | ${fmtPct(s.top10Pct)} |`);
  if (s.ownerTop10Pct !== null && s.ownerTop10Pct !== undefined) {
    lines.push(`| Owner-normalized Top-10 | ${fmtPct(s.ownerTop10Pct)} |`);
  }
  if (s.effectiveTop10Pct !== null) {
    lines.push(`| Effective non-protocol Top-10 | ${fmtPct(s.effectiveTop10Pct)} |`);
  }
  lines.push(`| $1K round trip | ${fmtBps(s.roundTrip1kBps)}${s.roundTrip1kSource ? ` (${s.roundTrip1kSource})` : ""} |`);
  lines.push(`| $10K round trip | ${fmtBps(s.roundTrip10kBps)} |`);

  const active = getActiveFactors(report);
  lines.push("");
  lines.push(`### Active risk factors (${active.length})`);
  lines.push("");
  if (active.length === 0) {
    lines.push("None.");
  } else {
    lines.push("| Points | Severity | ID | Finding |");
    lines.push("|---:|---|---|---|");
    for (const f of active) {
      const safePts = num(f.points) ?? 0;
      lines.push(`| +${safePts} | ${mdEscape(f.severity ?? "")} | ${mdCode(f.id)} | ${mdEscape(f.title ?? "")} |`);
    }
  }

  const readinessItems = Array.isArray(report?.integrationReadiness?.items)
    ? report.integrationReadiness.items
    : [];
  if (readinessItems.length > 0) {
    lines.push("");
    lines.push(`### Token-2022 Integration Readiness (${readinessItems.length})`);
    lines.push("");
    lines.push("| Pattern | Severity | Category | Guidance |");
    lines.push("|---|---|---|---|");
    for (const item of readinessItems) {
      if (!item || typeof item !== "object") continue;
      lines.push(
        `| ${mdCode(item.patternId)} | ${mdEscape(item.severity ?? "")} | ${mdEscape(item.category ?? "")} | ${mdEscape(item.guidance ?? item.requirement ?? "")} |`
      );
    }
  }

  if (policyResult) {
    lines.push("");
    lines.push(`### Policy violations (${policyResult.violations.length})`);
    lines.push("");
    if (policyResult.violations.length === 0) {
      lines.push("None.");
    } else {
      lines.push("| Rule | Expected | Actual | Detail |");
      lines.push("|---|---|---|---|");
      for (const v of policyResult.violations) {
        lines.push(`| ${mdCode(v.rule)} | ${mdEscape(v.expected ?? "—")} | ${mdEscape(v.actual ?? "—")} | ${mdEscape(v.message)} |`);
      }
    }
    for (const sk of policyResult.skipped || []) {
      lines.push("");
      lines.push(`_Not checked — ${mdCode(sk.rule)}: ${mdEscape(sk.reason)}_`);
    }
  }

  lines.push("");
  return lines.join("\n");
}

// ---------------------------------------------------------------------------------------------
// GitHub Actions Workflow Command Annotations reporter
// ---------------------------------------------------------------------------------------------

// W7 EV-21: Delegate to fixed-point sanitizeUntrustedText (defeats nested reassembly, XML tag attributes & >40-char tokens!)
const ANN_CR_SENTINEL = "\uE000";
function cleanAnnotationRaw(value) {
  const raw = String(value ?? "").slice(0, 8192);
  // First strip multi-line / CR-spanning XML/control prompt-injection tags before preserving literal CR as %0D
  let preStripped = raw;
  for (let pass = 0; pass < 4; pass++) {
    const next = stripControlRoleTagsLinear(preStripped);
    if (next === preStripped) break;
    preStripped = next;
  }
  const withSentinel = preStripped.replace(/\uE000/g, "").replace(/\r/g, ANN_CR_SENTINEL);
  const cleaned = sanitizeUntrustedText(withSentinel, 0, { preserveNewlines: true });
  let restored = cleaned.replace(new RegExp(ANN_CR_SENTINEL, "g"), "\r");
  for (let pass = 0; pass < 4; pass++) {
    const next = stripControlRoleTagsLinear(restored);
    if (next === restored) break;
    restored = next;
  }
  return restored;
}

export function escapeAnnotationProperty(value) {
  return cleanAnnotationRaw(value)
    .replace(/%/g, "%25")
    .replace(/\r/g, "%0D")
    .replace(/\n/g, "%0A")
    .replace(/:/g, "%3A")
    .replace(/,/g, "%2C");
}

export function escapeAnnotationData(value) {
  return cleanAnnotationRaw(value)
    .replace(/%/g, "%25")
    .replace(/\r/g, "%0D")
    .replace(/\n/g, "%0A");
}

function annotationLine(level, title, message) {
  return `::${level} title=${escapeAnnotationProperty(title)}::${escapeAnnotationData(message)}`;
}

export function formatAnnotationsReport(report, policyResult = null, prefix = "") {
  const s = summarizeReport(report);
  const tag = prefix || `[${s.symbol ?? s.mint ?? "token"}]`;
  const lines = [];

  for (const v of policyResult?.violations || []) {
    lines.push(annotationLine("error", `${tag} Policy Violation: ${v.rule}`, v.message));
  }

  const active = getActiveFactors(report);
  for (const f of active) {
    const sev = String(f.severity || "").toLowerCase();
    const level = sev === "critical" || sev === "high" ? "error" : sev === "medium" ? "warning" : "notice";
    const safePts = num(f.points) ?? 0;
    const msg = `${f.title ?? f.id}${f.detail ? ` — ${f.detail}` : ""} (+${safePts} risk points)`;
    lines.push(annotationLine(level, `${tag} ${f.id}`, msg));
  }

  if (lines.length === 0) {
    const scoreInvalid = s.riskScore === null || s.riskScore === undefined || s.riskScore < 0 || s.riskScore > 100;
    const highRiskWithoutPolicy = !policyResult && !scoreInvalid && s.riskScore >= 50;
    const status = (scoreInvalid || highRiskWithoutPolicy) ? "FAIL" : (policyResult ? (policyResult.passed ? "PASS" : "FAIL") : "PASS");
    const level = status === "FAIL" ? "error" : "notice";
    lines.push(
      annotationLine(
        level,
        `${tag} SolScope ${status}`,
        scoreInvalid
          ? "Risk score missing or invalid (fail-closed — cannot emit PASS)."
          : highRiskWithoutPolicy
            ? `High risk score ${s.riskScore}/100 (${s.riskTier ?? "HIGH"}) — fail-closed without policy pass.`
            : `Risk ${s.riskScore}/100 (${s.riskTier ?? "LOW"}) — zero active risk flags or policy violations.`
      )
    );
  }

  return lines.join("\n");
}

export function formatBatchAnnotations(batch) {
  const lines = [];
  for (const r of batch?.results || []) {
    const label = `[${r.symbol ?? r.mint ?? r.target ?? "token"}]`;
    if (!r.ok) {
      lines.push(annotationLine("error", `${label} Inspection Failed`, r.error || "Unknown inspection error"));
      continue;
    }
    lines.push(formatAnnotationsReport(r.report, r.policy ?? null, label));
  }
  return lines.join("\n");
}

// ---------------------------------------------------------------------------------------------
// SARIF 2.1.0 reporter (GitHub Code Scanning)
// ---------------------------------------------------------------------------------------------

const SARIF_LEVEL_BY_SEVERITY = Object.freeze(Object.assign(Object.create(null), {
  critical: "error",
  high: "error",
  medium: "warning",
  low: "note",
  info: "note"
}));
const SARIF_SEC_SEV_BY_SEVERITY = Object.freeze(Object.assign(Object.create(null), {
  critical: "9.0",
  high: "7.5",
  medium: "5.0",
  low: "3.0",
  info: "1.0"
}));

const POLICY_RULE_DESCRIPTIONS = Object.freeze({
  maxRiskScore: "Risk score exceeds the policy maximum",
  failOnFlags: "A blocked risk factor is present",
  denyExtensions: "A denied Token-2022 extension is present",
  maxTransferFeeBps: "Transfer fee exceeds the policy maximum",
  maxSlippageBps1k: "$1,000 round-trip cost exceeds the policy maximum",
  minLiquidityUsd: "DEX liquidity is below the policy minimum",
  maxTop10Pct: "Top-10 holder concentration exceeds the policy maximum",
  maxEffectiveTop10Pct: "Effective non-protocol Top-10 holder concentration exceeds the policy maximum",
  requireRevokedMint: "Mint authority must be revoked",
  requireRevokedFreeze: "Freeze authority must be revoked",
  requireImmutableTransferHook: "Transfer hook program must be immutable",
  blockExecutionHardBlocks: "An execution hard-block is active",
  maxExecutionVerdict: "Execution verdict exceeds policy maximum",
  maxSlippageBps10k: "$10,000 round-trip cost exceeds the policy maximum"
});

function sarifIdPart(value, fallback = "unknown") {
  const cleaned = String(value ?? "").trim().replace(/[^A-Za-z0-9._-]/g, "-").slice(0, 80);
  return cleaned || fallback;
}

/**
 * Build a SARIF 2.1.0 log: one result per active risk factor (points > 0) plus one per policy violation.
 * Every emitted ruleId has exactly one entry in tool.driver.rules.
 */
export function formatSarifReport(report, policyResult, { policyUri = "solscope.policy.json" } = {}) {
  const mintAddress = sanitizeUntrustedText(getMintAddress(report) ?? "unknown-mint", 80) || "unknown-mint";
  const safeUri = sanitizeUntrustedText(String(policyUri || "solscope.policy.json"), 256) || "solscope.policy.json";
  const rules = [];
  const ruleIndexById = new Map();
  const results = [];

  const location = {
    physicalLocation: {
      artifactLocation: { uri: safeUri },
      region: { startLine: 1 }
    },
    logicalLocations: [
      {
        name: mintAddress,
        fullyQualifiedName: `solana:mainnet:${mintAddress}`,
        kind: "resource"
      }
    ]
  };

  const emit = (ruleId, level, description, text, properties) => {
    const safeDesc = sanitizeUntrustedText(description, 256);
    const safeText = sanitizeUntrustedText(text, 512);
    const safeProps = deepSanitizeJsonStrings(properties, { maxStringLen: 256 });
    if (!ruleIndexById.has(ruleId)) {
      ruleIndexById.set(ruleId, rules.length);
      const sevStr = typeof properties?.severity === "string" ? properties.severity.trim().toLowerCase() : (level === "error" ? "high" : level === "warning" ? "medium" : "low");
      const secScore = SARIF_SEC_SEV_BY_SEVERITY[sevStr] || "5.0";
      rules.push({
        id: ruleId,
        shortDescription: { text: safeDesc },
        defaultConfiguration: { level },
        properties: {
          "security-severity": secScore,
          tags: ["security", "solana", "token-2022"]
        }
      });
    }
    results.push({
      ruleId,
      ruleIndex: ruleIndexById.get(ruleId),
      level,
      message: { text: safeText },
      partialFingerprints: { primaryLocationLineHash: `${mintAddress}:${ruleId}` },
      locations: [structuredClone(location)],
      properties: safeProps
    });
  };

  const seenFactorIds = new Set();
  for (const f of getActiveFactors(report)) {
    const ruleId = sarifIdPart(normalizeFactorId(f.id));
    if (seenFactorIds.has(ruleId)) continue;
    seenFactorIds.add(ruleId);
    const sevKey = typeof f.severity === "string" ? f.severity.trim().toLowerCase() : "";
    const level = SARIF_LEVEL_BY_SEVERITY[sevKey] || "warning";
    const known = Object.hasOwn(RISK_FACTOR_CATALOG, ruleId) ? RISK_FACTOR_CATALOG[ruleId] : null;
    const title = typeof f.title === "string" && f.title.trim() ? f.title.trim() : ruleId;
    const detail = typeof f.detail === "string" && f.detail.trim() ? ` — ${f.detail.trim()}` : "";
    emit(ruleId, level, known?.description ?? title, `${title}${detail} (+${f.points} risk points)`, {
      kind: "risk-factor",
      points: f.points,
      severity: typeof f.severity === "string" ? f.severity : null
    });
  }

  const seenPolicyIds = new Set();
  for (const v of policyResult?.violations || []) {
    if (!v || typeof v !== "object") continue;
    const rule = sarifIdPart(v.rule);
    const ruleId = `policy/${rule}${v.subject ? `/${sarifIdPart(v.subject)}` : ""}`;
    if (seenPolicyIds.has(ruleId)) continue;
    seenPolicyIds.add(ruleId);
    const description = Object.hasOwn(POLICY_RULE_DESCRIPTIONS, v.rule)
      ? POLICY_RULE_DESCRIPTIONS[v.rule]
      : `Policy rule ${rule} violated`;
    emit(ruleId, "error", description, String(v.message ?? description), {
      kind: "policy-violation",
      expected: v.expected ?? null,
      actual: v.actual ?? null
    });
  }

  return {
    $schema: "https://json.schemastore.org/sarif-2.1.0.json",
    version: "2.1.0",
    runs: [
      {
        tool: {
          driver: {
            name: "SolScope",
            version: VERSION,
            informationUri: INFORMATION_URI,
            rules
          }
        },
        automationDetails: { id: `solscope/${mintAddress}` },
        results,
        properties: {
          mint: mintAddress,
          riskScore: num(report?.risk?.score),
          riskTier: (() => { const sc = num(report?.risk?.score); return sc !== null && sc >= 0 && sc <= 100 ? tierFromScore(sc) : null; })(),
          policyPassed: policyResult ? Boolean(policyResult.passed) : null
        }
      }
    ]
  };
}

/**
 * Build a multi-mint SARIF 2.1.0 log for CI tokenlist/batch audits (GitHub Advanced Security Code Scanning).
 */
export function formatBatchSarifReport(batch, { policyUri = "solscope.policy.json" } = {}) {
  const rules = [];
  const ruleIndexById = new Map();
  const results = [];
  const safeUri = sanitizeUntrustedText(String(policyUri || "solscope.policy.json"), 256) || "solscope.policy.json";
  for (const item of batch?.results || []) {
    if (item && item.ok && item.report) {
      const single = formatSarifReport(item.report, item.policy ?? null, { policyUri: safeUri });
      const run = single.runs?.[0];
      for (const rule of run?.tool?.driver?.rules || []) {
        if (!ruleIndexById.has(rule.id)) {
          ruleIndexById.set(rule.id, rules.length);
          rules.push(rule);
        }
      }
      for (const res of run?.results || []) {
        results.push({ ...res, ruleIndex: ruleIndexById.get(res.ruleId) ?? 0 });
      }
    } else if (item) {
      const ruleId = "solscope/inspection-failed";
      if (!ruleIndexById.has(ruleId)) {
        ruleIndexById.set(ruleId, rules.length);
        rules.push({
          id: ruleId,
          shortDescription: { text: "SolScope token inspection failed (fail-closed)" },
          defaultConfiguration: { level: "error" },
          properties: { "security-severity": "7.5", tags: ["security", "solana"] }
        });
      }
      const mintLabel = sanitizeUntrustedText(String(item.mint || item.target || "unknown-mint"), 80) || "unknown-mint";
      results.push({
        ruleId,
        ruleIndex: ruleIndexById.get(ruleId),
        level: "error",
        message: { text: sanitizeUntrustedText(`${mintLabel}: ${item.error || "Inspection failed"}`, 512) },
        partialFingerprints: { primaryLocationLineHash: `${mintLabel}:${ruleId}` },
        locations: [{ physicalLocation: { artifactLocation: { uri: safeUri }, region: { startLine: 1 } }, logicalLocations: [{ name: mintLabel, fullyQualifiedName: `solana:mainnet:${mintLabel}`, kind: "resource" }] }],
        properties: { kind: "inspection-error" }
      });
    }
  }
  return {
    $schema: "https://json.schemastore.org/sarif-2.1.0.json",
    version: "2.1.0",
    runs: [{
      tool: { driver: { name: "SolScope", version: VERSION, informationUri: INFORMATION_URI, rules } },
      automationDetails: { id: "solscope/batch" },
      results,
      properties: { totalMints: (batch?.results || []).length, allPassed: Boolean(batch?.allPassed) }
    }]
  };
}
