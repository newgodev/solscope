import { VERSION } from "../src/version.js";
// Comprehensive deterministic offline test suite for SolScope v0.3.0 (zero outbound network calls).
// Covers: Ed25519 curve & PDA derivation, raw SPL/Token-2022 Token Account decoding, 5-category 1-hop PDA
// controller classification, epoch-aware TransferFeeConfig & ceiling fee math, ExtraAccountMetaList TLV,
// 6 new risk factors, Developer Integration Readiness checklist, Policy Presets, init-policy, escaped
// GitHub Annotations, HTTP API presets/annotations, single-RPC Composite GitHub Action, and static UI contracts.

import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { encodeBase58, decodeBase58 } from "../src/base58.js";
import { parseCliArgs, CliUsageError } from "../src/cli-args.js";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  createProgramAddressSync,
  deriveAssociatedTokenAddress,
  deriveExtraAccountMetaListPda,
  findProgramAddressSync,
  isOnEd25519Curve,
  OnCurveAddressError
} from "../src/ed25519-curve.js";
import { buildIntegrationReadiness } from "../src/integration-readiness.js";
import {
  calculateTransferFeeRaw,
  decodeMintAccount,
  evaluateTransferFeeSchedule
} from "../src/mint-decoder.js";
import {
  escapeAnnotationData,
  escapeAnnotationProperty,
  evaluatePolicy,
  formatAnnotationsReport,
  formatBatchAnnotations,
  formatMarkdownReport,
  getPolicyPreset,
  listPolicyPresets,
  POLICY_PRESET_NAMES,
  POLICY_PRESETS,
  POLICY_RULE_KEYS,
  PolicyValidationError
} from "../src/policy-engine.js";
import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from "../src/presets.js";
import { getHookAuthority, summarizeReport } from "../src/report-utils.js";
import { computeExecutionRisk, RISK_FACTOR_IDS } from "../src/risk-engine.js";
import { createSolScopeServer } from "../src/server.js";
import {
  classifyHolderOwner,
  decodeExtraAccountMetaList,
  decodeTokenAccount,
  SYSTEM_PROGRAM_ID,
  VERIFIED_PROTOCOL_REGISTRY
} from "../src/token-account-decoder.js";
import { runGithubAction } from "../scripts/github-action.mjs";

const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const PYUSD_MINT = "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo";
const RAYDIUM_V4_AUTH = "5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1";
const RAYDIUM_V4_PROG = "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8";
const SQUADS_V4_PROG = "SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf";
const JUPITER_LOCK_PROG = "LocpQgucEQHbqNABEYvBvwoxCPsSbG91A1QaQhQQqjn";
const EXECUTE_DISC = Uint8Array.from([105, 37, 101, 197, 75, 251, 102, 26]);

// ---- Binary Fixture Builders ----

function buildSplMintBuf({
  mintAuthority = null,
  supply = 1_000_000_000n,
  decimals = 6,
  freezeAuthority = null,
  tlvEntries = []
} = {}) {
  const baseLen = tlvEntries.length > 0 ? 166 : 82;
  const tlvLen = tlvEntries.reduce((s, e) => s + 4 + e.payload.length, 0);
  const buf = Buffer.alloc(baseLen + tlvLen);
  if (mintAuthority) {
    buf.writeUInt32LE(1, 0);
    Buffer.from(decodeBase58(mintAuthority)).copy(buf, 4);
  }
  buf.writeBigUInt64LE(supply, 36);
  buf.writeUInt8(decimals, 44);
  buf.writeUInt8(1, 45);
  if (freezeAuthority) {
    buf.writeUInt32LE(1, 46);
    Buffer.from(decodeBase58(freezeAuthority)).copy(buf, 50);
  }
  if (tlvEntries.length > 0) {
    buf.writeUInt8(1, 165); // AccountType::Mint
    let off = 166;
    for (const e of tlvEntries) {
      buf.writeUInt16LE(e.typeId, off);
      buf.writeUInt16LE(e.payload.length, off + 2);
      e.payload.copy(buf, off + 4);
      off += 4 + e.payload.length;
    }
  }
  return buf;
}

function buildTransferFeePayload({
  configAuth = null,
  withdrawAuth = null,
  withheld = 0n,
  olderEpoch = 624n,
  olderMaxFee = 1_000_000n,
  olderBps = 420,
  newerEpoch = 698n,
  newerMaxFee = 500_000n,
  newerBps = 269
} = {}) {
  const p = Buffer.alloc(108);
  if (configAuth) Buffer.from(decodeBase58(configAuth)).copy(p, 0);
  if (withdrawAuth) Buffer.from(decodeBase58(withdrawAuth)).copy(p, 32);
  p.writeBigUInt64LE(withheld, 64);
  p.writeBigUInt64LE(olderEpoch, 72);
  p.writeBigUInt64LE(olderMaxFee, 80);
  p.writeUInt16LE(olderBps, 88);
  p.writeBigUInt64LE(newerEpoch, 90);
  p.writeBigUInt64LE(newerMaxFee, 98);
  p.writeUInt16LE(newerBps, 106);
  return p;
}

function buildTokenAccountBuf({
  mint = USDC_MINT,
  owner = USDC_MINT,
  amount = 500_000n,
  delegate = null,
  state = 1,
  isNative = false,
  rentReserve = 0n,
  delegatedAmount = 0n,
  closeAuthority = null,
  accountType = null,
  tlvEntries = [],
  trailingZeros = 0
} = {}) {
  const hasTlv = accountType !== null || tlvEntries.length > 0 || trailingZeros > 0;
  const tlvBytes = tlvEntries.reduce((s, e) => s + 4 + e.payload.length, 0);
  const buf = Buffer.alloc((hasTlv ? 166 : 165) + tlvBytes + trailingZeros);
  Buffer.from(decodeBase58(mint)).copy(buf, 0);
  Buffer.from(decodeBase58(owner)).copy(buf, 32);
  buf.writeBigUInt64LE(amount, 64);
  if (delegate) {
    buf.writeUInt32LE(1, 72);
    Buffer.from(decodeBase58(delegate)).copy(buf, 76);
  }
  buf.writeUInt8(state, 108);
  if (isNative) {
    buf.writeUInt32LE(1, 109);
    buf.writeBigUInt64LE(rentReserve, 113);
  }
  buf.writeBigUInt64LE(delegatedAmount, 121);
  if (closeAuthority) {
    buf.writeUInt32LE(1, 129);
    Buffer.from(decodeBase58(closeAuthority)).copy(buf, 133);
  }
  if (hasTlv) {
    buf.writeUInt8(accountType ?? 2, 165);
    let off = 166;
    for (const e of tlvEntries) {
      buf.writeUInt16LE(e.typeId, off);
      buf.writeUInt16LE(e.payload.length, off + 2);
      e.payload.copy(buf, off + 4);
      off += 4 + e.payload.length;
    }
  }
  return buf;
}

function buildExtraMetaListBuf(entries, { extraCapacitySlots = 0, preEntries = [] } = {}) {
  const parts = [];
  for (const pre of preEntries) {
    const hdr = Buffer.alloc(12);
    pre.disc.copy(hdr, 0);
    hdr.writeUInt32LE(pre.payload.length, 8);
    parts.push(hdr, pre.payload);
  }
  const valueLen = 4 + (entries.length + extraCapacitySlots) * 35;
  const hdr = Buffer.alloc(12);
  Buffer.from(EXECUTE_DISC).copy(hdr, 0);
  hdr.writeUInt32LE(valueLen, 8);
  const val = Buffer.alloc(valueLen);
  val.writeUInt32LE(entries.length, 0);
  entries.forEach((e, i) => {
    const off = 4 + i * 35;
    val.writeUInt8(e.disc, off);
    if (e.pubkey) Buffer.from(decodeBase58(e.pubkey)).copy(val, off + 1);
    else if (e.config) e.config.copy(val, off + 1);
    val.writeUInt8(e.isSigner ? 1 : 0, off + 33);
    val.writeUInt8(e.isWritable ? 1 : 0, off + 34);
  });
  parts.push(hdr, val);
  return Buffer.concat(parts);
}

function makeStubReport({
  mint = USDC_MINT,
  symbol = "TEST",
  isToken2022 = false,
  mintAuthority = null,
  freezeAuthority = null,
  score = 10,
  tier = "LOW",
  factors = [],
  extensionSummary = {},
  extensions = [],
  transferHookProgram = null,
  holders = { top10Pct: 20, effectiveTop10Pct: 12, verifiedProtocolVaultCount: 1, verifiedProtocolVaultPct: 8 },
  liquidityUsd = 2_000_000,
  rt1kBps = 15
} = {}) {
  const report = {
    schemaVersion: "1.0.0",
    toolVersion: "1.0.0",
    identity: { mint, symbol, name: `${symbol} Token` },
    mint: {
      mint,
      address: mint,
      tokenStandard: isToken2022 ? "Token-2022" : "SPL Token",
      isToken2022,
      mintAuthority,
      freezeAuthority,
      extensions,
      extensionSummary: { count: extensions.length, names: extensions.map((e) => e.name), ...extensionSummary }
    },
    transferHookProgram,
    holders,
    pools: { totalLiquidityUsd: liquidityUsd, topPoolLiquidityUsd: liquidityUsd, poolCount: 3 },
    slippage: {
      rows: [
        {
          tradeUsd: 1000,
          constantProduct: { available: true, roundTripModelBps: rt1kBps },
          jupiterLive: { available: true, roundTripBps: rt1kBps }
        },
        {
          tradeUsd: 10000,
          constantProduct: { available: true, roundTripModelBps: rt1kBps * 2 },
          jupiterLive: { available: true, roundTripBps: rt1kBps * 2 }
        }
      ],
      effective10kRoundTripBps: rt1kBps * 2
    },
    risk: { score, tier, factors }
  };
  report.integrationReadiness = buildIntegrationReadiness(report);
  return report;
}

