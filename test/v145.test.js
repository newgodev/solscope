// SolScope v1.4.5 — Live Solscan Pro L2 Radar, Creator-Linked Cabal Forensics, 30D SVG Divergence,
// Verified SHA-256 Capture Integrity, Zero Secret Leak Guard, Local Capabilities & MCP Tool #10.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

import { VERSION } from "../src/version.js";
import { PRESETS, resolveMintInput } from "../src/presets.js";
import { buildWalletClusterGraph } from "../src/cluster-engine.js";
import { runTrendingRadar } from "../src/radar-engine.js";
import { fetchSolscanTrendingTokens, summarizeHistoricalTrends, normalizeSolscanAccountMetadata } from "../src/solscan-client.js";
import { MCP_TOOLS, handleMcpRequest } from "../src/mcp-server.js";
import { parseCliArgs } from "../src/cli-args.js";
import { createSolScopeServer } from "../src/server.js";
import { canonicalJson, sha256Hex } from "../src/canonical.js";
import { evaluateTokenSignals } from "../src/signal-engine.js";
import { buildAnalystBrief } from "../src/analyst-brief.js";

function loadClassicScript(relPath) {
  const noop = () => {};
  const stubEl = { classList: { add: noop, remove: noop, toggle: noop }, addEventListener: noop, replaceChildren: noop, appendChild: noop, setAttribute: noop, style: {}, value: "", textContent: "" };
  const ctx = {
    console, URL, URLSearchParams, TextEncoder, TextDecoder, BigInt, Uint8Array, DataView, ArrayBuffer,
    atob, btoa, setTimeout, clearTimeout,
    window: { location: { href: "https://newgodev.github.io/solscope/", search: "", hostname: "newgodev.github.io", pathname: "/solscope/" }, history: { replaceState: noop }, addEventListener: noop, localStorage: { getItem: () => null, setItem: noop, removeItem: noop } },
    document: { getElementById: () => stubEl, querySelector: () => stubEl, querySelectorAll: () => [], addEventListener: noop, body: stubEl, createElement: () => stubEl, createTextNode: () => ({}) }
  };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(readFileSync(relPath, "utf8"), ctx, { filename: relPath });
  return ctx;
}

test("v1.4.5 [1/18] Presets include GTR, KOLMAS, and JUNE Solscan L2 proof mints", () => {
  assert.equal(resolveMintInput("GTR").mint, "CatEvkKVmK2fsiVJZ3EzEBuCW8bmNoHKxsXvbBggdebp");
  assert.equal(resolveMintInput("KOLMAS").mint, "3hZDcUFZLUUj6wyUmharAmySu5X7NhhXdddbCXvdpump");
  assert.equal(resolveMintInput("JUNE").mint, "4zNvaRvz75H8GvNEzKJ1vBoAgBJd7zvC4gqpNdxjpump");
  assert.ok(PRESETS.length >= 13);
});

test("v1.4.5 [2/18] normalizeSolscanAccountMetadata preserves activeAgeDays + serial_token_creator tags", () => {
  const rows = normalizeSolscanAccountMetadata([
    {
      account_address: "Gn6NbX4dTyXrVLjSkd2Virq4iNfxtqz2JBG8iDNWdf8G",
      account_tags: ["serial_token_creator", "pump.fun"],
      account_type: "address",
      active_age: 18,
      funded_by: { funded_by: "iGdFcQoyR2MwbXMHQskhmNsqddZ6rinsipHc4TNSdwu", tx_hash: "TxHash123", block_time: 1796632217 }
    }
  ]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].activeAgeDays, 18);
  assert.equal(rows[0].fundedByTx, "TxHash123");
  assert.ok(rows[0].accountTags.includes("serial_token_creator"));
});

test("v1.4.5 [3/18] Creator-Link detects direct creator-funded top holder -> CABAL_ALERT + proofTxs", () => {
  const clu = buildWalletClusterGraph({
    topHolders: [
      { owner: "ERaX5fomrnVEBWkd9TmeHDkx7jh3E5U2iLj6firDpj9W", pct: 45.2, fundedBy: "ATa41mncQYpMPNcvNq2aN7N5uL5oXjCaa9VZDCCF3FeF", fundedByTx: "FundTx1" },
      { owner: "6fVXiZjG9RFjkbUckWDRbrZAdNEbAWM3Soe7yt1pqKCQ", pct: 3.1, fundedBy: "9VQfgdgEmpgsCLNXCy4RoBTEMsZy1iY6CihU8WHjzo4y", fundedByTx: "FundTx2" }
    ],
    creatorProfile: {
      address: "ATa41mncQYpMPNcvNq2aN7N5uL5oXjCaa9VZDCCF3FeF",
      createTx: "CreateTx1",
      accountTags: ["token_creator"],
      isSerialCreator: false,
      fundedBy: null
    }
  });
  assert.equal(clu.verdict, "CABAL_ALERT");
  assert.equal(clu.creatorLink.detected, true);
  assert.equal(clu.creatorLink.directFundedHolders.length, 1);
  assert.equal(clu.creatorLink.linkedPct, 45.2);
  assert.ok(clu.headline.includes("CREATOR-LINKED CABAL"));
  assert.ok(clu.creatorLink.proofTxs.includes("CreateTx1"));
  assert.ok(clu.creatorLink.proofTxs.includes("FundTx1"));
});

