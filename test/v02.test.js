// SolScope v0.2.0 — deterministic offline test suite (zero network: HTTP tests use an ephemeral local port
// with injected inspector stubs; CLI tests only exercise code paths that never reach an RPC).

import test, { after, before, describe } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

import { decodeBase58, encodeBase58, isValidSolanaAddress } from "../src/base58.js";
import { CliUsageError, parseCliArgs } from "../src/cli-args.js";
import {
  BatchInputError,
  compareReports,
  formatBatchMarkdown,
  formatCompareMarkdown,
  normalizeBatchInputs,
  runBatch
} from "../src/compare-engine.js";
import { diffReports, formatDiffMarkdown, formatDiffPretty } from "../src/diff-engine.js";
import { decodeMintAccount } from "../src/mint-decoder.js";
import {
  ALLOWED_POLICY_KEYS,
  evaluatePolicy,
  formatMarkdownReport,
  formatSarifReport,
  listRejectedPolicyKeys,
  normalizeFactorId,
  parsePolicyObject,
  POLICY_RULE_KEYS,
  PolicyValidationError
} from "../src/policy-engine.js";
import { TOKEN_2022_PROGRAM_ID } from "../src/presets.js";
import {
  BPF_LOADER_1_PROGRAM_ID,
  BPF_LOADER_2_PROGRAM_ID,
  BPF_LOADER_UPGRADEABLE_PROGRAM_ID,
  decodeProgramDataAccount,
  decodeUpgradeableProgramAccount,
  inspectProgram
} from "../src/program-inspector.js";
import { computeExecutionRisk, RISK_FACTOR_CATALOG, RISK_FACTOR_IDS } from "../src/risk-engine.js";
import { BODY_LIMITS, createSolScopeServer, resolvePublicPath } from "../src/server.js";
import { VERSION } from "../src/version.js";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const KEY_A = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
const KEY_B = "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R";
const MINT = "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo";
const U64_MAX = 18446744073709551615n;

const pk = (address) => Buffer.from(decodeBase58(address));

function tlv(typeId, payload) {
  const header = Buffer.alloc(4);
  header.writeUInt16LE(typeId, 0);
  header.writeUInt16LE(payload.length, 2);
  return Buffer.concat([header, payload]);
}

function decodeT22(...entries) {
  const header = Buffer.alloc(166);
  header.writeBigUInt64LE(1_000_000_000_000n, 36);
  header.writeUInt8(6, 44);
  header.writeUInt8(1, 45);
  header.writeUInt8(1, 165); // AccountType::Mint
  return decodeMintAccount(MINT, Buffer.concat([header, ...entries]).toString("base64"), TOKEN_2022_PROGRAM_ID);
}

function scaledUiPayload({ authority = KEY_A, multiplier = 1.5, timestamp = 1893456000n, newMultiplier = 2 } = {}) {
  const p = Buffer.alloc(56);
  if (authority) pk(authority).copy(p, 0);
  p.writeDoubleLE(multiplier, 32);
  p.writeBigInt64LE(timestamp, 40);
  p.writeDoubleLE(newMultiplier, 48);
  return p;
}

// ---------------------------------------------------------------------------------------------
// 1. Token-2022 TLV decoders
// ---------------------------------------------------------------------------------------------

test("TLV: InterestBearingConfig (52B) decodes all five fields with i64 timestamps as strings", () => {
  const p = Buffer.alloc(52);
  pk(KEY_A).copy(p, 0);
  p.writeBigInt64LE(1700000000n, 32);
  p.writeInt16LE(-250, 40);
  p.writeBigInt64LE(1800000000n, 42);
  p.writeInt16LE(500, 50);
  const ext = decodeT22(tlv(10, p)).extensions[0];
  assert.equal(ext.name, "InterestBearingConfig");
  assert.equal(ext.byteLength, 52);
  assert.deepEqual(ext.data, {
    rateAuthority: KEY_A,
    initializationTimestamp: "1700000000",
    preUpdateAverageRateBps: -250,
    lastUpdateTimestamp: "1800000000",
    currentRateBps: 500
  });
});

test("TLV: GroupPointer and GroupMemberPointer (64B) decode authority + address, zero key => null", () => {
  const group = Buffer.concat([pk(KEY_A), pk(KEY_B)]);
  const member = Buffer.concat([Buffer.alloc(32), pk(KEY_B)]);
  const decoded = decodeT22(tlv(20, group), tlv(22, member));
  assert.deepEqual(decoded.extensions[0].data, { authority: KEY_A, groupAddress: KEY_B });
  assert.equal(decoded.extensions[1].name, "GroupMemberPointer");
  assert.deepEqual(decoded.extensions[1].data, { authority: null, memberAddress: KEY_B });
});

test("TLV: TokenGroup (80B) keeps u64 size/maxSize exact beyond MAX_SAFE_INTEGER", () => {
  const p = Buffer.alloc(80);
  pk(KEY_A).copy(p, 0);
  pk(MINT).copy(p, 32);
  p.writeBigUInt64LE(9007199254740993n, 64);
  p.writeBigUInt64LE(U64_MAX, 72);
  assert.deepEqual(decodeT22(tlv(21, p)).extensions[0].data, {
    updateAuthority: KEY_A,
    mint: MINT,
    size: "9007199254740993",
    maxSize: "18446744073709551615"
  });
});

test("TLV: TokenGroupMember (72B) decodes mint, group and u64 memberNumber", () => {
  const p = Buffer.alloc(72);
  pk(MINT).copy(p, 0);
  pk(KEY_B).copy(p, 32);
  p.writeBigUInt64LE(42n, 64);
  assert.deepEqual(decodeT22(tlv(23, p)).extensions[0].data, { mint: MINT, group: KEY_B, memberNumber: "42" });
});

test("TLV: ConfidentialMintBurn (196B) reads pubkey @100 and non-zero ciphertext flags", () => {
  const active = Buffer.alloc(196);
  active[3] = 7; // confidential supply ciphertext (0..64)
  pk(KEY_B).copy(active, 100);
  active[150] = 1; // pending burn ciphertext (132..196)
  assert.deepEqual(decodeT22(tlv(24, active)).extensions[0].data, {
    supplyElgamalPubkey: KEY_B,
    hasNonZeroConfidentialSupply: true,
    hasNonZeroPendingBurn: true
  });

  const decryptableOnly = Buffer.alloc(196);
  decryptableOnly[80] = 9; // decryptable supply (64..100) must not trip either flag
  assert.deepEqual(decodeT22(tlv(24, decryptableOnly)).extensions[0].data, {
    supplyElgamalPubkey: null,
    hasNonZeroConfidentialSupply: false,
    hasNonZeroPendingBurn: false
  });
});

test("TLV: truncated ConfidentialMintBurn records rawByteLength and decodeError fail-closed", () => {
  const ext = decodeT22(tlv(24, Buffer.alloc(195, 1))).extensions[0];
  assert.equal(ext.name, "ConfidentialMintBurn");
  assert.equal(ext.data.rawByteLength, 195);
  assert.ok(typeof ext.decodeError === "string" && ext.decodeError.includes("196"));
});

test("TLV: ScaledUiAmount is 56B (not 64B) — authority, f64 multiplier, i64 timestamp, f64 newMultiplier", () => {
  const decoded = decodeT22(tlv(25, scaledUiPayload()));
  const ext = decoded.extensions[0];
  assert.equal(ext.name, "ScaledUiAmount");
  assert.equal(ext.byteLength, 56);
  const expected = { authority: KEY_A, multiplier: 1.5, newMultiplierEffectiveTimestamp: "1893456000", newMultiplier: 2 };
  assert.deepEqual(ext.data, expected);
  assert.deepEqual(decoded.extensionSummary.scaledUiAmount, {
    authority: KEY_A,
    multiplier: 1.5,
    newMultiplier: 2,
    newMultiplierEffectiveTimestamp: "1893456000"
  });
  // Revoked authority (all-zero key) is null.
  assert.equal(decodeT22(tlv(25, scaledUiPayload({ authority: null }))).extensionSummary.scaledUiAmount.authority, null);
});

test("TLV: truncated ScaledUiAmount (55B) is guarded and leaves the summary null", () => {
  const decoded = decodeT22(tlv(25, Buffer.alloc(55, 1)));
  assert.deepEqual(decoded.extensions[0].data, { rawByteLength: 55, malformed: true });
  assert.equal(decoded.extensionSummary.scaledUiAmount, null);
});

test("TLV: a TLV whose declared length overruns the account stops the walk without throwing", () => {
  const overrun = Buffer.alloc(4 + 10);
  overrun.writeUInt16LE(25, 0);
  overrun.writeUInt16LE(56, 2); // claims 56 bytes, only 10 follow
  const decoded = decodeT22(tlv(22, Buffer.concat([pk(KEY_A), pk(KEY_B)])), overrun);
  assert.equal(decoded.extensions.length, 2);
  assert.equal(decoded.extensions[0].name, "GroupMemberPointer");
  assert.ok(Boolean(decoded.extensions[1].decodeError), "v1.4.4 fail-closed: overrun TLV recorded with decodeError");
});

test("decoded mint is JSON-safe (no BigInt), keeps every v0.1.0 summary key and adds mint.address", () => {
  const group = Buffer.alloc(80);
  group.writeBigUInt64LE(U64_MAX, 72);
  const decoded = decodeT22(tlv(10, Buffer.alloc(52)), tlv(21, group), tlv(23, Buffer.alloc(72)), tlv(24, Buffer.alloc(196)), tlv(25, scaledUiPayload()));
  const roundTripped = JSON.parse(JSON.stringify(decoded));
  assert.equal(roundTripped.extensions.length, 5);
  assert.equal(decoded.address, MINT);
  assert.equal(decoded.mint, MINT);
  for (const key of [
    "count", "names", "transferFeeBps", "hasActiveTransferFee", "permanentDelegate", "transferHookProgram",
    "defaultAccountState", "mintCloseAuthority", "isPausable", "isPaused", "isNonTransferable", "inlineMetadata"
  ]) {
    assert.ok(key in decoded.extensionSummary, `extensionSummary.${key} must be preserved`);
  }
});

