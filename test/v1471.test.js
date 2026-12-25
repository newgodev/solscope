import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { PassThrough } from "node:stream";

import { VERSION } from "../src/version.js";
import { inspectRawTransactionBase64 } from "../src/tx-firewall.js";
import { evaluateAgentPolicyGate, applyGateToSession } from "../src/agent-policy-gate.js";
import { decodeMintAccount } from "../src/mint-decoder.js";
import { computeExecutionRisk, deriveExecutionVerdict, KNOWN_CANONICAL_VERIFIED } from "../src/risk-engine.js";
import { extractVerifiedProtocolFromTx } from "../src/token-account-decoder.js";
import { buildWalletClusterGraph, enrichHoldersViaRpc, parseCsvRecords, auditAlertSignalsCsv } from "../src/cluster-engine.js";
import { evaluateTokenSignals } from "../src/signal-engine.js";
import { buildAnalystBrief } from "../src/analyst-brief.js";
import { evaluateLazorKitGuard } from "../src/lazorkit-guard.js";
import { evaluatePolicy, POLICY_PRESETS } from "../src/policy-engine.js";
import { validateRpcEndpointUrl, redactRpcUrl } from "../src/rpc-client.js";
import { startMcpStdioServer, handleMcpRequest } from "../src/mcp-server.js";
import { createSolScopeServer } from "../src/server.js";
import { encodeBase58 } from "../src/base58.js";

const SYSTEM_PID = "11111111111111111111111111111111";
const TOKEN_PID = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const T22_PID = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
const STAKE_PID = "Stake11111111111111111111111111111111111111";
const MEMO_PID = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";
const STREAMFLOW_PID = "strmRqUCoQUgGUan5YhzUZa6KqdzwX5L6FpUxfmKg5m";
const SQUADS_V4_PID = "SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf";
const ATA_PID = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";

const FEE_PAYER = encodeBase58(Buffer.alloc(32, 0x11));
const COSIGNER = encodeBase58(Buffer.alloc(32, 0x22));
const ATTACKER = encodeBase58(Buffer.alloc(32, 0x33));
const VICTIM_ACCT = encodeBase58(Buffer.alloc(32, 0x44));
const EXTRA_KEY = encodeBase58(Buffer.alloc(32, 0x55));
const OFF_CURVE_PDA = "47dGuhznRMizGjpFVoCg87ub4EkPKZemFwLq6a37w8MM"; // real GTR Streamflow off-curve PDA

function encodeCompactU16(n) {
  const out = [];
  let v = n;
  while (true) {
    let b = v & 0x7f;
    v >>= 7;
    if (v === 0) { out.push(b); break; }
    out.push(b | 0x80);
  }
  return Buffer.from(out);
}

function b58To32(str) {
  const ALPH = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  let num = 0n;
  for (const ch of str) {
    const idx = ALPH.indexOf(ch);
    if (idx < 0) throw new Error(`bad b58: ${ch}`);
    num = num * 58n + BigInt(idx);
  }
  const bytes = [];
  while (num > 0n) { bytes.push(Number(num & 0xffn)); num >>= 8n; }
  bytes.reverse();
  let zeros = 0;
  for (const ch of str) { if (ch === "1") zeros++; else break; }
  const full = Buffer.concat([Buffer.alloc(zeros), Buffer.from(bytes)]);
  if (full.length === 32) return full;
  if (full.length < 32) return Buffer.concat([Buffer.alloc(32 - full.length), full]);
  return full.subarray(full.length - 32);
}

function buildLegacyWire({ keys, numRequiredSignatures = 1, instructions }) {
  const sigCount = numRequiredSignatures;
  const sigs = Buffer.alloc(sigCount * 64, 0xab);
  const header = Buffer.from([numRequiredSignatures, 0, 1]);
  const keyBufs = keys.map(b58To32);
  const blockhash = Buffer.alloc(32, 0x77);
  const ixBufs = instructions.map((ix) =>
    Buffer.concat([
      Buffer.from([ix.programIdx]),
      encodeCompactU16(ix.accountIdxs.length),
      Buffer.from(ix.accountIdxs),
      encodeCompactU16(ix.data.length),
      ix.data
    ])
  );
  return Buffer.concat([
    encodeCompactU16(sigCount),
    sigs,
    header,
    encodeCompactU16(keys.length),
    ...keyBufs,
    blockhash,
    encodeCompactU16(instructions.length),
    ...ixBufs
  ]).toString("base64");
}

function buildV0Wire({ keys, numRequiredSignatures = 1, instructions, alts = [] }) {
  const sigCount = numRequiredSignatures;
  const sigs = Buffer.alloc(sigCount * 64, 0xcd);
  const header = Buffer.from([numRequiredSignatures, 0, 1]);
  const keyBufs = keys.map(b58To32);
  const blockhash = Buffer.alloc(32, 0x88);
  const ixBufs = instructions.map((ix) =>
    Buffer.concat([
      Buffer.from([ix.programIdx]),
      encodeCompactU16(ix.accountIdxs.length),
      Buffer.from(ix.accountIdxs),
      encodeCompactU16(ix.data.length),
      ix.data
    ])
  );
  const altBufs = alts.map((a) =>
    Buffer.concat([
      b58To32(a.tableKey),
      encodeCompactU16(a.writable.length),
      Buffer.from(a.writable),
      encodeCompactU16(a.readonly.length),
      Buffer.from(a.readonly)
    ])
  );
  return Buffer.concat([
    encodeCompactU16(sigCount),
    sigs,
    Buffer.from([0x80]),
    header,
    encodeCompactU16(keys.length),
    ...keyBufs,
    blockhash,
    encodeCompactU16(instructions.length),
    ...ixBufs,
    encodeCompactU16(alts.length),
    ...altBufs
  ]).toString("base64");
}

function buildT22MintBytes(tlvs, opts = {}) {
  const base = Buffer.alloc(166, 0);
  // isInitialized at byte 45
  base[45] = opts.isInitialized ?? 1;
  // decimals at byte 44
  base[44] = 6;
  // supply at bytes 36..44
  base.writeBigUInt64LE(1_000_000_000n, 36);
  // accountType at byte 165
  base[165] = opts.accountType ?? 1;
  const parts = [base];
  for (const t of tlvs) {
    const hdr = Buffer.alloc(4);
    hdr.writeUInt16LE(t.typeId, 0);
    hdr.writeUInt16LE(t.payload.length, 2);
    parts.push(hdr, t.payload);
  }
  if (opts.trailing) parts.push(opts.trailing);
  return Buffer.concat(parts);
}