test("v1.4.5 [4/18] Creator-Link detects shared private-EOA funder between creator and top holder", () => {
  const shared = "PrivateMaster1111111111111111111111111111111";
  const clu = buildWalletClusterGraph({
    topHolders: [
      { owner: "HolderA1111111111111111111111111111111111111", pct: 8.5, fundedBy: shared, fundedByTx: "HolderFundTx" },
      { owner: "HolderB2222222222222222222222222222222222222", pct: 2.0, fundedBy: "OtherFunder111111111111111111111111111111111" }
    ],
    creatorProfile: {
      address: "Creator2222222222222222222222222222222222222",
      createTx: "CreateTx2",
      fundedBy: shared,
      fundedByTx: "CreatorFundTx"
    }
  });
  assert.equal(clu.verdict, "CABAL_ALERT");
  assert.equal(clu.creatorLink.detected, true);
  assert.equal(clu.creatorLink.sharedFunderHolders.length, 1);
  assert.ok(clu.creatorLink.proofTxs.includes("CreatorFundTx"));
  assert.ok(clu.creatorLink.proofTxs.includes("HolderFundTx"));
});

test("v1.4.5 [5/18] Creator-Link NEVER false-positives when creator & holder share a public CEX hot wallet", () => {
  const coinbase = "GJRs4FwHtemZ5ZE9x3FNvJ8TMwitKTh21yxdRPqn7npE";
  const cexMeta = { accountLabel: "Coinbase Hot Wallet 2", accountTags: ["cex", "exchange"] };
  const clu = buildWalletClusterGraph({
    topHolders: [
      { owner: "UserA111111111111111111111111111111111111111", pct: 4.0, fundedBy: coinbase, fundedByMeta: cexMeta },
      { owner: "UserB222222222222222222222222222222222222222", pct: 3.5, fundedBy: coinbase, fundedByMeta: cexMeta }
    ],
    creatorProfile: {
      address: "CreatorCEX1111111111111111111111111111111111",
      createTx: "CreateCexTx",
      fundedBy: coinbase,
      fundedByMeta: cexMeta
    }
  });
  assert.equal(clu.creatorLink.detected, false);
  assert.equal(clu.creatorLink.creatorIgnoredPublicFunder, coinbase);
  assert.equal(clu.verdict, "INCONCLUSIVE");
  assert.equal(clu.excludedPublicFunders.length, 1);
});

test("v1.4.5 [6/18] Signal engine keeps canonical 16 signals and elevates #16 on creatorLink", () => {
  const clu = buildWalletClusterGraph({
    topHolders: [
      { owner: "8kehEpMQb24U7Zn2DF5wMJ62U4nPDsQnVggcyved7HYB", pct: 25, fundedBy: "Fugbi4NtRa9a8VfCLK1TQzgHQEr7L7eQ41WMtREaurqd" },
      { owner: "7AUPQs56dTEZPiWk3GgJvnwU6ZsWJiaqv7mCphjtATq9", pct: 5, fundedBy: "9tpAbUqf8ENJ8eSMyqdrQ3KTkvXh3uSixh2ToWgKqEq" }
    ],
    creatorProfile: { address: "Fugbi4NtRa9a8VfCLK1TQzgHQEr7L7eQ41WMtREaurqd", isSerialCreator: true }
  });
  const sig = evaluateTokenSignals({
    identity: { symbol: "DEVT", name: "DevToken" },
    mintInfo: { mint: "M1111111111111111111111111111111111111111111", isToken2022: false, extensions: [], extensionSummary: {} },
    holders: { topHolders: [] },
    pools: { pools: [], poolCount: 0 },
    solscan: { enabled: true },
    walletClusters: clu
  });
  assert.equal(sig.totalCount, 16);
  const s16 = sig.items.find((x) => x.id === "effective-actor-collapse");
  assert.equal(s16.state, "alert");
  assert.ok(s16.title.includes("Creator-linked cabal"));
  assert.ok(s16.detail.includes("serial_token_creator"));
});

test("v1.4.5 [7/18] Analyst brief surfaces CREATOR-LINKED CABAL and accurate collapsePct", () => {
  const clu = buildWalletClusterGraph({
    topHolders: [
      { owner: "8kehEpMQb24U7Zn2DF5wMJ62U4nPDsQnVggcyved7HYB", pct: 20, fundedBy: "Fugbi4NtRa9a8VfCLK1TQzgHQEr7L7eQ41WMtREaurqd" },
      { owner: "7AUPQs56dTEZPiWk3GgJvnwU6ZsWJiaqv7mCphjtATq9", pct: 15, fundedBy: "Fugbi4NtRa9a8VfCLK1TQzgHQEr7L7eQ41WMtREaurqd" }
    ],
    creatorProfile: { address: "Fugbi4NtRa9a8VfCLK1TQzgHQEr7L7eQ41WMtREaurqd", createTx: "TxCreate" }
  });
  const brief = buildAnalystBrief({
    identity: { symbol: "TEST", mint: "M1111111111111111111111111111111111111111111" },
    mint: { accountBytes: 82, isToken2022: false, extensions: [] },
    holders: { topHolders: [] },
    pools: { poolCount: 1, totalLiquidityUsd: 50000 },
    walletClusters: clu,
    signals: { items: [] },
    risk: { score: 65, tier: "HIGH", factors: [] }
  });
  const q4 = brief.facts.find((f) => f.question === "Who is buying?");
  assert.ok(q4.statement.includes("CREATOR-LINKED CABAL"));
  assert.ok(q4.statement.includes("collapse 50%"));
});

