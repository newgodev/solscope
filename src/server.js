// Zero-dependency local HTTP server for SolScope Dashboard + JSON API.
// Default: http://127.0.0.1:8797
//
// Hardening (v0.2.0):
//  - clients can never choose the RPC URL (SSRF) — only the SOLANA_RPC_URL server env can
//  - request bodies are capped while streaming (413) and must be application/json
//  - every mint / program parameter is Base58-validated before any outbound request
//  - static files are confined to PUBLIC_DIR and served with a strict Content-Security-Policy

import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { isValidSolanaAddress } from "./base58.js";
import { BatchInputError, compareReports, isValidMintInput, MAX_BATCH_MINTS, runBatch } from "./compare-engine.js";
import { inspectToken } from "./inspector.js";
import { evaluateLazorKitGuard } from "./lazorkit-guard.js";
import { compactReportForMcp } from "./mcp-server.js";
import { buildMicroscopeAlert } from "./microscope-adapter.js";
import {
  evaluatePolicy,
  formatAnnotationsReport,
  formatMarkdownReport,
  formatSarifReport,
  getPolicyPreset,
  listPolicyPresets,
  parsePolicyObject,
  POLICY_PRESET_NAMES,
  POLICY_PRESETS,
  PolicyValidationError
} from "./policy-engine.js";
import { PRESETS } from "./presets.js";
import { inspectProgram } from "./program-inspector.js";
import { getMintAddress } from "./report-utils.js";
import { renderRiskBadgeSvg } from "./lp-verifier.js";
import { VERSION } from "./version.js";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const PUBLIC_DIR = resolve(__dirname, "..", "public");

export const BODY_LIMITS = Object.freeze({ batch: 16 * 1024, policy: 256 * 1024 });
// After rejecting an oversized upload we discard (never buffer) up to this many further bytes so the
// client can still read the 413, then the socket is cut.
const MAX_DISCARD_BYTES = 1024 * 1024;

const RPC_DISABLED_MESSAGE = "Custom RPC URL is disabled on HTTP routes; set SOLANA_RPC_URL server env instead";

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png"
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

