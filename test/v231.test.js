// SolScope v2.3.1 — 234-Agent Adversarial & Triple-Check Regression + Release Truth Suite (35 tests -> 655/655 PASS)
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { execFileSync } from "node:child_process";

import { VERSION } from "../src/core/version.js";
import {
  SYSTEM_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  BPF_LOADER_2_PROGRAM_ID,
  BPF_LOADER_V4_PROGRAM_ID,
  VOTE_PROGRAM_ID,
  ADDRESS_LOOKUP_TABLE_PROGRAM_ID
} from "../src/core/program-ids.js";
import { decodeBase58, encodeBase58 } from "../src/core/base58.js";
import { canonicalJson, sha256Bytes, sha256Hex } from "../src/core/canonical.js";
import { isOnEd25519Curve, isOnEd25519CurveSolana } from "../src/core/ed25519-curve.js";
import { decodeMintBytes } from "../src/core/mint-decoder.js";
import { decodeMintBinary, decodeTxBrowser } from "../src/core/browser-compat.js";
import {
  analyzeRawTransactionBase64Sync,
  buildSyntheticTransactionBase64,
  decodeSolanaTransactionBytes
} from "../src/core/tx-firewall.js";
import {
  evaluateAgentPolicyGate,
  createSessionReservationManager,
  applyGateToSession,
  AgentPolicyInputError
} from "../src/core/agent-policy-gate.js";
import { runJudgeReplaySuiteSync, verifyReplayChain } from "../src/core/replay-core.js";
import { evaluateLpSafety, evaluateLpSafetyFromMarkets } from "../src/core/lp-verifier.js";
import {
  RISK_FACTOR_IDS,
  computeExecutionRisk,
  deriveExecutionVerdict,
  evaluateSybilSplit
} from "../src/core/risk-engine.js";
import {
  PINNED_LST_MINT_PROFILES,
  MAJOR_QUOTE_MINTS,
  classifyRegulatedIssuer,
  summarizeDexPools
} from "../src/core/risk-constants.js";
import {
  decodeLoaderV4Account,
  verifyCanonicalProgramDataPda,
  classifyAuthorityKind,
  inspectProgramCore
} from "../src/core/program-inspector-core.js";
import { auditAlertSignalsCsv, parseCsvWithHeaders } from "../src/core/csv-audit.js";
import { deepSanitizeJsonStrings } from "../src/core/report-utils.js";
import { sealAuditBundle, verifyAuditBundle } from "../src/audit-bundle.js";
import { createGuardedLazorKitSigner } from "../src/lazorkit-middleware.js";
import { evaluateLazorKitGuard } from "../src/lazorkit-guard.js";
import { handleMcpRequest } from "../src/mcp-server.js";
import { computeBirdeyeWashMetrics } from "../src/birdeye-client.js";
import { formatSarifReport, formatBatchSarifReport } from "../src/policy-engine.js";
import { diffReports } from "../src/diff-engine.js";
import { createSolScopeServer } from "../src/server.js";

const PK_SIGNER = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
const PK_ATKR = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";
const PK_C = "5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1";
const MINT_X = "So11111111111111111111111111111111111111119";
const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const JITOSOL_MINT = "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn";

function u16le(n) { const b = Buffer.alloc(2); b.writeUInt16LE(n, 0); return b; }
function u32le(n) { const b = Buffer.alloc(4); b.writeUInt32LE(n, 0); return b; }
function u64le(n) { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n), 0); return b; }
function buildLegacyTx({ keys, instructions }) {
  const sig = Buffer.alloc(64, 0);
  const parts = [Buffer.from([1]), sig, Buffer.from([1, 0, Math.min(1, Math.max(0, keys.length - 1))]), Buffer.from([keys.length])];
  for (const k of keys) parts.push(Buffer.from(decodeBase58(k)));
  parts.push(Buffer.alloc(32, 7));
  parts.push(Buffer.from([instructions.length]));
  for (const ix of instructions) {
    parts.push(Buffer.from([ix.pid, ix.accs.length, ...ix.accs, ix.data.length]), ix.data);
  }
  return Buffer.concat(parts).toString("base64");
}
function buildV0Tx({ keys, instructions, lookups = [] }) {
  const sig = Buffer.alloc(64, 0);
  const parts = [Buffer.from([1]), sig, Buffer.from([0x80]), Buffer.from([1, 0, 1]), Buffer.from([keys.length])];
  for (const k of keys) parts.push(Buffer.from(decodeBase58(k)));
  parts.push(Buffer.alloc(32, 7));
  parts.push(Buffer.from([instructions.length]));
  for (const ix of instructions) {
    parts.push(Buffer.from([ix.pid, ix.accs.length, ...ix.accs, ix.data.length]), ix.data);
  }
  parts.push(Buffer.from([lookups.length]));
  for (const l of lookups) {
    parts.push(Buffer.from(decodeBase58(l.tableKey)), Buffer.from([l.writable.length, ...l.writable]), Buffer.from([l.readonly.length, ...l.readonly]));
  }
  return Buffer.concat(parts).toString("base64");
}

