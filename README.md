# SolScope — Zero-API-Key Solana Token Risk, Token-2022 TLV & Slippage Inspector

**SolScope** is a lightweight, zero-dependency, zero-API-key developer CLI and dark-mode web dashboard for inspecting any Solana mainnet SPL Token or Token-2022 mint in ~1 second — and, since v0.2.0, for gating CI on what it finds.

Built for **Superteam Vietnam — Build Station: Winter Challenge** (`Dec 2026 – Jan 2027`).

## What's New in v0.2.0

| Feature | What it does |
|---|---|
| **Complete Token-2022 TLV decoding** | Adds `GroupPointer`, `TokenGroup`, `GroupMemberPointer`, `TokenGroupMember`, `ConfidentialMintBurn` (196B), full `InterestBearingConfig` (52B) and **`ScaledUiAmount` (56B)** — the extension behind tokenized equities. Every `u64`/`i64` is serialized as a string. |
| **Program inspector** | Decodes `BPFLoaderUpgradeable` `Program` / `ProgramData` accounts: loader, last deploy slot, upgrade authority, `IMMUTABLE` vs `UPGRADEABLE`. Runs automatically on any live `TransferHook` program. |
| **3 new risk factors** | `t22-transfer-hook-upgradeable` (+12), `t22-transfer-hook-immutable` (info), `t22-scaled-ui-amount` (+10 live authority / +4 fixed multiplier ≠ 1). |
| **CI policy gate** | `--max-risk`, `--fail-on`, `--policy file.json` → exit code `2` on failure. Reporters: `--md` (PR comment) and `--sarif` (GitHub Code Scanning, SARIF 2.1.0). |
| **Snapshot diff** | `solscope diff before.json after.json` (or `--live`) flags newly enabled authorities, fee hikes, pauses, liquidity drops ≥ 20%, risk +10, $1K slippage +100 bps. |
| **Compare & batch** | `solscope compare A B`, `solscope batch M1,M2,...` (max 10 mints, 3 at a time). |
| **Hardened HTTP API + UI** | New `/api/compare`, `/api/batch`, `/api/program`, `/api/policy`; 3-mode tab bar, hook/ScaledUiAmount badges, Copy Markdown, Download JSON. |

Everything from v0.1.0 still works unchanged: `solscope <MINT>`, `--json`, `--rpc`, `--no-quotes`, `--presets`, `/api/health`, `/api/presets`, `/api/inspect`. JSON output only gained fields (`toolVersion`, `transferHookProgram`, `mint.address`, `mint.extensionSummary.scaledUiAmount`).

Two deliberate behaviour changes, both for safety:

- **HTTP routes reject a client-supplied `rpc` parameter with `400`** (SSRF). Set `SOLANA_RPC_URL` on the server instead. The CLI `--rpc` flag is unaffected.
- **The CLI rejects unknown flags** (exit `1`) so a typo like `--max-rsik 40` can never silently disable a gate.

## Quickstart (Node.js >= 20, Zero `npm install` Needed)

```bash
# Inspect (default command — identical to v0.1.0)
node bin/solscope.js RAY
node bin/solscope.js EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v --json

# Gate: exit 0 = pass, 2 = policy failed, 1 = usage/runtime error
node bin/solscope.js PYUSD --max-risk 40 --fail-on t22-permanent-delegate
node bin/solscope.js BERN --policy solscope.policy.json --md        # PR-ready Markdown
node bin/solscope.js BERN --policy solscope.policy.json --sarif > solscope.sarif

# Compare, batch, program
node bin/solscope.js compare USDC PYUSD --md
node bin/solscope.js batch RAY,JUP,BONK --policy solscope.policy.json
node bin/solscope.js program TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb

# Regression diff (offline on two snapshots, or against a live re-inspection)
node bin/solscope.js RAY --json > before.json
node bin/solscope.js diff before.json --live --fail-on-regression

# Dashboard (default http://127.0.0.1:8797) and tests
node src/server.js
npm test                      # 62 offline tests, no network
node test/mainnet-smoke.test.js
```

`--fail-on` takes the kebab-case factor IDs listed by `solscope --help`; `T22_PERMANENT_DELEGATE` and `t22-permanent-delegate` are equivalent, and `t22-*` style wildcards match any active factor.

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
  "requireRevokedMint": false,
  "requireRevokedFreeze": false,
  "requireImmutableTransferHook": true
}
```

| Rule | Fails when |
|---|---|
| `maxRiskScore` | risk score is above the limit |
| `failOnFlags` | a listed risk factor is present |
| `denyExtensions` | a listed Token-2022 extension is on the mint (case-insensitive) |
| `maxTransferFeeBps` | the active transfer fee is above the limit |
| `maxSlippageBps1k` | the $1,000 round trip (live Jupiter quote, else the x·y=k model) costs more — or cannot be estimated at all |
| `minLiquidityUsd` | total DEX liquidity is below the limit |
| `maxTop10Pct` | top-10 holders own more than the limit (reported as *skipped* when holder data is unavailable, e.g. wrapped SOL) |
| `requireRevokedMint` / `requireRevokedFreeze` | the authority is still set |
| `requireImmutableTransferHook` | the mint has a transfer hook whose program is upgradeable or could not be verified |

Unknown keys (and `__proto__` / `constructor` / `prototype`) are ignored; a wrong type or out-of-range value is an error. The starter policy is strict by design — regulated Token-2022 stablecoins such as PYUSD fail it on `t22-permanent-delegate`.

## GitHub Actions (SARIF upload)

```yaml
jobs:
  solscope:
    runs-on: ubuntu-latest
    permissions: { security-events: write, contents: read }
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 20 }
      - run: node bin/solscope.js "$MINT" --policy solscope.policy.json --sarif > solscope.sarif
        env: { MINT: "${{ vars.TOKEN_MINT }}" }
      - if: always()
        uses: github/codeql-action/upload-sarif@v3
        with: { sarif_file: solscope.sarif }
