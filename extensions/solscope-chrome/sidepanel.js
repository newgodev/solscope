// SolScope v2.2.0 Flagship Sider-Style Chrome Side Panel Controller
// Strict textContent-only DOM API, SVG gauge ring, shimmer skeleton, interactive TLV explainers, TG/X receipt share, 0ms tab-focus sync.
const BASE58_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const BASE58_IN_TEXT_RE = /\b[1-9A-HJ-NP-Za-km-z]{32,44}\b/g;
const DANGER_TLV = new Set(["PermanentDelegate", "TransferHook", "TransferFeeConfig", "Pausable", "DefaultAccountState", "NonTransferable", "MintCloseAuthority", "PermissionedBurn"]);

const TLV_HELP = {
  PermanentDelegate: "PermanentDelegate: An authority can transfer or burn tokens out of ANY holder wallet without consent.",
  TransferFeeConfig: "TransferFeeConfig: Protocol-level tax deducted on transfers; check active bps vs pending future-epoch hikes.",
  TransferHook: "TransferHook: Runs an external on-chain program on every transfer (can enforce rules or block sells).",
  MintCloseAuthority: "MintCloseAuthority: Authority can close the mint account once supply reaches zero.",
  Pausable: "Pausable: Issuer holds a global switch to pause all token transfers.",
  DefaultAccountState: "DefaultAccountState: New token accounts can initialize frozen by default (honeypot risk).",
  NonTransferable: "NonTransferable: Soulbound token — cannot be transferred or sold after receipt.",
  ScaledUiAmount: "ScaledUiAmount: On-chain display multiplier can alter how balances render in wallets.",
  PermissionedBurn: "PermissionedBurn: Designated authority can burn holder tokens directly.",
  ConfidentialTransferMint: "ConfidentialTransferMint: Supports encrypted zero-knowledge transfer amounts.",
  ConfidentialTransferFeeConfig: "ConfidentialTransferFeeConfig: Configures encrypted fee withholding for confidential transfers.",
  MetadataPointer: "MetadataPointer: Points to where on-chain token metadata is stored.",
  TokenMetadata: "TokenMetadata: Embedded on-chain name, symbol, and URI inside the mint account."
};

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

function svgEl(tag, attrs) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs || {})) node.setAttribute(k, String(v));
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
  // Smart Telegram / Discord / X shill-message extractor: pull first valid Solana Base58 token from messy text
  const matches = s.match(BASE58_IN_TEXT_RE);
  if (matches && matches.length > 0) {
    const best = matches.find((m) => m.length >= 43 && m.length <= 44) || matches[0];
    return best;
  }
  return s;
}

function buildShareSummary(res) {
  const tax = res.pendingTransferFeeBps > res.transferFeeBps
    ? `${(res.transferFeeBps / 100).toFixed(2)}% -> ${(res.pendingTransferFeeBps / 100).toFixed(2)}% PENDING`
    : `${(res.transferFeeBps / 100).toFixed(2)}%`;
  const exitStr = `${fmtBps(res.effective1kBps)} ($1k) / ${fmtBps(res.effective10kBps)} ($10k)`;
  const head = `SolScope Audit: ${res.symbol} — ${res.verdict} (${res.score}/100)`;
  const line2 = `Tax: ${tax} | Exit: ${exitStr} | Depth: ${fmtUsd(res.topPoolLiquidityUsd)} | LP: ${shortLp(res.lpStatus)}`;
  const line3 = res.bottomLine ? `${res.bottomLine}\n` : "";
  const url = (typeof res.fullReportUrl === "string" && res.fullReportUrl.startsWith("https://solanasolscope.com/"))
    ? res.fullReportUrl
    : `https://solanasolscope.com/?mint=${encodeURIComponent(res.mint)}`;
  return `${head}\n${line2}\n${line3}Full X-Ray: ${url}`;
}