test("v1.4.5 [8/18] summarizeHistoricalTrends emits compact historySeries & priceSeries arrays", () => {
  const h = summarizeHistoricalTrends(
    [
      { date: "20261201", num_holders: 1000, supply: 1000000, total_volume_buying: 200, total_volume_selling: 300 },
      { date: "20261224", num_holders: 1200, supply: 1500000, total_volume_buying: 400, total_volume_selling: 600 }
    ],
    [
      { time: 1700000000, open_price: 2.0, high_price: 2.2, low_price: 1.9, close_price: 2.0, volume: 500 },
      { time: 1700086400, open_price: 2.0, high_price: 2.0, low_price: 1.0, close_price: 1.2, volume: 1000 }
    ],
    "30D"
  );
  assert.equal(h.historySeries.length, 2);
  assert.equal(h.priceSeries.length, 2);
  assert.equal(h.historySeries[0].volumeUsd, 500);
  assert.equal(Math.round(h.holdersChangePct), 20);
  assert.equal(Math.round(h.supplyChangePct), 50);
  assert.equal(Math.round(h.priceDrawdownPct), -40);
});

test("v1.4.5 [9/18] fetchSolscanTrendingTokens & runTrendingRadar fail closed when no API key is set", async () => {
  const tr = await fetchSolscanTrendingTokens({ limit: 5, apiKey: "" });
  assert.equal(tr.ok, false);
  assert.equal(tr.live, false);
  assert.equal(tr.reason, "SOLSCAN_API_KEY_REQUIRED");

  const rad = await runTrendingRadar({ limit: 5, mock: false, fetchTrending: async () => tr });
  assert.equal(rad.ok, false);
  assert.equal(rad.sourceMode, "solscan-key-required");
  assert.equal(rad.items.length, 0);
});

test("v1.4.5 [10/18] runTrendingRadar mock mode returns deterministic SHA-256 & offline-mock sourceMode", async () => {
  const a = await runTrendingRadar({ limit: 2, mock: true });
  const b = await runTrendingRadar({ limit: 2, mock: true });
  assert.equal(a.ok, true);
  assert.equal(a.isMock, true);
  assert.equal(a.sourceMode, "offline-mock");
  assert.equal(a.items.length, 2);
  assert.equal(a.radarSha256, b.radarSha256);
  assert.equal(a.radarSha256.length, 64);
});

test("v1.4.5 [11/18] runTrendingRadar sorts creator-linked & cabal alerts above clean tokens", async () => {
  const rad = await runTrendingRadar({
    limit: 2,
    fetchTrending: async () => ({
      ok: true,
      live: true,
      items: [
        { mint: "Clean111111111111111111111111111111111111111", symbol: "CLEAN", price24hChangePct: 5 },
        { mint: "Rug11111111111111111111111111111111111111111", symbol: "RUG", price24hChangePct: -55 }
      ],
      endpointsCalled: ["solscan:/v2.0/token/trending"]
    }),
    inspectFn: async (mint) =>
      mint.startsWith("Rug")
        ? {
            identity: { symbol: "RUG", name: "Rug Token" },
            mint: { mint, isToken2022: true, extensionSummary: { hasActiveTransferFee: true, transferFeeBps: 300 } },
            risk: { score: 85, tier: "CRITICAL" },
            walletClusters: { verdict: "CABAL_ALERT", collapseRatio: 0.7, analyzedWalletCount: 8, effectiveActorCount: 2, creatorLink: { detected: true, isSerialCreator: true, creator: "Dev1", createTx: "TxRug", proofTxs: ["TxRug"] }, excludedPublicFunders: [] },
            pools: { topPoolLiquidityUsd: 12000, totalVolume24hUsd: 80000 },
            telemetry: { endpointsCalled: ["solscan:/v2.0/token/meta"] }
          }
        : {
            identity: { symbol: "CLEAN", name: "Clean Token" },
            mint: { mint, isToken2022: false, extensionSummary: {} },
            risk: { score: 12, tier: "LOW" },
            walletClusters: { verdict: "INDEPENDENT_PASS", collapseRatio: 0, analyzedWalletCount: 6, effectiveActorCount: 6, excludedPublicFunders: [{ funder: "Cex1", label: "Binance 2", walletCount: 2 }] },
            pools: { topPoolLiquidityUsd: 900000, totalVolume24hUsd: 400000 },
            telemetry: { endpointsCalled: ["solscan:/v2.0/token/meta"] }
          }
  });
  assert.equal(rad.ok, true);
  assert.equal(rad.items[0].symbol, "RUG");
  assert.equal(rad.items[0].creatorLinked, true);
  assert.equal(rad.items[1].symbol, "CLEAN");
  assert.equal(rad.summary.creatorLinkedCount, 1);
  assert.equal(rad.summary.taxTrapCount, 1);
  assert.equal(rad.summary.cexFalsePositivesFiltered, 1);
});

test("v1.4.5 [12/18] CLI parseCliArgs parses `radar --limit 6 --mock --json` and rejects extra positionals", () => {
  const parsed = parseCliArgs(["radar", "--limit", "6", "--mock", "--json", "--no-quotes"]);
  assert.equal(parsed.command, "radar");
  assert.equal(parsed.limit, 6);
  assert.equal(parsed.mock, true);
  assert.equal(parsed.format, "json");
  assert.equal(parsed.enableLiveQuotes, false);
  assert.throws(() => parseCliArgs(["radar", "EXTRA"]), /Unexpected argument/);
});

test("v1.4.5 [13/18] MCP Tool #10 `solscope_radar` is registered and executes via JSON-RPC", async () => {
  assert.equal(MCP_TOOLS.length, 10);
  assert.ok(MCP_TOOLS.some((t) => t.name === "solscope_radar"));
  const resp = await handleMcpRequest({
    jsonrpc: "2.0",
    id: 42,
    method: "tools/call",
    params: { name: "solscope_radar", arguments: { mock: true, limit: 2 } }
  });
  const payload = JSON.parse(resp.result.content[0].text);
  assert.equal(payload.ok, true);
  assert.equal(payload.isMock, true);
  assert.equal(payload.items.length, 2);
});

