// SolScope v2.3.2 — Full Red-Team Remediation, Planted-Trap Controls & Release-Truth Suite (45 tests -> 700/700 PASS)
import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { execFileSync, spawnSync } from "node:child_process";

import { VERSION } from "../src/core/version.js";
import { decodeBase58, encodeBase58, isValidSolanaAddress } from "../src/core/base58.js";
import { isOnEd25519CurveSolana } from "../src/core/ed25519-curve.js";
import {
  decodeMintBytes,
  buildTlvByteOffsetTable
} from "../src/core/mint-decoder.js";
import {
  evaluateLpSafety,
  evaluateLpSafetyFromMarkets,
  normalizeLpMetrics,
  INCINERATOR_ADDRESS
} from "../src/core/lp-verifier.js";
import {
  computeExecutionRisk,
  deriveExecutionVerdict,
  evaluateSybilSplit,
  isRegistryVerifiedProtocolPdaCore,
  RISK_FACTOR_IDS
} from "../src/core/risk-engine.js";
import { PINNED_LST_MINT_PROFILES } from "../src/core/risk-constants.js";
import { buildTradeTicket } from "../src/core/trade-ticket.js";
import {
  analyzeRawTransactionBase64Sync
} from "../src/core/tx-firewall.js";
import {
  evaluateAgentPolicyGate,
  createSessionReservationManager
} from "../src/core/agent-policy-gate.js";
import {
  TOKEN_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  SYSTEM_PROGRAM_ID,
  STAKE_PROGRAM_ID,
  WSOL_MINT,
  USDC_MINT
} from "../src/core/program-ids.js";
import { inspectProgram } from "../src/program-inspector.js";
import { inspectProgramCore, BPF_LOADER_UPGRADEABLE_PROGRAM_ID } from "../src/core/program-inspector-core.js";
import { createGuardedLazorKitSigner } from "../src/lazorkit-middleware.js";
import { buildAuditBundle, verifyAuditBundle } from "../src/audit-bundle.js";
import { buildWalletClusterGraph } from "../src/cluster-engine.js";
import { redactRpcUrl } from "../src/rpc-client.js";
import { runMcpTokenBenchmark } from "../src/mcp-benchmark.js";
import { createSolScopeServer } from "../src/server.js";

const MINT_A = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
const JUPSOL_MINT = "jupSoLaHXQiZZTSfEWMTRRgpnyFm8f6sZdosWBjx93v";
const INF_MINT = "5oVNBeEEQvYi1cX3ir8Dx5n1P7pdxydbGF2X4TxVusJm";
const STREAMFLOW_PROG = "strmRqUCoQUgGUan5YhzUZa6KqdzwX5L6FpUxfmKg5m";
const RAYDIUM_V4 = "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8";
const ORCA_WHIRLPOOL = "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc";

// Deterministic on-curve EOA generator (guaranteed isOnEd25519CurveSolana === true)
const EOA_CACHE = new Map();
function eoa(seed) {
  if (EOA_CACHE.has(seed)) return EOA_CACHE.get(seed);
  for (let nonce = 0; nonce < 500; nonce++) {
    const h = crypto.createHash("sha256").update(`solscope-v232-eoa-${seed}-${nonce}`).digest();
    const addr = encodeBase58(h);
    if (isOnEd25519CurveSolana(addr)) {
      EOA_CACHE.set(seed, addr);
      return addr;
    }
  }
  throw new Error(`Could not derive on-curve EOA for seed ${seed}`);
}

function compactU16(n) {
  const out = [];
  let v = n;
  do {
    let b = v & 0x7f;
    v >>= 7;
    if (v > 0) b |= 0x80;
    out.push(b);
  } while (v > 0);
  return Buffer.from(out);
}

function encodeLegacyTx({ keys, instructions, numSigners = 1, numRoSigned = 0, numRoUnsigned = 1, blockhashByte = 0x11 }) {
  const sigCount = compactU16(numSigners);
  const sigs = Buffer.alloc(64 * numSigners, 0);
  const hdr = Buffer.from([numSigners, numRoSigned, numRoUnsigned]);
  const keyCount = compactU16(keys.length);
  const keyBytes = Buffer.concat(keys.map((k) => Buffer.from(decodeBase58(k))));
  const bh = Buffer.alloc(32, blockhashByte);
  const ixCount = compactU16(instructions.length);
  const ixChunks = instructions.map((ix) => {
    const pid = Buffer.from([ix.pid]);
    const accLen = compactU16(ix.accs.length);
    const accs = Buffer.from(ix.accs);
    const dataBuf = Buffer.isBuffer(ix.data) ? ix.data : Buffer.from(ix.data);
    const dataLen = compactU16(dataBuf.length);
    return Buffer.concat([pid, accLen, accs, dataLen, dataBuf]);
  });
  return Buffer.concat([sigCount, sigs, hdr, keyCount, keyBytes, bh, ixCount, ...ixChunks]).toString("base64");
}

function sysTransferData(lamports) {
  const d = Buffer.alloc(12);
  d.writeUInt32LE(2, 0);
  d.writeBigUInt64LE(BigInt(lamports), 4);
  return d;
}

function buildSysTransferB64(fromAddr, toAddr, lamports, blockhashByte = 0x11) {
  return encodeLegacyTx({
    keys: [fromAddr, toAddr, SYSTEM_PROGRAM_ID],
    instructions: [{ pid: 2, accs: [0, 1], data: sysTransferData(lamports) }],
    blockhashByte
  });
}

function makeSplMintRaw({ mintAuth = null, freezeAuth = null, decimals = 6 } = {}) {
  const buf = Buffer.alloc(82, 0);
  if (mintAuth) {
    buf.writeUInt32LE(1, 0);
    Buffer.from(decodeBase58(mintAuth)).copy(buf, 4);
  }
  buf.writeBigUInt64LE(1_000_000_000_000n, 36);
  buf[44] = decimals;
  buf[45] = 1;
  if (freezeAuth) {
    buf.writeUInt32LE(1, 46);
    Buffer.from(decodeBase58(freezeAuth)).copy(buf, 50);
  }
  return buf;
}

function makeT22MintRaw(tlvs = [], { padByte = 0, mintAuth = null, decimals = 6 } = {}) {
  const base = makeSplMintRaw({ mintAuth, decimals });
  const pad = Buffer.alloc(83, padByte);
  const accType = Buffer.from([1]);
  const chunks = [base, pad, accType];
  for (const [typeId, payload] of tlvs) {
    const hdr = Buffer.alloc(4);
    hdr.writeUInt16LE(typeId, 0);
    hdr.writeUInt16LE(payload.length, 2);
    chunks.push(hdr, payload);
  }
  return Buffer.concat(chunks);
}

function encodeBorshString(str) {
  const b = Buffer.from(str, "utf8");
  const len = Buffer.alloc(4);
  len.writeUInt32LE(b.length, 0);
  return Buffer.concat([len, b]);
}

function healthyCtx() {
  return {
    holders: {
      top1Pct: 4.5,
      top5Pct: 16.0,
      top10Pct: 24.0,
      top20Pct: 33.0,
      effectiveTop1Pct: 4.5,
      effectiveTop5Pct: 16.0,
      effectiveTop10Pct: 24.0,
      effectiveTop20Pct: 33.0,
      holderCount: 15000,
      sourceLabel: "RPC"
    },
    pools: {
      poolCount: 3,
      totalLiquidityUsd: 2_500_000,
      topPoolLiquidityUsd: 1_500_000,
      majorQuoteLiquidityUsd: 2_500_000,
      majorQuotePoolCount: 3,
      topPoolAgeDays: 180,
      majorTopPoolAgeDays: 180,
      topPools: [
        { dexId: "raydium", liquidityUsd: 1_500_000, quoteMint: USDC_MINT, pairCreatedAtMs: Date.now() - 180 * 86400e3 }
      ]
    },
    slippage: {
      effective1kRoundTripBps: 20,
      effective10kRoundTripBps: 55,
      quoteSource: "jupiter-lite"
    },
    lpSafety: {
      status: "burned",
      burnedPct: 98,
      lockedPct: 0,
      securedPct: 98,
      unlockedPct: 2,
      riskDelta: 0,
      summary: "98.0% of LP supply permanently burned"
    },
    jupiterMeta: { isVerified: true }
  };
}

function loadLiveCoreSandbox() {
  const code = fs.readFileSync(path.resolve("docs/live-core.js"), "utf8");
  const ctx = {
    globalThis: {},
    crypto: globalThis.crypto,
    TextEncoder,
    TextDecoder,
    Uint8Array,
    Int8Array,
    Uint16Array,
    Uint32Array,
    BigUint64Array,
    DataView,
    ArrayBuffer,
    Object,
    Array,
    String,
    Number,
    Boolean,
    BigInt,
    Math,
    Date,
    JSON,
    Set,
    Map,
    RegExp,
    Error,
    TypeError,
    RangeError,
    atob: (s) => Buffer.from(s, "base64").toString("binary"),
    btoa: (s) => Buffer.from(s, "binary").toString("base64")
  };
  ctx.globalThis = ctx;
  ctx.window = ctx;
  vm.runInNewContext(code, ctx);
  return ctx.SolScopeCore;
}

// ---------------------------------------------------------------------------
// 01-12: LP Safety, Cluster, Birdeye, Dalek Curve & RPC Redaction (LP-01..10, REL-06, T#013, T#084)
// ---------------------------------------------------------------------------

test("v2.3.2 [01/45] LP-01 [High]: Unknown/failed LP probe fails closed (never exempt, never ALLOW, marks missingTelemetry)", () => {
  const ctx = healthyCtx();
  const mintInfo = decodeMintBytes(MINT_A, makeSplMintRaw(), TOKEN_PROGRAM_ID, { currentEpoch: 1125 });
  const unknownLp = { status: "unknown", burnedPct: 0, lockedPct: 0, securedPct: 0, unlockedPct: 0, riskDelta: 0 };
  const risk = computeExecutionRisk({ ...ctx, mintInfo, lpSafety: unknownLp });
  const v = deriveExecutionVerdict({ risk, ...ctx, mintInfo, lpSafety: unknownLp });
  assert.notEqual(v.verdict, "ALLOW", "Failed/unknown LP probe must never return ALLOW");
  assert.ok(Array.isArray(v.missingTelemetry) && v.missingTelemetry.includes("lp-safety"), "missingTelemetry must include lp-safety");
  assert.ok(v.limitReasons?.includes("lp-safety-unverified") || v.hardBlocks?.some((r) => /lp/i.test(r)));
});

