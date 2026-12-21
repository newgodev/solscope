// Zero-dependency, token-frugal Model Context Protocol (MCP) JSON-RPC 2.0 server over stdio.
// Designed specifically to minimize LLM context token waste (~85-90% smaller than raw JSON/RPC dumps):
//   - Default detail="brief" emits a ~180-230 token compact decision packet instead of ~2,500+ tokens.
//   - Concise tool schemas keep per-turn prompt overhead minimal.
//   - Batch tool screens up to 10 mints in a single round-trip.

import { inspectToken } from "./inspector.js";
import { evaluateLazorKitGuard } from "./lazorkit-guard.js";
import { buildMicroscopeAlert, buildProgramMicroscopeAlert } from "./microscope-adapter.js";
import { inspectProgram } from "./program-inspector.js";
import { getRoundTripBps } from "./report-utils.js";
import { VERSION } from "./version.js";

export const MCP_PROTOCOL_VERSION = "2024-11-05";

export const MCP_TOOLS = Object.freeze([
  {
    name: "solscope_check_token",
    description:
      "Audit a Solana SPL/Token-2022 mint (authorities, TLV extensions, 1-hop PDA holders, wash volume, exit slippage). Defaults to token-frugal brief mode (~85% fewer tokens).",
    inputSchema: {
      type: "object",
      properties: {
        mint: { type: "string", description: "Solana mint address or preset symbol (USDC, PYUSD, BONK, RAY, JUP, SOL)." },
        detail: {
          type: "string",
          enum: ["brief", "full"],
          description: "Output density. Default 'brief' saves ~85% tokens; use 'full' only for deep forensics."
        },
        tradeUsd: { type: "number", description: "Optional trade size in USD for LazorKit cap check (default 1000)." }
      },
      required: ["mint"]
    }
  },
  {
    name: "solscope_lazorkit_guard",
    description:
      "Pre-execution LazorKit AI-agent wallet guardrail. Returns deterministic ALLOW/LIMIT/BLOCK decision, maxSafeTradeUsd, session policy, and SHA-256 policyDigest.",
    inputSchema: {
      type: "object",
      properties: {
        mint: { type: "string", description: "Solana mint address or preset symbol." },
        amountUsd: { type: "number", description: "Planned USD trade/transfer amount (default 1000)." },
        action: { type: "string", enum: ["swap", "transfer", "approve"], description: "Wallet action (default swap)." },
        preset: {
          type: "string",
          enum: ["agent-wallet", "strict-listing", "defi-collateral", "regulated-stable"],
          description: "Policy preset (default agent-wallet)."
        }
      },
      required: ["mint"]
    }
  },
  {
    name: "solscope_check_program",
    description:
      "Inspect a Solana BPF program's upgradeability, upgrade authority, and Microscope alert posture.",
    inputSchema: {
      type: "object",
      properties: {
        programId: { type: "string", description: "Solana program public key (base58)." }
      },
      required: ["programId"]
    }
  },
  {
    name: "solscope_batch_guard",
    description:
      "Screen up to 10 Solana mints in one call (saves multi-turn context tokens) and return compact LazorKit ALLOW/LIMIT/BLOCK verdicts.",
    inputSchema: {
      type: "object",
      properties: {
        mints: {
          type: "array",
          items: { type: "string" },
          minItems: 1,
          maxItems: 10,
          description: "List of up to 10 mint addresses or symbols."
        },
        amountUsd: { type: "number", description: "Planned USD amount per mint (default 1000)." },
        preset: { type: "string", description: "Policy preset (default agent-wallet)." }
      },
      required: ["mints"]
    }
  }
]);

/**
 * Strip verbose raw arrays & telemetry to produce a ~180-230 token LLM-ready summary packet.
 */
