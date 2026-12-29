// Resilient multi-RPC Solana JSON-RPC client with 429 Retry-After backoff,
// endpoint failover, and custom SOLANA_RPC_URL support (zero API keys required).

import dns from "node:dns/promises";
import { encodeBase58 } from "./base58.js";

const NATIVE_FETCH = globalThis.fetch;

export const DEFAULT_PUBLIC_RPCS = [
  "https://solana-rpc.publicnode.com",
  "https://api.mainnet-beta.solana.com"
];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const SECRET_PATH_SEGMENT_RE = /^[A-Za-z0-9_\-.:%~]{16,}$/;
const STATIC_RPC_PATH_RE = /^(v[0-9]+|rpc|mainnet|devnet|testnet|solana|jsonrpc|graphql)$/i;

function isSecretPathSegment(seg) {
  return SECRET_PATH_SEGMENT_RE.test(seg) && !STATIC_RPC_PATH_RE.test(seg);
}

/**
 * v2.0.0 — Strictly redact API keys / query tokens / bare query secrets / basic-auth credentials from any RPC URL
 * before it is printed in telemetry, JSON reports, audit bundles, or error messages (1:1 parity with docs/audit-bundle.js).
 */
export function redactRpcUrl(rawUrl) {
  const raw = String(rawUrl ?? "").trim();
  if (!raw) return "";
  if (raw.startsWith("mock://")) return raw;
  let u;
  try {
    u = new URL(raw);
  } catch {
    return "invalid-rpc-url(REDACTED)";
  }
  const hasCreds = Boolean(u.username || u.password);
  const segs = u.pathname.split("/").map((seg) => (isSecretPathSegment(seg) ? "REDACTED" : seg));
  const pathChanged = segs.join("/") !== u.pathname;
  const qParts = [];
  const seenQ = new Set();
  for (const [k, v] of u.searchParams.entries()) {
    const isBare = v === "" || k.length >= 16;
    const part = isBare ? "REDACTED" : `${encodeURIComponent(k)}=REDACTED`;
    if (!seenQ.has(part)) {
      seenQ.add(part);
      qParts.push(part);
    }
  }
  if (!hasCreds && !pathChanged && qParts.length === 0 && !u.hash) return raw;
  const query = qParts.length > 0 ? `?${qParts.join("&")}` : "";
  return `${u.protocol}//${hasCreds ? "REDACTED@" : ""}${u.host}${segs.join("/")}${query}`;
}

/**
 * v1.4.0 — Provider hint derived ONLY from the hostname (never from secrets):
 * "FluxRPC" | "Helius" | "Solana Public RPC" | "Custom RPC" | "Offline Fixture".
 */
export function detectRpcProvider(rawUrl) {
  const raw = String(rawUrl ?? "").trim();
  if (!raw) return "Solana Public RPC";
  if (raw.startsWith("mock://")) return "Offline Fixture";
  let host = "";
  try {
    host = new URL(raw).hostname.toLowerCase();
  } catch {
    return "Custom RPC";
  }
  if (host === "fluxrpc.com" || host.endsWith(".fluxrpc.com") || host.includes("fluxrpc") || host.includes("fluxbeam")) return "FluxRPC";
  if (host.includes("helius")) return "Helius";
  if (host === "api.mainnet-beta.solana.com" || host.endsWith(".publicnode.com") || host === "solana-rpc.publicnode.com") return "Solana Public RPC";
  return "Custom RPC";
}

/** v1.4.0 — Telemetry-safe RPC descriptor: { provider, endpoint (redacted), isCustom }. Never contains a secret. */
export function describeRpcEndpoint(rawUrl) {
  const provider = detectRpcProvider(rawUrl);
  return {
    provider,
    endpoint: redactRpcUrl(rawUrl),
    isCustom: provider !== "Solana Public RPC" && provider !== "Offline Fixture"
  };
}

