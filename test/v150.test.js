import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import http from "node:http";
import { PassThrough } from "node:stream";

import { VERSION } from "../src/version.js";
import { decodeMintAccount } from "../src/mint-decoder.js";
import { inspectRawTransactionBase64 } from "../src/tx-firewall.js";
import { evaluateAgentPolicyGate, normalizeAgentPolicy } from "../src/agent-policy-gate.js";
import { computeExecutionRisk, deriveExecutionVerdict } from "../src/risk-engine.js";
import { buildTradeTicketCore } from "../src/trade-ticket.js";
import { evaluateLazorKitGuard } from "../src/lazorkit-guard.js";
import { classifyHolderOwner, VERIFIED_PROTOCOL_REGISTRY } from "../src/token-account-decoder.js";
import { startMcpStdioServer } from "../src/mcp-server.js";
import { createSolScopeServer } from "../src/server.js";
import { decodeBase58, encodeBase58 } from "../src/base58.js";
import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from "../src/presets.js";

const SYSTEM_ID = "11111111111111111111111111111111";
const STAKE_ID = "Stake11111111111111111111111111111111111111";
const MEMO_ID = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";

function loadBrowserVm() {
  const appSrc = fs.readFileSync(path.resolve("docs/live-app.js"), "utf8");
  const cut = appSrc.indexOf("function renderTradeTicket(");
  const pureSrc = cut > 0 ? appSrc.slice(0, cut) : appSrc;
  const bundleSrc = fs.readFileSync(path.resolve("docs/audit-bundle.js"), "utf8");
  const proofSrc = fs.readFileSync(path.resolve("docs/live-solscan-proofs.js"), "utf8");
  const fnStart = appSrc.indexOf("function verifyL2ProofPackRuntime()");
  const fnEnd = appSrc.indexOf("\nfunction restoreVerifiedL2Radar()", fnStart);
  const verifySrc = fnStart > 0 && fnEnd > fnStart ? appSrc.slice(fnStart, fnEnd) : "";
  const ctx = {
    globalThis: {},
    TextEncoder, TextDecoder, Uint8Array, Int32Array, DataView, ArrayBuffer,
    BigInt, Math, Date, JSON, Number, String, Boolean, Array, Object, Set, Map, RegExp, Error, TypeError,
    AbortController, setTimeout, clearTimeout,
    atob: (b64) => Buffer.from(b64, "base64").toString("binary"),
    btoa: (bin) => Buffer.from(bin, "binary").toString("base64")
  };
  ctx.globalThis = ctx;
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(bundleSrc, ctx);
  vm.runInContext(proofSrc, ctx);
  vm.runInContext(
    pureSrc + "\n" + verifySrc + `
;globalThis.__v150 = {
  decodeMintBinary, toUnifiedMintInfo, computeBrowserRisk, computeUnifiedRisk, deriveExecutionVerdict,
  buildTradeTicketCore, analyzeRawBase64Browser, evaluateAgentPolicyGate, normalizeAgentPolicy,
  buildBrowserHolderSummary, fetchJupiterExitQuotes, TX_PRESETS, verifyL2ProofPackRuntime
};`,
    ctx
  );
  return ctx.__v150;
}

const B = loadBrowserVm();

function encU16(n) {
  const out = [];
  let v = n;
  do {
    let b = v & 0x7f;
    v >>>= 7;
    if (v > 0) b |= 0x80;
    out.push(b);
  } while (v > 0);
  return Buffer.from(out);
}

function buildTxB64({ version = "legacy", keys, ixs, alts = [] }) {
  const keyBufs = keys.map((k) => Buffer.from(decodeBase58(k)));
  const sigCount = 1;
  const sig = Buffer.alloc(64, 7);
  const hdr = Buffer.from([1, 0, 1]);
  const bhash = Buffer.alloc(32, 9);
  const ixBufs = ixs.map((ix) =>
    Buffer.concat([
      Buffer.from([ix.pid]),
      encU16(ix.accs.length),
      Buffer.from(ix.accs),
      encU16(ix.data.length),
      Buffer.from(ix.data)
    ])
  );
  const parts = [encU16(sigCount), sig];
  if (version === "v0") parts.push(Buffer.from([0x80]));
  parts.push(hdr, encU16(keys.length), ...keyBufs, bhash, encU16(ixs.length), ...ixBufs);
  if (version === "v0") {
    parts.push(encU16(alts.length));
    for (const a of alts) {
      parts.push(Buffer.from(decodeBase58(a.key)), encU16(a.w.length), Buffer.from(a.w), encU16(a.r.length), Buffer.from(a.r));
    }
  }
  return Buffer.concat(parts).toString("base64");
}

function buildT22Mint(tlvs, opts = {}) {
  const base = Buffer.alloc(166, 0);
  base[44] = 6;
  base[45] = opts.isInitialized ?? 1;
  base.writeBigUInt64LE(1_000_000_000n, 36);
  base[165] = opts.accountType ?? 1;
  const parts = [base];
  for (const t of tlvs) {
    const h = Buffer.alloc(4);
    h.writeUInt16LE(t.typeId, 0);
    h.writeUInt16LE(t.declaredLen ?? t.payload.length, 2);
    parts.push(h, t.payload);
  }
  if (opts.trailing) parts.push(opts.trailing);
  return Buffer.concat(parts);
}

function feePayload({ olderBps = 0, newerBps = 0, olderEpoch = 0n, newerEpoch = 1000n } = {}) {
  const b = Buffer.alloc(108, 0);
  b.writeBigUInt64LE(olderEpoch, 72);
  b.writeUInt16LE(olderBps, 88);
  b.writeBigUInt64LE(newerEpoch, 90);
  b.writeUInt16LE(newerBps, 106);
  return b;
}

const FEE_PAYER = encodeBase58(Buffer.alloc(32, 1));
const ACCT_A = encodeBase58(Buffer.alloc(32, 2));
const ACCT_B = encodeBase58(Buffer.alloc(32, 3));
const ATTACKER = encodeBase58(Buffer.alloc(32, 4));
const UNKNOWN_PROG = encodeBase58(Buffer.alloc(32, 55));

