// SolScope v1.4.0 — Deterministic MCP Token-Efficiency Benchmark (`solscope benchmark [--json]`).
//
// Measures (never estimates by hand) how much smaller the default MCP `detail: "brief"` decision packet is than
// the full forensic JSON the same tool returns with `detail: "full"`, across deterministic offline fixtures.
//
// Honest scope: the baseline is SolScope's OWN full report for the same fixture — not a third-party API dump —
// and "tokens" are a UTF-8 bytes / 4 heuristic, not a model tokenizer. Both numbers are reproducible offline.

import { runAuditBundle, summarizeAuditBundle } from "./audit-bundle-runner.js";
import { inspectToken } from "./inspector.js";
import { compactReportForMcp } from "./mcp-server.js";
import { buildMicroscopeAlert } from "./microscope-adapter.js";

export const MCP_BENCHMARK_FIXTURES = Object.freeze(["SOLC", "PYUSD", "BONK", "spoof", "pump"]);
export const BYTES_PER_TOKEN_HEURISTIC = 4;

function measure(text) {
  const bytes = Buffer.byteLength(text, "utf8");
  return { bytes, tokensEst: Math.ceil(bytes / BYTES_PER_TOKEN_HEURISTIC) };
}

function pct(part, whole) {
  return whole > 0 ? Math.round((1 - part / whole) * 10000) / 100 : 0;
}

export async function runMcpTokenBenchmark({ fixtures = MCP_BENCHMARK_FIXTURES } = {}) {
  const rows = [];
  for (const name of fixtures) {
    const report = await inspectToken(name, { mock: true });
    // Timestamps differ per run; strip them so byte counts are reproducible.
    const stable = { ...report, inspectedAt: "FIXED", elapsedMs: 0 };
    const full = measure(JSON.stringify({ ...stable, microscope: { ...buildMicroscopeAlert(report), timestamp: "FIXED" } }));
    const brief = measure(JSON.stringify(compactReportForMcp(report, 1000)));
    rows.push({
      fixture: name,
      symbol: report.identity?.symbol || name,
      fullBytes: full.bytes,
      fullTokensEst: full.tokensEst,
      briefBytes: brief.bytes,
      briefTokensEst: brief.tokensEst,
      savingsPct: pct(brief.bytes, full.bytes)
    });
  }
  const totalFull = rows.reduce((s, r) => s + r.fullBytes, 0);
  const totalBrief = rows.reduce((s, r) => s + r.briefBytes, 0);

  const { bundle, verification } = await runAuditBundle({ mint: "SOLC", mock: true, tx: "drainer", partnerFixtures: true });
  const bundleFull = measure(JSON.stringify(bundle));
  const bundleBrief = measure(JSON.stringify(summarizeAuditBundle(bundle, verification)));

  return {
    schema: "solscope.mcp-benchmark.v1",
    method: "UTF-8 byte length of JSON.stringify output on deterministic offline fixtures; tokensEst = ceil(bytes / 4)",
    baseline: "SolScope full forensic report returned by MCP detail:\"full\" for the same fixture (not a third-party API payload)",
    tokenizer: "bytes/4 heuristic (not a model tokenizer)",
    fixtures: rows,
    aggregate: {
      fixtures: rows.length,
      totalFullBytes: totalFull,
      totalBriefBytes: totalBrief,
      savingsPct: pct(totalBrief, totalFull),
      minSavingsPct: Math.min(...rows.map((r) => r.savingsPct)),
      maxSavingsPct: Math.max(...rows.map((r) => r.savingsPct))
    },
    auditBundle: {
      fullBytes: bundleFull.bytes,
      briefBytes: bundleBrief.bytes,
      savingsPct: pct(bundleBrief.bytes, bundleFull.bytes)
    }
  };
}
