import crypto from "node:crypto";
import test from "node:test";
import assert from "node:assert/strict";
import {
  classifyAuthorityAccount,
  extractMintAuthorities,
  evaluateAuthorityCustody,
  diffAuthorityCustody,
  KNOWN_MULTISIG_GOVERNANCE_PROGRAMS
} from "../src/core/authority-custody.js";
import { computeExecutionRisk, deriveExecutionVerdict, RISK_FACTOR_IDS } from "../src/core/risk-engine.js";
import { diffReports } from "../src/diff-engine.js";
import { analyzeRawTransactionBase64Sync } from "../src/core/tx-firewall.js";
import { encodeBase58 } from "../src/core/base58.js";
import { SYSTEM_PROGRAM_ID, TOKEN_PROGRAM_ID } from "../src/core/program-ids.js";
import { findProgramAddressSync, isOnEd25519CurveSolana } from "../src/core/ed25519-curve.js";

const SQUADS_V4 = "SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf";
const SQUADS_V3 = "SMPLecH534NA9acpos4G6x7uf3LWbCAwZQE9e8ZekMu";
const SPL_GOV = "GovER5Lthms3bLBqWub97yVrMmEogzX7xNjdXpPPCVZw";

// Generate guaranteed real on-curve Ed25519 EOA pubkeys & real off-curve Squads PDAs
function genOnCurveEoa() {
  const { publicKey } = crypto.generateKeyPairSync("ed25519");
  const der = publicKey.export({ type: "spki", format: "der" });
  return encodeBase58(new Uint8Array(der.subarray(der.length - 32)));
}
const ON_CURVE_EOA_1 = genOnCurveEoa();
const ON_CURVE_EOA_2 = genOnCurveEoa();
const OFF_CURVE_PDA_1 = findProgramAddressSync([new TextEncoder().encode("vault-auth-1")], SQUADS_V4).address;
const OFF_CURVE_PDA_2 = findProgramAddressSync([new TextEncoder().encode("vault-auth-2")], SQUADS_V4).address;

const CLEAN_POOLS = {
  poolCount: 3,
  majorQuotePoolCount: 3,
  majorQuoteNonDustPoolCount: 3,
  totalLiquidityUsd: 2_500_000,
  majorQuoteLiquidityUsd: 2_500_000,
  topPoolLiquidityUsd: 1_500_000,
  volume24hUsd: 800_000,
  tokenAgeDays: 180,
  deepPoolAgeDays: 180,
  topPools: []
};
const CLEAN_HOLDERS = { top10Pct: 12, topHolders: [] };
const CLEAN_SLIPPAGE = { effective10kRoundTripBps: 45, liveQuoteFailed: false, quoteAnomaly: false };
const CLEAN_LP = { status: "burned", burnedPct: 100, lockedPct: 0, securedPct: 100, unlockedPct: 0 };

function makeSimpleLegacyTx(payerB58, ixProgramB58, ixAccountsB58, dataBytes) {
  const b58ToBytes = (s) => {
    const ALPHA = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
    let n = 0n;
    for (const ch of s) n = n * 58n + BigInt(ALPHA.indexOf(ch));
    const out = new Uint8Array(32);
    for (let i = 31; i >= 0; i--) { out[i] = Number(n & 0xffn); n >>= 8n; }
    return out;
  };
  const keys = [payerB58];
  for (const k of [...ixAccountsB58, ixProgramB58]) if (!keys.includes(k)) keys.push(k);
  const parts = [];
  parts.push(1, ...new Uint8Array(64)); // 1 dummy signature
  parts.push(1, 0, 1); // header: 1 req sig, 0 ro signed, 1 ro unsigned (program)
  parts.push(keys.length);
  for (const k of keys) parts.push(...b58ToBytes(k));
  parts.push(...new Uint8Array(32).fill(7)); // recent blockhash
  parts.push(1); // 1 instruction
  parts.push(keys.indexOf(ixProgramB58));
  parts.push(ixAccountsB58.length, ...ixAccountsB58.map((k) => keys.indexOf(k)));
  parts.push(dataBytes.length, ...dataBytes);
  return Buffer.from(parts).toString("base64");
}

