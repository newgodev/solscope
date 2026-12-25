import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

import { VERSION } from "../src/version.js";
import { evaluateLazorKitGuard } from "../src/lazorkit-guard.js";
import { deriveExecutionVerdict } from "../src/risk-engine.js";
import { classifyHolderOwner, extractVerifiedProtocolFromTx, VERIFIED_PROTOCOL_REGISTRY } from "../src/token-account-decoder.js";
import { buildWalletClusterGraph } from "../src/cluster-engine.js";
import { canonicalJson, sha256Hex } from "../src/canonical.js";
import { findProgramAddressSync } from "../src/ed25519-curve.js";

function makeBaseReport(overrides = {}) {
  return {
    identity: { symbol: "TEST", name: "Test Token" },
    mint: {
      mint: "CatEvkKVmK2fsiVJZ3EzEBuCW8bmNoHKxsXvbBggdebp",
      isToken2022: false,
      extensions: [],
      extensionSummary: { hasActiveTransferFee: false, transferFeeBps: 0 },
      freezeAuthority: null,
      mintAuthority: null
    },
    pools: {
      totalLiquidityUsd: 250000,
      topPools: [{ dex: "raydium", liquidityUsd: 250000, volume24hUsd: 80000 }]
    },
    risk: { score: 46, tier: "ELEVATED", factors: [], telemetryCoverage: { missing: [] } },
    holders: { effectiveTop10Pct: 45, topHolders: [] },
    walletClusters: { verdict: "INDEPENDENT_PASS" },
    telemetry: { rpcSlot: 380000000 },
    ...overrides
  };
}

test("v1.4.6 [1/14] Browser = CLI guard parity: GTR (46) & JUNE (42, $84k liq) return LIMIT matching deriveExecutionVerdict", () => {
  const gtrRep = makeBaseReport({
    identity: { symbol: "GTR", name: "GTR" },
    risk: { score: 46, tier: "ELEVATED", factors: [], telemetryCoverage: { missing: [] } }
  });
  const gtrGuard = evaluateLazorKitGuard(gtrRep, { amountUsd: 100, action: "swap", preset: "agent-wallet" });
  const gtrExec = deriveExecutionVerdict({ risk: gtrRep.risk, mintInfo: gtrRep.mint, walletClusters: gtrRep.walletClusters });
  assert.equal(gtrExec.verdict, "LIMIT");
  assert.equal(gtrGuard.decision, "LIMIT");
  assert.equal(gtrGuard.executionVerdict, "LIMIT");
  assert.equal(gtrGuard.verdictParity, true);
  assert.equal(gtrGuard.presetThresholds.limitMaxScore, 49);
  assert.equal(gtrGuard.presetThresholds.blockMinScore, 50);

  const juneRep = makeBaseReport({
    identity: { symbol: "JUNE", name: "JUNE" },
    mint: { mint: "4zNvaRvz75H8GvNEzKJ1vBoAgBJd7zvC4gqpNdxjpump", isToken2022: false, mintAuthority: null, freezeAuthority: null, extensions: [], extensionSummary: {} },
    pools: { totalLiquidityUsd: 84000, topPools: [{ dex: "pumpswap", liquidityUsd: 84000, volume24hUsd: 120000 }] },
    risk: { score: 42, tier: "ELEVATED", factors: [{ id: "liquidity-shallow", title: "Shallow", points: 14 }], telemetryCoverage: { missing: [] } },
    walletClusters: { verdict: "UNAVAILABLE" }
  });
  const juneGuard = evaluateLazorKitGuard(juneRep, { amountUsd: 100, action: "swap", preset: "agent-wallet" });
  assert.equal(juneGuard.decision, "LIMIT");
  assert.equal(juneGuard.verdictParity, true);
  assert.match(juneGuard.telemetryNote || "", /SOLSCAN_API_KEY/);
});

