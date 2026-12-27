// SolScope v2.3.2 — Deterministic 1200x630 Swiss Forensic Audit Receipt Card + CSP-Safe Theme Controller.
// Classic script (no module syntax) exposing `globalThis.SolScopeReceipt`, so it loads before live-app.js in
// the browser AND runs inside Node `vm` for unit tests.
//   buildReceiptSvgString(ticketData) -> deterministic standalone SVG string (pure; no DOM access)
//   formatSocialShareText(ticketData) -> clean X / Telegram post with a ?mint= deep link
//   downloadReceiptSvg / downloadReceiptPng -> Blob downloads (PNG rasterized on an offscreen canvas)
// DOM is only ever touched through safe DOM APIs — markup-injection sinks are never used.
(function (root) {
  "use strict";

  var RECEIPT_WIDTH = 1200;
  var RECEIPT_HEIGHT = 630;
  var SITE_URL = "https://solanasolscope.com/";
  var SITE_LABEL = "solanasolscope.com";
  var TONES = Object.assign(Object.create(null), {
    ok: "#15803D",
    warn: "#92400E",
    danger: "#B91C1C",
    unknown: "#5A6475"
  });
  var TONE_BG = Object.assign(Object.create(null), {
    ok: "#F0FDF4",
    warn: "#FEFCE8",
    danger: "#FEF2F2",
    unknown: "#F6F7F9"
  });
  var TONE_BORDER = Object.assign(Object.create(null), {
    ok: "#BBF7D0",
    warn: "#FDE68A",
    danger: "#FECACA",
    unknown: "#E2E6ED"
  });
  var VERDICT_TONE = Object.assign(Object.create(null), {
    ALLOW: "ok",
    SAFE: "ok",
    LIMIT: "warn",
    WARN: "warn",
    POLICY_WARN: "warn",
    BLOCK: "danger",
    DRAINER_BLOCK: "danger",
    POLICY_DENY: "danger",
    REJECTED: "danger"
  });
  var MONO = "'IBM Plex Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
  var SANS = "'IBM Plex Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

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
    while (cells.length < 4) cells.push({ label: "-", value: "UNAVAILABLE", status: "unknown", detail: "" });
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
   * Pure deterministic 1200x630 Swiss Forensic Daylight Receipt SVG.
   * Same input -> byte-identical string. Every interpolated value is XML-escaped.
   */
  function buildReceiptSvgString(ticketData) {
    var t = normalize(ticketData);
    var toneCol = TONES[t.tone];
    var toneBg = TONE_BG[t.tone];
    var toneBorder = TONE_BORDER[t.tone];
    var W = RECEIPT_WIDTH, H = RECEIPT_HEIGHT;
    var p = [];
    p.push('<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="SolScope audit receipt">');
    p.push('<rect width="' + W + '" height="' + H + '" fill="#FFFFFF"/>');
    p.push('<rect x="0" y="0" width="' + W + '" height="8" fill="' + toneCol + '" data-strip="' + t.tone + '"/>');
    p.push('<rect x="28" y="32" width="' + (W - 56) + '" height="' + (H - 56) + '" rx="8" fill="#FFFFFF" stroke="#E2E6ED" stroke-width="1.5"/>');
    p.push('<line x1="28" y1="104" x2="' + (W - 28) + '" y2="104" stroke="#E2E6ED" stroke-width="1"/>');

    // Header: Monochrome crosshair mark + solid single-ink SOLSCOPE + restrained verdict badge
    p.push('<g transform="translate(56, 54)">' +
      '<circle cx="14" cy="14" r="10.5" fill="none" stroke="#0E1116" stroke-width="2"/>' +
      '<circle cx="14" cy="14" r="4" fill="none" stroke="#0E1116" stroke-width="1.8"/>' +
      '<path d="M14 1V6.5M14 21.5V27M1 14H6.5M21.5 14H27" stroke="#0E1116" stroke-width="2" stroke-linecap="square"/></g>');
    p.push('<text x="96" y="76" font-family="' + SANS + '" font-size="24" font-weight="700" fill="#0E1116" letter-spacing="-0.4">SolScope</text>');
    p.push('<text x="218" y="75" font-family="' + MONO + '" font-size="13.5" fill="#5A6475" letter-spacing="0.8">' + (t.kind === "tx" ? "PRE-SIGN TX FIREWALL RECEIPT" : "PRE-EXECUTION AUDIT RECEIPT") + "</text>");
    p.push('<rect x="' + (W - 56 - 230) + '" y="48" width="230" height="40" rx="6" fill="' + toneBg + '" stroke="' + toneBorder + '" stroke-width="1.5"/>');
    p.push('<text x="' + (W - 56 - 115) + '" y="74" text-anchor="middle" font-family="' + MONO + '" font-size="18" font-weight="700" fill="' + toneCol + '" data-verdict="' + esc(t.verdict) + '">' + esc(clip(t.verdict, 15)) + "</text>");

    // Identity block (scales font size for long symbols so text never collides with score dial)
    var symDisp = clip(t.symbol, 16);
    var symLen = Array.from(symDisp).length;
    var symSize = symLen > 13 ? 34 : symLen > 9 ? 42 : 50;
    p.push('<text x="56" y="164" font-family="' + SANS + '" font-size="' + symSize + '" font-weight="700" fill="#0E1116">' + esc(symDisp) + "</text>");
    p.push('<text x="56" y="198" font-family="' + SANS + '" font-size="17" fill="#475467">' + esc(clip(t.name, 56)) + "</text>");
    p.push('<text x="56" y="232" font-family="' + MONO + '" font-size="15" fill="#1D4ED8">' + esc(t.kind === "tx" ? "FEE PAYER " : "MINT ") + esc(clip(t.mint || "n/a", 60)) + "</text>");
    var isCachedL2Receipt = /CACHED L2/i.test(t.modeLabel) || t.cells.some(function (c) { return /\[Cached L2/i.test(c.value || ""); });
    var modeClipLen = isCachedL2Receipt ? 48 : 34;
    p.push('<text x="56" y="258" font-family="' + MONO + '" font-size="13.5" fill="' + (isCachedL2Receipt ? "#92400E" : "#5A6475") + '">SLOT ' + esc(clip(t.slot, 14)) + " | UTC " + esc(clip(t.utc || "n/a", 26)) + " | " + esc(clip(t.modeLabel, modeClipLen)) + "</text>");
    if (isCachedL2Receipt) {
      var cachedLabel = /CACHED L2/i.test(t.modeLabel) ? t.modeLabel : "CACHED L2 SNAPSHOT OVERLAY";
      p.push('<rect x="56" y="268" width="380" height="22" rx="4" fill="#FEFCE8" stroke="#FDE68A" stroke-width="1"/>');
      p.push('<text x="66" y="283" font-family="' + MONO + '" font-size="11.5" font-weight="600" fill="#92400E" data-badge="CACHED_L2">' + esc(clip(cachedLabel, 50)) + "</text>");
    }

    // Risk dial (clean Swiss technical ring on light canvas)
    var cx = W - 146, cy = 196, r = 64;
    var circ = 2 * Math.PI * r;
    var frac = t.riskScore === null ? 0 : Math.max(0, Math.min(100, t.riskScore)) / 100;
    var dialTier = t.kind === "tx" ? "TX RISK" : (t.riskTier || "RISK");
    p.push('<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="#F6F7F9" stroke="#E2E6ED" stroke-width="10"/>');
    p.push('<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none" stroke="' + toneCol + '" stroke-width="10" stroke-linecap="butt" stroke-dasharray="' + (circ * frac).toFixed(2) + " " + (circ * (1 - frac)).toFixed(2) + '" transform="rotate(-90 ' + cx + " " + cy + ')"/>');
    p.push('<text x="' + cx + '" y="' + (cy - 4) + '" text-anchor="middle" font-family="' + MONO + '" font-size="36" font-weight="700" fill="#0E1116" data-risk="' + (t.riskScore === null ? "n/a" : t.riskScore) + '">' + (t.riskScore === null ? "n/a" : t.riskScore) + "</text>");
    p.push('<text x="' + cx + '" y="' + (cy + 16) + '" text-anchor="middle" font-family="' + MONO + '" font-size="11.5" fill="#5A6475">/100</text>');
    p.push('<text x="' + cx + '" y="' + (cy + 34) + '" text-anchor="middle" font-family="' + MONO + '" font-size="10.5" font-weight="600" fill="' + toneCol + '">' + esc(clip(dialTier, 10)) + "</text>");

    // 4-column forensic ledger strip
    var boxY = 300, boxH = 192, gap = 14;
    var boxW = (W - 112 - gap * 3) / 4;
    for (var i = 0; i < 4; i++) {
      var c = t.cells[i];
      var x = 56 + i * (boxW + gap);
      var st = toneOf(c.status);
      var col = TONES[st];
      var cBg = TONE_BG[st];
      var cBrd = TONE_BORDER[st];
      p.push('<g data-cell="' + i + '" data-status="' + c.status + '">');
      p.push('<rect x="' + x + '" y="' + boxY + '" width="' + boxW + '" height="' + boxH + '" rx="6" fill="' + cBg + '" stroke="' + cBrd + '" stroke-width="1.2"/>');
      p.push('<rect x="' + x + '" y="' + boxY + '" width="4" height="' + boxH + '" rx="2" fill="' + col + '"/>');
      p.push('<text x="' + (x + 18) + '" y="' + (boxY + 28) + '" font-family="' + MONO + '" font-size="12" font-weight="600" fill="#5A6475" letter-spacing="0.8">' + esc(clip(c.label.toUpperCase(), 22)) + "</text>");
      var unk = c.status === "unknown";
      if (unk) {
        p.push('<rect x="' + (x + 18) + '" y="' + (boxY + 40) + '" width="88" height="22" rx="4" fill="#FFFFFF" stroke="#C9D1DE" stroke-width="1"/>');
        p.push('<text x="' + (x + 62) + '" y="' + (boxY + 55) + '" text-anchor="middle" font-family="' + MONO + '" font-size="11" font-weight="600" fill="#475467" data-badge="UNKNOWN">UNKNOWN</text>');
      }
      var vTop = boxY + (unk ? 86 : 66);
      var vLines = wrapText(c.value, 20, 2);
      for (var v = 0; v < vLines.length; v++) {
        p.push('<text x="' + (x + 18) + '" y="' + (vTop + v * 23) + '" font-family="' + MONO + '" font-size="16.5" font-weight="700" fill="' + col + '">' + esc(vLines[v]) + "</text>");
      }
      var dTop = boxY + (unk ? 142 : 126);
      var dLines = wrapText(c.detail, 36, 3);
      for (var d = 0; d < dLines.length; d++) {
        p.push('<text x="' + (x + 18) + '" y="' + (dTop + d * 16.5) + '" font-family="' + SANS + '" font-size="12" fill="#475467">' + esc(dLines[d]) + "</text>");
      }
      p.push("</g>");
    }

    // Verification footer
    var rSha = computeReceiptSha256(t);
    p.push('<line x1="56" y1="514" x2="' + (W - 56) + '" y2="514" stroke="#E2E6ED" stroke-width="1"/>');
    p.push('<text x="56" y="542" font-family="' + MONO + '" font-size="13" fill="#0E1116" data-bundle="' + (t.bundleSha256 || "none") + '" data-receipt-sha="' + rSha + '">' +
      (t.bundleSha256
        ? (t.bundleVerified ? "bundleSha256 " + t.bundleSha256 + "  [VERIFIED AUDIT BUNDLE]" : "bundleRef " + t.bundleSha256 + "  (unverified ref, receipt " + rSha.slice(0, 12) + "…)")
        : "receiptSha256 " + rSha + "  (ticket digest; Workbench exports full bundle)") + "</text>");
    var shareTail = buildShareUrl(ticketData).split(SITE_URL)[1] || "";
    p.push('<text x="56" y="567" font-family="' + MONO + '" font-size="14" font-weight="600" fill="#1D4ED8">' + esc(SITE_LABEL + (shareTail ? "/" + shareTail : "")) + "  |  @Solana_SolScope  |  Chrome Sidebar</text>");
    p.push('<text x="56" y="589" font-family="' + SANS + '" font-size="12" fill="#5A6475">Advisory research telemetry. Not on-chain enforcement or financial advice.</text>');
    p.push("</svg>");
    return p.join("");
  }

  /** Clean plain-text post for X / Telegram (no markdown, deep link last). */
  function formatSocialShareText(ticketData) {
    var t = normalize(ticketData);
    var tag = t.tone === "danger" ? "[BLOCK]" : t.tone === "warn" ? "[LIMIT]" : t.tone === "ok" ? "[ALLOW]" : "[UNKNOWN]";
    var lines = [];
    if (t.kind === "tx") {
      lines.push(tag + " SolScope pre-sign firewall: " + t.verdict + (t.riskScore === null ? "" : " (" + t.riskScore + "/100)"));
    } else {
      lines.push(tag + " SolScope audit: $" + t.symbol + " | " + t.verdict + (t.riskScore === null ? "" : " (" + t.riskScore + "/100 " + t.riskTier + ")"));
    }
    for (var i = 0; i < t.cells.length; i++) {
      var c = t.cells[i];
      lines.push("- " + c.label + ": " + (c.status === "unknown" && !/^UNKNOWN|^UNAVAILABLE/i.test(c.value) ? "UNKNOWN: " : "") + c.value);
    }
    if (t.kind !== "tx" && t.mint) lines.push("Mint: " + t.mint);
    if (t.isFixture) lines.push("(offline fixture, not live mainnet data)");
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

  /** Rasterize the SVG onto an offscreen 1200x630 canvas and return { blob, filename }. */
  function rasterizeReceiptPngBlob(ticketData) {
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
            resolve({ blob: blob, filename: filename });
          }, "image/png");
        } catch (err) { reject(err); }
      };
      img.onerror = function () { reject(new Error("Receipt SVG could not be rasterized in this browser")); };
      img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
    });
  }

  /** SF-06: Deterministic direct Blob download for PNG receipts (never stalls on pending navigator.share). */
  function downloadReceiptPng(ticketData) {
    return rasterizeReceiptPngBlob(ticketData).then(function (res) {
      return triggerDownload(res.blob, res.filename);
    });
  }

  /** Separate timed Web Share helper (2s timeout -> automatic direct Blob download fallback). */
  function shareReceiptPng(ticketData, timeoutMs) {
    var limit = typeof timeoutMs === "number" && isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : 2000;
    return rasterizeReceiptPngBlob(ticketData).then(function (res) {
      try {
        if (typeof File === "function" && typeof navigator !== "undefined" && typeof navigator.canShare === "function" && typeof navigator.share === "function") {
          var file = new File([res.blob], res.filename, { type: "image/png" });
          if (navigator.canShare({ files: [file] })) {
            var timed = new Promise(function (_, rej) { setTimeout(function () { rej(new Error("share-timeout")); }, limit); });
            return Promise.race([
              navigator.share({ files: [file], title: "SolScope Audit Receipt" }).then(function () { return res.filename; }),
              timed
            ]).catch(function () { return triggerDownload(res.blob, res.filename); });
          }
        }
      } catch (e) { /* fall back to Blob download */ }
      return triggerDownload(res.blob, res.filename);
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
    downloadReceiptPng: downloadReceiptPng,
    shareReceiptPng: shareReceiptPng
  };

  // CSP-safe Daylight / Neutral Graphite theme controller (persisted in localStorage)
  if (typeof document !== "undefined" && document.documentElement) {
    var THEME_KEY = "solscope_theme";
    var applyTheme = function (mode) {
      var isDark = mode === "dark";
      if (isDark) document.documentElement.setAttribute("data-theme", "dark");
      else document.documentElement.removeAttribute("data-theme");
      var meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute("content", isDark ? "#101114" : "#FFFFFF");
      var btn = document.getElementById("themeToggleBtn");
      if (btn) {
        btn.setAttribute("aria-pressed", String(isDark));
        btn.setAttribute("aria-label", isDark ? "Switch to light theme" : "Switch to dark theme");
      }
    };
    try {
      if (typeof localStorage !== "undefined" && localStorage.getItem(THEME_KEY) === "dark") {
        applyTheme("dark");
      }
    } catch (e) { /* ignore storage restrictions */ }
    var bindToggle = function () {
      var btn = document.getElementById("themeToggleBtn");
      if (!btn || btn.getAttribute("data-bound") === "1") return;
      btn.setAttribute("data-bound", "1");
      applyTheme(document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light");
      btn.addEventListener("click", function () {
        var next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
        applyTheme(next);
        try { if (typeof localStorage !== "undefined") localStorage.setItem(THEME_KEY, next); } catch (e) { /* ignore */ }
      });
    };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bindToggle);
    else bindToggle();
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
