# SolScope v2.3.2 — Reproducible Benchmarks, Positive Controls & Partner Engineering Spec

> Every figure published in SolScope's README, pitch deck, and launch videos is backed by a reproducible command, exact input list, and UTC timestamp below. Unverifiable marketing numbers (`0/18`, `22/24`, `24/24`, `150M CU Verified`, `~10s` test timing) have been removed and banned by `scripts/release-truth.mjs`.

---

## 1. Automated Verification Suite (`npm test`)

- **Command:**
  ```bash
  git clone https://github.com/newgodev/solscope
  cd solscope
  npm test
  ```
- **Runtime Dependencies:** `0` npm packages (`node >= 20.0.0`, pure ESM).
- **Measured Baseline (`v2.3.1` -> `v2.3.2`):**
  - `v2.3.1` baseline suite: **655 / 655 PASS** (`0 fail`, `0 skipped`) measured at `25.3s–27.4s` on Windows 11 / Node `v22.20.0`.
  - `v2.3.2` adds `45` dedicated regression and planted-trap positive-control tests in `test/v232.test.js` covering every finding documented in [SECURITY_FIXES.md](SECURITY_FIXES.md).
  - **`v2.3.2` total:** **`707 / 707 PASS`** (`0 fail`, `0 skipped`) on Node `>=20` (`655` retained + `52` new in `test/v232.test.js`, including 7 independent pre-submission red-team PoC regressions `EXT-01..07`), plus `npm run verify:truth` (`49 / 49 PASS`).
  - Single-source core parity (`node scripts/build-live-core.mjs --check`): `CHECK_CORE_OK`, byte-identical SHA-256 across `docs/live-core.js` and `extensions/solscope-chrome/lib/live-core.js`.
- **Independent Wire Fuzzing (Executed in `v2.3.1` Audit & Preserved in `v2.3.2`):**
  - `16,000` randomized Legacy/v0 transaction wires → **`0` false `SAFE` with outflow**.
  - `9,000` decodable Legacy/v0 wires → **`0` unhandled throws, `0` policy gate `ALLOW`s**.

---

## 2. Planted-Trap Positive Controls (Proving Zero Dead Gates)

Inspired by `qready`'s harness-liveness discipline, SolScope's automated suite includes deliberate **planted-trap positive controls** that must fire on every build—proving no safety gate silently decayed into a no-op:

| Positive Control | Planted Malicious Input | Required `v2.3.2` Verdict | Guards Against |
|---|---|---|---|
| **Unknown LP Fail-Closed (`LP-01`)** | Clean mint + 3×`$30M` pools + failed LP RPC probe (`status: "unknown"`) | `telemetryCoverage.complete = false`, `lp-safety-unverified` hard block, non-`ALLOW` | Silent zero-encoding exemption |
| **2-Hop Relay Master (`LP-05`)** | 3 holders (`8%` each) funded by 3 unique relays (`R1/R2/R3`) all funded by 1 master `M` | Collapses siblings to shared ancestor (`effectiveActorCount <= 18`), non-`INDEPENDENT_PASS` | 1-hop-only union-find blind spot |
| **Forged `jupSOL` Authority (`TR-04`)** | Crafted `jupSOL` mint object with attacker mint authority | Fails closed (`BLOCK`), never inherits regulated LST exemption | Unpinned LST allowlist bypass |
| **Truncated `TransferFeeConfig` (`TR-07`)** | 1-byte malformed TLV payload at offset `166` | Both risk engine AND TLV Byte-Map X-Ray flag `decodeError` + `BLOCK` | UI/engine parser divergence |
| **`0.9 SOL` Arbitrary Recipient (`LIVE-01`)** | Plain native `System::Transfer` of `0.9 SOL` to non-allowlisted EOA | Firewall `WARN (allowSign: false)` + default policy `POLICY_DENY (RECIPIENT_ALLOWLIST_REQUIRED)` | Live-store `v2.2.0` silent `SAFE` regression |
| **Birdeye Wash-Bot Dominance (`LP-08`)** | `top5VolumeSharePct = 100%`, `washBotCount = 5` | `analyzeWashVolume() -> SUSPECT_WASH` + non-`ALLOW` guard escalation | Display-only partner telemetry |

---

## 3. Deterministic MCP Payload-Reduction Benchmark

- **Command:**
  ```bash
  node bin/solscope.js benchmark --json
  ```
