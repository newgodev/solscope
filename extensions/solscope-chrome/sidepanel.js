// SolScope v2.1.0 Persistent Sider-Style Chrome Side Panel Controller
// Strict textContent-only DOM API, race-guarded reqSeq, live active-page auto-sync.
const BASE58_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const DANGER_TLV = new Set(["PermanentDelegate", "TransferHook", "TransferFeeConfig", "Pausable", "DefaultAccountState", "NonTransferable", "MintCloseAuthority"]);

const tMint = document.getElementById("tMint");
const tTx = document.getElementById("tTx");
const pMint = document.getElementById("pMint");
const pTx = document.getElementById("pTx");
const mintIn = document.getElementById("mintIn");
const txIn = document.getElementById("txIn");
const out = document.getElementById("out");
const syncDot = document.getElementById("syncDot");
const syncText = document.getElementById("syncText");
const refreshBtn = document.getElementById("refreshBtn");
const histWrap = document.getElementById("histWrap");
const histRow = document.getElementById("histRow");

let reqSeq = 0;
let activeMode = "mint";
let currentMint = null;

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function clearNode(n) {
  while (n.firstChild) n.removeChild(n.firstChild);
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

function extractAddressOrMint(raw) {
  const s = String(raw || "").trim();
  if (BASE58_RE.test(s)) return s;
  try {
    const u = new URL(s);
    for (const key of ["outputMint", "buy", "mint"]) {
      const q = u.searchParams.get(key);
      if (q && BASE58_RE.test(q)) return q;
    }
    const parts = u.pathname.split("/").filter(Boolean);
    for (let i = parts.length - 1; i >= 0; i--) {
      const seg = parts[i];
      if (BASE58_RE.test(seg)) return seg;
      const tail = seg.includes("_") ? seg.split("_").pop() : seg.includes("-") ? seg.split("-").pop() : "";
      if (tail && BASE58_RE.test(tail)) return tail;
    }
  } catch {}
  return s;
}

function setMode(mode) {
  activeMode = mode === "tx" ? "tx" : "mint";
  reqSeq += 1;
  const isMint = activeMode === "mint";
  tMint.classList.toggle("active", isMint);
  tTx.classList.toggle("active", !isMint);
  pMint.style.display = isMint ? "" : "none";
  pTx.style.display = isMint ? "none" : "";
}

tMint.addEventListener("click", () => setMode("mint"));
tTx.addEventListener("click", () => setMode("tx"));

function renderStatusCard(title, detail, isErr = false) {
  clearNode(out);
  const box = el("div", `hero ${isErr ? "v-limit" : ""}`.trim());
  box.appendChild(el("div", "tok-sym", title));
  box.appendChild(el("div", "tok-name", detail));
  out.appendChild(box);
}

function renderHistory(history) {
  if (!Array.isArray(history) || history.length === 0) {
    histWrap.style.display = "none";
    return;
  }
  histWrap.style.display = "";
  clearNode(histRow);
  for (const h of history.slice(0, 6)) {
    const cls = h.verdict === "BLOCK" ? "h-block" : h.verdict === "LIMIT" ? "h-limit" : "h-allow";
    const btn = el("button", `hist-pill ${cls}`, `${h.symbol} · ${h.score}`);
    btn.type = "button";
    btn.title = h.mint;
    btn.addEventListener("click", () => {
      setMode("mint");
      mintIn.value = h.mint;
      runMint(h.mint, false);
    });
    histRow.appendChild(btn);
  }
}

function renderMintResult(res) {
  if (!res || !res.ok) {
    renderStatusCard("Audit Failed", res?.error || "Public RPC unreachable — retry in a moment.", true);
    return;
  }
  currentMint = res.mint;
  refreshBtn.style.display = "";
  syncDot.classList.add("live");
  syncText.textContent = res.sourceHost
    ? `Synced live from ${res.sourceHost} · ${res.symbol}`
    : `Live Mainnet Audit · ${res.symbol}`;

  clearNode(out);
  const vCls = res.verdict === "BLOCK" ? "v-block" : res.verdict === "LIMIT" ? "v-limit" : "v-allow";
  const vpCls = res.verdict === "BLOCK" ? "vp-block" : res.verdict === "LIMIT" ? "vp-limit" : "vp-allow";
  const barColor = res.verdict === "BLOCK" ? "#f43f5e" : res.verdict === "LIMIT" ? "#f59e0b" : "#14f195";

  const hero = el("div", `hero ${vCls}`);
  const top = el("div", "hero-top");
  const left = el("div");
  left.appendChild(el("div", "tok-sym", res.symbol));
  left.appendChild(el("div", "tok-name", `${res.name} · ${res.isToken2022 ? `Token-2022 (${res.extensionCount} TLV)` : "SPL Token"}`));
  const mintChip = el("button", "tok-mint", `${res.mint.slice(0, 8)}...${res.mint.slice(-6)} · Copy`);
  mintChip.type = "button";
  mintChip.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(res.mint);
      mintChip.textContent = "Copied Mint Address ✓";
      setTimeout(() => { mintChip.textContent = `${res.mint.slice(0, 8)}...${res.mint.slice(-6)} · Copy`; }, 1400);
    } catch {}
  });
  left.appendChild(mintChip);
  top.append(left, el("span", `verdict-pill ${vpCls}`, `${res.verdict} · ${res.score}/100`));
  hero.appendChild(top);

  const track = el("div", "score-bar-track");
  const fill = el("div", "score-bar-fill");
  fill.style.width = `${Math.max(4, Math.min(100, Number(res.score || 0)))}%`;
  fill.style.background = barColor;
  track.appendChild(fill);
  hero.appendChild(track);
  out.appendChild(hero);

  const grid = el("div", "grid");
  const authVal = res.permanentDelegate
    ? "PERM DELEGATE"
    : (res.mintAuthority || res.freezeAuthority)
      ? `${res.mintAuthority ? "Mint" : ""}${res.mintAuthority && res.freezeAuthority ? "+" : ""}${res.freezeAuthority ? "Freeze" : ""}`
      : "Revoked";
  const authTone = res.permanentDelegate ? "bad" : (res.mintAuthority || res.freezeAuthority) ? "warn" : "good";
  const taxVal = res.pendingTransferFeeBps > res.transferFeeBps
    ? `${(res.transferFeeBps / 100).toFixed(2)}% -> ${(res.pendingTransferFeeBps / 100).toFixed(2)}% PENDING`
    : res.transferFeeBps > 0
      ? `${(res.transferFeeBps / 100).toFixed(2)}% (${res.transferFeeBps} bps)`
      : "0% (0 bps)";
  const taxTone = res.pendingTransferFeeBps > res.transferFeeBps || res.transferFeeBps >= 500 ? "bad" : res.transferFeeBps > 0 ? "warn" : "good";

  const metrics = [
    ["Authority / Drain", authVal, authTone],
    ["Transfer Tax", taxVal, taxTone],
    ["$1k / $10k Exit", `${fmtBps(res.effective1kBps)} / ${fmtBps(res.effective10kBps)}`, ""],
    ["Liquidity & LP", `${fmtUsd(res.topPoolLiquidityUsd)} · ${res.lpStatus}`, res.lpStatus === "unlocked" ? "bad" : res.lpStatus === "locked" || res.lpStatus === "burned" ? "good" : ""],
    ["24h Volume", fmtUsd(res.totalVolume24hUsd), ""],
    ["Top-10 Owner", res.top10Pct !== null && res.top10Pct !== undefined ? `${res.top10Pct}%` : "N/A", Number(res.top10Pct) >= 50 ? "warn" : ""]
  ];
  for (const [k, v, tone] of metrics) {
    const m = el("div", "metric");
    m.append(el("div", "mk", k), el("div", `mv ${tone}`.trim(), v));
    grid.appendChild(m);
  }
  out.appendChild(grid);

  if (Array.isArray(res.extensions) && res.extensions.length > 0) {
    const tlvCard = el("div", "card");
    tlvCard.appendChild(el("div", "mk", `Decoded Token-2022 TLV Extensions (${res.extensions.length})`));
    const row = el("div", "tlv-list");
    for (const ext of res.extensions) {
      row.appendChild(el("span", `tlv-tag ${DANGER_TLV.has(ext) ? "danger" : ""}`.trim(), ext));
    }
    tlvCard.appendChild(row);
    out.appendChild(tlvCard);
  }

  const flags = el("div", "flags");
  if (Array.isArray(res.hardBlocks) && res.hardBlocks.length > 0) {
    for (const hb of res.hardBlocks) flags.appendChild(el("div", "flag-item", `HARD BLOCK: ${hb}`));
  }
  if (Array.isArray(res.limitReasons) && res.limitReasons.length > 0) {
    for (const lr of res.limitReasons) flags.appendChild(el("div", "flag-item warn", `LIMIT: ${lr}`));
  }
  for (const f of (res.topFactors || []).slice(0, 5)) {
    const cls = f.severity === "critical" || f.severity === "high" ? "flag-item" : "flag-item warn";
    flags.appendChild(el("div", cls, `${f.title} (+${f.points})`));
  }
  if (flags.childNodes.length === 0) {
    flags.appendChild(el("div", "flag-item good", "No critical mint traps or drain vectors detected."));
  }
  out.appendChild(flags);

  if (res.fullReportUrl) {
    const a = el("a", "action-link", "Open Full TLV X-Ray & Cabal Graph ↗");
    a.href = res.fullReportUrl;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    out.appendChild(a);
  }
}

