// SolScope v2.0.0 — Pre-Sign Transaction Drainer Firewall (Node async RPC wrapper over pure src/core/tx-firewall.js).
// Preserves `info.owner && info.destination !== info.owner` contract via shared core analyzeParsedInstruction.

export * from "./core/tx-firewall.js";

import { isValidSolanaAddress } from "./core/base58.js";
import { decodeBase64Strict } from "./core/bytes.js";
import { sha256BytesHex } from "./core/canonical.js";
import {
  TOKEN_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  WSOL_MINT
} from "./core/program-ids.js";
import {
  HIDDEN_CPI_SIM_FIXTURE,
  KNOWN_PROGRAMS,
  analyzeCompiledInstruction,
  analyzeParsedInstruction,
  analyzeParsedRpcTransaction,
  analyzeRawTransactionBase64Sync,
  applyCompiledSimulationResultCore,
  buildSimulationWatchPlan,
  buildSyntheticTransactionBase64,
  computeFirewallDigest,
  decodeAddressLookupTableBytes,
  decodeSolanaTransactionBytes,
  decodeTokenAccountMeta,
  extractDecodedOutflow,
  finalizeFirewallReport
} from "./core/tx-firewall.js";
import {
  fetchAddressLookupTableRpc,
  fetchMultipleAccountsRaw,
  fetchPreSimulationAccounts,
  fetchParsedTransactionRpc,
  simulateTransactionRpc
} from "./rpc-client.js";

const TX_FIXTURE_ALIAS = Object.freeze({
  drainer: "drainer",
  safe: "safe",
  "v0-approve": "v0-approve",
  "hidden-cpi": "hidden-cpi",
  "spl-transfer": "spl-transfer",
  spl: "spl-transfer",
  "daily-0.9": "sol-transfer-0.9",
  "sol-transfer-0.9": "sol-transfer-0.9"
});

