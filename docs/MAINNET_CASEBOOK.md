# SolScope v1.2.0 — Live Solana Mainnet Forensic Casebook

All live captures below were executed against **Solana Mainnet-Beta** (`Dec 23–24, 2026`) using **zero paid API keys** (`node bin/solscope.js <MINT> --json` and the live browser scanner), alongside deterministic offline benchmark fixtures (`--mock`) clearly separated below.

## Live Mainnet Captures (Zero API Keys)

| Token | Mint | Standard (Raw Bytes) | Decoded Token-2022 TLV State (Configured vs Active) | CLI Risk Score | DEX Liquidity | Live Cluster Verdict | Snapshot Slot |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **USDG** | `2u1tszSe...WjGWH` | Token-2022 (`866 B`) | **8 extensions**: `PermanentDelegate` **ACTIVE**, `TransferFeeConfig` **0 bps (configured)**, `TransferHook` (`programId=null`), `MintCloseAuthority`, `ConfidentialTransferMint`, `ConfidentialTransferFeeConfig`, `MetadataPointer`, `TokenMetadata` | `44/100` (ELEVATED) | `$18.40M+` | `No links detected` *(coverage-bounded)* | `485061120` |
| **NVDAx** | `Xsc9qvGR...mx9qEh` | Token-2022 (`679 B`) | **8 extensions**: `PermanentDelegate` **ACTIVE**, `Pausable` (#26, **not paused**), `DefaultAccountState` (**Initialized**), `ScaledUiAmount`, `TransferHook` (`programId=null`), `ConfidentialTransferMint`, `MetadataPointer`, `TokenMetadata` | `92/100` (CRITICAL) | `$2.35M+` | `No links detected` *(coverage-bounded)* | `485061120` |
| **PYUSD** | `2b1kV6Dk...u24GXo` | Token-2022 (`866 B`) | **8 extensions**: `PermanentDelegate` **ACTIVE**, `TransferFeeConfig` **0 bps (configured)**, `TransferHook` (`programId=null`), `MintCloseAuthority`, `ConfidentialTransferMint`, `ConfidentialTransferFeeConfig`, `MetadataPointer`, `TokenMetadata` | `44/100` (ELEVATED) | `$37.65M` | `UNAVAILABLE` *(fail-closed)* | `484979846` |
| **BERN** | `CKfatsPM...wMCWxo` | Token-2022 (`278 B`) | **1 extension**: `TransferFeeConfig` **269 bps ACTIVE** *(epoch-aware: 420 bps prior to epoch 698, 269 bps active at current epoch 1122)* | `49/100` (ELEVATED) | `$234.4K` | `UNAVAILABLE` *(fail-closed)* | `484979858` |
| **WHOOPZEE** | `68ZWJjjn...ZdTXKa` | Token-2022 (`516 B`) | **3 extensions**: `TransferFeeConfig` **300 bps ACTIVE**, `MetadataPointer`, `TokenMetadata` | `75/100` (CRITICAL) | `$8.1K` | `No links detected` *(Raydium pool excluded)* | `484979915` |
| **RAY** | `4k3Dyjzv...3QrkX6R` | SPL Token (`82 B`) | None (classic SPL) | `23/100` (MODERATE) | `$11.52M` | `UNAVAILABLE` *(duplicate owner accounts aggregated; deep-history vaults fail-closed)* | `484979868` |
| **BONK** | `DezXAZ8z...pPB263` | SPL Token (`82 B`) | None (classic SPL) | `23/100` (MODERATE) | `$615.2K` | `UNAVAILABLE` / coverage-bounded | `484979888` |

## Offline Deterministic Benchmark Fixtures (`--mock` Only)

### 1. Cabal-Collapse Benchmark (`node bin/solscope.js clusters SOLC --mock`)
- **Explicitly Offline Synthetic Fixture** (never mixed with live mainnet data; `--mock` rejects unknown/live mints rather than fabricating clean results).
- **Input:** `7` top wallets (`42.3%` combined; max single wallet `9.4%`).
- **Detected Cluster (`ACTOR-1`):** `5` wallets linked by shared SOL funder + `4`-slot span -> **`38.4%` combined supply**.
- **Effective Groups:** `7 wallets -> 3 effective groups` (**`57.1%` collapse ratio**).
- **HHI Concentration Jump:** `rawHhi = 307 -> effectiveHhi = 1,478` (**`+1,171` HHI jump**).
- **Verdict:** `CABAL_ALERT`.

### 2. Pre-Sign Transaction Firewall Benchmarks (`node bin/solscope.js tx <fixture> --mock`)
- **Legacy Multi-Instruction Drainer (`SetAuthority` + `System::Assign`):** `DRAINER_BLOCK (100/100)`, `allowSign: false`, `exit 2`.
- **Versioned v0 + ALT + Unlimited Approve:** `DRAINER_BLOCK (55/100)`, `allowSign: false`, `exit 2`.
- **SPL `CloseAccount` Fee-Payer Rent Sweep:** `WARN (35/100)`, `DRN-004`, `allowSign: false`.
- **System `CreateAccount` 5 SOL Drain:** `DRAINER_BLOCK (95/100)`, `DRN-006 + DRN-002`, `allowSign: false`.
- **Stake::Authorize Takeover:** `DRAINER_BLOCK (55/100)`, `DRN-005`, `allowSign: false`.
- **Malformed Wire Input (`"AAAA"`):** Rejected fail-closed (never returns `NO_DRAINER_HIT`).
- **0.01 SOL Transfer + SPL Memo v2:** `SAFE / NO_DRAINER_HIT (0/100)`, `allowSign: true`, `exit 0`.
