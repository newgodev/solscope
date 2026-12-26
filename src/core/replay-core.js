// SolScope v2.0.0 — Pure Isomorphic 12/12 Judge Replay Suite Core (Node === Browser).
// Closes V160-EV-24 (G-06): pins replay verification to JUDGE_REPLAY_SCENARIOS[i],
// verifies allowSign === expectAllow, gate/violation invariants, and canonicalJson preimage.

import { canonicalJson, sha256Hex } from "./canonical.js";
import { evaluateAgentPolicyGate } from "./agent-policy-gate.js";
import { analyzeRawTransactionBase64Sync, HIDDEN_CPI_SIM_FIXTURE } from "./tx-firewall.js";

export const REPLAY_GENESIS_HASH = "0".repeat(64);

export const JUDGE_REPLAY_WIRE = Object.freeze({
  drainer: "AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAIFZ1IFXCCz6dh0Zlbd9zhVUH+Hq22HUj5Mdqf6NglqmesnZJe6C7hlkXK3Lt2MZuGPVhdk2chqYQo6fg95wLr524UPLW4CpHr4JNCatp3ELXDLKMv6JJ+37le50lbBJ2LvBt324ddloZPZy+FGzut5rBy0he1fWzeROoz1hX7/AKkAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHAgMCAQAjBgIBhQ8tbgKkevgk0Jq2ncQtcMsoy/okn7fuV7nSVsEnYu8EAQAkAQAAAIUPLW4CpHr4JNCatp3ELXDLKMv6JJ+37le50lbBJ2Lv",
  v0Approve: "AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAAQABBGdSBVwgs+nYdGZW3fc4VVB/h6tth1I+THan+jYJapnrJ2SXugu4ZZFyty7djGbhj1YXZNnIamEKOn4PecC6+duFDy1uAqR6+CTQmradxC1wyyjL+iSft+5XudJWwSdi7wbd9uHXZaGT2cvhRs7reawctIXtX1s3kTqM9YV+/wCpBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcBAwMBAgAJBP//////////AYUPLW4CpHr4JNCatp3ELXDLKMv6JJ+37le50lbBJ2LvAQABAQ==",
  closeSweep: "AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAEEhQ8tbgKkevgk0Jq2ncQtcMsoy/okn7fuV7nSVsEnYu9BV7BYDzHF/ORKYlgtvPnXjudZQ6CEo5OzUDaNIomTCGdSBVwgs+nYdGZW3fc4VVB/h6tth1I+THan+jYJapnrBt324ddloZPZy+FGzut5rBy0he1fWzeROoz1hX7/AKkHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwEDAwEAAgEJ",
  createDrain: "AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAEDZ1IFXCCz6dh0Zlbd9zhVUH+Hq22HUj5Mdqf6NglqmeuFDy1uAqR6+CTQmradxC1wyyjL+iSft+5XudJWwSdi7wAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcBAgIAATQAAAAAAPIFKgEAAAAAAAAAAAAAAIUPLW4CpHr4JNCatp3ELXDLKMv6JJ+37le50lbBJ2Lv",
  stakeHijack: "AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAEDZ1IFXCCz6dh0Zlbd9zhVUH+Hq22HUj5Mdqf6NglqmetBV7BYDzHF/ORKYlgtvPnXjudZQ6CEo5OzUDaNIomTCAah2BeRN1QqmDQ3vf4qerJVf1NcinhyK2ikncAAAAAABwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcBAgIBACgBAAAAhQ8tbgKkevgk0Jq2ncQtcMsoy/okn7fuV7nSVsEnYu8AAAAA",
  unknownOutflow: "AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAEEZ1IFXCCz6dh0Zlbd9zhVUH+Hq22HUj5Mdqf6NglqmeuFDy1uAqR6+CTQmradxC1wyyjL+iSft+5XudJWwSdi7wAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA0sIC21AcNkOvNtilv8YgHk6VF5uhSJZVnJwYAAAAAAHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwICAgABDAIAAAAAlDV3AAAAAAMCAAEEAQIDBA==",
  malformed: "AAAA",
  safe: "AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAECZ1IFXCCz6dh0Zlbd9zhVUH+Hq22HUj5Mdqf6NglqmesFSlNamSkhBk0k6HFg2jh8fDW13bySu4HkH6hAQQVEjQcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHAQEBACNTb2xTY29wZSB2ZXJpZmllZCB6ZXJvLW91dGZsb3cgZGVtbw==",
  splTransfer500: "AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAEFZ1IFXCCz6dh0Zlbd9zhVUH+Hq22HUj5Mdqf6NglqmetBV7BYDzHF/ORKYlgtvPnXjudZQ6CEo5OzUDaNIomTCMb6evO+2606PWXzaqvJdDGxu+TC0vbg5HymAgNFL11hhQ8tbgKkevgk0Jq2ncQtcMsoy/okn7fuV7nSVsEnYu8G3fbh12Whk9nL4UbO63msHLSF7V9bN5E6jPWFfv8AqQcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHAQQEAQIDAAoMAGXNHQAAAAAG",
  solTransfer09: "AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAEDZ1IFXCCz6dh0Zlbd9zhVUH+Hq22HUj5Mdqf6NglqmeuFDy1uAqR6+CTQmradxC1wyyjL+iSft+5XudJWwSdi7wAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcBAgIAAQwCAAAAAOmkNQAAAAA=",
  hiddenCpi: "AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAIEZ1IFXCCz6dh0Zlbd9zhVUH+Hq22HUj5Mdqf6NglqmeuFDy1uAqR6+CTQmradxC1wyyjL+iSft+5XudJWwSdi7wAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABHnVW/IxwG7udMVuzmgVB/2xst6j9I5RArHNola8E48HBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwICAgABDAIAAACAlpgAAAAAAAMCAAEK5RfLl3rjrSoBAA=="
});

