// Side-by-side comparison of two inspected tokens, and bounded multi-mint batch inspection.
// Shared by the CLI (`solscope compare`, `solscope batch`) and the HTTP API (`/api/compare`, `/api/batch`).

import { isValidSolanaAddress } from "./base58.js";
import { evaluatePolicy, hasPolicyRules, parsePolicyObject } from "./policy-engine.js";
import { resolveMintInput } from "./presets.js";
import { fmtBps, fmtPct, fmtUsd, mdCode, mdEscape, summarizeReport } from "./report-utils.js";

export const MAX_BATCH_MINTS = 10;
export const MAX_BATCH_CONCURRENCY = 3;

export class BatchInputError extends Error {
  constructor(message) {
    super(message);
    this.name = "BatchInputError";
  }
}

/** True for a preset symbol (RAY, PYUSD, ...) or a canonical 32-byte Base58 address. */
export function isValidMintInput(input) {
  if (typeof input !== "string") return false;
  return isValidSolanaAddress(resolveMintInput(input).mint);
}

/**
 * Normalize a batch target list (array or comma-separated string): trims, de-duplicates by resolved mint,
 * and enforces 1..MAX_BATCH_MINTS valid entries. Throws BatchInputError otherwise.
 */
export function normalizeBatchInputs(input, opts = {}) {
  const raw = Array.isArray(input) ? input : typeof input === "string" ? input.split(",") : null;
  if (!raw) throw new BatchInputError("Batch requires a list of mints");
  if (raw.some((item) => typeof item !== "string")) throw new BatchInputError("Every batch entry must be a string");
  const entries = raw.map((item) => item.trim()).filter(Boolean);
  if (entries.length === 0) throw new BatchInputError("Batch requires at least 1 mint");
  if (entries.length > MAX_BATCH_MINTS) {
    throw new BatchInputError(`Batch accepts at most ${MAX_BATCH_MINTS} mints (got ${entries.length})`);
  }
  const mock = Boolean(opts?.mock);
  const seen = new Set();
  const list = [];
  for (const clean of entries) {
    if (!mock && !isValidMintInput(clean)) {
      throw new BatchInputError(`Invalid Solana mint address or preset symbol: "${clean.slice(0, 64)}"`);
    }
    const dedupKey = mock ? (isValidMintInput(clean) ? resolveMintInput(clean).mint : clean.toUpperCase()) : resolveMintInput(clean).mint;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);
    list.push(clean);
  }
  return list;
}

/** Run `fn` over `items` with at most `limit` in flight; results keep input order. */
export async function mapWithConcurrency(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  };
  const workers = Math.max(1, Math.min(limit, items.length));
  await Promise.all(Array.from({ length: workers }, worker));
  return results;
}

/**
 * Inspect up to 10 mints with bounded concurrency (<= 3). One failing mint never aborts the batch.
 * exitCode: 2 if any mint fails the policy, else 1 if any inspection errored, else 0.
 *
 * @param {string[] | string} mints
 * @param {{ inspect: Function, policy?: object, rpcUrl?: string, enableLiveQuotes?: boolean, concurrency?: number }} opts
 */
export async function runBatch(mints, opts) {
  const mock = Boolean(opts?.mock);
  const inputs = normalizeBatchInputs(mints, { mock });
  const policy = parsePolicyObject(opts.policy);
  const usePolicy = hasPolicyRules(policy);
  const concurrency = Math.max(1, Math.min(MAX_BATCH_CONCURRENCY, Math.floor(opts.concurrency || MAX_BATCH_CONCURRENCY)));

  const results = await mapWithConcurrency(inputs, concurrency, async (input) => {
    const fallbackMint = isValidMintInput(input) ? resolveMintInput(input).mint : input;
    try {
      const report = await opts.inspect(input, {
        rpcUrl: opts.rpcUrl,
        enableLiveQuotes: opts.enableLiveQuotes,
        useVerifiedL2Proofs: opts.useVerifiedL2Proofs !== false,
        mock,
        fresh: opts.fresh
      });
      const mint = report?.mint?.mint || report?.identity?.mint || fallbackMint;
      return { input, mint, ok: true, report, policy: usePolicy ? evaluatePolicy(report, policy) : null, error: null };
    } catch (err) {
      return { input, mint: fallbackMint, ok: false, report: null, policy: null, error: err?.message || String(err) };
    }
  });

  const errorCount = results.filter((r) => !r.ok).length;
  const policyFailedCount = results.filter((r) => r.policy && !r.policy.passed).length;
  return {
    count: results.length,
    okCount: results.length - errorCount,
    errorCount,
    policyEvaluated: usePolicy,
    policyFailedCount,
    allPassed: errorCount === 0 && policyFailedCount === 0,
    exitCode: policyFailedCount > 0 ? 2 : errorCount > 0 ? 1 : 0,
    results
  };
}

