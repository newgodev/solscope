# SolScope — Zero-API-Key Solana Token Risk, Token-2022 TLV & Slippage Inspector

**SolScope** is a zero-dependency, zero-API-key Solana developer CLI, GitHub Action, and dark-mode web dashboard for auditing any mainnet SPL Token or Token-2022 mint in ~1 second — decoding raw binary layouts, classifying 1-hop PDA holder controllers with pure-JS Ed25519 curve math, checking Token-2022 integration readiness, and gating CI/CD pipelines.

Built for **Superteam Vietnam — Build Station: Winter Challenge** (`Dec 2026 – Jan 2027`).

> **[Launch Live Zero-Backend Mainnet Web App](https://newgodev.github.io/solscope/)** · **[Watch 60s 1080p Demo Video (`docs/demo.mp4`)](./docs/demo.mp4)** · **[Read 6-Slide Pitch Deck (`docs/deck.pdf`)](./docs/deck.pdf)** · **[Live Mainnet Casebook](./docs/MAINNET_CASEBOOK.md)** · **[AI Agent `SKILL.md`](./SKILL.md)**

## What's New in v1.0.0 — Full-Stack Solana Pre-Execution Firewall & Live Browser Engine

SolScope v1.0.0 upgrades from a token checker into a **complete zero-dependency Solana Pre-Execution Firewall** across **Browser, CLI, HTTP API, GitHub Action, and 7-Tool MCP**:

| Pillar | What v1.0.0 Ships |
|---|---|
| **Live Zero-Backend Browser Mainnet Web App (`docs/index.html`)** | Open **[newgodev.github.io/solscope](https://newgodev.github.io/solscope/)** and paste **any live Solana mainnet mint, transaction signature, raw Base64 tx, or `signals.csv`** — decoded directly in-browser via CORS-enabled Solana RPC + DexScreener + RugCheck with zero backend server and zero unsafe DOM sinks. |
| **Pre-Sign Transaction Drainer Firewall (`src/tx-firewall.js`, `solscope tx`)** | Pure-JS **Legacy & Versioned v0 (+ ALT)** wire decoder + optional live `simulateTransaction` catching **`DRN-001` SPL/T22 `SetAuthority` takeover**, **`DRN-002` `System::Assign` wallet hijack**, **`DRN-003` Unlimited `Approve`**, **`DRN-004` third-party `CloseAccount`**, **`DRN-005` `Stake::Authorize`**, and unverified programs (`SAFE` / `WARN` / `DRAINER_BLOCK`, CLI exit code `2` on block). |
| **Interactive Pure-SVG Cabal Cluster Network Graph** | Visualizes **Shared SOL Funder** (red solid edges) and **Synchronized `<=30`-slot Jito Co-Buyer** (amber dashed edges) collapse directly in both the local dashboard and live GitHub Pages app. |
| **7th Token-Frugal MCP Tool + `/api/tx` + 148/148 Tests** | Adds `solscope_inspect_tx` MCP tool, `GET/POST /api/tx`, and full end-to-end deterministic + live mainnet verification (**148/148 passing**). |

## Previous Release Highlights (v0.7.0) — Live Wallet-Cluster & Cabal Forensics ("5 Wallets or 1 Actor?")

Zero-dependency, zero-API-key **Live Coordinated Wallet & Shared-Funder Cluster Engine** (`src/cluster-engine.js`) — answering *"N top wallets bought or hold this token; is that N independent actors, or 1 actor splitting across N wallets?"* live on mainnet **and** over offline alert CSVs:

| Feature | What it does |
|---|---|
| **Live Zero-API-Key RPC Funder & Co-Buyer Graph (`src/cluster-engine.js`)** | Resolves top non-pool holder genesis SOL funders (`getSignaturesForAddress` + `getTransaction` SystemProgram `transfer`/`createAccount`, automatically excluding CEX hot wallets) and synchronized entry windows (`<=30` slots / `15s`) into **Union-Find Effective Independent Actors** + **HHI concentration jump**. Automatically accelerates when `SOLSCAN_API_KEY` (`funded_by` + `/token/defi/activities`) is enabled. |
| **16-Rule 5-State Risk Signals Matrix (`src/signal-engine.js`)** | Adds Rule #15 (`coordinated-co-buyers`) and Rule #16 (`effective-actor-collapse`), preserving fail-closed 5-state honesty (`alert` / `observation` / `pass` / `unavailable` / `not_applicable`). |
| **`solscope clusters` CLI + Offline CSV Signal Auditor** | Run live mainnet cluster forensics (`solscope clusters RAY`, `solscope clusters SOLC --mock`) **or** audit historical wallet-alert CSVs (`solscope clusters --csv signals.csv --trades trades.csv`) with Jaccard co-buying similarity & follower return summaries. |
| **6th Token-Frugal MCP Tool + HTTP API + Web UI Panel** | Adds `solscope_wallet_clusters` MCP tool, `GET /api/clusters`, `POST /api/audit-signals`, and the dark-mode **Live Wallet-Cluster & Cabal Forensics** dashboard panel (zero `innerHTML` sinks, **143/143 automated tests passing**). |

### How SolScope v0.7.0 Compares

| Capability | **SolScope v0.7.0** | RugCheck | Birdeye | CSV-Only Cluster CLIs | Static Program Scanners |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Raw Token-2022 Binary TLV Decode (Exact BigInt) | **Yes (Zero-Key)** | Partial API | Paid API | No | Programs only |
| Live Shared-Funder + Slot Co-Buyer Collapse | **Yes (Live RPC + Solscan + CSV)** | Opaque flag | Paid only | Offline CSV only | No |
| 5-State Missing-Data Honesty (Never Fakes Safe) | **16 Rules** | Single score | Partial | Manual | Static |
| 6-Tool ~95% Token-Frugal MCP + LazorKit Guardrail | **Yes** | No | No | No | No |
| CI/CD Policy Gate (SARIF + Exit Codes + SVG Badge) | **Yes** | No | No | No | CLI only |

## Previous Release Highlights (v0.6.0 — Solscan Pro API v2 Hybrid Engine, 5-State Signals & Launchpad Radar)

Built on **Superteam Vietnam × Solscan Build Station** on-chain data architecture while preserving SolScope's **zero-dependency, zero-API-key** core:

| Feature | What it does |
|---|---|
| **14-Rule 5-State Risk Signals Matrix (`src/signal-engine.js`)** | "Signals, not just a score" — every check emits `alert` / `observation` / `pass` / `unavailable` / `not_applicable` with exact value, window, threshold & source. **Missing data is never counted as `0` or safe.** Adds Unicode/RTL/fake-checkmark name-spoofing detection, 5-minute dump detection (`sells > 2.5x buys` & `-50%`), liquidity/MCap ratio floor, launchpad origin, and shared-funder insider clustering. |
| **Launchpad New-Token Radar (`solscope scan`, `GET /api/scan`, 4th UI Tab)** | Screens up to 20–30 newest Solana tokens filtered by Launchpad (`Pump.fun`, `Raydium LaunchLab`, `Meteora`, `Moonshot`, `LetsBonk`), liquidity & 24h volume with 9-rule triage. Uses Solscan `/token/list-v2` + `/token/meta/multi` when `SOLSCAN_API_KEY` is set, and automatically falls back to live zero-key DexScreener Solana discovery when unset. |
| **Optional Solscan Pro API v2 Hybrid Proxy (`src/solscan-client.js`)** | Server-side `SOLSCAN_API_KEY` (never exposed to browser) unlocks Top-5 trader 24h volume share (`trader_top_5_volume_pct_24h`), deduplicated 1h top traders (`trans_id` max-USD aggregator dedup), CEX/DEX holder labels + `funded_by` sybil cluster detection, 1D/7D/30D historical trend signals, and Free Level 1 Network Pulse (`/api/network-pulse`). |
| **Zero-Request Holder Exclusion Toggles** | Interactive `Exclude pools & DEX accounts` and `Exclude exchanges (CEX)` toggles in the Web UI strike through excluded accounts and recompute Top-1 & Top-10 concentration live with **0 extra API calls** (unlabelled & team wallets stay fail-closed). |
| **Offline Judge Demo Mode (`?mock=1` / `--mock`) & 5th MCP Tool** | Deterministic fixtures run through the exact same signal/risk/policy rules for instant zero-key demos (including clean Pump.fun launch, 99.4% top-5 wash bot, and RTL-spoofed honeypot), plus `solscope_scan_tokens` MCP tool. |

## What's New in v0.5.0 — Zero-Dep AI-Agent Firewall, Token-Frugal MCP & LazorKit Guardrail

| Feature | What it does |
|---|---|
| **Token-Frugal Zero-Dep MCP Server (`solscope mcp`)** | Native JSON-RPC 2.0 stdio MCP server (`src/mcp-server.js`, **0 npm deps**) with default `detail: "brief"` mode that cuts LLM context payload by **94.1%–96.7%** (~550–1,100 B vs ~13–19 KB full JSON) plus 10-mint single-call batching (`solscope_batch_guard`) and drop-in [`SKILL.md`](./SKILL.md). |
| **Native LazorKit AI-Agent Wallet Guardrail (`solscope guard`)** | Deterministic pre-execution `ALLOW` / `LIMIT` / `BLOCK` policy engine (`src/lazorkit-guard.js` + `agent-wallet` preset + `/api/lazorkit-guard`) outputting safe USD trade caps, session-key scopes, and SHA-256 `policyDigest`. |
| **Wash-Volume Forensics & Plain-English Verdict** | Multi-DEX 24h volume/liquidity ratio, buy/sell order-flow skew, single-pool concentration haircuts, explainable evidence bullets, and 1-sentence human verdicts (`src/market-insights.js`). |
| **Solana Microscope Alert Adapter (`--microscope`)** | Emits `solscope.microscope.v1` structured JSON alert events (`/api/microscope`, `src/microscope-adapter.js`) directly ingestible by `solana-foundation/solana-microscope`. |
| **Live Interactive Mainnet Showcase** | Static zero-backend GitHub Pages demo (`docs/index.html`) showing live mainnet benchmarks (`RAY`, `PYUSD`, `USDC`, `BONK`, `JUP`, `BERN`). |

## What's New in v0.3.0

| Feature | What it does |
|---|---|
| **Pure-JS Ed25519 curve & canonical PDA derivation** | Zero-dep RFC 8032 §5.1.3 `isOnEd25519Curve`, `createProgramAddressSync`, `findProgramAddressSync` (bump `255..1`), `deriveAssociatedTokenAddress`, and `deriveExtraAccountMetaListPda` (`src/ed25519-curve.js`). |
| **1-Hop PDA holder controller classification** | Raw 165B SPL & Token-2022 token-account decoder (`src/token-account-decoder.js`) + batched `getMultipleAccounts` 1-hop controller lookup distinguishing `eoa-wallet`, `verified-protocol-pda`, `unverified-pda`, `program-owned-vault`, and `unknown`. Computes `effectiveTop10Pct`, `distinctOwnerCount`, and `topOwnerPct` (e.g., live `BERN`: `46.06%` raw → **`27.18%` effective** after excluding the verified `18.88%` FluxBeam Pool PDA; live `RAY`: `77.89%` top-10 across just **5 distinct owners**, top owner `49.19%`). |
| **Epoch-aware `TransferFeeConfig` & `PermissionedBurn` (ID 28)** | Fetches live `getEpochInfo` to evaluate `olderTransferFee` vs `newerTransferFee` accurately — fixing a real mainnet discrepancy on `BERN` (**`269 bps` / `2.69%`** active at epoch `1110 >= 698`, not stale `420 bps`). Detects scheduled fee hikes (`t22-transfer-fee-increase-pending`), mutable fee authorities, and Token-2022 `PermissionedBurn` (TLV ID `28`). |
| **TransferHook `ExtraAccountMetaList` PDA audit** | Automatically derives and inspects the hook's `ExtraAccountMetaList` PDA (`["extra-account-metas", mint]`), decoding the `105,185,161,152,192,163,68,203` discriminator, extra account count, and mutable/signer flags (`t22-transfer-hook-uninitialized`, `t22-transfer-hook-authority-mutable`, `t22-transfer-hook-high-cu-accounts`). |
| **Token-2022 Integration Readiness checklist** | Deterministic `T22-*` developer guidance (`src/integration-readiness.js`) rendered in CLI, Markdown PR comments, and the Web UI — covering `transfer_checked_with_fee`, `PermanentDelegate` isolation, `MintCloseAuthority`, `ConfidentialTransfer`, `PermissionedBurn`, `ScaledUiAmount`, and `TransferHook` CPI resolution. |
| **3 built-in Policy Presets + `init-policy` + GitHub Action** | Presets: `strict-listing`, `defi-collateral`, and `regulated-stable` (e.g., live `PYUSD` fails `strict-listing` exit `2` on `t22-permanent-delegate`, passes `regulated-stable` exit `0` at `2.0 bps` live Jupiter slippage). Adds `solscope init-policy`, `--annotations` (`::error` / `::warning` / `::notice`), `GET /api/policy-presets`, 1-click UI Policy Gate, and zero-install Composite Action (`action.yml`). |

### Previous Release Highlights (`v0.2.0`)
- Complete Token-2022 TLV decoding (`GroupPointer`, `TokenGroup`, `GroupMemberPointer`, `TokenGroupMember`, `ConfidentialMintBurn`, `InterestBearingConfig`, `ScaledUiAmount`).
- `BPFLoaderUpgradeable` Program / ProgramData inspector (`solscope program <ID>`).
- CI policy gating (`--max-risk`, `--fail-on`, `--policy`, `--md`, `--sarif` 2.1.0), snapshot regression `diff`, `compare`, `batch`, and SSRF-hardened HTTP API (`400`/`413`/`415`, strict CSP, zero unsafe HTML sinks).

Everything from v0.1.0 and v0.2.0 remains backwards-compatible (`schemaVersion: "1.0.0"`, `toolVersion: "0.3.0"`).

## Quickstart (Node.js >= 20, Zero `npm install` Needed)

```bash
# Inspect any mainnet mint (default command)
node bin/solscope.js BERN
node bin/solscope.js PYUSD --json

# Gate with built-in policy presets (exit 0 = pass, 2 = policy fail, 1 = error)
node bin/solscope.js PYUSD --policy-preset strict-listing --annotations   # exit 2
node bin/solscope.js PYUSD --policy-preset regulated-stable --md          # exit 0
node bin/solscope.js BERN --policy solscope.policy.json --sarif > solscope.sarif

# Scaffold a customized policy file
node bin/solscope.js init-policy defi-collateral > solscope.policy.json

# Compare, batch, program, regression diff
node bin/solscope.js compare USDC PYUSD --md
node bin/solscope.js batch RAY,JUP,BONK --policy-preset defi-collateral
node bin/solscope.js program TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb
node bin/solscope.js RAY --json > before.json
node bin/solscope.js diff before.json --live --fail-on-regression

# Dashboard (default http://127.0.0.1:8797) and tests
node src/server.js
npm test                      # 136 offline deterministic tests, zero network, zero network
node test/mainnet-smoke.test.js
```

`--fail-on` accepts kebab-case or `UPPER_SNAKE_CASE` factor IDs (36 documented IDs in `solscope --help`) plus wildcards such as `t22-*`.

## Zero-Install GitHub Action (`action.yml`)

Use SolScope directly in any Solana repo — zero `npm install`, single RPC pass per mint, outputs `passed`, `risk-score`, `markdown-file`, `sarif-file`, and native PR annotations:

```yaml
jobs:
  token-gate:
    runs-on: ubuntu-latest
    permissions: { security-events: write, contents: read }
    steps:
      - uses: newgodev/solscope@v0.3.0
        with:
          mints: "USDC,PYUSD,BERN"
          policy-preset: "defi-collateral"
          sarif-file: "solscope.sarif"
          annotations: "true"
      - if: always()
        uses: github/codeql-action/upload-sarif@v3
        with: { sarif_file: solscope.sarif }
```

See [`.github/workflows/solscope-gate.example.yml`](.github/workflows/solscope-gate.example.yml) for a full PR-comment + SARIF upload workflow.

## Policy File (`solscope.policy.json`)

```json
{
  "maxRiskScore": 60,
  "failOnFlags": ["t22-permanent-delegate", "t22-paused", "t22-transfer-hook-upgradeable", "liquidity-none"],
  "denyExtensions": ["NonTransferable"],
  "maxTransferFeeBps": 100,
  "maxSlippageBps1k": 300,
  "minLiquidityUsd": 50000,
  "maxTop10Pct": 80,
  "maxEffectiveTop10Pct": 65,
  "requireRevokedMint": false,
  "requireRevokedFreeze": false,
  "requireImmutableTransferHook": true
}
```

| Rule | Fails when |
|---|---|
| `maxRiskScore` | risk score is above the limit |
| `failOnFlags` | a listed risk factor (or wildcard like `t22-*`) is active |
| `denyExtensions` | a listed Token-2022 extension is on the mint (case-insensitive) |
| `maxTransferFeeBps` | the epoch-effective active transfer fee is above the limit |
| `maxSlippageBps1k` | the $1,000 round trip (live Jupiter quote, else x·y=k model) exceeds the limit or is unavailable |
| `minLiquidityUsd` | total DEX liquidity is below the limit |
| `maxTop10Pct` | raw top-10 holders exceed the limit (skipped if holder data is unavailable) |
| `maxEffectiveTop10Pct` | non-protocol top-10 holders (excluding verified protocol PDAs only) exceed the limit |
| `requireRevokedMint` / `requireRevokedFreeze` | the authority is still set |
| `requireImmutableTransferHook` | a transfer hook's program is upgradeable, unverified, or its `TransferHook` update authority is still mutable |

## HTTP API

| Route | Notes |
|---|---|
| `GET /api/health`, `GET /api/presets`, `GET /api/policy-presets` | Service health (`version: "0.3.0"`), token presets, and 3 built-in CI policy presets |
| `GET /api/inspect?mint=&quotes=&fresh=` | Full inspection report including 1-hop PDA holder classes & `integrationReadiness` |
| `GET /api/compare?a=&b=&quotes=1\|0` | Side-by-side `{ a, b, comparison }` |
| `POST /api/batch` | `{ mints: string[1..10], quotes?, policy? }` — body ≤ 16 KB |
| `GET /api/program?id=` | `BPFLoaderUpgradeable` loader + upgrade authority |
| `POST /api/policy` | `{ report \| mint, policy?, preset?, format?: "md" \| "sarif" \| "annotations" }` — body ≤ 256 KB |

Security: Base58 validation on every mint/program parameter (`400`), streaming body caps (`413`), `application/json` required on POST (`415`), client-controlled `rpc` rejected (`400` SSRF protection), static files confined to `public/` with strict CSP, and zero unsafe HTML sinks in `public/app.js`.

## Architecture

```
├── action.yml                    # Zero-install GitHub Composite Action
├── .github/workflows/            # Example PR gate + SARIF upload workflow
├── scripts/github-action.mjs     # Single-RPC Action entrypoint
├── bin/solscope.js               # CLI: inspect | compare | batch | program | diff | init-policy
├── solscope.policy.json          # Starter CI policy (11 rules)
├── src/
│   ├── ed25519-curve.js          # Pure-JS RFC 8032 Ed25519 curve check & PDA derivation
│   ├── token-account-decoder.js  # 165B SPL + Token-2022 TLV holder & ExtraAccountMetaList decoder
│   ├── integration-readiness.js  # Deterministic T22-* Token-2022 developer checklist
│   ├── mint-decoder.js           # 82B SPL + Token-2022 TLV (incl. epoch fees & PermissionedBurn)
│   ├── program-inspector.js      # BPFLoaderUpgradeable Program / ProgramData decoder
│   ├── risk-engine.js            # 0-100 risk score + 36-factor catalog
│   ├── policy-engine.js          # 11-rule policy gate, 3 presets, Markdown/SARIF/Annotations
│   ├── diff-engine.js            # Snapshot regression diff
│   ├── compare-engine.js         # Side-by-side compare + bounded batch runner
│   ├── report-utils.js           # Defensive report accessors, Markdown escaping
│   ├── inspector.js              # Orchestrator, 1-hop PDA enrichment & 30s cache
│   ├── server.js                 # Hardened HTTP server + JSON API
│   └── cli-args.js, rpc-client.js, market-client.js, slippage.js, bigint-math.js, base58.js, presets.js, version.js
├── public/                       # Dark-mode Web UI (index.html, styles.css, app.js)
└── test/                         # unit.test.js (6), v02.test.js (56), v03.test.js (48), mainnet-smoke.test.js
```

## Built-in Mainnet Presets

| Symbol | Standard | Why It's Interesting to Inspect |
|---|---|---|
| `SOL` | SPL Token (82B) | Native Wrapped SOL (`supply=0` on mint account edge case) |
| `USDC` | SPL Token (82B) | Regulated stablecoin with active Circle mint & freeze authorities |
| `RAY` | SPL Token (82B) | `77.89%` raw top-10 owned by just **5 distinct owners** (`49.19%` top owner) |
| `JUP` | SPL Token (82B) | Governance token with DAO/vesting PDAs (`verified-protocol-pda` vs `unverified-pda`) |
| `BONK` | SPL Token (82B) | Massive 5-decimal supply (`BigInt` precision stress test) |
| `PYUSD` | **Token-2022 (866B)** | 8 live TLV extensions, 6 `T22-*` readiness warnings, fails `strict-listing` / passes `regulated-stable` |
| `BERN` | **Token-2022 (278B)** | Epoch-aware **`269 bps` (2.69%)** active `TransferFeeConfig` (down from older `420 bps`) + `46.06%` → `27.18%` effective top-10 via verified FluxBeam PDA |

## License

MIT

---

## Pro CI/CD Policy Pack & Security Rulesets (Support Open-Source)

The **SolScope CLI, Web UI, and GitHub Action** remain **100% free & MIT open-source** forever.  
If your Solana DEX, launchpad, treasury, or security team wants drop-in production rulesets and continuous monitoring out of the box:

- **[SolScope Pro CI/CD Policy & Token-2022 Semgrep Pack ($20 USD)](https://newgod2727.gumroad.com/l/solscope-pro-pack)** — Includes the zero-dependency 24KB `solscope-watchlist-monitor.mjs` continuous drift & webhook alert daemon, **23 validated Semgrep rules** for Anchor / Token-2022 / JS BigInt security, 5 production JSON policies (CEX / DEX / Vault / Custody / Snipe), and a full deployment playbook.
- **[Web3 Smart Contract & Solana Defensive Audit Arsenal 2026 ($29 USD)](https://newgod2727.gumroad.com/l/web3-audit-arsenal-2026)** — 4-Gate defensive triage masterbook, 20-class EVM / Solana / ZK vulnerability atlas, and a standalone Foundry + Halmos symbolic invariant suite.
- **[Complete Bundle ($39 USD — Save $10)](https://newgod2727.gumroad.com/l/web3-security-complete-bundle)** — Use launch code **`SOLSCOPE25`** for **25% off**.
