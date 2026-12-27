// SolScope v2.3.2 Chrome Extension MV3 Service Worker
// Flagship Sider-Style Persistent Side Panel + 0ms Tab-Focus Sync + Zero-Drift Trade Ticket Bottom Line
import "./lib/live-core.js";

const Core = globalThis.SolScopeCore;
const BASE58_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const RPC_ENDPOINTS = [
  "https://solana-rpc.publicnode.com",
  "https://api.mainnet-beta.solana.com"
];
const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const WSOL_MINT = "So11111111111111111111111111111111111111112";
const CACHE = new Map();
const PAIR_TO_MINT_CACHE = new Map();
const CACHE_TTL_MS = 45_000;
const RECENT_HISTORY = [];
const MAX_HISTORY = 8;
let LATEST_RESULT = null;
let LATEST_SEQ = 0;
/** SF-02: Per-tab scan state & monotonic sequences so background tabs never overwrite the active tab. */
const TAB_STATE = new Map();
const TAB_LATEST_SEQ = new Map();
const EXTENSION_TAB_IDS = new Set();
let ACTIVE_WEB_TAB_ID = null;

function configureSidePanelBehavior() {
  try {
    if (chrome.sidePanel && typeof chrome.sidePanel.setPanelBehavior === "function") {
      chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
    }
  } catch {}
}

configureSidePanelBehavior();
if (chrome.runtime?.onInstalled) {
  chrome.runtime.onInstalled.addListener((details) => {
    configureSidePanelBehavior();
    if (details && details.reason === "install") {
      try { chrome.tabs?.create?.({ url: "https://solanasolscope.com/?installed=ext" }); } catch {}
    }
  });
}
if (chrome.runtime?.onStartup) chrome.runtime.onStartup.addListener(configureSidePanelBehavior);

function recordHistory(res) {
  if (!res || !res.ok || !res.mint) return;
  LATEST_RESULT = res;
  const idx = RECENT_HISTORY.findIndex((item) => item.mint === res.mint);
  if (idx >= 0) RECENT_HISTORY.splice(idx, 1);
  RECENT_HISTORY.unshift({
    mint: res.mint,
    symbol: res.symbol,
    verdict: res.verdict,
    score: res.score,
    sourceHost: res.sourceHost || null,
    fetchedAtUtc: res.fetchedAtUtc
  });
  if (RECENT_HISTORY.length > MAX_HISTORY) RECENT_HISTORY.length = MAX_HISTORY;
}

async function resolveActiveWebTabId() {
  try {
    if (chrome.tabs && typeof chrome.tabs.query === "function") {
      const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      const active = Array.isArray(tabs) ? tabs[0] : null;
      if (active && typeof active.id === "number") {
        const isExt = EXTENSION_TAB_IDS.has(active.id) || (typeof active.url === "string" && active.url.startsWith("chrome-extension://"));
        if (!isExt) {
          ACTIVE_WEB_TAB_ID = active.id;
          return active.id;
        }
      }
    }
  } catch {}
  return ACTIVE_WEB_TAB_ID;
}

function broadcastLiveUpdate(res, origin, meta = {}) {
  try {
    chrome.runtime.sendMessage(
      {
        type: "SOLSCOPE_LIVE_UPDATE",
        origin,
        tabId: meta.tabId ?? null,
        activeTabId: meta.activeTabId ?? ACTIVE_WEB_TAB_ID,
        requestSeq: meta.requestSeq ?? LATEST_SEQ,
        result: res,
        history: RECENT_HISTORY.slice()
      },
      () => { void chrome.runtime.lastError; }
    );
  } catch {}
}

function clearTabState(tabId, broadcastIfActive = true) {
  if (typeof tabId !== "number") return;
  TAB_STATE.delete(tabId);
  const nextSeq = ++LATEST_SEQ;
  TAB_LATEST_SEQ.set(tabId, nextSeq);
  updateActionBadge(tabId, null);
  if (broadcastIfActive && tabId === ACTIVE_WEB_TAB_ID) {
    broadcastLiveUpdate(null, "tab-clear", { tabId, activeTabId: ACTIVE_WEB_TAB_ID, requestSeq: nextSeq });
  }
}

if (chrome.tabs?.onActivated) {
  chrome.tabs.onActivated.addListener(({ tabId }) => {
    if (typeof tabId !== "number" || EXTENSION_TAB_IDS.has(tabId)) return;
    const applyActivation = () => {
      ACTIVE_WEB_TAB_ID = tabId;
      const entry = TAB_STATE.get(tabId);
      const seq = ++LATEST_SEQ;
      if (entry && entry.result && entry.result.ok) {
        updateActionBadge(tabId, entry.result);
        broadcastLiveUpdate(entry.result, "tab", { tabId, activeTabId: tabId, requestSeq: seq });
      } else {
        updateActionBadge(tabId, null);
        broadcastLiveUpdate(null, "tab-clear", { tabId, activeTabId: tabId, requestSeq: seq });
      }
    };
    if (typeof chrome.tabs.get === "function") {
      chrome.tabs.get(tabId, (tab) => {
        void chrome.runtime.lastError;
        if (tab && typeof tab.url === "string" && tab.url.startsWith("chrome-extension://")) {
          EXTENSION_TAB_IDS.add(tabId);
          return;
        }
        applyActivation();
      });
    } else {
      applyActivation();
    }
  });
}

