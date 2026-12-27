// Zero-dependency local HTTP server for SolScope Dashboard + JSON API.
// Default: http://127.0.0.1:8797
//
// Hardening:
//  - clients can never choose the RPC URL (SSRF) — only the SOLANA_RPC_URL server env can
//  - SOLSCAN_API_KEY lives strictly in server-side env, never exposed to browsers
//  - request bodies are capped while streaming (413) and must be application/json
//  - every mint / program parameter is Base58-validated before any outbound request
//  - static files are confined to PUBLIC_DIR and served with a strict Content-Security-Policy

import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { isValidSolanaAddress } from "./base58.js";
import { BatchInputError, compareReports, isValidMintInput, MAX_BATCH_MINTS, runBatch } from "./compare-engine.js";
import { inspectToken } from "./inspector.js";
import { evaluateLazorKitGuard, GuardInputError, validateLazorKitGuardOpts } from "./lazorkit-guard.js";
import { renderRiskBadgeSvg } from "./lp-verifier.js";
import { compactReportForMcp } from "./mcp-server.js";
import { buildAnalystBrief } from "./analyst-brief.js";
import { buildMicroscopeAlert } from "./microscope-adapter.js";
import {
  evaluatePolicy,
  formatAnnotationsReport,
  formatMarkdownReport,
  formatSarifReport,
  getPolicyPreset,
  hasPolicyRules,
  listPolicyPresets,
  listRejectedPolicyKeys,
  parsePolicyObject,
  POLICY_PRESET_NAMES,
  POLICY_PRESETS,
  PolicyValidationError
} from "./policy-engine.js";
import { PRESETS } from "./presets.js";
import { inspectProgram } from "./program-inspector.js";
import { hasSolscanApiKey } from "./solscan-client.js";
import { hasBirdeyeApiKey } from "./birdeye-client.js";
import { runTrendingRadar } from "./radar-engine.js";
import { getMintAddress } from "./report-utils.js";
import { RISK_FACTOR_IDS } from "./risk-engine.js";
import { CsvAuditInputError, CsvAuditLimitError } from "./cluster-engine.js";
import { CsvAuditBusyError, runCsvAuditIsolated } from "./csv-audit-worker.js";
import { inspectTransaction } from "./tx-firewall.js";
import { fetchNetworkPulse, scanTokens } from "./solscan-client.js";
import { AgentPolicyInputError, evaluateAgentPolicyGate } from "./agent-policy-gate.js";
import { AuditBundleInputError } from "./audit-bundle.js";
import { runAuditBundle, summarizeAuditBundle } from "./audit-bundle-runner.js";
import { runJudgeReplaySuite } from "./replay-suite.js";
import { VERSION } from "./version.js";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const REPO_ROOT = resolve(__dirname, "..");
const PUBLIC_DIR = resolve(REPO_ROOT, "public");
const DOCS_DIR = resolve(REPO_ROOT, "docs");

/** SF-04: Safe zero-dependency .env autoloader (non-overwriting; silent if absent). */
function loadLocalDotEnv() {
  if (process.env.SOLSCOPE_DISABLE_DOTENV === "1") return;
  const candidates = [...new Set([resolve(process.cwd(), ".env"), resolve(REPO_ROOT, ".env")])];
  for (const envPath of candidates) {
    let raw;
    try {
      raw = readFileSync(envPath, "utf8");
    } catch {
      continue;
    }
    for (const rawLine of raw.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#")) continue;
      const stripped = line.startsWith("export ") ? line.slice(7).trim() : line;
      const eq = stripped.indexOf("=");
      if (eq <= 0) continue;
      const key = stripped.slice(0, eq).trim();
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
      if (Object.prototype.hasOwnProperty.call(process.env, key)) continue;
      let val = stripped.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      } else {
        const hashIdx = val.indexOf(" #");
        if (hashIdx >= 0) val = val.slice(0, hashIdx).trim();
      }
      process.env[key] = val;
    }
    break;
  }
}
loadLocalDotEnv();

export const BODY_LIMITS = Object.freeze({ batch: 16 * 1024, policy: 256 * 1024, audit: 256 * 1024 });
const MAX_DISCARD_BYTES = 1024 * 1024;
const MAX_TX_INPUT_CHARS = 4096;

/** v1.4.0 — explicit allowlist of files served under /live/ (docs/). Nothing else in docs/ is reachable. */
export const LIVE_STATIC_FILES = Object.freeze([
  "index.html",
  "about.html",
  "press.html",
  "privacy.html",
  "robots.txt",
  "sitemap.xml",
  ".well-known/security.txt",
  "live-core.js",
  "live-app.js",
  "live-styles.css",
  "receipt-card.js",
  "audit-bundle.js",
  "partner-fixtures.js",
  "live-solscan-proofs.js",
  "trend-chart.js",
  "demo.mp4",
  "deck.pdf",
  "manifest.webmanifest",
  "fonts/IBMPlexSans-Regular.woff2",
  "fonts/IBMPlexSans-Medium.woff2",
  "fonts/IBMPlexSans-SemiBold.woff2",
  "fonts/IBMPlexSans-Bold.woff2",
  "fonts/IBMPlexMono-Regular.woff2",
  "fonts/IBMPlexMono-Medium.woff2",
  "fonts/IBMPlexMono-SemiBold.woff2",
  "assets/apple-touch-icon.png",
  "assets/icon-512.png",
  "assets/preview_mainnet_graph.png",
  "assets/preview_tx_firewall.png",
  "assets/preview_cabal_collapse.png",
  "assets/preview_ai_brief.png"
]);

const RPC_DISABLED_MESSAGE = "Custom RPC URL is disabled on HTTP routes; set SOLANA_RPC_URL server env instead";

const VALID_SCAN_PLATFORMS = new Set(["all", "pumpfun", "raydium_launchlab", "meteora", "moonshot", "letsbonk"]);

