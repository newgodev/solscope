// SolScope v1.4.5.3 — 100% Pure-Code 30D Price vs Holder Count vs Supply Divergence SVG Chart.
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

  function fmtPrice(v) {
    if (typeof v !== "number" || !Number.isFinite(v)) return "";
    if (v === 0) return "$0";
    if (v >= 100) return "$" + v.toFixed(0);
    if (v >= 1) return "$" + v.toFixed(2);
    if (v >= 0.01) return "$" + v.toFixed(4);
    return "$" + v.toExponential(1);
  }

  function fmtDateTick(raw) {
    if (raw === null || raw === undefined || raw === "") return "";
    const s = String(raw).trim();
    if (/^\d{8}$/.test(s)) return `${s.slice(4, 6)}-${s.slice(6, 8)}`;
    const num = Number(s);
    if (Number.isFinite(num) && num > 1e9) {
      const ms = num > 1e12 ? num : num * 1000;
      const d = new Date(ms);
      if (!Number.isNaN(d.getTime())) return d.toISOString().slice(5, 10);
    }
    const parsed = Date.parse(s);
    if (Number.isFinite(parsed)) return new Date(parsed).toISOString().slice(5, 10);
    return s.slice(0, 10);
  }

  function buildPath(values, x0, y0, w, h) {
    const clean = values.map((v, i) => ({ i, v })).filter((x) => typeof x.v === "number" && Number.isFinite(x.v));
    if (clean.length < 2) return null;
    const min = Math.min(...clean.map((x) => x.v));
    const max = Math.max(...clean.map((x) => x.v));
    const mid = (min + max) / 2;
    const minRelSpan = Math.max(Math.abs(max), Math.abs(min)) * 0.02;
    const span = Math.max(max - min, minRelSpan, 1e-9);
    const lo = mid - span / 2;
    const n = Math.max(1, values.length - 1);
    const coords = clean.map((pt) => {
      const x = x0 + (pt.i / n) * w;
      const norm = max === min ? 0.5 : (pt.v - lo) / span;
      const y = y0 + h - Math.max(0, Math.min(1, norm)) * h;
      return { x, y };
    });
    const d = "M" + coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" L");
    return {
      d,
      min,
      max,
      first: clean[0].v,
      last: clean[clean.length - 1].v,
      firstX: coords[0].x,
      lastX: coords[coords.length - 1].x,
      count: clean.length
    };
  }

  function buildTrendDivergenceSvg(history, symbol, opts) {
    const o = opts || {};
    const W = 760;
    const H = 236;
    const padL = 62;
    const padR = 24;
    const padT = 48;
    const padB = 46;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const sym = String(symbol || "TOKEN").slice(0, 20);
    const gradId = "pf_" + sym.replace(/[^a-zA-Z0-9]/g, "") + "_" + String((history && history.window) || "0").replace(/[^a-zA-Z0-9]/g, "");

    if (!history || (!Array.isArray(history.priceSeries) && !Array.isArray(history.historySeries))) {
      return [
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Trend telemetry unavailable">`,
        `<rect x="0" y="0" width="${W}" height="${H}" rx="12" fill="#0b1220" stroke="#1e293b"/>`,
        `<text x="24" y="42" fill="#e2e8f0" font-family="ui-monospace,Consolas,monospace" font-size="14" font-weight="700">${esc(sym)} — Solscan Pro L2 Historical Divergence</text>`,
        `<text x="24" y="106" fill="#94a3b8" font-family="ui-sans-serif,system-ui,sans-serif" font-size="12.5">`,
        `<tspan x="24" dy="0">Historical OHLCV &amp; holder-count telemetry unavailable on zero-key public RPC.</tspan>`,
        `<tspan x="24" dy="20">Connect local server (npm start) or memory-only BYOK Solscan Pro key for live curves.</tspan>`,
        `</text>`,
        `</svg>`
      ].join("");
    }

    const priceSeries = Array.isArray(history.priceSeries) ? history.priceSeries : [];
    const histSeries = Array.isArray(history.historySeries) ? history.historySeries : [];
    const priceVals = priceSeries.map((c) => (typeof c?.close === "number" && Number.isFinite(c.close) ? c.close : null));
    const hasRealHolders = typeof history.holdersStart === "number" && history.holdersStart > 0;
    const holderVals = histSeries.map((d) =>
      typeof d?.holders === "number" && (hasRealHolders ? d.holders >= 0 : d.holders > 0) ? d.holders : null
    );
    const supplyVals = histSeries.map((d) => (typeof d?.supply === "number" && d.supply > 0 ? d.supply : null));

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
      `<defs><linearGradient id="${esc(gradId)}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#38bdf8" stop-opacity="0.24"/><stop offset="100%" stop-color="#38bdf8" stop-opacity="0.01"/></linearGradient></defs>`,
      `<rect x="0" y="0" width="${W}" height="${H}" rx="12" fill="#0b1220" stroke="#1e293b"/>`,
      `<text x="18" y="24" fill="#f8fafc" font-family="ui-monospace,Consolas,monospace" font-size="13" font-weight="700">${esc(sym)} · ${esc(winLabel)} Price vs Holders vs Supply</text>`,
      `<text x="${W - 18}" y="24" text-anchor="end" fill="#38bdf8" font-family="ui-monospace,Consolas,monospace" font-size="10.5">${esc(sourceBadge)}</text>`,
      `<text x="18" y="40" fill="${flagColor}" font-family="ui-monospace,Consolas,monospace" font-size="11" font-weight="600">${esc(divergenceFlag)}</text>`
    ];

    for (let g = 0; g <= 3; g++) {
      const gy = (padT + (plotH * g) / 3).toFixed(1);
      parts.push(`<line x1="${padL}" y1="${gy}" x2="${padL + plotW}" y2="${gy}" stroke="#1e293b" stroke-dasharray="3 4"/>`);
    }

    if (pricePath) {
      parts.push(`<text x="${padL - 6}" y="${padT + 9}" text-anchor="end" fill="#64748b" font-family="ui-monospace,Consolas,monospace" font-size="9.5">${esc(fmtPrice(pricePath.max))}</text>`);
      parts.push(`<text x="${padL - 6}" y="${padT + plotH}" text-anchor="end" fill="#64748b" font-family="ui-monospace,Consolas,monospace" font-size="9.5">${esc(fmtPrice(pricePath.min))}</text>`);
      const areaD = `${pricePath.d} L${pricePath.lastX.toFixed(1)},${(padT + plotH).toFixed(1)} L${pricePath.firstX.toFixed(1)},${(padT + plotH).toFixed(1)} Z`;
      parts.push(`<path d="${areaD}" fill="url(#${esc(gradId)})"/>`);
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

    const tStart = histSeries.length >= 2 ? fmtDateTick(histSeries[0].date) : priceSeries.length >= 2 ? fmtDateTick(priceSeries[0].time) : "";
    const tEnd = histSeries.length >= 2 ? fmtDateTick(histSeries[histSeries.length - 1].date) : priceSeries.length >= 2 ? fmtDateTick(priceSeries[priceSeries.length - 1].time) : "";
    if (tStart || tEnd) {
      const ty = padT + plotH + 13;
      if (tStart) parts.push(`<text x="${padL}" y="${ty}" fill="#64748b" font-family="ui-monospace,Consolas,monospace" font-size="9.5">${esc(tStart)} UTC</text>`);
      if (tEnd) parts.push(`<text x="${padL + plotW}" y="${ty}" text-anchor="end" fill="#64748b" font-family="ui-monospace,Consolas,monospace" font-size="9.5">${esc(tEnd)} UTC</text>`);
    }

    const ly = H - 10;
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
