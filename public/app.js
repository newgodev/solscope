// SolScope Frontend Controller — zero-build vanilla ES module

const $ = (id) => document.getElementById(id);

let currentReport = null;
let presetsList = [];

function esc(val) {
  return String(val ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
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

function shortAddr(addr) {
  if (!addr) return "—";
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

function setLoading(isLoading, targetLabel = "") {
  $("loadingBanner").classList.toggle("hidden", !isLoading);
  $("inspectBtn").disabled = isLoading;
  if (isLoading) {
    $("errorBanner").classList.add("hidden");
    $("loadingTitle").textContent = `Inspecting ${targetLabel} on Solana Mainnet...`;
  }
}

function showError(msg) {
  const el = $("errorBanner");
  el.textContent = `Inspection Error: ${msg}`;
  el.classList.remove("hidden");
}

function renderPresets(activeMint = "") {
  const wrap = $("presetButtons");
  wrap.innerHTML = presetsList
    .map((p) => {
      const isT22 = p.tag.includes("Token-2022");
      const isActive = p.mint === activeMint;
      return `<button type="button" class="preset-btn ${isT22 ? "t22" : ""} ${isActive ? "active" : ""}" data-mint="${esc(p.mint)}" title="${esc(p.note)}">
        <span>${esc(p.symbol)}</span>
        <span class="ptag">${esc(p.tag)}</span>
      </button>`;
    })
    .join("");

  wrap.querySelectorAll(".preset-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const mint = btn.getAttribute("data-mint");
      $("mintInput").value = mint;
      runInspection(mint);
    });
  });
}