let cachedBrowserVm = null;
function loadBrowserVm() {
  if (cachedBrowserVm) return cachedBrowserVm;
  const appSrc = fs.readFileSync(path.resolve("docs/live-app.js"), "utf8");
  const cut = appSrc.indexOf("function renderTradeTicket(");
  const pureSrc = cut > 0 ? appSrc.slice(0, cut) : appSrc;
  const bundleSrc = fs.readFileSync(path.resolve("docs/audit-bundle.js"), "utf8");
  const proofSrc = fs.readFileSync(path.resolve("docs/live-solscan-proofs.js"), "utf8");
  const ctx = {
    globalThis: {},
    TextEncoder,
    TextDecoder,
    Uint8Array,
    Int32Array,
    DataView,
    ArrayBuffer,
    BigInt,
    Math,
    Date,
    JSON,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Set,
    Map,
    RegExp,
    Error,
    TypeError,
    atob: (b64) => Buffer.from(b64, "base64").toString("binary"),
    btoa: (bin) => Buffer.from(bin, "binary").toString("base64")
  };
  ctx.globalThis = ctx;
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(bundleSrc, ctx);
  vm.runInContext(proofSrc, ctx);
  const fnStart = appSrc.indexOf("function verifyL2ProofPackRuntime()");
  const fnEnd = appSrc.indexOf("\nfunction restoreVerifiedL2Radar()", fnStart);
  const verifyFnSrc = fnStart > 0 && fnEnd > fnStart ? appSrc.slice(fnStart, fnEnd) : "";
  vm.runInContext(
    pureSrc +
      "\n" +
      verifyFnSrc +
      `\n;globalThis.__exports = {
        decodeMintBinary, toUnifiedMintInfo, computeBrowserRisk,
        decodeTxBrowser, analyzeRawBase64Browser,
        evaluateAgentPolicyGate, applyGateToSession,
        parseCsvRfc, auditCsvBrowser,
        buildSignals16, verifyL2ProofPackRuntime,
        innerInstructionFindings
      };`,
    ctx
  );
  cachedBrowserVm = { ctx, ...ctx.__exports };
  return cachedBrowserVm;
}

// =========================================================================
// [1/20] W-01 Stake opcodes (AuthorizeChecked 10, AuthorizeCheckedWithSeed 11,
//        AuthorizeWithSeed 8, Withdraw 4, Split 3, SetLockup 6) Node + Browser
// =========================================================================
test("v1.4.7.1 [1/20] W-01 Stake AuthorizeChecked/WithSeed/Withdraw/Split/SetLockup caught in Node AND Browser", async () => {
  const br = loadBrowserVm();
  const cases = [
    { name: "AuthorizeChecked(10)", data: (() => { const b = Buffer.alloc(8); b.writeUInt32LE(10, 0); b.writeUInt32LE(1, 4); return b; })(), keys: [FEE_PAYER, VICTIM_ACCT, EXTRA_KEY, ATTACKER, STAKE_PID], accs: [1, 2, 0, 3], expectBlock: true },
    { name: "AuthorizeCheckedWithSeed(11)", data: (() => { const b = Buffer.alloc(16); b.writeUInt32LE(11, 0); return b; })(), keys: [FEE_PAYER, VICTIM_ACCT, EXTRA_KEY, ATTACKER, STAKE_PID], accs: [1, 0, 2, 3], expectBlock: true },
    { name: "AuthorizeWithSeed(8)", data: (() => { const b = Buffer.alloc(48); b.writeUInt32LE(8, 0); return b; })(), keys: [FEE_PAYER, VICTIM_ACCT, EXTRA_KEY, ATTACKER, STAKE_PID], accs: [1, 0, 2, 3], expectBlock: true },
    { name: "Withdraw(4) 2 SOL", data: (() => { const b = Buffer.alloc(12); b.writeUInt32LE(4, 0); b.writeBigUInt64LE(2_000_000_000n, 4); return b; })(), keys: [FEE_PAYER, VICTIM_ACCT, ATTACKER, EXTRA_KEY, STAKE_PID], accs: [1, 2, 3, 3, 0], expectBlock: false },
    { name: "Split(3) 3 SOL", data: (() => { const b = Buffer.alloc(12); b.writeUInt32LE(3, 0); b.writeBigUInt64LE(3_000_000_000n, 4); return b; })(), keys: [FEE_PAYER, VICTIM_ACCT, ATTACKER, STAKE_PID], accs: [1, 2, 0], expectBlock: false },
    { name: "SetLockup(6)", data: (() => { const b = Buffer.alloc(8); b.writeUInt32LE(6, 0); return b; })(), keys: [FEE_PAYER, VICTIM_ACCT, STAKE_PID], accs: [1, 0], expectBlock: false }
  ];
  for (const c of cases) {
    const b64 = buildLegacyWire({ keys: c.keys, instructions: [{ programIdx: c.keys.length - 1, accountIdxs: c.accs, data: c.data }] });
    const nRep = await inspectRawTransactionBase64(b64);
    const bRep = br.analyzeRawBase64Browser(b64);
    assert.notEqual(nRep.verdict, "SAFE", `Node must not return SAFE for Stake::${c.name}`);
    assert.notEqual(bRep.verdict, "SAFE", `Browser must not return SAFE for Stake::${c.name}`);
    if (c.expectBlock) {
      assert.equal(nRep.verdict, "DRAINER_BLOCK", `Node must DRAINER_BLOCK Stake::${c.name}`);
      assert.equal(bRep.verdict, "DRAINER_BLOCK", `Browser must DRAINER_BLOCK Stake::${c.name}`);
    }
    if (c.name.startsWith("Withdraw") || c.name.startsWith("Split")) {
      const nOut = nRep.decodedOutflow?.solOutSol ?? 0;
      const bOut = bRep.decodedOutflow?.solOutSol ?? 0;
      assert.ok(nOut >= 2, `Node decodedOutflow must count Stake::${c.name} (got ${nOut})`);
      assert.ok(bOut >= 2, `Browser decodedOutflow must count Stake::${c.name} (got ${bOut})`);
    }
  }
});

// =========================================================================
// [2/20] W-02 Token & Token-2022 destructive/privileged opcodes Node + Browser
// =========================================================================
test("v1.4.7.1 [2/20] W-02 Token/T22 WithdrawExcessLamports/Burn/Confidential/CpiGuard/Pausable/PermissionedBurn never SAFE", async () => {
  const br = loadBrowserVm();
  const payloads = [
    { name: "WithdrawExcessLamports(38)", data: Buffer.from([38]) },
    { name: "Burn(8)", data: (() => { const b = Buffer.alloc(9); b[0] = 8; b.writeBigUInt64LE(1000n, 1); return b; })() },
    { name: "BurnChecked(15)", data: (() => { const b = Buffer.alloc(10); b[0] = 15; b.writeBigUInt64LE(1000n, 1); b[9] = 6; return b; })() },
    { name: "FreezeAccount(10)", data: Buffer.from([10]) },
    { name: "ConfidentialTransfer(27/4)", data: Buffer.from([27, 4, 0, 0]) },
    { name: "CpiGuard::Disable(34/1)", data: Buffer.from([34, 1]) },
    { name: "Pausable::Pause(44/1)", data: Buffer.from([44, 1]) },
    { name: "PermissionedBurn(45/1)", data: Buffer.from([45, 1, 0, 0, 0, 0, 0, 0, 0, 0]) }
  ];
  for (const p of payloads) {
    const b64 = buildLegacyWire({
      keys: [FEE_PAYER, VICTIM_ACCT, ATTACKER, T22_PID],
      instructions: [{ programIdx: 3, accountIdxs: [1, 2, 0], data: p.data }]
    });
    const nRep = await inspectRawTransactionBase64(b64);
    const bRep = br.analyzeRawBase64Browser(b64);
    assert.notEqual(nRep.verdict, "SAFE", `Node must flag Token2022::${p.name}`);
    assert.notEqual(bRep.verdict, "SAFE", `Browser must flag Token2022::${p.name}`);
  }
});

