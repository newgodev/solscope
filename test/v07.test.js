// Comprehensive offline deterministic test suite for SolScope v0.7.0:
// Live Wallet-Cluster & Cabal Forensics, Zero-API-Key RPC Funder Resolution,
// Offline CSV Signal-Alert Auditing, 16-Rule 5-State Signals, CLI, MCP, HTTP API, & UI Contracts.

import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  auditAlertSignalsCsv,
  buildMockClusterReport,
  buildWalletClusterGraph,
  enrichHoldersViaRpc,
  extractFunderFromParsedTx,
  parseCsvRecords
} from "../src/cluster-engine.js";
import { parseCliArgs } from "../src/cli-args.js";
import { buildMockInspectionReport } from "../src/inspector.js";
import { compactReportForMcp, handleMcpRequest, MCP_TOOLS } from "../src/mcp-server.js";
import { createSolScopeServer } from "../src/server.js";
import { evaluateTokenSignals } from "../src/signal-engine.js";

const execFileAsync = promisify(execFile);

test("v0.7 cluster-engine: collapses shared-funder + Jito-slot bundle wallets into 1 effective actor with HHI jump", () => {
  const g = buildMockClusterReport("SOLC");
  assert.equal(g.verdict, "CABAL_ALERT");
  assert.equal(g.analyzedWalletCount, 7);
  assert.equal(g.effectiveActorCount, 3);
  assert.equal(g.collapsedWallets, 4);
  assert.equal(g.clusters.length, 1);
  assert.equal(g.largestCluster.walletCount, 5);
  assert.equal(g.largestCluster.combinedPct, 38.4);
  assert.ok(g.largestCluster.edgeTypes.includes("shared-funder"));
  assert.ok(g.largestCluster.edgeTypes.includes("co-buy-slot"));
  assert.equal(g.largestCluster.slotSpan, 4);
  assert.ok(g.hhiDelta > 1000, `Expected significant HHI jump, got +${g.hhiDelta}`);

  const safe = buildMockClusterReport("PYUSD");
  assert.equal(safe.verdict, "INDEPENDENT_PASS");
  assert.equal(safe.analyzedWalletCount, 4);
  assert.equal(safe.effectiveActorCount, 4);
  assert.equal(safe.clusters.length, 0);
  assert.equal(safe.hhiDelta, 0);
});

test("v0.7 cluster-engine: ignores known CEX hot wallets as shared funders and stays fail-closed UNAVAILABLE without telemetry", () => {
  const binanceHot = "5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9";
  const cexGraph = buildWalletClusterGraph({
    topHolders: [
      { owner: "UserA11111111111111111111111111111111111111", pct: 5.0, fundedBy: binanceHot },
      { owner: "UserB22222222222222222222222222222222222222", pct: 4.5, fundedBy: binanceHot }
    ]
  });
  // CEX funders are ignored so zero valid funder telemetry -> must stay UNAVAILABLE, never false alert or false pass
  assert.equal(cexGraph.verdict, "INCONCLUSIVE");
  assert.equal(cexGraph.clusters.length, 0);

  const emptyGraph = buildWalletClusterGraph({
    topHolders: [
      { owner: "Anon111111111111111111111111111111111111111", pct: 8.0 },
      { owner: "Anon222222222222222222222222222222222222222", pct: 7.0 }
    ]
  });
  assert.equal(emptyGraph.verdict, "UNAVAILABLE");
  assert.equal(emptyGraph.hasTelemetry, false);
});

