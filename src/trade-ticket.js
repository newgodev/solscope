// SolScope v1.4.0 — Unified 3-Second Trade Ticket (DRAIN / TAX / CABAL / EXIT COST).
//
// One deterministic ticket model shared by the CLI pretty printer, `solscope bundle`, the MCP audit bundle and
// the browser Trade Ticket (`buildTradeTicketCore` in docs/live-app.js mirrors `buildTradeTicketCore` below
// line-for-line; cross-runtime parity is enforced by test/v14.test.js).
//
// Every cell carries a machine status: "ok" | "warn" | "danger" | "unknown". Missing telemetry is ALWAYS
// rendered as "unknown" — it is never silently upgraded to "ok".

import { deriveExecutionVerdict, TRANSFER_TAX_FLOOR_BPS } from "./risk-engine.js";

const REGULATED_STABLECOIN_MINTS = new Set([
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
  "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo",
  "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH"
]);

const REGULATED_RWA_MINTS = new Set([
  "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh", // NVDAx
  "XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB", // TSLAx
  "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W", // SPYx
  "XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp", // AAPLx
  "XsCPL9dNWBMvFtTmwcCA5v3xWPSMEBCszbQdiLLq6aN"  // GOOGLx
]);

function pct2(bps) {
  return (Math.round(Number(bps)) / 100).toFixed(2);
}

/**
 * Pure ticket core. Input is a flat, runtime-neutral structure:
 * {
 *   mint, symbol, riskScore, riskTier, verdict,
 *   isRegulatedStable,
 *   drain: { permanentDelegate, isPaused, isNonTransferable, defaultFrozen, freezeAuthority },
 *   tax: { activeFeeBps, hasFeeConfig },
 *   cabal: { verdict, collapsePct, walletsWithFunder, analyzedWalletCount, atMostEffectiveActors, headline },
 *   exit: { topPoolLiquidityUsd, model1kBps, model10kBps, live1kBps, live10kBps, liveStatus, liveSource }
 * }
 */
