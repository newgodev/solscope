# SolScope Engineering Log (`v0.1.0 → v2.3.2`)

This log archives the detailed technical iteration history of **SolScope** so [README.md](../README.md) stays concise and immediately scannable for users and judges.

---

## `v2.3.2` (Dec 2026 — Honest Hardening, Fail-Closed Engine & Release-Truth Upgrade)
- **Full Audit Closure ([SECURITY_FIXES.md](../SECURITY_FIXES.md)):** Closed all 47 findings + 5 raw-thinking edge cases from the independent `v2.3.1` red-team audit:
  - **LP & Cluster Fail-Closed (`LP-01..10`):** Unknown LP safety never gets exempted as `ALLOW`; removed silent `2026-12-24` cache overrides over live RPC (`LP-02`); Streamflow init no longer equals non-cancelable lock (`LP-03`); cumulative Sybil-split closure catches non-uniform 34-wallet 64% splits (`LP-04`); 2-hop relay-funder graph catches shared upstream masters (`LP-05`); Birdeye wash-bot metrics wired into verdicts (`LP-08`); Solana-dalek canonical on-curve predicate unified across all classifiers (`LP-09`); strict pool layout discriminator/vault validation (`LP-10`).
  - **Transaction Firewall & Policy (`TX-01..10`):** Fixed `rawTxBase64` binding in reservation manager (`TX-01`), monotonic daily-cap clock (`TX-02`), amount-aware outflow escalation + CLI `exit 2` (`TX-03`), Raydium AMM v4 V2 tags `16`/`17` (`TX-04`), persistent latched kill switch (`TX-08`), cumulative split-SOL detection (`TX-10`), and explicit `UNSIGNED` integrity checksum labeling (`TX-07`).
  - **Token-2022 & Program Risk (`TR-01..09`):** Added `TokenMetadata.updateAuthority` & `MetadataPointer` liveness (`TR-01`/`TR-02`), pre-update interest rates (`TR-03`), pinned `jupSOL`/`INF` authorities (`TR-04`), canonical `ProgramData` PDA forwarding (`TR-05`), and strict mint/account/TLV byte-map validation (`TR-06..09`).
  - **Web, Chrome MV3 & MCP Surfaces (`SF-01..09`):** Fixed `?mint=SOLC`/`?mint=DEMO` TDZ boot crash (`SF-01`), MV3 cross-tab race & toolbar status badge (`SF-02`), single-URL decoy extraction (`SF-03`), zero-dep `.env` auto-loading (`SF-04`), full-mode MCP untrusted pool sanitization (`SF-05`), non-blocking PNG export (`SF-06`), readable mobile tour (`SF-07`), narrow `320px/380px` MV3 layout (`SF-08`), and runtime MCP JSON-RPC schema validation (`SF-09`).