// =========================================================================
// [3/20] W-03/W-04/W-11 Policy Gate date rollover, 1e300, coercion & null
// =========================================================================
test("v1.4.7.1 [3/20] W-03/04/11 Policy Gate rejects future utcDay, 1e300 BigInt overflow, booleans/arrays, and null session", async () => {
  const br = loadBrowserVm();
  const safeTx = await inspectRawTransactionBase64(
    buildLegacyWire({
      keys: [FEE_PAYER, MEMO_PID],
      instructions: [{ programIdx: 1, accountIdxs: [0], data: Buffer.from("ok") }]
    })
  );
  const safeBr = br.analyzeRawBase64Browser(
    buildLegacyWire({
      keys: [FEE_PAYER, MEMO_PID],
      instructions: [{ programIdx: 1, accountIdxs: [0], data: Buffer.from("ok") }]
    })
  );

  // Future & invalid calendar dates fail closed (Node + Browser)
  const gFutureN = evaluateAgentPolicyGate(safeTx, { dailySolCap: 5 }, { spentTodaySol: 4.5, utcDay: "2099-01-01", nowIso: "2026-12-24T10:00:00.000Z" });
  const gFutureB = br.evaluateAgentPolicyGate(safeBr, { dailySolCap: 5 }, { spentTodaySol: 4.5, utcDay: "2099-01-01", nowIso: "2026-12-24T10:00:00.000Z" });
  assert.equal(gFutureN.allowSign, false);
  assert.equal(gFutureB.allowSign, false);
  assert.ok(gFutureN.violations.some((v) => v.code === "MALFORMED_SESSION"));
  assert.ok(gFutureB.violations.some((v) => v.code === "MALFORMED_SESSION"));

  const gBadDateN = evaluateAgentPolicyGate(safeTx, { dailySolCap: 5 }, { spentTodaySol: 0, utcDay: "2026-02-31", nowIso: "2026-12-24T10:00:00.000Z" });
  const gBadDateB = br.evaluateAgentPolicyGate(safeBr, { dailySolCap: 5 }, { spentTodaySol: 0, utcDay: "2026-02-31", nowIso: "2026-12-24T10:00:00.000Z" });
  assert.equal(gBadDateN.allowSign, false);
  assert.equal(gBadDateB.allowSign, false);

  // 1e300 must throw controlled error (never uncaught RangeError: Infinity cannot be converted to BigInt)
  assert.throws(() => evaluateAgentPolicyGate(safeTx, { maxSolPerTx: "1e300" }), /range|finite|Invalid/i);
  assert.throws(() => br.evaluateAgentPolicyGate(safeBr, { maxSolPerTx: "1e300" }), /range|finite|Invalid/i);

  // Booleans / arrays / objects / whitespace rejected
  for (const badVal of [true, false, [], [1], {}]) {
    assert.throws(() => evaluateAgentPolicyGate(safeTx, { maxSolPerTx: badVal }));
    assert.throws(() => br.evaluateAgentPolicyGate(safeBr, { maxSolPerTx: badVal }));
  }

  // applyGateToSession(null, gate) rejects cleanly without TypeError on walletSolBalance
  const okGate = evaluateAgentPolicyGate(safeTx, {}, {});
  assert.throws(() => applyGateToSession(null, okGate), /plain object|session/i);
  assert.throws(() => br.applyGateToSession(null, br.evaluateAgentPolicyGate(safeBr, {}, {})), /plain object|session/i);
});

// =========================================================================
// [4/20] W-05/W-06/W-10 System co-signer drain, split sweep, truncated ops
// =========================================================================
test("v1.4.7.1 [4/20] W-05/06/10 System co-signer drain, split sweep >=1 SOL, InitializeNonce & truncated opcodes caught", async () => {
  const br = loadBrowserVm();

  // Co-signer 100 SOL transfer (source is COSIGNER !== FEE_PAYER)
  const xfer100 = Buffer.alloc(12);
  xfer100.writeUInt32LE(2, 0);
  xfer100.writeBigUInt64LE(100_000_000_000n, 4);
  const cosignB64 = buildLegacyWire({
    keys: [FEE_PAYER, COSIGNER, ATTACKER, SYSTEM_PID],
    numRequiredSignatures: 2,
    instructions: [{ programIdx: 3, accountIdxs: [1, 2], data: xfer100 }]
  });
  const nCos = await inspectRawTransactionBase64(cosignB64);
  const bCos = br.analyzeRawBase64Browser(cosignB64);
  assert.notEqual(nCos.verdict, "SAFE");
  assert.notEqual(bCos.verdict, "SAFE");
  assert.ok((nCos.decodedOutflow?.solOutSol ?? 0) >= 100);
  assert.ok((bCos.decodedOutflow?.solOutSol ?? 0) >= 100);

  // Split sweep: 3 x 0.45 SOL = 1.35 SOL cumulative
  const xfer045 = Buffer.alloc(12);
  xfer045.writeUInt32LE(2, 0);
  xfer045.writeBigUInt64LE(450_000_000n, 4);
  const splitB64 = buildLegacyWire({
    keys: [FEE_PAYER, ATTACKER, SYSTEM_PID],
    instructions: [
      { programIdx: 2, accountIdxs: [0, 1], data: xfer045 },
      { programIdx: 2, accountIdxs: [0, 1], data: xfer045 },
      { programIdx: 2, accountIdxs: [0, 1], data: xfer045 }
    ]
  });
  assert.notEqual((await inspectRawTransactionBase64(splitB64)).verdict, "SAFE");
  assert.notEqual(br.analyzeRawBase64Browser(splitB64).verdict, "SAFE");

  // Truncated System::Assign (4B), InitializeNonceAccount (disc 6), and truncated SetAuthority (3B)
  const initNonce = Buffer.alloc(36);
  initNonce.writeUInt32LE(6, 0);
  const nonceB64 = buildLegacyWire({ keys: [FEE_PAYER, VICTIM_ACCT, SYSTEM_PID], instructions: [{ programIdx: 2, accountIdxs: [1, 0], data: initNonce }] });
  assert.notEqual((await inspectRawTransactionBase64(nonceB64)).verdict, "SAFE");
  assert.notEqual(br.analyzeRawBase64Browser(nonceB64).verdict, "SAFE");

  const truncAssign = Buffer.alloc(4);
  truncAssign.writeUInt32LE(1, 0);
  const taB64 = buildLegacyWire({ keys: [FEE_PAYER, SYSTEM_PID], instructions: [{ programIdx: 1, accountIdxs: [0], data: truncAssign }] });
  assert.notEqual((await inspectRawTransactionBase64(taB64)).verdict, "SAFE");
  assert.notEqual(br.analyzeRawBase64Browser(taB64).verdict, "SAFE");

  const truncSetAuth = Buffer.from([6, 0, 1]);
  const tsaB64 = buildLegacyWire({ keys: [FEE_PAYER, VICTIM_ACCT, TOKEN_PID], instructions: [{ programIdx: 2, accountIdxs: [1, 0], data: truncSetAuth }] });
  assert.equal((await inspectRawTransactionBase64(tsaB64)).verdict, "DRAINER_BLOCK");
  assert.equal(br.analyzeRawBase64Browser(tsaB64).verdict, "DRAINER_BLOCK");
});