function validateHttpPolicyObject(rawPol) {
  const proto = rawPol && typeof rawPol === "object" ? Object.getPrototypeOf(rawPol) : null;
  if (
    rawPol === null ||
    typeof rawPol !== "object" ||
    Array.isArray(rawPol) ||
    (proto !== null && proto !== Object.prototype)
  ) {
    throw new HttpError(400, 'Body must include "policy": a plain JSON object');
  }
  const rejectedKeys = listRejectedPolicyKeys(rawPol);
  if (rejectedKeys.length > 0) {
    throw new HttpError(400, `Unsupported policy key(s): ${rejectedKeys.slice(0, 8).join(", ")}`);
  }
  const policy = parsePolicyObject(rawPol);
  const unknownFlags = (policy.failOnFlags || []).filter(
    (id) => !id.includes("*") && !RISK_FACTOR_IDS.includes(id)
  );
  if (unknownFlags.length > 0) {
    throw new HttpError(400, `Unknown failOnFlags value(s): ${unknownFlags.slice(0, 8).join(", ")}`);
  }
  if (!hasPolicyRules(policy)) {
    throw new HttpError(400, "Policy object must include at least one valid policy rule");
  }
  return policy;
}
const VALID_HISTORY_WINDOWS = new Set(["1D", "7D", "30D"]);

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".mp4": "video/mp4",
  ".pdf": "application/pdf",
  ".webmanifest": "application/manifest+json; charset=utf-8"
};

const STATIC_SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy":
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' https: data:; connect-src 'self'; " +
    "object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
};

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function sendJson(res, status, payload, extraHeaders = {}) {
  if (res.headersSent) return;
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    ...extraHeaders
  });
  res.end(body);
}

/** Resolve a path inside public/, or null when it would escape the directory (e.g. `../`, sibling `public-evil/`). */
export function resolvePublicPath(relPath) {
  const safePath = resolve(PUBLIC_DIR, String(relPath));
  return safePath === PUBLIC_DIR || safePath.startsWith(PUBLIC_DIR + sep) ? safePath : null;
}

const PLAIN_ERROR_SECURITY_HEADERS = {
  "Content-Type": "text/plain; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer"
};

async function serveStatic(res, relPath) {
  const safePath = resolvePublicPath(relPath);
  if (!safePath) {
    res.writeHead(403, PLAIN_ERROR_SECURITY_HEADERS);
    res.end("Forbidden");
    return;
  }
  try {
    const data = await readFile(safePath);
    const mime = MIME_TYPES[extname(safePath)] || "application/octet-stream";
    res.writeHead(200, { "Content-Type": mime, ...STATIC_SECURITY_HEADERS });
    res.end(data);
  } catch {
    res.writeHead(404, PLAIN_ERROR_SECURITY_HEADERS);
    res.end("Not Found");
  }
}

function discardRemainingBody(req) {
  let discarded = 0;
  req.on("data", (chunk) => {
    discarded += chunk.length;
    if (discarded > MAX_DISCARD_BYTES) req.destroy();
  });
  req.resume();
}

export function readJsonBody(req, limitBytes) {
  if (!Number.isFinite(limitBytes) || limitBytes <= 0) throw new Error("Server misconfiguration: invalid readJsonBody limitBytes");
  return new Promise((resolveBody, reject) => {
    const tooLarge = () => new HttpError(413, `Payload Too Large: request body exceeds ${limitBytes} bytes`);

    const contentType = String(req.headers["content-type"] || "").split(";")[0].trim().toLowerCase();
    if (contentType !== "application/json") {
      discardRemainingBody(req);
      return reject(new HttpError(415, "Content-Type must be application/json"));
    }
    const declared = Number(req.headers["content-length"]);
    if (Number.isFinite(declared) && declared > limitBytes) {
      discardRemainingBody(req);
      return reject(tooLarge());
    }

    const chunks = [];
    let size = 0;
    const cleanup = () => {
      req.off("data", onData);
      req.off("end", onEnd);
      req.off("error", onError);
    };
    const onData = (chunk) => {
      size += chunk.length;
      if (size > limitBytes) {
        cleanup();
        chunks.length = 0;
        discardRemainingBody(req);
        reject(tooLarge());
        return;
      }
      chunks.push(chunk);
    };
    const onEnd = () => {
      cleanup();
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
          return reject(new HttpError(400, "Request body must be a JSON object"));
        }
        resolveBody(parsed);
      } catch {
        reject(new HttpError(400, "Request body is not valid JSON"));
      }
    };
    const onError = () => {
      cleanup();
      reject(new HttpError(400, "Request body could not be read"));
    };
    req.on("data", onData);
    req.on("end", onEnd);
    req.on("error", onError);
  });
}

function safePreview(value, maxLen = 64) {
  if (typeof value === "string") return value.slice(0, maxLen);
  if (value === null || value === undefined || typeof value !== "object") return String(value).slice(0, maxLen);
  return Array.isArray(value) ? "[array]" : "[object]";
}

function invalidMintMessage(value) {
  return `Invalid Solana mint address or preset symbol: "${safePreview(value, 64)}"`;
}

function upstreamStatus(err) {
  const msg = String(err?.message || "");
  return msg.includes("Invalid Solana") || msg.includes("not found") || msg.includes("not SPL Token") || msg.includes("Unknown mock fixture") || msg.includes("Unknown mock transaction preset") || /mock fixture|mock tx preset/i.test(msg) ? 400 : 502;
}

function assertNoClientRpc(source) {
  const has = (key) => (source instanceof URLSearchParams ? source.has(key) : Object.hasOwn(source, key));
  if (has("rpc") || has("rpcUrl")) throw new HttpError(400, RPC_DISABLED_MESSAGE);
}

function requireMethod(req, allowed) {
  if (!allowed.includes(req.method)) {
    const err = new HttpError(405, `Method ${req.method} not allowed; use ${allowed.join(" or ")}`);
    err.headers = { Allow: allowed.join(", ") };
    throw err;
  }
}

