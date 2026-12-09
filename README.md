# SolScope — Zero-API-Key Solana Token Risk, Token-2022 TLV & Slippage Inspector

**SolScope** is a lightweight, zero-dependency, zero-API-key developer CLI and dark-mode web dashboard for inspecting any Solana mainnet SPL Token or Token-2022 mint in ~1 second.

Built for **Superteam Vietnam — Build Station: Winter Challenge** (`Dec 2026 – Jan 2027`).

## What SolScope Inspects (100% Live Mainnet, $0 Cost)

1. **Direct Raw-Byte SPL & Token-2022 Decoding (Zero SDK Bloat)**
   - Queries Solana Mainnet RPC (`getAccountInfo` base64) with automatic multi-RPC failover (`publicnode.com` + `api.mainnet-beta.solana.com` + optional `SOLANA_RPC_URL`).
   - Decodes exact 64-bit `u64` supply with `BigInt` (zero IEEE-754 float precision loss), decimals, `mintAuthority`, `freezeAuthority`, and **Token-2022 TLV extensions** (`TransferFeeConfig`, `PermanentDelegate`, `MintCloseAuthority`, `ConfidentialTransferMint`, `TransferHook`, `DefaultAccountState`, `NonTransferable`, `Pausable`, `MetadataPointer`, `TokenMetadata`).
2. **3-Tier Provenance-Tagged Holder Concentration**
   - Tries direct RPC `getTokenLargestAccounts` first (works immediately with any private/local `SOLANA_RPC_URL` such as Helius, Triton, or Lantern).
   - Gracefully falls back when public RPCs throttle (`429`) or block (`-32602`) `getTokenLargestAccounts` — recomputing exact `BigInt` percentages against live on-chain `mint.supply` using RugCheck indexed top-20 holders or Jupiter Tokens v2 audit summaries, always tagging the exact data source.
3. **Multi-Size Slippage & Round-Trip Cost Estimator (`$100`, `$1,000`, `$10,000`)**
   - Compares an analytical **Constant-Product AMM (`x·y=k`) model** (incorporating top-pool USD depth, Raydium v3 LP fee tier, and 2× Token-2022 transfer fee) side-by-side against **Live Jupiter Lite Mainnet Round-Trip Quotes** (`USDC -> Token -> USDC`, or `SOL -> USDC -> SOL` for USDC).
4. **Transparent 0–100 Execution Risk Score**
   - Deterministic, itemized rule-by-rule risk breakdown with zero black-box magic numbers.

## Quickstart (Node.js >= 20, Zero `npm install` Needed)

```bash
# 1. Inspect any Solana mainnet preset or mint address from the CLI
node bin/solscope.js RAY
node bin/solscope.js PYUSD
node bin/solscope.js BERN
node bin/solscope.js EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v --json

# Optional: pass your own RPC for direct getTokenLargestAccounts
SOLANA_RPC_URL="https://your-rpc.example" node bin/solscope.js RAY

# 2. Launch the Dark-Mode Web Dashboard (default: http://127.0.0.1:8797)
node src/server.js

# 3. Run unit tests & live Solana mainnet smoke tests
node --test test/unit.test.js
node test/mainnet-smoke.test.js
```

## Architecture

```
solscope-build-station/
├── bin/solscope.js          # ANSI terminal CLI (--json, --rpc, --no-quotes, --presets)
├── src/
│   ├── base58.js            # Pure-JS Base58 codec & 32-byte Solana pubkey validator
│   ├── bigint-math.js       # Exact u64 BigInt decimal, share %, and round-trip bps math
│   ├── mint-decoder.js      # Raw 82B SPL + 165B+ Token-2022 TLV binary parser
│   ├── rpc-client.js        # Multi-RPC failover + 429 Retry-After handling
│   ├── market-client.js     # DexScreener, Raydium v3, Jupiter Lite v1/v2, RugCheck
│   ├── slippage.js          # Constant-Product (x*y=k) vs Live Jupiter Round-Trip engine
│   ├── risk-engine.js       # Deterministic 0-100 Execution Risk Score & rule flags
│   ├── inspector.js         # Concurrent inspection orchestrator + 30s cache
│   ├── presets.js           # Verified mainnet presets (SOL, USDC, RAY, JUP, BONK, PYUSD, BERN)
│   └── server.js            # Zero-dependency local HTTP server + JSON API
├── public/                  # Dark-mode Web UI (index.html, styles.css, app.js)
├── test/                    # Unit tests + live mainnet smoke suite
├── LEARNINGS.md             # Real engineering hurdles & takeaways from mainnet testing
└── RACE_UPDATE_1_KIT.md     # 90–110s demo script, subtitles (.srt), and X post kit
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