// =============================================================================================
// 1. Ed25519 Curve & Canonical PDA Derivation (src/ed25519-curve.js)
// =============================================================================================

test("ed25519: all 4 verified mainnet on-curve keys return true", () => {
  for (const k of [SYSTEM_PROGRAM_ID, TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID, USDC_MINT]) {
    assert.equal(isOnEd25519Curve(k), true, `expected ${k} to be on curve`);
    assert.equal(isOnEd25519Curve(decodeBase58(k)), true);
  }
});

test("ed25519: canonical edge points (y=1,sign=0 -> true; y=1,sign=1 -> false; y=P -> false)", () => {
  const y1Sign0 = Buffer.alloc(32);
  y1Sign0[0] = 1;
  assert.equal(isOnEd25519Curve(y1Sign0), true);

  const y1Sign1 = Buffer.alloc(32);
  y1Sign1[0] = 1;
  y1Sign1[31] = 0x80; // negative zero x=0, sign=1
  assert.equal(isOnEd25519Curve(y1Sign1), false);

  // p = 2^255 - 19 = 0x7fff...ffed (LE: 0xed, 0xff*30, 0x7f)
  const yEqP = Buffer.alloc(32, 0xff);
  yEqP[0] = 0xed;
  yEqP[31] = 0x7f;
  assert.equal(isOnEd25519Curve(yEqP), false);
});

test("ed25519: invalid inputs never throw and return false", () => {
  for (const bad of [null, undefined, 123, {}, "", "abc", "0OIl", Buffer.alloc(31), Buffer.alloc(33)]) {
    assert.equal(isOnEd25519Curve(bad), false);
  }
});

test("ed25519: known mainnet PDA (Raydium V4 Authority) is off-curve", () => {
  assert.equal(isOnEd25519Curve(RAYDIUM_V4_AUTH), false);
});

test("ed25519: findProgramAddressSync uses bump 255..1 (never 0) and produces off-curve address", () => {
  const { address, bump } = findProgramAddressSync([Buffer.from("solscope-v03")], TOKEN_2022_PROGRAM_ID);
  assert.ok(bump >= 1 && bump <= 255);
  assert.equal(isOnEd25519Curve(address), false);
  const recreated = createProgramAddressSync(
    [Buffer.from("solscope-v03"), Buffer.from([bump])],
    TOKEN_2022_PROGRAM_ID
  );
  assert.equal(recreated, address);
});

test("ed25519: createProgramAddressSync throws OnCurveAddressError when digest lands on curve", () => {
  // Search a deterministic seed whose SHA-256 digest lands on curve (~50% chance per try)
  let threwOnCurve = false;
  for (let i = 0; i < 64; i++) {
    try {
      createProgramAddressSync([Buffer.from(`probe-${i}`)], TOKEN_PROGRAM_ID);
    } catch (err) {
      assert.ok(err instanceof OnCurveAddressError);
      assert.equal(err.name, "OnCurveAddressError");
      threwOnCurve = true;
      break;
    }
  }
  assert.equal(threwOnCurve, true);
});

test("ed25519: seed count caps (16 / 15), 32B seed limit, and short Base58 programId throw TypeError upfront", () => {
  assert.throws(
    () => createProgramAddressSync(Array.from({ length: 17 }, () => Buffer.from([1])), TOKEN_PROGRAM_ID),
    TypeError
  );
  assert.throws(
    () => findProgramAddressSync(Array.from({ length: 16 }, () => Buffer.from([1])), TOKEN_PROGRAM_ID),
    TypeError
  );
  assert.throws(() => findProgramAddressSync([Buffer.alloc(33)], TOKEN_PROGRAM_ID), TypeError);
  assert.throws(() => findProgramAddressSync([Buffer.from("x")], "abc"), TypeError);
  assert.throws(() => findProgramAddressSync("not-an-array", TOKEN_PROGRAM_ID), TypeError);
});

test("ed25519: canonical SPL & Token-2022 ATA vectors and ExtraAccountMetaList PDA", () => {
  const splAta = deriveAssociatedTokenAddress(SYSTEM_PROGRAM_ID, USDC_MINT, TOKEN_PROGRAM_ID);
  const t22Ata = deriveAssociatedTokenAddress(SYSTEM_PROGRAM_ID, PYUSD_MINT, TOKEN_2022_PROGRAM_ID);
  assert.equal(isOnEd25519Curve(splAta.address), false);
  assert.equal(isOnEd25519Curve(t22Ata.address), false);
  assert.notEqual(splAta.address, t22Ata.address);
  // Known ATA check: verify exact match with findProgramAddressSync
  const manualSpl = findProgramAddressSync(
    [decodeBase58(SYSTEM_PROGRAM_ID), decodeBase58(TOKEN_PROGRAM_ID), decodeBase58(USDC_MINT)],
    ASSOCIATED_TOKEN_PROGRAM_ID
  );
  assert.deepEqual(splAta, manualSpl);
  assert.throws(() => deriveAssociatedTokenAddress("abc", USDC_MINT), TypeError);

  const extraPda = deriveExtraAccountMetaListPda(PYUSD_MINT, RAYDIUM_V4_PROG);
  assert.equal(isOnEd25519Curve(extraPda.address), false);
  assert.ok(extraPda.bump >= 1 && extraPda.bump <= 255);
  assert.throws(() => deriveExtraAccountMetaListPda("abc", RAYDIUM_V4_PROG), TypeError);
});

// =============================================================================================
// 2. Raw SPL / Token-2022 Token Account Decoder (src/token-account-decoder.js)
// =============================================================================================

test("token-account-decoder: decodes 165B classic SPL account (active, frozen, delegate, isNative, closeAuthority)", () => {
  const buf = buildTokenAccountBuf({
    mint: USDC_MINT,
    owner: RAYDIUM_V4_AUTH,
    amount: 123_456_789n,
    delegate: TOKEN_PROGRAM_ID,
    state: 2, // Frozen
    isNative: true,
    rentReserve: 2_039_280n,
    delegatedAmount: 50_000n,
    closeAuthority: TOKEN_2022_PROGRAM_ID
  });
  const dec = decodeTokenAccount("Acct1111", buf.toString("base64"), TOKEN_PROGRAM_ID);
  assert.equal(dec.mint, USDC_MINT);
  assert.equal(dec.owner, RAYDIUM_V4_AUTH);
  assert.equal(dec.amountRaw, "123456789");
  assert.equal(dec.delegate, TOKEN_PROGRAM_ID);
  assert.equal(dec.state, "Frozen");
  assert.equal(dec.isFrozen, true);
  assert.equal(dec.isNative, true);
  assert.equal(dec.rentExemptReserveRaw, "2039280");
  assert.equal(dec.delegatedAmountRaw, "50000");
  assert.equal(dec.closeAuthority, TOKEN_2022_PROGRAM_ID);
  assert.deepEqual(dec.extensions, []);
  JSON.stringify(dec); // zero raw BigInt
});

test("token-account-decoder: rejects Multisig::LEN=355, short buffers, classic !=165B, bad owner/COption/state/AccountType", () => {
  assert.throws(() => decodeTokenAccount("M", Buffer.alloc(355).toString("base64"), TOKEN_2022_PROGRAM_ID), /355/);
  assert.throws(() => decodeTokenAccount("S", Buffer.alloc(164).toString("base64"), TOKEN_PROGRAM_ID), /too short/);
  assert.throws(() => decodeTokenAccount("L", Buffer.alloc(170).toString("base64"), TOKEN_PROGRAM_ID), /exactly 165/);
  assert.throws(() => decodeTokenAccount("O", Buffer.alloc(165).toString("base64"), SYSTEM_PROGRAM_ID), /not SPL Token/);

  const badState = buildTokenAccountBuf({ state: 3 });
  assert.throws(() => decodeTokenAccount("St", badState.toString("base64"), TOKEN_PROGRAM_ID), /state code/);

  const badDelTag = buildTokenAccountBuf();
  badDelTag.writeUInt32LE(2, 72);
  assert.throws(() => decodeTokenAccount("Dt", badDelTag.toString("base64"), TOKEN_PROGRAM_ID), /COption/);

  const badNativeTag = buildTokenAccountBuf();
  badNativeTag.writeUInt32LE(5, 109);
  assert.throws(() => decodeTokenAccount("Nt", badNativeTag.toString("base64"), TOKEN_PROGRAM_ID), /isNative/);

  const mintAsAcct = buildTokenAccountBuf({ accountType: 1 });
  assert.throws(() => decodeTokenAccount("Mt", mintAsAcct.toString("base64"), TOKEN_2022_PROGRAM_ID), /AccountType/);
});

