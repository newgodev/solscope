// Pure, dependency-free CLI argument parser for SolScope (no I/O, no process access — fully unit-testable).

import { normalizeFactorId, POLICY_PRESET_NAMES, POLICY_PRESETS } from "./policy-engine.js";

export const SUBCOMMANDS = Object.freeze(["compare", "batch", "program", "diff", "init-policy", "guard", "mcp"]);

const FORMATS_BY_COMMAND = Object.freeze({
  inspect: ["json", "md", "sarif", "annotations", "brief", "microscope"],
  compare: ["json", "md"],
  batch: ["json", "md", "annotations"],
  program: ["json"],
  diff: ["json", "md"],
  "init-policy": ["json"],
  guard: ["json"],
  mcp: []
});

const VALUE_FLAGS = new Set(["--rpc", "--max-risk", "--fail-on", "--policy", "--policy-preset", "--amount", "--action"]);
const FORMAT_FLAGS = Object.freeze({
  "--json": "json",
  "--md": "md",
  "--sarif": "sarif",
  "--annotations": "annotations",
  "--brief": "brief",
  "--microscope": "microscope"
});
const POLICY_COMMANDS = new Set(["inspect", "batch", "guard"]);

export class CliUsageError extends Error {
  constructor(message, { showUsage = false } = {}) {
    super(message);
    this.name = "CliUsageError";
    this.showUsage = showUsage;
  }
}

/**
 * Parse `process.argv.slice(2)`.
 *
 * v0.1.0 behaviour is preserved: no arguments or `-h/--help` anywhere => help; `--presets` anywhere => presets;
 * `solscope <MINT> [--json] [--rpc URL] [--no-quotes]` => inspect.
 * Unknown flags are rejected so a typo such as `--max-rsik 40` can never silently disable a CI gate.
 *
 * @param {string[]} argv
 */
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
      if (value === undefined || value === "" || (inlineValue === null && value.startsWith("--"))) {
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

  return out;
}
