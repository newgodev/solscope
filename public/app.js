// SolScope Frontend Controller (v0.6.0) — zero-build vanilla ES module.
//
// Rendering rule: everything from the API (token names, symbols, labels, URLs) is untrusted on-chain or
// third-party data. It is only ever written through textContent / DOM properties via `h()`, never parsed
// as HTML, and URLs are only assigned after an http(s) scheme check.

const $ = (id) => document.getElementById(id);

let currentReport = null;
let currentMode = "single";
let presetsList = [];
let policyPresetsLoaded = false;
let mockMode = new URLSearchParams(window.location.search).get("mock") === "1";

// ---------------------------------------------------------------------------------------------
// Safe DOM helpers
// ---------------------------------------------------------------------------------------------

function safeHttpUrl(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!/^https?:\/\//i.test(trimmed)) return null;
  try {
    const u = new URL(trimmed);
    return u.protocol === "https:" || u.protocol === "http:" ? u.href : null;
  } catch {
    return null;
  }
}

function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key === "class") el.className = value;
    else if (key === "title") el.title = String(value);
    else if (key === "href") {
      const safe = safeHttpUrl(value);
      if (safe) {
        el.href = safe;
        el.target = "_blank";
        el.rel = "noopener noreferrer";
      }
    } else if (key === "width") el.style.width = String(value);
    else if (key === "colSpan") el.colSpan = value;
    else if (key === "type") el.type = value;
    else if (key === "value") el.value = String(value);
    else if (key === "disabled") el.disabled = Boolean(value);
    else if (key === "id") el.id = String(value);
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

function fmtUsd(n) {
  if (typeof n !== "number" || !Number.isFinite(n)) return "N/A";
  const abs = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${sign}$${(abs / 1e3).toFixed(2)}K`;
  if (abs >= 1) return `${sign}$${abs.toFixed(2)}`;
  if (abs >= 0.01) return `${sign}$${abs.toFixed(4)}`;
  return `${sign}$${abs.toPrecision(4)}`;
}

function fmtNum(n, digits = 1) {
  return typeof n === "number" && Number.isFinite(n) ? n.toFixed(digits) : "N/A";
}

function shortAddr(addr) {
  if (!addr) return "—";
  const s = String(addr);
  return `${s.slice(0, 6)}...${s.slice(-4)}`;
}

function mdEscape(value) {
  return String(value ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[\\`*_{}[\]<>|#~()!]/g, (ch) => `\\${ch}`)
    .slice(0, 300);
}

function mdCode(value) {
  const clean = String(value ?? "").replace(/[`|\r\n\t]/g, "").slice(0, 120);
  return clean ? `\`${clean}\`` : "—";
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = h("textarea");
    ta.value = text;
    document.body.append(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    }
    ta.remove();
    return ok;
  }
}

function flashButton(btn, ok, original) {
  btn.textContent = ok ? "Copied!" : "Copy failed";
  setTimeout(() => (btn.textContent = original), 1400);
}

function downloadJson(data, filename) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename.replace(/[^a-z0-9._-]/gi, "-").toLowerCase();
  a.click();
  URL.revokeObjectURL(a.href);
}

function actionButtons(getMarkdown, getJson, filename) {
  const row = h("div", { class: "result-actions" });
  if (getMarkdown) {
    const copyBtn = h("button", { class: "btn-ghost", type: "button" }, "Copy Markdown");
    copyBtn.addEventListener("click", async () => flashButton(copyBtn, await copyText(getMarkdown()), "Copy Markdown"));
    row.append(copyBtn);
  }
  const dlBtn = h("button", { class: "btn-ghost", type: "button" }, "Download JSON");
  dlBtn.addEventListener("click", () => downloadJson(getJson(), filename));
  row.append(dlBtn);
  return row;
}

function hookState(hook) {
  if (hook?.immutable === true) return { label: "IMMUTABLE", cls: "immutable" };
  if (hook?.immutable === false) return { label: "UPGRADEABLE", cls: "upgradeable" };
  return { label: "UNVERIFIED", cls: "unverified" };
}

function stateBadge(state) {
  return h("span", { class: `state-badge ${state.cls}` }, state.label);
}

// ---------------------------------------------------------------------------------------------
// Shared banners + mode tabs
// ---------------------------------------------------------------------------------------------

function setLoading(isLoading, title = "") {
  $("loadingBanner").classList.toggle("hidden", !isLoading);
  for (const id of ["inspectBtn", "scanBtn", "compareBtn", "programBtn"]) {
    const btn = $(id);
    if (btn) btn.disabled = isLoading;
  }
  if (isLoading) {
    $("errorBanner").classList.add("hidden");
    $("loadingTitle").textContent = title;
  }
}

function showError(msg) {
  const el = $("errorBanner");
  el.textContent = `Inspection Error: ${msg}`;
  el.classList.remove("hidden");
}

const MODE_VIEWS = {
  single: { tab: "tabSingle", panel: "singleSearchPanel", result: "dashboard" },
  scan: { tab: "tabScan", panel: "scanSearchPanel", result: "scanResult" },
  compare: { tab: "tabCompare", panel: "compareSearchPanel", result: "compareResult" },
  program: { tab: "tabProgram", panel: "programSearchPanel", result: "programResult" }
};
const hasResult = { single: false, scan: false, compare: false, program: false };

function setMode(mode) {
  currentMode = mode;
  for (const [name, view] of Object.entries(MODE_VIEWS)) {
    const active = name === mode;
    $(view.tab)?.classList.toggle("active", active);
    $(view.tab)?.setAttribute("aria-selected", String(active));
    $(view.panel)?.classList.toggle("hidden", !active);
    $(view.result)?.classList.toggle("hidden", !active || !hasResult[name]);
  }
  $("errorBanner").classList.add("hidden");
}

async function apiGet(path) {
  const res = await fetch(path);
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
  return data;
}

function updateMockToggleUi() {
  const btn = $("mockModeToggle");
  if (!btn) return;
  btn.textContent = mockMode ? "Mode: Mock (?mock=1)" : "Mode: Live";
  btn.classList.toggle("mock-active-btn", mockMode);
}

async function refreshNetworkPulse() {
  const el = $("networkPulseText");
  if (!el) return;
  try {
    const p = await apiGet(`/api/network-pulse${mockMode ? "?mock=1" : ""}`);
    const parts = [];
    if (p.mode === "mock-demo") parts.push("Mock Fixture Mode");
    else if (p.mode === "solscan-level1-free") parts.push("Mainnet · Solscan L1");
    else parts.push("Mainnet-Beta · Zero API Key");
    if (p.epoch != null) parts.push(`Epoch ${p.epoch}`);
    if (p.dexVolume24hUsd != null) parts.push(`24h DEX ${fmtUsd(p.dexVolume24hUsd)}`);
    el.textContent = parts.join(" · ");
  } catch {
    el.textContent = mockMode ? "Mock Fixture Mode" : "Mainnet-Beta · Zero API Key";
  }
}

// ---------------------------------------------------------------------------------------------
// Single Inspect
// ---------------------------------------------------------------------------------------------

function renderPresets(activeMint = "") {
  const buttons = presetsList.map((p) => {
    const isT22 = String(p.tag || "").includes("Token-2022");
    const btn = h(
      "button",
      { type: "button", class: `preset-btn${isT22 ? " t22" : ""}${p.mint === activeMint ? " active" : ""}`, title: p.note },
      h("span", null, p.symbol),
      h("span", { class: "ptag" }, p.tag)
    );
    btn.addEventListener("click", () => {
      $("mintInput").value = p.mint;
      runInspection(p.mint);
    });
    return btn;
  });
  $("presetButtons").replaceChildren(...buttons);
}

function extensionPill(ext) {
  let extra = "";
  let hot = false;
  const d = ext.data || {};
  if (ext.decodeError) {
    extra = " (MALFORMED)";
    hot = true;
  } else if (ext.name === "TransferFeeConfig") {
    const bps = Number(d.activeBasisPoints || 0);
    const newerBps = Number(d.newerTransferFee?.transferFeeBasisPoints ?? d.newerBasisPoints ?? 0);
    if (newerBps > bps) {
      extra = ` (${(bps / 100).toFixed(2)}% -> ${(newerBps / 100).toFixed(2)}% PENDING)`;
      hot = true;
    } else {
      extra = ` (${(bps / 100).toFixed(2)}%)`;
      hot = bps > 0 || Boolean(d.transferFeeConfigAuthority);
    }
  } else if (ext.name === "NonTransferable") {
    extra = " (Soulbound)";
    hot = true;
  } else if (ext.name === "PermissionedBurn" && d.authority) {
    extra = ` (${shortAddr(d.authority)})`;
    hot = true;
  } else if (ext.name === "PermanentDelegate" && d.delegate) {
    extra = ` (${shortAddr(d.delegate)})`;
    hot = true;
  } else if (ext.name === "TransferHook" && d.programId) {
    extra = ` (${shortAddr(d.programId)})`;
    hot = true;
  } else if (ext.name === "DefaultAccountState" && d.state) {
    extra = ` (${d.state})`;
    hot = d.state === "Frozen";
  } else if (ext.name === "TokenMetadata" && d.symbol) {
    extra = ` (${d.symbol})`;
  } else if (ext.name === "ScaledUiAmount" && "multiplier" in d) {
    extra = ` (${d.multiplier}x)`;
    hot = d.authority != null || d.multiplier !== 1;
  } else if (ext.name === "InterestBearingConfig" && typeof d.currentRateBps === "number") {
    extra = ` (${(d.currentRateBps / 100).toFixed(2)}% APR)`;
  } else if (ext.name === "Pausable") {
    if (d.paused) {
      extra = " (PAUSED)";
      hot = true;
    } else if (d.authority) {
      extra = " (ARMED)";
      hot = true;
    }
  }
  return h(
    "span",
    { class: `t22-pill${hot ? " hot" : ""}`, title: `TLV Type #${ext.typeId} · ${ext.byteLength} bytes` },
    `${ext.name}${extra}`
  );
}