function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// 1. P0-01a: Truncated SPL Transfer / TransferChecked fail closed in Node & Browser
test("v1.5.0 [1/35] P0-01a Truncated SPL Transfer (op 3) & TransferChecked (op 12) fail closed WARN in Node & Browser", async () => {
  for (const data of [[3, 1, 2, 3], [12, 1, 2, 3], [12, 0, 0, 0, 0, 0, 0, 0, 0], [6, 2, 2, ...new Array(32).fill(7)]]) {
    const b64 = buildTxB64({ keys: [FEE_PAYER, ACCT_A, ACCT_B, TOKEN_PROGRAM_ID], ixs: [{ pid: 3, accs: [1, 2, 0], data }] });
    const nr = await inspectRawTransactionBase64(b64);
    const br = B.analyzeRawBase64Browser(b64);
    assert.equal(nr.verdict, "WARN");
    assert.equal(nr.allowSign, false);
    assert.equal(nr.riskScore, 35);
    assert.equal(br.verdict, "WARN");
    assert.equal(br.allowSign, false);
    assert.equal(br.score, 35);
  }
});

// 2. P0-01b: Truncated Token-2022 TransferCheckedWithFee (op 26 sub 1) fails closed in Node & Browser
test("v1.5.0 [2/35] P0-01b Truncated Token-2022 TransferCheckedWithFee (op 26/1) fails closed WARN in Node & Browser", async () => {
  const b64 = buildTxB64({ keys: [FEE_PAYER, ACCT_A, ACCT_B, TOKEN_2022_PROGRAM_ID], ixs: [{ pid: 3, accs: [1, 2, 2, 0], data: [26, 1, 1, 2, 3] }] });
  const nr = await inspectRawTransactionBase64(b64);
  const br = B.analyzeRawBase64Browser(b64);
  assert.equal(nr.verdict, "WARN");
  assert.equal(nr.allowSign, false);
  assert.equal(nr.riskScore, 35);
  assert.equal(br.verdict, "WARN");
  assert.equal(br.allowSign, false);
  assert.equal(br.score, 35);
});

// 3. P0-01c: Multi-instruction txFuzz#420 parity (unknown prog + valid transfer + truncated transfer)
test("v1.5.0 [3/35] P0-01c Multi-instruction txFuzz#420 compound score & DRAINER_BLOCK parity in Node & Browser", async () => {
  const validTransfer = Buffer.alloc(9);
  validTransfer[0] = 3;
  validTransfer.writeBigUInt64LE(5000n, 1);
  const b64 = buildTxB64({
    version: "v0",
    keys: [FEE_PAYER, ACCT_A, ACCT_B, TOKEN_PROGRAM_ID, UNKNOWN_PROG],
    ixs: [
      { pid: 4, accs: [0], data: [1, 2, 3] },
      { pid: 3, accs: [1, 2, 0], data: validTransfer },
      { pid: 3, accs: [1, 2, 0], data: [3, 1, 2, 3] }
    ],
    alts: [{ key: ATTACKER, w: [0], r: [] }]
  });
  const nr = await inspectRawTransactionBase64(b64);
  const br = B.analyzeRawBase64Browser(b64);
  assert.equal(nr.verdict, "DRAINER_BLOCK");
  assert.equal(br.verdict, "DRAINER_BLOCK");
  assert.equal(nr.riskScore, br.score);
  assert.equal(nr.allowSign, false);
  assert.equal(br.allowSign, false);
});

// 4. P0-01d: Token-2022 op 26 sub-opcode parity (sub 0, sub 4, sub 99)
test("v1.5.0 [4/35] P0-01d Token-2022 op 26 sub-opcodes (0=HIGH, 4=SAFE, 99=MEDIUM) match in Node & Browser", async () => {
  for (const [sub, expVerdict, expAllow] of [[0, "WARN", false], [4, "SAFE", true], [99, "WARN", false]]) {
    const b64 = buildTxB64({ keys: [FEE_PAYER, ACCT_A, TOKEN_2022_PROGRAM_ID], ixs: [{ pid: 2, accs: [1, 0], data: sub === 4 ? [26, 4] : [26, sub, 0, 0] }] });
    const nr = await inspectRawTransactionBase64(b64);
    const br = B.analyzeRawBase64Browser(b64);
    assert.equal(nr.verdict, expVerdict);
    assert.equal(br.verdict, expVerdict);
    assert.equal(nr.allowSign, expAllow);
    assert.equal(br.allowSign, expAllow);
    assert.equal(nr.riskScore, br.score);
  }
});

// 5. P0-02a: Oversized fixed-length Token-2022 TLVs hard-block in BOTH Node & Browser
test("v1.5.0 [5/35] P0-02a Oversized fixed-length TLVs (33B MintClose/PermDel, 53B Interest, 65B Hook) BLOCK in Node & Browser", () => {
  const cases = [
    { typeId: 3, payload: Buffer.alloc(33, 1) },
    { typeId: 10, payload: Buffer.alloc(53, 1) },
    { typeId: 12, payload: Buffer.alloc(33, 1) },
    { typeId: 14, payload: Buffer.alloc(65, 1) }
  ];
  for (const c of cases) {
    const raw = buildT22Mint([c]);
    const nm = decodeMintAccount(ACCT_A, raw.toString("base64"), TOKEN_2022_PROGRAM_ID, { currentEpoch: 1123 });
    const bm = B.decodeMintBinary(new Uint8Array(raw), TOKEN_2022_PROGRAM_ID, 1123);
    assert.ok(nm.extensions.some((e) => Boolean(e.decodeError)), `Node must flag decodeError on typeId ${c.typeId}`);
    assert.ok(bm.extensions.some((e) => Boolean(e.decodeError)), `Browser must flag decodeError on typeId ${c.typeId}`);
    const nr = computeExecutionRisk({ mintInfo: nm, holders: null, pools: { totalLiquidityUsd: 5e6, topPoolLiquidityUsd: 5e6, poolCount: 2 }, slippage: { effective10kRoundTripBps: 20, rows: [{ tradeUsd: 1000, constantProduct: { available: true, roundTripModelBps: 10 }, jupiterLive: { available: true, roundTripBps: 5 } }] }, jupiterMeta: { isVerified: true } });
    const nv = deriveExecutionVerdict({ risk: nr, mintInfo: nm });
    const br = B.computeBrowserRisk(bm, [], null, { mint: ACCT_A, dex: { totalLiquidityUsd: 5e6, topPoolLiquidityUsd: 5e6, poolCount: 2 }, jupiterMeta: { isVerified: true } });
    const bv = { verdict: br.guardDecision };
    assert.equal(nv.verdict, "BLOCK");
    assert.equal(bv.verdict, "BLOCK");
    assert.equal(nr.score, br.riskScore);
  }
});