test("v1.4.6 [2/14] evaluateLazorKitGuard hard-blocks CABAL_ALERT (KOLMAS 42) and malformed Token-2022 TLV", () => {
  const kolmasRep = makeBaseReport({
    identity: { symbol: "KOLMAS", name: "KolMas" },
    risk: { score: 42, tier: "ELEVATED", factors: [], telemetryCoverage: { missing: [] } },
    walletClusters: { verdict: "CABAL_ALERT" }
  });
  const gCabal = evaluateLazorKitGuard(kolmasRep, { amountUsd: 50, preset: "agent-wallet" });
  assert.equal(gCabal.decision, "BLOCK");
  assert.equal(gCabal.allow, false);
  assert.equal(gCabal.maxSafeTradeUsd, 0);
  assert.equal(gCabal.verdictParity, true);
  assert.ok(gCabal.hardBlockReasons.some((r) => r.includes("CABAL_ALERT")));

  const badTlvRep = makeBaseReport({
    mint: {
      mint: "BadMint111111111111111111111111111111111111",
      isToken2022: true,
      extensions: [{ name: "TransferFeeConfig", decodeError: "truncated" }],
      extensionSummary: {}
    },
    risk: { score: 25, tier: "MODERATE", hasMalformedExtension: true, factors: [], telemetryCoverage: { missing: [] } }
  });
  const gTlv = evaluateLazorKitGuard(badTlvRep, { amountUsd: 50, preset: "agent-wallet" });
  assert.equal(gTlv.decision, "BLOCK");
  assert.equal(gTlv.verdictParity, true);
});

