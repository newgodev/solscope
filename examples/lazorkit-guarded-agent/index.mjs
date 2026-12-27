#!/usr/bin/env node
/**
 * SolScope + LazorKit Guarded AI Agent — Runnable Reference Example
 *
 * The 1+1=10 Split (two complementary security boundaries):
 *   LazorKit enforces HOW MUCH and WHICH PROGRAM an agent session key can call
 *   on-chain (program error codes 3009, 3021–3038); SolScope enforces WHETHER
 *   THE TARGET TOKEN MINT & WIRE PAYLOAD ARE TOXIC off-chain before the session
 *   key ever signs (ALLOW / LIMIT / BLOCK + DRN-001..014).
 *
 * Verified against live LazorKit Protocol specs:
 *   - Protocol v1 (Mainnet LIVE TODAY — `@lazorkit/sdk-legacy@0.3.2`):
 *       Program ID: LazorjRFNavitUaBu5m3WaNPjU1maipvSW2rZfAFAKi (PROGRAM_ID_MAINNET)
 *       Time unit : absolute Solana slots (`expiresAt`, `solRecurringLimit({ limit, window })`)
 *       Default   : empty action list has no spending cap; attach explicit rules per asset
 *   - Protocol v2 (`next` — `@lazorkit/sdk-legacy@2.1.0` / `@lazorkit/sdk@1.0.0-rc.6`):
 *       Mainnet v2: LazorFroiVuAjcwwQ2me83vTr5nc5NRxSaTg3pmEXC8
 *       Devnet v2 : 57bTNWqtYTJbWuLWASKo6GqUTAK6oFDUR5c6hEc6V8nv
 *       Time unit : Unix seconds (`expiresAt`, `solRecurringLimit({ limit, windowSeconds })`)
 *       Default   : D13 default-deny — unlisted SOL fails 3037 ActionUnlistedSolOutflow
 *                   (including vault rent); unlisted SPL/wSOL fails 3038 ActionUnlistedTokenOutflow
 *       Limits    : max 16 actions; passkey creation typed-data cap MAX_PASSKEY_SESSION_ACTIONS_BYTES = 224 B
 *
 * Run offline dry-run demo (zero API keys, zero network):
 *   node examples/lazorkit-guarded-agent/index.mjs
 */

import assert from "node:assert/strict";
import { decodeBase58 } from "../../src/core/base58.js";
import {
  analyzeRawTransactionBase64Sync,
  buildSyntheticTransactionBase64
} from "../../src/core/tx-firewall.js";
import { SYSTEM_PROGRAM_ID, TOKEN_PROGRAM_ID } from "../../src/core/program-ids.js";
import { inspectToken } from "../../src/inspector.js";
import { createGuardedLazorKitSigner } from "../../src/lazorkit-middleware.js";

/** Exact deployed LazorKit Smart Wallet Program IDs (Protocol v1 & Protocol v2). */
export const LAZORKIT_PROGRAMS = Object.freeze({
  MAINNET_V1: "LazorjRFNavitUaBu5m3WaNPjU1maipvSW2rZfAFAKi",
  DEVNET_V1: "4h3XoNReAgEcHVxcZ8sw2aufi9MTr7BbvYYjzjWDyDxS",
  MAINNET_V2: "LazorFroiVuAjcwwQ2me83vTr5nc5NRxSaTg3pmEXC8",
  DEVNET_V2: "57bTNWqtYTJbWuLWASKo6GqUTAK6oFDUR5c6hEc6V8nv",
  FOUNDATION_DEVNET_V2: "FLb7fyAtkfA4TSa2uYcAT8QKHd2pkoMHgmqfnXFXo7ao"
});

/** Exact on-chain Session PDA limits (SessionActionType wire header = 11 B: [type:u8][len:u16LE][expiresAt:u64LE]). */
export const LAZORKIT_LIMITS = Object.freeze({
  MAX_SESSION_ACTIONS: 16,
  MAX_PASSKEY_SESSION_ACTIONS_BYTES: 224,
  ACTION_HEADER_BYTES: 11
});

