// SolScope 3-Second Trade Ticket — pure isomorphic core (shared Node === Browser).
// Closes V160-EV-26 (INCONCLUSIVE partial coverage + Cached L2 stamps) and V160-EV-30 (armed Pausable & exact LIMIT attribution).

import { classifyRegulatedIssuer, resolveT22Flags } from "./risk-constants.js";
import { sanitizeUntrustedText } from "./report-utils.js";
import { deriveExecutionVerdict, evaluateLatentControl, feeCeilingBps, tierFromScore, TRANSFER_TAX_FLOOR_BPS } from "./risk-engine.js";

function pct2(bps) {
  return (Number(bps || 0) / 100).toFixed(2);
}

function fmtUsdShortTicket(v) {
  const n = Number(v || 0);
  if (!Number.isFinite(n) || n <= 0) return "$0";
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  return `$${Math.round(n)}`;
}

const HARD_BLOCK_LABELS = Object.freeze({
  "cabal-alert": "coordinated wallet cabal / shared-funder cluster",
  "liquidity-none": "zero indexed Solana DEX liquidity",
  "liquidity-nonmajor-quote-only": "non-major-quote DEX liquidity only ($0 SOL/USD exit depth)",
  "concentration-sybil-split": "Sybil multi-wallet supply split across >=15 wallets",
  "slippage-cliff": "extreme $10K exit slippage (>=15%)",
  "lp-deployer-withdrawable": "single unlocked LP holder controls >=50% of pool liquidity",
  "lp-concentrated-withdrawable": "top unlocked LP holders control withdrawable liquidity",
  "lp-safety-unverified": "LP lock/burn safety could not be verified (fail-closed)",
  "wash-volume-sybil": "Birdeye wash-bot volume ring combined with Sybil holder concentration",
  "unverified-pda-young": "high supply concentration in unverified off-curve PDAs",
  "concentration-extreme-young": "extreme top-10 holder concentration (>=60%)",
  "freeze-authority-active": "live non-regulated freeze authority (can lock holder exits)",
  "mint-authority-active": "live non-regulated mint authority (arbitrary supply inflation)",
  "t22-malformed-extension": "malformed Token-2022 TLV binary extension",
  "t22-non-transferable": "Token-2022 NonTransferable (soulbound)",
  "t22-paused": "Token-2022 mint currently paused",
  "t22-default-frozen": "Token-2022 accounts frozen by default",
  "t22-permanent-delegate": "non-regulated Token-2022 PermanentDelegate clawback",
  "t22-latent-authorities": "multiple live Token-2022 control authorities",
  "t22-fee-timebomb": "scheduled Token-2022 transfer fee spike (>=5%)",
  "t22-excessive-transfer-fee": "excessive Token-2022 transfer fee (>=5%)",
  "t22-transfer-hook-untrusted": "untrusted or non-executable Token-2022 transfer hook",
  "invalid-risk-score": "missing or invalid execution risk score (fail-closed)"
});

const TELEMETRY_LABELS = Object.freeze({
  "jupiter-meta": "Jupiter token metadata",
  "transfer-hook-program": "TransferHook program inspection",
  "dex-pools": "Solana DEX pool liquidity",
  "holders": "top-10 holder distribution",
  "lp-safety": "LP lock/burn verification",
  "wallet-clusters": "wallet-cluster lineage",
  "epoch-info": "Solana epoch schedule"
});

const LATENT_KEY_LABELS = Object.freeze({
  hookAuth: "TransferHook authority",
  permBurn: "PermissionedBurn authority",
  confAuth: "ConfidentialTransfer authority",
  groupPtr: "GroupPointer authority",
  groupMemberPtr: "GroupMemberPointer authority",
  groupUpdate: "TokenGroup update authority",
  metadataPtr: "MetadataPointer authority",
  metadataUpdate: "TokenMetadata update authority",
  permDel: "PermanentDelegate",
  scale: "ScaledUiAmount authority",
  fee: "TransferFeeConfig authority",
  pause: "Pausable authority",
  close: "MintCloseAuthority",
  mint: "Mint authority",
  freeze: "Freeze authority"
});

function labelLatentKeys(keys) {
  return (Array.isArray(keys) ? keys : []).map((k) => (Object.hasOwn(LATENT_KEY_LABELS, k) ? LATENT_KEY_LABELS[k] : k));
}
function labelTelemetryItems(items) {
  return (Array.isArray(items) ? items : []).map((k) => (Object.hasOwn(TELEMETRY_LABELS, k) ? TELEMETRY_LABELS[k] : k));
}

const LIMIT_REASON_LABELS = Object.freeze({
  "t22-latent-authorities": "live Token-2022 control authority",
  "t22-transfer-hook-active": "active Token-2022 transfer hook (unsimulated)",
  "t22-unknown-extension": "unrecognized Token-2022 TLV extension",
  "t22-transfer-fee": "Token-2022 transfer fee active or scheduled",
  "lp-unlocked": "unlocked fungible LP tokens",
  "lp-partial-unlocked": "partially unlocked LP tokens",
  "lp-clmm-unverified": "CLMM/DLMM position-NFT custody & lock status unverified",
  "lp-safety-unverified": "LP lock/burn safety unverified (fail-closed)",
  "wash-volume-detected": "Birdeye wash-bot / concentrated volume ring detected",
  "t22-interest-bearing-accrued": "Token-2022 InterestBearingConfig accrued pre-update UI multiplier",
  "concentration-sybil-split": "Sybil multi-wallet supply split beyond top-10",
  "holder-coverage-top10-only": "only top-10 accounts inspected (supply outside top-10 unassessed for Sybil splits)",
  "concentration-high-young": "elevated top-10 concentration (>=45%)",
  "concentration-high-established": "concentrated top-10 supply on established market",
  "cabal-coordinated-young": "coordinated multi-wallet activity observed",
  "slippage-severe": "severe $10K exit slippage (>=5%)",
  "slippage-high": "elevated $10K exit slippage (>=3%)",
  "slippage-route-mismatch": "live quote disagrees with constant-product depth",
  "slippage-quote-anomaly": "anomalous negative live DEX quote",
  "slippage-live-failed": "live Jupiter sell-leg quote unavailable",
  "volume-unproven": "zero or negligible 24h DEX trading volume",
  "mint-authority-protocol": "live protocol governance mint authority",
  "t22-scaled-ui-pending-change": "scheduled Token-2022 ScaledUiAmount multiplier change",
  "jupiter-quote-pending": "live Jupiter sell-leg quote still loading",
  "regulated-issuer-custody": "regulated issuer compliance custody keys"
});