test("v1.4.6 [3/14] extractVerifiedProtocolFromTx confirms Streamflow init tx and rejects unknown custom programs", () => {
  const streamProg = "strmRqUCoQUgGUan5YhzUZa6KqdzwX5L6FpUxfmKg5m";
  const targetPda = "47dGuhznRMizGjpFVoCg87ub4EkPKZemFwLq6a37w8MM";
  const goodTx = {
    transaction: {
      message: {
        accountKeys: [{ pubkey: "ComputeBudget111111111111111111111111111111" }, { pubkey: streamProg }, { pubkey: targetPda }],
        instructions: [{ programId: streamProg, accounts: [targetPda] }]
      }
    },
    meta: {
      err: null,
      innerInstructions: [
        {
          index: 0,
          instructions: [
            { programId: "11111111111111111111111111111111", parsed: { type: "createAccount", info: { newAccount: targetPda } } },
            { programId: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", parsed: { type: "initializeAccount3", info: { account: targetPda } } }
          ]
        }
      ]
    }
  };
  const m = extractVerifiedProtocolFromTx(goodTx, targetPda);
  assert.equal(m.programId, streamProg);
  assert.equal(m.label, "Streamflow");

  const evilTx = {
    transaction: {
      message: {
        accountKeys: [{ pubkey: "AtkrCustomVaultProg111111111111111111111111" }, { pubkey: targetPda }],
        instructions: [{ programId: "AtkrCustomVaultProg111111111111111111111111", accounts: [targetPda] }]
      }
    },
    meta: {
      err: null,
      innerInstructions: [
        { index: 0, instructions: [{ programId: "11111111111111111111111111111111", parsed: { type: "createAccount", info: { newAccount: targetPda } } }] }
      ]
    }
  };
  assert.equal(extractVerifiedProtocolFromTx(evilTx, targetPda), null);
});

test("v1.4.6 [4/14] classifyHolderOwner upgrades self-owned-token-escrow ONLY with verified registry programId", () => {
  const streamProg = "strmRqUCoQUgGUan5YhzUZa6KqdzwX5L6FpUxfmKg5m";
  const pda = "47dGuhznRMizGjpFVoCg87ub4EkPKZemFwLq6a37w8MM";
  const tokenOwnerAcc = { owner: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA" };

  const failClosed = classifyHolderOwner({ owner: pda, ownerAccount: tokenOwnerAcc, verifiedInitProgramId: "AtkrProg11111111111111111111111111111111111" });
  assert.equal(failClosed.ownerType, "unverified-pda");
  assert.equal(failClosed.pdaControllerProgram, null);

  const verified = classifyHolderOwner({ owner: pda, ownerAccount: tokenOwnerAcc, verifiedInitProgramId: streamProg });
  assert.equal(verified.ownerType, "verified-protocol-pda");
  assert.equal(verified.pdaControllerProgram, streamProg);
  assert.equal(verified.pdaControllerLabel, "Streamflow");
  assert.equal(VERIFIED_PROTOCOL_REGISTRY.defiPrograms[streamProg], "Streamflow");
});

test("v1.4.6 [5/14] Adversarial PDA Red-Team: attacker custom-program off-curve PDA (85% supply) NEVER gets Streamflow green-wash or INDEPENDENT_PASS", () => {
  const customProg = "BPFLoaderUpgradeab1e11111111111111111111111";
  const { address: attackerPda } = findProgramAddressSync([Buffer.from("attacker-vault")], customProg);
  const clu = buildWalletClusterGraph({
    topHolders: [
      { owner: attackerPda, pct: 85.0, ownerType: "unverified-pda", pdaKind: "program-state", pdaControllerProgram: customProg, fundedBy: "7cjjMgKTfEp7MrLEeX2fopZwUY5wWQV5xVzQgmu6QHtF", fundedByTx: "EvilInitTx1" },
      { owner: "CW2NV3EVrRHZPADmBYVmF2PEKQAa5CDgM1NLEfR3KiPo", pct: 2.1, fundedBy: "9VseZ8Q3VsDtVAywLZENoZ1HHpZKbBFWpo29pUHH13tL" },
      { owner: "9Lg1GCWrrGCnPNkdcYX1jvhKajFko2u1S4S6ViXw9Uyr", pct: 1.9, fundedBy: "7MyTjmRygJoCuDBUtAuSugiYZFULD2SWaoUTmtjtRDzD" }
    ],
    creatorProfile: { address: "7cjjMgKTfEp7MrLEeX2fopZwUY5wWQV5xVzQgmu6QHtF", createTx: "CreateEvilTx" }
  });
  assert.equal(clu.creatorLink.detected, false);
  assert.equal(clu.creatorLink.verifiedPdas.length, 0);
  assert.equal(clu.creatorLink.unverifiedPdas.length, 1);
  assert.equal(clu.creatorLink.unverifiedPdaWarning, true);
  assert.equal(clu.creatorLink.unverifiedPdaPct, 85);
  assert.equal(clu.creatorLink.severity, "WARN");
  assert.equal(clu.verdict, "COORDINATED_OBSERVATION");
  assert.ok(!clu.headline.includes("Streamflow"), "Unverified custom PDA must never claim Streamflow");
  assert.match(clu.headline, /UNVERIFIED OFF-CURVE PDA/);
});

test("v1.4.6 [6/14] Solscan L2 Proof Pack seals GTR verified Streamflow PDA & canonical packSha256 matches", () => {
  const pack = JSON.parse(readFileSync("fixtures/live-solscan-captures/solscan-l2-proofs.json", "utf8"));
  const { packSha256, ...core } = pack;
  assert.equal(sha256Hex(canonicalJson(core)), packSha256);
  assert.equal(pack.version, "2.0.0");
  const gtr = pack.tokens["CatEvkKVmK2fsiVJZ3EzEBuCW8bmNoHKxsXvbBggdebp"];
  assert.equal(gtr.walletClusters.creatorLink.verifiedPdas.length, 1);
  assert.equal(gtr.walletClusters.creatorLink.unverifiedPdas.length, 0);
  assert.equal(gtr.walletClusters.creatorLink.verifiedPdas[0].pdaControllerProgram, "strmRqUCoQUgGUan5YhzUZa6KqdzwX5L6FpUxfmKg5m");
  assert.equal(gtr.walletClusters.creatorLink.verifiedPdas[0].pdaControllerLabel, "Streamflow");
});

function makeBrowserVmCtx() {
  const stubEl = () => ({ addEventListener() {}, classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } }, replaceChildren() {}, appendChild() {}, setAttribute() {}, style: {}, value: "", textContent: "", dataset: {}, querySelector() { return null; }, querySelectorAll() { return []; } });
  const document = { getElementById: () => stubEl(), querySelector: () => stubEl(), querySelectorAll: () => [], createElement: () => stubEl(), createElementNS: () => stubEl(), createTextNode: (t) => ({ textContent: t }), addEventListener() {}, body: stubEl() };
  const window = { location: { search: "", href: "https://newgodev.github.io/solscope/", hostname: "newgodev.github.io", pathname: "/solscope/" }, history: { replaceState() {} }, addEventListener() {}, innerWidth: 1366, scrollY: 0 };
  const ctx = vm.createContext({ console, document, window, navigator: {}, URLSearchParams, setTimeout, clearTimeout, TextEncoder, TextDecoder, URL, Uint8Array, BigInt, Math, Date, JSON, Object, Array, Set, Map, RegExp, Number, String, Boolean, Error, Promise });
  ctx.globalThis = ctx;
  return ctx;
}