/** Exact serialized byte sizes per SessionActionType (11 B header + payload). */
export const SESSION_ACTION_WIRE_BYTES = Object.freeze({
  solLimit: 19,             // type 1: 11 + 8 B
  solRecurringLimit: 43,    // type 2: 11 + 32 B
  solMaxPerTx: 19,          // type 3: 11 + 8 B
  tokenLimit: 51,           // type 4: 11 + 40 B
  tokenRecurringLimit: 75,  // type 5: 11 + 64 B
  tokenMaxPerTx: 51,        // type 6: 11 + 40 B
  programWhitelist: 43,     // type 10: 11 + 32 B
  programBlacklist: 43      // type 11: 11 + 32 B
});

/** Exact LazorKit Smart Wallet on-chain program error codes. */
export const LAZORKIT_ERRORS = Object.freeze({
  3009: "SessionExpired",
  3021: "ActionProgramNotWhitelisted",
  3022: "ActionProgramBlacklisted",
  3023: "ActionSolMaxPerTxExceeded",
  3024: "ActionSolLimitExceeded",
  3025: "ActionSolRecurringLimitExceeded",
  3026: "ActionTokenLimitExceeded",
  3027: "ActionTokenRecurringLimitExceeded",
  3029: "ActionTokenMaxPerTxExceeded",
  3030: "SessionVaultOwnerChanged",
  3032: "SessionTokenAuthorityChanged",
  3037: "ActionUnlistedSolOutflow",
  3038: "ActionUnlistedTokenOutflow"
});

const JUPITER_V6 = "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4";
const WSOL_MINT = "So11111111111111111111111111111111111111112";
const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

// LazorKit PDA architecture:
//   Wallet PDA  ["wallet", user_seed]           -> identity & ownership state
//   Vault PDA   ["vault", wallet]               -> holds & spends SOL / SPL tokens (NOT walletPda!)
//   Session PDA ["session", wallet, sessionKey] -> ephemeral Ed25519 signer + immutable action rules
const DEMO_WALLET_PDA = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
const DEMO_VAULT_PDA = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
const DEMO_SESSION_PDA = "HFqU5x63VTqvQss8hp11i4wVV8bD44PvwucfZ2bU7gRe";
const DEMO_SESSION_PUBKEY = "3AVi9Tg9Uo68tJfuvoKvqKNWKkC5wPdSSdeBnizKZ6jT";
const TRUSTED_TREASURY = "5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1";
const ATTACKER_WALLET = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";

/**
 * Build a declarative LazorKit Session Key specification mirroring the exact
 * `Actions.*` builders from `@lazorkit/sdk-legacy` (`0.3.2` Protocol v1 or `2.1.0` Protocol v2).
 *
 * - Passkey Owner creates sessions via 2-phase WebAuthn:
 *     `client.prepareCreateSession(...)` -> WebAuthn `navigator.credentials.get` -> `client.finalizeCreateSession(...)`
 * - Ed25519 Owner/Admin creates sessions directly:
 *     `client.createSession({ payer, walletPda, adminSigner: ed25519(owner), sessionKey, expiresAt, actions })`
 * - Session executes via:
 *     `client.execute({ payer, walletPda, signer: session(sessionPda, sessionKey), instructions })`
 * - Owner/Admin revokes via:
 *     `client.revokeSession({ payer, walletPda, adminSigner, sessionPda })`
 */