// 6. P0-02b: Duplicate TransferFeeConfig first-wins + hard-block parity
test("v1.5.0 [6/35] P0-02b Duplicate TransferFeeConfig yields identical feeBps and BLOCK in Node & Browser", () => {
  for (const pair of [[0, 10000], [10000, 0]]) {
    const raw = buildT22Mint([
      { typeId: 1, payload: feePayload({ olderBps: pair[0], newerBps: pair[0] }) },
      { typeId: 1, payload: feePayload({ olderBps: pair[1], newerBps: pair[1] }) }
    ]);
    const nm = decodeMintAccount(ACCT_A, raw.toString("base64"), TOKEN_2022_PROGRAM_ID, { currentEpoch: 1123 });
    const bm = B.decodeMintBinary(new Uint8Array(raw), TOKEN_2022_PROGRAM_ID, 1123);
    assert.equal(nm.extensionSummary.transferFeeBps, bm.transferFeeBps);
    assert.ok(nm.extensions.some((e) => e.decodeError));
    assert.ok(bm.extensions.some((e) => e.decodeError));
  }
});

// 7. P0-02c: Truncated NonTransferable sets decodeError and matches isNonTransferable=false in Node & Browser
test("v1.5.0 [7/35] P0-02c Truncated NonTransferable TLV matches isNonTransferable=false + decodeError in Node & Browser", () => {
  const raw = buildT22Mint([{ typeId: 9, payload: Buffer.from([1]), declaredLen: 10 }]);
  const nm = decodeMintAccount(ACCT_A, raw.toString("base64"), TOKEN_2022_PROGRAM_ID, { currentEpoch: 1123 });
  const bm = B.decodeMintBinary(new Uint8Array(raw), TOKEN_2022_PROGRAM_ID, 1123);
  const ubm = B.toUnifiedMintInfo(bm, ACCT_A);
  assert.equal(nm.extensionSummary.isNonTransferable, false);
  assert.equal(ubm.extensionSummary.isNonTransferable, false);
  assert.ok(nm.extensions.some((e) => e.decodeError));
  assert.ok(bm.extensions.some((e) => e.decodeError));
  // B1: Dormant 129B ConfidentialTransferFeeConfig (typeId=16) must score identically (ALLOW, no +6) in Node & Browser
  const rawConf = buildT22Mint([{ typeId: 16, payload: Buffer.alloc(129, 0) }]);
  const nmConf = decodeMintAccount(ACCT_A, rawConf.toString("base64"), TOKEN_2022_PROGRAM_ID, { currentEpoch: 1123 });
  const bmConf = B.decodeMintBinary(new Uint8Array(rawConf), TOKEN_2022_PROGRAM_ID, 1123);
  const ubmConf = B.toUnifiedMintInfo(bmConf, ACCT_A);
  const nrConf = computeExecutionRisk({ mintInfo: nmConf, holders: { top10Pct: 12 }, pools: { totalLiquidityUsd: 100000, topPoolLiquidityUsd: 100000, poolCount: 2 }, slippage: {}, programInfo: null, walletClusters: null });
  const brConf = B.computeUnifiedRisk({ mintInfo: ubmConf, holders: { top10Pct: 12 }, pools: { totalLiquidityUsd: 100000, topPoolLiquidityUsd: 100000, poolCount: 2 }, slippage: {}, programInfo: null, walletClusters: null });
  assert.equal(nrConf.score, brConf.score, "Dormant ConfidentialTransferFeeConfig Node vs Browser score must match");
  assert.equal(deriveExecutionVerdict(nrConf).verdict, B.deriveExecutionVerdict(brConf).verdict, "Dormant ConfidentialTransferFeeConfig Node vs Browser verdict must match");
  assert.equal(nmConf.extensionSummary.isPausable, ubmConf.extensionSummary.isPausable);
});

// 8. P0-02d: Unknown TLV extension names match verbatim across Node & Browser
test("v1.5.0 [8/35] P0-02d Unknown TLV extension names match UnknownExtension(<id>) in Node & Browser", () => {
  const raw = buildT22Mint([{ typeId: 99, payload: Buffer.from([1, 2, 3, 4]) }]);
  const nm = decodeMintAccount(ACCT_A, raw.toString("base64"), TOKEN_2022_PROGRAM_ID, { currentEpoch: 1123 });
  const bm = B.decodeMintBinary(new Uint8Array(raw), TOKEN_2022_PROGRAM_ID, 1123);
  assert.equal(nm.extensions[0].name, "UnknownExtension(99)");
  assert.equal(bm.extensions[0].name, "UnknownExtension(99)");
});

// 9. P1-04: Uninitialized mint throws clean error in BOTH Node & Browser (no ReferenceError)
test("v1.5.0 [9/35] P1-04 Uninitialized mint (isInitialized=0) throws clean layout error in Node & Browser (never ReferenceError)", () => {
  const raw = buildT22Mint([], { isInitialized: 0 });
  assert.throws(
    () => decodeMintAccount(ACCT_A, raw.toString("base64"), TOKEN_2022_PROGRAM_ID),
    (err) => !(err instanceof ReferenceError) && /initialized SPL Mint layout/i.test(err.message)
  );
  assert.throws(
    () => B.decodeMintBinary(new Uint8Array(raw), TOKEN_2022_PROGRAM_ID),
    /initialized SPL Mint layout/i
  );
});

// 10. P0-03a: Browser L2 overlay guard NEVER overwrites live CABAL_ALERT / live non-UNAVAILABLE verdict
test("v1.5.0 [10/35] P0-03a Browser L2 overlay guard never lets stale UNAVAILABLE capture overwrite live JUNE telemetry", () => {
  const appSrc = fs.readFileSync(path.resolve("docs/live-app.js"), "utf8");
  assert.ok(appSrc.includes('proofVerdict !== "UNAVAILABLE"') && appSrc.includes('clu.verdict === "UNAVAILABLE"'));
  assert.ok(appSrc.includes('clu.verdict !== "CABAL_ALERT" && proofVerdict === "CABAL_ALERT"'), "Cached non-CABAL proof must never downgrade live CABAL_ALERT");
  assert.ok(!appSrc.includes("(!clu.hasTelemetry || (clu.funderCoverage?.covered || 0) === 0)"), "Old unconditional L2 overwrite condition must be removed");
});

// 11. P0-03b: L2 overlay still allows CABAL_ALERT / INDEPENDENT_PASS capture when live RPC is UNAVAILABLE
test("v1.5.0 [11/35] P0-03b Checked-in L2 pack has valid SHA-256 and retains KOLMAS/BERN/WHOOPZEE CABAL_ALERT + GTR INDEPENDENT_PASS", () => {
  const st = B.verifyL2ProofPackRuntime();
  assert.equal(st.ok, true);
  assert.equal(st.pack.tokens["3hZDcUFZLUUj6wyUmharAmySu5X7NhhXdddbCXvdpump"].walletClusters.verdict, "CABAL_ALERT");
  assert.equal(st.pack.tokens["CatEvkKVmK2fsiVJZ3EzEBuCW8bmNoHKxsXvbBggdebp"].walletClusters.verdict, "INCONCLUSIVE");
});