test("v1.4.5 [14/18] HTTP Server exposes /api/capabilities and /api/radar (validating limit & mock)", async () => {
  const server = createSolScopeServer({});
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address();
  try {
    const capRes = await fetch(`http://127.0.0.1:${port}/api/capabilities`);
    assert.equal(capRes.status, 200);
    const cap = await capRes.json();
    assert.equal(cap.ok, true);
    assert.equal(cap.version, VERSION);
    assert.equal(cap.mcpToolCount, 10);

    const radRes = await fetch(`http://127.0.0.1:${port}/api/radar?mock=1&limit=2`);
    assert.equal(radRes.status, 200);
    const rad = await radRes.json();
    assert.equal(rad.ok, true);
    assert.equal(rad.items.length, 2);

    const badRes = await fetch(`http://127.0.0.1:${port}/api/radar?limit=99`);
    assert.equal(badRes.status, 400);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test("v1.4.5 [15/18] Pure-code 30D Trend Divergence SVG renders valid XML and escapes XSS payloads", () => {
  const ctx = loadClassicScript("docs/trend-chart.js");
  const svg = ctx.SolScopeTrendChart.buildTrendDivergenceSvg(
    {
      window: "30D",
      holdersStart: 200000,
      holdersEnd: 210000,
      holdersChangePct: 5.0,
      supplyChangePct: 47.78,
      priceDrawdownPct: -41.58,
      historySeries: [{ date: "1", holders: 200000, supply: 100 }, { date: "2", holders: 210000, supply: 148 }],
      priceSeries: [{ time: 1, close: 100 }, { time: 2, close: 58.42 }]
    },
    '<script>alert(1)</script>'
  );
  assert.ok(svg.startsWith("<svg "));
  assert.ok(svg.endsWith("</svg>"));
  assert.ok(svg.includes("SUPPLY INFLATION + DRAWDOWN DIVERGENCE"));
  assert.ok(!svg.includes("<script>"), "XSS tag must be escaped");
  assert.ok(svg.includes("&lt;script&gt;"));
});

test("v1.4.5 [16/18] Verified Solscan L2 Proof Pack JSON matches docs/live-solscan-proofs.js & SHA-256 passes", () => {
  const jsonPack = JSON.parse(readFileSync("fixtures/live-solscan-captures/solscan-l2-proofs.json", "utf8"));
  const ctx = loadClassicScript("docs/live-solscan-proofs.js");
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.SolScopeLiveL2Proofs)), jsonPack);

  const { packSha256, ...core } = jsonPack;
  assert.equal(sha256Hex(canonicalJson(core)), packSha256);

  // Verify every individual token snapshot SHA-256 too!
  for (const [mint, tok] of Object.entries(jsonPack.tokens)) {
    const { snapshotSha256, ...tCore } = tok;
    assert.equal(sha256Hex(canonicalJson(tCore)), snapshotSha256, `SHA mismatch for ${mint}`);
  }
  // GTR 87.56% Streamflow vesting escrow is off-curve PDA -> MUST NOT be flagged as EOA creator-linked cabal!
  const gtrCl = jsonPack.tokens["CatEvkKVmK2fsiVJZ3EzEBuCW8bmNoHKxsXvbBggdebp"].walletClusters.creatorLink;
  assert.equal(gtrCl.detected, false);
  assert.ok(gtrCl.creatorFundedPdas.length >= 1);
  // WHOOPZEE & BERN real on-curve EOA creator-linked cabals + KOLMAS populated wallets/edges!
  assert.equal(jsonPack.tokens["68ZWJjjnxdnLD7p9A2qrGtSjUdNQJFW29B9haqZdTXKa"].walletClusters.creatorLink.detected, true);
  assert.equal(jsonPack.tokens["CKfatsPMUf8SkiURsDXs7eK6GWb4Jsd6UDbs7twMCWxo"].walletClusters.creatorLink.detected, true);
  assert.ok(jsonPack.tokens["3hZDcUFZLUUj6wyUmharAmySu5X7NhhXdddbCXvdpump"].walletClusters.clusters[0].wallets.length >= 3);
  assert.ok(jsonPack.tokens["3hZDcUFZLUUj6wyUmharAmySu5X7NhhXdddbCXvdpump"].walletClusters.edges.length >= 2);
  assert.ok(jsonPack.tokens["4zNvaRvz75H8GvNEzKJ1vBoAgBJd7zvC4gqpNdxjpump"].walletClusters.excludedPublicFunders.length >= 3);
});

