#!/usr/bin/env node
// SolScope CLI — Zero-API-key Solana Pre-Execution Firewall: Token Risk, Token-2022 TLV, Slippage,
// Pre-Sign Tx Firewall, Agent Policy Gate, Wallet Clusters & Hash-Linked Audit Bundles
//
// Exit codes: 0 = success / policy pass, 2 = policy or regression gate failed, 1 = usage or runtime error.

import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { AgentPolicyInputError, evaluateAgentPolicyGate } from "../src/agent-policy-gate.js";
import { canonicalJson, sha256Hex } from "../src/canonical.js";
import { AuditBundleInputError } from "../src/audit-bundle.js";
import { verifyAuditBundle } from "../src/audit-bundle.js";
import { isTxFixturePreset, runAuditBundle, summarizeAuditBundle } from "../src/audit-bundle-runner.js";
import { runMcpTokenBenchmark } from "../src/mcp-benchmark.js";
import { runJudgeReplaySuite } from "../src/replay-suite.js";
import { runTrendingRadar } from "../src/radar-engine.js";
import { buildTradeTicket } from "../src/trade-ticket.js";
import { formatUsd } from "../src/bigint-math.js";
import { CliUsageError, parseCliArgs } from "../src/cli-args.js";
import {
  compareReports,
  formatBatchMarkdown,
  formatBatchPretty,
  formatCompareMarkdown,
  formatComparePretty,
  runBatch
} from "../src/compare-engine.js";
import { diffReports, formatDiffMarkdown, formatDiffPretty } from "../src/diff-engine.js";
import { inspectToken } from "../src/inspector.js";
import { evaluateLazorKitGuard } from "../src/lazorkit-guard.js";
import { compactReportForMcp, startMcpStdioServer } from "../src/mcp-server.js";
import { buildMicroscopeAlert } from "../src/microscope-adapter.js";
import {
  evaluatePolicy,
  formatAnnotationsReport,
  formatBatchAnnotations,
  formatMarkdownReport,
  formatSarifReport,
  getPolicyPreset,
  hasPolicyRules,
  listRejectedPolicyKeys,
  parsePolicyObject,
  POLICY_PRESET_NAMES
} from "../src/policy-engine.js";
import { PRESETS } from "../src/presets.js";
import { inspectProgram } from "../src/program-inspector.js";
import { getMintAddress } from "../src/report-utils.js";
import { RISK_FACTOR_IDS } from "../src/risk-engine.js";
import { auditAlertSignalsCsv } from "../src/cluster-engine.js";
import { inspectTransaction } from "../src/tx-firewall.js";
import { scanTokens } from "../src/solscan-client.js";
import { VERSION } from "../src/version.js";

const C = {
  reset: "\x1b[0m",
  bold: "\x1b[1m",
  dim: "\x1b[2m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
  red: "\x1b[31m",
  cyan: "\x1b[36m",
  magenta: "\x1b[35m",
  white: "\x1b[37m"
};

function factorIdLines() {
  const lines = [];
  for (let i = 0; i < RISK_FACTOR_IDS.length; i += 3) {
    lines.push(
      `  ${RISK_FACTOR_IDS.slice(i, i + 3).map((id) => id.padEnd(36)).join("").trimEnd()}`
    );
  }
  return lines.join("\n");
}

function printUsage() {
  console.log(`
${C.bold}${C.cyan}SolScope${C.reset} v${VERSION} — Zero-API-key Solana Token Risk, Token-2022 & Slippage Inspector

${C.bold}Usage:${C.reset}
  solscope <mint-address | preset-symbol> [options]       Inspect one token (default command)
  solscope compare <MINT_A> <MINT_B> [options]            Side-by-side comparison of two tokens
  solscope batch <M1,M2,...> [options]                    Inspect up to 10 tokens (3 at a time)
  solscope program <PROGRAM_ID> [options]                 Loader + upgrade authority of any program
  solscope diff <before.json> <after.json | --live>       Regression diff of two JSON snapshots
  solscope guard <mint> [--amount 1000] [--action swap] [--json]  LazorKit AI-Agent Guardrail
  solscope tx <TX_SIG | BASE64_TX> [--simulate] [--mock [drainer|safe|v0-approve|hidden-cpi]] [--json]
  solscope gate <BASE64_TX | preset> [--mock] [--max-sol 1] [--daily-cap 5] [--reserve 0.5]
                [--spent 0] [--balance 10] [--allow A,B] [--kill-switch] [--json]   Agent signer policy gate
  solscope bundle <MINT> [--mock] [--tx <b64|preset>] [--partner-fixtures] [--json]   Hash-linked audit bundle
  solscope bundle --verify <bundle.json>                          Re-verify every SHA-256 layer hash
  solscope replay [--json]                                        12/12 real wire-byte judge replay + hash chain
  solscope benchmark [--json]                                     Measured MCP brief-vs-full token savings
  solscope clusters <MINT | --csv signals.csv [--trades trades.csv]> [--mock] [--json]
  solscope radar    [--limit 8] [--no-quotes] [--mock] [--json]   # Live Solscan Pro L2 trending cabal + tax radar
  solscope scan [--platform pumpfun|meteora|all] [--min-liq 5000] [--mock]  Launchpad new-token radar
  solscope mcp                                                    Token-frugal MCP stdio server
  solscope <mint> --brief | --microscope                          Compact LLM JSON / Microscope alert
  solscope init-policy [preset] [--json]                  Print a starter policy preset (${POLICY_PRESET_NAMES.join(" | ")})
  solscope --presets

${C.bold}Output:${C.reset}
  --json              Full structured JSON (all commands)
  --md                GitHub-ready Markdown (inspect, compare, batch, diff)
  --sarif             SARIF 2.1.0 for GitHub Code Scanning (inspect)
  --annotations       GitHub Actions workflow annotations (inspect, batch)

${C.bold}Policy gate (inspect, batch):${C.reset}
  --max-risk <N>           Fail when the risk score exceeds N (0-100)
  --fail-on <F1,F2>        Fail when any listed risk factor is present (inspect only; IDs below,
                           case-insensitive, "_" or "-"; "t22-*" style wildcards match active factors)
  --policy <file>          Evaluate a JSON policy file (see solscope.policy.json)
  --policy-preset <name>   Evaluate a built-in preset (${POLICY_PRESET_NAMES.join(" | ")})

${C.bold}Diff:${C.reset}
  --live                   Compare the snapshot against a fresh live inspection
  --fail-on-regression     Exit 2 when a critical regression is found

${C.bold}General:${C.reset}
  --rpc <url>         Use custom Solana RPC URL (enables direct getTokenLargestAccounts)
  --no-quotes         Skip live Jupiter round-trip quotes (faster, analytical model only)
  --no-l2-proofs      Disable checked-in SHA-256 verified Solscan L2 capture overlay in zero-key CLI
  --fail-on-limit     For guard: return exit code 3 on LIMIT decisions (requiring human approval) even when amount <= safe cap
  --mock              Run deterministic offline fixtures through the same rules (no network/key)
  --presets           List built-in verified Solana mainnet presets
  -h, --help          Show this help message

${C.bold}Exit codes:${C.reset}
  0 pass · 2 policy/regression gate failed · 1 usage or runtime error

${C.bold}Risk factor IDs for --fail-on:${C.reset}
${factorIdLines()}

${C.bold}Examples:${C.reset}
  solscope RAY
  solscope PYUSD --policy-preset regulated-stable --md
  solscope PYUSD --max-risk 40 --fail-on t22-permanent-delegate
  solscope BERN --policy solscope.policy.json --sarif > solscope.sarif
  solscope init-policy defi-collateral > solscope.policy.json
  solscope compare USDC PYUSD --md
  solscope batch RAY,JUP,BONK --policy-preset strict-listing --annotations
  solscope program TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb
  solscope RAY --json > before.json && solscope diff before.json --live --fail-on-regression
  solscope EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v --json
  solscope bundle SOLC --mock --tx drainer --partner-fixtures --json > solscope-audit-bundle.json
  solscope bundle --verify solscope-audit-bundle.json
  solscope gate safe --mock --kill-switch
  solscope clusters --csv fixtures/signals.csv --trades fixtures/trades.csv
`);
}