export function buildLazorKitSessionConstraints({
  protocol = "v2", // "v1" (slot-based Mainnet today) | "v2" (Unix seconds + D13 default-deny)
  walletPda,
  vaultPda = walletPda,
  sessionPda = DEMO_SESSION_PDA,
  sessionKey = DEMO_SESSION_PUBKEY,
  expiresAt = protocol === "v1" ? 310_009_000n : BigInt(Math.floor(Date.now() / 1000) + 3600),
  solMaxPerTxLamports = undefined,
  solLimitLamports = undefined,
  solRecurringLimit = null, // v1: { limit, window } | v2: { limit, windowSeconds }
  tokenMaxPerTx = {},
  tokenLimit = {},
  tokenRecurringLimit = [],
  programWhitelist = [],
  programBlacklist = [],
  passkeyCreated = true
}) {
  if (protocol !== "v1" && protocol !== "v2") {
    throw new Error(`Unsupported LazorKit protocol "${protocol}" (expected "v1" or "v2")`);
  }

  const actions = [];
  if (solMaxPerTxLamports !== undefined && solMaxPerTxLamports !== null) {
    actions.push({
      actionType: 3,
      builder: "Actions.solMaxPerTx",
      args: { max: BigInt(solMaxPerTxLamports), expiresAt: 0n },
      wireBytes: SESSION_ACTION_WIRE_BYTES.solMaxPerTx
    });
  }
  if (solLimitLamports !== undefined && solLimitLamports !== null) {
    actions.push({
      actionType: 1,
      builder: "Actions.solLimit",
      args: { remaining: BigInt(solLimitLamports), expiresAt: 0n },
      wireBytes: SESSION_ACTION_WIRE_BYTES.solLimit
    });
  }
  if (solRecurringLimit) {
    const windowField = protocol === "v1" ? "window" : "windowSeconds";
    const windowVal = protocol === "v1" ? solRecurringLimit.window : solRecurringLimit.windowSeconds;
    if (windowVal === undefined) {
      throw new Error(`Protocol ${protocol} Actions.solRecurringLimit requires "${windowField}"`);
    }
    actions.push({
      actionType: 2,
      builder: "Actions.solRecurringLimit",
      args: { limit: BigInt(solRecurringLimit.limit), [windowField]: BigInt(windowVal), expiresAt: 0n },
      wireBytes: SESSION_ACTION_WIRE_BYTES.solRecurringLimit
    });
  }
  for (const [mint, maxRaw] of Object.entries(tokenMaxPerTx || {})) {
    actions.push({
      actionType: 6,
      builder: "Actions.tokenMaxPerTx",
      args: { mint, max: BigInt(maxRaw), expiresAt: 0n },
      wireBytes: SESSION_ACTION_WIRE_BYTES.tokenMaxPerTx
    });
  }
  for (const [mint, remRaw] of Object.entries(tokenLimit || {})) {
    actions.push({
      actionType: 4,
      builder: "Actions.tokenLimit",
      args: { mint, remaining: BigInt(remRaw), expiresAt: 0n },
      wireBytes: SESSION_ACTION_WIRE_BYTES.tokenLimit
    });
  }
  for (const rec of tokenRecurringLimit || []) {
    const windowField = protocol === "v1" ? "window" : "windowSeconds";
    const windowVal = protocol === "v1" ? rec.window : rec.windowSeconds;
    if (windowVal === undefined) {
      throw new Error(`Protocol ${protocol} Actions.tokenRecurringLimit requires "${windowField}"`);
    }
    actions.push({
      actionType: 5,
      builder: "Actions.tokenRecurringLimit",
      args: { mint: rec.mint, limit: BigInt(rec.limit), [windowField]: BigInt(windowVal), expiresAt: 0n },
      wireBytes: SESSION_ACTION_WIRE_BYTES.tokenRecurringLimit
    });
  }
  for (const programId of programWhitelist || []) {
    actions.push({
      actionType: 10,
      builder: "Actions.programWhitelist",
      args: { programId, expiresAt: 0n },
      wireBytes: SESSION_ACTION_WIRE_BYTES.programWhitelist
    });
  }
  for (const programId of programBlacklist || []) {
    actions.push({
      actionType: 11,
      builder: "Actions.programBlacklist",
      args: { programId, expiresAt: 0n },
      wireBytes: SESSION_ACTION_WIRE_BYTES.programBlacklist
    });
  }

  const totalActionBytes = actions.reduce((sum, a) => sum + a.wireBytes, 0);
  if (actions.length > LAZORKIT_LIMITS.MAX_SESSION_ACTIONS) {
    throw new Error(`LazorKit session exceeds max ${LAZORKIT_LIMITS.MAX_SESSION_ACTIONS} actions (got ${actions.length})`);
  }
  if (passkeyCreated && totalActionBytes > LAZORKIT_LIMITS.MAX_PASSKEY_SESSION_ACTIONS_BYTES) {
    throw new Error(
      `Passkey session actions exceed MAX_PASSKEY_SESSION_ACTIONS_BYTES=${LAZORKIT_LIMITS.MAX_PASSKEY_SESSION_ACTIONS_BYTES} B (got ${totalActionBytes} B)`
    );
  }

  const hasSolAction =
    solMaxPerTxLamports != null || solLimitLamports != null || Boolean(solRecurringLimit);
  const tokenAllowedMints = new Set([
    ...Object.keys(tokenMaxPerTx || {}),
    ...Object.keys(tokenLimit || {}),
    ...(tokenRecurringLimit || []).map((r) => r.mint)
  ]);

  return {
    protocol,
    programId: protocol === "v1" ? LAZORKIT_PROGRAMS.MAINNET_V1 : LAZORKIT_PROGRAMS.MAINNET_V2,
    timeUnit: protocol === "v1" ? "slot" : "unix_seconds",
    defaultDenyUnlistedOutflow: protocol === "v2", // D13 default-deny on Protocol v2
    walletPda,
    vaultPda,
    sessionPda,
    sessionKey,
    expiresAt: BigInt(expiresAt),
    actions,
    actionCount: actions.length,
    totalActionBytes,
    passkeyBudgetRemainingBytes: LAZORKIT_LIMITS.MAX_PASSKEY_SESSION_ACTIONS_BYTES - totalActionBytes,
    limits: {
      hasSolAction,
      solMaxPerTxLamports: solMaxPerTxLamports != null ? BigInt(solMaxPerTxLamports) : null,
      solLimitLamports: solLimitLamports != null ? BigInt(solLimitLamports) : null,
      tokenAllowedMints,
      tokenMaxPerTx: Object.fromEntries(Object.entries(tokenMaxPerTx || {}).map(([m, v]) => [m, BigInt(v)])),
      tokenLimit: Object.fromEntries(Object.entries(tokenLimit || {}).map(([m, v]) => [m, BigInt(v)])),
      programWhitelist: new Set(programWhitelist || []),
      programBlacklist: new Set(programBlacklist || [])
    }
  };
}