function renderReport(r) {
  currentReport = r;
  $("exportJsonBtn").disabled = false;
  $("dashboard").classList.remove("hidden");
  renderPresets(r.mint.mint);

  // Avatar & Identity
  const avatar = $("tokenAvatar");
  if (r.identity.icon) {
    avatar.innerHTML = `<img src="${esc(r.identity.icon)}" alt="${esc(r.identity.symbol)}" onerror="this.remove()" />`;
  } else {
    avatar.textContent = (r.identity.symbol || "?").slice(0, 3).toUpperCase();
  }

  $("tokenSymbol").textContent = r.identity.symbol;
  $("tokenName").textContent = r.identity.name;

  const stdBadge = $("standardBadge");
  stdBadge.textContent = r.mint.tokenStandard;
  stdBadge.className = `badge ${r.mint.isToken2022 ? "t22" : ""}`;

  const verBadge = $("verifiedBadge");
  verBadge.classList.toggle("hidden", !r.identity.isVerified);
  verBadge.className = `badge verified ${r.identity.isVerified ? "" : "hidden"}`;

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
  if (r.mint.isToken2022 && r.mint.extensions.length > 0) {
    t22Sec.classList.remove("hidden");
    $("t22Count").textContent = `${r.mint.extensions.length} extensions`;
    $("t22Pills").innerHTML = r.mint.extensions
      .map((ext) => {
        let extra = "";
        let hot = false;
        if (ext.name === "TransferFeeConfig") {
          const bps = ext.data?.activeBasisPoints || 0;
          extra = ` (${(bps / 100).toFixed(2)}%)`;
          if (bps > 0) hot = true;
        } else if (ext.name === "PermanentDelegate" && ext.data?.delegate) {
          extra = ` (${shortAddr(ext.data.delegate)})`;
          hot = true;
        } else if (ext.name === "TransferHook" && ext.data?.programId) {
          extra = ` (${shortAddr(ext.data.programId)})`;
          hot = true;
        } else if (ext.name === "DefaultAccountState" && ext.data?.state) {
          extra = ` (${ext.data.state})`;
          if (ext.data.state === "Frozen") hot = true;
        } else if (ext.name === "TokenMetadata" && ext.data?.symbol) {
          extra = ` (${ext.data.symbol})`;
        }
        return `<span class="t22-pill ${hot ? "hot" : ""}" title="TLV Type #${ext.typeId} · ${ext.byteLength} bytes">${esc(ext.name + extra)}</span>`;
      })
      .join("");
  } else {
    t22Sec.classList.add("hidden");
  }

  // Risk Gauge
  const circumference = 2 * Math.PI * 56;
  const offset = circumference * (1 - r.risk.score / 100);
  const fill = $("gaugeFill");
  fill.style.strokeDashoffset = String(offset);
  fill.style.stroke = r.risk.color;

  $("riskScoreNum").textContent = String(r.risk.score);
  $("riskScoreNum").style.color = r.risk.color;
  const tierBadge = $("riskTierBadge");
  tierBadge.textContent = r.risk.tier;
  tierBadge.style.color = r.risk.color;

  $("riskSummaryNote").textContent =
    r.risk.activeRiskFlagsCount === 0
      ? "Zero elevated risk signals detected across on-chain & liquidity checks"
      : `${r.risk.activeRiskFlagsCount} active risk signal${r.risk.activeRiskFlagsCount === 1 ? "" : "s"} itemized below`;

  $("riskFlagsList").innerHTML = r.risk.factors
    .map((f) => {
      const cls =
        f.points === 0 ? "pts-zero" : f.points >= 15 ? "pts-high" : f.points >= 8 ? "pts-med" : "pts-low";
      return `<li class="risk-flag-item">
        <span class="flag-pts ${cls}">+${f.points}</span>
        <div>
          <div class="flag-title">${esc(f.title)}</div>
          <div class="flag-detail">${esc(f.detail)}</div>
        </div>
      </li>`;
    })
    .join("");

  // Slippage Table
  $("slippageSubtitle").textContent =
    `Top pool depth ${fmtUsd(r.slippage.topPoolLiquidityUsd)} · LP fee ${r.slippage.lpFeeBpsUsed} bps · Token-2022 transfer tax ${r.slippage.transferFeeBpsUsed} bps`;

  $("slippageBody").innerHTML = r.slippage.rows
    .map((row) => {
      const cp = row.constantProduct;
      const live = row.jupiterLive;
      const cp1 = cp.available ? `${cp.oneWayImpactBps.toFixed(1)} bps (${(cp.oneWayImpactBps / 100).toFixed(2)}%)` : "N/A";
      const cpRt = cp.available
        ? `<strong>${cp.roundTripModelBps.toFixed(1)} bps</strong> <span style="color:var(--muted)">($${cp.roundTripLossUsd.toFixed(2)})</span>`
        : "N/A";

      let liveCell = `<span style="color:var(--dim)">${esc(live?.error || "Unavailable")}</span>`;
      let routeCell = `<span style="color:var(--dim)">—</span>`;
      if (live?.available) {
        const cls = live.roundTripBps >= 200 ? "neg" : live.roundTripBps <= 40 ? "pos" : "";
        liveCell = `<strong class="${cls}">${live.roundTripBps.toFixed(1)} bps</strong> <span style="color:var(--muted)">($${live.roundTripLossUsd.toFixed(2)} via ${esc(live.quoteSymbol)})</span>`;
        routeCell = (live.buyRoute || []).map((lbl) => `<span class="route-pill">${esc(lbl)}</span>`).join("");
      }

      let deltaCell = `<span style="color:var(--dim)">—</span>`;
      if (typeof row.modelVsLiveDeltaBps === "number") {
        const d = row.modelVsLiveDeltaBps;
        if (d <= 0) {
          deltaCell = `<span class="delta-good">${d.toFixed(1)} bps (CLMM/Agg better)</span>`;
        } else {
          deltaCell = `<span class="delta-bad">+${d.toFixed(1)} bps worse than x·y=k</span>`;
        }
      }

      return `<tr>
        <td><strong>$${row.tradeUsd.toLocaleString()}</strong></td>
        <td class="mono">${cp1}</td>
        <td class="mono">${cpRt}</td>
        <td class="mono">${liveCell}</td>
        <td>${deltaCell}</td>
        <td>${routeCell}</td>
      </tr>`;
    })
    .join("");

  // Holder Concentration
  $("holderProvenance").textContent = r.holders.sourceLabel;
  $("top10BigStat").textContent =
    typeof r.holders.top10Pct === "number" ? `${r.holders.top10Pct.toFixed(2)}%` : "N/A";

  const noteEl = $("holderRpcNote");
  if (r.holders.rpcNote) {
    noteEl.textContent = r.holders.rpcNote;
    noteEl.classList.remove("hidden");
  } else {
    noteEl.classList.add("hidden");
  }

  const barsEl = $("holderBars");
  if (r.holders.topHolders && r.holders.topHolders.length > 0) {
    barsEl.innerHTML = r.holders.topHolders
      .map((h) => {
        const width = Math.max(1.5, Math.min(100, h.pct));
        const label = h.knownLabel ? `<span class="holder-tag">${esc(h.knownLabel)}</span>` : "";
        return `<div class="holder-row">
          <div class="holder-meta">
            <span>
              <span style="color:var(--dim)">#${h.rank}</span>
              <a class="holder-addr pool-link" href="https://solscan.io/account/${encodeURIComponent(h.address)}" target="_blank" rel="noopener">${esc(shortAddr(h.address))}</a>
              ${label}
            </span>
            <span>
              <span style="color:var(--muted); margin-right:8px">${esc(h.amountDisplay)}</span>
              <span class="holder-pct">${esc(h.pctFormatted)}</span>
            </span>
          </div>
          <div class="bar-track"><div class="bar-fill" style="width:${width.toFixed(2)}%"></div></div>
        </div>`;
      })
      .join("");
  } else if (typeof r.holders.top10Pct === "number") {
    const pct = Math.min(100, r.holders.top10Pct);
    barsEl.innerHTML = `
      <div class="holder-row">
        <div class="holder-meta">
          <span class="holder-addr">Top-10 Aggregate Share (Jupiter Tokens v2 Audit)</span>
          <span class="holder-pct">${pct.toFixed(2)}%</span>
        </div>
        <div class="bar-track"><div class="bar-fill" style="width:${pct.toFixed(2)}%"></div></div>
      </div>
      <div style="font-size:12px; color:var(--muted); margin-top:6px">
        Total indexed holders: ${r.holders.totalHolders ? r.holders.totalHolders.toLocaleString() : "N/A"}.
        Set <code class="mono">SOLANA_RPC_URL</code> to display per-account RPC balances for high-holder stablecoins.
      </div>`;
  } else {
    barsEl.innerHTML = `<div style="font-size:12.5px; color:var(--muted)">No per-holder distribution applicable for this mint.</div>`;
  }

  // DEX Pools
  $("poolsCountBadge").textContent = `${r.pools.poolCount} pools`;
  if (r.pools.topPools.length > 0) {
    $("poolsBody").innerHTML = r.pools.topPools
      .map((p) => {
        const feeText = p.feeRateBps != null ? `${p.feeRateBps} bps` : "—";
        return `<tr>
          <td>
            <a class="pool-link" href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.dexId)}</a>
            <div style="font-size:11px; color:var(--muted)">${esc(p.poolType)}</div>
          </td>
          <td class="mono">${esc(p.baseSymbol || r.identity.symbol)}/${esc(p.quoteSymbol || "?")}</td>
          <td class="mono">${fmtUsd(p.liquidityUsd)}</td>
          <td class="mono">${fmtUsd(p.volume24hUsd)}</td>
          <td class="mono">${feeText}</td>
        </tr>`;
      })
      .join("");
  } else {
    $("poolsBody").innerHTML = `<tr><td colspan="5" style="color:var(--muted)">No active Solana DEX pools found</td></tr>`;
  }

  // Telemetry Footer
  $("telemetryBar").innerHTML = `
    <span>RPC: ${esc(r.telemetry.rpcEndpoint)} (slot ${esc(r.telemetry.rpcSlot ?? "?")}, ${r.telemetry.rpcMintLatencyMs}ms)</span>
    <span>Total latency: ${r.elapsedMs}ms ${r.fromCache ? "(cached)" : "(live)"} · Inspected ${esc(r.inspectedAt)}</span>
  `;
}