function batchRow(r) {
  if (!r.ok) return { symbol: r.input, mint: r.mint, risk: "ERROR", liquidity: "—", rt1k: "—", policy: "—", note: r.error };
  const s = summarizeReport(r.report);
  return {
    symbol: s.symbol ?? r.input,
    mint: s.mint ?? r.mint,
    risk: `${s.riskScore ?? "?"}/100 ${s.riskTier ?? ""}`.trim(),
    liquidity: fmtUsd(s.totalLiquidityUsd),
    rt1k: fmtBps(s.roundTrip1kBps),
    policy: r.policy ? (r.policy.passed ? "PASS" : `FAIL (${r.policy.violations.length})`) : "—",
    note: r.policy && !r.policy.passed ? [...new Set(r.policy.violations.map((v) => v.rule))].join(", ") : ""
  };
}

export function formatBatchPretty(batch) {
  const out = [`SolScope batch — ${batch.count} mint(s), ${batch.errorCount} error(s), ${batch.policyFailedCount} policy failure(s)`, ""];
  out.push(`  ${"Token".padEnd(10)} ${"Risk".padEnd(16)} ${"Liquidity".padEnd(12)} ${"$1K RT".padEnd(12)} ${"Policy".padEnd(10)} Notes`);
  for (const r of batch.results) {
    const row = batchRow(r);
    out.push(`  ${String(row.symbol).slice(0, 10).padEnd(10)} ${row.risk.padEnd(16)} ${row.liquidity.padEnd(12)} ${row.rt1k.padEnd(12)} ${row.policy.padEnd(10)} ${row.note}`);
  }
  return out.join("\n");
}

export function formatBatchMarkdown(batch) {
  const out = ["## SolScope batch", ""];
  out.push(
    batch.allPassed
      ? `> ✅ **${batch.count} mint(s) inspected** — no errors${batch.policyEvaluated ? ", all pass policy" : ""}`
      : `> ❌ **${batch.policyFailedCount} policy failure(s), ${batch.errorCount} error(s)** across ${batch.count} mint(s)`
  );
  out.push("");
  out.push("| Token | Mint | Risk | Liquidity | $1K round trip | Policy | Notes |");
  out.push("|---|---|---|---|---|---|---|");
  for (const r of batch.results) {
    const row = batchRow(r);
    out.push(`| ${mdEscape(row.symbol)} | ${mdCode(row.mint)} | ${mdEscape(row.risk)} | ${row.liquidity} | ${row.rt1k} | ${mdEscape(row.policy)} | ${mdEscape(row.note)} |`);
  }
  out.push("");
  return out.join("\n");
}

// ---------------------------------------------------------------------------------------------
// Side-by-side compare
// ---------------------------------------------------------------------------------------------

function pick(a, b, lowerIsBetter) {
  if (a === null || b === null || a === undefined || b === undefined) return null;
  if (a === b) return "tie";
  return (a < b) === lowerIsBetter ? "a" : "b";
}

function authorityRank(v) {
  return v ? 1 : 0;
}

/**
 * Compare two reports metric by metric. `better` is "a", "b", "tie", or null when not comparable.
 */