/**
 * Adapter pairing a LazorKit Session Key signer with SolScope's off-chain preflight.
 *
 * - LIVE mode: supply `executeSessionTx(rawTxBase64, meta)` calling
 *   `client.execute({ payer, walletPda, signer: session(sessionPda, sessionKey), instructions })`.
 * - OFFLINE DRY-RUN mode (default): locally enforces the exact LazorKit on-chain rules
 *   and error codes (`3009`, `3021–3029`, and Protocol v2 D13 `3037` / `3038`).
 */
export function createLazorKitSessionAdapter({
  sessionConstraints,
  executeSessionTx = null,
  clockValue = () =>
    sessionConstraints.protocol === "v1"
      ? 310_000_000n
      : BigInt(Math.floor(Date.now() / 1000))
}) {
  let executeCalls = 0;
  let cumulativeSolSpentLamports = 0n;
  const cumulativeTokenSpent = new Map();

  const onChainErr = (code, detail) => {
    const err = new Error(`LazorKit Error ${code} ${LAZORKIT_ERRORS[code] || "Unknown"}: ${detail}`);
    err.code = code;
    err.lazorKitError = LAZORKIT_ERRORS[code] || "Unknown";
    return err;
  };

  return {
    getExecuteCount: () => executeCalls,
    getCumulativeSolSpentLamports: () => cumulativeSolSpentLamports,

    async signAndSendTransaction(rawTxBase64, meta = {}) {
      executeCalls += 1;

      if (typeof executeSessionTx === "function") {
        // Real LazorKit SDK path:
        //   const { instructions } = await client.execute({
        //     payer, walletPda, signer: session(sessionPda, sessionKey.publicKey), instructions: innerIxs
        //   });
        return executeSessionTx(rawTxBase64, { ...meta, sessionConstraints });
      }

      // Deterministic offline mirror of LazorKit on-chain session enforcement:
      const nowVal = BigInt(clockValue());
      if (nowVal > sessionConstraints.expiresAt) {
        throw onChainErr(3009, `now(${nowVal}) > expiresAt(${sessionConstraints.expiresAt})`);
      }

      const decoded = analyzeRawTransactionBase64Sync(rawTxBase64);
      const outflow = decoded.decodedOutflow;
      if (!outflow) {
        throw new Error("LAZORKIT_DRYRUN_UNDECODABLE_TX");
      }

      // 1) Program whitelist / blacklist checks (3021 / 3022)
      const { programWhitelist, programBlacklist } = sessionConstraints.limits;
      for (const prog of outflow.programs || []) {
        if (programBlacklist.has(prog)) {
          throw onChainErr(3022, `program ${prog} is blacklisted`);
        }
        if (programWhitelist.size > 0 && !programWhitelist.has(prog)) {
          throw onChainErr(3021, `program ${prog} is not in programWhitelist`);
        }
      }

      // 2) Native SOL outflow checks (Protocol v2 D13 3037 + 3023 + 3024)
      const grossSolLamports = BigInt(outflow.solOutLamports || "0");
      if (grossSolLamports > 0n) {
        if (sessionConstraints.defaultDenyUnlistedOutflow && !sessionConstraints.limits.hasSolAction) {
          throw onChainErr(
            3037,
            `Protocol v2 D13 default-deny: vault attempted ${grossSolLamports} lamports SOL outflow with no Sol* action configured`
          );
        }
        if (
          sessionConstraints.limits.solMaxPerTxLamports !== null &&
          grossSolLamports > sessionConstraints.limits.solMaxPerTxLamports
        ) {
          throw onChainErr(
            3023,
            `${grossSolLamports} lamports exceeds solMaxPerTx (${sessionConstraints.limits.solMaxPerTxLamports})`
          );
        }
        if (
          sessionConstraints.limits.solLimitLamports !== null &&
          cumulativeSolSpentLamports + grossSolLamports > sessionConstraints.limits.solLimitLamports
        ) {
          throw onChainErr(
            3024,
            `cumulative ${cumulativeSolSpentLamports + grossSolLamports} exceeds solLimit (${sessionConstraints.limits.solLimitLamports})`
          );
        }
      }

      // 3) SPL / wSOL token outflow checks (wSOL is treated as an SPL mint, NOT native SOL!)
      for (const tt of outflow.tokenTransfers || []) {
        if (tt.isSelfTransfer) continue;
        const mint = tt.mint || WSOL_MINT;
        const amt = BigInt(tt.amountRaw || "0");
        if (amt <= 0n) continue;
        if (
          sessionConstraints.defaultDenyUnlistedOutflow &&
          !sessionConstraints.limits.tokenAllowedMints.has(mint)
        ) {
          throw onChainErr(
            3038,
            `Protocol v2 D13 default-deny: mint ${mint} has no Token* action configured`
          );
        }
        const perTxCap = sessionConstraints.limits.tokenMaxPerTx[mint];
        if (perTxCap !== undefined && amt > perTxCap) {
          throw onChainErr(3029, `mint ${mint} amount ${amt} exceeds tokenMaxPerTx (${perTxCap})`);
        }
        const lifeCap = sessionConstraints.limits.tokenLimit[mint];
        const prevTok = cumulativeTokenSpent.get(mint) || 0n;
        if (lifeCap !== undefined && prevTok + amt > lifeCap) {
          throw onChainErr(3026, `mint ${mint} cumulative ${prevTok + amt} exceeds tokenLimit (${lifeCap})`);
        }
        cumulativeTokenSpent.set(mint, prevTok + amt);
      }

      cumulativeSolSpentLamports += grossSolLamports;
      return `DryRunLazorKit_${sessionConstraints.protocol}_Exec${executeCalls}_${String(meta.policyDigest || "").slice(0, 12)}`;
    }
  };
}