- **Methodology:** Compares UTF-8 byte length of `JSON.stringify()` output between SolScope's compact MCP `detail: "brief"` payload and SolScope's own `detail: "full"` forensic report across 5 deterministic offline fixtures (`tokensEst = ceil(bytes / 4)` heuristic, not a model-specific tokenizer).
- **Exact Measured Output (`schema: solscope.mcp-benchmark.v1`):**

| Fixture | Symbol | Full Bytes | Full Est. Tokens | Brief Bytes | Brief Est. Tokens | Reduction |
|---|---|---:|---:|---:|---:|---:|
| `SOLC` | `SOLC` | `42,046` | `10,512` | `1,234` | `309` | **97.07%** |
| `PYUSD` | `PYUSD` | `34,824` | `8,706` | `956` | `239` | **97.25%** |
| `BONK` | `BONK` | `29,179` | `7,295` | `830` | `208` | **97.16%** |
| `spoof` | `USD\u202EC` *(BiDi spoof)* | `44,072` | `11,018` | `1,168` | `292` | **97.39%** |
| `pump` | `GOONM` | `39,024` | `9,756` | `1,172` | `293` | **97.02%** |
| **Aggregate (5 fixtures)** | — | **`191,425`** | **`47,287`** | **`5,360`** | **`1,341`** | **97.20%** (`97.02%–97.39%`) |
| `auditBundle` (compact vs full) | — | `16,022` | `4,006` | `1,717` | `430` | **89.28%** |

> **Offline fixture vs. live mainnet brief size:** `BONK` measures `830 B` in the §3 deterministic offline fixture and `987 B` in the §6.3 live mainnet run (because live runs carry additional on-chain pool/quote telemetry). The `97.02%–97.39%` (`97.20%` aggregate) reduction applies to the 5 §3 offline fixtures.

---

## 4. Frozen 12-Token Zero-Key Mainnet Benchmark

### Exact 12-Mint Benchmark Set

| # | Token | Category | Solana Mainnet Mint Address |
|---:|---|---|---|
| 1 | **USDC** | Regulated Stablecoin (SPL) | `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v` |
| 2 | **USDT** | Regulated Stablecoin (SPL) | `Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB` |
| 3 | **PYUSD** | Regulated Stablecoin (Token-2022) | `2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo` |
| 4 | **USDG** | Regulated Stablecoin (Token-2022) | `2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH` |
| 5 | **NVDAx** | Regulated Backed RWA (Token-2022) | `Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh` |
| 6 | **JUP** | Blue-Chip Governance / DEX (SPL) | `JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN` |
| 7 | **JitoSOL** | Liquid Staking Token (SPL) | `J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn` |
| 8 | **WSOL** | Native Wrapped SOL (`supply = 0` edge case) | `So11111111111111111111111111111111111111112` |
| 9 | **WHOOPZEE** | Wild Token-2022 Fee Trap (`300 bps` + ZEC pool) | `68ZWJjjnxdnLD7p9A2qrGtSjUdNQJFW29B9haqZdTXKa` |
| 10 | **BERN** | Epoch-Aware Token-2022 Fee (`269 bps` active) | `CKfatsPMUf8SkiURsDXs7eK6GWb4Jsd6UDbs7twMCWxo` |
| 11 | **KOLMAS** | Thin-Pool / Sybil & Cabal Trap | `3hZDcUFZLUUj6wyUmharAmySu5X7NhhXdddbCXvdpump` |
| 12 | **JUNE** | Thin-Pool / Sybil + CEX Filter Control | `4zNvaRvz75H8GvNEzKJ1vBoAgBJd7zvC4gqpNdxjpump` |

### Reproduction Commands (Zero Paid API Keys, Clean Environment)

```bash
for MINT in \
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v \
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB \
  2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo \
  2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH \
  Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh \
  JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN \
  J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn \
  So11111111111111111111111111111111111111112 \
  68ZWJjjnxdnLD7p9A2qrGtSjUdNQJFW29B9haqZdTXKa \
  CKfatsPMUf8SkiURsDXs7eK6GWb4Jsd6UDbs7twMCWxo \
  3hZDcUFZLUUj6wyUmharAmySu5X7NhhXdddbCXvdpump \
  4zNvaRvz75H8GvNEzKJ1vBoAgBJd7zvC4gqpNdxjpump; do
  node bin/solscope.js "$MINT" --json --no-quotes
done
```