function renderTxResult(res) {
  clearNode(out);
  if (!res || !res.ok) {
    renderStatusCard("Blocked (Parse Error)", res?.error || "Malformed Base64 transaction payload", true);
    return;
  }
  const isBlocked = !res.allowSign || res.policyDecision === "DENY" || res.verdict === "DRAINER_BLOCK" || res.verdict === "REJECTED";
  const isWarn = !isBlocked && (res.policyDecision === "WARN" || res.verdict === "WARN");
  const vCls = isBlocked ? "v-block" : isWarn ? "v-limit" : "v-allow";
  const vpCls = isBlocked ? "vp-block" : isWarn ? "vp-limit" : "vp-allow";

  const hero = el("div", `hero ${vCls}`);
  const top = el("div", "hero-top");
  const left = el("div");
  left.appendChild(el("div", "tok-sym", isBlocked ? "DO NOT SIGN" : isWarn ? "REVIEW CAREFULLY" : "SAFE TO SIGN"));
  left.appendChild(el("div", "tok-name", `Firewall: ${res.verdict} · Policy Gate: ${res.policyDecision}`));
  top.append(left, el("span", `verdict-pill ${vpCls}`, `${res.score}/100 · allowSign=${res.allowSign}`));
  hero.appendChild(top);
  out.appendChild(hero);

  const flags = el("div", "flags");
  if (Array.isArray(res.findings) && res.findings.length > 0) {
    for (const f of res.findings) {
      flags.appendChild(el("div", "flag-item", `[${f.id}] ${f.title}${f.detail ? ` — ${f.detail}` : ""}`));
    }
  } else {
    flags.appendChild(el("div", "flag-item good", "No drainer instructions (DRN-001..014) detected in raw wire bytes."));
  }
  if (Array.isArray(res.policyViolations) && res.policyViolations.length > 0) {
    for (const v of res.policyViolations) {
      flags.appendChild(el("div", "flag-item", `Policy ${v.code}: ${v.message}`));
    }
  }
  if (res.firewallDigest) {
    flags.appendChild(el("div", "flag-item warn", `SHA-256 Digest: ${String(res.firewallDigest).slice(0, 28)}...`));
  }
  out.appendChild(flags);
}

