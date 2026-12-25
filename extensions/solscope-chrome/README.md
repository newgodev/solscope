# SolScope Chrome / Brave Extension (Manifest V3)

Zero-dependency, zero-API-key Solana pre-execution firewall overlay powered by the exact frozen `docs/live-core.js` engine (`SolScope v2.0.0`).

## Features
- **Auto-overlay on 6 Solana venues**: DexScreener, Pump.fun, Birdeye, Solscan, GMGN, and Jupiter.
- **Shadow-DOM isolated & zero `innerHTML`**: Zero CSS bleed, zero DOM XSS sinks, strict MV3 CSP (`script-src 'self'; object-src 'none'`).
- **Local Pre-Sign Transaction Firewall**: Paste any raw unsigned Base64 Solana transaction in the toolbar popup to run full `DRN-001..014` wire decoding + Agent Policy Gate 100% locally.

## Load Unpacked in Chrome / Brave / Edge (30 seconds)
1. Open `chrome://extensions` (or `brave://extensions` / `edge://extensions`).
2. Enable **Developer mode** (top right).
3. Click **Load unpacked** and select `extensions/solscope-chrome/`.
4. Open any Solana token page on DexScreener, Pump.fun, Birdeye, Solscan, or GMGN — the floating **SolScope** pill appears in the bottom-right corner automatically.