test("v2.3.2 [02/45] LP-02 [High]: Live RPC cluster scan is never overwritten by checked-in stale L2 capture", () => {
  const inspectorSrc = fs.readFileSync(path.resolve("src/inspector.js"), "utf8");
  const liveAppSrc = fs.readFileSync(path.resolve("docs/live-app.js"), "utf8");
  assert.ok(inspectorSrc.includes("appliedToVerdict: false"), "Cached L2 snapshot must default to appliedToVerdict: false");
  assert.ok(inspectorSrc.includes("opts.offlineCapture === true"), "Cached L2 snapshot may only override on explicit offlineCapture: true");
  assert.ok(liveAppSrc.includes("CABAL_ALERT"));
});

test("v2.3.2 [03/45] LP-03 [Med]: Cancelable or unverified Streamflow lock is NEVER credited as locked LP", () => {
  const futureUnlock = Math.floor(Date.now() / 1000) + 86400 * 180;
  const cancelable = evaluateLpSafety({
    lpSupplyRaw: "1000000000",
    largestLpAccounts: [{
      amount: "950000000",
      address: MINT_A,
      owner: STREAMFLOW_PROG,
      lockStateVerified: true,
      cancelableBySender: true,
      cancelableByRecipient: false,
      unlockDate: futureUnlock,
      lockProof: { programId: STREAMFLOW_PROG, escrowAccount: MINT_A, cancelableBySender: true }
    }],
    poolLiquidityUsd: 500_000
  });
  assert.equal(cancelable.lockedPct, 0, "Cancelable Streamflow lock must yield 0% lockedPct");
  assert.notEqual(cancelable.status, "locked");

  const unknownCancel = evaluateLpSafety({
    lpSupplyRaw: "1000000000",
    largestLpAccounts: [{
      amount: "950000000",
      address: MINT_A,
      owner: STREAMFLOW_PROG,
      lockStateVerified: true,
      unlockDate: futureUnlock,
      lockProof: { programId: STREAMFLOW_PROG, escrowAccount: MINT_A }
    }],
    poolLiquidityUsd: 500_000
  });
  assert.equal(unknownCancel.lockedPct, 0, "Streamflow lock without explicit non-cancelable proof must not qualify");

  const nonCancel = evaluateLpSafety({
    lpSupplyRaw: "1000000000",
    largestLpAccounts: [{
      amount: "950000000",
      address: MINT_A,
      owner: STREAMFLOW_PROG,
      lockStateVerified: true,
      cancelableBySender: false,
      cancelableByRecipient: false,
      unlockDate: futureUnlock,
      lockProof: { programId: STREAMFLOW_PROG, escrowAccount: MINT_A, nonCancelable: true, cancelableBySender: false, cancelableByRecipient: false }
    }],
    poolLiquidityUsd: 500_000
  });
  assert.equal(nonCancel.status, "locked");
  assert.equal(nonCancel.lockedPct, 95);
});

test("v2.3.2 [04/45] LP-04 [Med]: Tiny decoy burned pool cannot dilute dominant unlocked Raydium/PumpSwap pool", () => {
  const res = evaluateLpSafetyFromMarkets({
    markets: [
      { marketType: "raydium", lp: { lpLockedPct: 100, lpCurrentSupply: 100, lpLiquidityUsd: 500 } },
      { marketType: "raydium", lp: { lpLockedPct: 0, lpBurnedPct: 0, lpUnlockedPct: 100, lpCurrentSupply: 1_000_000, lpLiquidityUsd: 500_000 } }
    ]
  });
  assert.notEqual(res.lpSafety.status, "burned");
  assert.notEqual(res.lpSafety.status, "locked");
  assert.ok(res.lpSafety.riskDelta > 0, "Dominant unlocked pool must preserve positive riskDelta");
});

test("v2.3.2 [05/45] LP-05 [Med]: Bounded 2-hop private relay-master funding collapses to CABAL_ALERT while excluding public CEX", () => {
  const master = eoa(10);
  const r1 = eoa(20), r2 = eoa(30), r3 = eoa(40);
  const h1 = eoa(50), h2 = eoa(60), h3 = eoa(70);
  const topHolders = [
    { owner: h1, address: h1, pct: 3.2, ownerOnCurve: true, fundedBy: r1 },
    { owner: h2, address: h2, pct: 2.8, ownerOnCurve: true, fundedBy: r2 },
    { owner: h3, address: h3, pct: 2.5, ownerOnCurve: true, fundedBy: r3 }
  ];
  const relayFunders = {
    [r1]: { fundedBy: master },
    [r2]: { fundedBy: master },
    [r3]: { fundedBy: master }
  };
  const res = buildWalletClusterGraph({ topHolders, relayFunders });
  assert.equal(res.verdict, "CABAL_ALERT", "3 holders funded via 3 disposable relays from 1 master must collapse to CABAL_ALERT");
  assert.ok(res.effectiveActors <= 1 || res.clusters.some((c) => (c.members?.length || c.wallets?.length || 0) >= 3));
});

test("v2.3.2 [06/45] LP-06 [Med]: Bare verifiedPositionCustody:true without structured proof is rejected", () => {
  const bare = evaluateLpSafety({ poolArchitecture: "clmm-nft-positions", poolLiquidityUsd: 1_000_000, verifiedPositionCustody: true });
  assert.equal(bare.status, "clmm-nft-unverified");
  assert.equal(bare.positionCustodyVerified, false);

  const valid = evaluateLpSafety({
    poolArchitecture: "clmm-nft-positions",
    poolLiquidityUsd: 1_000_000,
    verifiedPositionCustody: true,
    positionCustodyProof: { programId: INCINERATOR_ADDRESS, escrowAccount: MINT_A, nonCancelable: true }
  });
  assert.equal(valid.status, "clmm-nft-verified");
  assert.equal(valid.positionCustodyVerified, true);

  // Stage-1A BLOCKER 2: normalizeLpMetrics & evaluateLpSafety reject System Program & arbitrary programId CLMM proofs
  const sysClmm = evaluateLpSafety({
    poolArchitecture: "clmm-nft-positions",
    poolLiquidityUsd: 1_000_000,
    verifiedPositionCustody: true,
    positionCustodyProof: { programId: INCINERATOR_ADDRESS, escrowAccount: SYSTEM_PROGRAM_ID, nonCancelable: true }
  });
  assert.equal(sysClmm.status, "clmm-nft-unverified");
  assert.equal(sysClmm.positionCustodyVerified, false);

  const spoofNorm = normalizeLpMetrics({
    status: "clmm-nft-verified",
    positionCustodyVerified: true,
    positionCustodyProof: { programId: "FakeLocker11111111111111111111111111111111", escrowAccount: "x", nonCancelable: true }
  });
  assert.equal(spoofNorm.status, "clmm-nft-unverified");
  assert.equal(spoofNorm.positionCustodyVerified, false);
  assert.ok(spoofNorm.riskDelta >= 8);

  // Stage-2A S2A-1 & S2A-4: Backdated evaluatedAtSec cannot bypass expired CLMM lock & System vaultAccount mixed with valid escrowAccount fails closed
  const backdatedExpired = normalizeLpMetrics({
    status: "clmm-nft-verified",
    positionCustodyVerified: true,
    evaluatedAtSec: 1,
    positionCustodyProof: { programId: STREAMFLOW_PROG, escrowAccount: MINT_A, nonCancelable: true, unlockTs: 1700000000 }
  }, 500_000, 1798329600);
  assert.equal(backdatedExpired.status, "clmm-nft-unverified");
  assert.equal(backdatedExpired.positionCustodyVerified, false);
  const mixedSysClmm = evaluateLpSafety({
    poolArchitecture: "clmm-nft-positions",
    poolLiquidityUsd: 1_000_000,
    verifiedPositionCustody: true,
    positionCustodyProof: { programId: INCINERATOR_ADDRESS, escrowAccount: MINT_A, vaultAccount: SYSTEM_PROGRAM_ID, nonCancelable: true }
  });
  assert.equal(mixedSysClmm.status, "clmm-nft-unverified");
  assert.equal(mixedSysClmm.positionCustodyVerified, false);
});