export function buildTradeTicketCore(input) {
  const inp = input || {};
  const d = inp.drain || {};
  const t = inp.tax || {};
  const c = inp.cabal || {};
  const e = inp.exit || {};
  const isRegStable = Boolean(inp.isRegulatedStable);
  const isRegRwa = Boolean(inp.isRegulatedRwa);
  const isReg = isRegStable || isRegRwa;

  // 1. DRAIN / CLAWBACK
  let drain = { status: "ok", value: "NO ACTIVE DRAIN EXT", detail: "No clawback, soulbound, or active pause extension decoded." };
  if (d.isPaused || d.isNonTransferable || d.defaultFrozen) {
    drain = {
      status: "danger",
      value: "YES — LOCK / UNSELLABLE",
      detail: d.isPaused ? "Mint is currently PAUSED on-chain." : d.isNonTransferable ? "NonTransferable (cannot sell on DEX)." : "DefaultAccountState=Frozen."
    };
  } else if (d.permanentDelegate) {
    drain = isRegRwa
      ? { status: "warn", value: "ISSUER-CONTROLLED (RWA)", detail: "Regulated tokenized-stock issuer retains compliance clawback/freeze authority (not a rug honeypot)." }
      : isRegStable
        ? { status: "warn", value: "ISSUER-CONTROLLED", detail: "Regulated issuer retains clawback/freeze authority (expected for fiat stables, not a honeypot)." }
        : { status: "danger", value: "YES — PERMANENT DELEGATE", detail: "Delegate can transfer or burn tokens from any holder without approval." };
  } else if (d.freezeAuthority) {
    drain = isReg
      ? { status: "warn", value: "ISSUER FREEZE AUTHORITY", detail: "Regulated issuer can freeze token accounts (compliance control)." }
      : { status: "warn", value: "CAUTION — FREEZE AUTHORITY", detail: "Active freeze authority can freeze holder token accounts and block exits." };
  }

  // 2. TRANSFER TAX
  const bps = Number(t.activeFeeBps || 0);
  let tax;
  if (bps >= TRANSFER_TAX_FLOOR_BPS) {
    tax = { status: "danger", value: `${pct2(bps)}% (${bps} bps ACTIVE)`, detail: `Every buy + sell loses ~${pct2(bps * 2)}% to protocol tax (cannot ALLOW).` };
  } else if (bps > 0) {
    tax = { status: "warn", value: `${pct2(bps)}% (${bps} bps ACTIVE)`, detail: `Small active protocol transfer fee (${bps} bps).` };
  } else if (t.hasFeeConfig) {
    tax = { status: "warn", value: "0% (0 bps configured)", detail: "0 bps deducted today; check fee config authority." };
  } else {
    tax = { status: "ok", value: "0% TAX", detail: "Standard 0% protocol transfer fee." };
  }

  // 3. CABAL / BUNDLES — fail-closed UNKNOWN whenever funder lineage is missing (even when ATA timing is covered)
  const fCov = Number(c.walletsWithFunder || 0);
  const tCov = Number(c.walletsWithTiming || 0);
  const nW = Number(c.analyzedWalletCount || 0);
  let cabal = tCov >= 2
    ? {
        status: "unknown",
        value: `UNKNOWN (${fCov}/${nW} funder · ${tCov}/${nW} timing)`,
        detail: `ATA timing checked ${tCov}/${nW} holders (no <=30-slot co-buys), but funder lineage is unverified (${fCov}/${nW}) — fail-closed.`
      }
    : {
        status: "unknown",
        value: `UNKNOWN (${fCov}/${nW} funder cov.)`,
        detail: "Cluster telemetry unavailable — cannot rule out coordinated holders (fail-closed). Solscan Pro v2 funded_by expands coverage."
      };
  if (c.verdict === "CABAL_ALERT") {
    const val =
      c.creatorLinkDetected && Number(c.collapsePct || 0) === 0
        ? `YES — CREATOR CABAL (${Number(c.creatorLinkedPct || 0)}% linked)`
        : `YES — CABAL (${Number(c.collapsePct || 0)}% collapse)`;
    cabal = { status: "danger", value: val, detail: String(c.headline || "Top wallets collapse into a coordinated actor group.") };
  } else if (c.verdict === "COORDINATED_OBSERVATION") {
    cabal = { status: "warn", value: "COORDINATED WALLETS", detail: String(c.headline || "Linked wallets observed below the cabal alert threshold.") };
  } else if (c.verdict === "INDEPENDENT_PASS" && fCov >= 2) {
    const pdaPct = Number(c.creatorFundedPdaPct || 0);
    const pdaLbl = c.creatorFundedPdaLabel ? `${c.creatorFundedPdaLabel} ` : "vesting ";
    const pdaTag = Number(c.creatorFundedPdaCount || 0) > 0
      ? (pdaPct > 0 ? ` · ${pdaPct}% ${pdaLbl}PDA` : ` · ${c.creatorFundedPdaCount} vesting PDA`)
      : "";
    const hasTiming = tCov >= 2;
    cabal = {
      status: hasTiming ? "ok" : "warn",
      value: hasTiming
        ? `NO LINKS (${fCov}/${nW} funders · ${tCov}/${nW} timed${pdaTag})`
        : `NO FUNDER LINKS (${fCov}/${nW} · timing ${tCov}/${nW}${pdaTag})`,
      detail: String(c.headline || `Covered wallets show no shared funder overlap${hasTiming ? " or <=30-slot co-buys" : " (co-buy timing unverified)"} (at most ${Number(c.atMostEffectiveActors ?? nW)} effective actors).`)
    };
  } else if (Number(c.excludedPublicFunderCount || 0) > 0) {
    cabal = {
      status: "unknown",
      value: `INCONCLUSIVE (${c.excludedPublicFunderCount} CEX filtered)`,
      detail: String(c.headline || `${Number(c.walletsWithPublicFunder || 0)}/${nW} funded via public CEX/bridges (0 false Sybil merges; fail-closed).`)
    };
  }

  // 4. EXIT COST — x*y=k model shown next to live Jupiter CLMM quotes when available
  // A round trip can never lose more than ~100% of notional; clamp so synthetic fixtures cannot print >100%.
  const clampBps = (v) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(9990, v)) : null);
  const m1 = clampBps(e.model1kBps);
  const m10 = clampBps(e.model10kBps);
  const l1 = clampBps(e.live1kBps);
  const l10 = clampBps(e.live10kBps);
  const eff10 = l10 !== null ? l10 : m10;
  let exitCost;
  if (eff10 === null) {
    exitCost = { status: "unknown", value: "UNAVAILABLE", detail: "No Solana DEX pool liquidity returned to model exit slippage." };
  } else {
    const status = eff10 >= 1500 ? "danger" : eff10 >= 500 ? "warn" : "ok";
    const modelTxt = m10 !== null ? `x*y=k $1k: ${m1 !== null ? pct2(m1) : "N/A"}% / $10k: ${pct2(m10)}%` : "x*y=k n/a";
    if (l10 !== null) {
      const delta = m10 !== null ? Math.round(l10 - m10) / 100 : null;
      const isFixture = e.liveSource === "offline-fixture";
      exitCost = {
        status,
        value: `${isFixture ? "FIXTURE" : "LIVE"} $1k: ${l1 !== null ? pct2(l1) : "N/A"}% · $10k: ${pct2(l10)}%`,
        detail: `${isFixture ? "Offline fixture quote" : "Live Jupiter CLMM"} · ${modelTxt}${delta !== null ? ` (Δ ${delta > 0 ? "+" : ""}${delta.toFixed(2)} pts)` : ""}.`
      };
    } else {
      exitCost = {
        status,
        value: `$1k: ${m1 !== null ? pct2(m1) : "N/A"}% · $10k: ${pct2(m10)}%`,
        detail: `x*y=k (${e.liveStatus === "skipped" ? "Jupiter quotes skipped" : "Jupiter unavailable"}) — constant-product estimate on the top pool${typeof e.topPoolLiquidityUsd === "number" ? ` ($${Math.round(e.topPoolLiquidityUsd).toLocaleString("en-US")})` : ""}.`
      };
    }
  }
  exitCost.model = { rt1kBps: m1, rt10kBps: m10 };
  exitCost.live = { rt1kBps: l1, rt10kBps: l10, source: l10 !== null ? (e.liveSource === "offline-fixture" ? "offline-fixture" : "jupiter-lite-quote") : null };
  exitCost.effective10kBps = eff10;

  const rawVerdict = String(inp.verdict || "").trim().toUpperCase();
  const verdictStr = rawVerdict === "ALLOW" || rawVerdict === "LIMIT" || rawVerdict === "BLOCK" ? rawVerdict : "BLOCK";
  const pendingFeeBps = Number(t.pendingFeeBps || 0);
  const latentCount = Number(d.latentAuthorityCount || 0);
  let bottomLine;
  if (verdictStr === "BLOCK") {
    if (drain.status === "danger") {
      bottomLine = "DO NOT BUY — On-chain contract controls can pause, lock, or claw back your balance without approval.";
    } else if (pendingFeeBps >= 500) {
      bottomLine = `DO NOT BUY — Scheduled Token-2022 transfer fee time-bomb (${pct2(pendingFeeBps)}% upcoming tax); exit can be trapped next epoch.`;
    } else if (cabal.status === "danger" && tax.status === "danger") {
      bottomLine = `DO NOT BUY — Coordinated cabal cluster detected plus ${pct2(bps)}% active transfer tax (~${pct2(bps * 2)}% round-trip loss).`;
    } else if (cabal.status === "danger") {
      bottomLine = `DO NOT BUY — Coordinated cabal cluster detected (${cabal.value}); high insider dump risk.`;
    } else if (exitCost.status === "unknown" && tax.status === "danger") {
      bottomLine = `DO NOT BUY — No indexed DEX exit liquidity and ${pct2(bps)}% active transfer tax; you cannot exit.`;
    } else if (exitCost.status === "unknown") {
      bottomLine = "DO NOT BUY — No indexed Solana DEX liquidity found; you cannot safely exit this position.";
    } else if (tax.status === "danger" || bps >= 500) {
      bottomLine = `DO NOT BUY — ${pct2(bps)}% active protocol transfer tax (~${pct2(bps * 2)}% round-trip loss) plus elevated structural risk.`;
    } else if (exitCost.status === "danger") {
      bottomLine = "DO NOT BUY — High structural risk and severe exit slippage; capital preservation fail-closed.";
    } else {
      bottomLine = "DO NOT BUY — High-risk on-chain signals crossed the BLOCK threshold (fail-closed).";
    }
  } else if (verdictStr === "LIMIT") {
    if (isReg) {
      bottomLine = bps > 0
        ? `CAUTION (Regulated Issuer) — ${pct2(bps)}% active transfer tax (~${pct2(bps * 2)}% round-trip) and regulated compliance freeze/clawback control.`
        : "CAUTION (Regulated Issuer) — Healthy liquidity and 0% active tax, but the regulated issuer retains compliance freeze/clawback control.";
    } else if (bps > 0) {
      bottomLine = `CAUTION (LIMIT) — ${pct2(bps)}% active protocol transfer tax (~${pct2(bps * 2)}% round-trip loss); never size blindly.`;
    } else if (pendingFeeBps > 0) {
      bottomLine = `CAUTION (LIMIT) — Scheduled transfer fee increase to ${pct2(pendingFeeBps)}%; verify epoch timing before entering.`;
    } else if (latentCount > 0) {
      bottomLine = `CAUTION (LIMIT) — ${latentCount} live Token-2022 control authority/authorities retained on-chain; verify before sizing up.`;
    } else if (Number(c.creatorFundedPdaCount || 0) > 0 && (exitCost.status === "warn" || exitCost.status === "danger")) {
      bottomLine = `CAUTION (LIMIT) — Major holder verified as ${c.creatorFundedPdaLabel || "protocol"} vesting PDA (not a rug), but exit cost is elevated (${exitCost.value}).`;
    } else if (exitCost.status === "danger" || exitCost.status === "warn") {
      bottomLine = "CAUTION (LIMIT) — Elevated exit slippage or incomplete cluster coverage; keep size small and verify before signing.";
    } else {
      bottomLine = "CAUTION (LIMIT) — Moderate risk or missing cluster telemetry (fail-closed); verify holder lineage before sizing up.";
    }
  } else {
    bottomLine = bps > 0
      ? `CAUTION — ${pct2(bps)}% active transfer tax detected; verify exit cost and exact tx before signing.`
      : "LOOKS SAFE TO TRADE — No active drain traps, 0% transfer tax, and healthy exit depth (still verify the exact tx before signing).";
  }

  const safeSymbol = inp.symbol
    ? String(inp.symbol)
        .replace(/\x1b\[[0-9;?]*[A-Za-z]/g, " ")
        .replace(/[\u0000-\u001F\u007F-\u009F\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]+/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 24)
    : null;
  return {
    schema: "solscope.trade-ticket.v1",
    mint: inp.mint || null,
    symbol: safeSymbol,
    riskScore: typeof inp.riskScore === "number" ? inp.riskScore : null,
    riskTier: inp.riskTier || "UNKNOWN",
    verdict: verdictStr,
    bottomLine,
    drain,
    tax,
    cabal,
    exitCost
  };
}