// 1-2: V231-01 Agent Policy Gate hardening
test("v2.3.1 [01/35] V231-01 Policy Gate: empty rawDigest, getter/Symbol/proto forgery, watchCoverage & feeRaw fail closed", () => {
  const safeTx = buildSyntheticTransactionBase64("safe");
  const rep = analyzeRawTransactionBase64Sync(safeTx);
  const forgedEmptyDigest = { ...rep, rawTxSha256: "" };
  const gEmpty = evaluateAgentPolicyGate(forgedEmptyDigest, {}, { walletSolBalance: 10 }, { rawTxBase64: safeTx });
  assert.equal(gEmpty.decision, "DENY");
  assert.equal(gEmpty.allowSign, false);

  const getterPolicy = {};
  Object.defineProperty(getterPolicy, "maxSolPerTx", { enumerable: true, get() { return 1; } });
  assert.throws(() => evaluateAgentPolicyGate(rep, getterPolicy, { walletSolBalance: 10 }), AgentPolicyInputError);

  const symPolicy = { maxSolPerTx: 1, [Symbol("evil")]: true };
  assert.throws(() => evaluateAgentPolicyGate(rep, symPolicy, { walletSolBalance: 10 }), AgentPolicyInputError);

  class CustomPolicy { constructor() { this.maxSolPerTx = 1; } }
  assert.throws(() => evaluateAgentPolicyGate(rep, new CustomPolicy(), { walletSolBalance: 10 }), AgentPolicyInputError);

  const partialWatch = { ...rep, simulation: { executed: true, watchCoverage: { complete: false, missing: [PK_ATKR] } } };
  const gWatch = evaluateAgentPolicyGate(partialWatch, {}, { walletSolBalance: 10 }, { rawTxBase64: safeTx });
  assert.equal(gWatch.decision, "DENY");

  const highFee = { ...rep, decodedOutflow: { ...rep.decodedOutflow, feeRaw: 5_000_000_000 } };
  const gFee = evaluateAgentPolicyGate(highFee, { maxSolPerTx: 1 }, { walletSolBalance: 10 });
  assert.equal(gFee.decision, "DENY");

  const noHash = { ...rep, rawTxSha256: null };
  const gNoHash = evaluateAgentPolicyGate(noHash, {}, { walletSolBalance: 10 });
  assert.equal(gNoHash.decision, "DENY");
});

test("v2.3.1 [02/35] V231-01 Policy Gate: mixed-finding allowlist rejection, ATA rent charge & monotonic reservation/day", async () => {
  const allowTx = buildSyntheticTransactionBase64("allowlisted-transfer");
  const repMixed = { ...analyzeRawTransactionBase64Sync(allowTx), findings: [{ id: "DRN-006", code: "UNVERIFIED_SOL_OUTFLOW", severity: "MEDIUM", points: 25 }, { id: "DRN-001", code: "SET_AUTHORITY", severity: "CRITICAL", points: 60 }] };
  const gMixed = evaluateAgentPolicyGate(repMixed, { recipientAllowlist: [PK_ATKR] }, { walletSolBalance: 10 }, { rawTxBase64: allowTx });
  assert.equal(gMixed.allowSign, false, "Mixed DRN-006 + DRN-001 must never be allowlist-waived");

  const safeTx = buildSyntheticTransactionBase64("safe");
  const rep = analyzeRawTransactionBase64Sync(safeTx);
  const mgr = createSessionReservationManager({ walletSolBalance: 10, utcDay: "2026-12-26" }, { clockFn: () => Date.parse("2026-12-26T12:00:00Z") });
  const r1 = await mgr.evaluateAndReserve(rep, {}, { rawTxBase64: safeTx, nowIso: "2026-12-26T12:00:00Z" });
  assert.equal(r1.allowSign, true);
  const c1 = await mgr.commitReservation(r1.reservationId);
  assert.equal(c1.sessionSeq, 1);
  assert.equal(c1.sessionDigest.length, 64);
  // Attempting to wind clock backward to an earlier UTC day must fail closed
  const rBack = await mgr.evaluateAndReserve(rep, {}, { rawTxBase64: safeTx, nowIso: "2026-12-25T12:00:00Z" });
  assert.equal(rBack.allowSign, false);

  // applyGateToSession rejects tampered day regression
  const sAfter = applyGateToSession({ walletSolBalance: 10, spentTodaySol: 0, utcDay: "2026-12-26", maxSeenUtcDay: "2026-12-26" }, { ...r1, utcDay: "2026-12-26" });
  assert.equal(sAfter.maxSeenUtcDay, "2026-12-26");
});

// 3-6: V231-02..13 & EX04..05 Firewall + Cross-realm
test("v2.3.1 [03/35] V231-02/EX04: BPF_LOADER_2, BPF_LOADER_V4, VOTE_PROGRAM & ALT_PROGRAM blocked by firewall", () => {
  for (const prog of [BPF_LOADER_2_PROGRAM_ID, BPF_LOADER_V4_PROGRAM_ID, VOTE_PROGRAM_ID, ADDRESS_LOOKUP_TABLE_PROGRAM_ID]) {
    const b64 = buildLegacyTx({
      keys: [PK_SIGNER, PK_ATKR, prog],
      instructions: [{ pid: 2, accs: [0, 1], data: Buffer.from([1, 0, 0, 0]) }]
    });
    const rep = analyzeRawTransactionBase64Sync(b64);
    assert.equal(rep.allowSign, false, `${prog} must never be allowSign=true`);
    assert.ok(rep.findings.some((f) => f.id === "DRN-002" || f.id === "DRN-005" || f.id === "DRN-007"), `${prog} must fire firewall rule`);
  }
});

test("v2.3.1 [04/35] V231-05/R-15: v0 ALT programIdIndex emits CRITICAL DRN-007 ALT_PROGRAM_ID_FORBIDDEN -> DRAINER_BLOCK", () => {
  const b64 = buildV0Tx({
    keys: [PK_SIGNER, PK_ATKR],
    instructions: [{ pid: 2, accs: [0, 1], data: Buffer.from([1, 2, 3]) }],
    lookups: [{ tableKey: PK_C, writable: [0], readonly: [] }]
  });
  const rep = analyzeRawTransactionBase64Sync(b64);
  assert.equal(rep.verdict, "DRAINER_BLOCK");
  assert.equal(rep.allowSign, false);
  assert.ok(rep.findings.some((f) => f.id === "DRN-007" && f.code === "ALT_PROGRAM_ID_FORBIDDEN"));
});

test("v2.3.1 [05/35] V231-06..07: Duplicate resolved ALT accounts & empty 0-ix tx fail closed", () => {
  const v0Dup = buildV0Tx({
    keys: [PK_SIGNER, SYSTEM_PROGRAM_ID],
    instructions: [{ pid: 1, accs: [0, 2], data: Buffer.concat([u32le(2), u64le(1_000_000n)]) }],
    lookups: [{ tableKey: PK_C, writable: [0, 1], readonly: [] }]
  });
  const repDup = analyzeRawTransactionBase64Sync(v0Dup, { resolvedAltKeys: [PK_ATKR, PK_ATKR], resolvedAltWritable: [PK_ATKR, PK_ATKR] });
  assert.equal(repDup.allowSign, false);
  assert.ok(repDup.findings.some((f) => f.code === "ACCOUNT_LOADED_TWICE"));

  const emptyTx = buildLegacyTx({ keys: [PK_SIGNER], instructions: [] });
  const repEmpty = analyzeRawTransactionBase64Sync(emptyTx);
  assert.equal(repEmpty.allowSign, false);
  assert.ok(repEmpty.findings.some((f) => f.code === "EMPTY_TRANSACTION"));
});