if (chrome.tabs?.onUpdated) {
  chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (typeof tabId !== "number" || EXTENSION_TAB_IDS.has(tabId)) return;
    if (tab && typeof tab.url === "string" && tab.url.startsWith("chrome-extension://")) {
      EXTENSION_TAB_IDS.add(tabId);
      return;
    }
    if (changeInfo && changeInfo.status === "loading") {
      clearTabState(tabId, true);
    }
  });
}

if (chrome.tabs?.onRemoved) {
  chrome.tabs.onRemoved.addListener((tabId) => {
    TAB_STATE.delete(tabId);
    TAB_LATEST_SEQ.delete(tabId);
    EXTENSION_TAB_IDS.delete(tabId);
    if (ACTIVE_WEB_TAB_ID === tabId) {
      ACTIVE_WEB_TAB_ID = null;
      const seq = ++LATEST_SEQ;
      broadcastLiveUpdate(null, "tab-clear", { tabId, activeTabId: null, requestSeq: seq });
    }
  });
}

function decodeB64(b64) {
  return Core.decodeBase64Strict(b64, { maxBytes: 131072 });
}

function isValidMintAccountLayout(rawBytes, owner) {
  if (!(rawBytes instanceof Uint8Array)) return false;
  if (owner === Core.TOKEN_PROGRAM_ID) return rawBytes.length === 82;
  if (owner === Core.TOKEN_2022_PROGRAM_ID) {
    return rawBytes.length === 82 || (rawBytes.length >= 166 && rawBytes[165] === 1);
  }
  return false;
}

async function fetchJson(url, opts = {}, timeoutMs = 8500) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...opts, signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function rpcCall(method, params) {
  let lastErr = null;
  for (const url of RPC_ENDPOINTS) {
    try {
      const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method, params });
      const data = await fetchJson(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body
      }, 9000);
      if (data && data.result !== undefined) return data.result;
      lastErr = new Error(data?.error?.message || "RPC error");
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error("All public RPC endpoints failed");
}

function pickMintFromPair(pairObj) {
  if (!pairObj || typeof pairObj !== "object") return null;
  const baseAddr = pairObj.baseToken?.address;
  const quoteAddr = pairObj.quoteToken?.address;
  const majorSet = Core.MAJOR_QUOTE_MINTS || new Set([WSOL_MINT, USDC_MINT, "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB"]);
  const baseOk = typeof baseAddr === "string" && BASE58_RE.test(baseAddr);
  const quoteOk = typeof quoteAddr === "string" && BASE58_RE.test(quoteAddr);
  if (baseOk && quoteOk && majorSet.has(baseAddr) && !majorSet.has(quoteAddr)) {
    return quoteAddr;
  }
  if (baseOk) return baseAddr;
  if (quoteOk) return quoteAddr;
  return null;
}

async function resolvePairToMint(pairOrMint) {
  const clean = String(pairOrMint || "").trim();
  if (!BASE58_RE.test(clean)) throw new Error("Invalid Solana Base58 address");
  let rpcErr = null;
  try {
    const info = await rpcCall("getAccountInfo", [clean, { encoding: "base64" }]);
    const owner = info?.value?.owner;
    const rawB64 = Array.isArray(info?.value?.data) ? info.value.data[0] : info?.value?.data;
    if ((owner === Core.TOKEN_PROGRAM_ID || owner === Core.TOKEN_2022_PROGRAM_ID) && typeof rawB64 === "string") {
      const rawBytes = decodeB64(rawB64);
      if (isValidMintAccountLayout(rawBytes, owner)) {
        return { mint: clean, accountInfo: info, rawBytes };
      }
    }
  } catch (err) {
    rpcErr = err;
  }

  let pairRes = null;
  try {
    pairRes = await fetchJson(`https://api.dexscreener.com/latest/dex/pairs/solana/${encodeURIComponent(clean)}`, {}, 7000);
  } catch {
    pairRes = null;
  }
  const pairObj = pairRes?.pair || pairRes?.pairs?.[0] || null;
  const resolvedMint = pickMintFromPair(pairObj);
  if (resolvedMint) {
    const info = await rpcCall("getAccountInfo", [resolvedMint, { encoding: "base64" }]);
    const owner = info?.value?.owner;
    const rawB64 = Array.isArray(info?.value?.data) ? info.value.data[0] : info?.value?.data;
    if ((owner === Core.TOKEN_PROGRAM_ID || owner === Core.TOKEN_2022_PROGRAM_ID) && typeof rawB64 === "string") {
      const rawBytes = decodeB64(rawB64);
      if (isValidMintAccountLayout(rawBytes, owner)) {
        PAIR_TO_MINT_CACHE.set(clean, resolvedMint);
        if (PAIR_TO_MINT_CACHE.size > 200) PAIR_TO_MINT_CACHE.delete(PAIR_TO_MINT_CACHE.keys().next().value);
        return { mint: resolvedMint, accountInfo: info, rawBytes };
      }
    }
    throw new Error("Resolved DexScreener token account is not a valid SPL/Token-2022 mint");
  }
  if (rpcErr) throw rpcErr;
  throw new Error("Address is neither an SPL/Token-2022 mint nor an indexed Solana DEX pair");
}