### Verified Zero-Key Mainnet Snapshot (`2026-12-26T23:19–23:20Z`)

Executed from a clean `git archive` snapshot with **no `.env` file and zero paid API keys** (`--json --no-quotes`):

| Token | Latency | Score / Tier | Guard Verdict | Tracked Pools / Liquidity | Key Observed Risk Signals |
|---|---:|---|---|---|---|
| **USDC** | `1,014 ms` | `17` MODERATE | `LIMIT` | `30` / `$4.28M` | Pinned regulated issuer custody; `0` false BLOCK |
| **USDT** | `1,024 ms` | `17` MODERATE | `LIMIT` | `30` / `$531.32M` | Pinned regulated issuer custody; `0` false BLOCK |
| **PYUSD** | `1,260 ms` | `30` ELEVATED | `LIMIT` | `30` / `$50.73M` | Token-2022 (`866 B`, 8 exts): pinned regulated `PermanentDelegate`, `0 bps` fee |
| **USDG** | `2,185 ms` | `30` ELEVATED | `LIMIT` | `18` / `$30.10M` | Token-2022 (`866 B`, 8 exts): pinned regulated `PermanentDelegate`, `0 bps` fee |
| **NVDAx** | `2,514 ms` | `29` MODERATE | `LIMIT` | `30` / `$4.58M` | Pinned Backed RWA (`679 B`): `PermanentDelegate`, `Pausable` (not paused), `ScaledUiAmount` |
| **JUP** | `2,772 ms` | `18` MODERATE | `LIMIT` | `30` / `$17.96M` | High top-10 concentration (`62.84%` effective); honestly `LIMIT`, **not** `ALLOW` |
| **JitoSOL** | `3,496 ms` | `9` LOW | `ALLOW` | `30` / `$187.07M` | Pinned stake-pool withdraw authority recognized (not arbitrary inflation) |
| **WSOL** | `<1,500 ms` | `LOW` | `ALLOW` | Native wrapped | Explicit `supply = 0n` native wrapped SOL handling (zero divide-by-zero crash) |
| **WHOOPZEE** | `1,906 ms` | `100` CRITICAL | `BLOCK` | `1` / `$10,927` *(ZEC)* | Active `300 bps` fee + mutable fee authority + ZEC-only non-major quote (`REL-06`) |
| **BERN** | `2,579 ms` | `84` CRITICAL | `BLOCK` | `2` / `$248,338` | Active epoch-aware `269 bps` fee + mutable fee authority + unlocked LP + severe slippage |
| **KOLMAS** | `2,521 ms` | `78` CRITICAL | `BLOCK` | `1` / `$1,776` | Sybil concentration (`99.76%` top-10) + thin liquidity + severe slippage |
| **JUNE** | `3,642 ms` | `78` CRITICAL | `BLOCK` | `1` / `$1,668` | Sybil concentration + thin liquidity + severe slippage |

**Verified Benchmark Summary & Cluster Honesty Limit:**
- **0 / 8 false `BLOCK`s** across regulated stablecoins, Backed RWA, blue-chip governance, LST, and WSOL.
- **4 / 4 named trap tokens `BLOCK`ed** (`WHOOPZEE`, `BERN`, `KOLMAS`, `JUNE`) in `1.0s–3.6s` on zero-key public RPC.
- **Null-Hypothesis Honesty Caveat:** *Shared funding collapses independent-actor upper bounds (`atMostEffectiveActors`); unresolved wallets (`unresolvedWallets[]`) never certify independence.*
- **Run-Scoped Scores vs. Stable Verdicts (§4 vs. §6.3):** Numeric risk scores move slightly with live pool liquidity, holder snapshots, and whether live quotes are enabled (`§4` `2026-12-26T23:19Z` `--no-quotes` recorded `USDG 30`, `PYUSD 30`, `BERN 84`, whereas `§6.3` `2026-12-27T11:45Z` live head-to-head recorded `USDG 36`, `PYUSD 42`, `BERN 100`). **Execution verdicts (`LIMIT` / `BLOCK`) were 100% identical across both runs.**

---

## 5. Partner Engineering Stack & Published Plan Economics