```

The `run` step exits `2` when the policy fails, failing the job; `if: always()` still uploads the findings.

## HTTP API

| Route | Notes |
|---|---|
| `GET /api/health`, `GET /api/presets`, `GET /api/inspect?mint=&quotes=&fresh=` | unchanged (`version` is now `0.2.0`) |
| `GET /api/compare?a=&b=&quotes=1\|0` | `{ a, b, comparison }` |
| `POST /api/batch` | `{ mints: string[1..10], quotes?, policy? }` — body ≤ 16 KB |
| `GET /api/program?id=` | loader + upgrade authority |
| `POST /api/policy` | `{ report, policy }` (offline, zero RPC calls) or `{ mint, policy }`; optional `format: "md" \| "sarif"` — body ≤ 256 KB |

Security: Base58 validation on every mint/program parameter (`400`), streaming body caps (`413`), `application/json` required on POST (`415`), no client-controlled RPC URL, static files confined to `public/` and served with a strict Content-Security-Policy, and a UI that never parses API data as HTML.

## What SolScope Inspects (100% Live Mainnet, $0 Cost)

1. **Raw-byte SPL & Token-2022 decoding** — `getAccountInfo` with multi-RPC failover (`publicnode.com` + `api.mainnet-beta.solana.com` + optional `SOLANA_RPC_URL`); exact `u64` supply via `BigInt`; authorities; all mint-level TLV extensions.
2. **3-tier holder concentration** — direct RPC `getTokenLargestAccounts`, falling back to RugCheck or Jupiter audit data, always tagged with its source.
3. **Multi-size slippage (`$100`, `$1,000`, `$10,000`)** — constant-product model side-by-side with live Jupiter round-trip quotes.
4. **Transparent 0–100 execution risk score** — deterministic, itemized, 30 documented factor IDs.

## Architecture

```
├── bin/solscope.js          # CLI: inspect | compare | batch | program | diff
├── solscope.policy.json     # Starter CI policy
├── src/
│   ├── cli-args.js          # Pure argument parser
│   ├── mint-decoder.js      # 82B SPL + Token-2022 TLV binary parser
│   ├── program-inspector.js # BPFLoaderUpgradeable Program / ProgramData decoder
│   ├── risk-engine.js       # 0-100 risk score + factor catalog
│   ├── policy-engine.js     # Policy gate, Markdown + SARIF 2.1.0 reporters
│   ├── diff-engine.js       # Snapshot regression diff
│   ├── compare-engine.js    # Side-by-side compare + bounded batch runner
│   ├── report-utils.js      # Defensive report accessors, Markdown escaping
│   ├── inspector.js         # Inspection orchestrator + bounded 30s cache
│   ├── server.js            # Hardened HTTP server + JSON API
│   ├── rpc-client.js, market-client.js, slippage.js, bigint-math.js, base58.js, presets.js, version.js
├── public/                  # Dark-mode Web UI (index.html, styles.css, app.js)
└── test/                    # unit.test.js (v0.1.0), v02.test.js (offline), mainnet-smoke.test.js (live)
```

## Built-in Mainnet Presets

| Symbol | Standard | Why It's Interesting to Inspect |
|---|---|---|
| `SOL` | SPL Token (82B) | Native Wrapped SOL (`supply=0` on mint account edge case) |
| `USDC` | SPL Token (82B) | Regulated stablecoin with active Circle mint & freeze authorities |
| `RAY` | SPL Token (82B) | Revoked authorities, deep Raydium CLMM/AMM pools |
| `JUP` | SPL Token (82B) | Aggregator governance token with large DAO/vesting vaults |
| `BONK` | SPL Token (82B) | Massive 5-decimal supply (`BigInt` precision stress test) |
| `PYUSD` | **Token-2022 (866B)** | 8 live TLV extensions (`PermanentDelegate`, `TransferFeeConfig`, `TokenMetadata`, etc.) |
| `BERN` | **Token-2022 (278B)** | Live `420 bps` (4.20%) `TransferFeeConfig` causing ~22% round-trip cost at `$10K` |

## License

MIT