function rowBps(report, tradeUsd, kind) {
  const rows = report?.slippage?.rows || report?.slippage?.table || [];
  const row = rows.find((x) => x.tradeUsd === tradeUsd);
  if (!row) return null;
  if (kind === "live") return row.jupiterLive?.available && typeof row.jupiterLive.roundTripBps === "number" ? row.jupiterLive.roundTripBps : null;
  return row.constantProduct?.available && typeof row.constantProduct.roundTripModelBps === "number" ? row.constantProduct.roundTripModelBps : null;
}

/** Map a full SolScope inspectToken() report onto the flat ticket input. */
export function ticketInputFromReport(report) {
  const mintInfo = report?.mint || {};
  const ext = mintInfo.extensionSummary || {};
  const clu = report?.walletClusters || null;
  const verdict = deriveExecutionVerdict({ risk: report?.risk, mintInfo, walletClusters: clu, transferHookProgram: report?.transferHookProgram, lpSafety: report?.lpSafety, pools: report?.pools, holders: report?.holders, slippage: report?.slippage });
  const rows = report?.slippage?.rows || [];
  const anyLive = rows.some((r) => r.jupiterLive?.available);
  const skipped = rows.length > 0 && rows.every((r) => r.jupiterLive?.skipped);
  return {
    mint: mintInfo.mint || report?.identity?.mint || null,
    symbol: report?.identity?.symbol || null,
    riskScore: report?.risk?.score ?? null,
    riskTier: report?.risk?.tier || "UNKNOWN",
    verdict: verdict.verdict,
    isRegulatedStable: REGULATED_STABLECOIN_MINTS.has(mintInfo.mint),
    isRegulatedRwa: REGULATED_RWA_MINTS.has(mintInfo.mint),
    drain: {
      permanentDelegate: mintInfo.isToken2022 ? ext.permanentDelegate || null : null,
      isPaused: Boolean(mintInfo.isToken2022 && ext.isPaused),
      isNonTransferable: Boolean(mintInfo.isToken2022 && ext.isNonTransferable),
      defaultFrozen: Boolean(mintInfo.isToken2022 && ext.defaultAccountState === "Frozen"),
      freezeAuthority: mintInfo.freezeAuthority || null
    },
    tax: {
      activeFeeBps: ext.hasActiveTransferFee ? Number(ext.transferFeeBps || 0) : 0,
      hasFeeConfig: (mintInfo.extensions || []).some((x) => (typeof x === "string" ? x : x?.name) === "TransferFeeConfig")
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
      headline: clu?.headline || null
    },
    exit: {
      topPoolLiquidityUsd: report?.pools?.topPoolLiquidityUsd ?? null,
      model1kBps: rowBps(report, 1000, "model"),
      model10kBps: rowBps(report, 10000, "model"),
      live1kBps: rowBps(report, 1000, "live"),
      live10kBps: rowBps(report, 10000, "live"),
      liveStatus: anyLive ? "live" : skipped ? "skipped" : "unavailable",
      liveSource: report?.mockMode ? "offline-fixture" : "jupiter-lite-quote"
    }
  };
}

export function buildTradeTicket(report) {
  return buildTradeTicketCore(ticketInputFromReport(report));
}