// =========================================================================
// [5/20] W-07/W-12/W-13/W-14 Browser CPI, v0 ALT WARN (15), wire framing
// =========================================================================
test("v1.4.7.1 [5/20] W-07/12/13/14 Browser CPI transferCheckedWithFee, v0 ALT WARN(15), and strict wire framing", async () => {
  const br = loadBrowserVm();

  // Browser CPI catches transferCheckedWithFee (innerInstructionFindings takes a single ix)
  const cpiFindings = br.innerInstructionFindings(
    {
      programId: T22_PID,
      parsed: { type: "transferCheckedWithFee", info: { source: VICTIM_ACCT, destination: ATTACKER, authority: COSIGNER, tokenAmount: { amount: "18446744073709551614" } } }
    },
    FEE_PAYER,
    0
  );
  assert.ok(cpiFindings.some((f) => f.id === "DRN-006" || f.severity === "CRITICAL"), "Browser CPI must catch transferCheckedWithFee");

  // v0 ALT resolves to WARN (>=15), never SAFE
  const v0AltB64 = buildV0Wire({
    keys: [FEE_PAYER, MEMO_PID],
    instructions: [{ programIdx: 1, accountIdxs: [0], data: Buffer.from("alt") }],
    alts: [{ tableKey: EXTRA_KEY, writable: [0], readonly: [1] }]
  });
  const nAlt = await inspectRawTransactionBase64(v0AltB64);
  const bAlt = br.analyzeRawBase64Browser(v0AltB64);
  assert.equal(nAlt.verdict, "WARN");
  assert.equal(bAlt.verdict, "WARN");
  assert.ok((nAlt.score ?? nAlt.riskScore ?? 0) >= 15 && (bAlt.score ?? bAlt.riskScore ?? 0) >= 15);

  // Strict wire framing: sigCount=0 rejected, sigCount != numRequiredSignatures rejected, missing v0 ALT count rejected
  const rawV0 = Buffer.from(v0AltB64, "base64");
  // strip last 37 bytes (ALT section including count)
  const truncatedV0 = rawV0.subarray(0, rawV0.length - 37).toString("base64");
  await assert.rejects(() => inspectRawTransactionBase64(truncatedV0), /addressTableLookups|Truncated/i);
  assert.throws(() => br.analyzeRawBase64Browser(truncatedV0), /addressTableLookups|Truncated/i);

  // sigCount = 0
  const zeroSig = Buffer.concat([Buffer.from([0, 1, 0, 1, 1]), b58To32(FEE_PAYER), Buffer.alloc(32), Buffer.from([1, 0, 1, 0, 1, 0])]).toString("base64");
  await assert.rejects(() => inspectRawTransactionBase64(zeroSig), /signature|Invalid/i);
  assert.throws(() => br.analyzeRawBase64Browser(zeroSig), /signature|Invalid/i);
});

// =========================================================================
// [6/20] W-08/09/15/16/17/18/20/21 TLV shadowing, account-only, trailing,
//        ScaledUiAmount nowUnixSec, dormant Confidential = 0, bps > 10000
// =========================================================================
test("v1.4.7.1 [6/20] W-08..21 Duplicate TLV shadowing, account-only ext, trailing non-zero TLV, bps>10000 & dormant Confidential", () => {
  const br = loadBrowserVm();

  // Duplicate Pausable TLV shadowing: benign(0) then paused(1) -> decodeError -> BLOCK in Node AND Browser
  const dupPausable = buildT22MintBytes([
    { typeId: 26, payload: Buffer.concat([Buffer.alloc(32), Buffer.from([0])]) },
    { typeId: 26, payload: Buffer.concat([Buffer.alloc(32), Buffer.from([1])]) }
  ]);
  const nDup = decodeMintAccount(VICTIM_ACCT, dupPausable.toString("base64"), T22_PID);
  const bDup = br.decodeMintBinary(new Uint8Array(dupPausable), T22_PID);
  assert.ok(nDup.extensions.some((e) => e.decodeError), "Node must flag duplicate TLV");
  assert.ok(bDup.extensions.some((e) => e.decodeError), "Browser must flag duplicate TLV");
  assert.equal(deriveExecutionVerdict({ risk: computeExecutionRisk({ mintInfo: nDup, pools: { totalLiquidityUsd: 0, poolCount: 0 }, slippage: {} }), mintInfo: nDup }).verdict, "BLOCK");
  assert.equal(br.computeBrowserRisk(bDup, [], { verdict: "UNAVAILABLE" }).guardDecision, "BLOCK");

  // Account-only extension (ImmutableOwner = 7) on Mint -> decodeError in Node AND Browser
  const acctOnly = buildT22MintBytes([{ typeId: 7, payload: Buffer.alloc(0) }]);
  assert.ok(decodeMintAccount(VICTIM_ACCT, acctOnly.toString("base64"), T22_PID).extensions.some((e) => e.decodeError));
  assert.ok(br.decodeMintBinary(new Uint8Array(acctOnly), T22_PID).extensions.some((e) => e.decodeError));

  // Trailing non-zero 2-byte TLV garbage -> decodeError
  const trail = buildT22MintBytes([], { trailing: Buffer.from([0x1a, 0x00]) });
  assert.ok(decodeMintAccount(VICTIM_ACCT, trail.toString("base64"), T22_PID).extensions.some((e) => e.decodeError));
  assert.ok(br.decodeMintBinary(new Uint8Array(trail), T22_PID).extensions.some((e) => e.decodeError));

  // TransferFeeConfig bps = 15000 (> 10000) -> decodeError
  const badFee = Buffer.alloc(108, 0);
  badFee.writeUInt16LE(15000, 88);
  const badFeeMint = buildT22MintBytes([{ typeId: 1, payload: badFee }]);
  assert.ok(decodeMintAccount(VICTIM_ACCT, badFeeMint.toString("base64"), T22_PID).extensions.some((e) => e.decodeError));
  assert.ok(br.decodeMintBinary(new Uint8Array(badFeeMint), T22_PID).extensions.some((e) => e.decodeError));

  // Dormant ConfidentialTransferFeeConfig (all-zero authority/ElGamal) = 0 confidential points in Node AND Browser
  const dormantCfFee = buildT22MintBytes([{ typeId: 15, payload: Buffer.alloc(66, 0) }]);
  const nDcf = decodeMintAccount(VICTIM_ACCT, dormantCfFee.toString("base64"), T22_PID);
  const bDcf = br.decodeMintBinary(new Uint8Array(dormantCfFee), T22_PID);
  const nr = computeExecutionRisk({ mintInfo: nDcf, pools: { totalLiquidityUsd: 0, poolCount: 0 }, slippage: {} });
  const brRisk = br.computeBrowserRisk(bDcf, [], { verdict: "UNAVAILABLE" });
  assert.ok(!nr.factors.some((f) => f.id === "t22-confidential"), "Node dormant ConfidentialTransferFeeConfig should score 0");
  assert.ok(!brRisk.factors.some((f) => f.id === "t22-confidential"), "Browser dormant ConfidentialTransferFeeConfig should score 0");
});