export async function inspectRawTransactionBase64(
  base64Tx,
  { simulate = false, resolveAlt = false, rpcUrl, simulationFixture = null, tokenAccountMeta = null } = {}
) {
  // Fast deterministic offline/fixture path -> 100% identical synchronous shared core!
  if (!simulate && !resolveAlt) {
    return analyzeRawTransactionBase64Sync(base64Tx, { simulationFixture, tokenAccountMeta });
  }

  const clean = String(base64Tx || "").trim();
  if (!clean) {
    return analyzeRawTransactionBase64Sync(clean);
  }

  const raw = decodeBase64Strict(clean);
  const decoded = decodeSolanaTransactionBytes(raw);
  if (decoded.unsupportedVersion) {
    return analyzeRawTransactionBase64Sync(clean);
  }

  // Resolve v0 Address Lookup Tables on-chain when requested or simulating
  const resolvedAltWritable = [];
  const resolvedAltReadonly = [];
  if (decoded.addressTableLookups.length > 0 && (resolveAlt || (simulate && !simulationFixture))) {
    const tableKeys = decoded.addressTableLookups.map((l) => l.tableKey);
    const multi = await fetchMultipleAccountsRaw(tableKeys, { rpcUrl, timeoutMs: 4000, maxRetriesPerEndpoint: 0 });
    const tablesAddrs = [];
    for (let i = 0; i < decoded.addressTableLookups.length; i++) {
      const lookup = decoded.addressTableLookups[i];
      let tableAddrs = [];
      const acc = multi.ok ? multi.accounts[i] : null;
      if (acc && acc.owner && acc.owner !== "AddressLookupTab1e1111111111111111111111111") {
        tableAddrs = [];
      } else if (acc && acc.base64 && acc.owner === "AddressLookupTab1e1111111111111111111111111") {
        tableAddrs = decodeAddressLookupTableBytes(acc.base64);
      } else if (!multi.ok) {
        const single = await fetchAddressLookupTableRpc(lookup.tableKey, { rpcUrl });
        if (single.ok && Array.isArray(single.addresses)) tableAddrs = single.addresses;
      }
      tablesAddrs.push(tableAddrs);
    }
    for (let i = 0; i < decoded.addressTableLookups.length; i++) {
      const tableAddrs = tablesAddrs[i];
      for (const idx of decoded.addressTableLookups[i].writableIndexes) {
        resolvedAltWritable.push(tableAddrs[idx] || `ALT_INDEX_${decoded.accountKeys.length + resolvedAltWritable.length}`);
      }
    }
    for (let i = 0; i < decoded.addressTableLookups.length; i++) {
      const tableAddrs = tablesAddrs[i];
      for (const idx of decoded.addressTableLookups[i].readonlyIndexes) {
        resolvedAltReadonly.push(tableAddrs[idx] || `ALT_INDEX_${decoded.accountKeys.length + resolvedAltWritable.length + resolvedAltReadonly.length}`);
      }
    }
  }
  const resolvedAltKeys = [...resolvedAltWritable, ...resolvedAltReadonly];

  // Live pre-simulation & token account metadata resolution
  const baseReport = analyzeRawTransactionBase64Sync(clean, {
    simulationFixture: simulate ? null : simulationFixture,
    resolvedAltKeys,
    resolvedAltWritable,
    tokenAccountMeta
  });

  if (!simulate) return baseReport;

  // Live RPC simulation path (EV-10 / EV-11 / EV-12 fail-closed watch coverage!)
  const decodedForSim = baseReport._simCtx?.decoded || decoded;
  let watchPlan = buildSimulationWatchPlan(decodedForSim, baseReport.decodedOutflow, { resolvedAltWritable });
  const preRes = simulationFixture
    ? { ok: Array.isArray(simulationFixture.pre), rows: Array.isArray(simulationFixture.pre) ? simulationFixture.pre : [] }
    : (watchPlan.watchList.length > 0
        ? await fetchPreSimulationAccounts(watchPlan.watchList, { rpcUrl, timeoutMs: 5000 })
        : { ok: true, rows: [] });

  // Extract tokenAccountMeta from preRows to resolve op-3 mints & DEX destinations before finalizing (W5-32: enforce Token owner & canonical decimals)
  const KNOWN_STABLE_DEC6 = new Set([
    "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
    "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo",
    "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH",
    "USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA",
    "9zNQRsGLjNKwCUU5Gq5LR8beUCPzQMVMqKAi3SSZh54u"
  ]);
  const liveTokenMeta = { ...(tokenAccountMeta || {}) };
  if (preRes.ok && Array.isArray(preRes.rows)) {
    for (const r of preRes.rows) {
      if (!r || !r.address || !r.data) continue;
      if (r.owner && r.owner !== TOKEN_PROGRAM_ID && r.owner !== TOKEN_2022_PROGRAM_ID) continue;
      const m = decodeTokenAccountMeta(r.data);
      if (m) {
        const inferredDec = Number.isInteger(r.decimals)
          ? r.decimals
          : (KNOWN_STABLE_DEC6.has(m.mint) ? 6 : (m.mint === WSOL_MINT ? 9 : null));
        liveTokenMeta[r.address] = { mint: m.mint, owner: m.tokenOwner || m.owner, decimals: inferredDec };
      }
    }
  }

  // Re-run pure core with resolved live tokenAccountMeta
  const refreshed = analyzeRawTransactionBase64Sync(clean, {
    simulationFixture: null,
    resolvedAltKeys,
    resolvedAltWritable,
    tokenAccountMeta: Object.keys(liveTokenMeta).length > 0 ? liveTokenMeta : tokenAccountMeta
  });

  const findings = [...refreshed.findings];
  const signers = new Set(decodedForSim.accountKeys.slice(0, Math.max(1, decodedForSim.header.numRequiredSignatures)));
  let simulation;

  if (simulationFixture) {
    const preRows = Array.isArray(simulationFixture.pre) ? simulationFixture.pre : null;
    const simVal = simulationFixture.value || simulationFixture;
    watchPlan = buildSimulationWatchPlan(decodedForSim, refreshed.decodedOutflow, { resolvedAltWritable });
    simulation = applyCompiledSimulationResultCore({
      decoded: decodedForSim,
      decodedOutflow: refreshed.decodedOutflow,
      signers,
      findings,
      watchPlan,
      preRows,
      simValue: simVal,
      simSource: "offline-fixture",
      endpoint: simulationFixture.label || "offline-fixture",
      resolvedAltKeys
    });
  } else {
    const simRes = await simulateTransactionRpc(clean, {
      rpcUrl,
      accountAddresses: watchPlan.watchList,
      innerInstructions: true
    });
    if (simRes.ok && simRes.value) {
      simulation = applyCompiledSimulationResultCore({
        decoded: decodedForSim,
        decodedOutflow: refreshed.decodedOutflow,
        signers,
        findings,
        watchPlan,
        preRows: preRes.ok ? preRes.rows : null,
        simValue: simRes.value,
        simSource: "live-rpc",
        endpoint: simRes.endpoint || "live-rpc",
        resolvedAltKeys
      });
    } else {
      simulation = { executed: false, error: simRes.error || "RPC simulation unavailable" };
      findings.push({
        id: "DRN-008",
        severity: "MEDIUM",
        points: 20,
        title: "Pre-Sign Simulation Unavailable (Fail-Closed)",
        detail: `Requested RPC simulation failed (${simRes.error || "unavailable"}) — cannot verify hidden CPI balance deltas.`
      });
    }
  }

  const finalized = finalizeFirewallReport({
    source: "raw-base64",
    version: refreshed.version,
    byteLength: refreshed.byteLength,
    rawTxSha256: refreshed.rawTxSha256,
    messageSha256: refreshed.messageSha256,
    recentBlockhash: refreshed.recentBlockhash,
    feePayer: refreshed.feePayer,
    accountKeys: refreshed.accountKeys,
    resolvedAltKeys,
    accountCount: refreshed.accountCount,
    altCount: refreshed.altCount,
    instructions: refreshed.instructions,
    findings,
    simulation,
    decodedOutflow: refreshed.decodedOutflow
  });
  if (Object.keys(liveTokenMeta).length > 0) {
    Object.defineProperty(finalized, "resolvedTokenAccountMeta", {
      value: Object.freeze({ ...liveTokenMeta }),
      enumerable: false,
      configurable: true
    });
  }
  return finalized;
}