function normalizeDexPairsForCore(dexRes, mint) {
  const rawPairs = Array.isArray(dexRes?.pairs) ? dexRes.pairs : [];
  const solPairs = rawPairs.filter((p) => p && p.chainId === "solana" && (p.baseToken?.address === mint || p.quoteToken?.address === mint));
  return solPairs.map((p) => {
    const isBase = p.baseToken?.address === mint;
    const targetTok = isBase ? p.baseToken : p.quoteToken;
    const counterTok = isBase ? p.quoteToken : p.baseToken;
    return {
      dexId: p.dexId || null,
      pairAddress: p.pairAddress || null,
      baseAddress: targetTok?.address || null,
      baseSymbol: targetTok?.symbol || null,
      baseName: targetTok?.name || null,
      quoteAddress: counterTok?.address || null,
      quoteSymbol: counterTok?.symbol || null,
      liquidityUsd: Number(p.liquidity?.usd || 0),
      volume24hUsd: Number(p.volume?.h24 || 0),
      pairCreatedAt: p.pairCreatedAt ?? null,
      labels: Array.isArray(p.labels) ? p.labels : [],
      priceUsd: p.priceUsd ?? null
    };
  });
}

async function fetchJupRoundTrip(mint, tradeUsd) {
  if (mint === USDC_MINT) return { tradeUsd, available: true, roundTripBps: 0 };
  try {
    const inAmt = Math.round(tradeUsd * 1e6);
    const q1 = await fetchJson(`https://lite-api.jup.ag/swap/v1/quote?inputMint=${USDC_MINT}&outputMint=${encodeURIComponent(mint)}&amount=${inAmt}&slippageBps=500`, {}, 6500);
    if (!q1?.outAmount || BigInt(q1.outAmount) <= 0n) return { tradeUsd, available: false, error: "no-buy-route" };
    const q2 = await fetchJson(`https://lite-api.jup.ag/swap/v1/quote?inputMint=${encodeURIComponent(mint)}&outputMint=${USDC_MINT}&amount=${q1.outAmount}&slippageBps=500`, {}, 6500);
    if (!q2?.outAmount || BigInt(q2.outAmount) <= 0n) return { tradeUsd, available: false, error: "no-sell-route" };
    const outUsd = Number(q2.outAmount) / 1e6;
    const rtBps = Math.round(((tradeUsd - outUsd) / tradeUsd) * 10000 * 100) / 100;
    return { tradeUsd, available: true, roundTripBps: rtBps, rawRoundTripBps: rtBps };
  } catch (e) {
    return { tradeUsd, available: false, error: String(e?.message || e) };
  }
}

async function fetchJupiterTokenMetaExt(mint, rcRes) {
  try {
    const res = await fetchJson(`https://lite-api.jup.ag/tokens/v2/search?query=${encodeURIComponent(mint)}`, {}, 5500);
    const arr = Array.isArray(res) ? res : [];
    const match = arr.find((t) => t && (t.id === mint || t.address === mint));
    if (match) {
      const isVerified = Boolean(match.isVerified || (Array.isArray(match.tags) && match.tags.includes("verified")));
      return {
        isVerified,
        status: isVerified ? "verified" : "unverified",
        unavailable: false,
        symbol: match.symbol || null,
        name: match.name || null
      };
    }
    return { isVerified: false, status: "unverified", unavailable: false };
  } catch {
    if (rcRes?.verification && typeof rcRes.verification.jup_verified === "boolean") {
      const v = rcRes.verification.jup_verified;
      return { isVerified: v, status: v ? "verified" : "unverified", unavailable: false };
    }
    return { isVerified: false, status: "unavailable", unavailable: true };
  }
}

async function inspectTransferHookExt(hookId, mint) {
  if (!hookId || !BASE58_RE.test(hookId)) return null;
  try {
    const prog = await Core.inspectProgramCore(hookId, {
      fetchAccount: async (address, fetchOpts) => {
        const rpcCfg = { encoding: "base64" };
        if (fetchOpts && fetchOpts.dataSlice) rpcCfg.dataSlice = fetchOpts.dataSlice;
        const acct = await rpcCall("getAccountInfo", [address, rpcCfg]);
        const v = acct && acct.value;
        if (!v) return null;
        return {
          base64: Array.isArray(v.data) ? v.data[0] : v.data,
          owner: v.owner,
          executable: Boolean(v.executable),
          lamports: v.lamports
        };
      }
    });
    if (mint && BASE58_RE.test(mint) && typeof Core.deriveExtraAccountMetaListPda === "function" && typeof Core.decodeExtraAccountMetaList === "function") {
      try {
        const derived = Core.deriveExtraAccountMetaListPda(mint, hookId);
        const pdaAcct = await rpcCall("getAccountInfo", [derived.address, { encoding: "base64" }]);
        const pv = pdaAcct && pdaAcct.value;
        prog.extraAccountMetaList = Core.decodeExtraAccountMetaList(
          pv ? (Array.isArray(pv.data) ? pv.data[0] : pv.data) : null,
          { pda: derived.address, bump: derived.bump, owner: pv?.owner || null, hookProgramId: hookId }
        );
      } catch (e) {
        prog.extraAccountMetaList = { exists: null, ownerMatchesHook: false, decodeError: String(e?.message || "extra_meta_probe_error") };
      }
    }
    return prog;
  } catch (e) {
    return { programId: hookId, error: String(e?.message || e) };
  }
}