test("v0.7 rpc funder extraction & enrichment: extracts SystemProgram transfer/createAccount & skips deep history gracefully", async () => {
  const target = "TargetW111111111111111111111111111111111111";
  const funder = "MasterF111111111111111111111111111111111111";

  const parsedTransfer = {
    transaction: {
      message: {
        instructions: [
          { parsed: { type: "transfer", info: { source: funder, destination: target, lamports: 500_000_000 } } }
        ]
      }
    }
  };
  const extracted = extractFunderFromParsedTx(parsedTransfer, target);
  assert.equal(extracted.funder, funder);
  assert.equal(extracted.instructionType, "transfer");

  const rpcRes = await enrichHoldersViaRpc(
    [
      { owner: "W1", pct: 10 },
      { owner: "W2", pct: 9 },
      { owner: "W3", pct: 8 }
    ],
    {
      fetchSignatures: async (owner) => {
        if (owner === "W3") {
          // 25 signatures means history truncated (deep history -> timing ok, skip genesis tx fetch)
          return { ok: true, signatures: Array.from({ length: 25 }, (_, i) => ({ signature: `s${i}`, slot: 1000 - i, blockTime: 1700000000 })) };
        }
        return { ok: true, signatures: [{ signature: `gen-${owner}`, slot: owner === "W1" ? 500000 : 500002, blockTime: 1700005000 }] };
      },
      fetchTransaction: async (sig) => ({
        ok: true,
        transaction: {
          transaction: {
            message: {
              instructions: [
                { parsed: { type: "createAccount", info: { source: funder, newAccount: sig.replace("gen-", ""), lamports: 2_000_000 } } }
              ]
            }
          }
        }
      })
    }
  );

  assert.equal(rpcRes.telemetry.fundersResolved, 2);
  assert.equal(rpcRes.telemetry.skippedDeepHistory, 1);
  const graph = buildWalletClusterGraph({
    topHolders: [
      { owner: "W1", pct: 10 },
      { owner: "W2", pct: 9 },
      { owner: "W3", pct: 8 }
    ],
    rpcEnrichment: rpcRes
  });
  assert.equal(graph.verdict, "CABAL_ALERT");
  assert.equal(graph.effectiveActorCount, 2);
  assert.equal(graph.largestCluster.combinedPct, 19);
});

test("v0.7 offline CSV auditor: parses RFC-4180 CSV and detects repeat co-buying sybil wallet clusters", () => {
  const rows = parseCsvRecords('token,timestamp,wallets\n"MINT_A",2026-12-01T08:00:00Z,"w1;w2;w3"\n');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].token, "MINT_A");

  const signalsCsv = [
    "token,timestamp,wallets,return_1h_pct,return_24h_pct",
    "TOKEN_SCAM,2026-12-10T10:00:00Z,W1;W2;W3;W4;W5,-18.5,-62.0",
    "TOKEN_REAL,2026-12-11T10:00:00Z,W8;W9,14.2,28.4"
  ].join("\n");

  const tradesCsv = [
    "wallet,token,timestamp,funder",
    "W1,T1,2026-12-01T00:00:00Z,F_CABAL",
    "W2,T1,2026-12-01T00:01:00Z,F_CABAL",
    "W3,T1,2026-12-01T00:01:30Z,F_OTHER",
    "W4,T1,2026-12-01T00:02:00Z,F_OTHER",
    "W5,T1,2026-12-01T00:02:10Z,F_CABAL",
    "W1,T2,2026-12-02T00:00:00Z,F_CABAL",
    "W2,T2,2026-12-02T00:00:20Z,F_CABAL",
    "W3,T2,2026-12-02T00:00:40Z,F_OTHER",
    "W4,T2,2026-12-02T00:01:00Z,F_OTHER",
    "W5,T2,2026-12-02T00:01:20Z,F_CABAL",
    "W8,T3,2026-12-03T00:00:00Z,F_A",
    "W9,T4,2026-12-04T00:00:00Z,F_B"
  ].join("\n");

  const audit = auditAlertSignalsCsv({ signalsCsv, tradesCsv });
  assert.equal(audit.totalAlerts, 2);
  assert.equal(audit.sybilAlertCount, 1);
  assert.equal(audit.alerts[0].alertedWallets, 5);
  assert.equal(audit.alerts[0].effectiveActors, 1);
  assert.equal(audit.alerts[0].verdict, "SYBIL_CLUSTER");
  assert.equal(audit.alerts[1].effectiveActors, 2);
  assert.equal(audit.alerts[1].verdict, "INDEPENDENT");
});

test("v0.7 16-rule 5-state signals: emits coordinated-co-buyers and effective-actor-collapse alerts on mock SOLC", () => {
  const r = buildMockInspectionReport("SOLC");
  assert.equal(r.signals.totalCount, 16);
  const byId = Object.fromEntries(r.signals.items.map((x) => [x.id, x]));
  assert.equal(byId["coordinated-co-buyers"].state, "alert");
  assert.equal(byId["effective-actor-collapse"].state, "alert");

  // Without walletClusters -> both new rules stay fail-closed unavailable
  const bare = evaluateTokenSignals({
    identity: { symbol: "TEST", name: "Test" },
    mintInfo: { mint: "Test111111111111111111111111111111111111111", mintAuthority: null, freezeAuthority: null, extensions: [] },
    holders: { topHolders: [] },
    pools: { totalLiquidityUsd: 50000, topPools: [] }
  });
  const bareById = Object.fromEntries(bare.items.map((x) => [x.id, x]));
  assert.equal(bare.totalCount, 16);
  assert.equal(bareById["coordinated-co-buyers"].state, "unavailable");
  assert.equal(bareById["effective-actor-collapse"].state, "unavailable");
});

