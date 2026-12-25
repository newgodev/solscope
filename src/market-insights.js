import { getRoundTripBps, sanitizeUntrustedText } from "./report-utils.js";
import { deriveExecutionVerdict } from "./risk-engine.js";
// Wash-volume forensics, multi-pool organic exit depth, explainable evidence bullets,
// and plain-language safety verdicts (zero external dependencies).
// v0.6.0: Augmented with Solscan Top-5 trader share (trader_top_5_volume_pct_24h),
// 5-minute dump detection, name-spoofing alerts, and funding-cluster evidence.

function round2(n) {
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

function fmtUsdShort(v) {
  const n = Number(v || 0);
  if (!Number.isFinite(n) || n <= 0) return "$0";
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  return `$${Math.round(n)}`;
}

/**
 * Detect suspicious wash trading & liquidity illusions across up to 5 DEX pools.
 * Combines volume-to-liquidity ratio, buy/sell skew, single-pool dominance,
 * plus optional Solscan Top-5 trader 24h volume share when available.
 */
export function analyzeWashVolume(poolsSummary, solscanStat = null) {
  const pools = Array.isArray(poolsSummary?.topPools) ? poolsSummary.topPools.slice(0, 5) : [];
  const totalLiq = Number(poolsSummary?.totalLiquidityUsd || 0);
  const totalVol = Number(poolsSummary?.totalVolume24hUsd || 0);
  const topPoolLiq = Number(poolsSummary?.topPoolLiquidityUsd || (pools[0]?.liquidityUsd ?? 0));
  const traderTop5Pct =
    typeof solscanStat?.traderTop5VolumePct24h === "number" && Number.isFinite(solscanStat.traderTop5VolumePct24h)
      ? round2(solscanStat.traderTop5VolumePct24h)
      : null;

  if (totalLiq <= 0 || pools.length === 0) {
    return {
      status: "NO_LIQUIDITY",
      suspicious: true,
      score: 100,
      volToLiqRatio: 0,
      buySellSkewPct: null,
      topPoolDominancePct: 0,
      traderTop5VolumePct24h: traderTop5Pct,
      poolsAnalyzed: 0,
      organicLiquidityUsd: 0,
      signals: ["No active Solana DEX liquidity pools detected across DexScreener/Raydium."]
    };
  }

  const volToLiqRatio = round2(totalVol / Math.max(totalLiq, 1));
  const topPoolDominancePct = round2((topPoolLiq / Math.max(totalLiq, 1)) * 100);

  let totalBuys = 0;
  let totalSells = 0;
  for (const p of pools) {
    totalBuys += Number(p.buys24h || 0);
    totalSells += Number(p.sells24h || 0);
  }
  const totalTxns = totalBuys + totalSells;
  const buySellSkewPct =
    totalTxns >= 20 ? round2((Math.max(totalBuys, totalSells) / totalTxns) * 100) : null;

  const signals = [];
  let suspicion = 0;

  // High turnover relative to shallow liquidity is a classic wash-volume signature.
  if (volToLiqRatio >= 20 && totalLiq < 2_000_000) {
    suspicion += 55;
    signals.push(
      `Extreme 24h volume/liquidity ratio (${volToLiqRatio}x on ${fmtUsdShort(totalLiq)} TVL) indicates probable wash trading.`
    );
  } else if (volToLiqRatio >= 10 && totalLiq < 500_000) {
    suspicion += 35;
    signals.push(
      `Elevated 24h volume/liquidity ratio (${volToLiqRatio}x on shallow ${fmtUsdShort(totalLiq)} TVL).`
    );
  } else if (volToLiqRatio >= 6 && totalLiq < 100_000) {
    suspicion += 25;
    signals.push(`High turnover (${volToLiqRatio}x) concentrated in sub-$100K liquidity.`);
  }

  // v0.6.0: Solscan Top-5 trader 24h volume concentration (direct wash-bot forensic proof)
  if (traderTop5Pct !== null) {
    if (traderTop5Pct >= 80) {
      suspicion += 45;
      signals.push(`Top 5 wallets generated ${traderTop5Pct}% of 24h volume (extreme bot/wash concentration).`);
    } else if (traderTop5Pct > 50) {
      suspicion += 25;
      signals.push(`Top 5 wallets generated ${traderTop5Pct}% of 24h volume (above 50% concentration threshold).`);
    }
  }

  // One-sided transaction skew (e.g., >88% buys or sells with high volume) flags honeypot or bot cycling.
  if (buySellSkewPct !== null && buySellSkewPct >= 90 && totalTxns >= 40) {
    suspicion += 30;
    const dominant = totalBuys >= totalSells ? "buys" : "sells";
    signals.push(`Severe order-flow skew: ${buySellSkewPct}% ${dominant} across ${totalTxns} 24h trades.`);
  } else if (buySellSkewPct !== null && buySellSkewPct >= 82 && totalTxns >= 40) {
    suspicion += 15;
    const dominant = totalBuys >= totalSells ? "buys" : "sells";
    signals.push(`Notable order-flow skew: ${buySellSkewPct}% ${dominant} (${totalTxns} txns).`);
  }

  // Single-pool concentration risk when liquidity isn't deep.
  if (pools.length === 1 && totalLiq < 250_000) {
    suspicion += 15;
    signals.push(`Single-pool exit dependency (${pools[0].dexId || "DEX"}, ${fmtUsdShort(totalLiq)}).`);
  } else if (topPoolDominancePct >= 95 && totalLiq < 500_000) {
    suspicion += 10;
    signals.push(`${topPoolDominancePct}% of liquidity sits in a single pool (${pools[0]?.dexId || "DEX"}).`);
  }

  suspicion = Math.min(100, suspicion);
  const status =
    totalVol <= 0
      ? "UNPROVEN"
      : suspicion >= 50
        ? "SUSPECT_WASH"
        : suspicion >= 20
          ? "ELEVATED"
          : "CLEAN";
  if (totalVol <= 0) {
    signals.push("Zero 24h trading volume — organic market liquidity is unproven.");
  }

  const haircut = status === "SUSPECT_WASH" ? 0.35 : status === "ELEVATED" ? 0.7 : 1.0;
  const organicLiquidityUsd = Math.round(totalLiq * haircut);

  if (signals.length === 0) {
    const t5Note = traderTop5Pct !== null ? `; top-5 traders ${traderTop5Pct}% of 24h vol` : "";
    signals.push(
      `Organic multi-pool profile: ${volToLiqRatio}x vol/liq across ${pools.length} DEX pool(s) (${fmtUsdShort(totalLiq)} TVL${t5Note}).`
    );
  }

  return {
    status,
    suspicious: status === "SUSPECT_WASH",
    score: suspicion,
    volToLiqRatio,
    buySellSkewPct,
    topPoolDominancePct,
    traderTop5VolumePct24h: traderTop5Pct,
    poolsAnalyzed: pools.length,
    organicLiquidityUsd,
    signals
  };
}

/**
 * Build explainable human-readable evidence bullets + plain-language safety verdict.
 */
export function buildMarketInsights({ identity, mintInfo, holders, pools, slippage, risk, solscan = null, signals = null, walletClusters = null, transferHookProgram = null, lpSafety = null }) {
  const washVolume = analyzeWashVolume(pools, solscan?.statistic || null);
  const score = Number(risk?.score ?? 0);
  const tier = String(risk?.tier || "UNKNOWN");
  const symbol = sanitizeUntrustedText(identity?.symbol || mintInfo?.mint?.slice(0, 6) || "TOKEN", 24) || "TOKEN";
  const isT22 = Boolean(mintInfo?.isToken2022);
  const extensions = Array.isArray(mintInfo?.extensions) ? mintInfo.extensions : [];
  const extNames = extensions.map((e) => (typeof e === "string" ? e : e?.name)).filter(Boolean);

  const evidence = [];

  // 1. Mint / Freeze Authority evidence
  const activeAuths = [];
  if (mintInfo?.mintAuthority) activeAuths.push("MintAuthority");
  if (mintInfo?.freezeAuthority) activeAuths.push("FreezeAuthority");
  if (activeAuths.length > 0) {
    evidence.push({
      category: "authority",
      severity: "warn",
      text: `Active on-chain authority: ${activeAuths.join(" & ")} can alter supply or freeze accounts.`
    });
  } else {
    evidence.push({
      category: "authority",
      severity: "ok",
      text: "Both Mint Authority and Freeze Authority are revoked (immutable supply, non-freezable)."
    });
  }

  // 2. Token-2022 Extensions evidence
  const dangerExts = extNames.filter((n) =>
    ["PermanentDelegate", "TransferHook", "NonTransferable", "Pausable", "DefaultAccountState"].includes(n)
  );
  if (dangerExts.length > 0) {
    evidence.push({
      category: "token-2022",
      severity: "critical",
      text: `Token-2022 high-privilege extension(s) active: ${dangerExts.join(", ")}.`
    });
  } else if (isT22) {
    evidence.push({
      category: "token-2022",
      severity: "info",
      text: `Token-2022 mint with ${extNames.length} standard extension(s) (${extNames.slice(0, 4).join(", ") || "none"}).`
    });
  }

  // 3. Explainable Holder Concentration & 1-Hop PDA Classification
  const rawTop10 = holders?.top10Pct;
  const effTop10 = holders?.effectiveTop10Pct;
  const pdaCount = Number(holders?.verifiedProtocolVaultCount ?? holders?.classification?.verifiedProtocolPda ?? 0);
  const eoaCount = Number(holders?.eoaWalletCount ?? holders?.classification?.eoaWallet ?? 0);
  if (typeof effTop10 === "number" || typeof rawTop10 === "number") {
    const pct = typeof effTop10 === "number" ? effTop10 : rawTop10;
    const sev = pct >= 70 ? "critical" : pct >= 45 ? "warn" : "ok";
    const pdaNote =
      pdaCount > 0 || eoaCount > 0
        ? ` (1-hop PDA check: ${pdaCount} verified protocol PDA(s), ${eoaCount} EOA wallet(s))`
        : "";
    evidence.push({
      category: "holders",
      severity: sev,
      text: `Effective top-10 holder concentration is ${round2(pct)}%${pdaNote}.`
    });
  }

  // 4. Liquidity & Wash-Volume evidence
  evidence.push({
    category: "liquidity",
    severity:
      washVolume.status === "NO_LIQUIDITY" || washVolume.status === "SUSPECT_WASH"
        ? "critical"
        : washVolume.status === "ELEVATED"
          ? "warn"
          : "ok",
    text: washVolume.signals[0]
  });

  // 5. Exit Slippage evidence
  const rt1k = getRoundTripBps({ slippage }, 1000);
  if (rt1k && typeof rt1k.bps === "number" && Number.isFinite(rt1k.bps)) {
    const pct = round2(rt1k.bps / 100);
    evidence.push({
      category: "slippage",
      severity: rt1k.bps >= 500 ? "critical" : rt1k.bps >= 150 ? "warn" : "ok",
      text: `Estimated $1,000 round-trip exit slippage: ${pct}% (${Math.round(rt1k.bps)} bps via ${rt1k.source}).`
    });
  }

  // 6. v0.6.0 Critical Signal Highlights (name spoofing, 5m dump, funding cluster)
  const criticalSigIds = new Set(["name-spoofing", "dump-5m", "funding-cluster", "top-traders"]);
  const highSignalAlerts = (signals?.items || []).filter((s) => s.state === "alert" && criticalSigIds.has(s.id));
  for (const sig of highSignalAlerts) {
    evidence.push({
      category: sig.category,
      severity: "critical",
      text: `${sig.title}: ${sig.detail}`
    });
  }

  // Plain-language executive verdict aligned strictly with deriveExecutionVerdict (never contradicts BLOCK/LIMIT)
  const execVerdict = deriveExecutionVerdict({
    risk,
    mintInfo,
    walletClusters,
    transferHookProgram,
    lpSafety,
    pools,
    holders,
    slippage
  });
  let verdictLabel;
  let plainSummary;
  const hasSpoofOrDump = highSignalAlerts.some((s) => s.id === "name-spoofing" || s.id === "dump-5m");
  if (execVerdict.verdict === "BLOCK" || score >= 50 || washVolume.status === "NO_LIQUIDITY" || hasSpoofOrDump) {
    verdictLabel = "HIGH RISK — AVOID AUTO-EXECUTION";
    const topIssue =
      hasSpoofOrDump
        ? highSignalAlerts[0].title.toLowerCase()
        : dangerExts.length > 0
          ? `privileged Token-2022 extension(s) (${dangerExts.join(", ")})`
          : washVolume.status === "NO_LIQUIDITY"
            ? "no verifiable DEX exit liquidity"
            : washVolume.suspicious
              ? `suspect wash volume (${washVolume.volToLiqRatio}x vol/liq)`
              : `elevated execution risk (${score}/100)`;
    plainSummary = `${symbol} scores ${score}/100 (${tier}): ${topIssue}. Block automated agent swaps and require manual review.`;
  } else if (execVerdict.verdict === "LIMIT" || score >= 30 || washVolume.suspicious || activeAuths.length > 0 || highSignalAlerts.length > 0 || dangerExts.length > 0) {
    verdictLabel = "CAUTION — APPLY TRADE CAPS";
    const caveats = [];
    if (activeAuths.length > 0) caveats.push(activeAuths.join("/") + " active");
    if (dangerExts.length > 0) caveats.push(dangerExts.join(", "));
    if (washVolume.suspicious) caveats.push(`wash-volume signal (${washVolume.volToLiqRatio}x)`);
    if (highSignalAlerts.length > 0) caveats.push(highSignalAlerts.map((s) => s.id).join(", "));
    if (typeof effTop10 === "number" && effTop10 >= 45) caveats.push(`top-10 ${round2(effTop10)}%`);
    plainSummary = `${symbol} scores ${score}/100 (${tier}) with ${fmtUsdShort(pools?.totalLiquidityUsd)} DEX liquidity; watch ${caveats.join("; ") || "moderate risk factors"}.`;
  } else {
    verdictLabel = "SAFE FOR LIQUID EXECUTION";
    plainSummary = `${symbol} scores ${score}/100 (${tier}): clean authority posture, ${fmtUsdShort(pools?.totalLiquidityUsd)} across ${pools?.poolCount || 0} DEX pool(s), and organic volume (${washVolume.volToLiqRatio}x vol/liq).`;
  }

  return {
    verdictLabel,
    plainSummary,
    washVolume,
    evidence
  };
}
