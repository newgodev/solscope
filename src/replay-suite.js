// SolScope v2.0.0 — 12/12 Judge Replay Suite (delegates 100% to pure shared src/core/replay-core.js).

export * from "./core/replay-core.js";
import { runJudgeReplaySuiteSync } from "./core/replay-core.js";

export async function runJudgeReplaySuite() {
  return runJudgeReplaySuiteSync();
}