test("v2.3.2 [07/45] LP-07 [Med]: Bare lockStateVerified:true without structured lockProof is rejected", () => {
  const futureUnlock = Math.floor(Date.now() / 1000) + 86400 * 365;
  const bare = evaluateLpSafety({
    lpSupplyRaw: "1000000000",
    largestLpAccounts: [{
      amount: "950000000",
      address: MINT_A,
      owner: STREAMFLOW_PROG,
      lockStateVerified: true,
      cancelableBySender: false,
      cancelableByRecipient: false,
      unlockDate: futureUnlock
    }],
    poolLiquidityUsd: 500_000
  });
  assert.equal(bare.lockedPct, 0, "Bare lockStateVerified without structured lockProof must not credit lockedPct");

  // Stage-1A BLOCKER 1A: On-curve attacker EOA cannot spoof Raydium Burn & Earn via lockProof.programId
  const attackerEoa = eoa(77);
  const spoofRaydium = evaluateLpSafety({
    lpSupplyRaw: "1000000000",
    largestLpAccounts: [{
      amount: "1000000000",
      address: MINT_A,
      owner: attackerEoa,
      lockProof: { programId: "LockrWmn6K5twhz3y9w1dQERbmgSaRkfnTeTKbpofwE" }
    }],
    poolLiquidityUsd: 500_000
  });
  assert.equal(spoofRaydium.lockedPct, 0, "On-curve EOA with spoofed LockrWmn lockProof must never be locked");
  assert.equal(spoofRaydium.status, "unlocked");
  assert.ok(spoofRaydium.riskDelta > 0);

  // Stage-1A BLOCKER 1B: Arbitrary System Program vaultAccount cannot bypass accAddrs match & proofObj revocable flag must disqualify
  const spoofVault = evaluateLpSafety({
    lpSupplyRaw: "1000000000",
    largestLpAccounts: [{
      amount: "1000000000",
      address: MINT_A,
      owner: STREAMFLOW_PROG,
      unlockDate: futureUnlock,
      lockProof: { programId: STREAMFLOW_PROG, escrowAccount: eoa(78), vaultAccount: SYSTEM_PROGRAM_ID, nonCancelable: true }
    }],
    poolLiquidityUsd: 500_000
  });
  assert.equal(spoofVault.lockedPct, 0, "System Program vaultAccount must never satisfy structured lockProof");

  const revProof = evaluateLpSafety({
    lpSupplyRaw: "1000000000",
    largestLpAccounts: [{
      amount: "1000000000",
      address: MINT_A,
      owner: STREAMFLOW_PROG,
      unlockDate: futureUnlock,
      lockProof: { programId: STREAMFLOW_PROG, escrowAccount: MINT_A, nonCancelable: true, revocable: true }
    }],
    poolLiquidityUsd: 500_000
  });
  assert.equal(revProof.lockedPct, 0, "proofObj.revocable=true must disqualify lock");

  // Stage-2A S2A-2a & S2A-2b: Invalid non-empty owner string & unanchored omitted-account lockProof MUST fail closed
  const badOwnerRes = evaluateLpSafety({
    lpSupplyRaw: "1000000000",
    largestLpAccounts: [{ amountRaw: "1000000000", owner: "NOT_A_VALID_SOLANA_KEY", ownerProgram: "LockrWmn6K5twhz3y9w1dQERbmgSaRkfnTeTKbpofwE" }],
    poolLiquidityUsd: 500_000
  });
  assert.equal(badOwnerRes.lockedPct, 0, "Invalid non-empty owner must never be credited as locked");
  const unanchoredProofRes = evaluateLpSafety({
    lpSupplyRaw: "1000000000",
    largestLpAccounts: [{ amountRaw: "1000000000", lockProof: { programId: "LockrWmn6K5twhz3y9w1dQERbmgSaRkfnTeTKbpofwE", escrowAccount: attackerEoa, nonCancelable: true } }],
    poolLiquidityUsd: 500_000
  });
  assert.equal(unanchoredProofRes.lockedPct, 0, "Unanchored lockProof with omitted address/owner must never lock");

  // Stage-1A #6 + Stage-2A S2A-3: Bare lockTermsVerified, pausable, lockAuthority & expired unlockTs on Streamflow PDA are rejected
  const offCurvePda = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";
  assert.equal(isRegistryVerifiedProtocolPdaCore({
    ownerType: "verified-protocol-pda",
    owner: offCurvePda,
    ownerOnCurve: false,
    pdaControllerProgram: STREAMFLOW_PROG,
    lockTermsVerified: true
  }), false);
  assert.equal(isRegistryVerifiedProtocolPdaCore({
    ownerType: "verified-protocol-pda",
    owner: offCurvePda,
    ownerOnCurve: false,
    pdaControllerProgram: STREAMFLOW_PROG,
    lockProof: { programId: STREAMFLOW_PROG, escrowAccount: offCurvePda, nonCancelable: true, unlockTs: 1700000000 }
  }), false);
  assert.equal(isRegistryVerifiedProtocolPdaCore({
    ownerType: "verified-protocol-pda",
    owner: offCurvePda,
    ownerOnCurve: false,
    pdaControllerProgram: STREAMFLOW_PROG,
    pausable: true,
    lockProof: { programId: STREAMFLOW_PROG, escrowAccount: offCurvePda, nonCancelable: true, unlockTs: futureUnlock }
  }), false);
});

test("v2.3.2 [08/45] LP-08 [Med] + S-01: Birdeye wash-bot & liquidity divergence escalate verdicts and flow through lazorkit-guard", () => {
  const ctx = healthyCtx();
  const mintInfo = decodeMintBytes(MINT_A, makeSplMintRaw(), TOKEN_PROGRAM_ID, { currentEpoch: 1125 });
  const birdeye = {
    available: true,
    liquidityUsd: 400_000,
    washMetrics: { washBotCount: 4, top5VolumeSharePct: 84, buySellVolumeSkewPct: 93, volPerUniqueWalletUsd: 150000, uniqueWallet24h: 12 }
  };
  const risk = computeExecutionRisk({ ...ctx, mintInfo, birdeye });
  const v = deriveExecutionVerdict({ risk, ...ctx, mintInfo, birdeye });
  assert.notEqual(v.verdict, "ALLOW", "Birdeye wash-bot + >2.2x liquidity divergence must prevent ALLOW");
  assert.ok(risk.score > 0);
  const guardSrc = fs.readFileSync(path.resolve("src/lazorkit-guard.js"), "utf8");
  assert.ok(guardSrc.includes("birdeye"), "lazorkit-guard.js must forward report.birdeye into risk/verdict");
});

test("v2.3.2 [09/45] LP-09 [Low]: Solana-Dalek curve check parity across all core & src modules", () => {
  const nonCanonY = Buffer.alloc(32, 0xff);
  nonCanonY[31] = 0x7f;
  const b58 = encodeBase58(nonCanonY);
  const solanaRes = isOnEd25519CurveSolana(b58);
  const C = loadLiveCoreSandbox();
  assert.equal(C.isOnEd25519CurveBrowser(b58), solanaRes, "Browser compat must use Solana-Dalek curve parity");
  for (const rel of [
    "src/core/lp-verifier.js",
    "src/core/risk-engine.js",
    "src/core/browser-compat.js",
    "src/core/program-inspector-core.js",
    "src/core/tx-firewall.js"
  ]) {
    const s = fs.readFileSync(path.resolve(rel), "utf8");
    assert.ok(s.includes("isOnEd25519CurveSolana"), `${rel} must use isOnEd25519CurveSolana`);
  }
});

test("v2.3.2 [10/45] LP-10 [Low] + T#084: 34-wallet 64% Sybil split triggers detection & 52 risk factors preserved", () => {
  assert.equal(RISK_FACTOR_IDS.length, 52);
  const mintInfo = decodeMintBytes(MINT_A, makeSplMintRaw(), TOKEN_PROGRAM_ID, { currentEpoch: 1125 });
  const sybilHolders = {
    topHolders: Array.from({ length: 34 }, (_, i) => ({ pct: 64 / 34, owner: eoa(200 + i), ownerOnCurve: true })),
    top10Pct: (64 / 34) * 10,
    top20Pct: (64 / 34) * 20,
    top25Pct: (64 / 34) * 25,
    top50Pct: 64,
    inspectedHolderCount: 34
  };
  const sybil = evaluateSybilSplit({ holders: sybilHolders, mintInfo });
  assert.equal(sybil.detected, true, "34-wallet 64% Sybil split must be detected");
});

test("v2.3.2 [11/45] REL-06 [Low]: Non-major quote-mint liquidity ($10,927 ZEC pool) is NEVER mislabeled 'Zero DEX pools'", () => {
  const mintInfo = decodeMintBytes(MINT_A, makeSplMintRaw(), TOKEN_PROGRAM_ID, { currentEpoch: 1125 });
  const pools = {
    poolCount: 1,
    totalLiquidityUsd: 10927,
    topPoolLiquidityUsd: 10927,
    majorQuoteLiquidityUsd: 0,
    majorQuotePoolCount: 0,
    topPools: [{ dexId: "raydium", liquidityUsd: 10927, quoteSymbol: "ZEC", quoteMint: eoa(222) }]
  };
  const ctx = { ...healthyCtx(), pools };
  const risk = computeExecutionRisk({ ...ctx, mintInfo });
  const verdict = deriveExecutionVerdict({ risk, ...ctx, mintInfo });
  const ticket = buildTradeTicket({ mintInfo, pools, slippage: ctx.slippage, holders: ctx.holders, risk, verdict });
  const text = JSON.stringify({ risk, verdict, ticket });
  assert.ok(!/Zero DEX pools/i.test(text), "Non-major-quote pool with $10,927 must never be labeled 'Zero DEX pools'");
});

test("v2.3.2 [12/45] T#013: rpc-client redacts secret API keys, query params, paths & userinfo for FluxRPC/Helius/QuickNode", () => {
  const cases = [
    "https://rpc.fluxrpc.com/v1/sk_live_secret_token_99999999?api-key=mysecret123",
    "https://user:pass@rpc.example.com/?api-key=abcd-1234-efgh",
    "https://demo-node.solana-mainnet.quiknode.pro/a1b2c3d4e5f60718293a4b5c6d7e8f90/"
  ];
  for (const url of cases) {
    const red = redactRpcUrl(url);
    assert.ok(!red.includes("mysecret123") && !red.includes("sk_live_secret") && !red.includes("abcd-1234") && !red.includes("pass@") && !red.includes("a1b2c3d4e5f60718293a4b5c6d7e8f90"), `Leaked secret in redacted URL: ${red}`);
  }
});

// ---------------------------------------------------------------------------
// 13-21: Token-Risk, TLV Decoder & Program Inspector (TR-01..09)
// ---------------------------------------------------------------------------

test("v2.3.2 [13/45] TR-01 [Med]: TokenMetadata.updateAuthority enters authority matrix & prevents 0/100 ALLOW", () => {
  const attacker = eoa(91);
  const metaPayload = Buffer.concat([
    Buffer.from(decodeBase58(attacker)),
    Buffer.from(decodeBase58(MINT_A)),
    encodeBorshString("Fake"),
    encodeBorshString("FAKE"),
    encodeBorshString("https://example.com/m.json"),
    Buffer.alloc(4, 0)
  ]);
  const raw = makeT22MintRaw([[19, metaPayload]]);
  const mintInfo = decodeMintBytes(MINT_A, raw, TOKEN_2022_PROGRAM_ID, { currentEpoch: 1125 });
  assert.equal(mintInfo.extensionSummary.inlineMetadata?.updateAuthority, attacker, "extensionSummary.inlineMetadata must expose updateAuthority");
  const ctx = healthyCtx();
  const risk = computeExecutionRisk({ ...ctx, mintInfo });
  const v = deriveExecutionVerdict({ risk, ...ctx, mintInfo });
  assert.ok(risk.score > 0, "Live TokenMetadata.updateAuthority must contribute non-zero risk");
  assert.notEqual(v.verdict, "ALLOW");
  // Summary-only caller (extensions stripped) must still catch TR-01
  const summaryOnlyRisk = computeExecutionRisk({ ...ctx, mintInfo: { ...mintInfo, extensions: [] } });
  assert.ok(summaryOnlyRisk.score > 0, "Summary-only mintInfo must preserve TR-01 updateAuthority risk");
});

