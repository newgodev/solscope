// Bounded worker-thread isolation for untrusted HTTP/MCP CSV Sybil audits (closes V160-EV-23 OOM DoS).

import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { fileURLToPath } from "node:url";
import { auditAlertSignalsCsv, CSV_AUDIT_LIMITS, CsvAuditInputError, CsvAuditLimitError } from "./core/csv-audit.js";

const MAX_WORKER_RESULT_BYTES = 4 * 1024 * 1024;

if (!isMainThread && parentPort) {
  try {
    const result = auditAlertSignalsCsv(workerData || {});
    const estBytes = Buffer.byteLength(JSON.stringify(result), "utf8");
    if (estBytes > MAX_WORKER_RESULT_BYTES) {
      throw new CsvAuditLimitError("CSV_MAX_OUTPUT_EXCEEDED", `CSV audit result (${estBytes}B) exceeds ${MAX_WORKER_RESULT_BYTES}B budget`);
    }
    parentPort.postMessage({ ok: true, result });
  } catch (err) {
    parentPort.postMessage({
      ok: false,
      error: {
        name: err?.name || "Error",
        code: err?.code || "CSV_AUDIT_ERROR",
        httpStatus: err?.httpStatus || 500,
        message: err?.message || String(err)
      }
    });
  }
}

const SELF_PATH = fileURLToPath(import.meta.url);
const MAX_CONCURRENT_WORKERS = 2;
let activeWorkers = 0;

export class CsvAuditBusyError extends Error {
  constructor(message = "Too many concurrent CSV audit requests; retry shortly") {
    super(message);
    this.name = "CsvAuditBusyError";
    this.code = "CSV_AUDIT_BUSY";
    this.httpStatus = 429;
  }
}

