# SolScope Chrome / Brave Extension (Manifest V3 — v2.3.1)

Zero-dependency, zero-API-key Solana pre-execution firewall persistent Side Panel powered by the exact frozen `lib/live-core.js` engine (`SolScope v2.3.1`, byte-identical to `docs/live-core.js` and `src/core/`).

## Features
- **Persistent Right-Hand Side Panel (`Alt+Shift+S`)**: Stays docked beside active Solana tabs with 0ms tab-focus auto-sync, SVG circular risk gauge, plain-English Bottom Line, clickable Token-2022 TLV explainers, decoy-safe multi-address extraction, and 1-click Copy Receipt.
- **Closed Shadow-DOM Right-Edge Handle**: Zero CSS bleed, zero `innerHTML` / DOM XSS sinks, minimal `"permissions": ["sidePanel"]` only, strict MV3 CSP (`script-src 'self'; object-src 'none'`).
- **Local Pre-Sign Transaction Firewall (`Tx Guard` Tab)**: Inspect raw unsigned Base64 Solana transactions locally (`DRN-001..014`, fail-closed external transfer guard, Drainer & Zero-Outflow Safe Tx demos, SHA-256 digest copy).

## Load Unpacked in Chrome / Brave / Edge (30 seconds)
1. Open `chrome://extensions` (or `brave://extensions` / `edge://extensions`).
2. Enable **Developer mode** (top right).
3. Click **Load unpacked** and select `extensions/solscope-chrome/` (or the unzipped release archive `solscope-chrome-v2.3.1.zip`).
4. Click the SolScope toolbar icon or press **`Alt+Shift+S`** to open the persistent right-hand Side Panel. On supported Solana token pages, a compact right-edge status handle appears automatically.
