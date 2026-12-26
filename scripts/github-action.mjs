// Zero-install, single-RPC Composite GitHub Action runner for SolScope v0.3.0.
// Exported `runGithubAction(env, deps)` is fully testable offline without spawning a subprocess.

import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { formatBatchMarkdown, runBatch } from "../src/compare-engine.js";
import { inspectToken } from "../src/inspector.js";
import {
  escapeAnnotationData,
  evaluatePolicy,
  formatAnnotationsReport,
  formatBatchAnnotations,
  formatBatchSarifReport,
  formatMarkdownReport,
  formatSarifReport,
  getPolicyPreset,
  hasPolicyRules,
  listRejectedPolicyKeys,
  parsePolicyObject
} from "../src/policy-engine.js";

async function writeGithubOutputs(outputPath, { exitCode, passed, violationCount }) {
  if (!outputPath || !String(outputPath).trim()) return;
  const content = `exit-code=${exitCode}\npassed=${passed}\nviolation-count=${violationCount}\n`;
  await appendFile(String(outputPath).trim(), content, "utf8");
}

/**
 * Execute the SolScope GitHub Action gate from `INPUT_*` environment variables.
 *
 * @param {Record<string, string | undefined>} [env]
 * @param {{ inspectToken?: Function, runBatch?: Function, stdout?: (line: string) => void }} [deps]
 * @returns {Promise<{ exitCode: number, passed: boolean, violationCount: number }>}
 */
export async function runGithubAction(env = process.env, deps = {}) {
  const inspectFn = deps.inspectToken || inspectToken;
  const batchFn = deps.runBatch || runBatch;
  const emit = deps.stdout || ((line) => console.log(line));
  const githubOutput = env.GITHUB_OUTPUT;

  try {
    const rpcUrl = String(env.INPUT_RPC_URL || "").trim();
    if (/[\r\n]/.test(rpcUrl)) {
      throw new Error("INPUT_RPC_URL must not contain newline characters");
    }
    if (rpcUrl) {
      if (!/^https?:\/\/\S+$/i.test(rpcUrl)) {
        throw new Error("INPUT_RPC_URL must be an http(s) URL");
      }
      emit(`::add-mask::${escapeAnnotationData(rpcUrl)}`);
    }

    const mints = String(env.INPUT_MINTS || "")
      .split(/[,\r\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (mints.length === 0) {
      throw new Error("INPUT_MINTS must specify at least one Solana mint address or preset symbol");
    }

    const rawMaxRisk = String(env.INPUT_MAX_RISK ?? "").trim();
    let maxRisk = null;
    if (rawMaxRisk !== "") {
      const n = Number(rawMaxRisk);
      if (!/^\d+(\.\d+)?$/.test(rawMaxRisk) || !Number.isFinite(n) || n < 0 || n > 100) {
        throw new Error(`INPUT_MAX_RISK must be a number between 0 and 100 (got "${rawMaxRisk}")`);
      }
      maxRisk = n;
    }

    // Policy precedence: policy-file > policy-preset > empty
    const policyFile = String(env.INPUT_POLICY_FILE || "").trim();
    const policyPreset = String(env.INPUT_POLICY_PRESET || "").trim();
    let basePolicy = {};
    if (policyFile) {
      const rawText = await readFile(policyFile, "utf8");
      const rawParsed = JSON.parse(rawText.replace(/^\uFEFF/, ""));
      if (rawParsed === null || typeof rawParsed !== "object" || Array.isArray(rawParsed)) {
        throw new Error(`Policy file "${policyFile}" must contain a JSON object`);
      }
      const rejectedKeys = listRejectedPolicyKeys(rawParsed);
      if (rejectedKeys.length > 0) {
        emit(`::warning title=SolScope Action::Ignoring unsupported policy keys in ${escapeAnnotationData(policyFile)}: ${escapeAnnotationData(rejectedKeys.join(", "))}`);
      }
      basePolicy = parsePolicyObject(rawParsed);
      if (!hasPolicyRules(basePolicy)) {
        throw new Error(`Policy file "${policyFile}" contains no enforceable rules (fail-closed)`);
      }
    } else if (policyPreset) {
      basePolicy = parsePolicyObject(getPolicyPreset(policyPreset));
    }

    const merged = { ...basePolicy };
    if (maxRisk !== null) merged.maxRiskScore = maxRisk;
    const policy = hasPolicyRules(merged) ? parsePolicyObject(merged) : null;
    if (!policy) {
      throw new Error("No enforceable policy configured: set policy-preset, policy-file, or max-risk (fail-closed)");
    }

    const summaryPath = String(env.GITHUB_STEP_SUMMARY || "").trim();
    const sarifFile = String(env.INPUT_SARIF_FILE || "").trim();
    const inspectOpts = { rpcUrl: rpcUrl || undefined, enableLiveQuotes: true, fresh: true };

    let exitCode = 0;
    let passed = true;
    let violationCount = 0;

    if (mints.length === 1) {
      const report = await inspectFn(mints[0], inspectOpts);
      const policyResult = policy ? evaluatePolicy(report, policy) : null;
      exitCode = policyResult ? policyResult.exitCode : 0;
      passed = policyResult ? policyResult.passed : true;
      violationCount = policyResult ? policyResult.violations.length : 0;

      emit(formatAnnotationsReport(report, policyResult));
      if (summaryPath) {
        await appendFile(summaryPath, formatMarkdownReport(report, policyResult) + "\n", "utf8");
      }
      if (sarifFile) {
        await mkdir(dirname(resolve(sarifFile)), { recursive: true });
        await writeFile(sarifFile, JSON.stringify(formatSarifReport(report, policyResult), null, 2) + "\n", "utf8");
      }
    } else {
      const batch = await batchFn(mints, { inspect: inspectFn, policy, ...inspectOpts });
      exitCode = batch.exitCode;
      passed = Boolean(batch.allPassed);
      violationCount = (batch.results || []).reduce(
        (sum, r) => sum + (r.ok ? (r.policy?.violations?.length || 0) : 1),
        0
      );

      emit(formatBatchAnnotations(batch));
      if (summaryPath) {
        await appendFile(summaryPath, formatBatchMarkdown(batch) + "\n", "utf8");
      }
      if (sarifFile) {
        await mkdir(dirname(resolve(sarifFile)), { recursive: true });
        await writeFile(sarifFile, JSON.stringify(formatBatchSarifReport(batch, { policyUri: policyFile || "solscope.policy.json" }), null, 2) + "\n", "utf8");
      }
    }

    const outcome = { exitCode, passed, violationCount };
    await writeGithubOutputs(githubOutput, outcome);
    return outcome;
  } catch (err) {
    emit(`::error title=SolScope Action::${escapeAnnotationData(err?.message || String(err))}`);
    const failOutcome = { exitCode: 1, passed: false, violationCount: 0 };
    try {
      await writeGithubOutputs(githubOutput, failOutcome);
    } catch {
      // ignore output write error on fatal failure
    }
    return failOutcome;
  }
}

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const res = await runGithubAction();
  process.exitCode = res.exitCode;
}