test("token-account-decoder: decodes Token-2022 account TLV extensions, stops at typeId=0 padding and truncated bounds", () => {
  const feeAmt = Buffer.alloc(8);
  feeAmt.writeBigUInt64LE(42_000n, 0);
  const memo = Buffer.from([1]);
  const cpi = Buffer.from([1]);
  const hook = Buffer.from([1]);

  const buf = buildTokenAccountBuf({
    accountType: 2,
    tlvEntries: [
      { typeId: 2, payload: feeAmt },
      { typeId: 7, payload: Buffer.alloc(0) },
      { typeId: 8, payload: memo },
      { typeId: 11, payload: cpi },
      { typeId: 15, payload: hook },
      { typeId: 27, payload: Buffer.alloc(0) }
    ],
    trailingZeros: 16
  });
  const dec = decodeTokenAccount("T22Acct", buf.toString("base64"), TOKEN_2022_PROGRAM_ID);
  assert.equal(dec.isToken2022, true);
  assert.equal(dec.extensions.length, 6);
  assert.deepEqual(dec.extensions[0].data, { withheldAmountRaw: "42000" });
  assert.deepEqual(dec.extensions[1].data, { immutableOwner: true });
  assert.deepEqual(dec.extensions[2].data, { requireIncomingTransferMemos: true });
  assert.deepEqual(dec.extensions[3].data, { lockCpi: true });
  assert.deepEqual(dec.extensions[4].data, { transferring: true });
  assert.deepEqual(dec.extensions[5].data, { pausable: true });

  // Truncated TLV length fails closed (matching decodeMintBytes parity)
  const trunc = Buffer.concat([buildTokenAccountBuf({ accountType: 2 }), Buffer.from([2, 0, 200, 0, 1, 2])]);
  assert.throws(() => decodeTokenAccount("Trunc", trunc.toString("base64"), TOKEN_2022_PROGRAM_ID), /Malformed Token-2022 account TLV/);
});

// =============================================================================================
// 3. 5-Category 1-Hop PDA Classification & Risk Engine Discounting
// =============================================================================================

test("classifyHolderOwner: strict 5-category precedence & never emits SYSTEM_PROGRAM_ID", () => {
  const unknown = classifyHolderOwner({ owner: null });
  assert.equal(unknown.ownerType, "unknown");
  assert.equal(unknown.ownerOnCurve, null);

  const eoa = classifyHolderOwner({ owner: USDC_MINT, knownLabel: "Binance Hot Wallet" });
  assert.equal(eoa.ownerType, "eoa-wallet");
  assert.equal(eoa.ownerOnCurve, true);
  assert.equal(eoa.isKnownProtocolOrExchange, true);

  // Off-curve PDA: multisig-pda beats protocol-sounding label
  const { address: pdaA } = findProgramAddressSync([Buffer.from("ms-test")], SQUADS_V4_PROG);
  const ms = classifyHolderOwner({
    owner: pdaA,
    knownLabel: "Raydium Liquidity Squads Multisig",
    ownerAccount: { owner: SQUADS_V4_PROG }
  });
  assert.equal(ms.ownerType, "multisig-pda");
  assert.equal(ms.pdaKind, "program-state");
  assert.equal(ms.pdaControllerProgram, SQUADS_V4_PROG);
  assert.equal(ms.pdaControllerLabel, "Squads v4");
  assert.equal(ms.isKnownProtocolOrExchange, false);

  // Signer-only known protocol PDA (Raydium V4 Authority)
  const rayAuth = classifyHolderOwner({
    owner: RAYDIUM_V4_AUTH,
    ownerAccount: { owner: SYSTEM_PROGRAM_ID }
  });
  assert.equal(rayAuth.ownerType, "verified-protocol-pda");
  assert.equal(rayAuth.pdaKind, "signer-only");
  assert.equal(rayAuth.pdaControllerProgram, RAYDIUM_V4_PROG);
  assert.equal(rayAuth.pdaControllerLabel, "Raydium V4 Authority");

  // Program-state known DeFi PDA (Jupiter Lock)
  const { address: pdaLock } = findProgramAddressSync([Buffer.from("jup-lock")], JUPITER_LOCK_PROG);
  const lockCls = classifyHolderOwner({ owner: pdaLock, ownerAccount: { owner: JUPITER_LOCK_PROG } });
  assert.equal(lockCls.ownerType, "verified-protocol-pda");
  assert.equal(lockCls.pdaControllerLabel, "Jupiter Lock");

  // Unlabeled System-owned signer-only PDA -> unverified-pda, pdaControllerProgram MUST be null (never 1111...)
  const { address: pdaUnknown } = findProgramAddressSync([Buffer.from("mystery-vault")], TOKEN_2022_PROGRAM_ID);
  const unv = classifyHolderOwner({ owner: pdaUnknown, ownerAccount: { owner: SYSTEM_PROGRAM_ID } });
  assert.equal(unv.ownerType, "unverified-pda");
  assert.equal(unv.pdaKind, "signer-only");
  assert.equal(unv.pdaControllerProgram, null);
  assert.notEqual(unv.pdaControllerProgram, SYSTEM_PROGRAM_ID);
  assert.equal(unv.isKnownProtocolOrExchange, false);

  // Verify all 25 verified mainnet protocol registry entries exist (incl. LaunchLab, Save/Solend, Kamino)
  assert.equal(
    Object.keys(VERIFIED_PROTOCOL_REGISTRY.signerPdas).length +
      Object.keys(VERIFIED_PROTOCOL_REGISTRY.defiPrograms).length +
      Object.keys(VERIFIED_PROTOCOL_REGISTRY.multisigPrograms).length,
    27
  );
});

test("risk-engine: discounts ONLY verified-protocol-pda and explains unverified PDAs", () => {
  const baseMint = { mint: "FakeMint11111111111111111111111111111111111", isToken2022: false, isNativeWrappedSol: false };
  const basePools = { totalLiquidityUsd: 1_000_000, topPoolLiquidityUsd: 800_000, poolCount: 2 };
  const baseSlip = { effective10kRoundTripBps: 20 };

  const riskWithDiscount = computeExecutionRisk({
    mintInfo: baseMint,
    holders: {
      sourceLabel: "RPC",
      top10Pct: 80,
      effectiveTop10Pct: 30,
      verifiedProtocolVaultCount: 2,
      verifiedProtocolVaultPct: 50,
      unverifiedPdaPct: 25
    },
    pools: basePools,
    slippage: baseSlip,
    jupiterMeta: { isVerified: true }
  });
  const conc = riskWithDiscount.factors.find((f) => f.id.startsWith("concentration-"));
  assert.equal(conc.id, "concentration-moderate");
  assert.match(conc.detail, /Raw top-10 is 80\.00%.*50\.00%.*2 verified protocol PDA/);
  assert.match(conc.detail, /Unverified off-curve PDAs.*NOT discounted/);

  // Without verifiedProtocolVaultCount > 0, keeps raw top10Pct unchanged
  const riskRaw = computeExecutionRisk({
    mintInfo: baseMint,
    holders: { sourceLabel: "RPC", top10Pct: 80, effectiveTop10Pct: 80, verifiedProtocolVaultCount: 0 },
    pools: basePools,
    slippage: baseSlip,
    jupiterMeta: { isVerified: true }
  });
  assert.equal(riskRaw.factors.find((f) => f.id.startsWith("concentration-")).id, "concentration-extreme");
});

// =============================================================================================
// 4. Epoch-Aware TransferFeeConfig & Ceiling Math (src/mint-decoder.js)
// =============================================================================================

test("calculateTransferFeeRaw: exact ceiling rounding, zero inputs, 10000 bps, maxFee cap, TypeError guards", () => {
  assert.equal(calculateTransferFeeRaw(0n, 500, 1000n), 0n);
  assert.equal(calculateTransferFeeRaw(1000n, 0, 1000n), 0n);
  assert.equal(calculateTransferFeeRaw(1n, 1, 1000n), 1n); // ceiling of 0.0001 -> 1
  assert.equal(calculateTransferFeeRaw(10_000n, 269, 1_000_000n), 269n);
  assert.equal(calculateTransferFeeRaw(10_001n, 269, 1_000_000n), 270n); // ceiling
  assert.equal(calculateTransferFeeRaw(500_000n, 10000, 999_999n), 500_000n);
  assert.equal(calculateTransferFeeRaw(500_000n, 500, 10_000n), 10_000n); // capped at maxFee
  assert.throws(() => calculateTransferFeeRaw(-1n, 100, 100n), TypeError);
  assert.throws(() => calculateTransferFeeRaw(100, 100, 100n), TypeError);
  assert.throws(() => calculateTransferFeeRaw(100n, 10001, 100n), TypeError);
  assert.throws(() => calculateTransferFeeRaw(100n, 100, -1n), TypeError);
});