export function compactReportForMcp(report, tradeUsd = 1000) {
  const guard = evaluateLazorKitGuard(report, { amountUsd: tradeUsd, preset: "agent-wallet" });
  const activeFlags = (report?.risk?.factors || [])
    .filter((f) => Number(f?.points || 0) > 0)
    .map((f) => `${f.id}(+${f.points})`);
  const extNames = (report?.mint?.extensions || [])
    .map((e) => (typeof e === "string" ? e : e?.name))
    .filter(Boolean);
  const rt1k = getRoundTripBps(report, 1000);
  const rtBps = rt1k ? rt1k.bps : null;

  return {
    m: report?.mint?.mint || "unknown",
    sym: report?.identity?.symbol || null,
    t22: Boolean(report?.mint?.isToken2022),
    score: report?.risk?.score ?? null,
    tier: report?.risk?.tier || "UNKNOWN",
    verdict: report?.marketInsights?.verdictLabel || null,
    summary: report?.marketInsights?.plainSummary || null,
    auth: {
      mint: Boolean(report?.mint?.mintAuthority),
      freeze: Boolean(report?.mint?.freezeAuthority),
      ext: extNames
    },
    mkt: {
      liqUsd: report?.pools?.totalLiquidityUsd ?? 0,
      vol24h: report?.pools?.totalVolume24hUsd ?? 0,
      wash: report?.marketInsights?.washVolume?.status || "UNKNOWN",
      volLiqX: report?.marketInsights?.washVolume?.volToLiqRatio ?? 0,
      rt1kBps: rtBps !== null ? Math.round(rtBps) : null,
      top10Pct: report?.holders?.effectiveTop10Pct ?? report?.holders?.top10Pct ?? null
    },
    guard: {
      decision: guard.decision,
      allow: guard.allow,
      maxSafeUsd: guard.maxSafeTradeUsd,
      blocks: guard.hardBlockReasons.slice(0, 3)
    },
    flags: activeFlags.slice(0, 6)
  };
}

/**
 * Handle a single MCP JSON-RPC 2.0 request object (purely testable without spawning stdio).
 * Dependency-injectable `deps` lets unit tests run completely offline.
 */
export async function handleMcpRequest(msg, deps = {}) {
  const inspectFn = deps.inspectToken || inspectToken;
  const programFn = deps.inspectProgram || inspectProgram;

  if (!msg || typeof msg !== "object" || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
    return {
      jsonrpc: "2.0",
      id: msg?.id ?? null,
      error: { code: -32600, message: "Invalid JSON-RPC 2.0 request" }
    };
  }

  // Notifications carry no `id` and expect no response.
  if (msg.id === undefined) {
    return null;
  }

  try {
    switch (msg.method) {
      case "initialize":
        return {
          jsonrpc: "2.0",
          id: msg.id,
          result: {
            protocolVersion: MCP_PROTOCOL_VERSION,
            capabilities: { tools: {} },
            serverInfo: { name: "solscope-mcp", version: VERSION }
          }
        };

      case "ping":
        return { jsonrpc: "2.0", id: msg.id, result: {} };

      case "tools/list":
        return { jsonrpc: "2.0", id: msg.id, result: { tools: MCP_TOOLS } };

      case "tools/call": {
        const name = msg.params?.name;
        const args = msg.params?.arguments || {};

        if (name === "solscope_check_token") {
          if (!args.mint) throw new Error("Missing required argument: mint");
          const report = await inspectFn(String(args.mint), { enableLiveQuotes: true });
          const detail = args.detail === "full" ? "full" : "brief";
          const payload =
            detail === "full"
              ? { ...report, microscope: buildMicroscopeAlert(report) }
              : compactReportForMcp(report, args.tradeUsd);
          return {
            jsonrpc: "2.0",
            id: msg.id,
            result: {
              content: [{ type: "text", text: JSON.stringify(payload) }]
            }
          };
        }

        if (name === "solscope_lazorkit_guard") {
          if (!args.mint) throw new Error("Missing required argument: mint");
          const report = await inspectFn(String(args.mint), { enableLiveQuotes: true });
          const guard = evaluateLazorKitGuard(report, {
            amountUsd: args.amountUsd,
            action: args.action,
            preset: args.preset || "agent-wallet"
          });
          return {
            jsonrpc: "2.0",
            id: msg.id,
            result: {
              content: [{ type: "text", text: JSON.stringify(guard) }]
            }
          };
        }

        if (name === "solscope_check_program") {
          if (!args.programId) throw new Error("Missing required argument: programId");
          const prog = await programFn(String(args.programId));
          const compact = {
            programId: prog.programId,
            upgradeable: Boolean(prog.upgradeable),
            upgradeAuthority: prog.upgradeAuthority || null,
            lastDeployedSlot: prog.lastDeployedSlot ?? null,
            loader: prog.loader || null,
            microscope: buildProgramMicroscopeAlert(prog)
          };
          return {
            jsonrpc: "2.0",
            id: msg.id,
            result: {
              content: [{ type: "text", text: JSON.stringify(compact) }]
            }
          };
        }

        if (name === "solscope_batch_guard") {
          const mints = Array.isArray(args.mints) ? args.mints.slice(0, 10) : [];
          if (mints.length === 0) throw new Error("Missing required argument: mints (1..10 items)");
          const rows = await Promise.all(
            mints.map(async (m) => {
              try {
                const r = await inspectFn(String(m), { enableLiveQuotes: false });
                const g = evaluateLazorKitGuard(r, {
                  amountUsd: args.amountUsd,
                  preset: args.preset || "agent-wallet"
                });
                return {
                  m: g.mint,
                  sym: g.symbol,
                  decision: g.decision,
                  allow: g.allow,
                  score: g.riskScore,
                  maxSafeUsd: g.maxSafeTradeUsd,
                  wash: g.washVolumeStatus,
                  topBlock: g.hardBlockReasons[0] || null
                };
              } catch (err) {
                return { m: String(m), decision: "BLOCK", allow: false, error: err.message };
              }
            })
          );
          return {
            jsonrpc: "2.0",
            id: msg.id,
            result: {
              content: [{ type: "text", text: JSON.stringify({ count: rows.length, results: rows }) }]
            }
          };
        }

        return {
          jsonrpc: "2.0",
          id: msg.id,
          error: { code: -32601, message: `Unknown tool: ${name}` }
        };
      }

      default:
        return {
          jsonrpc: "2.0",
          id: msg.id,
          error: { code: -32601, message: `Method not found: ${msg.method}` }
        };
    }
  } catch (err) {
    return {
      jsonrpc: "2.0",
      id: msg.id,
      result: {
        isError: true,
        content: [{ type: "text", text: JSON.stringify({ error: err.message }) }]
      }
    };
  }
}