/**
 * Create the SolScope HTTP server. `overrides` lets tests inject offline stubs.
 * @param {{ inspectToken?: Function, inspectProgram?: Function, scanTokens?: Function, fetchNetworkPulse?: Function }} [overrides]
 */
export function createSolScopeServer(overrides = {}) {
  const inspect = overrides.inspectToken || inspectToken;
  const inspectProg = overrides.inspectProgram || inspectProgram;
  const scan = overrides.scanTokens || scanTokens;
  const getPulse = overrides.fetchNetworkPulse || fetchNetworkPulse;
  const runRadar = overrides.runTrendingRadar || runTrendingRadar;

  const routes = {
    "/api/health": async (req, res) => {
      requireMethod(req, ["GET", "HEAD"]);
      return sendJson(res, 200, {
        ok: true,
        service: "solscope",
        version: VERSION,
        network: "solana-mainnet-beta",
        zeroApiKey: true,
        timestamp: new Date().toISOString()
      });
    },

    "/api/capabilities": async (req, res) => {
      requireMethod(req, ["GET", "HEAD"]);
      return sendJson(res, 200, {
        ok: true,
        version: VERSION,
        solscanConfigured: hasSolscanApiKey(),
        birdeyeConfigured: hasBirdeyeApiKey(),
        radarAvailable: hasSolscanApiKey(),
        mcpToolCount: 10,
        presetCount: PRESETS.length
      });
    },

    "/api/network-pulse": async (req, res, url) => {
      requireMethod(req, ["GET", "HEAD"]);
      assertNoClientRpc(url.searchParams);
      const mock = url.searchParams.get("mock") === "1";
      try {
        return sendJson(res, 200, await getPulse({ mock }));
      } catch (err) {
        throw new HttpError(502, err.message);
      }
    },

    "/api/scan": async (req, res, url) => {
      requireMethod(req, ["GET", "HEAD"]);
      assertNoClientRpc(url.searchParams);
      const platform = (url.searchParams.get("platform") || "all").toLowerCase().trim();
      if (!VALID_SCAN_PLATFORMS.has(platform)) {
        throw new HttpError(400, `Invalid platform "${platform.slice(0, 32)}". Use: ${[...VALID_SCAN_PLATFORMS].join(", ")}`);
      }
      const minLiquidityRaw = url.searchParams.get("minLiquidity");
      const minLiquidity = minLiquidityRaw !== null && minLiquidityRaw !== "" ? Number(minLiquidityRaw) : 5000;
      const maxLiquidityRaw = url.searchParams.get("maxLiquidity");
      const maxLiquidity = maxLiquidityRaw !== null && maxLiquidityRaw !== "" ? Number(maxLiquidityRaw) : null;
      const minVolume24hRaw = url.searchParams.get("minVolume24h");
      const minVolume24h = minVolume24hRaw !== null && minVolume24hRaw !== "" ? Number(minVolume24hRaw) : 10000;
      const maxVolume24hRaw = url.searchParams.get("maxVolume24h");
      const maxVolume24h = maxVolume24hRaw !== null && maxVolume24hRaw !== "" ? Number(maxVolume24hRaw) : null;
      const limitRaw = url.searchParams.get("limit");
      const limit = limitRaw !== null && limitRaw !== "" ? Number(limitRaw) : 20;
      const mock = url.searchParams.get("mock") === "1";
      if (!Number.isFinite(minLiquidity) || minLiquidity < 0) throw new HttpError(400, "minLiquidity must be >= 0");
      if (maxLiquidity !== null && (!Number.isFinite(maxLiquidity) || maxLiquidity < 0)) throw new HttpError(400, "maxLiquidity must be >= 0");
      if (!Number.isFinite(minVolume24h) || minVolume24h < 0) throw new HttpError(400, "minVolume24h must be >= 0");
      if (maxVolume24h !== null && (!Number.isFinite(maxVolume24h) || maxVolume24h < 0)) throw new HttpError(400, "maxVolume24h must be >= 0");
      if (!Number.isInteger(limit) || limit < 1 || limit > 30) throw new HttpError(400, "limit must be an integer between 1 and 30");
      try {
        return sendJson(
          res,
          200,
          await scan({
            platform,
            minLiquidity,
            maxLiquidity: maxLiquidityRaw !== null && maxLiquidityRaw !== "" ? Number(maxLiquidityRaw) : null,
            minVolume24h,
            maxVolume24h: maxVolume24hRaw !== null && maxVolume24hRaw !== "" ? Number(maxVolume24hRaw) : null,
            limit,
            mock
          })
        );
      } catch (err) {
        throw new HttpError(502, err.message);
      }
    },

    "/api/radar": async (req, res, url) => {
      requireMethod(req, ["GET"]);
      assertNoClientRpc(url.searchParams);
      const limit = Number(url.searchParams.get("limit") ?? 8);
      if (!Number.isInteger(limit) || limit < 1 || limit > 15) {
        throw new HttpError(400, "limit must be an integer between 1 and 15");
      }
      const mock = url.searchParams.get("mock") === "1";
      const enableLiveQuotes = url.searchParams.get("quotes") === "1";
      try {
        const result = await runRadar({ limit, mock, enableLiveQuotes });
        return sendJson(res, result.ok ? 200 : 503, result);
      } catch (err) {
        throw new HttpError(502, err.message);
      }
    },

    "/api/brief": async (req, res, url) => {
      requireMethod(req, ["GET", "HEAD"]);
      assertNoClientRpc(url.searchParams);
      const mint = url.searchParams.get("mint") || "";
      const isMockBrief = url.searchParams.get("mock") === "1" || url.searchParams.get("mock") === "true";
      if (!mint.trim()) throw new HttpError(400, "Missing ?mint=<address-or-symbol> query parameter");
      if (!isMockBrief && !isValidMintInput(mint)) throw new HttpError(400, invalidMintMessage(mint));
      const rawAmt = url.searchParams.get("amountUsd");
      const tradeUsd = rawAmt === null || rawAmt === "" ? 1000 : Number(rawAmt);
      if (!Number.isFinite(tradeUsd) || tradeUsd <= 0) throw new HttpError(400, "Invalid amountUsd");
      try {
        const report = await inspect(mint, { enableLiveQuotes: url.searchParams.get("quotes") !== "0", mock: isMockBrief });
        return sendJson(res, 200, compactReportForMcp(report, tradeUsd));
      } catch (err) {
        if (err instanceof GuardInputError) throw new HttpError(400, err.message);
        throw new HttpError(upstreamStatus(err), err.message);
      }
    },

    "/api/analyst": async (req, res, url) => {
      requireMethod(req, ["GET", "HEAD"]);
      assertNoClientRpc(url.searchParams);
      const mint = url.searchParams.get("mint") || "";
      const isMock = url.searchParams.get("mock") === "1";
      if (!mint.trim()) throw new HttpError(400, "Missing ?mint=<address-or-symbol> query parameter");
      if (!isMock && !isValidMintInput(mint)) throw new HttpError(400, invalidMintMessage(mint));
      try {
        const report = await inspect(mint, { enableLiveQuotes: url.searchParams.get("quotes") !== "0", mock: isMock });
        return sendJson(res, 200, report.analystBrief || buildAnalystBrief(report));
      } catch (err) {
        throw new HttpError(upstreamStatus(err), err.message);
      }
    },

    "/api/lazorkit-guard": async (req, res, url) => {
      requireMethod(req, ["GET", "HEAD"]);
      assertNoClientRpc(url.searchParams);
      const mint = url.searchParams.get("mint") || "";
      const isMock = url.searchParams.get("mock") === "1";
      if (!mint.trim()) throw new HttpError(400, "Missing ?mint=<address-or-symbol> query parameter");
      if (!isMock && !isValidMintInput(mint)) throw new HttpError(400, invalidMintMessage(mint));
      const rawAmt = url.searchParams.get("amountUsd");
      const amountUsd = rawAmt === null || rawAmt === "" ? 1000 : Number(rawAmt);
      const action = url.searchParams.get("action") || "swap";
      const preset = url.searchParams.get("preset") || "agent-wallet";
      try {
        validateLazorKitGuardOpts({ amountUsd, action, preset });
      } catch (err) {
        if (err instanceof GuardInputError) throw new HttpError(400, err.message);
        throw new HttpError(400, err.message);
      }
      try {
        const report = await inspect(mint, { enableLiveQuotes: url.searchParams.get("quotes") !== "0", mock: isMock });
        return sendJson(res, 200, evaluateLazorKitGuard(report, { amountUsd, action, preset }));
      } catch (err) {
        if (err instanceof GuardInputError) throw new HttpError(400, err.message);
        throw new HttpError(upstreamStatus(err), err.message);
      }
    },

    "/api/microscope": async (req, res, url) => {
      requireMethod(req, ["GET", "HEAD"]);
      assertNoClientRpc(url.searchParams);
      const mint = url.searchParams.get("mint") || "";
      const isMock = url.searchParams.get("mock") === "1";
      if (!mint.trim()) throw new HttpError(400, "Missing ?mint=<address-or-symbol> query parameter");
      if (!isMock && !isValidMintInput(mint)) throw new HttpError(400, invalidMintMessage(mint));
      try {
        const report = await inspect(mint, { enableLiveQuotes: url.searchParams.get("quotes") !== "0", mock: isMock });
        return sendJson(res, 200, buildMicroscopeAlert(report));
      } catch (err) {
        throw new HttpError(upstreamStatus(err), err.message);
      }
    },

    "/api/presets": async (req, res) => {
      requireMethod(req, ["GET", "HEAD"]);
      return sendJson(res, 200, { presets: PRESETS });
    },

    "/api/policy-presets": async (req, res) => {
      requireMethod(req, ["GET", "HEAD"]);
      return sendJson(res, 200, { presets: listPolicyPresets() });
    },

    "/api/inspect": async (req, res, url) => {
      requireMethod(req, ["GET", "HEAD"]);
      const mint = url.searchParams.get("mint") || "";
      if (!mint.trim()) {
        throw new HttpError(400, "Missing ?mint=<address-or-symbol> query parameter");
      }
      assertNoClientRpc(url.searchParams);
      const mock = url.searchParams.get("mock") === "1";
      if (!mock && !isValidMintInput(mint)) throw new HttpError(400, invalidMintMessage(mint));
      const fresh = url.searchParams.get("fresh") === "1";
      const enableLiveQuotes = url.searchParams.get("quotes") !== "0";
      const hwRaw = url.searchParams.get("historyWindow");
      const historyWindow = hwRaw && VALID_HISTORY_WINDOWS.has(hwRaw.toUpperCase()) ? hwRaw.toUpperCase() : undefined;
      try {
        const inspectOpts = { fresh, enableLiveQuotes };
        if (mock) inspectOpts.mock = true;
        if (historyWindow) inspectOpts.historyWindow = historyWindow;
        return sendJson(res, 200, await inspect(mint, inspectOpts));
      } catch (err) {
        throw new HttpError(upstreamStatus(err), err.message);
      }
    },

    "/api/tx": async (req, res, url) => {
      requireMethod(req, ["GET", "POST"]);
      assertNoClientRpc(url.searchParams);
      let input = "";
      let mock = false;
      let simulate = false;
      if (req.method === "GET") {
        input = (url.searchParams.get("sig") || url.searchParams.get("tx") || "").trim();
        mock = url.searchParams.get("mock") === "1" || url.searchParams.get("mock") === "true";
        simulate = url.searchParams.get("simulate") === "1";
      } else {
        const body = await readJsonBody(req, BODY_LIMITS.policy);
        assertNoClientRpc(body);
        const rawTx = body.tx ?? body.base64 ?? body.signature ?? "";
        if (typeof rawTx !== "string") throw new HttpError(400, "tx must be a string");
        input = rawTx.trim();
        if (body.mock !== undefined && typeof body.mock !== "boolean") throw new HttpError(400, '"mock" must be a boolean');
        if (body.simulate !== undefined && typeof body.simulate !== "boolean") throw new HttpError(400, '"simulate" must be a boolean');
        mock = body.mock === true;
        simulate = body.simulate === true;
      }
      if (!mock && !input) throw new HttpError(400, "Provide ?sig=<tx> or POST { tx: '<base64|sig>' }");
      if (input.length > MAX_TX_INPUT_CHARS) throw new HttpError(400, `tx exceeds ${MAX_TX_INPUT_CHARS} characters`);
      try {
        const report = await inspectTransaction(input || "drainer", { mock, simulate });
        return sendJson(res, 200, report);
      } catch (err) {
        throw new HttpError(400, err.message);
      }
    },

    "/api/clusters": async (req, res, url) => {
      requireMethod(req, ["GET", "HEAD"]);
      assertNoClientRpc(url.searchParams);
      const mint = (url.searchParams.get("mint") || "").trim();
      const mock = url.searchParams.get("mock") === "1" || url.searchParams.get("mock") === "true";
      if (!mint) throw new HttpError(400, "Missing ?mint=<address|symbol> query parameter");
      if (!mock && !isValidMintInput(mint)) throw new HttpError(400, invalidMintMessage(mint));
      try {
        const report = await inspect(mint, { enableLiveQuotes: false, mock });
        return sendJson(res, 200, {
          mint: report.identity?.mint || mint,
          symbol: report.identity?.symbol || mint,
          mockMode: Boolean(report.mockMode),
          walletClusters: report.walletClusters
        });
      } catch (err) {
        throw new HttpError(upstreamStatus(err), err.message);
      }
    },

    "/api/audit-bundle": async (req, res, url) => {
      requireMethod(req, ["GET", "HEAD", "POST"]);
      assertNoClientRpc(url.searchParams);
      let args;
      if (req.method === "POST") {
        const body = await readJsonBody(req, BODY_LIMITS.audit);
        assertNoClientRpc(body);
        if (body.tx !== undefined && body.tx !== null && typeof body.tx !== "string") {
          throw new HttpError(400, "tx must be a string");
        }
        const isPlainObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v) && (Object.getPrototypeOf(v) === null || Object.getPrototypeOf(v) === Object.prototype);
        if (body.policy !== undefined && !isPlainObj(body.policy)) {
          throw new HttpError(400, "policy must be a plain JSON object");
        }
        if (body.session !== undefined && !isPlainObj(body.session)) {
          throw new HttpError(400, "session must be a plain JSON object");
        }
        if (body.mock !== undefined && typeof body.mock !== "boolean") {
          throw new HttpError(400, "mock must be a boolean");
        }
        if (body.partnerFixtures !== undefined && typeof body.partnerFixtures !== "boolean") {
          throw new HttpError(400, "partnerFixtures must be a boolean");
        }
        args = {
          mint: typeof body.mint === "string" ? body.mint : "",
          mock: body.mock === true,
          tx: typeof body.tx === "string" ? body.tx : "",
          partnerFixtures: body.partnerFixtures === true,
          policy: body.policy !== undefined ? body.policy : {},
          session: body.session !== undefined ? body.session : {},
          detail: body.detail === "brief" ? "brief" : "full"
        };
      } else {
        const q = url.searchParams;
        args = {
          mint: q.get("mint") || "",
          mock: q.get("mock") === "1" || q.get("mock") === "true",
          tx: q.get("tx") || "",
          partnerFixtures: q.get("partnerFixtures") === "1" || q.get("partnerFixtures") === "true",
          policy: {},
          session: {},
          detail: q.get("detail") === "brief" ? "brief" : "full"
        };
      }
      const mint = args.mint.trim();
      if (!mint) throw new HttpError(400, "Missing mint=<address-or-symbol> parameter");
      if (!args.mock && !isValidMintInput(mint)) throw new HttpError(400, invalidMintMessage(mint));
      if (args.tx.length > MAX_TX_INPUT_CHARS) throw new HttpError(400, `tx exceeds ${MAX_TX_INPUT_CHARS} characters`);
      try {
        const { bundle, verification } = await runAuditBundle({ ...args, mint, allowCallerPrices: false }, { inspectToken: inspect });
        const payload = args.detail === "brief"
          ? summarizeAuditBundle(bundle, verification)
          : { ...bundle, verification: { ok: verification.ok, brokenAt: verification.brokenAt } };
        return sendJson(res, 200, payload);
      } catch (err) {
        if (err instanceof AgentPolicyInputError || err instanceof AuditBundleInputError) throw new HttpError(400, err.message);
        throw new HttpError(upstreamStatus(err) === 502 && /mock fixture|Base64|too short|Trailing garbage|zero instructions/i.test(String(err.message)) ? 400 : upstreamStatus(err), err.message);
      }
    },

    "/api/agent-gate": async (req, res, url) => {
      requireMethod(req, ["POST"]);
      assertNoClientRpc(url.searchParams);
      const body = await readJsonBody(req, BODY_LIMITS.policy);
      assertNoClientRpc(body);
      const rawGateTx = body.tx ?? body.base64 ?? "";
      if (typeof rawGateTx !== "string") throw new HttpError(400, "tx must be a string");
      const input = rawGateTx.trim();
      if (body.mock !== undefined && typeof body.mock !== "boolean") throw new HttpError(400, '"mock" must be a boolean');
      const mock = body.mock === true;
      if (!mock && !input) throw new HttpError(400, "Body must include tx: '<base64>' (or mock: true with a fixture preset)");
      if (input.length > MAX_TX_INPUT_CHARS) throw new HttpError(400, `tx exceeds ${MAX_TX_INPUT_CHARS} characters`);
      let report;
      try {
        report = await inspectTransaction(input || "safe", { mock, simulate: false });
      } catch (err) {
        throw new HttpError(400, err.message);
      }
      try {
        const isPlainObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v) && (Object.getPrototypeOf(v) === null || Object.getPrototypeOf(v) === Object.prototype);
        if (body.policy !== undefined && !isPlainObj(body.policy)) {
          throw new HttpError(400, "policy must be a plain JSON object");
        }
        const rawTxBase64 = !mock && report?.source === "raw-base64" ? input : null;
        const gate = evaluateAgentPolicyGate(
          report,
          body.policy !== undefined ? body.policy : {},
          body.session === undefined ? {} : body.session,
          { allowCallerPrices: false, rawTxBase64 }
        );
        const hasMalformedSession = Array.isArray(gate.violations) && gate.violations.some((v) => v?.code === "MALFORMED_SESSION");
        const sessionTrust = body.session === undefined
          ? "default-empty"
          : (isPlainObj(body.session) && !hasMalformedSession ? "caller-supplied-unverified" : "malformed");
        return sendJson(res, 200, {
          txFirewall: {
            verdict: report.verdict,
            allowSign: report.allowSign,
            riskScore: report.riskScore,
            firewallDigest: report.firewallDigest,
            findings: report.findings.map((f) => ({ id: f.id, severity: f.severity, title: f.title })),
            decodedOutflow: report.decodedOutflow
          },
          gate: { ...gate, sessionTrust }
        });
      } catch (err) {
        if (err instanceof AgentPolicyInputError) throw new HttpError(400, err.message);
        throw err;
      }
    },

    "/api/replay": async (req, res, url) => {
      requireMethod(req, ["GET", "HEAD"]);
      assertNoClientRpc(url.searchParams);
      return sendJson(res, 200, await runJudgeReplaySuite());
    },

    "/api/audit-signals": async (req, res) => {
      requireMethod(req, ["POST"]);
      const body = await readJsonBody(req, BODY_LIMITS.audit);
      if (typeof body.signalsCsv !== "string" || !body.signalsCsv.trim()) {
        throw new HttpError(400, "Body must include non-empty signalsCsv string");
      }
      if (body.tradesCsv !== undefined && body.tradesCsv !== null && typeof body.tradesCsv !== "string") {
        throw new HttpError(400, "tradesCsv must be a string when provided");
      }
      try {
        const audit = await runCsvAuditIsolated(
          {
            signalsCsv: body.signalsCsv,
            tradesCsv: body.tradesCsv || ""
          },
          { timeoutMs: 8000 }
        );
        return sendJson(res, 200, audit);
      } catch (err) {
        if (err?.code === "CSV_TIME_BUDGET_EXCEEDED") throw new HttpError(408, err.message);
        if (err instanceof CsvAuditLimitError || err?.name === "CsvAuditLimitError") throw new HttpError(413, err.message);
        if (err instanceof CsvAuditInputError || err?.name === "CsvAuditInputError") throw new HttpError(400, err.message);
        if (err instanceof CsvAuditBusyError || err?.name === "CsvAuditBusyError") throw new HttpError(429, err.message);
        throw err;
      }
    },

    "/api/compare": async (req, res, url) => {
      requireMethod(req, ["GET", "HEAD"]);
      assertNoClientRpc(url.searchParams);
      const a = (url.searchParams.get("a") || "").trim();
      const b = (url.searchParams.get("b") || "").trim();
      if (!a || !b) throw new HttpError(400, "Missing ?a=<mint>&b=<mint> query parameters");
      for (const m of [a, b]) if (!isValidMintInput(m)) throw new HttpError(400, invalidMintMessage(m));
      const enableLiveQuotes = url.searchParams.get("quotes") !== "0";
      try {
        const [reportA, reportB] = await Promise.all([inspect(a, { enableLiveQuotes }), inspect(b, { enableLiveQuotes })]);
        return sendJson(res, 200, { a: reportA, b: reportB, comparison: compareReports(reportA, reportB) });
      } catch (err) {
        throw new HttpError(upstreamStatus(err), err.message);
      }
    },

    "/api/batch": async (req, res, url) => {
      requireMethod(req, ["POST"]);
      assertNoClientRpc(url.searchParams);
      const body = await readJsonBody(req, BODY_LIMITS.batch);
      assertNoClientRpc(body);
      if (!Array.isArray(body.mints) || body.mints.length === 0) {
        throw new HttpError(400, `Body must include "mints": an array of 1..${MAX_BATCH_MINTS} mint addresses`);
      }
      if (body.mints.length > MAX_BATCH_MINTS) {
        throw new HttpError(400, `Batch accepts at most ${MAX_BATCH_MINTS} mints (got ${body.mints.length})`);
      }
      if (body.quotes !== undefined && typeof body.quotes !== "boolean") {
        throw new HttpError(400, '"quotes" must be a boolean');
      }
      const policy = Object.hasOwn(body, "policy") && body.policy !== undefined
        ? validateHttpPolicyObject(body.policy)
        : parsePolicyObject(null);
      const batch = await runBatch(body.mints, { inspect, policy, enableLiveQuotes: body.quotes !== false });
      return sendJson(res, 200, batch);
    },

    "/api/program": async (req, res, url) => {
      requireMethod(req, ["GET", "HEAD"]);
      assertNoClientRpc(url.searchParams);
      const id = (url.searchParams.get("id") || "").trim();
      if (!id) throw new HttpError(400, "Missing ?id=<programId> query parameter");
      if (!isValidSolanaAddress(id)) throw new HttpError(400, `Invalid Solana program address: "${id.slice(0, 64)}"`);
      try {
        return sendJson(res, 200, await inspectProg(id, {}));
      } catch (err) {
        throw new HttpError(upstreamStatus(err), err.message);
      }
    },

    "/api/policy": async (req, res, url) => {
      requireMethod(req, ["POST"]);
      assertNoClientRpc(url.searchParams);
      const body = await readJsonBody(req, BODY_LIMITS.policy);
      assertNoClientRpc(body);
      const hasPolicy = Object.hasOwn(body, "policy") && body.policy !== undefined && body.policy !== null;
      const hasPreset = Object.hasOwn(body, "preset") && body.preset !== undefined && body.preset !== null;
      if (hasPolicy && hasPreset) {
        throw new HttpError(400, 'Provide either "policy" or "preset", not both');
      }
      if (!hasPolicy && !hasPreset) {
        throw new HttpError(400, 'Body must include either "policy" (object) or "preset" (string)');
      }

      let policy;
      let presetUsed = null;
      if (hasPreset) {
        if (typeof body.preset !== "string" || !Object.hasOwn(POLICY_PRESETS, body.preset)) {
          throw new HttpError(
            400,
            `Unknown policy preset "${safePreview(body.preset, 64)}". Valid presets: ${POLICY_PRESET_NAMES.join(", ")}`
          );
        }
        presetUsed = body.preset;
        policy = parsePolicyObject(getPolicyPreset(body.preset));
      } else {
        policy = validateHttpPolicyObject(body.policy);
      }

      const hasReport = Object.hasOwn(body, "report") && body.report !== undefined && body.report !== null;
      const hasMint = Object.hasOwn(body, "mint") && body.mint !== undefined && body.mint !== null;
      if (hasReport === hasMint) {
        throw new HttpError(400, 'Body must include exactly one of "report" (offline) or "mint" (live)');
      }

      let report;
      if (hasReport) {
        const r = body.report;
        const validShape =
          typeof r === "object" && !Array.isArray(r) && r.mint && typeof r.mint === "object" && !Array.isArray(r.mint) && r.risk && typeof r.risk === "object" && !Array.isArray(r.risk);
        if (!validShape) throw new HttpError(400, '"report" must be a SolScope JSON report (with "mint" and "risk")');
        report = r;
      } else {
        if (typeof body.mint !== "string" || !isValidMintInput(body.mint)) {
          throw new HttpError(400, invalidMintMessage(body.mint));
        }
        if (body.quotes !== undefined && typeof body.quotes !== "boolean") {
          throw new HttpError(400, "quotes must be a boolean");
        }
        try {
          report = await inspect(body.mint, { enableLiveQuotes: body.quotes !== false });
        } catch (err) {
          throw new HttpError(upstreamStatus(err), err.message);
        }
      }

      const result = evaluatePolicy(report, policy);
      const payload = { source: hasReport ? "report" : "live", mint: getMintAddress(report), policy, result };
      if (presetUsed) payload.preset = presetUsed;
      if (body.format === "markdown" || body.format === "md") payload.markdown = formatMarkdownReport(report, result);
      if (body.format === "sarif") payload.sarif = formatSarifReport(report, result);
      if (body.format === "annotations") payload.annotations = formatAnnotationsReport(report, result);
      return sendJson(res, 200, payload);
    }
  };

  const isAllowedLocalHost = (hostHdr) => {
    if (!hostHdr) return true;
    const h = String(hostHdr).trim().toLowerCase();
    return /^(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/.test(h);
  };
  const LIVE_SEC_HEADERS = {
    "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; object-src 'none'; form-action 'self'; connect-src 'self' https://solana-rpc.publicnode.com https://api.mainnet-beta.solana.com https://api.dexscreener.com https://api.rugcheck.xyz https://lite-api.jup.ag https://tokens.jup.ag https://pro-api.solscan.io; frame-ancestors 'none'; base-uri 'none'",
    "X-Frame-Options": "DENY",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer"
  };

  const server = createServer(async (req, res) => {
    try {
      if (!isAllowedLocalHost(req.headers?.host)) {
        return sendJson(res, 403, { error: "Forbidden Host header (local loopback only)" });
      }
      let url;
      try {
        url = new URL(req.url || "/", "http://localhost");
      } catch {
        throw new HttpError(400, "Malformed request URL");
      }
      const pathname = url.pathname;

      // Cross-origin / cross-site CSRF & paid-quota-burn guard on all /api/* routes (except public SVG badges)
      if (pathname.startsWith("/api/") && !pathname.startsWith("/api/badge/")) {
        const hasOriginHeader = Object.prototype.hasOwnProperty.call(req.headers || {}, "origin");
        const origin = hasOriginHeader ? String(req.headers.origin ?? "").trim() : null;
        const fetchSite = String(req.headers?.["sec-fetch-site"] || "").toLowerCase();
        const isLoopbackOrigin = !hasOriginHeader || (origin.length > 0 && /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/i.test(origin));
        if (!isLoopbackOrigin || fetchSite === "cross-site") {
          return sendJson(res, 403, { error: "Cross-origin requests to local /api/* routes are forbidden" });
        }
      }

      if (pathname.startsWith("/api/badge/") && pathname.endsWith(".svg")) {
        if (req.method !== "GET" && req.method !== "HEAD") {
          res.setHeader("Allow", "GET, HEAD");
          return sendJson(res, 405, { error: "Method Not Allowed" });
        }
        let rawMint = "";
        try {
          rawMint = decodeURIComponent(pathname.slice("/api/badge/".length, -".svg".length)).trim();
        } catch {
          const errSvg = renderRiskBadgeSvg({ symbol: "INVALID", score: 100, band: "ERROR", version: VERSION });
          res.writeHead(400, { "Content-Type": "image/svg+xml; charset=utf-8", "Content-Security-Policy": "default-src 'none'; sandbox", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
          return res.end(req.method === "HEAD" ? "" : errSvg);
        }
        if (!isValidMintInput(rawMint)) {
          const errSvg = renderRiskBadgeSvg({ symbol: "INVALID", score: 100, band: "ERROR", version: VERSION });
          res.writeHead(400, { "Content-Type": "image/svg+xml; charset=utf-8", "Content-Security-Policy": "default-src 'none'; sandbox", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
          return res.end(req.method === "HEAD" ? "" : errSvg);
        }
        try {
          const report = await inspect(rawMint, { enableLiveQuotes: false });
          const symbol = report.identity?.symbol || report.mint?.symbol || rawMint.slice(0, 6);
          const score = report.risk?.score ?? 0;
          const band = report.risk?.tier || report.risk?.band || "UNKNOWN";
          const svg = renderRiskBadgeSvg({ symbol, score, band, version: VERSION });
          res.writeHead(200, { "Content-Type": "image/svg+xml; charset=utf-8", "Content-Security-Policy": "default-src 'none'; sandbox", "Cache-Control": "public, max-age=120", "X-Content-Type-Options": "nosniff" });
          return res.end(req.method === "HEAD" ? "" : svg);
        } catch {
          const errSvg = renderRiskBadgeSvg({ symbol: rawMint.slice(0, 8), score: 0, band: "UNAVAILABLE", version: VERSION });
          res.writeHead(502, { "Content-Type": "image/svg+xml; charset=utf-8", "Content-Security-Policy": "default-src 'none'; sandbox", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
          return res.end(req.method === "HEAD" ? "" : errSvg);
        }
      }

      if (Object.hasOwn(routes, pathname)) {
        return await routes[pathname](req, res, url);
      }
      const isStaticReadMethod = req.method === "GET" || req.method === "HEAD";
      if (pathname === "/" || pathname === "/index.html") {
        if (!isStaticReadMethod) return sendJson(res, 405, { error: "Method Not Allowed (use GET or HEAD)" }, { Allow: "GET, HEAD" });
        res.writeHead(302, { Location: `/live/${url.search}`, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer" });
        return res.end();
      }
      if (pathname === "/legacy" || pathname === "/legacy/" || pathname === "/legacy/index.html") {
        if (!isStaticReadMethod) return sendJson(res, 405, { error: "Method Not Allowed (use GET or HEAD)" }, { Allow: "GET, HEAD" });
        return await serveStatic(res, "index.html");
      }
      if (pathname === "/styles.css" || pathname === "/app.js" || pathname === "/legacy/styles.css" || pathname === "/legacy/app.js") {
        if (!isStaticReadMethod) return sendJson(res, 405, { error: "Method Not Allowed (use GET or HEAD)" }, { Allow: "GET, HEAD" });
        return await serveStatic(res, pathname.endsWith("styles.css") ? "styles.css" : "app.js");
      }
      if (pathname === "/live") {
        if (!isStaticReadMethod) return sendJson(res, 405, { error: "Method Not Allowed (use GET or HEAD)" }, { Allow: "GET, HEAD" });
        res.writeHead(302, { Location: `/live/${url.search}`, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer" });
        return res.end();
      }
      const rootMetaMap = {
        "/robots.txt": "robots.txt",
        "/sitemap.xml": "sitemap.xml",
        "/.well-known/security.txt": ".well-known/security.txt"
      };
      const liveName = pathname === "/live/"
        ? "index.html"
        : pathname.startsWith("/live/")
          ? pathname.slice("/live/".length)
          : (Object.hasOwn(rootMetaMap, pathname) ? rootMetaMap[pathname] : null);
      if (liveName !== null && LIVE_STATIC_FILES.includes(liveName)) {
        if (!isStaticReadMethod) return sendJson(res, 405, { error: "Method Not Allowed (use GET or HEAD)" }, { Allow: "GET, HEAD" });
        const fname = liveName;
        const fpath = resolve(DOCS_DIR, fname);
        const body = await readFile(fpath);
        const ext = extname(fname);
        const cacheCtrl = ext === ".woff2" ? "public, max-age=31536000, immutable" : "no-store";
        res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream", "Cache-Control": cacheCtrl, ...LIVE_SEC_HEADERS });
        return res.end(req.method === "HEAD" ? "" : body);
      }

      res.writeHead(404, PLAIN_ERROR_SECURITY_HEADERS);
      res.end("Not Found");
    } catch (err) {
      if (err instanceof HttpError) {
        return sendJson(res, err.status, { error: err.message }, err.headers);
      }
      if (err instanceof PolicyValidationError || err instanceof BatchInputError) {
        return sendJson(res, 400, { error: err.message });
      }
      sendJson(res, 500, { error: "Internal Server Error" });
    }
  });

  server.headersTimeout = 10_000;
  server.requestTimeout = 30_000;
  return server;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const host = process.env.HOST || "127.0.0.1";
  const preferredPort = Number(process.env.PORT || 8797);
  const server = createSolScopeServer();

  const listenWithFallback = (port, remaining = 10) => {
    server.once("error", (err) => {
      if (err.code === "EADDRINUSE" && remaining > 0) {
        listenWithFallback(port + 1, remaining - 1);
      } else {
        console.error(`Failed to bind server on ${host}:${port}:`, err.message);
        process.exit(1);
      }
    });
    server.listen(port, host, () => {
      console.log(`SolScope v${VERSION} Dashboard running at http://${host}:${port}`);
      console.log(`Live v${VERSION} Firewall UI: http://${host}:${port}/live/`);
      console.log(`API: http://${host}:${port}/api/inspect?mint=RAY  |  Scanner: /api/scan  |  Bundle: /api/audit-bundle?mint=SOLC&mock=1`);
      console.log("Zero API keys required (optional SOLSCAN_API_KEY enables Pro API v2 hybrid enrichment).");
    });
  };

  listenWithFallback(preferredPort);
}
