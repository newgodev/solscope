// Solana Microscope (solana-foundation/solana-microscope) compatible on-chain alert payload builder.
// Zero external dependencies.

import { VERSION } from "./version.js";

function mapSeverity(score, hasCritical) {
  if (hasCritical || score >= 70) return "critical";
  if (score >= 45) return "high";
  if (score >= 25) return "medium";
  return "low";
}

/**
 * Convert a SolScope token inspection report into a Solana Microscope compatible alert event.
 */
export function buildMicroscopeAlert(report) {
  const mint = report?.mint?.mint || "unknown";
  const score = Number(report?.risk?.score ?? 0);
  const factors = Array.isArray(report?.risk?.factors) ? report.risk.factors : [];
  const activeFactors = factors.filter((f) => Number(f?.points || 0) > 0);
  const hasCritical = activeFactors.some((f) => f.severity === "critical");

  const alerts = activeFactors.map((f) => ({
    id: f.id,
    severity: f.severity || "medium",
    points: f.points,
    title: f.label || f.id,
    detail: f.detail || ""
  }));

  const wash = report?.marketInsights?.washVolume;
  if (wash?.suspicious) {
    alerts.push({
      id: "market-wash-volume",
      severity: "high",
      points: 0,
      title: "Suspect Wash Volume",
      detail: wash.signals?.[0] || `vol/liq=${wash.volToLiqRatio}x`
    });
  }

  return {
    schema: "solscope.microscope.v1",
    source: `solscope@${VERSION}`,
    eventType: "token.risk.snapshot",
    timestamp: report?.inspectedAt || new Date().toISOString(),
    slot: report?.telemetry?.rpcSlot ?? null,
    severity: mapSeverity(score, hasCritical),
    target: {
      kind: "mint",
      address: mint,
      symbol: report?.identity?.symbol || null,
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
      riskTier: report?.risk?.tier || "UNKNOWN",
      totalLiquidityUsd: report?.pools?.totalLiquidityUsd ?? 0,
      volToLiqRatio: wash?.volToLiqRatio ?? null,
      washVolumeStatus: wash?.status || "UNKNOWN",
      effectiveTop10Pct: report?.holders?.effectiveTop10Pct ?? report?.holders?.top10Pct ?? null
    },
    lazorkitDecision: report?.lazorkitGuard?.decision || null,
    plainSummary: report?.marketInsights?.plainSummary || null,
    alerts
  };
}

/**
 * Convert a SolScope program inspection report into a Solana Microscope alert event.
 */
export function buildProgramMicroscopeAlert(prog) {
  const rawUpg = prog?.isUpgradeable !== undefined ? prog.isUpgradeable : prog?.upgradeable;
  const rawImm = prog?.immutable !== undefined ? prog.immutable : (typeof rawUpg === "boolean" ? !rawUpg : null);
  const upgradeable = rawUpg === true || rawImm === false;
  const immutable = rawImm === true ? true : rawImm === false ? false : null;
  const unknownState = immutable === null && !upgradeable;
  const loader = prog?.loaderType || prog?.loader || prog?.owner || null;
  const lastDeploySlot = prog?.lastDeploySlot ?? prog?.lastDeployedSlot ?? null;
  return {
    schema: "solscope.microscope.v1",
    source: `solscope@${VERSION}`,
    eventType: "program.authority.snapshot",
    timestamp: prog?.inspectedAt || new Date().toISOString(),
    slot: prog?.slot ?? lastDeploySlot ?? null,
    severity: upgradeable ? "high" : unknownState ? "medium" : "low",
    target: { kind: "program", address: prog?.programId || "unknown", loader },
    authorities: { upgradeAuthority: prog?.upgradeAuthority || null, immutable },
    alerts: upgradeable
      ? [{ id: "program-upgradeable", severity: "high", title: "Program Upgrade Authority Active", detail: `Program bytecode can be replaced by ${prog?.upgradeAuthority || "active authority"} (last deployed slot ${lastDeploySlot ?? "unknown"}).` }]
      : unknownState
        ? [{ id: "program-authority-unverified", severity: "medium", title: "Program Upgradeability Unverified", detail: "Program upgrade authority could not be positively verified as immutable (fail-closed)." }]
        : []
  };
}