| Partner | Exact Integration Endpoints & Engineering Details in SolScope `v2.3.2` | Published Plan Reference & Zero-Key Behavior |
|---|---|---|
| **Birdeye** *(Data API)* | `GET /defi/v3/token/holder?mode=wallet&ui_amount_mode=scaled` (accurate `ScaledUiAmount` for xStocks like `NVDAx`), `GET /defi/v2/tokens/top_traders?time_frame=24h&sort_by=volume` wash-bot churn & `top5VolumeSharePct` wired directly into verdict escalation (`LP-08`), conservative lower-bound cross-provider liquidity divergence (`>=2.2x`), raw-RPC binary rescue vs indexer `token_security`. | Optional `BIRDEYE_API_KEY` (server-side `X-API-KEY`, 30s TTL cache + dedup, 429 backoff). Without key: `birdeye.enabled = false`, zero-key path runs cleanly. |
| **Solscan** *(Pro API v2.0)* | 7 Pro v2.0 endpoints (`/token/meta`, `/token/statistic`, `/token/holders`, `/token/defi/activities`, `/account/metadata/multi`, `/token/historical-data`, `/token/price-ohlcv` + `/token/trending` Radar); `ACTIVITY_TOKEN_SWAP` + `ACTIVITY_AGG_TOKEN_SWAP` `trans_id` deduplication; exact `amount*_str` BigInt parsing; 2-hop `funded_by` CEX/bridge ancestor exclusion. | Level 2 list price **`$199/mo`** (`150M CU/mo` allowance, `1,000 req/min` — plan quota, NOT a usage claim). Without key: degrades fail-closed; never silently overwrites live RPC (`LP-02`). |
| **FluxRPC** *(Head-Slot RPC)* | **"HEAD Data not Dead Data"** — eliminates 20–50 slot lag for active Token-2022 epoch transitions (`TransferFeeConfig`), fast `getTokenLargestAccounts` & `simulateTransaction` hidden-CPI delta checks; automatic provider detection (`detectRpcProvider -> "FluxRPC"`) and strict secret URL redaction (`redactRpcUrl`). | Bandwidth-only billing: Developer **`$38/mo`** (`250 GB/mo`, `100 RPS`, Yellowstone gRPC + WebSockets + Webhooks + Lantern; Free tier `10 GB / 15 RPS`). Falls back to public RPC when unset. |
| **LazorKit** *(Smart-Wallet Sessions)* | Working reference integration in `examples/lazorkit-guarded-agent/` distinguishing **Protocol v1** (`@lazorkit/sdk-legacy@0.3.2`, slot `expiresAt`/`window`, `LazorjRF…`) vs **Protocol v2** (`@lazorkit/sdk@1.0.0-rc.6` / `@lazorkit/sdk-legacy@2.1.0`, Unix-sec `windowSeconds`, D13 default-deny errors `3037 ActionUnlistedSolOutflow` / `3038 ActionUnlistedTokenOutflow`). | **Division of responsibility:** LazorKit enforces *how much & which program* on-chain; SolScope enforces *whether the target mint & wire are toxic* off-chain before signing. |
---

## 6. Head-to-Head Comparison: SolScope v2.3.2 vs Blockaid, Blowfish & RugCheck
![SolScope v2.3.2 vs Blockaid, Blowfish & RugCheck — Reproducible Head-to-Head Benchmark](docs/benchmark-comparison.png)


> **Primary User Wedge:** Solana **AI Agent & Smart-Wallet Developers** who need an open-source, auditable, zero-dependency pre-execution security boundary before an autonomous session key signs. (SolScope Web & Chrome Side Panel run the exact same byte-identical engine as a zero-install visual inspector.)

### 6.1 Architecture & Ecosystem Positioning (Verified Dec 2026)

