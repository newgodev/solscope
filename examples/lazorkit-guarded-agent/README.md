# SolScope + LazorKit Guarded AI Agent Example

> **The 1+1=10 Security Split:** LazorKit enforces **how much** and **which program** an agent session key can call on-chain (`3009`, `3021–3038`); SolScope enforces **whether the target token mint & wire payload are toxic** off-chain before the session key ever signs (`ALLOW / LIMIT / BLOCK` + `DRN-001..014`). Neither replaces the other — together they close both **compromised-host** and **malicious-token** risks.

A runnable Node ESM reference showing how an autonomous Solana AI agent pairs **SolScope's deterministic off-chain preflight** (`Token-2022 TLV + Wire Firewall + Wire-Bound Policy Gate`) with **LazorKit's on-chain Session Key action constraints** (`docs.lazorkit.com/concepts/session-keys`, verified against both **Protocol v1** live on Mainnet and **Protocol v2** `next`).

---

## Quickstart (Offline Dry-Run — Zero API Keys, Zero Network)

```bash
node examples/lazorkit-guarded-agent/index.mjs
```

The demo executes 6 deterministic end-to-end assertions:
1. **Drainer Intercept (`FIREWALL_DRAINER_BLOCK`):** `SetAuthority + System::Assign` drainer stopped off-chain by SolScope before reaching the LazorKit signer (`signerCalls = 0`).
2. **Toxic Token-2022 Intercept (`BLOCK`):** `SOLC` Token-2022 fixture (PermanentDelegate / cabal risk) stopped off-chain by SolScope Token Guard before signing.
3. **Allowed Session-Bounded Action (`ALLOW`):** Allowlisted `0.25 SOL` transfer from `vaultPda` passes SolScope's wire-bound policy gate (`rawTxBindingVerified: true`), passes LazorKit's serialized action rules (validated within the **16-action / 224-byte** passkey budget), and commits hash-chained session state (`sessionSeq`, `spentTodaySol`, 64-hex `sessionDigest`).
4. **Recipient Allowlist + Emergency Kill Switch Latch (`DENY`):** Unlisted `0.10 SOL` transfer (even below LazorKit's `0.50 SOL` on-chain cap) is blocked off-chain; `activateKillSwitch()` latches the session off until explicitly deactivated.
5. **On-Chain Defense-in-Depth (`3023 ActionSolMaxPerTxExceeded`):** Proves LazorKit's on-chain `Actions.solMaxPerTx` blocks an over-limit `0.90 SOL` transfer even if the off-chain host were compromised.
6. **Protocol v2 D13 Default-Deny (`3037 ActionUnlistedSolOutflow`):** Proves a v2 session carrying only `Actions.tokenMaxPerTx(USDC)` + `Actions.programWhitelist(...)` rejects any unlisted native SOL vault outflow fail-closed.

---

## LazorKit Protocol v1 (Mainnet Today) vs Protocol v2 (`next`) Reference

| Property | Protocol v1 (**Mainnet LIVE TODAY**) | Protocol v2 (`next` — Devnet / Upcoming Mainnet) |
|---|---|---|
| **npm SDK** | `@lazorkit/sdk-legacy@0.3.2` (`latest`) | `@lazorkit/sdk-legacy@2.1.0` (`next`) / `@lazorkit/sdk@1.0.0-rc.6` (`@solana/kit`) |
| **Program ID (Mainnet)** | `LazorjRFNavitUaBu5m3WaNPjU1maipvSW2rZfAFAKi` (`PROGRAM_ID_MAINNET`) | `LazorFroiVuAjcwwQ2me83vTr5nc5NRxSaTg3pmEXC8` (`PROGRAM_ID_MAINNET`) |
| **Program ID (Devnet)** | `4h3XoNReAgEcHVxcZ8sw2aufi9MTr7BbvYYjzjWDyDxS` (retiring) | `57bTNWqtYTJbWuLWASKo6GqUTAK6oFDUR5c6hEc6V8nv` (commercial)<br>`FLb7fyAtkfA4TSa2uYcAT8QKHd2pkoMHgmqfnXFXo7ao` (`PROGRAM_ID_FOUNDATION_DEVNET`) |
| **Time Unit (`expiresAt` & recurring window)** | **Absolute Solana slots** (`Actions.solRecurringLimit({ limit, window })`) | **Unix seconds** (`Actions.solRecurringLimit({ limit, windowSeconds })`) |
| **Unlisted Asset Policy** | Open unless constrained — attach explicit rules per asset | **D13 Default-Deny:** unlisted SOL -> `3037 ActionUnlistedSolOutflow` (incl. vault rent); unlisted SPL/`wSOL` -> `3038 ActionUnlistedTokenOutflow` |
| **Action Buffer Limits** | Max **16 actions**; passkey typed approval cap `MAX_PASSKEY_SESSION_ACTIONS_BYTES = 224` B (11 B header + payload per rule) | Max **16 actions** / **224 B** for passkey creation; `wSOL` (`So1111...1112`) is enforced as an SPL mint, **not** native SOL |
| **Smart Wallet PDAs** | Wallet `["wallet", user_seed]`, **Vault `["vault", wallet]`** (holds & spends funds), Authority `["authority", wallet, id_hash]`, Session `["session", wallet, session_key]`, Deferred `["deferred", wallet, authority, counter]` | Same 5 PDA roles (`lk2:` namespaced seeds & discriminators `0x21..0x24`) |

---

## Honest Trust-Boundary Architecture Table

SolScope and LazorKit enforce **strictly different layers**. Do not conflate off-chain preflight with on-chain enforcement:

| Security Control | Enforced On-Chain by **LazorKit** Smart Wallet | Checked Off-Chain Pre-Sign by **SolScope** | Why Both Matter |
|---|---|---|---|
| **Per-tx / lifetime / recurring SOL caps** (`Actions.solMaxPerTx`, `solLimit`, `solRecurringLimit`) | **Yes** — on-chain errors `3023`, `3024`, `3025` | **Yes** (`maxSolPerTx`, `dailySolCap`, `minReserveFloorSol`) | LazorKit caps blast radius even if the agent host is compromised; SolScope prevents wasted failed transactions |
| **Per-tx / lifetime / recurring SPL & `wSOL` caps** (`Actions.tokenMaxPerTx`, `tokenLimit`, `tokenRecurringLimit`) | **Yes** — on-chain errors `3026`, `3027`, `3029` (+ `3038` D13 on v2) | **Yes** (`maxUsdPerTx`, `dailyUsdCap`, `mintAllowlist`) | SolScope adds cross-token USD caps and catches unpriced/ambiguous token outflows |
| **CPI program allowlist / denylist** (`Actions.programWhitelist`, `programBlacklist`) | **Yes** — on-chain errors `3021`, `3022` | **Yes** (`blockUnknownPrograms`, `blockOpaqueDex`) | SolScope inspects instruction internals *inside* whitelisted DEXes (Jupiter v6, Raydium v4 V1/V2, Orca V1/V2, Meteora, PumpSwap) |
| **Vault / token authority safety** | **Yes** — `3030 SessionVaultOwnerChanged`, `3032 SessionTokenAuthorityChanged` | **Yes** — `DRN-001` (`SetAuthority`), `DRN-002` (`System::Assign`) | SolScope blocks malicious wires before the session key even signs |
| **Session expiry & owner revocation** | **Yes** — `3009 SessionExpired`; Owner/Admin `revokeSession(...)` (no permissionless cleanup) | **Advisory** (`activateKillSwitch()`) — client-signer latch | SolScope halts the bot immediately off-chain; LazorKit lets the human Owner revoke the Session PDA on-chain |
| **Token-2022 binary TLV traps** (`TransferFeeConfig` hidden tax / epoch bombs, `PermanentDelegate`, upgradeable `TransferHook`, `Pausable`, `DefaultAccountState=Frozen`) | No (outside generic session action rules) | **Yes** — zero-dep binary TLV decoder + `ALLOW / LIMIT / BLOCK` verdict | Prevents an agent from swapping into a toxic mint through a whitelisted DEX |
| **2-hop creator cabal & LP safety forensics** | No | **Yes** — 2-hop `funded_by` cluster collapse, Streamflow/Raydium LP lock verification, Birdeye wash-bot detection | Stops agents from buying into coordinated Sybil cabals or unlocked/illiquid pools |
| **Raw-tx cryptographic binding & trusted monotonic clock** | N/A (LazorKit executes signed instructions directly) | **Yes** (`requireRawTxBinding: true`, `useTrustedClock: true`) | Prevents forged telemetry reports or caller clock-jump daily-cap resets inside agent middleware |

---

## Live Mainnet / Devnet Wiring Pattern (`@lazorkit/sdk-legacy`)

```ts
// Verified against @lazorkit/sdk-legacy@0.3.2 (Protocol v1 — Mainnet LIVE TODAY).
// For Protocol v2 (`@lazorkit/sdk-legacy@2.1.0` / `@lazorkit/sdk@1.0.0-rc.6`), switch
// `expiresAt` & `window` to Unix seconds (`windowSeconds`) and rely on D13 default-deny (3037/3038).
import { Connection, Keypair, PublicKey, Transaction } from "@solana/web3.js";
import { LazorKitClient, Actions, ed25519, session, PROGRAM_ID_MAINNET } from "@lazorkit/sdk-legacy";
import { createGuardedLazorKitSigner } from "../../src/lazorkit-middleware.js";

const JUPITER_V6 = new PublicKey("JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4");
const USDC_MINT  = new PublicKey("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");

const connection = new Connection(process.env.SOLANA_RPC_URL, "confirmed");
const client = new LazorKitClient(connection, PROGRAM_ID_MAINNET);

// 1. On-chain hard boundary (LazorKit Session PDA)
//    - Ed25519 Owner/Admin uses `client.createSession(...)` directly.
//    - Passkey Owner uses 2-phase WebAuthn:
//        `client.prepareCreateSession(...)` -> `navigator.credentials.get({ publicKey: { challenge: prepared.challenge, ... } })` -> `client.finalizeCreateSession(prepared, webauthnResponse)`
const sessionKey = Keypair.generate();
const currentSlot = BigInt(await connection.getSlot("confirmed"));
const { instructions: createIxs, sessionPda } = await client.createSession({
  payer: payer.publicKey,
  walletPda,
  adminSigner: ed25519(ownerKp.publicKey),
  sessionKey: sessionKey.publicKey,
  expiresAt: currentSlot + 9_000n, // ~1 hour in slots (Protocol v1)
  actions: [
    Actions.programWhitelist(JUPITER_V6),
    Actions.solMaxPerTx(500_000_000n),                              // 0.5 SOL max per execute (3023)
    Actions.solLimit(2_000_000_000n),                               // 2.0 SOL lifetime cap (3024)
    Actions.solRecurringLimit({ limit: 1_500_000_000n, window: 216_000n }), // 1.5 SOL / ~24h (3025)
    Actions.tokenMaxPerTx({ mint: USDC_MINT, max: 100_000_000n })   // 100 USDC/tx (3029)
  ]
});

// 2. Off-chain semantic preflight (SolScope — blocks toxic mints & drainer wires before signing)
const guarded = createGuardedLazorKitSigner({
  signer: {
    async signAndSendTransaction(rawTxBase64) {
      // Only reached when SolScope tokenGuard === ALLOW && wire tx-firewall + policyGate === ALLOW
      const { instructions } = await client.execute({
        payer: payer.publicKey,
        walletPda,
        signer: session(sessionPda, sessionKey.publicKey),
        instructions: innerInstructionsFromWire(rawTxBase64)
      });
      const tx = new Transaction().add(...instructions);
      return await sendAndConfirm(connection, tx, [payer, sessionKey]);
    }
  },
  policy: {
    maxSolPerTx: 0.5,
    dailySolCap: 1.5,
    requireRawTxBinding: true,
    blockUnknownPrograms: true,
    blockOpaqueDex: true
  },
  initialSession: { walletSolBalance: 5.0 },
  simulate: true,
  rpcUrl: process.env.SOLANA_RPC_URL
});

// 3. Emergency revocation:
//    - Immediate off-chain halt: await guarded.activateKillSwitch("incident_response");
//    - On-chain permanent kill:  await client.revokeSession({ payer, walletPda, adminSigner: ed25519(ownerKp.publicKey), sessionPda });
```