// ---------------------------------------------------------------------------------------------
// 2. BPFLoaderUpgradeable program inspector
// ---------------------------------------------------------------------------------------------

function programAccount(programDataAddress) {
  const buf = Buffer.alloc(36);
  buf.writeUInt32LE(2, 0);
  pk(programDataAddress).copy(buf, 4);
  return buf;
}

function programDataAccount({ slot = 312345678n, authority = KEY_B, length } = {}) {
  const buf = Buffer.alloc(length ?? (authority ? 45 + 64 : 13));
  buf.writeUInt32LE(3, 0);
  buf.writeBigUInt64LE(slot, 4);
  buf.writeUInt8(authority ? 1 : 0, 12);
  if (authority && buf.length >= 45) pk(authority).copy(buf, 13);
  return buf;
}

test("program: Program account (36B, tag 2) yields the ProgramData address", () => {
  const decoded = decodeUpgradeableProgramAccount(programAccount(KEY_B).toString("base64"));
  assert.equal(decoded.ok, true);
  assert.equal(decoded.state, "Program");
  assert.equal(decoded.programDataAddress, KEY_B);
});

test("program: legacy loaders, wrong tags and short buffers are identified without throwing", () => {
  const elf = Buffer.from("7f454c46020101000000", "hex").toString("base64");
  const legacy2 = decodeUpgradeableProgramAccount(elf, BPF_LOADER_2_PROGRAM_ID);
  assert.deepEqual([legacy2.ok, legacy2.loaderType, legacy2.state, legacy2.programDataAddress], [false, "bpf-loader-2", "LegacyProgram", null]);
  assert.equal(decodeUpgradeableProgramAccount(elf, BPF_LOADER_1_PROGRAM_ID).loaderType, "bpf-loader-1-deprecated");
  assert.equal(decodeUpgradeableProgramAccount(elf, TOKEN_2022_PROGRAM_ID).state, "NotAProgramLoader");

  assert.equal(decodeUpgradeableProgramAccount(Buffer.alloc(3).toString("base64")).ok, false);
  assert.equal(decodeUpgradeableProgramAccount(programAccount(KEY_B).subarray(0, 35).toString("base64")).ok, false);
  const buffer = decodeUpgradeableProgramAccount(programDataAccount().toString("base64"));
  assert.deepEqual([buffer.ok, buffer.state, buffer.programDataAddress], [false, "ProgramData", null]);
  assert.equal(decodeUpgradeableProgramAccount(null).ok, false);
  for (const id of [BPF_LOADER_UPGRADEABLE_PROGRAM_ID, BPF_LOADER_2_PROGRAM_ID, BPF_LOADER_1_PROGRAM_ID]) {
    assert.equal(isValidSolanaAddress(id), true);
  }
});

test("program: ProgramData with upgrade authority (>= 45B) is upgradeable", () => {
  const decoded = decodeProgramDataAccount(programDataAccount().toString("base64"));
  assert.deepEqual(
    { ok: decoded.ok, slot: decoded.lastDeploySlot, has: decoded.hasUpgradeAuthority, auth: decoded.upgradeAuthority, immutable: decoded.immutable },
    { ok: true, slot: 312345678, has: true, auth: KEY_B, immutable: false }
  );
  assert.equal(typeof decoded.lastDeploySlot, "number");
});

test("program: ProgramData with no upgrade authority is accepted at exactly 13B and is immutable", () => {
  const decoded = decodeProgramDataAccount(programDataAccount({ authority: null }).toString("base64"));
  assert.deepEqual(
    { ok: decoded.ok, slot: decoded.lastDeploySlot, has: decoded.hasUpgradeAuthority, auth: decoded.upgradeAuthority, immutable: decoded.immutable },
    { ok: true, slot: 312345678, has: false, auth: null, immutable: true }
  );
});

test("program: truncated / malformed ProgramData never throws and is never reported immutable", () => {
  const cases = [
    programDataAccount({ length: 44 }), // claims an authority but is 1 byte short
    programDataAccount({ authority: null }).subarray(0, 12),
    programAccount(KEY_B), // wrong state tag
    (() => { const b = programDataAccount(); b.writeUInt8(7, 12); return b; })() // invalid Option tag
  ];
  for (const buf of cases) {
    const decoded = decodeProgramDataAccount(buf.toString("base64"));
    assert.equal(decoded.ok, false);
    assert.equal(decoded.immutable, null);
    assert.equal(typeof decoded.error, "string");
  }
});

function accountFetcher(accounts) {
  const calls = [];
  const fetchAccount = async (address) => {
    calls.push(address);
    const entry = accounts[address];
    if (entry instanceof Error) throw entry;
    return entry ?? null;
  };
  return { fetchAccount, calls };
}

test("inspectProgram: upgradeable and immutable programs resolve through ProgramData (offline)", async () => {
  const program = { base64: programAccount(KEY_B).toString("base64"), owner: BPF_LOADER_UPGRADEABLE_PROGRAM_ID, executable: true };
  const upgradeable = accountFetcher({
    [KEY_A]: program,
    [KEY_B]: { base64: programDataAccount({ authority: MINT }).toString("base64"), owner: BPF_LOADER_UPGRADEABLE_PROGRAM_ID }
  });
  assert.deepEqual(await inspectProgram(KEY_A, upgradeable), {
    programId: KEY_A,
    owner: BPF_LOADER_UPGRADEABLE_PROGRAM_ID,
    executable: true,
    loaderType: "bpf-loader-upgradeable",
    isUpgradeable: true,
    programDataAddress: KEY_B,
    lastDeploySlot: 312345678,
    upgradeAuthority: MINT,
    immutable: false
  });
  assert.deepEqual(upgradeable.calls, [KEY_A, KEY_B]);

  const frozen = accountFetcher({
    [KEY_A]: program,
    [KEY_B]: { base64: programDataAccount({ authority: null }).toString("base64"), owner: BPF_LOADER_UPGRADEABLE_PROGRAM_ID }
  });
  const result = await inspectProgram(KEY_A, frozen);
  assert.deepEqual([result.isUpgradeable, result.immutable, result.upgradeAuthority], [false, true, null]);
});

test("inspectProgram: legacy loader, invalid ID, missing account and ProgramData RPC failure", async () => {
  const legacy = await inspectProgram(KEY_A, accountFetcher({ [KEY_A]: { base64: "", owner: BPF_LOADER_2_PROGRAM_ID, executable: true } }));
  assert.deepEqual([legacy.loaderType, legacy.isUpgradeable, legacy.immutable, legacy.programDataAddress], ["bpf-loader-2", false, true, null]);

  const never = accountFetcher({});
  await assert.rejects(inspectProgram("not-a-program-id", never), /Invalid Solana program address/);
  assert.equal(never.calls.length, 0, "invalid IDs must be rejected before any RPC call");
  await assert.rejects(inspectProgram(KEY_A, never), /not found/);

  const flaky = await inspectProgram(
    KEY_A,
    accountFetcher({
      [KEY_A]: { base64: programAccount(KEY_B).toString("base64"), owner: BPF_LOADER_UPGRADEABLE_PROGRAM_ID, executable: true },
      [KEY_B]: new Error("429 Too Many Requests")
    })
  );
  assert.equal(flaky.immutable, null, "unverified must never be reported as immutable");
  assert.match(flaky.error, /429/);
});

// ---------------------------------------------------------------------------------------------
// 3. Risk engine
// ---------------------------------------------------------------------------------------------

function riskInput({ summary = {}, extensions, hook, omitSummary = false } = {}) {
  const mintInfo = { mint: KEY_B, isToken2022: true, isNativeWrappedSol: false, mintAuthority: null, freezeAuthority: null };
  if (!omitSummary) mintInfo.extensionSummary = summary;
  if (extensions !== undefined) mintInfo.extensions = extensions;
  return {
    mintInfo,
    holders: { top10Pct: 10, sourceLabel: "fixture" },
    pools: { totalLiquidityUsd: 5_000_000, topPoolLiquidityUsd: 2_000_000, poolCount: 4 },
    slippage: { effective10kRoundTripBps: 10 },
    jupiterMeta: { isVerified: true },
    transferHookProgram: hook
  };
}

const factor = (risk, id) => risk.factors.find((f) => f.id === id);

test("risk: upgradeable transfer hook adds +12 (high); allowlisted verified-immutable adds a 0-point info factor; untrusted hooks fail closed", () => {
  const summary = { transferHookProgram: KEY_A };
  const upgradeable = computeExecutionRisk({ ...riskInput({ summary, hook: { isUpgradeable: true, immutable: false, executable: true, loaderType: "bpf-loader-upgradeable", upgradeAuthority: MINT } }), trustedHookPrograms: [KEY_A] });
  assert.deepEqual(
    { ...factor(upgradeable, "t22-transfer-hook-upgradeable"), title: undefined, detail: undefined },
    { id: "t22-transfer-hook-upgradeable", severity: "high", points: 12, title: undefined, detail: undefined }
  );
  assert.ok(Boolean(factor(upgradeable, "t22-transfer-hook-untrusted")), "upgradeable hook must also flag t22-transfer-hook-untrusted");

  const immutable = computeExecutionRisk({ ...riskInput({ summary, hook: { isUpgradeable: false, immutable: true, executable: true, loaderType: "bpf-loader-upgradeable", upgradeAuthority: null } }), trustedHookPrograms: [KEY_A] });
  assert.equal(factor(immutable, "t22-transfer-hook-immutable").points, 0);
  assert.equal(factor(immutable, "t22-transfer-hook-immutable").severity, "info");
  assert.equal(factor(immutable, "t22-transfer-hook-untrusted"), undefined);
  assert.equal(immutable.score, 10);

  // Unverified (RPC failure) or absent hook info: neither upgradeable nor immutable factor; fails closed via t22-transfer-hook-untrusted.
  for (const hook of [undefined, null, { isUpgradeable: true, immutable: null }]) {
    const risk = computeExecutionRisk(riskInput({ summary, hook }));
    assert.ok(Boolean(factor(risk, "t22-transfer-hook-untrusted")));
    assert.equal(factor(risk, "t22-transfer-hook-upgradeable"), undefined);
    assert.equal(factor(risk, "t22-transfer-hook-immutable"), undefined);
  }
});