async function buildHolders1Hop(mintInfo, largestRes, rcRes) {
  const supplyBig = BigInt(mintInfo.supplyRaw || "0");
  const largest = Array.isArray(largestRes?.value) ? largestRes.value.slice(0, 20) : [];
  const verifiedSet = new Set(Object.keys(Core.VERIFIED_PROTOCOL_REGISTRY?.signerPdas || {}));
  const knownMap = rcRes?.knownAccounts || {};

  let rows = [];
  if (supplyBig > 0n && largest.length > 0) {
    const addrs = largest.map((a) => a.address).filter(Boolean);
    const ownerByTa = new Map();
    if (addrs.length > 0) {
      try {
        const multi = await rpcCall("getMultipleAccounts", [addrs, { encoding: "base64" }]);
        const vals = Array.isArray(multi?.value) ? multi.value : [];
        for (let i = 0; i < addrs.length; i++) {
          const v = vals[i];
          const b64 = v && v.data ? (Array.isArray(v.data) ? v.data[0] : v.data) : null;
          if (typeof b64 === "string") {
            const raw = decodeB64(b64);
            if (raw.length >= 64) ownerByTa.set(addrs[i], Core.encodeBase58(raw.subarray(32, 64)));
          }
        }
      } catch {}
    }
    rows = largest.slice(0, 20).map((a) => {
      const amtBig = BigInt(a.amount || "0");
      const pct = Math.min(100, Number((amtBig * 10000n) / supplyBig) / 100);
      return { address: a.address, owner: ownerByTa.get(a.address) || null, pct };
    });
  } else if (Array.isArray(rcRes?.topHolders) && rcRes.topHolders.length > 0) {
    rows = rcRes.topHolders.slice(0, 50).map((h) => ({
      address: h.address || null,
      owner: h.owner || null,
      pct: Math.max(0, Math.min(100, Number(h.pct || 0))),
      cancelable: Boolean(h.cancelable || h.revocable || h.cancellable || h.cancelableBySender || h.cancelableByRecipient)
    }));
  }

  if (rows.length === 0) {
    return { top10Pct: null, effectiveTop10Pct: null, ownerTop10Pct: null, sourceLabel: "unavailable" };
  }

  let top10 = 0;
  let top20 = 0;
  let top25 = 0;
  let top50 = 0;
  let verifiedVaultPct = 0;
  let verifiedVaultCount = 0;
  let unverifiedPdaPct = 0;
  const byOwner = new Map();
  const topHoldersOut = [];

  for (let idx = 0; idx < rows.length; idx++) {
    const r = rows[idx];
    const pct = Number.isFinite(r.pct) && r.pct >= 0 ? r.pct : 0;
    if (idx < 10) top10 += pct;
    if (idx < 20) top20 += pct;
    if (idx < 25) top25 += pct;
    top50 += pct;
    const owner = r.owner;
    const hasOwner = typeof owner === "string" && BASE58_RE.test(owner);
    const isOffCurve = hasOwner ? !Core.isOnEd25519CurveBrowser(owner) : false;
    const ka = (hasOwner && knownMap[owner]) || (r.address && knownMap[r.address]) || {};
    const isTeam = /founder|team|dev|insider|deployer|marketing|advisor/i.test(`${ka.name || ""} ${ka.type || ""}`);
    const isVerifiedPda = !r.cancelable && !isTeam && isOffCurve && (verifiedSet.has(owner) || (r.address && verifiedSet.has(r.address)));
    if (isVerifiedPda) {
      if (idx < 10) verifiedVaultPct += pct;
      verifiedVaultCount += 1;
    } else {
      if (isOffCurve && idx < 10) unverifiedPdaPct += pct;
      const key = owner || r.address;
      if (key) byOwner.set(key, (byOwner.get(key) || 0) + pct);
    }
    topHoldersOut.push({ rank: idx + 1, address: r.address, owner: r.owner, pct, ownerType: isVerifiedPda ? "verified-protocol-pda" : "account" });
  }

  const r2 = (v) => Math.round(Math.min(100, Math.max(0, v)) * 100) / 100;
  const sortedOwners = [...byOwner.values()].sort((a, b) => b - a);
  const ownerTop10Pct = r2(sortedOwners.slice(0, 10).reduce((s, v) => s + v, 0));

  return {
    top10Pct: r2(top10),
    top20Pct: rows.length >= 15 ? r2(top20) : null,
    top25Pct: rows.length >= 25 ? r2(top25) : null,
    top50Pct: rows.length >= 30 ? r2(top50) : null,
    inspectedHolderCount: rows.length,
    effectiveTop10Pct: r2(top10 - verifiedVaultPct),
    ownerTop10Pct,
    verifiedProtocolVaultCount: verifiedVaultCount,
    verifiedProtocolVaultPct: r2(verifiedVaultPct),
    unverifiedPdaPct: r2(unverifiedPdaPct),
    topHolders: topHoldersOut,
    sourceLabel: "solana-rpc:1hop-owner-pda"
  };
}