function redactSecretsInText(text, endpoint) {
  let out = String(text ?? "");
  const red = redactRpcUrl(endpoint);
  if (endpoint && red !== endpoint) out = out.split(endpoint).join(red);
  const scrubToken = (tok, minLen) => {
    if (!tok || tok.length < minLen) return;
    out = out.split(tok).join("REDACTED");
    try {
      const dec = decodeURIComponent(tok);
      if (dec && dec !== tok && dec.length >= minLen) out = out.split(dec).join("REDACTED");
    } catch {}
  };
  try {
    const u = new URL(String(endpoint || ""));
    scrubToken(u.username, 4);
    scrubToken(u.password, 4);
    if (u.hash && u.hash.length > 1) scrubToken(u.hash.slice(1), 5);
    for (const [k, val] of u.searchParams.entries()) {
      if (val) scrubToken(val, 6);
      if (val === "" || k.length >= 16) scrubToken(k, 6);
    }
    for (const seg of u.pathname.split("/").filter(Boolean)) {
      if (isSecretPathSegment(seg)) scrubToken(seg, 16);
    }
  } catch {}
  return out;
}

export function getRpcEndpoints(customRpcUrl, opts = {}) {
  const urls = [];
  const cleanCustom = typeof customRpcUrl === "string" ? customRpcUrl.trim() : "";
  const envRpc = process.env.SOLANA_RPC_URL?.trim();
  const explicitFallbackOpt = opts && typeof opts === "object" && opts.allowPublicFallback !== undefined;
  // T#084: Pin explicit customRpcUrl unless caller opts in (preserving NR-08 test), while letting SOLANA_RPC_URL (e.g. FluxRPC) cleanly fail over to public RPCs unless allowPublicFallback === false.
  const allowFallbackForCustom = explicitFallbackOpt ? Boolean(opts.allowPublicFallback) : false;
  const allowFallbackForEnv = explicitFallbackOpt ? Boolean(opts.allowPublicFallback) : true;
  if (cleanCustom) {
    urls.push(cleanCustom);
    if (!allowFallbackForCustom) return urls;
  }
  if (envRpc && !urls.includes(envRpc)) {
    urls.push(envRpc);
    if (!allowFallbackForEnv) return urls;
  }
  for (const u of DEFAULT_PUBLIC_RPCS) {
    if (!urls.includes(u)) urls.push(u);
  }
  return urls;
}

/**
 * Execute a Solana JSON-RPC call with multi-endpoint failover and bounded backoff.
 * @param {string} method
 * @param {Array<any>} params
 * @param {{ rpcUrl?: string, timeoutMs?: number, maxRetriesPerEndpoint?: number, skipBlockedMethods?: boolean }} [opts]
 */
function parseIpv6Hextets(raw) {
  let addr = raw;
  const zoneIdx = addr.indexOf("%");
  if (zoneIdx !== -1) addr = addr.slice(0, zoneIdx);
  if (addr.includes(".")) {
    const lastColon = addr.lastIndexOf(":");
    if (lastColon === -1) return null;
    const v4Parts = addr.slice(lastColon + 1).split(".");
    if (v4Parts.length !== 4 || !v4Parts.every((p) => /^\d{1,3}$/.test(p))) return null;
    const octs = v4Parts.map((p) => Number(p));
    if (octs.some((o) => o < 0 || o > 255)) return null;
    addr = `${addr.slice(0, lastColon)}:${((octs[0] << 8) | octs[1]).toString(16)}:${((octs[2] << 8) | octs[3]).toString(16)}`;
  }
  const halves = addr.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  if (halves.length === 1 && left.length !== 8) return null;
  const missing = 8 - (left.length + right.length);
  if (missing < 0 || (halves.length === 2 && missing < 1)) return null;
  const groups = halves.length === 2 ? [...left, ...Array(missing).fill("0"), ...right] : left;
  if (groups.length !== 8) return null;
  const out = [];
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    out.push(parseInt(g, 16));
  }
  return out;
}

function isLoopbackHost(hostname) {
  const h = String(hostname || "").toLowerCase().replace(/^\[|\]$/g, "").replace(/\.+$/, "");
  return h === "localhost" || h === "127.0.0.1" || h === "::1";
}

function isIpLiteral(hostname) {
  const h = String(hostname || "").toLowerCase().replace(/^\[|\]$/g, "");
  return h.includes(":") || /^\d+\.\d+\.\d+\.\d+$/.test(h);
}