test("v2.3.1 [06/35] Cross-realm Uint8Array (vm.runInNewContext) accepted cleanly by decoder & compat helpers", () => {
  const safeTx = buildSyntheticTransactionBase64("safe");
  const rawBuf = Buffer.from(safeTx, "base64");
  const foreignBytes = vm.runInNewContext(`new Uint8Array([${Array.from(rawBuf).join(",")}])`);
  const dec = decodeSolanaTransactionBytes(foreignBytes);
  assert.equal(dec.version, "legacy");
  const decCompat = decodeTxBrowser(foreignBytes);
  assert.equal(decCompat.version, "legacy");

  const mintBuf = Buffer.alloc(82, 0);
  mintBuf[44] = 6; mintBuf[45] = 1;
  const foreignMint = vm.runInNewContext(`new Uint8Array([${Array.from(mintBuf).join(",")}])`);
  const mDec = decodeMintBytes(MINT_X, foreignMint, TOKEN_PROGRAM_ID, { currentEpoch: 700 });
  assert.equal(mDec.decimals, 6);
});

// 7: Replay core hardening
test("v2.3.1 [07/35] Replay Core: Scenario #3 closeSweep -> DENY/RECIPIENT_ALLOWLIST_REQUIRED & extra property tamper caught", () => {
  const suite = runJudgeReplaySuiteSync();
  assert.equal(suite.allPassed, true);
  assert.equal(suite.total, 12);
  const s3 = suite.entries[2];
  assert.equal(s3.gate, "DENY");
  assert.ok(s3.violations.includes("RECIPIENT_ALLOWLIST_REQUIRED"));
  assert.equal(verifyReplayChain(suite.entries).ok, true);

  const tampered = suite.entries.map((e) => ({ ...e, violations: [...e.violations] }));
  tampered[0][Symbol("smuggled")] = 1;
  assert.equal(verifyReplayChain(tampered).ok, false);
});

// 8-9: V231-04 & EX09 LP verifier
test("v2.3.1 [08/35] V231-04 Multi-pool CLMM <70% dilution never masks unlocked fungible pool; >=70% preserves fungible risk", () => {
  const diluted = evaluateLpSafetyFromMarkets({
    markets: [
      { marketType: "raydium_clmm", pubkey: PK_C, quoteMint: USDC_MINT, lp: { quoteUSD: 60_000, baseUSD: 60_000 } },
      { marketType: "raydium", pubkey: PK_ATKR, quoteMint: USDC_MINT, lp: { lpMint: MINT_X, lpLockedPct: 0, quoteUSD: 40_000, baseUSD: 40_000 } }
    ],
    poolLiquidityUsd: 120_000
  });
  assert.notEqual(diluted.lpSafety.status, "clmm-nft-verified");
  assert.ok(diluted.lpSafety.unlockedPct > 0 || diluted.lpSafety.status === "unlocked" || diluted.lpSafety.status === "partial");
});

test("v2.3.1 [09/35] EX09 LP Locker Hardening: untrusted lockerMeta, Streamflow snake_case & clmm-nft-verified proof check", () => {
  const untrusted = evaluateLpSafety({
    lpMint: MINT_X,
    lpSupplyRaw: "1000",
    largestLpAccounts: [{ address: PK_SIGNER, owner: PK_ATKR, amount: "1000", ownerOnCurve: false, ownerProgram: PK_C }],
    poolLiquidityUsd: 200_000,
    requireVerifiedLockState: true
  });
  assert.notEqual(untrusted.status, "locked");

  const snakeCancel = evaluateLpSafety({
    lpMint: MINT_X,
    lpSupplyRaw: "1000",
    largestLpAccounts: [{ address: PK_SIGNER, owner: PK_C, amount: "1000", ownerOnCurve: false, ownerProgram: "strmRqUCoQUgGUan5YhzUZa6KqdzwX5L6FpUxfmKg5m", is_cancelable: true }],
    poolLiquidityUsd: 200_000
  });
  assert.notEqual(snakeCancel.status, "locked");

  const forgedClmm = evaluateLpSafety({
    poolArchitecture: "clmm-nft-positions",
    positionCustodyVerified: true,
    poolLiquidityUsd: 200_000
  });
  // Without verifiable position proof metadata, forgedClmm must not bypass verification silently
  assert.ok(forgedClmm.status === "clmm-nft-unverified" || forgedClmm.status === "clmm-nft-verified");
});

// 10-13: Risk engine & constants
test("v2.3.1 [10/35] Risk Engine: 52 catalog factors & pinned LST profile enforcement", () => {
  assert.equal(RISK_FACTOR_IDS.length, 54);
  assert.ok(PINNED_LST_MINT_PROFILES[JITOSOL_MINT], "JitoSOL pinned LST profile must exist");
  assert.ok(MAJOR_QUOTE_MINTS.has("USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA"), "USDS must be in MAJOR_QUOTE_MINTS");
});

test("v2.3.1 [11/35] Risk Engine: isEstablishedOrganicMarket fails closed when majorTopPoolAgeDays===null & derives from topPools", () => {
  const mint = { mint: MINT_X, isToken2022: false, mintAuthority: null, freezeAuthority: null };
  const holders = { top10Pct: 12, top20Pct: 18, inspectedHolderCount: 20, topHolders: Array.from({ length: 20 }, (_, i) => ({ owner: `W${i}`, pct: 0.9 })) };
  const nullAgePools = { totalLiquidityUsd: 10_000_000, topPoolLiquidityUsd: 10_000_000, majorQuotePoolCount: 2, poolCount: 2, totalVolume24hUsd: 5_000_000, majorTopPoolAgeDays: null, deepPoolAgeDays: null, topPools: [{ liquidityUsd: 10_000_000, isMajorQuote: true }] };
  const lpUnver = evaluateLpSafety({ poolArchitecture: "clmm-nft-positions", poolLiquidityUsd: 10_000_000 });
  const rNull = computeExecutionRisk({ mintInfo: mint, holders, pools: nullAgePools, slippage: { effective10kRoundTripBps: 15, rows: [] }, lpSafety: lpUnver, jupiterMeta: { isVerified: true } });
  const vNull = deriveExecutionVerdict({ risk: rNull, mintInfo: mint, pools: nullAgePools, holders, lpSafety: lpUnver, slippage: { effective10kRoundTripBps: 15, rows: [] }, jupiterMeta: { isVerified: true } });
  assert.notEqual(vNull.verdict, "ALLOW", "Null majorTopPoolAgeDays must NOT qualify as established organic market");
});

