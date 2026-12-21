// SolScope Frontend Controller — zero-build vanilla ES module.
//
// Rendering rule: everything from the API (token names, symbols, labels, URLs) is untrusted on-chain or
// third-party data. It is only ever written through textContent / DOM properties via `h()`, never parsed
// as HTML, and URLs are only assigned after an http(s) scheme check.

const $ = (id) => document.getElementById(id);

let currentReport = null;
let currentMode = "single";
let presetsList = [];
let policyPresetsLoaded = false;

// ---------------------------------------------------------------------------------------------
// Safe DOM helpers
// ---------------------------------------------------------------------------------------------

/** Return a normalized http(s) URL, or null for anything else (javascript:, data:, relative, malformed). */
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

/** Tiny element builder. Children are appended as text nodes unless they are already DOM nodes. */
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
    // Fallback for non-secure contexts where the async clipboard API is unavailable.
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
  for (const id of ["inspectBtn", "compareBtn", "programBtn"]) $(id).disabled = isLoading;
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
  compare: { tab: "tabCompare", panel: "compareSearchPanel", result: "compareResult" },
  program: { tab: "tabProgram", panel: "programSearchPanel", result: "programResult" }
};
const hasResult = { single: false, compare: false, program: false };

function setMode(mode) {
  currentMode = mode;
  for (const [name, view] of Object.entries(MODE_VIEWS)) {
    const active = name === mode;
    $(view.tab).classList.toggle("active", active);
    $(view.tab).setAttribute("aria-selected", String(active));
    $(view.panel).classList.toggle("hidden", !active);
    $(view.result).classList.toggle("hidden", !active || !hasResult[name]);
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
  if (ext.name === "TransferFeeConfig") {
    const bps = d.activeBasisPoints || 0;
    extra = ` (${(bps / 100).toFixed(2)}%)`;
    hot = bps > 0;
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
    extra = ` (${d.multiplier}×)`;
    hot = d.authority != null || d.multiplier !== 1;
  } else if (ext.name === "InterestBearingConfig" && typeof d.currentRateBps === "number") {
    extra = ` (${(d.currentRateBps / 100).toFixed(2)}% APR)`;
  } else if (ext.name === "Pausable" && d.paused) {
    extra = " (PAUSED)";
    hot = true;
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
      h("span", { class: "mono" }, `multiplier ${scaled.multiplier}×`)
    ];
    const ts = Number(scaled.newMultiplierEffectiveTimestamp);
    if (scaled.newMultiplier !== scaled.multiplier && Number.isFinite(ts) && ts > 0) {
      const when = new Date(ts * 1000);
      const whenText = Number.isNaN(when.getTime()) ? `timestamp ${scaled.newMultiplierEffectiveTimestamp}` : when.toISOString().slice(0, 16).replace("T", " ") + " UTC";
      parts.push(h("span", { class: "muted" }, `→ ${scaled.newMultiplier}× effective ${whenText}`));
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

function slippageRow(row) {
  const cp = row.constantProduct || {};
  const live = row.jupiterLive;

  const cp1 = cp.available ? `${fmtNum(cp.oneWayImpactBps)} bps (${fmtNum(cp.oneWayImpactBps / 100, 2)}%)` : "N/A";
  const cpRt = cp.available
    ? [h("strong", null, `${fmtNum(cp.roundTripModelBps)} bps`), " ", h("span", { class: "muted" }, `($${fmtNum(cp.roundTripLossUsd, 2)})`)]
    : "N/A";

  let liveCell = h("span", { class: "dim" }, live?.error || "Unavailable");
  let routeCell = h("span", { class: "dim" }, "—");
  if (live?.available) {
    const cls = live.roundTripBps >= 200 ? "neg" : live.roundTripBps <= 40 ? "pos" : "";
    liveCell = [
      h("strong", { class: cls }, `${fmtNum(live.roundTripBps)} bps`),
      " ",
      h("span", { class: "muted" }, `($${fmtNum(live.roundTripLossUsd, 2)} via ${live.quoteSymbol})`)
    ];
    routeCell = (live.buyRoute || []).map((lbl) => h("span", { class: "route-pill" }, lbl));
  }

  let deltaCell = h("span", { class: "dim" }, "—");
  if (typeof row.modelVsLiveDeltaBps === "number") {
    const d = row.modelVsLiveDeltaBps;
    deltaCell =
      d <= 0
        ? h("span", { class: "delta-good" }, `${d.toFixed(1)} bps (CLMM/Agg better)`)
        : h("span", { class: "delta-bad" }, `+${d.toFixed(1)} bps worse than x·y=k`);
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

function holderOwnerBadge(holder) {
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

function holderRow(holder) {
  const pct = typeof holder.pct === "number" ? holder.pct : 0;
  const width = Math.max(1.5, Math.min(100, pct));
  const badge = holderOwnerBadge(holder);
  return h(
    "div",
    { class: "holder-row" },
    h(
      "div",
      { class: "holder-meta" },
      h(
        "span",
        null,
        h("span", { class: "dim" }, `#${holder.rank} `),
        h("a", { class: "holder-addr pool-link", href: `https://solscan.io/account/${encodeURIComponent(holder.address)}` }, shortAddr(holder.address)),
        badge ? [" ", badge] : null,
        holder.knownLabel ? [" ", h("span", { class: "holder-tag" }, holder.knownLabel)] : null
      ),
      h("span", null, h("span", { class: "muted spaced-right" }, holder.amountDisplay), h("span", { class: "holder-pct" }, holder.pctFormatted))
    ),
    h("div", { class: "bar-track" }, h("div", { class: "bar-fill", width: `${width.toFixed(2)}%` }))
  );
}

function poolRow(pool, fallbackSymbol) {
  const feeText = pool.feeRateBps != null ? `${pool.feeRateBps} bps` : "—";
  // DexScreener URLs are third-party data: only link when the scheme is http(s).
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

function renderReport(r) {
  currentReport = r;
  hasResult.single = true;
  $("exportJsonBtn").disabled = false;
  if (currentMode === "single") $("dashboard").classList.remove("hidden");
  renderPresets(r.mint.mint);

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

  // Token-2022 TLV Extensions (+ ScaledUiAmount details and TransferHook upgradeability badge)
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

  // Slippage Table
  $("slippageSubtitle").textContent =
    `Top pool depth ${fmtUsd(r.slippage.topPoolLiquidityUsd)} · LP fee ${r.slippage.lpFeeBpsUsed} bps · Token-2022 transfer tax ${r.slippage.transferFeeBpsUsed} bps`;
  $("slippageBody").replaceChildren(...r.slippage.rows.map(slippageRow));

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
            h(
              "div",
              null,
              h("div", { class: "flag-title" }, item.requirement),
              h("div", { class: "flag-detail" }, item.guidance)
            )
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

  // Enable 1-Click Policy Gate once a report is loaded (and clear stale results)
  clearPolicyGateResult();
  $("policyGateBar")?.classList.remove("hidden");
  if (policyPresetsLoaded) {
    $("policyPresetSelect").disabled = false;
    $("runPolicyGateBtn").disabled = false;
  }

  // Holder Concentration
  $("holderProvenance").textContent = r.holders.sourceLabel;
  $("top10BigStat").textContent = typeof r.holders.top10Pct === "number" ? `${r.holders.top10Pct.toFixed(2)}%` : "N/A";
  const effPill = $("effectiveTop10Pill");
  if (typeof r.holders.effectiveTop10Pct === "number") {
    const rawTxt = typeof r.holders.top10Pct === "number" ? `${r.holders.top10Pct.toFixed(2)}%` : "N/A";
    const ownerTxt =
      typeof r.holders.distinctOwnerCount === "number"
        ? ` · ${r.holders.distinctOwnerCount} distinct owner${r.holders.distinctOwnerCount === 1 ? "" : "s"}`
        : "";
    effPill.textContent = `Raw Top-10: ${rawTxt} · Effective Non-Protocol Top-10: ${r.holders.effectiveTop10Pct.toFixed(2)}%${ownerTxt}`;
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
  if (r.holders.topHolders && r.holders.topHolders.length > 0) {
    barsEl.replaceChildren(...r.holders.topHolders.map(holderRow));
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
        " to display per-account RPC balances for high-holder stablecoins."
      )
    );
  } else {
    barsEl.replaceChildren(h("div", { class: "small-note" }, "No per-holder distribution applicable for this mint."));
  }

  // DEX Pools
  $("poolsCountBadge").textContent = `${r.pools.poolCount} pools`;
  if (r.pools.topPools.length > 0) {
    $("poolsBody").replaceChildren(...r.pools.topPools.map((p) => poolRow(p, r.identity.symbol)));
  } else {
    $("poolsBody").replaceChildren(h("tr", null, h("td", { colSpan: 5, class: "muted" }, "No active Solana DEX pools found")));
  }

  // Telemetry Footer
  $("telemetryBar").replaceChildren(
    h("span", null, `RPC: ${r.telemetry.rpcEndpoint} (slot ${r.telemetry.rpcSlot ?? "?"}, ${r.telemetry.rpcMintLatencyMs}ms)`),
    h("span", null, `Total latency: ${r.elapsedMs}ms ${r.fromCache ? "(cached)" : "(live)"} · Inspected ${r.inspectedAt}`)
  );
}

function roundTripBps(r, tradeUsd) {
  const row = (r.slippage?.rows || []).find((x) => x.tradeUsd === tradeUsd);
  if (row?.jupiterLive?.available && typeof row.jupiterLive.roundTripBps === "number") return row.jupiterLive.roundTripBps;
  if (row?.constantProduct?.available && typeof row.constantProduct.roundTripModelBps === "number") return row.constantProduct.roundTripModelBps;
  return null;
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
  const summary = r.mint.extensionSummary || {};
  if (r.mint.isToken2022 && Array.isArray(summary.names) && summary.names.length > 0) {
    lines.push(`| Token-2022 extensions | ${summary.names.map(mdEscape).join(", ")} |`);
    lines.push(`| Transfer fee | ${summary.transferFeeBps || 0} bps |`);
  }
  if (r.transferHookProgram) {
    lines.push(`| Transfer hook | ${mdCode(r.transferHookProgram.programId)} — **${hookState(r.transferHookProgram).label}** |`);
  }
  if (summary.scaledUiAmount) {
    lines.push(`| Scaled UI amount | multiplier ${mdEscape(summary.scaledUiAmount.multiplier)}×, authority ${summary.scaledUiAmount.authority ? mdCode(summary.scaledUiAmount.authority) : "none"} |`);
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
  setLoading(true, `Inspecting ${clean} on Solana Mainnet...`);
  try {
    renderReport(await apiGet(`/api/inspect?mint=${encodeURIComponent(clean)}`));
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

  for (const [mode, view] of Object.entries(MODE_VIEWS)) {
    $(view.tab).addEventListener("click", () => setMode(mode));
  }

  $("inspectForm").addEventListener("submit", (e) => {
    e.preventDefault();
    runInspection($("mintInput").value);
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

  // Auto-load RAY on startup (or ?mint=... from URL query) so the dashboard pops immediately
  const urlMint = new URLSearchParams(window.location.search).get("mint");
  const initial = urlMint || "RAY";
  $("mintInput").value = initial;
  runInspection(initial);
}

init();


function renderV05GuardPanel(report) {
  const ins = report?.marketInsights;
  const guard = report?.lazorkitGuard;
  const verdictEl = document.getElementById("v05VerdictLabel");
  const summaryEl = document.getElementById("v05PlainSummary");
  const badgeEl = document.getElementById("v05DecisionBadge");
  const capEl = document.getElementById("v05SafeCap");
  const washEl = document.getElementById("v05WashStatus");
  const vlEl = document.getElementById("v05VolLiq");
  const tvlEl = document.getElementById("v05OrganicTvl");
  const evEl = document.getElementById("v05EvidenceList");
  if (!verdictEl) return;

  verdictEl.textContent = ins?.verdictLabel || "ANALYSIS READY";
  summaryEl.textContent = ins?.plainSummary || "";
  const dec = guard?.decision || "UNKNOWN";
  badgeEl.textContent = dec;
  badgeEl.className = "v05-decision-badge " + (dec === "BLOCK" ? "decision-block" : dec === "LIMIT" ? "decision-limit" : "");
  capEl.textContent = "Max Safe: $" + Number(guard?.maxSafeTradeUsd || 0).toLocaleString();
  washEl.textContent = ins?.washVolume?.status || "UNKNOWN";
  vlEl.textContent = (ins?.washVolume?.volToLiqRatio ?? 0) + "x";
  tvlEl.textContent = "$" + Number(ins?.washVolume?.organicLiquidityUsd || 0).toLocaleString();

  if (evEl) {
    evEl.replaceChildren();
    for (const item of (ins?.evidence || [])) {
      const li = document.createElement("li");
      li.textContent = `[${String(item.severity || "info").toUpperCase()}] ${item.text}`;
      evEl.appendChild(li);
    }
  }
  const copyGuard = document.getElementById("copyLazorKitBtn");
  if (copyGuard) {
    copyGuard.onclick = () => {
      navigator.clipboard?.writeText(JSON.stringify(guard || {}, null, 2));
      copyGuard.textContent = "Copied!";
      setTimeout(() => { copyGuard.textContent = "Copy LazorKit JSON"; }, 1400);
    };
  }
  const copyMcp = document.getElementById("copyMcpBtn");
  if (copyMcp) {
    copyMcp.onclick = () => {
      navigator.clipboard?.writeText(JSON.stringify({ mcpServers: { solscope: { command: "node", args: ["bin/solscope.js", "mcp"] } } }, null, 2));
      copyMcp.textContent = "Copied!";
      setTimeout(() => { copyMcp.textContent = "Copy MCP Config"; }, 1400);
    };
  }
}