test("risk: ScaledUiAmount scores +10 with a live authority, +4 for a fixed non-1 multiplier, 0 otherwise", () => {
  const live = computeExecutionRisk(riskInput({ summary: { scaledUiAmount: { authority: KEY_A, multiplier: 1 } } }));
  assert.deepEqual([factor(live, "t22-scaled-ui-amount").points, factor(live, "t22-scaled-ui-amount").severity, live.score], [10, "medium", 10]);

  const fixed = computeExecutionRisk(riskInput({ summary: { scaledUiAmount: { authority: null, multiplier: 2 } } }));
  assert.deepEqual([factor(fixed, "t22-scaled-ui-amount").points, factor(fixed, "t22-scaled-ui-amount").severity, fixed.score], [4, "low", 4]);

  const inert = computeExecutionRisk(riskInput({ summary: { scaledUiAmount: { authority: null, multiplier: 1 } } }));
  assert.equal(factor(inert, "t22-scaled-ui-amount"), undefined);

  // Falls back to the raw extension list when the summary key is absent (older snapshots).
  const fromExtensions = computeExecutionRisk(
    riskInput({ extensions: [{ name: "ScaledUiAmount", data: { authority: KEY_A, multiplier: 1, newMultiplier: 1 } }] })
  );
  assert.equal(factor(fromExtensions, "t22-scaled-ui-amount").points, 10);
  // A truncated extension carries no multiplier and must not be scored.
  const truncated = computeExecutionRisk(riskInput({ extensions: [{ name: "ScaledUiAmount", data: { rawByteLength: 55 } }] }));
  assert.equal(factor(truncated, "t22-scaled-ui-amount"), undefined);
});

test("risk: missing extensions / extensionSummary never throw and every emitted ID is cataloged", () => {
  const bare = computeExecutionRisk(riskInput({ omitSummary: true }));
  assert.equal(bare.score, 0);
  const noisy = computeExecutionRisk(
    riskInput({
      summary: { transferHookProgram: KEY_A, permanentDelegate: KEY_A, hasActiveTransferFee: true, transferFeeBps: 50, scaledUiAmount: { authority: KEY_A, multiplier: 3 } },
      extensions: null,
      hook: { isUpgradeable: true, immutable: false, upgradeAuthority: null }
    })
  );
  for (const f of [...bare.factors, ...noisy.factors]) {
    assert.ok(RISK_FACTOR_IDS.includes(f.id), `uncataloged factor id ${f.id}`);
  }
  const v01Ids = "concentration-elevated, concentration-extreme, concentration-healthy, concentration-moderate, freeze-authority-active, freeze-authority-regulated, freeze-authority-revoked, liquidity-deep, liquidity-mid, liquidity-none, liquidity-shallow, liquidity-thin, mint-authority-active, mint-authority-regulated, mint-authority-revoked, slippage-high, slippage-moderate, slippage-severe, slippage-tight, t22-close-authority, t22-default-frozen, t22-non-transferable, t22-paused, t22-permanent-delegate, t22-transfer-fee, t22-transfer-hook, unverified-token".split(", ");
  for (const id of v01Ids) assert.ok(Object.hasOwn(RISK_FACTOR_CATALOG, id), `v0.1.0 factor ${id} must remain`);
  assert.equal(RISK_FACTOR_IDS.length, v01Ids.length + 27);
  assert.ok(RISK_FACTOR_IDS.every((id) => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)), "IDs are kebab-case");
});

// ---------------------------------------------------------------------------------------------
// Report fixtures for policy / diff / compare / server tests
// ---------------------------------------------------------------------------------------------

function slippageFixture({ live1k = 30, model1k = 25, live10k = 60 } = {}) {
  const row = (tradeUsd, live, model) => ({
    tradeUsd,
    constantProduct: { available: model !== null, roundTripModelBps: model, oneWayImpactBps: model === null ? null : model / 2, roundTripLossUsd: 1 },
    jupiterLive: live === null ? { available: false, error: "skipped" } : { available: true, roundTripBps: live, roundTripLossUsd: 1, quoteSymbol: "USDC", buyRoute: ["Raydium"] }
  });
  return { lpFeeBpsUsed: 25, transferFeeBpsUsed: 0, topPoolLiquidityUsd: 600_000, effective10kRoundTripBps: live10k, rows: [row(100, 10, 9), row(1000, live1k, model1k), row(10000, live10k, 55)] };
}

const INFO_FACTOR = { id: "mint-authority-revoked", severity: "info", points: 0, title: "Mint Authority Revoked", detail: "Supply cannot be inflated." };
const DELEGATE_FACTOR = { id: "t22-permanent-delegate", severity: "critical", points: 18, title: "Token-2022 Permanent Delegate", detail: "Delegate can move any balance." };
const FEE_FACTOR = { id: "t22-transfer-fee", severity: "medium", points: 6, title: "Token-2022 Transfer Fee (0.50% / 50 bps)", detail: "Protocol withholds 50 bps." };

function makeReport(o = {}) {
  const extensions = o.extensions ?? [];
  return {
    schemaVersion: "1.0.0",
    inspectedAt: o.inspectedAt ?? "2026-12-01T00:00:00.000Z",
    identity: { mint: MINT, symbol: "TEST", name: "Test Token", priceUsd: 1, ...o.identity },
    mint: {
      mint: MINT,
      address: MINT,
      tokenStandard: "Token-2022",
      isToken2022: true,
      mintAuthority: null,
      freezeAuthority: null,
      extensions,
      extensionSummary: {
        names: extensions.map((e) => e.name),
        transferFeeBps: 0,
        hasActiveTransferFee: false,
        transferHookProgram: null,
        isPaused: false,
        scaledUiAmount: null,
        ...o.summary
      },
      ...o.mint
    },
    transferHookProgram: o.transferHookProgram ?? null,
    holders: { top10Pct: 20, sourceLabel: "fixture", topHolders: [], ...o.holders },
    pools: { poolCount: 3, totalLiquidityUsd: 1_000_000, topPoolLiquidityUsd: 600_000, topPools: [], ...o.pools },
    slippage: o.slippage ?? slippageFixture(),
    risk: { score: 10, tier: "LOW", color: "#14f195", activeRiskFlagsCount: 0, factors: [INFO_FACTOR], ...o.risk }
  };
}

const rules = (result) => result.violations.map((v) => v.rule);

// ---------------------------------------------------------------------------------------------
// 4. Policy engine
// ---------------------------------------------------------------------------------------------

test("policy: prototype-pollution and unknown keys are stripped; result has a null prototype", () => {
  const raw = JSON.parse('{"__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}},"prototype":{"polluted":true},"evil":1,"maxRiskScore":50}');
  const policy = parsePolicyObject(raw);
  assert.equal(Object.getPrototypeOf(policy), null);
  assert.deepEqual(Object.keys(policy), ["maxRiskScore"]);
  assert.equal(policy.maxRiskScore, 50);
  assert.equal({}.polluted, undefined);
  assert.equal(Object.prototype.polluted, undefined);
  assert.deepEqual(listRejectedPolicyKeys(raw).sort(), ["__proto__", "constructor", "evil", "prototype"]);
  for (const forbidden of ["__proto__", "constructor", "prototype"]) {
    assert.equal(ALLOWED_POLICY_KEYS.includes(forbidden), false);
  }
  assert.equal(POLICY_RULE_KEYS.length, 14);
});

test("policy: wrong types and out-of-range values are rejected; null/undefined is an empty policy", () => {
  const bad = [
    { maxRiskScore: "50" }, { maxRiskScore: 101 }, { maxRiskScore: -1 }, { maxRiskScore: Number.NaN },
    { failOnFlags: "t22-paused" }, { failOnFlags: [1] }, { failOnFlags: [""] }, { denyExtensions: {} },
    { requireRevokedMint: "yes" }, { maxTransferFeeBps: 10001 }, { minLiquidityUsd: -5 }, { maxTop10Pct: 100.5 }
  ];
  for (const raw of bad) {
    assert.throws(() => parsePolicyObject(raw), PolicyValidationError, JSON.stringify(raw));
  }
  for (const notObject of [[], "x", 5, new Map()]) {
    assert.throws(() => parsePolicyObject(notObject), PolicyValidationError);
  }
  assert.deepEqual(Object.keys(parsePolicyObject(null)), []);
  assert.deepEqual(Object.keys(parsePolicyObject(undefined)), []);
  assert.deepEqual(parsePolicyObject({ failOnFlags: ["T22_PAUSED", "t22-paused", " Liquidity_None "] }).failOnFlags, ["t22-paused", "liquidity-none"]);
});

test("policy: normalizeFactorId maps SNAKE_CASE and kebab-case to the same real factor ID", () => {
  assert.equal(normalizeFactorId("T22_PERMANENT_DELEGATE"), "t22-permanent-delegate");
  assert.equal(normalizeFactorId("  t22-permanent-delegate "), "t22-permanent-delegate");
  assert.equal(normalizeFactorId("Liquidity_None"), "liquidity-none");
  assert.equal(normalizeFactorId(null), "");
});

test("policy: a clean report passes a full 10-rule policy with exitCode 0", () => {
  const result = evaluatePolicy(makeReport(), {
    maxRiskScore: 60, failOnFlags: ["t22-permanent-delegate"], denyExtensions: ["NonTransferable"], maxTransferFeeBps: 100,
    maxSlippageBps1k: 300, minLiquidityUsd: 50_000, maxTop10Pct: 80, requireRevokedMint: true, requireRevokedFreeze: true,
    requireImmutableTransferHook: true
  });
  assert.deepEqual([result.passed, result.exitCode, result.violations, result.skipped], [true, 0, [], []]);
  assert.equal(result.rulesEvaluated.length, 10);
  assert.match(result.summary, /^PASS/);
  // An empty policy enforces nothing.
  assert.equal(evaluatePolicy(makeReport({ risk: { score: 99 } }), {}).passed, true);
});