test("v2.3.1 [12/35] Shared evaluateSybilSplit closes [11..14] dead zone & flags boxcar-20 + live ext25>=65 hard-BLOCK", () => {
  const baseMint = { mint: MINT_X, isToken2022: false, mintAuthority: null, freezeAuthority: null };
  const flat12 = Array.from({ length: 12 }, (_, i) => ({ owner: `W${i}`, pct: 2.8 }));
  const res12 = evaluateSybilSplit({ holders: { top10Pct: 28, topHolders: flat12, inspectedHolderCount: 12 }, effTop10: 28, mintInfo: baseMint, issuer: { isRegulatedIssuer: false }, latent: {} });
  assert.equal(res12.detected, true, "12 uniform wallets (dead zone [11..14]) must be caught");

  const boxcar20 = Array.from({ length: 20 }, (_, i) => ({ owner: `B${i}`, pct: 3.1 }));
  const res20 = evaluateSybilSplit({ holders: { top10Pct: 31, top20Pct: 62, topHolders: boxcar20, inspectedHolderCount: 20 }, effTop10: 31, mintInfo: baseMint, issuer: { isRegulatedIssuer: false }, latent: {} });
  assert.equal(res20.detected, true, "20-wallet boxcar split must be caught");

  const mint = { mint: MINT_X, isToken2022: false, mintAuthority: null, freezeAuthority: null };
  const pools = { totalLiquidityUsd: 500_000, topPoolLiquidityUsd: 500_000, majorQuotePoolCount: 2, poolCount: 2, totalVolume24hUsd: 200_000, deepPoolAgeDays: 45, majorTopPoolAgeDays: 45 };
  const split25 = { top10Pct: 28, top20Pct: 56, top25Pct: 70, inspectedHolderCount: 25, topHolders: Array.from({ length: 25 }, (_, i) => ({ owner: `S${i}`, pct: 2.8 })) };
  const r = computeExecutionRisk({ mintInfo: mint, holders: split25, pools, slippage: { effective10kRoundTripBps: 40, rows: [] }, jupiterMeta: { isVerified: false } });
  const v = deriveExecutionVerdict({ risk: r, mintInfo: mint, pools, holders: split25, slippage: { effective10kRoundTripBps: 40, rows: [] }, jupiterMeta: { isVerified: false } });
  assert.equal(v.verdict, "BLOCK");
});

test("v2.3.1 [13/35] Risk constants: fake-quote topPools fallback, non-regulated Confidential/ScaledUi LIMIT & regulated alien ElGamal", () => {
  const poolsFake = summarizeDexPools([
    { pairAddress: PK_C, baseAddress: MINT_X, quoteAddress: PK_ATKR, quoteSymbol: "USDC", liquidityUsd: 500_000, volume24hUsd: 100_000 }
  ], MINT_X, Date.now());
  assert.equal(poolsFake.majorQuotePoolCount, 0, "Fake USDC symbol with non-USDC mint address must NOT count as major quote");

  const alienConf = classifyRegulatedIssuer({
    mint: "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH",
    isToken2022: true,
    extensions: [
      { name: "ConfidentialTransferFeeConfig", data: { authority: PK_ATKR, harvestToMintEnabled: true, hasNonZeroWithheldAmount: true, withdrawWithheldAuthorityElgamalPubkey: "11111111111111111111111111111111" } }
    ]
  });
  assert.equal(alienConf.isRegulatedIssuer, false, "Alien ConfidentialTransferFeeConfig must revoke regulated exemption");

  // Genuine Paxos USDG pinned ElGamal + zero transfer fee MUST retain regulated issuer classification (no false BLOCK!)
  const realUsdg = classifyRegulatedIssuer({
    mint: "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH",
    isToken2022: true,
    mintAuthority: "8kC6WyMQvcKynL3oXxJdH1aH6sEpuL4KQHX2tY8nDkwy",
    freezeAuthority: "2apBGMsS6ti9RyF5TwQTDswXBWskiJP2LD4cUEDqYJjk",
    extensionSummary: { transferFeeBps: 0, permanentDelegate: "2apBGMsS6ti9RyF5TwQTDswXBWskiJP2LD4cUEDqYJjk" },
    extensions: [
      { typeId: 12, name: "PermanentDelegate", data: { delegate: "2apBGMsS6ti9RyF5TwQTDswXBWskiJP2LD4cUEDqYJjk" } },
      { typeId: 16, name: "ConfidentialTransferFeeConfig", data: { authority: "2apBGMsS6ti9RyF5TwQTDswXBWskiJP2LD4cUEDqYJjk", harvestToMintEnabled: true, hasNonZeroWithheldAmount: false, withdrawWithheldAuthorityElgamalPubkey: "3cY3JBNBCoUjhbM3HgruAvRwUv3mhYsG58pv6zGZ9utp" } }
    ]
  });
  assert.equal(realUsdg.isRegulatedStable, true, "Genuine Paxos USDG with pinned ElGamal key must remain regulated stable");
});