function t22DetailRows(r) {
  const rows = [];
  const hook = r.transferHookProgram;
  if (hook) {
    const parts = [
      h("span", { class: "detail-label" }, "Transfer Hook"),
      h("span", { class: "mono", title: hook.programId }, shortAddr(hook.programId)),
      stateBadge(hookState(hook))
    ];
    if (hook.immutable === false) {
      parts.push(h("span", { class: "muted", title: hook.upgradeAuthority || "" }, `upgrade authority ${shortAddr(hook.upgradeAuthority)}`));
    } else if (hook.immutable === true) {
      parts.push(h("span", { class: "muted" }, "no upgrade authority — bytecode is fixed"));
    } else {
      parts.push(h("span", { class: "muted" }, hook.error || hook.note || "upgradeability could not be verified"));
    }
    rows.push(h("div", { class: "detail-row" }, parts));
  }

  const scaled = r.mint.extensionSummary?.scaledUiAmount;
  if (scaled) {
    const parts = [
      h("span", { class: "detail-label" }, "Scaled UI Amount"),
      h("span", { class: "mono" }, `multiplier ${scaled.multiplier}x`)
    ];
    const ts = Number(scaled.newMultiplierEffectiveTimestamp);
    if (scaled.newMultiplier !== scaled.multiplier && Number.isFinite(ts) && ts > 0) {
      const when = new Date(ts * 1000);
      const whenText = Number.isNaN(when.getTime()) ? `timestamp ${scaled.newMultiplierEffectiveTimestamp}` : when.toISOString().slice(0, 16).replace("T", " ") + " UTC";
      parts.push(h("span", { class: "muted" }, `-> ${scaled.newMultiplier}x effective ${whenText}`));
    }
    parts.push(
      scaled.authority
        ? h("span", { class: "state-badge upgradeable", title: scaled.authority }, `AUTHORITY ${shortAddr(scaled.authority)}`)
        : h("span", { class: "state-badge immutable" }, "NO AUTHORITY")
    );
    rows.push(h("div", { class: "detail-row" }, parts));
  }
  return rows;
}

function slippageRow(row, eff10kFromReport, transferFeeBpsUsed = 0) {
  const cp = row.constantProduct || {};
  const live = row.jupiterLive;
  const feeBps = Number(transferFeeBpsUsed || 0);
  const minFeeRt = Number.isFinite(feeBps) && feeBps > 0 ? Math.round((1 - Math.pow(1 - feeBps / 10000, 2)) * 10000 * 100) / 100 : 0;

  const cp1 = cp.available ? `${fmtNum(cp.oneWayImpactBps)} bps (${fmtNum(cp.oneWayImpactBps / 100, 2)}%)` : "N/A";
  const cpRtBps = cp.available && typeof cp.roundTripModelBps === "number" ? Math.max(cp.roundTripModelBps, minFeeRt) : null;
  const cpRt = cp.available && cpRtBps !== null
    ? [h("strong", null, `${fmtNum(cpRtBps)} bps`), " ", h("span", { class: "muted" }, `($${fmtNum(cp.roundTripLossUsd, 2)})`)]
    : "N/A";

  let liveCell = h("span", { class: "dim" }, live?.error || "Unavailable");
  let routeCell = h("span", { class: "dim" }, "—");
  const isAnom = Boolean(
    live?.quoteAnomaly ||
    row.quoteAnomaly ||
    (typeof live?.rawRoundTripBps === "number" && live.rawRoundTripBps < 0) ||
    (typeof live?.roundTripBps === "number" && live.roundTripBps < 0)
  );
  let floorOverridden = false;
  if (live?.available && isAnom) {
    liveCell = [
      h("strong", { class: "neg" }, "Anomaly — reverted to x·y=k"),
      " ",
      h("span", { class: "muted" }, `(raw ${fmtNum(live.rawRoundTripBps ?? live.roundTripBps)} bps)`)
    ];
    routeCell = [h("span", { class: "route-pill" }, "Reverted (quoteAnomaly)")];
  } else if (live?.available) {
    const eff10Val = typeof eff10kFromReport === "number" ? eff10kFromReport : row.effective10kRoundTripBps;
    let floorBps = minFeeRt > live.roundTripBps ? minFeeRt : null;
    if (row.tradeUsd === 10000 && typeof eff10Val === "number" && eff10Val > live.roundTripBps) {
      floorBps = floorBps !== null ? Math.max(floorBps, eff10Val) : eff10Val;
    }
    floorOverridden = floorBps !== null;
    const effDisp = floorBps ?? live.roundTripBps;
    const cls = effDisp >= 200 ? "neg" : live.roundTripBps <= 40 && !floorOverridden ? "pos" : "";
    liveCell = [
      h("strong", { class: cls }, `${fmtNum(live.roundTripBps)} bps`),
      " ",
      h("span", { class: "muted" }, `($${fmtNum(live.roundTripLossUsd, 2)} via ${live.quoteSymbol}${floorBps ? ` · floor ${fmtNum(floorBps)} bps` : ""})`)
    ];
    routeCell = (live.buyRoute || []).map((lbl) => h("span", { class: "route-pill" }, lbl));
  }

  let deltaCell = h("span", { class: "dim" }, "—");
  if (!isAnom && !floorOverridden && typeof row.modelVsLiveDeltaBps === "number") {
    const d = row.modelVsLiveDeltaBps;
    deltaCell =
      d <= 0
        ? h("span", { class: "delta-good" }, `${d.toFixed(1)} bps (CLMM/Agg better)`)
        : h("span", { class: "delta-bad" }, `+${d.toFixed(1)} bps worse than x·y=k`);
  } else if (floorOverridden) {
    deltaCell = h("span", { class: "muted" }, "Risk floor applied");
  }

  return h(
    "tr",
    null,
    h("td", null, h("strong", null, `$${Number(row.tradeUsd).toLocaleString()}`)),
    h("td", { class: "mono" }, cp1),
    h("td", { class: "mono" }, cpRt),
    h("td", { class: "mono" }, liveCell),
    h("td", null, deltaCell),
    h("td", null, routeCell)
  );
}

// Pure zero-request client-side exclusion mirror (0 extra API calls on toggle!)
function isHolderExcluded(holder, excludePools, excludeCex) {
  const isPool = Boolean(holder.isPoolOrDex || holder.ownerType === "verified-protocol-pda");
  const isCex = Boolean(holder.isCex);
  if (excludePools && isPool) return "pool/dex";
  if (excludeCex && isCex) return "cex";
  return null;
}

function holderOwnerBadge(holder) {
  if (holder.isCex) {
    return h("span", { class: "owner-badge owner-cex", title: holder.accountLabel || holder.knownLabel || "Exchange" }, "CEX");
  }
  const t = holder.ownerType;
  if (!t) return null;
  if (t === "verified-protocol-pda") {
    const label = holder.pdaControllerLabel ? `PDA Vault · ${holder.pdaControllerLabel}` : "PDA Vault";
    return h("span", { class: "owner-badge owner-pda", title: holder.pdaControllerProgram || holder.owner || "" }, label);
  }
  if (t === "multisig-pda") {
    const label = holder.pdaControllerLabel ? `Multisig PDA · ${holder.pdaControllerLabel}` : "Multisig PDA";
    return h("span", { class: "owner-badge owner-multisig", title: holder.pdaControllerProgram || holder.owner || "" }, label);
  }
  if (t === "unverified-pda") {
    return h("span", { class: "owner-badge owner-unverified", title: holder.pdaControllerProgram || holder.owner || "" }, "Unverified PDA");
  }
  if (t === "eoa-wallet") {
    return h("span", { class: "owner-badge owner-eoa", title: holder.owner || "" }, "EOA");
  }
  return h("span", { class: "owner-badge owner-unknown" }, "Unknown");
}

