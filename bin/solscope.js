#!/usr/bin/env node
// SolScope CLI — Zero-API-key Solana Token Risk, Token-2022 TLV & Multi-Size Slippage Inspector

import { formatUsd } from "../src/bigint-math.js";
import { inspectToken } from "../src/inspector.js";
import { PRESETS } from "../src/presets.js";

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

function printUsage() {
  console.log(`
${C.bold}${C.cyan}SolScope${C.reset} — Zero-API-key Solana Token Risk, Token-2022 & Slippage Inspector

${C.bold}Usage:${C.reset}
  solscope <mint-address | preset-symbol> [options]
  solscope --presets

${C.bold}Options:${C.reset}
  --json         Print full structured JSON report
  --rpc <url>    Use custom Solana RPC URL (enables direct getTokenLargestAccounts)
  --no-quotes    Skip live Jupiter round-trip quotes (faster, analytical model only)
  --presets      List built-in verified Solana mainnet presets
  -h, --help     Show this help message

${C.bold}Examples:${C.reset}
  solscope RAY
  solscope PYUSD
  solscope BERN
  solscope EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v --json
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

function renderPretty(r) {
  const tc = tierColor(r.risk.tier);
  console.log("");
  console.log(`${C.bold}${C.cyan}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${C.reset}`);
  console.log(
    `${C.bold}  SOLSCOPE${C.reset}  ${C.bold}${r.identity.symbol}${C.reset} (${r.identity.name})  ` +
      `${r.mint.isToken2022 ? `${C.magenta}[Token-2022 · ${r.mint.accountBytes}B]${C.reset}` : `${C.cyan}[SPL Token · ${r.mint.accountBytes}B]${C.reset}`}  ` +
      `${tc}${C.bold}RISK ${r.risk.score}/100 (${r.risk.tier})${C.reset}`
  );
  console.log(`${C.bold}${C.cyan}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${C.reset}`);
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
      console.log(
        `  ${C.yellow}⚠ Transfer Fee: ${(r.mint.extensionSummary.transferFeeBps / 100).toFixed(2)}% (${r.mint.extensionSummary.transferFeeBps} bps)${C.reset}`
      );
    }
    if (r.mint.extensionSummary.permanentDelegate) {
      console.log(`  ${C.yellow}⚠ Permanent Delegate: ${r.mint.extensionSummary.permanentDelegate}${C.reset}`);
    }
  }

  console.log(`\n${C.bold}  Execution Risk Breakdown (${r.risk.score}/100 · ${r.risk.tier})${C.reset}`);
  for (const f of r.risk.factors) {
    const badge = f.points > 0 ? `${C.yellow}+${String(f.points).padStart(2, " ")}${C.reset}` : `${C.green} +0${C.reset}`;
    console.log(`   [${badge}] ${C.bold}${f.title}${C.reset} — ${C.dim}${f.detail}${C.reset}`);
  }

  console.log(`\n${C.bold}  Multi-Size Slippage & Round-Trip Cost${C.reset} ${C.dim}(LP fee=${r.slippage.lpFeeBpsUsed}bps, T22 tax=${r.slippage.transferFeeBpsUsed}bps)${C.reset}`);
  console.log(
    `  ${"Size".padEnd(10)} ${"CP 1-Way".padEnd(12)} ${"CP RT Cost".padEnd(15)} ${"Jupiter Live RT".padEnd(18)} Route`
  );
  for (const row of r.slippage.rows) {
    const sz = `$${row.tradeUsd.toLocaleString()}`.padEnd(10);
    const cp1 = row.constantProduct.available ? `${row.constantProduct.oneWayImpactBps.toFixed(1)} bps`.padEnd(12) : "N/A".padEnd(12);
    const cpRt = row.constantProduct.available
      ? `${row.constantProduct.roundTripModelBps.toFixed(1)} bps`.padEnd(15)
      : "N/A".padEnd(15);
    const jupRt = row.jupiterLive?.available
      ? `${row.jupiterLive.roundTripBps.toFixed(1)} bps ($${row.jupiterLive.roundTripLossUsd.toFixed(2)})`.padEnd(18)
      : `${(row.jupiterLive?.error || "N/A").slice(0, 16)}`.padEnd(18);
    const route = row.jupiterLive?.available ? row.jupiterLive.buyRoute.join(" → ") : "-";
    console.log(`  ${sz} ${cp1} ${cpRt} ${jupRt} ${C.dim}${route}${C.reset}`);
  }

  console.log(`\n${C.bold}  Top-10 Holder Concentration${C.reset} ${C.dim}(${r.holders.sourceLabel})${C.reset}`);
  if (typeof r.holders.top10Pct === "number") {
    console.log(`  Top-10 Total: ${C.bold}${r.holders.top10Pct.toFixed(2)}%${C.reset}  ${bar(r.holders.top10Pct)}`);
    for (const h of r.holders.topHolders.slice(0, 5)) {
      const lbl = h.knownLabel ? ` [${h.knownLabel}]` : "";
      console.log(
        `   #${String(h.rank).padEnd(2)} ${h.address.slice(0, 6)}..${h.address.slice(-4)}  ${h.pctFormatted.padStart(7)}  ${bar(h.pct, 16)}  ${C.dim}${h.amountDisplay}${lbl}${C.reset}`
      );
    }
  } else {
    console.log(`  ${C.dim}${r.holders.rpcNote || "Not available"}${C.reset}`);
  }

  console.log(
    `\n${C.dim}  RPC: ${r.telemetry.rpcEndpoint} (slot ${r.telemetry.rpcSlot ?? "?"}) · Completed in ${r.elapsedMs}ms${C.reset}\n`
  );
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 0 || args.includes("-h") || args.includes("--help")) {
    printUsage();
    process.exit(0);
  }
  if (args.includes("--presets")) {
    console.log("\nBuilt-in Solana Mainnet Presets:\n");
    for (const p of PRESETS) {
      console.log(`  ${p.symbol.padEnd(6)} ${p.mint}  (${p.tag}) — ${p.note}`);
    }
    console.log("");
    process.exit(0);
  }

  let target = null;
  let asJson = false;
  let rpcUrl = undefined;
  let enableLiveQuotes = true;

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--json") asJson = true;
    else if (a === "--no-quotes") enableLiveQuotes = false;
    else if (a === "--rpc") {
      rpcUrl = args[++i];
    } else if (!a.startsWith("-") && !target) {
      target = a;
    }
  }

  if (!target) {
    printUsage();
    process.exit(1);
  }

  try {
    const report = await inspectToken(target, { rpcUrl, enableLiveQuotes, fresh: true });
    if (asJson) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      renderPretty(report);
    }
  } catch (err) {
    if (asJson) {
      console.error(JSON.stringify({ error: err.message }));
    } else {
      console.error(`${C.red}Error:${C.reset} ${err.message}`);
    }
    process.exit(1);
  }
}

main();