export async function inspectTransaction(input, { mock = false, simulate = false, rpcUrl, simulationFixture = null } = {}) {
  const raw = String(input || "").trim();
  const presetKey = TX_FIXTURE_ALIAS[raw.toLowerCase()] || null;
  if (mock) {
    if (raw && !presetKey) {
      throw new Error(`Unknown mock transaction preset "${raw}". Supported mock presets: drainer, safe, v0-approve, hidden-cpi, spl-transfer, daily-0.9`);
    }
    const kind = presetKey || "drainer";
    const b64 = buildSyntheticTransactionBase64(kind);
    const fixture = simulationFixture || (kind === "hidden-cpi" ? HIDDEN_CPI_SIM_FIXTURE : null);
    const report = analyzeRawTransactionBase64Sync(b64, { simulationFixture: fixture });
    const out = { ...report, mockMode: true, mockPreset: kind, sourceMode: "offline-fixture" };
    out.firewallDigest = computeFirewallDigest(out);
    return out;
  }
  if (!raw) {
    throw new Error("Transaction input is required (Base64 wire tx or Solana mainnet signature)");
  }
  // Check if mainnet transaction signature (64..96 Base58 chars, not a Base64 wire tx)
  if (/^[1-9A-HJ-NP-Za-km-z]{64,96}$/.test(raw) && !isValidSolanaAddress(raw)) {
    const rpcTx = await fetchParsedTransactionRpc(raw, { rpcUrl });
    if (!rpcTx.ok || !rpcTx.transaction) {
      throw new Error(`Mainnet transaction signature not found: ${rpcTx.error || raw.slice(0, 24)}`);
    }
    const rep = analyzeParsedRpcTransaction(rpcTx.transaction, raw);
    const out = { ...rep, sourceMode: "live-rpc-signature" };
    out.firewallDigest = computeFirewallDigest(out);
    return out;
  }
  return inspectRawTransactionBase64(raw, { simulate, resolveAlt: simulate && !simulationFixture, rpcUrl, simulationFixture });
}