function tierColor(tier) {
  if (tier === "LOW") return C.green;
  if (tier === "MODERATE") return C.cyan;
  if (tier === "ELEVATED") return C.yellow;
  return C.red;
}

function bar(pct, width = 22) {
  const filled = Math.max(0, Math.min(width, Math.round((pct / 100) * width)));
  return "█".repeat(filled) + "░".repeat(width - filled);
}

function ownerBadge(h) {
  if (h.ownerType === "verified-protocol-pda") return `${C.green}[PDA Vault${h.pdaControllerLabel ? `: ${h.pdaControllerLabel}` : ""}]${C.reset}`;
  if (h.ownerType === "multisig-pda") return `${C.yellow}[Multisig PDA${h.pdaControllerLabel ? `: ${h.pdaControllerLabel}` : ""}]${C.reset}`;
  if (h.ownerType === "unverified-pda") return `${C.magenta}[Unverified PDA]${C.reset}`;
  if (h.ownerType === "eoa-wallet") return `${C.cyan}[EOA]${C.reset}`;
  return "";
}

function renderPretty(r) {
  const tc = tierColor(r.risk.tier);
  const cluProv = r.walletClusters?.provenance || null;
  const provBanner = r.mockMode
    ? `${C.yellow}${C.bold}[OFFLINE MOCK]${C.reset}`
    : cluProv?.isCached
      ? `${C.yellow}${C.bold}[LIVE + CACHED L2 ${String(cluProv.capturedAtUtc || "").slice(0, 16).replace("T", " ")} UTC]${C.reset}`
      : `${C.green}${C.bold}[LIVE]${C.reset}`;
  console.log("");
  console.log(`${C.bold}${C.cyan}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${C.reset}`);
  console.log(
    `${C.bold}  SOLSCOPE${C.reset} ${provBanner}  ${C.bold}${r.identity.symbol}${C.reset} (${r.identity.name})  ` +
      `${r.mint.isToken2022 ? `${C.magenta}[Token-2022 · ${r.mint.accountBytes}B]${C.reset}` : `${C.cyan}[SPL Token · ${r.mint.accountBytes}B]${C.reset}`}  ` +
      `${tc}${C.bold}RISK ${r.risk.score}/100 (${r.risk.tier})${C.reset}`
  );
  console.log(`${C.bold}${C.cyan}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${C.reset}`);
  // v1.4.0: the CLI prints the SAME unified ticket model the browser renders (src/trade-ticket.js).
  const ticket = buildTradeTicket(r);
  const tcol = (st) => (st === "danger" ? C.red : st === "warn" || st === "unknown" ? C.yellow : C.green);
  const vcol = ticket.verdict === "BLOCK" ? C.red : ticket.verdict === "LIMIT" ? C.yellow : C.green;
  console.log(`  ${C.bold}3-SECOND TRADE TICKET${C.reset}  ${vcol}${C.bold}${ticket.verdict}${C.reset} ${C.dim}(advisory · ${ticket.riskScore}/100 ${ticket.riskTier})${C.reset}`);
  if (ticket.bottomLine) console.log(`  ${vcol}${C.bold}→ ${ticket.bottomLine}${C.reset}`);
  console.log(`    DRAIN:     ${tcol(ticket.drain.status)}${ticket.drain.value}${C.reset} ${C.dim}— ${ticket.drain.detail}${C.reset}`);
  console.log(`    TAX:       ${tcol(ticket.tax.status)}${ticket.tax.value}${C.reset} ${C.dim}— ${ticket.tax.detail}${C.reset}`);
  console.log(`    CABAL:     ${tcol(ticket.cabal.status)}${ticket.cabal.value}${C.reset} ${C.dim}— ${ticket.cabal.detail}${C.reset}`);
  console.log(`    EXIT COST: ${tcol(ticket.exitCost.status)}${ticket.exitCost.value}${C.reset} ${C.dim}— ${ticket.exitCost.detail}${C.reset}`);
  console.log(`  Mint:       ${r.mint.mint}`);
  console.log(
    `  Price:      ${r.identity.priceUsd != null ? formatUsd(r.identity.priceUsd) : "N/A"}   ` +
      `MCap: ${formatUsd(r.identity.mcapUsd)}   ` +
      `Total DEX Liq: ${formatUsd(r.pools.totalLiquidityUsd)}   ` +
      `24h Vol: ${formatUsd(r.pools.totalVolume24hUsd)}`
  );
  console.log(
    `  Supply:     ${r.mint.isNativeWrappedSol ? "Dynamic (Wrapped SOL mint stores 0)" : `${r.mint.supplyDisplay} (${r.mint.decimals} decimals)`}`
  );
  console.log(
    `  Raw Supply: ${C.dim}${r.mint.supplyRaw} base units (exact BigInt)${C.reset}`
  );
  console.log(
    `  Mint Auth:  ${r.mint.mintAuthority ? `${C.yellow}ACTIVE (${r.mint.mintAuthority})${C.reset}` : `${C.green}REVOKED (null)${C.reset}`}`
  );
  console.log(
    `  Freeze:     ${r.mint.freezeAuthority ? `${C.yellow}ACTIVE (${r.mint.freezeAuthority})${C.reset}` : `${C.green}REVOKED (null)${C.reset}`}`
  );

  if (r.mint.isToken2022) {
    console.log(
      `  T22 Ext(${r.mint.extensions.length}): ${C.magenta}${r.mint.extensionSummary.names.join(", ") || "None"}${C.reset}`
    );
    if (r.mint.extensionSummary.hasActiveTransferFee) {
      const sched = r.mint.extensionSummary.transferFeeSchedule;
      const epochNote = sched?.epochKnown ? ` [epoch ${sched.currentEpoch}]` : "";
      console.log(
        `  ${C.yellow}⚠ Transfer Fee: ${(r.mint.extensionSummary.transferFeeBps / 100).toFixed(2)}% (${r.mint.extensionSummary.transferFeeBps} bps)${epochNote}${C.reset}`
      );
    }
    if (r.mint.extensionSummary.permanentDelegate) {
      console.log(`  ${C.yellow}⚠ Permanent Delegate: ${r.mint.extensionSummary.permanentDelegate}${C.reset}`);
    }
    const scaled = r.mint.extensionSummary.scaledUiAmount;
    if (scaled) {
      console.log(
        `  ${C.yellow}⚠ Scaled UI Amount: multiplier ${scaled.multiplier}× (authority ${scaled.authority || "none"})${C.reset}`
      );
    }
    const hook = r.transferHookProgram;
    if (hook) {
      const state =
        hook.immutable === true
          ? `${C.green}IMMUTABLE${C.reset}`
          : hook.immutable === false
            ? `${C.red}UPGRADEABLE by ${hook.upgradeAuthority}${C.reset}`
            : `${C.yellow}UNVERIFIED${hook.error ? ` (${hook.error})` : ""}${C.reset}`;
      console.log(`  Transfer Hook: ${hook.programId} — ${state}`);
      const meta = hook.extraAccountMetaList;
      if (meta) {
        const metaTxt =
          meta.exists === true
            ? `${meta.extraAccountCount} extra accounts (${meta.writableCount} writable, ${meta.signerCount} signer)`
            : meta.exists === false
              ? "PDA uninitialized"
              : `unverified (${meta.decodeError || "RPC error"})`;
        console.log(`  ExtraAccountMetaList: ${meta.pda || "—"} — ${C.dim}${metaTxt}${C.reset}`);
      }
    }
    if (r.integrationReadiness) {
      console.log(
        `  Integration Readiness: ${C.cyan}${r.integrationReadiness.status}${C.reset} (${r.integrationReadiness.itemCount} checklist item${r.integrationReadiness.itemCount === 1 ? "" : "s"})`
      );
    }
  }

  if (r.signals && Array.isArray(r.signals.items)) {
    const sc = r.signals.counts || {};
    console.log(
      `\n${C.bold}  5-State Risk Signals${C.reset}  ${C.red}${sc.alert || 0} alert${C.reset} · ${C.yellow}${sc.observation || 0} obs${C.reset} · ${C.green}${sc.pass || 0} pass${C.reset} · ${C.dim}${sc.unavailable || 0} unavail · ${sc.notApplicable || 0} n/a${C.reset}`
    );
    for (const s of r.signals.items) {
      if (s.state === "alert" || s.state === "observation") {
        const col = s.state === "alert" ? C.red : C.yellow;
        console.log(`  [${col}${s.state.toUpperCase().padEnd(11)}${C.reset}] ${C.bold}${s.title}${C.reset} — ${C.dim}${s.detail}${C.reset}`);
      }
    }
  }

  console.log(`\n${C.bold}  Execution Risk Breakdown (${r.risk.score}/100 · ${r.risk.tier})${C.reset}`);
  for (const f of r.risk.factors) {
    const badge = f.points > 0 ? `${C.yellow}+${String(f.points).padStart(2, " ")}${C.reset}` : `${C.green} +0${C.reset}`;
    console.log(`  [${badge}] ${C.bold}${f.title}${C.reset} — ${C.dim}${f.detail}${C.reset}`);
  }

  console.log(`\n${C.bold}  Multi-Size Slippage & Round-Trip Cost${C.reset} ${C.dim}(LP fee=${r.slippage.lpFeeBpsUsed}bps, T22 tax=${r.slippage.transferFeeBpsUsed}bps)${C.reset}`);
  console.log(
    `  ${"Size".padEnd(10)} ${"CP 1-Way".padEnd(12)} ${"CP RT Cost".padEnd(15)} ${"Jupiter Live RT".padEnd(18)} Route`
  );
  for (const row of r.slippage.rows) {
    const sz = `$${row.tradeUsd.toLocaleString()}`.padEnd(10);
    const cp1 = row.constantProduct.available ? `${row.constantProduct.oneWayImpactBps.toFixed(1)} bps`.padEnd(12) : "N/A".padEnd(12);
    const cpRt = row.constantProduct.available ? `${row.constantProduct.roundTripModelBps.toFixed(1)} bps`.padEnd(15) : "N/A".padEnd(15);
    const jupRt = row.jupiterLive?.available
      ? `${row.jupiterLive.roundTripBps.toFixed(1)} bps ($${row.jupiterLive.roundTripLossUsd.toFixed(2)})`.padEnd(18)
      : `${(row.jupiterLive?.error || "N/A").slice(0, 16)}`.padEnd(18);
    const route = row.jupiterLive?.available ? row.jupiterLive.buyRoute.join(" → ") : "-";
    console.log(`  ${sz} ${cp1} ${cpRt} ${jupRt} ${C.dim}${route}${C.reset}`);
  }

  console.log(`\n${C.bold}  Top-10 Holder Concentration${C.reset} ${C.dim}(${r.holders.sourceLabel})${C.reset}`);
  if (typeof r.holders.top10Pct === "number") {
    console.log(`  Top-10 Total:     ${C.bold}${r.holders.top10Pct.toFixed(2)}%${C.reset}  ${bar(r.holders.top10Pct)}`);
    if (typeof r.holders.effectiveTop10Pct === "number") {
      const ownersNote =
        typeof r.holders.distinctOwnerCount === "number"
          ? ` (${r.holders.distinctOwnerCount} unique owners, top owner ${r.holders.topOwnerPctFormatted})`
          : "";
      console.log(
        `  Effective Top-10: ${C.bold}${C.green}${r.holders.effectiveTop10Pct.toFixed(2)}%${C.reset}  ${bar(r.holders.effectiveTop10Pct)} ${C.dim}${ownersNote}${C.reset}`
      );
    }
    for (const h of r.holders.topHolders.slice(0, 5)) {
      const lbl = h.knownLabel ? ` [${h.knownLabel}]` : "";
      const ob = ownerBadge(h);
      console.log(
        `  #${String(h.rank).padEnd(2)} ${h.address.slice(0, 6)}..${h.address.slice(-4)}  ${h.pctFormatted.padStart(7)}  ${bar(h.pct, 16)}  ${C.dim}${h.amountDisplay}${lbl}${C.reset}${ob ? ` ${ob}` : ""}`
      );
    }
  } else {
    console.log(`  ${C.dim}${r.holders.rpcNote || "Not available"}${C.reset}`);
  }

  console.log(
    `\n${C.dim}  RPC: ${r.telemetry.rpcEndpoint} (slot ${r.telemetry.rpcSlot ?? "?"}) · Completed in ${r.elapsedMs}ms${C.reset}\n`
  );
}

