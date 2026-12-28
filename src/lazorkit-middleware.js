// SolScope v2.3.2 — Zero-Dependency Client-Signer Middleware for LazorKit / AI Agent Wallets.
// Composes token risk guard (evaluateLazorKitGuard) + wire tx firewall (inspectRawTransactionBase64)
// + atomic session budget reservation (createSessionReservationManager) in a fail-closed
// reserve -> signAndSend -> commit/release flow.
// Strictly advisoryOnly: true (enforced locally inside the client signer, zero on-chain SDK claim).

import { inspectToken } from "./inspector.js";
import { evaluateLazorKitGuard } from "./lazorkit-guard.js";
import { inspectRawTransactionBase64 } from "./tx-firewall.js";
import { createSessionReservationManager } from "./agent-policy-gate.js";

/**
 * Wrap any async Solana signer (`{ signAndSendTransaction(base64Tx, meta) }`) with
 * SolScope's fail-closed pre-execution firewall & session policy gate.
 */
export function createGuardedLazorKitSigner({
  signer,
  policy = {},
  initialSession = {},
  reservationManager = null,
  clockFn = undefined,
  guardPreset = "agent-wallet",
  inspectTokenFn = inspectToken,
  inspectTxFn = inspectRawTransactionBase64,
  simulate = true,
  rpcUrl = undefined
} = {}) {
  if (!signer || typeof signer.signAndSendTransaction !== "function") {
    throw new TypeError("createGuardedLazorKitSigner requires a signer with signAndSendTransaction(base64Tx, opts)");
  }
  // TX-02: Enforce trusted monotonic clock at the signer boundary (caller per-call nowIso cannot reset daily caps).
  const mgr = reservationManager || createSessionReservationManager(initialSession, {
    ...(typeof clockFn === "function" ? { clockFn } : {}),
    useTrustedClock: true
  });

  return {
    advisoryOnly: true,
    enforcementMode: "client-signer-middleware",
    getSessionState: () => mgr.getState(),
    setKillSwitch: (active, reason) => mgr.setKillSwitch(active, reason),
    activateKillSwitch: (reason) => mgr.activateKillSwitch(reason),
    deactivateKillSwitch: () => mgr.deactivateKillSwitch(),

    /**
     * Evaluate optional token mint + raw wire transaction, atomically reserve session budget,
     * execute signer.signAndSendTransaction, and commit or release the reservation.
     */
    async guardedSignAndSend({
      rawTxBase64,
      mint = null,
      amountUsd = undefined,
      action = "swap",
      tokenReport = null,
      resolvedAltKeys = undefined,
      tokenAccountMeta = undefined,
      nowIso = undefined,
      simulateTx = simulate
    } = {}) {
      if (typeof rawTxBase64 !== "string" || !rawTxBase64.trim()) {
        return { ok: false, stage: "input", decision: "DENY", allowSign: false, reason: "MISSING_RAW_TX_BASE64", advisoryOnly: true };
      }

      // 1) Optional Token Risk Guard (if mint or tokenReport supplied) — TX-06: handle default/0 amountUsd & return structured DENY on invalid inputs
      let tokenGuard = null;
      if (mint || tokenReport) {
        try {
          const rep = tokenReport || await inspectTokenFn(mint, { rpcUrl });
          const effAmountUsd = amountUsd === 0 ? undefined : amountUsd;
          tokenGuard = evaluateLazorKitGuard(rep, { amountUsd: effAmountUsd, action, preset: guardPreset });
        } catch (err) {
          return {
            ok: false,
            stage: "token-guard",
            decision: "DENY",
            allowSign: false,
            tokenGuard: null,
            reason: err?.name === "GuardInputError" ? `TOKEN_GUARD_INPUT_INVALID: ${err.message}` : (err?.message || "TOKEN_GUARD_ERROR"),
            advisoryOnly: true
          };
        }
        if (!tokenGuard.allow || tokenGuard.decision !== "ALLOW") {
          return {
            ok: false,
            stage: "token-guard",
            decision: tokenGuard.decision,
            allowSign: false,
            tokenGuard,
            reason: tokenGuard.hardBlockReasons[0] || tokenGuard.warnings[0] || "TOKEN_GUARD_NOT_ALLOWED",
            advisoryOnly: true
          };
        }
      }

      // 2) Wire Transaction Firewall (+ optional live simulateTransaction)
      const txReport = await inspectTxFn(rawTxBase64, { simulate: Boolean(simulateTx), rpcUrl });

      // 3) Atomic Policy Gate + Session Reservation (TX-01 wire-bound + TX-02 trusted clock — ignore untrusted caller nowIso)
      const effResolvedAlts = resolvedAltKeys !== undefined
        ? resolvedAltKeys
        : (Array.isArray(txReport?.resolvedAltKeys) && txReport.resolvedAltKeys.length > 0 ? txReport.resolvedAltKeys : undefined);
      const effTokenMeta = tokenAccountMeta !== undefined ? tokenAccountMeta : undefined;
      const reservation = await mgr.evaluateAndReserve(txReport, policy, {
        rawTxBase64,
        ttlMs: 86_400_000, // RT-02: in-flight reservation must outlive slow RPC/wallet signer calls
        ...(effResolvedAlts !== undefined ? { resolvedAltKeys: effResolvedAlts } : {}),
        ...(effTokenMeta !== undefined ? { tokenAccountMeta: effTokenMeta } : {})
      });
      if (!reservation.allowSign || reservation.decision !== "ALLOW" || !reservation.reservationId) {
        return {
          ok: false,
          stage: "policy-gate",
          decision: reservation.decision || "DENY",
          allowSign: false,
          tokenGuard,
          txReport,
          gate: reservation,
          reason: reservation.violations?.[0]?.code || "POLICY_GATE_DENIED",
          advisoryOnly: true
        };
      }

      // 4) Execute Signer & Commit/Release Reservation Atomically
      try {
        const signature = await signer.signAndSendTransaction(rawTxBase64, {
          txReport,
          tokenGuard,
          policyDigest: reservation.policyDigest,
          reservationId: reservation.reservationId
        });
        const committed = await mgr.commitReservation(reservation.reservationId);
        return {
          ok: true,
          stage: "signed",
          decision: "ALLOW",
          allowSign: true,
          signature,
          tokenGuard,
          txReport,
          gate: reservation,
          // TX-05: commitReservation returns the committed session state directly (not { session })
          session: committed,
          advisoryOnly: true
        };
      } catch (err) {
        // RT-02: Release budget ONLY when signer explicitly proves the tx was never broadcast; otherwise commit fail-closed
        if (err?.notBroadcast === true) await mgr.releaseReservation(reservation.reservationId).catch(() => {});
        else await mgr.commitReservation(reservation.reservationId).catch(() => {});
        throw err;
      }
    }
  };
}