function holderRow(holder, excludePools, excludeCex, clusterFunders) {
  const pct = typeof holder.pct === "number" ? holder.pct : 0;
  const width = Math.max(1.5, Math.min(100, pct));
  const exclReason = isHolderExcluded(holder, excludePools, excludeCex);
  const badge = holderOwnerBadge(holder);
  const inCluster = holder.fundedBy && clusterFunders.has(holder.fundedBy);
  const displayLabel = holder.accountLabel || holder.knownLabel || null;
  return h(
    "div",
    { class: `holder-row${exclReason ? " excluded" : ""}`, title: exclReason ? `Excluded (${exclReason})` : "" },
    h(
      "div",
      { class: "holder-meta" },
      h(
        "span",
        null,
        h("span", { class: "dim" }, `#${holder.rank} `),
        h("a", { class: "holder-addr pool-link", href: `https://solscan.io/account/${encodeURIComponent(holder.address)}` }, shortAddr(holder.address)),
        badge ? [" ", badge] : null,
        displayLabel ? [" ", h("span", { class: "holder-tag" }, displayLabel)] : null,
        inCluster ? [" ", h("span", { class: "owner-badge owner-funder", title: `Shared funder: ${holder.fundedBy}` }, "Shared Funder")] : null
      ),
      h("span", null, h("span", { class: "muted spaced-right" }, holder.amountDisplay), h("span", { class: "holder-pct" }, holder.pctFormatted))
    ),
    h("div", { class: "bar-track" }, h("div", { class: "bar-fill", width: `${width.toFixed(2)}%` }))
  );
}

function renderHoldersPanel(r) {
  $("holderProvenance").textContent = r.holders.sourceLabel;
  $("top10BigStat").textContent = typeof r.holders.top10Pct === "number" ? `${r.holders.top10Pct.toFixed(2)}%` : "N/A";

  const excludePools = Boolean($("excludePoolsToggle")?.checked);
  const excludeCex = Boolean($("excludeCexToggle")?.checked);
  const clusterFunders = new Set((r.signals?.fundingClusters?.clusters || []).map((c) => c.funder));

  const effPill = $("effectiveTop10Pill");
  const list = Array.isArray(r.holders.topHolders) ? r.holders.topHolders : [];
  if (list.length > 0) {
    let includedSum = 0;
    let largestIncluded = 0;
    let excludedPct = 0;
    let excludedCount = 0;
    for (const item of list) {
      const pct = typeof item.pct === "number" ? item.pct : 0;
      if (isHolderExcluded(item, excludePools, excludeCex)) {
        excludedPct += pct;
        excludedCount += 1;
      } else {
        includedSum += pct;
        if (pct > largestIncluded) largestIncluded = pct;
      }
    }
    const rawTxt = typeof r.holders.top10Pct === "number" ? `${r.holders.top10Pct.toFixed(2)}%` : "N/A";
    const ownerTxt =
      typeof r.holders.distinctOwnerCount === "number"
        ? ` · ${r.holders.distinctOwnerCount} owners`
        : "";
    effPill.textContent = `Raw Top-10: ${rawTxt} · Filtered Top-10: ${Math.min(100, includedSum).toFixed(2)}% (Top-1: ${largestIncluded.toFixed(2)}%, excluded ${excludedCount} acct / ${excludedPct.toFixed(2)}%)${ownerTxt}`;
  } else if (typeof r.holders.effectiveTop10Pct === "number") {
    const rawTxt = typeof r.holders.top10Pct === "number" ? `${r.holders.top10Pct.toFixed(2)}%` : "N/A";
    effPill.textContent = `Raw Top-10: ${rawTxt} · Effective Non-Protocol Top-10: ${r.holders.effectiveTop10Pct.toFixed(2)}%`;
  } else {
    effPill.textContent = "Effective Top-10: N/A";
  }

  const noteEl = $("holderRpcNote");
  if (r.holders.rpcNote) {
    noteEl.textContent = r.holders.rpcNote;
    noteEl.classList.remove("hidden");
  } else {
    noteEl.classList.add("hidden");
  }

  const barsEl = $("holderBars");
  if (list.length > 0) {
    barsEl.replaceChildren(...list.map((item) => holderRow(item, excludePools, excludeCex, clusterFunders)));
  } else if (typeof r.holders.top10Pct === "number") {
    const pct = Math.min(100, r.holders.top10Pct);
    barsEl.replaceChildren(
      h(
        "div",
        { class: "holder-row" },
        h(
          "div",
          { class: "holder-meta" },
          h("span", { class: "holder-addr" }, "Top-10 Aggregate Share (Jupiter Tokens v2 Audit)"),
          h("span", { class: "holder-pct" }, `${pct.toFixed(2)}%`)
        ),
        h("div", { class: "bar-track" }, h("div", { class: "bar-fill", width: `${pct.toFixed(2)}%` }))
      ),
      h(
        "div",
        { class: "small-note" },
        `Total indexed holders: ${r.holders.totalHolders ? Number(r.holders.totalHolders).toLocaleString() : "N/A"}. Set `,
        h("code", { class: "mono" }, "SOLANA_RPC_URL"),
        " or ",
        h("code", { class: "mono" }, "SOLSCAN_API_KEY"),
        " for per-account holder breakdown."
      )
    );
  } else {
    barsEl.replaceChildren(h("div", { class: "small-note" }, "No per-holder distribution applicable for this mint."));
  }
}

function renderSignalsMatrix(r) {
  const sig = r.signals;
  const panelEl = $("signalsPanel");
  const countsEl = $("signalsCounts");
  const gridEl = $("signalsGrid");
  if (!countsEl || !gridEl) return;
  if (!sig || !Array.isArray(sig.items)) {
    countsEl.replaceChildren();
    gridEl.replaceChildren(h("div", { class: "small-note" }, "Signal matrix unavailable."));
    return;
  }
  const c = sig.counts || {};
  if (panelEl) panelEl.dataset.alerts = String(c.alert || 0);
  countsEl.replaceChildren(
    h("span", { class: "sig-count-pill sig-alert" }, `${c.alert || 0} Alert`),
    h("span", { class: "sig-count-pill sig-observation" }, `${c.observation || 0} Observation`),
    h("span", { class: "sig-count-pill sig-pass" }, `${c.pass || 0} Pass`),
    h("span", { class: "sig-count-pill sig-unavailable" }, `${c.unavailable || 0} Unavailable`),
    h("span", { class: "sig-count-pill sig-not_applicable" }, `${c.notApplicable || 0} N/A`)
  );

  const stateOrder = { alert: 0, observation: 1, pass: 2, unavailable: 3, not_applicable: 4 };
  const sorted = [...sig.items].sort((a, b) => (stateOrder[a.state] ?? 9) - (stateOrder[b.state] ?? 9));

  gridEl.replaceChildren(
    ...sorted.map((s) => {
      const label = s.state === "not_applicable" ? "N/A" : s.state.toUpperCase();
      const metaParts = [];
      if (s.window) metaParts.push(`win=${s.window}`);
      if (s.threshold) metaParts.push(`rule=${s.threshold}`);
      if (s.source) metaParts.push(`src=${s.source}`);
      return h(
        "div",
        { class: `signal-item state-${s.state}` },
        h(
          "div",
          { class: "signal-head" },
          h("span", { class: "signal-title" }, s.title),
          h("span", { class: `signal-badge sig-${s.state}` }, label)
        ),
        h("div", { class: "signal-detail" }, s.detail),
        metaParts.length > 0 ? h("div", { class: "signal-meta" }, metaParts.join(" · ")) : null
      );
    })
  );
}

