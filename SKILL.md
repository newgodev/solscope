---
name: solscope-solana-guardrail
description: Zero-dependency Solana SPL/Token-2022 risk scanner, wash-volume detector, and LazorKit AI-agent wallet guardrail via token-frugal MCP (`solscope mcp`). Use before any AI agent swaps, transfers, or lists a Solana token.
---

# SolScope — Token-Frugal Solana Token & LazorKit Agent Guardrail Skill

Use `solscope` whenever an AI coding agent, trading bot, or LazorKit smart-wallet session key needs to verify whether a Solana token mint or program is safe before executing a transaction or listing.

## Why Token-Frugal MCP?

- **~85–90% fewer context tokens:** `solscope_check_token` defaults to `detail: "brief"` (~180–230 tokens) instead of dumping raw RPC / DexScreener / holder arrays (~2,500+ tokens).
- **1-call batching:** `solscope_batch_guard` screens up to 10 mints in a single tool call.
- **Zero npm dependencies, zero API keys:** Decodes Token-2022 TLV bytes and Ed25519 1-hop PDAs locally with zero supply-chain bloat.

## Quick MCP Setup

```json
{
  "mcpServers": {
    "solscope": {
      "command": "node",
      "args": ["bin/solscope.js", "mcp"]
    }
  }
}
```

## Recommended Workflow for Autonomous Agents (LazorKit / Trading / Listing)

1. **Pre-flight Guardrail:** Call `solscope_lazorkit_guard({ mint, amountUsd, action: "swap", preset: "agent-wallet" })`.
2. **Enforce Deterministic Verdict:**
   - `decision === "ALLOW"` -> proceed within `recommendedSessionPolicy.maxAmountUsd` and `maxSlippageBps`.
   - `decision === "LIMIT"` -> clamp trade size to `maxSafeTradeUsd` or escalate to human approval.
   - `decision === "BLOCK"` -> refuse transaction immediately and surface `hardBlockReasons`.
3. **Only escalate to `detail: "full"`** if a user explicitly asks for raw holder breakdowns or pool-by-pool forensics.