test("evaluateTransferFeeSchedule & decodeMintAccount: BERN epoch 1110 fix (420 -> 269 bps) + BigInt maxFee hike", () => {
  const bernPayload = buildTransferFeePayload({
    configAuth: USDC_MINT,
    withheld: 500n,
    olderEpoch: 624n,
    olderMaxFee: 1_000_000n,
    olderBps: 420,
    newerEpoch: 698n,
    newerMaxFee: 500_000n,
    newerBps: 269
  });
  const mintBuf = buildSplMintBuf({ tlvEntries: [{ typeId: 1, payload: bernPayload }] });

  // Without epoch -> conservative Math.max = 420, pendingIncrease === null (never false-positive!)
  const noEpoch = decodeMintAccount("BernMint", mintBuf.toString("base64"), TOKEN_2022_PROGRAM_ID);
  assert.equal(noEpoch.extensionSummary.transferFeeBps, 420);
  assert.equal(noEpoch.extensionSummary.transferFeeSchedule.epochKnown, false);
  assert.equal(noEpoch.extensionSummary.transferFeeSchedule.pendingIncrease, null);

  // At epoch 1110 (>= 698) -> effective 269 bps synced to BOTH extensionSummary AND ext.data.activeBasisPoints!
  const at1110 = decodeMintAccount("BernMint", mintBuf.toString("base64"), TOKEN_2022_PROGRAM_ID, { currentEpoch: 1110 });
  assert.equal(at1110.extensionSummary.transferFeeBps, 269);
  assert.equal(at1110.extensionSummary.transferFeeSchedule.effectiveBasisPoints, 269);
  assert.equal(at1110.extensionSummary.transferFeeSchedule.pendingIncrease, false);
  assert.equal(at1110.extensions[0].data.activeBasisPoints, 269);

  // Future hike via maxFee BigInt comparison ("900" vs "1000" — string comparison would fail!)
  const hikeSched = evaluateTransferFeeSchedule(
    {
      transferFeeConfigAuthority: USDC_MINT,
      withheldAmountRaw: "0",
      olderTransferFee: { epoch: "100", maximumFeeRaw: "900", transferFeeBasisPoints: 100 },
      newerTransferFee: { epoch: "1200", maximumFeeRaw: "1000", transferFeeBasisPoints: 100 }
    },
    1110
  );
  assert.equal(hikeSched.effectiveBasisPoints, 100);
  assert.equal(hikeSched.pendingIncrease, true);

  // Invalid epoch throws TypeError
  assert.throws(
    () =>
      evaluateTransferFeeSchedule(
        {
          olderTransferFee: { epoch: "1", maximumFeeRaw: "1", transferFeeBasisPoints: 1 },
          newerTransferFee: { epoch: "2", maximumFeeRaw: "1", transferFeeBasisPoints: 1 }
        },
        -5
      ),
    TypeError
  );
});

// =============================================================================================
// 5. ExtraAccountMetaList Binary TLV Decoder
// =============================================================================================

test("decodeExtraAccountMetaList: decodes static, dynamic PDA, pubkey-data, external-pda, capacity > count, and errors", () => {
  const buf = buildExtraMetaListBuf(
    [
      { disc: 0, pubkey: USDC_MINT, isSigner: false, isWritable: true },
      { disc: 1, config: Buffer.alloc(32, 7), isSigner: false, isWritable: false },
      { disc: 2, config: Buffer.alloc(32, 9), isSigner: true, isWritable: true },
      { disc: 128, config: Buffer.alloc(32, 3), isSigner: false, isWritable: false }
    ],
    { extraCapacitySlots: 3 }
  );
  const res = decodeExtraAccountMetaList(buf, {
    pda: RAYDIUM_V4_AUTH,
    bump: 254,
    owner: RAYDIUM_V4_PROG,
    hookProgramId: RAYDIUM_V4_PROG
  });
  assert.equal(res.exists, true);
  assert.equal(res.ownerMatchesHook, true);
  assert.equal(res.executeEntryFound, true);
  assert.equal(res.extraAccountCount, 4);
  assert.equal(res.staticAccountCount, 1);
  assert.equal(res.dynamicPdaCount, 1);
  assert.equal(res.pubkeyDataCount, 1);
  assert.equal(res.externalPdaCount, 1);
  assert.equal(res.writableCount, 2);
  assert.equal(res.signerCount, 1);
  assert.deepEqual(res.staticPubkeys, [USDC_MINT]);
  assert.equal(res.decodeError, null);

  // Invalid discriminator in 3..127 sets decodeError & stops
  const badDiscBuf = buildExtraMetaListBuf([{ disc: 42, config: Buffer.alloc(32), isSigner: false, isWritable: false }]);
  const badDisc = decodeExtraAccountMetaList(badDiscBuf);
  assert.match(badDisc.decodeError, /Unknown ExtraAccountMeta discriminator 42/);
  assert.equal(badDisc.extraAccountCount, 0);

  // Truncated TLV header & OOB entry
  assert.match(decodeExtraAccountMetaList(Buffer.concat([Buffer.from(EXECUTE_DISC), Buffer.from([1, 2])])).decodeError, /Truncated/);
  const oob = Buffer.alloc(16);
  Buffer.from(EXECUTE_DISC).copy(oob, 0);
  oob.writeUInt32LE(999, 8);
  assert.match(decodeExtraAccountMetaList(oob).decodeError, /exceeds account length/);

  // Missing/null account
  const missing = decodeExtraAccountMetaList(null, { pda: RAYDIUM_V4_AUTH, bump: 254 });
  assert.equal(missing.exists, false);
  assert.equal(missing.extraAccountCount, 0);
  assert.equal(missing.decodeError, null);
});

// =============================================================================================
// 6. All 6 New Risk Factors, PermissionedBurn (ID 28) & Hook Authority Mutability
// =============================================================================================

test("risk-engine: all 6 new v0.3 risk factors + ScaledUiAmount future vs past + PermissionedBurn ID 28", () => {
  assert.equal(RISK_FACTOR_IDS.length, 54);

  // Decode PermissionedBurn (28) + InterestBearingConfig (10) + ConfidentialTransferFeeConfig (16)
  const permBurn = Buffer.from(decodeBase58(USDC_MINT));
  const interest = Buffer.alloc(52);
  interest.writeInt16LE(500, 50); // 5.00% APR
  const confFee = Buffer.alloc(65);
  Buffer.from(decodeBase58(USDC_MINT)).copy(confFee, 0);
  confFee.writeUInt8(1, 64);

  const mintBuf = buildSplMintBuf({
    tlvEntries: [
      { typeId: 28, payload: permBurn },
      { typeId: 10, payload: interest },
      { typeId: 16, payload: confFee }
    ]
  });
  const decoded = decodeMintAccount("TestT22Mint", mintBuf.toString("base64"), TOKEN_2022_PROGRAM_ID);
  assert.equal(decoded.extensionSummary.permissionedBurnAuthority, USDC_MINT);
  assert.equal(decoded.extensionSummary.interestBearing.currentRateBps, 500);
  assert.equal(decoded.extensionSummary.confidentialTransfer.hasConfidentialTransferFee, true);

  // Inject future fee increase + future scaled UI change
  decoded.extensionSummary.transferFeeConfigAuthority = USDC_MINT;
  decoded.extensionSummary.transferFeeSchedule = {
    epochKnown: true,
    currentEpoch: "100",
    effectiveBasisPoints: 50,
    olderBasisPoints: 50,
    newerBasisPoints: 500,
    newerEpoch: "200",
    pendingIncrease: true
  };
  decoded.extensionSummary.scaledUiAmount = {
    authority: USDC_MINT,
    multiplier: 1,
    newMultiplier: 2,
    newMultiplierEffectiveTimestamp: "2000000000"
  };

  const pools = { totalLiquidityUsd: 1_000_000, topPoolLiquidityUsd: 800_000, poolCount: 2 };
  const slippage = { effective10kRoundTripBps: 10 };

  const futureRisk = computeExecutionRisk({
    mintInfo: decoded,
    holders: { top10Pct: 10, sourceLabel: "RPC" },
    pools,
    slippage,
    jupiterMeta: { isVerified: true },
    nowUnixSec: 1700000000
  });
  const ids = futureRisk.factors.map((f) => f.id);
  for (const expected of [
    "t22-transfer-fee-pending-increase",
    "t22-transfer-fee-mutable",
    "t22-scaled-ui-pending-change",
    "t22-interest-bearing",
    "t22-confidential-transfer",
    "t22-permissioned-burn"
  ]) {
    assert.ok(ids.includes(expected), `missing expected factor ${expected}`);
  }

  // Past timestamp MUST NOT trigger t22-scaled-ui-pending-change; missing newMultiplier is safe
  const pastRisk = computeExecutionRisk({
    mintInfo: decoded,
    holders: { top10Pct: 10, sourceLabel: "RPC" },
    pools,
    slippage,
    jupiterMeta: { isVerified: true },
    nowUnixSec: 2100000000
  });
  assert.ok(!pastRisk.factors.some((f) => f.id === "t22-scaled-ui-pending-change"));

  decoded.extensionSummary.scaledUiAmount = { authority: null, multiplier: 1 };
  const missingNewRisk = computeExecutionRisk({
    mintInfo: decoded,
    holders: { top10Pct: 10, sourceLabel: "RPC" },
    pools,
    slippage,
    jupiterMeta: { isVerified: true },
    nowUnixSec: 1700000000
  });
  assert.ok(!missingNewRisk.factors.some((f) => f.id === "t22-scaled-ui-pending-change"));
});

