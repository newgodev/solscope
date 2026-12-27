#!/usr/bin/env node
/**
 * SolScope v2.3.2 — Reproducible Head-to-Head Benchmark
 *
 * Part 1 (Offline, 0 Network RTT):
 *   Measures local pre-sign transaction firewall + agent policy gate latency
 *   (500 iterations each across Safe, LIVE-01, DRN-001, DRN-002, DRN-004).
 *
 * Part 2 (Live Mainnet, Zero Paid Keys):
 *   Runs SolScope (`inspectToken` + `compactReportForMcp`) side-by-side against
 *   RugCheck's public mainnet API (`api.rugcheck.xyz/v1/tokens/<mint>/report`
 *   and `/report/summary`) on the same 6 canonical Solana mainnet mints:
 *     WHOOPZEE, BERN, PYUSD, USDG, NVDAx, BONK.
 *
 * Usage:
 *   node scripts/benchmark-head-to-head.mjs
 *   node scripts/benchmark-head-to-head.mjs --offline
 *   node scripts/benchmark-head-to-head.mjs --json
 */

import { performance } from "node:perf_hooks";
import { decodeBase58 } from "../src/core/base58.js";
import {
  analyzeRawTransactionBase64Sync,
  buildSyntheticTransactionBase64
} from "../src/core/tx-firewall.js";
import { evaluateAgentPolicyGate } from "../src/core/agent-policy-gate.js";
import { SYSTEM_PROGRAM_ID, TOKEN_PROGRAM_ID } from "../src/core/program-ids.js";
import { inspectToken } from "../src/inspector.js";
import { compactReportForMcp } from "../src/mcp-server.js";

const ARGS = new Set(process.argv.slice(2));
const OFFLINE = ARGS.has("--offline");
const AS_JSON = ARGS.has("--json");

const SIGNER = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
const TRUSTED = "5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1";
const ATTACKER = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";
const TOKEN_ACC = "HFqU5x63VTqvQss8hp11i4wVV8bD44PvwucfZ2bU7gRe";

function buildSystemTransferBase64({ from, to, lamports }) {
  const u32 = Buffer.alloc(4);
  u32.writeUInt32LE(2, 0);
  const u64 = Buffer.alloc(8);
  u64.writeBigUInt64LE(BigInt(lamports), 0);
  const ix = Buffer.concat([u32, u64]);
  const keys = [from, to, SYSTEM_PROGRAM_ID];
  return Buffer.concat([
    Buffer.from([1]),
    Buffer.alloc(64, 0),
    Buffer.from([1, 0, 1]),
    Buffer.from([keys.length]),
    ...keys.map((k) => Buffer.from(decodeBase58(k))),
    Buffer.alloc(32, 0x33),
    Buffer.from([1]),
    Buffer.from([2, 2, 0, 1, ix.length]),
    ix
  ]).toString("base64");
}

function buildDrn001SetAuthorityBase64() {
  const ix = Buffer.concat([
    Buffer.from([6, 2, 1]),
    Buffer.from(decodeBase58(ATTACKER))
  ]);
  const keys = [SIGNER, TOKEN_ACC, TOKEN_PROGRAM_ID];
  return Buffer.concat([
    Buffer.from([1]),
    Buffer.alloc(64, 0),
    Buffer.from([1, 0, 1]),
    Buffer.from([keys.length]),
    ...keys.map((k) => Buffer.from(decodeBase58(k))),
    Buffer.alloc(32, 0x44),
    Buffer.from([1]),
    Buffer.from([2, 2, 1, 0, ix.length]),
    ix
  ]).toString("base64");
}

function buildDrn002CloseAccountBase64() {
  const ix = Buffer.from([9]);
  const keys = [SIGNER, TOKEN_ACC, ATTACKER, TOKEN_PROGRAM_ID];
  return Buffer.concat([
    Buffer.from([1]),
    Buffer.alloc(64, 0),
    Buffer.from([1, 0, 1]),
    Buffer.from([keys.length]),
    ...keys.map((k) => Buffer.from(decodeBase58(k))),
    Buffer.alloc(32, 0x55),
    Buffer.from([1]),
    Buffer.from([3, 3, 1, 2, 0, ix.length]),
    ix
  ]).toString("base64");
}

function buildDrn004SystemAssignBase64() {
  const u32 = Buffer.alloc(4);
  u32.writeUInt32LE(1, 0);
  const ix = Buffer.concat([u32, Buffer.from(decodeBase58(ATTACKER))]);
  const keys = [SIGNER, SYSTEM_PROGRAM_ID];
  return Buffer.concat([
    Buffer.from([1]),
    Buffer.alloc(64, 0),
    Buffer.from([1, 0, 1]),
    Buffer.from([keys.length]),
    ...keys.map((k) => Buffer.from(decodeBase58(k))),
    Buffer.alloc(32, 0x66),
    Buffer.from([1]),
    Buffer.from([1, 1, 0, ix.length]),
    ix
  ]).toString("base64");
}

