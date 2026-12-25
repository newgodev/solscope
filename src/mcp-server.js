// Zero-dependency, token-frugal Model Context Protocol (MCP) JSON-RPC 2.0 server over stdio.
// Designed specifically to minimize LLM context token waste (~85-95% smaller than raw JSON/RPC dumps):
//   - Default detail="brief" emits a compact decision packet including 5-state signal counts.
//   - Batch tool screens up to 10 mints in a single round-trip.
//   - v0.6.0 adds solscope_scan_tokens for Launchpad new-token radar screening.
//   - v1.4.0 adds tool #9 solscope_audit_bundle (hash-linked cross-layer proof packet), an enforceable agent
//     policy gate on solscope_inspect_tx, and the backward-compatible alias solscope_inspect_token -> solscope_check_token.

import { inspectToken } from "./inspector.js";
import { evaluateLazorKitGuard } from "./lazorkit-guard.js";
import { buildMicroscopeAlert, buildProgramMicroscopeAlert } from "./microscope-adapter.js";
import { inspectProgram } from "./program-inspector.js";
import { getRoundTripBps, sanitizeUntrustedText } from "./report-utils.js";
import { auditAlertSignalsCsv } from "./cluster-engine.js";
import { inspectTransaction } from "./tx-firewall.js";
import { buildAnalystBrief } from "./analyst-brief.js";
import { scanTokens } from "./solscan-client.js";
import { evaluateAgentPolicyGate } from "./agent-policy-gate.js";
import { runAuditBundle, summarizeAuditBundle } from "./audit-bundle-runner.js";
import { runTrendingRadar } from "./radar-engine.js";
import { VERSION } from "./version.js";

/** Backward-compatible tool-name aliases accepted by the dispatcher (never listed twice in tools/list). */
export const MCP_TOOL_ALIASES = Object.freeze({ solscope_inspect_token: "solscope_check_token" });

export const MCP_PROTOCOL_VERSION = "2024-11-05";