async function serveStatic(res, relPath) {
  const safePath = resolvePublicPath(relPath);
  if (!safePath) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }
  try {
    const data = await readFile(safePath);
    const mime = MIME_TYPES[extname(safePath)] || "application/octet-stream";
    res.writeHead(200, { "Content-Type": mime, ...STATIC_SECURITY_HEADERS });
    res.end(data);
  } catch {
    res.writeHead(404);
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

/**
 * Read and parse a JSON request body with a hard byte cap enforced while streaming.
 * Rejects with HttpError 413 as soon as the declared or received size exceeds `limitBytes`
 * (buffering stops immediately), 415 for a non-JSON content type, and 400 for malformed JSON.
 */
export function readJsonBody(req, limitBytes) {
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

function invalidMintMessage(value) {
  return `Invalid Solana mint address or preset symbol: "${String(value).slice(0, 64)}"`;
}

function upstreamStatus(err) {
  const msg = String(err?.message || "");
  return msg.includes("Invalid Solana") || msg.includes("not found") || msg.includes("not SPL Token") ? 400 : 502;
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
 * Create the SolScope HTTP server. `overrides` lets tests inject offline `inspectToken` / `inspectProgram` stubs.
 * @param {{ inspectToken?: Function, inspectProgram?: Function }} [overrides]
 */
export function createSolScopeServer(overrides = {}) {
  const inspect = overrides.inspectToken || inspectToken;
  const inspectProg = overrides.inspectProgram || inspectProgram;

  const routes = {
    "/api/health": async (req, res) =>
      sendJson(res, 200, {
        ok: true,
        service: "solscope",
        version: VERSION,
        network: "solana-mainnet-beta",
        zeroApiKey: true,
        timestamp: new Date().toISOString()
      }),

    "/api/brief": async (req, res, url) => {
      requireMethod(req, ["GET", "HEAD"]);
      assertNoClientRpc(url.searchParams);
      const mint = url.searchParams.get("mint") || "";
      if (!mint.trim()) throw new HttpError(400, "Missing ?mint=<address-or-symbol> query parameter");
      if (!isValidMintInput(mint)) throw new HttpError(400, invalidMintMessage(mint));
      const tradeUsd = Number(url.searchParams.get("amountUsd") || 1000);
      try {
        const report = await inspect(mint, { enableLiveQuotes: url.searchParams.get("quotes") !== "0" });
        return sendJson(res, 200, compactReportForMcp(report, tradeUsd));
      } catch (err) {
        throw new HttpError(upstreamStatus(err), err.message);
      }
    },

    "/api/lazorkit-guard": async (req, res, url) => {
      requireMethod(req, ["GET", "HEAD"]);
      assertNoClientRpc(url.searchParams);
      const mint = url.searchParams.get("mint") || "";
      if (!mint.trim()) throw new HttpError(400, "Missing ?mint=<address-or-symbol> query parameter");
      if (!isValidMintInput(mint)) throw new HttpError(400, invalidMintMessage(mint));
      const amountUsd = Number(url.searchParams.get("amountUsd") || 1000);
      const action = url.searchParams.get("action") || "swap";
      const preset = url.searchParams.get("preset") || "agent-wallet";
      try {
        const report = await inspect(mint, { enableLiveQuotes: url.searchParams.get("quotes") !== "0" });
        return sendJson(res, 200, evaluateLazorKitGuard(report, { amountUsd, action, preset }));
      } catch (err) {
        throw new HttpError(upstreamStatus(err), err.message);
      }
    },

    "/api/microscope": async (req, res, url) => {
      requireMethod(req, ["GET", "HEAD"]);
      assertNoClientRpc(url.searchParams);
      const mint = url.searchParams.get("mint") || "";
      if (!mint.trim()) throw new HttpError(400, "Missing ?mint=<address-or-symbol> query parameter");
      if (!isValidMintInput(mint)) throw new HttpError(400, invalidMintMessage(mint));
      try {
        const report = await inspect(mint, { enableLiveQuotes: url.searchParams.get("quotes") !== "0" });
        return sendJson(res, 200, buildMicroscopeAlert(report));
      } catch (err) {
        throw new HttpError(upstreamStatus(err), err.message);
      }
    },

    "/api/presets": async (req, res) => sendJson(res, 200, { presets: PRESETS }),

    "/api/policy-presets": async (req, res) => {
      requireMethod(req, ["GET", "HEAD"]);
      return sendJson(res, 200, { presets: listPolicyPresets() });
    },

    "/api/inspect": async (req, res, url) => {
      const mint = url.searchParams.get("mint") || "";
      if (!mint.trim()) {
        throw new HttpError(400, "Missing ?mint=<address-or-symbol> query parameter");
      }
      assertNoClientRpc(url.searchParams);
      if (!isValidMintInput(mint)) throw new HttpError(400, invalidMintMessage(mint));
      const fresh = url.searchParams.get("fresh") === "1";
      const enableLiveQuotes = url.searchParams.get("quotes") !== "0";
      try {
        return sendJson(res, 200, await inspect(mint, { fresh, enableLiveQuotes }));
      } catch (err) {
        throw new HttpError(upstreamStatus(err), err.message);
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
      const policy = parsePolicyObject(body.policy);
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
            `Unknown policy preset "${String(body.preset).slice(0, 64)}". Valid presets: ${POLICY_PRESET_NAMES.join(", ")}`
          );
        }
        presetUsed = body.preset;
        policy = parsePolicyObject(getPolicyPreset(body.preset));
      } else {
        const rawPol = body.policy;
        const proto = rawPol && typeof rawPol === "object" ? Object.getPrototypeOf(rawPol) : null;
        if (
          rawPol === null ||
          typeof rawPol !== "object" ||
          Array.isArray(rawPol) ||
          (proto !== null && proto !== Object.prototype)
        ) {
          throw new HttpError(400, 'Body must include "policy": a plain JSON object');
        }
        policy = parsePolicyObject(rawPol);
      }

      const hasReport = Object.hasOwn(body, "report") && body.report !== undefined && body.report !== null;
      const hasMint = Object.hasOwn(body, "mint") && body.mint !== undefined && body.mint !== null;
      if (hasReport === hasMint) {
        throw new HttpError(400, 'Body must include exactly one of "report" (offline) or "mint" (live)');
      }

      let report;
      if (hasReport) {
        // Offline evaluation: zero outbound requests.
        const r = body.report;
        const validShape =
          typeof r === "object" && !Array.isArray(r) && r.mint && typeof r.mint === "object" && r.risk && typeof r.risk === "object";
        if (!validShape) throw new HttpError(400, '"report" must be a SolScope JSON report (with "mint" and "risk")');
        report = r;
      } else {
        if (typeof body.mint !== "string" || !isValidMintInput(body.mint)) {
          throw new HttpError(400, invalidMintMessage(body.mint));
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

  const server = createServer(async (req, res) => {
    try {
      // Fixed base: the Host header is attacker-controlled and must never influence URL parsing.
      const url = new URL(req.url || "/", "http://localhost");
      const pathname = url.pathname;


      if (pathname.startsWith("/api/badge/") && pathname.endsWith(".svg")) {
        if (req.method !== "GET" && req.method !== "HEAD") {
          return sendJson(res, 405, { error: "Method Not Allowed" });
        }
        const rawMint = decodeURIComponent(pathname.slice("/api/badge/".length, -".svg".length)).trim();
        if (!isValidMintInput(rawMint)) {
          const errSvg = renderRiskBadgeSvg({ symbol: "INVALID", score: 100, band: "ERROR", version: VERSION });
          res.writeHead(400, { "Content-Type": "image/svg+xml; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
          return res.end(req.method === "HEAD" ? "" : errSvg);
        }
        try {
          const report = await inspectToken(rawMint, { rpcUrl: defaultRpcUrl });
          const symbol = report.mint?.symbol || report.mint?.name || rawMint.slice(0, 6);
          const score = report.risk?.score ?? 0;
          const band = report.risk?.band || "UNKNOWN";
          const svg = renderRiskBadgeSvg({ symbol, score, band, version: VERSION });
          res.writeHead(200, { "Content-Type": "image/svg+xml; charset=utf-8", "Cache-Control": "public, max-age=120", "X-Content-Type-Options": "nosniff" });
          return res.end(req.method === "HEAD" ? "" : svg);
        } catch (err) {
          const errSvg = renderRiskBadgeSvg({ symbol: rawMint.slice(0, 8), score: 0, band: "UNAVAILABLE", version: VERSION });
          res.writeHead(502, { "Content-Type": "image/svg+xml; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
          return res.end(req.method === "HEAD" ? "" : errSvg);
        }
      }

      if (Object.hasOwn(routes, pathname)) {
        return await routes[pathname](req, res, url);
      }
      if (pathname === "/" || pathname === "/index.html") {
        return await serveStatic(res, "index.html");
      }
      if (pathname === "/styles.css" || pathname === "/app.js") {
        return await serveStatic(res, pathname.slice(1));
      }

      res.writeHead(404);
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

  // Bound how long a client may take to deliver headers / a full request (slowloris protection).
  server.headersTimeout = 10_000;
  server.requestTimeout = 30_000;
  return server;
}

// Start directly when executed as main module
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
      console.log(`SolScope Dashboard running at http://${host}:${port}`);
      console.log(`API: http://${host}:${port}/api/inspect?mint=RAY`);
      console.log("Zero API keys required. Press Ctrl+C to stop.");
    });
  };

  listenWithFallback(preferredPort);
}
