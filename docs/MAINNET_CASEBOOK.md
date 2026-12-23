# SolScope v1.0.0 — Live Solana Mainnet Forensic Casebook

All captures below were executed **live against Solana Mainnet-Beta** on **December 23, 2026** using **zero paid API keys** (`node bin/solscope.js <MINT> --json`) via public Solana JSON-RPC + DexScreener + Jupiter, alongside our deterministic cabal-bundle benchmark (`--mock`).

## Live Mainnet Captures (Slots `484,979,846` – `484,979,935`)

| Token | Mint | Standard (Raw Bytes) | Decoded Token-2022 TLV Extensions | Risk Score | DEX Liquidity | 16-Rule 5-State Signals (`A/O/P/U/NA`) | Zero-Key Wallet-Cluster Verdict | Slot / Latency |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **PYUSD** | `2b1kV6Dk...u24GXo` | Token-2022 (`866 B`) | **8 extensions**: `MintCloseAuthority`, `PermanentDelegate`, `TransferFeeConfig`, `ConfidentialTransferMint`, `ConfidentialTransferFeeConfig`, `TransferHook`, `MetadataPointer`, `TokenMetadata` | `44/100` (ELEVATED) | `$37,653,148` | `0A / 2O / 4P / 10U / 0NA` | `UNAVAILABLE` *(missing RPC holder list -> never faked as pass)* | `484979846` (`2.18s`) |
| **BERN** | `CKfatsPM...wMCWxo` | Token-2022 (`278 B`) | **1 extension**: `TransferFeeConfig` (on-chain transfer tax decoded from raw TLV) | `49/100` (ELEVATED) | `$234,391` | `0A / 0O / 7P / 9U / 0NA` | `UNAVAILABLE` *(6 top wallets probed; deep history skipped cleanly)* | `484979858` (`1.98s`) |
| **WHOOPZEE** *(live wild)* | `68ZWJjjn...ZdTXKa` | Token-2022 (`516 B`) | **3 extensions**: `MetadataPointer`, `TransferFeeConfig`, `TokenMetadata` | **`75/100` (CRITICAL)** | `$9,866` | `1A / 1O / 8P / 2U / 4NA` *(young token -> 7D/30D properly `N/A`)* | `INDEPENDENT_PASS` (`10w -> 10a`, 6 probed) | `484979915` (`2.73s`) |
| **GROKAMI** *(live wild)* | `AUpmNmDV...9kpump` | Token-2022 (`377 B`) | **2 extensions**: `MetadataPointer`, `TokenMetadata` *(Pump.fun launchpad)* | **`57/100` (HIGH)** | `$13,332` | `0A / 1O / 9P / 6U / 0NA` | `INDEPENDENT_PASS` (`10w -> 10a`, 6 probed) | `484979935` (`1.49s`) |
| **RAY** | `4k3Dyjzv...3QrkX6R` | SPL Token (`82 B`) | None (classic SPL) | `18/100` (MODERATE) | `$11,520,994` | `1A / 0O / 8P / 7U / 0NA` | `INDEPENDENT_PASS` (`5w -> 5a`, 5 probed) | `484979868` (`3.89s`) |
| **BONK** | `DezXAZ8z...pPB263` | SPL Token (`82 B`) | None (classic SPL) | `23/100` (MODERATE) | `$615,231` | `0A / 0O / 10P / 6U / 0NA` | `INDEPENDENT_PASS` (`10w -> 10a`, 6 probed) | `484979888` (`3.85s`) |
| **USDC** | `EPjFWdd5...TDt1v` | SPL Token (`82 B`) | None (classic SPL; Mint + Freeze active -> issuer observation) | `20/100` (MODERATE) | `$4,064,142` | `0A / 2O / 4P / 10U / 0NA` | `UNAVAILABLE` *(fail-closed)* | `484979906` (`1.33s`) |

## Deterministic Cabal-Collapse Benchmark (`solscope clusters SOLC --mock`)

Demonstrates how **SolScope v1.0.0** collapses coordinated multi-wallet holdings via Union-Find across **shared first-SOL funder** + **synchronized Jito slot-window (`<=30` slots)** edges:

- **Input:** `7` top non-pool holders (`42.3%` raw top-holder supply; max single wallet only `9.4%` — invisible to naive single-holder checks)
- **Detected Cluster (`ACTOR-1`):** `5` wallets linked by shared SOL funder + `4`-slot entry span -> **`38.4%` single-actor supply**
- **Effective Independent Actors:** `7 wallets -> 3 actors` (**`57.1%` collapse ratio**)
- **HHI Concentration Jump:** `rawHhi = 307 -> effectiveHhi = 1,482` (**`+1,175` HHI jump**)
- **Verdict:** `CABAL_ALERT` (emits both `coordinated-co-buyers` and `effective-actor-collapse` alerts in the 16-rule 5-state matrix)

## Reproduce in 1 Command

```bash
# Live mainnet Token-2022 & wallet-cluster audit (zero API keys)
node bin/solscope.js PYUSD
node bin/solscope.js 68ZWJjjnxdnLD7p9A2qrGtSjUdNQJFW29B9haqZdTXKa

# Live wallet-cluster collapse (mainnet or offline deterministic cabal demo)
node bin/solscope.js clusters RAY
node bin/solscope.js clusters SOLC --mock

# Offline CSV alert-history audit (subsumes CSV-only wallet-cluster tools)
node bin/solscope.js clusters --csv signals.csv --trades trades.csv --json
```

## Pre-Sign Transaction Drainer Firewall Benchmarks (`solscope tx`)

```bash
# Legacy Multi-Instruction Drainer (SPL SetAuthority AccountOwner + System::Assign) -> exit 2 (DRAINER_BLOCK)
node bin/solscope.js tx drainer --mock

# Versioned v0 Transaction with Address Lookup Table + u64::MAX Unlimited Approve -> exit 2 (DRAINER_BLOCK)
node bin/solscope.js tx v0-approve --mock

# Legitimate 0.01 SOL Transfer + SPL Memo v2 -> exit 0 (SAFE)
node bin/solscope.js tx safe --mock
```