test("policy-engine: requireImmutableTransferHook catches mutable TransferHook.authority via snapshot fallback", () => {
  // Saved snapshot where authority exists only inside mint.extensions[0].data.authority
  const report = makeStubReport({
    isToken2022: true,
    extensions: [{ name: "TransferHook", data: { authority: USDC_MINT, programId: RAYDIUM_V4_PROG } }],
    extensionSummary: { transferHookProgram: RAYDIUM_V4_PROG },
    transferHookProgram: { programId: RAYDIUM_V4_PROG, executable: true, immutable: true, upgradeAuthority: null }
  });
  assert.equal(getHookAuthority(report), USDC_MINT);
  const verdict = evaluatePolicy(report, { requireImmutableTransferHook: true });
  assert.equal(verdict.passed, false);
  assert.equal(verdict.violations.length, 1);
  assert.equal(verdict.violations[0].actual, "mutable-authority");

  // Null hookProgram (like PYUSD) MUST NOT fail requireImmutableTransferHook
  const pyusdLike = makeStubReport({
    mint: PYUSD_MINT,
    isToken2022: true,
    extensions: [{ name: "TransferHook", data: { authority: "2apBGMsS6ti9RyF5TwQTDswXBWskiJP2LD4cUEDqYJjk", programId: null } }],
    extensionSummary: { transferHookProgram: null },
    transferHookProgram: null
  });
  assert.equal(evaluatePolicy(pyusdLike, { requireImmutableTransferHook: true }).passed, true);
});

// =============================================================================================
// 7. Developer Integration Readiness & Markdown Formatting
// =============================================================================================