async function auditMintLive(rawInput, opts = {}) {
  const { mint, accountInfo, rawBytes } = await resolvePairToMint(rawInput);
  const cached = CACHE.get(mint);
  if (!opts.forceRefresh && cached && Date.now() - cached.at < CACHE_TTL_MS) {
    return opts.sourceHost ? { ...cached.result, sourceHost: opts.sourceHost } : { ...cached.result, sourceHost: null };
  }

  const val = accountInfo?.value;
  if (!val?.data?.[0]) throw new Error("Mint account not found on Solana Mainnet");
  const owner = val.owner;

  const [epochInfo, dexRes, rcRes, largestRes, q1k, q10k] = await Promise.all([
    rpcCall("getEpochInfo", []).catch(() => ({ epoch: null })),
    fetchJson(`https://api.dexscreener.com/latest/dex/tokens/${encodeURIComponent(mint)}`, {}, 7000).catch(() => null),
    fetchJson(`https://api.rugcheck.xyz/v1/tokens/${encodeURIComponent(mint)}/report`, {}, 7000).catch(() => null),
    rpcCall("getTokenLargestAccounts", [mint]).catch(() => null),
    fetchJupRoundTrip(mint, 1000),
    fetchJupRoundTrip(mint, 10000)
  ]);

  const currentEpoch = typeof epochInfo?.epoch === "number" ? epochInfo.epoch : null;
  const decoded = Core.decodeMintBinary(rawBytes, owner, currentEpoch, mint);
  const mintInfo = Core.toUnifiedMintInfo(decoded, mint);

  const normPairs = dexRes ? normalizeDexPairsForCore(dexRes, mint) : [];
  const nowMs = Date.now();
  const dexSum = dexRes ? Core.summarizeDexPools(normPairs, mint, nowMs) : null;
  const topNorm = normPairs.slice().sort((a, b) => b.liquidityUsd - a.liquidityUsd)[0] || null;
  const pools = dexSum
    ? {
        poolCount: normPairs.length,
        totalLiquidityUsd: dexSum.totalLiquidityUsd,
        topPoolLiquidityUsd: dexSum.topPoolLiquidityUsd,
        totalVolume24hUsd: dexSum.totalVolume24hUsd,
        topPoolVolume24hUsd: dexSum.topPoolVolume24hUsd,
        majorPoolVolume24hUsd: dexSum.majorPoolVolume24hUsd,
        deepPoolVolume24hUsd: dexSum.deepPoolVolume24hUsd,
        majorQuotePoolCount: dexSum.majorQuotePoolCount,
        majorQuoteLiquidityUsd: dexSum.majorQuoteLiquidityUsd,
        majorQuoteNonDustPoolCount: dexSum.majorQuoteNonDustPoolCount,
        tokenAgeDays: dexSum.tokenAgeDays,
        deepPoolAgeDays: dexSum.deepPoolAgeDays,
        majorTopPoolAgeDays: dexSum.majorTopPoolAgeDays,
        topPools: normPairs.slice(0, 8)
      }
    : { poolCount: null, totalLiquidityUsd: null, topPoolLiquidityUsd: null, totalVolume24hUsd: null, topPools: [] };

  const [holders, jupiterMeta, transferHookProgram] = await Promise.all([
    buildHolders1Hop(mintInfo, largestRes, rcRes),
    fetchJupiterTokenMetaExt(mint, rcRes),
    inspectTransferHookExt(mintInfo.extensionSummary?.transferHookProgram || null, mint)
  ]);

  const rcMarkets = Array.isArray(rcRes?.markets) ? rcRes.markets : [];
  const lpMarketRes = Core.evaluateLpSafetyFromMarkets({
    markets: rcMarkets,
    dexPools: normPairs,
    lockers: rcRes?.lockers || [],
    poolLiquidityUsd: pools.topPoolLiquidityUsd ?? null
  });
  const lpSafety = lpMarketRes?.lpSafety || null;

  const feeCeil = Core.feeCeilingBps(mintInfo);
  const activeFeeBps = Number(feeCeil?.feeNow ?? mintInfo.extensionSummary?.transferFeeBps ?? 0);
  const jupStatus = (q1k.available || q10k.available) ? "live" : "unavailable";
  const slippage = Core.buildBrowserSlippage(pools.topPoolLiquidityUsd || 0, activeFeeBps, { status: jupStatus, rows: [q1k, q10k] }, 25);
  const slipMetrics = Core.evaluateSlippageMetrics(slippage);

  const risk = Core.computeExecutionRisk({
    mintInfo, holders, pools, slippage, jupiterMeta, transferHookProgram, lpSafety
  });
  const verdict = Core.deriveExecutionVerdict({
    risk, mintInfo, transferHookProgram, lpSafety, pools, holders, slippage, jupiterMeta
  });

  // Compute exact zero-drift plain-English bottomLine & semantic cells straight from Core.buildTradeTicket!
  let bottomLine = "";
  let ticketDrain = null;
  try {
    if (typeof Core.buildTradeTicket === "function") {
      const ticket = Core.buildTradeTicket({
        mint: mintInfo, risk, verdict, pools, holders, slippage, lpSafety, jupiterMeta, transferHookProgram
      });
      if (ticket && typeof ticket.bottomLine === "string") bottomLine = ticket.bottomLine;
      if (ticket && ticket.drain && typeof ticket.drain === "object") {
        ticketDrain = { value: ticket.drain.value || "", status: ticket.drain.status || "unknown", detail: ticket.drain.detail || "" };
      }
    }
  } catch {}

  const rawSym = topNorm?.baseSymbol || jupiterMeta?.symbol || rcRes?.tokenMeta?.symbol || `${mint.slice(0, 4)}...${mint.slice(-4)}`;
  const rawName = topNorm?.baseName || jupiterMeta?.name || rcRes?.tokenMeta?.name || "Solana Token";
  const safeSym = Core.sanitizeUntrustedText ? Core.sanitizeUntrustedText(rawSym, 24) : String(rawSym).slice(0, 24);
  const safeName = Core.sanitizeUntrustedText ? Core.sanitizeUntrustedText(rawName, 80) : String(rawName).slice(0, 80);

  const result = {
    ok: true,
    version: Core.VERSION,
    mint,
    symbol: safeSym || `${mint.slice(0, 4)}...${mint.slice(-4)}`,
    name: safeName || "Solana Token",
    isToken2022: Boolean(mintInfo.isToken2022),
    extensionCount: Array.isArray(mintInfo.extensions) ? mintInfo.extensions.length : 0,
    extensions: (mintInfo.extensions || []).map((e) => e.name),
    mintAuthority: Boolean(mintInfo.mintAuthority),
    freezeAuthority: Boolean(mintInfo.freezeAuthority),
    permanentDelegate: Boolean(mintInfo.extensionSummary?.permanentDelegate),
    transferFeeBps: Number(feeCeil?.feeNow || 0),
    pendingTransferFeeBps: Number(feeCeil?.feeNext || 0),
    score: risk.score,
    tier: risk.tier,
    verdict: verdict.verdict,
    bottomLine,
    ticketDrain,
    hardBlocks: verdict.hardBlocks,
    limitReasons: verdict.limitReasons,
    tokenAgeDays: pools.tokenAgeDays ?? null,
    jupiterVerified: Boolean(jupiterMeta?.isVerified),
    topPoolLiquidityUsd: pools.topPoolLiquidityUsd,
    totalLiquidityUsd: pools.totalLiquidityUsd,
    totalVolume24hUsd: pools.totalVolume24hUsd,
    effective1kBps: slipMetrics.effective1kRoundTripBps,
    effective10kBps: risk.effective10kRoundTripBps ?? slipMetrics.effective10kRoundTripBps,
    lpStatus: lpSafety?.status || "unknown",
    top10Pct: holders.ownerTop10Pct ?? holders.effectiveTop10Pct ?? holders.top10Pct,
    top20Pct: holders.top20Pct ?? null,
    top25Pct: holders.top25Pct ?? null,
    topFactors: (risk.factors || []).filter((f) => f.points > 0 || f.severity === "high" || f.severity === "critical").slice(0, 6).map((f) => ({ id: f.id, severity: f.severity, points: f.points, title: f.title })),
    fullReportUrl: `https://solanasolscope.com/?mint=${encodeURIComponent(mint)}`,
    sourceHost: typeof opts.sourceHost === "string" ? opts.sourceHost.slice(0, 64) : null,
    fetchedAtUtc: new Date().toISOString()
  };

  CACHE.set(mint, { at: Date.now(), result });
  return result;
}