function makeScoreRing(score, color) {
  const box = el("div", "gauge-box");
  const r = 15;
  const circ = 2 * Math.PI * r;
  const pct = Math.max(0.04, Math.min(1, Number(score || 0) / 100));
  const svg = svgEl("svg", { class: "gauge-svg", viewBox: "0 0 38 38", "aria-hidden": "true" });
  svg.appendChild(svgEl("circle", { cx: 19, cy: 19, r, fill: "none", stroke: "rgba(255,255,255,0.1)", "stroke-width": 3.2 }));
  svg.appendChild(svgEl("circle", {
    cx: 19, cy: 19, r, fill: "none", stroke: color, "stroke-width": 3.2,
    "stroke-linecap": "round",
    "stroke-dasharray": circ.toFixed(2),
    "stroke-dashoffset": (circ * (1 - pct)).toFixed(2)
  }));
  box.append(svg, el("span", "gauge-num", String(score)));
  return box;
}

function renderLoadingSkeleton(label) {
  clearNode(out);
  const hero = el("div", "hero");
  hero.appendChild(el("div", "tok-sym", "Decoding Mainnet Bytes..."));
  hero.appendChild(el("div", "tok-sub", label));
  const sk1 = el("div", "skel"); sk1.style.cssText = "height:10px;margin-top:8px;width:82%;";
  hero.appendChild(sk1);
  out.appendChild(hero);
  const g = el("div", "grid3");
  for (let i = 0; i < 6; i++) {
    const s = el("div", "skel"); s.style.height = "42px";
    g.appendChild(s);
  }
  out.appendChild(g);
}