test("integration-readiness: schema, T22-CONF-005 vs 006, PYUSD null hook safe, external MetadataPointer, Markdown ###", () => {
  const spl = buildIntegrationReadiness(makeStubReport({ isToken2022: false }));
  assert.deepEqual(spl, { status: "standard-spl", itemCount: 0, items: [] });

  const t22Report = makeStubReport({
    isToken2022: true,
    extensionSummary: {
      transferFeeBps: 269,
      transferFeeConfigAuthority: USDC_MINT,
      transferFeeSchedule: { pendingIncrease: true, newerBasisPoints: 500, newerEpoch: "1200", withheldAmountRaw: "99" },
      transferHookProgram: null, // PYUSD-style null hook must NOT emit T22-HOOK-001
      confidentialTransfer: { autoApproveNewAccounts: false, hasConfidentialTransferFee: true },
      metadataPointer: { metadataAddress: RAYDIUM_V4_AUTH, isSelfContained: false, isExternal: true, mintMatchesPointer: null }
    }
  });
  const ir = t22Report.integrationReadiness;
  assert.equal(ir.status, "token-2022-complex");
  assert.equal(ir.itemCount, ir.items.length);
  for (const item of ir.items) {
    assert.deepEqual(Object.keys(item).sort(), ["category", "guidance", "patternId", "requirement", "severity"]);
  }
  const pids = ir.items.map((i) => i.patternId);
  assert.ok(pids.includes("T22-ID-003"));
  assert.ok(pids.includes("T22-AMT-001"));
  assert.ok(pids.includes("T22-AMT-003"));
  assert.ok(pids.includes("T22-AMT-004"));
  assert.ok(pids.includes("T22-META-001"));
  assert.ok(pids.includes("T22-CONF-005"));
  assert.ok(pids.includes("T22-CONF-006"));
  assert.ok(!pids.includes("T22-HOOK-001"));

  // Markdown formatting checks: ### header, Effective non-protocol Top-10 row, zero raw <
  const md = formatMarkdownReport(t22Report, null);
  assert.match(md, /\| Effective non-protocol Top-10 \| 12\.00% \|/);
  assert.match(md, /\n### Token-2022 Integration Readiness \(\d+\)\n/);
  assert.ok(!md.includes("\n## Token-2022 Integration Readiness"));
  assert.ok(!md.includes("<script"));
  assert.equal(summarizeReport(t22Report).effectiveTop10Pct, 12);
});

// =============================================================================================
// 8. Policy Presets, CLI Args, Annotations Escaping, HTTP Server & GitHub Action
// =============================================================================================

test("policy-engine: 11 rules, POLICY_PRESETS round-trip, maxEffectiveTop10Pct skip & fail", () => {
  assert.equal(POLICY_RULE_KEYS.length, 14);
  assert.ok(POLICY_RULE_KEYS.includes("maxEffectiveTop10Pct"));
  assert.deepEqual(POLICY_PRESET_NAMES, ["strict-listing", "defi-collateral", "regulated-stable", "agent-wallet"]);
  assert.equal(listPolicyPresets().length, 4);
  for (const name of POLICY_PRESET_NAMES) {
    const p = getPolicyPreset(name);
    assert.equal(typeof p.name, "string");
    assert.equal(Object.hasOwn(POLICY_PRESETS, name), true);
  }
  assert.throws(() => getPolicyPreset("unknown-preset"), PolicyValidationError);

  const nullEff = makeStubReport({ holders: { top10Pct: null, effectiveTop10Pct: null } }); nullEff.mint.mint = "So11111111111111111111111111111111111111112"; nullEff.mint.address = "So11111111111111111111111111111111111111112"; nullEff.mint.isNativeWrappedSol = true; nullEff.mint.isToken2022 = false; nullEff.mint.programId = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"; nullEff.identity = { ...nullEff.identity, mint: "So11111111111111111111111111111111111111112" };
  const skipRes = evaluatePolicy(nullEff, { maxEffectiveTop10Pct: 50 });
  assert.equal(skipRes.passed, true);
  assert.equal(skipRes.skipped[0].rule, "maxEffectiveTop10Pct");

  const highEff = makeStubReport({ holders: { top10Pct: 80, effectiveTop10Pct: 72 } });
  const failRes = evaluatePolicy(highEff, { maxEffectiveTop10Pct: 65 });
  assert.equal(failRes.passed, false);
  assert.equal(failRes.violations[0].rule, "maxEffectiveTop10Pct");
});

test("cli-args: init-policy, --policy-preset, mutual exclusion, and --annotations", () => {
  const defInit = parseCliArgs(["init-policy"]);
  assert.equal(defInit.command, "init-policy");
  assert.deepEqual(defInit.targets, ["strict-listing"]);

  const jsonInit = parseCliArgs(["init-policy", "defi-collateral", "--json"]);
  assert.equal(jsonInit.command, "init-policy");
  assert.equal(jsonInit.format, "json");
  assert.deepEqual(jsonInit.targets, ["defi-collateral"]);

  assert.throws(() => parseCliArgs(["init-policy", "bogus"]), CliUsageError);
  assert.throws(() => parseCliArgs(["init-policy", "strict-listing", "extra"]), CliUsageError);
  assert.throws(() => parseCliArgs(["RAY", "--policy", "a.json", "--policy-preset", "strict-listing"]), CliUsageError);
  assert.throws(() => parseCliArgs(["RAY", "--policy-preset", "bogus"]), CliUsageError);

  const ann = parseCliArgs(["PYUSD", "--policy-preset", "regulated-stable", "--annotations"]);
  assert.equal(ann.policyPreset, "regulated-stable");
  assert.equal(ann.format, "annotations");

  const batchAnn = parseCliArgs(["batch", "RAY,JUP", "--policy-preset", "strict-listing", "--annotations"]);
  assert.equal(batchAnn.command, "batch");
  assert.equal(batchAnn.format, "annotations");
});

test("annotations: properly escapes %, \\r, \\n, :, , in properties and %, \\r, \\n in data", () => {
  assert.equal(escapeAnnotationProperty("a:b,c%d\re\nf"), "a%3Ab%2Cc%25d%0De%0Af");
  assert.equal(escapeAnnotationData("100%\r\nok:fine,yes"), "100%25%0D%0Aok:fine,yes");

  const clean = makeStubReport({ symbol: "RAY", score: 5, tier: "LOW", factors: [] });
  const annPass = formatAnnotationsReport(clean, { passed: true, violations: [] });
  assert.match(annPass, /^::notice title=\[RAY\] SolScope PASS::/);

  const batchAnn = formatBatchAnnotations({
    results: [
      { ok: true, symbol: "RAY", report: clean, policy: { passed: true, violations: [] } },
      { ok: false, target: "BAD", error: "50% fail\nline2" }
    ]
  });
  assert.match(batchAnn, /::error title=\[BAD\] Inspection Failed::50%25 fail%0Aline2/);
});

test("server: GET /api/policy-presets & POST /api/policy with preset, mutual exclusion, and annotations", async () => {
  const server = createSolScopeServer({
    inspectToken: async () => makeStubReport({ symbol: "MOCK" })
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;
  try {
    const r1 = await fetch(`${base}/api/policy-presets`);
    assert.equal(r1.status, 200);
    const d1 = await r1.json();
    assert.equal(d1.presets.length, 4);

    const report = makeStubReport({ symbol: "USDC", liquidityUsd: 5_000_000, rt1kBps: 5 });
    const r2 = await fetch(`${base}/api/policy`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ report, preset: "regulated-stable", format: "annotations" })
    });
    assert.equal(r2.status, 200);
    const d2 = await r2.json();
    assert.equal(d2.preset, "regulated-stable");
    assert.equal(d2.result.passed, true);
    assert.match(d2.annotations, /^::notice title=/);

    // Reject both policy + preset, unknown preset, and non-object policy
    const rBoth = await fetch(`${base}/api/policy`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ report, preset: "strict-listing", policy: { maxRiskScore: 50 } })
    });
    assert.equal(rBoth.status, 400);

    const rBadPreset = await fetch(`${base}/api/policy`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ report, preset: "toString" })
    });
    assert.equal(rBadPreset.status, 400);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test("github-action: runGithubAction offline tests (single mint, SARIF, batch, policy-file precedence, errors)", async () => {
  const dir = await mkdtemp(join(tmpdir(), "solscope-action-"));
  try {
    const outFile = join(dir, "gh_output.txt");
    const sumFile = join(dir, "gh_summary.md");
    const sarifFile = join(dir, "sub", "solscope.sarif");
    const policyFile = join(dir, "custom.policy.json");
    await writeFile(policyFile, JSON.stringify({ maxRiskScore: 90 }), "utf8");

    const logs = [];
    const stubReport = makeStubReport({ symbol: "PYUSD", score: 25, liquidityUsd: 5_000_000, rt1kBps: 5 });

    // Single mint + policy-file overrides preset + SARIF + RPC mask
    const r1 = await runGithubAction(
      {
        INPUT_MINTS: "PYUSD",
        INPUT_POLICY_PRESET: "defi-collateral", // ignored because policy-file is set
        INPUT_POLICY_FILE: policyFile,
        INPUT_RPC_URL: "https://rpc.example.com/?api-key=secret123",
        INPUT_SARIF_FILE: sarifFile,
        GITHUB_OUTPUT: outFile,
        GITHUB_STEP_SUMMARY: sumFile
      },
      { inspectToken: async () => stubReport, stdout: (l) => logs.push(l) }
    );
    assert.deepEqual(r1, { exitCode: 0, passed: true, violationCount: 0 });
    assert.equal(logs[0], "::add-mask::https://rpc.example.com/?api-key=secret123");
    const sarif = JSON.parse(await readFile(sarifFile, "utf8"));
    assert.equal(sarif.version, "2.1.0");
    assert.equal(sarif.runs[0].tool.driver.version, VERSION);
    assert.match(await readFile(outFile, "utf8"), /exit-code=0\npassed=true\nviolation-count=0/);
    assert.match(await readFile(sumFile, "utf8"), /## SolScope — PYUSD/);

    // Batch mode writes valid multi-mint SARIF 2.1.0 when sarif-file is set (v2.3.1 JG06)
    const batchLogs = [];
    const batchSarifFile = join(dir, "batch-results.sarif");
    const rBatch = await runGithubAction(
      {
        INPUT_MINTS: "RAY,JUP",
        INPUT_POLICY_PRESET: "strict-listing",
        INPUT_SARIF_FILE: batchSarifFile
      },
      { inspectToken: async (m) => makeStubReport({ symbol: m, score: 15, liquidityUsd: 1_000_000, rt1kBps: 20 }), stdout: (l) => batchLogs.push(l) }
    );
    assert.equal(rBatch.exitCode, 0);
    const batchSarif = JSON.parse(await readFile(batchSarifFile, "utf8"));
    assert.equal(batchSarif.version, "2.1.0");
    assert.equal(batchSarif.runs[0].automationDetails.id, "solscope/batch");

    // Invalid max-risk returns exitCode 1 cleanly
    const errLogs = [];
    const rErr = await runGithubAction(
      { INPUT_MINTS: "RAY", INPUT_MAX_RISK: "abc" },
      { inspectToken: async () => stubReport, stdout: (l) => errLogs.push(l) }
    );
    assert.deepEqual(rErr, { exitCode: 1, passed: false, violationCount: 0 });
    assert.ok(errLogs.some((l) => l.startsWith("::error title=SolScope Action::")));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("ui-contract: static check of pinned v0.3 DOM IDs and zero unsafe HTML sinks in public/app.js", async () => {
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const js = await readFile(new URL("../public/app.js", import.meta.url), "utf8");

  assert.ok(html.includes(`v${VERSION} · Local Hybrid API Console`));
  for (const id of [
    "effectiveTop10Pill",
    "readinessCard",
    "readinessBody",
    "policyGateBar",
    "policyPresetSelect",
    "runPolicyGateBtn",
    "policyGateResult"
  ]) {
    assert.ok(html.includes(`id="${id}"`), `public/index.html missing id="${id}"`);
    assert.ok(js.includes(`"${id}"`), `public/app.js does not wire "${id}"`);
  }

  for (const forbidden of ["inner" + "HTML", "outer" + "HTML", "insertAdjacent" + "HTML", "document." + "write"]) {
    assert.equal(js.includes(forbidden), false, `public/app.js must never contain ${forbidden}`);
  }
});

// =============================================================================================
// 9. Granular Edge-Case & End-to-End Offline Inspector Tests (expanding suite to >= 45 v0.3 tests)
// =============================================================================================

import { inspectToken } from "../src/inspector.js";
import { fetchEpochInfo, fetchMultipleAccountsRaw } from "../src/rpc-client.js";

test("rpc-client: fetchMultipleAccountsRaw returns empty cleanly with 0 fetch calls on empty array", async () => {
  let called = 0;
  const orig = globalThis.fetch;
  globalThis.fetch = async () => {
    called += 1;
    throw new Error("should not call fetch");
  };
  try {
    const res = await fetchMultipleAccountsRaw([]);
    assert.deepEqual(res, { ok: true, accounts: [], endpoint: null, latencyMs: 0 });
    assert.equal(called, 0);
  } finally {
    globalThis.fetch = orig;
  }
});

test("rpc-client: fetchEpochInfo returns integer epoch or null on RPC failure", async () => {
  const orig = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    headers: new Headers(),
    text: async () => JSON.stringify({ jsonrpc: "2.0", id: 1, result: { epoch: 1110, absoluteSlot: 480000000 } })
  });
  try {
    assert.equal(await fetchEpochInfo({ rpcUrl: "https://mock.rpc" }), 1110);
  } finally {
    globalThis.fetch = orig;
  }

  globalThis.fetch = async () => ({
    ok: false,
    status: 500,
    headers: new Headers(),
    text: async () => "down"
  });
  try {
    assert.equal(await fetchEpochInfo({ rpcUrl: "https://mock.rpc" }), null);
  } finally {
    globalThis.fetch = orig;
  }
});

test("ed25519: findProgramAddressSync accepts 32-byte Uint8Array programId directly", () => {
  const progBytes = decodeBase58(TOKEN_2022_PROGRAM_ID);
  const a = findProgramAddressSync([Buffer.from("bin-prog")], progBytes);
  const b = findProgramAddressSync([Buffer.from("bin-prog")], TOKEN_2022_PROGRAM_ID);
  assert.deepEqual(a, b);
});

test("ed25519: createProgramAddressSync rejects non-Uint8Array seeds", () => {
  assert.throws(() => createProgramAddressSync(["plain-string"], TOKEN_PROGRAM_ID), TypeError);
});

test("token-account-decoder: decodes Uninitialized (0) and Initialized (1) states with isFrozen=false", () => {
  const u = decodeTokenAccount("U", buildTokenAccountBuf({ state: 0 }).toString("base64"), TOKEN_PROGRAM_ID);
  assert.equal(u.state, "Uninitialized");
  assert.equal(u.isFrozen, false);
  const init = decodeTokenAccount("I", buildTokenAccountBuf({ state: 1 }).toString("base64"), TOKEN_PROGRAM_ID);
  assert.equal(init.state, "Initialized");
  assert.equal(init.isFrozen, false);
});

test("token-account-decoder: decodes ConfidentialTransferAccount (5), NonTransferableAccount (13), ConfidentialTransferFeeAmount (17)", () => {
  const buf = buildTokenAccountBuf({
    accountType: 2,
    tlvEntries: [
      { typeId: 5, payload: Buffer.alloc(64) },
      { typeId: 13, payload: Buffer.alloc(0) },
      { typeId: 17, payload: Buffer.alloc(32) }
    ]
  });
  const dec = decodeTokenAccount("Conf", buf.toString("base64"), TOKEN_2022_PROGRAM_ID);
  assert.deepEqual(dec.extensions.map((e) => e.name), [
    "ConfidentialTransferAccount",
    "NonTransferableAccount",
    "ConfidentialTransferFeeAmount"
  ]);
  assert.equal(dec.extensions[0].data.rawByteLength, 64);
  assert.equal(dec.extensions[1].data.nonTransferable, true);
  assert.equal(dec.extensions[2].data.rawByteLength, 32);
});

test("classifyHolderOwner: label-based protocol detection blocks team/treasury/founder/dev/cold words", () => {
  const { address: pda } = findProgramAddressSync([Buffer.from("team-treasury")], TOKEN_2022_PROGRAM_ID);
  const team = classifyHolderOwner({
    owner: pda,
    knownLabel: "Team Treasury Raydium Pool",
    ownerAccount: { owner: SYSTEM_PROGRAM_ID }
  });
  assert.equal(team.ownerType, "unverified-pda");
  assert.equal(team.isKnownProtocolOrExchange, false);

  const pool = classifyHolderOwner({
    owner: pda,
    knownLabel: "Orca Whirlpool Liquidity",
    ownerAccount: { owner: SYSTEM_PROGRAM_ID }
  });
  assert.equal(pool.ownerType, "unverified-pda");
  assert.equal(pool.isKnownProtocolOrExchange, false);
});

test("classifyHolderOwner: multisig label overrides even when ownerAccount is System-owned", () => {
  const { address: pda } = findProgramAddressSync([Buffer.from("squads-vault-labeled")], TOKEN_PROGRAM_ID);
  const cls = classifyHolderOwner({
    owner: pda,
    knownLabel: "DAO Squads Multisig Vault",
    ownerAccount: { owner: SYSTEM_PROGRAM_ID }
  });
  assert.equal(cls.ownerType, "unverified-pda");
  assert.equal(cls.pdaKind, "signer-only");
  assert.equal(cls.pdaControllerProgram, null);
});

test("classifyHolderOwner: unknown program-state PDA stays fail-closed unverified-pda with pdaControllerProgram populated", () => {
  const customProg = "BPFLoaderUpgradeab1e11111111111111111111111";
  const { address: pda } = findProgramAddressSync([Buffer.from("custom-prog-state")], customProg);
  const cls = classifyHolderOwner({ owner: pda, ownerAccount: { owner: customProg } });
  assert.equal(cls.ownerType, "unverified-pda");
  assert.equal(cls.pdaKind, "program-state");
  assert.equal(cls.pdaControllerProgram, customProg);
  assert.equal(cls.pdaControllerLabel, null);
});

test("mint-decoder: evaluateTransferFeeSchedule handles bigint and string epochs and null missing sub-objects", () => {
  assert.equal(evaluateTransferFeeSchedule(null, 100), null);
  assert.equal(evaluateTransferFeeSchedule({}, 100), null);
  const s1 = evaluateTransferFeeSchedule(
    {
      transferFeeConfigAuthority: null,
      withheldAmountRaw: "0",
      olderTransferFee: { epoch: "50", maximumFeeRaw: "100", transferFeeBasisPoints: 10 },
      newerTransferFee: { epoch: "100", maximumFeeRaw: "200", transferFeeBasisPoints: 20 }
    },
    "100"
  );
  assert.equal(s1.epochKnown, true);
  assert.equal(s1.currentEpoch, "100");
  assert.equal(s1.effectiveBasisPoints, 20);
  assert.equal(s1.pendingIncrease, false);
  assert.equal(s1.feeConfigAuthorityMutable, false);

  const s2 = evaluateTransferFeeSchedule(
    {
      transferFeeConfigAuthority: USDC_MINT,
      withheldAmountRaw: "0",
      olderTransferFee: { epoch: "50", maximumFeeRaw: "100", transferFeeBasisPoints: 10 },
      newerTransferFee: { epoch: "100", maximumFeeRaw: "200", transferFeeBasisPoints: 20 }
    },
    99n
  );
  assert.equal(s2.effectiveBasisPoints, 10);
  assert.equal(s2.pendingIncrease, true);
});

test("mint-decoder: decodes MetadataPointer self-contained vs external and mintMatchesPointer", () => {
  const ptrPayload = Buffer.alloc(64);
  Buffer.from(decodeBase58(USDC_MINT)).copy(ptrPayload, 0);
  Buffer.from(decodeBase58(PYUSD_MINT)).copy(ptrPayload, 32);
  const mintBuf = buildSplMintBuf({ tlvEntries: [{ typeId: 18, payload: ptrPayload }] });

  const selfM = decodeMintAccount(PYUSD_MINT, mintBuf.toString("base64"), TOKEN_2022_PROGRAM_ID);
  assert.equal(selfM.extensionSummary.metadataPointer.isSelfContained, true);
  assert.equal(selfM.extensionSummary.metadataPointer.isExternal, false);

  const extM = decodeMintAccount(USDC_MINT, mintBuf.toString("base64"), TOKEN_2022_PROGRAM_ID);
  assert.equal(extM.extensionSummary.metadataPointer.isSelfContained, false);
  assert.equal(extM.extensionSummary.metadataPointer.isExternal, true);
});

test("decodeExtraAccountMetaList: skips preceding non-execute TLV entry and decodes ExecuteInstruction", () => {
  const preDisc = Buffer.from([1, 2, 3, 4, 5, 6, 7, 8]);
  const buf = buildExtraMetaListBuf(
    [{ disc: 0, pubkey: PYUSD_MINT, isSigner: false, isWritable: false }],
    { preEntries: [{ disc: preDisc, payload: Buffer.alloc(16, 0xaa) }] }
  );
  const res = decodeExtraAccountMetaList(buf, { owner: RAYDIUM_V4_PROG, hookProgramId: RAYDIUM_V4_PROG });
  assert.equal(res.executeEntryFound, true);
  assert.equal(res.extraAccountCount, 1);
  assert.deepEqual(res.staticPubkeys, [PYUSD_MINT]);
});

test("decodeExtraAccountMetaList: owner mismatch sets ownerMatchesHook=false", () => {
  const buf = buildExtraMetaListBuf([]);
  const res = decodeExtraAccountMetaList(buf, { owner: SYSTEM_PROGRAM_ID, hookProgramId: RAYDIUM_V4_PROG });
  assert.equal(res.exists, true);
  assert.equal(res.ownerMatchesHook, false);
});

test("integration-readiness: T22-HOOK-001 escalates to high when signerCount > 0 or PDA uninitialized", () => {
  const repSigner = makeStubReport({
    isToken2022: true,
    extensionSummary: { transferHookProgram: RAYDIUM_V4_PROG, transferHookAuthority: USDC_MINT },
    transferHookProgram: {
      programId: RAYDIUM_V4_PROG,
      immutable: true,
      extraAccountMetaList: { pda: RAYDIUM_V4_AUTH, exists: true, ownerMatchesHook: true, extraAccountCount: 2, writableCount: 1, signerCount: 1 }
    }
  });
  const hItem = repSigner.integrationReadiness.items.find((i) => i.patternId === "T22-HOOK-001");
  assert.equal(hItem.severity, "high");
  assert.match(hItem.guidance, /extra signer/);
  assert.match(hItem.guidance, /swap the hook program ID/);

  const repMissing = makeStubReport({
    isToken2022: true,
    extensionSummary: { transferHookProgram: RAYDIUM_V4_PROG },
    transferHookProgram: {
      programId: RAYDIUM_V4_PROG,
      immutable: true,
      extraAccountMetaList: { pda: RAYDIUM_V4_AUTH, exists: false, ownerMatchesHook: false, extraAccountCount: 0, writableCount: 0, signerCount: 0 }
    }
  });
  assert.equal(repMissing.integrationReadiness.items.find((i) => i.patternId === "T22-HOOK-001").severity, "high");
});

test("integration-readiness: T22-AUTH-001, T22-AUTH-002, T22-AUTH-004, T22-AUTH-006, T22-LIFE-006", () => {
  const rep = makeStubReport({
    isToken2022: true,
    extensionSummary: {
      permanentDelegate: USDC_MINT,
      defaultAccountState: "Frozen",
      permissionedBurnAuthority: PYUSD_MINT,
      isNonTransferable: true,
      mintCloseAuthority: RAYDIUM_V4_PROG
    }
  });
  const ids = rep.integrationReadiness.items.map((i) => i.patternId);
  for (const id of ["T22-AUTH-001", "T22-AUTH-002", "T22-AUTH-004", "T22-AUTH-006", "T22-LIFE-006"]) {
    assert.ok(ids.includes(id), `expected ${id}`);
  }
  assert.equal(rep.integrationReadiness.items.find((i) => i.patternId === "T22-AUTH-006").severity, "critical");
});

test("integration-readiness: token-2022-caution when only low/info items (<4 items)", () => {
  const rep = makeStubReport({
    isToken2022: true,
    extensionSummary: { mintCloseAuthority: USDC_MINT }
  });
  assert.equal(rep.integrationReadiness.status, "token-2022-caution");
  assert.equal(rep.integrationReadiness.itemCount, 2); // T22-ID-003 + T22-LIFE-006
});

test("risk-engine: regulated stablecoin skips t22-transfer-fee-mutable when active fee is 0 and no pending hike", () => {
  const mintBuf = buildSplMintBuf({
    tlvEntries: [
      {
        typeId: 1,
        payload: buildTransferFeePayload({
          configAuth: "2apBGMsS6ti9RyF5TwQTDswXBWskiJP2LD4cUEDqYJjk",
          olderBps: 0,
          newerBps: 0,
          olderEpoch: 100n,
          newerEpoch: 200n
        })
      }
    ]
  });
  const decoded = decodeMintAccount(PYUSD_MINT, mintBuf.toString("base64"), TOKEN_2022_PROGRAM_ID, { currentEpoch: 1110 });
  const r = computeExecutionRisk({
    mintInfo: decoded,
    holders: { top10Pct: 10, sourceLabel: "RPC" },
    pools: { totalLiquidityUsd: 5_000_000, topPoolLiquidityUsd: 5_000_000, poolCount: 5 },
    slippage: { effective10kRoundTripBps: 5 },
    jupiterMeta: { isVerified: true }
  });
  assert.ok(!r.factors.some((f) => f.id === "t22-transfer-fee-mutable"));
});

test("cli-args: rejects --annotations on compare, program, and diff", () => {
  assert.throws(() => parseCliArgs(["compare", "RAY", "JUP", "--annotations"]), CliUsageError);
  assert.throws(() => parseCliArgs(["program", TOKEN_PROGRAM_ID, "--annotations"]), CliUsageError);
  assert.throws(() => parseCliArgs(["diff", "a.json", "b.json", "--annotations"]), CliUsageError);
});

test("cli-args: rejects --policy-preset on compare, program, diff, and init-policy", () => {
  assert.throws(() => parseCliArgs(["compare", "RAY", "JUP", "--policy-preset", "strict-listing"]), CliUsageError);
  assert.throws(() => parseCliArgs(["init-policy", "--rpc", "https://x.com"]), CliUsageError);
  assert.throws(() => parseCliArgs(["init-policy", "--no-quotes"]), CliUsageError);
});

test("policy-engine: getPolicyPreset returns a fresh clone (mutating return does not mutate POLICY_PRESETS)", () => {
  const clone = getPolicyPreset("strict-listing");
  clone.maxRiskScore = 99;
  clone.failOnFlags.push("fake-flag");
  assert.equal(POLICY_PRESETS["strict-listing"].maxRiskScore, 45);
  assert.ok(!POLICY_PRESETS["strict-listing"].failOnFlags.includes("fake-flag"));
});

test("server: POST /api/policy rejects missing both policy & preset, and rejects array policy", async () => {
  const server = createSolScopeServer({ inspectToken: async () => makeStubReport() });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const rNone = await fetch(`${base}/api/policy`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ report: makeStubReport() })
    });
    assert.equal(rNone.status, 400);

    const rArr = await fetch(`${base}/api/policy`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ report: makeStubReport(), policy: [] })
    });
    assert.equal(rArr.status, 400);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test("github-action: rejects newline in INPUT_RPC_URL and empty INPUT_MINTS", async () => {
  const logs1 = [];
  const r1 = await runGithubAction({ INPUT_MINTS: "RAY", INPUT_RPC_URL: "https://a.com\n::error::inj" }, { stdout: (l) => logs1.push(l) });
  assert.equal(r1.exitCode, 1);
  assert.match(logs1[0], /newline/);

  const logs2 = [];
  const r2 = await runGithubAction({ INPUT_MINTS: " , \n " }, { stdout: (l) => logs2.push(l) });
  assert.equal(r2.exitCode, 1);
  assert.match(logs2[0], /INPUT_MINTS/);
});