function renderTradersAndHistory(r) {
  const tBody = $("topTradersBody");
  const tBadge = $("topTradersBadge");
  const tSub = $("topTradersSubtitle");
  const hBody = $("historyTrendsBody");
  const hBadge = $("historyWindowBadge");
  if (!tBody || !hBody) return;

  const t1h = r.solscan?.topTraders1h || null;
  if (t1h && Array.isArray(t1h.traders) && t1h.traders.length > 0) {
    tBadge.textContent = `${t1h.totalSwaps} swaps · ${t1h.uniqueTraders} wallets`;
    tSub.textContent = `Window ~${t1h.coverageMinutes ?? "?"}m${t1h.truncatedAtLimit ? " (200-swap cap reached)" : ""} · trans_id deduplicated`;
    tBody.replaceChildren(
      ...t1h.traders.map((tr) =>
        h(
          "tr",
          null,
          h("td", { class: "mono" }, h("a", { class: "pool-link", href: `https://solscan.io/account/${encodeURIComponent(tr.address)}` }, shortAddr(tr.address))),
          h("td", { class: "mono" }, String(tr.swaps)),
          h("td", { class: "mono" }, `${fmtUsd(tr.buyUsd)} / ${fmtUsd(tr.sellUsd)}`),
          h("td", { class: "mono" }, fmtUsd(tr.volumeUsd)),
          h("td", { class: "mono" }, `${tr.sharePct.toFixed(1)}%`)
        )
      )
    );
  } else {
    tBadge.textContent = "Unavailable";
    tSub.textContent = "Set SOLSCAN_API_KEY in server env (or toggle Mock Mode) to inspect deduplicated 1h top traders";
    tBody.replaceChildren(h("tr", null, h("td", { colSpan: 5, class: "muted" }, "Requires Solscan Pro API /token/defi/activities (never faked when unavailable)")));
  }

  const hist = r.solscan?.history || null;
  if (hist) {
    hBadge.textContent = `${hist.window} Window`;
    const fmtPct = (v) => (typeof v === "number" ? `${v >= 0 ? "+" : ""}${v.toFixed(1)}%` : "N/A");
    const volRatio = typeof hist.volumeRecentToEarlierRatio === "number" ? `${(hist.volumeRecentToEarlierRatio * 100).toFixed(0)}%` : "N/A";
    hBody.replaceChildren(
      h("div", { class: "trend-kpi" }, h("div", { class: "trend-label" }, "Holder Change"), h("div", { class: "trend-val" }, fmtPct(hist.holdersChangePct)), h("div", { class: "trend-sub" }, "Alert if < -10%")),
      h("div", { class: "trend-kpi" }, h("div", { class: "trend-label" }, "Recent vs Earlier Vol"), h("div", { class: "trend-val" }, volRatio), h("div", { class: "trend-sub" }, "Alert if < 25%")),
      h("div", { class: "trend-kpi" }, h("div", { class: "trend-label" }, "Supply Drift"), h("div", { class: "trend-val" }, fmtPct(hist.supplyChangePct)), h("div", { class: "trend-sub" }, "Alert if > 1%")),
      h("div", { class: "trend-kpi" }, h("div", { class: "trend-label" }, "Drawdown from Peak"), h("div", { class: "trend-val" }, fmtPct(hist.priceDrawdownPct)), h("div", { class: "trend-sub" }, "Alert if < -70%"))
    );
  } else {
    const ageH = r.signals?.ageHours;
    hBadge.textContent = ageH != null && ageH < 24 ? "Too Young (<24h)" : "Unavailable";
    const msg =
      ageH != null && ageH < 24
        ? `Listed ${ageH.toFixed(1)}h ago — 1D/7D/30D historical checks require at least 24h of market history.`
        : "Set SOLSCAN_API_KEY (/token/historical-data + /token/price-ohlcv) or click Mode: Mock to inspect 1D/7D/30D trends.";
    hBody.replaceChildren(h("div", { class: "small-note" }, msg));
  }
}

function poolRow(pool, fallbackSymbol) {
  const feeText = pool.feeRateBps != null ? `${pool.feeRateBps} bps` : "—";
  const dexCell = safeHttpUrl(pool.url)
    ? h("a", { class: "pool-link", href: pool.url }, pool.dexId)
    : h("span", null, pool.dexId);
  return h(
    "tr",
    null,
    h("td", null, dexCell, h("div", { class: "sub-line" }, pool.poolType)),
    h("td", { class: "mono" }, `${pool.baseSymbol || fallbackSymbol}/${pool.quoteSymbol || "?"}`),
    h("td", { class: "mono" }, fmtUsd(pool.liquidityUsd)),
    h("td", { class: "mono" }, fmtUsd(pool.volume24hUsd)),
    h("td", { class: "mono" }, feeText)
  );
}

function renderV05GuardPanel(report) {
  const ins = report?.marketInsights;
  const guard = report?.lazorkitGuard;
  const verdictEl = $("v05VerdictLabel");
  if (!verdictEl) return;

  verdictEl.textContent = ins?.verdictLabel || "ANALYSIS READY";
  $("v05PlainSummary").textContent = ins?.plainSummary || "";
  const dec = guard?.decision || "UNKNOWN";
  const badgeEl = $("v05DecisionBadge");
  badgeEl.textContent = dec;
  badgeEl.className = "v05-decision-badge " + (dec === "BLOCK" ? "decision-block" : dec === "LIMIT" ? "decision-limit" : "");
  $("v05SafeCap").textContent = "Max Safe: $" + Number(guard?.maxSafeTradeUsd || 0).toLocaleString();
  $("v05WashStatus").textContent = ins?.washVolume?.status || "UNKNOWN";
  $("v05VolLiq").textContent = (ins?.washVolume?.volToLiqRatio ?? 0) + "x";
  $("v05OrganicTvl").textContent = "$" + Number(ins?.washVolume?.organicLiquidityUsd || 0).toLocaleString();

  const t5 = ins?.washVolume?.traderTop5VolumePct24h;
  const t5El = $("v06Top5Traders");
  if (t5El) t5El.textContent = typeof t5 === "number" ? `${t5.toFixed(1)}% of 24h vol` : "Unavailable (no key)";
  const dmEl = $("v06DataMode");
  const isCachedL2 = Boolean(report?.walletClusters?.provenance?.isCached || report?.walletClusters?.provenance?.mode === "cached-solscan-l2");
  if (dmEl) {
    dmEl.textContent = report?.mockMode
      ? "OFFLINE MOCK FIXTURE"
      : isCachedL2
        ? `LIVE RPC + CACHED L2 (${String(report?.walletClusters?.provenance?.capturedAtUtc || "").slice(0, 16).replace("T", " ")} UTC)`
        : (report?.telemetry?.dataMode || "zero-key-live");
  }

  const evEl = $("v05EvidenceList");
  if (evEl) {
    evEl.replaceChildren(
      ...(ins?.evidence || []).map((item) => h("li", null, `[${String(item.severity || "info").toUpperCase()}] ${item.text}`))
    );
  }
}