| Dimension | **SolScope `v2.3.2`** | **Blockaid** | **Blowfish** | **RugCheck** |
|---|---|---|---|---|
| **Availability (Dec 2026)** | **Live & Open-Source (MIT)** — `0` npm runtime deps | Live **Commercial B2B SaaS** (`docs.blockaid.io`, sales-gated API keys) | **Standalone API Sunset** (acquired by Phantom Nov 2024; Phantom-internal only) | **Live Public REST API** (`api.rugcheck.xyz`) |
| **Core Engine Auditable?** | **Yes** — byte-identical core across Node/CLI/MCP/Web/Chrome MV3 | **No** — closed-source proprietary engine & threat-intel backend | **No** — closed-source, internal to Phantom | **Partial** — closed backend scoring API |
| **Pre-Sign Unsigned Tx Wire Firewall** | **Yes (`6.3–8.1 ms p50`, `0` network RTT)** — local Legacy/v0 decode, `DRN-001..014`, `LIVE-01`, SHA-256 receipt | **Yes (Cloud HTTP API)** — server-side simulation & drainer detection | Phantom-only | **No** (token-mint scorer only; cannot decode unsigned transactions) |
| **Raw Token-2022 Offset-166 TLV + Pinned Issuers** | **Yes** — live binary decode (`TransferFeeConfig` epoch-aware, `PermanentDelegate`, `Pausable`, `ScaledUiAmount`) + pinned Paxos/Backed authorities | Proprietary heuristic coverage | Phantom-only | **Gaps measured live** (missed `WHOOPZEE` `300 bps` & `BERN` `269 bps` fees; flagged `USDG`/`NVDAx` `81/100 DANGER`) |
| **AI-Agent Context Footprint (MCP)** | **`987–1,378 B`** compact `brief` (`~247–345` est. tokens) | Large REST simulation JSON | N/A | **`12.8 KB – 2.56 MB`** (`/report` JSON; `BONK` = `2,558,779 B`, ~640K tokens) |
| **Smart-Wallet Session Pairing** | **Native LazorKit v1 + v2 middleware** (`6/6` runnable scenarios) | Generic wallet API integration | Phantom-only | None |
| **Where the Incumbent Clearly Wins (Honest Scope)** | Narrowly focused on Solana pre-execution wire + Token-2022 + MCP | **Wins on** internet-wide dApp phishing domain crawlers, multi-chain EVM+Solana coverage, validator state-diff simulation clusters, and 24/7 enterprise SOC SLAs | Native distribution inside Phantom Wallet | **Wins on** pre-indexed cached token summary speed (`206–243 ms` vs `2.26–2.97s` uncached zero-key public RPC) |

**Takeaway (Defense-in-Depth):** Following Phantom's acquisition and sunset of Blowfish's standalone API, independent Solana AI-agent and smart-wallet builders lost their main open third-party transaction guardrail. SolScope fills the **local, auditable, zero-vendor-lock-in** layer (and pairs cleanly alongside LazorKit on-chain session caps — or enterprise Blockaid domain feeds when a wallet team wants both).

### 6.2 Reproducible Local Pre-Sign Firewall Latency (`0` Network RTT, 500 Runs Each)

- **Command:** `node scripts/benchmark-head-to-head.mjs` (or `--offline` for CI)
- **Captured:** `2026-12-27T11:45:12.041Z` · Node `v22.20.0` · Windows 11 (`x64`) · `0` network calls, `0` npm deps:

| Scenario | Firewall Verdict | Rules Fired | Policy Gate | `allowSign` | Firewall `p50` | Firewall + Policy `p50` | Firewall + Policy `p95` |
|---|---|---|---|---|---:|---:|---:|
| Clean Zero-Outflow Tx (`SAFE_SELF_MEMO`) | `SAFE` | `[]` | `ALLOW` | `true` | **`6.27 ms`** | **`14.84 ms`** | `16.46 ms` |
| Allowlisted `0.05 SOL` Transfer (`SAFE_ALLOWLISTED`) | `WARN` | `DRN-006` | `ALLOW` | `true` | **`8.02 ms`** | **`18.77 ms`** | `20.80 ms` |
| Arbitrary `0.90 SOL` EOA (`LIVE_01_UNLISTED`) | `WARN` | `DRN-006` | `DENY` | `false` | **`8.13 ms`** | **`19.03 ms`** | `22.26 ms` |
| SPL `SetAuthority` Hijack (`DRN_001_SETAUTH`) | `DRAINER_BLOCK` | `DRN-001` | `DENY` | `false` | **`7.77 ms`** | **`9.08 ms`** | `10.27 ms` |
| `System::Assign` Hijack (`DRN_002_ASSIGN`) | `DRAINER_BLOCK` | `DRN-002` | `DENY` | `false` | **`7.42 ms`** | **`8.66 ms`** | `9.64 ms` |
| SPL `CloseAccount` Sweep (`DRN_004_CLOSE`) | `WARN` | `DRN-004` | `DENY` | `false` | **`8.04 ms`** | **`19.09 ms`** | `20.88 ms` |