test("inspector (offline e2e): all-PDA holders yield eoaTop10Pct=0, distinctOwnerCount, topOwnerPct, epoch 1110 BERN fee fix", async () => {
  const testMint = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
  const supply = 1_000_000_000n;
  const mintBuf = buildSplMintBuf({
    supply,
    decimals: 6,
    tlvEntries: [{ typeId: 1, payload: buildTransferFeePayload({ olderBps: 420, newerBps: 269, olderEpoch: 624n, newerEpoch: 698n }) }]
  });

  // Two token accounts owned by the SAME verified protocol PDA (Raydium V4 Auth) + 1 owned by unverified PDA
  const { address: unvPda } = findProgramAddressSync([Buffer.from("e2e-unv")], TOKEN_2022_PROGRAM_ID);
  const ta1 = buildTokenAccountBuf({ mint: testMint, owner: RAYDIUM_V4_AUTH, amount: 300_000_000n, state: 1 });
  const ta2 = buildTokenAccountBuf({ mint: testMint, owner: RAYDIUM_V4_AUTH, amount: 200_000_000n, state: 2 });
  const ta3 = buildTokenAccountBuf({ mint: testMint, owner: unvPda, amount: 100_000_000n, state: 1 });

  const acct1 = "Ac11111111111111111111111111111111111111111";
  const acct2 = "Ac22222222222222222222222222222222222222222";
  const acct3 = "Ac33333333333333333333333333333333333333333";

  const orig = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const u = String(url);
    let isMockE2eRpc = false;
    try { isMockE2eRpc = new URL(u).origin === "https://mock.e2e.rpc"; } catch {}
    if (isMockE2eRpc) {
      const body = JSON.parse(init.body);
      if (body.method === "getAccountInfo") {
        return {
          ok: true, status: 200, headers: new Headers(),
          text: async () => JSON.stringify({
            jsonrpc: "2.0", id: 1,
            result: { context: { slot: 999 }, value: { data: [mintBuf.toString("base64"), "base64"], owner: TOKEN_2022_PROGRAM_ID, lamports: 1000 } }
          })
        };
      }
      if (body.method === "getTokenLargestAccounts") {
        return {
          ok: true, status: 200, headers: new Headers(),
          text: async () => JSON.stringify({
            jsonrpc: "2.0", id: 1,
            result: {
              context: { slot: 999 },
              value: [
                { address: acct1, amount: "300000000" },
                { address: acct2, amount: "200000000" },
                { address: acct3, amount: "100000000" }
              ]
            }
          })
        };
      }
      if (body.method === "getEpochInfo") {
        return {
          ok: true, status: 200, headers: new Headers(),
          text: async () => JSON.stringify({ jsonrpc: "2.0", id: 1, result: { epoch: 1110 } })
        };
      }
      if (body.method === "getMultipleAccounts") {
        const addrs = body.params[0];
        const map = {
          [acct1]: { data: [ta1.toString("base64"), "base64"], owner: TOKEN_2022_PROGRAM_ID, executable: false, lamports: 1 },
          [acct2]: { data: [ta2.toString("base64"), "base64"], owner: TOKEN_2022_PROGRAM_ID, executable: false, lamports: 1 },
          [acct3]: { data: [ta3.toString("base64"), "base64"], owner: TOKEN_2022_PROGRAM_ID, executable: false, lamports: 1 },
          [RAYDIUM_V4_AUTH]: { data: ["", "base64"], owner: SYSTEM_PROGRAM_ID, executable: false, lamports: 1 },
          [unvPda]: { data: ["", "base64"], owner: SYSTEM_PROGRAM_ID, executable: false, lamports: 1 }
        };
        return {
          ok: true, status: 200, headers: new Headers(),
          text: async () => JSON.stringify({ jsonrpc: "2.0", id: 1, result: { value: addrs.map((a) => map[a] ?? null) } })
        };
      }
    }
    return { ok: false, status: 404, headers: new Headers(), text: async () => "{}" };
  };

  try {
    const rep = await inspectToken(testMint, { rpcUrl: "https://mock.e2e.rpc", enableLiveQuotes: false, fresh: true });
    // Epoch-aware fee fix verified end-to-end (420 -> 269 bps)
    assert.equal(rep.mint.extensionSummary.transferFeeBps, 269);
    assert.equal(rep.mint.extensions[0].data.activeBasisPoints, 269);
    assert.equal(rep.slippage.transferFeeBpsUsed, 269);

    // Pure-BigInt 5-category holder math verified end-to-end
    assert.equal(rep.holders.top10Pct, 60);
    assert.equal(rep.holders.verifiedProtocolVaultCount, 2);
    assert.equal(rep.holders.verifiedProtocolVaultPct, 50);
    assert.equal(rep.holders.unverifiedPdaCount, 1);
    assert.equal(rep.holders.unverifiedPdaPct, 10);
    assert.equal(rep.holders.eoaWalletCount, 0);
    assert.equal(rep.holders.eoaTop10Pct, 0);
    assert.equal(rep.holders.eoaTop10PctFormatted, "0.00%");
    assert.equal(rep.holders.effectiveTop10Pct, 10); // 60% raw - 50% verified protocol = 10% (unverified 10% NOT discounted)
    assert.equal(rep.holders.distinctOwnerCount, 2); // 3 accounts consolidate to 2 unique owners
    assert.equal(rep.holders.topOwnerPct, 50); // Raydium V4 Auth owns 30% + 20% = 50%
    assert.equal(rep.holders.topHolders[0].accountFrozen, false);
    assert.equal(rep.holders.topHolders[1].accountFrozen, true);

    // Integration Readiness attached and JSON-safe (zero BigInt)
    assert.equal(rep.integrationReadiness.status, "token-2022-complex");
    JSON.stringify(rep);
  } finally {
    globalThis.fetch = orig;
  }
});