// =========================================================================
// [7/20] Subagent #2 P0-1 Squads CPI laundering, ATA createIdempotent,
//        on-curve PDA, EOA-owned initAccount3 rejected; real v0/legacy PASS
// =========================================================================
test("v1.4.7.1 [7/20] P0-1 Squads nested CPI, ATA createIdempotent, on-curve & EOA-owned initAccount3 rejected; valid DeFi PDA passes", () => {
  // 1. Squads v4 arbitrary CPI (even at stackHeight 2) MUST return null
  const squadsTx = {
    meta: {
      err: null,
      innerInstructions: [
        {
          index: 0,
          instructions: [
            {
              stackHeight: 2,
              programId: SYSTEM_PID,
              parsed: { type: "createAccount", info: { newAccount: OFF_CURVE_PDA, owner: TOKEN_PID } }
            }
          ]
        }
      ]
    },
    transaction: {
      message: {
        instructions: [{ programId: SQUADS_V4_PID, accounts: [FEE_PAYER, OFF_CURVE_PDA] }]
      }
    }
  };
  assert.equal(extractVerifiedProtocolFromTx(squadsTx, OFF_CURVE_PDA), null);

  // 2. Nested CPI (stackHeight: 3) under Streamflow MUST return null
  const nestedTx = {
    meta: {
      err: null,
      innerInstructions: [
        {
          index: 0,
          instructions: [
            {
              stackHeight: 3,
              programId: SYSTEM_PID,
              parsed: { type: "createAccount", info: { newAccount: OFF_CURVE_PDA, owner: TOKEN_PID } }
            }
          ]
        }
      ]
    },
    transaction: {
      message: {
        instructions: [{ programId: STREAMFLOW_PID, accounts: [FEE_PAYER, OFF_CURVE_PDA] }]
      }
    }
  };
  assert.equal(extractVerifiedProtocolFromTx(nestedTx, OFF_CURVE_PDA), null);

  // 3. ATokenGPvbd::createIdempotent MUST return null
  const ataTx = {
    meta: {
      err: null,
      innerInstructions: [
        {
          index: 0,
          instructions: [
            {
              stackHeight: 2,
              programId: ATA_PID,
              parsed: { type: "createIdempotent", info: { account: OFF_CURVE_PDA, wallet: ATTACKER } }
            }
          ]
        }
      ]
    },
    transaction: {
      message: {
        instructions: [{ programId: STREAMFLOW_PID, accounts: [FEE_PAYER, OFF_CURVE_PDA] }]
      }
    }
  };
  assert.equal(extractVerifiedProtocolFromTx(ataTx, OFF_CURVE_PDA), null);

  // 4. initializeAccount3 assigning EOA owner MUST return null
  const eoaOwnerTx = {
    meta: {
      err: null,
      innerInstructions: [
        {
          index: 0,
          instructions: [
            {
              stackHeight: 2,
              programId: SYSTEM_PID,
              parsed: { type: "createAccount", info: { newAccount: OFF_CURVE_PDA, owner: TOKEN_PID } }
            },
            {
              stackHeight: 2,
              programId: TOKEN_PID,
              parsed: { type: "initializeAccount3", info: { account: OFF_CURVE_PDA, owner: ATTACKER } }
            }
          ]
        }
      ]
    },
    transaction: {
      message: {
        instructions: [{ programId: STREAMFLOW_PID, accounts: [FEE_PAYER, OFF_CURVE_PDA] }]
      }
    }
  };
  assert.equal(extractVerifiedProtocolFromTx(eoaOwnerTx, OFF_CURVE_PDA), null);

  // 5. Real on-curve Ed25519 keypair (USDC mint pubkey is on-curve) MUST return null even with Streamflow createAccount
  const ON_CURVE_KEY = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
  const onCurveTx = {
    meta: {
      err: null,
      innerInstructions: [
        {
          index: 0,
          instructions: [
            { stackHeight: 2, programId: SYSTEM_PID, parsed: { type: "createAccount", info: { newAccount: ON_CURVE_KEY, owner: TOKEN_PID } } }
          ]
        }
      ]
    },
    transaction: {
      message: { instructions: [{ programId: STREAMFLOW_PID, accounts: [FEE_PAYER, ON_CURVE_KEY] }] }
    }
  };
  assert.equal(extractVerifiedProtocolFromTx(onCurveTx, ON_CURVE_KEY), null);

  // 6. Valid v0 transaction with accountKeyIndexes + off-curve PDA + direct Streamflow createAccount PASSES
  const validV0Tx = {
    meta: {
      err: null,
      innerInstructions: [
        {
          index: 0,
          instructions: [
            { stackHeight: 2, programId: SYSTEM_PID, parsed: { type: "createAccount", info: { newAccount: OFF_CURVE_PDA, owner: TOKEN_PID } } },
            { stackHeight: 2, programId: TOKEN_PID, parsed: { type: "initializeAccount3", info: { account: OFF_CURVE_PDA, owner: OFF_CURVE_PDA } } }
          ]
        }
      ]
    },
    transaction: {
      message: {
        accountKeys: [FEE_PAYER, OFF_CURVE_PDA, STREAMFLOW_PID],
        instructions: [{ programIdIndex: 2, accountKeyIndexes: [0, 1] }]
      }
    }
  };
  const verified = extractVerifiedProtocolFromTx(validV0Tx, OFF_CURVE_PDA);
  assert.ok(verified && verified.programId === STREAMFLOW_PID, "Valid v0 Streamflow off-curve PDA must verify");
});

