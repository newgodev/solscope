// SolScope v1.4.0 — Deterministic AI-Agent Signer Policy Gate.
//
// evaluateAgentPolicyGate(txReport, policyConfig, sessionState) turns a SolScope pre-sign firewall report into
// an ENFORCEABLE client-side signing decision: the agent's signer wrapper calls the gate and refuses to sign
// unless `allowSign === true`. Limits are evaluated in exact integer lamports.
//
// HONESTY CONTRACT (do not weaken):
//   - `advisoryOnly: true` + `enforcementMode: "client-signer-gate"` — enforcement happens in the client/agent
//     signer path that calls this gate. SolScope never holds keys and nothing here is enforced on-chain.
//   - The LazorKit policy spec exported by buildLazorKitPolicySpec() is an advisory policy PACKET
//     (`enforcementMode: "advisory-policy-packet"`, `onChainEnforcement: false`). It is NOT signed by a
//     LazorKit session key and makes no claim of on-chain LazorKit SDK enforcement.
//
// The browser mirrors this module line-for-line (`evaluateAgentPolicyGate` in docs/live-app.js); decisions,
// violation codes and the SHA-256 policyDigest are parity-tested in test/v14.test.js.

import { isValidSolanaAddress } from "./base58.js";
import { canonicalJson, sha256Hex } from "./canonical.js";

export const AGENT_POLICY_SCHEMA = "solscope.agent-policy-gate.v1";

export const DEFAULT_AGENT_POLICY = Object.freeze({
  maxSolPerTx: 1.0,
  dailySolCap: 5.0,
  minReserveFloorSol: 0.5,
  maxPriorityFeeLamports: 500000,
  blockUnknownPrograms: true,
  blockOpaqueDex: true,
  maxUsdPerTx: 1000,
  dailyUsdCap: 5000,
  mintAllowlist: Object.freeze([]),
  recipientAllowlist: Object.freeze([]),
  killSwitchActive: false
});

const GATE_STABLE_MINTS = new Set([
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
  "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo",
  "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH",
  "USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA",
  "9zNQRsGLjNKwCUU5Gq5LR8beUCPzQMVMqKAi3SSZh54u"
]);
const GATE_WSOL_MINT = "So11111111111111111111111111111111111111112";
const GATE_DEFAULT_SOL_USD = 150;
const GATE_HIGH_RAW_UNPRICED = 10_000_000_000n;

export class AgentPolicyInputError extends Error {
  constructor(message) {
    super(message);
    this.name = "AgentPolicyInputError";
  }
}

const MAX_POLICY_SOL = 9_000_000; // safe BigInt lamports cap (9e15 < Number.MAX_SAFE_INTEGER)

function isValidCalendarUtcDay(s) {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function parseTodayUtcFromIso(nowIso) {
  if (nowIso === null || nowIso === undefined) return new Date().toISOString().slice(0, 10);
  if (typeof nowIso !== "string") throw new AgentPolicyInputError("nowIso must be a valid ISO-8601 UTC timestamp");
  const d = new Date(nowIso);
  if (Number.isNaN(d.getTime())) throw new AgentPolicyInputError(`Invalid nowIso "${nowIso}"`);
  return d.toISOString().slice(0, 10);
}

function solToLamports(sol) {
  const n = Number(sol);
  if (!Number.isFinite(n) || n < 0 || n > MAX_POLICY_SOL) {
    throw new AgentPolicyInputError(`SOL amount "${sol}" out of safe range (0..${MAX_POLICY_SOL})`);
  }
  const scaled = Math.round(n * 1e9);
  if (!Number.isSafeInteger(scaled) || scaled < 0) {
    throw new AgentPolicyInputError(`SOL amount "${sol}" exceeds safe integer lamports`);
  }
  return BigInt(scaled);
}

function lamportsToSol(lamports) {
  const big = BigInt(lamports);
  const neg = big < 0n;
  const abs = neg ? -big : big;
  const n = Number(abs / 1_000_000_000n) + Number(abs % 1_000_000_000n) / 1e9;
  return neg ? -n : n;
}

function readNonNegative(obj, key, fallback, { maxVal = MAX_POLICY_SOL } = {}) {
  const raw = obj[key];
  if (raw === undefined || raw === null) return fallback;
  if (typeof raw === "string" && raw.trim() === "") return fallback;
  if (typeof raw === "boolean" || Array.isArray(raw) || typeof raw === "object") {
    throw new AgentPolicyInputError(`Invalid ${key} "${raw}": must be a finite number >= 0`);
  }
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0 || n > maxVal) {
    throw new AgentPolicyInputError(`Invalid ${key} "${raw}": must be a finite number in [0, ${maxVal}]`);
  }
  return n;
}

function readStrictBoolean(obj, key, fallback) {
  if (obj[key] === undefined || obj[key] === null) return fallback;
  if (typeof obj[key] !== "boolean") throw new AgentPolicyInputError(`Invalid ${key} "${obj[key]}": must be a boolean`);
  return obj[key];
}

function isDecimalUintStr(v) {
  return typeof v === "string" && /^\d+$/.test(v);
}

