// SolScope v2.0.0 Zero-Key Overlay Content Script
// Closed Shadow-DOM isolated, strict textContent-only DOM API, race-safe SPA auto-detection.
(() => {
  if (window.__SOLSCOPE_OVERLAY_MOUNTED__) return;
  window.__SOLSCOPE_OVERLAY_MOUNTED__ = true;

  const BASE58_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
  const MAJOR_QUOTES = new Set([
    "So11111111111111111111111111111111111111112",
    "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB"
  ]);
  let lastScanned = "";
  let lastFailed = false;
  let scanSeq = 0;
  let drawerOpen = false;

  function hostIs(host, domain) {
    return host === domain || host.endsWith(`.${domain}`);
  }

  function extractAddressFromUrl(href) {
    try {
      const u = new URL(href);
      const host = u.hostname.toLowerCase();
      const parts = u.pathname.split("/").filter(Boolean);
      if (hostIs(host, "dexscreener.com") && parts[0] === "solana" && BASE58_RE.test(parts[1] || "")) {
        return parts[1];
      }
      if (hostIs(host, "birdeye.so")) {
        if (parts[0] === "token" && BASE58_RE.test(parts[1] || "")) return parts[1];
        if (parts[0] === "solana" && parts[1] === "token" && BASE58_RE.test(parts[2] || "")) return parts[2];
      }
      if (hostIs(host, "solscan.io") && parts[0] === "token" && BASE58_RE.test(parts[1] || "")) {
        return parts[1];
      }
      if (hostIs(host, "pump.fun")) {
        for (const seg of parts) if (BASE58_RE.test(seg)) return seg;
      }
      if (hostIs(host, "gmgn.ai") && parts[0] === "sol" && parts[1] === "token" && parts[2]) {
        const tail = parts[2].includes("_") ? parts[2].split("_").pop() : parts[2];
        if (tail && BASE58_RE.test(tail)) return tail;
      }
      if (hostIs(host, "jup.ag")) {
        const qOut = u.searchParams.get("outputMint") || u.searchParams.get("buy");
        if (qOut && BASE58_RE.test(qOut)) return qOut;
        const candidates = [];
        for (const seg of parts) {
          for (const sub of seg.split("-")) {
            if (BASE58_RE.test(sub)) candidates.push(sub);
          }
        }
        if (candidates.length > 0) {
          const nonMajor = candidates.filter((m) => !MAJOR_QUOTES.has(m));
          if (nonMajor.length > 0) return nonMajor[nonMajor.length - 1];
          return candidates[candidates.length - 1];
        }
        const qMint = u.searchParams.get("mint");
        if (qMint && BASE58_RE.test(qMint)) return qMint;
      }
    } catch {}
    return null;
  }

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function fmtUsd(v) {
    const n = Number(v);
    if (!Number.isFinite(n) || n <= 0) return "$0";
    if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
    if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
    return `$${Math.round(n)}`;
  }

  function fmtBps(v) {
    if (v === null || v === undefined || !Number.isFinite(Number(v))) return "N/A";
    return `${(Number(v) / 100).toFixed(2)}%`;
  }

  const host = document.createElement("div");
  host.style.cssText = "position:fixed;right:18px;bottom:18px;z-index:2147483647;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,sans-serif;";
  const shadow = host.attachShadow({ mode: "closed" });

  const style = document.createElement("style");
  style.textContent = `
    .wrap { display:flex; flex-direction:column; align-items:flex-end; gap:10px; }
    .pill { display:flex; align-items:center; gap:9px; padding:9px 14px; border-radius:999px; border:1px solid rgba(20,241,149,0.45); background:rgba(6,12,26,0.94); color:#e6eef8; font-size:13px; font-weight:700; cursor:pointer; box-shadow:0 12px 32px rgba(0,0,0,0.48); backdrop-filter:blur(12px); transition:transform 150ms cubic-bezier(.22,1,.36,1),border-color 150ms ease; }
    .pill:hover { transform:translateY(-2px); border-color:#14f195; }
    .pill.v-allow { border-color:rgba(20,241,149,0.75); }
    .pill.v-limit { border-color:rgba(245,158,11,0.85); }
    .pill.v-block { border-color:rgba(244,63,94,0.9); background:rgba(28,8,18,0.96); }
    .dot { width:9px; height:9px; border-radius:50%; background:#00d4ff; flex:0 0 auto; }
    .v-allow .dot { background:#14f195; box-shadow:0 0 8px #14f195; }
    .v-limit .dot { background:#f59e0b; box-shadow:0 0 8px #f59e0b; }
    .v-block .dot { background:#f43f5e; box-shadow:0 0 8px #f43f5e; }
    .drawer { width:348px; max-width:calc(100vw - 28px); border-radius:16px; border:1px solid rgba(148,163,184,0.28); background:rgba(7,14,29,0.97); color:#e6eef8; padding:14px; box-shadow:0 18px 48px rgba(0,0,0,0.65); backdrop-filter:blur(16px); display:none; }
    .drawer.open { display:block; }
    .hdr { display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:10px; }
    .title { font-size:14px; font-weight:800; color:#f8fafc; }
    .sub { font-size:11px; color:#94a3b8; font-family:ui-monospace,Consolas,monospace; }
    .badge { padding:3px 9px; border-radius:999px; font-size:11px; font-weight:800; letter-spacing:0.03em; }
    .b-allow { background:rgba(20,241,149,0.16); color:#14f195; border:1px solid rgba(20,241,149,0.45); }
    .b-limit { background:rgba(245,158,11,0.16); color:#fbbf24; border:1px solid rgba(245,158,11,0.45); }
    .b-block { background:rgba(244,63,94,0.18); color:#fb7185; border:1px solid rgba(244,63,94,0.55); }
    .grid { display:grid; grid-template-columns:1fr 1fr; gap:8px; margin:10px 0; }
    .cell { background:rgba(15,23,42,0.82); border:1px solid rgba(148,163,184,0.16); border-radius:10px; padding:8px 10px; }
    .ck { font-size:10px; text-transform:uppercase; letter-spacing:0.05em; color:#94a3b8; margin-bottom:3px; }
    .cv { font-size:12.5px; font-weight:700; color:#f1f5f9; }
    .reasons { display:flex; flex-direction:column; gap:5px; margin:8px 0 11px; }
    .r-item { font-size:11.5px; line-height:1.35; padding:6px 8px; border-radius:8px; background:rgba(244,63,94,0.11); border-left:3px solid #f43f5e; color:#fecdd3; }
    .r-item.warn { background:rgba(245,158,11,0.11); border-left-color:#f59e0b; color:#fde68a; }
    .actions { display:flex; gap:8px; margin-top:8px; }
    .btn { flex:1; text-align:center; padding:8px 10px; border-radius:10px; font-size:12px; font-weight:700; text-decoration:none; cursor:pointer; border:1px solid rgba(20,241,149,0.45); background:rgba(20,241,149,0.14); color:#14f195; }
    .btn:hover { background:rgba(20,241,149,0.24); }
    .btn-ghost { flex:0 0 auto; border-color:rgba(148,163,184,0.3); background:transparent; color:#cbd5e1; }
    .foot { margin-top:8px; font-size:10px; color:#64748b; text-align:center; }
  `;
  shadow.appendChild(style);

  const wrap = el("div", "wrap");
  const drawer = el("div", "drawer");
  const pill = el("button", "pill");
  pill.type = "button";
  const pillDot = el("span", "dot");
  const pillText = el("span", "", "SolScope");
  pill.append(pillDot, pillText);
  wrap.append(drawer, pill);
  shadow.appendChild(wrap);

  pill.addEventListener("click", () => {
    if (lastFailed) {
      lastScanned = "";
      lastFailed = false;
      scanCurrentPage(true);
      return;
    }
    drawerOpen = !drawerOpen;
    drawer.classList.toggle("open", drawerOpen);
  });

  function clearNode(n) {
    while (n.firstChild) n.removeChild(n.firstChild);
  }

  function renderDrawer(d) {
    clearNode(drawer);
    if (!d) return;
    if (!d.ok) {
      drawer.appendChild(el("div", "title", "SolScope Audit Unavailable"));
      drawer.appendChild(el("div", "sub", d.error || "Public RPC rate-limited"));
      const actions = el("div", "actions");
      const retryBtn = el("button", "btn", "Retry Scan");
      retryBtn.type = "button";
      retryBtn.addEventListener("click", () => {
        lastScanned = "";
        lastFailed = false;
        scanCurrentPage(true);
      });
      actions.appendChild(retryBtn);
      drawer.appendChild(actions);
      return;
    }
    const vClass = d.verdict === "BLOCK" ? "b-block" : d.verdict === "LIMIT" ? "b-limit" : "b-allow";
    const hdr = el("div", "hdr");
    const left = el("div");
    left.appendChild(el("div", "title", `${d.symbol} — SolScope v${d.version}`));
    left.appendChild(el("div", "sub", `${d.mint.slice(0, 6)}...${d.mint.slice(-6)} · ${d.isToken2022 ? `Token-2022 (${d.extensionCount} TLV)` : "SPL Token"}`));
    hdr.append(left, el("span", `badge ${vClass}`, `${d.verdict} · ${d.score}/100`));
    drawer.appendChild(hdr);

    const grid = el("div", "grid");
    const taxStr = d.pendingTransferFeeBps > d.transferFeeBps
      ? `${(d.transferFeeBps / 100).toFixed(2)}% -> ${(d.pendingTransferFeeBps / 100).toFixed(2)}% PENDING`
      : d.transferFeeBps > 0
        ? `${(d.transferFeeBps / 100).toFixed(2)}% (${d.transferFeeBps} bps)`
        : "0% (0 bps)";
    const cells = [
      ["Drain / Auth", d.permanentDelegate ? "PERM DELEGATE" : (d.freezeAuthority || d.mintAuthority) ? `${d.mintAuthority ? "Mint" : ""}${d.mintAuthority && d.freezeAuthority ? "+" : ""}${d.freezeAuthority ? "Freeze" : ""}` : "Revoked"],
      ["Transfer Tax", taxStr],
      ["$1k / $10k Exit", `${fmtBps(d.effective1kBps)} / ${fmtBps(d.effective10kBps)}`],
      ["Depth / LP", `${fmtUsd(d.topPoolLiquidityUsd)} · ${d.lpStatus}`]
    ];
    for (const [k, v] of cells) {
      const c = el("div", "cell");
      c.append(el("div", "ck", k), el("div", "cv", v));
      grid.appendChild(c);
    }
    drawer.appendChild(grid);

    const reasons = el("div", "reasons");
    if (d.hardBlocks?.length) {
      for (const hb of d.hardBlocks.slice(0, 3)) reasons.appendChild(el("div", "r-item", `HARD BLOCK: ${hb}`));
    } else if (d.limitReasons?.length) {
      for (const lr of d.limitReasons.slice(0, 3)) reasons.appendChild(el("div", "r-item warn", `LIMIT: ${lr}`));
    } else {
      for (const f of (d.topFactors || []).slice(0, 2)) reasons.appendChild(el("div", "r-item warn", `${f.title} (+${f.points})`));
    }
    if (reasons.childNodes.length) drawer.appendChild(reasons);

    const actions = el("div", "actions");
    const openLink = el("a", "btn", "Full TLV X-Ray & Cabal Graph ↗");
    openLink.href = d.fullReportUrl;
    openLink.target = "_blank";
    openLink.rel = "noopener noreferrer";
    const closeBtn = el("button", "btn btn-ghost", "Hide");
    closeBtn.type = "button";
    closeBtn.addEventListener("click", () => {
      drawerOpen = false;
      drawer.classList.remove("open");
    });
    actions.append(openLink, closeBtn);
    drawer.appendChild(actions);
    drawer.appendChild(el("div", "foot", "Zero-API-key local binary decode · Advisory research telemetry"));
  }

  function setPillState(cls, label) {
    pill.className = `pill ${cls || ""}`.trim();
    pillText.textContent = label;
  }

  function scanCurrentPage(force = false) {
    const addr = extractAddressFromUrl(location.href);
    if (!addr) {
      drawerOpen = false;
      drawer.classList.remove("open");
      drawer.textContent = "";
      if (host.isConnected) host.remove();
      lastScanned = "";
      lastFailed = false;
      scanSeq += 1;
      return;
    }
    if (!host.isConnected) document.documentElement.appendChild(host);
    if (!force && addr === lastScanned) return;
    drawerOpen = false;
    drawer.classList.remove("open");
    drawer.textContent = "";
    lastScanned = addr;
    lastFailed = false;
    const reqSeq = ++scanSeq;
    setPillState("", "SolScope scanning...");
    chrome.runtime.sendMessage({ type: "SOLSCOPE_AUDIT_MINT", input: addr }, (res) => {
      if (reqSeq !== scanSeq || addr !== lastScanned) return;
      if (chrome.runtime.lastError || !res) {
        lastScanned = "";
        lastFailed = true;
        setPillState("v-limit", "SolScope: retry");
        renderDrawer({ ok: false, error: chrome.runtime.lastError?.message || "Extension service worker unreachable" });
        return;
      }
      if (!res.ok) {
        lastFailed = true;
        setPillState("v-limit", "SolScope: retry");
      } else {
        lastFailed = false;
        const cls = res.verdict === "BLOCK" ? "v-block" : res.verdict === "LIMIT" ? "v-limit" : "v-allow";
        setPillState(cls, `SolScope: ${res.verdict} ${res.score}/100`);
      }
      renderDrawer(res);
    });
  }

  scanCurrentPage();
  let lastHref = location.href;
  setInterval(() => {
    if (location.href !== lastHref) {
      lastHref = location.href;
      scanCurrentPage();
    } else if (lastScanned && !host.isConnected) {
      document.documentElement.appendChild(host);
    }
  }, 1200);
})();