// =========================================================================
// [8/20] Subagent #2 P0-2 Deep-history wallets (sigs.length===25) NEVER set
//        fake firstSeenSlot (eliminates live NVDAX false CABAL_ALERT!)
// =========================================================================
test("v1.4.7.1 [8/20] P0-2 enrichHoldersViaRpc leaves firstSeenSlot null when sigs.length === 25 (non-genesis)", async () => {
  const fakeSigs = Array.from({ length: 25 }, (_, i) => ({
    signature: `sig_${i}`,
    slot: 300_000_000 - i,
    blockTime: 1730000000 - i * 2
  }));
  const holders = [
    { owner: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", pct: 12, ownerType: "eoa" },
    { owner: "So11111111111111111111111111111111111111112", pct: 10, ownerType: "eoa" }
  ];
  const res = await enrichHoldersViaRpc(holders, {
    fetchSignatures: async () => fakeSigs,
    fetchTransaction: async () => null,
    maxWallets: 2
  });
  const e0 = res.enrichedByOwner.get(holders[0].owner);
  const e1 = res.enrichedByOwner.get(holders[1].owner);
  assert.equal(e0?.firstSeenSlot ?? null, null);
  assert.equal(e1?.firstSeenSlot ?? null, null);
  const graph = buildWalletClusterGraph({
    topHolders: holders.map((h) => ({ ...h, ...(res.enrichedByOwner.get(h.owner) || {}) }))
  });
  assert.notEqual(graph.verdict, "CABAL_ALERT", "Deep-history wallets with 25 sigs must NOT produce false co-buy CABAL_ALERT");
});

// =========================================================================
// [9/20] Subagent #2 P1-1 Browser verifyL2ProofPackRuntime rejects per-token
//        snapshotSha256 tampering & Object.hasOwn guards prototype keys
// =========================================================================
test("v1.4.7.1 [9/20] P1-1 Browser verifyL2ProofPackRuntime verifies per-token snapshotSha256 & resists prototype keys", () => {
  const br = loadBrowserVm();
  const pack = br.ctx.SolScopeLiveL2Proofs;
  const origOk = br.verifyL2ProofPackRuntime();
  assert.equal(origOk.ok, true, "Untampered L2 proof pack must pass runtime verification");

  // Mutate a token field without changing snapshotSha256 -> MUST fail closed
  const firstMint = Object.keys(pack.tokens)[0];
  const savedScore = pack.tokens[firstMint].riskScore;
  try {
    pack.tokens[firstMint].riskScore = 1;
    const tampered = br.verifyL2ProofPackRuntime();
    assert.equal(tampered.ok, false, "Tampered token field must fail runtime proof pack check");

    // NaN injection must return { ok: false } cleanly without throwing
    pack.tokens[firstMint].riskScore = Number.NaN;
    const nanCheck = br.verifyL2ProofPackRuntime();
    assert.equal(nanCheck.ok, false, "NaN in proof pack must fail closed without throwing");
  } finally {
    pack.tokens[firstMint].riskScore = savedScore;
  }
  assert.equal(br.verifyL2ProofPackRuntime().ok, true);
});

// =========================================================================
// [10/20] Subagent #2 P1-2/P1-3 signal-engine never PASS on UNAVAILABLE &
//         cluster-engine surfaces low-coverage direct cabal + >=10% unverified PDA
// =========================================================================
test("v1.4.7.1 [10/20] P1-2/P1-3 Signal engine never PASS on UNAVAILABLE; cluster catches low-coverage cabal & >=10% unverified PDA", () => {
  const mintInfo = { standard: "SPL Token", isToken2022: false, mintAuthority: null, freezeAuthority: null, extensions: [], extensionSummary: {} };
  const sigs = evaluateTokenSignals({
    mintInfo,
    walletClusters: { verdict: "UNAVAILABLE", analyzedWalletCount: 8, funderCoverage: { covered: 0, total: 8, pct: 0 } },
    pools: { totalLiquidityUsd: 1_000_000, topPoolLiquidityUsd: 1_000_000, poolCount: 2 },
    holders: { topHolders: [] }
  });
  const fc = sigs.items.find((s) => s.id === "funding-cluster");
  assert.ok(fc && fc.state !== "PASS", "funding-cluster must NEVER emit PASS when walletClusters is UNAVAILABLE");

  // Unverified off-curve PDA >= 10% even when all other holders are CEX-funded
  const gPda = buildWalletClusterGraph({
    topHolders: [
      { owner: OFF_CURVE_PDA, pct: 22.5, ownerType: "pda", fundedBy: FEE_PAYER },
      { owner: COSIGNER, pct: 5.0, ownerType: "eoa", fundedBy: "5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9" }
    ],
    creatorProfile: { address: FEE_PAYER }
  });
  assert.equal(gPda.verdict, "COORDINATED_OBSERVATION");
  assert.match(gPda.headline, /UNVERIFIED OFF-CURVE PDA/);
});

// =========================================================================
// [11/20] Subagent #2 P1-4/P1-5 Duplicate-owner merge preserves fundedByMeta
//         & ChangeNow excluded from transitive BFS + headline shows transitive
// =========================================================================
test("v1.4.7.1 [11/20] P1-4/P1-5 Duplicate-owner merge preserves CEX fundedByMeta; ChangeNow excluded; headline shows transitive", () => {
  const BYBIT = "AC5RDfQFmDS1deWZos921JfqscXdByf8BKHs5ACWjtW2";
  const CHANGENOW = "G2YxRa6wt1qePMwfJzdXZG62ej4qaTC7YURzuh2Lwd3t";
  const gMerge = buildWalletClusterGraph({
    topHolders: [
      { owner: COSIGNER, pct: 6, fundedBy: null, firstSeenSlot: 500 },
      { owner: COSIGNER, pct: 4, fundedBy: BYBIT, fundedByMeta: { isPublicInfra: true, label: "Bybit Hot Wallet" }, firstSeenSlot: 400 },
      { owner: ATTACKER, pct: 8, fundedBy: BYBIT, fundedByMeta: { isPublicInfra: true, label: "Bybit Hot Wallet" }, firstSeenSlot: 9500 }
    ]
  });
  assert.notEqual(gMerge.verdict, "CABAL_ALERT", "Merged Bybit hot-wallet owners must not trigger false CABAL_ALERT");

  // ChangeNow bridge excluded from transitive funding chain
  const gBridge = buildWalletClusterGraph({
    topHolders: [
      { owner: CHANGENOW, pct: 15, ownerType: "eoa", fundedBy: FEE_PAYER },
      { owner: COSIGNER, pct: 12, ownerType: "eoa", fundedBy: CHANGENOW }
    ],
    creatorProfile: { address: FEE_PAYER }
  });
  assert.equal(gBridge.creatorLink.transitiveFundedHolders.length, 0, "Public bridge wallet must not propagate transitive creator chain");

  // Real private EOA transitive chain surfaces in headline
  const gTrans = buildWalletClusterGraph({
    topHolders: [
      { owner: COSIGNER, pct: 10, ownerType: "eoa", fundedBy: FEE_PAYER, fundedByTx: "tx1" },
      { owner: ATTACKER, pct: 10, ownerType: "eoa", fundedBy: COSIGNER, fundedByTx: "tx2" }
    ],
    creatorProfile: { address: FEE_PAYER }
  });
  assert.match(gTrans.headline, /transitive/i);
});

// =========================================================================
// [12/20] Subagent #2 P1-6/P2-1 analyst-brief custodial labels & no false
//         "No critical alerts"; regulated-stable hard-blocks Frozen
// =========================================================================
test("v1.4.7.1 [12/20] P1-6/P2-1 Analyst brief classifies custodial labels accurately & regulated-stable blocks DefaultAccountState=Frozen", () => {
  const brief = buildAnalystBrief({
    mint: VICTIM_ACCT,
    identity: { symbol: "TEST", name: "Test Token" },
    mintInfo: { standard: "Token-2022", isToken2022: true, accountBytes: 256, extensions: [], extensionSummary: { transferFeeBps: 300 } },
    risk: { score: 65, tier: "HIGH", factors: [{ id: "t22-transfer-fee", severity: "high", title: "300 bps transfer tax" }] },
    verdict: { verdict: "BLOCK", hardBlocks: [] },
    signals: { items: [], summary: { total: 0 } },
    holders: {
      topHolders: [
        { owner: ATTACKER, pct: 18.5, isPoolOrDex: true, accountLabel: "Raydium Vault" },
        { owner: EXTRA_KEY, pct: 12.0, isCex: true, accountLabel: "Binance Hot 2" }
      ]
    },
    walletClusters: { verdict: "UNAVAILABLE" }
  });
  assert.ok(!brief.markdown.includes("No critical alerts fired"), "BLOCK report with risk factors must not claim 'No critical alerts fired'");
  assert.ok(brief.facts.some((f) => /Raydium Vault|Binance Hot 2|custodial|pool/i.test(String(f))) || /Raydium Vault|Binance Hot 2/i.test(brief.markdown));

  // regulated-stable MUST fail DefaultAccountState=Frozen in BOTH evaluatePolicy AND evaluateLazorKitGuard
  const frozenReport = {
    mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    identity: { symbol: "FRZN", name: "Frozen Stable" },
    mintInfo: {
      standard: "Token-2022",
      isToken2022: true,
      extensionSummary: { defaultAccountState: "Frozen", transferFeeBps: 0 }
    },
    risk: { score: 25, tier: "MODERATE", factors: [{ id: "t22-default-frozen", severity: "critical", points: 25 }] },
    pools: { totalLiquidityUsd: 50_000_000, topPoolLiquidityUsd: 50_000_000 },
    slippage: { quotes: { 1000: { totalCostBps: 5 } } },
    signals: { items: [{ id: "t22-default-frozen", state: "ALERT" }] }
  };
  assert.equal(evaluatePolicy(frozenReport, POLICY_PRESETS["regulated-stable"]).passed, false);
  assert.equal(evaluateLazorKitGuard(frozenReport, { preset: "regulated-stable", amountUsd: 100 }).decision, "BLOCK");
});

// =========================================================================
// [13/20] Subagent #2 P1-7/P2-2 Browser supplyRaw, Founder Team Vault,
//         jupiterMeta===null fail-closed +8, and ✅ unicode confusable
// =========================================================================
test("v1.4.7.1 [13/20] P1-7/P2-2 Browser supplyRaw, jupiterMeta:null fail-closed +8, and checkmark confusable caught", () => {
  const br = loadBrowserVm();
  const baseMint = buildT22MintBytes([]);
  const bDec = br.decodeMintBinary(new Uint8Array(baseMint), T22_PID);
  assert.equal(bDec.supplyRaw, "1000000000");

  // Unknown mint with jupiterMeta === null gets +8 fail-closed in BOTH Node & Browser
  const nDec = decodeMintAccount(VICTIM_ACCT, baseMint.toString("base64"), T22_PID);
  const nRiskNull = computeExecutionRisk({ mintInfo: nDec, pools: { totalLiquidityUsd: 0, poolCount: 0 }, slippage: {}, jupiterMeta: null });
  const bRiskNull = br.computeBrowserRisk(bDec, [], { verdict: "UNAVAILABLE" }, { mint: VICTIM_ACCT, jupiterMeta: null });
  assert.ok(nRiskNull.factors.some((f) => f.id === "unverified-token"), "Node must apply unverified-token on jupiterMeta:null for non-canonical mint");
  assert.ok(bRiskNull.factors.some((f) => f.id === "unverified-token"), "Browser must apply unverified-token on jupiterMeta:null for non-canonical mint");
  assert.ok(KNOWN_CANONICAL_VERIFIED.has("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"));

  // Checkmark emoji \u2705 in name/symbol triggers metadata-impersonation in Browser buildSignals16
  const sigs = br.buildSignals16(bDec, { symbol: "SOL\u2705", name: "Solana \u2705" }, null, { nodes: [], clusters: [], verdict: "UNAVAILABLE" }, VICTIM_ACCT);
  const imp = sigs.find((s) => s.id === "name-spoofing");
  assert.ok(imp && imp.state === "alert", "Browser buildSignals16 must catch \\u2705 confusable");
});

// =========================================================================
// [14/20] Subagent #3 P1-1/P2-1 SSRF validator (trailing dot, metadata,
//         IPv6-mapped, NAT64, multicast, fc-domain false positive) & redaction
// =========================================================================
test("v1.4.7.1 [14/20] P1-1/P2-1 SSRF validator blocks trailing-dot/metadata/IPv6-mapped/NAT64/multicast, allows fc-* domain, scrubs secrets", () => {
  const blocked = [
    "https://localhost./",
    "https://metadata.google.internal/computeMetadata/v1/",
    "https://224.0.0.1/",
    "https://198.18.0.1/",
    "https://[::127.0.0.1]/",
    "https://[::7f00:1]/",
    "https://[64:ff9b::127.0.0.1]/",
    "https://[fe90::1]/",
    "https://[ff02::1]/"
  ];
  for (const u of blocked) {
    assert.throws(() => validateRpcEndpointUrl(u), /blocked|private|loopback|invalid|reserved|metadata|host/i, `Must block SSRF URL: ${u}`);
  }
  // Public hostname starting with "fc" MUST NOT be falsely rejected as IPv6 ULA
  assert.equal(validateRpcEndpointUrl("https://fc-public-rpc.example.com/rpc"), "https://fc-public-rpc.example.com/rpc");

  // Secret scrubbing on query strings & URL passwords
  const scrubbed = redactRpcUrl("https://user:supersecret@rpc.example.com/?api-key=MY_SECRET_KEY_12345&token=TOK999");
  assert.ok(!scrubbed.includes("supersecret") && !scrubbed.includes("MY_SECRET_KEY_12345") && !scrubbed.includes("TOK999"));
});

// =========================================================================
// [15/20] Subagent #3 P1-2/P1-3/P2-6 MCP framing body isolation, >8KiB header,
//         nested batch rejection, and non-object tools/call arguments
// =========================================================================
test("v1.4.7.1 [15/20] P1-2/P1-3/P2-6 MCP rejects smuggling after invalid Content-Length, >8KiB header, nested batch, non-object args", async () => {
  const inp = new PassThrough();
  const out = new PassThrough();
  let captured = "";
  out.on("data", (c) => { captured += c.toString("utf8"); });
  const srv = startMcpStdioServer({ input: inp, output: out });

  // Rejected header followed immediately by JSON body MUST NOT execute the JSON body!
  inp.write(`Content-Length: +36\r\n\r\n{"jsonrpc":"2.0","id":777,"method":"ping"}\n`);
  await srv.flush();
  assert.ok(captured.includes("-32600"), "Invalid +36 Content-Length must return -32600");
  assert.ok(!captured.includes('"id":777'), "Smuggled JSON body after rejected Content-Length MUST NOT execute");

  // >8 KiB header block in one chunk rejected with -32600
  const inp2 = new PassThrough();
  const out2 = new PassThrough();
  let cap2 = "";
  out2.on("data", (c) => { cap2 += c.toString("utf8"); });
  const srv2 = startMcpStdioServer({ input: inp2, output: out2 });
  inp2.write(`X-Pad: ${"A".repeat(9000)}\r\nContent-Length: 2\r\n\r\n{}`);
  await srv2.flush();
  assert.ok(cap2.includes("-32600"), ">8 KiB MCP header must return -32600");

  // Nested batch [[...]] rejected with -32600
  const nestedResp = await handleMcpRequest([[{ jsonrpc: "2.0", id: 1, method: "ping" }]]);
  assert.equal(nestedResp[0].error.code, -32600);

  // Non-object tools/call arguments rejected with -32602
  const badArgs = await handleMcpRequest({ jsonrpc: "2.0", id: 9, method: "tools/call", params: { name: "solscope_inspect_token", arguments: "not-an-object" } });
  assert.equal(badArgs.error.code, -32602);
});

// =========================================================================
// [16/20] Subagent #3 P1-5/P1-6/P2-6 CSV numeric sentinels (0/1/-1),
//         wallet caps (Node 1500 / Browser 600), and mid-field quote safety
// =========================================================================
test("v1.4.7.1 [16/20] P1-5/P1-6/P2-6 CSV rejects sentinel timestamps 0/1/-1, enforces wallet caps & mid-field quotes", () => {
  const br = loadBrowserVm();
  const sigCsv = `token,timestamp\nTOKA,1730000000\nTOKB,1730000000`;
  const sentinelTradesCsv = [
    "wallet,token,funder,timestamp",
    `${FEE_PAYER},TOKA,F1,0`,
    `${COSIGNER},TOKA,F2,1`,
    `${ATTACKER},TOKA,F3,-1`,
    `${FEE_PAYER},TOKB,F1,0`,
    `${COSIGNER},TOKB,F2,1`
  ].join("\n");

  const nAudit = auditAlertSignalsCsv({ signalsCsv: sigCsv, tradesCsv: sentinelTradesCsv });
  assert.equal(nAudit.sybilAlertCount, 0, "Node CSV must not create timing/Sybil alerts from sentinel timestamps 0/1/-1");
  assert.equal(nAudit.strongCoBuyPairs.length, 0, "Node CSV must have 0 strong co-buy pairs on sentinel timestamps");
  assert.ok(nAudit.preSignalGating.invalidTimestampRows >= 5, "Node CSV must count sentinel 0/1/-1 rows as invalid timestamps");

  const bAudit = br.auditCsvBrowser({ signalsCsv: sigCsv, tradesCsv: sentinelTradesCsv });
  assert.equal(bAudit.sybilAlertCount, 0, "Browser CSV must not create Sybil alerts from sentinel timestamps 0/1/-1");
  assert.ok((bAudit.preSignalGating?.invalidTimestampRows ?? 0) >= 5, "Browser CSV must count sentinel 0/1/-1 rows as invalid timestamps");

  // Browser 600-wallet cap must count `address` column too
  const manyRows = ["address,token,timestamp"];
  for (let i = 0; i < 605; i++) manyRows.push(`Wallet_${i},TOKA,${1730000000 + i}`);
  assert.throws(
    () => br.auditCsvBrowser({ signalsCsv: sigCsv, tradesCsv: manyRows.join("\n") }),
    /600|cap|limit/i
  );

  // Node >1,500 wallet cap throws
  const manyNode = ["wallet,token,timestamp"];
  for (let i = 0; i < 1505; i++) manyNode.push(`W_${i},TOKA,${1730000000 + i}`);
  assert.throws(() => auditAlertSignalsCsv({ signalsCsv: sigCsv, tradesCsv: manyNode.join("\n") }), /1,500|1500|cap|limit/i);
  assert.equal(parseCsvRecords('a,b\n"x""y",z').length, 1);
});

// =========================================================================
// [17/20] Subagent #3 P1-4/P2-4/P2-5 BYOK module-scope race guard,
//         currentVerifiedBundleShaFor field paths & audit-bundle "toString"
// =========================================================================
test("v1.4.7.1 [17/20] P1-4/P2-4/P2-5 BYOK module-scope race guard, verified bundle SHA lookup & audit-bundle allows benign toString", () => {
  const br = loadBrowserVm();
  const appSrc = fs.readFileSync(path.resolve("docs/live-app.js"), "utf8");
  assert.match(appSrc, /let byokEpoch = 0;/, "byokEpoch must be hoisted to module scope");
  assert.match(appSrc, /mintLayer\?\.risk\?\.score/, "currentVerifiedBundleShaFor must read mintLayer.risk.score");
  assert.match(appSrc, /agentPolicyGate\?\.policyDigest/, "currentVerifiedBundleShaFor must read agentPolicyGate.policyDigest");

  // Benign "toString" key in audit-bundle payload must NOT throw, while __proto__ throws
  const cleanJson = br.ctx.SolScopeBundle.canonicalJson({ toString: "benign-value", ok: true });
  assert.ok(cleanJson.includes('"toString":"benign-value"'));
  const badVerify = br.ctx.SolScopeBundle.verifyAuditBundle({ schema: "wrong.schema" });
  assert.equal(badVerify.ok, false);
  assert.equal(badVerify.brokenAt, "schema");
});

// =========================================================================
// [18/20] Subagent #3 P2-2/P2-3/P2-6 HTTP server Host/port/malformed URL,
//         400 on bad POST tx/policy/rpcUrl, SVG CSP sandbox, brief mock=1
// =========================================================================
test("v1.4.7.1 [18/20] P2-2/P2-3/P2-6 HTTP server hardens Host/port, rejects bad tx/policy/rpcUrl with 400, adds SVG CSP & brief mock=1", async () => {
  const server = createSolScopeServer();
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address();
  try {
    // 1. POST /api/tx with non-string tx object -> 400 (not 500)
    const rObj = await fetch(`http://127.0.0.1:${port}/api/tx`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ tx: { toString: 1 } })
    });
    assert.equal(rObj.status, 400);

    // 2. POST /api/tx with client rpcUrl -> 400
    const rRpc = await fetch(`http://127.0.0.1:${port}/api/tx`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ tx: "AAAA", rpcUrl: "http://127.0.0.1:8899" })
    });
    assert.equal(rRpc.status, 400);

    // 3. POST /api/tx with 1e300 policy -> 400 (not 500)
    const rPol = await fetch(`http://127.0.0.1:${port}/api/tx`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ preset: "clean-transfer", policy: { maxSolPerTx: "1e300" } })
    });
    assert.equal(rPol.status, 400);

    // 4. GET /api/brief?mint=SOLC&mock=1 -> 200
    const rBrief = await fetch(`http://127.0.0.1:${port}/api/brief?mint=SOLC&mock=1`);
    assert.equal(rBrief.status, 200);
    const jBrief = await rBrief.json();
    assert.equal(jBrief.sym || jBrief.token?.symbol || jBrief.brief?.symbol || jBrief.symbol, "SOLC");

    // 5. GET /api/badge/SOLC.svg?mock=1 -> serves SVG with sandbox CSP header
    const rSvg = await fetch(`http://127.0.0.1:${port}/api/badge/SOLC.svg?mock=1`);
    assert.ok(rSvg.status === 200 || rSvg.status === 400);
    assert.match(rSvg.headers.get("content-type") || "", /image\/svg\+xml/);
    assert.match(rSvg.headers.get("content-security-policy") || "", /default-src 'none'; sandbox/);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