function runMint(inputOverride, forceRefresh = false) {
  const clean = extractAddressOrMint(inputOverride !== undefined ? inputOverride : mintIn.value);
  if (!clean) return;
  mintIn.value = clean;
  const mySeq = ++reqSeq;
  renderStatusCard("Scanning Solana Mainnet...", `Decoding raw binary mint bytes for ${clean.slice(0, 12)}...`);
  chrome.runtime.sendMessage({ type: "SOLSCOPE_AUDIT_MINT", input: clean, forceRefresh }, (res) => {
    if (mySeq !== reqSeq || activeMode !== "mint") return;
    if (chrome.runtime.lastError || !res) {
      renderStatusCard("Audit Error", chrome.runtime.lastError?.message || "Service worker unavailable", true);
      return;
    }
    renderMintResult(res);
    chrome.runtime.sendMessage({ type: "SOLSCOPE_GET_LATEST" }, (snap) => {
      if (!chrome.runtime.lastError && snap?.ok) renderHistory(snap.history);
    });
  });
}

function runTx() {
  const raw = txIn.value.trim();
  if (!raw) return;
  const mySeq = ++reqSeq;
  chrome.runtime.sendMessage({ type: "SOLSCOPE_AUDIT_TX", rawBase64: raw }, (res) => {
    if (mySeq !== reqSeq || activeMode !== "tx") return;
    if (chrome.runtime.lastError || !res) {
      renderStatusCard("Blocked (Error)", chrome.runtime.lastError?.message || "Tx audit failed", true);
      return;
    }
    renderTxResult(res);
  });
}

