# SolScope v1.4.4 — Live Solana Mainnet Forensic Casebook

All live captures below were executed against **Solana Mainnet-Beta** (`Dec 23–24, 2026`) using **zero paid API keys** (`node bin/solscope.js <MINT> --json` and the live browser scanner), alongside deterministic offline benchmark fixtures (`--mock`, `fixtures/*.csv`, and `fixtures/partner-contracts/*.json`) clearly separated below.

> **Methodology Note (Browser = CLI Parity & Liquidity):** Starting in `v1.4.0`, Browser and CLI run the **exact same unified execution risk formula, 3-second trade ticket, policy gate digest, and SHA-256 audit bundle verifier** (verified bit-for-bit across 9 mint archetypes and 12 tx scenarios in `test/v14.test.js`). DEX liquidity lists **Total Solana DEX Liquidity / Top Single Pool Liquidity**, and exit-cost estimates prefer live Jupiter Lite CLMM quotes with transparent `x*y=k` fallback.

## Live Mainnet Captures (Zero API Keys)

| Token | Mint | Standard (Raw Bytes) | Decoded Token-2022 TLV / Authority State (Configured vs Active) | Unified Risk & Verdict (CLI = Browser) | DEX Liq (Total / Top Pool) | Live Cluster Verdict | Snapshot Slot |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **USDG** | `2u1tszSe...WjGWH` | Token-2022 (`866 B`) | **8 extensions**: `PermanentDelegate` **ACTIVE** (regulated issuer), `TransferFeeConfig` **0 bps (configured)**, `TransferHook` (`programId=null`), `MintCloseAuthority`, `ConfidentialTransferMint`, `ConfidentialTransferFeeConfig`, `MetadataPointer`, `TokenMetadata` | `44/100` (ELEVATED · `LIMIT`) | `$29.3M` total / `$18.40M` top pool | `UNAVAILABLE` *(0-key browser)* / `atMostEffectiveActors` bounded | `485061120` |
| **NVDAx** | `Xsc9qvGR...mx9qEh` | Token-2022 (`679 B`) | **8 extensions**: `PermanentDelegate` **ACTIVE** *(Regulated RWA Custody)*, `Pausable` (#26, **not paused**), `DefaultAccountState` (**Initialized**), `ScaledUiAmount` *(1.003× dividend multiplier)*, `TransferHook` (`programId=null`), `ConfidentialTransferMint`, `MetadataPointer`, `TokenMetadata` | `48/100` (ELEVATED · Regulated RWA `LIMIT` with live quote; `53` w/ `--no-quotes`, cleanly below `WHOOPZEE` 75 CRIT) | `$4.63M+` total / `$2.35M+` top pool | Coverage-bounded *(0-key ATA timing)* | `485061120` |
| **PYUSD** | `2b1kV6Dk...u24GXo` | Token-2022 (`866 B`) | **8 extensions**: `PermanentDelegate` **ACTIVE** (regulated issuer), `TransferFeeConfig` **0 bps (configured)**, `TransferHook` (`programId=null`), `MintCloseAuthority`, `ConfidentialTransferMint`, `ConfidentialTransferFeeConfig`, `MetadataPointer`, `TokenMetadata` | `44/100` (ELEVATED · `LIMIT`) | `$37.65M` total / `$20.5M` top pool | `UNAVAILABLE` *(fail-closed)* | `484979846` |
| **BERN** | `CKfatsPM...wMCWxo` | Token-2022 (`278 B`) | **1 extension**: `TransferFeeConfig` **269 bps ACTIVE** *(epoch-aware: 420 bps prior to epoch 698, 269 bps active at epoch 1122+; >=100 bps tax never headlines `ALLOW`)* | `49/100` (ELEVATED · `LIMIT`) | `$234.4K` total / `$198K` top pool | `UNAVAILABLE` *(fail-closed)* | `484979858` |
| **WHOOPZEE** | `68ZWJjjn...ZdTXKa` | Token-2022 (`516 B`) | **3 extensions**: `TransferFeeConfig` **300 bps ACTIVE**, `MetadataPointer`, `TokenMetadata` | `75/100` (CRITICAL · `BLOCK`) | `$8.1K` top pool (`$10k` exit >55%) | Coverage-bounded *(Raydium pool excluded)* | `484979915` |
| **JitoSOL** | `J1toso1u...kGCPn` | SPL Token (`82 B`) | Classic SPL **Liquid Staking Token** — mint authority recognized as **Stake-Pool Withdraw Authority** (mints/burns on stake deposit/withdrawal, NOT arbitrary team inflation) | `9/100` (LOW · `ALLOW`) | `$6.69M+` live DEX pools (`$10k` exit `0.04%`) | `UNAVAILABLE` *(0% funder cov.)* | `485061120` |
| **RAY** | `4k3Dyjzv...3QrkX6R` | SPL Token (`82 B`) | None (classic SPL); top vaults labeled (`Binance Cold`, `Raydium Treasury`) | `18/100` (MODERATE · `ALLOW` w/ live quote; `23` w/ `--no-quotes`) | `$11.52M` total / `$7.9M` top pool | `UNAVAILABLE` *(duplicate owners aggregated; 0 fake red cards)* | `484979868` |
| **BONK** | `DezXAZ8z...pPB263` | SPL Token (`82 B`) | None (classic SPL) | `23/100` (MODERATE · `ALLOW`) | `$615.2K+` total DEX | `UNAVAILABLE` / coverage-bounded | `484979888` |


## Live Authenticated Solscan Pro API v2 Level 2 Captures (`Dec 24, 2026` — 150M CU Live Key)

All rows below were executed LIVE with a server-side Solscan Pro API v2 Level 2 key (`SOLSCAN_API_KEY` in `.env`, never exposed to the browser) using SolScope's **2-hop `/account/metadata/multi` public CEX/bridge funder filter** and unwrapped `data.data` `/token/historical-data` + `/token/price-ohlcv`:

| Token | Mint | Live Solscan Signals | 2-Hop Excluded Public CEX/Bridge Funders | Live Cluster Verdict | Verified Proof / Trend Highlight |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **KolMas** | `3hZDcUFZ...pump` | `15/16` live | None (`0` — private EOA confirmed) | **`CABAL_ALERT`** (`9 -> 2`, `HHI +8`) | **8 top holders funded by 1 unlabeled private EOA** (`FzbRtZGT...PNis`), genesis tx `4nUJqKgM...`, 1D vol ratio `3.62x`, drawdown `-51.39%` |
| **JUNE** | `4zNvaRvz...pump` | `15/16` live | `ChangeNow Hot Wallet 1` (2w), `Gate Hot Wallet` (2w), `Relay: Solver` (2w), `SideShift Hot Wallet` (2w) | **`UNAVAILABLE`** (0 false Sybil alerts!) | Eliminated **4/4 false-positive CEX/bridge merges** while staying fail-closed on off-chain exchange provenance |
| **WHOOPZEE** | `68ZWJjjn...TXKa` | **`16/16` live** (`0` unavail) | `Binance 2` (2w) | **`COORDINATED_OBSERVATION`** (`8/9`, `HHI +13`) | Real private-EOA `ACTOR-1` (`2` wallets = `5.08%`, funder `F34LNYMM...vQDm`) + `300 bps` tax + `100` swaps (`$3,397`) + `-11.78%` 1D drawdown |
| **BERN** | `CKfatsPM...CWxo` | `11/16` live | `Crypto.com Hot Wallet 2` (1w), `Gate Hot Wallet` (1w) | **`COORDINATED_OBSERVATION`** (`8/9`, `HHI +33`) | Real private-EOA `ACTOR-1` (`2` wallets = `8.14%`, funder `8Czzjeh2...RKdr`) + `269 bps` tax + `-64.88%` 1D drawdown |
| **USDG** | `2u1tszSe...jGWH` | `15/16` live | `Robinhood Hot Wallet` (1w), `Kraken Hot Wallet` (1w) | **`INDEPENDENT_PASS`** (`5/5`) | 30D live holders `29,371 -> 32,326` (`+10.06%`), `-0.16%` OHLCV drawdown, `$77.96K` 1h swaps |
| **NVDAx** | `Xsc9qvGR...9qEh` | `15/16` live | `Coinbase Hot Wallet 3` (1w), `Bybit Wallet 10` (1w) | **`INDEPENDENT_PASS`** (`4/4`) | 30D live holders `239,962 -> 251,437` (`+4.78%`), `+47.78%` 30D supply expansion, `-41.45%` OHLCV drawdown |

## Offline Deterministic Benchmark Fixtures (`--mock`, `fixtures/*.csv` & `fixtures/partner-contracts/`)

### 1. Cabal-Collapse Benchmark (`node bin/solscope.js clusters SOLC --mock`)
- **Explicitly Offline Synthetic Fixture** (never mixed with live mainnet data; `--mock` rejects unknown/live mints).
- **Input:** `7` top wallets (`42.3%` combined; max single wallet `9.4%`).
- **Detected Cluster (`ACTOR-1`):** `5` wallets linked by shared SOL funder + `4`-slot span -> **`38.4%` combined supply** (`atMostEffectiveActors = 3`, `57.1%` collapse, `+1,171` HHI jump, verdict `CABAL_ALERT`).

### 2. 8-Alert Pre-Signal CSV & 2%/Side Follower Outcome Replay (`node bin/solscope.js clusters --csv fixtures/signals.csv --trades fixtures/trades.csv`)
- **Bundled fixtures:** `fixtures/signals.csv` (8 alerts: 4 Sybil cabal + 4 organic unlinked) + `fixtures/trades.csv` (strictly pre-signal gated; invalid/null timestamps never create false edges).
- **Result:** `4 / 8` alerts flagged Sybil (`50%`); 2%/side (`4%` round-trip) fee-adjusted follower replay proves Sybil alerts yield deeply negative net median returns vs positive net median returns on organic alerts.

### 3. 12-Scenario Wire-Byte Judge Replay + Agent Policy Gate + `DRN-008` (`npm test` -> `260 / 260 PASS`)
- Covers all 12 deterministic scenarios (Legacy `SetAuthority` + `System::Assign`, v0 + ALT Unlimited Approve, SPL `CloseAccount` fee-payer rent sweep, `System::CreateAccount` 5 SOL drain, `Stake::Authorize`, Unverified Program, Malformed `"AAAA"`, Clean `0.01 SOL + Memo`, SPL `TransferChecked` `DRN-006`, Policy Daily Cap Exceeded, Emergency Kill Switch Active, and Hidden-CPI Simulated Balance-Delta Mismatch `DRN-008`) with bit-for-bit Node = Browser SHA-256 chain verification and tamper detection.

### 4. Hash-Linked `auditBundle` & Offline Partner Contract Replay (`node bin/solscope.js bundle SOLC --mock --tx drainer --partner-fixtures --json`)
- Verifies official-shape Solscan v2 (`routers` swap dedup, `ACTIVITY_AGG_TOKEN_SWAP`, `funded_by`) + Birdeye Data (`token_security`, `2.5x` liquidity divergence lower-bound flag, raw-RPC authority rescue) + explicit `notConfirmed[]` ledger sealed under one bidirectionally verified `bundleSha256`.

### 5. Deterministic MCP Token-Efficiency Benchmark (`node bin/solscope.js benchmark --json`)
- Real measured compact-brief payload reduction vs full forensic report: **`SOLC`: 34,783 B -> 906 B (`97.4%` smaller)**; **`PYUSD`: 28,358 B -> 1,043 B (`96.3%` smaller)**.
