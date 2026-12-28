# SolScope v2.3.2 — 90-Second Judge Verification Guide

Zero signup. Zero wallet connection. Zero paid API keys. Every check below is reproducible live against Solana Mainnet or offline in Node.js `>=20`.

| Step | Time | Action (Click or Run) | Expected Verifiable Output |
|---|---|---|---|
| **1. Catch a Hidden 3% Tax** | 15s | Open [solanasolscope.com/?tour=judge](https://solanasolscope.com/?tour=judge) or run `npx -y solscope WHOOPZEE` | `BLOCK 100/100 CRITICAL` · raw Token-2022 TLV `300 bps` decoded at Offset 166 + `NO MAJOR-QUOTE EXIT ROUTE` (RugCheck public API returns `1/100`, `transferFee.pct = 0`) |
| **2. Verify Zero False BLOCK on Regulated Assets** | 15s | Open [solanasolscope.com/?mint=USDG](https://solanasolscope.com/?mint=USDG) (or `NVDAX`) | `LIMIT 30` · Paxos `PermanentDelegate` surfaced clearly as issuer-custody risk with `0 bps` fee (vs RugCheck `81/100 DANGER` false positive) |
| **3. Test Pre-Sign Transaction Firewall** | 20s | Open [solanasolscope.com/?tab=tx](https://solanasolscope.com/?tab=tx) and click `1. SetAuthority + Assign (BLOCK)` or `10. Daily Cap Exceeded (POLICY_DENY)` | `allowSign: false` locally in `6–8ms` (`0` network calls for raw Base64) + `12/12` SHA-256 tamper-evident replay |
| **4. 1-Line AI Agent MCP Setup** | 20s | Run `claude mcp add solscope -- npx -y solscope mcp` or inspect [Glama](https://glama.ai/mcp/servers/newgodev/solscope) / [Official MCP Registry](https://registry.modelcontextprotocol.io/v0.1/servers?search=solscope) | 10 read-only MCP tools live (`4.8/5` Glama TDQS); `BONK` compact brief is `987 B` vs RugCheck `2,558,779 B` (`-99.96%` context footprint) |
| **5. Verify Local Tests & Self-Audit** | 20s | `git clone https://github.com/newgodev/solscope && cd solscope && npm test && npm run verify:truth` | **`707 / 707 PASS`** (`0` fail, `0` runtime npm deps), **`49 / 49 PASS`** release truth (Node === Browser === Chrome MV3 byte-identical SHA-256) |

## Honest Scope & Enforcement Boundary
- **Advisory vs. Enforcement:** SolScope's decoder and MCP server return `advisoryOnly: true` verdicts. Enforcement happens when an agent or wallet wraps its signing path in `createGuardedLazorKitSigner` (or checks CLI exit code `2`) with exclusive key access, complemented by on-chain LazorKit session caps (`examples/lazorkit-guarded-agent/`).
- **Uncached RPC Latency Trade-Off:** RugCheck serves cached summaries in `206–243 ms`; SolScope runs fresh uncached public-RPC reads in `2,258–2,967 ms` (`<1s` on dedicated head-slot RPC) specifically so active Token-2022 epoch/fee-authority changes are never read from stale cache.
- **Full Receipts:** Benchmarks in [BENCHMARKS.md](BENCHMARKS.md) · Self-audit & red-team fixes (`47 + 5 + EXT-01..07`) in [SECURITY_FIXES.md](SECURITY_FIXES.md) · External developer exchanges & live pilot log in [docs/PILOTS.md](docs/PILOTS.md) · 6-slide PDF deck at [solanasolscope.com/deck.pdf](https://solanasolscope.com/deck.pdf).