export function compareReports(reportA, reportB) {
  const a = summarizeReport(reportA);
  const b = summarizeReport(reportB);
  const hookRank = (s) => (!s.transferHook ? 0 : s.transferHook.immutable === true ? 1 : 2);

  const rows = [
    { metric: "Risk score", a: a.riskScore, b: b.riskScore, display: [`${a.riskScore ?? "N/A"}/100 ${a.riskTier ?? ""}`.trim(), `${b.riskScore ?? "N/A"}/100 ${b.riskTier ?? ""}`.trim()], better: pick(a.riskScore, b.riskScore, true) },
    { metric: "Active risk flags", a: a.activeFlags.length, b: b.activeFlags.length, display: [String(a.activeFlags.length), String(b.activeFlags.length)], better: pick(a.activeFlags.length, b.activeFlags.length, true) },
    { metric: "Mint authority", a: a.mintAuthority, b: b.mintAuthority, display: [a.mintAuthority ? "ACTIVE" : "Revoked", b.mintAuthority ? "ACTIVE" : "Revoked"], better: pick(authorityRank(a.mintAuthority), authorityRank(b.mintAuthority), true) },
    { metric: "Freeze authority", a: a.freezeAuthority, b: b.freezeAuthority, display: [a.freezeAuthority ? "ACTIVE" : "Revoked", b.freezeAuthority ? "ACTIVE" : "Revoked"], better: pick(authorityRank(a.freezeAuthority), authorityRank(b.freezeAuthority), true) },
    { metric: "Transfer fee", a: a.transferFeeBps, b: b.transferFeeBps, display: [`${a.transferFeeBps} bps`, `${b.transferFeeBps} bps`], better: pick(a.transferFeeBps, b.transferFeeBps, true) },
    { metric: "Transfer hook", a: a.transferHook, b: b.transferHook, display: [a, b].map((s) => (!s.transferHook ? "None" : s.transferHook.immutable === true ? "IMMUTABLE" : s.transferHook.immutable === false ? "UPGRADEABLE" : "UNVERIFIED")), better: pick(hookRank(a), hookRank(b), true) },
    { metric: "Total DEX liquidity", a: a.totalLiquidityUsd, b: b.totalLiquidityUsd, display: [fmtUsd(a.totalLiquidityUsd), fmtUsd(b.totalLiquidityUsd)], better: pick(a.totalLiquidityUsd, b.totalLiquidityUsd, false) },
    { metric: "Top-10 holders", a: a.top10Pct, b: b.top10Pct, display: [fmtPct(a.top10Pct), fmtPct(b.top10Pct)], better: pick(a.top10Pct, b.top10Pct, true) },
    { metric: "$1K round trip", a: a.roundTrip1kBps, b: b.roundTrip1kBps, display: [fmtBps(a.roundTrip1kBps), fmtBps(b.roundTrip1kBps)], better: pick(a.roundTrip1kBps, b.roundTrip1kBps, true) },
    { metric: "$10K round trip", a: a.roundTrip10kBps, b: b.roundTrip10kBps, display: [fmtBps(a.roundTrip10kBps), fmtBps(b.roundTrip10kBps)], better: pick(a.roundTrip10kBps, b.roundTrip10kBps, true) }
  ];

  const wins = { a: rows.filter((r) => r.better === "a").length, b: rows.filter((r) => r.better === "b").length };
  // The overall verdict follows the risk score; metric wins only break an exact tie.
  const lowerRisk = pick(a.riskScore, b.riskScore, true);
  const lowerRiskSide = lowerRisk === "a" || lowerRisk === "b" ? lowerRisk : wins.a === wins.b ? null : wins.a > wins.b ? "a" : "b";
  const sideLabel = (side) => (side === "a" ? a : b).symbol ?? (side === "a" ? a : b).mint ?? side.toUpperCase();

  return {
    a,
    b,
    rows,
    wins,
    lowerRisk: lowerRiskSide,
    riskDelta: a.riskScore !== null && b.riskScore !== null ? b.riskScore - a.riskScore : null,
    verdict: lowerRiskSide
      ? `${sideLabel(lowerRiskSide)} carries lower execution risk (${a.riskScore ?? "?"} vs ${b.riskScore ?? "?"}; wins ${wins.a}–${wins.b} across ${rows.length} metrics).`
      : "Both tokens carry equivalent execution risk on the compared metrics."
  };
}

export function formatComparePretty(cmp) {
  const nameA = cmp.a.symbol ?? "A";
  const nameB = cmp.b.symbol ?? "B";
  const out = [`SolScope compare — ${nameA} vs ${nameB}`, `  A: ${cmp.a.mint}`, `  B: ${cmp.b.mint}`, ""];
  out.push(`  ${"Metric".padEnd(22)} ${String(nameA).slice(0, 18).padEnd(20)} ${String(nameB).slice(0, 18).padEnd(20)} Better`);
  for (const r of cmp.rows) {
    const better = r.better === "a" ? nameA : r.better === "b" ? nameB : r.better === "tie" ? "=" : "n/a";
    out.push(`  ${r.metric.padEnd(22)} ${r.display[0].padEnd(20)} ${r.display[1].padEnd(20)} ${better}`);
  }
  out.push("", `  ${cmp.verdict}`);
  return out.join("\n");
}

export function formatCompareMarkdown(cmp) {
  const nameA = mdEscape(cmp.a.symbol ?? "A");
  const nameB = mdEscape(cmp.b.symbol ?? "B");
  const out = [`## SolScope compare — ${nameA} vs ${nameB}`, "", `> ${mdEscape(cmp.verdict)}`, ""];
  out.push(`| Metric | ${nameA} | ${nameB} | Better |`);
  out.push("|---|---|---|---|");
  for (const r of cmp.rows) {
    const better = r.better === "a" ? nameA : r.better === "b" ? nameB : r.better === "tie" ? "=" : "n/a";
    out.push(`| ${r.metric} | ${mdEscape(r.display[0])} | ${mdEscape(r.display[1])} | ${better} |`);
  }
  out.push("", `A: ${mdCode(cmp.a.mint)}  `, `B: ${mdCode(cmp.b.mint)}`, "");
  return out.join("\n");
}