function isBlockedPrivateHost(hostname) {
  const h = String(hostname || "").toLowerCase().replace(/^\[|\]$/g, "").replace(/\.+$/, "");
  if (
    !h || h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") ||
    h === "metadata" || h === "metadata.goog" || h === "metadata.google.internal" || h.endsWith(".internal")
  ) return true;
  if (h.includes(":")) {
    const hextets = parseIpv6Hextets(h);
    if (!hextets) return true;
    const [h0, h1, h2, h3, h4, h5] = hextets;
    if (h0 === 0 && h1 === 0 && h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0) return true;
    if (h0 === 0 && h1 === 0 && h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0xffff) return true;
    if (h0 === 0 && h1 === 0 && h2 === 0 && h3 === 0 && h4 === 0xffff && h5 === 0) return true;
    if (h0 === 0x0064 && h1 === 0xff9b && h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0) return true;
    if (h0 === 0x0064 && h1 === 0xff9b && h2 === 0x0001) return true;
    if (h0 === 0x0100 && h1 === 0 && h2 === 0 && h3 === 0) return true;
    if (h0 === 0x2001 && (h1 & 0xfe00) === 0) return true;
    if (h0 === 0x2001 && h1 === 0x0db8) return true;
    if (h0 === 0x2002) return true;
    if ((h0 & 0xfe00) === 0xfc00) return true;
    if ((h0 & 0xffc0) === 0xfe80) return true;
    if ((h0 & 0xffc0) === 0xfec0) return true;
    if ((h0 & 0xff00) === 0xff00) return true;
    return false;
  }
  if (/^(0x[0-9a-f]+|0[0-7]+|\d+)$/.test(h)) return true;
  const parts = h.split(".");
  if (parts.length === 4 && parts.every((p) => /^(0x[0-9a-f]+|0[0-7]*|\d+)$/.test(p))) {
    const nums = parts.map((p) => (p.startsWith("0x") ? parseInt(p, 16) : p.length > 1 && p.startsWith("0") ? parseInt(p, 8) : parseInt(p, 10)));
    if (nums.some((n) => !Number.isFinite(n) || n < 0 || n > 255)) return true;
    const [a, b, c] = nums;
    if (
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) ||
      (a === 198 && (b === 18 || b === 19)) ||
      (a === 192 && b === 0 && (c === 0 || c === 2)) ||
      (a === 192 && b === 88 && c === 99) ||
      (a === 198 && b === 51 && c === 100) || (a === 203 && b === 0 && c === 113)
    ) return true;
  }
  return false;
}

export function validateRpcEndpointUrl(rawUrl, { allowLocalRpc = false } = {}) {
  const s = String(rawUrl || "").trim();
  if (!s || /[\r\n\0]/.test(s)) throw new Error("Invalid RPC URL (empty or control characters)");
  let u;
  try { u = new URL(s); } catch { throw new Error("Invalid RPC URL syntax"); }
  const loopbackOk = Boolean(allowLocalRpc) && isLoopbackHost(u.hostname);
  if (u.protocol !== "https:" && !(loopbackOk && u.protocol === "http:")) {
    throw new Error(`Unsupported RPC URL protocol "${u.protocol}" (https required)`);
  }
  if (!loopbackOk && isBlockedPrivateHost(u.hostname)) {
    throw new Error(`Blocked private/loopback RPC host "${u.hostname}"`);
  }
  return u.toString();
}

