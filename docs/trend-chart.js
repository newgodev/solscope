// SolScope v1.4.5 — 100% Pure-Code 30D Price vs Holder Count vs Supply Divergence SVG Chart.
// Zero external charting libraries, zero unsafe DOM sinks; testable directly inside Node `vm`.
(function (root) {
  "use strict";

  function esc(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function fmtPct(v) {
    if (typeof v !== "number" || !Number.isFinite(v)) return "N/A";
    return (v >= 0 ? "+" : "") + v.toFixed(2) + "%";
  }

  function fmtCompact(v) {
    if (typeof v !== "number" || !Number.isFinite(v)) return "N/A";
    if (Math.abs(v) >= 1e9) return (v / 1e9).toFixed(2) + "B";
    if (Math.abs(v) >= 1e6) return (v / 1e6).toFixed(2) + "M";
    if (Math.abs(v) >= 1e3) return (v / 1e3).toFixed(1) + "K";
    return String(Math.round(v));
  }

  function buildPath(values, x0, y0, w, h) {
    const clean = values.map((v, i) => ({ i, v })).filter((x) => typeof x.v === "number" && Number.isFinite(x.v));
    if (clean.length < 2) return null;
    const min = Math.min(...clean.map((x) => x.v));
    const max = Math.max(...clean.map((x) => x.v));
    const span = max - min || Math.abs(max) * 0.05 || 1;
    const n = Math.max(1, values.length - 1);
    const pts = clean.map((pt) => {
      const x = x0 + (pt.i / n) * w;
      const norm = (pt.v - min) / span;
      const y = y0 + h - norm * h;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
    return { d: "M" + pts.join(" L"), min, max, first: clean[0].v, last: clean[clean.length - 1].v, count: clean.length };
  }

  /**
   * Build deterministic standalone SVG string for 30D/7D/1D Solscan Pro L2 Historical & OHLCV Divergence.
   */
  function buildTrendDivergenceSvg(history, symbol, opts) {
    const o = opts || {};
    const W = 760;
    const H = 220;
    const padL = 46;
    const padR = 24;
    const padT = 46;
    const padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const sym = String(symbol || "TOKEN").slice(0, 20);

    if (!history || (!Array.isArray(history.priceSeries) && !Array.isArray(history.historySeries))) {
      return [
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Trend telemetry unavailable">`,
        `<rect x="0" y="0" width="${W}" height="${H}" rx="12" fill="#0b1220" stroke="#1e293b"/>`,
        `<text x="24" y="42" fill="#e2e8f0" font-family="ui-monospace,Consolas,monospace" font-size="14" font-weight="700">${esc(sym)} — Solscan Pro L2 Historical Divergence</text>`,
        `<text x="24" y="114" fill="#94a3b8" font-family="ui-sans-serif,system-ui,sans-serif" font-size="12.5">Historical OHLCV &amp; holder-count telemetry unavailable on zero-key public RPC. Connect local server or BYOK Solscan Pro key for live 30D curves.</text>`,
        `</svg>`
      ].join("");
    }

    const priceVals = (history.priceSeries || []).map((c) => (typeof c?.close === "number" ? c.close : null));
    const holderVals = (history.historySeries || []).map((d) => (typeof d?.holders === "number" ? d.holders : null));
    const supplyVals = (history.historySeries || []).map((d) => (typeof d?.supply === "number" ? d.supply : null));

    const pricePath = buildPath(priceVals, padL, padT, plotW, plotH);
    const holderPath = buildPath(holderVals, padL, padT, plotW, plotH);
    const supplyPath = buildPath(supplyVals, padL, padT, plotW, plotH);

    const winLabel = String(history.window || "30D");
    const hChg = history.holdersChangePct;
    const sChg = history.supplyChangePct;
    const dd = history.priceDrawdownPct;
    const sourceBadge = o.sourceLabel || "SOLSCAN PRO L2 VERIFIED CAPTURE";

    const divergenceFlag =
      typeof sChg === "number" && sChg > 10 && typeof dd === "number" && dd < -15
        ? `SUPPLY INFLATION + DRAWDOWN DIVERGENCE (${fmtPct(sChg)} supply vs ${fmtPct(dd)} drawdown)`
        : typeof dd === "number" && dd <= -40
          ? `SEVERE ${winLabel} DRAWDOWN (${fmtPct(dd)} from window high)`
          : `WINDOW ${winLabel}: Holders ${fmtPct(hChg)} · Supply ${fmtPct(sChg)} · Drawdown ${fmtPct(dd)}`;

    const flagColor =
      (typeof sChg === "number" && sChg > 10 && typeof dd === "number" && dd < -15) || (typeof dd === "number" && dd <= -40)
        ? "#f43f5e"
        : typeof dd === "number" && dd <= -15
          ? "#f59e0b"
          : "#10b981";

    const parts = [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${esc(sym)} ${esc(winLabel)} Price vs Holders vs Supply Divergence">`,
      `<defs><linearGradient id="priceFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#38bdf8" stop-opacity="0.24"/><stop offset="100%" stop-color="#38bdf8" stop-opacity="0.01"/></linearGradient></defs>`,
      `<rect x="0" y="0" width="${W}" height="${H}" rx="12" fill="#0b1220" stroke="#1e293b"/>`,
      `<text x="18" y="24" fill="#f8fafc" font-family="ui-monospace,Consolas,monospace" font-size="13" font-weight="700">${esc(sym)} · ${esc(winLabel)} Price vs Holders vs Supply</text>`,
      `<text x="${W - 18}" y="24" text-anchor="end" fill="#38bdf8" font-family="ui-monospace,Consolas,monospace" font-size="10.5">${esc(sourceBadge)}</text>`,
      `<text x="18" y="40" fill="${flagColor}" font-family="ui-monospace,Consolas,monospace" font-size="11" font-weight="600">${esc(divergenceFlag)}</text>`
    ];

    // Grid lines
    for (let g = 0; g <= 3; g++) {
      const gy = (padT + (plotH * g) / 3).toFixed(1);
      parts.push(`<line x1="${padL}" y1="${gy}" x2="${padL + plotW}" y2="${gy}" stroke="#1e293b" stroke-dasharray="3 4"/>`);
    }

    if (pricePath) {
      const areaD = `${pricePath.d} L${(padL + plotW).toFixed(1)},${(padT + plotH).toFixed(1)} L${padL.toFixed(1)},${(padT + plotH).toFixed(1)} Z`;
      parts.push(`<path d="${areaD}" fill="url(#priceFill)"/>`);
      parts.push(`<path d="${pricePath.d}" fill="none" stroke="#38bdf8" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>`);
    }
    if (holderPath) {
      parts.push(`<path d="${holderPath.d}" fill="none" stroke="#10b981" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>`);
    }
    if (supplyPath) {
      parts.push(`<path d="${supplyPath.d}" fill="none" stroke="#f59e0b" stroke-width="1.8" stroke-dasharray="5 3" stroke-linejoin="round"/>`);
    }
    if (!pricePath && !holderPath && !supplyPath) {
      parts.push(`<text x="${padL + 12}" y="${padT + plotH / 2}" fill="#94a3b8" font-family="ui-sans-serif,system-ui,sans-serif" font-size="12">Insufficient historical points (&lt;2 candles/days) for curve plotting.</text>`);
    }

    // Legend row at bottom
    const ly = H - 12;
    const hStat =
      typeof history.holdersStart === "number" && typeof history.holdersEnd === "number"
        ? `${fmtCompact(history.holdersStart)} -> ${fmtCompact(history.holdersEnd)} (${fmtPct(hChg)})`
        : fmtPct(hChg);
    parts.push(`<circle cx="24" cy="${ly - 4}" r="4" fill="#38bdf8"/><text x="34" y="${ly}" fill="#cbd5e1" font-family="ui-monospace,Consolas,monospace" font-size="10.5">Price OHLCV (DD ${esc(fmtPct(dd))})</text>`);
    parts.push(`<circle cx="255" cy="${ly - 4}" r="4" fill="#10b981"/><text x="265" y="${ly}" fill="#cbd5e1" font-family="ui-monospace,Consolas,monospace" font-size="10.5">Holders: ${esc(hStat)}</text>`);
    parts.push(`<circle cx="555" cy="${ly - 4}" r="4" fill="#f59e0b"/><text x="565" y="${ly}" fill="#cbd5e1" font-family="ui-monospace,Consolas,monospace" font-size="10.5">Supply: ${esc(fmtPct(sChg))}</text>`);

    parts.push("</svg>");
    return parts.join("");
  }

  /**
   * Parse the SVG string into a safe DOM node via DOMParser (DOMParser safe import).
   */
  function mountTrendDivergenceSvg(container, history, symbol, opts) {
    if (!container) return;
    const svgStr = buildTrendDivergenceSvg(history, symbol, opts);
    if (typeof DOMParser !== "undefined") {
      const doc = new DOMParser().parseFromString(svgStr, "image/svg+xml");
      const svgEl = doc.documentElement;
      if (svgEl && svgEl.tagName.toLowerCase() === "svg") {
        container.replaceChildren(document.importNode(svgEl, true));
        return;
      }
    }
    container.textContent = "Historical divergence chart unavailable.";
  }

  root.SolScopeTrendChart = {
    buildTrendDivergenceSvg,
    mountTrendDivergenceSvg
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
