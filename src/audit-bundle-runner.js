// SolScope v1.4.0 — Shared orchestration for `solscope bundle`, MCP tool `solscope_audit_bundle`
// and GET/POST /api/audit-bundle: inspect token -> (optional) tx firewall + agent policy gate ->
// (optional) offline partner contract replay -> seal hash-linked audit bundle -> self-verify.

import { evaluateAgentPolicyGate } from "./agent-policy-gate.js";
import { AuditBundleInputError, buildAuditBundle, verifyAuditBundle } from "./audit-bundle.js";
import { inspectToken } from "./inspector.js";
import { buildPartnerReplay, loadPartnerContractFixtures } from "./partner-contracts.js";
import { fetchMintAccountRaw } from "./rpc-client.js";
import { inspectTransaction } from "./tx-firewall.js";

export const TX_FIXTURE_PRESETS = Object.freeze(["drainer", "safe", "v0-approve", "hidden-cpi", "spl-transfer", "daily-0.9"]);

export function isTxFixturePreset(value) {
  return TX_FIXTURE_PRESETS.includes(String(value || "").trim().toLowerCase());
}

/**
 * @param {object} args
 * @param {string} args.mint               mint address / preset symbol / mock fixture name
 * @param {boolean} [args.mock]            deterministic offline fixture run (zero network)
 * @param {string} [args.tx]               raw Base64 tx, tx signature, or fixture preset name
 * @param {boolean} [args.partnerFixtures] replay offline Solscan/Birdeye contract fixtures into partnerLayer
 * @param {boolean} [args.simulate]        run live simulateTransaction for a Base64 tx (never in mock mode)
 * @param {object} [args.policy]           agent policy config
 * @param {object} [args.session]          { spentTodaySol, walletSolBalance }
 * @param {string} [args.rpcUrl]           custom RPC (CLI only — HTTP/MCP callers can never set this)
 * @param {object} [deps]                  { inspectToken } injection for tests
 */
export async function runAuditBundle(args = {}, deps = {}) {
  const inspectFn = deps.inspectToken || inspectToken;
  const mock = Boolean(args.mock);
  const mint = String(args.mint || "").trim();
  if (!mint) throw new AuditBundleInputError("Missing required argument: mint");

  const txInput = args.tx === undefined || args.tx === null ? "" : String(args.tx).trim();
  if (!mock && txInput && isTxFixturePreset(txInput)) {
    throw new AuditBundleInputError(`Offline tx fixture preset "${txInput}" cannot be combined with a live mainnet mint (pass mock: true for offline fixture bundles).`);
  }
  if (!mock && args.partnerFixtures) {
    throw new AuditBundleInputError("Offline partnerFixtures cannot be combined with a live mainnet mint (pass mock: true for offline fixture bundles).");
  }

  const tokenReport = await inspectFn(mint, {
    enableLiveQuotes: !mock && args.enableLiveQuotes !== false,
    mock,
    rpcUrl: args.rpcUrl,
    useVerifiedL2Proofs: args.useVerifiedL2Proofs !== false,
    fresh: true
  });

  let rawMintAccount = null;
  if (!mock && !tokenReport.mockMode && tokenReport.mint?.mint) {
    try {
      const raw = await fetchMintAccountRaw(tokenReport.mint.mint, { rpcUrl: args.rpcUrl });
      rawMintAccount = { base64: raw.base64, owner: raw.owner, slot: raw.slot };
    } catch {
      rawMintAccount = null; // recorded as raw_mint_account_bytes_not_captured in notConfirmed[]
    }
  }

  let txReport = null;
  let policyGate = null;
  if (txInput) {
    const fixture = mock || isTxFixturePreset(txInput);
    txReport = await inspectTransaction(txInput, { mock: fixture, simulate: !fixture && Boolean(args.simulate), rpcUrl: args.rpcUrl });
    const rawTxBase64 = !fixture && txReport?.source === "raw-base64" ? txInput : null;
    policyGate = evaluateAgentPolicyGate(
      txReport,
      args.policy === undefined ? {} : args.policy,
      args.session === undefined ? {} : args.session,
      {
        allowCallerPrices: args.allowCallerPrices === true,
        rawTxBase64,
        resolvedAltKeys: txReport?.resolvedAltKeys || null,
        tokenAccountMeta: txReport?.resolvedTokenAccountMeta || null
      }
    );
  }

  const partnerReplay = args.partnerFixtures
    ? buildPartnerReplay({ ...loadPartnerContractFixtures(), rpcUrl: args.rpcUrl || "" })
    : null;

  const bundle = buildAuditBundle({ tokenReport, txReport, policyGate, partnerReplay, rawMintAccount, generatedAt: args.generatedAt });
  const verification = verifyAuditBundle(bundle);
  return { bundle, verification };
}

/** Token-frugal summary of a bundle for MCP `detail: "brief"` and the CLI pretty printer. */
export function summarizeAuditBundle(bundle, verification) {
  return {
    schema: bundle.schema,
    bundleSha256: bundle.bundleSha256,
    verified: Boolean(verification?.ok),
    hashChainOk: verification?.hashChainOk ?? Boolean(verification?.ok),
    semanticOk: verification?.semanticOk ?? Boolean(verification?.ok),
    trustLevel: verification?.trustLevel || null,
    generatedAt: bundle.generatedAt,
    subject: bundle.subject,
    risk: { score: bundle.mintLayer.risk.score, tier: bundle.mintLayer.risk.tier, verdict: bundle.mintLayer.risk.verdict },
    ticket: {
      drain: bundle.mintLayer.tradeTicket.drain.value,
      tax: bundle.mintLayer.tradeTicket.tax.value,
      cabal: bundle.mintLayer.tradeTicket.cabal.value,
      exitCost: bundle.mintLayer.tradeTicket.exitCost.value
    },
    cluster: {
      verdict: bundle.clusterLayer.verdict,
      atMostEffectiveActors: bundle.clusterLayer.atMostEffectiveActors,
      unresolved: bundle.clusterLayer.unresolvedWallets.length,
      sourceMode: bundle.clusterLayer.sourceMode || null,
      provenance: bundle.clusterLayer.provenance || null
    },
    execution: bundle.executionLayer.included
      ? {
          verdict: bundle.executionLayer.txFirewall.verdict,
          allowSign: bundle.executionLayer.txFirewall.allowSign,
          source: bundle.executionLayer.txFirewall.source || null,
          sourceMode: bundle.executionLayer.txFirewall.sourceMode || null,
          mockMode: Boolean(bundle.executionLayer.txFirewall.mockMode),
          mockPreset: bundle.executionLayer.txFirewall.mockPreset || null,
          simulationSource: bundle.executionLayer.txFirewall.simulation?.source || null,
          rules: bundle.executionLayer.txFirewall.findings.map((f) => f.id),
          gate: bundle.executionLayer.agentPolicyGate ? bundle.executionLayer.agentPolicyGate.decision : null,
          advisoryOnly: true
        }
      : null,
    partner: {
      solscan: bundle.partnerLayer.solscan?.sourceMode || null,
      birdeye: bundle.partnerLayer.birdeye?.sourceMode || null,
      rpc: bundle.partnerLayer.rpc?.provider || null
    },
    layerHashes: bundle.chain.map((c) => `${c.name}:${c.layerHash.slice(0, 16)}`),
    notConfirmed: bundle.notConfirmed.map((n) => n.code)
  };
}