export async function rpcCall(method, params, opts = {}) {
  const cleanCustom = typeof opts.rpcUrl === "string" ? opts.rpcUrl.trim() : "";
  if (cleanCustom) {
    try {
      validateRpcEndpointUrl(cleanCustom, { allowLocalRpc: Boolean(opts.allowLocalRpc) });
    } catch (err) {
      return {
        ok: false,
        result: null,
        error: err.message,
        endpoint: redactRpcUrl(cleanCustom),
        latencyMs: 0,
        attempts: [{ endpoint: redactRpcUrl(cleanCustom), ok: false, error: err.message }]
      };
    }
  }
  // T#084: When custom RPC (SOLANA_RPC_URL / FluxRPC / opts.rpcUrl) is used and allowPublicFallback is not explicitly false,
  // allow clean failover to public RPC endpoints on transport failure / HTTP 5xx / HTTP 429 (never bypassing SSRF/private-IP blocks!).
  const explicitAllowPublic = opts.allowPublicFallback;
  const allowTransportFailover = explicitAllowPublic !== false;
  const rawEndpoints = getRpcEndpoints(cleanCustom || undefined, {
    allowPublicFallback: cleanCustom ? allowTransportFailover : (explicitAllowPublic !== false)
  });
  const endpoints = [];
  const attempts = [];
  for (const ep of rawEndpoints) {
    try {
      endpoints.push(validateRpcEndpointUrl(ep, { allowLocalRpc: Boolean(opts.allowLocalRpc) }));
    } catch (err) {
      attempts.push({ endpoint: redactRpcUrl(ep), ok: false, error: err.message });
      if (rawEndpoints.length === 1 || ep === cleanCustom) {
        return { ok: false, result: null, error: err.message, endpoint: redactRpcUrl(ep), latencyMs: 0, attempts };
      }
    }
  }
  const timeoutMs = opts.timeoutMs ?? 8000;
  const maxRetries = opts.maxRetriesPerEndpoint ?? 1;
  const primaryEndpoint = endpoints[0] || null;
  let abortFailoverOnPrimary = false;

  for (let epIdx = 0; epIdx < endpoints.length; epIdx++) {
    if (abortFailoverOnPrimary && epIdx > 0) break;
    const endpoint = endpoints[epIdx];
    // PublicNode explicitly blocks getTokenLargestAccounts with -32602; skip to avoid wasted round-trip
    let epHostname = "";
    try { epHostname = new URL(endpoint).hostname.toLowerCase(); } catch {}
    const isPublicNodeHost = epHostname === "publicnode.com" || epHostname.endsWith(".publicnode.com");
    if (
      opts.skipBlockedMethods !== false &&
      method === "getTokenLargestAccounts" &&
      isPublicNodeHost
    ) {
      attempts.push({
        endpoint: redactRpcUrl(endpoint),
        ok: false,
        status: 403,
        error: "Skipped: PublicNode blocks getTokenLargestAccounts (-32602)"
      });
      continue;
    }

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      const t0 = Date.now();
      try {
        const parsedEp = new URL(endpoint);
        const shouldCheckDns = globalThis.fetch === NATIVE_FETCH || typeof opts.dnsLookup === "function" || opts.enforceDnsLookup === true;
        if (shouldCheckDns && !(opts.allowLocalRpc && isLoopbackHost(parsedEp.hostname)) && !isIpLiteral(parsedEp.hostname)) {
          const lookupFn = typeof opts.dnsLookup === "function" ? opts.dnsLookup : dns.lookup;
          let resolved;
          try {
            resolved = await Promise.race([
              lookupFn(parsedEp.hostname, { all: true }),
              new Promise((_, rej) => setTimeout(() => rej(new Error("DNS lookup timed out")), Math.min(timeoutMs, 3000)).unref?.())
            ]);
          } catch (dnsErr) {
            const e = new Error(`Blocked RPC host "${parsedEp.hostname}": DNS lookup failed (${dnsErr.message})`);
            e.noRetry = true;
            throw e;
          }
          if (!Array.isArray(resolved) || resolved.length === 0) {
            const e = new Error(`Blocked RPC host "${parsedEp.hostname}": empty DNS resolution`);
            e.noRetry = true;
            throw e;
          }
          if (resolved.some((r) => isBlockedPrivateHost(r.address))) {
            const e = new Error(`Blocked private/loopback DNS resolution for RPC host "${parsedEp.hostname}"`);
            e.noRetry = true;
            e.ssrfBlocked = true;
            throw e;
          }
        }
        const res = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
          redirect: "manual",
          signal: AbortSignal.timeout(timeoutMs)
        });
        if (res.status >= 300 && res.status < 400) {
          res.body?.cancel?.().catch?.(() => {});
          const e = new Error(`RPC HTTP redirect (${res.status}) blocked for egress safety`);
          e.noRetry = true;
          throw e;
        }

        const latencyMs = Date.now() - t0;
        const retryAfterHeader = res.headers.get("retry-after");
        const text = await res.text();
        let json = null;
        try {
          json = JSON.parse(text);
        } catch {
          // non-JSON HTML error page
        }

        if (res.ok && json && !json.error && json.result !== undefined) {
          if (opts.failoverOnNull && json.result === null) {
            attempts.push({
              endpoint: redactRpcUrl(endpoint),
              ok: true,
              status: res.status,
              latencyMs,
              nullResult: true,
              error: "RPC returned null result — failing over to next endpoint"
            });
            break;
          }
          return {
            ok: true,
            result: json.result,
            endpoint: redactRpcUrl(endpoint),
            provider: detectRpcProvider(endpoint),
            failoverUsed: epIdx > 0,
            failedOverFrom: epIdx > 0 && primaryEndpoint ? redactRpcUrl(primaryEndpoint) : null,
            latencyMs,
            attempts
          };
        }

        const errMsg = json?.error?.message || `HTTP ${res.status}: ${redactSecretsInText(text, endpoint).slice(0, 120)}`;
        attempts.push({
          endpoint: redactRpcUrl(endpoint),
          ok: false,
          status: res.status,
          latencyMs,
          retryAfter: retryAfterHeader,
          error: redactSecretsInText(errMsg, endpoint)
        });

        // Respect rate limit backoff only if bounded and retryable (supports both delta-seconds & RFC 9110 HTTP-date)
        if (res.status === 429 && attempt < maxRetries) {
          let retryAfterMs = null;
          if (retryAfterHeader) {
            const num = Number(retryAfterHeader);
            if (Number.isFinite(num) && num >= 0) retryAfterMs = num * 1000;
            else {
              const parsedDate = Date.parse(retryAfterHeader);
              if (Number.isFinite(parsedDate)) retryAfterMs = Math.max(0, parsedDate - Date.now());
            }
          }
          if (retryAfterMs !== null && retryAfterMs > 2000) {
            break;
          }
          await sleep(retryAfterMs !== null ? Math.min(1500, Math.max(200, retryAfterMs)) : Math.min(1500, (attempt + 1) * 600));
          continue;
        }
        // On explicit opts.rpcUrl with implicit fallback, only fail over to public RPCs on 429 or 5xx (never on JSON-RPC application errors like HTTP 200 -32005).
        if (cleanCustom && explicitAllowPublic === undefined && epIdx === 0 && res.status !== 429 && res.status < 500) {
          abortFailoverOnPrimary = true;
        }
        break;
      } catch (err) {
        attempts.push({
          endpoint: redactRpcUrl(endpoint),
          ok: false,
          status: 0,
          latencyMs: Date.now() - t0,
          error: err?.name === "TimeoutError" ? "Request timed out" : redactSecretsInText(err.message, endpoint)
        });
        if (err?.ssrfBlocked) {
          abortFailoverOnPrimary = true;
          break;
        }
        if (err?.noRetry) break;
        if (attempt < maxRetries) {
          await sleep(350);
          continue;
        }
      }
    }
  }

  return {
    ok: false,
    result: null,
    endpoint: null,
    latencyMs: 0,
    attempts,
    error: attempts[attempts.length - 1]?.error || "All RPC endpoints failed"
  };
}