function renderPolicyPretty(result) {
  const head = result.passed ? `${C.green}${C.bold}POLICY PASS${C.reset}` : `${C.red}${C.bold}POLICY FAIL${C.reset}`;
  console.log(`  ${head}  ${C.dim}${result.summary}${C.reset}`);
  for (const v of result.violations) {
    console.log(`  ${C.red}✗${C.reset} ${C.bold}${v.rule}${C.reset} — ${v.message}`);
  }
  for (const s of result.skipped) {
    console.log(`  ${C.yellow}?${C.reset} ${C.bold}${s.rule}${C.reset} not checked — ${C.dim}${s.reason}${C.reset}`);
  }
  console.log("");
}

function renderProgramPretty(p) {
  const state =
    p.immutable === true
      ? `${C.green}${C.bold}IMMUTABLE${C.reset}`
      : p.immutable === false
        ? `${C.red}${C.bold}UPGRADEABLE${C.reset}`
        : `${C.yellow}${C.bold}UNKNOWN${C.reset}`;
  console.log("");
  console.log(`${C.bold}  SOLSCOPE PROGRAM${C.reset}  ${p.programId}  ${state}`);
  console.log(`  Owner (loader):    ${p.owner} ${C.dim}(${p.loaderType})${C.reset}`);
  console.log(`  Executable:        ${p.executable}`);
  console.log(`  ProgramData:       ${p.programDataAddress ?? "—"}`);
  console.log(`  Last deploy slot:  ${p.lastDeploySlot ?? "—"}`);
  console.log(`  Upgrade authority: ${p.upgradeAuthority ?? (p.immutable === true ? "none (immutable)" : "—")}`);
  if (p.note) console.log(`  ${C.dim}${p.note}${C.reset}`);
  if (p.error) console.log(`  ${C.yellow}${p.error}${C.reset}`);
  console.log("");
}