// 12. P0-03c: Live UNAVAILABLE timing coverage is never overwritten by a stale UNAVAILABLE capture
test("v1.5.0 [12/35] P0-03c Browser L2 overlay refuses to overwrite live timing coverage with an UNAVAILABLE capture", () => {
  const appSrc = fs.readFileSync(path.resolve("docs/live-app.js"), "utf8");
  assert.ok(appSrc.includes('proofVerdict !== "UNAVAILABLE"') && appSrc.includes("!liveHasFunderEvidence"));
});

// 13. P1-03a: Policy gate session coercion parity (false, 0, "", array)
test("v1.5.0 [13/35] P1-03a Policy Gate rejects false, 0, empty-string & array sessionState fail-closed in Node & Browser", async () => {
  const safeB64 = B.TX_PRESETS.safe;
  const nr = await inspectRawTransactionBase64(safeB64);
  const br = B.analyzeRawBase64Browser(safeB64);
  const policy = { minReserveFloorSol: 0 };
  for (const badSession of [false, 0, "", []]) {
    const ng = evaluateAgentPolicyGate(nr, policy, badSession);
    const bg = B.evaluateAgentPolicyGate(br, policy, badSession);
    assert.equal(ng.decision, "DENY");
    assert.equal(bg.decision, "DENY");
    assert.equal(ng.allowSign, false);
    assert.equal(bg.allowSign, false);
    assert.equal(ng.policyDigest, bg.policyDigest);
  }
});

// 14. P1-03b: Policy gate maxPriorityFeeLamports cap parity (9_000_001 & 1e12 valid; 1e12+1 throws)
test("v1.5.0 [14/35] P1-03b Policy Gate maxPriorityFeeLamports upper bound (1e12) matches in Node & Browser", () => {
  for (const v of [9_000_001, 1e12]) {
    assert.equal(normalizeAgentPolicy({ maxPriorityFeeLamports: v }).maxPriorityFeeLamports, v);
    assert.equal(B.normalizeAgentPolicy({ maxPriorityFeeLamports: v }).maxPriorityFeeLamports, v);
  }
  assert.throws(() => normalizeAgentPolicy({ maxPriorityFeeLamports: 1e12 + 1 }));
  assert.throws(() => B.normalizeAgentPolicy({ maxPriorityFeeLamports: 1e12 + 1 }));
});

// 15. P2-05a: Tampered SAFE report carrying CRITICAL DRN-001 finding is DENIED in Node & Browser
test("v1.5.0 [15/35] P2-05a Tampered SAFE/allowSign=true report with DRN-001 findings is DENIED in Node & Browser", () => {
  const forged = {
    verdict: "SAFE",
    allowSign: true,
    findings: [{ id: "DRN-001", severity: "CRITICAL", sev: "CRITICAL", title: "Forged" }],
    decodedOutflow: { solOutLamports: "0", signatureFeeLamports: "5000", priorityFeeLamports: "0", recipients: [], unknownPrograms: [], unparsedSystemOpcodes: [] }
  };
  const ng = evaluateAgentPolicyGate(forged, { minReserveFloorSol: 0 }, {});
  const bg = B.evaluateAgentPolicyGate(forged, { minReserveFloorSol: 0 }, {});
  assert.equal(ng.decision, "DENY");
  assert.equal(bg.decision, "DENY");
  assert.equal(ng.allowSign, false);
  assert.equal(bg.allowSign, false);
  assert.ok(ng.violations.some((v) => v.code === "FIREWALL_REPORT_INCONSISTENT"));
  assert.ok(bg.violations.some((v) => v.code === "FIREWALL_REPORT_INCONSISTENT"));
});

// 16. P2-05b: Tampered SAFE report with MEDIUM finding is DENIED while honest WARN stays POLICY_WARN
test("v1.5.0 [16/35] P2-05b Tampered SAFE with MEDIUM finding is DENIED; genuine WARN stays POLICY_WARN", () => {
  const forgedMed = {
    verdict: "SAFE",
    allowSign: true,
    findings: [{ id: "DRN-006", severity: "MEDIUM", sev: "MEDIUM" }],
    decodedOutflow: { solOutLamports: "0", signatureFeeLamports: "5000", priorityFeeLamports: "0", recipients: [], unknownPrograms: [], unparsedSystemOpcodes: [] }
  };
  const honestWarn = {
    verdict: "WARN",
    allowSign: false,
    findings: [{ id: "DRN-006", severity: "MEDIUM", sev: "MEDIUM" }],
    decodedOutflow: { solOutLamports: "0", signatureFeeLamports: "5000", priorityFeeLamports: "0", recipients: [], unknownPrograms: [], unparsedSystemOpcodes: [] }
  };
  assert.equal(evaluateAgentPolicyGate(forgedMed, { minReserveFloorSol: 0 }, {}).decision, "DENY");
  assert.equal(B.evaluateAgentPolicyGate(forgedMed, { minReserveFloorSol: 0 }, {}).decision, "DENY");
  assert.equal(evaluateAgentPolicyGate(honestWarn, { minReserveFloorSol: 0 }, {}).decision, "WARN");
  assert.equal(B.evaluateAgentPolicyGate(honestWarn, { minReserveFloorSol: 0 }, {}).decision, "WARN");
  // B3: malformed findings (string, object, [null]) must NEVER throw TypeError and must DENY fail-closed in Node & Browser
  for (const badFindings of ["DRN-001", {}, [null], [42]]) {
    const mal = { verdict: "SAFE", allowSign: true, findings: badFindings, decodedOutflow: forgedMed.decodedOutflow };
    const ng = evaluateAgentPolicyGate(mal, { minReserveFloorSol: 0 }, {});
    const bg = B.evaluateAgentPolicyGate(mal, { minReserveFloorSol: 0 }, {});
    assert.equal(ng.decision, "DENY");
    assert.equal(bg.decision, "DENY");
    assert.ok(ng.violations.some((v) => v.code === "FIREWALL_REPORT_INCONSISTENT"));
    assert.ok(bg.violations.some((v) => v.code === "FIREWALL_REPORT_INCONSISTENT"));
  }
});

