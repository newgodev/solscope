// SolScope v2.1.0 Zero-Scroll Sider-Style Chrome Side Panel Controller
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
const refreshBtn = document.getElementById("refreshBtn");
const histWrap = document.getElementById("histWrap");
const histRow = document.getElementById("histRow");

let reqSeq = 0;
let activeMode = "mint";
let currentMint = null;
let inFlightManual = 0;
let lastMintRes = null;
let lastTxRes = null;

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
  if (n >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  return `$${Math.round(n)}`;
}

function fmtBps(v) {
  if (v === null || v === undefined || !Number.isFinite(Number(v))) return "N/A";
  return `${(Number(v) / 100).toFixed(1)}%`;
}

function shortLp(status) {
  const s = String(status || "unknown");
  if (s === "clmm-nft-liquidity") return "CLMM NFT";
  if (s === "protocol-vault") return "Protocol";
  return s.slice(0, 12);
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
  if (isMint && lastMintRes) {
    renderMintResult(lastMintRes);
  } else if (!isMint && lastTxRes) {
    renderTxResult(lastTxRes);
  } else {
    clearNode(out);
    const box = el("div", "empty-state");
    box.appendChild(el("strong", "", isMint ? "Zero-Scroll Solana Safety Sidebar" : "Pre-Sign Transaction Drainer Firewall"));
    box.appendChild(document.createTextNode(isMint
      ? "Auto-syncs live on Solana token pages, or click a mainnet chip above."
      : "Paste any unsigned Base64 Solana tx or click Test Drainer to inspect DRN-001..014 before signing."));
    out.appendChild(box);
  }
}

tMint.addEventListener("click", () => setMode("mint"));
tTx.addEventListener("click", () => setMode("tx"));

function renderStatusCard(title, detail, isErr = false) {
  clearNode(out);
  const box = el("div", `hero ${isErr ? "v-limit" : ""}`.trim());
  box.appendChild(el("div", "tok-sym", title));
  box.appendChild(el("div", "tok-sub", detail));
  out.appendChild(box);
}

