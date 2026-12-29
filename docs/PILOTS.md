# SolScope v2.3.3 — External Pilot Runs & Builder Feedback Log

**Purpose:** Track real external developer trials, honest disagreements, and changes shipped directly from outside feedback ahead of **Superteam Vietnam Build Station Demo Day (Jan 16, 2027)**. Every row below is dated, public, and unedited — zero synthetic testimonials.

> **Open 15-Second Pilot Call (Dec 28 – Jan 13):** Building a Solana AI agent, wallet, or launchpad? Run `npx -y solscope@2.3.3 WHOOPZEE` (or any mint you actually hold / trade) or reply on X ([@Solana_SolScope](https://x.com/Solana_SolScope)) / GitHub Issues with a mint or unsigned tx. We publish the exact SolScope vs. RugCheck output here — **including cases where SolScope is wrong or noisy**.

---

## 1. Live External Developer Pilot Runs (In Progress — Target: 3–5 Dated Runs by Jan 13)

| Date (UTC) | Builder / Handle | Target Tested (Mint or Tx) | RugCheck Verdict | SolScope v2.3.3 Verdict | Builder Feedback & Action Taken |
|---|---|---|---|---|---|
| *Open* | *Awaiting confirmed live runs from STVN cohort & external devs* | — | — | — | *Logged verbatim as runs complete; honest status: 0 completed end-to-end external integrations yet.* |

---

## 2. Verified Cohort Architecture Exchanges & Cross-Checks (Dec 27 – Dec 28, 2026)

These are real two-way technical exchanges with other Solana builders — listed separately from completed pilot integrations so we never inflate traction claims:

| Date (UTC) | Builder / Project | Technical Exchange & Concrete Outcome | Public Proof |
|---|---|---|---|
| `2026-12-27` | **Nikita Zhou** (`nicky-ru/carapace`, STVN Cohort) | Cross-checked Backed RWA `SPYx` (`XsoCS1Tf...DF2W`) through SolScope's Token-2022 Offset-166 decoder (`29/100 LIMIT`, pinned Backed issuer authority, `0 bps` fee) against Carapace's `BLOCK_RISK 100/100`; reported 2 live QA bugs on `carapace-one.vercel.app`. Agreed to run mutual cross-checks once Carapace's next build lands. | [nicky-ru/carapace#64](https://github.com/nicky-ru/carapace/issues/64#issuecomment-8121151807) |
| `2026-12-28` | **ShanX** (`GhostAI / Elf 1`, STVN Cohort) | Discussed placing SolScope's deterministic `6–8ms`, `0-LLM-token` pre-sign wire & Token-2022 check inside Elf 1's human confirmation gate rather than consuming a 1.7B model's context window. Pending Elf 1's internal eval harness share for live benchmarking. | STVN Cohort Group + DM |
| `2026-12-28` | **Selassie GH** (`CredLayer`, STVN Cohort) | Exchanged Solana Sybil-clustering false-positive defenses (2-hop CEX/bridge exclusion, Streamflow vesting escrow PDAs, explicit unresolved coverage). Invited honest feedback on `npx -y solscope@2.3.3 WHOOPZEE`. | STVN Cohort Group |
| `2026-12-29` | **Dennis Yao** (`@DennisYao0306`, External Solana/EVM Security & Latency Trader) | Public two-thread technical exchange on X: (1) validated tail-latency advantage of `6–8ms` local decoding over `200ms–1.7s` cloud APIs during volatility spikes, then audited our `npx -y` supply-chain posture (asked for pinned version, npm↔commit hash, env/network scope, MCP permission boundary, and npm OIDC `--provenance` before running locally); (2) refined Token-2022 `PermanentDelegate` revocation mechanics (`SetAuthority` by current delegate only) and independently confirmed our core grading split (regulated stablecoin/RWA issuer controls vs anonymous memecoin delegates). **Action shipped same day:** pinned `solscope@2.3.3` + published exact `gitHead`/`sha512` integrity & runtime boundary matrix in `README.md`, and added `.github/workflows/publish-npm-provenance.yml`. | Public X Thread (`@DennisYao0306`) |

---

## 3. Open-Source Ecosystem Code Reviews & Bug Reports Contributed (`2026-12-27` – `2026-12-28`)

Every external outreach item below is grounded in live source-code verification (zero cold spam):

| Target Repo | Contribution / Peer Note | URL |
|---|---|---|
| **Solana Foundation (`mosaic`)** | PR #142 code review on `transfer-hook.ts`: caught `{ commitment, ...config }` undefined override + default pubkey guard & null-hook 4-account layout alignment | [solana-foundation/mosaic#142](https://github.com/solana-foundation/mosaic/pull/142#issuecomment-8139601458) |
| **Helius (`core-ai`)** | PR #284 review: flagged `Number(bigint)` precision loss above `2^53 - 1` on Token-2022 `u64::MAX` `maximumFee` | [helius-labs/core-ai#284](https://github.com/helius-labs/core-ai/pull/284) |
| **Solana Foundation (`solana-dev-skill`)** | PR #106 review: Token-2022 withheld-fee vs spendable amount & epoch-aware fee note | [solana-foundation/solana-dev-skill#106](https://github.com/solana-foundation/solana-dev-skill/pull/106) |
| **Solana Foundation (`pay-kit`)** | Session Intent RFC #8: on-chain spending cap vs off-chain Token-2022/wire preflight boundary split | [solana-foundation/pay-kit#8](https://github.com/solana-foundation/pay-kit/issues/8#issuecomment-8121152112) |
| **LazorKit (`lazor-kit`)** | Show & Tell Discussion #153 sharing runnable Protocol v1 + v2 D13 guarded-agent example (`6/6 PASS`) | [lazor-kit#153](https://github.com/orgs/lazor-kit/discussions/153) |
| **Blanksite (`solshield`)** | Issue #33 bug report: positional `accounts[4]` TransferHook extra-meta bypass, tag 26 omission, and dropped `TransferHook.authority` | [Blanksite/solshield#33](https://github.com/Blanksite/solshield/issues/33) |
| **blixtrade (`solana-rug-checker`)** | Issue #4 review: mainnet `BERN`/`WHOOPZEE` fixtures, armed-later `transferFeeConfigAuthority`, and `BigInt` `maximumFee` | [blixtrade/solana-rug-checker#4](https://github.com/blixtrade/solana-rug-checker/issues/4#issuecomment-8139601159) |
| **SendAI (`solana-agent-kit`)** | Issue #682 v2 pre-sign plugin proposal backed by reproducible head-to-head benchmark vs RugCheck | [sendaifun/solana-agent-kit#682](https://github.com/sendaifun/solana-agent-kit/issues/682) |
| **OpenGuard (`openguard-solana`)** | Issue #1 wire-decoder parity exchange with Solana Foundation Grant M1 team | [alphonshhhomenicmtu/openguard-solana#1](https://github.com/alphonshhhomenicmtu/openguard-solana/issues/1) |
| **Awesome MCP Servers (`punkpeye`)** | PR #25163 under Security — passed all 3 automated CI checks (`has-glama`, `has-emoji`, `valid-name`) | [punkpeye/awesome-mcp-servers#25163](https://github.com/punkpeye/awesome-mcp-servers/pull/25163) |
| **Awesome Solana Trading Bots** | PR #4 CI-validated listing (`63 entries, 0 errors`) | [awesome-solana-trading-bots#4](https://github.com/aidenrichtwitter-glitch/awesome-solana-trading-bots/pull/4) |

---

## 4. What Changed Directly From External & Red-Team Reviews (`2026-12-27` – `2026-12-28`)

- **7 independent red-team findings closed (`EXT-01..07`):** Priced-pair DEX swap fair-value floor (`DRN-010`, extended via zero-RPC canonical-ATA resolution to Meteora DLMM & Jupiter plain `route`), 24h fail-closed reservation/commit accounting under signer throws & mid-flight kill switch, unified unpriced `1e18` outflow parity, non-SAFE state-changing instruction floors, bounded `O(n)` metadata sanitization, and fail-closed LP supply validation (`700 -> 707 -> 721 / 721 PASS`, incl. `EXT-08` Authority Custody & Multisig→EOA Downgrade alerts shipped directly from `@DennisYao0306` review).
- **External developer supply-chain hardening (`@DennisYao0306`, `2026-12-29`):** Pinned all `npx` / MCP install commands to `solscope@2.3.3`, documented exact npm `gitHead` + `sha512` tarball integrity, `SOLSCOPE_DISABLE_DOTENV=1` env/network scope, and read-only MCP boundary in `README.md`, and wired `.github/workflows/publish-npm-provenance.yml` (`npm publish --provenance`, refined on his follow-up catch to scope `id-token: write` strictly to the `publish` job, add `npm audit signatures` guidance, and document MCP host-log key hygiene).
- **Judge Demo Day polish (`11eb7fc`, `8d5508a`, `0cd8932`):** Added root `JUDGE.md` 90-second verification table, stripped secondary clutter in `?tour=judge` projector mode, lifted 1-line `npx`/`claude mcp add` above the fold, and verified Chrome Web Store `v2.3.2` live approval.