export function buildTradeTicketCore(rawInp) {
  const inp = rawInp && typeof rawInp === "object" ? rawInp : {};
  const rawVerdictStr = typeof inp.verdict === "string" ? inp.verdict.trim().toUpperCase() : "";
  const verdictStr = (rawVerdictStr === "ALLOW" || rawVerdictStr === "LIMIT" || rawVerdictStr === "BLOCK") ? rawVerdictStr : "BLOCK";
  const isRegStable = Boolean(inp.isRegulatedStable);
  const isRegRwa = Boolean(inp.isRegulatedRwa);
  const isReg = isRegStable || isRegRwa;
  const hardBlocks = Array.isArray(inp.hardBlocks) ? inp.hardBlocks : [];
  const limitReasons = Array.isArray(inp.limitReasons) ? inp.limitReasons : [];
  const missingTelemetry = Array.isArray(inp.missingTelemetry) ? inp.missingTelemetry : [];

  // 1. DRAIN / CLAWBACK / CONTROL AUTHORITIES (EV-30 priority ladder)
  const d = inp.drain && typeof inp.drain === "object" ? inp.drain : {};
  const t = inp.tax && typeof inp.tax === "object" ? inp.tax : {};
  const unkExtCount = Number(d.unknownExtensionCount || 0);
  const latentCount = Number(d.latentAuthorityCount || 0);
  const latentKeys = Array.isArray(d.latentAuthorityKeys) ? d.latentAuthorityKeys : [];
  const nonFeeLatentKeys = latentKeys.filter((k) => k !== "fee");

  let drain;
  if (d.hasMalformedExtension || hardBlocks.includes("t22-malformed-extension")) {
    drain = {
      status: "danger",
      value: "YES — MALFORMED T22 TLV",
      detail: "Token-2022 TLV binary layout failed strict validation — fail-closed BLOCK."
    };
  } else if (d.isPaused || d.isNonTransferable || d.defaultFrozen) {
    drain = {
      status: "danger",
      value: "YES — LOCK / UNSELLABLE",
      detail: d.isPaused
        ? "Token-2022 mint is currently paused."
        : d.isNonTransferable
          ? "Token-2022 NonTransferable (soulbound)."
          : "Token-2022 DefaultAccountState = Frozen."
    };
  } else if (d.transferHookUntrusted || hardBlocks.includes("t22-transfer-hook-untrusted")) {
    drain = {
      status: "danger",
      value: "YES — UNTRUSTED TRANSFER HOOK",
      detail: "Active Token-2022 TransferHook is upgradeable, non-executable, or unallowlisted."
    };
  } else if (d.permanentDelegate) {
    drain = isReg
      ? {
          status: "warn",
          value: isRegRwa ? "ISSUER-CONTROLLED (RWA)" : "ISSUER-CONTROLLED",
          detail: isRegRwa
            ? `Regulated Backed xStocks issuer retains clawback/freeze${d.pausableAuthority ? "/pause" : ""} compliance controls (not a meme honeypot).`
            : "Regulated issuer retains clawback/freeze authority (expected for fiat stables, not a honeypot)."
        }
      : {
          status: "danger",
          value: "YES — PERMANENT DELEGATE",
          detail: "Non-regulated Token-2022 PermanentDelegate can drain or burn any holder wallet."
        };
  } else if (!isReg && (d.latentHardBlock || hardBlocks.includes("t22-latent-authorities"))) {
    drain = {
      status: "danger",
      value: "YES — ARMED T22 CONTROLS",
      detail: `Multiple live control authorities (${labelLatentKeys(latentKeys).join(", ") || `${latentCount} active`}) can weaponize transfers post-entry.`
    };
  } else if (!isReg && hardBlocks.includes("freeze-authority-active")) {
    drain = {
      status: "danger",
      value: "YES — FREEZE AUTHORITY",
      detail: "Non-regulated freeze authority can freeze holder accounts and block exits."
    };
  } else if (!isReg && hardBlocks.includes("mint-authority-active")) {
    drain = {
      status: "danger",
      value: "YES — LIVE MINT AUTHORITY",
      detail: "Non-regulated mint authority can arbitrarily inflate token supply."
    };
  } else if (d.pausableAuthority && d.freezeAuthority) {
    drain = {
      status: "warn",
      value: isReg ? "ISSUER PAUSE + FREEZE AUTH" : "CAUTION — ARMED PAUSE + FREEZE",
      detail: isReg
        ? "Regulated issuer holds compliance pause and freeze authorities."
        : "Mint holds live Pausable and Freeze authorities that can halt all transfers."
    };
  } else if (d.pausableAuthority) {
    drain = {
      status: "warn",
      value: isReg ? "ISSUER PAUSE AUTHORITY" : "CAUTION — ARMED PAUSE AUTH",
      detail: "Pausable authority is live on-chain (not paused yet, but can halt all transfers in 1 tx)."
    };
  } else if (d.freezeAuthority) {
    drain = {
      status: "warn",
      value: isReg ? "ISSUER FREEZE AUTHORITY" : "CAUTION — FREEZE AUTHORITY",
      detail: isReg
        ? "Regulated stablecoin issuer retains compliance freeze authority."
        : "Non-regulated freeze authority can lock user token accounts."
    };
  } else if (!isReg && d.transferHookProgram) {
    const hookVerified = d.transferHookUntrusted === false;
    drain = {
      status: hookVerified ? "warn" : "danger",
      value: hookVerified ? "CAUTION — TRANSFER HOOK" : "YES — UNVERIFIED TRANSFER HOOK",
      detail: hookVerified
        ? "Active allowlisted Token-2022 transfer hook executes custom logic on every transfer."
        : "Active Token-2022 transfer hook trust state is unverified — fail-closed review required."
    };
  } else if (!isReg && unkExtCount > 0) {
    drain = {
      status: "warn",
      value: `CAUTION — UNKNOWN T22 EXT (${unkExtCount})`,
      detail: `${unkExtCount} unrecognized Token-2022 TLV extension(s) require manual schema review.`
    };
  } else if (!isReg && (nonFeeLatentKeys.length > 0 || (latentCount > 0 && !t.hasFeeConfig && !t.feeConfigAuthority))) {
    drain = {
      status: "warn",
      value: "CAUTION — LATENT T22 AUTHORITY",
      detail: `Live dormant control authority (${labelLatentKeys(nonFeeLatentKeys).join(", ") || `${latentCount} active`}) can alter token behavior.`
    };
  } else {
    drain = {
      status: "ok",
      value: "NO ACTIVE DRAIN EXT",
      detail: "No clawback, soulbound, or armed pause/control extension decoded."
    };
  }

  // 2. TRANSFER TAX (EV-30 + W4-37: sanitize non-negative finite bps!)
  const bps = Number.isFinite(Number(t.activeFeeBps)) && Number(t.activeFeeBps) > 0 ? Math.min(10000, Number(t.activeFeeBps)) : 0;
  const pendingFeeBps = Number.isFinite(Number(t.pendingFeeBps)) && Number(t.pendingFeeBps) > 0 ? Math.min(10000, Number(t.pendingFeeBps)) : 0;
  let tax;
  if (pendingFeeBps >= 500 && pendingFeeBps > bps) {
    tax = {
      status: "danger",
      value: `${pct2(bps)}% NOW -> ${pct2(pendingFeeBps)}% PENDING`,
      detail: `Scheduled Token-2022 fee hike to ${pct2(pendingFeeBps)}% (${pendingFeeBps} bps)${bps > 0 ? ` from ${pct2(bps)}% active` : ""} — time-bomb hard BLOCK.`
    };
  } else if (bps >= TRANSFER_TAX_FLOOR_BPS) {
    tax = {
      status: "danger",
      value: (pendingFeeBps > bps) ? `${pct2(bps)}% NOW -> ${pct2(pendingFeeBps)}% PENDING` : `${pct2(bps)}% (${bps} bps)`,
      detail: `~${pct2(bps * 2)}% withheld on a buy+sell round trip${pendingFeeBps > bps ? `; scheduled hike to ${pct2(pendingFeeBps)}% (${pendingFeeBps} bps)` : ""} (LIMIT/BLOCK floor).`
    };
  } else if (bps > 0) {
    tax = {
      status: "warn",
      value: (pendingFeeBps > bps) ? `${pct2(bps)}% NOW -> ${pct2(pendingFeeBps)}% PENDING` : `${pct2(bps)}% (${bps} bps)`,
      detail: `Active Token-2022 withholding on every transfer (~${pct2(bps * 2)}% RT)${pendingFeeBps > bps ? `; scheduled hike to ${pct2(pendingFeeBps)}%` : ""}.`
    };
  } else if (pendingFeeBps > 0) {
    tax = {
      status: "warn",
      value: `0% NOW -> ${pct2(pendingFeeBps)}% PENDING`,
      detail: `Scheduled fee hike to ${pct2(pendingFeeBps)}% (${pendingFeeBps} bps) activates in a future epoch${t.feeConfigAuthority ? "; fee config authority is live" : ""}.`
    };
  } else if (t.hasFeeConfig) {
    tax = !isReg && t.feeConfigAuthority
      ? {
          status: "warn",
          value: "0% (MUTABLE FEE AUTH)",
          detail: "0 bps today, but live TransferFeeConfig authority can raise fees up to 100%."
        }
      : {
          status: "ok",
          value: "0% (0 bps configured)",
          detail: "0 bps deducted today; check fee config authority."
        };
  } else {
    tax = {
      status: "ok",
      value: "0% TAX",
      detail: "No Token-2022 TransferFeeConfig extension present."
    };
  }

  // 3. CABAL / BUNDLES (EV-26: strict PARTIAL_COVERAGE / INCONCLUSIVE & Cached L2 provenance stamps)
  const c = inp.cabal || {};
  const cVerdict = c.verdict || "UNAVAILABLE";
  const collapsePct = Number(c.collapsePct || 0);
  const fCov = Number(c.walletsWithFunder || 0);
  const tCov = Number(c.walletsWithTiming || 0);
  const nW = Number(c.analyzedWalletCount || 0);
  const isCachedL2 = Boolean(c.isCachedCapture);
  const safeCapturedAt = c.capturedAtUtc ? sanitizeUntrustedText(String(c.capturedAtUtc), 48) : "";
  const cachedTs = safeCapturedAt ? safeCapturedAt.replace("T", " ").slice(0, 16) + " UTC" : null;
  const cachedStamp = isCachedL2 ? (cachedTs ? ` [Cached L2 ${cachedTs}]` : " [Cached L2]") : "";
  const safeHeadline = c.headline ? sanitizeUntrustedText(String(c.headline), 180) : "";
  const safePdaLabelCap = sanitizeUntrustedText(c.creatorFundedPdaLabel || "Protocol", 40) || "Protocol";
  const safePdaLabelLow = sanitizeUntrustedText(c.creatorFundedPdaLabel || "protocol", 40) || "protocol";
  const fullCoverage = nW >= 2 && fCov >= nW && tCov >= nW && Number(c.walletsWithPublicFunder || 0) === 0;

  let cabal;
  if (cVerdict === "CABAL_ALERT") {
    cabal = {
      status: "danger",
      value: c.creatorLinkDetected
        ? `YES — CREATOR CABAL (${Number(c.creatorLinkedPct || 0).toFixed(2)}% linked)${cachedStamp}`
        : `CABAL ALERT (${collapsePct.toFixed(1)}% collapse)${cachedStamp}`,
      detail: `${safeHeadline || "Shared private funder or <=30-slot coordinated cluster detected."}${isCachedL2 && cachedTs ? ` Snapshot: ${cachedTs}.` : ""}`
    };
  } else if (cVerdict === "COORDINATED_OBSERVATION") {
    cabal = {
      status: "warn",
      value: `COORDINATED (${collapsePct.toFixed(1)}% collapse)${cachedStamp}`,
      detail: `${safeHeadline || "Smaller multi-wallet cluster observed — review holder graph."}${isCachedL2 && cachedTs ? ` Snapshot: ${cachedTs}.` : ""}`
    };
  } else if (cVerdict === "INDEPENDENT_PASS" && fullCoverage) {
    const pdaCount = Number(c.creatorFundedPdaCount || 0);
    const pdaPct = Number(c.creatorFundedPdaPct || 0);
    const pdaTag = pdaCount > 0 ? ` · ${pdaPct.toFixed(2)}% ${safePdaLabelCap} PDA` : "";
    cabal = {
      status: "ok",
      value: `INDEPENDENT (${fCov}/${nW} funder · ${tCov}/${nW} timing${pdaTag})${cachedStamp}`,
      detail: `${nW} top wallets inspected (funder ${fCov}/${nW}, timing ${tCov}/${nW}): no shared-funder or <=30-slot links detected.`
    };
  } else if (cVerdict === "INCONCLUSIVE" || cVerdict === "PARTIAL_COVERAGE" || (cVerdict === "INDEPENDENT_PASS" && (fCov > 0 || tCov > 0 || Number(c.walletsWithPublicFunder || 0) > 0))) {
    const pdaCount = Number(c.creatorFundedPdaCount || 0);
    const pdaPct = Number(c.creatorFundedPdaPct || 0);
    const pdaTag = pdaCount > 0 ? ` · ${pdaPct.toFixed(2)}% ${safePdaLabelCap} PDA` : "";
    const cexCount = Number(c.walletsWithPublicFunder || 0);
    const cexNote = cexCount > 0 ? `, CEX-filtered ${cexCount}` : "";
    cabal = {
      status: (fCov > 0 && tCov === 0) ? "warn" : "unknown",
      value: `INCONCLUSIVE (${fCov}/${nW} funder · ${tCov}/${nW} timing${pdaTag})${cachedStamp}`,
      detail: `Partial cluster coverage (funder ${fCov}/${nW}${cexNote}, timing ${tCov}/${nW}): no links observed in covered slice — cannot prove full independence.`
    };
  } else {
    const pdaCount = Number(c.creatorFundedPdaCount || 0);
    const pdaPct = Number(c.creatorFundedPdaPct || 0);
    const pubFunders = Number(c.excludedPublicFunderCount || 0);
    const pubWallets = Number(c.walletsWithPublicFunder || 0);
    const hasPda = pdaCount > 0;
    const hasCex = pubWallets > 0 || pubFunders > 0;
    cabal = {
      status: "unknown",
      value: (hasPda
        ? `UNAVAILABLE (0/${nW} EOA · ${pdaPct.toFixed(1)}% ${safePdaLabelCap} PDA)`
        : hasCex
          ? `UNAVAILABLE (${pubWallets}/${nW} CEX-funded · 0 private links)`
          : "UNAVAILABLE (NO CLUSTER TELEMETRY)") + cachedStamp,
      detail: hasPda
        ? `Creator funded ${pdaCount} verified ${safePdaLabelLow} PDA (${pdaPct.toFixed(2)}%, non-EOA escrow); EOA funder/timing coverage 0/${nW}.`
        : hasCex
          ? `${pubWallets}/${nW} top wallets funded by known CEX/bridge hot wallets (excluded from Sybil clustering); private funder/timing coverage 0/${nW}.`
          : "Free RPC could not resolve genesis funder/timing — missing data is never treated as safe."
    };
  }

  // 4. EXIT COST (EV-19: never displays negative bps)
  const e = inp.exit || {};
  const rawL1 = typeof e.live1kBps === "number" && Number.isFinite(e.live1kBps) && e.live1kBps >= 0 ? e.live1kBps : null;
  const rawL10 = typeof e.live10kBps === "number" && Number.isFinite(e.live10kBps) && e.live10kBps >= 0 ? e.live10kBps : null;
  const m1 = typeof e.model1kBps === "number" && Number.isFinite(e.model1kBps) && e.model1kBps >= 0 ? e.model1kBps : null;
  const m10 = typeof e.model10kBps === "number" && Number.isFinite(e.model10kBps) && e.model10kBps >= 0 ? e.model10kBps : null;
  const eff10FromRisk = typeof e.effective10kBps === "number" && Number.isFinite(e.effective10kBps) && e.effective10kBps >= 0 ? e.effective10kBps : null;
  const topLiq = Number(e.topPoolLiquidityUsd || 0);
  const totalTrackedLiq = Number(e.totalLiquidityUsd || 0);
  const trackedPoolCount = Number(e.poolCount || 0);
  const nonMajorQuoteSym = e.nonMajorQuoteSymbol ? sanitizeUntrustedText(String(e.nonMajorQuoteSymbol), 16) : "";
  const eff10 = eff10FromRisk ?? rawL10 ?? m10;
  let exitCost;
  const isOfflineQuote = Boolean(inp.mockMode || e.liveSource === "offline-fixture");
  const liveSource = (rawL1 !== null || rawL10 !== null)
    ? (isOfflineQuote ? "offline-fixture" : (rawL10 !== null ? "jupiter-lite-quote" : "jupiter-partial-quote"))
    : null;
  const exitMeta = {
    effective10kBps: eff10,
    model: { rt1kBps: m1, rt10kBps: m10 },
    live: { rt1kBps: rawL1, rt10kBps: rawL10, source: liveSource }
  };
  const hasNonMajorOnlyRoute = topLiq <= 0 && rawL10 === null && m10 === null && (totalTrackedLiq > 0 || hardBlocks.includes("liquidity-nonmajor-quote-only"));
  if (hasNonMajorOnlyRoute) {
    const nPools = Math.max(1, trackedPoolCount || 1);
    const quoteTag = nonMajorQuoteSym ? `, quoted in ${nonMajorQuoteSym}` : "";
    const detailStr = totalTrackedLiq > 0
      ? `No major-quote exit route (${fmtUsdShortTicket(totalTrackedLiq)} tracked across ${nPools} non-major pool(s)${quoteTag}) — $0 SOL/USD exit depth.`
      : "No major-quote exit route (non-major quote pool(s) only; $0 SOL/USD exit depth).";
    exitCost = {
      status: "danger",
      value: "NO MAJOR-QUOTE EXIT ROUTE",
      detail: detailStr,
      ...exitMeta
    };
  } else if (topLiq <= 0 && rawL10 === null && m10 === null) {
    exitCost = {
      status: "danger",
      value: "NO DEX LIQUIDITY",
      detail: "No active Solana DEX pool indexed — cannot price an exit.",
      ...exitMeta
    };
  } else if (rawL1 !== null || rawL10 !== null) {
    // W5-48 / W5-17: Display rawL10 in LIVE $10k (or explicit "(model)" when $10k live quote failed) and note conservative CP/fee risk floor separately!
    const live10Label = rawL10 !== null
      ? `${pct2(rawL10)}%`
      : (eff10 !== null ? `${pct2(eff10)}% (model)` : "N/A");
    const valStr = `LIVE $1k: ${rawL1 !== null ? pct2(rawL1) + "%" : "N/A"} · $10k: ${live10Label}`;
    const isOffline = isOfflineQuote;
    const status = (eff10 ?? 0) >= 500 || e.quoteAnomaly ? "danger" : (eff10 ?? 0) >= 200 ? "warn" : "ok";
    const floorNote = rawL10 !== null && eff10 !== null && eff10 > rawL10 + 0.5 ? ` · risk floor ${pct2(eff10)}%` : "";
    exitCost = {
      status,
      value: isOffline ? valStr.replace(/^LIVE /, "FIXTURE ") : valStr,
      detail: `${isOffline ? "Offline fixture" : "Live Jupiter CLMM"} · x*y=k $1k: ${m1 !== null ? pct2(m1) + "%" : "N/A"} / $10k: ${m10 !== null ? pct2(m10) + "%" : "N/A"}${rawL10 !== null && m10 !== null ? ` (Δ ${(rawL10 - m10) >= 0 ? "+" : ""}${((rawL10 - m10) / 100).toFixed(2)} pts)` : ""}${floorNote}${e.quoteAnomaly ? " (anomalous negative live quote reverted to CP)" : ""}.`,
      ...exitMeta
    };
  } else {
    const ref10 = eff10 ?? m10;
    const disp10 = m10 ?? ref10;
    const status = (e.quoteAnomaly || (ref10 ?? 0) >= 500) ? "danger" : ref10 === null ? "unknown" : ref10 >= 200 ? "warn" : "ok";
    const attenNote = (m10 !== null && eff10 !== null && Math.abs(eff10 - m10) >= 0.5) ? ` (effective risk floor ${pct2(eff10)}%)` : "";
    exitCost = {
      status,
      value: `MODEL $1k: ${m1 !== null ? pct2(m1) + "%" : "N/A"} · $10k: ${disp10 !== null ? pct2(disp10) + "%" : "N/A"}`,
      detail: (e.quoteAnomaly
        ? "Anomalous negative live Jupiter quote rejected; analytical x*y=k upper bound shown"
        : (e.liveStatus === "skipped"
          ? "Jupiter live quote skipped (offline/mock mode); analytical x*y=k upper bound shown"
          : "Jupiter live quote unavailable; analytical x*y=k upper bound shown")) + attenNote + ".",
      ...exitMeta
    };
  }

  // 5. DETERMINISTIC REASON-DRIVEN BOTTOM LINE (EV-26 + EV-30)
  const pdaCount = Number(c.creatorFundedPdaCount || 0);
  let bottomLine;
  if (verdictStr === "BLOCK") {
    if (d.hasMalformedExtension || hardBlocks.includes("t22-malformed-extension")) {
      bottomLine = "DO NOT BUY — Malformed Token-2022 TLV extension failed binary validation (fail-closed BLOCK).";
    } else if (drain.status === "danger") {
      bottomLine = `DO NOT BUY — ${drain.value.replace(/^YES — /, "")} detected; ${drain.detail}`;
    } else if (pendingFeeBps >= 500 && pendingFeeBps > bps) {
      bottomLine = `DO NOT BUY — Scheduled ${pct2(pendingFeeBps)}% Token-2022 transfer tax time-bomb detected (activates in a future epoch).`;
    } else if (cabal.status === "danger") {
      const hasTsInVal = Boolean(cachedTs && String(cabal.value || "").includes(cachedTs));
      bottomLine = `DO NOT BUY — Cabal / coordinated cluster detected${isCachedL2 && cachedTs && !hasTsInVal ? ` in cached L2 capture (${cachedTs})` : ""} (${cabal.value}); high insider-dump risk.`;
    } else if (exitCost.value === "NO MAJOR-QUOTE EXIT ROUTE") {
      bottomLine = `DO NOT BUY — ${exitCost.detail}`;
    } else if (exitCost.value === "NO DEX LIQUIDITY") {
      bottomLine = "DO NOT BUY — Zero indexed Solana DEX liquidity; you cannot exit this token.";
    } else if (hardBlocks.length > 0) {
      // W5-31 / W5-48: Always surface explicit hard-block override(s) before non-hard-block tax (>=100bps) or exitCost (>=500bps) cards!
      const reasons = hardBlocks.map((hb) => (typeof hb === "string" && Object.hasOwn(HARD_BLOCK_LABELS, hb) ? HARD_BLOCK_LABELS[hb] : String(hb ?? ""))).join("; ");
      bottomLine = `DO NOT BUY — Hard-block triggered (${reasons}; score ${inp.riskScore ?? "?"}/100).`;
    } else if (tax.status === "danger") {
      bottomLine = `DO NOT BUY — ${pct2(bps)}% transfer tax (~${pct2(bps * 2)}% round-trip) destroys trade value.`;
    } else if (exitCost.status === "danger") {
      const riskPhrase = typeof inp.riskScore === "number" && inp.riskScore < 50 ? "elevated structural risk" : "high structural risk";
      bottomLine = `DO NOT BUY — Extreme exit cost (${exitCost.value}) and ${riskPhrase} (${inp.riskScore ?? "?"}/100).`;
    } else {
      bottomLine = `DO NOT BUY — High structural risk (${inp.riskScore ?? "?"}/100); review the red flags below before touching.`;
    }
  } else if (verdictStr === "LIMIT") {
    if (isReg) {
      if (bps > 0 || pendingFeeBps > 0) {
        const feeDesc = bps > 0
          ? `${pct2(bps)}% active transfer tax (~${pct2(bps * 2)}% round-trip)${pendingFeeBps > bps ? ` + pending ${pct2(pendingFeeBps)}% hike` : ""}`
          : `pending ${pct2(pendingFeeBps)}% transfer tax hike`;
        bottomLine = `CAUTION (Regulated Issuer) — ${feeDesc} and regulated compliance freeze/clawback control.`;
      } else {
        bottomLine = isRegRwa
          ? "CAUTION (Regulated RWA) — Issuer holds compliance freeze/clawback/pause keys (expected for tokenized stocks, not a rug); limit size per issuer policy."
          : "CAUTION (Regulated Issuer) — Issuer holds compliance freeze/clawback keys (expected for fiat stables, not a rug); verify exit depth before sizing up.";
      }
    } else if (bps > 0 || pendingFeeBps > 0 || limitReasons.length > 0 || d.pausableAuthority || unkExtCount > 0 || d.transferHookProgram || latentCount > 0) {
      const clauses = [];
      if (bps > 0) clauses.push(`${pct2(bps)}% active Token-2022 transfer tax (~${pct2(bps * 2)}% round-trip)`);
      if (pendingFeeBps > 0 && pendingFeeBps > bps) clauses.push(`pending Token-2022 transfer tax increase to ${pct2(pendingFeeBps)}% (${pendingFeeBps} bps)`);
      for (const lr of limitReasons) {
        if (lr === "t22-transfer-fee" && (bps > 0 || pendingFeeBps > 0)) continue;
        if (lr === "t22-latent-authorities" && d.pausableAuthority) {
          clauses.push("live Token-2022 Pausable authority (can halt all transfers in 1 tx)");
        } else {
          clauses.push(typeof lr === "string" && Object.hasOwn(LIMIT_REASON_LABELS, lr) ? LIMIT_REASON_LABELS[lr] : String(lr ?? ""));
        }
      }
      if (clauses.length === 0) {
        if (d.pausableAuthority) clauses.push("live Token-2022 Pausable authority (can halt all transfers in 1 tx)");
        else if (d.transferHookProgram) clauses.push("active Token-2022 transfer hook");
        else if (unkExtCount > 0) clauses.push(`${unkExtCount} unrecognized Token-2022 TLV extension(s)`);
        else if (latentCount > 0) clauses.push(`live Token-2022 control authority (${labelLatentKeys(latentKeys).join(", ")})`);
      }
      const pdaSuffix = pdaCount > 0 && exitCost.status !== "ok"
        ? `; ${c.creatorFundedPdaLabel || "protocol"} vesting PDA verified`
        : "";
      bottomLine = `CAUTION (LIMIT) — ${[...new Set(clauses)].join("; ")}${pdaSuffix}; verify before sizing up.`;
    } else if (missingTelemetry.length > 0) {
      bottomLine = `CAUTION (LIMIT) — Incomplete live telemetry (${labelTelemetryItems(missingTelemetry).join(", ")}, fail-closed); verify before sizing up.`;
    } else if (exitCost.status !== "ok") {
      bottomLine = pdaCount > 0
        ? `CAUTION (LIMIT) — Elevated exit slippage (${exitCost.value}); ${c.creatorFundedPdaLabel || "protocol"} vesting PDA verified, keep size small.`
        : `CAUTION (LIMIT) — Elevated exit slippage (${exitCost.value}); keep order size small.`;
    } else if (d.freezeAuthority) {
      bottomLine = "CAUTION (LIMIT) — Live freeze authority can lock holder accounts; verify issuer before sizing up.";
    } else if (cabal.status === "unknown") {
      bottomLine = "CAUTION (LIMIT) — Partial or unavailable cluster telemetry (fail-closed); verify holder lineage before sizing up.";
    } else {
      bottomLine = `CAUTION (LIMIT) — Elevated structural risk (${inp.riskScore ?? "?"}/100); keep order size bounded.`;
    }
  } else {
    const warnParts = [];
    if (bps > 0) warnParts.push(`${pct2(bps)}% active transfer tax`);
    else if (tax.status === "warn" || tax.status === "danger") warnParts.push(pendingFeeBps > 0 ? `pending ${pct2(pendingFeeBps)}% transfer tax` : "mutable transfer fee authority");
    if (drain.status === "warn" || drain.status === "danger") warnParts.push(drain.value.toLowerCase());
    if (cabal.status === "warn" || cabal.status === "danger") warnParts.push(cabal.value.toLowerCase());
    if (exitCost.status === "warn" || exitCost.status === "danger") warnParts.push(`elevated exit cost (${exitCost.value})`);
    bottomLine = warnParts.length > 0
      ? `CAUTION — ${warnParts.join("; ")} present; verify exit cost and exact tx before signing.`
      : "LOOKS SAFE TO TRADE — No active drain traps, 0% transfer tax, and healthy exit depth (still verify the exact tx before signing).";
  }

  const safeSymbol = inp.symbol ? sanitizeUntrustedText(inp.symbol, 24) : null;
  const validScore = typeof inp.riskScore === "number" && Number.isFinite(inp.riskScore) && inp.riskScore >= 0 && inp.riskScore <= 100
    ? inp.riskScore
    : null;
  return {
    schema: "solscope.trade-ticket.v1",
    mint: inp.mint ? sanitizeUntrustedText(inp.mint, 64) : null,
    symbol: safeSymbol,
    riskScore: validScore,
    riskTier: validScore !== null ? tierFromScore(validScore) : "UNKNOWN",
    verdict: verdictStr,
    executionVerdict: verdictStr,
    guardDecision: inp.guardDecision ? sanitizeUntrustedText(inp.guardDecision, 24) : null,
    bottomLine: sanitizeUntrustedText(bottomLine, 280),
    drain: { ...drain, value: sanitizeUntrustedText(drain.value, 160), detail: sanitizeUntrustedText(drain.detail, 280) },
    tax: { ...tax, value: sanitizeUntrustedText(tax.value, 160), detail: sanitizeUntrustedText(tax.detail, 280) },
    cabal: { ...cabal, value: sanitizeUntrustedText(cabal.value, 160), detail: sanitizeUntrustedText(cabal.detail, 280) },
    exitCost: { ...exitCost, value: sanitizeUntrustedText(exitCost.value, 160), detail: sanitizeUntrustedText(exitCost.detail, 280) },
    provenance: {
      isCachedCapture: isCachedL2,
      capturedAtUtc: c.capturedAtUtc ? sanitizeUntrustedText(c.capturedAtUtc, 48) : null,
      sourceMode: sanitizeUntrustedText(inp.mockMode ? "offline-fixture" : (c.sourceMode || (isCachedL2 ? "cached-solscan-l2" : "live-rpc")), 48)
    }
  };
}