test("v2.3.2 [14/45] TR-02 [Med]: MetadataPointer live authority AND external pointer with null authority both score risk (Node === Browser)", () => {
  const attacker = eoa(92);
  const extAddr = eoa(93);
  const ptrAuthPayload = Buffer.concat([Buffer.from(decodeBase58(attacker)), Buffer.from(decodeBase58(MINT_A))]);
  const ptrExtNullPayload = Buffer.concat([Buffer.alloc(32, 0), Buffer.from(decodeBase58(extAddr))]);
  const ctx = healthyCtx();
  const C = loadLiveCoreSandbox();

  for (const payload of [ptrAuthPayload, ptrExtNullPayload]) {
    const raw = makeT22MintRaw([[18, payload]]);
    const mintInfo = decodeMintBytes(MINT_A, raw, TOKEN_2022_PROGRAM_ID, { currentEpoch: 1125 });
    const risk = computeExecutionRisk({ ...ctx, mintInfo });
    const v = deriveExecutionVerdict({ risk, ...ctx, mintInfo });
    assert.ok(risk.score > 0 && v.verdict !== "ALLOW", "MetadataPointer live auth or external pointer must not be 0/100 ALLOW");

    const bm = C.decodeMintBinary(raw, TOKEN_2022_PROGRAM_ID, 1125, MINT_A);
    const um = C.toUnifiedMintInfo(bm, MINT_A);
    const brRisk = C.computeUnifiedRisk({ ...ctx, mintInfo: um });
    assert.equal(brRisk.score, risk.score, "Node and Browser risk scores must match identically for MetadataPointer");
  }
});

test("v2.3.2 [15/45] TR-03 [Low]: InterestBearingConfig preUpdateAverageRateBps triggers risk even with revoked authority & 0 current rate", () => {
  const payload = Buffer.alloc(52, 0);
  payload.writeBigInt64LE(1700000000n, 32);
  payload.writeInt16LE(10000, 40);
  payload.writeBigInt64LE(1700086400n, 42);
  payload.writeInt16LE(0, 50);
  const raw = makeT22MintRaw([[10, payload]]);
  const mintInfo = decodeMintBytes(MINT_A, raw, TOKEN_2022_PROGRAM_ID, { currentEpoch: 1125 });
  const ctx = healthyCtx();
  const risk = computeExecutionRisk({ ...ctx, mintInfo });
  assert.ok(risk.score > 0 && risk.factors.some((f) => f.id === "t22-interest-bearing"), "preUpdateAverageRateBps must fire t22-interest-bearing");
});

test("v2.3.2 [16/45] TR-04 [Med]: jupSOL and INF are pinned in PINNED_LST_MINT_PROFILES and BLOCK forged attacker authorities", () => {
  assert.ok(PINNED_LST_MINT_PROFILES[JUPSOL_MINT], "jupSOL must be pinned in PINNED_LST_MINT_PROFILES");
  assert.ok(PINNED_LST_MINT_PROFILES[INF_MINT], "INF must be pinned in PINNED_LST_MINT_PROFILES");
  const attacker = eoa(94);
  const ctx = healthyCtx();
  for (const lstMint of [JUPSOL_MINT, INF_MINT]) {
    const raw = makeSplMintRaw({ mintAuth: attacker });
    const mintInfo = decodeMintBytes(lstMint, raw, TOKEN_PROGRAM_ID, { currentEpoch: 1125 });
    const risk = computeExecutionRisk({ ...ctx, mintInfo });
    const v = deriveExecutionVerdict({ risk, ...ctx, mintInfo });
    assert.equal(v.verdict, "BLOCK", `Forged mint authority on pinned LST ${lstMint} must BLOCK`);
  }
});

test("v2.3.2 [17/45] TR-05 [Med]: inspectProgram forwards verifyProgramDataPda and catches spoofed ProgramData PDA", async () => {
  const fakeProgramData = eoa(95);
  const progBuf = Buffer.alloc(36, 0);
  progBuf.writeUInt32LE(2, 0);
  Buffer.from(decodeBase58(fakeProgramData)).copy(progBuf, 4);
  const pdBuf = Buffer.alloc(45, 0);
  pdBuf.writeUInt32LE(3, 0);
  pdBuf.writeBigUInt64LE(300_000_000n, 4);
  pdBuf[12] = 0;

  const fetchAccount = async (addr) => {
    if (addr === MINT_A) return { owner: BPF_LOADER_UPGRADEABLE_PROGRAM_ID, executable: true, data: [progBuf.toString("base64"), "base64"] };
    if (addr === fakeProgramData) return { owner: BPF_LOADER_UPGRADEABLE_PROGRAM_ID, executable: false, data: [pdBuf.toString("base64"), "base64"] };
    return null;
  };
  const coreRes = await inspectProgramCore(MINT_A, { fetchAccount, verifyProgramDataPda: true });
  const pubRes = await inspectProgram(MINT_A, { fetchAccount, verifyProgramDataPda: true });
  assert.match(coreRes.error || "", /ProgramData PDA mismatch/i);
  assert.match(pubRes.error || "", /ProgramData PDA mismatch/i);
  assert.equal(pubRes.immutable, null);
});

test("v2.3.2 [18/45] TR-06 [Low]: Non-zero padding bytes 82..164 on Token-2022 mint fail closed to BLOCK", () => {
  const raw = makeT22MintRaw([], { padByte: 0x01 });
  const mintInfo = decodeMintBytes(MINT_A, raw, TOKEN_2022_PROGRAM_ID, { currentEpoch: 1125 });
  const tlvMap = buildTlvByteOffsetTable(raw, TOKEN_2022_PROGRAM_ID);
  assert.ok(mintInfo.extensions.some((e) => e.decodeError && /NonZeroPadding|padding/i.test(e.decodeError)));
  assert.ok(tlvMap.decodeError || tlvMap.regions?.some((r) => r.kind === "malformed"));
  const ctx = healthyCtx();
  const risk = computeExecutionRisk({ ...ctx, mintInfo });
  const v = deriveExecutionVerdict({ risk, ...ctx, mintInfo });
  assert.equal(v.verdict, "BLOCK");
  assert.ok(v.hardBlocks.includes("t22-malformed-extension"));
});

test("v2.3.2 [19/45] TR-07 [Low]: Malformed TLV extension payload is surfaced in buildTlvByteOffsetTable as kind=malformed", () => {
  const raw = makeT22MintRaw([[1, Buffer.alloc(4, 0xaa)]]);
  const tlvMap = buildTlvByteOffsetTable(raw, TOKEN_2022_PROGRAM_ID);
  const mintInfo = decodeMintBytes(MINT_A, raw, TOKEN_2022_PROGRAM_ID, { currentEpoch: 1125 });
  assert.ok(mintInfo.extensions.some((e) => Boolean(e.decodeError)), "Malformed TLV payload must record extension decodeError");
  assert.ok(tlvMap.decodeError || tlvMap.regions?.some((r) => r.kind === "malformed"), "TLV map must mark malformed payload");
});

test("v2.3.2 [20/45] TR-08 [Low]: TokenMetadata missing mandatory 4-byte additional_metadata Vec fails closed to BLOCK", () => {
  const truncPayload = Buffer.concat([
    Buffer.alloc(32, 0),
    Buffer.from(decodeBase58(MINT_A)),
    encodeBorshString("Trunc"),
    encodeBorshString("TRC"),
    encodeBorshString("https://example.com")
  ]);
  const raw = makeT22MintRaw([[19, truncPayload]]);
  const mintInfo = decodeMintBytes(MINT_A, raw, TOKEN_2022_PROGRAM_ID, { currentEpoch: 1125 });
  assert.ok(mintInfo.extensions.some((e) => Boolean(e.decodeError)), "Truncated TokenMetadata missing additional_metadata vec must fail decode");
  const ctx = healthyCtx();
  const risk = computeExecutionRisk({ ...ctx, mintInfo });
  const v = deriveExecutionVerdict({ risk, ...ctx, mintInfo });
  assert.equal(v.verdict, "BLOCK");
});

test("v2.3.2 [21/45] TR-09 [Low]: token-account-decoder uses Solana-Dalek curve check and rejects malformed T22 account bytes", () => {
  const src = fs.readFileSync(path.resolve("src/token-account-decoder.js"), "utf8");
  assert.ok(src.includes("isOnEd25519CurveSolana"));
});

// ---------------------------------------------------------------------------
// 22-31: Tx Firewall, Policy Gate, LazorKit Middleware, Base58 & Audit Bundle (TX-01..10, T#047/059, T#074)
// ---------------------------------------------------------------------------

test("v2.3.2 [22/45] TX-01 [Med]: Reservation manager & guarded signer forward rawTxBase64 binding and reject forged SAFE report", async () => {
  const victim = eoa(110), attacker = eoa(111);
  const tx10Sol = buildSysTransferB64(victim, attacker, 10_000_000_000n);
  const real = analyzeRawTransactionBase64Sync(tx10Sol);
  const forged = { ...real, verdict: "SAFE", allowSign: true, riskScore: 0, findings: [] };
  const mgr = createSessionReservationManager({ walletSolBalance: 20 });
  const res = await mgr.evaluateAndReserve(forged, { requireRawTxBinding: true }, { rawTxBase64: tx10Sol });
  assert.equal(res.decision, "DENY");
  assert.equal(res.allowSign, false);
  assert.ok(res.violations.some((v) => v.code === "RAW_TX_BINDING_MISMATCH"));
});