/**
 * Fetch raw base64 SPL / Token-2022 mint account from Solana Mainnet.
 */
export async function fetchMintAccountRaw(mint, opts = {}) {
  const res = await rpcCall("getAccountInfo", [mint, { encoding: "base64" }], {
    timeoutMs: 9000,
    maxRetriesPerEndpoint: 1,
    ...opts
  });
  if (!res.ok) {
    throw new Error(`Solana RPC getAccountInfo failed: ${res.error}`);
  }
  const value = res.result?.value;
  if (!value) {
    throw new Error(`Mint account not found on Solana mainnet: ${mint}`);
  }
  return {
    base64: Array.isArray(value.data) ? value.data[0] : value.data,
    owner: value.owner,
    lamports: value.lamports,
    slot: res.result?.context?.slot ?? null,
    endpoint: res.endpoint,
    provider: res.provider || detectRpcProvider(res.endpoint),
    latencyMs: res.latencyMs
  };
}

/**
 * Fetch any raw base64 account (used by the program inspector). Returns null when the account does not exist.
 */
export async function fetchAccountRaw(address, opts = {}) {
  const accCfg = { encoding: "base64" };
  if (opts && opts.dataSlice !== undefined && opts.dataSlice !== null) {
    const ds = opts.dataSlice;
    if (
      typeof ds !== "object" ||
      Array.isArray(ds) ||
      !Number.isSafeInteger(ds.offset) || ds.offset < 0 ||
      !Number.isSafeInteger(ds.length) || ds.length < 0
    ) {
      throw new TypeError("fetchAccountRaw dataSlice must be an object with non-negative safe integer offset and length");
    }
    accCfg.dataSlice = { offset: ds.offset, length: ds.length };
  }
  const res = await rpcCall("getAccountInfo", [address, accCfg], {
    timeoutMs: 9000,
    maxRetriesPerEndpoint: 1,
    ...opts
  });
  if (!res.ok) {
    throw new Error(`Solana RPC getAccountInfo failed: ${res.error}`);
  }
  const value = res.result?.value;
  if (!value) return null;
  return {
    base64: Array.isArray(value.data) ? value.data[0] : value.data,
    owner: value.owner,
    executable: Boolean(value.executable),
    lamports: value.lamports,
    slot: res.result?.context?.slot ?? null,
    endpoint: res.endpoint,
    latencyMs: res.latencyMs
  };
}

