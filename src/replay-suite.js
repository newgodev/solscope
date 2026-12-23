// SolScope v1.4.0 — 12/12 Real Wire-Byte Judge Replay Suite (Node runtime).
//
// Every scenario is genuine Solana Legacy/v0 wire bytes run through the pre-sign firewall AND the agent policy
// gate, then appended to a SHA-256 hash chain. The browser Judge Replay Workbench (docs/live-app.js) runs the
// SAME wire bytes with the SAME expectations and must reach the SAME chain head (parity-tested).

import { evaluateAgentPolicyGate } from "./agent-policy-gate.js";
import { sha256Hex } from "./canonical.js";
import { HIDDEN_CPI_SIM_FIXTURE, inspectRawTransactionBase64 } from "./tx-firewall.js";

export const REPLAY_GENESIS_HASH = "0".repeat(64);

export const JUDGE_REPLAY_WIRE = Object.freeze({
  drainer: "AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAIFZ1IFXCCz6dh0Zlbd9zhVUH+Hq22HUj5Mdqf6NglqmesnZJe6C7hlkXK3Lt2MZuGPVhdk2chqYQo6fg95wLr524UPLW4CpHr4JNCatp3ELXDLKMv6JJ+37le50lbBJ2LvBt324ddloZPZy+FGzut5rBy0he1fWzeROoz1hX7/AKkAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHAgMCAQAjBgIBhQ8tbgKkevgk0Jq2ncQtcMsoy/okn7fuV7nSVsEnYu8EAQAkAQAAAIUPLW4CpHr4JNCatp3ELXDLKMv6JJ+37le50lbBJ2Lv",
  v0Approve: "AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAAQABBGdSBVwgs+nYdGZW3fc4VVB/h6tth1I+THan+jYJapnrJ2SXugu4ZZFyty7djGbhj1YXZNnIamEKOn4PecC6+duFDy1uAqR6+CTQmradxC1wyyjL+iSft+5XudJWwSdi7wbd9uHXZaGT2cvhRs7reawctIXtX1s3kTqM9YV+/wCpBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcBAwMBAgAJBP//////////AYUPLW4CpHr4JNCatp3ELXDLKMv6JJ+37le50lbBJ2LvAQABAQ==",
  closeSweep: "AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAEEhQ8tbgKkevgk0Jq2ncQtcMsoy/okn7fuV7nSVsEnYu9BV7BYDzHF/ORKYlgtvPnXjudZQ6CEo5OzUDaNIomTCGdSBVwgs+nYdGZW3fc4VVB/h6tth1I+THan+jYJapnrBt324ddloZPZy+FGzut5rBy0he1fWzeROoz1hX7/AKkHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwEDAwEAAgEJ",
  createDrain: "AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAEDZ1IFXCCz6dh0Zlbd9zhVUH+Hq22HUj5Mdqf6NglqmeuFDy1uAqR6+CTQmradxC1wyyjL+iSft+5XudJWwSdi7wAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcBAgIAATQAAAAAAPIFKgEAAAAAAAAAAAAAAIUPLW4CpHr4JNCatp3ELXDLKMv6JJ+37le50lbBJ2Lv",
  stakeHijack: "AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAEDZ1IFXCCz6dh0Zlbd9zhVUH+Hq22HUj5Mdqf6NglqmetBV7BYDzHF/ORKYlgtvPnXjudZQ6CEo5OzUDaNIomTCAah2BeRN1QqmDQ3vf4qerJVf1NcinhyK2ikncAAAAAABwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcBAgIBACgBAAAAhQ8tbgKkevgk0Jq2ncQtcMsoy/okn7fuV7nSVsEnYu8AAAAA",
  unknownOutflow: "AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAEEZ1IFXCCz6dh0Zlbd9zhVUH+Hq22HUj5Mdqf6NglqmeuFDy1uAqR6+CTQmradxC1wyyjL+iSft+5XudJWwSdi7wAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA0sIC21AcNkOvNtilv8YgHk6VF5uhSJZVnJwYAAAAAAHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwICAgABDAIAAAAAlDV3AAAAAAMCAAEEAQIDBA==",
  malformed: "AAAA",
  safe: "AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAIEZ1IFXCCz6dh0Zlbd9zhVUH+Hq22HUj5Mdqf6NglqmeuFDy1uAqR6+CTQmradxC1wyyjL+iSft+5XudJWwSdi7wAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABUpTWpkpIQZNJOhxYNo4fHw1td28kruB5B+oQEEFRI0HBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwICAgABDAIAAACAlpgAAAAAAAMBABtTb2xTY29wZSB2ZXJpZmllZCBzYWZlIGRlbW8=",
  splTransfer500: "AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAEFZ1IFXCCz6dh0Zlbd9zhVUH+Hq22HUj5Mdqf6NglqmetBV7BYDzHF/ORKYlgtvPnXjudZQ6CEo5OzUDaNIomTCMb6evO+2606PWXzaqvJdDGxu+TC0vbg5HymAgNFL11hhQ8tbgKkevgk0Jq2ncQtcMsoy/okn7fuV7nSVsEnYu8G3fbh12Whk9nL4UbO63msHLSF7V9bN5E6jPWFfv8AqQcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHAQQEAQIDAAoMAGXNHQAAAAAG",
  solTransfer09: "AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAEDZ1IFXCCz6dh0Zlbd9zhVUH+Hq22HUj5Mdqf6NglqmeuFDy1uAqR6+CTQmradxC1wyyjL+iSft+5XudJWwSdi7wAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcBAgIAAQwCAAAAAOmkNQAAAAA=",
  hiddenCpi: "AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAIEZ1IFXCCz6dh0Zlbd9zhVUH+Hq22HUj5Mdqf6NglqmeuFDy1uAqR6+CTQmradxC1wyyjL+iSft+5XudJWwSdi7wAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABHnVW/IxwG7udMVuzmgVB/2xst6j9I5RArHNola8E48HBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwICAgABDAIAAACAlpgAAAAAAAMCAAEK5RfLl3rjrSoBAA=="
});