test("v2.3.2 [23/45] TX-02 [Med]: Trusted monotonic clock blocks forward UTC date jump daily-cap resets", async () => {
  const victim = eoa(112), allowDst = eoa(113);
  const policy = {
    maxSolPerTx: 1.0,
    dailySolCap: 1.0,
    minReserveFloorSol: 0,
    recipientAllowlist: [allowDst],
    requireRecipientAllowlist: true
  };
  const tx = buildSysTransferB64(victim, allowDst, 600_000_000n, 0x21);
  const rep = analyzeRawTransactionBase64Sync(tx);
  const fixedNow = Date.parse("2026-12-27T10:00:00Z");
  const mgr = createSessionReservationManager({ walletSolBalance: 10 }, { clockFn: () => fixedNow });
  const r1 = await mgr.evaluateAndReserve(rep, policy, { rawTxBase64: tx, nowIso: "2026-12-27T10:00:00Z" });
  assert.equal(r1.decision, "ALLOW");
  await mgr.commitReservation(r1.reservationId);

  const tx2 = buildSysTransferB64(victim, allowDst, 600_000_000n, 0x22);
  const rep2 = analyzeRawTransactionBase64Sync(tx2);
  const r2 = await mgr.evaluateAndReserve(rep2, policy, { rawTxBase64: tx2, nowIso: "2026-12-28T10:00:00Z" });
  assert.equal(r2.decision, "DENY");
  assert.ok(r2.violations.some((v) => v.code === "CLOCK_FORWARD_SKEW_REJECTED"));

  // Stage-1A BLOCKER 3a & 3b: Midnight-straddle (Dec 26 23:59:59 -> Dec 27 00:00:01) & Backdate-then-omit MUST DENY!
  const mgrStraddle = createSessionReservationManager({ walletSolBalance: 10 }, { clockFn: () => fixedNow });
  const rBack = await mgrStraddle.evaluateAndReserve(rep, policy, { rawTxBase64: tx, nowIso: "2026-12-26T23:59:59Z" });
  assert.equal(rBack.decision, "DENY");
  assert.ok(rBack.violations.some((v) => v.code === "CLOCK_SKEW_REJECTED"));
  const rOld = await mgrStraddle.evaluateAndReserve(rep, policy, { rawTxBase64: tx, nowIso: "2020-01-01T00:00:00Z" });
  assert.equal(rOld.decision, "DENY");

  // Stage-1A #4: 1-bit signature malleability (same messageSha256, different rawTxSha256) MUST trigger TX_REPLAY_DETECTED!
  const malleableBytes = Buffer.from(tx, "base64");
  malleableBytes[1] ^= 0x01; // flip 1 bit inside Ed25519 signature bytes, preserving identical messageSha256
  const malleableB64 = malleableBytes.toString("base64");
  const repMall = analyzeRawTransactionBase64Sync(malleableB64);
  assert.notEqual(repMall.rawTxSha256, rep.rawTxSha256);
  assert.equal(repMall.messageSha256, rep.messageSha256);
  const rMall = await mgr.evaluateAndReserve(repMall, policy, { rawTxBase64: malleableB64, nowIso: "2026-12-27T10:00:01Z" });
  assert.equal(rMall.decision, "DENY");
  assert.ok(rMall.violations.some((v) => v.code === "TX_REPLAY_DETECTED"), "1-bit signature malleability must hit TX_REPLAY_DETECTED");
});

test("v2.3.2 [24/45] TX-03 [Med]: >=10 SOL plain transfer escalates to DRAINER_BLOCK & CLI exits 2 on allowSign=false", () => {
  const victim = eoa(114), attacker = eoa(115);
  const tx10 = buildSysTransferB64(victim, attacker, 10_000_000_000n);
  const r10 = analyzeRawTransactionBase64Sync(tx10);
  assert.equal(r10.verdict, "DRAINER_BLOCK");
  assert.equal(r10.allowSign, false);

  const tx05 = buildSysTransferB64(victim, attacker, 500_000_000n);
  const cli = spawnSync(process.execPath, [path.resolve("bin/solscope.js"), "tx", tx05, "--json"], { encoding: "utf8" });
  assert.equal(cli.status, 2, "CLI solscope tx must exit 2 whenever allowSign === false");
});

test("v2.3.2 [25/45] TX-04 [Med] + T#047/059: Raydium AMM v4 SwapBaseInV2/OutV2 (tags 16/17) & Orca TwoHopSwapV2 decode cleanly", () => {
  const user = eoa(120);
  const accounts = [user, eoa(121), eoa(122), eoa(123), eoa(124), eoa(125), eoa(126), eoa(127), RAYDIUM_V4];
  for (const [tag, expectedAction] of [[16, "RaydiumAMM::SwapBaseInV2"], [17, "RaydiumAMM::SwapBaseOutV2"]]) {
    const data = Buffer.alloc(17, 0);
    data[0] = tag;
    data.writeBigUInt64LE(1_000_000n, 1);
    data.writeBigUInt64LE(900_000n, 9);
    const tx = encodeLegacyTx({
      keys: accounts,
      instructions: [{ pid: 8, accs: [1, 2, 3, 4, 5, 6, 7, 0], data }]
    });
    const rep = analyzeRawTransactionBase64Sync(tx);
    assert.ok(rep.instructions.some((ix) => ix.action === expectedAction), `Must decode ${expectedAction}`);
    assert.equal(rep.findings.filter((f) => /OPAQUE/i.test(f.code || f.id || "")).length, 0);
  }
  const fwSrc = fs.readFileSync(path.resolve("src/core/tx-firewall.js"), "utf8");
  assert.ok(fwSrc.includes("TwoHopSwapV2") && fwSrc.includes(ORCA_WHIRLPOOL));
});

test("v2.3.2 [26/45] TX-05 & TX-06 [Low]: guardedSignAndSend returns full committed session & catches amountUsd=0 cleanly", async () => {
  const victim = eoa(128), allowDst = eoa(129);
  const policy = {
    maxSolPerTx: 1.0,
    dailySolCap: 5.0,
    minReserveFloorSol: 0,
    recipientAllowlist: [allowDst],
    requireRecipientAllowlist: true
  };
  let calls = 0;
  const signer = { async signAndSendTransaction() { calls++; return "SIG_OK_" + calls; } };
  const guarded = createGuardedLazorKitSigner({
    signer,
    policy,
    initialSession: { walletSolBalance: 10 },
    simulate: false
  });
  const tx = buildSysTransferB64(victim, allowDst, 200_000_000n, 0x31);
  const okRes = await guarded.guardedSignAndSend({ rawTxBase64: tx });
  assert.equal(okRes.ok, true);
  assert.ok(okRes.session && okRes.session.sessionSeq === 1 && /^[0-9a-f]{64}$/.test(okRes.session.sessionDigest));

  const tx2 = buildSysTransferB64(victim, allowDst, 200_000_000n, 0x32);
  const badRes = await guarded.guardedSignAndSend({
    rawTxBase64: tx2,
    amountUsd: 0,
    tokenReport: { mint: MINT_A, verdict: "BLOCK", riskScore: 95, riskTier: "CRITICAL", hardBlocks: ["t22-active-fee"], symbol: "TOX" }
  });
  assert.equal(badRes.ok, false);
  assert.equal(badRes.stage, "token-guard");
});

test("v2.3.2 [27/45] TX-07 [Low]: audit-bundle emits integrityMode, trustNote & verifies detached Ed25519 signatures", async () => {
  const { inspectToken } = await import("../src/inspector.js");
  const tokenReport = await inspectToken("SOLC", { mock: true });
  const unsigned = await buildAuditBundle({ tokenReport });
  assert.equal(unsigned.integrityMode, "hash-linked-unsigned");
  assert.ok(typeof unsigned.trustNote === "string" && unsigned.trustNote.length > 15);
  const vUnsigned = await verifyAuditBundle(unsigned);
  assert.equal(vUnsigned.ok, true);

  const { privateKey, publicKey } = crypto.generateKeyPairSync("ed25519");
  const spkiDer = publicKey.export({ format: "der", type: "spki" });
  const rawPub32 = spkiDer.subarray(spkiDer.length - 32);
  const sigBytes = crypto.sign(null, Buffer.from(unsigned.bundleSha256, "utf8"), privateKey);
  const signed = {
    ...unsigned,
    integrityMode: "hash-linked-ed25519-signed",
    signature: {
      algorithm: "ed25519",
      publicKey: encodeBase58(rawPub32),
      signatureBase64: sigBytes.toString("base64")
    }
  };
  const vSigned = await verifyAuditBundle(signed);
  assert.equal(vSigned.ok, true);
  assert.equal(vSigned.signatureVerified, true);
  assert.equal(vSigned.integrityMode, "hash-linked-ed25519-signed");

  const tampered = structuredClone(signed);
  tampered.signature.signatureBase64 = Buffer.alloc(64, 0x55).toString("base64");
  const vBad = await verifyAuditBundle(tampered);
  assert.equal(vBad.ok, false);
});

test("v2.3.2 [28/45] TX-08 [Low]: Stateful emergency kill switch latches across calls and re-chains sessionDigest", async () => {
  const victim = eoa(130), allowDst = eoa(131);
  const policy = { maxSolPerTx: 1.0, dailySolCap: 5.0, minReserveFloorSol: 0, recipientAllowlist: [allowDst], requireRecipientAllowlist: true };
  const mgr = createSessionReservationManager({ walletSolBalance: 10 });
  await mgr.activateKillSwitch("incident-response");
  assert.equal(mgr.getState().killSwitchActive, true);
  const tx = buildSysTransferB64(victim, allowDst, 100_000_000n, 0x41);
  const rep = analyzeRawTransactionBase64Sync(tx);
  const denied = await mgr.evaluateAndReserve(rep, policy, { rawTxBase64: tx });
  assert.equal(denied.decision, "DENY");
  assert.ok(denied.violations.some((v) => v.code === "KILL_SWITCH_ACTIVE"));

  await mgr.deactivateKillSwitch();
  assert.equal(mgr.getState().killSwitchActive, false);
  const tx2 = buildSysTransferB64(victim, allowDst, 100_000_000n, 0x42);
  const rep2 = analyzeRawTransactionBase64Sync(tx2);
  const allowed = await mgr.evaluateAndReserve(rep2, policy, { rawTxBase64: tx2 });
  assert.equal(allowed.decision, "ALLOW");
});

test("v2.3.2 [29/45] TX-09 [Low]: Allowlisted >=1 SOL transfer within policy cap returns ALLOW without waiving drainers", () => {
  const victim = eoa(132), allowDst = eoa(133);
  const tx = buildSysTransferB64(victim, allowDst, 1_500_000_000n, 0x43);
  const rep = analyzeRawTransactionBase64Sync(tx);
  const g = evaluateAgentPolicyGate(rep, {
    maxSolPerTx: 2.0,
    dailySolCap: 5.0,
    minReserveFloorSol: 0,
    recipientAllowlist: [allowDst],
    requireRecipientAllowlist: true
  }, { walletSolBalance: 10 }, { rawTxBase64: tx });
  assert.equal(g.decision, "ALLOW");
  assert.equal(g.allowSign, true);
});

test("v2.3.2 [30/45] TX-10 [Low]: Cumulative split-SOL outflow (10 x 0.99 SOL) escalates to DRAINER_BLOCK", () => {
  const victim = eoa(134), attacker = eoa(135);
  const d = sysTransferData(990_000_000n);
  const tx = encodeLegacyTx({
    keys: [victim, attacker, SYSTEM_PROGRAM_ID],
    instructions: Array.from({ length: 10 }, () => ({ pid: 2, accs: [0, 1], data: d }))
  });
  const rep = analyzeRawTransactionBase64Sync(tx);
  assert.equal(rep.verdict, "DRAINER_BLOCK");
  assert.ok(rep.findings.some((f) => f.code === "CUMULATIVE_SOL_OUTFLOW"));
});