export async function runCsvAuditIsolated(params = {}, opts = {}) {
  if (!params || typeof params !== "object" || Array.isArray(params)) {
    throw new CsvAuditInputError("INVALID_CSV_PARAMS", "CSV audit params must be a plain object");
  }
  if (opts !== undefined && opts !== null && (typeof opts !== "object" || Array.isArray(opts))) {
    throw new CsvAuditInputError("INVALID_WORKER_OPTS", "CSV audit worker options must be a plain object");
  }
  const rawTimeout = opts?.timeoutMs === undefined || opts?.timeoutMs === null ? 2000 : opts.timeoutMs;
  if (typeof rawTimeout !== "number" || !Number.isFinite(rawTimeout) || rawTimeout < 100 || rawTimeout > 300_000) {
    throw new CsvAuditInputError("INVALID_TIMEOUT", "timeoutMs must be a finite number in [100, 300000]");
  }
  const timeoutMs = Math.floor(rawTimeout);
  if (typeof params.signalsCsv !== "string" || !params.signalsCsv.trim()) {
    throw new CsvAuditInputError("SIGNALS_CSV_REQUIRED", "signalsCsv must be a non-empty string");
  }
  if (params.tradesCsv !== undefined && params.tradesCsv !== null && typeof params.tradesCsv !== "string") {
    throw new CsvAuditInputError("INVALID_TRADES_CSV_TYPE", "tradesCsv must be a string");
  }
  if (params.funderCheckFn !== undefined && params.funderCheckFn !== null) {
    throw new CsvAuditInputError("UNSUPPORTED_WORKER_OPTION", "Custom funderCheckFn is not supported in isolated worker mode");
  }
  for (const [k, v] of [
    ["coBuyWindowSec", params.coBuyWindowSec],
    ["minSharedTokens", params.minSharedTokens],
    ["minJaccard", params.minJaccard],
    ["feePerSidePct", params.feePerSidePct],
    ["entryDragWindowSec", params.entryDragWindowSec],
    ["roundTripCostPct", params.roundTripCostPct]
  ]) {
    if (v !== undefined && v !== null && typeof v !== "number") {
      throw new CsvAuditInputError("INVALID_CSV_PARAMS", `${k} must be a finite number`);
    }
  }
  if (params.preSignalGating !== undefined && params.preSignalGating !== null && typeof params.preSignalGating !== "boolean") {
    throw new CsvAuditInputError("INVALID_CSV_PARAMS", "preSignalGating must be a boolean");
  }
  const totalBytes = Buffer.byteLength(params.signalsCsv, "utf8") + Buffer.byteLength(params.tradesCsv || "", "utf8");
  if (totalBytes > CSV_AUDIT_LIMITS.maxInputBytes) {
    throw new CsvAuditLimitError("CSV_MAX_BYTES_EXCEEDED", `CSV payload (${totalBytes}B) exceeds ${CSV_AUDIT_LIMITS.maxInputBytes}B limit`);
  }
  if (activeWorkers >= MAX_CONCURRENT_WORKERS) {
    throw new CsvAuditBusyError();
  }
  activeWorkers++;
  let released = false;
  const releaseSlot = () => {
    if (!released) {
      released = true;
      activeWorkers = Math.max(0, activeWorkers - 1);
    }
  };
  return await new Promise((resolve, reject) => {
    let worker;
    try {
      worker = new Worker(SELF_PATH, {
        execArgv: [],
        workerData: {
          signalsCsv: params.signalsCsv,
          tradesCsv: params.tradesCsv || "",
          coBuyWindowSec: params.coBuyWindowSec,
          minSharedTokens: params.minSharedTokens,
          minJaccard: params.minJaccard,
          preSignalGating: params.preSignalGating,
          feePerSidePct: params.feePerSidePct,
          entryDragWindowSec: params.entryDragWindowSec,
          roundTripCostPct: params.roundTripCostPct
        },
        resourceLimits: {
          maxOldGenerationSizeMb: 64,
          maxYoungGenerationSizeMb: 16
        }
      });
    } catch (spawnErr) {
      releaseSlot();
      if (spawnErr?.name === "DataCloneError" || /could not be cloned/i.test(String(spawnErr?.message || ""))) {
        reject(new CsvAuditInputError("INVALID_CSV_PARAMS", `Non-cloneable CSV audit parameter: ${spawnErr.message}`));
      } else {
        reject(spawnErr);
      }
      return;
    }
    let settled = false;
    const finishAfterTerminate = (fn) => {
      worker.terminate().catch(() => {}).finally(() => {
        releaseSlot();
        fn();
      });
    };
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      finishAfterTerminate(() => reject(new CsvAuditLimitError("CSV_TIME_BUDGET_EXCEEDED", `CSV audit worker exceeded ${timeoutMs}ms hard timeout`)));
    }, timeoutMs);
    timer.unref?.();

    worker.on("message", (msg) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      finishAfterTerminate(() => {
        if (msg?.ok) {
          resolve(msg.result);
        } else {
          const e = msg?.error || {};
          if (e.name === "CsvAuditLimitError" || e.httpStatus === 413) reject(new CsvAuditLimitError(e.code || "CSV_LIMIT", e.message || "CSV limit exceeded"));
          else if (e.name === "CsvAuditInputError" || e.httpStatus === 400) reject(new CsvAuditInputError(e.code || "CSV_INPUT", e.message || "Invalid CSV input"));
          else reject(new Error(e.message || "CSV audit failed"));
        }
      });
    });
    worker.on("messageerror", () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      finishAfterTerminate(() => reject(new Error("CSV audit worker message deserialization failed")));
    });
    worker.on("error", (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      finishAfterTerminate(() => {
        if (err?.code === "ERR_WORKER_OUT_OF_MEMORY") {
          reject(new CsvAuditLimitError("CSV_WORKER_OOM", "CSV audit worker exceeded memory limit"));
        } else {
          reject(new Error("CSV audit worker failed unexpectedly"));
        }
      });
    });
    worker.on("exit", (code) => {
      releaseSlot();
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code !== 0) reject(new CsvAuditLimitError("CSV_WORKER_OOM_OR_ABORT", `CSV worker exited with code ${code}`));
      else reject(new Error("CSV audit worker exited without returning a result"));
    });
  });
}