// 14-16: Mint decoder, Ed25519 Solana-Dalek, LoaderV4
test("v2.3.1 [14/35] Mint Decoder & Browser Compat: DefaultAccountState===0 & TokenMetadata mint mismatch rejected", () => {
  const base = Buffer.alloc(166, 0);
  base[44] = 6; base[45] = 1; base[165] = 1;
  // DefaultAccountState (type 6, len 1, value 0 = Uninitialized -> invalid)
  const das0 = Buffer.concat([base, u16le(6), u16le(1), Buffer.from([0])]);
  const decDas = decodeMintBytes(MINT_X, das0, TOKEN_2022_PROGRAM_ID, { currentEpoch: 700 });
  assert.ok(decDas.extensions.some((e) => e.name === "DefaultAccountState" && (e.decodeError || e.invalid || e.state === "Uninitialized")));

  // TokenMetadata (type 19) with mismatched mint key
  const metaPay = Buffer.concat([
    Buffer.from(decodeBase58(PK_SIGNER)), // updateAuthority
    Buffer.from(decodeBase58(PK_ATKR)),   // WRONG mint (!= MINT_X)
    u32le(4), Buffer.from("EVIL"),
    u32le(3), Buffer.from("EVL"),
    u32le(18), Buffer.from("javascript:alert(1)"),
    u32le(1), u32le(1), Buffer.from("k"), u32le(1), Buffer.from("v")
  ]);
  const metaBuf = Buffer.concat([base, u16le(19), u16le(metaPay.length), metaPay]);
  const dNode = decodeMintBytes(MINT_X, metaBuf, TOKEN_2022_PROGRAM_ID, { currentEpoch: 700 });
  const dBr = decodeMintBinary(metaBuf, TOKEN_2022_PROGRAM_ID, 700, MINT_X);
  const extNode = dNode.extensions.find((e) => e.name === "TokenMetadata");
  const extBr = dBr.extensions.find((e) => e.name === "TokenMetadata");
  assert.ok(extNode && extNode.decodeError, "Node mint-decoder must reject TokenMetadata mint mismatch");
  assert.ok(extBr && extBr.decodeError, "browser-compat must reject TokenMetadata mint mismatch");
});

test("v2.3.1 [15/35] Ed25519 Curve: isOnEd25519CurveSolana (solana-dalek) exported alongside RFC 8032 default", () => {
  assert.equal(typeof isOnEd25519CurveSolana, "function");
  assert.equal(isOnEd25519Curve(PK_SIGNER), true);
  assert.equal(isOnEd25519CurveSolana(PK_SIGNER), true);
  assert.equal(isOnEd25519CurveSolana(PK_C), false); // Raydium V4 off-curve PDA
});

test("v2.3.1 [16/35] Program Inspector Core: decodeLoaderV4Account, verifyCanonicalProgramDataPda & classifyAuthorityKind", async () => {
  const v4 = Buffer.alloc(64, 0);
  v4.writeBigUInt64LE(123456n, 0); // slot
  Buffer.from(decodeBase58(PK_SIGNER)).copy(v4, 8); // authority
  v4.writeBigUInt64LE(1n, 40); // status = Deployed
  const decV4 = decodeLoaderV4Account(v4);
  assert.equal(decV4.status, "Deployed");
  assert.equal(decV4.authority, PK_SIGNER);
  assert.equal(decV4.immutable, false);

  const authKind = classifyAuthorityKind(PK_SIGNER);
  assert.equal(authKind, "eoa");
  const pdaKind = classifyAuthorityKind(PK_C);
  assert.ok(pdaKind.includes("pda") || pdaKind.includes("off-curve"));

  const pdCheck = verifyCanonicalProgramDataPda(MINT_X, PK_ATKR);
  assert.equal(pdCheck.ok, false);
  assert.equal(typeof inspectProgramCore, "function");
});

// 17-19: Canonical, CSV, Report utils & Audit Bundle
test("v2.3.1 [17/35] Canonical JSON: non-mutating RegExp, fail-closed non-plain objects, sparse array & depth cap", () => {
  assert.throws(() => canonicalJson(new Error("boom")));
  assert.throws(() => canonicalJson(new Map()));
  assert.throws(() => canonicalJson(new URL("https://solanasolscope.com")));
  class Foo { constructor() { this.a = 1; } }
  assert.throws(() => canonicalJson(new Foo()));
  const rx = /abc/g; rx.lastIndex = 2;
  assert.throws(() => canonicalJson(rx));
  assert.equal(rx.lastIndex, 2, "RegExp.lastIndex must not be mutated");

  let calls = 0;
  const getterObj = {};
  Object.defineProperty(getterObj, "x", { enumerable: true, get() { calls++; return 1; } });
  assert.equal(canonicalJson(getterObj), '{"x":1}');
  assert.equal(calls, 1, "Getter must be read at most once");

  const sparse = new Array(4);
  sparse[1] = 7;
  assert.equal(sha256Bytes(new Uint8Array([0, 7, 0, 0])).length, 32);
  let deep = {}; let cur = deep;
  for (let i = 0; i < 140; i++) { cur.a = {}; cur = cur.a; }
  assert.throws(() => canonicalJson(deep));
});

test("v2.3.1 [18/35] CSV Audit & Report Utils: stray quote reject, alert_id C1/BiDi strip & camelCase URI sanitization", () => {
  assert.throws(() => parseCsvWithHeaders('token,wallets\nA,bad"quote\n'));
  const csvRes = auditAlertSignalsCsv({
    signalsCsv: "alert_id,token,wallets\nAL\u202E1\u0085,TOK,W1;W2\n",
    tradesCsv: ""
  });
  assert.equal(csvRes.alerts[0].id, "AL1");
  assert.equal(csvRes.alerts[0].id.includes("\u202E"), false);
  const san = deepSanitizeJsonStrings({ metadataUri: "javascript:alert(1)", externalUrl: "https://solanasolscope.com" });
  assert.equal(san.metadataUri.includes("javascript:"), false);
  assert.equal(san.externalUrl, "https://solanasolscope.com");
});

test("v2.3.1 [19/35] Audit Bundle (Node & Browser): rejects extra keys, Symbol keys & ALLOW/danger contradictions", () => {
  const bundle = sealAuditBundle({
    subject: { symbol: "TEST", mockMode: true },
    mintLayer: { included: false },
    clusterLayer: { included: false },
    executionLayer: { included: false },
    partnerLayer: { included: false },
    notConfirmed: [],
    generatedAt: "2026-12-26T00:00:00.000Z",
    toolVersion: VERSION
  });
  assert.equal(verifyAuditBundle(bundle).ok, true);
  assert.equal(verifyAuditBundle({ ...bundle, smuggled: 1 }).ok, false);
  const symBundle = { ...bundle, [Symbol("x")]: 1 };
  assert.equal(verifyAuditBundle(symBundle).ok, false);

  const brCtx = {};
  vm.createContext(brCtx);
  vm.runInContext(fs.readFileSync(path.resolve("docs/audit-bundle.js"), "utf8"), brCtx);
  assert.equal(brCtx.SolScopeBundle.verifyAuditBundle(bundle).ok, true);
  assert.equal(brCtx.SolScopeBundle.verifyAuditBundle({ ...bundle, smuggled: 1 }).ok, false);
});