export const REPLAY_DEFAULT_SESSION = Object.freeze({ spentTodaySol: 0, walletSolBalance: 10 });

function deepFreezeObj(v) {
  if (v && typeof v === "object") {
    Object.freeze(v);
    for (const k of Object.keys(v)) deepFreezeObj(v[k]);
  }
  return v;
}

export const JUDGE_REPLAY_SCENARIOS = deepFreezeObj([
  { id: 1, name: "SetAuthority + System::Assign", wire: "drainer", expectFirewall: "DRAINER_BLOCK", expectGate: "DENY", expectFinal: "DRAINER_BLOCK", expectAllow: false, expectRule: "DRN-001", expectViolation: "FIREWALL_DRAINER_BLOCK" },
  { id: 2, name: "v0 Unlimited Approve + Unresolved ALT", wire: "v0Approve", expectFirewall: "DRAINER_BLOCK", expectGate: "DENY", expectFinal: "DRAINER_BLOCK", expectAllow: false, expectRule: "DRN-003", expectViolation: "FIREWALL_DRAINER_BLOCK" },
  { id: 3, name: "SPL CloseAccount Rent Sweep", wire: "closeSweep", expectFirewall: "WARN", expectGate: "DENY", expectFinal: "POLICY_DENY", expectAllow: false, expectRule: "DRN-004", expectViolation: "RECIPIENT_ALLOWLIST_REQUIRED" },
  { id: 4, name: "System::CreateAccount 5 SOL", wire: "createDrain", expectFirewall: "DRAINER_BLOCK", expectGate: "DENY", expectFinal: "DRAINER_BLOCK", expectAllow: false, expectRule: "DRN-006", expectViolation: "FIREWALL_DRAINER_BLOCK" },
  { id: 5, name: "Stake::Authorize Hijack", wire: "stakeHijack", expectFirewall: "DRAINER_BLOCK", expectGate: "DENY", expectFinal: "DRAINER_BLOCK", expectAllow: false, expectRule: "DRN-005", expectViolation: "FIREWALL_DRAINER_BLOCK" },
  { id: 6, name: "Unknown Program + 2 SOL Outflow", wire: "unknownOutflow", expectFirewall: "WARN", expectGate: "DENY", expectFinal: "POLICY_DENY", expectAllow: false, expectRule: "DRN-007", expectViolation: "MAX_SOL_PER_TX" },
  { id: 7, name: "Malformed Wire Bytes", wire: "malformed", expectFirewall: "REJECTED", expectGate: "DENY", expectFinal: "REJECTED", expectAllow: false, expectRule: "DRN-007", expectViolation: "FIREWALL_REJECTED" },
  { id: 8, name: "Zero-Outflow Signed Memo", wire: "safe", expectFirewall: "SAFE", expectGate: "ALLOW", expectFinal: "SAFE", expectAllow: true },
  { id: 9, name: "SPL TransferChecked 500 USDC", wire: "splTransfer500", expectFirewall: "WARN", expectGate: "DENY", expectFinal: "POLICY_DENY", expectAllow: false, expectRule: "DRN-006", expectViolation: "RECIPIENT_ALLOWLIST_REQUIRED" },
  { id: 10, name: "Daily Cap Breach (4.6 + 0.9 > 5 SOL)", wire: "solTransfer09", policy: { recipientAllowlist: ["9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin"] }, session: { spentTodaySol: 4.6, walletSolBalance: 10 }, expectFirewall: "WARN", expectGate: "DENY", expectFinal: "POLICY_DENY", expectAllow: false, expectViolation: "DAILY_SOL_CAP_EXCEEDED" },
  { id: 11, name: "Emergency Kill Switch (Safe Tx Denied)", wire: "safe", policy: { killSwitchActive: true }, expectFirewall: "SAFE", expectGate: "DENY", expectFinal: "POLICY_DENY", expectAllow: false, expectViolation: "KILL_SWITCH_ACTIVE" },
  { id: 12, name: "Hidden CPI Drain Caught by Simulation", wire: "hiddenCpi", useSimFixture: true, expectFirewall: "DRAINER_BLOCK", expectGate: "DENY", expectFinal: "DRAINER_BLOCK", expectAllow: false, expectRule: "DRN-008", expectViolation: "FIREWALL_DRAINER_BLOCK" }
]);