async function runInspection(mint) {
  const clean = String(mint || "").trim();
  if (!clean) return;
  setLoading(true, clean);
  try {
    const res = await fetch(`/api/inspect?mint=${encodeURIComponent(clean)}`);
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    renderReport(data);
  } catch (err) {
    showError(err.message);
  } finally {
    setLoading(false);
  }
}

async function init() {
  try {
    const res = await fetch("/api/presets");
    const data = await res.json();
    presetsList = data.presets || [];
    renderPresets();
  } catch {
    // ignore
  }

  $("inspectForm").addEventListener("submit", (e) => {
    e.preventDefault();
    runInspection($("mintInput").value);
  });

  $("copyMintBtn").addEventListener("click", async () => {
    if (!currentReport) return;
    try {
      await navigator.clipboard.writeText(currentReport.mint.mint);
      $("copyMintBtn").textContent = "Copied!";
      setTimeout(() => ($("copyMintBtn").textContent = "Copy"), 1200);
    } catch {
      // clipboard fallback
    }
  });

  $("exportJsonBtn").addEventListener("click", () => {
    if (!currentReport) return;
    const blob = new Blob([JSON.stringify(currentReport, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `solscope-${currentReport.identity.symbol.toLowerCase()}-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  });

  // Auto-load RAY on startup (or ?mint=... from URL query) so the dashboard pops immediately
  const urlMint = new URLSearchParams(window.location.search).get("mint");
  const initial = urlMint || "RAY";
  $("mintInput").value = initial;
  runInspection(initial);
}

init();