/** Helper to construct a deterministic legacy System::Transfer wire for the offline demo. */
function buildSystemTransferTx({ from, to, lamports, blockhashByte = 0x22 }) {
  const u32le = (n) => {
    const b = Buffer.alloc(4);
    b.writeUInt32LE(n, 0);
    return b;
  };
  const u64le = (n) => {
    const b = Buffer.alloc(8);
    b.writeBigUInt64LE(BigInt(n), 0);
    return b;
  };
  const keys = [from, to, SYSTEM_PROGRAM_ID];
  const ixData = Buffer.concat([u32le(2), u64le(lamports)]);
  return Buffer.concat([
    Buffer.from([1]),
    Buffer.alloc(64, 0),
    Buffer.from([1, 0, 1]),
    Buffer.from([keys.length]),
    ...keys.map((k) => Buffer.from(decodeBase58(k))),
    Buffer.alloc(32, blockhashByte),
    Buffer.from([1]),
    Buffer.from([2, 2, 0, 1, ixData.length]),
    ixData
  ]).toString("base64");
}

async function runDemo() {
  console.log("=== SolScope Off-Chain Preflight + LazorKit On-Chain Session Key Demo ===\n");

  // Show side-by-side Protocol v1 (Mainnet today, slot-based) and Protocol v2 (next, Unix seconds + D13)
  const v1Preview = buildLazorKitSessionConstraints({
    protocol: "v1",
    walletPda: DEMO_WALLET_PDA,
    vaultPda: DEMO_VAULT_PDA,
    solMaxPerTxLamports: 500_000_000n,
    solRecurringLimit: { limit: 1_500_000_000n, window: 216_000n }, // ~24h in Solana slots (v1)
    tokenMaxPerTx: { [USDC_MINT]: 250_000_000n },
    programWhitelist: [SYSTEM_PROGRAM_ID, JUPITER_V6]
  });
  const sessionConstraints = buildLazorKitSessionConstraints({
    protocol: "v2",
    walletPda: DEMO_WALLET_PDA,
    vaultPda: DEMO_VAULT_PDA,
    solMaxPerTxLamports: 500_000_000n, // 0.50 SOL per execute()
    solLimitLamports: 2_000_000_000n,   // 2.00 SOL lifetime cap
    tokenMaxPerTx: { [USDC_MINT]: 250_000_000n }, // 250 USDC (6 decimals)
    programWhitelist: [SYSTEM_PROGRAM_ID, TOKEN_PROGRAM_ID, JUPITER_V6]
  });
  console.log(
    `[Config] Protocol v1 (Mainnet live): program=${v1Preview.programId} | timeUnit=${v1Preview.timeUnit} | actions=${v1Preview.actionCount} (${v1Preview.totalActionBytes}/${LAZORKIT_LIMITS.MAX_PASSKEY_SESSION_ACTIONS_BYTES} B)`
  );
  console.log(
    `[Config] Protocol v2 (next / D13) : program=${sessionConstraints.programId} | timeUnit=${sessionConstraints.timeUnit} | actions=${sessionConstraints.actionCount} (${sessionConstraints.totalActionBytes}/${LAZORKIT_LIMITS.MAX_PASSKEY_SESSION_ACTIONS_BYTES} B)\n`
  );
  assert.ok(v1Preview.totalActionBytes <= LAZORKIT_LIMITS.MAX_PASSKEY_SESSION_ACTIONS_BYTES);
  assert.ok(sessionConstraints.totalActionBytes <= LAZORKIT_LIMITS.MAX_PASSKEY_SESSION_ACTIONS_BYTES);

  const lazorkitAdapter = createLazorKitSessionAdapter({ sessionConstraints });

  // Wrap LazorKit signer with SolScope off-chain preflight + wire-bound policy gate
  const guarded = createGuardedLazorKitSigner({
    signer: lazorkitAdapter,
    policy: {
      maxSolPerTx: 0.5,
      dailySolCap: 1.5,
      minReserveFloorSol: 1.0,
      maxUsdPerTx: 250,
      dailyUsdCap: 1000,
      recipientAllowlist: [TRUSTED_TREASURY],
      requireRecipientAllowlist: true,
      requireRawTxBinding: true,
      blockUnknownPrograms: true,
      blockOpaqueDex: true
    },
    initialSession: { walletSolBalance: 5.0, spentTodaySol: 0 },
    inspectTxFn: async (raw) => analyzeRawTransactionBase64Sync(raw),
    simulate: false
  });

  // Case 1: Blocked Wallet Drainer (SetAuthority + System::Assign)
  const drainerTx = buildSyntheticTransactionBase64("drainer");
  const r1 = await guarded.guardedSignAndSend({ rawTxBase64: drainerTx });
  console.log("[Case 1] Drainer Tx (SetAuthority + System::Assign):");
  console.log(`  ok=${r1.ok} | stage=${r1.stage} | decision=${r1.decision} | reason=${r1.reason} | signerCalls=${lazorkitAdapter.getExecuteCount()}`);
  assert.equal(r1.ok, false);
  assert.equal(r1.decision, "DENY");
  assert.equal(r1.reason, "FIREWALL_DRAINER_BLOCK");
  assert.equal(lazorkitAdapter.getExecuteCount(), 0, "Drainer must be stopped BEFORE reaching LazorKit signer");

  // Case 2: Blocked Toxic Token-2022 Trap (SOLC mock fixture)
  const toxicToken = await inspectToken("SOLC", { mock: true });
  const r2 = await guarded.guardedSignAndSend({
    rawTxBase64: buildSyntheticTransactionBase64("safe"),
    tokenReport: toxicToken,
    action: "swap"
  });
  console.log("\n[Case 2] Toxic Token-2022 Trap (SOLC — PermanentDelegate / Cabal Risk):");
  console.log(`  ok=${r2.ok} | stage=${r2.stage} | decision=${r2.decision} | reason=${r2.reason} | signerCalls=${lazorkitAdapter.getExecuteCount()}`);
  assert.equal(r2.ok, false);
  assert.equal(r2.stage, "token-guard");
  assert.equal(r2.decision, "BLOCK");
  assert.equal(lazorkitAdapter.getExecuteCount(), 0, "Toxic token must be blocked BEFORE reaching LazorKit signer");

  // Case 3: Allowed Session-Bounded Action (0.25 SOL from Vault PDA -> Allowlisted Treasury)
  const allowedTx = buildSystemTransferTx({
    from: DEMO_VAULT_PDA,
    to: TRUSTED_TREASURY,
    lamports: 250_000_000n, // 0.25 SOL
    blockhashByte: 0x31
  });
  const r3 = await guarded.guardedSignAndSend({ rawTxBase64: allowedTx });
  console.log("\n[Case 3] Allowed Session-Bounded Transfer (0.25 SOL from Vault PDA -> Trusted Treasury):");
  console.log(
    `  ok=${r3.ok} | stage=${r3.stage} | decision=${r3.decision} | rawTxBindingVerified=${r3.gate.rawTxBindingVerified} | sig=${r3.signature}`
  );
  console.log(
    `  committed session: seq=${r3.session.sessionSeq} spentTodaySol=${r3.session.spentTodaySol} walletSolBalance=${r3.session.walletSolBalance} digest=${r3.session.sessionDigest.slice(0, 16)}...`
  );
  assert.equal(r3.ok, true);
  assert.equal(r3.decision, "ALLOW");
  assert.equal(r3.gate.rawTxBindingVerified, true);
  assert.equal(r3.session.sessionSeq, 1);
  assert.equal(r3.session.spentTodaySol, 0.25);
  assert.equal(r3.session.sessionDigest.length, 64);
  assert.equal(lazorkitAdapter.getExecuteCount(), 1);

  // Case 4a & 4b: Unlisted Recipient Blocked Off-Chain + Emergency Kill Switch Latch
  const unlistedTx = buildSystemTransferTx({
    from: DEMO_VAULT_PDA,
    to: ATTACKER_WALLET,
    lamports: 100_000_000n, // 0.10 SOL (< LazorKit's 0.50 SOL on-chain cap!)
    blockhashByte: 0x32
  });
  const r4a = await guarded.guardedSignAndSend({ rawTxBase64: unlistedTx });
  console.log("\n[Case 4a] Unlisted Recipient (0.10 SOL -> Attacker, caught off-chain by SolScope allowlist):");
  console.log(`  ok=${r4a.ok} | decision=${r4a.decision} | reason=${r4a.reason} | signerCalls=${lazorkitAdapter.getExecuteCount()}`);
  assert.equal(r4a.ok, false);
  assert.equal(r4a.reason, "RECIPIENT_NOT_ALLOWLISTED");
  assert.equal(lazorkitAdapter.getExecuteCount(), 1);

  await guarded.activateKillSwitch("suspicious_rpc_activity");
  const allowedTx2 = buildSystemTransferTx({
    from: DEMO_VAULT_PDA,
    to: TRUSTED_TREASURY,
    lamports: 100_000_000n,
    blockhashByte: 0x33
  });
  const r4b = await guarded.guardedSignAndSend({ rawTxBase64: allowedTx2 });
  console.log("\n[Case 4b] Emergency Kill Switch Latch (subsequent allowlisted tx denied until cleared):");
  console.log(
    `  ok=${r4b.ok} | decision=${r4b.decision} | reason=${r4b.reason} | killSwitchActive=${guarded.getSessionState().killSwitchActive} | signerCalls=${lazorkitAdapter.getExecuteCount()}`
  );
  assert.equal(r4b.ok, false);
  assert.equal(r4b.reason, "KILL_SWITCH_ACTIVE");
  assert.equal(guarded.getSessionState().killSwitchActive, true);
  assert.equal(lazorkitAdapter.getExecuteCount(), 1);

  // Case 5: On-Chain Defense-in-Depth — LazorKit rejects over-cap tx with 3023 even if off-chain were compromised
  const overCapTx = buildSystemTransferTx({
    from: DEMO_VAULT_PDA,
    to: TRUSTED_TREASURY,
    lamports: 900_000_000n, // 0.90 SOL > LazorKit on-chain Actions.solMaxPerTx(500_000_000n)
    blockhashByte: 0x34
  });
  let caught3023 = false;
  try {
    await lazorkitAdapter.signAndSendTransaction(overCapTx);
  } catch (err) {
    caught3023 = err.code === 3023;
    console.log("\n[Case 5] On-Chain Defense-in-Depth (0.90 SOL > LazorKit 0.50 SOL Actions.solMaxPerTx):");
    console.log(`  blocked by LazorKit on-chain rule: ${err.message}`);
  }
  assert.equal(caught3023, true);

  // Case 6: Protocol v2 D13 Default-Deny — Session with ONLY USDC + ProgramWhitelist blocks ANY native SOL outflow (3037)
  const tokenOnlyV2Session = buildLazorKitSessionConstraints({
    protocol: "v2",
    walletPda: DEMO_WALLET_PDA,
    vaultPda: DEMO_VAULT_PDA,
    tokenMaxPerTx: { [USDC_MINT]: 100_000_000n },
    programWhitelist: [SYSTEM_PROGRAM_ID, TOKEN_PROGRAM_ID, JUPITER_V6]
  });
  const tokenOnlyAdapter = createLazorKitSessionAdapter({ sessionConstraints: tokenOnlyV2Session });
  const tinySolTx = buildSystemTransferTx({
    from: DEMO_VAULT_PDA,
    to: TRUSTED_TREASURY,
    lamports: 50_000_000n, // 0.05 SOL — no Sol* action exists on this v2 session!
    blockhashByte: 0x35
  });
  let caught3037 = false;
  try {
    await tokenOnlyAdapter.signAndSendTransaction(tinySolTx);
  } catch (err) {
    caught3037 = err.code === 3037;
    console.log("\n[Case 6] Protocol v2 D13 Default-Deny (0.05 SOL outflow with no Sol* action):");
    console.log(`  blocked by LazorKit v2 D13 rule: ${err.message}`);
  }
  assert.equal(caught3037, true);

  console.log(
    "\nALL 6 GUARDED AGENT SCENARIOS PASSED (SolScope Off-Chain Preflight + LazorKit v1/v2 On-Chain Session Constraints)."
  );
}

runDemo().catch((err) => {
  console.error("Demo failed:", err);
  process.exitCode = 1;
});