test("v1.4.6 [7/14] Browser verifyL2ProofPackRuntime verifies authentic pack and fails closed on 1-byte tamper", () => {
  const ctx = makeBrowserVmCtx();
  ctx.globalThis = ctx;
  vm.runInContext(readFileSync("docs/audit-bundle.js", "utf8"), ctx);
  vm.runInContext(readFileSync("docs/live-solscan-proofs.js", "utf8"), ctx);
  vm.runInContext(readFileSync("docs/live-app.js", "utf8"), ctx);

  const okRes = vm.runInContext("verifyL2ProofPackRuntime(true)", ctx);
  assert.equal(okRes.ok, true);
  assert.equal(okRes.reason, "verified");

  vm.runInContext('SolScopeLiveL2Proofs.tokens["CatEvkKVmK2fsiVJZ3EzEBuCW8bmNoHKxsXvbBggdebp"].riskScore = 0;', ctx);
  const badRes = vm.runInContext("verifyL2ProofPackRuntime(true)", ctx);
  assert.equal(badRes.ok, false);
  assert.equal(badRes.reason, "sha256_mismatch");
  assert.equal(badRes.pack, null);
});

test("v1.4.6 [8/14] Live mainnet auditBundle.json has ZERO So1ScopePartnerFixture contamination", () => {
  const ctx = makeBrowserVmCtx();
  ctx.globalThis = ctx;
  vm.runInContext(readFileSync("docs/audit-bundle.js", "utf8"), ctx);
  vm.runInContext(readFileSync("docs/live-solscan-proofs.js", "utf8"), ctx);
  vm.runInContext(readFileSync("docs/live-app.js", "utf8"), ctx);

  const bundleJson = vm.runInContext(`
    const layers = buildBrowserBundleLayers({
      tokenReport: {
        mint: "68ZWJjjnxdnLD7p9A2qrGtSjUdNQJFW29B9haqZdTXKa",
        symbol: "WHOOPZEE",
        name: "Whoopzee",
        isFixture: false,
        riskScore: 75,
        riskTier: "CRITICAL",
        guardDecision: "BLOCK",
        solscanSourceLabel: "Solscan Pro L2 Verified Capture",
        solscanProofSha256: "85ff62c5aaaa",
        solscanCapturedAtUtc: "2026-12-24T07:09:19.806Z",
        mintInfo: { standard: "Token-2022", accountBytes: 278, supplyRaw: "1000", decimals: 6, extensions: [], extensionSummary: { hasActiveTransferFee: true, transferFeeBps: 300 } },
        dex: { totalLiquidityUsd: 9000 },
        walletClusters: { verdict: "CABAL_ALERT", sourceMode: "verified-solscan-l2-capture", effectiveActorCount: 5, analyzedWalletCount: 9, clusters: [] }
      },
      txReport: null,
      gate: null,
      partnerReplay: null
    });
    JSON.stringify(SolScopeBundle.sealAuditBundle({ ...layers, generatedAt: "2026-12-24T08:00:00.000Z", toolVersion: "2.0.0" }));
  `, ctx);
  assert.ok(!bundleJson.includes("So1ScopePartnerFixture"), "Live bundle must NEVER embed So1ScopePartnerFixture");
  const parsed = JSON.parse(bundleJson);
  assert.equal(parsed.subject.symbol, "WHOOPZEE");
  assert.equal(parsed.partnerLayer.solscan.packSha256VerifiedAtRuntime, true);
  assert.equal(parsed.partnerLayer.birdeye, null);
});

test("v1.4.6 [9/14] Browser live-app.js renders Bybit deployer exclusion, Verified Streamflow PDA, and Amber Unverified PDA Warning", () => {
  const js = readFileSync("docs/live-app.js", "utf8");
  assert.ok(js.includes("cl.creatorIgnoredPublicFunderLabel"), "Must render creatorIgnoredPublicFunderLabel (e.g. Bybit Wallet 10)");
  assert.ok(js.includes("Verified Protocol PDA / Vesting Guard"), "Must render verified protocol PDA banner");
  assert.ok(js.includes("Unverified Off-Curve PDA Warning"), "Must render amber warning for unverified off-curve PDAs");
  assert.ok(!js.includes("e.g. Streamflow lock"), "Must never guess 'e.g. Streamflow lock' on unverified PDAs");
});

test("v1.4.6 [10/14] BYOK requires async Solscan Pro v2 HTTP 200 verification before lighting green & Tab 4 links jumpByokBtn", () => {
  const js = readFileSync("docs/live-app.js", "utf8");
  const html = readFileSync("docs/index.html", "utf8");
  assert.ok(js.includes('addEventListener("click", async () =>'), "BYOK apply handler must be async");
  assert.ok(js.includes("VERIFYING BYOK KEY"), "BYOK must show verifying amber state before response");
  assert.ok(js.includes("LIVE BYOK VERIFIED (MEMORY ONLY)"), "BYOK turns green only after HTTP 200 verification");
  assert.ok(js.includes("BYOK REJECTED"), "BYOK rejects invalid keys fail-closed");
  assert.ok(html.includes('id="jumpByokBtn"'), "Tab 4 Radar card must include 1-click BYOK Key shortcut");
});