/** Validate + normalize a (partial) policy config onto DEFAULT_AGENT_POLICY. Throws AgentPolicyInputError. */
export function normalizeAgentPolicy(policyConfig = {}) {
  const cfg = policyConfig && typeof policyConfig === "object" ? policyConfig : {};
  const rawList = cfg.recipientAllowlist === undefined || cfg.recipientAllowlist === null ? [] : cfg.recipientAllowlist;
  if (!Array.isArray(rawList)) throw new AgentPolicyInputError("recipientAllowlist must be an array of Base58 addresses");
  const allow = [];
  for (const a of rawList) {
    const addr = String(a || "").trim();
    if (!addr) continue;
    if (!isValidSolanaAddress(addr)) throw new AgentPolicyInputError(`recipientAllowlist contains an invalid Base58 address: "${addr.slice(0, 48)}"`);
    if (!allow.includes(addr)) allow.push(addr);
  }
  allow.sort();
  const rawMints = cfg.mintAllowlist === undefined || cfg.mintAllowlist === null ? [] : cfg.mintAllowlist;
  if (!Array.isArray(rawMints)) throw new AgentPolicyInputError("mintAllowlist must be an array of Base58 mint addresses");
  const mintAllow = [];
  for (const m of rawMints) {
    const addr = String(m || "").trim();
    if (!addr) continue;
    if (!isValidSolanaAddress(addr)) throw new AgentPolicyInputError(`mintAllowlist contains an invalid Base58 address: "${addr.slice(0, 48)}"`);
    if (!mintAllow.includes(addr)) mintAllow.push(addr);
  }
  mintAllow.sort();
  return {
    maxSolPerTx: readNonNegative(cfg, "maxSolPerTx", DEFAULT_AGENT_POLICY.maxSolPerTx),
    dailySolCap: readNonNegative(cfg, "dailySolCap", DEFAULT_AGENT_POLICY.dailySolCap),
    minReserveFloorSol: readNonNegative(cfg, "minReserveFloorSol", DEFAULT_AGENT_POLICY.minReserveFloorSol),
    maxPriorityFeeLamports: Math.floor(readNonNegative(cfg, "maxPriorityFeeLamports", DEFAULT_AGENT_POLICY.maxPriorityFeeLamports, { maxVal: 1e12 })),
    blockUnknownPrograms: readStrictBoolean(cfg, "blockUnknownPrograms", DEFAULT_AGENT_POLICY.blockUnknownPrograms),
    blockOpaqueDex: readStrictBoolean(cfg, "blockOpaqueDex", DEFAULT_AGENT_POLICY.blockOpaqueDex),
    maxUsdPerTx: readNonNegative(cfg, "maxUsdPerTx", DEFAULT_AGENT_POLICY.maxUsdPerTx, { maxVal: 1e12 }),
    dailyUsdCap: readNonNegative(cfg, "dailyUsdCap", DEFAULT_AGENT_POLICY.dailyUsdCap, { maxVal: 1e12 }),
    mintAllowlist: mintAllow,
    recipientAllowlist: allow,
    killSwitchActive: readStrictBoolean(cfg, "killSwitchActive", false)
  };
}

function shortAddr(a) {
  const s = String(a || "");
  return s.length > 12 ? `${s.slice(0, 6)}...${s.slice(-4)}` : s;
}

/**
 * Pure decision core shared verbatim with the browser. `policy` MUST already be normalized.
 * Returns everything except the SHA-256 digest (hashing is runtime-specific).
 */
