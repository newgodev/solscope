// SolScope v1.4.0 — 1-Click Shareable 1200x630 Audit Receipt Card (pure code, zero dependencies).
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
  var SITE_URL = "https://newgodev.github.io/solscope/";
  var SITE_LABEL = "newgodev.github.io/solscope/";
  var TONES = { ok: "#14f195", warn: "#f59e0b", danger: "#f43f5e", unknown: "#94a3b8" };
  var VERDICT_TONE = { ALLOW: "ok", SAFE: "ok", LIMIT: "warn", WARN: "warn", POLICY_WARN: "warn", BLOCK: "danger", DRAINER_BLOCK: "danger", POLICY_DENY: "danger", REJECTED: "danger" };
  var MONO = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
  var SANS = "Inter, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif";

  function esc(v) {
    return String(v === undefined || v === null ? "" : v)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;")
      // strip control + bidi-override characters so a spoofed token name cannot reorder receipt text
      .replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, "");
  }
  function clip(v, max) {
    var s = String(v === undefined || v === null ? "" : v);
    return s.length > max ? s.slice(0, Math.max(1, max - 1)) + "…" : s;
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
  function toneOf(status) { return TONES[status] ? status : "unknown"; }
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
    var cells = Array.isArray(t.cells) ? t.cells.slice(0, 4) : [];
    while (cells.length < 4) cells.push({ label: "—", value: "UNAVAILABLE", status: "unknown", detail: "" });
    var verdict = String(t.verdict || "BLOCK").toUpperCase();
    return {
      kind: t.kind === "tx" ? "tx" : "token",
      symbol: isSymbolLike(t.symbol) ? String(t.symbol) : clip(String(t.symbol || "TOKEN").replace(/[^\x20-\x7E]/g, "?"), 16),
      name: String(t.name || ""),
      mint: String(t.mint || ""),
      slot: t.slot === undefined || t.slot === null || t.slot === "" ? "n/a" : String(t.slot),
      utc: String(t.utc || ""),
      modeLabel: String(t.modeLabel || (t.isFixture ? "OFFLINE FIXTURE" : "LIVE MAINNET")),
      verdict: verdict,
      tone: VERDICT_TONE[verdict] || "unknown",
      riskScore: typeof t.riskScore === "number" && isFinite(t.riskScore) ? Math.round(t.riskScore) : null,
      riskTier: String(t.riskTier || ""),
      cells: cells.map(function (c) {
        return { label: String(c.label || ""), value: String(c.value || ""), status: toneOf(c.status), detail: String(c.detail || "") };
      }),
      bundleSha256: /^[0-9a-f]{64}$/.test(String(t.bundleSha256 || "")) ? String(t.bundleSha256) : null,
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
    p.push('<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#070b16"/><stop offset="1" stop-color="#03050b"/></linearGradient>' +
      '<linearGradient id="brand" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#14f195"/><stop offset="1" stop-color="#00d1ff"/></linearGradient></defs>');
    p.push('<rect width="' + W + '" height="' + H + '" fill="url(#bg)"/>');
    for (var gx = 60; gx < W; gx += 60) p.push('<line x1="' + gx + '" y1="0" x2="' + gx + '" y2="' + H + '" stroke="#0e1628" stroke-width="1"/>');
    p.push('<rect x="0" y="0" width="' + W + '" height="12" fill="' + toneCol + '" data-strip="' + t.tone + '"/>');
    p.push('<rect x="24" y="36" width="' + (W - 48) + '" height="' + (H - 60) + '" rx="18" fill="#060a14" fill-opacity="0.72" stroke="#1e293b" stroke-width="1.5"/>');

    // Header
    p.push('<text x="56" y="88" font-family="' + SANS + '" font-size="30" font-weight="800" fill="url(#brand)" letter-spacing="1">SOLSCOPE</text>');
    p.push('<text x="232" y="86" font-family="' + MONO + '" font-size="15" fill="#94a3b8" letter-spacing="2">' + (t.kind === "tx" ? "PRE-SIGN TX FIREWALL RECEIPT" : "PRE-EXECUTION AUDIT RECEIPT") + "</text>");
    p.push('<rect x="' + (W - 56 - 250) + '" y="58" width="250" height="44" rx="22" fill="' + toneCol + '" fill-opacity="0.16" stroke="' + toneCol + '" stroke-width="2"/>');
    p.push('<text x="' + (W - 56 - 125) + '" y="87" text-anchor="middle" font-family="' + MONO + '" font-size="20" font-weight="800" fill="' + toneCol + '" data-verdict="' + esc(t.verdict) + '">' + esc(clip(t.verdict, 15)) + "</text>");

    // Identity
    p.push('<text x="56" y="168" font-family="' + SANS + '" font-size="58" font-weight="800" fill="#f8fafc">' + esc(clip(t.symbol, 16)) + "</text>");
    p.push('<text x="56" y="204" font-family="' + SANS + '" font-size="19" fill="#cbd5e1">' + esc(clip(t.name, 62)) + "</text>");
    p.push('<text x="56" y="238" font-family="' + MONO + '" font-size="16" fill="#7dd3fc">' + esc(t.kind === "tx" ? "FEE PAYER " : "MINT ") + esc(clip(t.mint || "n/a", 60)) + "</text>");
    p.push('<text x="56" y="264" font-family="' + MONO + '" font-size="14" fill="#94a3b8">SLOT ' + esc(clip(t.slot, 14)) + " · UTC " + esc(clip(t.utc || "n/a", 26)) + " · " + esc(clip(t.modeLabel, 34)) + "</text>");

    // Risk dial
    var cx = W - 146, cy = 196, r = 64;
    var circ = 2 * Math.PI * r;
    var frac = t.riskScore === null ? 0 : Math.max(0, Math.min(100, t.riskScore)) / 100;
    p.push('<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none" stroke="#1e293b" stroke-width="12"/>');
    p.push('<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none" stroke="' + toneCol + '" stroke-width="12" stroke-linecap="round" stroke-dasharray="' + (circ * frac).toFixed(2) + " " + (circ * (1 - frac)).toFixed(2) + '" transform="rotate(-90 ' + cx + " " + cy + ')"/>');
    p.push('<text x="' + cx + '" y="' + (cy + 12) + '" text-anchor="middle" font-family="' + MONO + '" font-size="42" font-weight="800" fill="#f8fafc" data-risk="' + (t.riskScore === null ? "n/a" : t.riskScore) + '">' + (t.riskScore === null ? "n/a" : t.riskScore) + "</text>");
    p.push('<text x="' + cx + '" y="' + (cy + 36) + '" text-anchor="middle" font-family="' + MONO + '" font-size="12" fill="#94a3b8">' + esc(clip(t.kind === "tx" ? "TX RISK /100" : "RISK /100 " + t.riskTier, 20)) + "</text>");

    // 4-box ticket
    var boxY = 296, boxH = 196, gap = 16;
    var boxW = (W - 112 - gap * 3) / 4;
    for (var i = 0; i < 4; i++) {
      var c = t.cells[i];
      var x = 56 + i * (boxW + gap);
      var col = TONES[c.status];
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
      var vTop = boxY + (unk ? 96 : 72);
      var vLines = wrapText(c.value, 19, 2);
      for (var v = 0; v < vLines.length; v++) {
        p.push('<text x="' + (x + 22) + '" y="' + (vTop + v * 26) + '" font-family="' + MONO + '" font-size="19" font-weight="800" fill="' + col + '">' + esc(vLines[v]) + "</text>");
      }
      var dTop = boxY + (unk ? 156 : 138);
      var dLines = wrapText(c.detail, 33, unk ? 2 : 3);
      for (var d = 0; d < dLines.length; d++) {
        p.push('<text x="' + (x + 22) + '" y="' + (dTop + d * 18) + '" font-family="' + SANS + '" font-size="12.5" fill="#94a3b8">' + esc(dLines[d]) + "</text>");
      }
      p.push("</g>");
    }

    // Verification footer
    p.push('<line x1="56" y1="516" x2="' + (W - 56) + '" y2="516" stroke="#1e293b" stroke-width="1.5" stroke-dasharray="6 6"/>');
    p.push('<text x="56" y="546" font-family="' + MONO + '" font-size="14" fill="#7dd3fc" data-bundle="' + (t.bundleSha256 || "none") + '">' +
      (t.bundleSha256 ? "bundleSha256 " + t.bundleSha256 : "bundleSha256 not sealed in this session — export an audit bundle to anchor this receipt") + "</text>");
    p.push('<text x="56" y="571" font-family="' + MONO + '" font-size="15" font-weight="800" fill="#14f195">' + esc(SITE_LABEL + (buildShareUrl(ticketData).split(SITE_URL)[1] || "")) + "</text>");
    p.push('<text x="56" y="593" font-family="' + SANS + '" font-size="12.5" fill="#64748b">Advisory research telemetry · not on-chain enforcement · not financial advice</text>');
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
    lines.push("Advisory research, not financial advice.");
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