test("policy rule maxRiskScore: violation has the documented shape and exitCode 2", () => {
  const result = evaluatePolicy(makeReport({ risk: { score: 61 } }), { maxRiskScore: 60 });
  assert.deepEqual([result.passed, result.exitCode], [false, 2]);
  assert.deepEqual(Object.keys(result.violations[0]), ["rule", "severity", "expected", "actual", "message"]);
  assert.deepEqual(
    { ...result.violations[0], message: null },
    { rule: "maxRiskScore", severity: "error", expected: "<= 60", actual: 61, message: null }
  );
  assert.match(result.summary, /^FAIL/);
  assert.equal(evaluatePolicy(makeReport({ risk: { score: 60 } }), { maxRiskScore: 60 }).passed, true);
});

test("policy rule failOnFlags: snake_case, kebab-case, wildcards and exact zero-point IDs", () => {
  const report = makeReport({ risk: { score: 24, factors: [INFO_FACTOR, DELEGATE_FACTOR, FEE_FACTOR] } });
  for (const flag of ["T22_PERMANENT_DELEGATE", "t22-permanent-delegate", " T22-Permanent_Delegate "]) {
    const result = evaluatePolicy(report, { failOnFlags: [flag] });
    assert.deepEqual(rules(result), ["failOnFlags"]);
    assert.equal(result.violations[0].actual, "t22-permanent-delegate");
  }
  assert.deepEqual(evaluatePolicy(report, { failOnFlags: ["t22-*"] }).violations.map((v) => v.actual), ["t22-permanent-delegate", "t22-transfer-fee"]);
  // Exact ID matches even at 0 points; a wildcard only matches factors that add risk.
  assert.equal(evaluatePolicy(report, { failOnFlags: ["mint-authority-revoked"] }).violations.length, 1);
  assert.equal(evaluatePolicy(report, { failOnFlags: ["mint-*"] }).passed, true);
  assert.equal(evaluatePolicy(report, { failOnFlags: ["liquidity-none", "t22-paused"] }).passed, true);
  // Overlapping flags never double-report one factor.
  assert.equal(evaluatePolicy(report, { failOnFlags: ["t22-permanent-delegate", "t22-*"] }).violations.length, 2);
});

test("policy rule denyExtensions: matching is case- and separator-insensitive", () => {
  const report = makeReport({ extensions: [{ name: "TransferHook", data: {} }, { name: "PermanentDelegate", data: {} }] });
  for (const name of ["TransferHook", "transferhook", "TRANSFER_HOOK", "transfer-hook"]) {
    const result = evaluatePolicy(report, { denyExtensions: [name] });
    assert.deepEqual([rules(result), result.violations[0].actual], [["denyExtensions"], "TransferHook"]);
  }
  assert.equal(evaluatePolicy(report, { denyExtensions: ["NonTransferable"] }).passed, true);
  // Also honours extensionSummary.names when the raw extension list is absent.
  const summaryOnly = makeReport({ summary: { names: ["Pausable"] } });
  assert.equal(evaluatePolicy(summaryOnly, { denyExtensions: ["pausable"] }).passed, false);
});

test("policy rules maxTransferFeeBps, minLiquidityUsd, maxTop10Pct (skipped, not failed, when unavailable)", () => {
  const report = makeReport({ summary: { transferFeeBps: 150 }, pools: { totalLiquidityUsd: 40_000 }, holders: { top10Pct: 85.5 } });
  const result = evaluatePolicy(report, { maxTransferFeeBps: 100, minLiquidityUsd: 50_000, maxTop10Pct: 80 });
  assert.deepEqual(rules(result), ["maxTransferFeeBps", "minLiquidityUsd", "maxTop10Pct"]);
  assert.deepEqual(result.violations.map((v) => v.actual), [150, 40_000, 85.5]);
  assert.equal(evaluatePolicy(report, { maxTransferFeeBps: 150, minLiquidityUsd: 40_000, maxTop10Pct: 85.5 }).passed, true);

  const _wsolRep = makeReport({ holders: { top10Pct: null } }); _wsolRep.mint.mint = "So11111111111111111111111111111111111111112"; _wsolRep.mint.address = "So11111111111111111111111111111111111111112"; _wsolRep.mint.isNativeWrappedSol = true; _wsolRep.mint.isToken2022 = false; _wsolRep.mint.programId = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"; _wsolRep.identity = { ..._wsolRep.identity, mint: "So11111111111111111111111111111111111111112" }; const wsolLike = evaluatePolicy(_wsolRep, { maxTop10Pct: 50 });
  assert.equal(wsolLike.passed, true);
  assert.deepEqual(wsolLike.skipped.map((s) => s.rule), ["maxTop10Pct"]);
  // Missing pool data counts as zero liquidity.
  assert.equal(evaluatePolicy({ mint: {}, risk: {} }, { minLiquidityUsd: 1 }).passed, false);
});

test("policy rule maxSlippageBps1k: live Jupiter bps preferred, analytical fallback, fail-closed when neither", () => {
  const policy = { maxSlippageBps1k: 100 };
  // live 150 (fails) even though the model says 25
  const live = evaluatePolicy(makeReport({ slippage: slippageFixture({ live1k: 150, model1k: 25 }) }), policy);
  assert.deepEqual([rules(live), live.violations[0].actual], [["maxSlippageBps1k"], 150]);
  assert.match(live.violations[0].message, /jupiter-live/);
  // live null => analytical model 140 is used
  const model = evaluatePolicy(makeReport({ slippage: slippageFixture({ live1k: null, model1k: 140 }) }), policy);
  assert.equal(model.violations[0].actual, 140);
  assert.match(model.violations[0].message, /constant-product-model/);
  assert.equal(evaluatePolicy(makeReport({ slippage: slippageFixture({ live1k: null, model1k: 90 }) }), policy).passed, true);
  // nothing available => cannot be shown to trade within the limit
  const none = evaluatePolicy(makeReport({ slippage: slippageFixture({ live1k: null, model1k: null }) }), policy);
  assert.deepEqual([none.passed, none.violations[0].actual], [false, null]);
});

test("policy rules requireRevokedMint / requireRevokedFreeze", () => {
  const report = makeReport({ mint: { mintAuthority: KEY_A, freezeAuthority: KEY_B } });
  const result = evaluatePolicy(report, { requireRevokedMint: true, requireRevokedFreeze: true });
  assert.deepEqual(rules(result), ["requireRevokedMint", "requireRevokedFreeze"]);
  assert.deepEqual(result.violations.map((v) => v.actual), [KEY_A, KEY_B]);
  assert.equal(evaluatePolicy(report, { requireRevokedMint: false, requireRevokedFreeze: false }).passed, true);
  assert.equal(evaluatePolicy(makeReport(), { requireRevokedMint: true, requireRevokedFreeze: true }).passed, true);
});

test("policy rule requireImmutableTransferHook: upgradeable and unverified hooks fail; immutable or no hook passes", () => {
  const policy = { requireImmutableTransferHook: true };
  const withHook = (transferHookProgram) => makeReport({ summary: { transferHookProgram: KEY_A }, transferHookProgram });
  const upgradeable = evaluatePolicy(withHook({ programId: KEY_A, executable: true, immutable: false, upgradeAuthority: KEY_B }), policy);
  assert.deepEqual([rules(upgradeable), upgradeable.violations[0].actual], [["requireImmutableTransferHook"], "upgradeable"]);
  for (const unverified of [null, { programId: KEY_A, immutable: null, error: "rpc down" }]) {
    assert.equal(evaluatePolicy(withHook(unverified), policy).violations[0].actual, "unverified");
  }
  assert.equal(evaluatePolicy(withHook({ programId: KEY_A, executable: true, immutable: true, upgradeAuthority: null }), policy).passed, true);
  assert.equal(evaluatePolicy(withHook({ programId: KEY_A, immutable: true, upgradeAuthority: null }), policy).passed, false);
  assert.equal(evaluatePolicy(makeReport(), policy).passed, true);
});

test("SARIF 2.1.0: schema, driver metadata, one deduplicated rule per ruleId, exact location shape", () => {
  const report = makeReport({ risk: { score: 24, tier: "MODERATE", factors: [INFO_FACTOR, DELEGATE_FACTOR, FEE_FACTOR] } });
  const policyResult = evaluatePolicy(report, { maxRiskScore: 5, failOnFlags: ["t22_permanent_delegate"] });
  const sarif = formatSarifReport(report, policyResult);

  assert.equal(sarif.$schema, "https://json.schemastore.org/sarif-2.1.0.json");
  assert.equal(sarif.version, "2.1.0");
  assert.equal(sarif.runs.length, 1);
  const { driver } = sarif.runs[0].tool;
  assert.deepEqual([driver.name, driver.version, driver.informationUri], ["SolScope", VERSION, "https://github.com/newgodev/solscope"]);

  const { results } = sarif.runs[0];
  // Only active factors (points > 0) plus policy violations — never the 0-point info factor.
  assert.deepEqual(results.map((r) => r.ruleId), [
    "t22-permanent-delegate", "t22-transfer-fee", "policy/maxRiskScore", "policy/failOnFlags/t22-permanent-delegate"
  ]);
  assert.deepEqual(results.map((r) => r.level), ["error", "warning", "error", "error"]);

  const ruleIds = driver.rules.map((r) => r.id);
  assert.equal(new Set(ruleIds).size, ruleIds.length, "rules are deduplicated");
  assert.deepEqual([...ruleIds].sort(), [...new Set(results.map((r) => r.ruleId))].sort());
  for (const rule of driver.rules) {
    assert.ok(rule.shortDescription.text.length > 0);
    assert.ok(["error", "warning", "note"].includes(rule.defaultConfiguration.level));
  }
  for (const r of results) {
    assert.equal(typeof r.message.text, "string");
    assert.equal(driver.rules[r.ruleIndex].id, r.ruleId);
    assert.deepEqual(r.partialFingerprints, { primaryLocationLineHash: `${MINT}:${r.ruleId}` });
    assert.deepEqual(r.locations, [
      {
        physicalLocation: { artifactLocation: { uri: "solscope.policy.json" }, region: { startLine: 1 } },
        logicalLocations: [{ name: MINT, fullyQualifiedName: `solana:mainnet:${MINT}`, kind: "resource" }]
      }
    ]);
  }
  assert.deepEqual(JSON.parse(JSON.stringify(sarif)), sarif, "SARIF must be plain JSON");
});