test("v0.7 CLI, MCP solscope_wallet_clusters, HTTP /api/clusters & /api/audit-signals", async () => {
  const parsedLive = parseCliArgs(["clusters", "SOLC", "--mock", "--json"]);
  assert.deepEqual([parsedLive.command, parsedLive.targets[0], parsedLive.mock, parsedLive.format], ["clusters", "SOLC", true, "json"]);

  const { stdout } = await execFileAsync(process.execPath, ["bin/solscope.js", "clusters", "SOLC", "--mock", "--json"], {
    cwd: new URL("..", import.meta.url)
  });
  const cliOut = JSON.parse(stdout);
  assert.equal(cliOut.walletClusters.verdict, "CABAL_ALERT");
  assert.equal(cliOut.walletClusters.effectiveActorCount, 3);

  // CLI --csv mode
  const dir = await mkdtemp(join(tmpdir(), "solscope-v07-"));
  try {
    const sigPath = join(dir, "signals.csv");
    const trPath = join(dir, "trades.csv");
    await writeFile(sigPath, "token,timestamp,wallets\nMINTX,2026-12-20T00:00:00Z,A;B\n", "utf8");
    await writeFile(trPath, "wallet,token,timestamp,funder\nA,T1,2026-12-01T00:00:00Z,F1\nB,T1,2026-12-01T00:00:05Z,F1\n", "utf8");
    const { stdout: csvStdout } = await execFileAsync(
      process.execPath,
      ["bin/solscope.js", "clusters", "--csv", sigPath, "--trades", trPath, "--json"],
      { cwd: new URL("..", import.meta.url) }
    );
    const csvOut = JSON.parse(csvStdout);
    assert.equal(csvOut.sybilAlertCount, 1);
    assert.equal(csvOut.alerts[0].effectiveActors, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }

  // MCP tool #6
  assert.equal(MCP_TOOLS.length, 10);
  assert.ok(MCP_TOOLS.some((t) => t.name === "solscope_wallet_clusters"));
  const mcpRes = await handleMcpRequest({
    jsonrpc: "2.0",
    id: 70,
    method: "tools/call",
    params: { name: "solscope_wallet_clusters", arguments: { mint: "SOLC", mock: true } }
  });
  const mcpBody = JSON.parse(mcpRes.result.content[0].text);
  assert.equal(mcpBody.verdict, "CABAL_ALERT");
  assert.equal(mcpBody.effectiveActors, 3);

  const brief = compactReportForMcp(buildMockInspectionReport("SOLC"));
  assert.equal(brief.clu.v, "CABAL_ALERT");
  assert.equal(brief.clu.a, 3);

  // HTTP server endpoints
  const server = createSolScopeServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  try {
    const r1 = await fetch(`http://127.0.0.1:${port}/api/clusters?mint=SOLC&mock=1`);
    assert.equal(r1.status, 200);
    const j1 = await r1.json();
    assert.equal(j1.walletClusters.verdict, "CABAL_ALERT");

    const r2 = await fetch(`http://127.0.0.1:${port}/api/audit-signals`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        signalsCsv: "token,timestamp,wallets\nM1,2026-12-20T00:00:00Z,W1;W2\n",
        tradesCsv: "wallet,token,timestamp,funder\nW1,X,2026-12-01T00:00:00Z,SHARED\nW2,X,2026-12-01T00:00:10Z,SHARED\n"
      })
    });
    assert.equal(r2.status, 200);
    const j2 = await r2.json();
    assert.equal(j2.sybilAlertCount, 1);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("v0.7 UI contract: clustersPanel DOM IDs wired cleanly with zero innerHTML sinks", async () => {
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const js = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  for (const id of ["clustersPanel", "clustersSubtitle", "clustersVerdictBadge", "clustersMetrics", "clustersBody"]) {
    assert.ok(html.includes(`id="${id}"`), `public/index.html missing id="${id}"`);
    assert.ok(js.includes(`"${id}"`), `public/app.js does not wire "${id}"`);
  }
  for (const forbidden of ["inner" + "HTML", "outer" + "HTML", "insertAdjacent" + "HTML", "document." + "write"]) {
    assert.equal(js.includes(forbidden), false, `public/app.js must never contain ${forbidden}`);
  }
});