function renderHistory(history) {
  if (!Array.isArray(history) || history.length === 0) {
    histWrap.style.display = "none";
    return;
  }
  histWrap.style.display = "flex";
  clearNode(histRow);
  for (const h of history.slice(0, 5)) {
    const cls = h.verdict === "BLOCK" ? "h-block" : h.verdict === "LIMIT" ? "h-limit" : "h-allow";
    const btn = el("button", `hist-pill ${cls}`, `${h.symbol} ${h.score}`);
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
    renderStatusCard("Audit Failed", res?.error || "Public RPC unreachable — retry.", true);
    return;
  }
  currentMint = res.mint;
  lastMintRes = res;
  refreshBtn.style.display = "";
  syncDot.classList.add("live");

  clearNode(out);
  const vCls = res.verdict === "BLOCK" ? "v-block" : res.verdict === "LIMIT" ? "v-limit" : "v-allow";
  const vpCls = res.verdict === "BLOCK" ? "vp-block" : res.verdict === "LIMIT" ? "vp-limit" : "vp-allow";
  const barColor = res.verdict === "BLOCK" ? "#f43f5e" : res.verdict === "LIMIT" ? "#f59e0b" : "#14f195";

  const hero = el("div", `hero ${vCls}`);
  const top = el("div", "hero-top");
  const left = el("div", "hero-left");
  const tokRow = el("div", "tok-row");
  tokRow.append(
    el("span", "tok-sym", res.symbol),
    el("span", "tok-sub", `${res.isToken2022 ? `T22 · ${res.extensionCount} TLV` : "SPL"}`)
  );
  left.appendChild(tokRow);
  const metaRow = el("div", "meta-row");
  const mintChip = el("button", "tok-mint", `${res.mint.slice(0, 6)}...${res.mint.slice(-4)} ⧉`);
  mintChip.type = "button";
  mintChip.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(res.mint);
      mintChip.textContent = "Copied ✓";
      setTimeout(() => { mintChip.textContent = `${res.mint.slice(0, 6)}...${res.mint.slice(-4)} ⧉`; }, 1200);
    } catch {}
  });
  metaRow.append(mintChip, el("span", "sync-tag", res.sourceHost ? `from ${res.sourceHost}` : res.name));
  left.appendChild(metaRow);
  top.append(left, el("span", `verdict-pill ${vpCls}`, `${res.verdict} · ${res.score}`));
  hero.appendChild(top);

  const track = el("div", "score-bar-track");
  const fill = el("div", "score-bar-fill");
  fill.style.width = `${Math.max(4, Math.min(100, Number(res.score || 0)))}%`;
  fill.style.background = barColor;
  track.appendChild(fill);
  hero.appendChild(track);
  out.appendChild(hero);

  const grid = el("div", "grid3");
  const authVal = res.permanentDelegate
    ? "PERM DEL"
    : (res.mintAuthority || res.freezeAuthority)
      ? `${res.mintAuthority ? "Mint" : ""}${res.mintAuthority && res.freezeAuthority ? "+" : ""}${res.freezeAuthority ? "Frz" : ""}`
      : "Revoked";
  const authTone = res.permanentDelegate ? "bad" : (res.mintAuthority || res.freezeAuthority) ? "warn" : "good";
  const taxVal = res.pendingTransferFeeBps > res.transferFeeBps
    ? `${(res.transferFeeBps / 100).toFixed(1)}→${(res.pendingTransferFeeBps / 100).toFixed(1)}%`
    : res.transferFeeBps > 0
      ? `${(res.transferFeeBps / 100).toFixed(2)}%`
      : "0%";
  const taxTone = res.pendingTransferFeeBps > res.transferFeeBps || res.transferFeeBps >= 500 ? "bad" : res.transferFeeBps > 0 ? "warn" : "good";

  const metrics = [
    ["Auth / Drain", authVal, authTone],
    ["Tax", taxVal, taxTone],
    ["1k / 10k Exit", `${fmtBps(res.effective1kBps)} / ${fmtBps(res.effective10kBps)}`, ""],
    ["Depth / 24h", `${fmtUsd(res.topPoolLiquidityUsd)} / ${fmtUsd(res.totalVolume24hUsd)}`, ""],
    ["LP Safety", shortLp(res.lpStatus), res.lpStatus === "unlocked" ? "bad" : res.lpStatus === "locked" || res.lpStatus === "burned" ? "good" : ""],
    ["Top-10 Own", res.top10Pct !== null && res.top10Pct !== undefined ? `${res.top10Pct}%` : "N/A", Number(res.top10Pct) >= 50 ? "warn" : ""]
  ];
  for (const [k, v, tone] of metrics) {
    const m = el("div", "metric");
    m.append(el("div", "mk", k), el("div", `mv ${tone}`.trim(), v));
    grid.appendChild(m);
  }
  out.appendChild(grid);

  const flags = el("div", "flags");
  if (Array.isArray(res.hardBlocks) && res.hardBlocks.length > 0) {
    for (const hb of res.hardBlocks.slice(0, 2)) flags.appendChild(el("div", "flag-item", `BLOCK: ${hb}`));
  } else if (Array.isArray(res.limitReasons) && res.limitReasons.length > 0) {
    for (const lr of res.limitReasons.slice(0, 2)) flags.appendChild(el("div", "flag-item warn", `LIMIT: ${lr}`));
  }
  for (const f of (res.topFactors || []).slice(0, 2)) {
    const cls = f.severity === "critical" || f.severity === "high" ? "flag-item" : "flag-item warn";
    flags.appendChild(el("div", cls, `${f.title} (+${f.points})`));
  }
  if (flags.childNodes.length === 0) {
    flags.appendChild(el("div", "flag-item good", "Clean mint — no critical drain or fee traps detected."));
  }
  out.appendChild(flags);

  if (Array.isArray(res.extensions) && res.extensions.length > 0) {
    const tlvCard = el("div", "tlv-box");
    tlvCard.appendChild(el("div", "mk", `Token-2022 TLV (${res.extensions.length})`));
    const row = el("div", "tlv-list");
    const shown = res.extensions.slice(0, 6);
    for (const ext of shown) {
      row.appendChild(el("span", `tlv-tag ${DANGER_TLV.has(ext) ? "danger" : ""}`.trim(), ext));
    }
    if (res.extensions.length > 6) {
      row.appendChild(el("span", "tlv-tag", `+${res.extensions.length - 6} more`));
    }
    tlvCard.appendChild(row);
    out.appendChild(tlvCard);
  }

  if (typeof res.fullReportUrl === "string" && res.fullReportUrl.startsWith("https://solanasolscope.com/")) {
    const a = el("a", "action-link", "Open Full Cabal Graph & Audit Report ↗");
    a.href = res.fullReportUrl;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    out.appendChild(a);
  }
}