export function evaluateAgentPolicyCore(txReport, policy, sessionState) {
  const violations = [];
  const warnings = [];
  const notEvaluated = [];
  const deny = (code, rule, message, limit, actual) => violations.push({ code, rule, message, limit, actual });

  const session = sessionState === undefined || sessionState === null ? {} : (typeof sessionState === "object" && !Array.isArray(sessionState) ? sessionState : null);
  const todayUtc = new Date().toISOString().slice(0, 10);
  let spentLam = 0n;
  let spentTodayUsd = 0;
  let solUsdPrice = GATE_DEFAULT_SOL_USD;
  let sessionPrices = {};
  let balanceLam = null;
  if (session === null) {
    deny("MALFORMED_SESSION", "session", "Session state must be a plain object (fail-closed).", "object", typeof sessionState);
  } else {
    let rolledOver = false;
    if (session.utcDay !== undefined && session.utcDay !== null && session.utcDay !== "") {
      if (!isValidCalendarUtcDay(session.utcDay)) {
        deny("MALFORMED_SESSION", "dailySolCap", `Invalid session.utcDay "${session.utcDay}" (expected valid YYYY-MM-DD).`, "YYYY-MM-DD", String(session.utcDay));
      } else if (session.utcDay > todayUtc) {
        deny("MALFORMED_SESSION", "dailySolCap", `Future session.utcDay "${session.utcDay}" > "${todayUtc}" rejected fail-closed (never resets daily budget).`, `<= ${todayUtc}`, session.utcDay);
      } else if (session.utcDay < todayUtc) {
        rolledOver = true;
      }
    }
    const spentRaw = session.spentTodaySol;
    if (spentRaw !== undefined && spentRaw !== null && spentRaw !== "") {
      const isBadType = typeof spentRaw === "boolean" || Array.isArray(spentRaw) || typeof spentRaw === "object" || (typeof spentRaw === "string" && spentRaw.trim() === "");
      const n = isBadType ? NaN : Number(spentRaw);
      if (isBadType || !Number.isFinite(n) || n < 0 || n > MAX_POLICY_SOL) {
        deny("MALFORMED_SESSION", "dailySolCap", `Invalid spentTodaySol "${spentRaw}" (must be a finite number in [0, ${MAX_POLICY_SOL}]).`, `0..${MAX_POLICY_SOL}`, String(spentRaw));
      } else {
        spentLam = rolledOver ? 0n : solToLamports(n);
      }
    }
    const balRaw = session.walletSolBalance;
    if (balRaw !== undefined && balRaw !== null && balRaw !== "") {
      const isBadType = typeof balRaw === "boolean" || Array.isArray(balRaw) || typeof balRaw === "object" || (typeof balRaw === "string" && balRaw.trim() === "");
      const b = isBadType ? NaN : Number(balRaw);
      if (isBadType || !Number.isFinite(b) || b < 0 || b > MAX_POLICY_SOL) {
        deny("MALFORMED_SESSION", "minReserveFloorSol", `Invalid walletSolBalance "${balRaw}" (must be a finite number in [0, ${MAX_POLICY_SOL}]).`, `0..${MAX_POLICY_SOL}`, String(balRaw));
      } else {
        balanceLam = solToLamports(b);
      }
    }
    if (session.spentTodayUsd !== undefined && session.spentTodayUsd !== null && session.spentTodayUsd !== "") {
      const su = Number(session.spentTodayUsd);
      if (typeof session.spentTodayUsd === "boolean" || !Number.isFinite(su) || su < 0 || su > 1e12) {
        deny("MALFORMED_SESSION", "dailyUsdCap", `Invalid spentTodayUsd "${session.spentTodayUsd}".`, "0..1e12", String(session.spentTodayUsd));
      } else {
        spentTodayUsd = rolledOver ? 0 : su;
      }
    }
    if (session.solUsdPrice !== undefined && session.solUsdPrice !== null) {
      const sp = Number(session.solUsdPrice);
      if (Number.isFinite(sp) && sp > 0 && sp < 1e7) solUsdPrice = sp;
    }
    if (session.prices && typeof session.prices === "object" && !Array.isArray(session.prices)) {
      sessionPrices = session.prices;
    }
    if (session.sessionDigest !== undefined && session.sessionDigest !== null && session.sessionDigest !== "") {
      const sDig = typeof session.sessionDigest === "string" ? session.sessionDigest : "";
      const pDig = typeof session.prevSessionDigest === "string" ? session.prevSessionDigest : "";
      const sDay = typeof session.utcDay === "string" ? session.utcDay : "";
      if (!/^[0-9a-f]{64}$/.test(sDig) || !/^[0-9a-f]{64}$/.test(pDig) || !sDay) {
        deny("SESSION_DIGEST_TAMPERED", "session", "Session carries malformed sessionDigest/prevSessionDigest/utcDay envelope (fail-closed).", "64-hex sha256 chain", sDig.slice(0, 16) || "invalid");
      } else {
        const expectedSessDigest = sha256Hex(canonicalJson({
          prevDigest: pDig,
          utcDay: sDay,
          spentTodaySol: Number(session.spentTodaySol ?? 0),
          spentTodayUsd: Number(session.spentTodayUsd ?? 0),
          policyDigest: session.lastPolicyDigest ?? null
        }));
        if (sDig !== expectedSessDigest) {
          deny("SESSION_DIGEST_TAMPERED", "session", `Session digest "${sDig.slice(0, 16)}" does not match stored spend state (fail-closed against session tampering).`, expectedSessDigest.slice(0, 16), sDig.slice(0, 16));
        }
      }
    }
  }

  const out = txReport && typeof txReport === "object" ? txReport.decodedOutflow || null : null;
  const firewallVerdict = txReport && typeof txReport === "object" ? String(txReport.verdict || "UNKNOWN") : "MISSING";
  const findingsMalformed = Boolean(
    txReport && typeof txReport === "object" && (
      (txReport.findings !== undefined && txReport.findings !== null && !Array.isArray(txReport.findings)) ||
      (Array.isArray(txReport.findings) && txReport.findings.some((f) => !f || typeof f !== "object"))
    )
  );
  const safeFindings = Array.isArray(txReport?.findings) ? txReport.findings.filter((f) => f && typeof f === "object") : [];
  const findingIds = [...new Set(safeFindings.map((f) => f.id).filter((id) => typeof id === "string" && id.length > 0))].sort();
  const outSchemaValid = Boolean(
    out && typeof out === "object" &&
    isDecimalUintStr(out.solOutLamports) &&
    isDecimalUintStr(out.signatureFeeLamports ?? "0") &&
    isDecimalUintStr(out.priorityFeeLamports ?? "0") &&
    Array.isArray(out.recipients) &&
    Array.isArray(out.unknownPrograms)
  );
  const solOutLam = outSchemaValid ? BigInt(out.solOutLamports) : 0n;
  const feeLam = outSchemaValid ? BigInt(out.signatureFeeLamports ?? "0") + BigInt(out.priorityFeeLamports ?? "0") : 0n;
  const projectedLam = spentLam + solOutLam;
  const capLam = solToLamports(policy.dailySolCap);
  let txTotalUsdVal = 0;

  if (policy.killSwitchActive) {
    deny("KILL_SWITCH_ACTIVE", "killSwitchActive", "Emergency kill switch is ACTIVE — every signing request is denied until an operator resets it.", false, true);
  } else if (!txReport || typeof txReport !== "object") {
    deny("FIREWALL_REPORT_MISSING", "firewall", "No pre-sign firewall report supplied (fail-closed).", "report", null);
  } else {
    const rawFindings = safeFindings;
    const hasCriticalFinding = rawFindings.some((f) => String(f?.severity || f?.sev || "").toUpperCase() === "CRITICAL");
    if (firewallVerdict === "DRAINER_BLOCK") {
      deny("FIREWALL_DRAINER_BLOCK", "firewall", `Pre-sign firewall verdict DRAINER_BLOCK (${findingIds.join(", ") || "no rule id"}).`, "SAFE", firewallVerdict);
    } else if (findingsMalformed) {
      deny("FIREWALL_REPORT_INCONSISTENT", "firewall", "Pre-sign firewall report has malformed findings payload (fail-closed).", "array of finding objects", typeof txReport.findings);
    } else if (rawFindings.length > 0 && (firewallVerdict === "SAFE" || txReport.allowSign === true || hasCriticalFinding)) {
      deny("FIREWALL_REPORT_INCONSISTENT", "firewall", `Pre-sign firewall report carries ${rawFindings.length} risk finding(s) (${findingIds.join(", ") || "untagged"}) contradicting ${firewallVerdict}/allowSign=${txReport.allowSign} (fail-closed).`, "SAFE with 0 findings", `${firewallVerdict} (${rawFindings.length} findings)`);
    }
    // R-13: Require authentic firewallDigest on SAFE / allowSign=true reports (blocks forged SAFE objects)
    if (firewallVerdict === "SAFE" || txReport.allowSign === true) {
      const providedDigest = typeof txReport.firewallDigest === "string" ? txReport.firewallDigest : "";
      if (!/^[0-9a-f]{16}$/.test(providedDigest)) {
        deny("FIREWALL_DIGEST_MISSING", "firewall", "SAFE firewall report is missing a valid 16-hex firewallDigest (fail-closed against forged reports).", "16-hex sha256", providedDigest || "missing");
      } else {
        const scoreVal = Number(txReport.riskScore ?? txReport.score ?? 0);
        const expectedDigest = sha256Hex(JSON.stringify({
          verdict: firewallVerdict,
          score: Number.isFinite(scoreVal) ? scoreVal : 0,
          feePayer: txReport.feePayer || out?.feePayer || null,
          ids: rawFindings.map((f) => f.id).filter(Boolean),
          solOutLamports: out?.solOutLamports ?? null,
          signatureFeeLamports: out?.signatureFeeLamports ?? null,
          priorityFeeLamports: out?.priorityFeeLamports ?? null,
          recipients: Array.isArray(out?.recipients) ? out.recipients : [],
          unknownPrograms: Array.isArray(out?.unknownPrograms) ? out.unknownPrograms : [],
          unparsedSystemOpcodes: Array.isArray(out?.unparsedSystemOpcodes) ? out.unparsedSystemOpcodes : [],
          unresolvedAltRefs: Number(out?.unresolvedAltRefs || 0),
          opaqueDexInstructions: Array.isArray(out?.opaqueDexInstructions)
            ? out.opaqueDexInstructions.map((o) => [o?.index ?? null, o?.programId ?? null, o?.reason ?? null])
            : [],
          tokenTransfers: Array.isArray(out?.tokenTransfers)
            ? out.tokenTransfers.map((t) => [t?.kind ?? null, t?.source ?? null, t?.mint ?? null, t?.destination ?? null, t?.amountRaw ?? null, t?.decimals ?? null])
            : [],
          decodedDexSwaps: Array.isArray(out?.decodedDexSwaps)
            ? out.decodedDexSwaps.map((s) => [s?.index ?? null, s?.programId ?? null, s?.action ?? null, s?.inAmountRaw ?? null, s?.minOutRaw ?? null, s?.slippageBps ?? null])
            : []
        })).slice(0, 16);
        if (providedDigest !== expectedDigest) {
          deny("FIREWALL_DIGEST_MISMATCH", "firewall", `SAFE firewall report digest "${providedDigest}" does not match recomputed report digest (fail-closed against tampered reports).`, expectedDigest, providedDigest);
        }
      }
    }
    if (!out) {
      deny("OUTFLOW_NOT_DECODED", "firewall", "Transaction outflow could not be decoded from wire bytes (fail-closed).", "decodedOutflow", null);
    } else if (!outSchemaValid) {
      deny("MALFORMED_OUTFLOW", "firewall", "Decoded transaction outflow object failed strict schema validation (fail-closed).", "valid decodedOutflow", "malformed");
    } else {
      if (Array.isArray(out.unparsedSystemOpcodes) && out.unparsedSystemOpcodes.length > 0) {
        deny("UNPARSED_SYSTEM_OPCODE", "firewall", `Transaction contains unparsed System Program opcode(s): ${out.unparsedSystemOpcodes.join(", ")} (fail-closed).`, 0, out.unparsedSystemOpcodes.length);
      }
      if (policy.blockOpaqueDex && Array.isArray(out.opaqueDexInstructions) && out.opaqueDexInstructions.length > 0) {
        deny("OPAQUE_DEX_INSTRUCTION", "blockOpaqueDex", `Transaction invokes ${out.opaqueDexInstructions.length} opaque/undecoded trusted DEX instruction(s) (fail-closed).`, 0, out.opaqueDexInstructions.length);
      }
      if (policy.blockUnknownPrograms && Number(out.unresolvedAltRefs || 0) > 0) {
        deny("UNRESOLVED_ALT_ACCOUNTS", "blockUnknownPrograms", `Transaction references ${out.unresolvedAltRefs} unresolved v0 ALT instruction account(s) (fail-closed).`, 0, Number(out.unresolvedAltRefs));
      }
      const tokenTransfers = Array.isArray(out.tokenTransfers) ? out.tokenTransfers : [];
      const hasNonZeroTokenOutflow = tokenTransfers.some((t) => {
        try { return BigInt(t?.amountRaw || "0") > 0n; } catch { return true; }
      });
      if (hasNonZeroTokenOutflow && (firewallVerdict === "SAFE" || txReport.allowSign === true)) {
        deny("FIREWALL_REPORT_INCONSISTENT", "firewall", "SAFE firewall report contradicts non-zero SPL token outflow in decodedOutflow.tokenTransfers (fail-closed).", "WARN/BLOCK for token outflow", firewallVerdict);
      }
      // R-13: Value-aware USD outflow accounting (SOL + stablecoins + session-priced SPL tokens + decoded DEX swaps)
      let tokenOutflowUsd = 0;
      let hasUnpricedLargeToken = false;
      for (const t of tokenTransfers) {
        let rawBig = 0n;
        try { rawBig = BigInt(t?.amountRaw || "0"); } catch { hasUnpricedLargeToken = true; continue; }
        if (rawBig <= 0n) continue;
        if (t?.decimals !== undefined && t?.decimals !== null && (!Number.isInteger(t.decimals) || t.decimals < 0 || t.decimals > 18)) {
          deny("MALFORMED_OUTFLOW", "firewall", `Token outflow carries out-of-range decimals "${t.decimals}" (expected integer 0..18).`, "0..18", String(t.decimals));
          continue;
        }
        const mint = t?.mint || null;
        if (policy.mintAllowlist.length > 0 && (!mint || !policy.mintAllowlist.includes(mint))) {
          deny("MINT_NOT_ALLOWLISTED", "mintAllowlist", `Token outflow mint ${mint ? shortAddr(mint) : "unknown"} is not on mintAllowlist.`, policy.mintAllowlist.length, mint || "unknown");
        }
        const dec = Number.isInteger(t?.decimals) ? t.decimals : null;
        let price = null;
        if (mint && GATE_STABLE_MINTS.has(mint)) price = 1;
        else if (mint === GATE_WSOL_MINT) price = solUsdPrice;
        else if (mint && Number.isFinite(Number(sessionPrices[mint])) && Number(sessionPrices[mint]) > 0) price = Number(sessionPrices[mint]);
        if (price !== null) {
          const scale = 10 ** (dec !== null ? dec : (mint === GATE_WSOL_MINT ? 9 : 6));
          const deltaUsd = (Number(rawBig) / scale) * price;
          if (!Number.isFinite(deltaUsd)) {
            deny("MALFORMED_OUTFLOW", "firewall", "Token outflow USD calculation overflowed to non-finite value (fail-closed).", "finite USD", String(deltaUsd));
          } else {
            tokenOutflowUsd += deltaUsd;
          }
        } else if (rawBig >= GATE_HIGH_RAW_UNPRICED) {
          hasUnpricedLargeToken = true;
        }
      }
      const dexSwaps = Array.isArray(out.decodedDexSwaps) ? out.decodedDexSwaps : [];
      for (const ds of dexSwaps) {
        let inBig = 0n;
        try { inBig = BigInt(ds?.inAmountRaw || "0"); } catch { hasUnpricedLargeToken = true; continue; }
        if (inBig >= GATE_HIGH_RAW_UNPRICED) {
          deny("UNPRICED_LARGE_DEX_SWAP", "maxUsdPerTx", `Decoded DEX swap (${ds?.action || "DEX"}) inputs ${inBig.toString()} raw units (>= 10^10) without verified USD pricing (fail-closed).`, policy.maxUsdPerTx, inBig.toString());
        }
      }
      if (dexSwaps.length > 0 && policy.recipientAllowlist.length > 0) {
        deny("DEX_SWAP_RECIPIENT_UNVERIFIED", "recipientAllowlist", `Decoded DEX swap routes through pool/vault accounts that cannot be statically verified against strict recipientAllowlist.`, policy.recipientAllowlist.length, dexSwaps.length);
      }
      if (dexSwaps.length > 0 && policy.mintAllowlist.length > 0) {
        deny("DEX_SWAP_MINT_UNVERIFIED", "mintAllowlist", `Decoded DEX swap input/output mints cannot be statically verified against strict mintAllowlist.`, policy.mintAllowlist.length, dexSwaps.length);
      }
      txTotalUsdVal = Math.round((lamportsToSol(solOutLam) * solUsdPrice + tokenOutflowUsd) * 100) / 100;
      const txTotalUsd = txTotalUsdVal;
      const projectedUsd = Math.round((spentTodayUsd + txTotalUsd) * 100) / 100;
      if (hasUnpricedLargeToken) {
        deny("UNPRICED_LARGE_TOKEN_OUTFLOW", "maxUsdPerTx", "Transaction moves >= 10^10 raw units of an unpriced SPL token (fail-closed).", policy.maxUsdPerTx, "unpriced");
      }
      if (policy.maxUsdPerTx > 0 && txTotalUsd > policy.maxUsdPerTx && (tokenOutflowUsd > 0 || lamportsToSol(solOutLam) > policy.maxSolPerTx)) {
        deny("MAX_USD_PER_TX", "maxUsdPerTx", `Estimated outflow ~$${txTotalUsd.toFixed(2)} exceeds the $${policy.maxUsdPerTx} per-transaction USD limit.`, policy.maxUsdPerTx, txTotalUsd);
      }
      if (policy.dailyUsdCap > 0 && projectedUsd > policy.dailyUsdCap && (tokenOutflowUsd > 0 || projectedLam > capLam)) {
        deny("DAILY_USD_CAP_EXCEEDED", "dailyUsdCap", `Cumulative USD spend would reach ~$${projectedUsd.toFixed(2)}, above the $${policy.dailyUsdCap} daily USD cap.`, policy.dailyUsdCap, projectedUsd);
      }
      const maxTxLam = solToLamports(policy.maxSolPerTx);
      if (solOutLam > maxTxLam) {
        deny("MAX_SOL_PER_TX", "maxSolPerTx", `Transaction moves ${lamportsToSol(solOutLam)} SOL, above the ${policy.maxSolPerTx} SOL per-transaction limit.`, policy.maxSolPerTx, lamportsToSol(solOutLam));
      }
      if (projectedLam > capLam) {
        deny("DAILY_SOL_CAP_EXCEEDED", "dailySolCap", `Cumulative spend would reach ${lamportsToSol(projectedLam)} SOL (already ${lamportsToSol(spentLam)} SOL today), above the ${policy.dailySolCap} SOL daily cap.`, policy.dailySolCap, lamportsToSol(projectedLam));
      }
      if (balanceLam === null) {
        notEvaluated.push({ rule: "minReserveFloorSol", reason: "wallet_balance_unknown" });
        if (policy.minReserveFloorSol > 0) {
          warnings.push({ code: "RESERVE_BALANCE_UNKNOWN", message: `Wallet SOL balance unknown — cannot verify ${policy.minReserveFloorSol} SOL reserve floor (fail-closed: allowSign=false).` });
        }
      } else {
        const afterLam = balanceLam - solOutLam - feeLam;
        if (afterLam < solToLamports(policy.minReserveFloorSol)) {
          deny("RESERVE_FLOOR_BREACH", "minReserveFloorSol", `Wallet would be left with ${lamportsToSol(afterLam)} SOL, below the ${policy.minReserveFloorSol} SOL reserve floor.`, policy.minReserveFloorSol, lamportsToSol(afterLam));
        }
      }
      const prio = BigInt(out.priorityFeeLamports || "0");
      if (prio > BigInt(policy.maxPriorityFeeLamports)) {
        deny("MAX_PRIORITY_FEE", "maxPriorityFeeLamports", `Priority fee ${prio.toString()} lamports exceeds the ${policy.maxPriorityFeeLamports} lamport limit.`, policy.maxPriorityFeeLamports, Number(prio));
      }
      if (policy.blockUnknownPrograms && out.unknownPrograms.length > 0) {
        deny("UNKNOWN_PROGRAM", "blockUnknownPrograms", `Transaction invokes ${out.unknownPrograms.length} non-allowlisted program(s): ${out.unknownPrograms.map(shortAddr).join(", ")}.`, 0, out.unknownPrograms.length);
      }
      if (policy.recipientAllowlist.length > 0) {
        const unlisted = out.recipients.filter((r) => !policy.recipientAllowlist.includes(r));
        if (unlisted.length > 0) {
          deny("RECIPIENT_NOT_ALLOWLISTED", "recipientAllowlist", `Transfer recipient(s) not on the allowlist: ${unlisted.map(shortAddr).join(", ")}.`, policy.recipientAllowlist.length, unlisted.length);
        }
      }
    }
    if (violations.length === 0 && (firewallVerdict !== "SAFE" || txReport.allowSign !== true)) {
      warnings.push({ code: "FIREWALL_WARN", message: `Pre-sign firewall verdict ${firewallVerdict} (${findingIds.join(", ") || "no rule id"}) requires human review before signing.` });
    }
  }

  const decision = violations.length > 0 ? "DENY" : warnings.length > 0 ? "WARN" : "ALLOW";
  const allowSign = decision === "ALLOW";
  const remainingLam = capLam - (allowSign ? projectedLam : spentLam);
  return {
    decision,
    decisionLabel: decision === "DENY" ? "POLICY_DENY" : decision === "WARN" ? "POLICY_WARN" : "POLICY_ALLOW",
    allowSign,
    killSwitchActive: policy.killSwitchActive,
    violations,
    warnings,
    notEvaluated,
    firewallVerdict,
    firewallFindingIds: findingIds,
    txSolOut: lamportsToSol(solOutLam),
    txSolOutLamports: solOutLam.toString(),
    txTotalUsd: txTotalUsdVal,
    spentTodaySol: lamportsToSol(spentLam),
    spentTodayUsd,
    projectedDailySpendSol: lamportsToSol(projectedLam),
    projectedDailySpendUsd: Math.round((spentTodayUsd + txTotalUsdVal) * 100) / 100,
    remainingDailySol: lamportsToSol(remainingLam > 0n ? remainingLam : 0n),
    walletSolBalance: balanceLam === null ? null : lamportsToSol(balanceLam),
    projectedWalletBalanceSol: balanceLam === null || !out ? null : lamportsToSol(balanceLam - solOutLam - feeLam),
    recipients: out ? [...(out.recipients || [])] : []
  };
}