async function readJsonFile(path, label) {
  let text;
  try {
    text = await readFile(path, "utf8");
  } catch (err) {
    throw new CliUsageError(`Cannot read ${label} "${path}": ${err.code || err.message}`);
  }
  try {
    return JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    throw new CliUsageError(`${label} "${path}" is not valid JSON`);
  }
}

async function readSnapshot(path) {
  const data = await readJsonFile(path, "Snapshot");
  if (!data || typeof data !== "object" || !data.mint || typeof data.mint !== "object" || !data.risk) {
    throw new CliUsageError(`Snapshot "${path}" is not a SolScope JSON report (run: solscope <MINT> --json > ${path})`);
  }
  return data;
}

/** Combine --policy or --policy-preset with --max-risk / --fail-on overrides. Returns null when no rule is active. */
async function loadPolicy(opts) {
  const unknownCliFlags = opts.failOn.filter((id) => !id.includes("*") && !RISK_FACTOR_IDS.includes(id));
  if (unknownCliFlags.length > 0) {
    throw new CliUsageError(
      `Unknown risk factor ID for --fail-on: ${unknownCliFlags.join(", ")}\nValid IDs: ${RISK_FACTOR_IDS.join(", ")}`
    );
  }

  let basePolicy = parsePolicyObject(null);
  if (opts.policyPreset) {
    basePolicy = parsePolicyObject(getPolicyPreset(opts.policyPreset));
  } else if (opts.policyPath) {
    const raw = await readJsonFile(opts.policyPath, "Policy file");
    if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
      throw new CliUsageError(`Policy file "${opts.policyPath}" must contain a JSON object`);
    }
    const rejected = listRejectedPolicyKeys(raw);
    if (rejected.length > 0) {
      console.error(`${C.yellow}Warning:${C.reset} ignoring unsupported policy keys: ${rejected.join(", ")}`);
    }
    basePolicy = parsePolicyObject(raw);
    const unknownFileFlags = (basePolicy.failOnFlags || []).filter(
      (id) => !id.includes("*") && !RISK_FACTOR_IDS.includes(id)
    );
    if (unknownFileFlags.length > 0) {
      throw new CliUsageError(`Policy file "${opts.policyPath}" contains unknown failOnFlags: ${unknownFileFlags.join(", ")}`);
    }
    if (!hasPolicyRules(basePolicy)) {
      throw new CliUsageError(`Policy file "${opts.policyPath}" contains no enforceable rules (fail-closed)`);
    }
  }

  const merged = { ...basePolicy };
  if (opts.maxRisk !== null) merged.maxRiskScore = opts.maxRisk;
  if (opts.failOn.length > 0) merged.failOnFlags = [...(basePolicy.failOnFlags || []), ...opts.failOn];

  const policy = parsePolicyObject(merged);
  return hasPolicyRules(policy) ? policy : null;
}

async function runInspect(opts) {
  const policy = await loadPolicy(opts);
  const report = await inspectToken(opts.targets[0], {
    rpcUrl: opts.rpcUrl,
    enableLiveQuotes: opts.enableLiveQuotes,
    useVerifiedL2Proofs: opts.useVerifiedL2Proofs !== false,
    fresh: true,
    mock: opts.mock
  });
  const result = policy ? evaluatePolicy(report, policy) : null;

  if (opts.format === "json") {
    console.log(JSON.stringify(result ? { ...report, policy: result } : report, null, 2));
  } else if (opts.format === "md") {
    console.log(formatMarkdownReport(report, result));
  } else if (opts.format === "sarif") {
    console.log(JSON.stringify(formatSarifReport(report, result), null, 2));
  } else if (opts.format === "annotations") {
    console.log(formatAnnotationsReport(report, result));
  } else if (opts.format === "brief") {
    console.log(JSON.stringify(compactReportForMcp(report, opts.amountUsd)));
  } else if (opts.format === "microscope") {
    console.log(JSON.stringify(buildMicroscopeAlert(report), null, 2));
  } else {
    renderPretty(report);
    if (result) renderPolicyPretty(result);
  }
  return result ? result.exitCode : 0;
}

async function runCompare(opts) {
  const inspectOpts = { rpcUrl: opts.rpcUrl, enableLiveQuotes: opts.enableLiveQuotes, useVerifiedL2Proofs: opts.useVerifiedL2Proofs !== false, mock: Boolean(opts.mock), fresh: true };
  const [a, b] = await Promise.all(opts.targets.map((t) => inspectToken(t, inspectOpts)));
  const comparison = compareReports(a, b);
  if (opts.format === "json") console.log(JSON.stringify({ comparison, a, b }, null, 2));
  else if (opts.format === "md") console.log(formatCompareMarkdown(comparison));
  else console.log(`\n${formatComparePretty(comparison)}\n`);
  return 0;
}

async function runBatchCommand(opts) {
  const policy = await loadPolicy(opts);
  const batch = await runBatch(opts.targets, {
    inspect: inspectToken,
    policy,
    rpcUrl: opts.rpcUrl,
    enableLiveQuotes: opts.enableLiveQuotes,
    useVerifiedL2Proofs: opts.useVerifiedL2Proofs !== false,
    mock: Boolean(opts.mock),
    fresh: true
  });
  if (opts.format === "json") console.log(JSON.stringify(batch, null, 2));
  else if (opts.format === "md") console.log(formatBatchMarkdown(batch));
  else if (opts.format === "annotations") console.log(formatBatchAnnotations(batch));
  else console.log(`\n${formatBatchPretty(batch)}\n`);
  return batch.exitCode;
}

async function runProgram(opts) {
  const result = await inspectProgram(opts.targets[0], { rpcUrl: opts.rpcUrl, verifyProgramDataPda: true });
  if (opts.format === "json") console.log(JSON.stringify(result, null, 2));
  else renderProgramPretty(result);
  return result?.error ? 1 : 0;
}

async function runDiff(opts) {
  const before = await readSnapshot(opts.targets[0]);
  let after;
  if (opts.live) {
    const mint = getMintAddress(before);
    if (!mint) throw new CliUsageError(`Snapshot "${opts.targets[0]}" has no mint address to re-inspect`);
    after = await inspectToken(mint, { rpcUrl: opts.rpcUrl, enableLiveQuotes: opts.enableLiveQuotes, fresh: true });
  } else {
    after = await readSnapshot(opts.targets[1]);
  }
  const diff = diffReports(before, after);
  if (opts.format === "json") console.log(JSON.stringify(diff, null, 2));
  else if (opts.format === "md") console.log(formatDiffMarkdown(diff));
  else console.log(`\n${formatDiffPretty(diff)}\n`);
  return opts.failOnRegression && diff.hasCriticalRegression ? 2 : 0;
}