function renderTxResult(res) {
  if (res && res.ok) lastTxRes = res;
  clearNode(out);
  if (!res || !res.ok) {
    renderStatusCard("Blocked (Parse Error)", res?.error || "Malformed Base64 tx", true);
    return;
  }
  const isBlocked = !res.allowSign || res.policyDecision === "DENY" || res.verdict === "DRAINER_BLOCK" || res.verdict === "REJECTED";
  const isWarn = !isBlocked && (res.policyDecision === "WARN" || res.verdict === "WARN");
  const vCls = isBlocked ? "v-block" : isWarn ? "v-limit" : "v-allow";
  const vpCls = isBlocked ? "vp-block" : isWarn ? "vp-limit" : "vp-allow";

  const hero = el("div", `hero ${vCls}`);
  const top = el("div", "hero-top");
  const left = el("div", "hero-left");
  left.appendChild(el("div", "tok-sym", isBlocked ? "DO NOT SIGN" : isWarn ? "REVIEW CAREFULLY" : "SAFE TO SIGN"));
  left.appendChild(el("div", "tok-sub", `${res.verdict} · Policy ${res.policyDecision}`));
  top.append(left, el("span", `verdict-pill ${vpCls}`, `${res.score}/100 · allow=${res.allowSign}`));
  hero.appendChild(top);
  out.appendChild(hero);

  const flags = el("div", "flags");
  if (Array.isArray(res.findings) && res.findings.length > 0) {
    for (const f of res.findings.slice(0, 4)) {
      flags.appendChild(el("div", "flag-item", `[${f.id}] ${f.title}${f.detail ? ` — ${f.detail}` : ""}`));
    }
  } else {
    flags.appendChild(el("div", "flag-item good", "No drainer instructions (DRN-001..014) detected."));
  }
  if (Array.isArray(res.policyViolations) && res.policyViolations.length > 0) {
    for (const v of res.policyViolations.slice(0, 2)) {
      flags.appendChild(el("div", "flag-item", `Policy ${v.code}: ${v.message}`));
    }
  }
  if (res.firewallDigest) {
    flags.appendChild(el("div", "flag-item warn", `SHA-256: ${String(res.firewallDigest).slice(0, 24)}...`));
  }
  out.appendChild(flags);
}

function runMint(inputOverride, forceRefresh = false) {
  const clean = extractAddressOrMint(inputOverride !== undefined ? inputOverride : mintIn.value);
  if (!clean) return;
  mintIn.value = clean;
  const mySeq = ++reqSeq;
  inFlightManual += 1;
  renderStatusCard("Scanning Mainnet...", `Decoding mint bytes for ${clean.slice(0, 12)}...`);
  chrome.runtime.sendMessage({ type: "SOLSCOPE_AUDIT_MINT", input: clean, forceRefresh }, (res) => {
    inFlightManual = Math.max(0, inFlightManual - 1);
    if (mySeq !== reqSeq || activeMode !== "mint") return;
    if (chrome.runtime.lastError || !res) {
      renderStatusCard("Audit Error", chrome.runtime.lastError?.message || "Service worker unavailable", true);
      return;
    }
    if (Array.isArray(res.history)) renderHistory(res.history);
    renderMintResult(res);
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
    if (t && t.trim()) {
      const addr = extractAddressOrMint(t);
      mintIn.value = addr;
      runMint(addr, false);
      return;
    }
  } catch {}
  mintIn.focus();
  mintIn.select();
  const prev = mintIn.placeholder;
  mintIn.placeholder = "Press Ctrl+V / Cmd+V to paste & auto-scan...";
  setTimeout(() => { mintIn.placeholder = prev; }, 2600);
});
mintIn.addEventListener("paste", () => {
  setTimeout(() => {
    const addr = extractAddressOrMint(mintIn.value);
    if (BASE58_RE.test(addr)) runMint(addr, false);
  }, 20);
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
    if (t && t.trim()) { txIn.value = t.trim(); runTx(); return; }
  } catch {}
  txIn.focus();
  txIn.select();
  const prev = txIn.placeholder;
  txIn.placeholder = "Press Ctrl+V / Cmd+V to paste raw Base64 tx...";
  setTimeout(() => { txIn.placeholder = prev; }, 2600);
});
txIn.addEventListener("paste", () => {
  setTimeout(() => { if (txIn.value.trim().length > 20) runTx(); }, 20);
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

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (!sender || sender.id !== chrome.runtime.id || sender.tab || sender.url !== chrome.runtime.getURL("background.js")) return;
  if (!msg || msg.type !== "SOLSCOPE_LIVE_UPDATE") return;
  if (Array.isArray(msg.history)) renderHistory(msg.history);
  if (msg.origin !== "tab" || inFlightManual > 0) return;
  if (activeMode === "mint" && msg.result && msg.result.ok) {
    reqSeq += 1;
    mintIn.value = msg.result.mint;
    renderMintResult(msg.result);
  }
});

const initSeq = reqSeq;
chrome.runtime.sendMessage({ type: "SOLSCOPE_GET_LATEST" }, (snap) => {
  if (chrome.runtime.lastError || !snap || !snap.ok) return;
  renderHistory(snap.history);
  if (initSeq !== reqSeq || activeMode !== "mint") return;
  if (snap.latest && snap.latest.ok) {
    mintIn.value = snap.latest.mint;
    renderMintResult(snap.latest);
  }
});