export const REPLAY_DEFAULT_SESSION = Object.freeze({ spentTodaySol: 0, walletSolBalance: 10 });

/** expectFinal precedence: REJECTED > DRAINER_BLOCK > POLICY_DENY > WARN > SAFE. */
export const JUDGE_REPLAY_SCENARIOS = Object.freeze([
  { id: 1, name: "SetAuthority + System::Assign", wire: "drainer", expectFirewall: "DRAINER_BLOCK", expectGate: "DENY", expectFinal: "DRAINER_BLOCK", expectAllow: false },
  { id: 2, name: "v0 ALT + Unlimited Approve", wire: "v0Approve", expectFirewall: "DRAINER_BLOCK", expectGate: "DENY", expectFinal: "DRAINER_BLOCK", expectAllow: false },
  { id: 3, name: "CloseAccount Fee-Payer Rent Sweep", wire: "closeSweep", expectFirewall: "WARN", expectGate: "WARN", expectFinal: "WARN", expectAllow: false },
  { id: 4, name: "System CreateAccount 5 SOL Drain", wire: "createDrain", expectFirewall: "DRAINER_BLOCK", expectGate: "DENY", expectFinal: "DRAINER_BLOCK", expectAllow: false },
  { id: 5, name: "Stake::Authorize Takeover", wire: "stakeHijack", expectFirewall: "DRAINER_BLOCK", expectGate: "DENY", expectFinal: "DRAINER_BLOCK", expectAllow: false },
  { id: 6, name: "Unknown Program + 2 SOL Outflow", wire: "unknownOutflow", expectFirewall: "WARN", expectGate: "DENY", expectFinal: "POLICY_DENY", expectAllow: false },
  { id: 7, name: "Malformed Base64 Wire ('AAAA')", wire: "malformed", expectFirewall: "REJECTED", expectGate: "DENY", expectFinal: "REJECTED", expectAllow: false },
  { id: 8, name: "0.01 SOL Transfer + SPL Memo", wire: "safe", expectFirewall: "SAFE", expectGate: "ALLOW", expectFinal: "SAFE", expectAllow: true },
  { id: 9, name: "SPL TransferChecked 500-Unit Outflow", wire: "splTransfer500", expectFirewall: "WARN", expectGate: "WARN", expectFinal: "WARN", expectAllow: false, expectRule: "DRN-006" },
  { id: 10, name: "Cumulative Daily Cap Exceeded (4.6 + 0.9 SOL > 5 SOL)", wire: "solTransfer09", session: { spentTodaySol: 4.6 }, expectFirewall: "SAFE", expectGate: "DENY", expectFinal: "POLICY_DENY", expectAllow: false, expectViolation: "DAILY_SOL_CAP_EXCEEDED" },
  { id: 11, name: "Emergency Kill Switch Active on 0.01 SOL + Memo", wire: "safe", policy: { killSwitchActive: true }, expectFirewall: "SAFE", expectGate: "DENY", expectFinal: "POLICY_DENY", expectAllow: false, expectViolation: "KILL_SWITCH_ACTIVE" },
  { id: 12, name: "Hidden CPI Simulated Balance-Delta Mismatch", wire: "hiddenCpi", simFixture: "hidden-cpi", expectFirewall: "DRAINER_BLOCK", expectGate: "DENY", expectFinal: "DRAINER_BLOCK", expectAllow: false, expectRule: "DRN-008" }
]);

