// SolScope v2.3.1 — Zero-Dependency Client-Signer Middleware for LazorKit / AI Agent Wallets.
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
  guardPreset = "agent-wallet",
  inspectTokenFn = inspectToken,
  inspectTxFn = inspectRawTransactionBase64,
  simulate = true,
  rpcUrl = undefined
} = {}) {
  if (!signer || typeof signer.signAndSendTransaction !== "function") {
    throw new TypeError("createGuardedLazorKitSigner requires a signer with signAndSendTransaction(base64Tx, opts)");
  }
  const mgr = reservationManager || createSessionReservationManager(initialSession);

  return {
    advisoryOnly: true,
    enforcementMode: "client-signer-middleware",
    getSessionState: () => mgr.getState(),

    /**
     * Evaluate optional token mint + raw wire transaction, atomically reserve session budget,
     * execute signer.signAndSendTransaction, and commit or release the reservation.
     */
    async guardedSignAndSend({
      rawTxBase64,
      mint = null,
      amountUsd = 0,
      action = "swap",
      tokenReport = null,
      nowIso = undefined,
      simulateTx = simulate
    } = {}) {
      if (typeof rawTxBase64 !== "string" || !rawTxBase64.trim()) {
        return { ok: false, stage: "input", decision: "DENY", allowSign: false, reason: "MISSING_RAW_TX_BASE64", advisoryOnly: true };
      }

      // 1) Optional Token Risk Guard (if mint or tokenReport supplied)
      let tokenGuard = null;
      if (mint || tokenReport) {
        const rep = tokenReport || await inspectTokenFn(mint, { rpcUrl });
        tokenGuard = evaluateLazorKitGuard(rep, { amountUsd, action, preset: guardPreset });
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

      // 3) Atomic Policy Gate + Session Reservation (fail-closed, rawTxBase64 wire-bound)
      const reservation = await mgr.evaluateAndReserve(txReport, policy, {
        rawTxBase64,
        nowIso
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
          session: committed.session,
          advisoryOnly: true
        };
      } catch (err) {
        await mgr.releaseReservation(reservation.reservationId).catch(() => {});
        throw err;
      }
    }
  };
}
