// CI/CD policy gate + GitHub-ready reporters (Markdown, SARIF 2.1.0).
// Policies are plain JSON (see solscope.policy.json). They are untrusted input: only whitelisted keys
// are read, every value is type-checked, and the sanitized policy lives on a null-prototype object.

import { RISK_FACTOR_CATALOG } from "./risk-engine.js";
import {
  fmtBps,
  fmtPct,
  fmtUsd,
  getActiveFactors,
  getExtensionNames,
  getHookProgramId,
  getMintAddress,
  getRoundTripBps,
  getTransferFeeBps,
  mdCode,
  mdEscape,
  num,
  summarizeReport
} from "./report-utils.js";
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
  "requireRevokedMint",
  "requireRevokedFreeze",
  "requireImmutableTransferHook"
]);

/** The ten enforceable rules (the remaining allowed keys are descriptive metadata). */
export const POLICY_RULE_KEYS = Object.freeze(ALLOWED_POLICY_KEYS.filter((k) => k !== "name" && k !== "description"));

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
  requireRevokedMint: { type: "boolean" },
  requireRevokedFreeze: { type: "boolean" },
  requireImmutableTransferHook: { type: "boolean" }
});

const MAX_LIST_ITEMS = 64;
const MAX_ITEM_LENGTH = 64;

export class PolicyValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = "PolicyValidationError";
  }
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
    if (value === undefined || value === null) continue;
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

/** True when the policy contains at least one enforceable rule. */
export function hasPolicyRules(policy) {
  const p = parsePolicyObject(policy);
  return POLICY_RULE_KEYS.some((k) => k in p);
}

function flagMatcher(flag) {
  if (!flag.includes("*")) return (factor) => normalizeFactorId(factor.id) === flag;
  // Wildcards (`t22-*`, `liquidity-*`) only ever match factors that actually add risk points.
  const pattern = new RegExp(`^${flag.split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*")}$`);
  return (factor) => num(factor.points) > 0 && pattern.test(normalizeFactorId(factor.id));
}