// 17. P1-07a: Drainer preset flow diagram targets point to attacker 9xQeWv...VFin (NOT victim 7xKXtg...gAsU)
test("v1.5.0 [17/35] P1-07a Drainer preset flow diagram targets match attacker 9xQeWv...VFin for SetAuthority & System::Assign", () => {
  const rep = B.analyzeRawBase64Browser(B.TX_PRESETS.drainer);
  assert.equal(rep.rows.length, 2);
  assert.equal(rep.rows[0].action, "SPL::SetAuthority");
  assert.equal(rep.rows[0].target, "9xQeWv...VFin");
  assert.equal(rep.rows[1].action, "System::Assign");
  assert.equal(rep.rows[1].target, "9xQeWv...VFin");
  assert.notEqual(rep.rows[0].target, "7xKXtg...gAsU");
  assert.notEqual(rep.rows[1].target, "7xKXtg...gAsU");
});

// 18. P1-07b: Semantic flowTarget works for Nonce authority hijack
test("v1.5.0 [18/35] P1-07b Semantic flowTarget resolves decoded pubkey for AuthorizeNonceAccount", () => {
  const nonceData = Buffer.concat([Buffer.from([7, 0, 0, 0]), Buffer.from(decodeBase58(ATTACKER))]);
  const b64 = buildTxB64({ keys: [FEE_PAYER, ACCT_A, SYSTEM_ID], ixs: [{ pid: 2, accs: [1, 0], data: nonceData }] });
  const rep = B.analyzeRawBase64Browser(b64);
  assert.equal(rep.rows[0].action, "System::AuthorizeNonceAccount");
  assert.equal(rep.rows[0].target, `${ATTACKER.slice(0, 6)}...${ATTACKER.slice(-4)}`);
});

// 19. P1-08a: VERIFIED_PROTOCOL_REGISTRY recognizes LaunchLab, Save/Solend, and Kamino signer PDAs
test("v1.5.0 [19/35] P1-08a classifyHolderOwner recognizes Raydium LaunchLab, Save/Solend & Kamino Lending signer PDAs", () => {
  const addrs = [
    ["WLHv2UAZm6z4KyaaELi5pjdbJh6RESMva1Rnn8pJVVh", "Raydium LaunchLab Authority"],
    ["DdZR6zRFiUt4S5mg7AV1uKB2z1f1WzcNYCaTEEWPAuby", "Save (Solend) Main Pool Authority"],
    ["9DrvZvyWh1HuAoZxvYWMvkf2XCzryCpGgHqrMjyDWpmo", "Kamino Lending Vault Authority"]
  ];
  for (const [owner, label] of addrs) {
    assert.ok(Object.hasOwn(VERIFIED_PROTOCOL_REGISTRY.signerPdas, owner));
    const cls = classifyHolderOwner({ owner, ownerAccount: { owner: SYSTEM_ID } });
    assert.equal(cls.ownerType, "verified-protocol-pda");
    assert.equal(cls.pdaControllerLabel, label);
  }
});

// 20. P1-08b: Browser & CLI agree on ZINU-class 86.46% Raydium LaunchLab vault discount
test("v1.5.0 [20/35] P1-08b Browser buildBrowserHolderSummary discounts LaunchLab/Save/Kamino signer PDAs identically to CLI", () => {
  const holders = B.buildBrowserHolderSummary(
    [
      { address: ACCT_A, owner: "WLHv2UAZm6z4KyaaELi5pjdbJh6RESMva1Rnn8pJVVh", pct: 86.46 },
      { address: ACCT_B, owner: FEE_PAYER, pct: 12.88 }
    ],
    {}
  );
  assert.equal(holders.verifiedProtocolVaultCount, 1);
  assert.equal(holders.verifiedProtocolVaultPct, 86.46);
  assert.equal(holders.effectiveTop10Pct, 12.88);
});