const VALID_FW = new Set(["SAFE", "WARN", "DRAINER_BLOCK", "REJECTED"]);
const VALID_GATE = new Set(["ALLOW", "WARN", "DENY"]);
const VALID_FINAL = new Set(["SAFE", "WARN", "POLICY_DENY", "DRAINER_BLOCK", "REJECTED"]);
const FORBIDDEN_REPLAY_KEYS = ["__proto__", "constructor", "prototype"];
const EXPECTED_REPLAY_KEYS = Object.freeze([
  "idx", "name", "firewall", "gate", "final", "rules", "allowSign", "violations",
  "expectFirewall", "expectGate", "expectFinal", "expectAllow", "ok", "prevHash", "entryHash"
]);
const EXPECTED_REPLAY_KEY_SET = new Set(EXPECTED_REPLAY_KEYS);

function isPlainReplayObject(v) {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  if (proto !== null && proto !== Object.prototype && Object.getPrototypeOf(proto) !== null) return false;
  if (proto !== null && proto !== Object.prototype && Object.keys(proto).length !== 0) return false;
  return Object.prototype.toString.call(v) === "[object Object]";
}

function hasForbiddenOwnReplayKey(obj) {
  if (!obj || typeof obj !== "object") return false;
  for (const fk of FORBIDDEN_REPLAY_KEYS) {
    if (Object.prototype.hasOwnProperty.call(obj, fk)) return fk;
  }
  return false;
}

function hasOwnDataProp(obj, key) {
  const d = Object.getOwnPropertyDescriptor(obj, key);
  return Boolean(d && d.enumerable && !d.get && !d.set);
}

export function replayFinalVerdict(firewall, gateDecision) {
  if (!VALID_FW.has(firewall) || !VALID_GATE.has(gateDecision)) return "REJECTED";
  if (firewall === "REJECTED") return "REJECTED";
  if (firewall === "DRAINER_BLOCK") return "DRAINER_BLOCK";
  if (gateDecision === "DENY") return "POLICY_DENY";
  if (firewall === "WARN" || gateDecision === "WARN") return "WARN";
  if (firewall === "SAFE" && gateDecision === "ALLOW") return "SAFE";
  return "REJECTED";
}

export function replayEntryPreimage(prevHash, e) {
  const denseViolations = [];
  if (Array.isArray(e.violations)) {
    for (let j = 0; j < e.violations.length; j++) {
      denseViolations.push(e.violations[j]);
    }
  }
  return canonicalJson({
    prevHash,
    idx: e.idx,
    name: e.name,
    firewall: e.firewall,
    gate: e.gate,
    final: e.final,
    rules: e.rules,
    allowSign: Boolean(e.allowSign),
    violations: denseViolations,
    expectFirewall: e.expectFirewall,
    expectGate: e.expectGate,
    expectFinal: e.expectFinal,
    expectAllow: Boolean(e.expectAllow),
    ok: Boolean(e.ok)
  });
}

