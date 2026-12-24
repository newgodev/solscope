# SolScope Engineering Learnings — Build Station: Winter Challenge (Race Update #1)

These are **real, empirically observed technical hurdles** encountered while building and live-testing **SolScope** against Solana Mainnet with zero paid API keys. Every measurement below was reproduced directly from live mainnet RPC and DEX responses.

---

## Hurdle #1: Asymmetric Public RPC Restrictions (`getTokenLargestAccounts` 429 & `-32602`)

### Where I Got Stuck
My initial architecture assumed any free public Solana RPC endpoint could run both `getAccountInfo` (to decode the mint) and `getTokenLargestAccounts` (to calculate top-10 holder concentration). When I ran live probes across 15 commonly listed public Solana RPCs:

- Most legacy "free" endpoints (Ankr, dRPC, SolanaTracker, OnFinality, Alchemy demo, Helius demo) now return `401`, `403`, or `429` without an API key.
- `https://solana-rpc.publicnode.com` answered `getAccountInfo` in **212ms (`200 OK`)**, yet immediately blocked `getTokenLargestAccounts` with **`HTTP 403 / JSON-RPC -32602: Request blocked`**.
- `https://api.mainnet-beta.solana.com` answered `getAccountInfo` in **258ms**, yet globally rate-limited `getTokenLargestAccounts` with **`HTTP 429: Too many requests for a specific RPC call` (`Retry-After: 10`)** across every mint tested (`USDC`, `RAY`, `JUP`, `BONK`, `PYUSD`), because scanning token account indices is an expensive secondary-index query for shared nodes.

### What Helped Me Move Forward
Instead of faking holder data or forcing users to sign up for paid RPC keys before even trying the tool, I split the data plane into a **3-tier provenance-tagged pipeline** (`src/rpc-client.js` + `src/inspector.js`):

1. **Tier 1 (Direct RPC First):** Skip known-blocked public endpoints for `getTokenLargestAccounts`, honor `SOLANA_RPC_URL` (so builders using Helius, Triton, FluxRPC, or a local Lantern node get live RPC scans automatically), and fail fast on long `Retry-After` headers so the UI never hangs.
2. **Tier 2 (RugCheck Indexed Top-20 + Exact On-Chain `BigInt` Re-Computation):** When public RPC rejects `getTokenLargestAccounts`, fetch RugCheck's indexed top-20 token accounts and **recompute exact percentage shares using `BigInt` against our freshly fetched on-chain `mint.supply`**, preserving cryptographic supply truth.
3. **Tier 3 (Jupiter Tokens v2 Audit Summary):** For mega-stablecoins (`USDC`, `PYUSD`) where RugCheck omits top-holder arrays, fall back to Jupiter Tokens v2 `audit.topHoldersPercentage` — and **explicitly display the data provenance badge** in both the CLI and Web UI so users always know whether a number came from live RPC or an indexed fallback.

### Takeaway for Other Solana Builders
> Never test your RPC failover pool with `getHealth` or `getAccountInfo` alone. Public Solana RPCs enforce **per-method policies** — secondary-index methods (`getTokenLargestAccounts`, `getProgramAccounts`) fail completely on nodes where single-account reads succeed in 200ms. Always design per-method routing and explicit provenance badges.

---

## Hurdle #2: Token-2022 TLV Binary Offsets, `BigInt` Supply Precision, and the WSOL `supply = 0` Trap

### Where I Got Stuck
To keep SolScope zero-dependency and fast, I wrote a raw binary decoder (`src/mint-decoder.js`) directly over `getAccountInfo(..., { encoding: "base64" })`. Three real mainnet edge cases immediately surfaced:

1. **Token-2022 Padding Gap (`82 -> 165 -> 166`):** A classic SPL Token mint is `82 bytes`. However, a Token-2022 mint with extensions does **not** begin its TLV records at byte `82`! Because SPL Token-2022 aligns mints with the 165-byte `Account` struct to prevent type confusion, bytes `82..164` are zero-padded, byte `165` holds `AccountType` (`1 = Mint`), and TLV extensions (`u16 typeId`, `u16 length`, `payload`) begin at byte **`166`**. Live mainnet verification confirmed `PYUSD` is **866 bytes** with **8 TLV extensions** (`MintCloseAuthority`, `PermanentDelegate`, `TransferFeeConfig`, `ConfidentialTransferMint`, `ConfidentialTransferFeeConfig`, `TransferHook`, `MetadataPointer`, `TokenMetadata`), while `BERN` is **278 bytes** with an epoch-aware `TransferFeeConfig` (**`269 bps` ACTIVE** since epoch 698; `420 bps` was its prior-epoch schedule).
2. **IEEE-754 Precision Loss on 64-Bit Supplies:** Solana token supplies are unsigned 64-bit integers (`u64`, up to `1.84 × 10^19`), far above JavaScript's `Number.MAX_SAFE_INTEGER` (`9.007 × 10^15`). Parsing large supplies (e.g., `BONK` or 9-decimal tokens) with `Number()` silently rounds off low-order digits. Moving all supply formatting, top-10 share division, and round-trip basis-point math to `BigInt` (`src/bigint-math.js`) eliminated precision drift completely (tested up to `u64::MAX = 18446744073709551615n`).
3. **Wrapped SOL (`So11111111111111111111111111111111111111112`) Stores `supply = 0`:** Querying WSOL on mainnet returns `len = 82`, `decimals = 9`, **`supply = 0n`**, because WSOL balances are backed dynamically by native SOL lamports inside each `isNative` token account. Naive holder-share scripts divide by `mint.supply` and explode with `NaN` or `RangeError: Division by zero`. Explicitly detecting WSOL (`isNativeWrappedSol`) keeps the pipeline crash-free.