/**
 * Evaluate a report against a policy.
 * @returns {{ passed: boolean, exitCode: 0 | 2, violations: Array<{rule: string, severity: string, expected: any, actual: any, message: string, subject?: string}>, skipped: Array<{rule: string, reason: string}>, rulesEvaluated: string[], summary: string }}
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

  const mint = report?.mint && typeof report.mint === "object" ? report.mint : {};
  const factors = Array.isArray(report?.risk?.factors)
    ? report.risk.factors.filter((f) => f && typeof f.id === "string")
    : [];

  if ("maxRiskScore" in p) {
    const score = num(report?.risk?.score);
    if (score === null) {
      addViolation("maxRiskScore", `<= ${p.maxRiskScore}`, null, "Risk score is missing from the report, so the limit cannot be verified.");
    } else if (score > p.maxRiskScore) {
      addViolation("maxRiskScore", `<= ${p.maxRiskScore}`, score, `Risk score ${score}/100 exceeds the maximum of ${p.maxRiskScore}.`);
    }
  }

  if ("failOnFlags" in p) {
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

  if ("denyExtensions" in p) {
    const present = getExtensionNames(report);
    for (const denied of p.denyExtensions) {
      const key = normalizeExtensionName(denied);
      const found = present.find((n) => normalizeExtensionName(n) === key);
      if (found) {
        addViolation("denyExtensions", `absent: ${denied}`, found, `Denied Token-2022 extension "${found}" is present on the mint.`, found);
      }
    }
  }

  if ("maxTransferFeeBps" in p) {
    const bps = getTransferFeeBps(report);
    if (bps > p.maxTransferFeeBps) {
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

  if ("minLiquidityUsd" in p) {
    const liq = num(report?.pools?.totalLiquidityUsd) ?? 0;
    if (liq < p.minLiquidityUsd) {
      addViolation("minLiquidityUsd", `>= ${p.minLiquidityUsd}`, liq, `Total DEX liquidity ${fmtUsd(liq)} is below the minimum of ${fmtUsd(p.minLiquidityUsd)}.`);
    }
  }

  if ("maxTop10Pct" in p) {
    const pct = num(report?.holders?.top10Pct);
    if (pct === null) {
      skipped.push({ rule: "maxTop10Pct", reason: "Top-10 holder concentration is unavailable for this mint (native SOL or holder data source down)." });
    } else if (pct > p.maxTop10Pct) {
      addViolation("maxTop10Pct", `<= ${p.maxTop10Pct}`, pct, `Top-10 holders control ${pct.toFixed(2)}% of supply, above the maximum of ${p.maxTop10Pct}%.`);
    }
  }

  if (p.requireRevokedMint === true && mint.mintAuthority != null) {
    addViolation("requireRevokedMint", null, mint.mintAuthority, `Mint authority is still active (${mint.mintAuthority}).`);
  }

  if (p.requireRevokedFreeze === true && mint.freezeAuthority != null) {
    addViolation("requireRevokedFreeze", null, mint.freezeAuthority, `Freeze authority is still active (${mint.freezeAuthority}).`);
  }

  if (p.requireImmutableTransferHook === true) {
    const hookId = getHookProgramId(report);
    const hook = report?.transferHookProgram;
    if (hookId && hook?.immutable !== true) {
      const upgradeable = hook?.immutable === false;
      addViolation(
        "requireImmutableTransferHook",
        "immutable",
        upgradeable ? "upgradeable" : "unverified",
        upgradeable
          ? `Transfer hook program ${hookId} is upgradeable (authority ${hook.upgradeAuthority ?? "unknown"}).`
          : `Transfer hook program ${hookId} could not be verified as immutable.`
      );
    }
  }

  const passed = violations.length === 0;
  const s = summarizeReport(report);
  const label = `${s.symbol ?? s.mint ?? "token"} (risk ${s.riskScore ?? "?"}/100${s.riskTier ? ` ${s.riskTier}` : ""})`;
  const rulesText = `${rulesEvaluated.length} rule${rulesEvaluated.length === 1 ? "" : "s"}`;
  const summary = passed
    ? `PASS — ${label} satisfies ${rulesText}${skipped.length ? `; ${skipped.length} could not be checked` : ""}`
    : `FAIL — ${label} has ${violations.length} policy violation${violations.length === 1 ? "" : "s"}: ${[...new Set(violations.map((v) => v.rule))].join(", ")}`;

  return { passed, exitCode: passed ? 0 : 2, violations, skipped, rulesEvaluated, summary };
}

// ---------------------------------------------------------------------------------------------
// Markdown reporter
// ---------------------------------------------------------------------------------------------

function authorityCell(value) {
  return value ? `ACTIVE ${mdCode(value)}` : "Revoked";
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
    lines.push(`| Token-2022 extensions | ${s.extensionNames.map(mdEscape).join(", ")} |`);
    lines.push(`| Transfer fee | ${s.transferFeeBps} bps |`);
  }
  if (s.transferHook) {
    const state = s.transferHook.immutable === true ? "IMMUTABLE" : s.transferHook.immutable === false ? "UPGRADEABLE" : "UNVERIFIED";
    lines.push(`| Transfer hook | ${mdCode(s.transferHook.programId)} — **${state}** |`);
  }
  if (s.scaledUiAmount) {
    lines.push(
      `| Scaled UI amount | multiplier ${mdEscape(s.scaledUiAmount.multiplier)}×, authority ${s.scaledUiAmount.authority ? mdCode(s.scaledUiAmount.authority) : "none"} |`
    );
  }
  lines.push(`| Total DEX liquidity | ${fmtUsd(s.totalLiquidityUsd)} |`);
  lines.push(`| Top-10 holders | ${fmtPct(s.top10Pct)} |`);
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
      lines.push(`| +${f.points} | ${mdEscape(f.severity ?? "")} | ${mdCode(f.id)} | ${mdEscape(f.title ?? "")} |`);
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
// SARIF 2.1.0 reporter (GitHub Code Scanning)
// ---------------------------------------------------------------------------------------------

const SARIF_LEVEL_BY_SEVERITY = { critical: "error", high: "error", medium: "warning", low: "note", info: "note" };

const POLICY_RULE_DESCRIPTIONS = Object.freeze({
  maxRiskScore: "Risk score exceeds the policy maximum",
  failOnFlags: "A blocked risk factor is present",
  denyExtensions: "A denied Token-2022 extension is present",
  maxTransferFeeBps: "Transfer fee exceeds the policy maximum",
  maxSlippageBps1k: "$1,000 round-trip cost exceeds the policy maximum",
  minLiquidityUsd: "DEX liquidity is below the policy minimum",
  maxTop10Pct: "Top-10 holder concentration exceeds the policy maximum",
  requireRevokedMint: "Mint authority must be revoked",
  requireRevokedFreeze: "Freeze authority must be revoked",
  requireImmutableTransferHook: "Transfer hook program must be immutable"
});

function sarifIdPart(value) {
  return String(value ?? "").replace(/[^A-Za-z0-9._-]/g, "-").slice(0, 80);
}

/**
 * Build a SARIF 2.1.0 log: one result per active risk factor (points > 0) plus one per policy violation.
 * Every emitted ruleId has exactly one entry in tool.driver.rules.
 */