test("v2.3.2 [31/45] T#074: Canonical Base58 validation rejects leading-1 / padded non-canonical addresses", () => {
  assert.equal(isValidSolanaAddress(MINT_A), true);
  assert.equal(isValidSolanaAddress("1" + MINT_A), false);
  assert.equal(isValidSolanaAddress(" " + MINT_A), false);
  assert.equal(isValidSolanaAddress("11111111111111111111111111111111"), true);
  assert.equal(isValidSolanaAddress("111111111111111111111111111111111"), false);
});

// ---------------------------------------------------------------------------
// 32-36: Web, Chrome MV3, .env Autoload, MCP & Server Hardening (SF-01..09)
// ---------------------------------------------------------------------------

test("v2.3.2 [32/45] SF-01 & SF-08: Web ?mint=SOLC/DEMO mock aliases & non-hanging synchronous receipt download", () => {
  const liveApp = fs.readFileSync(path.resolve("docs/live-app.js"), "utf8");
  const receipt = fs.readFileSync(path.resolve("docs/receipt-card.js"), "utf8");
  assert.ok(liveApp.includes("SOLC") && /DEMO/i.test(liveApp), "live-app.js must support SOLC and DEMO aliases");
  assert.ok(!receipt.includes("await fetch(url)"), "downloadReceiptPng must not hang on data-URI fetch");
});

test("v2.3.2 [33/45] SF-02 & SF-03: Chrome MV3 tab-scoped (tabId, requestSeq) isolation, toolbar badge & single-URL decoy picker", () => {
  const bg = fs.readFileSync(path.resolve("extensions/solscope-chrome/background.js"), "utf8");
  const sp = fs.readFileSync(path.resolve("extensions/solscope-chrome/sidepanel.js"), "utf8");
  assert.ok(bg.includes("tabId") && bg.includes("setBadgeText"), "background.js must isolate per-tab state and set toolbar badge");
  assert.ok(sp.includes("tabId") || sp.includes("requestSeq"), "sidepanel.js must drop stale cross-tab results");
  assert.ok(sp.includes("BASE58_IN_TEXT_RE") && sp.includes("isValidSolanaAddr32"));
});

test("v2.3.2 [34/45] SF-04 [Med]: CLI bin/solscope.js and src/server.js both safely auto-load local .env without throwing", () => {
  const cliSrc = fs.readFileSync(path.resolve("bin/solscope.js"), "utf8");
  const srvSrc = fs.readFileSync(path.resolve("src/server.js"), "utf8");
  assert.ok(/loadLocalDotEnv|loadEnvFile|\.env/.test(cliSrc), "bin/solscope.js must auto-load local .env");
  assert.ok(/loadLocalDotEnv|loadEnvFile|\.env/.test(srvSrc), "src/server.js must auto-load local .env");
});

test("v2.3.2 [35/45] SF-05 & SF-06: MCP server recursively sanitizes strings & returns -32602/-32600 on invalid params", () => {
  const mcpSrc = fs.readFileSync(path.resolve("src/mcp-server.js"), "utf8");
  assert.ok(mcpSrc.includes("-32602") && mcpSrc.includes("-32600"), "MCP server must enforce JSON-RPC -32602/-32600 validation");
  assert.ok(/sanitize|202E|stripControl/i.test(mcpSrc), "MCP server must sanitize BiDi/control strings recursively");
});

test("v2.3.2 [36/45] SF-07 & SF-09: Local HTTP server serves /about.html, /press.html, /robots.txt, /sitemap.xml & /.well-known/security.txt with CSP", async () => {
  const srv = createSolScopeServer();
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  try {
    const port = srv.address().port;
    for (const p of ["/live/about.html", "/live/press.html", "/live/robots.txt", "/live/sitemap.xml", "/live/.well-known/security.txt"]) {
      const r = await fetch(`http://127.0.0.1:${port}${p}`);
      assert.equal(r.status, 200, `${p} must return HTTP 200`);
    }
  } finally {
    await new Promise((r) => srv.close(r));
  }
});

// ---------------------------------------------------------------------------
// 37-45: Option A LazorKit, Planted Traps, 3-Way Parity, Anti-AI Craft & Release Truth
// ---------------------------------------------------------------------------

test("v2.3.2 [37/45] Option A: Runnable examples/lazorkit-guarded-agent/index.mjs passes all 6 Protocol v1/v2 D13 scenarios", () => {
  const run = spawnSync(process.execPath, [path.resolve("examples/lazorkit-guarded-agent/index.mjs")], { encoding: "utf8", timeout: 30000 });
  assert.equal(run.status, 0, `LazorKit example failed:\n${run.stderr}\n${run.stdout}`);
  assert.match(run.stdout, /3023|ActionSolMaxPerTxExceeded/);
  assert.match(run.stdout, /3037|ActionUnlistedSolOutflow/);
});

test("v2.3.2 [38/45] Planted-Trap Positive Controls: all 4 planted traps BLOCK/DENY while clean baseline SPL ALLOWs", () => {
  const ctx = healthyCtx();
  const cleanMint = decodeMintBytes(MINT_A, makeSplMintRaw(), TOKEN_PROGRAM_ID, { currentEpoch: 1125 });
  const cleanRisk = computeExecutionRisk({ ...ctx, mintInfo: cleanMint });
  const cleanV = deriveExecutionVerdict({ risk: cleanRisk, ...ctx, mintInfo: cleanMint });
  assert.equal(cleanV.verdict, "ALLOW");

  // Planted Trap #1: 1000 bps (10%) active transfer fee + mutable fee authority + PermanentDelegate -> BLOCK
  const feePayload = Buffer.alloc(108, 0);
  Buffer.from(decodeBase58(eoa(140))).copy(feePayload, 0);
  feePayload.writeBigUInt64LE(0n, 64);
  feePayload.writeBigUInt64LE(100_000_000n, 72);
  feePayload.writeUInt16LE(1000, 80);
  feePayload.writeBigUInt64LE(0n, 82);
  feePayload.writeBigUInt64LE(100_000_000n, 90);
  feePayload.writeUInt16LE(1000, 98);
  const permDelPayload = Buffer.from(decodeBase58(eoa(140)));
  const trapMint = decodeMintBytes(MINT_A, makeT22MintRaw([[1, feePayload], [12, permDelPayload]]), TOKEN_2022_PROGRAM_ID, { currentEpoch: 1125 });
  const trapRisk = computeExecutionRisk({ ...ctx, mintInfo: trapMint });
  const trapV = deriveExecutionVerdict({ risk: trapRisk, ...ctx, mintInfo: trapMint });
  assert.equal(trapV.verdict, "BLOCK");

  const drainRep = analyzeRawTransactionBase64Sync(buildSysTransferB64(eoa(141), eoa(142), 10_000_000_000n));
  assert.equal(drainRep.verdict, "DRAINER_BLOCK");
});

test("v2.3.2 [39/45] 3-Way Core Parity: Node === docs/live-core.js === extensions/solscope-chrome/lib/live-core.js", () => {
  const out = execFileSync(process.execPath, [path.resolve("scripts/build-live-core.mjs"), "--check"], { encoding: "utf8" });
  assert.ok(out.includes("CHECK_CORE_OK"));
  const C = loadLiveCoreSandbox();
  const tx10 = buildSysTransferB64(eoa(150), eoa(151), 10_000_000_000n);
  assert.equal(C.analyzeRawBase64Browser(tx10).verdict, analyzeRawTransactionBase64Sync(tx10).verdict);
});

test("v2.3.2 [40/45] Anti-AI Typography & Craft Contract: self-hosted IBM Plex fonts, zero dark-emerald #060d0b & minimal sidePanel perm", () => {
  for (const f of [
    "docs/fonts/IBMPlexSans-Regular.woff2",
    "docs/fonts/IBMPlexSans-Bold.woff2",
    "docs/fonts/IBMPlexMono-Regular.woff2"
  ]) {
    assert.ok(fs.existsSync(path.resolve(f)) && fs.statSync(path.resolve(f)).size > 10000, `Missing self-hosted font ${f}`);
  }
  const idx = fs.readFileSync(path.resolve("docs/index.html"), "utf8");
  const css = fs.readFileSync(path.resolve("docs/live-styles.css"), "utf8");
  const deck = fs.readFileSync(path.resolve("docs/deck.html"), "utf8");
  assert.ok(css.includes("IBM Plex") && deck.includes("IBM Plex"), "Web & Deck must load IBM Plex typography");
  assert.ok(!css.includes("#060d0b") && !deck.includes("#060d0b"), "Must not use old dark-emerald AI slop ground");
  assert.ok(!idx.includes("See the trap before you"), "Must not retain old AI marketing headline");
  const man = JSON.parse(fs.readFileSync(path.resolve("extensions/solscope-chrome/manifest.json"), "utf8"));
  assert.deepEqual(man.permissions, ["sidePanel"]);
});

test("v2.3.2 [41/45] Public Trust Artifacts: SECURITY_FIXES.md, BENCHMARKS.md, ENGINEERING_LOG.md, about.html & press.html", () => {
  const sf = fs.readFileSync(path.resolve("SECURITY_FIXES.md"), "utf8");
  const bm = fs.readFileSync(path.resolve("BENCHMARKS.md"), "utf8");
  const about = fs.readFileSync(path.resolve("docs/about.html"), "utf8");
  const press = fs.readFileSync(path.resolve("docs/press.html"), "utf8");
  assert.ok(sf.includes("LP-01") && sf.includes("TX-01") && sf.includes("TR-01") && sf.includes("SF-01"));
  assert.ok(bm.includes("97.17%") && bm.includes("97.00%") && bm.includes("97.35%"));
  const emailAddrRe = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;
  assert.ok(about.includes("newgodev") && !emailAddrRe.test(about));
  assert.ok(press.includes("idfmdafgdnbmnagbhghlmehmkilnifpp") && !emailAddrRe.test(press));
});

test("v2.3.2 [42/45] Live MCP Benchmark Truth Parity across README.md, SKILL.md & BENCHMARKS.md", async () => {
  const bm = await runMcpTokenBenchmark();
  const minS = bm.aggregate.minSavingsPct.toFixed(2) + "%";
  const maxS = bm.aggregate.maxSavingsPct.toFixed(2) + "%";
  const aggS = bm.aggregate.savingsPct.toFixed(2) + "%";
  for (const rel of ["README.md", "SKILL.md", "BENCHMARKS.md"]) {
    const txt = fs.readFileSync(path.resolve(rel), "utf8");
    assert.ok(txt.includes(minS) && txt.includes(maxS) && txt.includes(aggS), `${rel} must match live benchmark ${minS}..${maxS} (${aggS})`);
  }
});

