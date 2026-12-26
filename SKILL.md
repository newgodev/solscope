---
name: solscope-solana-guardrail
description: Zero-dependency Solana SPL/Token-2022 risk scanner, 16-rule 5-state signal engine, Launchpad Radar, wash-volume detector, and LazorKit AI-agent wallet guardrail via token-frugal MCP (`solscope mcp`). Supports zero-API-key mode + optional Solscan Pro API v2 hybrid enrichment.
---

# SolScope v2.3.1 — Token-Frugal Solana Token, Solscan Hybrid Signals & LazorKit Agent Guardrail Skill

Use `solscope` whenever an AI coding agent, trading bot, or LazorKit smart-wallet session key needs to verify whether a Solana token mint or program is safe before executing a transaction, or to screen newly listed launchpad tokens.

## Why Token-Frugal MCP?

- **96.84%–97.23% (97.03% aggregate) fewer context tokens:** `solscope_check_token` defaults to `detail: "brief"` (~208–309 tokens, including 5-state signal counts `sig`, MCP `2025-03-26` `readOnlyHint: true` annotations) instead of dumping raw RPC / DexScreener / holder arrays (~7,000–10,500 tokens).
- **1-call batch & launchpad radar:** `solscope_batch_guard` screens up to 10 mints in one call; `solscope_scan_tokens` screens newest Pump.fun / Raydium LaunchLab / Meteora tokens with 9-rule signal triage.
- **Zero npm dependencies, zero API keys required:** Decodes Token-2022 TLV bytes and Ed25519 1-hop PDAs locally; optionally set `SOLSCAN_API_KEY` server-side to unlock Top-5 trader share, 1h deduplicated swaps, CEX/DEX holder tags, `funded_by` insider clusters, and 1D/7D/30D trends.

## Quick MCP Setup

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

## Recommended Workflow for Autonomous Agents

1. **Discover & Triage (Optional):** Call `solscope_scan_tokens({ platform: "pumpfun", minLiquidity: 5000, minVolume24h: 10000, limit: 10 })`.
2. **Pre-flight Guardrail:** Call `solscope_lazorkit_guard({ mint, amountUsd, action: "swap", preset: "agent-wallet" })`.
3. **Enforce Deterministic Verdict:**
   - `decision === "ALLOW"` -> proceed within `recommendedSessionPolicy.maxAmountUsd` and `maxSlippageBps`.
   - `decision === "LIMIT"` -> clamp trade size to `maxSafeTradeUsd` or escalate to human approval.
   - `decision === "BLOCK"` -> refuse transaction immediately and surface `hardBlockReasons`.
4. **Only escalate to `detail: "full"`** if a user explicitly asks for raw holder breakdowns, 16-rule signal evidence, or pool-by-pool forensics.

## Full 10-Tool MCP Suite (v2.3.1)
- `solscope_check_token` (alias `solscope_inspect_token`): Token-2022 TLV + 16-rule 5-state signals + exit slippage
- `solscope_lazorkit_guard`: Advisory `ALLOW`/`LIMIT`/`BLOCK` trade guardrail
- `solscope_check_program`: BPF Upgradeable Loader mutability & authority check
- `solscope_batch_guard`: Multi-mint screening (supports `mock: true`)
- `solscope_scan_tokens`: Launchpad new-token screening (Solscan + DexScreener fallback)
- `solscope_wallet_clusters`: On-chain + CSV wallet-cluster Sybil & follower-outcome audit
- `solscope_inspect_tx`: Pre-sign Legacy & v0 transaction drainer firewall + advisory Agent Policy Gate
- `solscope_research_brief`: Cited Facts vs Inference AI analyst brief
- `solscope_audit_bundle`: 5-layer SHA-256 hash-linked cross-layer audit bundle
- `solscope_radar`: Live Solscan Pro API v2 Level 2 trending cabal + Token-2022 tax radar (plus optional Birdeye cross-source checks when `BIRDEYE_API_KEY` is configured)