test("SARIF: a clean report with no policy yields zero results and zero rules", () => {
  const sarif = formatSarifReport(makeReport());
  assert.deepEqual([sarif.runs[0].results, sarif.runs[0].tool.driver.rules], [[], []]);
  // low severity => note; duplicate factor IDs collapse to one result.
  const low = { id: "liquidity-mid", severity: "low", points: 6, title: "Moderate Pool Depth", detail: "d" };
  const dup = formatSarifReport(makeReport({ risk: { factors: [low, low] } }));
  assert.deepEqual(dup.runs[0].results.map((r) => [r.ruleId, r.level]), [["liquidity-mid", "note"]]);
});

test("Markdown report: PASS/FAIL badge, violation table, and untrusted metadata cannot inject markup", () => {
  const hostile = makeReport({
    identity: { symbol: "EV|L", name: "Evil | <img src=x onerror=alert(1)> `tick` [link](javascript:alert(1))\n## Injected heading" },
    risk: { score: 24, tier: "MODERATE", factors: [DELEGATE_FACTOR] }
  });
  const failing = formatMarkdownReport(hostile, evaluatePolicy(hostile, { maxRiskScore: 5 }));
  assert.match(failing, /❌ \*\*Policy: FAIL\*\*/);
  assert.match(failing, /`maxRiskScore`/);
  assert.match(failing, /\| \+18 \| critical \| `t22-permanent-delegate` \|/);
  assert.equal(/(^|[^\\])</.test(failing), false, "every < must be escaped");
  assert.equal(/(^|[^\\])\]\(/.test(failing), false, "link syntax must be escaped");
  assert.equal(failing.split("\n").filter((l) => l.startsWith("## ")).length, 1, "no injected headings");
  assert.ok(failing.includes("EV\\|L"), "pipes are escaped so table cells cannot be split");

  const passing = formatMarkdownReport(makeReport(), evaluatePolicy(makeReport(), { maxRiskScore: 60 }));
  assert.match(passing, /✅ \*\*Policy: PASS\*\*/);
  assert.equal(formatMarkdownReport(makeReport()).includes("Policy:"), false, "no badge without a policy");
});

// ---------------------------------------------------------------------------------------------
// 5. Diff engine
// ---------------------------------------------------------------------------------------------

const feeExt = (active, newer = active) => ({
  name: "TransferFeeConfig",
  data: { activeBasisPoints: active, newerTransferFee: { transferFeeBasisPoints: newer }, olderTransferFee: { transferFeeBasisPoints: active } }
});
const regressionTypes = (diff, severity) => diff.regressions.filter((r) => !severity || r.severity === severity).map((r) => r.type);

test("diff: identical snapshots produce no regressions and zero deltas", () => {
  const diff = diffReports(makeReport(), makeReport());
  assert.deepEqual(
    [diff.riskDelta, diff.liquidityDeltaPct, diff.slippage1kDeltaBps, diff.top10DeltaPct, diff.regressions, diff.hasCriticalRegression, diff.authorityChanges],
    [0, 0, 0, 0, [], false, []]
  );
  assert.deepEqual([diff.tierBefore, diff.tierAfter, diff.mint, diff.sameMint], ["LOW", "LOW", MINT, true]);
  assert.deepEqual(diff.extensionChanges, { added: [], removed: [], transferFee: null, scaledUiAmount: null, pausable: { before: false, after: false, flipped: false } });
  assert.deepEqual(JSON.parse(JSON.stringify(diff)), diff);
});

test("diff: newly enabled mint / freeze / transfer-hook upgrade authority are critical regressions", () => {
  const before = makeReport({ summary: { transferHookProgram: KEY_A }, transferHookProgram: { programId: KEY_A, immutable: true, upgradeAuthority: null } });
  const after = makeReport({
    mint: { mintAuthority: KEY_A, freezeAuthority: KEY_B },
    summary: { transferHookProgram: KEY_A },
    transferHookProgram: { programId: KEY_A, immutable: false, upgradeAuthority: KEY_B }
  });
  const diff = diffReports(before, after);
  assert.deepEqual(diff.authorityChanges, [
    { field: "mintAuthority", before: null, after: KEY_A, change: "enabled" },
    { field: "freezeAuthority", before: null, after: KEY_B, change: "enabled" },
    { field: "transferHookUpgradeAuthority", before: null, after: KEY_B, change: "enabled" }
  ]);
  assert.deepEqual(regressionTypes(diff, "critical"), ["authority-enabled", "authority-enabled", "authority-enabled"]);
  assert.equal(diff.hasCriticalRegression, true);
  assert.deepEqual(Object.keys(diff.regressions[0]), ["type", "severity", "message", "before", "after"]);

  // Revoking is an improvement; rotating is flagged but not critical; unverified hooks are skipped with a warning.
  const revoked = diffReports(after, before);
  assert.deepEqual([revoked.authorityChanges.map((c) => c.change), revoked.hasCriticalRegression], [["revoked", "revoked", "revoked"], false]);
  const rotated = diffReports(makeReport({ mint: { mintAuthority: KEY_A } }), makeReport({ mint: { mintAuthority: KEY_B } }));
  assert.deepEqual([regressionTypes(rotated), rotated.hasCriticalRegression], [["authority-rotated"], false]);
  const unverified = diffReports(makeReport({ summary: { transferHookProgram: KEY_A } }), after);
  assert.equal(unverified.authorityChanges.some((c) => c.field === "transferHookUpgradeAuthority"), false);
  assert.equal(unverified.warnings.length, 1);
});

test("diff: transfer fee hike (active or scheduled), pause flip and extension changes", () => {
  const hike = diffReports(makeReport({ extensions: [feeExt(100)] }), makeReport({ extensions: [feeExt(300)] }));
  assert.deepEqual(hike.extensionChanges.transferFee, {
    activeBpsBefore: 100, activeBpsAfter: 300, activeBpsDelta: 200, newerBpsBefore: 100, newerBpsAfter: 300, newerBpsDelta: 200
  });
  assert.deepEqual([regressionTypes(hike), hike.hasCriticalRegression], [["transfer-fee-hike", "slippage-1k-increase"], true]);

  const scheduled = diffReports(makeReport({ extensions: [feeExt(100, 100)] }), makeReport({ extensions: [feeExt(100, 900)] }));
  assert.deepEqual([scheduled.extensionChanges.transferFee.newerBpsDelta, scheduled.hasCriticalRegression], [800, true]);
  assert.equal(diffReports(makeReport({ extensions: [feeExt(300)] }), makeReport({ extensions: [feeExt(100)] })).hasCriticalRegression, false);

  const paused = diffReports(makeReport(), makeReport({ summary: { isPaused: true } }));
  assert.deepEqual([paused.extensionChanges.pausable, regressionTypes(paused, "critical")], [{ before: false, after: true, flipped: true }, ["paused"]]);
  const unpaused = diffReports(makeReport({ summary: { isPaused: true } }), makeReport());
  assert.deepEqual([unpaused.extensionChanges.pausable.flipped, unpaused.hasCriticalRegression], [true, false]);

  const scaled = (multiplier) => makeReport({ extensions: [{ name: "ScaledUiAmount", data: { authority: null, multiplier } }], summary: { scaledUiAmount: { authority: null, multiplier } } });
  const rescaled = diffReports(scaled(1), scaled(2.5));
  assert.deepEqual(rescaled.extensionChanges.scaledUiAmount, { multiplierBefore: 1, multiplierAfter: 2.5, multiplierDelta: 1.5 });
  assert.deepEqual([regressionTypes(rescaled), rescaled.hasCriticalRegression], [["scaled-ui-multiplier-changed"], false]);

  const added = diffReports(makeReport(), makeReport({ extensions: [{ name: "PermanentDelegate", data: {} }] }));
  assert.deepEqual([added.extensionChanges.added, added.extensionChanges.removed, regressionTypes(added)], [["PermanentDelegate"], [], ["extension-added"]]);
});

test("diff: liquidity / risk / $1K slippage thresholds are exact (>= 20%, >= 10 pts, >= 100 bps)", () => {
  const liq = (usd) => makeReport({ pools: { totalLiquidityUsd: usd } });
  assert.deepEqual([diffReports(liq(1_000_000), liq(800_000)).liquidityDeltaPct, regressionTypes(diffReports(liq(1_000_000), liq(800_000)))], [-20, ["liquidity-drop"]]);
  assert.equal(diffReports(liq(1_000_000), liq(801_000)).hasCriticalRegression, false);
  assert.equal(diffReports(liq(1_000_000), liq(5_000_000)).hasCriticalRegression, false);
  assert.equal(diffReports(liq(0), liq(1_000)).liquidityDeltaPct, null);

  const risk = (score, tier = "LOW") => makeReport({ risk: { score, tier } });
  const jump = diffReports(risk(10), risk(20, "MODERATE"));
  assert.deepEqual([jump.riskDelta, jump.tierAfter, regressionTypes(jump), jump.hasCriticalRegression], [10, "MODERATE", ["risk-score-increase"], true]);
  const creep = diffReports(risk(10), risk(19, "MODERATE"));
  assert.deepEqual([regressionTypes(creep), creep.hasCriticalRegression], [["risk-tier-worsened"], false]);
  assert.equal(diffReports(risk(40, "ELEVATED"), risk(5)).regressions.length, 0);

  const slip = (live1k) => makeReport({ slippage: slippageFixture({ live1k }) });
  assert.deepEqual([diffReports(slip(30), slip(130)).slippage1kDeltaBps, regressionTypes(diffReports(slip(30), slip(130)))], [100, ["slippage-1k-increase"]]);
  assert.equal(diffReports(slip(30), slip(129.9)).hasCriticalRegression, false);

  const top10 = diffReports(makeReport({ holders: { top10Pct: 20 } }), makeReport({ holders: { top10Pct: 35.25 } }));
  assert.deepEqual([top10.top10DeltaPct, regressionTypes(top10), top10.hasCriticalRegression], [15.25, ["top10-concentration-increase"], false]);
});