/**
 * Start the stdio MCP server (supports standard newline-delimited JSON-RPC AND Content-Length frames).
 */
export function startMcpStdioServer(deps = {}) {
  const input = deps.input || process.stdin;
  const output = deps.output || process.stdout;
  let buffer = "";

  const writeResponse = (resp, useHeaders) => {
    if (!resp) return;
    const body = JSON.stringify(resp);
    if (useHeaders) {
      output.write(`Content-Length: ${Buffer.byteLength(body, "utf8")}\r\n\r\n${body}`);
    } else {
      output.write(`${body}\n`);
    }
  };

  const processBuffer = async () => {
    while (buffer.length > 0) {
      if (buffer.startsWith("Content-Length:")) {
        const headerEnd = buffer.indexOf("\r\n\r\n");
        if (headerEnd === -1) return;
        const header = buffer.slice(0, headerEnd);
        const match = /Content-Length:\s*(\d+)/i.exec(header);
        if (!match) {
          buffer = buffer.slice(headerEnd + 4);
          continue;
        }
        const len = Number(match[1]);
        const bodyStart = headerEnd + 4;
        if (Buffer.byteLength(buffer.slice(bodyStart), "utf8") < len) return;
        const rawBuf = Buffer.from(buffer.slice(bodyStart), "utf8");
        const msgStr = rawBuf.subarray(0, len).toString("utf8");
        buffer = rawBuf.subarray(len).toString("utf8");
        try {
          const parsed = JSON.parse(msgStr);
          const resp = await handleMcpRequest(parsed, deps);
          writeResponse(resp, true);
        } catch (err) {
          writeResponse(
            { jsonrpc: "2.0", id: null, error: { code: -32700, message: `Parse error: ${err.message}` } },
            true
          );
        }
      } else {
        const nl = buffer.indexOf("\n");
        if (nl === -1) return;
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (!line) continue;
        try {
          const parsed = JSON.parse(line);
          const resp = await handleMcpRequest(parsed, deps);
          writeResponse(resp, false);
        } catch (err) {
          writeResponse(
            { jsonrpc: "2.0", id: null, error: { code: -32700, message: `Parse error: ${err.message}` } },
            false
          );
        }
      }
    }
  };

  let chain = Promise.resolve();
  input.setEncoding("utf8");
  input.on("data", (chunk) => {
    buffer += chunk;
    chain = chain.then(processBuffer);
  });
  return { flush: () => chain };
}