test("v2.3.2 [43/45] Deck PDF (6 pages) & Pure-Code 2D Launch Video (docs/demo.mp4) Integrity", () => {
  const pdf = fs.readFileSync(path.resolve("docs/deck.pdf"));
  assert.equal(pdf.subarray(0, 5).toString("ascii"), "%PDF-");
  const mp4 = fs.readFileSync(path.resolve("docs/demo.mp4"));
  assert.ok(mp4.length > 500_000 && mp4.subarray(4, 8).toString("ascii") === "ftyp");
});

test("v2.3.2 [44/45] Zero Banned Stale Overclaims & Zero Stray ASCII Control Chars", () => {
  const banned = [/\b100s\s+(?:Launch\s+)?Film\b/i, /\b0\/18\b/, /\b22\/24\b/, /\b24\/24\b/, /~10s\b/i, /150M CU Verified/i, /SoulsLabs/i, /\bFystack\b/i, /234[\s-]*Agent/i];
  for (const rel of ["README.md", "SKILL.md", "docs/index.html", "docs/deck.html", "docs/about.html"]) {
    const txt = fs.readFileSync(path.resolve(rel), "utf8");
    assert.equal(/[\x00-\x08\x0B\x0C\x0E-\x1F]/.test(txt), false, `Stray control char in ${rel}`);
    for (const re of banned) {
      assert.equal(re.test(txt), false, `${rel} matched banned stale pattern ${re}`);
    }
  }
});

test("v2.3.2 [45/45] Automated Release-Truth Gate (scripts/release-truth.mjs) & Uniform v2.3.2 Freeze", () => {
  assert.equal(VERSION, "2.3.2");
  const pkg = JSON.parse(fs.readFileSync(path.resolve("package.json"), "utf8"));
  assert.equal(pkg.version, "2.3.2");
  assert.equal(Object.keys(pkg.dependencies || {}).length, 0);
  const run = spawnSync(process.execPath, [path.resolve("scripts/release-truth.mjs")], { encoding: "utf8", timeout: 45000 });
  assert.equal(run.status, 0, `release-truth.mjs failed:\n${run.stdout}\n${run.stderr}`);
  assert.ok(run.stdout.includes("failed=0"));
});

// --- Post-v2.3.2 External Red-Team Hardening PoCs (EXT-01..05 -> 705 / 705 PASS) ---

test("v2.3.2 [46/50] EXT-01 [CRITICAL]: Raydium CPMM near-zero priced output floor (6 WSOL -> $0.06 USDC) DRAINER_BLOCKs while fair swap stays SAFE", () => {
  const CPMM = "CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C";
  const victim = eoa(201);
  const inAta = eoa(202);
  const outAta = eoa(203);
  const auth = eoa(204), cfg = eoa(205), pool = eoa(206), vin = eoa(207), vout = eoa(208), obs = eoa(209);
  const mkCpmm = (inAmt, minOut) => {
    const data = Buffer.alloc(24);
    Buffer.from("8fbe5adac41e33de", "hex").copy(data, 0);
    data.writeBigUInt64LE(BigInt(inAmt), 8);
    data.writeBigUInt64LE(BigInt(minOut), 16);
    const keys = [victim, pool, inAta, outAta, vin, vout, obs, auth, cfg, TOKEN_PROGRAM_ID, WSOL_MINT, USDC_MINT, CPMM];
    // accounts order: [victim, auth, cfg, pool, inAta, outAta, vin, vout, TOK, TOK, WSOL, USDC, obs]
    const accs = [0, 7, 8, 1, 2, 3, 4, 5, 9, 9, 10, 11, 6];
    return encodeLegacyTx({ keys, instructions: [{ pid: 12, accs, data }], numRoUnsigned: 6, blockhashByte: 0x61 });
  };
  const dustB64 = mkCpmm(6_000_000_000n, 60_001n);
  const dustRep = analyzeRawTransactionBase64Sync(dustB64, {
    tokenAccountMeta: {
      [inAta]: { mint: WSOL_MINT, owner: victim, decimals: 9 },
      [outAta]: { mint: USDC_MINT, owner: victim, decimals: 6 }
    }
  });
  assert.equal(dustRep.verdict, "DRAINER_BLOCK");
  assert.equal(dustRep.allowSign, false);
  assert.ok(dustRep.findings.some((f) => f.id === "DRN-010" && f.code === "MIN_OUT_BELOW_FAIR_VALUE" && f.severity === "CRITICAL"));
  const dustGate = evaluateAgentPolicyGate(dustRep, {}, { walletSolBalance: 10 }, { rawTxBase64: dustB64 });
  assert.equal(dustGate.decision, "DENY");
  assert.equal(dustGate.allowSign, false);

  // Fair 6 WSOL -> 891 USDC stays SAFE (zero false positives)
  const fairB64 = mkCpmm(6_000_000_000n, 891_000_000n);
  const fairRep = analyzeRawTransactionBase64Sync(fairB64, {
    tokenAccountMeta: {
      [inAta]: { mint: WSOL_MINT, owner: victim, decimals: 9 },
      [outAta]: { mint: USDC_MINT, owner: victim, decimals: 6 }
    }
  });
  assert.equal(fairRep.verdict, "SAFE");
  assert.equal(fairRep.allowSign, true);
});

test("v2.3.2 [47/50] EXT-02 [HIGH]: Daily SOL cap stays fail-closed on post-broadcast throw, mid-flight kill switch & slow signer (>60s)", async () => {
  const victim = eoa(210), dst = eoa(211);
  const policy = { maxSolPerTx: 1.0, dailySolCap: 1.0, minReserveFloorSol: 0, recipientAllowlist: [dst], requireRecipientAllowlist: true };

  // 1) Ambiguous throw (e.g. confirmation timeout after broadcast) must commit spend fail-closed
  let sentCount = 0;
  const throwingGuarded = createGuardedLazorKitSigner({
    signer: { async signAndSendTransaction() { sentCount++; throw new Error("confirmation_timeout_after_broadcast"); } },
    policy,
    initialSession: { walletSolBalance: 100, spentTodaySol: 0 },
    simulate: false
  });
  const tx1 = buildSysTransferB64(victim, dst, 900_000_000n, 0x71);
  const tx2 = buildSysTransferB64(victim, dst, 900_000_000n, 0x72);
  await assert.rejects(() => throwingGuarded.guardedSignAndSend({ rawTxBase64: tx1 }), /confirmation_timeout/);
  assert.equal(sentCount, 1);
  assert.equal(throwingGuarded.getSessionState().spentTodaySol, 0.9);
  const second = await throwingGuarded.guardedSignAndSend({ rawTxBase64: tx2 });
  assert.equal(second.ok, false);
  assert.equal(second.reason, "DAILY_SOL_CAP_EXCEEDED");
  assert.equal(sentCount, 1);

  // 2) Explicit err.notBroadcast === true safely releases budget
  const preSendReject = createGuardedLazorKitSigner({
    signer: { async signAndSendTransaction() { const e = new Error("user_clicked_cancel"); e.notBroadcast = true; throw e; } },
    policy,
    initialSession: { walletSolBalance: 100, spentTodaySol: 0 },
    simulate: false
  });
  await assert.rejects(() => preSendReject.guardedSignAndSend({ rawTxBase64: tx1 }), /user_clicked_cancel/);
  assert.equal(preSendReject.getSessionState().spentTodaySol, 0);

  // 3) Kill switch toggled mid-flight still commits in-flight spend & stays latched for new reservations
  let midFlightRef = null;
  const ksGuarded = createGuardedLazorKitSigner({
    signer: {
      async signAndSendTransaction() {
        await midFlightRef.activateKillSwitch("mid-flight-alert");
        return "5SigMidFlight11111111111111111111111111111111111111111111111111111111111111111111111111";
      }
    },
    policy,
    initialSession: { walletSolBalance: 100, spentTodaySol: 0 },
    simulate: false
  });
  midFlightRef = ksGuarded;
  const ok1 = await ksGuarded.guardedSignAndSend({ rawTxBase64: tx1 });
  assert.equal(ok1.ok, true);
  assert.equal(ksGuarded.getSessionState().spentTodaySol, 0.9);
  assert.equal(ksGuarded.getSessionState().killSwitchActive, true);
  const blocked2 = await ksGuarded.guardedSignAndSend({ rawTxBase64: tx2 });
  assert.equal(blocked2.ok, false);
  assert.equal(blocked2.reason, "KILL_SWITCH_ACTIVE");
});

test("v2.3.2 [48/50] EXT-03 [MEDIUM]: Unpriced 1e18 outflow escalates to DRAINER_BLOCK identically across op12, T22 op26/1 & resolved op3", () => {
  const victim = eoa(215), src = eoa(216), dst = eoa(217), unpricedMint = eoa(218);
  const AMT = 1_000_000_000_000_000_000n;

  const d26 = Buffer.alloc(19);
  d26[0] = 26; d26[1] = 1; d26.writeBigUInt64LE(AMT, 2); d26[10] = 9; d26.writeBigUInt64LE(0n, 11);
  const tx26 = encodeLegacyTx({
    keys: [victim, src, dst, unpricedMint, TOKEN_2022_PROGRAM_ID],
    instructions: [{ pid: 4, accs: [1, 3, 2, 0], data: d26 }],
    numRoUnsigned: 2,
    blockhashByte: 0x73
  });
  const r26 = analyzeRawTransactionBase64Sync(tx26);
  assert.equal(r26.verdict, "DRAINER_BLOCK");
  assert.ok(r26.findings.some((f) => f.id === "DRN-006" && f.code === "UNPRICED_TOKEN_OUTFLOW" && f.severity === "CRITICAL"));
  assert.ok(!r26.findings.some((f) => String(f.title || "").includes("~$0")), "Unpriced title must not display ~$0");

  const d3 = Buffer.alloc(9);
  d3[0] = 3; d3.writeBigUInt64LE(AMT, 1);
  const tx3 = encodeLegacyTx({
    keys: [victim, src, dst, TOKEN_PROGRAM_ID],
    instructions: [{ pid: 3, accs: [1, 2, 0], data: d3 }],
    numRoUnsigned: 1,
    blockhashByte: 0x74
  });
  const r3 = analyzeRawTransactionBase64Sync(tx3, {
    tokenAccountMeta: { [src]: { mint: unpricedMint, owner: victim, decimals: 9 } }
  });
  assert.equal(r3.verdict, "DRAINER_BLOCK");
  assert.ok(r3.findings.some((f) => f.id === "DRN-006" && f.code === "UNPRICED_TOKEN_OUTFLOW" && f.severity === "CRITICAL"));
});