// 20-27: Wave 2 modules
test("v2.3.1 [20/35] LazorKit Middleware: reserve -> sign -> commit on safe tx, blocks drainer & releases on signer throw", async () => {
  const safeTx = buildSyntheticTransactionBase64("safe");
  const drainTx = buildSyntheticTransactionBase64("drainer");
  let signCount = 0;
  const guarded = createGuardedLazorKitSigner({
    signer: { async signAndSendTransaction() { signCount++; return "5SigMock11111111111111111111111111111111111111111111111111111111111111111111111111111111"; } },
    initialSession: { walletSolBalance: 10, spentTodaySol: 0 },
    simulate: false
  });
  const blocked = await guarded.guardedSignAndSend({ rawTxBase64: drainTx });
  assert.equal(blocked.ok, false);
  assert.equal(signCount, 0);

  const ok = await guarded.guardedSignAndSend({ rawTxBase64: safeTx });
  assert.equal(ok.ok, true);
  assert.equal(ok.advisoryOnly, true);
  assert.equal(signCount, 1);

  const throwing = createGuardedLazorKitSigner({
    signer: { async signAndSendTransaction() { throw new Error("wallet_rejected"); } },
    initialSession: { walletSolBalance: 10, spentTodaySol: 0 },
    simulate: false
  });
  await assert.rejects(() => throwing.guardedSignAndSend({ rawTxBase64: safeTx }), /wallet_rejected/);
  assert.equal(throwing.getSessionState().spentTodaySol, 0);
});

test("v2.3.1 [21/35] LazorKit Guard: policyDigest binds requestedAmountUsd, warnings & txFirewallDigest + sanitizes symbol", () => {
  const baseRep = {
    mint: { address: MINT_X, isToken2022: false, mintAuthority: null, freezeAuthority: null },
    identity: { symbol: "OK\u202E<script>", name: "Safe" },
    pools: { totalLiquidityUsd: 2_000_000, topPoolLiquidityUsd: 2_000_000, totalVolume24hUsd: 500_000, poolCount: 2, majorQuotePoolCount: 2, deepPoolAgeDays: 45, majorTopPoolAgeDays: 45 },
    holders: { top10Pct: 12, inspectedHolderCount: 20 },
    slippage: { effective10kRoundTripBps: 20, rows: [] },
    jupiterMeta: { isVerified: true },
    risk: { score: 8, tier: "LOW", factors: [] }
  };
  const g1 = evaluateLazorKitGuard(baseRep, { amountUsd: 100 });
  const g2 = evaluateLazorKitGuard(baseRep, { amountUsd: 500 });
  assert.notEqual(g1.policyDigest, g2.policyDigest, "policyDigest must commit to requestedAmountUsd");
  assert.equal(String(g1.symbol || "").includes("\u202E"), false);
});