test("v2.3.3 [1/14]: RISK_FACTOR_IDS exposes 54 factors including authority-custody-downgrade & authority-rotated", () => {
  assert.equal(RISK_FACTOR_IDS.length, 54);
  assert.ok(RISK_FACTOR_IDS.includes("authority-custody-downgrade"));
  assert.ok(RISK_FACTOR_IDS.includes("authority-rotated"));
  assert.equal(KNOWN_MULTISIG_GOVERNANCE_PROGRAMS[SQUADS_V4], "Squads v4 Multisig");
});

test("v2.3.3 [2/14]: classifyAuthorityAccount classifies Squads v4/v3 & SPL Governance as multisig-governance", () => {
  const v4 = classifyAuthorityAccount(OFF_CURVE_PDA_1, { owner: SQUADS_V4 });
  assert.equal(v4.custody, "multisig-governance");
  assert.equal(v4.custodyRank, 1);
  assert.equal(v4.programLabel, "Squads v4 Multisig");

  const v3 = classifyAuthorityAccount(OFF_CURVE_PDA_1, { owner: SQUADS_V3 });
  assert.equal(v3.custody, "multisig-governance");

  const gov = classifyAuthorityAccount(OFF_CURVE_PDA_1, { owner: SPL_GOV });
  assert.equal(gov.custody, "multisig-governance");
});

test("v2.3.3 [3/14]: classifyAuthorityAccount classifies off-curve PDA (zero-RPC) as program-pda", () => {
  assert.equal(isOnEd25519CurveSolana(OFF_CURVE_PDA_1), false);
  const pda = classifyAuthorityAccount(OFF_CURVE_PDA_1, null);
  assert.equal(pda.custody, "program-pda");
  assert.equal(pda.onCurve, false);
  assert.equal(pda.custodyRank, 2);
});

test("v2.3.3 [4/14]: classifyAuthorityAccount classifies on-curve SystemProgram address as single-eoa", () => {
  assert.equal(isOnEd25519CurveSolana(ON_CURVE_EOA_1), true);
  const eoa = classifyAuthorityAccount(ON_CURVE_EOA_1, { owner: SYSTEM_PROGRAM_ID });
  assert.equal(eoa.custody, "single-eoa");
  assert.equal(eoa.onCurve, true);
  assert.equal(eoa.custodyRank, 3);
});

test("v2.3.3 [5/14]: classifyAuthorityAccount classifies revoked (null) cleanly", () => {
  const rev = classifyAuthorityAccount(null, null);
  assert.equal(rev.custody, "revoked");
  assert.equal(rev.custodyRank, 0);
});

test("v2.3.3 [6/14]: extractMintAuthorities extracts all SPL + Token-2022 control roles", () => {
  const roles = extractMintAuthorities({
    mintAuthority: OFF_CURVE_PDA_1,
    freezeAuthority: ON_CURVE_EOA_1,
    extensionSummary: {
      permanentDelegate: OFF_CURVE_PDA_2,
      transferFeeConfigAuthority: ON_CURVE_EOA_2,
      pausableAuthority: OFF_CURVE_PDA_1,
      transferHookAuthority: ON_CURVE_EOA_1
    }
  });
  assert.equal(roles.mintAuthority, OFF_CURVE_PDA_1);
  assert.equal(roles.freezeAuthority, ON_CURVE_EOA_1);
  assert.equal(roles.permanentDelegate, OFF_CURVE_PDA_2);
  assert.equal(roles.transferFeeConfigAuthority, ON_CURVE_EOA_2);
  assert.equal(roles.pausableAuthority, OFF_CURVE_PDA_1);
  assert.equal(roles.transferHookAuthority, ON_CURVE_EOA_1);
});