/** Canonical digest input — identical in Node and browser so policyDigest is reproducible across runtimes. */
export function agentPolicyDigestInput(core, policy) {
  return {
    schema: AGENT_POLICY_SCHEMA,
    policy,
    decision: core.decision,
    violationCodes: core.violations.map((v) => v.code),
    firewallVerdict: core.firewallVerdict,
    firewallFindingIds: core.firewallFindingIds,
    txSolOutLamports: core.txSolOutLamports,
    spentTodaySol: core.spentTodaySol,
    walletSolBalance: core.walletSolBalance,
    recipients: core.recipients
  };
}

/**
 * Evaluate the Agent Signer Policy Gate.
 * @param {object} txReport      SolScope tx-firewall report (must carry `decodedOutflow`)
 * @param {object} [policyConfig] partial policy (see DEFAULT_AGENT_POLICY)
 * @param {object} [sessionState] { spentTodaySol?: number, walletSolBalance?: number }
 */
export function evaluateAgentPolicyGate(txReport, policyConfig = {}, sessionState = {}) {
  const policy = normalizeAgentPolicy(policyConfig);
  const core = evaluateAgentPolicyCore(txReport, policy, sessionState);
  const policyDigest = sha256Hex(canonicalJson(agentPolicyDigestInput(core, policy)));
  return {
    schema: AGENT_POLICY_SCHEMA,
    advisoryOnly: true,
    enforcementMode: "client-signer-gate",
    onChainEnforcement: false,
    decision: core.decision,
    decisionLabel: core.decisionLabel,
    allowSign: core.allowSign,
    killSwitchActive: core.killSwitchActive,
    violations: core.violations,
    warnings: core.warnings,
    notEvaluated: core.notEvaluated,
    firewallVerdict: core.firewallVerdict,
    firewallFindingIds: core.firewallFindingIds,
    txSolOut: core.txSolOut,
    txTotalUsd: core.txTotalUsd,
    spentTodaySol: core.spentTodaySol,
    spentTodayUsd: core.spentTodayUsd,
    projectedDailySpendSol: core.projectedDailySpendSol,
    projectedDailySpendUsd: core.projectedDailySpendUsd,
    remainingDailySol: core.remainingDailySol,
    walletSolBalance: core.walletSolBalance,
    projectedWalletBalanceSol: core.projectedWalletBalanceSol,
    recipients: core.recipients,
    policy,
    policyDigest
  };
}