function concatBytes(chunks) {
  const total = chunks.reduce((s, c) => s + c.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) { out.set(c, off); off += c.length; }
  return out;
}

function buildDemoDrainerBase64() {
  const victim = Core.decodeBase58("7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU");
  const attacker = Core.decodeBase58("9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin");
  const tokenProg = Core.decodeBase58(Core.TOKEN_PROGRAM_ID);
  const setAuthData = new Uint8Array(35);
  setAuthData[0] = 6; setAuthData[1] = 2; setAuthData[2] = 1; setAuthData.set(attacker, 3);
  const closeData = new Uint8Array([9]);
  return Core.bytesToB64(concatBytes([
    new Uint8Array([1]), new Uint8Array(64), new Uint8Array([1, 0, 1]), new Uint8Array([3]),
    victim, attacker, tokenProg, new Uint8Array(32), new Uint8Array([2]),
    new Uint8Array([2, 2, 0, 0, setAuthData.length]), setAuthData,
    new Uint8Array([2, 3, 0, 1, 0, closeData.length]), closeData
  ]));
}

function buildDemoSafeBase64() {
  return Core.buildSyntheticTransactionBase64("safe");
}

function inspectTxLocal(rawBase64) {
  const cleanB64 = String(rawBase64 || "").trim();
  const report = Core.analyzeRawBase64Browser(cleanB64);
  const gate = Core.evaluateAgentPolicyGate(
    report,
    Core.DEFAULT_AGENT_POLICY,
    { walletSolBalance: 10, spentTodaySol: 0, spentTodayUsd: 0 },
    { rawTxBase64: cleanB64 }
  );
  return {
    ok: true,
    version: Core.VERSION,
    verdict: report.verdict,
    score: report.score,
    allowSign: Boolean(report.allowSign && gate.allowSign),
    firewallAllowSign: Boolean(report.allowSign),
    policyDecision: gate.decision,
    policyViolations: (gate.violations || []).map((v) => ({ code: v.code, message: v.message })),
    policyWarnings: (gate.warnings || []).map((w) => ({ code: w.code, message: w.message })),
    txSolOut: gate.txSolOut ?? 0,
    staticOnly: true,
    findings: (report.findings || []).map((f) => ({ id: f.id, code: f.code || null, severity: f.severity, title: f.title, detail: f.detail })),
    firewallDigest: report.firewallDigest,
    policyDigest: gate.policyDigest
  };
}