test("v2.3.3 [7/14]: Squads v4 multisig -> single-key EOA downgrade triggers critical alert & hard BLOCK", () => {
  const beforeMint = {
    mint: "So11111111111111111111111111111111111111112",
    tokenProgram: TOKEN_PROGRAM_ID,
    mintAuthority: OFF_CURVE_PDA_1,
    freezeAuthority: null
  };
  const baseline = evaluateAuthorityCustody({
    mintInfo: beforeMint,
    authorityAccounts: { [OFF_CURVE_PDA_1]: { owner: SQUADS_V4 } }
  });
  assert.equal(baseline.multisigCount, 1);

  const afterMint = { ...beforeMint, mintAuthority: ON_CURVE_EOA_1 };
  const risk = computeExecutionRisk({
    mintInfo: afterMint,
    holders: CLEAN_HOLDERS,
    pools: CLEAN_POOLS,
    slippage: CLEAN_SLIPPAGE,
    jupiterMeta: { isVerified: true },
    lpSafety: CLEAN_LP,
    authorityAccounts: { [ON_CURVE_EOA_1]: { owner: SYSTEM_PROGRAM_ID } },
    previousAuthoritySnapshot: baseline
  });
  assert.equal(risk.authorityCustody.custodyDowngraded, true);
  assert.ok(risk.factors.some((f) => f.id === "authority-custody-downgrade" && f.severity === "critical"));
  const v = deriveExecutionVerdict({ risk, mintInfo: afterMint, pools: CLEAN_POOLS, holders: CLEAN_HOLDERS, lpSafety: CLEAN_LP });
  assert.equal(v.verdict, "BLOCK");
  assert.ok(v.hardBlocks.includes("authority-custody-downgrade"));
});

test("v2.3.3 [8/14]: PermanentDelegate downgrade from Squads multisig -> single-key EOA triggers hard BLOCK", () => {
  const prev = evaluateAuthorityCustody({
    mintInfo: {
      mint: "TestMint11111111111111111111111111111111111",
      isToken2022: true,
      extensionSummary: { permanentDelegate: OFF_CURVE_PDA_1 }
    },
    authorityAccounts: { [OFF_CURVE_PDA_1]: { owner: SQUADS_V4 } }
  });
  const curr = evaluateAuthorityCustody({
    mintInfo: {
      mint: "TestMint11111111111111111111111111111111111",
      isToken2022: true,
      extensionSummary: { permanentDelegate: ON_CURVE_EOA_1 }
    },
    authorityAccounts: { [ON_CURVE_EOA_1]: { owner: SYSTEM_PROGRAM_ID } },
    previousSnapshot: prev
  });
  assert.equal(curr.custodyDowngraded, true);
  assert.equal(curr.alerts[0].code, "authority-custody-downgrade");
  assert.equal(curr.alerts[0].role, "permanentDelegate");
  assert.equal(curr.alerts[0].fromCustody, "multisig-governance");
  assert.equal(curr.alerts[0].toCustody, "single-eoa");
});

test("v2.3.3 [9/14]: Multisig -> different Multisig rotation fires authority-rotated (grade drop, not custody downgrade)", () => {
  const prev = evaluateAuthorityCustody({
    mintInfo: { mint: "TestMint22222222222222222222222222222222222", mintAuthority: OFF_CURVE_PDA_1 },
    authorityAccounts: { [OFF_CURVE_PDA_1]: { owner: SQUADS_V4 } }
  });
  const curr = evaluateAuthorityCustody({
    mintInfo: { mint: "TestMint22222222222222222222222222222222222", mintAuthority: OFF_CURVE_PDA_2 },
    authorityAccounts: { [OFF_CURVE_PDA_2]: { owner: SQUADS_V4 } },
    previousSnapshot: prev
  });
  assert.equal(curr.custodyDowngraded, false);
  assert.equal(curr.authorityRotated, true);
  assert.equal(curr.alerts[0].code, "authority-rotated");
});

test("v2.3.3 [10/14]: Revoking an authority (multisig -> null) is an improvement, NOT a downgrade or alert", () => {
  const prev = evaluateAuthorityCustody({
    mintInfo: { mint: "TestMint33333333333333333333333333333333333", mintAuthority: OFF_CURVE_PDA_1 },
    authorityAccounts: { [OFF_CURVE_PDA_1]: { owner: SQUADS_V4 } }
  });
  const curr = evaluateAuthorityCustody({
    mintInfo: { mint: "TestMint33333333333333333333333333333333333", mintAuthority: null },
    previousSnapshot: prev
  });
  assert.equal(curr.custodyDowngraded, false);
  assert.equal(curr.authorityRotated, false);
  assert.equal(curr.alerts.length, 0);
});