function rowBps(report, tradeUsd, kind) {
  const rawRows = Array.isArray(report?.slippage?.rows)
    ? report.slippage.rows
    : (Array.isArray(report?.slippage?.table) ? report.slippage.table : []);
  const row = rawRows.find((x) => x && typeof x === "object" && x.tradeUsd === tradeUsd);
  if (!row) return null;
  if (kind === "live") {
    if (!row.jupiterLive?.available || row.jupiterLive.quoteAnomaly || row.quoteAnomaly) return null;
    const raw = typeof row.jupiterLive.rawRoundTripBps === "number" ? row.jupiterLive.rawRoundTripBps : row.jupiterLive.roundTripBps;
    return typeof raw === "number" && Number.isFinite(raw) && raw >= 0 ? raw : null;
  }
  const cp = row.constantProduct?.available ? row.constantProduct.roundTripModelBps : null;
  return typeof cp === "number" && Number.isFinite(cp) && cp >= 0 ? cp : null;
}

export function ticketInputFromReport(report, opts = {}) {
  const o = opts && typeof opts === "object" ? opts : {};
  const mintInfo = report?.mint || {};
  const ext = mintInfo.extensionSummary || {};
  const exts = Array.isArray(mintInfo.extensions) ? mintInfo.extensions : [];
  const clu = report?.walletClusters || null;
  const effJupiterMeta = report?.jupiterMeta ?? (report?.risk?.jupiterVerified ? { isVerified: true } : null);
  const effTrustedHooks = o.trustedHookPrograms !== undefined ? o.trustedHookPrograms : report?.trustedHookPrograms;
  const effNowUnixSec = o.nowUnixSec !== undefined ? o.nowUnixSec : report?.nowUnixSec;
  const verdict = deriveExecutionVerdict({
    risk: report?.risk,
    mintInfo,
    walletClusters: clu,
    transferHookProgram: report?.transferHookProgram,
    trustedHookPrograms: effTrustedHooks,
    lpSafety: report?.lpSafety ?? report?.risk?.lpSafety ?? null,
    pools: report?.pools,
    holders: report?.holders,
    slippage: report?.slippage,
    jupiterMeta: effJupiterMeta,
    birdeye: report?.birdeye || null,
    nowUnixSec: effNowUnixSec
  });
  const issuer = classifyRegulatedIssuer(mintInfo, { jupiterMeta: effJupiterMeta });
  const latent = evaluateLatentControl(mintInfo, { jupiterMeta: effJupiterMeta });
  const feeInfo = feeCeilingBps(mintInfo);
  const pausExt = exts.find((e) => e && e.name === "Pausable" && !e.decodeError);
  const feeExt = exts.find((e) => e && e.name === "TransferFeeConfig");
  const rows = Array.isArray(report?.slippage?.rows) ? report.slippage.rows.filter((r) => r && typeof r === "object") : [];
  const anyLive = rows.some((r) => r.jupiterLive?.available);
  const skipped = rows.length > 0 && rows.every((r) => r.jupiterLive?.skipped);
  const cluProv = clu?.provenance || {};
  const isCachedCapture = Boolean(
    cluProv.isCached ||
    cluProv.mode === "cached-solscan-l2" ||
    clu?.sourceMode === "verified-solscan-l2-capture" ||
    clu?.sourceMode === "cached-solscan-l2"
  );

  const t22 = resolveT22Flags(mintInfo);
  const effLatentKeys = Array.isArray(latent?.effectiveKeys) ? latent.effectiveKeys : [];
  const filteredLatentKeys = effLatentKeys.filter((k) => k !== "mint" && k !== "freeze" && k !== "permDel");
  const displayLatentKeys = filteredLatentKeys.length > 0 ? filteredLatentKeys : (latent?.pairHardBlock ? effLatentKeys : []);
  const displayLatentCount = filteredLatentKeys.length > 0 ? Number(latent?.t22ExtCount ?? filteredLatentKeys.length) : displayLatentKeys.length;
  return {
    mint: mintInfo.mint || report?.identity?.mint || null,
    symbol: report?.identity?.symbol || null,
    mockMode: Boolean(report?.mockMode),
    riskScore: report?.risk?.score ?? null,
    riskTier: report?.risk?.tier || "UNKNOWN",
    verdict: verdict.verdict,
    guardDecision: report?.lazorkitGuard?.decision || null,
    hardBlocks: verdict.hardBlocks || [],
    limitReasons: verdict.limitReasons || [],
    missingTelemetry: verdict.missingTelemetry || [],
    isRegulatedStable: Boolean(issuer.isRegulatedStable),
    isRegulatedRwa: Boolean(issuer.isRegulatedRwa),
    drain: {
      permanentDelegate: t22.permanentDelegate,
      isPaused: t22.isPaused,
      pausableAuthority: t22.pausableAuthority ?? pausExt?.data?.authority ?? null,
      isNonTransferable: t22.isNonTransferable,
      defaultFrozen: t22.defaultAccountState === "Frozen",
      freezeAuthority: mintInfo.freezeAuthority || null,
      hasMalformedExtension: Boolean(mintInfo.isToken2022 && (exts.some((e) => Boolean(e && e.decodeError)) || report?.risk?.hasMalformedExtension)),
      unknownExtensionCount: mintInfo.isToken2022 ? Number(report?.risk?.unknownExtensionCount ?? ext.unknownExtensionCount ?? 0) : 0,
      transferHookProgram: t22.transferHookProgram,
      transferHookUntrusted: (verdict.hardBlocks || []).includes("t22-transfer-hook-untrusted"),
      latentAuthorityCount: mintInfo.isToken2022 ? displayLatentCount : 0,
      latentAuthorityKeys: mintInfo.isToken2022 ? displayLatentKeys : [],
      latentHardBlock: Boolean(mintInfo.isToken2022 && latent?.hardBlock && (latent.t22ExtCount >= 1 || latent.pairHardBlock))
    },
    tax: {
      activeFeeBps: Number(verdict.activeFeeBps ?? feeInfo.feeNow ?? (ext.hasActiveTransferFee ? Number(ext.transferFeeBps || 0) : 0)),
      pendingFeeBps: Number(verdict.pendingFeeBps ?? feeInfo.feeNext ?? 0),
      hasFeeConfig: exts.some((x) => (typeof x === "string" ? x : x?.name) === "TransferFeeConfig"),
      feeConfigAuthority: mintInfo.isToken2022 ? (ext.transferFeeConfigAuthority ?? feeExt?.data?.transferFeeConfigAuthority ?? null) : null
    },
    cabal: {
      verdict: clu?.verdict || "UNAVAILABLE",
      collapsePct: clu ? Math.round(Number(clu.collapseRatio || 0) * 1000) / 10 : 0,
      walletsWithFunder: clu?.walletsWithFunder ?? 0,
      walletsWithTiming: clu?.walletsWithTiming ?? 0,
      analyzedWalletCount: clu?.analyzedWalletCount ?? 0,
      atMostEffectiveActors: clu?.atMostEffectiveActors ?? clu?.effectiveActorCount ?? null,
      creatorLinkDetected: Boolean(clu?.creatorLink?.detected),
      creatorLinkedPct: clu?.creatorLink?.linkedPct ?? 0,
      creatorFundedPdaCount: (clu?.creatorLink?.creatorFundedPdas || []).length,
      creatorFundedPdaPct: Math.round(((clu?.creatorLink?.creatorFundedPdas || []).reduce((s, p) => s + Number(p?.pct || 0), 0)) * 100) / 100,
      creatorFundedPdaLabel: (clu?.creatorLink?.creatorFundedPdas || []).find((p) => p?.pdaControllerLabel)?.pdaControllerLabel || null,
      excludedPublicFunderCount: (clu?.excludedPublicFunders || []).length,
      walletsWithPublicFunder: clu?.walletsWithPublicFunder ?? 0,
      headline: clu?.headline || null,
      isCachedCapture,
      capturedAtUtc: cluProv.capturedAtUtc || clu?.capturedAtUtc || null,
      sourceMode: cluProv.mode || clu?.sourceMode || null
    },
    exit: {
      topPoolLiquidityUsd: report?.pools?.topPoolLiquidityUsd ?? null,
      totalLiquidityUsd: report?.pools?.totalLiquidityUsd ?? null,
      poolCount: report?.pools?.poolCount ?? null,
      majorQuotePoolCount: report?.pools?.majorQuotePoolCount ?? null,
      nonMajorQuoteSymbol: report?.pools?.topPools?.[0]?.quoteSymbol || null,
      model1kBps: rowBps(report, 1000, "model"),
      model10kBps: rowBps(report, 10000, "model"),
      live1kBps: rowBps(report, 1000, "live"),
      live10kBps: rowBps(report, 10000, "live"),
      effective10kBps: report?.risk?.effective10kRoundTripBps ?? report?.slippage?.effective10kRoundTripBps ?? null,
      quoteAnomaly: Boolean(report?.risk?.quoteAnomaly || report?.slippage?.quoteAnomaly),
      liveStatus: anyLive ? "live" : skipped ? "skipped" : "unavailable",
      liveSource: report?.mockMode ? "offline-fixture" : "jupiter-lite-quote"
    }
  };
}

export function buildTradeTicket(report, opts = {}) {
  return buildTradeTicketCore(ticketInputFromReport(report, opts));
}