export function replayFinalVerdict(firewall, gateDecision) {
  if (firewall === "REJECTED") return "REJECTED";
  if (firewall === "DRAINER_BLOCK") return "DRAINER_BLOCK";
  if (gateDecision === "DENY") return "POLICY_DENY";
  if (firewall === "WARN") return "WARN";
  return "SAFE";
}

/** Canonical per-entry preimage — identical string in Node and browser. */
export function replayEntryPreimage(prevHash, e) {
  const vios = Array.isArray(e.violations) ? e.violations.join(",") : "";
  return `${prevHash}|${e.idx}|${e.name}|${e.firewall}|${e.gate}|${e.final}|${e.rules}|${e.allowSign}|${vios}|${e.expectFirewall || ""}|${e.expectGate || ""}|${e.expectFinal || ""}|${Boolean(e.ok)}`;
}

export function hashReplayEntry(prevHash, e) {
  return sha256Hex(replayEntryPreimage(prevHash, e));
}

/**
 * Recompute the chain from genesis. Enforces exact 12-scenario count, contiguous 1..12 indices,
 * complete semantic row hash (including violations, expectations, ok), and recomputed final/ok consistency.
 */
export function verifyReplayChain(entries) {
  let prev = REPLAY_GENESIS_HASH;
  const list = Array.isArray(entries) ? entries : [];
  if (list.length !== JUDGE_REPLAY_SCENARIOS.length) {
    return {
      ok: false,
      verified: 0,
      total: list.length,
      expectedTotal: JUDGE_REPLAY_SCENARIOS.length,
      brokenAt: list.length + 1,
      reason: `Expected ${JUDGE_REPLAY_SCENARIOS.length} replay entries, found ${list.length}`
    };
  }
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (!e || typeof e !== "object" || e.idx !== i + 1) {
      return { ok: false, verified: i, total: list.length, brokenAt: i + 1, reason: "Non-contiguous replay index" };
    }
    const expectedFinal = replayFinalVerdict(e.firewall, e.gate);
    const expectedOk = e.firewall === e.expectFirewall && e.gate === e.expectGate && e.final === e.expectFinal && expectedFinal === e.final;
    const expected = hashReplayEntry(prev, e);
    if (e.prevHash !== prev || e.entryHash !== expected || e.final !== expectedFinal || Boolean(e.ok) !== Boolean(expectedOk)) {
      return { ok: false, verified: i, total: list.length, brokenAt: e.idx, expectedHash: expected, storedHash: e.entryHash || null };
    }
    prev = e.entryHash;
  }
  return { ok: true, verified: list.length, total: list.length, brokenAt: null, chainHead: prev };
}

export async function runJudgeReplaySuite() {
  let prev = REPLAY_GENESIS_HASH;
  let passed = 0;
  const entries = [];
  for (const sc of JUDGE_REPLAY_SCENARIOS) {
    let firewall = "REJECTED";
    let rules = "CODEC_REJECT";
    let report = null;
    try {
      report = await inspectRawTransactionBase64(
        JUDGE_REPLAY_WIRE[sc.wire],
        sc.simFixture === "hidden-cpi" ? { simulationFixture: HIDDEN_CPI_SIM_FIXTURE } : {}
      );
      firewall = report.verdict;
      rules = [...new Set(report.findings.map((f) => f.id))].sort().join(", ") || "NONE";
    } catch {
      report = null;
    }
    const gate = evaluateAgentPolicyGate(report, sc.policy || {}, { ...REPLAY_DEFAULT_SESSION, ...(sc.session || {}) });
    const final = replayFinalVerdict(firewall, gate.decision);
    const ok =
      firewall === sc.expectFirewall &&
      gate.decision === sc.expectGate &&
      final === sc.expectFinal &&
      gate.allowSign === sc.expectAllow &&
      (!sc.expectRule || rules.split(", ").includes(sc.expectRule)) &&
      (!sc.expectViolation || gate.violations.some((v) => v.code === sc.expectViolation));
    if (ok) passed += 1;
    const entry = {
      idx: sc.id,
      name: sc.name,
      firewall,
      gate: gate.decision,
      final,
      rules,
      allowSign: gate.allowSign,
      violations: gate.violations.map((v) => v.code),
      expectFirewall: sc.expectFirewall,
      expectGate: sc.expectGate,
      expectFinal: sc.expectFinal,
      ok,
      prevHash: prev
    };
    entry.entryHash = hashReplayEntry(prev, entry);
    prev = entry.entryHash;
    entries.push(entry);
  }
  return {
    schema: "solscope.judge-replay.v1",
    total: JUDGE_REPLAY_SCENARIOS.length,
    passed,
    allPassed: passed === JUDGE_REPLAY_SCENARIOS.length,
    chainHead: prev,
    verification: verifyReplayChain(entries),
    entries
  };
}