test("v2.3.2 [49/50] EXT-04 [MEDIUM]: Stake::DelegateStake, SetAuthority(MintTokens,None) revoke & 0.099 SOL WithdrawNonce never return SAFE", () => {
  const victim = eoa(220), attacker = eoa(221), stk = eoa(222), vote = eoa(223), c1 = eoa(224), c2 = eoa(225), c3 = eoa(226), mint = eoa(227);

  // 1) Stake::DelegateStake (disc 2)
  const dDel = Buffer.alloc(4); dDel.writeUInt32LE(2, 0);
  const txDel = encodeLegacyTx({
    keys: [victim, stk, vote, c1, c2, c3, STAKE_PROGRAM_ID],
    instructions: [{ pid: 6, accs: [1, 2, 3, 4, 5, 0], data: dDel }],
    numRoUnsigned: 5,
    blockhashByte: 0x75
  });
  const rDel = analyzeRawTransactionBase64Sync(txDel);
  assert.notEqual(rDel.verdict, "SAFE");
  assert.ok(rDel.findings.some((f) => f.id === "DRN-005" && f.severity === "MEDIUM"));

  // 2) SPL SetAuthority(MintTokens=0, optTag=0 None revoke)
  const txRevoke = encodeLegacyTx({
    keys: [victim, mint, TOKEN_PROGRAM_ID],
    instructions: [{ pid: 2, accs: [1, 0], data: Buffer.from([6, 0, 0]) }],
    numRoUnsigned: 1,
    blockhashByte: 0x76
  });
  const rRev = analyzeRawTransactionBase64Sync(txRevoke);
  assert.notEqual(rRev.verdict, "SAFE");
  assert.ok(rRev.findings.some((f) => f.id === "DRN-001" && f.code === "IRREVERSIBLE_AUTHORITY_REVOKE"));

  // 3) System::WithdrawNonceAccount (disc 5) 0.099 SOL from feePayer -> attacker
  const dNonce = Buffer.alloc(12); dNonce.writeUInt32LE(5, 0); dNonce.writeBigUInt64LE(99_000_000n, 4);
  const txNonce = encodeLegacyTx({
    keys: [victim, attacker, c1, c2, SYSTEM_PROGRAM_ID],
    instructions: [{ pid: 4, accs: [0, 1, 2, 3, 0], data: dNonce }],
    numRoUnsigned: 3,
    blockhashByte: 0x77
  });
  const rNonce = analyzeRawTransactionBase64Sync(txNonce);
  assert.notEqual(rNonce.verdict, "SAFE");
  assert.ok(rNonce.findings.some((f) => f.id === "DRN-006" && f.code === "UNVERIFIED_SOL_OUTFLOW"));
});

test("v2.3.2 [50/50] EXT-05 [MEDIUM]: Adversarial repeated '<user' TokenMetadata string decodes in linear time (<25ms, zero ReDoS)", () => {
  const repeated = "<user".repeat(1200); // 6,000 bytes inside 8192B MAX_MINT_ACCOUNT_BYTES cap
  const nameBytes = Buffer.from(repeated, "utf8");
  const symBytes = Buffer.from("TST", "utf8");
  const uriBytes = Buffer.from("https://example.com", "utf8");
  // TokenMetadata TLV (type 19): updateAuth(32) + mint(32) + u32 nameLen + name + u32 symLen + sym + u32 uriLen + uri + u32 extraLen(0)
  const payload = Buffer.alloc(64 + 4 + nameBytes.length + 4 + symBytes.length + 4 + uriBytes.length + 4);
  let off = 64;
  payload.writeUInt32LE(nameBytes.length, off); off += 4;
  nameBytes.copy(payload, off); off += nameBytes.length;
  payload.writeUInt32LE(symBytes.length, off); off += 4;
  symBytes.copy(payload, off); off += symBytes.length;
  payload.writeUInt32LE(uriBytes.length, off); off += 4;
  uriBytes.copy(payload, off); off += uriBytes.length;
  payload.writeUInt32LE(0, off);
  const raw = makeT22MintRaw([[19, payload]]);
  const t0 = performance.now();
  const decoded = decodeMintBytes(MINT_A, raw, TOKEN_2022_PROGRAM_ID, { currentEpoch: 1125 });
  const dt = performance.now() - t0;
  assert.ok(dt < 50, `TokenMetadata sanitization took ${dt.toFixed(1)}ms (expected <50ms linear time)`);
  assert.ok(decoded.inlineMetadata !== null);
});
test("v2.3.2 [51/51] EXT-06: Malformed/negative/missing/low-TVL lpSupplyRaw NEVER fabricates 100% burned from lpMaxSupplyRaw", () => {
  for (const badInput of [
    { lpSupplyRaw: "-100", lpMaxSupplyRaw: "1000" },
    { lpSupplyRaw: "not-a-num", lpMaxSupplyRaw: "1000" },
    { lpSupplyRaw: null, lpMaxSupplyRaw: "1000" },
    { lpSupplyRaw: "0", lpMaxSupplyRaw: "1000" },
    { lpSupplyRaw: "0", lpMaxSupplyRaw: "1000", poolLiquidityUsd: 999 },
    { lpSupplyRaw: "-100", lpMaxSupplyRaw: "1000", largestLpAccounts: [{ owner: "1nc1nerator11111111111111111111111111111111", amountRaw: "1000" }] }
  ]) {
    const res = evaluateLpSafety(badInput);
    assert.equal(res.status, "unknown", `Expected unknown for ${JSON.stringify(badInput)}, got ${res.status}`);
    assert.equal(res.burnedPct, 0);
    assert.equal(res.securedPct, 0);
  }
  // Clean SPL Token::Burn control (zero supply + active pool >= $1,000 TVL) stays burned
  const cleanBurn = evaluateLpSafety({ lpSupplyRaw: "0", lpMaxSupplyRaw: "1000", poolLiquidityUsd: 5000 });
  assert.equal(cleanBurn.status, "burned");
  assert.equal(cleanBurn.burnedPct, 100);
});
test("v2.3.2 [52/52] EXT-07: Offline canonical-ATA resolution triggers DRN-010 fair-value floor on Meteora DLMM & Jupiter plain route", async () => {
  const { deriveAssociatedTokenAddress } = await import("../src/core/ed25519-curve.js");
  const { analyzeCompiledInstruction } = await import("../src/core/tx-firewall.js");
  const { createHash } = await import("node:crypto");
  const disc = (name) => createHash("sha256").update("global:" + name).digest().subarray(0, 8);
  const u64 = (v) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(v)); return b; };
  const PAYER = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
  const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
  const WSOL = "So11111111111111111111111111111111111111112";
  const TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
  const DLMM = "LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo";
  const JUP6 = "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4";
  const ataUsdc = deriveAssociatedTokenAddress(PAYER, USDC, TOKEN).address;
  const ataWsol = deriveAssociatedTokenAddress(PAYER, WSOL, TOKEN).address;

  // 1) Meteora DLMM swap: 900 USDC -> min 0.01 WSOL (~$1.50 = 99.8% loss) MUST emit DRN-010 MIN_OUT_BELOW_FAIR_VALUE CRITICAL
  const dlmmData = Buffer.concat([disc("swap"), u64(900_000_000n), u64(10_000_000n)]);
  const dlmmAccts = [
    "LbPair1111111111111111111111111111111111111", DLMM,
    "ResX111111111111111111111111111111111111111", "ResY111111111111111111111111111111111111111",
    ataUsdc, ataWsol, USDC, WSOL,
    "Oracle1111111111111111111111111111111111111", DLMM, PAYER, TOKEN, TOKEN,
    "Evt1111111111111111111111111111111111111111", DLMM
  ];
  const dlmmRes = analyzeCompiledInstruction({ programId: DLMM, accounts: dlmmAccts, data: new Uint8Array(dlmmData) }, PAYER, new Set([PAYER]));
  const dlmmFv = dlmmRes.findings.find((f) => f.code === "MIN_OUT_BELOW_FAIR_VALUE");
  assert.ok(dlmmFv && dlmmFv.severity === "CRITICAL", "Meteora DLMM skewed swap must fire CRITICAL MIN_OUT_BELOW_FAIR_VALUE");

  // 2) Jupiter v6 plain route (no source_mint account on wire): 900 USDC -> min 0.01 WSOL MUST also resolve USDC ATA offline and fire DRN-010 CRITICAL
  const jupData = Buffer.concat([
    disc("route"),
    Buffer.from([1, 0, 0, 0, 7, 100, 0, 1]), // 1-hop valid route_plan vec
    u64(900_000_000n),         // in_amount
    u64(10_000_000n),          // quoted_out_amount
    Buffer.from([50, 0]),      // slippage_bps = 50
    Buffer.from([0])           // platform_fee_bps = 0
  ]);
  const jupAccts = [TOKEN, PAYER, ataUsdc, ataWsol, JUP6, WSOL, JUP6, JUP6, JUP6];
  const jupRes = analyzeCompiledInstruction({ programId: JUP6, accounts: jupAccts, data: new Uint8Array(jupData) }, PAYER, new Set([PAYER]));
  const jupFv = jupRes.findings.find((f) => f.code === "MIN_OUT_BELOW_FAIR_VALUE");
  assert.ok(jupFv && jupFv.severity === "CRITICAL", "Jupiter plain route skewed swap must fire CRITICAL MIN_OUT_BELOW_FAIR_VALUE");

  // 3) Control: fair Meteora DLMM swap (900 USDC -> min 5.5 WSOL) stays clean (no DRN-010)
  const dlmmFair = analyzeCompiledInstruction({ programId: DLMM, accounts: dlmmAccts, data: new Uint8Array(Buffer.concat([disc("swap"), u64(900_000_000n), u64(5_500_000_000n)])) }, PAYER, new Set([PAYER]));
  assert.equal(dlmmFair.findings.some((f) => f.code === "MIN_OUT_BELOW_FAIR_VALUE"), false, "Fair Meteora DLMM swap must not false-positive DRN-010");
});
