// Resilient multi-RPC Solana JSON-RPC client with 429 Retry-After backoff,
// endpoint failover, and custom SOLANA_RPC_URL support (zero API keys required).

export const DEFAULT_PUBLIC_RPCS = [
  "https://solana-rpc.publicnode.com",
  "https://api.mainnet-beta.solana.com"
];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const SECRET_PATH_SEGMENT_RE = /^[A-Za-z0-9_\-]{20,}$/;

/**
 * v1.4.0 — Strictly redact API keys / query tokens / basic-auth credentials from any RPC URL before it is
 * printed in telemetry, JSON reports, audit bundles, or error messages. Key-less public URLs pass through unchanged.
 *   https://mainnet.helius-rpc.com/?api-key=SECRET        -> https://mainnet.helius-rpc.com/?api-key=REDACTED
 *   https://user:pass@rpc.example.com/                    -> https://REDACTED@rpc.example.com/
 *   https://eu.fluxrpc.com/v1/0123456789abcdef0123456789  -> https://eu.fluxrpc.com/v1/REDACTED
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
  const segs = u.pathname.split("/").map((seg) => (SECRET_PATH_SEGMENT_RE.test(seg) ? "REDACTED" : seg));
  const pathChanged = segs.join("/") !== u.pathname;
  const keys = [...new Set([...u.searchParams.keys()])];
  if (!hasCreds && !pathChanged && keys.length === 0 && !u.hash) return raw;
  const query = keys.length > 0 ? `?${keys.map((k) => `${encodeURIComponent(k)}=REDACTED`).join("&")}` : "";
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
  try {
    const u = new URL(String(endpoint || ""));
    if (u.password && u.password.length >= 4) out = out.split(u.password).join("REDACTED");
    for (const [, val] of u.searchParams.entries()) {
      if (val && val.length >= 6) out = out.split(val).join("REDACTED");
    }
    for (const seg of u.pathname.split("/").filter(Boolean)) {
      if (seg.length >= 16 && /[0-9]/.test(seg) && /[a-zA-Z]/.test(seg)) out = out.split(seg).join("REDACTED");
    }
  } catch {}
  return out;
}

export function getRpcEndpoints(customRpcUrl, { allowPublicFallback = false } = {}) {
  const urls = [];
  const envRpc = process.env.SOLANA_RPC_URL?.trim();
  if (customRpcUrl && customRpcUrl.trim()) {
    urls.push(customRpcUrl.trim());
    if (!allowPublicFallback) return urls;
  }
  if (envRpc && !urls.includes(envRpc)) {
    urls.push(envRpc);
    if (!customRpcUrl && !allowPublicFallback) return urls;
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
function isBlockedPrivateHost(hostname) {
  const h = String(hostname || "").toLowerCase().replace(/^\[|\]$/g, "").replace(/\.+$/, "");
  if (!h || h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h === "metadata" || h === "metadata.google.internal" || h.endsWith(".internal")) return true;
  if (h.includes(":")) {
    if (
      h === "::" || h === "::1" || h.startsWith("::ffff:") ||
      /^::[0-9a-f]{1,4}:[0-9a-f]{1,4}$/.test(h) ||
      /^64:ff9b:/.test(h) || /^100::/.test(h) ||
      /^fe[89ab][0-9a-f]:/.test(h) || /^f[cd][0-9a-f]{2}:/.test(h) || /^ff[0-9a-f]{2}:/.test(h) ||
      /^0+:0+:0+:0+:0+:0+:0+:[01]$/.test(h)
    ) return true;
    return false;
  }
  if (/^(0x[0-9a-f]+|0[0-7]+|\d+)$/.test(h)) return true;
  const parts = h.split(".");
  if (parts.length === 4 && parts.every((p) => /^(0x[0-9a-f]+|0[0-7]*|\d+)$/.test(p))) {
    const nums = parts.map((p) => (p.startsWith("0x") ? parseInt(p, 16) : p.length > 1 && p.startsWith("0") ? parseInt(p, 8) : parseInt(p, 10)));
    const [a, b, c] = nums;
    if (
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) ||
      (a === 198 && (b === 18 || b === 19)) ||
      (a === 192 && b === 0 && (c === 0 || c === 2)) ||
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
  if (u.protocol !== "https:" && !(allowLocalRpc && u.protocol === "http:")) {
    throw new Error(`Unsupported RPC URL protocol "${u.protocol}" (https required)`);
  }
  if (!allowLocalRpc && isBlockedPrivateHost(u.hostname)) {
    throw new Error(`Blocked private/loopback RPC host "${u.hostname}"`);
  }
  return u.toString();
}

export async function rpcCall(method, params, opts = {}) {
  const rawEndpoints = getRpcEndpoints(opts.rpcUrl, { allowPublicFallback: Boolean(opts.allowPublicFallback) });
  const endpoints = [];
  for (const ep of rawEndpoints) {
    try {
      endpoints.push(validateRpcEndpointUrl(ep, { allowLocalRpc: Boolean(opts.allowLocalRpc) }));
    } catch (err) {
      if (rawEndpoints.length === 1) {
        return { ok: false, error: err.message, endpoint: redactRpcUrl(ep), latencyMs: 0, attempts: [{ endpoint: redactRpcUrl(ep), ok: false, error: err.message }] };
      }
    }
  }
  const timeoutMs = opts.timeoutMs ?? 8000;
  const maxRetries = opts.maxRetriesPerEndpoint ?? 1;
  const attempts = [];

  for (const endpoint of endpoints) {
    // PublicNode explicitly blocks getTokenLargestAccounts with -32602; skip to avoid wasted round-trip
    if (
      opts.skipBlockedMethods !== false &&
      method === "getTokenLargestAccounts" &&
      endpoint.includes("publicnode.com")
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
        const res = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
          redirect: "manual",
          signal: AbortSignal.timeout(timeoutMs)
        });
        if (res.status >= 300 && res.status < 400) {
          throw new Error(`RPC HTTP redirect (${res.status}) blocked for egress safety`);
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
            latencyMs,
            attempts
          };
        }

        const errMsg = json?.error?.message || `HTTP ${res.status}: ${text.slice(0, 120)}`;
        attempts.push({
          endpoint: redactRpcUrl(endpoint),
          ok: false,
          status: res.status,
          latencyMs,
          retryAfter: retryAfterHeader,
          error: redactSecretsInText(errMsg, endpoint)
        });

        // Respect rate limit backoff only if bounded and retryable
        if (res.status === 429 && attempt < maxRetries) {
          const retrySec = Number(retryAfterHeader);
          // Cap wait at 1500ms so interactive UX never hangs; if server asks for 10s+, failover immediately
          if (Number.isFinite(retrySec) && retrySec > 2) {
            break;
          }
          await sleep(Math.min(1500, (attempt + 1) * 600));
          continue;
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
    ...opts,
    timeoutMs: 9000,
    maxRetriesPerEndpoint: 1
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
  const res = await rpcCall("getAccountInfo", [address, { encoding: "base64" }], {
    ...opts,
    timeoutMs: 9000,
    maxRetriesPerEndpoint: 1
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
    ...opts,
    timeoutMs: 6000,
    maxRetriesPerEndpoint: 0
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
export async function fetchMultipleAccountsRaw(addresses, opts = {}) {
  if (!Array.isArray(addresses) || addresses.length === 0) {
    return { ok: true, accounts: [], endpoint: null, latencyMs: 0 };
  }
  const slice = addresses.slice(0, 20);
  const res = await rpcCall("getMultipleAccounts", [slice, { encoding: "base64" }], {
    ...opts,
    timeoutMs: 9000,
    maxRetriesPerEndpoint: 1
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
    ...opts,
    timeoutMs: 6000,
    maxRetriesPerEndpoint: 0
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
    config.accounts = { encoding: "base64", addresses: accountAddresses.slice(0, 32) };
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
  const list = (Array.isArray(addresses) ? addresses : []).slice(0, 32);
  if (list.length === 0) return { ok: true, accounts: [], endpoint: null, latencyMs: 0 };
  const res = await rpcCall("getMultipleAccounts", [list, { encoding: "base64" }], {
    rpcUrl,
    timeoutMs,
    maxRetriesPerEndpoint: 0
  });
  if (!res.ok) return { ok: false, accounts: [], endpoint: null, latencyMs: 0, error: res.error };
  const raw = Array.isArray(res.result?.value) ? res.result.value : [];
  return {
    ok: true,
    accounts: list.map((address, i) => {
      const v = raw[i];
      return v
        ? { address, lamports: v.lamports, owner: v.owner, data: Array.isArray(v.data) ? v.data[0] : v.data }
        : { address, lamports: 0, owner: null, data: null };
    }),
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
  const rawB64 = Array.isArray(res.result.value.data) ? res.result.value.data[0] : res.result.value.data;
  const buf = Buffer.from(String(rawB64 || ""), "base64");
  if (buf.length < 56 || (buf.length - 56) % 32 !== 0) {
    return { ok: false, addresses: [], error: `Malformed ALT account length (${buf.length}B)` };
  }
  const { encodeBase58 } = await import("./base58.js");
  const addresses = [];
  for (let off = 56; off + 32 <= buf.length; off += 32) {
    addresses.push(encodeBase58(buf.subarray(off, off + 32)));
  }
  return { ok: true, addresses, endpoint: res.endpoint, latencyMs: res.latencyMs };
}
