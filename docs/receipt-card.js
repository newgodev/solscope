// SolScope v1.4.2 — 1-Click Shareable 1200x630 Audit Receipt Card (pure code, zero dependencies).
// Classic script (no module syntax) exposing `globalThis.SolScopeReceipt`, so it loads before live-app.js in
// the browser AND runs inside Node `vm` for unit tests.
//   buildReceiptSvgString(ticketData) -> deterministic standalone SVG string (pure; no DOM access)
//   formatSocialShareText(ticketData) -> clean X / Telegram post with a ?mint= deep link
//   downloadReceiptSvg / downloadReceiptPng -> Blob downloads (PNG is rasterized on an offscreen canvas)
// DOM is only ever touched through document.createElement — markup-injection sinks are never used.
(function (root) {
  "use strict";

  var RECEIPT_WIDTH = 1200;
  var RECEIPT_HEIGHT = 630;
  var SITE_URL = "https://solanasolscope.com/";
  var SITE_LABEL = "solanasolscope.com";
  var TONES = Object.assign(Object.create(null), { ok: "#10b981", warn: "#f59e0b", danger: "#ef4444", unknown: "#9ca3af" });
  var VERDICT_TONE = Object.assign(Object.create(null), { ALLOW: "ok", SAFE: "ok", LIMIT: "warn", WARN: "warn", POLICY_WARN: "warn", BLOCK: "danger", DRAINER_BLOCK: "danger", POLICY_DENY: "danger", REJECTED: "danger" });
  var MONO = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
  var SANS = "Inter, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif";

  function esc(v) {
    return String(v === undefined || v === null ? "" : v)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;")
      // strip control + bidi-override characters so a spoofed token name cannot reorder receipt text
      .replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, "");
  }
  /** Unicode code-point-safe truncation so emoji / surrogate pairs are NEVER split into lone surrogates (BR-07). */
  function clip(v, max) {
    var cps = Array.from(String(v === undefined || v === null ? "" : v));
    return cps.length > max ? cps.slice(0, Math.max(1, max - 1)).join("") + "…" : cps.join("");
  }
  /** Greedy word wrap into at most `maxLines` lines of `maxChars` characters (last line is clipped). */
  function wrapText(text, maxChars, maxLines) {
    var words = String(text === undefined || text === null ? "" : text).split(/\s+/).filter(Boolean);
    var lines = [];
    var cur = "";
    for (var i = 0; i < words.length; i++) {
      var w = words[i];
      var next = cur ? cur + " " + w : w;
      if (next.length <= maxChars) { cur = next; continue; }
      if (cur) lines.push(cur);
      cur = w.length > maxChars ? clip(w, maxChars) : w;
      if (lines.length === maxLines) break;
    }
    if (cur && lines.length < maxLines) lines.push(cur);
    if (lines.length === maxLines && i < words.length) lines[maxLines - 1] = clip(lines[maxLines - 1] + " …", maxChars);
    return lines;
  }
  function toneOf(status) { return typeof status === "string" && Object.prototype.hasOwnProperty.call(TONES, status) ? status : "unknown"; }

  /** Pure-JS deterministic SHA-256 (FIPS 180-4) so every receipt PNG is cryptographically anchored even before Tab 4 bundle export. */
  var SHA_K = [
    0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
    0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
    0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
    0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
    0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
    0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
    0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
    0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2
  ];
  function utf8EncodeFallback(str) {
    var s = String(str), out = [];
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
        var d = s.charCodeAt(i + 1);
        if (d >= 0xdc00 && d <= 0xdfff) { c = 0x10000 + ((c - 0xd800) << 10) + (d - 0xdc00); i++; }
      }
      if (c >= 0xd800 && c <= 0xdfff) c = 0xfffd;
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
      else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
      else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 0x3f), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    }
    return new Uint8Array(out);
  }
  function sha256HexLocal(str) {
    if (root && root.SolScopeBundle && typeof root.SolScopeBundle.sha256Hex === "function") {
      return root.SolScopeBundle.sha256Hex(str);
    }
    var bytes = typeof TextEncoder !== "undefined" ? new TextEncoder().encode(String(str)) : utf8EncodeFallback(str);
    var bitLen = bytes.length * 8;
    var padLen = ((bytes.length + 9 + 63) >> 6) << 6;
    var buf = new Uint8Array(padLen);
    buf.set(bytes);
    buf[bytes.length] = 0x80;
    var dv = new DataView(buf.buffer);
    dv.setUint32(padLen - 8, Math.floor(bitLen / 4294967296), false);
    dv.setUint32(padLen - 4, bitLen >>> 0, false);
    var h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
    var h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
    var w = new Uint32Array(64);
    for (var o = 0; o < padLen; o += 64) {
      for (var i = 0; i < 16; i++) w[i] = dv.getUint32(o + i * 4, false);
      for (var i = 16; i < 64; i++) {
        var s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
        var s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
      }
      var a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
      for (var i = 0; i < 64; i++) {
        var S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
        var ch = (e & f) ^ (~e & g);
        var t1 = (h + S1 + ch + SHA_K[i] + w[i]) >>> 0;
        var S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
        var maj = (a & b) ^ (a & c) ^ (b & c);
        var t2 = (S0 + maj) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
      h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
    }
    return [h0, h1, h2, h3, h4, h5, h6, h7].map(function (v) { return v.toString(16).padStart(8, "0"); }).join("");
  }

  function computeReceiptSha256(t) {
    var payload = JSON.stringify({
      schema: "solscope.receipt.v1",
      kind: t.kind,
      symbol: t.symbol,
      name: t.name,
      mint: t.mint,
      slot: t.slot,
      utc: t.utc,
      modeLabel: t.modeLabel,
      verdict: t.verdict,
      riskScore: t.riskScore,
      riskTier: t.riskTier,
      cells: t.cells.map(function (c) { return [c.label, c.status, c.value, c.detail]; })
    });
    return sha256HexLocal(payload);
  }
  function isSymbolLike(s) { return /^[A-Za-z0-9_.$-]{1,16}$/.test(String(s || "")); }

  /** Deep link back to the live audit (never includes offline-fixture placeholder mints). */
  function buildShareUrl(ticketData) {
    var t = ticketData || {};
    if (t.kind === "tx") return SITE_URL + "?tab=tx";
    var mint = String(t.mint || "");
    if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(mint) && !t.isFixture) return SITE_URL + "?mint=" + encodeURIComponent(mint);
    if (t.isFixture) return SITE_URL + "?mint=SOLC";
    return SITE_URL;
  }

  function normalize(ticketData) {
    var t = ticketData || {};
    var cells = Array.isArray(t.cells)
      ? t.cells.filter(function (c) { return c && typeof c === "object"; }).slice(0, 4)
      : [];
    while (cells.length < 4) cells.push({ label: "—", value: "UNAVAILABLE", status: "unknown", detail: "" });
    var rawVerdict = String(t.verdict || "BLOCK").trim().toUpperCase();
    var verdict = Object.prototype.hasOwnProperty.call(VERDICT_TONE, rawVerdict) ? rawVerdict : "BLOCK";
    return {
      kind: t.kind === "tx" ? "tx" : "token",
      symbol: isSymbolLike(t.symbol) ? String(t.symbol) : clip(String(t.symbol || "TOKEN").replace(/[\x00-\x1F\x7F]/g, "").trim() || "TOKEN", 16),
      name: String(t.name || ""),
      mint: String(t.mint || ""),
      slot: t.slot === undefined || t.slot === null || t.slot === "" ? "n/a" : String(t.slot),
      utc: String(t.utc || ""),
      modeLabel: String(t.modeLabel || (t.isFixture ? "OFFLINE FIXTURE" : "LIVE MAINNET")),
      verdict: verdict,
      tone: VERDICT_TONE[verdict] || "danger",
      riskScore: typeof t.riskScore === "number" && isFinite(t.riskScore) ? Math.round(t.riskScore) : null,
      riskTier: String(t.riskTier || ""),
      cells: cells.filter(function (c) { return c && typeof c === "object"; }).map(function (c) {
        return { label: String(c.label || ""), value: String(c.value || ""), status: toneOf(c.status), detail: String(c.detail || "") };
      }),
      bundleSha256: /^[0-9a-f]{64}$/.test(String(t.bundleSha256 || "")) ? String(t.bundleSha256) : null,
      bundleVerified: Boolean(t.bundleVerified),
      isFixture: Boolean(t.isFixture)
    };
  }

  /**
   * Pure deterministic 1200x630 SVG ("Bloomberg terminal x Solana neon receipt").
   * Same input -> byte-identical string. Every interpolated value is XML-escaped.
   */
  function buildReceiptSvgString(ticketData) {
    var t = normalize(ticketData);
    var toneCol = TONES[t.tone];
    var W = RECEIPT_WIDTH, H = RECEIPT_HEIGHT;
    var p = [];
    p.push('<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="SolScope audit receipt">');
    p.push('<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0d111a"/><stop offset="1" stop-color="#090b10"/></linearGradient>' +
      '<linearGradient id="brand" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#34d399"/><stop offset="1" stop-color="#38bdf8"/></linearGradient></defs>');
    p.push('<rect width="' + W + '" height="' + H + '" fill="url(#bg)"/>');
    for (var gx = 60; gx < W; gx += 60) p.push('<line x1="' + gx + '" y1="0" x2="' + gx + '" y2="' + H + '" stroke="#0e1628" stroke-width="1"/>');
    p.push('<rect x="0" y="0" width="' + W + '" height="12" fill="' + toneCol + '" data-strip="' + t.tone + '"/>');
    p.push('<rect x="24" y="36" width="' + (W - 48) + '" height="' + (H - 60) + '" rx="18" fill="#060a14" fill-opacity="0.72" stroke="#1e293b" stroke-width="1.5"/>');

    // Header
    p.push('<text x="56" y="88" font-family="' + SANS + '" font-size="30" font-weight="800" fill="url(#brand)" letter-spacing="1">SOLSCOPE</text>');
    p.push('<text x="232" y="86" font-family="' + MONO + '" font-size="15" fill="#94a3b8" letter-spacing="2">' + (t.kind === "tx" ? "PRE-SIGN TX FIREWALL RECEIPT" : "PRE-EXECUTION AUDIT RECEIPT") + "</text>");
    p.push('<rect x="' + (W - 56 - 250) + '" y="58" width="250" height="44" rx="22" fill="' + toneCol + '" fill-opacity="0.16" stroke="' + toneCol + '" stroke-width="2"/>');
    p.push('<text x="' + (W - 56 - 125) + '" y="87" text-anchor="middle" font-family="' + MONO + '" font-size="20" font-weight="800" fill="' + toneCol + '" data-verdict="' + esc(t.verdict) + '">' + esc(clip(t.verdict, 15)) + "</text>");

    // Identity (v1.4.2 NR-07: scale symbol font so even 16 wide glyphs NEVER collide with the right risk dial)
    var symDisp = clip(t.symbol, 16);
    var symLen = Array.from(symDisp).length;
    var symSize = symLen > 13 ? 34 : symLen > 9 ? 44 : 56;
    p.push('<text x="56" y="168" font-family="' + SANS + '" font-size="' + symSize + '" font-weight="800" fill="#f8fafc">' + esc(symDisp) + "</text>");
    p.push('<text x="56" y="204" font-family="' + SANS + '" font-size="18.5" fill="#cbd5e1">' + esc(clip(t.name, 56)) + "</text>");
    p.push('<text x="56" y="238" font-family="' + MONO + '" font-size="16" fill="#7dd3fc">' + esc(t.kind === "tx" ? "FEE PAYER " : "MINT ") + esc(clip(t.mint || "n/a", 60)) + "</text>");
    var isCachedL2Receipt = /CACHED L2/i.test(t.modeLabel) || t.cells.some(function (c) { return /\[Cached L2/i.test(c.value || ""); });
    var modeClipLen = isCachedL2Receipt ? 48 : 34;
    p.push('<text x="56" y="264" font-family="' + MONO + '" font-size="14" fill="' + (isCachedL2Receipt ? "#fde68a" : "#94a3b8") + '">SLOT ' + esc(clip(t.slot, 14)) + " · UTC " + esc(clip(t.utc || "n/a", 26)) + " · " + esc(clip(t.modeLabel, modeClipLen)) + "</text>");
    if (isCachedL2Receipt) {
      var cachedLabel = /CACHED L2/i.test(t.modeLabel) ? t.modeLabel : "CACHED L2 SNAPSHOT OVERLAY";
      p.push('<rect x="56" y="272" width="380" height="20" rx="6" fill="#f59e0b" fill-opacity="0.16" stroke="#f59e0b" stroke-opacity="0.65" stroke-width="1"/>');
      p.push('<text x="66" y="286" font-family="' + MONO + '" font-size="11.5" font-weight="800" fill="#fde68a" data-badge="CACHED_L2">' + esc(clip(cachedLabel, 50)) + "</text>");
    }

    // Risk dial (v1.4.1: split score / /100 / tier cleanly inside r=66 inner chord so text NEVER crosses the arc)
    var cx = W - 146, cy = 196, r = 66;
    var circ = 2 * Math.PI * r;
    var frac = t.riskScore === null ? 0 : Math.max(0, Math.min(100, t.riskScore)) / 100;
    var dialTier = t.kind === "tx" ? "TX RISK" : (t.riskTier || "RISK");
    p.push('<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none" stroke="#1e293b" stroke-width="11"/>');
    p.push('<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none" stroke="' + toneCol + '" stroke-width="11" stroke-linecap="round" stroke-dasharray="' + (circ * frac).toFixed(2) + " " + (circ * (1 - frac)).toFixed(2) + '" transform="rotate(-90 ' + cx + " " + cy + ')"/>');
    p.push('<text x="' + cx + '" y="' + (cy - 6) + '" text-anchor="middle" font-family="' + MONO + '" font-size="38" font-weight="800" fill="#f8fafc" data-risk="' + (t.riskScore === null ? "n/a" : t.riskScore) + '">' + (t.riskScore === null ? "n/a" : t.riskScore) + "</text>");
    p.push('<text x="' + cx + '" y="' + (cy + 15) + '" text-anchor="middle" font-family="' + MONO + '" font-size="11.5" fill="#94a3b8">/100</text>');
    p.push('<text x="' + cx + '" y="' + (cy + 34) + '" text-anchor="middle" font-family="' + MONO + '" font-size="10.5" font-weight="700" fill="' + toneCol + '">' + esc(clip(dialTier, 10)) + "</text>");

    // 4-box ticket
    var boxY = 296, boxH = 196, gap = 16;
    var boxW = (W - 112 - gap * 3) / 4;
    for (var i = 0; i < 4; i++) {
      var c = t.cells[i];
      var x = 56 + i * (boxW + gap);
      var col = TONES[toneOf(c.status)];
      p.push('<g data-cell="' + i + '" data-status="' + c.status + '">');
      p.push('<rect x="' + x + '" y="' + boxY + '" width="' + boxW + '" height="' + boxH + '" rx="14" fill="' + col + '" fill-opacity="0.07" stroke="' + col + '" stroke-opacity="0.55" stroke-width="1.5"/>');
      p.push('<rect x="' + x + '" y="' + boxY + '" width="6" height="' + boxH + '" rx="3" fill="' + col + '"/>');
      p.push('<text x="' + (x + 22) + '" y="' + (boxY + 32) + '" font-family="' + MONO + '" font-size="13" font-weight="800" fill="#94a3b8" letter-spacing="1.5">' + esc(clip(c.label.toUpperCase(), 22)) + "</text>");
      var unk = c.status === "unknown";
      if (unk) {
        // Explicit UNKNOWN badge: missing telemetry is never rendered as a clean result.
        p.push('<rect x="' + (x + 22) + '" y="' + (boxY + 44) + '" width="96" height="24" rx="6" fill="#94a3b8" fill-opacity="0.16" stroke="#94a3b8" stroke-width="1"/>');
        p.push('<text x="' + (x + 70) + '" y="' + (boxY + 61) + '" text-anchor="middle" font-family="' + MONO + '" font-size="12" font-weight="800" fill="#cbd5e1" data-badge="UNKNOWN">UNKNOWN</text>');
      }
      var vTop = boxY + (unk ? 92 : 70);
      var vLines = wrapText(c.value, 20, 2);
      for (var v = 0; v < vLines.length; v++) {
        p.push('<text x="' + (x + 22) + '" y="' + (vTop + v * 24) + '" font-family="' + MONO + '" font-size="17.5" font-weight="800" fill="' + col + '">' + esc(vLines[v]) + "</text>");
      }
      var dTop = boxY + (unk ? 148 : 132);
      var dLines = wrapText(c.detail, 36, 3);
      for (var d = 0; d < dLines.length; d++) {
        p.push('<text x="' + (x + 22) + '" y="' + (dTop + d * 16.5) + '" font-family="' + SANS + '" font-size="11.8" fill="#94a3b8">' + esc(dLines[d]) + "</text>");
      }
      p.push("</g>");
    }

    // Verification footer (v1.4.1: always cryptographically anchored via bundleSha256 or deterministic receiptSha256)
    var rSha = computeReceiptSha256(t);
    p.push('<line x1="56" y1="516" x2="' + (W - 56) + '" y2="516" stroke="#1e293b" stroke-width="1.5" stroke-dasharray="6 6"/>');
    p.push('<text x="56" y="546" font-family="' + MONO + '" font-size="13.5" fill="#7dd3fc" data-bundle="' + (t.bundleSha256 || "none") + '" data-receipt-sha="' + rSha + '">' +
      (t.bundleSha256
        ? (t.bundleVerified ? "bundleSha256 " + t.bundleSha256 + "  [VERIFIED AUDIT BUNDLE]" : "bundleRef " + t.bundleSha256 + "  (unverified ref · receipt " + rSha.slice(0, 12) + "…)")
        : "receiptSha256 " + rSha + "  (ticket digest · Tab 4 exports full bundle)") + "</text>");
    var shareTail = buildShareUrl(ticketData).split(SITE_URL)[1] || "";
    p.push('<text x="56" y="571" font-family="' + MONO + '" font-size="15" font-weight="800" fill="#34d399">' + esc(SITE_LABEL + (shareTail ? "/" + shareTail : "")) + "  ·  @Solana_SolScope  ·  Free Chrome Sidebar</text>");
    p.push('<text x="56" y="593" font-family="' + SANS + '" font-size="12.5" fill="#9ca3af">Advisory research telemetry · not on-chain enforcement · not financial advice</text>');
    p.push("</svg>");
    return p.join("");
  }

  /** Clean plain-text post for X / Telegram (no markdown, deep link last). */
  function formatSocialShareText(ticketData) {
    var t = normalize(ticketData);
    var icon = t.tone === "danger" ? "🛑" : t.tone === "warn" ? "⚠️" : t.tone === "ok" ? "✅" : "❔";
    var lines = [];
    if (t.kind === "tx") {
      lines.push(icon + " SolScope pre-sign firewall: " + t.verdict + (t.riskScore === null ? "" : " (" + t.riskScore + "/100)"));
    } else {
      lines.push(icon + " SolScope audit: $" + t.symbol + " — " + t.verdict + (t.riskScore === null ? "" : " (" + t.riskScore + "/100 " + t.riskTier + ")"));
    }
    for (var i = 0; i < t.cells.length; i++) {
      var c = t.cells[i];
      lines.push("• " + c.label + ": " + (c.status === "unknown" && !/^UNKNOWN|^UNAVAILABLE/i.test(c.value) ? "UNKNOWN — " : "") + c.value);
    }
    if (t.kind !== "tx" && t.mint) lines.push("Mint: " + t.mint);
    if (t.isFixture) lines.push("(offline fixture — not live mainnet data)");
    if (t.bundleSha256) lines.push("bundleSha256: " + t.bundleSha256.slice(0, 16) + "…");
    else lines.push("receiptSha256: " + computeReceiptSha256(t).slice(0, 16) + "…");
    lines.push("Checked with @Solana_SolScope (advisory, NFA).");
    lines.push(buildShareUrl(ticketData));
    return lines.join("\n");
  }

  function receiptFileBase(ticketData) {
    var t = normalize(ticketData);
    var base = (t.kind === "tx" ? "tx-" + t.verdict : t.symbol).toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
    return "solscope-receipt-" + (base || "token");
  }

  function triggerDownload(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.setAttribute("href", url);
    a.setAttribute("download", filename);
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { try { URL.revokeObjectURL(url); } catch (e) { /* ignore */ } }, 4000);
    return filename;
  }

  function downloadReceiptSvg(ticketData) {
    var svg = buildReceiptSvgString(ticketData);
    return triggerDownload(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }), receiptFileBase(ticketData) + ".svg");
  }

  /** Rasterize the SVG onto an offscreen 1200x630 canvas and download `solscope-receipt-<symbol>.png`. */
  function downloadReceiptPng(ticketData) {
    var svg = buildReceiptSvgString(ticketData);
    var filename = receiptFileBase(ticketData) + ".png";
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.onload = function () {
        try {
          var canvas = document.createElement("canvas");
          canvas.width = RECEIPT_WIDTH;
          canvas.height = RECEIPT_HEIGHT;
          var ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, RECEIPT_WIDTH, RECEIPT_HEIGHT);
          canvas.toBlob(function (blob) {
            if (!blob) { reject(new Error("PNG encoding failed")); return; }
            try {
              if (typeof File === "function" && typeof navigator !== "undefined" && typeof navigator.canShare === "function" && typeof navigator.share === "function") {
                var file = new File([blob], filename, { type: "image/png" });
                if (navigator.canShare({ files: [file] })) {
                  navigator.share({ files: [file], title: "SolScope Audit Receipt" }).then(function () { resolve(filename); }, function () { resolve(triggerDownload(blob, filename)); });
                  return;
                }
              }
            } catch (e) { /* fall back to Blob download */ }
            resolve(triggerDownload(blob, filename));
          }, "image/png");
        } catch (err) { reject(err); }
      };
      img.onerror = function () { reject(new Error("Receipt SVG could not be rasterized in this browser")); };
      img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
    });
  }

  root.SolScopeReceipt = {
    RECEIPT_WIDTH: RECEIPT_WIDTH,
    RECEIPT_HEIGHT: RECEIPT_HEIGHT,
    buildReceiptSvgString: buildReceiptSvgString,
    formatSocialShareText: formatSocialShareText,
    buildShareUrl: buildShareUrl,
    receiptFileBase: receiptFileBase,
    downloadReceiptSvg: downloadReceiptSvg,
    downloadReceiptPng: downloadReceiptPng
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