test("v2.3.3 [11/14]: diffReports catches authority-custody-downgrade even on legacy snapshots lacking risk.authorityCustody", () => {
  const beforeRep = {
    mint: { address: "TestMint44444444444444444444444444444444444", mintAuthority: OFF_CURVE_PDA_1, freezeAuthority: null, extensionSummary: {} },
    risk: { score: 20, tier: "LOW" },
    pools: { totalLiquidityUsd: 1_000_000 },
    holders: { top10Pct: 10 }
  };
  const afterRep = {
    mint: { address: "TestMint44444444444444444444444444444444444", mintAuthority: ON_CURVE_EOA_1, freezeAuthority: null, extensionSummary: {} },
    risk: { score: 25, tier: "LOW" },
    pools: { totalLiquidityUsd: 1_000_000 },
    holders: { top10Pct: 10 }
  };
  const d = diffReports(beforeRep, afterRep);
  assert.ok(d.regressions.length > 0);
  assert.ok(d.regressions.some((r) => r.type === "authority-custody-downgrade" && r.severity === "critical"));
  assert.equal(d.authorityCustodyDiff.custodyDowngraded, true);
});

test("v2.3.3 [12/14]: diffReports catches Squads multisig -> non-multisig PDA downgrade when authorityCustody is present", () => {
  const beforeCust = evaluateAuthorityCustody({
    mintInfo: { mint: "TestMint55555555555555555555555555555555555", freezeAuthority: OFF_CURVE_PDA_1 },
    authorityAccounts: { [OFF_CURVE_PDA_1]: { owner: SQUADS_V4 } }
  });
  const afterCust = evaluateAuthorityCustody({
    mintInfo: { mint: "TestMint55555555555555555555555555555555555", freezeAuthority: ON_CURVE_EOA_1 },
    authorityAccounts: { [ON_CURVE_EOA_1]: { owner: SYSTEM_PROGRAM_ID } }
  });
  const d = diffReports(
    { mint: { address: "TestMint55555555555555555555555555555555555", freezeAuthority: OFF_CURVE_PDA_1 }, risk: { score: 20, tier: "LOW", authorityCustody: beforeCust } },
    { mint: { address: "TestMint55555555555555555555555555555555555", freezeAuthority: ON_CURVE_EOA_1 }, risk: { score: 20, tier: "LOW", authorityCustody: afterCust } }
  );
  assert.ok(d.regressions.length > 0);
  assert.ok(d.regressions.some((r) => r.type === "authority-custody-downgrade" && r.severity === "critical"));
});

test("v2.3.3 [13/14]: diffAuthorityCustody detects authority-rearmed when null -> active", () => {
  const diff = diffAuthorityCustody(
    { roles: { mintAuthority: null } },
    { roles: { mintAuthority: { pubkey: ON_CURVE_EOA_1, custody: "single-eoa" } } }
  );
  assert.equal(diff.authorityRearmed, true);
  assert.equal(diff.alerts[0].code, "authority-rearmed");
});

test("v2.3.3 [14/14]: tx-firewall SetAuthority annotates single-key EOA vs off-curve PDA target custody", () => {
  const b58ToBytes = (s) => {
    const ALPHA = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
    let n = 0n;
    for (const ch of s) n = n * 58n + BigInt(ALPHA.indexOf(ch));
    const out = new Uint8Array(32);
    for (let i = 31; i >= 0; i--) { out[i] = Number(n & 0xffn); n >>= 8n; }
    return out;
  };
  const eoaData = new Uint8Array([6, 0, 1, ...b58ToBytes(ON_CURVE_EOA_1)]);
  const pdaData = new Uint8Array([6, 0, 1, ...b58ToBytes(OFF_CURVE_PDA_1)]);
  const txEoa = makeSimpleLegacyTx(ON_CURVE_EOA_1, TOKEN_PROGRAM_ID, [OFF_CURVE_PDA_2, ON_CURVE_EOA_1], eoaData);
  const txPda = makeSimpleLegacyTx(ON_CURVE_EOA_1, TOKEN_PROGRAM_ID, [OFF_CURVE_PDA_2, ON_CURVE_EOA_1], pdaData);

  const rEoa = analyzeRawTransactionBase64Sync(txEoa);
  const rPda = analyzeRawTransactionBase64Sync(txPda);
  assert.ok(rEoa.findings.some((f) => f.detail.includes("single-key EOA (on-curve)")));
  assert.ok(rPda.findings.some((f) => f.detail.includes("off-curve PDA/multisig")));
});