function stats(samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  const q = (p) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
  const mean = samples.reduce((s, x) => s + x, 0) / samples.length;
  return {
    runs: samples.length,
    meanMs: Number(mean.toFixed(3)),
    p50Ms: Number(q(0.50).toFixed(3)),
    p95Ms: Number(q(0.95).toFixed(3)),
    p99Ms: Number(q(0.99).toFixed(3)),
    opsPerSec: Math.round(1000 / mean)
  };
}

function benchLocalFirewall(iterations = 500) {
  const policy = {
    maxSolPerTx: 0.5,
    dailySolCap: 2.0,
    minReserveFloorSol: 0.1,
    recipientAllowlist: [TRUSTED],
    requireRecipientAllowlist: true
  };
  const session = {
    walletSolBalance: 5.0,
    spentTodaySol: 0.0, walletSolBalance: 5.0
  };
  const cases = [
    {
      id: "SAFE_SELF_MEMO",
      label: "Clean Zero-Outflow Tx (Safe Control)",
      rawTx: buildSyntheticTransactionBase64("safe")
    },
    {
      id: "SAFE_ALLOWLISTED",
      label: "Allowlisted 0.05 SOL Treasury Transfer",
      rawTx: buildSystemTransferBase64({ from: SIGNER, to: TRUSTED, lamports: 50_000_000n })
    },
    {
      id: "LIVE_01_UNLISTED",
      label: "LIVE-01 Arbitrary 0.90 SOL Recipient",
      rawTx: buildSystemTransferBase64({ from: SIGNER, to: ATTACKER, lamports: 900_000_000n })
    },
    {
      id: "DRN_001_SETAUTH",
      label: "DRN-001 SPL SetAuthority Hijack",
      rawTx: buildDrn001SetAuthorityBase64()
    },
    {
      id: "DRN_002_ASSIGN",
      label: "DRN-002 System::Assign Wallet Hijack",
      rawTx: buildDrn004SystemAssignBase64()
    },
    {
      id: "DRN_004_CLOSE",
      label: "DRN-004 SPL CloseAccount Sweep",
      rawTx: buildDrn002CloseAccountBase64()
    }
  ];

  // Warmup JIT
  for (let i = 0; i < 40; i++) {
    for (const c of cases) {
      const fw = analyzeRawTransactionBase64Sync(c.rawTx);
      evaluateAgentPolicyGate(fw, policy, session);
    }
  }

  const results = [];
  for (const c of cases) {
    const fwTimes = [];
    const totalTimes = [];
    let lastFw = null;
    let lastGate = null;
    for (let i = 0; i < iterations; i++) {
      const t0 = performance.now();
      lastFw = analyzeRawTransactionBase64Sync(c.rawTx);
      const t1 = performance.now();
      lastGate = evaluateAgentPolicyGate(lastFw, policy, session);
      const t2 = performance.now();
      fwTimes.push(t1 - t0);
      totalTimes.push(t2 - t0);
    }
    const rules = (lastFw.findings || []).map((f) => f.ruleId || f.id).filter(Boolean);
    const gateReasons = (lastGate.reasons || lastGate.violations || []).map((x) => typeof x === "string" ? x : (x.code || x.id || x.reason)).filter(Boolean);
    results.push({
      id: c.id,
      label: c.label,
      firewallVerdict: lastFw.verdict,
      rulesFired: [...new Set(rules)],
      policyDecision: lastGate.decision,
      allowSign: Boolean(lastGate.allowSign),
      gateReasons: [...new Set(gateReasons)],
      firewallOnly: stats(fwTimes),
      firewallPlusPolicy: stats(totalTimes)
    });
  }
  return results;
}

