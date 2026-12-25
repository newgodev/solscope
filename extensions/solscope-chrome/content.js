// SolScope v2.1.0 Sider-Style Docked Right-Edge Handle & Closed Shadow-DOM Sidebar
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
  let lastResult = null;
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
  host.style.cssText = "position:fixed;right:0;top:0;height:100vh;width:0;z-index:2147483647;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,sans-serif;pointer-events:none;";
  const shadow = host.attachShadow({ mode: "closed" });

  const style = document.createElement("style");
  style.textContent = `
    :host { all: initial; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, sans-serif; }
    .edge-handle {
      position: fixed;
      right: 0;
      top: 42%;
      transform: translateY(-50%);
      pointer-events: auto;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 6px;
      padding: 11px 8px 11px 10px;
      border-radius: 14px 0 0 14px;
      border: 1px solid rgba(20,241,149,0.5);
      border-right: none;
      background: rgba(9,11,16,0.96);
      color: #eef4fc;
      cursor: pointer;
      box-shadow: -6px 10px 28px rgba(0,0,0,0.55);
      backdrop-filter: blur(14px);
      transition: transform 180ms cubic-bezier(.22,1,.36,1), padding 160ms ease, border-color 150ms ease;
    }
    .edge-handle:hover { padding-right: 12px; border-color: #10b981; }
    .edge-handle.shifted { transform: translate(calc(-1 * min(384px, 92vw)), -50%); }
    .edge-handle.v-allow { border-color: rgba(20,241,149,0.8); }
    .edge-handle.v-limit { border-color: rgba(245,158,11,0.9); }
    .edge-handle.v-block { border-color: rgba(244,63,94,0.95); background: rgba(30,8,18,0.97); }
    .dot { width: 10px; height: 10px; border-radius: 50%; background: #00d4ff; box-shadow: 0 0 8px #00d4ff; }
    .v-allow .dot { background: #10b981; box-shadow: 0 0 10px #10b981; }
    .v-limit .dot { background: #f59e0b; box-shadow: 0 0 10px #f59e0b; }
    .v-block .dot { background: #ef4444; box-shadow: 0 0 10px #ef4444; }
    .edge-code { font-size: 10px; font-weight: 800; letter-spacing: 0.04em; color: #f8fafc; }
    .edge-score { font-size: 10px; font-weight: 700; color: #94a3b8; font-family: ui-monospace, Consolas, monospace; }
    .sidebar {
      position: fixed;
      top: 0;
      right: 0;
      width: 384px;
      max-width: 92vw;
      height: 100vh;
      pointer-events: none;
      visibility: hidden;
      display: flex;
      flex-direction: column;
      background: rgba(10,13,20,0.98);
      border-left: 1px solid rgba(148,163,184,0.28);
      color: #eef4fc;
      box-shadow: none;
      backdrop-filter: blur(18px);
      transform: translateX(100%);
      transition: transform 220ms cubic-bezier(.22,1,.36,1);
      overflow-y: auto;
      padding: 14px;
      box-sizing: border-box;
      gap: 10px;
    }
    .sidebar.open { transform: translateX(0); pointer-events: auto; visibility: visible; box-shadow: -16px 0 48px rgba(0,0,0,0.7); }
    .hdr { display:flex; align-items:center; justify-content:space-between; gap:8px; padding-bottom:10px; border-bottom:1px solid rgba(148,163,184,0.2); }
    .title { font-size:15px; font-weight:800; color:#f8fafc; }
    .sub { font-size:11px; color:#94a3b8; font-family:ui-monospace,Consolas,monospace; margin-top:2px; }
    .badge { padding:4px 10px; border-radius:999px; font-size:11px; font-weight:800; letter-spacing:0.04em; white-space:nowrap; }
    .b-allow { background:rgba(20,241,149,0.16); color:#10b981; border:1px solid rgba(20,241,149,0.45); }
    .b-limit { background:rgba(245,158,11,0.16); color:#fbbf24; border:1px solid rgba(245,158,11,0.45); }
    .b-block { background:rgba(244,63,94,0.18); color:#fb7185; border:1px solid rgba(244,63,94,0.55); }
    .grid { display:grid; grid-template-columns:1fr 1fr; gap:8px; }
    .cell { background:rgba(15,23,42,0.85); border:1px solid rgba(148,163,184,0.18); border-radius:10px; padding:9px 10px; }
    .ck { font-size:10px; text-transform:uppercase; letter-spacing:0.05em; color:#94a3b8; margin-bottom:3px; }
    .cv { font-size:12.5px; font-weight:700; color:#f1f5f9; }
    .tlv-row { display:flex; flex-wrap:wrap; gap:5px; }
    .tlv-chip { font-size:10.5px; font-family:ui-monospace,Consolas,monospace; padding:3px 7px; border-radius:6px; background:rgba(0,212,255,0.1); border:1px solid rgba(0,212,255,0.3); color:#7dd3fc; }
    .reasons { display:flex; flex-direction:column; gap:6px; }
    .r-item { font-size:11.5px; line-height:1.4; padding:7px 9px; border-radius:8px; background:rgba(244,63,94,0.11); border-left:3px solid #ef4444; color:#fecdd3; }
    .r-item.warn { background:rgba(245,158,11,0.11); border-left-color:#f59e0b; color:#fde68a; }
    .actions { display:flex; gap:8px; margin-top:4px; }
    .btn { flex:1; text-align:center; padding:9px 10px; border-radius:10px; font-size:12px; font-weight:700; text-decoration:none; cursor:pointer; border:1px solid rgba(20,241,149,0.45); background:rgba(20,241,149,0.14); color:#10b981; }
    .btn:hover { background:rgba(20,241,149,0.24); }
    .btn-ghost { flex:0 0 auto; border-color:rgba(148,163,184,0.3); background:rgba(15,23,42,0.8); color:#cbd5e1; }
    .foot { margin-top:auto; padding-top:8px; border-top:1px solid rgba(148,163,184,0.18); font-size:10.5px; color:#64748b; text-align:center; }
  `;
  shadow.appendChild(style);

  const sidebar = el("aside", "sidebar");
  const handle = el("button", "edge-handle");
  handle.type = "button";
  handle.title = "Open SolScope Sidebar";
  const handleDot = el("span", "dot");
  const handleCode = el("span", "edge-code", "SOL");
  const handleScore = el("span", "edge-score", "...");
  handle.append(handleDot, handleCode, handleScore);
  shadow.append(sidebar, handle);

  sidebar.inert = true;
  function setDrawerOpen(open) {
    drawerOpen = Boolean(open);
    sidebar.inert = !drawerOpen;
    sidebar.classList.toggle("open", drawerOpen);
    handle.classList.toggle("shifted", drawerOpen);
  }

  handle.addEventListener("click", () => {
    if (lastFailed) {
      lastScanned = "";
      lastFailed = false;
      scanCurrentPage(true);
      return;
    }
    if (drawerOpen) {
      setDrawerOpen(false);
      return;
    }
    // Try opening Chrome's native persistent Side Panel first; fall back smoothly to full-height Shadow-DOM sidebar.
    chrome.runtime.sendMessage({ type: "SOLSCOPE_OPEN_SIDEPANEL" }, (res) => {
      if (chrome.runtime.lastError || !res || !res.opened) {
        setDrawerOpen(true);
      }
    });
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && drawerOpen) setDrawerOpen(false);
  });

  function clearNode(n) {
    while (n.firstChild) n.removeChild(n.firstChild);
  }

  function renderSidebar(d) {
    clearNode(sidebar);
    if (!d) return;
    if (!d.ok) {
      const hdr = el("div", "hdr");
      hdr.append(el("div", "title", "SolScope Sidebar"), (() => {
        const c = el("button", "btn btn-ghost", "✕");
        c.type = "button";
        c.addEventListener("click", () => setDrawerOpen(false));
        return c;
      })());
      sidebar.appendChild(hdr);
      sidebar.appendChild(el("div", "sub", d.error || "Public RPC rate-limited"));
      const actions = el("div", "actions");
      const retryBtn = el("button", "btn", "Retry Live Scan");
      retryBtn.type = "button";
      retryBtn.addEventListener("click", () => {
        lastScanned = "";
        lastFailed = false;
        scanCurrentPage(true);
      });
      actions.appendChild(retryBtn);
      sidebar.appendChild(actions);
      return;
    }

    const vClass = d.verdict === "BLOCK" ? "b-block" : d.verdict === "LIMIT" ? "b-limit" : "b-allow";
    const hdr = el("div", "hdr");
    const left = el("div");
    left.appendChild(el("div", "title", `${d.symbol} — SolScope v2.1.0`));
    left.appendChild(el("div", "sub", `${d.mint.slice(0, 6)}...${d.mint.slice(-6)} · ${d.isToken2022 ? `Token-2022 (${d.extensionCount} TLV)` : "SPL Token"}`));
    const rightWrap = el("div", "", "");
    rightWrap.style.cssText = "display:flex;align-items:center;gap:6px;";
    const closeTop = el("button", "btn btn-ghost", "✕");
    closeTop.type = "button";
    closeTop.style.cssText = "padding:4px 8px;";
    closeTop.addEventListener("click", () => setDrawerOpen(false));
    rightWrap.append(el("span", `badge ${vClass}`, `${d.verdict} · ${d.score}`), closeTop);
    hdr.append(left, rightWrap);
    sidebar.appendChild(hdr);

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
      ["Depth / LP", `${fmtUsd(d.topPoolLiquidityUsd)} · ${d.lpStatus}`],
      ["24h Volume", fmtUsd(d.totalVolume24hUsd)],
      ["Top-10 Owner", d.top10Pct !== null && d.top10Pct !== undefined ? `${d.top10Pct}%` : "N/A"]
    ];
    for (const [k, v] of cells) {
      const c = el("div", "cell");
      c.append(el("div", "ck", k), el("div", "cv", v));
      grid.appendChild(c);
    }
    sidebar.appendChild(grid);

    if (Array.isArray(d.extensions) && d.extensions.length > 0) {
      const tlvRow = el("div", "tlv-row");
      for (const ext of d.extensions.slice(0, 10)) {
        tlvRow.appendChild(el("span", "tlv-chip", ext));
      }
      sidebar.appendChild(tlvRow);
    }

    const reasons = el("div", "reasons");
    if (d.hardBlocks?.length) {
      for (const hb of d.hardBlocks.slice(0, 4)) reasons.appendChild(el("div", "r-item", `HARD BLOCK: ${hb}`));
    } else if (d.limitReasons?.length) {
      for (const lr of d.limitReasons.slice(0, 4)) reasons.appendChild(el("div", "r-item warn", `LIMIT: ${lr}`));
    }
    for (const f of (d.topFactors || []).slice(0, 4)) {
      reasons.appendChild(el("div", `r-item ${f.severity === "critical" || f.severity === "high" ? "" : "warn"}`.trim(), `${f.title} (+${f.points})`));
    }
    if (reasons.childNodes.length) sidebar.appendChild(reasons);

    const actions = el("div", "actions");
    const openLink = el("a", "btn", "Full TLV X-Ray & Cabal Graph ↗");
    openLink.href = (typeof d.fullReportUrl === "string" && d.fullReportUrl.startsWith("https://solanasolscope.com/")) ? d.fullReportUrl : "https://solanasolscope.com/";
    openLink.target = "_blank";
    openLink.rel = "noopener noreferrer";
    const rescanBtn = el("button", "btn btn-ghost", "Rescan");
    rescanBtn.type = "button";
    rescanBtn.addEventListener("click", () => {
      lastScanned = "";
      scanCurrentPage(true);
    });
    actions.append(openLink, rescanBtn);
    sidebar.appendChild(actions);
    sidebar.appendChild(el("div", "foot", "Tip: Click the SolScope Chrome toolbar icon to pin the persistent Side Panel across all tabs."));
  }

  function setHandleState(cls, code, score) {
    handle.className = `edge-handle ${cls || ""} ${drawerOpen ? "shifted" : ""}`.trim();
    handleCode.textContent = code;
    handleScore.textContent = score;
  }

  function scanCurrentPage(force = false) {
    const addr = extractAddressFromUrl(location.href);
    if (!addr) {
      setDrawerOpen(false);
      clearNode(sidebar);
      if (host.isConnected) host.remove();
      lastScanned = "";
      lastFailed = false;
      lastResult = null;
      scanSeq += 1;
      return;
    }
    if (!host.isConnected) document.documentElement.appendChild(host);
    if (!force && addr === lastScanned) return;
    clearNode(sidebar);
    const loadHdr = el("div", "hdr");
    const closeLoad = el("button", "btn btn-ghost", "✕");
    closeLoad.type = "button";
    closeLoad.addEventListener("click", () => setDrawerOpen(false));
    loadHdr.append(el("div", "title", "SolScope Scanning..."), closeLoad);
    sidebar.append(loadHdr, el("div", "sub", `Decoding ${addr.slice(0, 8)}...${addr.slice(-6)} on Mainnet...`));
    lastScanned = addr;
    lastFailed = false;
    const reqSeq = ++scanSeq;
    setHandleState("", "SCAN", "...");
    try {
    chrome.runtime.sendMessage({ type: "SOLSCOPE_AUDIT_MINT", input: addr }, (res) => {
      if (reqSeq !== scanSeq || addr !== lastScanned) return;
      if (chrome.runtime.lastError || !res) {
        lastScanned = "";
        lastFailed = true;
        setHandleState("v-limit", "ERR", "retry");
        renderSidebar({ ok: false, error: chrome.runtime.lastError?.message || "Extension service worker unreachable" });
        return;
      }
      lastResult = res;
      if (!res.ok) {
        lastFailed = true;
        setHandleState("v-limit", "ERR", "retry");
      } else {
        lastFailed = false;
        const cls = res.verdict === "BLOCK" ? "v-block" : res.verdict === "LIMIT" ? "v-limit" : "v-allow";
        const shortCode = res.verdict === "BLOCK" ? "BLK" : res.verdict === "LIMIT" ? "LIM" : "OK";
        setHandleState(cls, shortCode, String(res.score));
      }
      renderSidebar(res);
    });
    } catch { lastFailed = true; setHandleState("v-limit", "ERR", "reload"); }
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