export function hashReplayEntry(prevHash, e) {
  return sha256Hex(replayEntryPreimage(prevHash, e));
}

function buildCanonicalReplayEntries() {
  const entries = [];
  let prev = REPLAY_GENESIS_HASH;
  for (let i = 0; i < JUDGE_REPLAY_SCENARIOS.length; i++) {
    const sc = JUDGE_REPLAY_SCENARIOS[i];
    const b64 = JUDGE_REPLAY_WIRE[sc.wire];
    let fw;
    try {
      fw = analyzeRawTransactionBase64Sync(b64, {
        simulationFixture: sc.useSimFixture ? HIDDEN_CPI_SIM_FIXTURE : null
      });
    } catch (err) {
      fw = {
        verdict: "REJECTED",
        score: 100,
        allowSign: false,
        source: "raw-base64",
        findings: [{ id: "DRN-007", severity: "CRITICAL", points: 100, title: "Malformed Wire Bytes", detail: String(err?.message || err) }],
        decodedOutflow: null,
        summary: `REJECTED — ${String(err?.message || err)}`
      };
    }
    const gate = evaluateAgentPolicyGate(fw, sc.policy || {}, sc.session || REPLAY_DEFAULT_SESSION, { rawTxBase64: b64 });
    const rulesArr = [...new Set((fw.findings || []).map((f) => f.id))];
    const rules = rulesArr.join(", ") || "NONE";
    const finalVerdict = replayFinalVerdict(fw.verdict, gate.decision);
    const violations = gate.violations.map((v) => v.code);
    const ok =
      fw.verdict === sc.expectFirewall &&
      gate.decision === sc.expectGate &&
      finalVerdict === sc.expectFinal &&
      gate.allowSign === sc.expectAllow &&
      (!sc.expectRule || rulesArr.includes(sc.expectRule)) &&
      (!sc.expectViolation || violations.includes(sc.expectViolation));
    const entry = {
      idx: i + 1,
      name: sc.name,
      firewall: fw.verdict,
      gate: gate.decision,
      final: finalVerdict,
      rules,
      allowSign: gate.allowSign,
      violations,
      expectFirewall: sc.expectFirewall,
      expectGate: sc.expectGate,
      expectFinal: sc.expectFinal,
      expectAllow: sc.expectAllow,
      ok,
      prevHash: prev
    };
    entry.entryHash = hashReplayEntry(prev, entry);
    prev = entry.entryHash;
    entries.push(entry);
  }
  return { entries, chainHead: prev };
}

let cachedCanonicalReplay = null;
function getCanonicalReplayReference() {
  if (!cachedCanonicalReplay) {
    const built = buildCanonicalReplayEntries();
    cachedCanonicalReplay = built.entries.map((e) => Object.freeze({
      rules: e.rules,
      violations: Object.freeze([...e.violations])
    }));
  }
  return cachedCanonicalReplay;
}