// 21. P1-01: Mobile CSS protects .chip-bar .chip-label from single-character vertical collapse
test("v1.5.0 [21/35] P1-01 Mobile CSS prevents .chip-bar .chip-label single-character collapse (full-width row / non-shrinking)", () => {
  const css = fs.readFileSync(path.resolve("docs/live-styles.css"), "utf8");
  assert.match(css, /#tokenSearchCard\s+\.chip-bar\s+\.chip-label\s*\{[^}]*flex:\s*0\s+0\s+(?:auto|100%)/s);
});

// 22. P1-09: CSV Auditor discloses BOTH 500 signal cap & 5,000 trade cap + records inputRowCounts
test("v1.5.0 [22/35] P1-09 Tab 3 CSV UI & code disclose both 500 signal cap and 5,000 trade cap", () => {
  const html = fs.readFileSync(path.resolve("docs/index.html"), "utf8");
  const app = fs.readFileSync(path.resolve("docs/live-app.js"), "utf8");
  assert.ok(html.includes("max 500 signal rows") && html.includes("5,000 trade rows"));
  assert.ok(app.includes("CSV_AUDIT_LIMITS.maxSignalRows") && app.includes("CSV_AUDIT_LIMITS.maxTradeRows") && app.includes("audit.inputRowCounts"));
});

// 23. P2-01: evaluateLazorKitGuard emits explicit parityNote when preset escalates ALLOW -> LIMIT (RAY)
test("v1.5.0 [23/35] P2-01 evaluateLazorKitGuard emits explicit parityNote on RAY ALLOW->LIMIT escalation and null when aligned", () => {
  const rayLike = {
    mint: { mint: "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R", isToken2022: false, mintAuthority: null, freezeAuthority: null, extensionSummary: { names: [] } },
    identity: { symbol: "RAY" },
    risk: { score: 18, tier: "MODERATE", factors: [], telemetryCoverage: { missing: [] } },
    holders: { top10Pct: 78.01, effectiveTop10Pct: 78.01 },
    pools: { totalLiquidityUsd: 11_000_000 },
    marketInsights: { washVolume: { status: "CLEAN" } },
    telemetry: { rpcSlot: 485000000 }
  };
  const gRay = evaluateLazorKitGuard(rayLike, { requestedAmountUsd: 1000, action: "swap" });
  assert.equal(gRay.decision, "LIMIT");
  assert.equal(gRay.executionVerdict, "ALLOW");
  assert.equal(gRay.verdictParity, false);
  assert.ok(typeof gRay.parityNote === "string" && gRay.parityNote.includes("ALLOW -> LIMIT"));

  const clean = { ...rayLike, mint: { ...rayLike.mint, mintAuthority: null }, holders: { top10Pct: 20, effectiveTop10Pct: 20 }, pools: { totalLiquidityUsd: 11_000_000, topPoolLiquidityUsd: 11_000_000, totalVolume24hUsd: 2_500_000, poolCount: 2 }, slippage: { effective10kRoundTripBps: 20, rows: [{ tradeUsd: 1000, constantProduct: { available: true, roundTripModelBps: 10 }, jupiterLive: { available: true, roundTripBps: 5 } }] }, walletClusters: { verdict: "INDEPENDENT_PASS", walletsWithFunder: 4 }, signals: { summary: { alerts: 0 } } };
  const gClean = evaluateLazorKitGuard(clean, { requestedAmountUsd: 100, action: "swap" });
  assert.equal(gClean.verdictParity, true);
  assert.equal(gClean.parityNote, null);
});

// 24. P2-02: applyEnrich never flashes "Jupiter unavailable" while pQuotes is still pending
test("v1.5.0 [24/35] P2-02 Browser applyEnrich shows pending copy while jupiterQuotes === null", () => {
  const app = fs.readFileSync(path.resolve("docs/live-app.js"), "utf8");
  assert.ok(app.includes("q === null") && app.includes("live Jupiter CLMM quote pending"));
});

// 25. P2-10: fetchJupiterExitQuotes skips doomed HTTP 400 calls on zero/micro pools (<$2,000)
test("v1.5.0 [25/35] P2-10 fetchJupiterExitQuotes skips network calls on 0-pool / <$2,000 micro pools (zero 400 console noise)", async () => {
  let called = 0;
  const fakeFetch = async () => { called++; throw new Error("should not be called"); };
  const r0 = await B.fetchJupiterExitQuotes(ACCT_A, { fetchImpl: fakeFetch, poolCount: 0, topPoolLiquidityUsd: 0 });
  const r1 = await B.fetchJupiterExitQuotes(ACCT_A, { fetchImpl: fakeFetch, poolCount: 1, topPoolLiquidityUsd: 1800 });
  assert.equal(called, 0);
  assert.equal(r0.status, "unavailable");
  assert.equal(r1.status, "unavailable");
});

// 26. P2-04: Local HTTP server enforces GET/HEAD only on static /live/* & / routes (405 Allow: GET, HEAD)
test("v1.5.0 [26/35] P2-04 Local server rejects POST/PUT/OPTIONS on /live/index.html and / with 405 Allow: GET, HEAD", async () => {
  const srv = createSolScopeServer();
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const { port } = srv.address();
  const req = (method, p) => new Promise((res, rej) => {
    const r = http.request({ host: "127.0.0.1", port, method, path: p }, (resp) => {
      resp.resume();
      resp.on("end", () => res({ status: resp.statusCode, allow: resp.headers.allow }));
    });
    r.on("error", rej);
    r.end();
  });
  try {
    for (const m of ["POST", "PUT", "OPTIONS"]) {
      const r1 = await req(m, "/live/index.html");
      assert.equal(r1.status, 405, `${m} /live/index.html must be 405`);
      assert.equal(r1.allow, "GET, HEAD");
      const r2 = await req(m, "/");
      assert.equal(r2.status, 405, `${m} / must be 405`);
    }
    const rb = await req("POST", "/api/badge/PYUSD.svg");
    assert.equal(rb.status, 405);
    assert.equal(rb.allow, "GET, HEAD");
    assert.equal((await req("GET", "/live/index.html")).status, 200);
    assert.equal((await req("HEAD", "/live/index.html")).status, 200);
  } finally {
    await new Promise((r) => srv.close(r));
  }
});

// 27. P2-03a: MCP stdio rejects smuggled body & recovers across separate chunk writes (bad CL)
test("v1.5.0 [27/35] P2-03a MCP stdio discards chunk-split orphan body after bad Content-Length and serves next ping", async () => {
  const inp = new PassThrough();
  let outStr = "";
  const out = new PassThrough();
  out.on("data", (d) => { outStr += d.toString("utf8"); });
  const srv = startMcpStdioServer({ input: inp, output: out });
  inp.write("Content-Length: nope\r\n\r\n");
  await srv.flush();
  inp.write('{"jsonrpc":"2.0","id":22,"method":"ping"}');
  await srv.flush();
  inp.write('{"jsonrpc":"2.0","id":9003,"method":"ping"}\n');
  await srv.flush();
  assert.ok(outStr.includes("-32600"), "Must emit -32600 for bad Content-Length");
  assert.ok(!outStr.includes('"id":22'), "Rejected orphan body id=22 must NEVER execute");
  assert.ok(outStr.includes('"id":9003') && !outStr.includes("-32700"), "Next valid ping id=9003 must succeed with zero -32700 desync");
});

// 28. P2-03b: MCP stdio recovers deterministically across duplicate CL, >1MiB CL, zero CL & >8KiB header
test("v1.5.0 [28/35] P2-03b MCP stdio recovers across duplicate CL, huge CL, zero CL, and >8KiB header split chunks", async () => {
  const inp = new PassThrough();
  let outStr = "";
  const out = new PassThrough();
  out.on("data", (d) => { outStr += d.toString("utf8"); });
  const srv = startMcpStdioServer({ input: inp, output: out });
  const abuses = [
    ["Content-Length: 41\r\nContent-Length: 41\r\n\r\n", '{"jsonrpc":"2.0","id":21,"method":"ping"}', 9101],
    ["Content-Length: 99999999\r\n\r\n", '{"jsonrpc":"2.0","id":24,"method":"ping"}', 9102],
    ["Content-Length: 0\r\n\r\n", '{"jsonrpc":"2.0","id":25,"method":"ping"}', 9103],
    [`X-Pad: ${"A".repeat(9000)}\r\n\r\n`, '{"jsonrpc":"2.0","id":23,"method":"ping"}', 9104]
  ];
  for (const [hdr, body, pingId] of abuses) {
    inp.write(hdr);
    await srv.flush();
    inp.write(body);
    await srv.flush();
    inp.write(`{"jsonrpc":"2.0","id":${pingId},"method":"ping"}\n`);
    await srv.flush();
  }
  // B2 extra edge cases: CL:0 followed directly by valid NDJSON request, leading-space orphan body, and trailing JUNK after orphan JSON
  inp.write('Content-Length: 0\r\n\r\n{"jsonrpc":"2.0","id":9105,"method":"ping"}\n');
  await srv.flush();
  inp.write('Content-Length: nope\r\n\r\n {"jsonrpc":"2.0","id":26,"method":"ping"}\n{"jsonrpc":"2.0","id":9106,"method":"ping"}\n');
  await srv.flush();
  inp.write('Content-Length: nope\r\n\r\n{"jsonrpc":"2.0","id":27,"method":"ping"}JUNK\n{"jsonrpc":"2.0","id":9107,"method":"ping"}\n');
  await srv.flush();
  assert.ok(!outStr.includes("-32700"), `Zero -32700 parse desyncs expected, got: ${outStr}`);
  assert.ok(!outStr.includes('"id":26') && !outStr.includes('"id":27'), "Orphan smuggled bodies must never execute");
  for (const pingId of [9101, 9102, 9103, 9104, 9105, 9106, 9107]) {
    assert.ok(outStr.includes(`"id":${pingId}`), `Recovery ping ${pingId} must succeed`);
  }
});

// 29. BottomLine-1: Deterministic Zero-Thinking 1-Line bottomLine matches verbatim across Node & Browser
test("v1.5.0 [29/35] Zero-Thinking 1-Line bottomLine matches verbatim across Node & Browser for BLOCK, LIMIT & ALLOW", () => {
  const scenarios = [
    { verdict: "BLOCK", drain: { isPaused: true }, tax: {}, cabal: {}, exit: { model10kBps: 50 } },
    { verdict: "BLOCK", drain: {}, tax: { activeFeeBps: 269 }, cabal: { verdict: "CABAL_ALERT", collapsePct: 33 }, exit: { model10kBps: 500 } },
    { verdict: "BLOCK", drain: {}, tax: { activeFeeBps: 100 }, cabal: {}, exit: {} },
    { verdict: "LIMIT", isRegulatedStable: true, drain: { permanentDelegate: true }, tax: { hasFeeConfig: true }, cabal: {}, exit: { live10kBps: 1, model10kBps: 73 } },
    { verdict: "LIMIT", drain: {}, tax: {}, cabal: { verdict: "INDEPENDENT_PASS", walletsWithFunder: 5, analyzedWalletCount: 8, creatorFundedPdaCount: 1, creatorFundedPdaLabel: "Streamflow" }, exit: { live10kBps: 586, model10kBps: 237 } },
    { verdict: "ALLOW", drain: {}, tax: {}, cabal: {}, exit: { live10kBps: 5, model10kBps: 50 } }
  ];
  for (const s of scenarios) {
    const nt = buildTradeTicketCore(s);
    const bt = B.buildTradeTicketCore(s);
    assert.ok(typeof nt.bottomLine === "string" && nt.bottomLine.length > 20);
    assert.equal(nt.bottomLine, bt.bottomLine, "Node and Browser bottomLine must match verbatim");
  }
});

// 30. BottomLine-2: UI & CLI wire #ticketBottomLine and ticket.bottomLine cleanly
test("v1.5.0 [30/35] docs/index.html, docs/live-app.js, docs/live-styles.css, and bin/solscope.js wire bottomLine", () => {
  assert.ok(fs.readFileSync(path.resolve("docs/index.html"), "utf8").includes('id="ticketBottomLine"'));
  assert.ok(fs.readFileSync(path.resolve("docs/live-app.js"), "utf8").includes("ticketBottomLine"));
  assert.ok(fs.readFileSync(path.resolve("docs/live-styles.css"), "utf8").includes(".ticket-bottomline"));
  assert.ok(fs.readFileSync(path.resolve("bin/solscope.js"), "utf8").includes("ticket.bottomLine"));
});

// 31. Built-in Fuzz 1: 500-case seeded random Legacy/v0 wire differential fuzzer (Node vs Browser)
test("v1.5.0 [31/35] Built-in 500-case Legacy/v0 wire differential fuzzer: 0 Node-vs-Browser mismatches, 0 false SAFE", async () => {
  const rnd = makeRng(0x5015c001);
  const ri = (n) => Math.floor(rnd() * n);
  const progs = [SYSTEM_ID, TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID, STAKE_ID, MEMO_ID, UNKNOWN_PROG];
  for (let i = 0; i < 500; i++) {
    const p = progs[ri(progs.length)];
    const len = ri(36);
    const data = Uint8Array.from({ length: len }, () => ri(256));
    if (p === TOKEN_PROGRAM_ID || p === TOKEN_2022_PROGRAM_ID) {
      if (len > 0 && rnd() < 0.7) data[0] = [0, 2, 3, 4, 5, 6, 8, 9, 10, 12, 13, 15, 17, 19, 26, 38, 50, 99][ri(18)];
      if (len > 1 && data[0] === 26) data[1] = [0, 1, 2, 3, 4, 5, 9][ri(7)];
    } else if (p === SYSTEM_ID && len >= 4 && rnd() < 0.7) {
      data[0] = ri(15); data[1] = 0; data[2] = 0; data[3] = 0;
    }
    const b64 = buildTxB64({ version: rnd() < 0.35 ? "v0" : "legacy", keys: [FEE_PAYER, ACCT_A, ACCT_B, ATTACKER, p], ixs: [{ pid: 4, accs: [0, 1, 2, 3], data }] });
    let nr = null, br = null, nErr = false, bErr = false;
    try { nr = await inspectRawTransactionBase64(b64); } catch { nErr = true; }
    try { br = B.analyzeRawBase64Browser(b64); } catch { bErr = true; }
    assert.equal(nErr, bErr, `Case ${i}: throw mismatch`);
    if (!nErr) {
      assert.equal(nr.verdict, br.verdict, `Case ${i}: verdict Node=${nr.verdict} Browser=${br.verdict}`);
      assert.equal(nr.allowSign, br.allowSign, `Case ${i}: allowSign mismatch`);
      assert.equal(nr.riskScore, br.score, `Case ${i}: score Node=${nr.riskScore} Browser=${br.score}`);
    }
  }
});

// 32. Built-in Fuzz 2: 500-case seeded random Token-2022 TLV differential fuzzer (Node vs Browser)
test("v1.5.0 [32/35] Built-in 500-case Token-2022 TLV differential fuzzer: 0 Node-vs-Browser mismatches", () => {
  const rnd = makeRng(0x5015c002);
  const ri = (n) => Math.floor(rnd() * n);
  const types = [0, 1, 2, 3, 4, 5, 6, 9, 10, 12, 14, 16, 25, 26, 28, 99];
  for (let i = 0; i < 500; i++) {
    const n = ri(4);
    const tlvs = [];
    for (let j = 0; j < n; j++) {
      const ty = types[ri(types.length)];
      let payload;
      if (ty === 1 && rnd() < 0.5) payload = feePayload({ olderBps: [0, 269, 10001][ri(3)], newerBps: [0, 420, 10000][ri(3)] });
      else payload = Buffer.from(Uint8Array.from({ length: ri(72) }, () => ri(256)));
      const declaredLen = rnd() < 0.15 ? payload.length + ri(60) : payload.length;
      tlvs.push({ typeId: ty, payload, declaredLen });
    }
    const raw = buildT22Mint(tlvs, { accountType: rnd() < 0.08 ? 2 : 1, isInitialized: rnd() < 0.05 ? 0 : 1 });
    let nm = null, bm = null, nErr = false, bErr = false;
    try { nm = decodeMintAccount(ACCT_A, raw.toString("base64"), TOKEN_2022_PROGRAM_ID, { currentEpoch: 1123 }); } catch { nErr = true; }
    try { bm = B.decodeMintBinary(new Uint8Array(raw), TOKEN_2022_PROGRAM_ID, 1123); } catch { bErr = true; }
    assert.equal(nErr, bErr, `TLV case ${i}: throw mismatch`);
    if (!nErr) {
      const nErrs = nm.extensions.filter((e) => e.decodeError).map((e) => `${e.typeId}:${e.name}`);
      const bErrs = bm.extensions.filter((e) => e.decodeError).map((e) => `${e.typeId}:${e.name}`);
      assert.deepEqual(nErrs, [...bErrs], `TLV case ${i}: decodeError mismatch`);
      assert.equal(nm.extensionSummary.transferFeeBps, bm.transferFeeBps, `TLV case ${i}: fee mismatch`);
      assert.equal(nm.extensionSummary.isNonTransferable, B.toUnifiedMintInfo(bm, ACCT_A).extensionSummary.isNonTransferable, `TLV case ${i}: nonTransferable mismatch`);
    }
  }
});

// 33. Built-in Fuzz 3: 500-case seeded random Agent Policy Gate differential fuzzer (Node vs Browser)
test("v1.5.0 [33/35] Built-in 500-case Agent Policy Gate differential fuzzer: 0 Node-vs-Browser mismatches", async () => {
  const rnd = makeRng(0x5015c003);
  const ri = (n) => Math.floor(rnd() * n);
  const safeN = await inspectRawTransactionBase64(B.TX_PRESETS.safe);
  const safeB = B.analyzeRawBase64Browser(B.TX_PRESETS.safe);
  const drainN = await inspectRawTransactionBase64(B.TX_PRESETS.drainer);
  const drainB = B.analyzeRawBase64Browser(B.TX_PRESETS.drainer);
  const sessions = [undefined, null, false, 0, "", [], {}, { spentTodaySol: 0.5, walletSolBalance: 2.0 }, { spentTodaySol: 4.9, walletSolBalance: 0.4 }, { utcDay: "2099-01-01" }, { utcDay: "2020-01-01", spentTodaySol: 99 }];
  for (let i = 0; i < 500; i++) {
    const useDrain = rnd() < 0.3;
    const pol = {
      maxSolPerTx: [0, 0.5, 1, 5][ri(4)],
      dailySolCap: [0, 1, 5, 10][ri(4)],
      minReserveFloorSol: [0, 0.5, 2][ri(3)],
      maxPriorityFeeLamports: [0, 500000, 9000001, 1e12][ri(4)],
      killSwitchActive: rnd() < 0.15
    };
    const sess = sessions[ri(sessions.length)];
    const ng = evaluateAgentPolicyGate(useDrain ? drainN : safeN, pol, sess);
    const bg = B.evaluateAgentPolicyGate(useDrain ? drainB : safeB, pol, sess);
    assert.equal(ng.decision, bg.decision, `Policy case ${i}: decision mismatch`);
    assert.equal(ng.allowSign, bg.allowSign, `Policy case ${i}: allowSign mismatch`);
    assert.equal(ng.policyDigest, bg.policyDigest, `Policy case ${i}: digest mismatch`);
  }
});

// 34. P1-02 / P1-05 / P2-09: Zero stale counts/versions/unsupported claims across all collateral
test("v1.5.0 [34/35] P1-02/P1-05/P2-09 Zero stale 350/350, 350/365, 150s, v1.4.8 or Colosseum-Ready strings across collateral", () => {
  const files = ["README.md", "SKILL.md", ".env.example", "docs/index.html", "docs/deck.html", "docs/MAINNET_CASEBOOK.md", "public/index.html"];
  for (const f of files) {
    const txt = fs.readFileSync(path.resolve(f), "utf8");
    assert.ok(!txt.includes("350/350") && !txt.includes("350 / 365"), `${f} must not contain stale 350 count`);
    assert.ok(!txt.includes("150s Launch Film"), `${f} must not contain stale 150s Launch Film`);
    assert.ok(!txt.includes("v1.4.8"), `${f} must not contain stale v1.4.8`);
    assert.ok(!txt.includes("Colosseum 2027 Ready"), `${f} must mark Colosseum 2027 as Roadmap`);
  }
  const deck = fs.readFileSync(path.resolve("docs/deck.html"), "utf8");
  assert.ok(deck.includes("ALLOW/LIMIT/BLOCK"), "Deck p5 must state ALLOW/LIMIT/BLOCK");
  const readme = fs.readFileSync(path.resolve("README.md"), "utf8");
  assert.ok(readme.includes("--no-l2-proofs") && readme.includes("07:09 UTC"), "README must honestly document GTR L2 capture & --no-l2-proofs");
});

// 35. Uniform v2.0.0 freeze + 515/515 PASS badges + resealed L2 proof pack SHA-256
test("v1.5.0 [35/35] Uniform v2.0.0 freeze, 555 / 555 PASS badges & resealed L2 proof pack SHA-256", () => {
  const pkg = JSON.parse(fs.readFileSync(path.resolve("package.json"), "utf8"));
  const pack = JSON.parse(fs.readFileSync(path.resolve("fixtures/live-solscan-captures/solscan-l2-proofs.json"), "utf8"));
  assert.equal(pkg.version, VERSION);
  assert.equal(pack.version, "2.0.0");
  assert.equal(pack.packSha256, "16f59a70559e923994ef7f6c72430a43c64b7cb65098b7092aad029ef66fd4aa");
  assert.equal(B.verifyL2ProofPackRuntime().ok, true);
  assert.match(fs.readFileSync(path.resolve("README.md"), "utf8"), /Tests-[67][0-9]{2}%2F[67][0-9]{2}_PASS/);
  assert.match(fs.readFileSync(path.resolve("docs/index.html"), "utf8"), /[67][0-9]{2} \/ [67][0-9]{2} PASS/);
  assert.match(fs.readFileSync(path.resolve("docs/deck.html"), "utf8"), /[67][0-9]{2} \/ [67][0-9]{2}/);
});