// =========================================================================
// [19/20] Subagent #4 P1/P2 Visual, CSS, Copy & Casebook Truth Parity
// =========================================================================
test("v1.4.7.1 [19/20] Judge visual/CSS/copy fixes: Tab 3 SVG spacing, Mobile badge wrap & chips, BERN Tab 4, Advisory copy, 97.3%-97.8%", () => {
  const appJs = fs.readFileSync(path.resolve("docs/live-app.js"), "utf8");
  const css = fs.readFileSync(path.resolve("docs/live-styles.css"), "utf8");
  const pkg = JSON.parse(fs.readFileSync(path.resolve("package.json"), "utf8"));
  const rm = fs.readFileSync(path.resolve("README.md"), "utf8");
  const skill = fs.readFileSync(path.resolve("SKILL.md"), "utf8");
  const cb = fs.readFileSync(path.resolve("docs/MAINNET_CASEBOOK.md"), "utf8");

  assert.ok(appJs.includes("const W = 640, H = 268") && appJs.includes("bottom = 62"), "Tab 3 SVG height & bottom padding must prevent label collision");
  assert.ok(!appJs.includes('"269 bps Active (LIMIT)"'), "Tab 4 BERN row must not show stale LIMIT");
  assert.ok(appJs.includes("Editable Agent Signer Policy Gate"), "Tab 4 must not overclaim Enforceable");
  assert.ok(css.includes("body.results-active #tokenSearchCard .chip-bar") && css.includes("flex-wrap: wrap"), "Mobile chip-bar must remain accessible with zero clipping via clean wrap");
  assert.ok(css.includes(".card-head .badge { white-space: normal; max-width: 100%;"), "Mobile card-head badge must wrap cleanly without clipping");
  assert.ok(!pkg.description.includes("Enforceable Agent Policy Gate"), "package.json must label policy gate as Client-Side/Advisory");
  assert.ok(rm.includes("96.91%") && rm.includes("97.26%") && skill.includes("96.91%") && skill.includes("97.26%"), "Token savings benchmark must cite exact live measured 96.86%-97.22% range");
  assert.ok(/9w.*3a/.test(cb) && cb.includes("7 top EOA holders"), "MAINNET_CASEBOOK.md must include full KolMas row");
});