*Pure-local wire decoding + Ed25519 curve validation + SHA-256 verification digest runs in **`6.27–8.13 ms p50`** (**`8.66–19.09 ms p50`** with full Agent Policy Gate) — **25x–90x faster** than external cloud HTTP RTT (`206–1,750 ms` measured below) with zero third-party outage or API-key dependency.*

### 6.3 Live Mainnet Token Inspection: SolScope (Zero-Key) vs RugCheck Public API

- **Command:** `node scripts/benchmark-head-to-head.mjs` (same UTC run `2026-12-27T11:45:12.041Z`, zero paid keys)

| Token | Category | SolScope Verdict & Score | SolScope Raw TLV Fee | RugCheck Norm. Score & Dangers | RugCheck `transferFee.pct` | SolScope MCP `brief` | RugCheck `/report` Full | Payload Cut vs RC Full | Key Empirical Finding |
|---|---|---|---:|---|---:|---:|---:|---:|---|
| **WHOOPZEE** | Wild T22 Fee (`300 bps` + ZEC) | **`BLOCK` (`100/100`)** | **`300 bps` (`3.00%`)** | `1/100` (`0` dangers) | **`0`** *(missed)* | `1,378 B` | `12,835 B` | **`-89.26%`** | **RugCheck False Negative:** returns `score=1, risks=[]` on active `3%` fee trap |
| **BERN** | Epoch-Aware T22 (`269 bps`) | **`BLOCK` (`100/100`)** | **`269 bps` (`2.69%`)** | `12/100` (`0` dangers) | **`0`** *(missed)* | `1,318 B` | `188,637 B` | **`-99.30%`** | **RugCheck Fee Blind Spot:** `transferFee.pct=0` despite live `2.69%` epoch fee |
| **USDG** | Regulated Paxos T22 Stablecoin | **`LIMIT` (`36/100`)** | `0 bps` | **`81/100` (`3` dangers)** | `0` | `1,209 B` | `146,110 B` | **`-99.17%`** | **RugCheck False Positive:** flags regulated Paxos stablecoin as `81/100 DANGER` |
| **NVDAx** | Regulated Backed T22 RWA | **`LIMIT` (`29/100`)** | `0 bps` | **`81/100` (`3` dangers)** | `0` | `1,169 B` | `141,412 B` | **`-99.17%`** | **RugCheck False Positive:** flags regulated xStock (`ScaledUiAmount`) as `81/100 DANGER` |
| **PYUSD** | Regulated Paxos T22 Stablecoin | **`LIMIT` (`42/100`)** | `0 bps` | `1/100` (`0` dangers) | `0` | `1,209 B` | `4,855 B` | **`-75.10%`** | Manual exception on PYUSD only (breaks on Paxos's own `USDG`) |
| **BONK** | Blue-Chip SPL Control | **`LIMIT` (`37/100`)** | `0 bps` | `7/100` (`0` dangers) | `0` | **`987 B`** | **`2,558,779 B`** | **`-99.96%`** | **Context-Window Blowup:** RC full JSON is `2.56 MB` (`~640K` LLM tokens; `1,750 ms`) |

*Honest Latency Trade-off:* RugCheck serves pre-indexed cached `/report/summary` responses in `206–243 ms` (`215–1,750 ms` for full `/report`), whereas SolScope performs fresh live uncached public-RPC inspection in `2,258–2,967 ms` (`<1s` with dedicated head-slot RPC like FluxRPC) specifically so active Token-2022 epoch transitions (`WHOOPZEE`, `BERN`) are never missed by stale indexer caches.

---

## 7. v2.3.3 Release Verification Delta (`2026-12-29`)

- **Test Suite:** `721 / 721 PASS` (`0 fail`, `0 skipped`; includes `test/v232.test.js` EXT-01..07 red-team regressions + `test/v233.test.js` 14 tests for EXT-08 Authority Custody Classification & Multisig→EOA Downgrade/Rotation alerts).
- **MCP Compact Brief Parity (`node bin/solscope.js benchmark --json`):** `97.02%–97.39%` (`97.20%` aggregate, `191,425 B -> 5,360 B`) across all 5 offline fixtures.
- **Release-Truth Gate (`npm run verify:truth`):** `49 / 49 PASS` (`0 warnings`, `0 failed`).