function renderReport(r) {
  currentReport = r;
  hasResult.single = true;
  $("exportJsonBtn").disabled = false;
  if (currentMode === "single") $("dashboard").classList.remove("hidden");
  renderPresets(r.mint.mint);

  // Top Plain-English Verdict, Wash Volume & LazorKit Guardrail
  renderV05GuardPanel(r);

  // Avatar & Identity
  const avatar = $("tokenAvatar");
  const fallbackInitials = String(r.identity.symbol || "?").slice(0, 3).toUpperCase();
  const iconUrl = safeHttpUrl(r.identity.icon);
  if (iconUrl) {
    const img = document.createElement("img");
    img.alt = String(r.identity.symbol || "");
    img.referrerPolicy = "no-referrer";
    img.addEventListener("error", () => avatar.replaceChildren(fallbackInitials));
    img.src = iconUrl;
    avatar.replaceChildren(img);
  } else {
    avatar.replaceChildren(fallbackInitials);
  }

  $("tokenSymbol").textContent = r.identity.symbol;
  $("tokenName").textContent = r.identity.name;

  const stdBadge = $("standardBadge");
  stdBadge.textContent = r.mint.tokenStandard;
  stdBadge.className = `badge ${r.mint.isToken2022 ? "t22" : ""}`;

  $("verifiedBadge").className = `badge verified ${r.identity.isVerified ? "" : "hidden"}`;

  $("mintAddress").textContent = r.mint.mint;
  $("solscanLink").href = `https://solscan.io/token/${encodeURIComponent(r.mint.mint)}`;
  $("explorerLink").href = `https://explorer.solana.com/address/${encodeURIComponent(r.mint.mint)}`;

  // KPIs
  $("kpiPrice").textContent = r.identity.priceUsd != null ? fmtUsd(r.identity.priceUsd) : "N/A";
  const ch = r.identity.priceChange24h;
  const chEl = $("kpiChange");
  if (typeof ch === "number") {
    chEl.textContent = `${ch >= 0 ? "+" : ""}${ch.toFixed(2)}% (24h)`;
    chEl.className = `kpi-sub ${ch >= 0 ? "pos" : "neg"}`;
  } else {
    chEl.textContent = "24h change N/A";
    chEl.className = "kpi-sub";
  }

  $("kpiLiquidity").textContent = fmtUsd(r.pools.totalLiquidityUsd);
  $("kpiPoolCount").textContent = `${r.pools.poolCount} Solana pools · Top ${fmtUsd(r.pools.topPoolLiquidityUsd)}`;

  $("kpiVolume").textContent = fmtUsd(r.pools.totalVolume24hUsd);
  $("kpiMcap").textContent = r.identity.mcapUsd ? `MCap ${fmtUsd(r.identity.mcapUsd)}` : "MCap N/A";

  $("kpiSupply").textContent = r.mint.isNativeWrappedSol ? "Dynamic (WSOL)" : r.mint.supplyDisplay;
  $("kpiDecimals").textContent = `${r.mint.decimals} decimals · raw ${r.mint.supplyRaw}`;

  // Authorities
  const mAuth = $("mintAuthVal");
  if (r.mint.mintAuthority) {
    mAuth.textContent = `ACTIVE (${shortAddr(r.mint.mintAuthority)})`;
    mAuth.title = r.mint.mintAuthority;
    mAuth.className = `auth-val mono ${r.risk.isRegulatedStable ? "warn" : "danger"}`;
  } else {
    mAuth.textContent = "REVOKED (Immutable)";
    mAuth.title = "Mint authority is null";
    mAuth.className = "auth-val safe";
  }

  const fAuth = $("freezeAuthVal");
  if (r.mint.freezeAuthority) {
    fAuth.textContent = `ACTIVE (${shortAddr(r.mint.freezeAuthority)})`;
    fAuth.title = r.mint.freezeAuthority;
    fAuth.className = `auth-val mono ${r.risk.isRegulatedStable ? "warn" : "danger"}`;
  } else {
    fAuth.textContent = "REVOKED (Safe)";
    fAuth.title = "Freeze authority is null";
    fAuth.className = "auth-val safe";
  }

  $("accountBytesVal").textContent = `${r.mint.accountBytes} bytes`;

  // Token-2022 TLV Extensions
  const t22Sec = $("t22Section");
  const extensions = Array.isArray(r.mint.extensions) ? r.mint.extensions : [];
  if (r.mint.isToken2022 && extensions.length > 0) {
    t22Sec.classList.remove("hidden");
    $("t22Count").textContent = `${extensions.length} extensions`;
    $("t22Pills").replaceChildren(...extensions.map(extensionPill));
    $("t22Details").replaceChildren(...t22DetailRows(r));
  } else {
    t22Sec.classList.add("hidden");
    $("t22Details").replaceChildren();
  }

  // Risk Gauge
  const circumference = 2 * Math.PI * 56;
  const offset = circumference * (1 - r.risk.score / 100);
  const riskColor = /^#[0-9a-f]{3,8}$/i.test(String(r.risk.color)) ? r.risk.color : "";
  const fill = $("gaugeFill");
  fill.style.strokeDashoffset = String(offset);
  fill.style.stroke = riskColor;

  $("riskScoreNum").textContent = String(r.risk.score);
  $("riskScoreNum").style.color = riskColor;
  const tierBadge = $("riskTierBadge");
  tierBadge.textContent = r.risk.tier;
  tierBadge.style.color = riskColor;

  $("riskSummaryNote").textContent =
    r.risk.activeRiskFlagsCount === 0
      ? "Zero elevated risk signals detected across on-chain & liquidity checks"
      : `${r.risk.activeRiskFlagsCount} active risk signal${r.risk.activeRiskFlagsCount === 1 ? "" : "s"} itemized below`;

  $("riskFlagsList").replaceChildren(
    ...r.risk.factors.map((f) => {
      const cls = f.points === 0 ? "pts-zero" : f.points >= 15 ? "pts-high" : f.points >= 8 ? "pts-med" : "pts-low";
      return h(
        "li",
        { class: "risk-flag-item", title: f.id },
        h("span", { class: `flag-pts ${cls}` }, `+${f.points}`),
        h("div", null, h("div", { class: "flag-title" }, f.title), h("div", { class: "flag-detail" }, f.detail))
      );
    })
  );

  // v0.6.0 5-State Risk Signals Matrix
  renderSignalsMatrix(r);

  // Slippage Table
  $("slippageSubtitle").textContent =
    `Top pool depth ${fmtUsd(r.slippage.topPoolLiquidityUsd)} · LP fee ${r.slippage.lpFeeBpsUsed} bps · Token-2022 transfer tax ${r.slippage.transferFeeBpsUsed} bps`;
  $("slippageBody").replaceChildren(...r.slippage.rows.map((row) => slippageRow(row, r.risk?.effective10kRoundTripBps ?? r.slippage.effective10kRoundTripBps, r.slippage.transferFeeBpsUsed ?? r.mint?.extensionSummary?.transferFeeBps ?? 0)));

  // Token-2022 Integration Readiness
  const readinessCard = $("readinessCard");
  if (readinessCard) {
    readinessCard.dataset.status = r.integrationReadiness?.status || "standard-spl";
  }
  const readinessBody = $("readinessBody");
  const readinessItems = Array.isArray(r.integrationReadiness?.items) ? r.integrationReadiness.items : [];
  if (readinessItems.length > 0) {
    const nodes = [];
    const hookMeta = r.transferHookProgram?.extraAccountMetaList;
    if (hookMeta) {
      const metaText =
        hookMeta.exists === true
          ? `ExtraAccountMetaList PDA ${shortAddr(hookMeta.pda)}: ${hookMeta.extraAccountCount} extra account(s) (${hookMeta.writableCount} writable, ${hookMeta.signerCount} signer)`
          : hookMeta.exists === false
            ? `ExtraAccountMetaList PDA ${shortAddr(hookMeta.pda)} is uninitialized on-chain`
            : `ExtraAccountMetaList unverified (${hookMeta.decodeError || "RPC error"})`;
      nodes.push(h("div", { class: "small-note" }, metaText));
    }
    nodes.push(
      h(
        "ul",
        { class: "readiness-list" },
        readinessItems.map((item) =>
          h(
            "li",
            { class: "readiness-item" },
            h("span", { class: `readiness-id readiness-sev-${item.severity || "info"}` }, item.patternId),
            h("div", null, h("div", { class: "flag-title" }, item.requirement), h("div", { class: "flag-detail" }, item.guidance))
          )
        )
      )
    );
    readinessBody.replaceChildren(...nodes);
  } else {
    readinessBody.replaceChildren(
      h("div", { class: "small-note" }, "Standard SPL — no Token-2022 extension requirements")
    );
  }

  // Enable 1-Click Policy Gate
  clearPolicyGateResult();
  $("policyGateBar")?.classList.remove("hidden");
  if (policyPresetsLoaded) {
    $("policyPresetSelect").disabled = false;
    $("runPolicyGateBtn").disabled = false;
  }

  // Holders (with zero-request pool/CEX exclusion toggles)
  renderHoldersPanel(r);

  // DEX Pools
  $("poolsCountBadge").textContent = `${r.pools.poolCount} pools`;
  if (r.pools.topPools.length > 0) {
    $("poolsBody").replaceChildren(...r.pools.topPools.map((p) => poolRow(p, r.identity.symbol)));
  } else {
    $("poolsBody").replaceChildren(h("tr", null, h("td", { colSpan: 5, class: "muted" }, "No active Solana DEX pools found")));
  }

  // v0.7.0 Live Wallet-Cluster & Cabal Forensics
  renderWalletClusters(r);

  // v0.6.0 Top Traders & Historical Trends
  renderTradersAndHistory(r);

  // Telemetry Footer (with exact endpoints called!)
  const eps = Array.isArray(r.telemetry?.endpointsCalled) ? r.telemetry.endpointsCalled : [];
  $("telemetryBar").replaceChildren(
    h("span", null, `RPC: ${r.telemetry.rpcEndpoint} (slot ${r.telemetry.rpcSlot ?? "?"}, ${r.telemetry.rpcMintLatencyMs}ms)`),
    eps.length > 0 ? h("span", { class: "mono" }, `Endpoints (${eps.length}): ${eps.join(" · ")}`) : null,
    h("span", null, `Total latency: ${r.elapsedMs}ms ${r.fromCache ? "(cached)" : "(live)"} · Inspected ${r.inspectedAt}`)
  );
}

function roundTripBps(r, tradeUsd) {
  const row = (r.slippage?.rows || []).find((x) => x.tradeUsd === tradeUsd);
  const live = row?.jupiterLive;
  const cpBps = row?.constantProduct?.available && typeof row.constantProduct.roundTripModelBps === "number" ? row.constantProduct.roundTripModelBps : null;
  const isAnom = Boolean(live?.quoteAnomaly || row?.quoteAnomaly || (typeof live?.rawRoundTripBps === "number" && live.rawRoundTripBps < 0) || (typeof live?.roundTripBps === "number" && live.roundTripBps < 0));
  const feeBps = Number(r?.slippage?.transferFeeBpsUsed ?? r?.mint?.extensionSummary?.transferFeeBps ?? 0);
  const minFeeRt = Number.isFinite(feeBps) && feeBps > 0 ? Math.round((1 - Math.pow(1 - feeBps / 10000, 2)) * 10000 * 100) / 100 : 0;
  if (live?.available && !isAnom && typeof live.roundTripBps === "number") {
    let bps = live.roundTripBps;
    if (tradeUsd === 10000 && typeof r?.slippage?.effective10kRoundTripBps === "number") {
      bps = Math.max(bps, r.slippage.effective10kRoundTripBps);
    }
    return Math.max(bps, minFeeRt);
  }
  return cpBps !== null ? Math.max(cpBps, minFeeRt) : null;
}

