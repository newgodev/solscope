// Pure, dependency-free CLI argument parser for SolScope (no I/O, no process access — fully unit-testable).

import { normalizeFactorId, POLICY_PRESET_NAMES, POLICY_PRESETS } from "./policy-engine.js";

export const SUBCOMMANDS = Object.freeze(["inspect", "compare", "batch", "program", "diff", "init-policy", "guard", "mcp", "scan", "radar", "clusters", "tx", "bundle", "gate", "replay", "benchmark", "help"]);

const FORMATS_BY_COMMAND = Object.freeze({
  inspect: ["json", "md", "sarif", "annotations", "brief", "microscope"],
  compare: ["json", "md"],
  batch: ["json", "md", "annotations"],
  program: ["json"],
  diff: ["json", "md"],
  "init-policy": ["json"],
  guard: ["json"],
  scan: ["json"],
  radar: ["json"],
  clusters: ["json"],
  tx: ["json"],
  bundle: ["json"],
  gate: ["json"],
  replay: ["json"],
  benchmark: ["json"],
  mcp: [],
  help: []
});

const VALUE_FLAGS = new Set([
  "--rpc",
  "--max-risk",
  "--fail-on",
  "--policy",
  "--policy-preset",
  "--amount",
  "--action",
  "--platform",
  "--min-liq",
  "--min-vol",
  "--limit",
  "--csv",
  "--trades",
  "--tx",
  "--verify",
  "--max-sol",
  "--daily-cap",
  "--reserve",
  "--max-priority-fee",
  "--spent",
  "--balance",
  "--allow",
  "--max-usd",
  "--daily-usd-cap",
  "--spent-usd",
  "--sol-usd-price"
]);
const FORMAT_FLAGS = Object.freeze({
  "--json": "json",
  "--md": "md",
  "--sarif": "sarif",
  "--annotations": "annotations",
  "--brief": "brief",
  "--microscope": "microscope"
});
const POLICY_COMMANDS = new Set(["inspect", "batch", "guard"]);
const SCAN_PLATFORMS = new Set(["all", "pumpfun", "raydium_launchlab", "meteora", "moonshot", "letsbonk"]);

export class CliUsageError extends Error {
  constructor(message, { showUsage = false } = {}) {
    super(message);
    this.name = "CliUsageError";
    this.showUsage = showUsage;
  }
}