const LIVE_MINTS = [
  { symbol: "WHOOPZEE", category: "Token-2022 Wild Fee Trap (300 bps + ZEC)", mint: "68ZWJjjnxdnLD7p9A2qrGtSjUdNQJFW29B9haqZdTXKa" },
  { symbol: "BERN", category: "Token-2022 Epoch Fee (269 bps)", mint: "CKfatsPMUf8SkiURsDXs7eK6GWb4Jsd6UDbs7twMCWxo" },
  { symbol: "PYUSD", category: "Regulated Token-2022 Stablecoin (Paxos)", mint: "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo" },
  { symbol: "USDG", category: "Regulated Token-2022 Stablecoin (Paxos)", mint: "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH" },
  { symbol: "NVDAx", category: "Regulated Token-2022 RWA (Backed)", mint: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh" },
  { symbol: "BONK", category: "Blue-Chip SPL Control", mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263" }
];

async function benchLiveVsRugCheck() {
  const rows = [];
  for (const item of LIVE_MINTS) {
    const s0 = performance.now();
    const ssReport = await inspectToken(item.mint, { includeQuotes: false });
    const ssMs = Math.round(performance.now() - s0);
    const ssBriefObj = compactReportForMcp(ssReport, 1000);
    const ssBriefJson = JSON.stringify(ssBriefObj);
    const ssFullJson = JSON.stringify(ssReport);
    const ssBriefBytes = Buffer.byteLength(ssBriefJson, "utf8");
    const ssFullBytes = Buffer.byteLength(ssFullJson, "utf8");
    const ssFeeExt = (ssReport.mint?.extensions || []).find((e) => e.name === "TransferFeeConfig");
    const ssActiveBps = ssFeeExt?.data?.activeBasisPoints ?? 0;

    const r0 = performance.now();
    const rSum = await fetch(`https://api.rugcheck.xyz/v1/tokens/${item.mint}/report/summary`);
    const rSumTxt = await rSum.text();
    const rSumMs = Math.round(performance.now() - r0);

    const r1 = performance.now();
    const rFull = await fetch(`https://api.rugcheck.xyz/v1/tokens/${item.mint}/report`);
    const rFullTxt = await rFull.text();
    const rFullMs = Math.round(performance.now() - r1);

    let rcSum = {};
    let rcFull = {};
    try { rcSum = JSON.parse(rSumTxt); } catch {}
    try { rcFull = JSON.parse(rFullTxt); } catch {}

    const rcRisks = (rcSum.risks || []).map((r) => `${r.name}(${r.level})`);
    const rcDangerCount = (rcSum.risks || []).filter((r) => r.level === "danger").length;
    const rcFullBytes = Buffer.byteLength(rFullTxt, "utf8");
    const rcSumBytes = Buffer.byteLength(rSumTxt, "utf8");

    rows.push({
      symbol: item.symbol,
      category: item.category,
      mint: item.mint,
      solscope: {
        ms: ssMs,
        score: ssReport.risk?.score ?? null,
        tier: ssReport.risk?.tier ?? null,
        verdict: ssReport.lazorkitGuard?.decision ?? ssReport.analystBrief?.verdict ?? null,
        activeFeeBps: ssActiveBps,
        briefBytes: ssBriefBytes,
        briefTokensEst: Math.ceil(ssBriefBytes / 4),
        fullBytes: ssFullBytes
      },
      rugcheck: {
        summaryStatus: rSum.status,
        summaryMs: rSumMs,
        summaryBytes: rcSumBytes,
        fullStatus: rFull.status,
        fullMs: rFullMs,
        fullBytes: rcFullBytes,
        fullTokensEst: Math.ceil(rcFullBytes / 4),
        scoreRaw: rcSum.score ?? null,
        scoreNormalised: rcSum.score_normalised ?? null,
        transferFeePctReported: rcFull.transferFee?.pct ?? null,
        dangerCount: rcDangerCount,
        risks: rcRisks
      },
      briefVsRcFullReductionPct: rcFullBytes > 0
        ? Number(((1 - ssBriefBytes / rcFullBytes) * 100).toFixed(2))
        : null
    });
  }
  return rows;
}

async function main() {
  const timestampUtc = new Date().toISOString();
  const localFirewall = benchLocalFirewall(500);
  const liveComparison = OFFLINE ? null : await benchLiveVsRugCheck();

  const out = {
    schema: "solscope.head-to-head-benchmark.v1",
    timestampUtc,
    nodeVersion: process.version,
    platform: `${process.platform}/${process.arch}`,
    localFirewall,
    liveComparison
  };

  if (AS_JSON) {
    console.log(JSON.stringify(out, null, 2));
    return;
  }

  console.log(`\n=== SolScope Head-to-Head Benchmark (${timestampUtc}, Node ${process.version}) ===\n`);
  console.log("1. Local Pre-Sign Transaction Firewall + Agent Policy Gate (500 runs each, 0 Network RTT):");
  for (const r of localFirewall) {
    console.log(
      `  - ${r.id.padEnd(18)} | fw=${String(r.firewallVerdict).padEnd(13)} | gate=${String(r.policyDecision).padEnd(6)} | fw_p50=${r.firewallOnly.p50Ms.toFixed(2)}ms | full_p50=${r.firewallPlusPolicy.p50Ms.toFixed(2)}ms (p95=${r.firewallPlusPolicy.p95Ms.toFixed(2)}ms, ${r.firewallPlusPolicy.opsPerSec} tx/s) | rules=[${r.rulesFired.join(",")}]`
    );
  }
  if (liveComparison) {
    console.log("\n2. Live Mainnet Token Inspection: SolScope (Zero-Key) vs RugCheck Public API:");
    for (const r of liveComparison) {
      console.log(
        `  - ${r.symbol.padEnd(9)} | SolScope: ${String(r.solscope.verdict).padEnd(5)} (${r.solscope.score}/100, fee=${r.solscope.activeFeeBps}bps, brief=${r.solscope.briefBytes}B) | RugCheck: norm=${r.rugcheck.scoreNormalised}/100 (dangers=${r.rugcheck.dangerCount}, feePct=${r.rugcheck.transferFeePctReported}, full=${r.rugcheck.fullBytes}B) | MCP brief vs RC full: -${r.briefVsRcFullReductionPct}%`
      );
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