- **Release-Truth & Collateral Overhaul (`LIVE-01`, `REL-01..09`):**
  - Rebuilt full-bleed 6-slide Obsidian pitch deck (`docs/deck.html` + `docs/deck.pdf` with `>=90%` verified page coverage).
  - Produced three 100% Pure-Code 2D `v2.3.2` videos with synthesized audio and burned-in captions (`docs/demo.mp4` 90s landscape, 35s vertical X trailer, 75s Race Update #1 video).
  - Published [SECURITY_FIXES.md](../SECURITY_FIXES.md), [BENCHMARKS.md](../BENCHMARKS.md), `docs/ENGINEERING_LOG.md`, and automated `scripts/release-truth.mjs` CI gate.
  - Packaged Chrome Web Store `v2.3.2` MV3 release replacing the stale `v2.2.0` store listing.

---

## `v2.3.1` (Dec 26, 2026 — Wave 1–4 Parity & Guarded Signer Middleware)
- Closed 13 P0 wire/policy/LP/decoder bypasses (`ALT_PROGRAM_ID_FORBIDDEN`, `ACCOUNT_LOADED_TWICE`, `BPF_LOADER_2`/`V4`/`VOTE`/`ALT` guards, multi-pool CLMM `<70%` dilution, Streamflow snake_case handling, `DefaultAccountState === 0` & `TokenMetadata` mint-mismatch guards).
- Added `createGuardedLazorKitSigner` client-side reservation middleware (`reserve -> sign -> commit/release`), batch SARIF 2.1.0 CI output, MCP `2025-03-26` negotiation + `readOnlyHint: true`, and `PAIR_TO_MINT_CACHE` in Chrome MV3.
- Expanded automated suite to `655 / 655` passing tests across 22 test files with byte-identical `docs/live-core.js` === `extensions/solscope-chrome/lib/live-core.js`.

---

## `v2.1.0 – v2.2.0` (Dec 26, 2026 — Persistent Chrome MV3 Side Panel)
- Shipped persistent Chrome MV3 Side Panel (`Alt+Shift+S`) with auto-sync across DexScreener, Birdeye, Pump.fun, Solscan, GMGN, and Jupiter, SVG risk gauge, plain-English bottom-line verdict, TLV explainers, and 1-click X/Telegram receipt copy.
- Hardened Obsidian Web/Mobile layout, Shadow-DOM isolation, and Safe/Drainer interactive demos (`602 / 602` tests).

---

## `v2.0.0` (Dec 26, 2026 — Single-Source Frozen Core & PWA)
- Consolidated core decoding, risk math, trade ticket, transaction firewall, and policy gate into single-source `src/core/` compiled via `scripts/build-live-core.mjs` for Node, Browser, and Chrome MV3 (`0` npm dependencies).
- Added Authority-Liveness Matrix (dormant Token-2022 sleepers, scheduled fee time-bombs, pinned regulated Backed xStocks & stablecoin issuers), multi-pool owner-aggregated LP checks, instruction-level DEX decoders (Jupiter v6, Raydium AMM v4/CLMM/CPMM, Orca Whirlpool, Meteora DLMM, PumpSwap), installable PWA manifest, and privacy policy (`600 / 600` tests).

---

## `v1.5.0 – v1.6.0` (Dec 25, 2026 — Adversarial Counter-Detection & Differential Fuzzing)
- Built deterministic 500-case seeded differential fuzzers across Legacy/v0 wires, Token-2022 TLV payloads, and Agent Policy Gate (`0` Node-vs-Browser mismatches).
- Added Zero-Thinking 1-Line `bottomLine` verdict, truncated SPL/Token-2022 instruction fail-closed guards, MCP `Content-Length` framing hardening, and `R-01..R-16` evasion closures (`400 → 445` tests).

---

## `v1.4.0 – v1.4.8` (Dec 24, 2026 — Solscan Pro v2, Unified Browser=CLI & Audit Bundles)
- Achieved Browser = CLI unified risk & Jupiter CLMM exit quotes, 12/12 tamper-evident wire replay suite, Token-2022 TLV Byte-Map X-Ray, Visual Tx Flow SVG, 5-layer SHA-256 `auditBundle` (MCP tool #9), 1200×630 Receipt Card, and 30s Judge Tour.
- Integrated Solscan Pro API v2 Level 2 endpoints, 2-hop CEX/bridge funder exclusion, 30D divergence SVG chart, live trending cabal radar (MCP tool #10), and memory-only BYOK verification (`210 → 365` tests).

---

## `v1.0.0 – v1.3.0` (Dec 23–24, 2026 — Full-Stack Zero-Backend Pre-Execution Firewall)
- Launched live zero-backend browser scanner (`docs/`), interactive SVG wallet-cluster graph, Legacy & v0 transaction drainer firewall (`DRN-001..014`), RFC-4180 CSV signal auditor, 3-second trade ticket, Build & Break tx sandbox, Birdeye hybrid client, and cited AI Research Analyst Brief (`169` tests).

---

## `v0.1.0 – v0.7.0` (Dec 9–23, 2026 — Zero-Dependency Foundation)
- Built raw binary SPL / Token-2022 decoder (`82 -> 165 -> 166` TLV offsets) with exact `BigInt` u64 supply math and `WSOL supply=0` handling.
- Added 3-tier provenance-tagged holder pipeline, constant-product vs live Jupiter CLMM slippage benchmarking, Ed25519 off-curve PDA classification, LP burn/lock verifier, GitHub Actions CI & SARIF 2.1.0 export, 16-rule 5-state signal engine, wallet-cluster graph, and compact MCP server.
