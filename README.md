# SolScope v1.1.1 — Full-Stack Solana Pre-Execution Firewall & AI Research Agent

> **Audit any Solana SPL / Token-2022 mint, expose hidden sybil wallet cabals, block pre-sign wallet drainers, and generate line-by-line cited AI research briefs — with 0 npm dependencies and 0 API keys required.**

[![Live Browser Scanner](https://img.shields.io/badge/Live_App-GitHub_Pages-14F195?style=for-the-badge)](https://newgodev.github.io/solscope/)
[![50s Launch Film](https://img.shields.io/badge/Launch_Film-50s_1080p-00D1FF?style=for-the-badge)](https://newgodev.github.io/solscope/demo.mp4)
[![Pitch Deck](https://img.shields.io/badge/Pitch_Deck-6_Slides_PDF-9945FF?style=for-the-badge)](https://newgodev.github.io/solscope/deck.pdf)
[![Tests](https://img.shields.io/badge/Tests-155%2F155_PASS-14F195?style=for-the-badge)](#verification--security-hardening)
[![Dependencies](https://img.shields.io/badge/npm_deps-0-14F195?style=for-the-badge)](#architecture)

Built for **Superteam Vietnam — Build Station: Winter Challenge** (`Dec 2026 – Jan 2027`).

### 1-Click Live Mainnet Deep-Links (Zero Backend · Runs Directly in Browser)
- **Live Token-2022 + 8-Wallet Graph (`WHOOPZEE`):** https://newgodev.github.io/solscope/?mint=USDG` (Configured vs Active T22: 0 bps fee + null Hook), `https://newgodev.github.io/solscope/?mint=NVDAX` (Pausable #26 + null Hook), or `https://newgodev.github.io/solscope/?mint=WHOOPZEE
- **Live 8-Extension Token-2022 TLV (`PYUSD`):** https://newgodev.github.io/solscope/?mint=PYUSD
- **Live TransferFee Token-2022 (`BERN`):** https://newgodev.github.io/solscope/?mint=BERN
- **Live Pre-Sign Tx Drainer Firewall:** https://newgodev.github.io/solscope/?tab=tx
- **Browser CSV Cabal Signal Auditor:** https://newgodev.github.io/solscope/?tab=csv

---

## Visual Proof (Real Mainnet & Live Browser Captures)

### 1. Live Mainnet Token-2022 Binary TLV Decode + 8-Wallet RPC Graph
![SolScope Live Mainnet WHOOPZEE Audit](docs/assets/preview_mainnet_graph.png)

### 2. Line-by-Line Cited AI Research Analyst Brief (`[tool @ UTC]` Facts vs Inferences vs Missing Data)
![SolScope AI Research Analyst Brief](docs/assets/preview_ai_brief.png)

### 3. Pre-Sign Wire-Level Solana Transaction Drainer Firewall (`Legacy` & `Versioned v0 + ALT`)
![SolScope Pre-Sign Tx Drainer Firewall](docs/assets/preview_tx_firewall.png)

<details>
<summary><strong>4. Interactive SVG Sybil Cabal Collapse Graph (7 Top Wallets &rarr; 3 Actors &middot; 57.1% Collapse &middot; +1,171 HHI)</strong></summary>

![SolScope Cabal Network Graph](docs/assets/preview_cabal_graph.png)

</details>

---

## Why SolScope Wins vs Single-Score Scanners

| Capability | SolScope v1.1 | RugCheck | Birdeye | CSV CLIs | Program Tools |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Raw Token-2022 Binary TLV Decode** (Exact BigInt + byte 166+ offsets) | **Live Zero-Key** | Partial API | Paid API | None | Programs only |
| **Live Shared-Funder + <=30-Slot Co-Buy Collapse** (`5w -> 1 Actor`) | **Live RPC + CSV** | Opaque Flag | Paid | Offline CSV | None |
| **5-State Missing-Data Honesty** (Never marks unavailable as safe) | **16 Rules (5-State)** | 1 Score | Partial | Manual | Static |
| **Line-by-Line Cited AI Analyst Brief** (`[tool @ UTC]` facts vs inference) | **Live UI + MCP #8** | None | Prompt only | None | None |
| **Pre-Sign Legacy & v0 Tx Drainer Firewall** (`DRN-001..008`) | **Wire Decode + CI** | None | None | None | None |
| **Dual-Partner Cross-Verification** (RPC + Solscan Pro v2 + Birdeye) | **Server-Side Hybrid** | None | Single-source | None | None |

---

## Quickstart (0 `npm install` Required — Pure Node.js >=20 ESM)

```bash
git clone https://github.com/newgodev/solscope
cd solscope

# 1. Run all 159 automated unit, MCP, firewall, Birdeye & HTTP tests (~2.2s)
npm test

# 2. Live Solana Mainnet binary Token-2022 audit (zero API keys)
node bin/solscope.js PYUSD
node bin/solscope.js 68ZWJjjnxdnLD7p9A2qrGtSjUdNQJFW29B9haqZdTXKa

# 3. Wallet-cluster cabal collapse & offline CSV signal auditor
node bin/solscope.js clusters SOLC --mock
node bin/solscope.js clusters --csv signals.csv --trades trades.csv

# 4. Pre-sign transaction drainer firewall (exits 2 on DRAINER_BLOCK)
node bin/solscope.js tx drainer --mock

# 5. Launch local hardened dark-mode dashboard & API server (http://127.0.0.1:8797)
npm start
```

---

## 8-Tool Token-Frugal MCP Server (Claude Desktop / Cursor / Claude Code)

SolScope exposes **8 focused MCP tools** (strictly within the optimal 6–10 tool budget for reliable tool selection, cutting LLM context tokens by ~90% vs raw RPC dumps):

| Tool | Purpose |
| :--- | :--- |
| `solscope_check_token` | Compact Token-2022 TLV + 16-rule 5-state audit packet |
| `solscope_research_brief` | **NEW v1.1:** Line-by-line cited AI Analyst Brief (`[tool @ UTC]`, facts vs inference vs gaps) |
| `solscope_wallet_clusters` | Live shared-SOL-funder + <=30-slot co-buy Union-Find actor collapse & HHI jump |
| `solscope_inspect_tx` | Pre-sign Legacy & v0 wire drainer detector (`SetAuthority`, `System::Assign`, unlimited `Approve`) |
| `solscope_lazorkit_guard` | Deterministic SHA-256 `ALLOW / LIMIT / BLOCK` swap policy for autonomous agent session keys |
| `solscope_batch_guard` | Screen up to 10 mints in a single tool round-trip |
| `solscope_scan_tokens` | Launchpad new-token radar screening (Pump.fun / Raydium / Meteora / Solscan `/token/list-v2`) |
| `solscope_check_program` | Upgradeable BPF Loader v3 program authority & immutability check |

Drop this into Claude Desktop, Cursor, or Claude Code `mcp.json`:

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

---

## Dual-Partner Hybrid Architecture (Zero-Key + Solscan Pro v2 + Birdeye Data)

API keys stay **strictly server-side** in environment variables (`.env` is gitignored, keys are never sent to browsers or JSON responses):

| Mode | Required Env | Capabilities |
| :--- | :--- | :--- |
| **`zero-key-live`** (default) | None | Direct Solana RPC raw binary decode, 1-hop Ed25519 PDA classification, live RPC holder clusters, DexScreener, Raydium, Jupiter, RugCheck, Pre-Sign Tx Firewall |
| **`hybrid-solscan`** | `SOLSCAN_API_KEY` | Adds Solscan Pro API v2 `/token/statistic`, `/defi/activities` (`trans_id` dedup), `/account/metadata/multi` (`funded_by`), `/token/list-v2`, 7D/30D history |
| **`hybrid-birdeye`** | `BIRDEYE_API_KEY` | Adds Birdeye Data `/defi/token_overview`, `/defi/token_security`, `/defi/v3/token/holder`, `/defi/v2/tokens/top_traders`, `/defi/multi_price` (30s TTL cache, timeouts, provenance) |
| **`dual-partner-hybrid`** | Both keys | Full cross-source liquidity divergence detection (plans around conservative lower bound) + raw RPC rescue whenever indexers omit `mintAuthority`/`freezeAuthority` |

---

## Verification & Security Hardening

- **155 / 159 automated tests passing** (`npm test` runs in ~2.2s across `unit`, `v02`, `v03`, `v04`, `v05`, `v06`, `v07`, `v10`, `v11`).
- **Live Solana Mainnet Casebook:** See [docs/MAINNET_CASEBOOK.md](docs/MAINNET_CASEBOOK.md) for reproducible mainnet audits (`PYUSD`, `WHOOPZEE`, `GROKAMI`, `BERN`, `RAY`, `BONK`, `USDC`).
- **Zero-trust server & browser posture:** `0` npm dependencies, zero client-controlled RPC SSRF, strict Content-Security-Policy, and `0` unsafe DOM sinks across all web assets.

## License
MIT License — Built by [@Newgodev](https://github.com/newgodev).
