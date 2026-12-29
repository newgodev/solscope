// Live Solana Mainnet Smoke Tests + Ephemeral Local HTTP Server Verification
// Zero API keys required. Tests real SPL Token, Token-2022, WSOL, DEX pools, and Jupiter live quotes.

import assert from "node:assert/strict";
import { inspectToken } from "../src/inspector.js";
import { createSolScopeServer } from "../src/server.js";

const TARGETS = [
  {
    name: "USDC (SPL Stablecoin)",
    mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    expectStandard: "SPL Token",
    expectDecimals: 6,
    expectMintAuth: true
  },
  {
    name: "RAY (SPL DeFi)",
    mint: "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R",
    expectStandard: "SPL Token",
    expectDecimals: 6,
    expectMintAuth: false
  },
  {
    name: "JUP (SPL Aggregator)",
    mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
    expectStandard: "SPL Token",
    expectDecimals: 6,
    expectMintAuth: false
  },
  {
    name: "PYUSD (Token-2022 w/ 8 TLV Extensions)",
    mint: "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo",
    expectStandard: "Token-2022",
    expectDecimals: 6,
    expectMintAuth: true,
    expectExtensionsMin: 5
  },
  {
    name: "BERN (Token-2022 w/ Live TransferFeeConfig)",
    mint: "CKfatsPMUf8SkiURsDXs7eK6GWb4Jsd6UDbs7twMCWxo",
    expectStandard: "Token-2022",
    expectDecimals: 5,
    expectMintAuth: false,
    expectTransferFeeGtZero: true
  },
  {
    name: "WSOL (Native Wrapped SOL edge case)",
    mint: "So11111111111111111111111111111111111111112",
    expectStandard: "SPL Token",
    expectDecimals: 9,
    expectMintAuth: false,
    expectNativeWsol: true
  }
];

async function runLiveSmoke() {
  console.log("=== SolScope Live Solana Mainnet Smoke Suite ===\n");
  const summaryRows = [];

  for (const t of TARGETS) {
    const r = await inspectToken(t.mint, { fresh: true, enableLiveQuotes: true });

    // Basic invariants
    assert.equal(r.mint.mint, t.mint, `${t.name}: mint mismatch`);
    assert.equal(r.mint.tokenStandard, t.expectStandard, `${t.name}: tokenStandard mismatch`);
    assert.equal(r.mint.decimals, t.expectDecimals, `${t.name}: decimals mismatch`);
    assert.equal(Boolean(r.mint.mintAuthority), t.expectMintAuth, `${t.name}: mintAuthority mismatch`);
    assert.ok(r.risk.score >= 0 && r.risk.score <= 100, `${t.name}: risk score out of range`);
    assert.equal(r.slippage.rows.length, 3, `${t.name}: expected 3 trade sizes`);

    if (!t.expectNativeWsol) {
      assert.ok(BigInt(r.mint.supplyRaw) > 0n, `${t.name}: expected non-zero BigInt supply`);
    } else {
      assert.equal(r.mint.isNativeWrappedSol, true);
      assert.equal(r.holders.source, "native-sol");
    }

    if (t.expectExtensionsMin) {
      assert.ok(
        r.mint.extensions.length >= t.expectExtensionsMin,
        `${t.name}: expected >= ${t.expectExtensionsMin} Token-2022 extensions, got ${r.mint.extensions.length}`
      );
    }

    if (t.expectTransferFeeGtZero) {
      assert.ok(
        r.mint.extensionSummary.transferFeeBps > 0,
        `${t.name}: expected transferFeeBps > 0, got ${r.mint.extensionSummary.transferFeeBps}`
      );
    }

    const row1k = r.slippage.rows.find((x) => x.tradeUsd === 1000);
    const row10k = r.slippage.rows.find((x) => x.tradeUsd === 10000);

    const summary = {
      symbol: r.identity.symbol,
      std: r.mint.tokenStandard,
      bytes: r.mint.accountBytes,
      t22Ext: r.mint.extensions.length,
      t22FeeBps: r.mint.extensionSummary.transferFeeBps,
      supply: r.mint.isNativeWrappedSol ? "WSOL(0)" : r.mint.supplyDisplay,
      top10Pct: typeof r.holders.top10Pct === "number" ? `${r.holders.top10Pct.toFixed(2)}%` : "N/A",
      holderSrc: r.holders.source,
      liqUsd: `$${r.pools.totalLiquidityUsd.toLocaleString()}`,
      jup1kBps: row1k?.jupiterLive?.available ? `${row1k.jupiterLive.roundTripBps}bps` : "N/A",
      jup10kBps: row10k?.jupiterLive?.available ? `${row10k.jupiterLive.roundTripBps}bps` : "N/A",
      cp10kBps: row10k?.constantProduct?.available ? `${row10k.constantProduct.roundTripModelBps}bps` : "N/A",
      risk: `${r.risk.score}/${r.risk.tier}`,
      ms: r.elapsedMs
    };
    summaryRows.push(summary);
    console.log(
      `PASS  ${t.name.padEnd(44)} | std=${summary.std.padEnd(10)} | ext=${summary.t22Ext} (fee=${summary.t22FeeBps}bps) | ` +
        `top10=${summary.top10Pct.padEnd(7)} (${summary.holderSrc}) | liq=${summary.liqUsd.padEnd(13)} | ` +
        `10K Jup=${summary.jup10kBps.padEnd(9)} vs CP=${summary.cp10kBps.padEnd(9)} | risk=${summary.risk.padEnd(11)} | ${summary.ms}ms`
    );
  }

  // Test Local HTTP Server end-to-end on ephemeral port and shut down cleanly
  console.log("\n=== Local HTTP Server API & Static Asset Smoke ===");
  const server = createSolScopeServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const hRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(hRes.status, 200);
    const health = await hRes.json();
    assert.equal(health.ok, true);
    assert.equal(health.zeroApiKey, true);
    console.log("PASS  GET /api/health -> 200 (keyless mode verified)");

    const pRes = await fetch(`${baseUrl}/api/presets`);
    assert.equal(pRes.status, 200);
    const presets = await pRes.json();
    assert.ok(presets.presets.length >= 6);
    console.log(`PASS  GET /api/presets -> 200 (${presets.presets.length} presets)`);

    const htmlRes = await fetch(`${baseUrl}/`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.ok(html.includes("SolScope"));
    console.log(`PASS  GET / -> 200 (${html.length} bytes HTML)`);

    const apiRes = await fetch(`${baseUrl}/api/inspect?mint=RAY`);
    assert.equal(apiRes.status, 200);
    const rayReport = await apiRes.json();
    assert.equal(rayReport.identity.symbol, "RAY");
    assert.equal(rayReport.mint.mint, "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R");
    console.log(`PASS  GET /api/inspect?mint=RAY -> 200 (risk=${rayReport.risk.score}/${rayReport.risk.tier}, cached=${rayReport.fromCache})`);

    const badRes = await fetch(`${baseUrl}/api/inspect?mint=not-a-valid-mint`);
    assert.equal(badRes.status, 400);
    console.log(`PASS  GET /api/inspect?mint=not-a-valid-mint -> 400 (clean validation)`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    console.log("CLEAN Test server shut down.");
  }

  console.log("\nALL LIVE MAINNET & HTTP SERVER SMOKE TESTS PASSED!");
}

runLiveSmoke().catch((err) => {
  console.error("SMOKE TEST FAILED:", err);
  process.exit(1);
});