function reportToMarkdown(r) {
  const lines = [
    `## SolScope — ${mdEscape(r.identity.symbol)} (${mdEscape(r.identity.name)})`,
    "",
    `Mint: ${mdCode(r.mint.mint)}`,
    "",
    "| Metric | Value |",
    "|---|---|",
    `| Risk score | **${r.risk.score}/100** (${mdEscape(r.risk.tier)}) |`,
    `| Standard | ${mdEscape(r.mint.tokenStandard)} |`,
    `| Mint authority | ${r.mint.mintAuthority ? `ACTIVE ${mdCode(r.mint.mintAuthority)}` : "Revoked"} |`,
    `| Freeze authority | ${r.mint.freezeAuthority ? `ACTIVE ${mdCode(r.mint.freezeAuthority)}` : "Revoked"} |`
  ];
  const sc = r.signals?.counts;
  if (sc) {
    lines.push(`| 5-State Signals | ${sc.alert} alert, ${sc.observation} obs, ${sc.pass} pass, ${sc.unavailable} unavail, ${sc.notApplicable} n/a |`);
  }
  const summary = r.mint.extensionSummary || {};
  if (r.mint.isToken2022 && Array.isArray(summary.names) && summary.names.length > 0) {
    lines.push(`| Token-2022 extensions | ${summary.names.map(mdEscape).join(", ")} |`);
    lines.push(`| Transfer fee | ${summary.transferFeeBps || 0} bps |`);
  }
  const rt1k = roundTripBps(r, 1000);
  const rt10k = roundTripBps(r, 10000);
  lines.push(`| Total DEX liquidity | ${fmtUsd(r.pools.totalLiquidityUsd)} |`);
  lines.push(`| Top-10 holders | ${typeof r.holders.top10Pct === "number" ? `${r.holders.top10Pct.toFixed(2)}%` : "N/A"} |`);
  lines.push(`| $1K round trip | ${rt1k === null ? "N/A" : `${rt1k.toFixed(1)} bps`} |`);
  lines.push(`| $10K round trip | ${rt10k === null ? "N/A" : `${rt10k.toFixed(1)} bps`} |`);

  const active = r.risk.factors.filter((f) => f.points > 0);
  lines.push("", `### Active risk factors (${active.length})`, "");
  if (active.length === 0) {
    lines.push("None.");
  } else {
    lines.push("| Points | Severity | ID | Finding |", "|---:|---|---|---|");
    for (const f of active) lines.push(`| +${f.points} | ${mdEscape(f.severity)} | ${mdCode(f.id)} | ${mdEscape(f.title)} |`);
  }
  lines.push("");
  return lines.join("\n");
}

function clearPolicyGateResult() {
  const el = $("policyGateResult");
  if (!el) return;
  el.replaceChildren();
  el.className = "policy-gate-result hidden";
}

async function runPolicyGate() {
  if (!currentReport || !policyPresetsLoaded) return;
  const preset = $("policyPresetSelect").value;
  if (!preset) return;
  const btn = $("runPolicyGateBtn");
  const out = $("policyGateResult");
  btn.disabled = true;
  btn.textContent = "Evaluating...";
  try {
    const res = await fetch("/api/policy", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ report: currentReport, preset })
    });
    let data = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }
    if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
    const verdict = data.result || {};
    const passed = Boolean(verdict.passed);
    out.className = `policy-gate-result ${passed ? "policy-pass" : "policy-fail"}`;
    const children = [
      h("strong", null, `${passed ? "PASS" : "FAIL"} (${preset}): `),
      h("span", null, verdict.summary || (passed ? "All rules passed" : "Policy violated"))
    ];
    if (Array.isArray(verdict.violations) && verdict.violations.length > 0) {
      children.push(
        h(
          "ul",
          { class: "policy-violations" },
          verdict.violations.map((v) => h("li", null, `${v.rule}: ${v.message}`))
        )
      );
    }
    out.replaceChildren(...children);
  } catch (err) {
    out.className = "policy-gate-result policy-fail";
    out.replaceChildren(h("span", null, `Policy gate error: ${err.message}`));
  } finally {
    btn.textContent = "Run Policy Gate";
    btn.disabled = !currentReport || !policyPresetsLoaded;
  }
}

async function runInspection(mint) {
  const clean = String(mint || "").trim();
  if (!clean) return;
  clearPolicyGateResult();
  setLoading(true, `Inspecting ${clean}${mockMode ? " (Mock Mode)" : " on Solana Mainnet"}...`);
  try {
    const q = `/api/inspect?mint=${encodeURIComponent(clean)}${mockMode ? "&mock=1" : ""}`;
    renderReport(await apiGet(q));
  } catch (err) {
    showError(err.message);
  } finally {
    setLoading(false);
  }
}

// ---------------------------------------------------------------------------------------------
// Scan New Tokens (v0.6.0 Launchpad Radar)
// ---------------------------------------------------------------------------------------------

function renderScanResults(data) {
  const rows = Array.isArray(data.results) ? data.results : [];
  const tbodyRows = rows.length > 0
    ? rows.map((row) => {
        const inspectBtn = h("button", { type: "button", class: "btn-tiny" }, "Check ->");
        inspectBtn.addEventListener("click", () => {
          $("mintInput").value = row.mint;
          setMode("single");
          runInspection(row.mint);
        });
        const sigBadges = [
          h("span", { class: `sig-count-pill ${row.counts.alert > 0 ? "sig-alert" : "sig-pass"}` }, `${row.counts.alert} alert`),
          " ",
          h("span", { class: "sig-count-pill sig-observation" }, `${row.counts.observation} obs`),
          " ",
          h("span", { class: "sig-count-pill sig-pass" }, `${row.counts.pass} pass`)
        ];
        return h(
          "tr",
          null,
          h("td", null, h("strong", null, row.symbol), h("div", { class: "sub-line mono" }, `${row.name.slice(0, 24)} · ${shortAddr(row.mint)}`)),
          h("td", null, h("span", { class: "badge" }, row.platformLabel)),
          h("td", null, sigBadges),
          h("td", { class: "mono" }, fmtUsd(row.liquidityUsd)),
          h("td", { class: "mono" }, fmtUsd(row.volume24hUsd)),
          h("td", { class: "mono" }, typeof row.traderTop5VolumePct24h === "number" ? `${row.traderTop5VolumePct24h.toFixed(1)}%` : "—"),
          h("td", null, row.alerts.length > 0 ? h("span", { class: "neg" }, row.alerts.join(" · ")) : h("span", { class: "pos" }, "No alerts")),
          h("td", null, inspectBtn)
        );
      })
    : [h("tr", null, h("td", { colSpan: 8, class: "muted" }, data.error || "No tokens matched the selected filters. Try lowering Min Liquidity or switching to Mock Mode."))];

  const card = h(
    "section",
    { class: "card" },
    h(
      "div",
      { class: "card-head" },
      h("div", null, h("h2", null, `Launchpad Radar (${data.totalMatched} matched)`), h("p", { class: "card-subtitle" }, data.source)),
      h("span", { class: "badge" }, data.mode)
    ),
    h(
      "div",
      { class: "table-wrap" },
      h(
        "table",
        { class: "data-table compact" },
        h(
          "thead",
          null,
          h(
            "tr",
            null,
            h("th", null, "Token"),
            h("th", null, "Launchpad"),
            h("th", null, "9-Rule Signals"),
            h("th", null, "Liquidity"),
            h("th", null, "24h Vol"),
            h("th", null, "Top-5 Traders"),
            h("th", null, "Active Alerts"),
            h("th", null, "Action")
          )
        ),
        h("tbody", null, tbodyRows)
      )
    ),
    actionButtons(null, () => data, `solscope-scan-${Date.now()}.json`)
  );

  hasResult.scan = true;
  $("scanResult").replaceChildren(card);
  if (currentMode === "scan") $("scanResult").classList.remove("hidden");
}

async function runScan() {
  const platform = $("scanPlatform")?.value || "all";
  const minLiquidity = $("scanMinLiq")?.value || "5000";
  const minVolume24h = $("scanMinVol")?.value || "10000";
  const limit = $("scanLimit")?.value || "20";
  setLoading(true, `Scanning newest Solana tokens (${platform})${mockMode ? " [Mock]" : ""}...`);
  try {
    const q = `/api/scan?platform=${encodeURIComponent(platform)}&minLiquidity=${encodeURIComponent(minLiquidity)}&minVolume24h=${encodeURIComponent(minVolume24h)}&limit=${encodeURIComponent(limit)}${mockMode ? "&mock=1" : ""}`;
    renderScanResults(await apiGet(q));
  } catch (err) {
    showError(err.message);
  } finally {
    setLoading(false);
  }
}

// ---------------------------------------------------------------------------------------------
// Compare 2 Tokens
// ---------------------------------------------------------------------------------------------

function compareToMarkdown(cmp) {
  const nameA = mdEscape(cmp.a.symbol ?? "A");
  const nameB = mdEscape(cmp.b.symbol ?? "B");
  const lines = [`## SolScope compare — ${nameA} vs ${nameB}`, "", `> ${mdEscape(cmp.verdict)}`, "", `| Metric | ${nameA} | ${nameB} | Better |`, "|---|---|---|---|"];
  for (const row of cmp.rows) {
    const better = row.better === "a" ? nameA : row.better === "b" ? nameB : row.better === "tie" ? "=" : "n/a";
    lines.push(`| ${mdEscape(row.metric)} | ${mdEscape(row.display[0])} | ${mdEscape(row.display[1])} | ${better} |`);
  }
  lines.push("", `A: ${mdCode(cmp.a.mint)}  `, `B: ${mdCode(cmp.b.mint)}`, "");
  return lines.join("\n");
}