export function parseCliArgs(argv) {
  const args = Array.isArray(argv) ? argv.map(String) : [];
  const out = {
    command: "inspect",
    targets: [],
    format: "pretty",
    rpcUrl: undefined,
    enableLiveQuotes: true,
    maxRisk: null,
    failOn: [],
    policyPath: null,
    policyPreset: null,
    live: false,
    failOnRegression: false,
    amountUsd: 1000,
    action: "swap"
  };
  let mock = false;
  let platform = "all";
  let minLiquidity = 5000;
  let minVolume24h = 10000;
  let limit = 20;
  let limitProvided = false;
  let csvPath = null;
  let tradesPath = null;
  let simulate = false;
  let strict = false;
  // v1.4.0 flags live in locals and are attached to `out` ONLY inside their own subcommand case, so the
  // default `parseCliArgs(["RAY"])` shape never changes.
  let txInput = null;
  let verifyPath = null;
  let partnerFixtures = false;
  let killSwitch = false;
  let allowUnknownPrograms = false;
  let useVerifiedL2Proofs = true;
  let failOnLimit = false;
  const gatePolicy = {};
  const gateSession = {};

  if (args.length === 0 || args.includes("-h") || args.includes("--help")) {
    return { ...out, command: "help" };
  }
  if (args.includes("--presets")) {
    return { ...out, command: "presets" };
  }

  const positionals = [];
  const formats = [];

  for (let i = 0; i < args.length; i++) {
    let arg = args[i];
    let inlineValue = null;
    if (arg.startsWith("--") && arg.includes("=")) {
      const eq = arg.indexOf("=");
      inlineValue = arg.slice(eq + 1);
      arg = arg.slice(0, eq);
    }

    if (VALUE_FLAGS.has(arg)) {
      const value = inlineValue !== null ? inlineValue : args[++i];
      if (value === undefined || value.trim() === "" || (inlineValue === null && value.startsWith("--"))) {
        throw new CliUsageError(`Option ${arg} requires a value`);
      }
      if (arg === "--rpc") {
        if (!/^https?:\/\/\S+$/i.test(value)) throw new CliUsageError("--rpc must be an http(s) URL");
        out.rpcUrl = value;
      } else if (arg === "--max-risk") {
        const n = Number(value);
        if (!/^\d+(\.\d+)?$/.test(value) || !Number.isFinite(n) || n < 0 || n > 100) {
          throw new CliUsageError("--max-risk must be a number between 0 and 100");
        }
        out.maxRisk = n;
      } else if (arg === "--fail-on") {
        const ids = value.split(",").map(normalizeFactorId).filter(Boolean);
        if (ids.length === 0) throw new CliUsageError("--fail-on requires at least one risk factor ID");
        for (const id of ids) if (!out.failOn.includes(id)) out.failOn.push(id);
      } else if (arg === "--policy") {
        out.policyPath = value;
      } else if (arg === "--policy-preset") {
        if (!Object.hasOwn(POLICY_PRESETS, value)) {
          throw new CliUsageError(
            `Unknown policy preset "${value}". Valid presets: ${POLICY_PRESET_NAMES.join(", ")}`
          );
        }
        out.policyPreset = value;
      } else if (arg === "--amount") {
        const n = Number(value);
        if (!Number.isFinite(n) || n <= 0) throw new CliUsageError("--amount must be a positive USD number");
        out.amountUsd = n;
      } else if (arg === "--action") {
        if (!["swap", "transfer", "approve"].includes(value)) {
          throw new CliUsageError("--action must be one of: swap, transfer, approve");
        }
        out.action = value;
      } else if (arg === "--platform") {
        const p = value.toLowerCase().trim();
        if (!SCAN_PLATFORMS.has(p)) {
          throw new CliUsageError(`--platform must be one of: ${[...SCAN_PLATFORMS].join(", ")}`);
        }
        platform = p;
      } else if (arg === "--min-liq") {
        const n = Number(value);
        if (!Number.isFinite(n) || n < 0) throw new CliUsageError("--min-liq must be a non-negative USD number");
        minLiquidity = n;
      } else if (arg === "--min-vol") {
        const n = Number(value);
        if (!Number.isFinite(n) || n < 0) throw new CliUsageError("--min-vol must be a non-negative USD number");
        minVolume24h = n;
      } else if (arg === "--limit") {
        const n = Number(value);
        if (!Number.isInteger(n) || n < 1 || n > 30) throw new CliUsageError("--limit must be an integer between 1 and 30");
        limit = n;
        limitProvided = true;
      } else if (arg === "--csv") {
        csvPath = value;
      } else if (arg === "--trades") {
        tradesPath = value;
      } else if (arg === "--tx") {
        txInput = value;
      } else if (arg === "--verify") {
        verifyPath = value;
      } else if (arg === "--max-sol" || arg === "--daily-cap" || arg === "--reserve" || arg === "--max-priority-fee" || arg === "--spent" || arg === "--balance" || arg === "--max-usd" || arg === "--daily-usd-cap" || arg === "--spent-usd" || arg === "--sol-usd-price") {
        const n = Number(value);
        if (!Number.isFinite(n) || n < 0) throw new CliUsageError(`${arg} must be a non-negative number`);
        if (arg === "--max-sol") gatePolicy.maxSolPerTx = n;
        else if (arg === "--daily-cap") gatePolicy.dailySolCap = n;
        else if (arg === "--reserve") gatePolicy.minReserveFloorSol = n;
        else if (arg === "--max-priority-fee") {
          if (!Number.isInteger(n) || n > 1e12) throw new CliUsageError("--max-priority-fee must be a non-negative integer number of lamports");
          gatePolicy.maxPriorityFeeLamports = n;
        } else if (arg === "--spent") gateSession.spentTodaySol = n;
        else if (arg === "--balance") gateSession.walletSolBalance = n;
        else if (arg === "--max-usd") gatePolicy.maxUsdPerTx = n;
        else if (arg === "--daily-usd-cap") gatePolicy.dailyUsdCap = n;
        else if (arg === "--spent-usd") gateSession.spentTodayUsd = n;
        else {
          if (n < 1 || n >= 1e7) throw new CliUsageError("--sol-usd-price must be a finite USD number in [1, 10000000)");
          gateSession.solUsdPrice = n;
          gatePolicy.solUsdPrice = n;
        }
      } else if (arg === "--allow") {
        const parts = value.split(",").map((s) => s.trim());
        if (parts.length === 0 || parts.some((p) => !p)) {
          throw new CliUsageError("--allow requires one or more comma-separated Solana addresses (empty segments rejected)");
        }
        gatePolicy.recipientAllowlist = [...new Set([...(gatePolicy.recipientAllowlist || []), ...parts])];
      }
      continue;
    }

    if (inlineValue !== null) {
      throw new CliUsageError(`Option ${arg} does not take a value`);
    }

    if (Object.hasOwn(FORMAT_FLAGS, arg)) {
      formats.push(FORMAT_FLAGS[arg]);
    } else if (arg === "--no-quotes") {
      out.enableLiveQuotes = false;
    } else if (arg === "--live") {
      out.live = true;
    } else if (arg === "--fail-on-regression") {
      out.failOnRegression = true;
    } else if (arg === "--mock") {
      mock = true;
    } else if (arg === "--simulate") {
      simulate = true;
    } else if (arg === "--strict") {
      strict = true;
    } else if (arg === "--partner-fixtures") {
      partnerFixtures = true;
    } else if (arg === "--kill-switch") {
      killSwitch = true;
    } else if (arg === "--allow-unknown-programs") {
      allowUnknownPrograms = true;
    } else if (arg === "--no-l2-proofs") {
      useVerifiedL2Proofs = false;
    } else if (arg === "--fail-on-limit") {
      failOnLimit = true;
    } else if (arg.startsWith("-") && arg.length > 1) {
      throw new CliUsageError(`Unknown option: ${arg}`);
    } else {
      positionals.push(arg);
    }
  }

  if (positionals.length > 0 && SUBCOMMANDS.includes(positionals[0])) {
    out.command = positionals.shift();
  }

  const uniqueFormats = [...new Set(formats)];
  if (uniqueFormats.length > 1) {
    throw new CliUsageError(`Choose a single output format (got ${uniqueFormats.map((f) => `--${f}`).join(", ")})`);
  }
  if (uniqueFormats.length === 1) {
    if (!FORMATS_BY_COMMAND[out.command].includes(uniqueFormats[0])) {
      throw new CliUsageError(`--${uniqueFormats[0]} is not supported by "${out.command}"`);
    }
    out.format = uniqueFormats[0];
  }

  if (out.policyPath !== null && out.policyPreset !== null) {
    throw new CliUsageError("Cannot combine --policy and --policy-preset; choose one");
  }

  const hasPolicyFlags =
    out.maxRisk !== null || out.failOn.length > 0 || out.policyPath !== null || out.policyPreset !== null;
  if (hasPolicyFlags && !POLICY_COMMANDS.has(out.command)) {
    throw new CliUsageError(
      `--max-risk, --fail-on, --policy and --policy-preset are not supported by "${out.command}"`
    );
  }
  if (out.failOn.length > 0 && out.command === "batch") {
    throw new CliUsageError('--fail-on is not supported by "batch"; put failOnFlags in a --policy file');
  }
  if ((out.live || out.failOnRegression) && out.command !== "diff") {
    throw new CliUsageError('--live and --fail-on-regression are only supported by "diff"');
  }
  const hasGateFlags = killSwitch || allowUnknownPrograms || Object.keys(gatePolicy).length > 0 || Object.keys(gateSession).length > 0;
  if (hasGateFlags && out.command !== "gate" && out.command !== "bundle") {
    throw new CliUsageError('Agent policy flags (--max-sol, --daily-cap, --reserve, --spent, --balance, --allow, --kill-switch) are only supported by "gate" and "bundle"');
  }
  if ((txInput !== null || partnerFixtures || verifyPath !== null) && out.command !== "bundle") {
    throw new CliUsageError('--tx, --partner-fixtures and --verify are only supported by "bundle"');
  }

  switch (out.command) {
    case "inspect":
      if (positionals.length === 0) throw new CliUsageError("Missing <mint-address | preset-symbol>", { showUsage: true });
      if (positionals.length > 1) throw new CliUsageError(`Unexpected argument: ${positionals[1]}`);
      out.targets = positionals;
      break;
    case "compare":
      if (positionals.length !== 2) throw new CliUsageError("compare requires exactly two mints: solscope compare <MINT_A> <MINT_B>");
      out.targets = positionals;
      break;
    case "batch":
      out.targets = positionals.flatMap((p) => p.split(",")).map((s) => s.trim()).filter(Boolean);
      if (out.targets.length === 0) throw new CliUsageError("batch requires a comma-separated mint list: solscope batch <M1,M2,...>");
      break;
    case "program":
      if (positionals.length !== 1) throw new CliUsageError("program requires exactly one program ID: solscope program <PROGRAM_ID>");
      out.targets = positionals;
      break;
    case "diff":
      if (out.live) {
        if (positionals.length !== 1) throw new CliUsageError("diff --live takes exactly one snapshot: solscope diff <before.json> --live");
      } else if (positionals.length !== 2) {
        throw new CliUsageError("diff requires two snapshots: solscope diff <before.json> <after.json | --live>");
      }
      out.targets = positionals;
      break;
    case "guard":
      if (positionals.length !== 1) throw new CliUsageError("guard requires one mint: solscope guard <MINT> [--amount 1000] [--action swap]");
      out.targets = positionals;
      break;
    case "scan":
      if (positionals.length > 0) throw new CliUsageError(`Unexpected argument for scan: ${positionals[0]}`);
      out.targets = [];
      out.platform = platform;
      out.minLiquidity = minLiquidity;
      out.minVolume24h = minVolume24h;
      out.limit = limit;
      break;
    case "radar":
      if (positionals.length > 0) throw new CliUsageError(`Unexpected argument for radar: ${positionals[0]}`);
      out.targets = [];
      out.limit = limitProvided ? Math.max(1, Math.min(15, Math.floor(Number(limit) || 8))) : 8;
      break;
    case "clusters":
      if (csvPath) {
        if (positionals.length > 0) throw new CliUsageError(`Unexpected positional argument with --csv: ${positionals[0]}`);
        out.targets = [];
        out.csvPath = csvPath;
        if (tradesPath) out.tradesPath = tradesPath;
      } else {
        if (positionals.length !== 1) {
          throw new CliUsageError("clusters requires one mint OR --csv <signals.csv>: solscope clusters <MINT | --csv signals.csv [--trades trades.csv]>");
        }
        out.targets = positionals;
      }
      break;
    case "tx":
      if (mock && positionals.length === 0) {
        out.targets = ["drainer"];
      } else if (positionals.length !== 1) {
        throw new CliUsageError("tx requires one signature or Base64 tx: solscope tx <TX_SIG | BASE64_TX> [--simulate] [--mock] [--json]");
      } else {
        out.targets = positionals;
      }
      if (simulate) out.simulate = true;
      if (strict) out.strict = true;
      break;
    case "bundle":
      if (verifyPath !== null) {
        if (positionals.length > 0) throw new CliUsageError(`Unexpected positional argument with --verify: ${positionals[0]}`);
        out.targets = [];
        out.verifyPath = verifyPath;
        break;
      }
      if (positionals.length !== 1) {
        throw new CliUsageError("bundle requires one mint: solscope bundle <MINT> [--mock] [--tx <b64|preset>] [--partner-fixtures] [--json]  |  solscope bundle --verify <bundle.json>");
      }
      out.targets = positionals;
      if (txInput !== null) out.tx = txInput;
      if (partnerFixtures) out.partnerFixtures = true;
      if (simulate) out.simulate = true;
      out.agentPolicy = { ...gatePolicy };
      if (killSwitch) out.agentPolicy.killSwitchActive = true;
      if (allowUnknownPrograms) out.agentPolicy.blockUnknownPrograms = false;
      out.agentSession = { ...gateSession };
      break;
    case "gate":
      if (mock && positionals.length === 0) {
        out.targets = ["safe"];
      } else if (positionals.length !== 1) {
        throw new CliUsageError("gate requires one Base64 tx or fixture preset: solscope gate <BASE64_TX | preset> [--mock] [--max-sol 1] [--daily-cap 5] [--reserve 0.5] [--spent 0] [--balance 10] [--allow A,B] [--kill-switch] [--json]");
      } else {
        out.targets = positionals;
      }
      out.agentPolicy = { ...gatePolicy };
      if (killSwitch) out.agentPolicy.killSwitchActive = true;
      if (allowUnknownPrograms) out.agentPolicy.blockUnknownPrograms = false;
      out.agentSession = { ...gateSession };
      break;
    case "replay":
    case "benchmark":
      if (positionals.length > 0) throw new CliUsageError(`${out.command} takes no positional arguments`);
      out.targets = [];
      break;
    case "help":
      return { ...out, command: "help" };
    case "mcp":
      if (positionals.length > 0) throw new CliUsageError("mcp takes no positional arguments");
      out.targets = [];
      break;
    case "init-policy": {
      if (out.rpcUrl !== undefined || !out.enableLiveQuotes) {
        throw new CliUsageError('init-policy does not accept "--rpc" or "--no-quotes"');
      }
      if (positionals.length > 1) {
        throw new CliUsageError(`init-policy accepts at most one preset name (got ${positionals.length})`);
      }
      const presetName = positionals[0] || "strict-listing";
      if (!Object.hasOwn(POLICY_PRESETS, presetName)) {
        throw new CliUsageError(
          `Unknown policy preset "${presetName}". Valid presets: ${POLICY_PRESET_NAMES.join(", ")}`
        );
      }
      out.targets = [presetName];
      break;
    }
    default:
      break;
  }

  if (failOnLimit && out.command !== "guard") {
    throw new CliUsageError('--fail-on-limit is only supported by the "guard" subcommand');
  }
  if (!useVerifiedL2Proofs) out.useVerifiedL2Proofs = false;
  if (failOnLimit) out.failOnLimit = true;
  if (mock) out.mock = true;
  return out;
}