/**
 * Attempt direct Solana RPC getTokenLargestAccounts.
 * Succeeds immediately on private/custom RPCs (SOLANA_RPC_URL), and returns structured
 * diagnostics when public RPCs throttle/block the method so inspector can cleanly fall back.
 */
export async function fetchLargestAccountsRpc(mint, opts = {}) {
  const res = await rpcCall("getTokenLargestAccounts", [mint], {
    timeoutMs: 6000,
    maxRetriesPerEndpoint: 0,
    ...opts
  });
  if (!res.ok) {
    return {
      ok: false,
      accounts: [],
      source: "rpc",
      endpoint: null,
      latencyMs: 0,
      reason: res.error,
      attempts: res.attempts
    };
  }
  return {
    ok: true,
    accounts: res.result?.value || [],
    source: "rpc",
    endpoint: res.endpoint,
    latencyMs: res.latencyMs,
    slot: res.result?.context?.slot ?? null
  };
}

/**
 * Fetch up to 20 raw base64 accounts in a single Solana JSON-RPC getMultipleAccounts round trip.
 */
export async function fetchTokenSupplyRpc(mint, opts = {}) {
  const res = await rpcCall("getTokenSupply", [mint], {
    timeoutMs: 1200,
    maxRetriesPerEndpoint: 0,
    ...opts
  });
  if (!res.ok) {
    return { ok: false, amount: null, decimals: null, endpoint: null, latencyMs: 0, error: res.error };
  }
  const v = res.result?.value || null;
  return {
    ok: Boolean(v && typeof v.amount === "string"),
    amount: v?.amount ?? null,
    decimals: v?.decimals ?? null,
    endpoint: res.endpoint,
    latencyMs: res.latencyMs
  };
}

export async function fetchMultipleAccountsRaw(addresses, opts = {}) {
  if (!Array.isArray(addresses) || addresses.length === 0) {
    return { ok: true, accounts: [], endpoint: null, latencyMs: 0 };
  }
  const slice = addresses.slice(0, 100);
  const res = await rpcCall("getMultipleAccounts", [slice, { encoding: "base64" }], {
    timeoutMs: 9000,
    maxRetriesPerEndpoint: 1,
    ...opts
  });
  if (!res.ok) {
    return { ok: false, accounts: [], endpoint: null, latencyMs: 0, error: res.error };
  }
  const rawList = Array.isArray(res.result?.value) ? res.result.value : [];
  const accounts = rawList.map((val) =>
    val
      ? {
          base64: Array.isArray(val.data) ? val.data[0] : val.data,
          owner: val.owner,
          executable: Boolean(val.executable),
          lamports: val.lamports
        }
      : null
  );
  return { ok: true, accounts, endpoint: res.endpoint, latencyMs: res.latencyMs };
}

/**
 * Fetch the current Solana mainnet epoch number (returns integer number | null; never throws).
 */
export async function fetchEpochInfo(opts = {}) {
  const res = await rpcCall("getEpochInfo", [], {
    timeoutMs: 6000,
    maxRetriesPerEndpoint: 0,
    ...opts
  });
  if (!res.ok) return null;
  const epoch = res.result?.epoch;
  return Number.isInteger(epoch) && epoch >= 0 ? epoch : null;
}

/**
 * Fetch bounded recent transaction signatures for an address (zero API keys required).
 * Never throws; returns structured diagnostics on public RPC rate limits.
 */
export async function fetchSignaturesForAddressRpc(address, { limit = 25, rpcUrl, timeoutMs = 4500 } = {}) {
  const capped = Math.max(1, Math.min(100, Number(limit) || 25));
  const res = await rpcCall("getSignaturesForAddress", [address, { limit: capped }], {
    rpcUrl,
    timeoutMs,
    maxRetriesPerEndpoint: 0
  });
  if (!res.ok) {
    return { ok: false, signatures: [], endpoint: null, latencyMs: 0, error: res.error };
  }
  return {
    ok: true,
    signatures: Array.isArray(res.result) ? res.result : [],
    endpoint: res.endpoint,
    latencyMs: res.latencyMs
  };
}

