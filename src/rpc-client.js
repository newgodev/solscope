// Resilient multi-RPC Solana JSON-RPC client with 429 Retry-After backoff,
// endpoint failover, and custom SOLANA_RPC_URL support (zero API keys required).

export const DEFAULT_PUBLIC_RPCS = [
  "https://solana-rpc.publicnode.com",
  "https://api.mainnet-beta.solana.com"
];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function getRpcEndpoints(customRpcUrl) {
  const urls = [];
  const envRpc = process.env.SOLANA_RPC_URL?.trim();
  if (customRpcUrl && customRpcUrl.trim()) urls.push(customRpcUrl.trim());
  if (envRpc && !urls.includes(envRpc)) urls.push(envRpc);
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
export async function rpcCall(method, params, opts = {}) {
  const endpoints = getRpcEndpoints(opts.rpcUrl);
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
        endpoint,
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
          signal: AbortSignal.timeout(timeoutMs)
        });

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
          return {
            ok: true,
            result: json.result,
            endpoint,
            latencyMs,
            attempts
          };
        }

        const errMsg = json?.error?.message || `HTTP ${res.status}: ${text.slice(0, 120)}`;
        attempts.push({
          endpoint,
          ok: false,
          status: res.status,
          latencyMs,
          retryAfter: retryAfterHeader,
          error: errMsg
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
          endpoint,
          ok: false,
          status: 0,
          latencyMs: Date.now() - t0,
          error: err?.name === "TimeoutError" ? "Request timed out" : err.message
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
  const res = await rpcCall(
    "getTransaction",
    [signature, { encoding: "jsonParsed", maxSupportedTransactionVersion: 0 }],
    {
      rpcUrl,
      timeoutMs,
      maxRetriesPerEndpoint: 0
    }
  );
  if (!res.ok) {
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
 */
export async function simulateTransactionRpc(base64Tx, { rpcUrl, timeoutMs = 6000 } = {}) {
  const res = await rpcCall(
    "simulateTransaction",
    [base64Tx, { encoding: "base64", replaceRecentBlockhash: true, sigVerify: false }],
    {
      rpcUrl,
      timeoutMs,
      maxRetriesPerEndpoint: 0
    }
  );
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
