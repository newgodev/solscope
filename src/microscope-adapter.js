// Solana Microscope (solana-foundation/solana-microscope) compatible on-chain alert payload builder.
// Zero external dependencies.

import { VERSION } from "./version.js";
import { sanitizeUntrustedText } from "./report-utils.js";
import { resolveEffectiveTop10Pct, tierFromScore } from "./risk-engine.js";

const SEV_RANK = { low: 0, medium: 1, high: 2, critical: 3 };

function maxSeverity(a, b) {
  const ra = Object.hasOwn(SEV_RANK, a) ? SEV_RANK[a] : 0;
  const rb = Object.hasOwn(SEV_RANK, b) ? SEV_RANK[b] : 0;
  return ra >= rb ? (Object.hasOwn(SEV_RANK, a) ? a : "low") : b;
}

function mapSeverity(score, hasCritical) {
  if (!Number.isFinite(score) || hasCritical || score >= 70) return "critical";
  if (score >= 45) return "high";
  if (score >= 25) return "medium";
  return "low";
}

/**
 * Convert a SolScope token inspection report into a Solana Microscope compatible alert event.
 */
export function buildMicroscopeAlert(report) {
  const mint = sanitizeUntrustedText(report?.mint?.mint || report?.mint?.address || report?.identity?.mint || "unknown", 64) || "unknown";
  const rawScore = report?.risk?.score;
  const hasValidScore = typeof rawScore === "number" && Number.isFinite(rawScore) && rawScore >= 0 && rawScore <= 100;
  const score = hasValidScore ? rawScore : 100;
  const factors = Array.isArray(report?.risk?.factors) ? report.risk.factors : [];
  const activeFactors = factors.filter((f) => {
    if (!f || typeof f !== "object") return false;
    if (Number(f.points || 0) > 0) return true;
    const sv = String(f.severity || "info").toLowerCase();
    return sv === "critical" || sv === "high" || sv === "medium";
  });
  const hasCritical = !hasValidScore || activeFactors.some((f) => f.severity === "critical");

  const alerts = activeFactors.map((f) => ({
    id: sanitizeUntrustedText(String(f.id || "unknown"), 64),
    severity: f.severity || "medium",
    points: Number.isFinite(Number(f.points)) ? Number(f.points) : 0,
    title: sanitizeUntrustedText(f.title || f.label || f.id || "unknown", 160),
    detail: sanitizeUntrustedText(f.detail || "", 320)
  }));
  if (!hasValidScore) {
    alerts.unshift({
      id: "invalid-risk-score",
      severity: "critical",
      points: 100,
      title: "Missing or Invalid Execution Risk Score (Fail-Closed)",
      detail: `Report risk.score (${String(rawScore)}) is missing or out of [0, 100]; defaulting to critical fail-closed alert.`
    });
  }

  const wash = report?.marketInsights?.washVolume;
  if (wash?.suspicious || wash?.status === "SUSPECT_WASH") {
    alerts.push({
      id: "market-wash-volume",
      severity: "high",
      points: 0,
      title: "Suspect Wash Volume",
      detail: sanitizeUntrustedText(wash.signals?.[0] || `vol/liq=${wash.volToLiqRatio}x`, 320)
    });
  }

  let topSeverity = mapSeverity(score, hasCritical);
  for (const al of alerts) {
    topSeverity = maxSeverity(topSeverity, String(al.severity || "low").toLowerCase());
  }

  return {
    schema: "solscope.microscope.v1",
    source: `solscope@${VERSION}`,
    eventType: "token.risk.snapshot",
    timestamp: report?.inspectedAt || new Date().toISOString(),
    slot: report?.telemetry?.rpcSlot ?? null,
    severity: topSeverity,
    target: {
      kind: "mint",
      address: mint,
      symbol: report?.identity?.symbol ? sanitizeUntrustedText(report.identity.symbol, 32) : null,
      program: report?.mint?.isToken2022 ? "token-2022" : "spl-token"
    },
    authorities: {
      mintAuthority: report?.mint?.mintAuthority || null,
      freezeAuthority: report?.mint?.freezeAuthority || null,
      transferHookProgram: report?.transferHookProgram?.programId || null,
      transferHookUpgradeAuthority: report?.transferHookProgram?.upgradeAuthority || null
    },
    metrics: {
      riskScore: score,
      riskTier: tierFromScore(score),
      totalLiquidityUsd: report?.pools?.totalLiquidityUsd ?? 0,
      volToLiqRatio: wash?.volToLiqRatio ?? null,
      washVolumeStatus: wash?.status || "UNKNOWN",
      effectiveTop10Pct: resolveEffectiveTop10Pct(report?.holders)
    },
    lazorkitDecision: report?.lazorkitGuard?.decision || null,
    plainSummary: report?.marketInsights?.plainSummary ? sanitizeUntrustedText(report.marketInsights.plainSummary, 400) : null,
    alerts
  };
}

/**
 * Convert a SolScope program inspection report into a Solana Microscope alert event.
 */
export function buildProgramMicroscopeAlert(prog) {
  const rawUpg = prog?.isUpgradeable !== undefined ? prog.isUpgradeable : prog?.upgradeable;
  const rawImm = prog?.immutable !== undefined ? prog.immutable : (typeof rawUpg === "boolean" ? !rawUpg : null);
  const hasUpgradeAuth = Boolean(typeof prog?.upgradeAuthority === "string" && prog.upgradeAuthority.trim().length > 0);
  const notExecutable = prog?.executable === false;
  const upgradeable = rawUpg === true || rawImm === false || hasUpgradeAuth;
  const immutable = (notExecutable || upgradeable) ? false : (rawImm === true ? true : null);
  const unknownState = !notExecutable && immutable === null && !upgradeable;
  const loader = prog?.loaderType || prog?.loader || prog?.owner || null;
  const lastDeploySlot = prog?.lastDeploySlot ?? prog?.lastDeployedSlot ?? null;
  const alerts = [];
  if (notExecutable) {
    alerts.push({ id: "program-not-executable", severity: "high", title: "Account Is Not an Executable Program", detail: `Target ${sanitizeUntrustedText(prog?.programId || "unknown", 64)} has executable=false and cannot be trusted as an immutable BPF program.` });
  }
  if (upgradeable) {
    alerts.push({ id: "program-upgradeable", severity: "high", title: "Program Upgrade Authority Active", detail: `Program bytecode can be replaced by ${sanitizeUntrustedText(prog?.upgradeAuthority || "active authority", 64)} (last deployed slot ${lastDeploySlot ?? "unknown"}).` });
  } else if (unknownState) {
    alerts.push({ id: "program-authority-unverified", severity: "medium", title: "Program Upgradeability Unverified", detail: "Program upgrade authority could not be positively verified as immutable (fail-closed)." });
  }
  return {
    schema: "solscope.microscope.v1",
    source: `solscope@${VERSION}`,
    eventType: "program.authority.snapshot",
    timestamp: prog?.inspectedAt || new Date().toISOString(),
    slot: prog?.slot ?? lastDeploySlot ?? null,
    severity: (notExecutable || upgradeable) ? "high" : unknownState ? "medium" : "low",
    target: { kind: "program", address: sanitizeUntrustedText(prog?.programId || "unknown", 64), loader, executable: prog?.executable ?? null },
    authorities: { upgradeAuthority: prog?.upgradeAuthority || null, immutable },
    alerts
  };
}
