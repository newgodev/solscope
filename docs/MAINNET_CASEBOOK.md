# SolScope v1.3.0 — Live Solana Mainnet Forensic Casebook

All live captures below were executed against **Solana Mainnet-Beta** (`Dec 23–24, 2026`) using **zero paid API keys** (`node bin/solscope.js <MINT> --json` and the live browser scanner), alongside deterministic offline benchmark fixtures (`--mock` and `fixtures/*.csv`) clearly separated below.

> **Methodology Note (Browser vs CLI & Liquidity):** DEX liquidity lists **Total Solana DEX Liquidity / Top Single Pool Liquidity** (exit-cost math always uses the deepest single pool rather than inflated cross-pool sums). The zero-key browser scanner computes a fast local advisory heuristic from public RPC + DexScreener, whereas the Node CLI/MCP engine incorporates Jupiter live round-trip quotes, extended authority/pool checks, and optional server-side Solscan Pro v2 + Birdeye Data enrichment.

## Live Mainnet Captures (Zero API Keys)

| Token | Mint | Standard (Raw Bytes) | Decoded Token-2022 TLV / Authority State (Configured vs Active) | CLI Risk / Browser Verdict | DEX Liq (Total / Top Pool) | Live Cluster Verdict | Snapshot Slot |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **USDG** | `2u1tszSe...WjGWH` | Token-2022 (`866 B`) | **8 extensions**: `PermanentDelegate` **ACTIVE** (regulated issuer), `TransferFeeConfig` **0 bps (configured)**, `TransferHook` (`programId=null`), `MintCloseAuthority`, `ConfidentialTransferMint`, `ConfidentialTransferFeeConfig`, `MetadataPointer`, `TokenMetadata` | CLI `44/100` (ELEVATED) · Web `BLOCK` | `$29.1M` total / `$18.40M` top pool | `UNAVAILABLE` *(0-key browser)* / coverage-bounded | `485061120` |
| **NVDAx** | `Xsc9qvGR...mx9qEh` | Token-2022 (`679 B`) | **8 extensions**: `PermanentDelegate` **ACTIVE**, `Pausable` (#26, **not paused**), `DefaultAccountState` (**Initialized**), `ScaledUiAmount`, `TransferHook` (`programId=null`), `ConfidentialTransferMint`, `MetadataPointer`, `TokenMetadata` | CLI `92/100` (CRITICAL) · Web `BLOCK` | `$2.35M+` total / `$1.80M+` top pool | Coverage-bounded *(0-key RPC)* | `485061120` |
| **PYUSD** | `2b1kV6Dk...u24GXo` | Token-2022 (`866 B`) | **8 extensions**: `PermanentDelegate` **ACTIVE** (regulated issuer), `TransferFeeConfig` **0 bps (configured)**, `TransferHook` (`programId=null`), `MintCloseAuthority`, `ConfidentialTransferMint`, `ConfidentialTransferFeeConfig`, `MetadataPointer`, `TokenMetadata` | CLI `44/100` (ELEVATED) · Web `BLOCK` | `$37.65M` total / `$20.5M` top pool | `UNAVAILABLE` *(fail-closed)* | `484979846` |
| **BERN** | `CKfatsPM...wMCWxo` | Token-2022 (`278 B`) | **1 extension**: `TransferFeeConfig` **269 bps ACTIVE** *(epoch-aware: 420 bps prior to epoch 698, 269 bps active at epoch 1122+; >=100 bps tax never headlines `ALLOW`)* | CLI `49/100` (ELEVATED) · Web `LIMIT (36/100)` | `$234.4K` total / `$198K` top pool | `UNAVAILABLE` *(fail-closed)* | `484979858` |
| **WHOOPZEE** | `68ZWJjjn...ZdTXKa` | Token-2022 (`516 B`) | **3 extensions**: `TransferFeeConfig` **300 bps ACTIVE**, `MetadataPointer`, `TokenMetadata` | CLI `75/100` (CRITICAL) · Web `LIMIT` | `$8.1K` top pool (`$10k` exit >55%) | Coverage-bounded *(Raydium pool excluded)* | `484979915` |
| **JitoSOL** | `J1toso1u...kGCPn` | SPL Token (`82 B`) | Classic SPL **Liquid Staking Token** — mint authority recognized as **Stake-Pool Withdraw Authority** (mints/burns on stake deposit/withdrawal, NOT arbitrary team inflation) | CLI `LOW/MODERATE` · Web `ALLOW (14/100)` | `$20M+` deep pools (`$10k` exit <0.6%) | `UNAVAILABLE` *(deep-history vaults fail-closed)* | `485115000` |
| **RAY** | `4k3Dyjzv...3QrkX6R` | SPL Token (`82 B`) | None (classic SPL); top vaults labeled (`Binance Cold`, `Raydium Treasury`) | CLI `23/100` (MODERATE) · Web `ALLOW` | `$11.52M` total / `$7.9M` top pool | `UNAVAILABLE` *(duplicate owners aggregated; 0 fake red cards)* | `484979868` |
| **BONK** | `DezXAZ8z...pPB263` | SPL Token (`82 B`) | None (classic SPL) | CLI `23/100` (MODERATE) · Web `ALLOW` | `$615.2K+` top pool | `UNAVAILABLE` / coverage-bounded | `484979888` |

## Offline Deterministic Benchmark Fixtures (`--mock` & `fixtures/*.csv`)

### 1. Cabal-Collapse Benchmark (`node bin/solscope.js clusters SOLC --mock`)
- **Explicitly Offline Synthetic Fixture** (never mixed with live mainnet data; `--mock` rejects unknown/live mints rather than fabricating clean results).
- **Input:** `7` top wallets (`42.3%` combined; max single wallet `9.4%`).
- **Detected Cluster (`ACTOR-1`):** `5` wallets linked by shared SOL funder + `4`-slot span -> **`38.4%` combined supply**.
- **Effective Groups:** `7 wallets -> 3 effective groups` (**`57.1%` collapse ratio**).
- **HHI Concentration Jump:** `rawHhi = 307 -> effectiveHhi = 1,478` (**`+1,171` HHI jump**).
- **Verdict:** `CABAL_ALERT`.

### 2. Runnable Bundled CSV Signal Audit (`node bin/solscope.js clusters --csv fixtures/signals.csv --trades fixtures/trades.csv`)
- **Bundled fixtures:** `fixtures/signals.csv` (2 alerts) + `fixtures/trades.csv` (8 trades across 4 co-buying wallets).
- **Result:** `1 / 2` alerts flagged as Sybil (`50%`), `Jaccard = 1.0` co-buy pairs caught cleanly across both CLI and Browser Tab 3.

### 3. Pre-Sign Transaction Firewall Benchmarks & Build-and-Break Sandbox (`npm test` -> `180 / 180 PASS`)
- **Legacy Multi-Instruction Drainer (`SetAuthority` + `System::Assign`):** `DRAINER_BLOCK (100/100)`, `allowSign: false`, `exit 2`.
- **Versioned v0 + ALT + Unlimited Approve:** `DRAINER_BLOCK (55/100)`, `allowSign: false`, `exit 2`.
- **SPL `Transfer` / `TransferChecked` Outflow (`DRN-006`):** `WARN (20/100)`, `allowSign: false` (caught in both Node & Browser!).
- **SPL `CloseAccount` Owner / Fee-Payer Rent Sweep (`DRN-004`):** `WARN (35/100)`, `allowSign: false`.
- **System `CreateAccount` 5 SOL Drain (`DRN-006 + DRN-002`):** `DRAINER_BLOCK (95/100)`, `allowSign: false`.
- **Stake::Authorize Takeover (`DRN-005`):** `DRAINER_BLOCK (55/100)`, `allowSign: false`.
- **Malformed Wire Input (`"AAAA"`) & Trailing Wire Garbage:** Rejected fail-closed in BOTH Node & Browser.
- **0.01 SOL Transfer + SPL Memo v2:** `SAFE / NO_DRAINER_HIT (0/100)`, `allowSign: true`, `exit 0`.
