# SolScope v1.3.0 — Full-Stack Solana Pre-Execution Firewall & AI Research Agent

> **3-second plain-English trade ticket (`DRAIN / TAX / CABAL / EXIT COST`), raw Token-2022 Configured-vs-Active TLV decoding, interactive Build & Break Tx Sandbox, owner-aggregated wallet clusters, and cited AI research briefs — with 0 npm runtime dependencies and 0 API keys required.**

[![Live Browser Scanner](https://img.shields.io/badge/Live_App-GitHub_Pages-14F195?style=for-the-badge)](https://newgodev.github.io/solscope/)
[![50s Launch Film](https://img.shields.io/badge/Launch_Film-50s_1080p-00D1FF?style=for-the-badge)](https://newgodev.github.io/solscope/demo.mp4)
[![Pitch Deck](https://img.shields.io/badge/Pitch_Deck-6_Slides_PDF-9945FF?style=for-the-badge)](https://newgodev.github.io/solscope/deck.pdf)
[![Mainnet Casebook](https://img.shields.io/badge/Casebook-Mainnet_Evidence-F59E0B?style=for-the-badge)](docs/MAINNET_CASEBOOK.md)
[![Tests](https://img.shields.io/badge/Tests-180%2F180_PASS-14F195?style=for-the-badge)](#verification--security-hardening)
[![Dependencies](https://img.shields.io/badge/npm_deps-0-14F195?style=for-the-badge)](#architecture)

Built for **Superteam Vietnam — Build Station: Winter Challenge** (`Dec 2026 – Jan 2027`).

### 1-Click Live Mainnet Deep-Links (Zero Backend · Runs Directly in Browser)
- **Live 3-Second Trade Ticket + Configured-vs-Active TLV (`USDG` — PermDelegate ACTIVE, 0 bps fee, `TransferHook.programId=null`):** https://newgodev.github.io/solscope/?mint=USDG
- **Live Multi-Extension Token-2022 (`NVDAx` — PermDelegate ACTIVE, `Pausable` not paused, `DefaultAccountState=Initialized`, null Hook):** https://newgodev.github.io/solscope/?mint=NVDAX
- **Live Epoch-Aware TransferFee (`BERN` — 269 bps active since epoch 698 · forced `LIMIT`, never `ALLOW`):** https://newgodev.github.io/solscope/?mint=BERN
- **Live Wild Token-2022 Fee (`WHOOPZEE` — 300 bps ACTIVE + `$1k/$10k` exit cost):** https://newgodev.github.io/solscope/?mint=WHOOPZEE
- **Live LST Stake-Pool Authority Check (`JitoSOL` — honest stake-pool withdraw authority, not arbitrary inflation):** https://newgodev.github.io/solscope/?mint=J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn
- **Interactive Build & Break Tx Sandbox + 8-Scenario Judge Replay Workbench (SHA-256 Chain):** https://newgodev.github.io/solscope/?tab=tx
- **Browser RFC-4180 CSV Cabal Signal Auditor:** https://newgodev.github.io/solscope/?tab=csv
- **Full Mainnet Forensic Casebook & Methodology:** [docs/MAINNET_CASEBOOK.md](docs/MAINNET_CASEBOOK.md)

---

## Visual Proof (`v1.3.0` Live Browser Captures)

> *Note on Live vs Offline & Browser vs CLI:* Captures #1–#2 are **live Solana Mainnet** runs (`?mint=USDG`). Capture #3 is the **live browser Build & Break Tx Sandbox + 8/8 Replay Workbench** running real Legacy/v0 Solana wire bytes locally in-browser. Capture #4 is explicitly labeled an **offline deterministic cabal benchmark fixture (`SOLC`)**. The static browser tab computes a fast zero-key advisory heuristic directly from RPC + DexScreener, while the Node CLI/MCP engine adds full Jupiter round-trip quotes, deeper holder analysis, and optional server-side Solscan Pro v2 + Birdeye Data enrichment (so browser vs CLI numeric scores can differ slightly while agreeing on major risk flags).

### 1. Live Mainnet 3-Second Trade Ticket & Configured-vs-Active TLV Decode (`USDG`)
![SolScope v1.3.0 Live Mainnet USDG 3-Second Trade Ticket](docs/assets/preview_mainnet_graph.png)

### 2. Line-by-Line Cited AI Research Analyst Brief (`[tool @ UTC]` Facts vs Inferences vs Missing Telemetry)
![SolScope v1.3.0 AI Research Analyst Brief](docs/assets/preview_ai_brief.png)

### 3. Interactive Build & Break Tx Sandbox + 8-Scenario Judge Replay Workbench (Real Wire Bytes + SHA-256 Chain)
![SolScope v1.3.0 Pre-Sign Tx Drainer Firewall Sandbox & Replay](docs/assets/preview_tx_firewall.png)

<details>
<summary><strong>4. Offline Deterministic Cabal Fixture (SOLC · 7 Wallets &rarr; 3 Effective Groups &middot; 57.1% Collapse &middot; +1,171 HHI)</strong></summary>

![SolScope Offline Cabal Fixture Graph](docs/assets/preview_cabal_graph.png)

</details>

---

## Quickstart (0 `npm install` Required — Pure Node.js >=20 ESM)

```bash
git clone https://github.com/newgodev/solscope
cd solscope

# 1. Run all 180 automated unit, MCP, firewall, Birdeye, Solscan & HTTP tests (~2s)
npm test

# 2. Live Solana Mainnet binary Token-2022 audit + 3-Second Trade Ticket (zero API keys)
node bin/solscope.js USDG
node bin/solscope.js NVDAX
node bin/solscope.js BERN

# 3. Wallet-cluster collapse (offline fixture) & runnable CSV signal auditor using bundled fixtures
node bin/solscope.js clusters SOLC --mock
node bin/solscope.js clusters --csv fixtures/signals.csv --trades fixtures/trades.csv

# 4. Pre-sign transaction drainer firewall (exits 2 on DRAINER_BLOCK; catches SPL Transfer/TransferChecked)
node bin/solscope.js tx drainer --mock

# 5. Launch local hardened API server + v1.3.0 Live Firewall UI at http://127.0.0.1:8797/live/
npm start
```

---

## 8-Tool Compact MCP Server (Claude Desktop / Cursor / Claude Code)

Drop this into your MCP config (zero `npm install` needed; optional server-side `SOLSCAN_API_KEY` & `BIRDEYE_API_KEY` unlock dual-partner cross-verification automatically):

```json
{
  "mcpServers": {
    "solscope": {
      "command": "node",
      "args": ["bin/solscope.js", "mcp"],
      "env": {
        "SOLSCAN_API_KEY": "",
        "BIRDEYE_API_KEY": ""
      }
    }
  }
}
```

| # | MCP Tool | Role |
| :---: | :--- | :--- |
| 1 | `solscope_inspect_token` | Raw Token-2022 TLV + 16-rule 5-state audit + DEX depth + `$1k/$10k` exit cost |
| 2 | `solscope_lazorkit_guard` | Deterministic `ALLOW / LIMIT / BLOCK` advisory swap policy packet (`advisoryOnly: true`, SHA-256 digest) |
| 3 | `solscope_check_program` | Live BPF Loader Upgradeable / Immutable tri-state verifier + Microscope alert |
| 4 | `solscope_batch_guard` | Screen up to 10 mints in one call |
| 5 | `solscope_scan_tokens` | Launchpad & DEX radar (fail-closed `isError: true` on upstream failure) |
| 6 | `solscope_wallet_clusters` | Live RPC/Solscan funder + slot collapse OR offline CSV signal audit |
| 7 | `solscope_inspect_tx` | Pre-sign Legacy & v0 + ALT wire drainer firewall (`DRN-001..008`, SPL Transfer/TransferChecked, CloseAccount & CreateAccount drain checks) |
| 8 | `solscope_research_brief` | Line-by-line `[tool @ UTC]` cited Facts vs Inferences vs Missing Telemetry brief (JSON & Markdown) |

---

## Architecture

- **Zero Runtime Dependencies (`0` npm packages):** Pure Node.js >=20 ESM (`src/`) + pure browser ES module (`docs/live-app.js`).
- **3-Second Plain-English Trade Ticket:** Surfaces `DRAIN / TAX / CABAL / EXIT COST ($1k / $10k)` at the top of both browser and CLI reports, distinguishes regulated stablecoins & known Solana LST stake-pool withdraw authorities (`JitoSOL`, `mSOL`, `bSOL`, `jupSOL`, `INF`), and prevents active transfer taxes `>= 100 bps` from ever displaying a green `ALLOW`.
- **Configured vs Active Protocol Honesty:** Decodes canonical Token-2022 TLV payloads (epoch-aware `TransferFeeConfig`, `TransferHook.programId`, `PermanentDelegate`, `DefaultAccountState`, `Pausable`, `NonTransferable`, `ScaledUiAmount`, `PermissionedBurn`, `MintCloseAuthority`, confidential extensions) and flags truncated/malformed payloads fail-closed.
- **Fail-Closed Pre-Sign Firewall + Interactive Build & Break Tx Sandbox:** Strict canonical Base64 & compact-u16 wire decoding (rejects malformed inputs and trailing garbage bytes in both Node & browser), catches `SetAuthority`, `System::Assign`, `System::CreateAccount` outflows, `SPL::Approve`/`ApproveChecked`, `SPL::Transfer`/`TransferChecked` outflows (`DRN-006`), `SPL::CloseAccount` owner/fee-payer rent sweeps (`DRN-004`), `Stake::Authorize` (`DRN-005`), unverified programs, and inner CPI instructions, plus dry-run RPC `simulateTransaction` in Tab 2.
- **Dual-Partner Hybrid Enrichment (`src/solscan-client.js` + `src/birdeye-client.js`):** Strictly server-side API keys (never embedded in browser code), documented Solscan v2 `routers` DeFi activity normalization, cross-source liquidity divergence checks, and raw-RPC binary rescue of omitted mint/freeze authorities.

---

## Verification & Security Hardening

- **180 / 180 automated deterministic tests passing** (`npm test`, including `test/v12.test.js` adversarial P0 suite AND `test/v13.test.js` customer + judge regression suite) + separate live mainnet smoke suite (`npm run test:smoke`).
- **Local HTTP server hardening (`src/server.js`):** Serves both `/live/` (`docs/` v1.3.0 static firewall) and `/` (legacy JSON API workbench), enforces strict `Content-Security-Policy` (`script-src 'self'`), `X-Frame-Options: DENY`, client-supplied RPC SSRF blocking, JSON body limits (`413`), strict guard validation (`400`), and redacted custom RPC URLs. *(Static GitHub Pages hosts `docs/` directly with zero backend and zero unsafe DOM `innerHTML`/`outerHTML` sinks.)*
- **Advisory Policy Transparency:** `evaluateLazorKitGuard()` explicitly emits `advisoryOnly: true` and `enforcementMode: "advisory-policy-packet"` with a deterministic SHA-256 `policyDigest`.

## License
MIT License — Built by [@Newgodev](https://github.com/newgodev).