/**
 * Fetch a single parsed Solana transaction (jsonParsed, v0 compatible) to extract
 * SystemProgram first-SOL funder transfers without paid indexer keys.
 */
export async function fetchParsedTransactionRpc(signature, { rpcUrl, timeoutMs = 4500 } = {}) {
  let res = await rpcCall(
    "getTransaction",
    [signature, { encoding: "jsonParsed", maxSupportedTransactionVersion: 0 }],
    {
      rpcUrl,
      timeoutMs,
      maxRetriesPerEndpoint: 0,
      failoverOnNull: true
    }
  );
  if (!res.ok && /Transaction version/i.test(String(res.error || ""))) {
    res = await rpcCall(
      "getTransaction",
      [signature, { encoding: "jsonParsed", maxSupportedTransactionVersion: 1 }],
      {
        rpcUrl,
        timeoutMs,
        maxRetriesPerEndpoint: 0,
        failoverOnNull: true
      }
    );
  }
  if (!res.ok) {
    const allNull = Array.isArray(res.attempts) && res.attempts.length > 0 && res.attempts.every((a) => a.nullResult === true);
    if (allNull) {
      return { ok: true, transaction: null, endpoint: res.attempts[0].endpoint, latencyMs: res.attempts[0].latencyMs || 0 };
    }
    return { ok: false, transaction: null, endpoint: null, latencyMs: 0, error: res.error };
  }
  return {
    ok: true,
    transaction: res.result || null,
    endpoint: res.endpoint,
    latencyMs: res.latencyMs
  };
}

/**
 * Simulate an unsigned or signed Base64 Solana transaction via JSON-RPC simulateTransaction
 * (replaceRecentBlockhash=true, sigVerify=false) to inspect logs, CU usage, and failure state.
 *
 * v1.4.0: when `accountAddresses` is supplied the request additionally asks the RPC for post-simulation
 * `accounts` state (base64) and `innerInstructions`, enabling the DRN-008 balance-delta diff.
 */
export async function simulateTransactionRpc(base64Tx, { rpcUrl, timeoutMs = 6000, accountAddresses = null, innerInstructions = false } = {}) {
  const config = { encoding: "base64", replaceRecentBlockhash: true, sigVerify: false };
  if (Array.isArray(accountAddresses) && accountAddresses.length > 0) {
    if (accountAddresses.length > 64) {
      return { ok: false, value: null, endpoint: null, latencyMs: 0, error: "watch_list_exceeds_rpc_limit" };
    }
    config.accounts = { encoding: "base64", addresses: accountAddresses };
  }
  if (innerInstructions) config.innerInstructions = true;
  const res = await rpcCall("simulateTransaction", [base64Tx, config], {
    rpcUrl,
    timeoutMs,
    maxRetriesPerEndpoint: 0
  });
  if (!res.ok) {
    return { ok: false, value: null, endpoint: null, latencyMs: 0, error: res.error };
  }
  return {
    ok: true,
    value: res.result?.value || null,
    slot: res.result?.context?.slot ?? null,
    endpoint: res.endpoint,
    latencyMs: res.latencyMs
  };
}

/**
 * v1.4.0 — Fetch pre-simulation lamports + raw data for the watched accounts (fee payer + token sources)
 * so simulated post-state can be diffed against decoded instruction outflow. Never throws.
 */