export const MCP_TOOLS = Object.freeze([
  {
    name: "solscope_check_token",
    description:
      "Audit a Solana SPL/Token-2022 mint (authorities, TLV extensions, 1-hop PDA holders, 16-rule 5-state signals, wash volume, exit slippage). Defaults to token-frugal brief mode (~85-95% fewer tokens).",
    inputSchema: {
      type: "object",
      properties: {
        mint: { type: "string", description: "Solana mint address or preset symbol (USDC, PYUSD, BONK, RAY, JUP, SOL)." },
        detail: {
          type: "string",
          enum: ["brief", "full"],
          description: "Output density. Default 'brief' saves ~85-95% tokens; use 'full' only for deep forensics."
        },
        tradeUsd: { type: "number", description: "Optional trade size in USD for LazorKit cap check (default 1000)." },
        mock: { type: "boolean", description: "Use deterministic offline fixture mode without external network calls." }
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
        },
        mock: { type: "boolean", description: "Use deterministic offline fixture mode without external network calls." }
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
  },
  {
    name: "solscope_scan_tokens",
    description:
      "Scan newest Solana launchpad/DEX tokens (Pump.fun, Raydium LaunchLab, Meteora) filtered by liquidity & 24h volume with 9-rule risk signal triage.",
    inputSchema: {
      type: "object",
      properties: {
        platform: {
          type: "string",
          enum: ["all", "pumpfun", "raydium_launchlab", "meteora", "moonshot", "letsbonk"],
          description: "Launchpad filter (default all)."
        },
        minLiquidity: { type: "number", description: "Minimum USD liquidity (default 5000)." },
        minVolume24h: { type: "number", description: "Minimum 24h USD volume (default 10000)." },
        limit: { type: "number", description: "Max tokens to return (1..30, default 10)." },
        mock: { type: "boolean", description: "Use deterministic offline fixtures." }
      }
    }
  },
  {
    name: "solscope_wallet_clusters",
    description:
      "Detect coordinated sybil/cabal wallet clusters (shared SOL funder + synchronized slot co-buying) and Effective Independent Actor collapse for any Solana mint OR offline alert CSV.",
    inputSchema: {
      type: "object",
      properties: {
        mint: { type: "string", description: "Solana token mint address or preset symbol (live RPC + optional Solscan Pro v2)." },
        mock: { type: "boolean", description: "Use deterministic offline mock cabal fixture." },
        signalsCsv: { type: "string", description: "Optional offline signals.csv text (token,timestamp,wallets)." },
        tradesCsv: { type: "string", description: "Optional offline trades.csv text (wallet,token,timestamp,funder)." }
      }
    }
  },
  {
    name: "solscope_inspect_tx",
    description:
      "Pre-sign Solana Transaction Drainer Firewall: decodes Legacy/v0 raw Base64 tx or mainnet tx signature, detecting SetAuthority takeover, System::Assign wallet hijack, unlimited Approve, CloseAccount sweeps and DRN-008 simulated balance-delta mismatch (SAFE/WARN/DRAINER_BLOCK). Pass `policy` to also get an enforceable client-signer policy gate decision (advisoryOnly).",
    inputSchema: {
      type: "object",
      properties: {
        tx: { type: "string", description: "Solana mainnet tx signature, raw Base64 transaction, or mock preset (drainer|safe|v0-approve|hidden-cpi|spl-transfer|daily-0.9)." },
        simulate: { type: "boolean", description: "Run live Solana RPC simulateTransaction (accounts + innerInstructions) for Base64 tx." },
        mock: { type: "boolean", description: "Use deterministic wire-accurate synthetic fixture." },
        policy: {
          type: "object",
          description: "Optional agent signer policy: { maxSolPerTx, dailySolCap, minReserveFloorSol, maxPriorityFeeLamports, blockUnknownPrograms, recipientAllowlist[], killSwitchActive }."
        },
        session: { type: "object", description: "Optional session state: { spentTodaySol, walletSolBalance }." }
      }
    }
  },
  {
    name: "solscope_research_brief",
    description:
      "Generate a line-by-line auditable AI Research Analyst Brief (observed facts cited by source + UTC timestamp, separated risk inferences, explicit missing-data ledger, custodial wallet separation, and cross-source RPC/Solscan/Birdeye check).",
    inputSchema: {
      type: "object",
      properties: {
        mint: { type: "string", description: "Solana mint address or preset symbol (PYUSD, BONK, RAY, USDC, or mock)." },
        mock: { type: "boolean", description: "Use deterministic offline fixture." },
        format: { type: "string", enum: ["json", "markdown"], description: "Return structured JSON or cited Markdown brief (default json)." }
      },
      required: ["mint"]
    }
  },
  {
    name: "solscope_audit_bundle",
    description:
      "Build a SHA-256 hash-linked cross-layer audit bundle (mintLayer TLV byte offsets + Trade Ticket, clusterLayer atMostEffectiveActors, executionLayer tx firewall + advisory agent policy gate, partnerLayer Solscan/Birdeye/RPC with explicit sourceMode, notConfirmed[] ledger). Returns a compact verified summary by default.",
    inputSchema: {
      type: "object",
      properties: {
        mint: { type: "string", description: "Solana mint address or preset symbol (or mock fixture such as SOLC)." },
        mock: { type: "boolean", description: "Deterministic offline fixtures (reproducible bundleSha256, zero network)." },
        tx: { type: "string", description: "Optional raw Base64 tx, tx signature, or fixture preset (drainer|safe|v0-approve|hidden-cpi|spl-transfer|daily-0.9)." },
        partnerFixtures: { type: "boolean", description: "Replay offline Solscan v2 / Birdeye contract fixtures into partnerLayer." },
        policy: { type: "object", description: "Optional agent signer policy applied when tx is supplied." },
        session: { type: "object", description: "Optional session state: { spentTodaySol, walletSolBalance }." },
        detail: { type: "string", enum: ["brief", "full"], description: "brief (default) = verified summary; full = entire bundle JSON." }
      },
      required: ["mint"]
    }
  },
  {
    name: "solscope_radar",
    description:
      "Scan live trending Solana mainnet tokens via Solscan Pro API v2 (/v2.0/token/trending) for Token-2022 hidden taxes, 2-hop private-EOA cabals, CEX/bridge false-positive filtering, and creator-linked holder clusters. Fails closed when SOLSCAN_API_KEY is unset unless mock=true.",
    inputSchema: {
      type: "object",
      properties: {
        limit: { type: "number", description: "Number of trending tokens to audit (1-15, default 8)." },
        mock: { type: "boolean", description: "Return deterministic offline synthetic fixture radar (default false)." },
        enableLiveQuotes: { type: "boolean", description: "Include live Jupiter round-trip quotes per token (default false for speed)." }
      }
    }
  }
]);

/**
 * Strip verbose raw arrays & telemetry to produce a ~190-240 token LLM-ready summary packet.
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
  const sigCounts = report?.signals?.counts || null;
  const topSignalAlert = (report?.signals?.items || []).find((s) => s.state === "alert")?.id || null;

  return {
    m: sanitizeUntrustedText(report?.mint?.mint || "unknown", 64) || "unknown",
    sym: report?.identity?.symbol ? sanitizeUntrustedText(report.identity.symbol, 24) : null,
    untrustedFields: ["sym"],
    t22: Boolean(report?.mint?.isToken2022),
    score: report?.risk?.score ?? null,
    tier: report?.risk?.tier || "UNKNOWN",
    verdict: (guard?.decision === "BLOCK" || guard?.executionVerdict === "BLOCK") ? "BLOCK" : (guard?.decision === "LIMIT" || guard?.executionVerdict === "LIMIT") ? "LIMIT" : (guard?.executionVerdict || guard?.decision || "BLOCK"),
    marketLabel: report?.marketInsights?.verdictLabel || null,
    summary: report?.marketInsights?.plainSummary ? sanitizeUntrustedText(report.marketInsights.plainSummary, 240) : null,
    auth: {
      mint: Boolean(report?.mint?.mintAuthority),
      freeze: Boolean(report?.mint?.freezeAuthority),
      ext: extNames
    },
    mkt: {
      liqUsd: report?.pools?.totalLiquidityUsd ?? null,
      vol24h: report?.pools?.totalVolume24hUsd ?? null,
      wash: report?.marketInsights?.washVolume?.status || "UNKNOWN",
      volLiqX: report?.marketInsights?.washVolume?.volToLiqRatio ?? null,
      top5TradersPct: report?.marketInsights?.washVolume?.traderTop5VolumePct24h ?? null,
      rt1kBps: rtBps !== null ? Math.round(rtBps) : null,
      top10Pct: report?.holders?.effectiveTop10Pct ?? report?.holders?.top10Pct ?? null
    },
    sig: sigCounts
      ? { a: sigCounts.alert, o: sigCounts.observation, p: sigCounts.pass, u: sigCounts.unavailable, top: topSignalAlert }
      : null,
    clu: report?.walletClusters
      ? {
          v: report.walletClusters.verdict,
          w: report.walletClusters.analyzedWalletCount,
          a: report.walletClusters.effectiveActorCount,
          pct: report.walletClusters.largestCluster?.combinedPct ?? 0,
          hhiDelta: report.walletClusters.hhiDelta
        }
      : null,
    guard: {
      decision: guard.decision,
      allow: guard.allow,
      maxSafeUsd: guard.maxSafeTradeUsd,
      blocks: guard.hardBlockReasons.slice(0, 3)
    },
    flags: activeFlags.slice(0, 6)
  };
}

export async function handleMcpRequest(msg, deps = {}, inBatch = false) {
  if (Array.isArray(msg)) {
    if (inBatch) {
      return { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Nested JSON-RPC 2.0 batches are not allowed" } };
    }
    if (msg.length === 0) {
      return { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid JSON-RPC 2.0 empty batch" } };
    }
    if (msg.length > 50) {
      return { jsonrpc: "2.0", id: null, error: { code: -32600, message: "JSON-RPC 2.0 batch exceeds maximum of 50 requests" } };
    }
    const results = [];
    for (const item of msg) {
      const r = await handleMcpRequest(item, deps, true);
      if (r !== null) results.push(r);
    }
    return results.length > 0 ? results : null;
  }

  const inspectFn = deps.inspectToken || inspectToken;
  const programFn = deps.inspectProgram || inspectProgram;
  const scanFn = deps.scanTokens || scanTokens;

  if (!msg || typeof msg !== "object" || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
    return {
      jsonrpc: "2.0",
      id: msg?.id ?? null,
      error: { code: -32600, message: "Invalid JSON-RPC 2.0 request" }
    };
  }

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
        const requestedName = msg.params?.name;
        const name = Object.hasOwn(MCP_TOOL_ALIASES, String(requestedName)) ? MCP_TOOL_ALIASES[requestedName] : requestedName;
        const rawArgs = msg.params?.arguments;
        if (rawArgs !== undefined && (rawArgs === null || typeof rawArgs !== "object" || Array.isArray(rawArgs))) {
          return { jsonrpc: "2.0", id: msg.id, error: { code: -32602, message: "Invalid params: arguments must be a JSON object" } };
        }
        const args = rawArgs || {};

        if (name === "solscope_check_token") {
          if (!args.mint) throw new Error("Missing required argument: mint");
          const report = await inspectFn(String(args.mint), { enableLiveQuotes: true, mock: Boolean(args.mock) });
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
          const guardInspectOpts = { enableLiveQuotes: true };
          if (args.mock === true) guardInspectOpts.mock = true;
          const report = await inspectFn(String(args.mint), guardInspectOpts);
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
          const isUpgradeable = prog.isUpgradeable !== undefined ? Boolean(prog.isUpgradeable) : (prog.upgradeable !== undefined ? Boolean(prog.upgradeable) : null);
          const immutable = prog.immutable !== undefined ? prog.immutable : (typeof isUpgradeable === "boolean" ? !isUpgradeable : null);
          const lastDeploySlot = prog.lastDeploySlot ?? prog.lastDeployedSlot ?? null;
          const loaderType = prog.loaderType || prog.loader || prog.owner || null;
          const compact = {
            programId: prog.programId,
            isUpgradeable,
            upgradeable: isUpgradeable,
            immutable,
            upgradeAuthority: prog.upgradeAuthority || null,
            lastDeploySlot,
            lastDeployedSlot: lastDeploySlot,
            loaderType,
            loader: loaderType,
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
                const r = await inspectFn(String(m), { enableLiveQuotes: false, mock: Boolean(args.mock) });
                const g = evaluateLazorKitGuard(r, {
                  amountUsd: args.amountUsd,
                  preset: args.preset || "agent-wallet"
                });
                return {
                  m: g.mint,
                  sym: g.symbol ? sanitizeUntrustedText(g.symbol, 24) : null,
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

        if (name === "solscope_scan_tokens") {
          const scan = await scanFn({
            platform: args.platform || "all",
            minLiquidity: args.minLiquidity ?? 5000,
            minVolume24h: args.minVolume24h ?? 10000,
            limit: Math.min(30, Math.max(1, Number(args.limit ?? 10) || 10)),
            mock: Boolean(args.mock)
          });
          if (scan && scan.ok === false) {
            return { jsonrpc: "2.0", id: msg.id, result: { isError: true, content: [{ type: "text", text: JSON.stringify({ ok: false, error: String(scan.error || "Upstream scan failed") }) }] } };
          }
          const compact = {
            mode: scan.mode,
            matched: scan.totalMatched,
            rows: (scan.results || []).map((r) => ({
              m: r.mint,
              sym: r.symbol,
              plat: r.platform,
              liqUsd: r.liquidityUsd,
              vol24h: r.volume24hUsd,
              top5Pct: r.traderTop5VolumePct24h,
              alerts: r.counts.alert,
              pass: r.counts.pass,
              topAlert: r.alerts[0] || null
            }))
          };
          return {
            jsonrpc: "2.0",
            id: msg.id,
            result: {
              content: [{ type: "text", text: JSON.stringify(compact) }]
            }
          };
        }

        if (name === "solscope_wallet_clusters") {
          if (args.signalsCsv) {
            const audit = auditAlertSignalsCsv({
              signalsCsv: String(args.signalsCsv),
              tradesCsv: args.tradesCsv ? String(args.tradesCsv) : ""
            });
            return {
              jsonrpc: "2.0",
              id: msg.id,
              result: { content: [{ type: "text", text: JSON.stringify(audit) }] }
            };
          }
          if (!args.mint) throw new Error("Provide either mint or signalsCsv");
          const report = await inspectFn(String(args.mint), { enableLiveQuotes: false, mock: Boolean(args.mock) });
          const c = report.walletClusters || {};
          const compact = {
            mint: report.identity?.mint,
            sym: report.identity?.symbol,
            verdict: c.verdict,
            headline: c.headline,
            wallets: c.analyzedWalletCount,
            effectiveActors: c.effectiveActorCount,
            collapseRatio: c.collapseRatio,
            hhiDelta: c.hhiDelta,
            largestCluster: c.largestCluster
              ? {
                  actorId: c.largestCluster.actorId,
                  wallets: c.largestCluster.walletCount,
                  combinedPct: c.largestCluster.combinedPct,
                  edges: c.largestCluster.edgeTypes,
                  slotSpan: c.largestCluster.slotSpan
                }
              : null
          };
          return {
            jsonrpc: "2.0",
            id: msg.id,
            result: { content: [{ type: "text", text: JSON.stringify(compact) }] }
          };
        }

        if (name === "solscope_inspect_tx") {
          const txReport = await inspectTransaction(args.tx || "drainer", {
            mock: Boolean(args.mock),
            simulate: Boolean(args.simulate)
          });
          const compact = {
            verdict: txReport.verdict,
            allowSign: txReport.allowSign,
            riskScore: txReport.riskScore,
            version: txReport.version,
            instructions: txReport.instructionCount,
            digest: txReport.firewallDigest,
            summary: txReport.summary,
            flags: txReport.findings.map((f) => `${f.id}:${f.title}`)
          };
          if (args.policy !== undefined || args.session !== undefined) {
            const gate = evaluateAgentPolicyGate(txReport, args.policy || {}, args.session || {});
            compact.gate = {
              advisoryOnly: true,
              enforcementMode: gate.enforcementMode,
              decision: gate.decision,
              allowSign: gate.allowSign,
              killSwitchActive: gate.killSwitchActive,
              violations: gate.violations.map((v) => v.code),
              projectedDailySpendSol: gate.projectedDailySpendSol,
              remainingDailySol: gate.remainingDailySol,
              policyDigest: gate.policyDigest,
              sessionTrust: args.session ? "caller-supplied-unverified" : "default-empty"
            };
          }
          return {
            jsonrpc: "2.0",
            id: msg.id,
            result: { content: [{ type: "text", text: JSON.stringify(compact) }] }
          };
        }

        if (name === "solscope_research_brief") {
          const mint = String(args?.mint || "").trim();
          if (!mint) throw new Error("Missing required argument: mint");
          const report = await inspectFn(mint, { enableLiveQuotes: false, mock: Boolean(args?.mock) });
          const brief = report.analystBrief || buildAnalystBrief(report);
          const outText = args?.format === "markdown"
            ? brief.markdown
            : JSON.stringify({
                schema: brief.schema,
                generatedAt: brief.generatedAt,
                symbol: brief.symbol,
                mint: brief.mint,
                verdict: brief.verdict,
                riskScore: brief.riskScore,
                dataMode: brief.dataMode,
                facts: brief.facts,
                inferences: brief.inferences,
                missing: brief.missing,
                disclaimer: brief.disclaimer
              });
          return {
            jsonrpc: "2.0",
            id: msg.id,
            result: { content: [{ type: "text", text: outText }] }
          };
        }

        if (name === "solscope_audit_bundle") {
          const mint = String(args?.mint || "").trim();
          if (!mint) throw new Error("Missing required argument: mint");
          const { bundle, verification } = await runAuditBundle(
            {
              mint,
              mock: Boolean(args.mock),
              tx: args.tx,
              partnerFixtures: Boolean(args.partnerFixtures),
              policy: args.policy,
              session: args.session
            },
            { inspectToken: inspectFn }
          );
          const payload = args.detail === "full" ? { ...bundle, verification: { ok: verification.ok, brokenAt: verification.brokenAt } } : summarizeAuditBundle(bundle, verification);
          return {
            jsonrpc: "2.0",
            id: msg.id,
            result: { content: [{ type: "text", text: JSON.stringify(payload) }] }
          };
        }

        if (name === "solscope_radar") {
          const radarFn = deps.runTrendingRadar || runTrendingRadar;
          const result = await radarFn({
            limit: args?.limit === undefined ? 8 : Number(args.limit),
            mock: Boolean(args?.mock),
            enableLiveQuotes: Boolean(args?.enableLiveQuotes)
          });
          return {
            jsonrpc: "2.0",
            id: msg.id,
            result: {
              isError: !result?.ok,
              content: [{ type: "text", text: JSON.stringify(result) }]
            }
          };
        }

        return {
          jsonrpc: "2.0",
          id: msg.id,
          error: { code: -32601, message: `Unknown tool: ${requestedName}` }
        };
      }

      default:
        return {
          jsonrpc: "2.0",
          id: msg.id,
          error: { code: -32601, message: `Method not found: ${String(msg.method).slice(0, 128)}` }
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

const MCP_MAX_FRAME_BYTES = 1024 * 1024; // 1 MiB strict cap
const MCP_MAX_HEADER_BYTES = 8192;

export function startMcpStdioServer(deps = {}) {
  const input = deps.input || process.stdin;
  const output = deps.output || process.stdout;
  let buf = Buffer.alloc(0);

  const writeResponse = (resp, useHeaders) => {
    if (!resp) return;
    const body = JSON.stringify(resp);
    if (useHeaders) {
      output.write(`Content-Length: ${Buffer.byteLength(body, "utf8")}\r\n\r\n${body}`);
    } else {
      output.write(`${body}\n`);
    }
  };

  const looksLikeHeaderFrame = (b) => {
    let i = 0;
    while (i < b.length && (b[i] === 0x0d || b[i] === 0x0a)) i++;
    if (i >= b.length) return false;
    if (b[i] === 0x7b || b[i] === 0x5b) return false;
    const nl = b.indexOf(0x0a, i);
    const probe = b.subarray(i, nl === -1 ? Math.min(b.length, i + 128) : nl).toString("utf8");
    return /^[A-Za-z][A-Za-z0-9-]*\s*:/.test(probe);
  };

  let drainingOversizedHeader = false;
  let expectingOrphanBody = false;
  let expectingOptionalOrphanBody = false;

  const findBalancedJsonEnd = (b) => {
    if (!b.length || (b[0] !== 0x7b && b[0] !== 0x5b)) return -1;
    let depth = 0;
    let inStr = false;
    let esc = false;
    for (let i = 0; i < b.length; i++) {
      const ch = b[i];
      if (inStr) {
        if (esc) { esc = false; continue; }
        if (ch === 0x5c) { esc = true; continue; }
        if (ch === 0x22) inStr = false;
        continue;
      }
      if (ch === 0x22) { inStr = true; continue; }
      if (ch === 0x7b || ch === 0x5b) depth++;
      else if (ch === 0x7d || ch === 0x5d) {
        depth--;
        if (depth === 0) return i + 1;
        if (depth < 0) return -1;
      }
    }
    return -1;
  };

  const processBuffer = async () => {
    while (buf.length > 0) {
      if (drainingOversizedHeader) {
        const crlf = buf.indexOf("\r\n\r\n");
        const lf = buf.indexOf("\n\n");
        let s = -1, sLen = 4;
        if (crlf !== -1 && (lf === -1 || crlf < lf)) { s = crlf; sLen = 4; }
        else if (lf !== -1) { s = lf; sLen = 2; }
        if (s === -1) {
          buf = buf.length > 3 ? buf.subarray(buf.length - 3) : buf;
          return;
        }
        buf = buf.subarray(s + sLen);
        drainingOversizedHeader = false;
        expectingOrphanBody = true;
      }

      let trimStart = 0;
      while (trimStart < buf.length && (buf[trimStart] === 0x0d || buf[trimStart] === 0x0a)) trimStart++;
      if (trimStart > 0) buf = buf.subarray(trimStart);
      if (buf.length === 0) return;

      if (expectingOrphanBody || expectingOptionalOrphanBody) {
        let ws = 0;
        while (ws < buf.length && (buf[ws] === 0x20 || buf[ws] === 0x09 || buf[ws] === 0x0d || buf[ws] === 0x0a)) ws++;
        if (ws > 0) buf = buf.subarray(ws);
        if (buf.length === 0) return;
        if (looksLikeHeaderFrame(buf)) {
          expectingOrphanBody = false;
          expectingOptionalOrphanBody = false;
        } else {
          const jsonEnd = findBalancedJsonEnd(buf);
          if (jsonEnd > 0) {
            const isNdjsonLine = jsonEnd < buf.length && (buf[jsonEnd] === 0x0a || (buf[jsonEnd] === 0x0d && buf[jsonEnd + 1] === 0x0a));
            if (expectingOptionalOrphanBody && !expectingOrphanBody && isNdjsonLine) {
              // Content-Length: 0 followed by a valid newline-delimited JSON-RPC frame: preserve and execute it!
              expectingOptionalOrphanBody = false;
            } else {
              // Discard exactly ONE rejected/smuggled JSON body (plus any same-line trailing junk) so it can NEVER execute or poison the next request.
              buf = buf.subarray(jsonEnd);
              let tws = 0;
              while (tws < buf.length && (buf[tws] === 0x20 || buf[tws] === 0x09)) tws++;
              if (tws < buf.length && buf[tws] !== 0x0a && buf[tws] !== 0x0d && buf[tws] !== 0x7b && !looksLikeHeaderFrame(buf.subarray(tws))) {
                const tailNl = buf.indexOf(0x0a, tws);
                buf = tailNl !== -1 ? buf.subarray(tailNl + 1) : Buffer.alloc(0);
              }
              expectingOrphanBody = false;
              expectingOptionalOrphanBody = false;
              continue;
            }
          } else {
            const nl = buf.indexOf(0x0a);
            if (nl !== -1) {
              buf = buf.subarray(nl + 1);
              expectingOrphanBody = false;
              expectingOptionalOrphanBody = false;
              continue;
            }
            if (buf.length > MCP_MAX_FRAME_BYTES) {
              buf = Buffer.alloc(0);
              expectingOrphanBody = false;
              expectingOptionalOrphanBody = false;
            }
            return;
          }
        }
      }

      if (looksLikeHeaderFrame(buf)) {
        const crlfSep = buf.indexOf("\r\n\r\n");
        const lfSep = buf.indexOf("\n\n");
        let sep = -1;
        let sepLen = 4;
        if (crlfSep !== -1 && (lfSep === -1 || crlfSep < lfSep)) { sep = crlfSep; sepLen = 4; }
        else if (lfSep !== -1) { sep = lfSep; sepLen = 2; }
        if (sep === -1) {
          if (buf.length > MCP_MAX_HEADER_BYTES) {
            buf = buf.subarray(Math.max(0, buf.length - 3));
            drainingOversizedHeader = true;
            writeResponse({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "MCP header block exceeds 8 KiB limit" } }, true);
          }
          return;
        }
        if (sep > MCP_MAX_HEADER_BYTES) {
          buf = buf.subarray(sep + sepLen);
          expectingOrphanBody = true;
          writeResponse({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "MCP header block exceeds 8 KiB limit" } }, true);
          continue;
        }
        const headerStr = buf.subarray(0, sep).toString("utf8");
        const headerLines = headerStr.split(/\r?\n/);
        const clValues = [];
        let malformedHeader = false;
        for (const hl of headerLines) {
          const colon = hl.indexOf(":");
          if (colon <= 0) { malformedHeader = true; break; }
          const k = hl.slice(0, colon).trim().toLowerCase();
          const v = hl.slice(colon + 1).trim();
          if (k === "content-length") clValues.push(v);
        }
        const bodyStart = sep + sepLen;
        const rejectHeaderFrame = () => {
          buf = buf.subarray(bodyStart);
          expectingOrphanBody = true;
        };
        if (malformedHeader || clValues.length !== 1 || !/^\d+$/.test(clValues[0])) {
          rejectHeaderFrame();
          writeResponse({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid or missing Content-Length header" } }, true);
          continue;
        }
        const len = Number(clValues[0]);
        if (!Number.isSafeInteger(len) || len <= 0 || len > MCP_MAX_FRAME_BYTES) {
          buf = buf.subarray(bodyStart);
          // Content-Length: 0: discard a bare smuggled body (no LF), but preserve a valid NDJSON recovery request (with LF).
          if (len === 0) expectingOptionalOrphanBody = true;
          else expectingOrphanBody = true;
          writeResponse({ jsonrpc: "2.0", id: null, error: { code: -32600, message: `Content-Length ${clValues[0]} out of allowed range (1..${MCP_MAX_FRAME_BYTES})` } }, true);
          continue;
        }
        if (buf.length - bodyStart < len) return;
        const msgStr = buf.subarray(bodyStart, bodyStart + len).toString("utf8");
        buf = buf.subarray(bodyStart + len);
        try {
          const parsed = JSON.parse(msgStr);
          const resp = await handleMcpRequest(parsed, deps);
          writeResponse(resp, true);
        } catch (err) {
          writeResponse({ jsonrpc: "2.0", id: null, error: { code: -32700, message: `Parse error: ${err.message}` } }, true);
        }
      } else {
        const nl = buf.indexOf(0x0a);
        if (nl === -1) {
          if (buf.length > MCP_MAX_FRAME_BYTES) {
            buf = Buffer.alloc(0);
            writeResponse({ jsonrpc: "2.0", id: null, error: { code: -32600, message: `Line frame exceeds ${MCP_MAX_FRAME_BYTES} byte limit` } }, false);
          }
          return;
        }
        if (nl > MCP_MAX_FRAME_BYTES) {
          buf = buf.subarray(nl + 1);
          writeResponse({ jsonrpc: "2.0", id: null, error: { code: -32600, message: `Line frame exceeds ${MCP_MAX_FRAME_BYTES} byte limit` } }, false);
          continue;
        }
        const line = buf.subarray(0, nl).toString("utf8").trim();
        buf = buf.subarray(nl + 1);
        if (!line) continue;
        try {
          const parsed = JSON.parse(line);
          const resp = await handleMcpRequest(parsed, deps);
          writeResponse(resp, false);
        } catch (err) {
          writeResponse({ jsonrpc: "2.0", id: null, error: { code: -32700, message: `Parse error: ${err.message}` } }, false);
        }
      }
    }
  };

  let chain = Promise.resolve();
  input.on("data", (chunk) => {
    const b = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), "utf8");
    buf = Buffer.concat([buf, b]);
    chain = chain.then(processBuffer);
  });
  return { flush: () => chain };
}