/** Advance a session after a decision: only an ALLOWed (signed) transaction consumes daily budget. */
export function applyGateToSession(sessionState = {}, gate, nowIso = null) {
  if (sessionState !== undefined && (sessionState === null || typeof sessionState !== "object" || Array.isArray(sessionState))) {
    throw new AgentPolicyInputError("sessionState must be a plain object");
  }
  if (sessionState !== null && sessionState !== undefined && (typeof sessionState !== "object" || Array.isArray(sessionState))) {
    throw new AgentPolicyInputError("sessionState must be a plain object");
  }
  const st = sessionState || {};
  const todayUtc = parseTodayUtcFromIso(nowIso);
  let rolledOver = false;
  if (st.utcDay !== undefined && st.utcDay !== null && st.utcDay !== "") {
    if (!isValidCalendarUtcDay(st.utcDay)) {
      throw new AgentPolicyInputError(`Invalid sessionState.utcDay "${st.utcDay}" (expected valid YYYY-MM-DD)`);
    }
    if (st.utcDay > todayUtc) {
      throw new AgentPolicyInputError(`Future sessionState.utcDay "${st.utcDay}" > "${todayUtc}" rejected`);
    }
    rolledOver = st.utcDay < todayUtc;
  }
  if (st.spentTodaySol !== undefined && st.spentTodaySol !== null && st.spentTodaySol !== "") {
    const isBad = typeof st.spentTodaySol === "boolean" || Array.isArray(st.spentTodaySol) || typeof st.spentTodaySol === "object" || (typeof st.spentTodaySol === "string" && st.spentTodaySol.trim() === "");
    const checkSpent = isBad ? NaN : Number(st.spentTodaySol);
    if (isBad || !Number.isFinite(checkSpent) || checkSpent < 0 || checkSpent > MAX_POLICY_SOL) {
      throw new AgentPolicyInputError("sessionState.spentTodaySol must be a finite non-negative number");
    }
  }
  if (st.spentTodayUsd !== undefined && st.spentTodayUsd !== null && st.spentTodayUsd !== "") {
    const isBadUsd = typeof st.spentTodayUsd === "boolean" || Array.isArray(st.spentTodayUsd) || typeof st.spentTodayUsd === "object" || (typeof st.spentTodayUsd === "string" && st.spentTodayUsd.trim() === "");
    const chkUsd = isBadUsd ? NaN : Number(st.spentTodayUsd);
    if (isBadUsd || !Number.isFinite(chkUsd) || chkUsd < 0 || chkUsd > 1e12) {
      throw new AgentPolicyInputError("sessionState.spentTodayUsd must be a finite non-negative number");
    }
  }
  const rawSpent = rolledOver ? 0 : Number(st.spentTodaySol ?? 0);
  const rawSpentUsd = rolledOver ? 0 : Number(st.spentTodayUsd ?? 0);
  const spentLam = solToLamports(rawSpent);
  const bal = st.walletSolBalance;
  if (!gate || gate.allowSign !== true) {
    if (typeof st.sessionDigest === "string" && /^[0-9a-f]{64}$/.test(st.sessionDigest)) {
      if (!rolledOver) return { ...st };
      const prevDigest = st.sessionDigest;
      const nextRoll = { ...st, utcDay: todayUtc, spentTodaySol: 0, spentTodayUsd: 0, prevSessionDigest: prevDigest, lastPolicyDigest: null };
      nextRoll.sessionDigest = sha256Hex(canonicalJson({ prevDigest, utcDay: todayUtc, spentTodaySol: 0, spentTodayUsd: 0, policyDigest: null }));
      return nextRoll;
    }
    return { ...st, utcDay: todayUtc, spentTodaySol: lamportsToSol(spentLam), spentTodayUsd: rawSpentUsd };
  }
  const addLam = solToLamports(Number(gate.txSolOut || 0));
  const nextSpent = lamportsToSol(spentLam + addLam);
  const nextSpentUsd = Math.round((rawSpentUsd + Number(gate.txTotalUsd || 0)) * 100) / 100;
  const prevDigest = typeof st.sessionDigest === "string" ? st.sessionDigest : "0".repeat(64);
  const lastPolicyDigest = gate.policyDigest || null;
  const next = { ...st, utcDay: todayUtc, spentTodaySol: nextSpent, spentTodayUsd: nextSpentUsd };
  if (bal !== undefined && bal !== null && gate.projectedWalletBalanceSol !== null) next.walletSolBalance = gate.projectedWalletBalanceSol;
  next.prevSessionDigest = prevDigest;
  next.lastPolicyDigest = lastPolicyDigest;
  next.sessionDigest = sha256Hex(canonicalJson({ prevDigest, utcDay: todayUtc, spentTodaySol: nextSpent, spentTodayUsd: nextSpentUsd, policyDigest: lastPolicyDigest }));
  return next;
}

/**
 * Advisory LazorKit policy packet for copy/paste into an agent wallet integration.
 * It documents intent; it is NOT an on-chain LazorKit policy and is NOT signed by a session key.
 */
export function buildLazorKitPolicySpec(policyConfig = {}) {
  const policy = normalizeAgentPolicy(policyConfig);
  const body = {
    schema: "solscope.lazorkit-policy-spec.v1",
    advisoryOnly: true,
    enforcementMode: "advisory-policy-packet",
    onChainEnforcement: false,
    sessionKeySigned: false,
    note: "Advisory policy packet generated by SolScope. Enforce it in your client/agent signer path (SolScope client-signer-gate); it is not an on-chain LazorKit policy and is not signed by a LazorKit session key.",
    limits: {
      maxSolPerTx: policy.maxSolPerTx,
      dailySolCap: policy.dailySolCap,
      minReserveFloorSol: policy.minReserveFloorSol,
      maxPriorityFeeLamports: policy.maxPriorityFeeLamports
    },
    blockUnknownPrograms: policy.blockUnknownPrograms,
    recipientAllowlist: policy.recipientAllowlist,
    killSwitchActive: policy.killSwitchActive
  };
  return { ...body, policyDigest: sha256Hex(canonicalJson(body)) };
}