function renderCompare(data) {
  const cmp = data.comparison;
  const nameA = cmp.a.symbol ?? "Token A";
  const nameB = cmp.b.symbol ?? "Token B";

  const headCell = (side, name) =>
    h("th", null, name, h("div", { class: "sub-line mono", title: side.mint || "" }, shortAddr(side.mint)));

  const bodyRows = cmp.rows.map((row) => {
    const cell = (index, side) => {
      const cls = row.better === side ? "mono cell-better" : row.better && row.better !== "tie" ? "mono cell-worse" : "mono";
      const content = [row.display[index]];
      if (row.metric === "Transfer hook") {
        const hook = (side === "a" ? cmp.a : cmp.b).transferHook;
        if (hook) content.splice(0, 1, stateBadge(hookState(hook)));
      }
      return h("td", { class: cls }, content);
    };
    return h("tr", null, h("td", null, row.metric), cell(0, "a"), cell(1, "b"));
  });

  const card = h(
    "section",
    { class: "card" },
    h("div", { class: "card-head" }, h("div", null, h("h2", null, `${nameA} vs ${nameB}`), h("p", { class: "card-subtitle" }, "Green marks the safer side of each metric"))),
    h("p", { class: "verdict" }, cmp.verdict),
    h(
      "div",
      { class: "table-wrap" },
      h(
        "table",
        { class: "data-table" },
        h("thead", null, h("tr", null, h("th", null, "Metric"), headCell(cmp.a, nameA), headCell(cmp.b, nameB))),
        h("tbody", null, bodyRows)
      )
    ),
    actionButtons(() => compareToMarkdown(cmp), () => data, `solscope-compare-${nameA}-${nameB}.json`)
  );

  hasResult.compare = true;
  $("compareResult").replaceChildren(card);
  if (currentMode === "compare") $("compareResult").classList.remove("hidden");
}

async function runCompare() {
  const a = $("compareInputA").value.trim();
  const b = $("compareInputB").value.trim();
  if (!a || !b) return showError("Enter two tokens to compare.");
  setLoading(true, `Comparing ${a} and ${b} on Solana Mainnet...`);
  try {
    renderCompare(await apiGet(`/api/compare?a=${encodeURIComponent(a)}&b=${encodeURIComponent(b)}`));
  } catch (err) {
    showError(err.message);
  } finally {
    setLoading(false);
  }
}

// ---------------------------------------------------------------------------------------------
// Program Inspector
// ---------------------------------------------------------------------------------------------

function renderProgram(p) {
  const state = p.immutable === true ? { label: "IMMUTABLE", cls: "immutable" } : p.immutable === false ? { label: "UPGRADEABLE", cls: "upgradeable" } : { label: "UNKNOWN", cls: "unverified" };
  const row = (label, value) => [h("dt", null, label), h("dd", null, value ?? "—")];

  const card = h(
    "section",
    { class: "card" },
    h(
      "div",
      { class: "card-head" },
      h("div", null, h("h2", null, "Program Upgradeability"), h("p", { class: "card-subtitle mono" }, p.programId)),
      stateBadge(state)
    ),
    h(
      "dl",
      { class: "kv-grid" },
      row("Loader", `${p.loaderType} (${p.owner ?? "unknown owner"})`),
      row("Executable", String(p.executable)),
      row("ProgramData account", p.programDataAddress),
      row("Last deploy slot", p.lastDeploySlot === null || p.lastDeploySlot === undefined ? null : Number(p.lastDeploySlot).toLocaleString()),
      row("Upgrade authority", p.upgradeAuthority ?? (p.immutable === true ? "none — bytecode is fixed" : null))
    ),
    p.note ? h("p", { class: "small-note" }, p.note) : null,
    p.error ? h("p", { class: "small-note" }, p.error) : null,
    actionButtons(null, () => p, `solscope-program-${p.programId}.json`)
  );

  hasResult.program = true;
  $("programResult").replaceChildren(card);
  if (currentMode === "program") $("programResult").classList.remove("hidden");
}

async function runProgram() {
  const id = $("programInput").value.trim();
  if (!id) return showError("Enter a program ID.");
  setLoading(true, `Inspecting program ${id}...`);
  try {
    renderProgram(await apiGet(`/api/program?id=${encodeURIComponent(id)}`));
  } catch (err) {
    showError(err.message);
  } finally {
    setLoading(false);
  }
}

// ---------------------------------------------------------------------------------------------
// Init
// ---------------------------------------------------------------------------------------------

function downloadCurrentReport() {
  if (!currentReport) return;
  downloadJson(currentReport, `solscope-${currentReport.identity.symbol}-${Date.now()}.json`);
}

async function init() {
  updateMockToggleUi();
  refreshNetworkPulse();

  try {
    const data = await apiGet("/api/presets");
    presetsList = Array.isArray(data.presets) ? data.presets : [];
    renderPresets();
  } catch {
    // presets are optional
  }

  try {
    const pData = await apiGet("/api/policy-presets");
    const list = Array.isArray(pData.presets) ? pData.presets : [];
    const sel = $("policyPresetSelect");
    if (list.length > 0 && sel) {
      sel.replaceChildren(...list.map((p) => h("option", { value: p.id }, `${p.id} — ${p.name}`)));
      policyPresetsLoaded = true;
    }
  } catch {
    policyPresetsLoaded = false;
    const out = $("policyGateResult");
    if (out) {
      out.className = "policy-gate-result";
      out.replaceChildren(h("span", null, "Policy presets unavailable from server."));
    }
  }

  $("runPolicyGateBtn")?.addEventListener("click", () => runPolicyGate());
  $("excludePoolsToggle")?.addEventListener("change", () => { if (currentReport) renderHoldersPanel(currentReport); });
  $("excludeCexToggle")?.addEventListener("change", () => { if (currentReport) renderHoldersPanel(currentReport); });

  $("mockModeToggle")?.addEventListener("click", () => {
    mockMode = !mockMode;
    updateMockToggleUi();
    refreshNetworkPulse();
    if (currentMode === "scan") runScan();
    else if (currentMode === "single") runInspection($("mintInput").value || "BONK");
  });

  $("copyLazorKitBtn")?.addEventListener("click", async () => {
    if (!currentReport) return;
    flashButton($("copyLazorKitBtn"), await copyText(JSON.stringify(currentReport.lazorkitGuard || {}, null, 2)), "Copy LazorKit JSON");
  });
  $("copyMcpBtn")?.addEventListener("click", async () => {
    const cfg = JSON.stringify({ mcpServers: { solscope: { command: "node", args: ["bin/solscope.js", "mcp"] } } }, null, 2);
    flashButton($("copyMcpBtn"), await copyText(cfg), "Copy MCP Config");
  });

  for (const [mode, view] of Object.entries(MODE_VIEWS)) {
    $(view.tab)?.addEventListener("click", () => {
      setMode(mode);
      if (mode === "scan" && !hasResult.scan) runScan();
    });
  }

  $("inspectForm").addEventListener("submit", (e) => {
    e.preventDefault();
    runInspection($("mintInput").value);
  });
  $("scanForm")?.addEventListener("submit", (e) => {
    e.preventDefault();
    runScan();
  });
  $("compareForm").addEventListener("submit", (e) => {
    e.preventDefault();
    runCompare();
  });
  $("programForm").addEventListener("submit", (e) => {
    e.preventDefault();
    runProgram();
  });

  $("copyMintBtn").addEventListener("click", async () => {
    if (!currentReport) return;
    flashButton($("copyMintBtn"), await copyText(currentReport.mint.mint), "Copy");
  });
  $("copyMarkdownBtn").addEventListener("click", async () => {
    if (!currentReport) return;
    flashButton($("copyMarkdownBtn"), await copyText(reportToMarkdown(currentReport)), "Copy Markdown");
  });
  $("downloadJsonBtn").addEventListener("click", downloadCurrentReport);
  $("exportJsonBtn").addEventListener("click", downloadCurrentReport);

  const urlParams = new URLSearchParams(window.location.search);
  const urlMode = urlParams.get("mode");
  if (urlMode === "scan") {
    setMode("scan");
    runScan();
  } else {
    const initial = urlParams.get("mint") || (mockMode ? "SOLC" : "RAY");
    $("mintInput").value = initial;
    runInspection(initial);
  }
}

init();

