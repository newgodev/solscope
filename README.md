# SolScope v2.3.1 — Solana Pre-Execution Firewall, Token-2022 X-Ray & Chrome Side Panel

> **Before you swap a Solana token or sign a transaction, SolScope checks the raw on-chain bytes in under 3 seconds — catching hidden Token-2022 transfer taxes, permanent delegates, cabal wallet clusters, and wallet-drainer transactions (`DRN-001..014`) with zero API keys and zero npm dependencies.**
>
> **30-Second Judge Verification:** Open **[solanasolscope.com/?tour=judge](https://solanasolscope.com/?tour=judge)** (live `WHOOPZEE` 3% tax + cabal `BLOCK`, `12/12` tamper-evident wire replay, pre-signal CSV Sybil benchmark, and 5-layer SHA-256 `auditBundle`), or run `git clone https://github.com/newgodev/solscope && cd solscope && npm test` (**655 / 655 PASS**, ~10s, zero `npm install`).

[![Live Browser Scanner](https://img.shields.io/badge/Live_App-solanasolscope.com-14F195?style=for-the-badge)](https://solanasolscope.com/)
[![30s Judge Tour](https://img.shields.io/badge/30s_Judge_Tour-Interactive-F59E0B?style=for-the-badge)](https://solanasolscope.com/?tour=judge)
[![100s Launch Film](https://img.shields.io/badge/Launch_Film-100s_1080p-00D1FF?style=for-the-badge)](https://solanasolscope.com/demo.mp4)
[![Pitch Deck](https://img.shields.io/badge/Pitch_Deck-6_Slides_PDF-9945FF?style=for-the-badge)](https://solanasolscope.com/deck.pdf)
[![Mainnet Casebook](https://img.shields.io/badge/Casebook-Mainnet_Evidence-F59E0B?style=for-the-badge)](docs/MAINNET_CASEBOOK.md)
[![Chrome Sidebar](https://img.shields.io/badge/Chrome_Sidebar-MV3_v2.3.1-38BDF8?style=for-the-badge)](https://github.com/newgodev/solscope/releases/latest)
[![Tests](https://img.shields.io/badge/Tests-655%2F655_PASS-14F195?style=for-the-badge)](#verification--security-hardening)
[![Dependencies](https://img.shields.io/badge/npm_deps-0-14F195?style=for-the-badge)](#architecture)

Built for **Superteam Vietnam — Build Station: Winter Challenge** (`Dec 2026 – Jan 2027`).

### 1-Click Live Mainnet Deep-Links (Zero Backend · Runs Directly in Browser)
- **30-Second Guided Judge Walkthrough (All 4 Tabs):** https://solanasolscope.com/?tour=judge
- **Live 3-Second Trade Ticket + Token-2022 TLV X-Ray (`USDG` — Browser = CLI unified `30/100 ELEVATED`, PermDelegate ACTIVE, 0 bps fee, `TransferHook.programId=null`):** https://solanasolscope.com/?mint=USDG
- **Live Multi-Extension Token-2022 (`NVDAx` — PermDelegate ACTIVE, `Pausable` not paused, `DefaultAccountState=Initialized`, null Hook):** https://solanasolscope.com/?mint=NVDAX
- **Live Epoch-Aware TransferFee (`BERN` — 269 bps active since epoch 698 · `BLOCK 72–84/100` CRITICAL with 5.31% RT tax floor + verified L2 Cabal, never `ALLOW`):** https://solanasolscope.com/?mint=BERN
- **Live Wild Token-2022 Fee (`WHOOPZEE` — 300 bps ACTIVE + live Jupiter CLMM / `$1k-$10k` exit cost):** https://solanasolscope.com/?mint=WHOOPZEE
- **Live LST Stake-Pool Authority Check (`JitoSOL` — honest stake-pool withdraw authority, not arbitrary inflation):** https://solanasolscope.com/?mint=J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn
- **Interactive Build & Break Tx Sandbox + Editable Agent Policy Gate + Kill Switch + 12/12 Tamper-Evident Replay + Tx Flow SVG:** https://solanasolscope.com/?tab=tx
- **Browser RFC-4180 CSV Pre-Signal Sybil Auditor + 2%/Side Follower Outcome SVG Chart:** https://solanasolscope.com/?tab=csv
- **Best Integration Solscan v2 + Birdeye Offline Partner Contract Replay & `auditBundle.json` Exporter:** https://solanasolscope.com/?tab=casebook
- **Full Mainnet Forensic Casebook & Methodology:** [docs/MAINNET_CASEBOOK.md](docs/MAINNET_CASEBOOK.md)

---


### Live Authenticated Solscan Pro API v2 Level 2 Proof (`Dec 24, 2026` — 150M CU Verified)
- **All 7 Solscan Pro v2 endpoints live-verified `HTTP 200`:** `/token/meta`, `/token/statistic`, `/token/holders`, `/token/defi/activities`, `/account/metadata/multi` (with 2-hop genesis `funded_by` + `tx_hash`), `/token/historical-data` (`data.data`), and `/token/price-ohlcv` (`data.data`) — plus live `/token/trending` Radar.
- **2-Hop Public CEX/Bridge Filter + 2-Tier Verified Off-Curve PDA Guard (`src/solscan-client.js` + `src/cluster-engine.js` + `src/token-account-decoder.js`):**
  - **Real Live Private-EOA Cabal Caught (`KolMas`, `3hZDcUFZ...pump`):** `7` top EOA holders (`2.24%` supply) funded by ONE unlabeled private EOA (`FzbRtZGT...PNis`) + deployer tagged `serial_token_creator` -> **`CABAL_ALERT` (`9w -> 3a`)** while excluding deployer's `Bybit Wallet 10` funder.
  - **Verified Streamflow Vesting Escrow PDA (`GTR`, `CatEvkKV...debp`):** In the `2026-12-24 07:09 UTC` SHA-256-verified Solscan Pro L2 capture (and live keyed runs), deployer-initialized off-curve escrow PDA `47dGuh...w8MM` (`87.56%` supply) was verified via init tx `5gY8fFLe...` against **Streamflow (`strmRqUCoQUgGUan5YhzUZa6KqdzwX5L6FpUxfmKg5m`)** -> **`INCONCLUSIVE` (5/8 partial funder coverage · 0 false cabal alerts)**; disabling checked-in captures with `--no-l2-proofs` on zero-key public RPC degrades fail-closed to `UNAVAILABLE`, and unverified custom-program PDAs always remain fail-closed.
  - **2-Hop CEX/Bridge Filter + Live Non-Overwrite (`JUNE`, `4zNvaRvz...pump`):** In the `07:09 UTC` Solscan L2 capture, 2-hop CEX filtering excluded **`ChangeNow: Hot Wallet 1`**, **`Gate Hot Wallet`**, **`Relay: Solver`**, **`SideShift: Hot Wallet`**, and **`Bitget Exchange`** (`0` false CEX merges). In `v2.3.1`, live RPC re-scans NEVER get overwritten by a stale checked-in capture — if fresh mainnet buyers form a new `<=30-slot` / shared-funder cluster, BOTH Browser and CLI surface the live `CABAL_ALERT` (`BLOCK`) identically.
- **Birdeye Starter Plus + FluxRPC Support:** Set optional server-side `BIRDEYE_API_KEY` (zero-extra-CU wash-bot & top-5 trader dominance metrics + cross-source liquidity divergence + trending radar fallback) and/or `SOLANA_RPC_URL` (auto-detects & redacts **FluxRPC**, Helius, QuickNode, Triton URLs).
  - **Live Creator-Linked Cabal + 300 bps Tax (`WHOOPZEE`, `68ZWJjjn...TXKa`):** Deployer `9VseZ8...13tL` directly funded `2` top EOA holders (`4.67%` supply) -> **`CABAL_ALERT` (`9w -> 5a`)**, excluding deployer's `Coinbase Hot Wallet 2` funder, with `-31.33%` 1D drawdown and live `300 bps` Token-2022 transfer fee.
  - **Live 30D Historical + OHLCV Trends:** `USDG` (`29,371 -> 32,326` holders `+10.06%`, `-0.16%` drawdown; `Robinhood` + `Kraken` funders identified) and `NVDAx` (`239,962 -> 251,437` holders `+4.78%`, `+47.78%` 30D supply expansion; `Coinbase` + `Bybit` funders identified).

## Visual Proof (`v2.3.1` Live Browser Captures)

> *Note on Live vs Offline & Browser = CLI Parity:* Captures #1–#2 are **live Solana Mainnet** runs (`?mint=USDG`). Capture #3 is the **live browser Build & Break Tx Sandbox + Agent Policy Gate + 12/12 Replay Workbench + Visual Tx Flow SVG** running real Legacy/v0 Solana wire bytes locally in-browser. Capture #4 is explicitly labeled an **offline deterministic cabal benchmark fixture (`SOLC`)**. As of `v2.3.1`, Browser, Chrome MV3 Side Panel, and CLI execute the **exact same single-source frozen core** (`src/core/` === `docs/live-core.js` === `extensions/solscope-chrome/lib/live-core.js`).

### 1. Live Mainnet 3-Second Trade Ticket & Token-2022 Binary TLV Byte-Map X-Ray (`USDG`)
![SolScope v2.3.1 Live Mainnet USDG Trade Ticket & TLV X-Ray](docs/assets/preview_mainnet_graph.png)

### 2. Line-by-Line Cited AI Research Analyst Brief (`[tool @ UTC]` Facts vs Inferences vs Missing Telemetry)
![SolScope v2.3.1 AI Research Analyst Brief](docs/assets/preview_ai_brief.png)

### 3. AI-Agent Policy Gate, Kill Switch, Visual Tx Flow & 12/12 Tamper-Evident Replay Workbench
![SolScope v2.3.1 Pre-Sign Tx Drainer Firewall & Policy Gate](docs/assets/preview_tx_firewall.png)

<details>
<summary><strong>4. Offline Deterministic Cabal Fixture (SOLC · 7 Wallets &rarr; 3 Effective Groups &middot; 57.1% Collapse &middot; +1,171 HHI)</strong></summary>

![SolScope Offline Cabal Fixture Graph](docs/assets/preview_cabal_collapse.png)

</details>

---

## Quickstart (0 `npm install` Required — Pure Node.js >=20 ESM)

```bash
git clone https://github.com/newgodev/solscope
cd solscope

# 1. Run all 655 automated unit, cross-runtime parity, MCP, firewall, Chrome MV3, partner-contract & release-truth tests (~10s)
npm test

# 2. Live Solana Mainnet binary Token-2022 audit + 3-Second Trade Ticket (zero API keys)
node bin/solscope.js USDG
node bin/solscope.js NVDAX
node bin/solscope.js BERN

# 3. Evidence-bounded cluster forensics & 8-alert pre-signal CSV + 2%/side follower outcome replay
node bin/solscope.js clusters SOLC --mock
node bin/solscope.js clusters --csv fixtures/signals.csv --trades fixtures/trades.csv

# 4. Pre-sign transaction drainer firewall (exits 2 on DRAINER_BLOCK; DRN-001..014 incl. hidden-CPI balance-delta diff)
node bin/solscope.js tx drainer --mock

# 5. Export 5-layer SHA-256 hash-linked auditBundle & run deterministic MCP token-efficiency benchmark
node bin/solscope.js bundle SOLC --mock --tx drainer --partner-fixtures --json
node bin/solscope.js benchmark --json

# 6. Launch local hardened API server + v2.3.1 Live Firewall UI at http://127.0.0.1:8797/live/
npm start
```

---

## 10-Tool Compact MCP Server (Claude Desktop / Cursor / Claude Code)

Drop this into your Claude Desktop, Cursor, or Claude Code MCP config (zero `npm install` needed; replace `<ABSOLUTE_PATH_TO_REPO>` with your local checkout path; optional server-side `SOLSCAN_API_KEY`, `BIRDEYE_API_KEY` & `SOLANA_RPC_URL` unlock live dual-partner cross-verification automatically; measured **96.84%–97.23% (97.03% aggregate)** compact-brief payload reduction vs full forensic reports via `node bin/solscope.js benchmark --json`):

```json
{
  "mcpServers": {
    "solscope": {
      "command": "node",
      "args": ["<ABSOLUTE_PATH_TO_REPO>/bin/solscope.js", "mcp"],
      "env": {
        "SOLSCAN_API_KEY": "",
        "BIRDEYE_API_KEY": "",
        "SOLANA_RPC_URL": ""
      }
    }
  }
}
```

| # | MCP Tool | Role |
| :---: | :--- | :--- |
| 1 | `solscope_check_token` *(alias: `solscope_inspect_token`)* | Raw Token-2022 TLV + 16-rule 5-state audit + unified 3-second trade ticket + `$1k/$10k` exit cost |
| 2 | `solscope_lazorkit_guard` | Deterministic `ALLOW / LIMIT / BLOCK` advisory swap policy packet (`advisoryOnly: true`, SHA-256 digest, supports `mock: true`) |
| 3 | `solscope_check_program` | Live BPF Loader Upgradeable / Immutable tri-state verifier + Microscope alert |
| 4 | `solscope_batch_guard` | Screen up to 10 mints in one call |
| 5 | `solscope_scan_tokens` | Launchpad & DEX radar (fail-closed `isError: true` on upstream failure) |
| 6 | `solscope_wallet_clusters` | Evidence-bounded `atMostEffectiveActors` + `unresolvedWallets[]` + pre-signal CSV + 2%/side follower outcome replay |
| 7 | `solscope_inspect_tx` | Pre-sign Legacy & v0 + ALT wire drainer firewall (`DRN-001..014`, SPL Transfer/TransferChecked, CloseAccount, CreateAccount, hidden-CPI balance-delta diff) |
| 8 | `solscope_research_brief` | Line-by-line `[tool @ UTC]` cited Facts vs Inferences vs Missing Telemetry brief (JSON & Markdown) |
| 9 | `solscope_audit_bundle` | 5-layer SHA-256 hash-linked cross-layer proof bundle (`mintLayer` -> `clusterLayer` -> `executionLayer` -> `partnerLayer` -> `notConfirmed[]` -> `bundleSha256`) |
| 10 | `solscope_radar` | Live Solscan Pro L2 trending cabal, creator-link & Token-2022 tax radar (`mock: true` offline / fail-closed without key) |

---

## Architecture

- **Zero Runtime Dependencies (`0` npm packages):** Pure Node.js >=20 ESM (`src/`) + classic-script zero-bundler browser modules (`docs/live-app.js`, `docs/receipt-card.js`, `docs/partner-fixtures.js`, `docs/audit-bundle.js`).
- **Browser = CLI Unified Core + Live Jupiter CLMM Quotes:** Identical unified execution risk math, 3-second trade ticket (`DRAIN / TAX / CABAL / EXIT COST`), regulated stablecoin, regulated Backed RWA (`NVDAx`, `TSLAx`, `SPYx`, `AAPLx`, `GOOGLx`) & known LST (`JitoSOL`, `mSOL`, `bSOL`, `jupSOL`, `INF`) authority handling, active transfer-tax `>= 100 bps` `LIMIT` floor, and non-blocking live Jupiter Lite CLMM exit quotes with graceful `x*y=k` fallback.
- **Token-2022 Binary TLV Byte-Map X-Ray & Visual Tx Flow SVG:** Interactive raw account byte-offset X-ray (`0..82B` header -> `165B` type -> `166B..EOF` TLV blocks with hex slices) plus pure-SVG Legacy/v0 instruction & lamport-flow graphs.
- **Client-Side Signer Policy Gate (Advisory · Zero On-Chain SDK Claim) + 12/12 Tamper-Evident Replay (`src/agent-policy-gate.js`, `src/replay-suite.js`):** Editable `maxSolPerTx`, `dailySolCap`, `minReserveFloorSol`, `maxPriorityFeeLamports`, `recipientAllowlist`, `Emergency Kill Switch`, `DRN-008` simulated balance-delta mismatch check, persistent SHA-256 hash chain with interactive **"Tamper Row #3 & Verify Chain"**, and LazorKit-compatible advisory policy JSON export (`advisoryOnly: true`).
- **Hardened Dual-Partner Hybrid Enrichment (`src/solscan-client.js`, `src/birdeye-client.js`, `src/partner-contracts.js`, `src/rpc-client.js`):** Server-side CLI/MCP keys (`SOLSCAN_API_KEY`, `BIRDEYE_API_KEY`, `SOLANA_RPC_URL` — plus optional volatile RAM-only browser Solscan BYOK in Tab 1 that is never stored to disk/cookies), Solscan v2 Top-50 holder pagination + chunked 2-hop `account/metadata/multi` + `routers[]` dedup, Birdeye v3 wallet-mode holders & zero-extra-CU wash-bot metrics, honest fail-closed degradation on `401/429`, Custom RPC / FluxRPC / Helius URL redaction, and Tab 4 offline partner contract replay.
- **GitHub Actions CI/CD & SARIF 2.1.0 Code Scanning (`action.yml`, `scripts/github-action.mjs`, `src/lazorkit-middleware.js`):** One-line PR token-listing gate supporting single-mint and multi-mint batch SARIF 2.1.0 (`security-severity`, `tags`, GitHub Security tab upload) plus zero-dep `createGuardedLazorKitSigner` client-signer middleware (`reserve -> sign -> commit/release`).
- **Viral Distribution & Judge UX (`docs/receipt-card.js` + `?tour=judge`):** 1-click 1200x630 PNG/SVG Audit Receipt Card + X/Telegram share text, 4-step 30-second Judge Guided Tour, and keyboard shortcuts (`/` focus mint, `1–4` tabs, `Esc` close tour).

---

## Verification & Security Hardening

- **v2.3.1 234-Agent Adversarial & Triple-Check Hardening (`V231-01..13`, `EX04..20`, `R-01..R-16`):** Closed 13 triple-checked P0 wire/policy/LP/decoder bypasses (`ALT_PROGRAM_ID_FORBIDDEN`, `ACCOUNT_LOADED_TWICE`, `BPF_LOADER_2`/`V4`/`VOTE`/`ALT` guards, multi-pool CLMM `<70%` dilution, Streamflow snake_case & untrusted locker hardening, `createGuardedLazorKitSigner`, `DefaultAccountState === 0` & `TokenMetadata` mint-mismatch guards, Solana-Dalek Ed25519 curve verification, fail-closed `canonicalJson` & `auditBundle` checks, unified `evaluateSybilSplit` `[11..14]` closure, F-02 32B multi-address decoy picker, and 60,000-case 3-way fuzz parity across Node / Browser / Chrome MV3). Building on `v2.0.0–v2.2.0` (`R-01..R-16`, 30/30 evasions + 5/5 preventive guards + DSH `F-01..F-12`): Authority-Liveness Matrix (blocks dormant Token-2022 sleepers, scheduled fee time-bombs & forged RWA authorities via pinned Backed xStocks keys), multi-pool owner-aggregated LP withdrawability (`evaluateLpSafetyFromMarkets` + Tier-3 RPC probe), monotonic slippage cliff & negative-quote guard, instruction-level decoders for all 7 trusted Solana DEXs (Jupiter v6, Raydium AMM v4/CLMM/CPMM, Orca Whirlpool, Meteora DLMM, PumpSwap), value-aware USD Agent Policy Gate with firewall digest binding & hash-chained sessions, compiled inner-CPI simulation + expanded signer-ATA watch list + CloseAccount rent conservation, ALT/durable-nonce/seeded-transfer hardening, prompt-injection & ANSI/OSC sanitizer across Analyst Brief/MCP/Ticket/Annotations, 8 KiB/32-TLV DoS caps, and unified Single-Source-of-Truth Node === Browser core (`30,000/30,000` differential fuzz `0` mismatches, `24/24` live mainnet parity, `0/18` live blue-chip false BLOCKs, `22/24` live LP safety coverage).
- **Installable iOS / Android PWA + Privacy Policy (`docs/manifest.webmanifest`, `docs/privacy.html`):** Installable standalone app on iOS Safari, Android Chrome, and Windows Edge/MSIX (`https://solanasolscope.com/`) with zero tracking cookies and zero keys.
- **Zero-Dependency Chrome / Brave Extension MV3 (`extensions/solscope-chrome/`):** Runs the exact byte-identical `docs/live-core.js` core locally inside a Shadow-DOM isolated overlay (zero `innerHTML`, zero API keys) on DexScreener, Birdeye, Pump.fun, Solscan, GMGN & Jupiter, plus a persistent MV3 Side Panel (`Alt+Shift+S`) Mint & Base64 Tx Firewall scanner (`chrome://extensions` -> Load unpacked `extensions/solscope-chrome`).
- **655 / 655 automated deterministic tests passing** (`npm test`, including `test/v12.test.js` through 155-test `test/v200.test.js`, 18-test `test/v230.test.js`, and the 35-test `test/v231.test.js` Triple-Check & Release Truth suite with built-in 3-way Node/Browser/MV3 parity verification)
- **Local HTTP server hardening (`src/server.js`):** Serves `/live/` (`docs/` v2.3.1 static firewall via explicit filename allowlist), `/api/audit-bundle`, and `/` (legacy JSON API workbench), enforces strict `Content-Security-Policy` (`script-src 'self'`), `X-Frame-Options: DENY`, client-supplied RPC SSRF blocking (`400`), streaming JSON body limits (`413`), and zero unsafe DOM `innerHTML`/`outerHTML`/`insertAdjacentHTML`/`document.write` sinks across all browser JS.
- **Advisory Policy Transparency:** `evaluateLazorKitGuard()` and `evaluateAgentPolicyGate()` explicitly emit `advisoryOnly: true` and deterministic SHA-256 `policyDigest` values rather than claiming unexecuted on-chain wallet signing.

## License
MIT License — Built by [@Newgodev](https://github.com/newgodev).