function updateActionBadge(tabId, res) {
  if (typeof tabId !== "number" || !chrome.action) return;
  try {
    if (!res || !res.ok) {
      chrome.action.setBadgeText({ tabId, text: "" });
      return;
    }
    const text = res.verdict === "BLOCK" ? "BLK" : res.verdict === "LIMIT" ? "LIM" : "OK";
    const color = res.verdict === "BLOCK" ? "#ef4444" : res.verdict === "LIMIT" ? "#f59e0b" : "#10b981";
    chrome.action.setBadgeText({ tabId, text });
    chrome.action.setBadgeBackgroundColor({ tabId, color });
    if (typeof chrome.action.setBadgeTextColor === "function") {
      chrome.action.setBadgeTextColor({ tabId, color: "#ffffff" });
    }
  } catch {}
}

function isTrustedExtensionPage(sender) {
  const extOrigin = `chrome-extension://${chrome.runtime.id}/`;
  const urlOk = typeof sender.url === "string" && sender.url.startsWith(extOrigin);
  const originOk = sender.origin === `chrome-extension://${chrome.runtime.id}`;
  return urlOk && originOk;
}

function extractVerifiedWebHost(sender) {
  if (sender.tab && typeof sender.url === "string" && sender.url.startsWith("https://")) {
    try { return new URL(sender.url).hostname.slice(0, 64); } catch {}
  }
  return null;
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!sender || sender.id !== chrome.runtime.id) return false;
  if (!msg || typeof msg !== "object") return false;

  if (isTrustedExtensionPage(sender) && typeof sender.tab?.id === "number") {
    EXTENSION_TAB_IDS.add(sender.tab.id);
  }

  if (msg.type === "SOLSCOPE_NO_TOKEN_ON_TAB") {
    const tabId = sender.tab?.id;
    if (typeof tabId === "number") {
      resolveActiveWebTabId().then((activeId) => {
        if (activeId !== null) ACTIVE_WEB_TAB_ID = activeId;
        clearTabState(tabId, true);
        sendResponse({ ok: true });
      });
      return true;
    }
    sendResponse({ ok: false });
    return false;
  }

  if (msg.type === "SOLSCOPE_AUDIT_MINT") {
    const reqOrder = ++LATEST_SEQ;
    const verifiedHost = extractVerifiedWebHost(sender);
    const senderTabId = typeof sender.tab?.id === "number" && !EXTENSION_TAB_IDS.has(sender.tab.id) ? sender.tab.id : null;
    if (senderTabId !== null) {
      TAB_LATEST_SEQ.set(senderTabId, reqOrder);
      if (ACTIVE_WEB_TAB_ID === null) ACTIVE_WEB_TAB_ID = senderTabId;
    }
    auditMintLive(msg.input, {
      forceRefresh: Boolean(msg.forceRefresh),
      sourceHost: verifiedHost
    })
      .then(async (res) => {
        const enriched = { ...res, sourceHost: verifiedHost, tabId: senderTabId, requestSeq: reqOrder };
        const isLatestForTab = senderTabId === null || TAB_LATEST_SEQ.get(senderTabId) === reqOrder;
        if (senderTabId !== null && isLatestForTab) {
          TAB_STATE.set(senderTabId, { result: enriched, seq: reqOrder, tabId: senderTabId });
          updateActionBadge(senderTabId, enriched);
        }
        if (reqOrder >= LATEST_SEQ || !LATEST_RESULT) {
          recordHistory(enriched);
        } else if (enriched && enriched.ok && enriched.mint) {
          const exists = RECENT_HISTORY.findIndex((i) => i.mint === enriched.mint);
          if (exists < 0) RECENT_HISTORY.push({ mint: enriched.mint, symbol: enriched.symbol, verdict: enriched.verdict, score: enriched.score, sourceHost: enriched.sourceHost || null, fetchedAtUtc: enriched.fetchedAtUtc });
          if (RECENT_HISTORY.length > MAX_HISTORY) RECENT_HISTORY.length = MAX_HISTORY;
        }
        if (verifiedHost && senderTabId !== null && isLatestForTab) {
          const activeId = await resolveActiveWebTabId();
          if (activeId === senderTabId) {
            broadcastLiveUpdate(enriched, "tab", { tabId: senderTabId, activeTabId: activeId, requestSeq: reqOrder });
          }
        }
        sendResponse({ ...enriched, history: RECENT_HISTORY.slice() });
      })
      .catch((err) => sendResponse({ ok: false, error: String(err?.message || err) }));
    return true;
  }

  if (msg.type === "SOLSCOPE_TAB_FOCUSED") {
    const verifiedHost = extractVerifiedWebHost(sender);
    const senderTabId = typeof sender.tab?.id === "number" ? sender.tab.id : null;
    if (!verifiedHost || senderTabId === null || typeof msg.input !== "string" || !BASE58_RE.test(msg.input.trim())) {
      sendResponse({ ok: false });
      return false;
    }
    ACTIVE_WEB_TAB_ID = senderTabId;
    const reqOrder = ++LATEST_SEQ;
    TAB_LATEST_SEQ.set(senderTabId, reqOrder);
    const clean = msg.input.trim();
    const resolvedCachedMint = PAIR_TO_MINT_CACHE.get(clean) || clean;
    const cached = CACHE.get(resolvedCachedMint);
    if (cached && Date.now() - cached.at < CACHE_TTL_MS * 4) {
      const enriched = { ...cached.result, sourceHost: verifiedHost, tabId: senderTabId, requestSeq: reqOrder };
      TAB_STATE.set(senderTabId, { result: enriched, seq: reqOrder, tabId: senderTabId });
      updateActionBadge(senderTabId, enriched);
      recordHistory(enriched);
      broadcastLiveUpdate(enriched, "tab", { tabId: senderTabId, activeTabId: senderTabId, requestSeq: reqOrder });
      sendResponse({ ok: true, cached: true });
      return false;
    }
    auditMintLive(clean, { sourceHost: verifiedHost })
      .then(async (res) => {
        if (TAB_LATEST_SEQ.get(senderTabId) !== reqOrder) {
          sendResponse({ ok: true, stale: true });
          return;
        }
        const enriched = { ...res, sourceHost: verifiedHost, tabId: senderTabId, requestSeq: reqOrder };
        TAB_STATE.set(senderTabId, { result: enriched, seq: reqOrder, tabId: senderTabId });
        updateActionBadge(senderTabId, enriched);
        recordHistory(enriched);
        const activeId = await resolveActiveWebTabId();
        if (activeId === senderTabId) {
          broadcastLiveUpdate(enriched, "tab", { tabId: senderTabId, activeTabId: activeId, requestSeq: reqOrder });
        }
        sendResponse({ ok: true, cached: false });
      })
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (msg.type === "SOLSCOPE_GET_LATEST") {
    if (!isTrustedExtensionPage(sender)) {
      sendResponse({ ok: false, error: "Restricted to SolScope extension pages" });
      return false;
    }
    resolveActiveWebTabId().then((activeId) => {
      const entry = activeId !== null ? TAB_STATE.get(activeId) : null;
      sendResponse({
        ok: true,
        activeTabId: activeId,
        requestSeq: entry?.seq || LATEST_SEQ,
        latest: entry && entry.result && entry.result.ok ? entry.result : null,
        history: RECENT_HISTORY.slice()
      });
    });
    return true;
  }

  if (msg.type === "SOLSCOPE_OPEN_SIDEPANEL") {
    const tabId = sender.tab?.id;
    if (typeof tabId === "number" && chrome.sidePanel && typeof chrome.sidePanel.open === "function") {
      chrome.sidePanel.open({ tabId })
        .then(() => sendResponse({ ok: true, opened: true }))
        .catch(() => sendResponse({ ok: true, opened: false }));
      return true;
    }
    sendResponse({ ok: true, opened: false });
    return false;
  }

  if (msg.type === "SOLSCOPE_DEMO_DRAINER" || msg.type === "SOLSCOPE_DEMO_SAFE") {
    if (!isTrustedExtensionPage(sender)) {
      sendResponse({ ok: false, error: "Restricted to SolScope extension pages" });
      return false;
    }
    try {
      const rawBase64 = msg.type === "SOLSCOPE_DEMO_SAFE" ? buildDemoSafeBase64() : buildDemoDrainerBase64();
      sendResponse({ ok: true, rawBase64, audit: inspectTxLocal(rawBase64) });
    } catch (err) {
      sendResponse({ ok: false, error: String(err?.message || err) });
    }
    return false;
  }

  if (msg.type === "SOLSCOPE_AUDIT_TX") {
    if (!isTrustedExtensionPage(sender)) {
      sendResponse({ ok: false, error: "SOLSCOPE_AUDIT_TX is restricted to SolScope extension pages" });
      return false;
    }
    try {
      sendResponse(inspectTxLocal(msg.rawBase64));
    } catch (err) {
      sendResponse({ ok: false, error: String(err?.message || err) });
    }
    return false;
  }

  return false;
});