function renderWalletClusters(r) {
  const panel = $("clustersPanel");
  const badge = $("clustersVerdictBadge");
  const subtitle = $("clustersSubtitle");
  const metrics = $("clustersMetrics");
  const body = $("clustersBody");
  if (!panel || !badge || !metrics || !body) return;

  const clu = r.walletClusters || null;
  if (!clu) {
    badge.textContent = "UNAVAILABLE";
    metrics.replaceChildren();
    body.replaceChildren(h("div", { class: "small-note" }, "Wallet-cluster telemetry unavailable for this token."));
    return;
  }

  const isCachedClu = Boolean(clu?.provenance?.isCached || clu?.provenance?.mode === "cached-solscan-l2");
  const verdictLabel =
    clu.verdict === "CABAL_ALERT"
      ? "CABAL ALERT"
      : clu.verdict === "COORDINATED_OBSERVATION"
        ? "COORDINATED"
        : clu.verdict === "INCONCLUSIVE"
          ? "INCONCLUSIVE"
          : clu.verdict === "INDEPENDENT_PASS"
            ? "INDEPENDENT"
            : "UNAVAILABLE";
  badge.textContent = isCachedClu ? `${verdictLabel} (CACHED L2)` : verdictLabel;
  badge.className = `badge ${
    clu.verdict === "CABAL_ALERT"
      ? "badge-danger"
      : clu.verdict === "COORDINATED_OBSERVATION" || clu.verdict === "INCONCLUSIVE"
        ? "badge-warn"
        : clu.verdict === "INDEPENDENT_PASS"
          ? "badge-ok"
          : ""
  }`;
  if (subtitle) subtitle.textContent = clu.headline || "Shared SOL funder + synchronized slot co-buying graph";

  metrics.replaceChildren(
    h("div", { class: "cluster-kpi" }, h("div", { class: "cluster-kpi-label" }, "Top Wallets Analyzed"), h("div", { class: "cluster-kpi-val" }, String(clu.analyzedWalletCount ?? 0))),
    h("div", { class: "cluster-kpi" }, h("div", { class: "cluster-kpi-label" }, "Effective Actors"), h("div", { class: "cluster-kpi-val" }, String(clu.effectiveActorCount ?? 0))),
    h("div", { class: "cluster-kpi" }, h("div", { class: "cluster-kpi-label" }, "Wallet Collapse"), h("div", { class: "cluster-kpi-val" }, `${((clu.collapseRatio || 0) * 100).toFixed(1)}%`)),
    h("div", { class: "cluster-kpi" }, h("div", { class: "cluster-kpi-label" }, "HHI Jump"), h("div", { class: "cluster-kpi-val" }, `+${clu.hhiDelta ?? 0}`))
  );

  const svgWrap = $("clustersSvgWrap");
  if (svgWrap) {
    svgWrap.replaceChildren(buildClusterSvgGraph(clu, r.identity?.symbol || "TOKEN"));
  }
  const clusters = Array.isArray(clu.clusters) ? clu.clusters : [];
  if (clusters.length === 0) {
    const note = clu.verdict === "INCONCLUSIVE"
      ? (clu.headline || "INCONCLUSIVE (PARTIAL COVERAGE): no links found across covered holders, but incomplete coverage or CEX-filtered funders prevent proving independence.")
      : clu.hasTelemetry
        ? "No multi-wallet shared-funder or synchronized co-buyer clusters detected among analyzed top non-pool holders."
        : "No funder or entry-slot telemetry resolved (public RPC rate limit or deep wallet history; optional Solscan Pro API v2 accelerates this).";
    body.replaceChildren(h("div", { class: "small-note" }, note));
    return;
  }

  body.replaceChildren(
    ...clusters.map((actor) =>
      h(
        "div",
        { class: "cluster-actor-card" },
        h(
          "div",
          { class: "cluster-actor-head" },
          h("span", { class: "cluster-actor-title" }, `${actor.actorId}: ${actor.walletCount} wallets -> ${actor.combinedPct}% supply`),
          h(
            "div",
            { class: "cluster-edge-tags" },
            ...(actor.edgeTypes || []).map((et) => h("span", { class: "cluster-edge-pill" }, et)),
            actor.slotSpan !== null && actor.slotSpan !== undefined
              ? h("span", { class: "cluster-edge-pill" }, `span: ${actor.slotSpan} slots`)
              : null
          )
        ),
        h(
          "div",
          { class: "cluster-wallets-list" },
          ...(actor.wallets || []).map((w) =>
            h("span", { class: "cluster-wallet-chip" }, `${w.short} (${w.pct}%)${w.label ? ` · ${w.label}` : ""}`)
          )
        )
      )
    )
  );
}

function buildClusterSvgGraph(clu, symbol) {
  const ns = "http://www.w3.org/2000/svg";
  const el = (tag, attrs = {}, text = null) => {
    const node = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
    if (text !== null) node.textContent = text;
    return node;
  };
  const svg = el("svg", { viewBox: "0 0 760 220", width: "100%", height: "220", role: "img", "aria-label": "Wallet Cluster Network Graph" });
  svg.appendChild(el("rect", { x: 0, y: 0, width: 760, height: 220, rx: 12, fill: "#060a14", stroke: "rgba(148,163,184,0.18)" }));

  const nodes = Array.isArray(clu.nodes) ? clu.nodes.slice(0, 10) : [];
  if (nodes.length === 0) {
    svg.appendChild(el("text", { x: 380, y: 114, "text-anchor": "middle", fill: "#64748b", "font-size": 13 }, "No top non-pool holders available for graph rendering"));
    return svg;
  }

  // Center Mint Node
  const cx = 380, cy = 112;
  const clusterWalletSet = new Set();
  for (const c of clu.clusters || []) for (const w of c.wallets || []) clusterWalletSet.add(w.wallet);

  const posByWallet = new Map();
  nodes.forEach((n, idx) => {
    const angle = (Math.PI * 2 * idx) / nodes.length - Math.PI / 2;
    const rx = 250, ry = 76;
    posByWallet.set(n.wallet, { x: cx + Math.cos(angle) * rx, y: cy + Math.sin(angle) * ry, n });
  });

  const isUnverifiedClu = clu.verdict === "UNAVAILABLE" || clu.verdict === "INCONCLUSIVE";
  // Edges to mint (subtle)
  for (const { x, y, n } of posByWallet.values()) {
    svg.appendChild(el("line", { x1: cx, y1: cy, x2: x, y2: y, stroke: clusterWalletSet.has(n.wallet) ? "rgba(244,63,94,0.35)" : (isUnverifiedClu ? "rgba(148,163,184,0.26)" : "rgba(20,241,149,0.22)"), "stroke-width": 1.2 }));
  }

  // Cluster edges (red = shared-funder, amber dashed = co-buy-slot/time)
  for (const e of clu.edges || []) {
    const a = posByWallet.get(e.from);
    const b = posByWallet.get(e.to);
    if (!a || !b) continue;
    const isFunder = e.type === "shared-funder";
    svg.appendChild(el("line", {
      x1: a.x, y1: a.y, x2: b.x, y2: b.y,
      stroke: isFunder ? "#f43f5e" : "#f59e0b",
      "stroke-width": isFunder ? 2.4 : 1.8,
      "stroke-dasharray": isFunder ? "none" : "5 4"
    }));
  }

  // Draw wallet nodes
  for (const { x, y, n } of posByWallet.values()) {
    const inCabal = clusterWalletSet.has(n.wallet);
    const r = Math.max(10, Math.min(20, 9 + (n.pct || 0) * 0.8));
    svg.appendChild(el("circle", { cx: x, cy: y, r, fill: inCabal ? "rgba(244,63,94,0.22)" : (isUnverifiedClu ? "rgba(148,163,184,0.18)" : "rgba(20,241,149,0.16)"), stroke: inCabal ? "#f43f5e" : (isUnverifiedClu ? "#94a3b8" : "#14f195"), "stroke-width": 2 }));
    svg.appendChild(el("text", { x, y: y + 4, "text-anchor": "middle", fill: "#f8fafc", "font-size": 10, "font-weight": 700, "font-family": "ui-monospace, monospace" }, `${n.pct}%`));
    svg.appendChild(el("text", { x, y: y + r + 12, "text-anchor": "middle", fill: "#94a3b8", "font-size": 9.5, "font-family": "ui-monospace, monospace" }, n.label || (n.short || shortAddr(n.wallet || "")).slice(0, 8)));
  }

  // Center Mint Badge
  svg.appendChild(el("circle", { cx, cy, r: 28, fill: "#0f172a", stroke: "#00d1ff", "stroke-width": 2.4 }));
  svg.appendChild(el("text", { x: cx, y: cy + 4, "text-anchor": "middle", fill: "#7dd3fc", "font-size": 11, "font-weight": 800 }, String(symbol).slice(0, 7)));

  // Legend
  svg.appendChild(el("line", { x1: 16, y1: 18, x2: 34, y2: 18, stroke: "#f43f5e", "stroke-width": 2.4 }));
  svg.appendChild(el("text", { x: 40, y: 22, fill: "#cbd5e1", "font-size": 10.5 }, "Shared SOL Funder"));
  svg.appendChild(el("line", { x1: 158, y1: 18, x2: 176, y2: 18, stroke: "#f59e0b", "stroke-width": 2, "stroke-dasharray": "4 3" }));
  svg.appendChild(el("text", { x: 182, y: 22, fill: "#cbd5e1", "font-size": 10.5 }, "Synchronized Co-Buy (<=30 slots)"));
  const legUnverified = clu.verdict === "UNAVAILABLE" || clu.verdict === "INCONCLUSIVE";
  svg.appendChild(el("circle", { cx: 382, cy: 18, r: 5, fill: legUnverified ? "rgba(148,163,184,0.25)" : "rgba(20,241,149,0.25)", stroke: legUnverified ? "#94a3b8" : "#14f195", "stroke-width": 1.5 }));
  svg.appendChild(el("text", { x: 393, y: 22, fill: "#cbd5e1", "font-size": 10.5 }, clu.verdict === "UNAVAILABLE" ? "Unverified Holder (No Proof)" : clu.verdict === "INCONCLUSIVE" ? "Observed Holder (Partial)" : "Independent Holder"));
  return svg;
}