async function runGuard(opts) {
  const hasCustomPolicy = Boolean(opts.policyPath || opts.maxRisk !== null || (opts.failOn && opts.failOn.length > 0));
  const customPolicy = hasCustomPolicy ? await loadPolicy({ ...opts, policyPreset: null }) : null;
  const report = await inspectToken(opts.targets[0], {
    rpcUrl: opts.rpcUrl,
    enableLiveQuotes: opts.enableLiveQuotes,
    useVerifiedL2Proofs: opts.useVerifiedL2Proofs !== false,
    mock: Boolean(opts.mock),
    fresh: true
  });
  const guard = evaluateLazorKitGuard(report, {
    amountUsd: opts.amountUsd,
    action: opts.action,
    preset: opts.policyPreset || "agent-wallet"
  });
  if (customPolicy) {
    const policyResult = evaluatePolicy(report, customPolicy);
    guard.customPolicy = policyResult;
    if (!policyResult.passed) {
      for (const v of policyResult.violations || []) {
        const msg = `Policy violation (${v.rule}): ${v.message}`;
        if (!guard.hardBlockReasons.includes(msg)) guard.hardBlockReasons.push(msg);
      }
      guard.decision = "BLOCK";
      guard.allow = false;
      guard.maxSafeTradeUsd = 0;
      if (guard.recommendedSessionPolicy && typeof guard.recommendedSessionPolicy === "object") {
        guard.recommendedSessionPolicy = {
          ...guard.recommendedSessionPolicy,
          maxAmountUsd: 0,
          maxSlippageBps: 50,
          ttlSeconds: 300,
          allowedActions: [],
          requireHumanApproval: true
        };
      }
      const safeSlot = Number.isInteger(report?.telemetry?.rpcSlot) && report.telemetry.rpcSlot >= 0 ? report.telemetry.rpcSlot : 0;
      guard.policyDigest = sha256Hex(canonicalJson({
        schema: guard.schema || "solscope.lazorkit-guard.v1",
        mint: guard.mint,
        slot: safeSlot,
        preset: guard.preset,
        action: guard.action,
        decision: guard.decision,
        maxSafeTradeUsd: guard.maxSafeTradeUsd,
        hardBlockReasons: guard.hardBlockReasons
      }));
      guard.verdictParity = guard.decision === guard.executionVerdict;
      guard.parityNote = guard.verdictParity
        ? null
        : `Custom policy escalated ${guard.executionVerdict} -> ${guard.decision} (${guard.hardBlockReasons.slice(0, 2).join("; ")}).`;
    }
  }
  if (opts.format === "json") {
    console.log(JSON.stringify(guard, null, 2));
  } else {
    const badge = guard.decision === "ALLOW" ? C.green : guard.decision === "LIMIT" ? C.yellow : C.red;
    console.log(`\n${C.bold}SolScope LazorKit AI-Agent Guardrail${C.reset}  ${badge}[${guard.decision}]${C.reset}`);
    console.log(`  Token:          ${guard.symbol} (${guard.mint})`);
    console.log(`  Action/Amount:  ${guard.action} $${guard.requestedAmountUsd}  |  Max Safe Cap: $${guard.maxSafeTradeUsd}`);
    console.log(`  Risk / Wash:    ${guard.riskScore}/100 (${guard.riskTier})  |  Wash Volume: ${guard.washVolumeStatus}`);
    const th = guard.presetThresholds || {};
    console.log(`  Unified Parity: ${guard.verdictParity ? C.green + "ALIGNED" : C.yellow + "POLICY-STRICTER"}${C.reset} (Ticket=${guard.executionVerdict || guard.decision} · Preset=${guard.preset} ALLOW<30 / LIMIT 30-${th.limitMaxScore ?? 49} / BLOCK>=${th.blockMinScore ?? 50})`);
    if (guard.telemetryNote) console.log(`  ${C.dim}Telemetry:      ${guard.telemetryNote}${C.reset}`);
    console.log(`  Policy Digest:  ${guard.policyDigest.slice(0, 24)}...`);
    if (guard.hardBlockReasons.length > 0) {
      console.log(`  ${C.red}Hard Blocks:${C.reset}`);
      for (const r of guard.hardBlockReasons) console.log(`    - ${r}`);
    }
    if (guard.warnings.length > 0) {
      console.log(`  ${C.yellow}Warnings:${C.reset}`);
      for (const w of guard.warnings) console.log(`    - ${w}`);
    }
    console.log("");
  }
  if (guard.decision === "BLOCK") return 2;
  if (guard.decision === "LIMIT" && opts.failOnLimit) return 3;
  return guard.allow ? 0 : 2;
}

async function runScan(opts) {
  const res = await scanTokens({
    platform: opts.platform,
    minLiquidity: opts.minLiquidity,
    minVolume24h: opts.minVolume24h,
    limit: opts.limit,
    mock: opts.mock
  });
  if (opts.format === "json") {
    console.log(JSON.stringify(res, null, 2));
    return res.ok ? 0 : 1;
  }
  console.log(`\n${C.bold}${C.cyan}SolScope Launchpad Radar${C.reset}  ${C.dim}(${res.source})${C.reset}`);
  console.log(`  Matched: ${res.totalMatched} token(s) | platform=${res.filters.platform} minLiq=${res.filters.minLiquidity} minVol24h=${res.filters.minVolume24h}\n`);
  if (!res.results || res.results.length === 0) {
    console.log(`  ${C.dim}No tokens matched the current scan filters.${C.reset}\n`);
    return res.ok ? 0 : 1;
  }
  console.log(`  ${"Symbol".padEnd(10)} ${"Platform".padEnd(17)} ${"Liquidity".padEnd(11)} ${"24h Vol".padEnd(11)} ${"Signals".padEnd(16)} Alerts`);
  for (const r of res.results) {
    const sig = `${r.counts.alert}A / ${r.counts.observation}O / ${r.counts.pass}P`;
    const alertTxt = r.alerts.length > 0 ? `${C.red}${r.alerts.join("; ")}${C.reset}` : `${C.green}None${C.reset}`;
    console.log(
      `  ${String(r.symbol).slice(0, 9).padEnd(10)} ${String(r.platformLabel).slice(0, 16).padEnd(17)} ${formatUsd(r.liquidityUsd).padEnd(11)} ${formatUsd(r.volume24hUsd).padEnd(11)} ${sig.padEnd(16)} ${alertTxt}`
    );
  }
  console.log("");
  return res.ok ? 0 : 1;
}