test("diff: pretty and Markdown formatters report the verdict and tolerate v0.1.0 / partial snapshots", () => {
  const diff = diffReports(makeReport(), makeReport({ mint: { mintAuthority: KEY_A }, pools: { totalLiquidityUsd: 500_000 }, risk: { score: 45, tier: "ELEVATED" } }));
  const pretty = formatDiffPretty(diff);
  assert.match(pretty, /RESULT: CRITICAL REGRESSION/);
  assert.match(pretty, /\[CRITICAL\] liquidity-drop/);
  const md = formatDiffMarkdown(diff);
  assert.match(md, /❌ \*\*Critical regression detected\*\*/);
  assert.match(md, /\| Metric \| Before \| After \| Delta \|/);
  assert.match(formatDiffMarkdown(diffReports(makeReport(), makeReport())), /✅ \*\*No critical regression\*\*/);

  // Garbage / partial inputs must not throw.
  const partial = diffReports({}, { mint: { mint: KEY_A }, risk: { score: "high" } });
  assert.deepEqual([partial.riskDelta, partial.hasCriticalRegression], [null, false]);
  assert.equal(typeof formatDiffPretty(partial), "string");
  const otherMint = diffReports(makeReport(), makeReport({ mint: { mint: KEY_A, address: KEY_A } }));
  assert.deepEqual([otherMint.sameMint, otherMint.warnings.length], [false, 1]);
});

// ---------------------------------------------------------------------------------------------
// 6. Compare + batch
// ---------------------------------------------------------------------------------------------

test("compare: side-by-side rows pick the safer token and the Markdown table is well-formed", () => {
  const safe = makeReport({ identity: { symbol: "SAFE" } });
  const risky = makeReport({
    identity: { symbol: "RISKY" },
    mint: { mintAuthority: KEY_A },
    summary: { transferFeeBps: 300, transferHookProgram: KEY_A },
    transferHookProgram: { programId: KEY_A, immutable: false, upgradeAuthority: KEY_B },
    pools: { totalLiquidityUsd: 20_000 },
    risk: { score: 70, tier: "CRITICAL", factors: [DELEGATE_FACTOR] }
  });
  const cmp = compareReports(safe, risky);
  const better = Object.fromEntries(cmp.rows.map((r) => [r.metric, r.better]));
  assert.deepEqual(
    [better["Risk score"], better["Mint authority"], better["Freeze authority"], better["Transfer fee"], better["Transfer hook"], better["Total DEX liquidity"]],
    ["a", "a", "tie", "a", "a", "a"]
  );
  assert.deepEqual([cmp.lowerRisk, cmp.riskDelta], ["a", 60]);
  assert.match(cmp.verdict, /^SAFE carries lower execution risk/);
  assert.equal(compareReports(risky, safe).lowerRisk, "b");
  assert.equal(compareReports(safe, safe).lowerRisk, null);
  const md = formatCompareMarkdown(cmp);
  assert.match(md, /\| Metric \| SAFE \| RISKY \| Better \|/);
  assert.match(md, /\| Transfer hook \| None \| UPGRADEABLE \| SAFE \|/);
  assert.deepEqual(JSON.parse(JSON.stringify(cmp)), cmp);
});

test("batch: input list is validated, de-duplicated and capped at 10 mints", () => {
  assert.deepEqual(normalizeBatchInputs("RAY, JUP ,,ray"), ["RAY", "JUP"]);
  assert.deepEqual(normalizeBatchInputs(["JUP", KEY_A, "BONK"]), ["JUP", "BONK"], "a preset symbol and its own mint address are the same token");
  const eleven = Array.from({ length: 11 }, (_, i) => encodeBase58(Buffer.alloc(32, i + 1)));
  assert.equal(normalizeBatchInputs(eleven.slice(0, 10)).length, 10);
  assert.throws(() => normalizeBatchInputs(eleven), BatchInputError);
  assert.throws(() => normalizeBatchInputs(""), BatchInputError);
  assert.throws(() => normalizeBatchInputs([]), BatchInputError);
  assert.throws(() => normalizeBatchInputs(["RAY", "not-a-mint"]), /Invalid Solana mint/);
  assert.throws(() => normalizeBatchInputs(["RAY", 5]), BatchInputError);
  assert.throws(() => normalizeBatchInputs({ mints: "RAY" }), BatchInputError);
});

test("batch: never runs more than 3 inspections at once; one failure does not abort; exit codes 0/1/2", async () => {
  let inFlight = 0;
  let maxInFlight = 0;
  const inspect = async (input) => {
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    await new Promise((r) => setTimeout(r, 5));
    inFlight--;
    if (input === "BONK") throw new Error("RPC exploded");
    return makeReport({ identity: { symbol: input }, risk: { score: input === "PYUSD" ? 80 : 10 } });
  };
  const inputs = ["SOL", "USDC", "RAY", "JUP", "BONK", "PYUSD", "BERN"];

  const gated = await runBatch(inputs, { inspect, policy: { maxRiskScore: 50 }, concurrency: 99 });
  assert.equal(maxInFlight, 3);
  assert.deepEqual(gated.results.map((r) => r.input), inputs, "results keep input order");
  assert.deepEqual([gated.count, gated.okCount, gated.errorCount, gated.policyFailedCount, gated.exitCode, gated.allPassed], [7, 6, 1, 1, 2, false]);
  assert.equal(gated.results[4].error, "RPC exploded");
  assert.equal(gated.results[5].policy.passed, false);
  assert.match(formatBatchMarkdown(gated), /\| PYUSD \|.*FAIL \\\(1\\\)/);

  const ungated = await runBatch(inputs, { inspect });
  assert.deepEqual([ungated.policyEvaluated, ungated.exitCode, ungated.results[0].policy], [false, 1, null]);
  const clean = await runBatch("RAY,JUP", { inspect, policy: { maxRiskScore: 50 } });
  assert.deepEqual([clean.exitCode, clean.allPassed], [0, true]);
});

// ---------------------------------------------------------------------------------------------
// 7. CLI parser + offline CLI end-to-end
// ---------------------------------------------------------------------------------------------

test("cli: v0.1.0 invocations parse exactly as before", () => {
  assert.equal(parseCliArgs([]).command, "help");
  assert.equal(parseCliArgs(["-h"]).command, "help");
  assert.equal(parseCliArgs(["RAY", "--json", "--help"]).command, "help");
  assert.equal(parseCliArgs(["--presets"]).command, "presets");
  assert.deepEqual(parseCliArgs(["RAY"]), {
    command: "inspect", targets: ["RAY"], format: "pretty", rpcUrl: undefined, enableLiveQuotes: true,
    maxRisk: null, failOn: [], policyPath: null, policyPreset: null, live: false, failOnRegression: false,
    amountUsd: 1000,
    action: "swap"
  });
  const full = parseCliArgs(["EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", "--json", "--rpc", "https://rpc.example/x", "--no-quotes"]);
  assert.deepEqual([full.command, full.format, full.rpcUrl, full.enableLiveQuotes], ["inspect", "json", "https://rpc.example/x", false]);
  // Flags may precede the target, as in v0.1.0.
  assert.deepEqual(parseCliArgs(["--no-quotes", "--rpc", "http://localhost:8899", "BERN"]).targets, ["BERN"]);
});

test("cli: policy flags, output formats and every subcommand", () => {
  const gate = parseCliArgs(["PYUSD", "--max-risk", "40", "--fail-on", "T22_PERMANENT_DELEGATE,liquidity-none", "--fail-on=t22_paused", "--policy", "p.json", "--sarif"]);
  assert.deepEqual([gate.maxRisk, gate.failOn, gate.policyPath, gate.format], [40, ["t22-permanent-delegate", "liquidity-none", "t22-paused"], "p.json", "sarif"]);
  assert.equal(parseCliArgs(["RAY", "--md"]).format, "md");
  assert.equal(parseCliArgs(["RAY", "--max-risk=0"]).maxRisk, 0);

  assert.deepEqual(parseCliArgs(["compare", "USDC", "PYUSD", "--md"]), { ...parseCliArgs(["x"]), command: "compare", targets: ["USDC", "PYUSD"], format: "md" });
  const batch = parseCliArgs(["batch", "RAY,JUP", "BONK", "--policy", "solscope.policy.json", "--json"]);
  assert.deepEqual([batch.command, batch.targets, batch.policyPath, batch.format], ["batch", ["RAY", "JUP", "BONK"], "solscope.policy.json", "json"]);
  assert.deepEqual([parseCliArgs(["program", KEY_A, "--json"]).command, parseCliArgs(["program", KEY_A, "--json"]).targets], ["program", [KEY_A]]);
  const diff = parseCliArgs(["diff", "a.json", "b.json", "--fail-on-regression"]);
  assert.deepEqual([diff.command, diff.targets, diff.live, diff.failOnRegression], ["diff", ["a.json", "b.json"], false, true]);
  const live = parseCliArgs(["diff", "a.json", "--live", "--md"]);
  assert.deepEqual([live.targets, live.live, live.format], [["a.json"], true, "md"]);
});

test("cli: typos and invalid combinations are usage errors, never silently ignored", () => {
  const bad = [
    ["RAY", "--max-rsik", "40"], ["RAY", "--max-risk", "101"], ["RAY", "--max-risk", "abc"], ["RAY", "--max-risk"],
    ["RAY", "--rpc"], ["RAY", "--rpc", "ftp://internal"], ["RAY", "--rpc", "--json"], ["RAY", "--json", "--md"],
    ["RAY", "--fail-on", ","], ["RAY", "JUP"], ["RAY", "--live"], ["RAY", "--json=1"],
    ["compare", "RAY"], ["compare", "A", "B", "C"], ["compare", "A", "B", "--max-risk", "5"], ["compare", "A", "B", "--sarif"],
    ["batch"], ["batch", "RAY", "--sarif"], ["batch", "RAY", "--fail-on", "t22-paused"],
    ["program"], ["program", KEY_A, "--md"],
    ["diff", "a.json"], ["diff", "a.json", "b.json", "--live"], ["diff", "a.json", "b.json", "--sarif"]
  ];
  for (const argv of bad) {
    assert.throws(() => parseCliArgs(argv), CliUsageError, argv.join(" "));
  }
  // v0.1.0: flags but no target prints usage and exits 1.
  assert.throws(() => parseCliArgs(["--json"]), (err) => err instanceof CliUsageError && err.showUsage === true);
});