export async function fetchPreSimulationAccounts(addresses, { rpcUrl, timeoutMs = 5000 } = {}) {
  const list = (Array.isArray(addresses) ? addresses : []).slice(0, 64);
  if (list.length === 0) return { ok: true, rows: [], accounts: [], endpoint: null, latencyMs: 0 };
  const res = await rpcCall("getMultipleAccounts", [list, { encoding: "base64" }], {
    rpcUrl,
    timeoutMs,
    maxRetriesPerEndpoint: 0
  });
  if (!res.ok) return { ok: false, rows: [], accounts: [], endpoint: null, latencyMs: 0, error: res.error };
  const raw = Array.isArray(res.result?.value) ? res.result.value : null;
  if (!raw || raw.length !== list.length) {
    return { ok: false, rows: [], accounts: [], endpoint: res.endpoint, latencyMs: res.latencyMs, error: `RPC getMultipleAccounts returned ${raw ? raw.length : 0} entries for ${list.length} requested accounts` };
  }
  const rows = list.map((address, i) => {
    const v = raw[i];
    return v
      ? { address, lamports: v.lamports, owner: v.owner, data: Array.isArray(v.data) ? v.data[0] : v.data }
      : { address, lamports: 0, owner: null, data: null };
  });
  return {
    ok: true,
    rows,
    accounts: rows,
    endpoint: res.endpoint,
    latencyMs: res.latencyMs
  };
}

/**
 * v1.6.0 (R-14): Fetch all SPL Token & Token-2022 accounts owned by a signer so pre-sign simulation
 * diffs EVERY token account belonging to the signer (not only top-level decoded transfer sources).
 */
export async function fetchOwnerTokenAccountsRpc(owner, { rpcUrl, timeoutMs = 4500, limit = 20 } = {}) {
  if (!owner || typeof owner !== "string") return { ok: false, accounts: [], error: "invalid owner" };
  const programs = [
    "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
    "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"
  ];
  const accounts = [];
  let anyOk = false;
  let lastErr = null;
  for (const programId of programs) {
    const res = await rpcCall("getTokenAccountsByOwner", [owner, { programId }, { encoding: "base64" }], {
      rpcUrl,
      timeoutMs,
      maxRetriesPerEndpoint: 0
    });
    if (res.ok && Array.isArray(res.result?.value)) {
      anyOk = true;
      for (const item of res.result.value) {
        if (accounts.length >= limit) break;
        const acc = item?.account;
        if (!item?.pubkey || !acc) continue;
        accounts.push({
          address: item.pubkey,
          lamports: acc.lamports ?? 0,
          owner: acc.owner || programId,
          data: Array.isArray(acc.data) ? acc.data[0] : acc.data
        });
      }
    } else if (!res.ok) {
      lastErr = res.error;
    }
  }
  return { ok: anyOk, accounts, error: anyOk ? null : lastErr };
}

/**
 * v1.6.0 (R-15): Fetch and decode a Solana Address Lookup Table (ALT) account (56B header + N*32B pubkeys).
 */
export async function fetchAddressLookupTableRpc(tableAddress, { rpcUrl, timeoutMs = 4500 } = {}) {
  if (!tableAddress || typeof tableAddress !== "string") return { ok: false, addresses: [], error: "invalid ALT address" };
  const res = await rpcCall("getAccountInfo", [tableAddress, { encoding: "base64" }], {
    rpcUrl,
    timeoutMs,
    maxRetriesPerEndpoint: 0
  });
  if (!res.ok || !res.result?.value?.data) {
    return { ok: false, addresses: [], error: res.error || "ALT account not found" };
  }
  const ALT_PROGRAM_ID = "AddressLookupTab1e1111111111111111111111111";
  if (res.result.value.owner !== ALT_PROGRAM_ID) {
    return { ok: false, addresses: [], error: `Invalid ALT account owner "${res.result.value.owner || "null"}" (expected ${ALT_PROGRAM_ID})` };
  }
  const rawB64 = Array.isArray(res.result.value.data) ? res.result.value.data[0] : res.result.value.data;
  const buf = Buffer.from(String(rawB64 || ""), "base64");
  if (buf.length < 56 || (buf.length - 56) % 32 !== 0) {
    return { ok: false, addresses: [], error: `Malformed ALT account length (${buf.length}B)` };
  }
  const stateDisc = buf.readUInt32LE(0);
  if (stateDisc !== 1) {
    return { ok: false, addresses: [], error: `Invalid ALT LookupTableState discriminator ${stateDisc} (expected 1)` };
  }
  const entryCount = (buf.length - 56) / 32;
  if (entryCount > 256) {
    return { ok: false, addresses: [], error: `ALT account entry count ${entryCount} exceeds Solana 256-entry cap` };
  }
  const addresses = [];
  for (let off = 56; off + 32 <= buf.length; off += 32) {
    addresses.push(encodeBase58(buf.subarray(off, off + 32)));
  }
  return { ok: true, addresses, endpoint: res.endpoint, latencyMs: res.latencyMs };
}