async function runClusters(opts) {
  if (opts.csvPath) {
    const signalsCsv = await readFile(opts.csvPath, "utf8");
    const tradesCsv = opts.tradesPath ? await readFile(opts.tradesPath, "utf8") : "";
    const audit = auditAlertSignalsCsv({ signalsCsv, tradesCsv });
    if (opts.format === "json") {
      console.log(JSON.stringify(audit, null, 2));
      return 0;
    }
    console.log(`
${C.bold}${C.cyan}SolScope Wallet-Cluster Signal Audit${C.reset}  ${C.dim}(offline CSV mode)${C.reset}`);
    console.log(`  Alerts: ${audit.totalAlerts} | Sybil-Cluster Alerts: ${audit.sybilAlertCount} (${audit.sybilAlertPct}%) | Co-Buy Pairs: ${audit.strongCoBuyPairs.length}`);
    const g = audit.preSignalGating;
    console.log(`  Pre-Signal Gating: ${g.enabled ? "ON" : "OFF"} (${g.alertsGated} gated, ${g.tradesExcludedAsLeakage} post-signal trade(s) excluded as leakage, ${g.invalidTimestampRows} invalid-timestamp row(s) never linked)
`);
    for (const a of audit.alerts) {
      const col = a.sybilSuspected ? C.red : C.green;
      const fo = a.followerOutcome;
      const ret = fo.gross24hPct !== null ? `  24h gross ${fo.gross24hPct}% -> net ${fo.net24hPct}%` : "";
      const unres = a.unresolvedWallets.length ? `  ${C.dim}unresolved: ${a.unresolvedWallets.map((u) => `${u.wallet}(${u.reason})`).join(", ")}${C.reset}` : "";
      console.log(`  #${a.index} ${a.token}  wallets=${a.alertedWallets} -> at most ${a.atMostEffectiveActors} effective actor(s)  ${col}${a.verdict}${C.reset}${ret}${unres}`);
    }
    const fr = audit.followerOutcomeReplay;
    const sy = fr.cohorts.SYBIL_CLUSTER;
    const og = fr.cohorts.ORGANIC_UNLINKED;
    if (sy.withReturns24h > 0 || og.withReturns24h > 0) {
      console.log(`
  ${C.bold}Follower Outcome Replay${C.reset} ${C.dim}(${fr.model.feePerSidePct}%/side = ~${fr.model.nominalRoundTripPct}% round trip${fr.model.entryDragApplied ? ` + ${fr.model.entryDragWindowSec}s entry drag` : ""})${C.reset}`);
      console.log(`    SYBIL_CLUSTER    n=${sy.alerts}  24h median gross ${sy.grossMedian24hPct}% -> net ${C.red}${sy.netMedian24hPct}%${C.reset}  net win rate ${sy.netWinRate24hPct}%`);
      console.log(`    ORGANIC_UNLINKED n=${og.alerts}  24h median gross ${og.grossMedian24hPct}% -> net ${C.green}${og.netMedian24hPct}%${C.reset}  net win rate ${og.netWinRate24hPct}%`);
      console.log(`    Verdict: ${fr.verdict}`);
    }
    console.log("");
    return 0;
  }

  const report = await inspectToken(opts.targets[0], {
    rpcUrl: opts.rpcUrl,
    enableLiveQuotes: false,
    useVerifiedL2Proofs: opts.useVerifiedL2Proofs !== false,
    mock: Boolean(opts.mock)
  });
  const clu = report.walletClusters;
  if (opts.format === "json") {
    console.log(JSON.stringify({ mint: report.identity.mint, symbol: report.identity.symbol, walletClusters: clu }, null, 2));
    return 0;
  }
  const color = clu.verdict === "CABAL_ALERT" ? C.red : clu.verdict === "COORDINATED_OBSERVATION" ? C.yellow : clu.verdict === "INDEPENDENT_PASS" ? C.green : C.dim;
  const provTag = clu.provenance?.isCached
    ? `  ${C.yellow}[Cached L2 ${String(clu.provenance.capturedAtUtc || "").slice(0, 16).replace("T", " ")} UTC]${C.reset}`
    : report.mockMode ? `  ${C.yellow}[OFFLINE MOCK]${C.reset}` : `  ${C.dim}[LIVE]${C.reset}`;
  console.log(`
${C.bold}${C.cyan}SolScope Wallet-Cluster Forensics${C.reset}  ${C.bold}${report.identity.symbol}${C.reset} (${report.identity.mint})${provTag}`);
  console.log(`  Verdict: ${color}${clu.verdict}${C.reset} — ${clu.headline}`);
  console.log(`  Wallets Analyzed: ${clu.analyzedWalletCount} -> Effective Actors: ${clu.effectiveActorCount} | Collapse: ${(clu.collapseRatio * 100).toFixed(1)}% | HHI: ${clu.rawHhi} -> ${clu.effectiveHhi} (+${clu.hhiDelta})`);
  console.log(`  ${clu.actorBoundStatement} | funder ${clu.funderCoverage.covered}/${clu.funderCoverage.total} · timing ${clu.timingCoverage.covered}/${clu.timingCoverage.total}${clu.unresolvedWallets.length ? ` | unresolved ${clu.unresolvedWallets.length}` : ""}`);
  if (clu.clusters.length > 0) {
    console.log("");
    for (const c of clu.clusters) {
      console.log(`  ${C.bold}${c.actorId}${C.reset}: ${c.walletCount} wallets (${c.combinedPct}% supply) | edges=[${c.edgeTypes.join(", ")}]${c.slotSpan !== null ? ` | slotSpan=${c.slotSpan}` : ""}`);
    }
  }
  console.log("");
  return 0;
}

async function runTx(opts) {
  const report = await inspectTransaction(opts.targets[0], {
    mock: Boolean(opts.mock),
    simulate: Boolean(opts.simulate),
    rpcUrl: opts.rpcUrl
  });
  // TX-03: Fail closed with exit code 2 whenever allowSign === false (DRAINER_BLOCK, REJECTED, or WARN).
  const txFail = report.allowSign === false || report.verdict === "DRAINER_BLOCK" || report.verdict === "REJECTED" || (opts.strict && report.verdict !== "SAFE");
  if (opts.format === "json") {
    console.log(JSON.stringify(report, null, 2));
    return txFail ? 2 : 0;
  }
  const col = report.verdict === "DRAINER_BLOCK" ? C.red : report.verdict === "WARN" ? C.yellow : C.green;
  const txModeTag = (report.mockMode || report.source === "mock-fixture") ? `${C.yellow}${C.bold}[OFFLINE MOCK]${C.reset} ` : "";
  console.log(`
${C.bold}${C.cyan}SolScope Pre-Sign Transaction Firewall${C.reset}  ${txModeTag}(${report.version}, ${report.instructionCount} ix, digest=${report.firewallDigest})`);
  console.log(`  Verdict: ${col}${report.verdict}${C.reset} (${report.riskScore}/100) — ${report.summary}`);
  for (const f of report.findings) {
    console.log(`  ${C.red}[${f.id} ${f.severity}]${C.reset} ${f.title}: ${f.detail}`);
  }
  if (report.simulation?.balanceDelta?.evaluated) {
    console.log(`  ${C.dim}Balance-delta diff (${report.simulation.source}): ${report.simulation.balanceDelta.summary}${C.reset}`);
  }
  console.log("");
  return txFail ? 2 : 0;
}

async function resolveGateTxReport(opts) {
  const input = opts.targets[0];
  const fixture = Boolean(opts.mock) || isTxFixturePreset(input);
  return inspectTransaction(input, { mock: fixture, simulate: false, rpcUrl: opts.rpcUrl });
}