function runCli(args) {
  const res = spawnSync(process.execPath, [join(ROOT, "bin", "solscope.js"), ...args], { cwd: ROOT, encoding: "utf8", timeout: 20_000 });
  return { code: res.status, stdout: res.stdout, stderr: res.stderr };
}

test("cli e2e (offline): --help lists subcommands + every --fail-on ID, --presets and usage errors keep their exit codes", () => {
  const help = runCli(["--help"]);
  assert.equal(help.code, 0);
  for (const word of ["compare <MINT_A> <MINT_B>", "batch <M1,M2,...>", "program <PROGRAM_ID>", "diff <before.json>", "--sarif", "--fail-on-regression", ...RISK_FACTOR_IDS]) {
    assert.ok(help.stdout.includes(word), `--help must mention ${word}`);
  }
  assert.equal(runCli([]).code, 0);
  const presets = runCli(["--presets"]);
  assert.deepEqual([presets.code, presets.stdout.includes("PYUSD")], [0, true]);

  assert.equal(runCli(["--json"]).code, 1);
  const typo = runCli(["RAY", "--max-rsik", "40"]);
  assert.deepEqual([typo.code, /Unknown option: --max-rsik/.test(typo.stderr)], [1, true]);
  const unknownFlag = runCli(["RAY", "--fail-on", "t22-permanent-delegat"]);
  assert.deepEqual([unknownFlag.code, /Unknown risk factor ID/.test(unknownFlag.stderr)], [1, true]);
  assert.equal(runCli(["RAY", "--policy", join(ROOT, "does-not-exist.json")]).code, 1);
});

