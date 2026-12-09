// Zero-dependency local HTTP server for SolScope Dashboard + JSON API.
// Default: http://127.0.0.1:8787

import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { inspectToken } from "./inspector.js";
import { PRESETS } from "./presets.js";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const PUBLIC_DIR = resolve(__dirname, "..", "public");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png"
};

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  });
  res.end(body);
}

async function serveStatic(res, relPath) {
  const safePath = resolve(PUBLIC_DIR, relPath);
  if (!safePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }
  try {
    const data = await readFile(safePath);
    const mime = MIME_TYPES[extname(safePath)] || "application/octet-stream";
    res.writeHead(200, {
      "Content-Type": mime,
      "X-Content-Type-Options": "nosniff"
    });
    res.end(data);
  } catch {
    res.writeHead(404);
    res.end("Not Found");
  }
}

export function createSolScopeServer() {
  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url || "/", `http://${req.headers.host || "127.0.0.1"}`);
      const pathname = url.pathname;

      if (pathname === "/api/health") {
        return sendJson(res, 200, {
          ok: true,
          service: "solscope",
          version: "0.1.0",
          network: "solana-mainnet-beta",
          zeroApiKey: true,
          timestamp: new Date().toISOString()
        });
      }

      if (pathname === "/api/presets") {
        return sendJson(res, 200, { presets: PRESETS });
      }

      if (pathname === "/api/inspect") {
        const mint = url.searchParams.get("mint") || "";
        if (!mint.trim()) {
          return sendJson(res, 400, { error: "Missing ?mint=<address-or-symbol> query parameter" });
        }
        const fresh = url.searchParams.get("fresh") === "1";
        const enableLiveQuotes = url.searchParams.get("quotes") !== "0";
        const rpcUrl = url.searchParams.get("rpc") || undefined;

        try {
          const report = await inspectToken(mint, { fresh, enableLiveQuotes, rpcUrl });
          return sendJson(res, 200, report);
        } catch (err) {
          const isBadInput = err.message.includes("Invalid Solana") || err.message.includes("not found") || err.message.includes("not SPL Token");
          return sendJson(res, isBadInput ? 400 : 502, { error: err.message });
        }
      }

      if (pathname === "/" || pathname === "/index.html") {
        return serveStatic(res, "index.html");
      }
      if (pathname === "/styles.css" || pathname === "/app.js") {
        return serveStatic(res, pathname.slice(1));
      }

      res.writeHead(404);
      res.end("Not Found");
    } catch (err) {
      sendJson(res, 500, { error: err.message || "Internal Server Error" });
    }
  });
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