async function runGate(opts) {
  const input = opts.targets[0];
  const fixture = Boolean(opts.mock) || isTxFixturePreset(input);
  const report = await resolveGateTxReport(opts);
  const rawTxBase64 = !fixture && report?.source === "raw-base64" && typeof input === "string" ? input.trim() : null;
  const gate = evaluateAgentPolicyGate(report, opts.agentPolicy || {}, opts.agentSession || {}, { rawTxBase64 });
  if (opts.format === "json") {
    console.log(JSON.stringify({ txFirewall: { verdict: report.verdict, allowSign: report.allowSign, riskScore: report.riskScore, firewallDigest: report.firewallDigest, findings: report.findings.map((f) => ({ id: f.id, severity: f.severity, title: f.title })), decodedOutflow: report.decodedOutflow }, gate }, null, 2));
    return gate.allowSign ? 0 : 2;
  }
  const col = gate.decision === "ALLOW" ? C.green : gate.decision === "WARN" ? C.yellow : C.red;
  console.log(`
${C.bold}${C.cyan}SolScope Agent Signer Policy Gate${C.reset}  ${col}${C.bold}[${gate.decisionLabel}]${C.reset} allowSign=${gate.allowSign}  ${C.dim}(advisoryOnly · ${gate.enforcementMode} · not on-chain)${C.reset}`);
  console.log(`  Firewall:      ${report.verdict} (${report.riskScore}/100) rules=[${gate.firewallFindingIds.join(", ") || "none"}]`);
  console.log(`  Tx SOL Out:    ${gate.txSolOut} SOL  |  Spent Today: ${gate.spentTodaySol} SOL -> Projected: ${gate.projectedDailySpendSol} / ${gate.policy.dailySolCap} SOL  |  Remaining: ${gate.remainingDailySol} SOL`);
  console.log(`  Limits:        max ${gate.policy.maxSolPerTx} SOL/tx · reserve floor ${gate.policy.minReserveFloorSol} SOL · priority fee <= ${gate.policy.maxPriorityFeeLamports} lamports · unknown programs ${gate.policy.blockUnknownPrograms ? "BLOCKED" : "allowed"} · kill switch ${gate.killSwitchActive ? `${C.red}ACTIVE${C.reset}` : "off"}`);
  for (const v of gate.violations) console.log(`  ${C.red}[${v.code}]${C.reset} ${v.message}`);
  for (const w of gate.warnings) console.log(`  ${C.yellow}[${w.code}]${C.reset} ${w.message}`);
  for (const n of gate.notEvaluated) console.log(`  ${C.dim}[not evaluated] ${n.rule}: ${n.reason}${C.reset}`);
  console.log(`  Policy Digest: ${gate.policyDigest}
`);
  return gate.allowSign ? 0 : 2;
}

async function runBundle(opts) {
  if (opts.verifyPath) {
    const bundle = await readJsonFile(opts.verifyPath, "audit bundle");
    const v = verifyAuditBundle(bundle);
    if (opts.format === "json") {
      console.log(JSON.stringify(v, null, 2));
    } else {
      const statusBanner = v.ok
        ? `${C.green}${C.bold}${v.trustLevel || "HASH + SEMANTICS VERIFIED (UNSIGNED)"}${C.reset}`
        : `${C.red}${C.bold}VERIFICATION FAILED AT ${String(v.brokenAt).toUpperCase()}${C.reset}`;
      console.log(`
${C.bold}${C.cyan}SolScope Audit Bundle Verification${C.reset}  ${statusBanner}`);
      for (const l of v.layers) console.log(`  [${l.ok ? `${C.green}OK${C.reset}` : `${C.red}BROKEN${C.reset}`}] ${l.name.padEnd(15)} ${l.storedHash || "(missing)"}`);
      console.log(`  bundleSha256: ${bundle?.bundleSha256 ?? "(missing)"} ${v.bundleSha256Matches ? `${C.green}(matches)${C.reset}` : `${C.red}(expected ${v.expectedBundleSha256})${C.reset}`}`);
      if (Array.isArray(v.errors) && v.errors.length > 0) {
        for (const errLine of v.errors) console.log(`  ${C.red}ERROR:${C.reset} ${errLine}`);
      }
      console.log("");
    }
    return v.ok ? 0 : 2;
  }
  const { bundle, verification } = await runAuditBundle({
    mint: opts.targets[0],
    mock: Boolean(opts.mock),
    tx: opts.tx,
    partnerFixtures: Boolean(opts.partnerFixtures),
    simulate: Boolean(opts.simulate),
    policy: opts.agentPolicy,
    session: opts.agentSession,
    allowCallerPrices: true,
    rpcUrl: opts.rpcUrl,
    enableLiveQuotes: opts.enableLiveQuotes,
    useVerifiedL2Proofs: opts.useVerifiedL2Proofs !== false
  });
  if (opts.format === "json") {
    console.log(JSON.stringify(bundle, null, 2));
    return verification.ok ? 0 : 1;
  }
  const sum = summarizeAuditBundle(bundle, verification);
  const isCachedL2Bundle = Boolean(sum.cluster?.provenance?.isCached || sum.cluster?.sourceMode === "cached-solscan-l2");
  const modeTag = sum.subject?.mockMode ? `${C.yellow}[OFFLINE MOCK]${C.reset}` : isCachedL2Bundle ? `${C.yellow}[LIVE + CACHED L2]${C.reset}` : `${C.green}[LIVE]${C.reset}`;
  console.log(`
${C.bold}${C.cyan}SolScope Hash-Linked Audit Bundle${C.reset}  ${modeTag}  ${C.bold}${sum.subject.symbol}${C.reset} (${sum.subject.mint})  ${verification.ok ? `${C.green}SELF-VERIFIED (UNSIGNED)${C.reset}` : `${C.red}VERIFY FAILED${C.reset}`}`);
  console.log(`  bundleSha256:  ${C.bold}${bundle.bundleSha256}${C.reset}`);
  console.log(`  Risk:          ${sum.risk.score}/100 ${sum.risk.tier} -> ${sum.risk.verdict}  |  Cluster: ${sum.cluster.verdict} (at most ${sum.cluster.atMostEffectiveActors} actors, ${sum.cluster.unresolved} unresolved)`);
  console.log(`  Ticket:        DRAIN ${sum.ticket.drain} · TAX ${sum.ticket.tax} · CABAL ${sum.ticket.cabal} · EXIT ${sum.ticket.exitCost}`);
  if (sum.execution) console.log(`  Execution:     ${sum.execution.mockMode ? `OFFLINE FIXTURE preset=${sum.execution.mockPreset || "mock"} · ` : ""}${sum.execution.verdict} allowSign=${sum.execution.allowSign} rules=[${sum.execution.rules.join(", ")}] gate=${sum.execution.gate} (advisoryOnly)`);
  console.log(`  Partner:       Solscan=${sum.partner.solscan} · Birdeye=${sum.partner.birdeye} · RPC=${sum.partner.rpc}`);
  for (const c of bundle.chain) console.log(`  ${C.dim}layer ${c.index} ${c.name.padEnd(15)} ${c.layerHash}${C.reset}`);
  console.log(`  ${C.yellow}notConfirmed (${bundle.notConfirmed.length}):${C.reset}`);
  for (const n of bundle.notConfirmed) console.log(`    - ${n.code} ${C.dim}[${n.layer}]${C.reset}`);
  console.log(`  ${C.dim}Re-run with --json > solscope-audit-bundle.json, then: solscope bundle --verify solscope-audit-bundle.json${C.reset}
`);
  return verification.ok ? 0 : 1;
}