test("cli e2e (offline): `diff` on two snapshot files — exit 0, exit 2 with --fail-on-regression, exit 1 on bad input", () => {
  const dir = mkdtempSync(join(tmpdir(), "solscope-test-"));
  try {
    const beforePath = join(dir, "before.json");
    const afterPath = join(dir, "after.json");
    const junkPath = join(dir, "junk.json");
    writeFileSync(beforePath, JSON.stringify(makeReport()));
    writeFileSync(afterPath, JSON.stringify(makeReport({ mint: { freezeAuthority: KEY_B }, pools: { totalLiquidityUsd: 100_000 } })));
    writeFileSync(junkPath, '{"hello":"world"}');

    const informational = runCli(["diff", beforePath, afterPath]);
    assert.deepEqual([informational.code, /CRITICAL REGRESSION/.test(informational.stdout)], [0, true]);
    assert.equal(runCli(["diff", beforePath, afterPath, "--fail-on-regression"]).code, 2);
    assert.equal(runCli(["diff", beforePath, beforePath, "--fail-on-regression"]).code, 0);

    const json = runCli(["diff", beforePath, afterPath, "--json", "--fail-on-regression"]);
    const parsed = JSON.parse(json.stdout);
    assert.deepEqual([json.code, parsed.hasCriticalRegression, parsed.liquidityDeltaPct], [2, true, -90]);
    assert.match(runCli(["diff", beforePath, afterPath, "--md"]).stdout, /## SolScope diff/);

    assert.equal(runCli(["diff", beforePath, junkPath]).code, 1);
    assert.equal(runCli(["diff", beforePath, join(dir, "missing.json")]).code, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------------------------
// 8. HTTP server (ephemeral port, injected stubs — no outbound network)
// ---------------------------------------------------------------------------------------------

describe("server", () => {
  const calls = [];
  let server;
  let base;
  let port;

  const inspectStub = async (mint, opts) => {
    calls.push({ mint, opts });
    return makeReport({ identity: { symbol: String(mint).toUpperCase() } });
  };
  const programStub = async (programId) => ({
    programId, owner: BPF_LOADER_UPGRADEABLE_PROGRAM_ID, executable: true, loaderType: "bpf-loader-upgradeable",
    isUpgradeable: true, programDataAddress: KEY_B, lastDeploySlot: 5, upgradeAuthority: MINT, immutable: false
  });

  before(async () => {
    server = createSolScopeServer({ inspectToken: inspectStub, inspectProgram: programStub });
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    port = server.address().port;
    base = `http://127.0.0.1:${port}`;
  });

  after(async () => {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  });

  const get = async (path) => {
    const res = await fetch(base + path);
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* static asset */ }
    return { status: res.status, headers: res.headers, text, json };
  };
  const post = async (path, body, headers = { "Content-Type": "application/json" }) => {
    const res = await fetch(base + path, { method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body) });
    return { status: res.status, headers: res.headers, json: await res.json().catch(() => null) };
  };
  /** Streams the body in chunks with no Content-Length (Transfer-Encoding: chunked). */
  const postChunked = (path, chunks) =>
    new Promise((resolvePromise, reject) => {
      const req = http.request({ host: "127.0.0.1", port, path, method: "POST", headers: { "Content-Type": "application/json" } }, (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (d) => (text += d));
        res.on("end", () => resolvePromise({ status: res.statusCode, json: JSON.parse(text) }));
      });
      req.on("error", reject);
      for (const chunk of chunks) req.write(chunk);
      req.end();
    });

  const RPC_ERROR = "Custom RPC URL is disabled on HTTP routes; set SOLANA_RPC_URL server env instead";

  test("GET /api/health reports version 0.2.0; /api/presets and static assets are unchanged", async () => {
    const health = await get("/api/health");
    assert.equal(health.status, 200);
    assert.deepEqual(
      { ...health.json, timestamp: null },
      { ok: true, service: "solscope", version: VERSION, network: "solana-mainnet-beta", zeroApiKey: true, timestamp: null }
    );
    const presets = await get("/api/presets");
    assert.deepEqual([presets.status, presets.json.presets.length, presets.json.presets[0].symbol], [200, 13, "SOL"]);

    const index = await get("/");
    assert.equal(index.status, 200);
    assert.match(index.headers.get("content-type"), /text\/html/);
    assert.match(index.headers.get("content-security-policy"), /script-src 'self'/);
    assert.equal(index.headers.get("x-content-type-options"), "nosniff");
    assert.equal((await get("/app.js")).status, 200);
    assert.equal((await get("/styles.css")).status, 200);
    assert.equal((await get("/nope")).status, 404);
  });

  test("static path-traversal guard confines files to public/ (including sibling-prefix directories)", async () => {
    const publicDir = resolve(ROOT, "public");
    assert.equal(resolvePublicPath("index.html"), join(publicDir, "index.html"));
    assert.equal(resolvePublicPath("."), publicDir);
    for (const evil of ["../package.json", "../public-evil/app.js", "../publicX", "..", "/etc/passwd", `..${sep}src${sep}server.js`, "a/../../package.json"]) {
      assert.equal(resolvePublicPath(evil), null, evil);
    }
    for (const path of ["/../package.json", "/%2e%2e/package.json", "/..%2fpackage.json", "/package.json", "/src/server.js"]) {
      const res = await get(path);
      assert.ok(res.status === 404 || res.status === 403, `${path} => ${res.status}`);
      assert.equal(res.text.includes('"version"'), false);
    }
  });

  test("GET /api/inspect: 400 on missing/invalid mint and on client-supplied rpc (SSRF); 200 on presets", async () => {
    calls.length = 0;
    const missing = await get("/api/inspect");
    assert.deepEqual([missing.status, missing.json.error], [400, "Missing ?mint=<address-or-symbol> query parameter"]);
    for (const bad of ["not-a-valid-address-0OIl", "abc", "../../etc/passwd", `${KEY_A}x`, "1".repeat(31)]) {
      const res = await get(`/api/inspect?mint=${encodeURIComponent(bad)}`);
      assert.deepEqual([res.status, /Invalid Solana mint address/.test(res.json.error)], [400, true], bad);
    }
    for (const param of ["rpc=http://169.254.169.254/latest/meta-data", "rpcUrl=http://127.0.0.1:6379", "rpc="]) {
      const res = await get(`/api/inspect?mint=RAY&${param}`);
      assert.deepEqual([res.status, res.json.error], [400, RPC_ERROR]);
    }
    assert.equal(calls.length, 0, "rejected requests must never reach the inspector");

    const ok = await get("/api/inspect?mint=RAY&quotes=0&fresh=1");
    assert.deepEqual([ok.status, ok.json.identity.symbol, ok.json.risk.score], [200, "RAY", 10]);
    assert.deepEqual(calls, [{ mint: "RAY", opts: { fresh: true, enableLiveQuotes: false } }]);
    assert.equal("rpcUrl" in calls[0].opts, false);
    assert.equal((await get(`/api/inspect?mint=${MINT}`)).status, 200);
  });

  test("GET /api/compare and /api/program: validation (400) and success (200)", async () => {
    calls.length = 0;
    assert.equal((await get("/api/compare?a=RAY")).status, 400);
    assert.equal((await get("/api/compare?a=RAY&b=nope!")).status, 400);
    assert.deepEqual([(await get("/api/compare?a=RAY&b=JUP&rpc=http://10.0.0.1")).json.error], [RPC_ERROR]);
    assert.equal(calls.length, 0);
    const cmp = await get("/api/compare?a=RAY&b=JUP&quotes=0");
    assert.equal(cmp.status, 200);
    assert.deepEqual([cmp.json.a.identity.symbol, cmp.json.b.identity.symbol, cmp.json.comparison.rows.length > 5], ["RAY", "JUP", true]);
    assert.deepEqual(calls.map((c) => c.opts), [{ enableLiveQuotes: false }, { enableLiveQuotes: false }]);

    assert.equal((await get("/api/program")).status, 400);
    assert.equal((await get("/api/program?id=RAY")).status, 400, "program route takes addresses only, not preset symbols");
    assert.equal((await get("/api/program?id=bad$id")).status, 400);
    assert.equal((await get(`/api/program?id=${KEY_A}&rpc=http://10.0.0.1`)).status, 400);
    const program = await get(`/api/program?id=${KEY_A}`);
    assert.deepEqual([program.status, program.json.programId, program.json.immutable, program.json.upgradeAuthority], [200, KEY_A, false, MINT]);
  });

  test("POST /api/batch: method, content-type, JSON, 1..10 mints, Base58 and rpc validation", async () => {
    calls.length = 0;
    assert.equal((await get("/api/batch")).status, 405);
    assert.equal((await post("/api/batch", { mints: ["RAY"] }, { "Content-Type": "text/plain" })).status, 415);
    assert.equal((await post("/api/batch", "{not json")).status, 400);
    assert.equal((await post("/api/batch", "[]")).status, 400);
    assert.equal((await post("/api/batch", {})).status, 400);
    assert.equal((await post("/api/batch", { mints: [] })).status, 400);
    assert.equal((await post("/api/batch", { mints: "RAY" })).status, 400);
    const eleven = Array.from({ length: 11 }, (_, i) => encodeBase58(Buffer.alloc(32, i + 1)));
    const tooMany = await post("/api/batch", { mints: eleven });
    assert.deepEqual([tooMany.status, /at most 10/.test(tooMany.json.error)], [400, true]);
    assert.equal((await post("/api/batch", { mints: ["RAY", "nope!"] })).status, 400);
    assert.equal((await post("/api/batch", { mints: ["RAY", 7] })).status, 400);
    assert.equal((await post("/api/batch", { mints: ["RAY"], quotes: "no" })).status, 400);
    assert.equal((await post("/api/batch", { mints: ["RAY"], policy: { maxRiskScore: "high" } })).status, 400);
    assert.deepEqual([(await post("/api/batch", { mints: ["RAY"], rpc: "http://127.0.0.1:22" })).json.error], [RPC_ERROR]);
    assert.equal(calls.length, 0);

    const ok = await post("/api/batch", { mints: ["RAY", "JUP", "BONK"], quotes: false, policy: { maxRiskScore: 5 } });
    assert.equal(ok.status, 200);
    assert.deepEqual([ok.json.count, ok.json.okCount, ok.json.policyFailedCount, ok.json.exitCode], [3, 3, 3, 2]);
    assert.deepEqual(ok.json.results.map((r) => r.input), ["RAY", "JUP", "BONK"]);
    assert.equal(calls.every((c) => c.opts.enableLiveQuotes === false && c.opts.rpcUrl === undefined), true);
    assert.equal((await post("/api/batch", { mints: eleven.slice(0, 10) })).status, 200);
  });

  test("POST /api/batch: bodies over 16 KB are rejected with 413 (declared length and streamed chunks)", async () => {
    calls.length = 0;
    const oversized = JSON.stringify({ mints: ["RAY"], pad: "x".repeat(BODY_LIMITS.batch) });
    const declared = await post("/api/batch", oversized);
    assert.deepEqual([declared.status, /Payload Too Large/.test(declared.json.error)], [413, true]);

    const chunk = "x".repeat(1024);
    const streamed = await postChunked("/api/batch", ['{"mints":["RAY"],"pad":"', ...Array.from({ length: 20 }, () => chunk), '"}']);
    assert.equal(streamed.status, 413);
    assert.equal(calls.length, 0);

    // Just under the cap is accepted, and the server keeps serving afterwards.
    const underCap = JSON.stringify({ mints: ["RAY"], pad: "x".repeat(BODY_LIMITS.batch - 100) });
    assert.ok(Buffer.byteLength(underCap) <= BODY_LIMITS.batch);
    assert.equal((await post("/api/batch", underCap)).status, 200);
    assert.equal((await get("/api/health")).status, 200);
  });

  test("POST /api/policy: offline {report, policy} evaluation makes zero inspector calls", async () => {
    calls.length = 0;
    const report = makeReport({ risk: { score: 24, tier: "MODERATE", factors: [DELEGATE_FACTOR, FEE_FACTOR] } });
    const failing = await post("/api/policy", { report, policy: { maxRiskScore: 20, failOnFlags: ["T22_PERMANENT_DELEGATE"] }, format: "sarif" });
    assert.equal(failing.status, 200);
    assert.deepEqual(
      [failing.json.source, failing.json.mint, failing.json.result.passed, failing.json.result.exitCode, failing.json.result.violations.map((v) => v.rule)],
      ["report", MINT, false, 2, ["maxRiskScore", "failOnFlags"]]
    );
    assert.deepEqual([failing.json.sarif.version, failing.json.sarif.runs[0].results.length], ["2.1.0", 4]);

    const passing = await post("/api/policy", { report, policy: { maxRiskScore: 50 }, format: "md" });
    assert.deepEqual([passing.status, passing.json.result.passed, /Policy: PASS/.test(passing.json.markdown)], [200, true, true]);
    assert.equal(calls.length, 0, "offline evaluation must not inspect anything");

    const live = await post("/api/policy", { mint: "RAY", policy: { maxRiskScore: 50 } });
    assert.deepEqual([live.status, live.json.source, live.json.result.passed, calls.length], [200, "live", true, 1]);
  });

  test("POST /api/policy: input validation, prototype-pollution stripping and the 256 KB body cap", async () => {
    calls.length = 0;
    const report = makeReport();
    assert.equal((await get("/api/policy")).status, 405);
    assert.equal((await post("/api/policy", { report })).status, 400);
    assert.equal((await post("/api/policy", { report, policy: [] })).status, 400);
    assert.equal((await post("/api/policy", { policy: {} })).status, 400);
    assert.equal((await post("/api/policy", { report, mint: "RAY", policy: {} })).status, 400);
    assert.equal((await post("/api/policy", { report: { hello: "world" }, policy: {} })).status, 400);
    assert.equal((await post("/api/policy", { report: "RAY", policy: {} })).status, 400);
    assert.equal((await post("/api/policy", { mint: "nope!", policy: {} })).status, 400);
    assert.equal((await post("/api/policy", { report, policy: { maxTop10Pct: 500 } })).status, 400);
    assert.deepEqual([(await post("/api/policy", { report, policy: {}, rpcUrl: "http://10.0.0.1" })).json.error], [RPC_ERROR]);

    const polluted = await post("/api/policy", `{"report":${JSON.stringify(report)},"policy":{"__proto__":{"polluted":1},"constructor":{"prototype":{"polluted":1}},"evil":true,"maxRiskScore":50}}`);
    assert.equal(polluted.status, 400);
    assert.equal({}.polluted, undefined);
    const cleanPol = await post("/api/policy", JSON.stringify({ report, policy: { maxRiskScore: 50 } }));
    assert.deepEqual([cleanPol.status, cleanPol.json.policy, cleanPol.json.result.passed], [200, { maxRiskScore: 50 }, true]);

    const tooBig = await post("/api/policy", JSON.stringify({ report, policy: {}, pad: "x".repeat(BODY_LIMITS.policy) }));
    assert.deepEqual([tooBig.status, /Payload Too Large/.test(tooBig.json.error)], [413, true]);
    // 200 KB is over the batch cap but within the policy cap.
    const large = await post("/api/policy", JSON.stringify({ report: { ...report, pad: "x".repeat(200 * 1024) }, policy: { maxRiskScore: 50 } }));
    assert.deepEqual([large.status, large.json.result.passed], [200, true]);
    assert.equal(calls.length, 0);
  });
});

// ---------------------------------------------------------------------------------------------
// 9. Packaging invariants
// ---------------------------------------------------------------------------------------------

test("package: v0.2.0, zero dependencies, starter policy is valid, web UI never uses innerHTML", () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
  assert.deepEqual([pkg.version, VERSION, pkg.type, pkg.engines.node], [VERSION, VERSION, "module", ">=20.0.0"]);
  assert.equal(Object.keys(pkg.dependencies || {}).length + Object.keys(pkg.devDependencies || {}).length, 0);
  assert.equal(pkg.scripts.test, "node --test test/unit.test.js test/v02.test.js test/v03.test.js test/v04.test.js test/v05.test.js test/v06.test.js test/v07.test.js test/v10.test.js test/v11.test.js test/v12.test.js test/v13.test.js test/v14.test.js test/v145.test.js test/v146.test.js test/v147.test.js test/v1471.test.js test/v148.test.js test/v150.test.js test/v160.test.js test/v200.test.js test/v230.test.js test/v231.test.js test/v232.test.js test/v233.test.js");

  const starter = JSON.parse(readFileSync(join(ROOT, "solscope.policy.json"), "utf8"));
  assert.deepEqual(listRejectedPolicyKeys(starter), []);
  const parsed = parsePolicyObject(starter);
  for (const rule of POLICY_RULE_KEYS) assert.ok(rule in parsed, `starter policy should demonstrate ${rule}`);
  for (const flag of parsed.failOnFlags) assert.ok(RISK_FACTOR_IDS.includes(flag), `starter flag ${flag} must be a real factor ID`);
  assert.equal(evaluatePolicy(makeReport(), starter).passed, true);

  const appJs = readFileSync(join(ROOT, "public", "app.js"), "utf8");
  for (const sink of ["innerHTML", "outerHTML", "insertAdjacentHTML", "document.write"]) {
    assert.equal(appJs.includes(sink), false, `public/app.js must not use ${sink}`);
  }
  assert.match(appJs, /\^https\?:/, "URLs are scheme-checked before being assigned to href/src");
  const html = readFileSync(join(ROOT, "public", "index.html"), "utf8");
  for (const id of ["inspectForm", "mintInput", "inspectBtn", "presetButtons", "dashboard", "exportJsonBtn", "riskFlagsList", "slippageBody", "poolsBody", "telemetryBar", "tabSingle", "tabCompare", "tabProgram", "copyMarkdownBtn", "downloadJsonBtn"]) {
    assert.ok(html.includes(`id="${id}"`), `index.html must keep #${id}`);
  }
});
