# SolScope v2.3.2 — Solana Token & Transaction Preflight

**Cached token APIs miss live Token-2022 taxes and cannot inspect unsigned transactions.** SolScope reads raw Token-2022 TLV bytes and Legacy/v0 Solana transaction wires locally in `6–8ms` before you sign — with `0` runtime npm dependencies, `0` paid API keys, and `0` wallet connection.

```bash
npx -y solscope@2.3.2 WHOOPZEE                         # Pinned live mainnet Token-2022 300 bps check (zero clone)
claude mcp add solscope -- npx -y solscope@2.3.2 mcp   # Pinned 10-tool MCP server (npm: solscope@2.3.2 | Official MCP Registry)
```

[![Live App](https://img.shields.io/badge/Live_App-solanasolscope.com-111318?style=for-the-badge)](https://solanasolscope.com/)
[![30s Judge Tour](https://img.shields.io/badge/30s_Judge_Tour-Interactive-1D4ED8?style=for-the-badge)](https://solanasolscope.com/?tour=judge)
[![Chrome Web Store](https://img.shields.io/badge/Chrome_Web_Store-MV3_v2.3.2-111318?style=for-the-badge)](https://chromewebstore.google.com/detail/idfmdafgdnbmnagbhghlmehmkilnifpp)
[![36s 3D Demo](https://img.shields.io/badge/3D_Demo-36s_1080p-111318?style=for-the-badge)](https://solanasolscope.com/demo.mp4)
[![Live Walkthrough](https://img.shields.io/badge/Live_Walkthrough-60s_Real_Clicks-1D4ED8?style=for-the-badge)](https://solanasolscope.com/walkthrough.mp4)
[![Pitch Deck](https://img.shields.io/badge/Pitch_Deck-6_Slides_PDF-334155?style=for-the-badge)](https://solanasolscope.com/deck.pdf)
[![Tests](https://img.shields.io/badge/Tests-707%2F707_PASS-15803D?style=for-the-badge)](#verification--security-hardening)
[![Dependencies](https://img.shields.io/badge/npm_deps-0-111318?style=for-the-badge)](#architecture)

Built for **Superteam Vietnam Build Station: Winter Challenge** (`Dec 2026 – Jan 2027`).

**Head-to-head, live mainnet, zero paid keys — captured `2026-12-27T11:45:12.041Z` (`node scripts/benchmark-head-to-head.mjs`):**

| Benchmark / Token | SolScope v2.3.2 | RugCheck Public API | Takeaway |
|---|---|---|---|
| **Pre-sign tx firewall** *(0 RTT, 500 runs)* | **`6.27–8.13 ms p50`** local (`8.66–19.09 ms` w/ policy gate) | Cannot decode unsigned transactions | Local deterministic wire guard |
| **WHOOPZEE** *(active `300 bps` fee + ZEC pool)* | `BLOCK` — raw TLV `300 bps` decoded | `1/100`, `0` dangers, `transferFee.pct = 0` | Catches live `3%` Token-2022 tax |
| **BERN** *(active `269 bps` epoch-698 fee)* | `BLOCK` — raw TLV `269 bps` decoded | `12/100`, `transferFee.pct = 0` | Catches epoch-transition fee |
| **USDG** *(Paxos)* & **NVDAx** *(Backed)* | `LIMIT` — `0 bps`, pinned issuer authority | **`81/100 DANGER`** (3 dangers each) | `0/8` false `BLOCK`s on regulated assets |
| **BONK** *(context payload)* | `LIMIT` — compact brief **`987 B`** | `/report` full **`2,558,779 B`** (`~640K` tokens) | **`-99.96%`** context footprint |

> **Honest latency trade-off:** RugCheck serves pre-indexed `/report/summary` in `206–243 ms`; SolScope runs fresh uncached public-RPC reads in `2,258–2,967 ms` (`<1s` on dedicated head-slot RPC) so active Token-2022 epoch changes are never read from a stale cache. Full method & UTC logs: **[BENCHMARKS.md](BENCHMARKS.md)** §6.

> **90-Second Judge Verification — see [JUDGE.md](JUDGE.md):**
> 1. Open **[solanasolscope.com/?tour=judge](https://solanasolscope.com/?tour=judge)** (zero signup, zero wallet connect) to inspect live Mainnet Token-2022 mints, pre-sign wire firewall replay (`12/12`), CSV Sybil audit, and SHA-256 `auditBundle`.
> 2. Or run immediately with zero `npm install` (pinned): `npx -y solscope@2.3.2 WHOOPZEE` or `git clone https://github.com/newgodev/solscope && cd solscope && npm test` (**707 / 707 PASS** on Node >=20, plus `npm run verify:truth`).

> **Self-Audit & v2.3.2 Hardening Disclosure:**
> Before shipping `v2.3.2`, we ran an independent read-only adversarial audit against our own repository and published every finding openly in **[SECURITY_FIXES.md](SECURITY_FIXES.md)** (47 findings + 5 raw telemetry/decoder catches). That audit caught real defects we fixed and locked in `test/v232.test.js`: failed LP probes encoding `"unknown"` as zero (`LP-01`), live RPC scans overwritten by stale captures (`LP-02`), Streamflow cancelability (`LP-03`), 2-hop relay-master cabal clusters (`LP-05`), bare boolean custody bypasses (`LP-06`/`LP-07`), Birdeye wash-bot escalation (`LP-08`), `TokenMetadata.updateAuthority` & `MetadataPointer` blind spots (`TR-01`/`TR-02`), unpinned `jupSOL`/`INF` authorities (`TR-04`), dropped `verifyProgramDataPda` option (`TR-05`), `evaluateAndReserve` dropping `rawTxBase64` binding (`TX-01`), forward clock-jump daily-cap reset (`TX-02`), large plain drains exiting 0 (`TX-03`), Raydium AMM v4 V2 swap tags 16/17 (`TX-04`), split-SOL cumulative outflow (`TX-10`), and cross-tab Chrome MV3 races (`SF-02`). Reproducible 12-mint and MCP benchmarks are documented in **[BENCHMARKS.md](BENCHMARKS.md)**; engineering history is in **[docs/PILOTS.md](docs/PILOTS.md)**, **[docs/ENGINEERING_LOG.md](docs/ENGINEERING_LOG.md)**, **[About](https://solanasolscope.com/about.html)**, and **[Press & Registry](https://solanasolscope.com/press.html)**.

---

### Live Mainnet Deep-Links (Zero Backend, Runs in Browser)

- **30-Second Guided Judge Walkthrough (All 4 Tabs):** https://solanasolscope.com/?tour=judge
- **Regulated Stablecoin Nuance (`USDG` — `LIMIT 30`, PermDelegate ACTIVE, 0 bps fee, `TransferHook.programId=null`):** https://solanasolscope.com/?mint=USDG
- **Regulated Token-2022 RWA (`NVDAx` — PermDelegate ACTIVE, `Pausable` not paused, `DefaultAccountState=Initialized`, null Hook):** https://solanasolscope.com/?mint=NVDAX
- **Epoch-Aware TransferFee (`BERN` — `269 bps` active since epoch 698, `BLOCK 72–84/100` CRITICAL with 5.31% RT tax floor + verified L2 Cabal, never `ALLOW`):** https://solanasolscope.com/?mint=BERN
- **Active Token-2022 Fee + ZEC-Only Pool (`WHOOPZEE` — `300 bps` ACTIVE + mutable fee authority + `$10,927` ZEC-quoted liquidity):** https://solanasolscope.com/?mint=WHOOPZEE
- **Pinned LST Stake-Pool Authority Check (`JitoSOL` — recognized stake-pool withdraw authority, not arbitrary inflation):** https://solanasolscope.com/?mint=J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn
- **Pre-Sign Transaction Sandbox, Agent Policy Gate, Kill Switch & 12/12 Tamper-Evident Replay:** https://solanasolscope.com/?tab=tx
- **Browser RFC-4180 CSV Pre-Signal Sybil Auditor + 2%/Side Follower Outcome Chart:** https://solanasolscope.com/?tab=csv
- **Solscan v2 + Birdeye Offline Partner Contract Replay & `auditBundle.json` Exporter:** https://solanasolscope.com/?tab=casebook
- **Runnable LazorKit Session-Key + SolScope Preflight Example (Protocol v1 & v2 D13):** [examples/lazorkit-guarded-agent/](examples/lazorkit-guarded-agent/)
- **Full Mainnet Forensic Casebook & Methodology:** [docs/MAINNET_CASEBOOK.md](docs/MAINNET_CASEBOOK.md)

---

### Partner Integrations: Solscan Pro v2, Birdeye Starter Plus, FluxRPC & LazorKit

- **All 7 Solscan Pro v2 endpoints integrated (`src/solscan-client.js`):** `/token/meta`, `/token/statistic`, `/token/holders`, `/token/defi/activities`, `/account/metadata/multi` (chunked 2-hop genesis `funded_by` + `tx_hash`), `/token/historical-data` (`data.data`), and `/token/price-ohlcv` (`data.data`), plus `/token/trending` Radar. Checked-in `2026-12-24 07:09 UTC` L2 proof fixtures are strictly opt-in and never overwrite live RPC re-scans (`--no-l2-proofs` disables offline captures explicitly).
  - **Real Live Private-EOA Cabal Caught (`KolMas`, `3hZDcUFZ...pump`):** `7` top EOA holders (`2.24%` supply) funded by ONE unlabeled private EOA (`FzbRtZGT...PNis`) + deployer tagged `serial_token_creator` -> **`CABAL_ALERT` (`9w -> 3a`)** while excluding deployer's `Bybit Wallet 10` funder.
  - **Verified Streamflow Vesting Escrow PDA (`GTR`, `CatEvkKV...debp`):** In the `2026-12-24 07:09 UTC` SHA-256-verified Solscan Pro L2 capture (and live keyed runs), deployer-initialized off-curve escrow PDA `47dGuh...w8MM` (`87.56%` supply) verified via init tx `5gY8fFLe...` against **Streamflow (`strmRqUCoQUgGUan5YhzUZa6KqdzwX5L6FpUxfmKg5m`)** -> **`INCONCLUSIVE`** (0 false cabal alerts); disabling checked-in captures with `--no-l2-proofs` on zero-key public RPC degrades fail-closed to `UNAVAILABLE`.
  - **2-Hop CEX/Bridge Filter + Live Non-Overwrite (`JUNE`, `4zNvaRvz...pump`):** In the `07:09 UTC` Solscan L2 capture, 2-hop CEX filtering excluded `ChangeNow: Hot Wallet 1`, `Gate Hot Wallet`, `Relay: Solver`, `SideShift: Hot Wallet`, and `Bitget Exchange` (`0` false CEX merges). In `v2.3.2`, live RPC re-scans stay authoritative and bounded 2-hop private relay chains collapse to their master funder.
  - **Live Creator-Linked Cabal + 300 bps Tax (`WHOOPZEE`, `68ZWJjjn...TXKa`):** Deployer `9VseZ8...13tL` directly funded `2` top EOA holders (`4.67%` supply) -> **`CABAL_ALERT` (`9w -> 5a`)**, excluding deployer's `Coinbase Hot Wallet 2` funder, with `-31.33%` 1D drawdown and live `300 bps` Token-2022 transfer fee.
  - **Live 30D Historical + OHLCV Trends:** `USDG` (`29,371 -> 32,326` holders `+10.06%`, `-0.16%` drawdown) and `NVDAx` (`239,962 -> 251,437` holders `+4.78%`, `+47.78%` 30D supply expansion).
- **Birdeye Starter Plus (`src/birdeye-client.js`):** Optional `BIRDEYE_API_KEY` unlocks `v3/token/holder?mode=wallet&ui_amount_mode=scaled`, `v2/tokens/top_traders` wash-bot & top-5 trader dominance escalation into risk verdicts, and cross-source liquidity divergence checks (`>= 2.2x`).
- **FluxRPC & Custom RPC (`src/rpc-client.js`):** Optional `SOLANA_RPC_URL` auto-detects and strictly redacts secret keys/paths for **FluxRPC**, Helius, QuickNode, and Triton across all CLI/server/MCP errors.
- **LazorKit Session Keys (`examples/lazorkit-guarded-agent/`):** Runnable Node ESM example showing the clean split between **LazorKit on-chain session enforcement** (Protocol v1 `@lazorkit/sdk-legacy@0.3.2` slot caps & Protocol v2 `@lazorkit/sdk@1.0.0-rc.6` D13 default-deny `3037`/`3038`, 224-byte passkey action budget) and **SolScope off-chain preflight** (Token-2022 TLV + wire firewall + wire-bound policy gate). Run offline with `node examples/lazorkit-guarded-agent/index.mjs`.

---


### 1-Line Install (npm & Official MCP Registry)

- **npm package (0 runtime deps):** [`solscope@2.3.2`](https://www.npmjs.com/package/solscope)
- **Official MCP Registry:** [`io.github.newgodev/solscope`](https://registry.modelcontextprotocol.io/v0.1/servers?search=solscope)
- **Glama MCP Directory:** [`newgodev/solscope`](https://glama.ai/mcp/servers/newgodev/solscope) — browse all 10 tools, inspect quality scores, or test the server live in your browser with [Glama MCP Inspector](https://glama.ai/mcp/inspector) before installing.

[![newgodev/solscope MCP server](https://glama.ai/mcp/servers/newgodev/solscope/badges/score.svg)](https://glama.ai/mcp/servers/newgodev/solscope)

```bash
# Run immediately with zero clone (pinned version, Node >= 20)
npx -y solscope@2.3.2 WHOOPZEE

# Add 10-tool MCP server to Claude Code in 1 line (pinned)
claude mcp add solscope -- npx -y solscope@2.3.2 mcp

# Embed directly in any Node/TS Solana AI agent or smart wallet
npm install solscope@2.3.2
```

For **Manus, Cursor, Windsurf, Claude Desktop, or Codex** (`stdio`):
```json
{
  "mcpServers": {
    "solscope": {
      "command": "npx",
      "args": ["-y", "solscope@2.3.2", "mcp"]
    }
  }
}
```

#### Supply-Chain & Runtime Boundary (Verify Before Running)

- **Exact npm ↔ Git Integrity (`solscope@2.3.2`):** `gitHead` `cc35aa5ac984aeb2dbe37fd422b1031b929e73ba` · `shasum` `3df8e96d49b1208547acb3fb8f6555af8c407742` · tarball integrity `sha512-6WzMiSWfT2+x2PydRNxndJjpw4P+J3r4gPJVyEGzcj9L34DbN5X8GlZVeI7LRMEKAss6t2MjPsKCWUlV1jsz7g==` (verify locally via `npm view solscope@2.3.2 gitHead dist.integrity`).
- **OIDC Provenance Status (Honest Disclosure):** `2.3.2` was published locally (no Sigstore OIDC attestation yet); `.github/workflows/publish-npm-provenance.yml` now isolates `id-token: write` strictly to the `publish` job (after a read-only `verify` job) so all subsequent releases publish with `npm publish --provenance` and verify end-to-end via `npm audit signatures`.
- **Dependencies, Env Vars & Network Scope:** `0` runtime npm dependencies and `0` `preinstall`/`install`/`postinstall` scripts (`package.json`). Reads only optional `SOLANA_RPC_URL`, `SOLSCAN_API_KEY`, and `BIRDEYE_API_KEY` — set `SOLSCOPE_DISABLE_DOTENV=1` to prevent loading any local `.env` file. Raw Base64 pre-sign wire decoding (`solscope tx`) makes **`0` outbound network calls**; mint lookups query public Solana RPC / DexScreener / Jupiter only when invoked.
- **MCP Tool Permissions & Host-Log Hygiene:** Strictly read-only `stdio` JSON-RPC (`advisoryOnly: true`) — never accesses private keys, never signs transactions, and never writes to disk unless explicitly passed an export flag. API keys are **never** accepted as MCP tool arguments (so MCP hosts logging tool calls cannot leak keys); run zero-key with `SOLSCOPE_DISABLE_DOTENV=1` if your host also logs process env.

## Visual Captures (`v2.3.2`)

> *Note on Live vs Offline & Browser = CLI Parity:* Captures #1–#2 are live Solana Mainnet runs (`?mint=USDG`). Capture #3 is the live browser Transaction Firewall + Policy Gate + 12/12 Replay Workbench. Capture #4 is an offline deterministic cabal fixture (`SOLC`, 7 wallets -> 3 effective groups). Browser, Chrome MV3 Side Panel, and CLI execute the exact same single-source frozen core (`src/core/` === `docs/live-core.js` === `extensions/solscope-chrome/lib/live-core.js`).

### 1. Live Mainnet Trade Ticket & Token-2022 Binary TLV Byte-Map X-Ray (`USDG`)
![SolScope v2.3.2 Live Mainnet USDG Trade Ticket & TLV X-Ray](docs/assets/preview_mainnet_graph.png)

### 2. Line-by-Line Cited Research Brief (`[tool @ UTC]` Facts vs Inferences vs Missing Telemetry)
![SolScope v2.3.2 Research Analyst Brief](docs/assets/preview_ai_brief.png)

### 3. Pre-Sign Transaction Firewall, Policy Gate & 12/12 Tamper-Evident Replay
![SolScope v2.3.2 Pre-Sign Tx Drainer Firewall & Policy Gate](docs/assets/preview_tx_firewall.png)

<details>
<summary><strong>4. Offline Deterministic Cabal Fixture (SOLC · 7 Wallets &rarr; 3 Effective Groups · 57.1% Collapse · +1,171 HHI)</strong></summary>

![SolScope Offline Cabal Fixture Graph](docs/assets/preview_cabal_collapse.png)

</details>

---

## Quickstart (0 `npm install` Required, Pure Node.js >=20 ESM)

```bash
git clone https://github.com/newgodev/solscope
cd solscope

# 1. Run all 707 automated unit, parity, security regression, MCP, firewall & release-truth tests
npm test
npm run verify:truth

# 2. Live Solana Mainnet binary Token-2022 audit (zero API keys)
node bin/solscope.js USDG
node bin/solscope.js NVDAX
node bin/solscope.js BERN
node bin/solscope.js WHOOPZEE

# 3. Evidence-bounded cluster forensics & pre-signal CSV + 2%/side follower outcome replay
node bin/solscope.js clusters SOLC --mock
node bin/solscope.js clusters --csv fixtures/signals.csv --trades fixtures/trades.csv

# 4. Pre-sign transaction drainer firewall (exits 2 on allowSign=false; DRN-001..014)
node bin/solscope.js tx drainer --mock

# 5. Runnable LazorKit Protocol v1/v2 + SolScope Guarded Agent dry-run (6 assertions, zero keys)
node examples/lazorkit-guarded-agent/index.mjs

# 6. Export 5-layer SHA-256 hash-linked auditBundle & run deterministic MCP benchmark
node bin/solscope.js bundle SOLC --mock --tx drainer --partner-fixtures --json
node bin/solscope.js benchmark --json
node scripts/benchmark-head-to-head.mjs   # Live head-to-head vs RugCheck + local wire p50/p95

# 7. Launch local hardened API server + v2.3.2 Live Firewall UI at http://127.0.0.1:8797/live/
npm start
```

---

## 10-Tool Compact MCP Server (Claude Desktop / Cursor / Windsurf / Agent Frameworks)

Drop this into your MCP client config (zero `npm install` needed; replace `<ABSOLUTE_PATH_TO_REPO>` with your local checkout path; optional server-side `SOLSCAN_API_KEY`, `BIRDEYE_API_KEY` & `SOLANA_RPC_URL` auto-load from local `.env` or env vars; measured **97.00%–97.35% (97.17% aggregate)** compact-brief payload reduction (`189,145 B -> 5,360 B`) vs full forensic reports via `node bin/solscope.js benchmark --json`):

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
| 3 | `solscope_check_program` | Live BPF Loader Upgradeable / Immutable tri-state verifier + canonical ProgramData PDA validation |
| 4 | `solscope_batch_guard` | Screen up to 10 mints in one call |
| 5 | `solscope_scan_tokens` | Launchpad & DEX radar (fail-closed `isError: true` on upstream failure) |
| 6 | `solscope_wallet_clusters` | Evidence-bounded `atMostEffectiveActors` + `unresolvedWallets[]` + pre-signal CSV + 2%/side follower outcome replay |
| 7 | `solscope_inspect_tx` | Pre-sign Legacy & v0 + ALT wire drainer firewall (`DRN-001..014`, SPL Transfer/TransferChecked, CloseAccount, CreateAccount, Raydium V2, Orca TwoHopV2, hidden-CPI balance-delta diff) |
| 8 | `solscope_research_brief` | Line-by-line `[tool @ UTC]` cited Facts vs Inferences vs Missing Telemetry brief (JSON & Markdown) |
| 9 | `solscope_audit_bundle` | 5-layer SHA-256 hash-linked cross-layer proof bundle (`mintLayer` -> `clusterLayer` -> `executionLayer` -> `partnerLayer` -> `notConfirmed[]` -> `bundleSha256`, optional detached Ed25519 signature) |
| 10 | `solscope_radar` | Live Solscan Pro L2 trending cabal, creator-link & Token-2022 tax radar (`mock: true` offline / fail-closed without key) |

---

## Architecture

- **Zero Runtime Dependencies (`0` npm packages):** Pure Node.js >=20 ESM (`src/`) + classic-script zero-bundler browser modules (`docs/live-core.js`, `docs/live-app.js`, `docs/receipt-card.js`, `docs/partner-fixtures.js`, `docs/audit-bundle.js`).
- **Single-Source Core Parity (`Node === Browser === Chrome MV3`):** `scripts/build-live-core.mjs --check` enforces byte-identical SHA-256 parity across `src/core/`, `docs/live-core.js`, `docs/live-app.js`, and `extensions/solscope-chrome/lib/live-core.js`. Includes unified execution risk math, regulated stablecoin / Backed RWA (`NVDAx`, `TSLAx`, `SPYx`, `AAPLx`, `GOOGLx`) / pinned LST (`JitoSOL`, `mSOL`, `bSOL`, `jupSOL`, `INF`) authority verification, Solana-Dalek Ed25519 curve checks, and non-blocking live Jupiter Lite CLMM quotes with `x*y=k` fallback.
- **Token-2022 Binary TLV X-Ray & Pre-Sign Wire Firewall:** Interactive raw account byte-offset X-ray (`0..82B` header, strict `82..164B` zero-pad check, `165B` account type, `166B..EOF` TLV extensions with full Borsh validation) plus Legacy/v0 wire decoders for Jupiter v6, Raydium AMM v4 (incl. `SwapBaseInV2`/`SwapBaseOutV2` tags 16/17), Raydium CLMM/CPMM, Orca Whirlpool (incl. `TwoHopSwapV2`), Meteora DLMM, and PumpSwap.
- **Client-Side Signer Policy Gate (Deterministic Detection, Signer-Enforced Blocking) + 12/12 Tamper-Evident Replay:** Detection is deterministic from wire bytes (`allowSign: false`, CLI exit `2`); enforcement is client-side (`advisoryOnly: true` because SolScope holds no keys and never signs — it blocks inside any signer that wraps it and pairs with LazorKit on-chain caps). Includes wire-bound `rawTxBase64` verification, default `5 SOL` native daily cap + `$5,000` combined SOL+SPL/USDC daily cap, trusted monotonic clock against forward-skew resets, persistent `activateKillSwitch()` / `deactivateKillSwitch()` latch, `DRN-008` simulated balance-delta mismatch check, and `createGuardedLazorKitSigner` middleware (`src/lazorkit-middleware.js`).
- **GitHub Actions CI/CD & SARIF 2.1.0 Code Scanning (`action.yml`, `scripts/github-action.mjs`):** Single-mint and multi-mint PR token-listing gate with SARIF 2.1.0 security-severity upload.

---

## Verification & Security Hardening

- **Chrome Web Store (`idfmdafgdnbmnagbhghlmehmkilnifpp`):** **Approved and live at `v2.3.2`** (verified `2026-12-28`, `263 KiB`, native MV3 Side Panel with `LIVE-01` fixed; latest `EXT-01..07` red-team hardening is live on `main` and `solanasolscope.com` and packaged in `extensions/solscope-chrome/`).

- **Full `v2.3.2` Hardening Ledger ([SECURITY_FIXES.md](SECURITY_FIXES.md)):** Every finding from our independent red-team audit of `v2.3.1` (`LP-01..10`, `TR-01..09`, `TX-01..10`, `SF-01..09`, `REL-01..09`, plus 5 raw-telemetry/decoder hardening items) is fixed, verified against live PoCs, and locked by regression tests.
- **707 / 707 automated deterministic tests passing** (`npm test`, covering `test/unit.test.js` through 155-test `test/v200.test.js`, 18-test `test/v230.test.js`, 35-test `test/v231.test.js`, and 52-test `test/v232.test.js` including `EXT-01..07` independent red-team PoC regressions, with built-in 3-way Node/Browser/MV3 parity and automated `scripts/release-truth.mjs` checks).
- **Zero-Dependency Chrome / Brave Extension MV3 (`extensions/solscope-chrome/`):** Minimal `["sidePanel"]` permission, tab-scoped `(tabId, requestSeq)` isolation, toolbar verdict badge (`BLK`/`LIM`/`OK`), zero `innerHTML`/`eval` sinks, and single-URL decoy address filtering.
- **Local HTTP server hardening (`src/server.js`):** Serves `/live/` (`docs/` `v2.3.2` static firewall via explicit filename allowlist including `/about.html`, `/press.html`, `/robots.txt`, `/sitemap.xml`, `/.well-known/security.txt`, and `/fonts/*.woff2`), `/api/audit-bundle`, and `/`, with strict CSP (`script-src 'self'`), `X-Frame-Options: DENY`, SSRF blocking (`400`), streaming JSON body caps (`413`), and zero unsafe DOM sinks.
- **Advisory Policy Transparency:** `evaluateLazorKitGuard()` and `evaluateAgentPolicyGate()` emit `advisoryOnly: true`, `integrityMode`, and deterministic SHA-256 `policyDigest` values rather than claiming unexecuted on-chain wallet signing. `advisoryOnly: true` does not weaken detection (`allowSign: false` is a deterministic gate output and CLI exits `2`); it clarifies that SolScope cannot stop a rogue signer that skips calling the gate — on-chain enforcement is LazorKit's (v1 slot caps; v2 D13 `3037`/`3038`).

## License

MIT License — Built by Ben ([@newgodev](https://github.com/newgodev)) · [@Solana_SolScope](https://x.com/Solana_SolScope).