export function formatSarifReport(report, policyResult) {
  const mintAddress = getMintAddress(report) ?? "unknown-mint";
  const rules = [];
  const ruleIndexById = new Map();
  const results = [];

  const location = {
    physicalLocation: {
      artifactLocation: { uri: "solscope.policy.json" },
      region: { startLine: 1 }
    },
    logicalLocations: [
      { name: mintAddress, fullyQualifiedName: `solana:mainnet:${mintAddress}`, kind: "resource" }
    ]
  };

  const emit = (ruleId, level, description, text, properties) => {
    if (!ruleIndexById.has(ruleId)) {
      ruleIndexById.set(ruleId, rules.length);
      rules.push({ id: ruleId, shortDescription: { text: description }, defaultConfiguration: { level } });
    }
    results.push({
      ruleId,
      ruleIndex: ruleIndexById.get(ruleId),
      level,
      message: { text },
      partialFingerprints: { primaryLocationLineHash: `${mintAddress}:${ruleId}` },
      locations: [structuredClone(location)],
      properties
    });
  };

  const seenFactorIds = new Set();
  for (const f of getActiveFactors(report)) {
    const ruleId = sarifIdPart(normalizeFactorId(f.id));
    if (seenFactorIds.has(ruleId)) continue;
    seenFactorIds.add(ruleId);
    const level = SARIF_LEVEL_BY_SEVERITY[f.severity] || "warning";
    const known = Object.hasOwn(RISK_FACTOR_CATALOG, ruleId) ? RISK_FACTOR_CATALOG[ruleId] : null;
    const title = typeof f.title === "string" ? f.title : ruleId;
    const detail = typeof f.detail === "string" ? ` — ${f.detail}` : "";
    emit(ruleId, level, known?.description ?? title, `${title}${detail} (+${f.points} risk points)`, {
      kind: "risk-factor",
      points: f.points,
      severity: typeof f.severity === "string" ? f.severity : null
    });
  }

  const seenPolicyIds = new Set();
  for (const v of policyResult?.violations || []) {
    const rule = sarifIdPart(v.rule);
    const ruleId = `policy/${rule}${v.subject ? `/${sarifIdPart(v.subject)}` : ""}`;
    if (seenPolicyIds.has(ruleId)) continue;
    seenPolicyIds.add(ruleId);
    const description = Object.hasOwn(POLICY_RULE_DESCRIPTIONS, v.rule) ? POLICY_RULE_DESCRIPTIONS[v.rule] : `Policy rule ${rule} violated`;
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
          riskTier: typeof report?.risk?.tier === "string" ? report.risk.tier : null,
          policyPassed: policyResult ? Boolean(policyResult.passed) : null
        }
      }
    ]
  };
}