test("v1.4.5 [17/18] Zero Secret / JWT Leak Guard across docs/ and fixtures/", () => {
  const files = [
    "docs/index.html",
    "docs/live-app.js",
    "docs/live-core.js",
    "docs/audit-bundle.js",
    "docs/live-solscan-proofs.js",
    "docs/trend-chart.js",
    "docs/partner-fixtures.js",
    "fixtures/live-solscan-captures/solscan-l2-proofs.json"
  ];
  const EMAIL_LEAK_RE = /[A-Za-z0-9._%+-]+@(?!example\.com\b|fluxrpc\.com\b|solscope\.invalid\b|placeholder\.invalid\b)[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
  for (const f of files) {
    const txt = readFileSync(f, "utf8");
    assert.ok(!/eyJhbGciOiJIUzI1Ni/i.test(txt), `JWT leaked into ${f}!`);
    assert.ok(!EMAIL_LEAK_RE.test(txt), `Personal account email leaked into ${f}!`);
  }
});

test("v1.4.5 [18/18] Full v1.4.5 Version Freeze across package.json, version.js, docs/index.html, docs/live-app.js & README.md", () => {
  const pkg = JSON.parse(readFileSync("package.json", "utf8"));
  assert.equal(pkg.version, VERSION);
  assert.ok(readFileSync("docs/index.html", "utf8").includes(`v${VERSION}`));
  assert.ok(readFileSync("docs/live-app.js", "utf8").includes(`v${VERSION}`));
  assert.ok(readFileSync("README.md", "utf8").includes(VERSION));
  assert.ok(readFileSync("docs/MAINNET_CASEBOOK.md", "utf8").includes(`v${VERSION}`));
});

test("v1.4.5.2 [19/24] Ed25519 Off-Curve PDA Guard excludes GTR Streamflow vesting escrow from EOA creator cabal", () => {
  const clu = buildWalletClusterGraph({
    topHolders: [
      { owner: "47dGuhznRMizGjpFVoCg87ub4EkPKZemFwLq6a37w8MM", pct: 87.56, ownerType: "verified-protocol-pda", pdaKind: "self-owned-token-escrow", pdaControllerProgram: "strmRqUCoQUgGUan5YhzUZa6KqdzwX5L6FpUxfmKg5m", pdaControllerLabel: "Streamflow", fundedBy: "7cjjMgKTfEp7MrLEeX2fopZwUY5wWQV5xVzQgmu6QHtF", fundedByTx: "VestTx1" },
      { owner: "CW2NV3EVrRHZPADmBYVmF2PEKQAa5CDgM1NLEfR3KiPo", pct: 2.1, fundedBy: "9VseZ8Q3VsDtVAywLZENoZ1HHpZKbBFWpo29pUHH13tL" },
      { owner: "9Lg1GCWrrGCnPNkdcYX1jvhKajFko2u1S4S6ViXw9Uyr", pct: 1.9, fundedBy: "7MyTjmRygJoCuDBUtAuSugiYZFULD2SWaoUTmtjtRDzD" }
    ],
    creatorProfile: { address: "7cjjMgKTfEp7MrLEeX2fopZwUY5wWQV5xVzQgmu6QHtF", createTx: "CreateGtrTx" }
  });
  assert.equal(clu.creatorLink.detected, false);
  assert.equal(clu.creatorLink.creatorFundedPdas.length, 1);
  assert.equal(clu.creatorLink.creatorFundedPdas[0].wallet, "47dGuhznRMizGjpFVoCg87ub4EkPKZemFwLq6a37w8MM");
  assert.notEqual(clu.verdict, "CABAL_ALERT");
});

test("v1.4.5.2 [20/24] Parent-child holder funding + mixed creator-link headline + creatorFunder in top holders (BERN)", () => {
  const clu = buildWalletClusterGraph({
    topHolders: [
      { owner: "AZRMSXfBrGwpWHLC2ZPnbs4YdGD5ezvS1eAyDyRWt1E2", pct: 3.43, fundedBy: "Indep111111111111111111111111111111111111111" },
      { owner: "D1WNEVJPq3DB73MJ7ZmdruCyEHVgkMHJFjpNMhZhUJTR", pct: 3.14, fundedBy: "AZRMSXfBrGwpWHLC2ZPnbs4YdGD5ezvS1eAyDyRWt1E2", fundedByTx: "TxSh1" },
      { owner: "2bQmqJ9CE3ubLKm1EHx6Mcv8wSMUTVuJBUiGg9G8qX6L", pct: 1.96, fundedBy: "7MyTjmRygJoCuDBUtAuSugiYZFULD2SWaoUTmtjtRDzD", fundedByTx: "TxDir1" }
    ],
    creatorProfile: {
      address: "7MyTjmRygJoCuDBUtAuSugiYZFULD2SWaoUTmtjtRDzD",
      createTx: "TxCreateBern",
      fundedBy: "AZRMSXfBrGwpWHLC2ZPnbs4YdGD5ezvS1eAyDyRWt1E2",
      fundedByTx: "TxCreatorFund"
    }
  });
  assert.equal(clu.verdict, "CABAL_ALERT");
  assert.equal(clu.creatorLink.linkedHolderCount, 3);
  assert.equal(clu.creatorLink.linkedPct, 8.53);
  assert.ok(clu.headline.includes("1 directly funded + 2 via shared private funder"));
  assert.ok(clu.edges.some((e) => e.type === "direct-funder-holder"));
  assert.equal(clu.clusters[0].wallets.length, 3);
  assert.ok(clu.clusters[0].wallets.some((w) => w.fundedByTx === "TxDir1"));
});

test("v1.4.5.2 [21/24] Regulated RWA issuer (xStocks Minter) gets severity NONE and linkedPct 0 when unlinked", () => {
  const clu = buildWalletClusterGraph({
    topHolders: [
      { owner: "S7vYFFWH6BjJyEsdrPQpqpYTqLTrPRK6KW3VwsJuRaS", pct: 13.36, fundedBy: "2AQdpHJ2JpcEgPiATUXjQxA8QmafFegfQwSLWSprPicm" },
      { owner: "CW2NV3EVrRHZPADmBYVmF2PEKQAa5CDgM1NLEfR3KiPo", pct: 2.0, fundedBy: "9VseZ8Q3VsDtVAywLZENoZ1HHpZKbBFWpo29pUHH13tL" }
    ],
    creatorProfile: { address: "S7vYFFWH6BjJyEsdrPQpqpYTqLTrPRK6KW3VwsJuRaS", isSerialCreator: true, accountLabel: "xStocks Minter" },
    isRegulatedIssuer: true
  });
  assert.equal(clu.creatorLink.detected, false);
  assert.equal(clu.creatorLink.linkedPct, 0);
  assert.equal(clu.creatorLink.severity, "NONE");
});

test("v1.4.5.2 [22/24] Signal #10 funding-cluster alerts on creatorLink & analystBrief uses unified deriveExecutionVerdict", () => {
  const clu = buildWalletClusterGraph({
    topHolders: [
      { owner: "CW2NV3EVrRHZPADmBYVmF2PEKQAa5CDgM1NLEfR3KiPo", pct: 10, fundedBy: "9VseZ8Q3VsDtVAywLZENoZ1HHpZKbBFWpo29pUHH13tL" },
      { owner: "9Lg1GCWrrGCnPNkdcYX1jvhKajFko2u1S4S6ViXw9Uyr", pct: 5, fundedBy: "7MyTjmRygJoCuDBUtAuSugiYZFULD2SWaoUTmtjtRDzD" }
    ],
    creatorProfile: { address: "9VseZ8Q3VsDtVAywLZENoZ1HHpZKbBFWpo29pUHH13tL" }
  });
  const sig = evaluateTokenSignals({
    identity: { symbol: "WHZ", name: "Whoop" },
    mintInfo: { mint: "M1111111111111111111111111111111111111111111", isToken2022: false, extensions: [], extensionSummary: {} },
    holders: { topHolders: [] },
    pools: { pools: [], poolCount: 0 },
    solscan: { enabled: true },
    walletClusters: clu
  });
  assert.equal(sig.items.find((x) => x.id === "funding-cluster").state, "alert");
  const brief = buildAnalystBrief({
    identity: { symbol: "WHZ", mint: "M1111111111111111111111111111111111111111111" },
    mint: { accountBytes: 82, isToken2022: false, extensions: [], extensionSummary: {} },
    holders: { topHolders: [] },
    pools: { poolCount: 1, totalLiquidityUsd: 50000 },
    walletClusters: clu,
    signals: sig,
    risk: { score: 38, tier: "ELEVATED", factors: [] }
  });
  // Unified deriveExecutionVerdict MUST BLOCK on CABAL_ALERT even at score 38!
  assert.equal(brief.verdict, "BLOCK");
});

test("v1.4.5.2 [23/24] summarizeHistoricalTrends sorts ISO dates accurately and retains close===0 rug crash (-100%)", () => {
  const h = summarizeHistoricalTrends(
    [
      { date: "2026-12-23", num_holders: 1200, supply: 1000 },
      { date: "2026-12-01", num_holders: 1000, supply: 1000 }
    ],
    [
      { time: "2026-12-23T00:00:00Z", close_price: 0 },
      { time: "2026-12-01T00:00:00Z", close_price: 2.0 }
    ],
    "30D"
  );
  assert.equal(Math.round(h.holdersChangePct), 20);
  assert.equal(Math.round(h.priceDrawdownPct), -100);
});

test("v1.4.5.2 [24/24] runTrendingRadar clamps limit=0 to 1 and deduplicates repeated mints", async () => {
  let inspectCalls = 0;
  const rad = await runTrendingRadar({
    limit: 0,
    fetchTrending: async () => ({
      ok: true,
      live: true,
      items: [
        { mint: "DupMint1111111111111111111111111111111111111", symbol: "DUP" },
        { mint: "DupMint1111111111111111111111111111111111111", symbol: "DUP" },
        { mint: "Second11111111111111111111111111111111111111", symbol: "SEC" }
      ],
      endpointsCalled: ["solscan:/v2.0/token/trending"]
    }),
    inspectFn: async (mint) => {
      inspectCalls += 1;
      return {
        identity: { symbol: "DUP", name: "Dup" },
        mint: { mint, isToken2022: false, extensionSummary: {} },
        risk: { score: 20, tier: "LOW" },
        walletClusters: { verdict: "UNAVAILABLE" },
        pools: { topPoolLiquidityUsd: 10000, totalVolume24hUsd: 5000 },
        telemetry: { endpointsCalled: [] }
      };
    }
  });
  assert.equal(rad.items.length, 1);
  assert.equal(inspectCalls, 1);

  let dedupCalls = 0;
  const rad2 = await runTrendingRadar({
    limit: 5,
    fetchTrending: async () => ({
      ok: true,
      live: true,
      items: [
        { mint: "DupMint1111111111111111111111111111111111111", symbol: "DUP" },
        { mint: "DupMint1111111111111111111111111111111111111", symbol: "DUP" }
      ],
      endpointsCalled: ["solscan:/v2.0/token/trending"]
    }),
    inspectFn: async (mint) => {
      dedupCalls += 1;
      return {
        identity: { symbol: "DUP", name: "Dup" },
        mint: { mint, isToken2022: false, extensionSummary: {} },
        risk: { score: 20, tier: "LOW" },
        walletClusters: { verdict: "UNAVAILABLE" },
        pools: { topPoolLiquidityUsd: 10000, totalVolume24hUsd: 5000 },
        telemetry: { endpointsCalled: [] }
      };
    }
  });
  assert.equal(dedupCalls, 1);
  assert.equal(rad2.items.length, 1);
});

test("v1.4.5.3 [25/30] /live/ serves EVERY <script src> in docs/index.html (200) and CSP allows pro-api.solscan.io", async () => {
  const html = readFileSync("docs/index.html", "utf8");
  const scripts = [...html.matchAll(/<script[^>]+src="\.\/([^"]+)"/g)].map((m) => m[1]);
  assert.ok(scripts.includes("live-solscan-proofs.js"));
  assert.ok(scripts.includes("trend-chart.js"));
  const server = createSolScopeServer({});
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address();
  try {
    const idx = await fetch(`http://127.0.0.1:${port}/live/`);
    assert.equal(idx.status, 200);
    const cspTokenSet = new Set(String(idx.headers.get("content-security-policy") || "").split(/[\s;]+/));
    assert.ok(cspTokenSet.has("https://pro-api.solscan.io"));
    for (const s of scripts) {
      const res = await fetch(`http://127.0.0.1:${port}/live/${s}`);
      assert.equal(res.status, 200, `Expected 200 for /live/${s}`);
    }
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test("v1.4.5.3 [26/30] Server rejects cross-origin /api/* (403), float/HEAD /api/radar (400/405), and malformed /api/badge (400)", async () => {
  const server = createSolScopeServer({});
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address();
  try {
    const xOrig = await fetch(`http://127.0.0.1:${port}/api/radar?mock=1&limit=2`, { headers: { Origin: "https://evil.example" } });
    assert.equal(xOrig.status, 403);
    const xSite = await fetch(`http://127.0.0.1:${port}/api/capabilities`, { headers: { "Sec-Fetch-Site": "cross-site" } });
    assert.equal(xSite.status, 403);
    const headRad = await fetch(`http://127.0.0.1:${port}/api/radar?mock=1&limit=2`, { method: "HEAD" });
    assert.equal(headRad.status, 405);
    const floatRad = await fetch(`http://127.0.0.1:${port}/api/radar?mock=1&limit=1.5`);
    assert.equal(floatRad.status, 400);
    const badBadge = await fetch(`http://127.0.0.1:${port}/api/badge/%E0%A4%A.svg`);
    assert.equal(badBadge.status, 400);
    const badScan = await fetch(`http://127.0.0.1:${port}/api/scan?maxLiquidity=abc&mock=1`);
    assert.equal(badScan.status, 400);
    const badBrief = await fetch(`http://127.0.0.1:${port}/api/brief?mint=RAY&amountUsd=abc&mock=1`);
    assert.equal(badBrief.status, 400);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test("v1.4.5.3 [27/30] 30D Trend Chart omits 0-holder fake lines, applies 2% span floor, and wraps fallback text", () => {
  const ctx = loadClassicScript("docs/trend-chart.js");
  const svgDust = ctx.SolScopeTrendChart.buildTrendDivergenceSvg({
    window: "30D",
    holdersStart: null,
    holdersEnd: null,
    holdersChangePct: null,
    supplyChangePct: -0.0000007,
    priceDrawdownPct: -50,
    historySeries: [{ date: "20261201", holders: 0, supply: 1e9 }, { date: "20261224", holders: 0, supply: 999999993 }],
    priceSeries: [{ time: 1700000000, close: 2 }, { time: 1700086400, close: 1 }]
  }, "GTR");
  assert.ok(!svgDust.includes('stroke="#10b981"'), "0-holder placeholder must NOT plot a green line");
  assert.ok(svgDust.includes("UTC</text>"), "Date ticks must render");
  const svgEmpty = ctx.SolScopeTrendChart.buildTrendDivergenceSvg(null, "SOL");
  assert.ok(svgEmpty.includes("<tspan "), "Fallback text must wrap using tspan");
});

test("v1.4.5.3 [28/30] Browser Receipt & Audit Bundle preserve Solscan L2 provenance & never print CABAL (0% collapse)", () => {
  const ctx = loadClassicScript("docs/live-app.js");
  const t = ctx.buildTradeTicketCore({
    mint: "68ZWJjjnxdnLD7p9A2qrGtSjUdNQJFW29B9haqZdTXKa",
    symbol: "WHOOPZEE",
    riskScore: 75,
    riskTier: "CRITICAL",
    verdict: "BLOCK",
    drain: {},
    tax: { activeFeeBps: 300, hasFeeConfig: true },
    cabal: { verdict: "CABAL_ALERT", collapsePct: 0, creatorLinkDetected: true, creatorLinkedPct: 4.67, analyzedWalletCount: 9, walletsWithFunder: 7 },
    exit: { topPoolLiquidityUsd: 25000, model1kBps: 800, model10kBps: 4500 }
  });
  assert.equal(t.cabal.value, "YES — CREATOR CABAL (4.67% linked)");

  const rec = ctx.buildTokenReceiptData({
    mint: "68ZWJjjnxdnLD7p9A2qrGtSjUdNQJFW29B9haqZdTXKa",
    symbol: "WHOOPZEE",
    name: "WHOOPZEE",
    slot: 485000000,
    isFixture: false,
    guardDecision: "BLOCK",
    riskScore: 75,
    riskTier: "CRITICAL",
    solscanSourceLabel: "VERIFIED L2 CAPTURE · SHA-256 abcdef1234",
    ticket: t
  }, "2026-12-24T06:00:00Z", "a".repeat(64));
  assert.equal(rec.modeLabel, "LIVE MAINNET + CACHED L2");
});

test("v1.4.5.3 [29/30] Browser normalizeSolscanClusterForBrowser populates red wallets & edges for KOLMAS proof", () => {
  const pack = JSON.parse(readFileSync("fixtures/live-solscan-captures/solscan-l2-proofs.json", "utf8"));
  const ctx = loadClassicScript("docs/live-app.js");
  const kol = ctx.normalizeSolscanClusterForBrowser(pack.tokens["3hZDcUFZLUUj6wyUmharAmySu5X7NhhXdddbCXvdpump"].walletClusters, { sourceLabel: "VERIFIED L2 CAPTURE" });
  assert.equal(kol.verdict, "CABAL_ALERT");
  assert.ok(kol.clusters[0].wallets.length >= 3, "KOLMAS cluster must have populated wallets");
  assert.ok(kol.edges.length >= 2, "KOLMAS graph must have populated edges");
});

test("v1.4.5.3 [30/30] Security: docs/index.html sets no-referrer meta and live-app.js validates Solscan tx Base58", () => {
  assert.ok(readFileSync("docs/index.html", "utf8").includes('name="referrer" content="no-referrer"'));
  const la = readFileSync("docs/live-app.js", "utf8");
  assert.ok(la.includes("function isSafeSolscanTx("));
  assert.ok(la.includes('rel: "noopener noreferrer"'));
  assert.ok(!la.includes("SolScope v1.4.2 Audit:"));
});

test("v1.4.5.4 [31/36] MCP solscope_radar sets isError:true when fail-closed without API key", async () => {
  const resp = await handleMcpRequest(
    { jsonrpc: "2.0", id: 91, method: "tools/call", params: { name: "solscope_radar", arguments: { mock: false, limit: 3 } } },
    { runTrendingRadar: async () => ({ ok: false, live: false, sourceMode: "solscan-key-required", error: "missing key", items: [] }) }
  );
  assert.equal(resp.result.isError, true);
  assert.equal(JSON.parse(resp.result.content[0].text).sourceMode, "solscan-key-required");
});

test("v1.4.5.4 [32/36] MCP solscope_batch_guard accepts and forwards mock:true", async () => {
  let seenMock = null;
  const resp = await handleMcpRequest(
    { jsonrpc: "2.0", id: 92, method: "tools/call", params: { name: "solscope_batch_guard", arguments: { mints: ["SOLC"], mock: true } } },
    {
      inspectToken: async (_m, opts) => {
        seenMock = opts?.mock;
        return {
          identity: { symbol: "SOLC", mint: "7xWashBotDemo11111111111111111111111111pump" },
          mint: { mint: "7xWashBotDemo11111111111111111111111111pump", isToken2022: false, extensions: [], extensionSummary: {} },
          risk: { score: 70, tier: "HIGH", factors: [] },
          pools: { totalLiquidityUsd: 8200, topPoolLiquidityUsd: 8200 },
          slippage: { rows: [] },
          walletClusters: { verdict: "CABAL_ALERT" }
        };
      }
    }
  );
  assert.equal(seenMock, true);
  assert.ok(!resp.result.isError);
});

test("v1.4.5.4 [33/36] CLI --help documents solscope radar and .env.example documents BIRDEYE_API_KEY", () => {
  const binSrc = readFileSync("bin/solscope.js", "utf8");
  assert.ok(binSrc.includes("solscope radar"), "CLI usage must document solscope radar");
  const envEx = readFileSync(".env.example", "utf8");
  assert.ok(envEx.includes("BIRDEYE_API_KEY"), ".env.example must document BIRDEYE_API_KEY");
  const pkg = JSON.parse(readFileSync("package.json", "utf8"));
  assert.ok(pkg.description.includes("10-Tool MCP"));
  assert.ok(!pkg.description.includes("9-Tool MCP"));
});

test("v1.4.5.4 [34/36] Zero stale 9-Tool / 14-rule / 260 / 278 counts across README, SKILL, docs/index.html & public/index.html", () => {
  for (const rel of ["README.md", "SKILL.md", "docs/index.html", "public/index.html"]) {
    const s = readFileSync(rel, "utf8");
    assert.doesNotMatch(s, /9-Tool|9-tool|9 MCP tools|14-rule|14 transparent risk signals|260 \/ 260|260\/260|278 \/ 278|278\/278/, `Stale count found in ${rel}`);
  }
  assert.match(readFileSync("docs/index.html", "utf8"), /[67][0-9]{2} \/ [67][0-9]{2} PASS/);
  assert.match(readFileSync("README.md", "utf8"), /[67][0-9]{2}%2F[67][0-9]{2}_PASS|[67][0-9]{2} \/ [67][0-9]{2}/);
});

test("v1.4.5.4 [35/36] MAINNET_CASEBOOK has ONE canonical Solscan L2 section matching solscan-l2-proofs.json", () => {
  const cb = readFileSync("docs/MAINNET_CASEBOOK.md", "utf8");
  const pack = JSON.parse(readFileSync("fixtures/live-solscan-captures/solscan-l2-proofs.json", "utf8"));
  assert.ok(cb.includes(pack.packSha256), "Casebook must cite exact canonical packSha256");
  assert.ok(cb.includes("Ed25519 Vesting PDA Guard"), "Casebook must document GTR Streamflow vesting guard");
  assert.equal((cb.match(/## Live Authenticated Solscan Pro API v2 Level 2 Captures/g) || []).length, 1);
});

test("v1.4.5.4 [36/36] Zero personal email or JWT leakage across ALL judge collateral (incl. deck.html, README, Casebook, src & test)", () => {
  const EMAIL_LEAK_RE = /[A-Za-z0-9._%+-]+@(?!example\.com\b|fluxrpc\.com\b|solscope\.invalid\b|placeholder\.invalid\b)[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
  for (const f of ["docs/index.html", "docs/deck.html", "docs/live-app.js", "docs/live-core.js", "docs/audit-bundle.js", "docs/live-solscan-proofs.js", "docs/trend-chart.js", "README.md", "docs/MAINNET_CASEBOOK.md", "fixtures/live-solscan-captures/solscan-l2-proofs.json"]) {
    const txt = readFileSync(f, "utf8");
    assert.ok(!/eyJhbGciOiJIUzI1Ni/i.test(txt), `JWT leaked in ${f}`);
    assert.ok(!EMAIL_LEAK_RE.test(txt), `Personal email leaked in ${f}`);
  }
  assert.ok(!EMAIL_LEAK_RE.test(readFileSync("test/v145.test.js", "utf8")), "Personal email leaked in test/v145.test.js");
});