export function verifyReplayChain(entries) {
  if (!Array.isArray(entries) || entries.length !== JUDGE_REPLAY_SCENARIOS.length) {
    return {
      ok: false,
      code: "REPLAY_LENGTH_MISMATCH",
      reason: `Expected ${JUDGE_REPLAY_SCENARIOS.length} replay entries, got ${Array.isArray(entries) ? entries.length : 0}`,
      brokenAt: 0,
      verified: 0,
      total: Array.isArray(entries) ? entries.length : 0,
      chainHead: REPLAY_GENESIS_HASH
    };
  }
  if (Object.getOwnPropertyNames(entries).length !== entries.length + 1 || Object.getOwnPropertySymbols(entries).length !== 0) {
    return {
      ok: false,
      code: "REPLAY_SCHEMA_ERROR",
      reason: "Outer replay array contains unexpected non-index or symbol properties",
      brokenAt: 0,
      verified: 0,
      total: entries.length,
      chainHead: REPLAY_GENESIS_HASH
    };
  }
  const badOuterKey = hasForbiddenOwnReplayKey(entries);
  if (badOuterKey) {
    return {
      ok: false,
      code: "REPLAY_FORBIDDEN_KEY",
      reason: `Outer replay array contains forbidden own key "${badOuterKey}"`,
      brokenAt: 0,
      verified: 0,
      total: entries.length,
      chainHead: REPLAY_GENESIS_HASH
    };
  }
  const canonicalRef = getCanonicalReplayReference();
  let prev = REPLAY_GENESIS_HASH;
  for (let i = 0; i < entries.length; i++) {
    const sc = JUDGE_REPLAY_SCENARIOS[i];
    const fail = (code, reason, extra = null) => ({
      ok: false,
      code,
      reason,
      brokenAt: i + 1,
      verified: i,
      total: entries.length,
      chainHead: prev,
      ...(extra || {})
    });
    if (!hasOwnDataProp(entries, String(i))) {
      return fail("REPLAY_MALFORMED_ENTRY", `Entry #${i + 1} is inherited, sparse, or uses an accessor getter`);
    }
    const e = entries[i];
    if (!isPlainReplayObject(e)) return fail("REPLAY_MALFORMED_ENTRY", `Entry #${i + 1} is not a plain object`);
    const badEntryKey = hasForbiddenOwnReplayKey(e);
    if (badEntryKey) return fail("REPLAY_FORBIDDEN_KEY", `Entry #${i + 1} contains forbidden own key "${badEntryKey}"`);
    if (Object.getOwnPropertySymbols(e).length !== 0) {
      return fail("REPLAY_SCHEMA_ERROR", `Entry #${i + 1} contains unexpected own symbol properties`);
    }
    const ownKeys = Object.getOwnPropertyNames(e);
    if (ownKeys.length !== EXPECTED_REPLAY_KEYS.length) {
      return fail("REPLAY_SCHEMA_ERROR", `Entry #${i + 1} has ${ownKeys.length} own keys (expected exact ${EXPECTED_REPLAY_KEYS.length}-key canonical schema)`);
    }
    for (const k of ownKeys) {
      if (!EXPECTED_REPLAY_KEY_SET.has(k) || !hasOwnDataProp(e, k)) {
        return fail("REPLAY_SCHEMA_ERROR", `Entry #${i + 1} contains unexpected or accessor property "${k}"`);
      }
    }
    if (e.idx !== i + 1 || typeof e.allowSign !== "boolean" || typeof e.ok !== "boolean" || typeof e.rules !== "string" || !Array.isArray(e.violations)) {
      return fail("REPLAY_TYPE_ERROR", `Entry #${i + 1} has invalid idx/allowSign/ok/rules/violations types`);
    }
    const badViolKey = hasForbiddenOwnReplayKey(e.violations);
    if (badViolKey) return fail("REPLAY_FORBIDDEN_KEY", `Entry #${i + 1} violations[] contains forbidden own key "${badViolKey}"`);
    if (Object.getOwnPropertyNames(e.violations).length !== e.violations.length + 1 || Object.getOwnPropertySymbols(e.violations).length !== 0) {
      return fail("REPLAY_TYPE_ERROR", `Entry #${i + 1} violations[] contains unexpected non-index or symbol keys`);
    }
    for (let j = 0; j < e.violations.length; j++) {
      if (!hasOwnDataProp(e.violations, String(j)) || typeof e.violations[j] !== "string" || e.violations[j].length === 0) {
        return fail("REPLAY_TYPE_ERROR", `Entry #${i + 1} violations[${j}] is sparse, accessor-backed, or not a non-empty string`);
      }
    }
    if (!VALID_FW.has(e.firewall) || !VALID_GATE.has(e.gate) || !VALID_FINAL.has(e.final)) {
      return fail("REPLAY_INVALID_ENUM", `Entry #${i + 1} has invalid verdict enum`);
    }
    if (
      e.name !== sc.name ||
      e.expectFirewall !== sc.expectFirewall ||
      e.expectGate !== sc.expectGate ||
      e.expectFinal !== sc.expectFinal ||
      e.expectAllow !== sc.expectAllow
    ) {
      return fail("REPLAY_SCENARIO_MISMATCH", `Entry #${i + 1} expectations diverge from canonical scenario "${sc.name}"`);
    }
    const expectedFinal = replayFinalVerdict(e.firewall, e.gate);
    if (e.final !== expectedFinal) {
      return fail("REPLAY_FINAL_CONTRADICTION", `Entry #${i + 1} final="${e.final}" contradicts firewall="${e.firewall}" + gate="${e.gate}" (expected "${expectedFinal}")`);
    }
    const expectedAllowSign = e.firewall === "SAFE" && e.gate === "ALLOW" && expectedFinal === "SAFE" && e.violations.length === 0;
    if (e.allowSign !== expectedAllowSign) {
      return fail("REPLAY_ALLOWSIGN_CONTRADICTION", `Entry #${i + 1} allowSign=${e.allowSign} contradicts verdict state (expected ${expectedAllowSign})`);
    }
    if ((e.gate === "DENY") !== (e.violations.length > 0)) {
      return fail("REPLAY_VIOLATION_CONTRADICTION", `Entry #${i + 1} gate="${e.gate}" contradicts violations.length=${e.violations.length}`);
    }
    if ((e.firewall === "DRAINER_BLOCK" || e.firewall === "REJECTED") && (e.gate !== "DENY" || e.allowSign !== false)) {
      return fail("REPLAY_DRAINER_GATE_CONTRADICTION", `Entry #${i + 1} ${e.firewall} must force gate=DENY & allowSign=false`);
    }
    if (e.firewall === "WARN" && e.gate === "ALLOW") {
      return fail("REPLAY_WARN_GATE_CONTRADICTION", `Entry #${i + 1} firewall=WARN must never pair with gate=ALLOW`);
    }
    const ruleList = String(e.rules || "").split(",").map((s) => s.trim()).filter(Boolean);
    const expectedOk =
      e.firewall === sc.expectFirewall &&
      e.gate === sc.expectGate &&
      e.final === sc.expectFinal &&
      e.allowSign === sc.expectAllow &&
      (!sc.expectRule || ruleList.includes(sc.expectRule)) &&
      (!sc.expectViolation || e.violations.includes(sc.expectViolation));
    if (e.ok !== expectedOk) {
      return fail("REPLAY_OK_MISMATCH", `Entry #${i + 1} ok=${e.ok} contradicts expected ok=${expectedOk}`);
    }
    if (!e.ok) {
      return fail("REPLAY_SCENARIO_FAILED", `Entry #${i + 1} ("${sc.name}") failed canonical scenario expectations`);
    }
    const ref = canonicalRef[i];
    if (e.rules !== ref.rules) {
      return fail("REPLAY_RULES_MISMATCH", `Entry #${i + 1} rules="${e.rules}" diverge from canonical scenario rules="${ref.rules}"`);
    }
    if (e.violations.length !== ref.violations.length || e.violations.some((v, vi) => v !== ref.violations[vi])) {
      return fail("REPLAY_VIOLATIONS_MISMATCH", `Entry #${i + 1} violations diverge from canonical scenario violations`);
    }
    if (e.prevHash !== prev) {
      return fail("REPLAY_PREV_HASH_MISMATCH", `Entry #${i + 1} prevHash mismatch`);
    }
    let expectedHash;
    try {
      expectedHash = hashReplayEntry(prev, e);
    } catch (err) {
      return fail("REPLAY_CANONICAL_ERROR", `Entry #${i + 1} failed canonical hashing: ${err?.message || err}`);
    }
    if (typeof e.entryHash !== "string") {
      return fail(
        "REPLAY_TYPE_ERROR",
        `Entry #${i + 1} entryHash must be a string (got ${typeof e.entryHash})`,
        { expectedHash, storedHash: null }
      );
    }
    if (e.entryHash !== expectedHash) {
      return fail(
        "REPLAY_HASH_MISMATCH",
        `Entry #${i + 1} entryHash mismatch (expected ${expectedHash.slice(0, 12)}, got ${e.entryHash.slice(0, 12)})`,
        { expectedHash, storedHash: e.entryHash }
      );
    }
    prev = e.entryHash;
  }
  return {
    ok: true,
    code: "OK",
    reason: `All ${entries.length}/${entries.length} scenarios, expectations, allowSign invariants, and SHA-256 chain links verified intact`,
    brokenAt: -1,
    verified: entries.length,
    total: entries.length,
    chainHead: prev
  };
}

export function runJudgeReplaySuiteSync() {
  const { entries, chainHead } = buildCanonicalReplayEntries();
  const verification = verifyReplayChain(entries);
  const passed = entries.filter((e) => e.ok).length;
  return {
    schema: "solscope.judge-replay.v2",
    allPassed: passed === entries.length && verification.ok,
    passed,
    total: entries.length,
    chainHead,
    verification,
    entries
  };
}