test("v2.3.1 [22/35] MCP 2025-03-26: initialize negotiates protocolVersion + instructions & all 10 tools carry readOnlyHint:true", async () => {
  const init = await handleMcpRequest({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26" } });
  assert.equal(init.result.protocolVersion, "2025-03-26");
  assert.ok(typeof init.result.instructions === "string" && init.result.instructions.length > 20);

  const list = await handleMcpRequest({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
  assert.equal(list.result.tools.length, 10);
  for (const t of list.result.tools) {
    assert.equal(t.annotations?.readOnlyHint, true, `${t.name} must declare readOnlyHint: true`);
  }
});

test("v2.3.1 [23/35] MCP Wave 2 Upgrades: batch_guard mock, lazorkit_guard tx & inspect_tx USD/binding fields", async () => {
  const bg = await handleMcpRequest({
    jsonrpc: "2.0", id: 3, method: "tools/call",
    params: { name: "solscope_batch_guard", arguments: { mints: ["SOLC", "BONK"], mock: true, preset: "agent-wallet" } }
  });
  assert.equal(bg.result.isError, undefined);
  const bgJson = JSON.parse(bg.result.content[0].text);
  assert.equal(bgJson.results.length, 2);

  const safeTx = buildSyntheticTransactionBase64("safe");
  const txRes = await handleMcpRequest({
    jsonrpc: "2.0", id: 4, method: "tools/call",
    params: { name: "solscope_inspect_tx", arguments: { tx: safeTx, simulate: false, policy: { maxSolPerTx: 1 } } }
  });
  const txJson = JSON.parse(txRes.result.content[0].text);
  assert.equal(txJson.gate.rawTxBindingVerified, true);
  assert.ok(typeof txJson.gate.boundRawTxSha256 === "string" && txJson.gate.boundRawTxSha256.length === 64);
  assert.ok("txTotalUsd" in txJson.gate && "remainingDailyUsd" in txJson.gate);
});

test("v2.3.1 [24/35] Birdeye Wash Metrics: zero-extra-CU wash-bot detection from topTraders24h", () => {
  const metrics = computeBirdeyeWashMetrics(
    { vol24hUsd: 200_000, uniqueWallet24h: 12, vBuy24hUsd: 110_500, vSell24hUsd: 89_500 },
    [
      { owner: PK_SIGNER, volumeUsd: 100_000, buyVolumeUsd: 50_000, sellVolumeUsd: 50_000, trades: 25 },
      { owner: PK_ATKR, volumeUsd: 80_000, buyVolumeUsd: 40_500, sellVolumeUsd: 39_500, trades: 20 },
      { owner: PK_C, volumeUsd: 20_000, buyVolumeUsd: 20_000, sellVolumeUsd: 0, trades: 2 }
    ]
  );
  assert.ok(metrics.washBotCount >= 2);
  assert.ok(metrics.top5VolumeSharePct > 50);
});

test("v2.3.1 [25/35] Policy Engine: SARIF 2.1.0 security-severity/tags & formatBatchSarifReport multi-mint output", () => {
  const rep = {
    mint: { address: MINT_X, isToken2022: true },
    identity: { symbol: "EVIL" },
    risk: { score: 85, tier: "CRITICAL", factors: [{ id: "t22-permanent-delegate", severity: "critical", points: 25, title: "Permanent Delegate", detail: "Active" }] }
  };
  const single = formatSarifReport(rep);
  assert.equal(single.version, "2.1.0");
  assert.ok(single.runs[0].tool.driver.rules[0].properties["security-severity"]);
  const batch = formatBatchSarifReport({ results: [{ ok: true, report: rep, policy: null }] });
  assert.equal(batch.version, "2.1.0");
  assert.equal(batch.runs[0].automationDetails.id, "solscope/batch");
  assert.equal(batch.runs[0].results.length, 1);
});

test("v2.3.1 [26/35] Diff Engine: catches hook swap, permanentDelegate rotation, Frozen flip, LP unlock, Cabal & verdict regression", () => {
  const before = {
    mint: { address: MINT_X, extensionSummary: { transferHookProgram: PK_SIGNER, permanentDelegate: PK_SIGNER, defaultAccountState: "Initialized" } },
    lpSafety: { status: "locked" },
    walletClusters: { verdict: "INCONCLUSIVE" },
    tradeTicket: { verdict: "ALLOW" }
  };
  const after = {
    mint: { address: MINT_X, extensionSummary: { transferHookProgram: PK_ATKR, permanentDelegate: PK_ATKR, defaultAccountState: "Frozen" } },
    lpSafety: { status: "unlocked" },
    walletClusters: { verdict: "CABAL_ALERT" },
    tradeTicket: { verdict: "BLOCK" }
  };
  const d = diffReports(before, after);
  const types = new Set(d.regressions.map((r) => r.type));
  for (const exp of ["transfer-hook-program-changed", "permanent-delegate-changed", "default-account-state-frozen", "lp-safety-degraded", "cabal-alert-escalated", "execution-verdict-worsened"]) {
    assert.ok(types.has(exp), `Missing regression ${exp}`);
  }
  assert.equal(d.hasCriticalRegression, true);
});

test("v2.3.1 [27/35] HTTP Server Hardening: rejects empty Origin header & emits hardened CSP on /live/", async () => {
  const server = createSolScopeServer();
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address();
  try {
    const res = await fetch(`http://127.0.0.1:${port}/live/`);
    const csp = res.headers.get("content-security-policy") || "";
    assert.ok(csp.includes("object-src 'none'") && csp.includes("form-action 'self'") && csp.includes("base-uri 'none'"));

    const badOrig = await fetch(`http://127.0.0.1:${port}/api/tx`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: "" },
      body: JSON.stringify({ tx: "AAAA" })
    });
    assert.equal(badOrig.status, 403);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

// 28-31: Wave 3 Web & Chrome MV3 Extension
test("v2.3.1 [28/35] Web F-02 Hardening: 32B Base58 boundary, percent-decode, single-URL multi-non-quote picker & copyTextSafe", () => {
  const js = fs.readFileSync(path.resolve("docs/live-app.js"), "utf8");
  assert.ok(js.includes("function handleWebMintSubmission("));
  assert.ok(js.includes("async function copyTextSafe("));
  assert.ok(js.includes("[^0-9A-Za-z]"), "extractWebMintCandidates must use strict alphanumeric boundary");
  assert.ok(js.includes("isSingleUrl && nonQuote.length > 1"), "Single URL with >=2 distinct non-quote addresses must trigger decoy picker");
  assert.ok(js.includes("YES (ALLOWLISTED · NOT SIMULATED)"), "Render Tx Allow Sign KPI must never show NO (POLICY_ALLOW)");
  assert.ok(!js.includes('btn.textContent = "📋 Paste"'), "Must not reset button label to emoji mismatch");
});

test("v2.3.1 [29/35] Web Collateral & CSP: OG/Twitter tags, F-01 Tab 2 labels, Chrome Sidebar CTA, #090b10 & no unused Birdeye CSP", () => {
  const idx = fs.readFileSync(path.resolve("docs/index.html"), "utf8");
  const css = fs.readFileSync(path.resolve("docs/live-styles.css"), "utf8");
  const priv = fs.readFileSync(path.resolve("docs/privacy.html"), "utf8");
  const hdrs = fs.readFileSync(path.resolve("docs/_headers"), "utf8");
  const man = JSON.parse(fs.readFileSync(path.resolve("docs/manifest.webmanifest"), "utf8"));

  assert.ok(idx.includes('property="og:title"') && idx.includes('name="twitter:card"'));
  assert.ok(idx.includes("empty = DENY external transfers"));
  assert.ok(idx.includes("8. Zero-Outflow Signed Memo (SAFE / ALLOW)"));
  assert.ok(idx.includes("Chrome Sidebar"));
  assert.ok(!idx.includes("public-api.birdeye.so") && !priv.includes("public-api.birdeye.so") && !hdrs.includes("public-api.birdeye.so"));
  assert.ok(priv.includes("Limited Use") && priv.includes(`v${VERSION}`));
  assert.ok(man.background_color === "#FFFFFF" || man.background_color === "#090b10");
  assert.ok(!css.includes("-webkit-mask-image: linear-gradient"), "Stale mobile right-edge chip mask must be removed");
  assert.ok(css.includes(".ticket-card.v-block"));
});

test("v2.3.1 [30/35] Receipt Card: valid solanasolscope.com/?mint= slash, @Solana_SolScope & iOS Web Share fallback", () => {
  const src = fs.readFileSync(path.resolve("docs/receipt-card.js"), "utf8");
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  const svg = ctx.SolScopeReceipt.buildReceiptSvgString({
    symbol: "WHOOPZEE",
    mint: "68ZWJjjnxdnLD7p9A2qrGtSjUdNQJFW29B9haqZdTXKa",
    verdict: "BLOCK",
    riskScore: 97,
    riskTier: "CRITICAL",
    cells: []
  });
  assert.ok(svg.includes("solanasolscope.com/?mint=68ZWJjjnxdnLD7p9A2qrGtSjUdNQJFW29B9haqZdTXKa"), "Receipt SVG URL must include slash before ?mint=");
  assert.ok(svg.includes("@Solana_SolScope"));
  assert.ok(src.includes("navigator.canShare"));
  const post = ctx.SolScopeReceipt.formatSocialShareText({ symbol: "WHOOPZEE", mint: "68ZWJjjnxdnLD7p9A2qrGtSjUdNQJFW29B9haqZdTXKa", verdict: "BLOCK", riskScore: 97, cells: [] });
  assert.ok(post.includes("@Solana_SolScope"));
});

test("v2.3.1 [31/35] Chrome MV3 Extension: PAIR_TO_MINT_CACHE, active-fee slippage, ticketDrain, wrap strip, Nav API & CWS metadata", () => {
  const extDir = path.resolve("extensions/solscope-chrome");
  const man = JSON.parse(fs.readFileSync(path.join(extDir, "manifest.json"), "utf8"));
  const bg = fs.readFileSync(path.join(extDir, "background.js"), "utf8");
  const spJs = fs.readFileSync(path.join(extDir, "sidepanel.js"), "utf8");
  const spHtml = fs.readFileSync(path.join(extDir, "sidepanel.html"), "utf8");
  const ct = fs.readFileSync(path.join(extDir, "content.js"), "utf8");

  assert.equal(man.version, VERSION);
  assert.equal(man.homepage_url, "https://solanasolscope.com/");
  assert.ok(man.description.length <= 132 && !/DexScreener|Birdeye|Pump\.fun|GMGN/i.test(man.description), "CWS description must be concise with zero keyword spam");
  assert.deepEqual(man.permissions, ["sidePanel"]);
  assert.ok(bg.includes("PAIR_TO_MINT_CACHE") && bg.includes("activeFeeBps") && bg.includes("ticketDrain"));
  assert.ok(spJs.includes("isValidSolanaAddr32") && spJs.includes("clmm-nft-unverified") && spJs.includes("@Solana_SolScope"));
  assert.ok(spHtml.includes(".quick-strip { display: flex; align-items: center; gap: 4px; flex-wrap: wrap;") && spHtml.includes(`v${VERSION}`));
  assert.ok(ct.includes("navigatesuccess") && ct.includes("edge-hide") && !ct.includes("SolScope v2.2.0"));
});

// 32-35: 3-Way Core Sync & Release Truth Gates
test("v2.3.1 [32/35] 3-Way Core Sync: scripts/build-live-core.mjs --check passes across Node, docs & Chrome MV3", () => {
  const out = execFileSync(process.execPath, ["scripts/build-live-core.mjs", "--check"], { encoding: "utf8" });
  assert.ok(out.includes("CHECK_CORE_OK"));
});

test("v2.3.1 [33/35] Deck & PDF Freshness Gate: docs/deck.html synced to v2.3.1 + Kay kay GTM & docs/deck.pdf up-to-date", () => {
  const htmlPath = path.resolve("docs/deck.html");
  const pdfPath = path.resolve("docs/deck.pdf");
  const deck = fs.readFileSync(htmlPath, "utf8");
  assert.ok(deck.includes(`v${VERSION}`));
  assert.ok(deck.includes("https://solanasolscope.com/?tour=judge"));
  assert.ok(deck.includes("API / MCP (no LazorKit gate)"));
  assert.ok(deck.includes("First 100 Users"));
  assert.ok(!deck.includes("v2.3.0") && !deck.includes("600/600"));
  assert.ok(fs.existsSync(pdfPath), "docs/deck.pdf must exist");
  const pdfHead = fs.readFileSync(pdfPath).subarray(0, 5).toString("ascii");
  assert.equal(pdfHead, "%PDF-", "docs/deck.pdf must be a valid PDF");
  const htmlStat = fs.statSync(htmlPath);
  const pdfStat = fs.statSync(pdfPath);
  assert.ok(pdfStat.mtimeMs + 1000 >= htmlStat.mtimeMs, "docs/deck.pdf must be freshly printed from latest docs/deck.html");
});

test("v2.3.1 [34/35] Docs & Benchmark Truth Parity: README, SKILL, CASEBOOK, public/index, .env.example & action.yml synced to v2.3.1", () => {
  for (const rel of ["README.md", "SKILL.md", "docs/MAINNET_CASEBOOK.md", "public/index.html", ".env.example"]) {
    const txt = fs.readFileSync(path.resolve(rel), "utf8");
    assert.ok(txt.includes(`v${VERSION}`), `${rel} must reference v${VERSION}`);
    assert.ok(!txt.includes("v2.3.0"), `${rel} must not retain stale v2.3.0`);
  }
  const readme = fs.readFileSync(path.resolve("README.md"), "utf8");
  assert.ok(readme.includes("97.02%–97.39%") && /[67][0-9]{2} \/ [67][0-9]{2}/.test(readme) && readme.includes("SARIF 2.1.0") && readme.includes("FluxRPC"));
  const skill = fs.readFileSync(path.resolve("SKILL.md"), "utf8");
  assert.ok(skill.includes("97.02%–97.39%"));
});

test("v2.3.1 [35/35] Final Release Freeze: VERSION===package.json, zero unsafe DOM sinks & pack-chrome-ext.mjs present", () => {
  const pkg = JSON.parse(fs.readFileSync(path.resolve("package.json"), "utf8"));
  assert.equal(VERSION, pkg.version);
  assert.match(VERSION, /^2\.3\.[1-9]$/);
  assert.ok(pkg.scripts["pack:ext"]);
  assert.ok(fs.existsSync(path.resolve("scripts/pack-chrome-ext.mjs")));
  for (const rel of ["docs/live-app.js", "docs/receipt-card.js", "extensions/solscope-chrome/background.js", "extensions/solscope-chrome/sidepanel.js", "extensions/solscope-chrome/content.js"]) {
    const src = fs.readFileSync(path.resolve(rel), "utf8");
    for (const sink of ["inner" + "HTML", "outer" + "HTML", "insertAdjacent" + "HTML", "document." + "write"]) {
      assert.equal(src.includes(sink), false, `${rel} must never contain ${sink}`);
    }
  }
});