async function runReplay(opts) {
  const res = await runJudgeReplaySuite();
  if (opts.format === "json") {
    console.log(JSON.stringify(res, null, 2));
    return res.allPassed ? 0 : 2;
  }
  console.log(`
${C.bold}${C.cyan}SolScope Judge Replay Workbench${C.reset}  ${res.allPassed ? C.green : C.red}${C.bold}${res.passed} / ${res.total} PASS${C.reset}  ${C.dim}(real Legacy/v0 wire bytes -> firewall -> agent policy gate -> SHA-256 chain)${C.reset}`);
  for (const e of res.entries) {
    console.log(`  #${String(e.idx).padStart(2)} ${e.ok ? `${C.green}PASS${C.reset}` : `${C.red}FAIL${C.reset}`} ${e.final.padEnd(14)} fw=${e.firewall.padEnd(13)} gate=${e.gate.padEnd(5)} allowSign=${String(e.allowSign).padEnd(5)} ${C.dim}${e.rules} · ${e.name}${C.reset}`);
  }
  console.log(`  Chain head: ${res.chainHead}  ${res.verification.ok ? `${C.green}${res.verification.verified} / ${res.verification.total} VERIFIED INTACT${C.reset}` : `${C.red}BROKEN AT ENTRY #${res.verification.brokenAt}${C.reset}`}
`);
  return res.allPassed ? 0 : 2;
}

async function runBenchmark(opts) {
  const res = await runMcpTokenBenchmark();
  if (opts.format === "json") {
    console.log(JSON.stringify(res, null, 2));
    return 0;
  }
  console.log(`
${C.bold}${C.cyan}SolScope MCP Token-Efficiency Benchmark${C.reset}  ${C.dim}(${res.method})${C.reset}`);
  console.log(`  ${"Fixture".padEnd(10)} ${"Full JSON".padEnd(16)} ${"MCP Brief".padEnd(16)} Savings`);
  for (const r of res.fixtures) {
    console.log(`  ${String(r.fixture).padEnd(10)} ${`${r.fullBytes}B (~${r.fullTokensEst}t)`.padEnd(16)} ${`${r.briefBytes}B (~${r.briefTokensEst}t)`.padEnd(16)} ${C.green}${r.savingsPct}%${C.reset}`);
  }
  console.log(`  ${C.bold}Aggregate: ${res.aggregate.savingsPct}% smaller${C.reset} (min ${res.aggregate.minSavingsPct}% · max ${res.aggregate.maxSavingsPct}%) · audit bundle brief: ${res.auditBundle.savingsPct}% smaller`);
  console.log(`  ${C.dim}Baseline: ${res.baseline}. Tokenizer: ${res.tokenizer}.${C.reset}
`);
  return 0;
}

async function runMcp() {
  startMcpStdioServer();
  // Keep stdin open until EOF
  await new Promise((resolve) => {
    process.stdin.once("end", resolve);
    process.stdin.once("close", resolve);
  });
  return 0;
}

async function runInitPolicy(opts) {
  const preset = getPolicyPreset(opts.targets[0]);
  console.log(JSON.stringify(preset, null, 2));
  return 0;
}

async function runRadar(opts) {
  const res = await runTrendingRadar({
    limit: Math.min(15, opts.limit || 8),
    mock: Boolean(opts.mock),
    enableLiveQuotes: opts.enableLiveQuotes,
    rpcUrl: opts.rpcUrl
  });
  if (opts.format === "json") {
    console.log(JSON.stringify(res, null, 2));
    return res.ok ? 0 : 1;
  }
  const radarTitle = (res.isMock || res.sourceMode === "offline-mock") ? "Offline Mock Cabal & Token-2022 Threat Radar" : "Live Mainnet Cabal & Token-2022 Threat Radar";
  console.log(`\n${C.bold}${C.cyan}SolScope v${res.version} — ${radarTitle}${C.reset}`);
  console.log(`  Mode: ${res.sourceMode}${res.radarSha256 ? ` | SHA-256: ${res.radarSha256.slice(0, 16)}...` : ""}`);
  if (!res.ok) {
    console.log(`  ${C.yellow}Fail-closed:${C.reset} ${res.error || res.reason}`);
    return 1;
  }
  const s = res.summary;
  console.log(
    `  Scanned: ${s.scannedCount} | Cabal Alerts: ${s.cabalAlerts} | Creator-Linked: ${s.creatorLinkedCount} | Serial Creators: ${s.serialCreatorCount} | Tax Traps: ${s.taxTrapCount} | CEX False-Positives Filtered: ${s.cexFalsePositivesFiltered}\n`
  );
  for (const it of res.items) {
    const flags = [];
    if (it.creatorLinked) flags.push("CREATOR-LINKED");
    if (it.isSerialCreator) flags.push("serial_creator");
    if (it.activeFeeBps > 0) flags.push(`TAX ${it.activeFeeBps}bps`);
    if (it.excludedPublicFunderCount > 0) flags.push(`CEX-filtered:${it.excludedPublicFunderCount}`);
    console.log(
      `  #${String(it.rank).padEnd(2)} ${String(it.symbol || "?").padEnd(10)} ${String(it.verdict).padEnd(6)} ${String(it.riskScore ?? "?")}/100  Cabal=${String(it.cabalVerdict).padEnd(23)} ${flags.join(" | ")}`
    );
    console.log(`      ${C.dim}${it.mint}${it.topProofTx ? ` | proof tx: https://solscan.io/tx/${it.topProofTx}` : ""}${C.reset}`);
  }
  console.log("");
  return 0;
}

async function main() {
  const argv = process.argv.slice(2);
  let opts;
  try {
    opts = parseCliArgs(argv);
  } catch (err) {
    if (err.showUsage) printUsage();
    else console.error(`${C.red}Error:${C.reset} ${err.message}\nRun "solscope --help" for usage.`);
    process.exitCode = 1;
    return;
  }

  if (opts.command === "help") {
    printUsage();
    return;
  }
  if (opts.command === "presets") {
    console.log("\nBuilt-in Solana Mainnet Presets:\n");
    for (const p of PRESETS) {
      console.log(`  ${p.symbol.padEnd(6)} ${p.mint}  (${p.tag}) — ${p.note}`);
    }
    console.log("");
    return;
  }

  const handlers = {
    inspect: runInspect,
    compare: runCompare,
    batch: runBatchCommand,
    program: runProgram,
    diff: runDiff,
    "init-policy": runInitPolicy,
    guard: runGuard,
    scan: runScan,
    radar: runRadar,
    clusters: runClusters,
    tx: runTx,
    bundle: runBundle,
    gate: runGate,
    replay: runReplay,
    benchmark: runBenchmark,
    mcp: runMcp
  };
  try {
    // process.exitCode (not process.exit) so large JSON written to a pipe is always flushed.
    process.exitCode = await handlers[opts.command](opts);
  } catch (err) {
    if ((err instanceof AgentPolicyInputError || err instanceof AuditBundleInputError) && opts.format !== "json") {
      console.error(`${C.red}Error:${C.reset} ${err.message}`);
      process.exitCode = 1;
      return;
    }
    if (opts.format === "json") {
      console.error(JSON.stringify({ error: err.message }));
    } else {
      console.error(`${C.red}Error:${C.reset} ${err.message}`);
    }
    process.exitCode = 1;
  }
}

/** SF-04: Safe zero-dependency .env autoloader (non-overwriting; silent if absent). */
function loadLocalDotEnvCli() {
  if (process.env.SOLSCOPE_DISABLE_DOTENV === "1") return;
  const cliRoot = resolve(fileURLToPath(new URL(".", import.meta.url)), "..");
  const candidates = [...new Set([resolve(process.cwd(), ".env"), resolve(cliRoot, ".env")])];
  for (const envPath of candidates) {
    let raw;
    try {
      raw = readFileSync(envPath, "utf8");
    } catch {
      continue;
    }
    for (const rawLine of raw.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#")) continue;
      const stripped = line.startsWith("export ") ? line.slice(7).trim() : line;
      const eq = stripped.indexOf("=");
      if (eq <= 0) continue;
      const key = stripped.slice(0, eq).trim();
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
      if (Object.prototype.hasOwnProperty.call(process.env, key)) continue;
      let val = stripped.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      } else {
        const hashIdx = val.indexOf(" #");
        if (hashIdx >= 0) val = val.slice(0, hashIdx).trim();
      }
      process.env[key] = val;
    }
    break;
  }
}

loadLocalDotEnvCli();
main();