function setMode(mode) {
  activeMode = mode === "tx" ? "tx" : "mint";
  reqSeq += 1;
  const isMint = activeMode === "mint";
  tMint.classList.toggle("active", isMint);
  tTx.classList.toggle("active", !isMint);
  tMint.setAttribute("aria-selected", String(isMint));
  tTx.setAttribute("aria-selected", String(!isMint));
  pMint.style.display = isMint ? "" : "none";
  pTx.style.display = isMint ? "none" : "";
  if (isMint && lastMintRes) {
    renderMintResult(lastMintRes);
  } else if (!isMint && lastTxRes) {
    renderTxResult(lastTxRes);
  } else {
    clearNode(out);
    const box = el("div", "empty-state");
    box.appendChild(el("strong", "", isMint ? "Always-On Solana Pre-Execution Sidebar" : "Pre-Sign Transaction Drainer Firewall"));
    box.appendChild(document.createTextNode(isMint
      ? "Switch between Solana token tabs for instant 0ms auto-sync, paste any Telegram call message, or click a live chip above."
      : "Paste any unsigned Base64 Solana tx, or click Drainer / Safe Tx to test DRN-001..014 live."));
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
  for (const h of history.slice(0, 6)) {
    const cls = h.verdict === "BLOCK" ? "h-block" : h.verdict === "LIMIT" ? "h-limit" : "h-allow";
    const btn = el("button", `hist-pill ${cls}`);
    btn.type = "button";
    btn.title = `${h.symbol} (${h.verdict} ${h.score}/100) — ${h.mint}`;
    btn.append(el("span", "hist-dot"), document.createTextNode(`${h.symbol} ${h.score}`));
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
    renderStatusCard("Audit Unavailable", res?.error || "Public RPC rate-limited — click Scan to retry.", true);
    return;
  }
  currentMint = res.mint;
  lastMintRes = res;
  refreshBtn.style.display = "";
  syncDot.classList.add("live");

  clearNode(out);
  const vCls = res.verdict === "BLOCK" ? "v-block" : res.verdict === "LIMIT" ? "v-limit" : "v-allow";
  const vpCls = res.verdict === "BLOCK" ? "vp-block" : res.verdict === "LIMIT" ? "vp-limit" : "vp-allow";
  const ringColor = res.verdict === "BLOCK" ? "#ef4444" : res.verdict === "LIMIT" ? "#f59e0b" : "#10b981";

  const hero = el("div", `hero ${vCls}`);
  const top = el("div", "hero-top");
  const left = el("div", "hero-left");
  const tokRow = el("div", "tok-row");
  tokRow.append(
    el("span", "tok-sym", res.symbol),
    el("span", "tok-sub", res.isToken2022 ? `T22 · ${res.extensionCount} TLV` : "SPL")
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
  metaRow.append(mintChip, el("span", "sync-tag", res.sourceHost ? `synced · ${res.sourceHost}` : res.name));
  left.appendChild(metaRow);

  const gaugeWrap = el("div", "gauge-wrap");
  gaugeWrap.append(el("span", `verdict-pill ${vpCls}`, res.verdict), makeScoreRing(res.score, ringColor));
  top.append(left, gaugeWrap);
  hero.appendChild(top);

  if (res.bottomLine) {
    hero.appendChild(el("div", "bottom-line", res.bottomLine));
  }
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
    ["Auth / Drain", authVal, authTone, "Active mint, freeze, or Token-2022 permanent delegate control"],
    ["Tax", taxVal, taxTone, "Active Token-2022 transfer fee and pending future-epoch hikes"],
    ["1k / 10k Exit", `${fmtBps(res.effective1kBps)} / ${fmtBps(res.effective10kBps)}`, Number(res.effective1kBps) >= 500 ? "bad" : "", "Live Jupiter round-trip buy+sell exit slippage"],
    ["Depth / 24h", `${fmtUsd(res.topPoolLiquidityUsd)} / ${fmtUsd(res.totalVolume24hUsd)}`, "", "Top DEX pool liquidity and 24-hour trading volume"],
    ["LP Safety", shortLp(res.lpStatus), res.lpStatus === "unlocked" ? "bad" : res.lpStatus === "locked" || res.lpStatus === "burned" || res.lpStatus === "clmm-nft-liquidity" ? "good" : "", "Liquidity pool lock, burn, or CLMM NFT status"],
    ["Top-10 Own", res.top10Pct !== null && res.top10Pct !== undefined ? `${res.top10Pct}%` : "N/A", Number(res.top10Pct) >= 50 ? "warn" : "", "1-hop owner-deduplicated top-10 holder concentration"]
  ];
  for (const [k, v, tone, tip] of metrics) {
    const m = el("div", "metric");
    m.title = tip;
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
    tlvCard.appendChild(el("div", "mk", `Token-2022 TLV (${res.extensions.length}) — click any tag to explain`));
    const row = el("div", "tlv-list");
    const tipBox = el("div", "tlv-tip");
    const shown = res.extensions.slice(0, 6);
    for (const ext of shown) {
      const tagBtn = el("button", `tlv-tag ${DANGER_TLV.has(ext) ? "danger" : ""}`.trim(), ext);
      tagBtn.type = "button";
      tagBtn.title = TLV_HELP[ext] || `${ext}: Token-2022 on-chain extension decoded from raw mint bytes.`;
      tagBtn.addEventListener("click", () => {
        tipBox.textContent = tagBtn.title;
        tipBox.classList.add("show");
      });
      row.appendChild(tagBtn);
    }
    if (res.extensions.length > 6) {
      const moreBtn = el("button", "tlv-tag", `+${res.extensions.length - 6} more`);
      moreBtn.type = "button";
      moreBtn.addEventListener("click", () => {
        tipBox.textContent = `All decoded TLVs: ${res.extensions.join(", ")}`;
        tipBox.classList.add("show");
      });
      row.appendChild(moreBtn);
    }
    tlvCard.append(row, tipBox);
    out.appendChild(tlvCard);
  }

  const ctaRow = el("div", "cta-row");
  if (typeof res.fullReportUrl === "string" && res.fullReportUrl.startsWith("https://solanasolscope.com/")) {
    const a = el("a", "action-link", "Full Cabal Graph & Report ↗");
    a.href = res.fullReportUrl;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    ctaRow.appendChild(a);
  }
  const shareBtn = el("button", "share-btn", "Copy Receipt");
  shareBtn.type = "button";
  shareBtn.title = "Copy ready-to-paste Telegram / Discord / X risk summary";
  shareBtn.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(buildShareSummary(res));
      shareBtn.textContent = "Copied ✓";
      setTimeout(() => { shareBtn.textContent = "Copy Receipt"; }, 1400);
    } catch {}
  });
  ctaRow.appendChild(shareBtn);
  out.appendChild(ctaRow);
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
  const ringColor = isBlocked ? "#ef4444" : isWarn ? "#f59e0b" : "#10b981";

  const hero = el("div", `hero ${vCls}`);
  const top = el("div", "hero-top");
  const left = el("div", "hero-left");
  left.appendChild(el("div", "tok-sym", isBlocked ? "DO NOT SIGN" : isWarn ? "REVIEW CAREFULLY" : "SAFE TO SIGN"));
  left.appendChild(el("div", "tok-sub", `${res.verdict} · Policy ${res.policyDecision} · allowSign=${res.allowSign}`));
  const gaugeWrap = el("div", "gauge-wrap");
  gaugeWrap.append(el("span", `verdict-pill ${vpCls}`, isBlocked ? "DENY" : isWarn ? "WARN" : "ALLOW"), makeScoreRing(res.score, ringColor));
  top.append(left, gaugeWrap);
  hero.appendChild(top);
  out.appendChild(hero);

  const flags = el("div", "flags");
  if (Array.isArray(res.findings) && res.findings.length > 0) {
    for (const f of res.findings.slice(0, 4)) {
      flags.appendChild(el("div", "flag-item", `[${f.id}] ${f.title}${f.detail ? ` — ${f.detail}` : ""}`));
    }
  } else {
    flags.appendChild(el("div", "flag-item good", "No drainer instructions (DRN-001..014) detected in raw wire bytes."));
  }
  if (Array.isArray(res.policyViolations) && res.policyViolations.length > 0) {
    for (const v of res.policyViolations.slice(0, 2)) {
      flags.appendChild(el("div", "flag-item", `Policy ${v.code}: ${v.message}`));
    }
  }
  out.appendChild(flags);

  if (res.firewallDigest) {
    const ctaRow = el("div", "cta-row");
    const digBtn = el("button", "share-btn", `Copy SHA-256 Digest (${String(res.firewallDigest).slice(0, 14)}...)`);
    digBtn.type = "button";
    digBtn.style.flex = "1";
    digBtn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(res.firewallDigest);
        digBtn.textContent = "SHA-256 Digest Copied ✓";
        setTimeout(() => { digBtn.textContent = `Copy SHA-256 Digest (${String(res.firewallDigest).slice(0, 14)}...)`; }, 1400);
      } catch {}
    });
    ctaRow.appendChild(digBtn);
    out.appendChild(ctaRow);
  }
}

function runMint(inputOverride, forceRefresh = false) {
  const clean = extractAddressOrMint(inputOverride !== undefined ? inputOverride : mintIn.value);
  if (!clean) return;
  mintIn.value = clean;
  const mySeq = ++reqSeq;
  inFlightManual += 1;
  renderLoadingSkeleton(`Fetching raw Solana account bytes for ${clean.slice(0, 10)}...`);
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

function runTxDemo(msgType) {
  const mySeq = ++reqSeq;
  chrome.runtime.sendMessage({ type: msgType }, (res) => {
    if (mySeq !== reqSeq || activeMode !== "tx") return;
    if (chrome.runtime.lastError || !res || !res.ok) {
      renderStatusCard("Demo Error", chrome.runtime.lastError?.message || res?.error || "Failed", true);
      return;
    }
    txIn.value = res.rawBase64;
    renderTxResult(res.audit);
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
document.getElementById("demoDrainer").addEventListener("click", () => runTxDemo("SOLSCOPE_DEMO_DRAINER"));
document.getElementById("demoSafe").addEventListener("click", () => runTxDemo("SOLSCOPE_DEMO_SAFE"));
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