document.getElementById("scanMint").addEventListener("click", () => runMint(undefined, false));
mintIn.addEventListener("keydown", (e) => { if (e.key === "Enter") runMint(undefined, false); });
refreshBtn.addEventListener("click", () => { if (currentMint) runMint(currentMint, true); });

document.getElementById("pasteMint").addEventListener("click", async () => {
  try {
    const t = await navigator.clipboard.readText();
    if (t) {
      const addr = extractAddressOrMint(t);
      mintIn.value = addr;
      runMint(addr, false);
    }
  } catch {}
});

for (const chip of document.querySelectorAll(".chip[data-mint]")) {
  chip.addEventListener("click", () => {
    setMode("mint");
    const m = chip.getAttribute("data-mint");
    if (m) runMint(m, false);
  });
}

document.getElementById("scanTx").addEventListener("click", runTx);
document.getElementById("pasteTx").addEventListener("click", async () => {
  try {
    const t = await navigator.clipboard.readText();
    if (t) { txIn.value = t.trim(); runTx(); }
  } catch {}
});

document.getElementById("demoDrainer").addEventListener("click", () => {
  const mySeq = ++reqSeq;
  chrome.runtime.sendMessage({ type: "SOLSCOPE_DEMO_DRAINER" }, (res) => {
    if (mySeq !== reqSeq || activeMode !== "tx") return;
    if (chrome.runtime.lastError || !res || !res.ok) {
      renderStatusCard("Demo Error", chrome.runtime.lastError?.message || res?.error || "Failed", true);
      return;
    }
    txIn.value = res.rawBase64;
    renderTxResult(res.audit);
  });
});

// Live auto-sync when the user navigates across supported Solana token tabs!
chrome.runtime.onMessage.addListener((msg) => {
  if (!msg || msg.type !== "SOLSCOPE_LIVE_UPDATE") return;
  if (Array.isArray(msg.history)) renderHistory(msg.history);
  if (activeMode === "mint" && msg.result && msg.result.ok) {
    mintIn.value = msg.result.mint;
    renderMintResult(msg.result);
  }
});

// Hydrate immediately with the latest scanned page token on sidebar open
chrome.runtime.sendMessage({ type: "SOLSCOPE_GET_LATEST" }, (snap) => {
  if (chrome.runtime.lastError || !snap || !snap.ok) return;
  renderHistory(snap.history);
  if (snap.latest && snap.latest.ok) {
    mintIn.value = snap.latest.mint;
    renderMintResult(snap.latest);
  }
});