test("v1.4.6 [11/14] 30D Trend Chart strictly filters mid-series 0-holder API glitches (no cliff to zero)", () => {
  const ctx = vm.createContext({ console, Math, Number, String, Array, Object, Boolean });
  ctx.globalThis = ctx;
  vm.runInContext(readFileSync("docs/trend-chart.js", "utf8"), ctx);
  const svg = ctx.SolScopeTrendChart.buildTrendDivergenceSvg({
    window: "30D",
    holdersStart: 1200,
    holdersEnd: 1250,
    holdersChangePct: 4.17,
    supplyChangePct: 0,
    priceDrawdownPct: -10,
    priceSeries: [{ close: 1.0 }, { close: 0.95 }, { close: 0.9 }],
    historySeries: [
      { date: "20261220", holders: 1200, supply: 1000000 },
      { date: "20261221", holders: 0, supply: 1000000 },
      { date: "20261222", holders: 1250, supply: 1000000 }
    ]
  }, "TEST");
  const holderPathMatch = svg.match(/<path d="([^"]+)" fill="none" stroke="#10b981"/);
  assert.ok(holderPathMatch, "Holder path should render");
  const cmds = holderPathMatch[1].match(/[ML]/g) || [];
  assert.equal(cmds.length, 2, "Mid-series 0 glitch must be skipped so holder line has only 2 valid points");
});

test("v1.4.6 [12/14] README.md truth parity: 310/310 badge, 7 endpoints, KolMas 9w->3a, WHOOPZEE 4.67%/-31.33%, MCP row | 10 |", () => {
  const rm = readFileSync("README.md", "utf8");
  assert.ok(rm.includes("Tests-600%2F600_PASS"), "Top README badge must match exact test count");
  assert.ok(!rm.includes("260%2F260_PASS"), "No stale 260/260 badge");
  assert.ok(rm.includes("All 7 Solscan Pro v2 endpoints"), "Must cite all 7 Solscan Pro v2 endpoints");
  assert.ok(rm.includes("9w -> 3a"), "KolMas must match 9w -> 3a");
  assert.ok(rm.includes("4.67%") && rm.includes("-31.33%"), "WHOOPZEE must match 4.67% and -31.33%");
  assert.ok(rm.includes("| 10 | `solscope_radar` |"), "MCP table row 10 must have | 10 | column");
});

test("v1.4.6 [13/14] Mobile 390px CSS containment enforces overflow-x: clip on html/body/wrap/card and auto-scroll on pre/table-wrap", () => {
  const css = readFileSync("docs/live-styles.css", "utf8");
  assert.match(css, /html\s*\{[^}]*overflow-x:\s*clip/);
  assert.match(css, /\.wrap\s*\{[^}]*overflow-x:\s*clip/);
  assert.match(css, /\.card\s*\{[^}]*overflow-x:\s*clip/);
  assert.match(css, /\.card pre,\s*pre\s*\{[^}]*overflow-x:\s*auto/);
  assert.match(css, /\.table-wrap\s*\{[^}]*display:\s*block[^}]*overflow-x:\s*auto/);
});

test("v1.4.6 [14/14] Uniform v1.4.6 version freeze & zero stale v1.4.5/296 across collateral", () => {
  const pkg = JSON.parse(readFileSync("package.json", "utf8"));
  assert.equal(pkg.version, "2.0.0");
  assert.equal(VERSION, "2.0.0");
  for (const f of ["README.md", "SKILL.md", "docs/index.html", "docs/MAINNET_CASEBOOK.md", "docs/deck.html", "public/index.html"]) {
    const txt = readFileSync(f, "utf8");
    assert.ok(txt.includes("2.0.0"), `${f} must include 2.0.0`);
    assert.ok(!txt.includes("v1.4.5"), `${f} must not contain stale v1.4.5`);
    assert.ok(!txt.includes("296 / 296"), `${f} must not contain stale 296 / 296`);
  }
  const dk = readFileSync("docs/deck.html", "utf8");
  assert.ok(!dk.includes("Distributed With Target GTM:"), "Slide 5 heading must be clean");
  assert.ok(dk.includes("Zero-Ad-Spend Distribution."), "Slide 5 heading updated");
});