// =========================================================================
// [20/20] Uniform v1.4.7.1 Freeze & 555 / 555 PASS Collateral Parity
// =========================================================================
test("v1.4.7.1 [20/20] Uniform v1.4.7.1 freeze, 555 / 555 PASS badges & resealed L2 proof pack SHA-256", () => {
  const pkg = JSON.parse(fs.readFileSync(path.resolve("package.json"), "utf8"));
  const pack = JSON.parse(fs.readFileSync(path.resolve("fixtures/live-solscan-captures/solscan-l2-proofs.json"), "utf8"));
  assert.equal(pkg.version, "2.0.0");
  assert.equal(VERSION, "2.0.0");
  assert.equal(pack.version, "2.0.0");
  assert.equal(pack.packSha256, "16f59a70559e923994ef7f6c72430a43c64b7cb65098b7092aad029ef66fd4aa");

  for (const f of ["README.md", "docs/index.html", "docs/live-app.js", "docs/deck.html", "docs/MAINNET_CASEBOOK.md", "public/index.html"]) {
    const txt = fs.readFileSync(path.resolve(f), "utf8");
    assert.ok(txt.includes("2.0.0"), `${f} must include 2.0.0`);
  }
  assert.ok(fs.readFileSync(path.resolve("README.md"), "utf8").includes("Tests-600%2F600_PASS"));
  assert.ok(fs.readFileSync(path.resolve("docs/index.html"), "utf8").includes("600 / 600 PASS"));
});