### Takeaway for Other Solana Builders
> Decoding SPL and Token-2022 raw bytes yourself takes ~150 lines of code and reveals critical trading risks (like `PermanentDelegate` or an epoch-aware `2.69%` `TransferFeeConfig`) that basic `jsonParsed` or DEX-only UIs often hide. Always test your token parser against **four archetypes**: a standard SPL token (`RAY`), a large-supply token (`BONK`), a Token-2022 mint with extensions (`PYUSD` / `BERN`), and `WSOL` (`supply = 0`).

---

## Hurdle #3: Why Constant-Product (`x·y=k`) Slippage Fails on Solana CLMMs — Yet Nails Token-2022 Taxed Pools

### Where I Got Stuck
At first, I modeled trade slippage solely using single-pool constant-product AMM math (`x · y = k`) derived from DexScreener's deepest pool liquidity. When I cross-checked those estimates against **live executable round-trip quotes** from Jupiter's public Lite Quote API (`https://lite-api.jup.ag/swap/v1/quote` — zero API key!), the divergence was eye-opening:

| Token | Top Pool / Total Liq | `$10,000` Constant-Product Model (`x·y=k`) | `$10,000` Live Jupiter Mainnet Round-Trip | Why They Differ |
|---|---:|---:|---:|---|
| **PYUSD** | `$43.30M` total | `75.02 bps` | **`2.01 bps`** (`$2.01`) | Concentrated liquidity (`Whirlpool` + `Raydium CLMM` + `Deriverse`) packs depth tightly around `$1.00`, beating `x·y=k` by **37×**! |
| **USDC** | `$4.00M` (SOL pairs) | `278.83 bps` | **`2.85 bps`** (`$2.85`) | Multi-hop routing across CLMMs & prop AMMs eliminates single-pool constant-product drag. |
| **RAY** | `$11.45M` total | `124.11 bps` | **`43.94 bps`** (`$43.94`) | Jupiter splits across `BisonFi` + `Raydium CLMM` (~2.8× tighter than constant-product). |
| **BERN** | `$238.69K` total (`269 bps` active T22 fee; `420 bps` prior epoch) | **`2128.50 bps`** (`21.29%`) | **`2200.66 bps`** (`22.01%`) | **Token-2022 transfer fee hits TWICE** (buy + sell) + thin pool impact — our augmented model predicted real execution within **`0.72%`**! |

### What Helped Me Move Forward
Instead of hiding one model behind the other, SolScope displays **both side-by-side** across `$100`, `$1,000`, and `$10,000` — plus a **Live vs Model Delta** column and the actual executable Jupiter route hops. Traders immediately see *when* concentrated liquidity is doing the heavy lifting and *when* a hidden Token-2022 transfer tax or thin pool will wreck their exit.

I also caught a practical operational bug during rapid smoke testing: hitting Jupiter Tokens v2 repeatedly in a 5-second burst caused transient HTTP `429` drops that momentarily fell back to single-pool DexScreener FDV (`$154M` vs `$692M` on PYUSD). Adding bounded `429` retry backoff (`src/market-client.js`) plus an exact **on-chain FDV fallback (`supplyExact × priceUsd`)** eliminated stale market-cap glitches.

---

## Honest Reflection & What's Next (Race Update #2 Plan)

Building SolScope from scratch to live mainnet verification taught me three honest lessons about where the MVP still has gaps:

1. **Holder Concentration Context:** High top-10 concentration on `RAY` (`77.88%`) or `JUP` (`64.70%`) looks scary in raw numbers, yet many of those top wallets are protocol staking vaults, DAO treasuries, or CEX custody wallets — not rogue whales. In Race Update #2, I want to label known PDA/program-owned vaults (`owner` is off-curve Ed25519!) directly via `getMultipleAccounts` so SolScope separates **circulating whale concentration** from **locked protocol vaults**.
2. **LP Lock / Burn & Mint History:** Checking whether Raydium/Orca LP tokens are burned or locked in Streamflow/Meteora requires inspecting LP mint authorities and pool accounts on-chain — not yet covered in v0.1.
3. **Local / Low-Latency RPC Integration:** Superteam Vietnam has an upcoming workshop on running a local RPC with Lantern (`Dec 28`). Plugging a local/dedicated `SOLANA_RPC_URL` into SolScope will unlock sub-100ms direct `getTokenLargestAccounts` and PDA vault classification without touching public RPC rate limits.
