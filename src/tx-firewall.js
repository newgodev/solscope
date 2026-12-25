// Zero-dependency Solana Pre-Sign Transaction & Drainer Firewall (SolScope v1.0.0).
// Decodes raw Base64/Base58 Solana Legacy & Versioned (v0 + ALT) transactions directly from wire bytes,
// OR inspects any live mainnet transaction signature via JSON-RPC, flagging wallet-drainer patterns:
//   - DRN-001: SPL Token / Token-2022 SetAuthority (AccountOwner / CloseAccount takeover)
//   - DRN-002: SystemProgram::Assign (wallet ownership hijack to attacker program)
//   - DRN-003: Unlimited or high-value SPL Token Approve / ApproveChecked delegate
//   - DRN-004: SPL Token CloseAccount rent/balance sweep to third-party destination
//   - DRN-005: StakeProgram::Authorize (stake withdrawer/staker hijack)
//   - DRN-006: Large native SOL drain (> 1 SOL transfer) or multi-transfer sweep
//   - DRN-007: Unverified / unknown custom program invocation or opaque v0 ALT lookup
//   - DRN-008: Live RPC simulation failure / runtime revert, AND (v1.4.0) SIMULATED_BALANCE_MISMATCH:
//              simulated pre/post balance loss materially exceeds the decoded instruction outflow (hidden CPI drain)

import { createHash } from "node:crypto";
import { decodeBase58, encodeBase58, isValidSolanaAddress } from "./base58.js";
import {
  fetchAddressLookupTableRpc,
  fetchOwnerTokenAccountsRpc,
  fetchParsedTransactionRpc,
  fetchPreSimulationAccounts,
  simulateTransactionRpc
} from "./rpc-client.js";
import { VERSION } from "./version.js";

export const KNOWN_PROGRAMS = Object.freeze({
  "11111111111111111111111111111111": { name: "System Program", trusted: true },
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA": { name: "SPL Token Program", trusted: true },
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb": { name: "SPL Token-2022 Program", trusted: true },
  "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL": { name: "Associated Token Program", trusted: true },
  "ComputeBudget111111111111111111111111111111": { name: "Compute Budget Program", trusted: true },
  "Stake11111111111111111111111111111111111111": { name: "Stake Program", trusted: true },
  "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr": { name: "SPL Memo v2", trusted: true },
  "Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo": { name: "SPL Memo v1", trusted: true },
  "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4": { name: "Jupiter Aggregator v6", trusted: true },
  "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8": { name: "Raydium AMM v4", trusted: true },
  "CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK": { name: "Raydium CLMM", trusted: true },
  "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc": { name: "Orca Whirlpool", trusted: true },
  "LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo": { name: "Meteora DLMM", trusted: true },
  "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P": { name: "Pump.fun Bonding Curve", trusted: false }
});

const TOKEN_2022_PROGRAM = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
const TOKEN_PROGRAMS = new Set([
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"
]);

const SYSTEM_PROGRAM = "11111111111111111111111111111111";
const STAKE_PROGRAM = "Stake11111111111111111111111111111111111111";
const ATOKEN_PROGRAM = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
const JUPITER_V6_PROGRAM = "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4";
const RAYDIUM_AMM_V4_PROGRAM = "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8";
const RAYDIUM_CLMM_PROGRAM = "CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK";
const ORCA_WHIRLPOOL_PROGRAM = "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc";
const METEORA_DLMM_PROGRAM = "LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo";

export const TRUSTED_DEX_PROGRAMS = new Set([
  JUPITER_V6_PROGRAM,
  RAYDIUM_AMM_V4_PROGRAM,
  RAYDIUM_CLMM_PROGRAM,
  ORCA_WHIRLPOOL_PROGRAM,
  METEORA_DLMM_PROGRAM
]);

const CREATE_ACCOUNT_SAFE_OWNERS = new Set([
  SYSTEM_PROGRAM,
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
  TOKEN_2022_PROGRAM,
  STAKE_PROGRAM,
  ATOKEN_PROGRAM
]);

const KNOWN_USD_STABLE_MINTS = new Set([
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", // USDC
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", // USDT
  "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo", // PYUSD
  "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH", // USDG
  "USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA",  // USDS
  "9zNQRsGLjNKwCUU5Gq5LR8beUCPzQMVMqKAi3SSZh54u"  // FDUSD
]);
const WSOL_MINT_ADDR = "So11111111111111111111111111111111111111112";
const DEFAULT_SOL_USD_PRICE = 150;
const HIGH_MAGNITUDE_RAW_TOKEN_UNITS = 10_000_000_000n; // >= 10^10 raw units (e.g. 10k USDC)
const SEEDED_SOL_WARN_LAMPORTS = 100_000_000n; // 0.1 SOL (R-15)

const JUP_SWAP_DISCS = new Set([
  "e517cb977ae3ad2a", // route
  "c1209b3341d69c81", // sharedAccountsRoute
  "d033ef977b2bed5c", // exactOutRoute
  "b0d169a89a7d453e"  // sharedAccountsExactOutRoute
]);
const CLMM_SWAP_DISCS = new Set(["f8c69e91e17587c8", "2b04ed0b1ac91e62", "c360ed6c44a2dbe6"]);
const METEORA_SWAP_DISCS = new Set(["f8c69e91e17587c8", "fa49652126cf4bb8", "38ade6d0ade49cce"]);
const LP_WITHDRAW_DISCS = new Set([
  "a026d06f685b2c01", // decreaseLiquidity
  "3a7fbc3e4f52c460", // decreaseLiquidityV2
  "7b86510031446262", // closePosition
  "5055d14818ce6e3c", // removeLiquidity
  "0a333d2370691855"  // removeAllLiquidity
]);

function hexSlice(bytes, n) {
  let out = "";
  const lim = Math.min(bytes.length, n);
  for (let i = 0; i < lim; i++) out += bytes[i].toString(16).padStart(2, "0");
  return out;
}

function estimateKnownTokenUsd(mint, amountBig, decimals) {
  if (!mint || amountBig <= 0n) return null;
  const d = Number.isInteger(decimals) && decimals >= 0 && decimals <= 18 ? decimals : null;
  if (KNOWN_USD_STABLE_MINTS.has(mint)) {
    const scale = 10 ** (d !== null ? d : 6);
    return Number(amountBig) / scale;
  }
  if (mint === WSOL_MINT_ADDR) {
    const scale = 10 ** (d !== null ? d : 9);
    return (Number(amountBig) / scale) * DEFAULT_SOL_USD_PRICE;
  }
  return null;
}

/**
 * v1.6.0 (R-12): Instruction-level decoder for all 5 trusted Solana DEX programs.
 * Never rubber-stamps opaque blobs just because a programId is allowlisted.
 */
const JUP_SHARED_DISCS = new Set(["c1209b3341d69c81", "b0d169a89a7d453e"]);
const JUP_EXACT_OUT_DISCS = new Set(["d033ef977b2bed5c", "b0d169a89a7d453e"]);
function isDustMinOut(inAmt, outAmt) {
  if (outAmt === 0n) return true;
  return inAmt >= 1_000_000n && outAmt <= 100n && (inAmt / outAmt) >= 100_000n;
}

export function decodeDexInstruction(programId, data, accounts = [], signers = new Set()) {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(0);
  const accts = Array.isArray(accounts) ? accounts : [];
  const signerSet = signers instanceof Set ? signers : new Set(Array.isArray(signers) ? signers : []);
  const progInfo = KNOWN_PROGRAMS[programId] || { name: shortAddr(programId), trusted: false };
  const hasSigner = signerSet.size === 0 || accts.some((a) => signerSet.has(a));
  const findings = [];

  if (programId === JUPITER_V6_PROGRAM) {
    const disc = bytes.length >= 8 ? hexSlice(bytes, 8) : "";
    const isShared = JUP_SHARED_DISCS.has(disc);
    const isExactOut = JUP_EXACT_OUT_DISCS.has(disc);
    const vecOff = isShared ? 9 : 8;
    const minLen = isShared ? 32 : 31;
    if (JUP_SWAP_DISCS.has(disc) && bytes.length >= minLen && accts.length >= 4) {
      const vecLen = readU32LE(bytes, vecOff);
      const tailOff = bytes.length - 19;
      if (vecLen >= 1 && vecLen <= 16 && vecOff + 4 + vecLen * 6 <= tailOff) {
        const tailA = readU64LE(bytes, tailOff);
        const tailB = readU64LE(bytes, tailOff + 8);
        const inAmount = isExactOut ? tailB : tailA;
        const minOut = isExactOut ? tailA : tailB;
        const slippageBps = bytes[tailOff + 16] | (bytes[tailOff + 17] << 8);
        if (!hasSigner) {
          findings.push({
            id: "DRN-009",
            severity: "CRITICAL",
            points: 60,
            title: "Jupiter Swap Authority Not a Signer",
            detail: `Decoded Jupiter v6 route lacks a transaction signer among its ${accts.length} accounts.`
          });
        }
        if (inAmount >= UNLIMITED_APPROVE_THRESHOLD || isDustMinOut(inAmount, minOut) || slippageBps >= 5000) {
          findings.push({
            id: "DRN-010",
            severity: "CRITICAL",
            points: 60,
            title: `Unbounded Jupiter Swap Slippage (in=${inAmount.toString()}, minOut=${minOut.toString()}, slippage=${slippageBps} bps)`,
            detail: `Jupiter v6 ${isExactOut ? "exact-out " : ""}swap specifies zero/dust minimum output, extreme input magnitude, or >=50% slippage (${slippageBps} bps), allowing sandwich/drain extraction.`
          });
        } else if (slippageBps > 500) {
          findings.push({
            id: "DRN-010",
            severity: "HIGH",
            points: 35,
            title: `High Jupiter Swap Slippage (${slippageBps} bps)`,
            detail: `Jupiter v6 swap allows ${slippageBps} bps (>5%) slippage on inAmount=${inAmount.toString()}.`
          });
        }
        return {
          decoded: true,
          opaque: false,
          action: isExactOut ? "Jupiter::ExactOutRoute" : "Jupiter::Route",
          detail: `Jupiter v6 swap in=${inAmount.toString()} minOut=${minOut.toString()} slippage=${slippageBps}bps (${vecLen} hop(s))`,
          inAmountRaw: inAmount.toString(),
          minOutRaw: minOut.toString(),
          slippageBps,
          findings
        };
      }
    }
    findings.push({
      id: "DRN-007",
      severity: "HIGH",
      points: 35,
      title: `Opaque / Undecoded Trusted DEX Instruction (${progInfo.name})`,
      detail: `Trusted program ${progInfo.name} received undecodable or truncated payload (${bytes.length}B, ${accts.length} accts, disc=${disc || "none"}) — fail-closed.`
    });
    return { decoded: false, opaque: true, reason: "undecodable_jupiter_route", action: "Jupiter::OpaqueInstruction", detail: findings[0].detail, findings };
  }

  if (programId === RAYDIUM_AMM_V4_PROGRAM) {
    const op = bytes.length >= 1 ? bytes[0] : -1;
    if ((op === 9 || op === 11) && bytes.length >= 17) {
      const a1 = readU64LE(bytes, 1);
      const a2 = readU64LE(bytes, 9);
      const unbounded = a1 >= UNLIMITED_APPROVE_THRESHOLD || isDustMinOut(a1, a2);
      if (unbounded) {
        findings.push({
          id: "DRN-010",
          severity: "CRITICAL",
          points: 60,
          title: `Unbounded Raydium AMM v4 Swap (amount=${a1.toString()}, minOut=${a2.toString()})`,
          detail: `Raydium AMM v4 op=${op} sets zero/dust output floor or max-like input amount, exposing full wallet balance to zero-return drain.`
        });
      }
      if (accts.length < 17) {
        findings.push({
          id: "DRN-007",
          severity: "HIGH",
          points: 35,
          title: `Opaque / Truncated Raydium AMM v4 Account Layout (${accts.length} < 17)`,
          detail: `Raydium AMM v4 swap carries only ${accts.length} accounts (expected >=17) — fail-closed.`
        });
        return { decoded: false, opaque: true, reason: "truncated_raydium_accounts", action: "RaydiumAMM::OpaqueSwap", detail: findings[0].detail, findings };
      }
      if (!hasSigner) {
        findings.push({
          id: "DRN-009",
          severity: "CRITICAL",
          points: 60,
          title: "Raydium AMM Swap Authority Not a Signer",
          detail: `Decoded Raydium AMM v4 swap lacks a signer account.`
        });
      }
      return {
        decoded: true,
        opaque: false,
        action: op === 9 ? "RaydiumAMM::SwapBaseIn" : "RaydiumAMM::SwapBaseOut",
        detail: `Raydium AMM v4 op=${op} in=${a1.toString()} minOut=${a2.toString()}`,
        inAmountRaw: a1.toString(),
        minOutRaw: a2.toString(),
        slippageBps: null,
        findings
      };
    }
    if (op === 4) {
      findings.push({
        id: "DRN-013",
        severity: hasSigner ? "HIGH" : "CRITICAL",
        points: hasSigner ? 35 : 60,
        title: "Raydium AMM LP Withdrawal",
        detail: `Raydium AMM v4 withdraw LP instruction (${bytes.length}B, ${accts.length} accts). Verify LP destination before signing.`
      });
      return { decoded: true, opaque: false, action: "RaydiumAMM::WithdrawLP", detail: findings[0].detail, findings };
    }
    findings.push({
      id: "DRN-007",
      severity: "HIGH",
      points: 35,
      title: `Opaque / Undecoded Trusted DEX Instruction (${progInfo.name})`,
      detail: `Trusted program ${progInfo.name} received unrecognized opcode ${op} (${bytes.length}B, ${accts.length} accts) — fail-closed.`
    });
    return { decoded: false, opaque: true, reason: "undecodable_raydium_amm", action: "RaydiumAMM::OpaqueInstruction", detail: findings[0].detail, findings };
  }

  // Raydium CLMM, Orca Whirlpool, Meteora DLMM (Anchor 8-byte discriminators)
  const disc = bytes.length >= 8 ? hexSlice(bytes, 8) : "";
  if (LP_WITHDRAW_DISCS.has(disc)) {
    findings.push({
      id: "DRN-013",
      severity: hasSigner ? "HIGH" : "CRITICAL",
      points: hasSigner ? 35 : 60,
      title: `DEX Liquidity Removal / Position Close (${progInfo.name})`,
      detail: `${progInfo.name} liquidity withdrawal or position close (disc=${disc}, ${accts.length} accts). Verify proceeds destination before signing.`
    });
    return { decoded: true, opaque: false, action: `${progInfo.name.replace(/\s+/g, "")}::WithdrawOrClosePosition`, detail: findings[0].detail, findings };
  }
  const isMeteora = programId === METEORA_DLMM_PROGRAM;
  const isOrcaTwoHop = disc === "c360ed6c44a2dbe6";
  const isSwapDisc = isMeteora
    ? METEORA_SWAP_DISCS.has(disc)
    : isOrcaTwoHop
      ? programId === ORCA_WHIRLPOOL_PROGRAM
      : CLMM_SWAP_DISCS.has(disc);
  const minBytes = isMeteora ? 24 : isOrcaTwoHop ? 59 : 41;
  const minAccts = isMeteora ? 14 : 10;
  const flagOff = isOrcaTwoHop ? 24 : 40;
  if (isSwapDisc && bytes.length >= minBytes && accts.length >= minAccts) {
    const badBoolFlag = !isMeteora && (bytes[flagOff] > 1 || (isOrcaTwoHop && (bytes[25] > 1 || bytes[26] > 1)));
    if (badBoolFlag) {
      findings.push({
        id: "DRN-007",
        severity: "HIGH",
        points: 35,
        title: `Opaque / Malformed ${progInfo.name} Swap Flag`,
        detail: `${progInfo.name} swap carries non-boolean direction/input flag byte (${bytes[flagOff]}) — fail-closed.`
      });
      return { decoded: false, opaque: true, reason: "malformed_clmm_flag", action: `${progInfo.name.replace(/\s+/g, "")}::OpaqueInstruction`, detail: findings[0].detail, findings };
    }
    const a1 = readU64LE(bytes, 8);
    const a2 = readU64LE(bytes, 16);
    const isExactIn = isMeteora ? true : bytes[flagOff] === 1;
    const inAmt = isExactIn ? a1 : a2;
    const minOut = isExactIn ? a2 : a1;
    if (!hasSigner) {
      findings.push({
        id: "DRN-009",
        severity: "CRITICAL",
        points: 60,
        title: `${progInfo.name} Swap Authority Not a Signer`,
        detail: `Decoded ${progInfo.name} swap lacks a transaction signer.`
      });
    }
    if (inAmt >= UNLIMITED_APPROVE_THRESHOLD || isDustMinOut(inAmt, minOut)) {
      findings.push({
        id: "DRN-010",
        severity: "CRITICAL",
        points: 60,
        title: `Unbounded ${progInfo.name} Swap (in=${inAmt.toString()}, minOut=${minOut.toString()})`,
        detail: `${progInfo.name} ${isExactIn ? "exact-in" : "exact-out"} swap sets zero/dust output threshold or max-like input amount.`
      });
    }
    return {
      decoded: true,
      opaque: false,
      action: `${progInfo.name.replace(/\s+/g, "")}::Swap`,
      detail: `${progInfo.name} swap in=${inAmt.toString()} minOut=${minOut.toString()}`,
      inAmountRaw: inAmt.toString(),
      minOutRaw: minOut.toString(),
      slippageBps: null,
      findings
    };
  }
  findings.push({
    id: "DRN-007",
    severity: "HIGH",
    points: 35,
    title: `Opaque / Undecoded Trusted DEX Instruction (${progInfo.name})`,
    detail: `Trusted DEX ${progInfo.name} received undecodable or truncated payload (${bytes.length}B, ${accts.length} accts, disc=${disc || "none"}) — fail-closed.`
  });
  return { decoded: false, opaque: true, reason: "undecodable_dex_instruction", action: `${progInfo.name.replace(/\s+/g, "")}::OpaqueInstruction`, detail: findings[0].detail, findings };
}

const AUTHORITY_TYPES = Object.freeze({
  0: "MintTokens",
  1: "FreezeAccount",
  2: "AccountOwner",
  3: "CloseAccount"
});

const UNLIMITED_APPROVE_THRESHOLD = 1_000_000_000_000_000n; // >= 10^15 raw units
const LARGE_SOL_LAMPORTS = 1_000_000_000n; // 1 SOL
const COMPUTE_BUDGET_PROGRAM = "ComputeBudget111111111111111111111111111111";
const LAMPORTS_PER_SIGNATURE = 5000n;
const DEFAULT_CU_PER_INSTRUCTION = 200_000n;
const MAX_CU_PER_TX = 1_400_000n;

/** v1.4.0 — DRN-008 balance-delta materiality: rent for a few new accounts (0.01 SOL) on top of exact fees. */
export const SIM_DELTA_TOLERANCE_LAMPORTS = 10_000_000n;

function lamportsToSolNumber(lamports) {
  const big = BigInt(lamports);
  const neg = big < 0n;
  const abs = neg ? -big : big;
  const whole = abs / 1_000_000_000n;
  const frac = abs % 1_000_000_000n;
  const n = Number(whole) + Number(frac) / 1e9;
  return neg ? -n : n;
}

/**
 * v1.4.0 — Structured, exact (BigInt-string) outflow summary decoded purely from wire instructions.
 * This is what the Agent Policy Gate enforces limits against, and what DRN-008 compares to simulation.
 */
export function extractDecodedOutflow(decoded) {
  const keys = decoded?.accountKeys || [];
  const numSigners = Number(decoded?.header?.numRequiredSignatures || 1);
  const signers = new Set(keys.slice(0, Math.max(1, numSigners)));
  const feePayer = decoded?.feePayer || keys[0] || null;
  let solOut = 0n;
  let cuLimit = null;
  let cuPriceMicro = null;
  let nonBudgetIx = 0;
  const solTransfers = [];
  const tokenTransfers = [];
  const unknownPrograms = [];
  const opaqueDexInstructions = [];
  const decodedDexSwaps = [];
  const programs = [];
  const unparsedSystemOpcodes = [];
  let unresolvedAltRefs = 0;
  const KNOWN_SYSTEM_OPCODES = new Set([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);

  for (const ix of decoded?.instructions || []) {
    const data = ix.data instanceof Uint8Array ? ix.data : new Uint8Array(0);
    const info = KNOWN_PROGRAMS[ix.programId];
    if (!programs.includes(ix.programId)) programs.push(ix.programId);
    if (!(info && info.trusted) && !unknownPrograms.includes(ix.programId)) unknownPrograms.push(ix.programId);
    if (ix.programId !== COMPUTE_BUDGET_PROGRAM) nonBudgetIx += 1;
    if (String(ix.programId || "").startsWith("ALT_INDEX_") || (ix.accounts || []).some((a) => String(a || "").startsWith("ALT_INDEX_"))) {
      unresolvedAltRefs += 1;
    }
    if (TRUSTED_DEX_PROGRAMS.has(ix.programId)) {
      const dexDec = decodeDexInstruction(ix.programId, data, ix.accounts || [], signers);
      if (dexDec.opaque) {
        opaqueDexInstructions.push({ index: ix.index, programId: ix.programId, reason: dexDec.reason || "opaque" });
      } else if (dexDec.decoded && dexDec.inAmountRaw !== undefined) {
        decodedDexSwaps.push({
          index: ix.index,
          programId: ix.programId,
          action: dexDec.action,
          inAmountRaw: dexDec.inAmountRaw,
          minOutRaw: dexDec.minOutRaw,
          slippageBps: dexDec.slippageBps ?? null
        });
      }
    }

    if (ix.programId === COMPUTE_BUDGET_PROGRAM && data.length >= 1) {
      if (data[0] === 2 && data.length >= 5) cuLimit = BigInt(readU32LE(data, 1));
      else if (data[0] === 3 && data.length >= 9) cuPriceMicro = readU64LE(data, 1);
    } else if (ix.programId === SYSTEM_PROGRAM) {
      if (data.length < 4) {
        unparsedSystemOpcodes.push("truncated");
      } else {
        const disc = readU32LE(data, 0);
        if (disc === 2 && data.length >= 12) {
          // v1.4.2 NR-01 fix: count EVERY signer debit to a distinct destination even if destination co-signs!
          const lamports = readU64LE(data, 4);
          const from = ix.accounts[0] || null;
          const to = ix.accounts[1] || null;
          const counted = Boolean(signers.has(from) && to && from !== to);
          if (counted) solOut += lamports;
          solTransfers.push({ kind: "System::Transfer", from, to, lamports: lamports.toString(), countedAsOutflow: counted });
        } else if (disc === 0 && data.length >= 52) {
          // CreateAccount always funds a new account (which normally co-signs!) — count unconditionally when from !== to
          const lamports = readU64LE(data, 4);
          const from = ix.accounts[0] || null;
          const to = ix.accounts[1] || null;
          const counted = Boolean(from && to && from !== to);
          if (counted) solOut += lamports;
          solTransfers.push({ kind: "System::CreateAccount", from, to, lamports: lamports.toString(), countedAsOutflow: counted });
        } else if (disc === 3) {
          // CreateAccountWithSeed: [disc u32 @0][base 32B @4][seedLen u64 @36][seed bytes][lamports u64][space u64][owner 32B]
          let parsed = false;
          if (data.length >= 44) {
            const seedLenBig = readU64LE(data, 36);
            if (seedLenBig <= 64n) {
              const lamOff = 44 + Number(seedLenBig);
              if (data.length >= lamOff + 8) {
                const lamports = readU64LE(data, lamOff);
                const from = ix.accounts[0] || null;
                const to = ix.accounts[1] || null;
                const counted = Boolean(from && to && from !== to);
                if (counted) solOut += lamports;
                solTransfers.push({ kind: "System::CreateAccountWithSeed", from, to, lamports: lamports.toString(), countedAsOutflow: counted });
                parsed = true;
              }
            }
          }
          if (!parsed) unparsedSystemOpcodes.push(3);
        } else if (disc === 5 && data.length >= 12) {
          // WithdrawNonceAccount: [disc u32 @0][lamports u64 @4], accounts: [0]=nonce, [1]=recipient, [4]=authority
          const lamports = readU64LE(data, 4);
          const from = ix.accounts[0] || null;
          const to = ix.accounts[1] || null;
          const counted = Boolean(to && from !== to);
          if (counted) solOut += lamports;
          solTransfers.push({ kind: "System::WithdrawNonceAccount", from, to, lamports: lamports.toString(), countedAsOutflow: counted });
        } else if (disc === 11 && data.length >= 12) {
          // TransferWithSeed: [disc u32 @0][lamports u64 @4], accounts: [0]=from, [1]=base, [2]=to
          const lamports = readU64LE(data, 4);
          const from = ix.accounts[0] || null;
          const to = ix.accounts[2] || ix.accounts[1] || null;
          const counted = Boolean(to && from !== to);
          if (counted) solOut += lamports;
          solTransfers.push({ kind: "System::TransferWithSeed", from, to, lamports: lamports.toString(), countedAsOutflow: counted });
        } else if (
          !KNOWN_SYSTEM_OPCODES.has(disc) ||
          (disc === 0 && data.length < 52) ||
          ((disc === 1 || disc === 6 || disc === 7) && data.length < 36) ||
          ((disc === 2 || disc === 5 || disc === 11) && data.length < 12)
        ) {
          unparsedSystemOpcodes.push(disc);
        }
      }
    } else if (ix.programId === STAKE_PROGRAM && data.length >= 4) {
      const disc = readU32LE(data, 0);
      if ((disc === 4 || disc === 3 || disc === 16 || disc === 17) && data.length >= 12) {
        const lamports = readU64LE(data, 4);
        const from = ix.accounts[0] || null;
        const to = ix.accounts[1] || null;
        const counted = Boolean(to && from !== to);
        if (counted) solOut += lamports;
        const kindMap = { 3: "Stake::Split", 4: "Stake::Withdraw", 16: "Stake::MoveStake", 17: "Stake::MoveLamports" };
        solTransfers.push({ kind: kindMap[disc], from, to, lamports: lamports.toString(), countedAsOutflow: counted });
      }
    } else if (TOKEN_PROGRAMS.has(ix.programId) && data.length >= 9 && (data[0] === 3 || data[0] === 12)) {
      const checked = data[0] === 12;
      const amount = readU64LE(data, 1);
      tokenTransfers.push({
        kind: checked ? "TransferChecked" : "Transfer",
        source: ix.accounts[0] || null,
        mint: checked ? ix.accounts[1] || null : null,
        destination: ix.accounts[checked ? 2 : 1] || null,
        authority: ix.accounts[checked ? 3 : 2] || null,
        amountRaw: amount.toString(),
        decimals: checked && data.length >= 10 ? data[9] : null
      });
    } else if (ix.programId === TOKEN_2022_PROGRAM && data.length >= 19 && data[0] === 26 && data[1] === 1) {
      const amount = readU64LE(data, 2);
      tokenTransfers.push({
        kind: "TransferCheckedWithFee",
        source: ix.accounts[0] || null,
        mint: ix.accounts[1] || null,
        destination: ix.accounts[2] || null,
        authority: ix.accounts[3] || null,
        amountRaw: amount.toString(),
        decimals: data[10]
      });
    } else if (ix.programId === TOKEN_2022_PROGRAM && data.length >= 2 && data[0] === 26 && (data[1] === 2 || data[1] === 3)) {
      tokenTransfers.push({
        kind: data[1] === 2 ? "WithdrawWithheldTokensFromMint" : "WithdrawWithheldTokensFromAccounts",
        source: ix.accounts[0] || null,
        mint: ix.accounts[0] || null,
        destination: ix.accounts[1] || null,
        authority: ix.accounts[2] || null,
        amountRaw: "0",
        decimals: null
      });
    } else if (ix.programId === TOKEN_2022_PROGRAM && data.length >= 1 && data[0] === 38) {
      tokenTransfers.push({
        kind: "WithdrawExcessLamports",
        source: ix.accounts[0] || null,
        mint: null,
        destination: ix.accounts[1] || null,
        authority: ix.accounts[2] || null,
        amountRaw: "0",
        decimals: null
      });
    } else if (ix.programId === TOKEN_2022_PROGRAM && data.length >= 2 && (data[0] === 27 || data[0] === 37 || data[0] === 42)) {
      tokenTransfers.push({
        kind: `Token2022::ConfidentialExt(${data[0]}/${data[1]})`,
        source: ix.accounts[0] || null,
        mint: ix.accounts[1] || null,
        destination: ix.accounts[2] || ix.accounts[1] || null,
        authority: ix.accounts[3] || null,
        amountRaw: "0",
        decimals: null
      });
    }
  }

  const effectiveCuLimit = cuLimit !== null ? cuLimit : (() => {
    const d = DEFAULT_CU_PER_INSTRUCTION * BigInt(Math.max(1, nonBudgetIx));
    return d > MAX_CU_PER_TX ? MAX_CU_PER_TX : d;
  })();
  const priorityFee = cuPriceMicro !== null ? (cuPriceMicro * effectiveCuLimit + 999_999n) / 1_000_000n : 0n;
  const signatureFee = LAMPORTS_PER_SIGNATURE * BigInt(Math.max(1, numSigners));
  const recipients = [];
  for (const t of solTransfers) if (t.countedAsOutflow && t.to && !recipients.includes(t.to)) recipients.push(t.to);
  for (const t of tokenTransfers) if (t.destination && !recipients.includes(t.destination)) recipients.push(t.destination);

  return {
    feePayer,
    solOutLamports: solOut.toString(),
    solOutSol: lamportsToSolNumber(solOut),
    solTransfers,
    tokenTransfers,
    recipients,
    computeUnitLimit: cuLimit !== null ? Number(cuLimit) : null,
    computeUnitPriceMicroLamports: cuPriceMicro !== null ? cuPriceMicro.toString() : null,
    priorityFeeLamports: priorityFee.toString(),
    signatureFeeLamports: signatureFee.toString(),
    unknownPrograms,
    opaqueDexInstructions,
    decodedDexSwaps,
    unresolvedAltRefs,
    programs,
    unparsedSystemOpcodes
  };
}

/** Read the u64 token amount (offset 64) out of a base64 SPL Token / Token-2022 token account, or null. */
export function decodeTokenAmountFromAccountData(base64Data) {
  if (typeof base64Data !== "string" || !base64Data) return null;
  const buf = Buffer.from(base64Data, "base64");
  if (buf.length < 72) return null;
  return buf.readBigUInt64LE(64).toString();
}

function accountRowsToState(rows) {
  const lamportsByAddress = {};
  const tokenAmountByAddress = {};
  for (const r of rows || []) {
    if (!r || !r.address) continue;
    lamportsByAddress[r.address] = String(r.lamports ?? 0);
    const data = Array.isArray(r.data) ? r.data[0] : r.data;
    if (r.owner && TOKEN_PROGRAMS.has(r.owner)) {
      const amt = decodeTokenAmountFromAccountData(data);
      if (amt !== null) tokenAmountByAddress[r.address] = amt;
    }
    if (r.tokenAmountRaw !== undefined && r.tokenAmountRaw !== null) tokenAmountByAddress[r.address] = String(r.tokenAmountRaw);
  }
  return { lamportsByAddress, tokenAmountByAddress };
}

/**
 * v1.4.0 — DRN-008 core: compare decoded expected SOL/token outflow vs simulated pre/post balance deltas.
 * Pure + deterministic (all math in BigInt, all outputs strings/numbers). `pre` / `post` are
 * `{ lamportsByAddress: { [addr]: string }, tokenAmountByAddress: { [addr]: string } }`.
 */
export function evaluateSimulatedBalanceDelta({ decodedOutflow, pre, post, toleranceLamports = SIM_DELTA_TOLERANCE_LAMPORTS } = {}) {
  const feePayer = decodedOutflow?.feePayer || null;
  const preLam = pre?.lamportsByAddress?.[feePayer];
  const postLam = post?.lamportsByAddress?.[feePayer];
  if (!feePayer || preLam === undefined || postLam === undefined) {
    return { evaluated: false, reason: "fee_payer_pre_or_post_balance_unavailable", mismatch: false, tokenMismatches: [] };
  }
  const preBig = BigInt(preLam);
  const postBig = BigInt(postLam);
  const decodedSol = BigInt(decodedOutflow.solOutLamports || "0");
  const fees = BigInt(decodedOutflow.signatureFeeLamports || "5000") + BigInt(decodedOutflow.priorityFeeLamports || "0");
  const tol = BigInt(toleranceLamports);
  const simulatedLoss = preBig - postBig; // > 0 means the fee payer lost SOL
  const unexplained = simulatedLoss - decodedSol - fees;
  const solMismatch = unexplained > tol;

  const tokenMismatches = [];
  const decodedBySource = new Map();
  for (const t of decodedOutflow.tokenTransfers || []) {
    if (!t.source) continue;
    decodedBySource.set(t.source, (decodedBySource.get(t.source) || 0n) + BigInt(t.amountRaw || "0"));
  }
  for (const [addr, preAmt] of Object.entries(pre?.tokenAmountByAddress || {})) {
    const postAmt = post?.tokenAmountByAddress?.[addr];
    if (postAmt === undefined) continue;
    const loss = BigInt(preAmt) - BigInt(postAmt);
    const decodedTok = decodedBySource.get(addr) || 0n;
    if (loss > decodedTok) {
      tokenMismatches.push({
        account: addr,
        decodedOutRaw: decodedTok.toString(),
        simulatedOutRaw: loss.toString(),
        unexplainedRaw: (loss - decodedTok).toString()
      });
    }
  }

  const mismatch = solMismatch || tokenMismatches.length > 0;
  const decodedSolNum = lamportsToSolNumber(decodedSol);
  const deltaSolNum = lamportsToSolNumber(postBig - preBig);
  return {
    evaluated: true,
    feePayer,
    preLamports: preBig.toString(),
    postLamports: postBig.toString(),
    decodedSolOutLamports: decodedSol.toString(),
    feeLamports: fees.toString(),
    toleranceLamports: tol.toString(),
    simulatedSolDeltaLamports: (postBig - preBig).toString(),
    unexplainedSolLossLamports: (unexplained > 0n ? unexplained : 0n).toString(),
    decodedSolOut: decodedSolNum,
    simulatedSolDelta: deltaSolNum,
    tokenMismatches,
    mismatch,
    summary: `Decoded: ${decodedSolNum.toFixed(2)} SOL vs Simulated Post-Balance Delta: ${deltaSolNum.toFixed(2)} SOL${mismatch ? " -> DRN-008 BLOCK" : " -> within fee + rent tolerance"}`
  };
}

function balanceMismatchFinding(delta) {
  const tokenNote = delta.tokenMismatches.length > 0
    ? ` ${delta.tokenMismatches.length} token account(s) lose more raw units than any decoded transfer authorizes.`
    : "";
  return {
    id: "DRN-008",
    code: "SIMULATED_BALANCE_MISMATCH",
    severity: "CRITICAL",
    points: 60,
    title: "Simulated Balance Mismatch (Hidden CPI Outflow)",
    detail: `${delta.summary}. Simulation drains ${lamportsToSolNumber(delta.unexplainedSolLossLamports).toFixed(4)} SOL that no decoded top-level instruction accounts for (beyond fees + ${lamportsToSolNumber(delta.toleranceLamports).toFixed(2)} SOL rent tolerance).${tokenNote}`
  };
}

/**
 * v1.4.0 — Deterministic OFFLINE simulateTransaction-shaped fixture for the "hidden CPI drain" scenario
 * (Judge Replay #12 / `solscope tx hidden-cpi --mock`). It is a synthetic fixture, never a live RPC response.
 */
export const HIDDEN_CPI_SIM_FIXTURE = Object.freeze({
  label: "offline-fixture:hidden-cpi-balance-delta",
  pre: [{ address: "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU", lamports: 10_000_000_000, owner: "11111111111111111111111111111111", data: "" }],
  value: {
    err: null,
    unitsConsumed: 48211,
    logs: [
      "Program 11111111111111111111111111111111 invoke [1]",
      "Program 11111111111111111111111111111111 success",
      "Program JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4 invoke [1]",
      "Program 11111111111111111111111111111111 invoke [2]",
      "Program 11111111111111111111111111111111 success",
      "Program JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4 success"
    ],
    accounts: [{ lamports: 5_750_000_000, owner: "11111111111111111111111111111111", data: ["", "base64"], executable: false, rentEpoch: 0 }],
    innerInstructions: [
      {
        index: 1,
        instructions: [
          {
            program: "system",
            programId: "11111111111111111111111111111111",
            parsed: {
              type: "transfer",
              info: {
                source: "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU",
                destination: "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin",
                lamports: 4_239_995_000
              }
            }
          }
        ]
      }
    ]
  }
});

function readCompactU16(buf, offset) {
  let val = 0;
  let shift = 0;
  let pos = offset;
  for (let i = 0; i < 3; i++) {
    if (pos >= buf.length) throw new Error("Truncated compact-u16 in Solana transaction");
    const b = buf[pos++];
    if (i > 0 && b === 0) throw new Error("Non-canonical compact-u16 encoding (zero continuation byte)");
    if (i === 2 && ((b & 0x80) !== 0 || b > 3)) throw new Error("Invalid compact-u16 encoding (exceeds u16 range)");
    val |= (b & 0x7f) << shift;
    if ((b & 0x80) === 0) return { value: val, offset: pos };
    shift += 7;
  }
  throw new Error("Invalid compact-u16 encoding");
}

function writeCompactU16(val) {
  const out = [];
  let rem = val;
  while (true) {
    let elem = rem & 0x7f;
    rem >>= 7;
    if (rem === 0) {
      out.push(elem);
      break;
    }
    out.push(elem | 0x80);
  }
  return Uint8Array.from(out);
}

function readU32LE(bytes, offset) {
  return (
    (bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24)) >>> 0
  );
}

function readU64LE(bytes, offset) {
  let v = 0n;
  for (let i = 0; i < 8; i++) {
    v |= BigInt(bytes[offset + i]) << BigInt(i * 8);
  }
  return v;
}

function shortAddr(a) {
  const s = String(a || "");
  return s.length > 12 ? `${s.slice(0, 6)}...${s.slice(-4)}` : s;
}

/**
 * Decode raw Solana Legacy OR Versioned (v0) transaction bytes without external libraries.
 */
export function decodeSolanaTransactionBytes(inputBytes) {
  const buf = inputBytes instanceof Uint8Array ? inputBytes : Uint8Array.from(inputBytes);
  if (buf.length < 70) throw new Error(`Transaction too short (${buf.length} bytes)`);

  let pos = 0;
  const sigCountRes = readCompactU16(buf, pos);
  const sigCount = sigCountRes.value;
  pos = sigCountRes.offset;
  if (sigCount < 1 || sigCount > 64 || pos + sigCount * 64 >= buf.length) {
    throw new Error(`Invalid signature count (${sigCount}) for ${buf.length}-byte transaction`);
  }

  const signatures = [];
  for (let i = 0; i < sigCount; i++) {
    signatures.push(encodeBase58(buf.subarray(pos, pos + 64)));
    pos += 64;
  }

  // Check Versioned (v0) prefix byte (MSB set: 0x80 = v0; reject unsupported v1+ fail-closed!)
  let version = "legacy";
  if ((buf[pos] & 0x80) !== 0) {
    const verNum = buf[pos] & 0x7f;
    version = `v${verNum}`;
    pos += 1;
    if (verNum > 0) {
      return {
        version,
        unsupportedVersion: verNum,
        signatures,
        header: { numRequiredSignatures: 0, numReadonlySignedAccounts: 0, numReadonlyUnsignedAccounts: 0 },
        accountKeys: [],
        feePayer: null,
        recentBlockhash: null,
        instructions: [],
        addressTableLookups: [],
        byteLength: buf.length
      };
    }
  }

  if (pos + 3 > buf.length) throw new Error("Truncated message header");
  const header = {
    numRequiredSignatures: buf[pos],
    numReadonlySignedAccounts: buf[pos + 1],
    numReadonlyUnsignedAccounts: buf[pos + 2]
  };
  pos += 3;

  const keyCountRes = readCompactU16(buf, pos);
  const keyCount = keyCountRes.value;
  pos = keyCountRes.offset;
  if (keyCount < 1 || keyCount > 128 || pos + keyCount * 32 + 32 > buf.length) {
    throw new Error(`Invalid static account key count (${keyCount})`);
  }
  if (header.numRequiredSignatures < 1 || header.numRequiredSignatures !== sigCount || header.numRequiredSignatures > keyCount) {
    throw new Error(`Invalid header.numRequiredSignatures (${header.numRequiredSignatures}) vs sigCount (${sigCount}) / keyCount (${keyCount})`);
  }

  const accountKeys = [];
  for (let i = 0; i < keyCount; i++) {
    accountKeys.push(encodeBase58(buf.subarray(pos, pos + 32)));
    pos += 32;
  }

  const recentBlockhash = encodeBase58(buf.subarray(pos, pos + 32));
  pos += 32;

  const ixCountRes = readCompactU16(buf, pos);
  const ixCount = ixCountRes.value;
  pos = ixCountRes.offset;
  if (ixCount < 1 || ixCount > 64) throw new Error(`Invalid instruction count (${ixCount})`);

  const instructions = [];
  for (let i = 0; i < ixCount; i++) {
    if (pos >= buf.length) throw new Error(`Truncated instruction #${i}`);
    const programIdIndex = buf[pos++];
    const accCountRes = readCompactU16(buf, pos);
    const accCount = accCountRes.value;
    pos = accCountRes.offset;
    if (pos + accCount > buf.length) throw new Error(`Truncated account indices in instruction #${i}`);
    const accountIndices = Array.from(buf.subarray(pos, pos + accCount));
    pos += accCount;

    const dataLenRes = readCompactU16(buf, pos);
    const dataLen = dataLenRes.value;
    pos = dataLenRes.offset;
    if (pos + dataLen > buf.length) throw new Error(`Truncated data in instruction #${i}`);
    const data = Uint8Array.from(buf.subarray(pos, pos + dataLen));
    pos += dataLen;

    const programId = accountKeys[programIdIndex] || `ALT_INDEX_${programIdIndex}`;
    const accounts = accountIndices.map((idx) => accountKeys[idx] || `ALT_INDEX_${idx}`);
    instructions.push({ index: i, programIdIndex, programId, accountIndices, accounts, data });
  }

  const addressTableLookups = [];
  if (version !== "legacy") {
    if (pos >= buf.length) throw new Error("Missing mandatory v0 addressTableLookups compact-u16 count");
    const lutCountRes = readCompactU16(buf, pos);
    const lutCount = lutCountRes.value;
    pos = lutCountRes.offset;
    for (let i = 0; i < lutCount; i++) {
      if (pos + 32 > buf.length) throw new Error("Truncated ALT account key");
      const tableKey = encodeBase58(buf.subarray(pos, pos + 32));
      pos += 32;
      const wRes = readCompactU16(buf, pos);
      pos = wRes.offset;
      if (pos + wRes.value > buf.length) throw new Error("Truncated ALT writableIndexes");
      const writableIndexes = Array.from(buf.subarray(pos, pos + wRes.value));
      pos += wRes.value;
      const rRes = readCompactU16(buf, pos);
      pos = rRes.offset;
      if (pos + rRes.value > buf.length) throw new Error("Truncated ALT readonlyIndexes");
      const readonlyIndexes = Array.from(buf.subarray(pos, pos + rRes.value));
      pos += rRes.value;
      addressTableLookups.push({ tableKey, writableIndexes, readonlyIndexes });
    }
  }

  if (pos !== buf.length) {
    throw new Error(`Trailing garbage bytes (${buf.length - pos}B unparsed)`);
  }
  return {
    byteLength: buf.length,
    version,
    feePayer: accountKeys[0] || null,
    signatures,
    header,
    accountKeys,
    recentBlockhash,
    instructions,
    addressTableLookups
  };
}

/**
 * Decode a single compiled instruction into human-readable action & drainer risk findings.
 */
function analyzeCompiledInstruction(ix, feePayer, signers = new Set()) {
  const progInfo = KNOWN_PROGRAMS[ix.programId] || { name: `Unknown (${shortAddr(ix.programId)})`, trusted: false };
  const data = ix.data instanceof Uint8Array ? ix.data : new Uint8Array(0);
  const findings = [];
  let action = "Invoke";
  let detail = `${progInfo.name} (${data.length}B data, ${ix.accounts.length} accts)`;

  // 1. System Program (4-byte little-endian instruction enum)
  if (ix.programId === SYSTEM_PROGRAM && data.length < 4) {
    action = "System::TruncatedInstruction";
    detail = `Truncated System Program payload (${data.length}B < 4B) — fail-closed review required`;
    findings.push({ id: "DRN-006", severity: "HIGH", points: 35, title: "Truncated System Program Instruction", detail });
  } else if (ix.programId === SYSTEM_PROGRAM && data.length >= 4) {
    const disc = readU32LE(data, 0);
    if (disc === 0 && data.length >= 52) {
      const lamports = readU64LE(data, 4);
      const sol = Number(lamports) / 1e9;
      const space = readU64LE(data, 12);
      const owner = encodeBase58(data.subarray(20, 52));
      action = "System::CreateAccount";
      detail = `Fund new account ${shortAddr(ix.accounts[1])} with ${sol.toFixed(4)} SOL (space=${space.toString()}B, owner=${shortAddr(owner)})`;
      if (lamports >= 500_000_000n) {
        findings.push({ id: "DRN-006", severity: lamports >= 2_000_000_000n ? "CRITICAL" : "HIGH", points: lamports >= 2_000_000_000n ? 60 : 35, title: `Large SOL Outflow via CreateAccount (${sol.toFixed(2)} SOL)`, detail });
      }
      if (!CREATE_ACCOUNT_SAFE_OWNERS.has(owner)) {
        findings.push({ id: "DRN-002", severity: "HIGH", points: 35, title: "CreateAccount Owned by Non-System/Token Program", detail: `Creates funded account ${shortAddr(ix.accounts[1])} assigned to program ${shortAddr(owner)} outside safe system/token owners.` });
      }
    } else if (disc === 3 && data.length >= 44) {
      action = "System::CreateAccountWithSeed";
      detail = `CreateAccountWithSeed ${shortAddr(ix.accounts[0])} -> ${shortAddr(ix.accounts[1])}`;
      findings.push({ id: "DRN-006", severity: "HIGH", points: 35, title: "System::CreateAccountWithSeed SOL Outflow", detail });
    } else if (disc === 4) {
      action = "System::AdvanceNonceAccount";
      detail = `Durable nonce advance on ${shortAddr(ix.accounts[0] || "unknown")} — signature never expires via blockhash timeout`;
      findings.push({ id: "DRN-002", severity: "MEDIUM", points: 20, title: "Durable Nonce Transaction (System::AdvanceNonceAccount)", detail });
    } else if (disc === 5 && data.length >= 12) {
      const lam = readU64LE(data, 4);
      const sol = Number(lam) / 1e9;
      action = "System::WithdrawNonceAccount";
      detail = `Withdraw ${sol.toFixed(4)} SOL from nonce ${shortAddr(ix.accounts[0])} -> ${shortAddr(ix.accounts[1])}`;
      if (lam >= SEEDED_SOL_WARN_LAMPORTS || (lam > 0n && ix.accounts[0] && ix.accounts[0] !== feePayer)) {
        findings.push({ id: "DRN-006", severity: "HIGH", points: 35, title: `Nonce Account SOL Withdrawal (${sol.toFixed(2)} SOL)`, detail });
      }
    } else if (disc === 6) {
      if (data.length < 36) {
        action = "System::InitializeNonceAccount(Truncated)";
        detail = `Truncated System::InitializeNonceAccount (${data.length}B < 36B) — fail-closed`;
        findings.push({ id: "DRN-002", severity: "HIGH", points: 35, title: "Truncated Nonce Account Initialization", detail });
      } else {
        const auth = encodeBase58(data.subarray(4, 36));
        action = "System::InitializeNonceAccount";
        detail = `Initialize durable nonce ${shortAddr(ix.accounts[0])} with authority ${shortAddr(auth)}`;
        if (auth !== feePayer) {
          findings.push({ id: "DRN-002", severity: "HIGH", points: 35, title: "Durable Nonce Initialized to External Authority", detail });
        }
      }
    } else if (disc === 7) {
      const newAuth = data.length >= 36 ? encodeBase58(data.subarray(4, 36)) : "TRUNCATED";
      action = "System::AuthorizeNonceAccount";
      detail = `Reassign nonce authority ${shortAddr(ix.accounts[0])} -> ${data.length >= 36 ? shortAddr(newAuth) : "TRUNCATED"}`;
      findings.push({ id: "DRN-002", severity: "CRITICAL", points: 55, title: "Nonce Account Authority Hijack", detail });
    } else if (disc === 9) {
      action = "System::AllocateWithSeed";
      detail = `Allocate & assign ownership of seeded account ${shortAddr(ix.accounts[0])} via AllocateWithSeed`;
      findings.push({ id: "DRN-002", severity: "CRITICAL", points: 55, title: "Wallet Ownership Hijack (System::AllocateWithSeed)", detail });
    } else if (disc === 10) {
      action = "System::AssignWithSeed";
      detail = `Reassign ownership of ${shortAddr(ix.accounts[0])} via AssignWithSeed`;
      findings.push({ id: "DRN-002", severity: "CRITICAL", points: 55, title: "Wallet Ownership Hijack (System::AssignWithSeed)", detail });
    } else if (disc === 11 && data.length >= 12) {
      const lam = readU64LE(data, 4);
      const sol = Number(lam) / 1e9;
      action = "System::TransferWithSeed";
      detail = `TransferWithSeed ${sol.toFixed(4)} SOL -> ${shortAddr(ix.accounts[2] || ix.accounts[1])}`;
      if (lam >= SEEDED_SOL_WARN_LAMPORTS) findings.push({ id: "DRN-006", severity: "HIGH", points: 35, title: `SOL Outflow via TransferWithSeed (${sol.toFixed(2)} SOL)`, detail });
    } else if (disc === 1) {
      const newOwner = data.length >= 36 ? encodeBase58(data.subarray(4, 36)) : "TRUNCATED";
      action = "System::Assign";
      detail = `Reassign account ${shortAddr(ix.accounts[0])} ownership to program ${data.length >= 36 ? shortAddr(newOwner) : "TRUNCATED"}`;
      findings.push({
        id: "DRN-002",
        severity: "CRITICAL",
        points: 55,
        title: "Wallet Ownership Hijack (System::Assign)",
        detail: `Assigns account ${shortAddr(ix.accounts[0])} to ${data.length >= 36 ? shortAddr(newOwner) : "TRUNCATED"} — classic Solana wallet-drainer attack that permanently hands full SOL control to an attacker program.`
      });
    } else if (![0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].includes(disc) || (disc === 0 && data.length < 52) || ((disc === 2 || disc === 5 || disc === 11) && data.length < 12) || (disc === 3 && data.length < 44)) {
      action = `System::UnparsedOpcode(${disc})`;
      detail = `Unrecognized or truncated System Program opcode ${disc} (${data.length}B) — fail-closed review required`;
      findings.push({ id: "DRN-006", severity: "HIGH", points: 35, title: `Unparsed System Program Opcode (${disc})`, detail });
    } else if (disc === 2 && data.length >= 12) {
      const lamports = readU64LE(data, 4);
      const sol = Number(lamports) / 1e9;
      const from = ix.accounts[0];
      const to = ix.accounts[1];
      const isAltHidden = String(from || "").startsWith("ALT_INDEX_") || String(to || "").startsWith("ALT_INDEX_");
      const isCosignerDrain = Boolean(from && to && from !== to && from !== feePayer && (signers.size === 0 || signers.has(from)));
      action = "System::Transfer";
      detail = `Transfer ${sol.toFixed(4)} SOL from ${shortAddr(from)} -> ${shortAddr(to)}`;
      if (isAltHidden && lamports > 0n) {
        findings.push({
          id: "DRN-006",
          severity: lamports >= LARGE_SOL_LAMPORTS ? "HIGH" : "MEDIUM",
          points: lamports >= LARGE_SOL_LAMPORTS ? 35 : 20,
          title: `Hidden ALT Native SOL Outflow (${sol.toFixed(2)} SOL)`,
          detail: `Transfers ${sol.toFixed(4)} SOL using unresolved v0 Address Lookup Table account(s) (${from} -> ${to}). Resolve ALT and simulate before signing.`
        });
      } else if (isCosignerDrain && lamports > 0n) {
        findings.push({
          id: "DRN-006",
          severity: lamports >= LARGE_SOL_LAMPORTS ? "HIGH" : "MEDIUM",
          points: lamports >= LARGE_SOL_LAMPORTS ? 35 : 20,
          title: `Co-Signer Native SOL Outflow (${sol.toFixed(2)} SOL)`,
          detail: `Co-signer ${shortAddr(from)} sends ${sol.toFixed(4)} SOL to ${shortAddr(to)} (fee payer ${shortAddr(feePayer)}). Verify recipient before signing.`
        });
      } else if (lamports >= LARGE_SOL_LAMPORTS && from === feePayer && to !== feePayer) {
        findings.push({
          id: "DRN-006",
          severity: "MEDIUM",
          points: 20,
          title: `Direct Native SOL Outflow (${sol.toFixed(2)} SOL)`,
          detail: `Fee payer sends ${sol.toFixed(4)} SOL directly to ${shortAddr(to)}. Verify recipient before signing.`
        });
      }
    } else if (disc === 0) {
      action = "System::CreateAccount";
    }
  }
  // 2. SPL Token & Token-2022 (1-byte instruction opcode — fail-closed on empty/unknown/multisig!)
  else if (TOKEN_PROGRAMS.has(ix.programId) && data.length === 0) {
    const prefix = ix.programId === "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb" ? "Token2022" : "SPLToken";
    action = `${prefix}::EmptyInstruction`;
    detail = `Empty ${prefix} instruction payload (0B) — fail-closed`;
    findings.push({ id: "DRN-006", severity: "HIGH", points: 35, title: `Empty ${prefix} Instruction Payload`, detail });
  } else if (TOKEN_PROGRAMS.has(ix.programId) && data.length >= 1) {
    const op = data[0];
    const isT22 = ix.programId === "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
    const prefix = isT22 ? "Token2022" : "SPLToken";

    if (op === 6 && data.length >= 3) {
      const authType = AUTHORITY_TYPES[data[1]] || `Type(${data[1]})`;
      const optTag = data[2];
      const hasNewAuth = optTag === 1;
      const invalidOpt = optTag !== 0 && optTag !== 1;
      const newAuth = hasNewAuth && data.length >= 35 ? encodeBase58(data.subarray(3, 35)) : (invalidOpt ? "MALFORMED" : "NONE (Revoke)");
      action = `${prefix}::SetAuthority(${authType})`;
      detail = invalidOpt
        ? `Malformed SetAuthority(${authType}) COption tag=${optTag} — fail-closed`
        : `Change ${authType} of ${shortAddr(ix.accounts[0])} -> ${hasNewAuth ? shortAddr(newAuth) : "Revoked"}`;
      if (invalidOpt) {
        findings.push({
          id: "DRN-006",
          severity: "HIGH",
          points: 35,
          title: `Malformed SetAuthority COption Tag (${optTag})`,
          detail
        });
      } else if (hasNewAuth && (data[1] === 2 || data[1] === 3 || data[1] === 8 || data.length < 35)) {
        findings.push({
          id: "DRN-001",
          severity: "CRITICAL",
          points: 60,
          title: `Token Account Takeover (SetAuthority: ${authType})`,
          detail: `Transfers ${authType} of token account ${shortAddr(ix.accounts[0])} to ${shortAddr(newAuth)} — #1 Solana SPL drainer vector.`
        });
      } else if (hasNewAuth) {
        findings.push({
          id: "DRN-001",
          severity: "HIGH",
          points: 35,
          title: `Mint/Freeze Authority Transfer (${authType})`,
          detail: `Transfers ${authType} of ${shortAddr(ix.accounts[0])} to ${shortAddr(newAuth)}.`
        });
      }
    } else if ((op === 4 || op === 13) && data.length >= 9) {
      const amount = readU64LE(data, 1);
      const delegate = ix.accounts[op === 13 ? 2 : 1] || "unknown";
      action = op === 13 ? `${prefix}::ApproveChecked` : `${prefix}::Approve`;
      const isUnlimited = amount >= UNLIMITED_APPROVE_THRESHOLD;
      detail = `Approve delegate ${shortAddr(delegate)} for raw amount ${amount.toString()}`;
      findings.push({
        id: "DRN-003",
        severity: isUnlimited ? "CRITICAL" : "HIGH",
        points: isUnlimited ? 45 : 25,
        title: isUnlimited ? "Unlimited Token Delegate Approval" : "SPL Token Delegate Approval",
        detail: `Grants delegate ${shortAddr(delegate)} spending permission over token account ${shortAddr(ix.accounts[0])} (${isUnlimited ? "unlimited/max-like allowance" : `raw ${amount.toString()}`}).`
      });
    } else if (op === 9) {
      const dest = ix.accounts[1] || "unknown";
      const authority = ix.accounts[2] || null;
      action = `${prefix}::CloseAccount`;
      detail = `Close token account ${shortAddr(ix.accounts[0])} -> rent to ${shortAddr(dest)}`;
      const awayFromOwner = authority && dest !== authority;
      const awayFromPayer = feePayer && dest !== feePayer;
      if (awayFromOwner || awayFromPayer) {
        findings.push({
          id: "DRN-004",
          severity: "HIGH",
          points: 35,
          title: awayFromOwner && !awayFromPayer
            ? "Token Account Close Sweeps Rent to Fee Payer (Non-Owner)"
            : "Token Account Close to Third-Party Destination",
          detail: `Closes ${shortAddr(ix.accounts[0])} (owner ${shortAddr(authority || "unknown")}) and sweeps rent SOL to ${shortAddr(dest)}.`
        });
      }
    } else if ((op === 3 && data.length >= 9) || (op === 12 && data.length >= 10)) {
      const amount = data.length >= 9 ? readU64LE(data, 1) : 0n;
      const mint = op === 12 ? ix.accounts[1] || null : null;
      const decimals = op === 12 ? data[9] : null;
      const dest = ix.accounts[op === 12 ? 2 : 1] || "unknown";
      const authority = ix.accounts[op === 12 ? 3 : 2] || null;
      action = op === 12 ? `${prefix}::TransferChecked` : `${prefix}::Transfer`;
      detail = `Transfer raw ${amount.toString()} from ${shortAddr(ix.accounts[0])} -> ${shortAddr(dest)}`;
      // v1.6.0 (R-13/EV-24): value-aware severity — verified >= $1,000 or >= 10^10 raw units escalates to CRITICAL BLOCK
      if (amount > 0n && dest !== ix.accounts[0]) {
        const isCosigner = Boolean(authority && feePayer && authority !== feePayer);
        const estUsd = estimateKnownTokenUsd(mint, amount, decimals);
        const isCriticalUsd = estUsd !== null && estUsd >= 1000;
        const isCriticalRaw = op === 3 && amount >= HIGH_MAGNITUDE_RAW_TOKEN_UNITS;
        const sev = isCriticalUsd || isCriticalRaw ? "CRITICAL" : "MEDIUM";
        const pts = isCriticalUsd ? 60 : isCriticalRaw ? 50 : 20;
        const usdTag = estUsd !== null ? ` (~$${estUsd.toFixed(2)})` : "";
        findings.push({
          id: "DRN-006",
          severity: sev,
          points: pts,
          title: isCriticalUsd
            ? `Large Verified-Value Token Outflow${usdTag} (${action})`
            : isCriticalRaw
              ? `High-Magnitude Raw SPL Token Outflow (${action})`
              : isCosigner
                ? `SPL Token Outflow via Co-Signer (${action})`
                : `SPL Token Outflow (${action})`,
          detail: `Transfers raw ${amount.toString()} token units${usdTag} from ${shortAddr(ix.accounts[0])} to ${shortAddr(dest)}${isCosigner ? ` (authority ${shortAddr(authority)})` : ""}. Verify recipient and token mint before signing.`
        });
      }
    } else if (ix.programId === TOKEN_2022_PROGRAM && op === 26 && data.length >= 2) {
      const sub = data[1];
      if (sub === 1 && data.length >= 19) {
        const amount = readU64LE(data, 2);
        const mint = ix.accounts[1] || null;
        const decimals = data[10];
        const dest = ix.accounts[2] || "unknown";
        const authority = ix.accounts[3] || null;
        action = "Token2022::TransferCheckedWithFee";
        detail = `TransferCheckedWithFee raw ${amount.toString()} from ${shortAddr(ix.accounts[0])} -> ${shortAddr(dest)}`;
        if (amount > 0n && dest !== ix.accounts[0]) {
          const estUsd = estimateKnownTokenUsd(mint, amount, decimals);
          const isCriticalUsd = estUsd !== null && estUsd >= 1000;
          const usdTag = estUsd !== null ? ` (~$${estUsd.toFixed(2)})` : "";
          findings.push({
            id: "DRN-006",
            severity: isCriticalUsd ? "CRITICAL" : "MEDIUM",
            points: isCriticalUsd ? 60 : 20,
            title: isCriticalUsd ? `Large Token-2022 Fee-Bearing Outflow${usdTag}` : "Token-2022 Fee-Bearing Outflow (TransferCheckedWithFee)",
            detail: `Transfers raw ${amount.toString()} Token-2022 units${usdTag} from ${shortAddr(ix.accounts[0])} to ${shortAddr(dest)}${authority ? ` (authority ${shortAddr(authority)})` : ""}. Verify recipient, mint, and transfer fee before signing.`
          });
        }
      } else if (sub === 2 || sub === 3) {
        action = sub === 2 ? "Token2022::WithdrawWithheldTokensFromMint" : "Token2022::WithdrawWithheldTokensFromAccounts";
        detail = `${action} -> ${shortAddr(ix.accounts[1] || "unknown")}`;
        findings.push({ id: "DRN-006", severity: "MEDIUM", points: 20, title: `Token-2022 Withheld Fee Withdrawal (${action})`, detail });
      } else if (sub === 5) {
        action = "Token2022::SetTransferFee";
        detail = `Modify Token-2022 transfer fee on ${shortAddr(ix.accounts[0])}`;
        findings.push({ id: "DRN-001", severity: "HIGH", points: 35, title: "Token-2022 Transfer Fee Rate Change (SetTransferFee)", detail });
      } else if (sub === 1 && data.length < 19) {
        action = "Token2022::TruncatedTransferCheckedWithFee";
        const partialAmt = data.length >= 10 ? readU64LE(data, 2) : 0n;
        const partialDec = data.length >= 11 ? data[10] : 6;
        const estUsd = estimateKnownTokenUsd(ix.accounts[1] || null, partialAmt, partialDec);
        const isCrit = estUsd !== null && estUsd >= 1000;
        detail = `Truncated Token-2022 TransferCheckedWithFee (${data.length}B < 19B)${estUsd !== null ? ` (~$${estUsd.toFixed(2)})` : ""} — fail-closed review required`;
        findings.push({ id: "DRN-006", severity: isCrit ? "CRITICAL" : "HIGH", points: isCrit ? 60 : 35, title: isCrit ? "Large Truncated Token-2022 TransferCheckedWithFee" : "Truncated Token-2022 TransferCheckedWithFee", detail });
      } else if (sub === 0) {
        action = "Token2022::InitializeTransferFeeConfig";
        detail = `Configure Token-2022 transfer fee on ${shortAddr(ix.accounts[0])}`;
        findings.push({ id: "DRN-001", severity: "HIGH", points: 35, title: "Token-2022 Transfer Fee Initialization (InitializeTransferFeeConfig)", detail });
      } else if (sub === 4) {
        action = "Token2022::HarvestWithheldTokensToMint";
        detail = `Benign Token-2022 fee harvest on ${shortAddr(ix.accounts[0] || "unknown")}`;
      } else {
        action = `Token2022::TransferFeeExt(#${sub})`;
        detail = `Unhandled Token-2022 TransferFee sub-opcode #${sub} (${data.length}B) — fail-closed`;
        findings.push({ id: "DRN-006", severity: "MEDIUM", points: 20, title: `Unhandled Token-2022 TransferFee Sub-Opcode (#${sub})`, detail });
      }
    } else if (op === 8 || op === 15) {
      action = op === 15 ? `${prefix}::BurnChecked` : `${prefix}::Burn`;
      const truncated = data.length < 9;
      const amount = !truncated ? readU64LE(data, 1) : 0n;
      detail = truncated ? `Truncated ${action} (${data.length}B)` : `Burn raw ${amount.toString()} from ${shortAddr(ix.accounts[0])}`;
      if (truncated || amount > 0n) {
        findings.push({ id: "DRN-006", severity: "HIGH", points: 35, title: `Token Balance Destruction (${action})`, detail });
      }
    } else if (op === 10) {
      action = `${prefix}::FreezeAccount`;
      detail = `Freeze token account ${shortAddr(ix.accounts[0])}`;
      findings.push({ id: "DRN-001", severity: "HIGH", points: 35, title: "Token Account Freeze Instruction", detail });
    } else if (isT22 && op === 38) {
      action = "Token2022::WithdrawExcessLamports";
      detail = `Withdraw excess SOL lamports from ${shortAddr(ix.accounts[0])} -> ${shortAddr(ix.accounts[1] || "unknown")}`;
      findings.push({ id: "DRN-006", severity: "HIGH", points: 35, title: "Token-2022 Native SOL Sweep (WithdrawExcessLamports)", detail });
    } else if (isT22 && (op === 27 || op === 37 || op === 42)) {
      const sub = data.length >= 2 ? data[1] : -1;
      action = `Token2022::ConfidentialExt(${op}/${sub})`;
      detail = `Encrypted Token-2022 confidential transfer/fee/mint-burn instruction (${op}/${sub}) on ${shortAddr(ix.accounts[0])}`;
      findings.push({ id: "DRN-006", severity: "HIGH", points: 35, title: "Opaque Token-2022 Confidential Extension Outflow", detail });
    } else if (isT22 && (op === 28 || op === 34 || op === 35 || op === 36 || op === 43 || op === 44 || op === 45)) {
      const sub = data.length >= 2 ? data[1] : -1;
      action = `Token2022::SensitiveExtension(${op}/${sub})`;
      detail = `Token-2022 sensitive extension control op ${op}/${sub} (CpiGuard/DefaultState/TransferHook/Pausable/PermissionedBurn/ScaledUi) on ${shortAddr(ix.accounts[0])}`;
      findings.push({ id: op === 45 ? "DRN-006" : "DRN-001", severity: "HIGH", points: 35, title: `Token-2022 Sensitive Extension Instruction (${op}/${sub})`, detail });
    } else if (
      (((op === 3 || op === 4 || op === 13) && data.length < 9) || (op === 12 && data.length < 10)) ||
      (op === 6 && data.length < 3) ||
      (isT22 && op === 26 && (data.length < 2 || (data[1] === 1 && data.length < 19)))
    ) {
      action = `${prefix}::TruncatedOpcode(${op})`;
      detail = `Truncated ${prefix} opcode ${op} (${data.length}B) — fail-closed review required`;
      findings.push({ id: "DRN-006", severity: "HIGH", points: 35, title: `Truncated ${prefix} Instruction (${op})`, detail });
    } else if (op === 2 || op === 19) {
      action = op === 19 ? `${prefix}::InitializeMultisig2` : `${prefix}::InitializeMultisig`;
      detail = `Multisig custody setup (${action}) on ${shortAddr(ix.accounts[0] || "unknown")} — verify threshold & signers before signing`;
      findings.push({ id: "DRN-001", severity: "HIGH", points: 35, title: `Token Multisig Custody Setup (${action})`, detail });
    } else if (op === 5 || op === 17 || op === 21 || op === 22) {
      const benign = { 5: "Revoke", 17: "SyncNative", 21: "GetAccountDataSize", 22: "InitializeImmutableOwner" };
      action = `${prefix}::${benign[op]}`;
      detail = `Benign ${action} on ${shortAddr(ix.accounts[0] || "unknown")}`;
    } else {
      action = `${prefix}::UnhandledOpcode(${op})`;
      detail = `Unhandled or unknown ${prefix} opcode #${op} (${data.length}B) — fail-closed (cannot mark SAFE without verified decoder)`;
      findings.push({ id: "DRN-006", severity: "MEDIUM", points: 20, title: `Unknown / Unhandled ${prefix} Opcode (#${op})`, detail });
    }
  }
  // 3. Stake Program (ALL authority hijack, withdraw, split, lockup, move, and truncated/unknown opcodes!)
  else if (ix.programId === STAKE_PROGRAM) {
    if (data.length < 4) {
      action = "Stake::TruncatedInstruction";
      detail = `Truncated Stake Program payload (${data.length}B < 4B) — fail-closed`;
      findings.push({ id: "DRN-005", severity: "HIGH", points: 35, title: "Truncated Stake Program Instruction", detail });
    } else {
      const disc = readU32LE(data, 0);
      if (disc === 1 || disc === 8 || disc === 10 || disc === 11) {
        const names = { 1: "Stake::Authorize", 8: "Stake::AuthorizeWithSeed", 10: "Stake::AuthorizeChecked", 11: "Stake::AuthorizeCheckedWithSeed" };
        action = names[disc];
        detail = `Reassign stake authority on ${shortAddr(ix.accounts[0])} via ${action}`;
        findings.push({
          id: "DRN-005",
          severity: "CRITICAL",
          points: 55,
          title: `Stake Account Authority Hijack (${action})`,
          detail: `Changes staker or withdrawer authority on stake account ${shortAddr(ix.accounts[0])} via ${action}.`
        });
      } else if (disc === 4 || disc === 3 || disc === 16 || disc === 17) {
        const names = { 3: "Stake::Split", 4: "Stake::Withdraw", 16: "Stake::MoveStake", 17: "Stake::MoveLamports" };
        const lam = data.length >= 12 ? readU64LE(data, 4) : 0n;
        const sol = Number(lam) / 1e9;
        action = names[disc];
        detail = `${action} ${data.length >= 12 ? sol.toFixed(4) + " SOL" : "(truncated)"} from ${shortAddr(ix.accounts[0])} -> ${shortAddr(ix.accounts[1] || "unknown")}`;
        findings.push({ id: "DRN-006", severity: "HIGH", points: 35, title: `Stake SOL/Position Outflow (${action})`, detail });
      } else if (disc === 6 || disc === 12 || disc === 7 || disc === 0 || disc === 5) {
        const names = { 0: "Stake::Initialize", 5: "Stake::Deactivate", 6: "Stake::SetLockup", 7: "Stake::Merge", 12: "Stake::SetLockupChecked" };
        action = names[disc];
        detail = `${action} on stake account ${shortAddr(ix.accounts[0])}`;
        findings.push({ id: "DRN-005", severity: "MEDIUM", points: 25, title: `Stake Account State/Lockup Modification (${action})`, detail });
      } else if (disc !== 2 && disc !== 9 && disc !== 13 && disc !== 14 && disc !== 15) {
        action = `Stake::UnparsedOpcode(${disc})`;
        detail = `Unrecognized Stake Program opcode ${disc} (${data.length}B) — fail-closed`;
        findings.push({ id: "DRN-005", severity: "HIGH", points: 35, title: `Unparsed Stake Program Opcode (${disc})`, detail });
      }
    }
  }
  // 4. R-12: Instruction-level decoder for all 5 trusted DEX programs (no opaque allowlist bypass!)
  else if (TRUSTED_DEX_PROGRAMS.has(ix.programId)) {
    const dexRes = decodeDexInstruction(ix.programId, data, ix.accounts || [], signers);
    action = dexRes.action;
    detail = dexRes.detail;
    findings.push(...dexRes.findings);
  }
  // 5. Unknown / Unverified custom program (or unresolved ALT program index)
  else if (!progInfo.trusted) {
    const isAltProg = String(ix.programId || "").startsWith("ALT_INDEX_");
    findings.push({
      id: "DRN-007",
      severity: isAltProg ? "HIGH" : "MEDIUM",
      points: isAltProg ? 35 : 15,
      title: isAltProg ? `Unresolved ALT Program Invocation (${ix.programId})` : `Unverified Program Invocation (${progInfo.name})`,
      detail: isAltProg
        ? `Transaction invokes a program hidden inside an unresolved v0 Address Lookup Table (${ix.programId}). Resolve ALT before signing.`
        : `Transaction invokes non-allowlisted program ${shortAddr(ix.programId)}. Verify program upgrade authority and source before signing.`
    });
  }

  return {
    index: ix.index,
    programId: ix.programId,
    programName: progInfo.name,
    trustedProgram: progInfo.trusted,
    action,
    detail,
    accountsCount: ix.accounts.length,
    dataBytes: data.length,
    findings
  };
}

/**
 * Analyze ONE jsonParsed instruction (top-level or inner CPI) into action/detail + drainer findings.
 * Shared by mainnet signature lookups AND (v1.4.0) simulateTransaction innerInstructions.
 */
function analyzeParsedInstruction(ix, feePayer) {
  const programId = ix.programId || "";
  const progInfo = KNOWN_PROGRAMS[programId] || { name: ix.program || `Unknown (${shortAddr(programId)})`, trusted: false };
  const parsed = ix.parsed;
  let action = parsed?.type ? `${ix.program || "prog"}::${parsed.type}` : "Invoke";
  let detail = `${progInfo.name}`;
  const ixFindings = [];

  if (parsed && typeof parsed === "object") {
    const t = parsed.type;
    const info = parsed.info || {};
    if (t === "setAuthority" && info.newAuthority) {
      const isOwner = info.authorityType === "accountOwner" || info.authorityType === "closeAccount";
      detail = `SetAuthority(${info.authorityType}) on ${shortAddr(info.account || info.mint)} -> ${shortAddr(info.newAuthority)}`;
      ixFindings.push({
        id: "DRN-001",
        severity: isOwner ? "CRITICAL" : "HIGH",
        points: isOwner ? 60 : 35,
        title: `Token SetAuthority (${info.authorityType})`,
        detail
      });
    } else if ((t === "assign" || t === "assignWithSeed" || t === "allocateWithSeed") && info.owner) {
      detail = `System::${t} ${shortAddr(info.account)} -> ${shortAddr(info.owner)}`;
      ixFindings.push({
        id: "DRN-002",
        severity: "CRITICAL",
        points: 55,
        title: `Wallet Ownership Hijack (System::${t})`,
        detail
      });
    } else if (t === "approve" || t === "approveChecked") {
      const amt = BigInt(String(info.amount || info.tokenAmount?.amount || "0"));
      const isUnl = amt >= UNLIMITED_APPROVE_THRESHOLD;
      detail = `Approve delegate ${shortAddr(info.delegate)} for ${amt.toString()}`;
      ixFindings.push({
        id: "DRN-003",
        severity: isUnl ? "CRITICAL" : "HIGH",
        points: isUnl ? 45 : 25,
        title: isUnl ? "Unlimited Token Delegate Approval" : "SPL Token Delegate Approval",
        detail
      });
    } else if (t === "closeAccount" && info.destination && ((info.owner && info.destination !== info.owner) || (feePayer && info.destination !== feePayer))) {
      detail = `CloseAccount ${shortAddr(info.account)} -> ${shortAddr(info.destination)}`;
      ixFindings.push({
        id: "DRN-004",
        severity: "HIGH",
        points: 30,
        title: "Token Account Close to Third-Party Destination",
        detail
      });
    } else if ((t === "authorize" || t === "authorizeChecked" || t === "authorizeWithSeed" || t === "authorizeCheckedWithSeed") && programId === STAKE_PROGRAM) {
      detail = `Stake::${t} on ${shortAddr(info.stakeAccount)}`;
      ixFindings.push({ id: "DRN-005", severity: "CRITICAL", points: 55, title: `Stake Account Authority Hijack (Stake::${t})`, detail });
    } else if ((t === "withdraw" || t === "split" || t === "moveStake" || t === "moveLamports") && programId === STAKE_PROGRAM) {
      detail = `Stake::${t} from ${shortAddr(info.stakeAccount)} -> ${shortAddr(info.destination || info.newSplitAccount || "unknown")}`;
      ixFindings.push({ id: "DRN-006", severity: "HIGH", points: 35, title: `Stake SOL/Position Outflow (Stake::${t})`, detail });
    } else if ((t === "setLockup" || t === "setLockupChecked" || t === "merge" || t === "deactivate") && programId === STAKE_PROGRAM) {
      detail = `Stake::${t} on ${shortAddr(info.stakeAccount)}`;
      ixFindings.push({ id: "DRN-005", severity: "MEDIUM", points: 25, title: `Stake Account Modification (Stake::${t})`, detail });
    } else if ((t === "burn" || t === "burnChecked") && TOKEN_PROGRAMS.has(programId)) {
      const amtStr = String(info.amount || info.tokenAmount?.amount || "0");
      detail = `Token ${t} ${amtStr} from ${shortAddr(info.account)}`;
      if (amtStr !== "0") ixFindings.push({ id: "DRN-006", severity: "HIGH", points: 35, title: `Token Balance Destruction (${t})`, detail });
    } else if ((t === "withdrawExcessLamports" || t === "freezeAccount") && TOKEN_PROGRAMS.has(programId)) {
      detail = `Token ${t} on ${shortAddr(info.source || info.account)}`;
      ixFindings.push({ id: t === "freezeAccount" ? "DRN-001" : "DRN-006", severity: "HIGH", points: 35, title: `Token Control/Sweep (${t})`, detail });
    } else if ((t === "transfer" || t === "transferChecked" || t === "transferCheckedWithFee") && TOKEN_PROGRAMS.has(programId)) {
      const rawAmtStr = String(info.tokenAmount?.amount || info.amount || "0");
      const amtStr = String(info.tokenAmount?.uiAmountString || info.amount || info.tokenAmount?.amount || "0");
      const dec = Number.isInteger(info.tokenAmount?.decimals) ? info.tokenAmount.decimals : null;
      const dest = info.destination || "unknown";
      detail = `Token ${t} ${amtStr} -> ${shortAddr(dest)}`;
      let rawBig = 0n;
      try { rawBig = /^\d+$/.test(rawAmtStr) ? BigInt(rawAmtStr) : 0n; } catch {}
      if (amtStr !== "0" && dest !== info.source) {
        const estUsd = estimateKnownTokenUsd(info.mint || null, rawBig, dec);
        const isCrit = (estUsd !== null && estUsd >= 1000) || (estUsd === null && rawBig >= HIGH_MAGNITUDE_RAW_TOKEN_UNITS);
        ixFindings.push({
          id: "DRN-006",
          severity: isCrit ? "CRITICAL" : "MEDIUM",
          points: isCrit ? 60 : 20,
          title: isCrit ? `Large Token Outflow${estUsd !== null ? ` (~$${estUsd.toFixed(2)})` : ""} (${t})` : `SPL Token Outflow (${t})`,
          detail: `Transfers ${amtStr} token units to ${shortAddr(dest)}. Verify recipient before signing.`
        });
      }
    } else if ((t === "transfer" || t === "transferWithSeed" || t === "withdrawNonceAccount") && programId === SYSTEM_PROGRAM) {
      const lam = BigInt(String(info.lamports || "0"));
      const sol = Number(lam) / 1e9;
      detail = `System::${t} ${sol.toFixed(4)} SOL (${shortAddr(info.source || info.nonceAccount)} -> ${shortAddr(info.destination)})`;
      const isCosigner = Boolean(info.source && info.destination && info.source !== info.destination && feePayer && info.source !== feePayer);
      if ((lam >= LARGE_SOL_LAMPORTS && info.destination !== info.source) || (isCosigner && lam > 0n)) {
        ixFindings.push({
          id: "DRN-006",
          severity: isCosigner && lam >= LARGE_SOL_LAMPORTS ? "HIGH" : "MEDIUM",
          points: isCosigner && lam >= LARGE_SOL_LAMPORTS ? 35 : 20,
          title: isCosigner ? `Co-Signer Native SOL Outflow (${sol.toFixed(2)} SOL)` : `Direct Native SOL Outflow (${sol.toFixed(2)} SOL)`,
          detail
        });
      }
    } else if ((t === "authorizeNonceAccount" || t === "initializeNonceAccount") && programId === SYSTEM_PROGRAM) {
      detail = `System::${t} on ${shortAddr(info.nonceAccount)}`;
      ixFindings.push({ id: "DRN-002", severity: t === "authorizeNonceAccount" ? "CRITICAL" : "HIGH", points: t === "authorizeNonceAccount" ? 55 : 35, title: `Nonce Authority Control (System::${t})`, detail });
    } else if ((t === "createAccount" || t === "createAccountWithSeed") && programId === SYSTEM_PROGRAM) {
      const lam = BigInt(String(info.lamports || "0"));
      const sol = Number(lam) / 1e9;
      detail = `System::${t} (${sol.toFixed(4)} SOL -> ${shortAddr(info.newAccount)})`;
      if (lam >= 500_000_000n) {
        ixFindings.push({ id: "DRN-006", severity: "HIGH", points: 35, title: `System::${t} SOL Transfer (${sol.toFixed(2)} SOL)`, detail });
      }
    }
  } else if (programId && !progInfo.trusted) {
    ixFindings.push({
      id: "DRN-007",
      severity: "MEDIUM",
      points: 15,
      title: `Unverified Program Invocation (${progInfo.name})`,
      detail: `Invokes non-allowlisted program ${shortAddr(programId)}.`
    });
  }

  return { programId, progInfo, action, detail, ixFindings };
}

/**
 * Analyze a Solana RPC jsonParsed transaction (from getTransaction on mainnet signature).
 */
function analyzeParsedRpcTransaction(tx, signature) {
  const msg = tx?.transaction?.message || {};
  const rawKeys = msg.accountKeys || [];
  const keys = rawKeys.map((k) => (typeof k === "string" ? k : k?.pubkey)).filter(Boolean);
  const feePayer = keys[0] || null;
  const allIxs = [
    ...(msg.instructions || []),
    ...((tx?.meta?.innerInstructions || []).flatMap((g) => g.instructions || []))
  ];

  const analyzedIxs = [];
  const findings = [];

  allIxs.forEach((ix, idx) => {
    const { programId, progInfo, action, detail, ixFindings } = analyzeParsedInstruction(ix, feePayer);
    findings.push(...ixFindings);
    analyzedIxs.push({
      index: idx,
      programId,
      programName: progInfo.name,
      trustedProgram: progInfo.trusted,
      action,
      detail,
      findings: ixFindings
    });
  });

  if (tx?.meta?.err) {
    findings.push({
      id: "DRN-008",
      severity: "MEDIUM",
      points: 20,
      title: "On-Chain Transaction Execution Failed",
      detail: `Transaction reverted on-chain: ${JSON.stringify(tx.meta.err)}`
    });
  }

  return finalizeFirewallReport({
    source: "mainnet-signature",
    signature,
    version: tx?.version === 0 ? "v0" : "legacy",
    slot: tx?.slot ?? null,
    feePayer,
    accountCount: keys.length,
    altCount: (msg.addressTableLookups || []).length,
    instructions: analyzedIxs,
    findings,
    simulation: {
      executed: true,
      err: tx?.meta?.err || null,
      computeUnitsConsumed: tx?.meta?.computeUnitsConsumed ?? null
    }
  });
}

function finalizeFirewallReport({
  source,
  signature = null,
  version,
  slot = null,
  feePayer = null,
  byteLength = null,
  accountCount = 0,
  altCount = 0,
  instructions = [],
  findings = [],
  simulation = null,
  decodedOutflow = null
}) {
  // Deduplicate identical (id + detail) findings
  const dedup = [];
  const seen = new Set();
  for (const f of findings) {
    const k = `${f.id}|${f.detail}`;
    if (seen.has(k)) continue;
    seen.add(k);
    dedup.push(f);
  }
  const score = Math.min(100, dedup.reduce((s, f) => s + Number(f.points || 0), 0));
  const hasCritical = dedup.some((f) => f.severity === "CRITICAL");
  const hasHigh = dedup.some((f) => f.severity === "HIGH");
  const verdict = hasCritical || (hasHigh && score >= 50) ? "DRAINER_BLOCK" : score >= 15 ? "WARN" : "SAFE";
  const allowSign = verdict === "SAFE" && dedup.length === 0 && instructions.length > 0;

  const digestInput = JSON.stringify({
    verdict,
    score,
    feePayer: feePayer || null,
    ids: dedup.map((d) => d.id),
    solOutLamports: decodedOutflow?.solOutLamports ?? null,
    signatureFeeLamports: decodedOutflow?.signatureFeeLamports ?? null,
    priorityFeeLamports: decodedOutflow?.priorityFeeLamports ?? null,
    recipients: Array.isArray(decodedOutflow?.recipients) ? decodedOutflow.recipients : [],
    unknownPrograms: Array.isArray(decodedOutflow?.unknownPrograms) ? decodedOutflow.unknownPrograms : [],
    unparsedSystemOpcodes: Array.isArray(decodedOutflow?.unparsedSystemOpcodes) ? decodedOutflow.unparsedSystemOpcodes : [],
    unresolvedAltRefs: Number(decodedOutflow?.unresolvedAltRefs || 0),
    opaqueDexInstructions: Array.isArray(decodedOutflow?.opaqueDexInstructions)
      ? decodedOutflow.opaqueDexInstructions.map((o) => [o?.index ?? null, o?.programId ?? null, o?.reason ?? null])
      : [],
    tokenTransfers: Array.isArray(decodedOutflow?.tokenTransfers)
      ? decodedOutflow.tokenTransfers.map((t) => [t?.kind ?? null, t?.source ?? null, t?.mint ?? null, t?.destination ?? null, t?.amountRaw ?? null, t?.decimals ?? null])
      : [],
    decodedDexSwaps: Array.isArray(decodedOutflow?.decodedDexSwaps)
      ? decodedOutflow.decodedDexSwaps.map((s) => [s?.index ?? null, s?.programId ?? null, s?.action ?? null, s?.inAmountRaw ?? null, s?.minOutRaw ?? null, s?.slippageBps ?? null])
      : []
  });
  const firewallDigest = createHash("sha256").update(digestInput).digest("hex").slice(0, 16);

  const summary =
    verdict === "DRAINER_BLOCK"
      ? `BLOCK SIGNING — ${dedup.length} critical drainer signal(s) detected (${dedup.map((d) => d.id).join(", ")}).`
      : verdict === "WARN"
        ? `${score >= 50 ? "REVIEW COMPLEX" : "REVIEW CAREFULLY"} — ${dedup.length} caution signal(s) detected before signing (no confirmed critical drainer opcode).`
        : `NO KNOWN DRAINER RULES MATCHED — ${instructions.length} instruction(s) decoded across allowlisted Solana programs. Verify recipient and amount before signing.`;

  return {
    schema: "solscope.tx-firewall.v1",
    toolVersion: VERSION,
    source,
    signature,
    version,
    slot,
    byteLength,
    feePayer,
    accountCount,
    altCount,
    instructionCount: instructions.length,
    verdict,
    allowSign,
    riskScore: score,
    summary,
    firewallDigest,
    findings: dedup,
    instructions,
    simulation,
    decodedOutflow
  };
}

/**
 * Inspect a raw Base64 Solana transaction (unsigned or signed) with optional live RPC simulation.
 */
function decodeCompiledInnerData(raw) {
  if (raw instanceof Uint8Array) return raw;
  const s = String(raw || "").trim();
  if (!s) return new Uint8Array(0);
  if (/[+/=]/.test(s)) {
    try { return Uint8Array.from(Buffer.from(s, "base64")); } catch {}
  }
  try { return decodeBase58(s); } catch {}
  try { return Uint8Array.from(Buffer.from(s, "base64")); } catch { return new Uint8Array(0); }
}

export async function inspectRawTransactionBase64(base64Tx, { simulate = false, resolveAlt = false, rpcUrl, simulationFixture = null } = {}) {
  const clean = String(base64Tx || "").trim().replace(/\s+/g, "");
  if (clean.length > 4096) {
    throw new Error("Transaction input exceeds 4096 characters");
  }
  if (!clean || clean.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(clean)) {
    throw new Error("Input is not valid Base64 wire encoding");
  }
  const raw = Buffer.from(clean, "base64");
  if (raw.length < 70) throw new Error("Input is too short to be a valid Solana transaction");
  const decoded = decodeSolanaTransactionBytes(raw);
  if (decoded.unsupportedVersion !== undefined) {
    return finalizeFirewallReport({
      source: "raw-base64",
      version: decoded.version,
      feePayer: null,
      byteLength: decoded.byteLength,
      accountCount: 0,
      altCount: 0,
      instructions: [],
      findings: [{
        id: "DRN-007",
        severity: "HIGH",
        points: 35,
        title: `Unsupported Transaction Version (${decoded.version})`,
        detail: `Fail-closed: transaction uses unsupported wire version ${decoded.version} beyond v0.`
      }],
      decodedOutflow: null,
      simulation: { executed: false, err: null, computeUnitsConsumed: null }
    });
  }
  if (!decoded.instructions || decoded.instructions.length === 0) {
    throw new Error("Decoded transaction contains zero instructions (malformed wire bytes)");
  }

  // R-15: Optionally resolve v0 Address Lookup Tables on live RPC before analyzing instructions
  let resolvedAltKeys = [];
  let altResolutionFailed = false;
  if (decoded.addressTableLookups.length > 0 && (simulate || resolveAlt) && !simulationFixture) {
    const writableResolved = [];
    const readonlyResolved = [];
    for (const lut of decoded.addressTableLookups) {
      const tbl = await fetchAddressLookupTableRpc(lut.tableKey, { rpcUrl });
      if (!tbl.ok) {
        altResolutionFailed = true;
        break;
      }
      for (const idx of lut.writableIndexes || []) {
        if (!tbl.addresses[idx]) { altResolutionFailed = true; break; }
        writableResolved.push(tbl.addresses[idx]);
      }
      for (const idx of lut.readonlyIndexes || []) {
        if (!tbl.addresses[idx]) { altResolutionFailed = true; break; }
        readonlyResolved.push(tbl.addresses[idx]);
      }
    }
    if (!altResolutionFailed) {
      resolvedAltKeys = [...writableResolved, ...readonlyResolved];
      const fullKeys = [...decoded.accountKeys, ...resolvedAltKeys];
      for (const ix of decoded.instructions) {
        if (fullKeys[ix.programIdIndex]) ix.programId = fullKeys[ix.programIdIndex];
        ix.accounts = (ix.accountIndices || []).map((idx) => fullKeys[idx] || `ALT_INDEX_${idx}`);
      }
    }
  }

  const signers = new Set(decoded.accountKeys.slice(0, decoded.header?.numRequiredSignatures || 1));
  const analyzedIxs = [];
  const findings = [];
  for (const ix of decoded.instructions) {
    const res = analyzeCompiledInstruction(ix, decoded.feePayer, signers);
    analyzedIxs.push(res);
    findings.push(...res.findings);
  }
  const decodedOutflow = extractDecodedOutflow(decoded);
  if (BigInt(decodedOutflow.solOutLamports) >= LARGE_SOL_LAMPORTS && !findings.some((f) => f.id === "DRN-006")) {
    findings.push({
      id: "DRN-006",
      severity: "MEDIUM",
      points: 20,
      title: `Cumulative Native SOL Outflow (${decodedOutflow.solOutSol.toFixed(2)} SOL across ${decodedOutflow.solTransfers.length} transfer(s))`,
      detail: `Aggregate native SOL outflow of ${decodedOutflow.solOutSol.toFixed(4)} SOL across multiple instructions exceeds 1.0 SOL threshold.`
    });
  }
  if (decoded.addressTableLookups.length > 0) {
    const hasUnresolvedRefs = decodedOutflow.unresolvedAltRefs > 0 || altResolutionFailed;
    findings.push({
      id: "DRN-007",
      severity: hasUnresolvedRefs ? "HIGH" : "MEDIUM",
      points: hasUnresolvedRefs ? 35 : 15,
      title: hasUnresolvedRefs
        ? `Unresolved v0 Address Lookup Table (${decoded.addressTableLookups.length} ALT, ${decodedOutflow.unresolvedAltRefs} hidden ref(s))`
        : `Versioned v0 Address Lookup Table (${decoded.addressTableLookups.length} ALT)`,
      detail: hasUnresolvedRefs
        ? `Transaction references unresolved account(s) via ${decoded.addressTableLookups.length} Address Lookup Table(s). Resolve ALT and simulate before signing.`
        : `Transaction resolves hidden accounts via ${decoded.addressTableLookups.length} Address Lookup Table(s). Always simulate before signing.`
    });
  }

  let simulation = { executed: false, err: null, computeUnitsConsumed: null };
  if (simulate || simulationFixture) {
    // R-14: watch feePayer + decoded token sources + fixture pre-accounts + non-program static accounts + live signer ATAs
    const watchSet = [];
    const addWatch = (addr) => {
      if (!addr || typeof addr !== "string") return;
      if (addr.startsWith("ALT_INDEX_") || KNOWN_PROGRAMS[addr]) return;
      if (!watchSet.includes(addr)) watchSet.push(addr);
    };
    addWatch(decoded.feePayer);
    for (const t of decodedOutflow.tokenTransfers) addWatch(t.source);
    let preRows = null;
    let simRes;
    if (simulationFixture) {
      preRows = Array.isArray(simulationFixture.pre) ? simulationFixture.pre : [];
      for (const r of preRows) addWatch(r?.address);
      simRes = { ok: true, value: simulationFixture.value || null, endpoint: simulationFixture.label || "offline-fixture", latencyMs: 0 };
    } else {
      for (const k of decoded.accountKeys) addWatch(k);
      const ownerAtas = await fetchOwnerTokenAccountsRpc(decoded.feePayer, { rpcUrl, limit: 16 });
      if (ownerAtas.ok) {
        for (const a of ownerAtas.accounts) addWatch(a.address);
      }
      const watchList = watchSet.slice(0, 32);
      const preRes = await fetchPreSimulationAccounts(watchList, { rpcUrl });
      preRows = preRes.ok ? preRes.accounts : null;
      simRes = await simulateTransactionRpc(clean, { rpcUrl, accountAddresses: watchList, innerInstructions: true });
    }
    const watch = watchSet.slice(0, 32);
    if (simRes.ok && simRes.value) {
      const v = simRes.value;
      const loadedKeys = [
        ...decoded.accountKeys,
        ...resolvedAltKeys,
        ...(Array.isArray(v.loadedAddresses?.writable) ? v.loadedAddresses.writable : []),
        ...(Array.isArray(v.loadedAddresses?.readonly) ? v.loadedAddresses.readonly : [])
      ];
      simulation = {
        executed: true,
        err: v.err || null,
        computeUnitsConsumed: v.unitsConsumed ?? null,
        logsCount: Array.isArray(v.logs) ? v.logs.length : 0,
        endpoint: simRes.endpoint,
        source: simulationFixture ? "offline-fixture" : "live-rpc",
        innerInstructionCount: 0,
        balanceDelta: null
      };
      if (v.err) {
        findings.push({
          id: "DRN-008",
          severity: "MEDIUM",
          points: 20,
          title: "Pre-Sign Simulation Reverted",
          detail: `Solana RPC simulateTransaction returned error: ${JSON.stringify(v.err)}`
        });
      }
      // R-14: Inner (CPI) instructions — decode BOTH jsonParsed AND live-RPC compiled innerInstructions!
      for (const grp of Array.isArray(v.innerInstructions) ? v.innerInstructions : []) {
        for (const ix of grp.instructions || []) {
          simulation.innerInstructionCount += 1;
          if (ix && typeof ix.programIdIndex === "number" && !ix.parsed) {
            const cPid = loadedKeys[ix.programIdIndex] || `ALT_INDEX_${ix.programIdIndex}`;
            const cAccts = (Array.isArray(ix.accounts) ? ix.accounts : []).map((idx) => loadedKeys[idx] || `ALT_INDEX_${idx}`);
            const cData = decodeCompiledInnerData(ix.data);
            const cRes = analyzeCompiledInstruction({ index: grp.index, programId: cPid, accounts: cAccts, data: cData }, decoded.feePayer, signers);
            for (const f of cRes.findings) {
              const escalated = f.id === "DRN-006" && f.severity === "MEDIUM" ? { ...f, severity: "HIGH", points: 35 } : f;
              findings.push({ ...escalated, title: `[CPI] ${escalated.title}`, detail: `[CPI via instruction #${grp.index}] ${escalated.detail}` });
            }
            if (cRes.findings.length === 0 && cData.length > 0 && !KNOWN_PROGRAMS[cPid]?.trusted) {
              findings.push({
                id: "DRN-008",
                severity: "HIGH",
                points: 35,
                title: `[CPI] Unverified Compiled Inner Instruction (${shortAddr(cPid)})`,
                detail: `[CPI via instruction #${grp.index}] Compiled inner instruction invoked ${cPid} (${cData.length}B).`
              });
            }
          } else {
            const res = analyzeParsedInstruction(ix, decoded.feePayer);
            for (const f of res.ixFindings) {
              findings.push({ ...f, title: `[CPI] ${f.title}`, detail: `[CPI via instruction #${grp.index}] ${f.detail}` });
            }
          }
        }
      }
      // DRN-008 SIMULATED_BALANCE_MISMATCH: decoded outflow vs simulated pre/post balance delta.
      if (!v.err && Array.isArray(v.accounts) && preRows) {
        const postRows = watch.map((address, i) => {
          const acc = v.accounts[i];
          return acc ? { address, lamports: acc.lamports, owner: acc.owner, data: acc.data } : null;
        });
        const delta = evaluateSimulatedBalanceDelta({
          decodedOutflow,
          pre: accountRowsToState(preRows),
          post: accountRowsToState(postRows)
        });
        simulation.balanceDelta = delta;
        if (delta.evaluated && delta.mismatch) findings.push(balanceMismatchFinding(delta));
      } else if (!v.err) {
        simulation.balanceDelta = { evaluated: false, reason: preRows ? "rpc_did_not_return_post_simulation_accounts" : "pre_simulation_balances_unavailable", mismatch: false, tokenMismatches: [] };
      }
    } else {
      simulation = { executed: false, error: simRes.error || "RPC simulation unavailable" };
      // R-14: Fail-closed when requested simulation fails — never let dead RPC return SAFE
      findings.push({
        id: "DRN-008",
        severity: "MEDIUM",
        points: 20,
        title: "Pre-Sign Simulation Unavailable (Fail-Closed)",
        detail: `Requested RPC simulation failed (${simRes.error || "unavailable"}) — cannot verify hidden CPI balance deltas.`
      });
    }
  }

  return finalizeFirewallReport({
    source: "raw-base64",
    version: decoded.version,
    byteLength: decoded.byteLength,
    feePayer: decoded.feePayer,
    accountCount: decoded.accountKeys.length,
    altCount: decoded.addressTableLookups.length,
    instructions: analyzedIxs,
    findings,
    simulation,
    decodedOutflow
  });
}

/**
 * Build synthetic, wire-accurate Base64 Solana transactions for deterministic offline testing & live UI demos!
 */
export function buildSyntheticTransactionBase64(kind = "drainer") {
  const victim = decodeBase58("7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU");
  const attacker = decodeBase58("9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin");
  const tokenAcct = decodeBase58("3emsAVdmGKERbHjmGfQ6oZ1e35dkf5iYcS6U4CPKFVaa");
  const tokenProg = decodeBase58("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
  const sysProg = decodeBase58("11111111111111111111111111111111");
  const memoProg = decodeBase58("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");
  const zeroSig = new Uint8Array(64);
  const blockhash = new Uint8Array(32).fill(7);

  const chunks = [];
  chunks.push(writeCompactU16(1), zeroSig);

  if (kind === "safe") {
    // Legacy safe Memo + tiny 0.01 SOL transfer
    const keys = [victim, attacker, sysProg, memoProg];
    const header = Uint8Array.from([1, 0, 2]);
    // System transfer 0.01 SOL (10_000_000 lamports)
    const ix1Data = new Uint8Array(12);
    ix1Data[0] = 2; // Transfer
    const dv = new DataView(ix1Data.buffer);
    dv.setBigUint64(4, 10_000_000n, true);
    const ix1 = Uint8Array.from([2, 2, 0, 1, ix1Data.length, ...ix1Data]);
    const memoBytes = Buffer.from("SolScope verified safe demo", "utf8");
    const ix2 = Uint8Array.from([3, 1, 0, memoBytes.length, ...memoBytes]);
    chunks.push(header, writeCompactU16(keys.length), ...keys, blockhash, writeCompactU16(2), ix1, ix2);
    return Buffer.concat(chunks.map((c) => Buffer.from(c))).toString("base64");
  }

  if (kind === "v0-approve") {
    // Versioned v0 transaction with Unlimited SPL Approve + ALT
    const keys = [victim, tokenAcct, attacker, tokenProg];
    const header = Uint8Array.from([0x80, 1, 0, 1]); // v0 prefix + header
    const ixData = new Uint8Array(9);
    ixData[0] = 4; // Approve
    new DataView(ixData.buffer).setBigUint64(1, 0xffff_ffff_ffff_ffffn, true); // u64::MAX
    const ix1 = Uint8Array.from([3, 3, 1, 2, 0, ixData.length, ...ixData]);
    const lut = Uint8Array.from([1, ...attacker, 1, 0, 1, 1]);
    chunks.push(header, writeCompactU16(keys.length), ...keys, blockhash, writeCompactU16(1), ix1, lut);
    return Buffer.concat(chunks.map((c) => Buffer.from(c))).toString("base64");
  }

  if (kind === "hidden-cpi") {
    // v1.4.0 Judge Replay #12: looks innocent to a static decoder (0.01 SOL transfer + opaque call into an
    // allowlisted aggregator), but simulation shows a hidden CPI draining 4.24 SOL -> DRN-008.
    const jupProg = decodeBase58("JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4");
    const keys = [victim, attacker, sysProg, jupProg];
    const header = Uint8Array.from([1, 0, 2]);
    const ix1Data = new Uint8Array(12);
    ix1Data[0] = 2;
    new DataView(ix1Data.buffer).setBigUint64(4, 10_000_000n, true);
    const ix1 = Uint8Array.from([2, 2, 0, 1, ix1Data.length, ...ix1Data]);
    const routeData = Uint8Array.from([0xe5, 0x17, 0xcb, 0x97, 0x7a, 0xe3, 0xad, 0x2a, 0x01, 0x00]);
    const ix2 = Uint8Array.from([3, 2, 0, 1, routeData.length, ...routeData]);
    chunks.push(header, writeCompactU16(keys.length), ...keys, blockhash, writeCompactU16(2), ix1, ix2);
    return Buffer.concat(chunks.map((c) => Buffer.from(c))).toString("base64");
  }

  if (kind === "sol-transfer-0.9") {
    // v1.4.0 Judge Replay #10: clean 0.9 SOL transfer (statically SAFE) used to prove the cumulative daily cap.
    const keys = [victim, attacker, sysProg];
    const header = Uint8Array.from([1, 0, 1]);
    const ixData = new Uint8Array(12);
    ixData[0] = 2;
    new DataView(ixData.buffer).setBigUint64(4, 900_000_000n, true);
    const ix1 = Uint8Array.from([2, 2, 0, 1, ixData.length, ...ixData]);
    chunks.push(header, writeCompactU16(keys.length), ...keys, blockhash, writeCompactU16(1), ix1);
    return Buffer.concat(chunks.map((c) => Buffer.from(c))).toString("base64");
  }

  if (kind === "spl-transfer") {
    // v1.4.0 Judge Replay #9: SPL TransferChecked of 500.000000 units (6 decimals) signed by the fee payer.
    const tokenSrc = decodeBase58("5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1");
    const usdcMint = decodeBase58("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
    const keys = [victim, tokenSrc, usdcMint, attacker, tokenProg];
    const header = Uint8Array.from([1, 0, 1]);
    const ixData = new Uint8Array(10);
    ixData[0] = 12;
    new DataView(ixData.buffer).setBigUint64(1, 500_000_000n, true);
    ixData[9] = 6;
    const ix1 = Uint8Array.from([4, 4, 1, 2, 3, 0, ixData.length, ...ixData]);
    chunks.push(header, writeCompactU16(keys.length), ...keys, blockhash, writeCompactU16(1), ix1);
    return Buffer.concat(chunks.map((c) => Buffer.from(c))).toString("base64");
  }

  // Default: "drainer" — Multi-instruction SPL SetAuthority(AccountOwner) + System::Assign wallet hijack!
  const keys = [victim, tokenAcct, attacker, tokenProg, sysProg];
  const header = Uint8Array.from([1, 0, 2]);
  // ix1: SPL Token SetAuthority(AccountOwner=2, Some(attacker))
  const ix1Data = new Uint8Array(35);
  ix1Data[0] = 6; // SetAuthority
  ix1Data[1] = 2; // AccountOwner
  ix1Data[2] = 1; // Some
  ix1Data.set(attacker, 3);
  const ix1 = Uint8Array.from([3, 2, 1, 0, ix1Data.length, ...ix1Data]);
  // ix2: System::Assign(victim -> attacker program)
  const ix2Data = new Uint8Array(36);
  ix2Data[0] = 1; // Assign
  ix2Data.set(attacker, 4);
  const ix2 = Uint8Array.from([4, 1, 0, ix2Data.length, ...ix2Data]);

  chunks.push(header, writeCompactU16(keys.length), ...keys, blockhash, writeCompactU16(2), ix1, ix2);
  return Buffer.concat(chunks.map((c) => Buffer.from(c))).toString("base64");
}

/**
 * Unified entry point: inspect a live mainnet tx signature, a raw Base64 tx, OR a deterministic --mock fixture.
 */
export async function inspectTransaction(input, { mock = false, simulate = false, rpcUrl, simulationFixture = null } = {}) {
  if (mock) {
    const k = String(input || "drainer").toLowerCase();
    const kind = k === "safe"
      ? "safe"
      : k.includes("hidden") || k.includes("cpi")
        ? "hidden-cpi"
        : k.includes("spl-transfer") || k === "spl"
          ? "spl-transfer"
          : k.includes("0.9") || k.includes("daily")
            ? "sol-transfer-0.9"
            : k.includes("approve") || k.includes("v0")
              ? "v0-approve"
              : "drainer";
    const b64 = buildSyntheticTransactionBase64(kind);
    // hidden-cpi replays the deterministic OFFLINE simulateTransaction fixture (never a live RPC call).
    const report = await inspectRawTransactionBase64(b64, kind === "hidden-cpi" ? { simulationFixture: HIDDEN_CPI_SIM_FIXTURE } : { simulate: false });
    return { ...report, mockMode: true, mockPreset: kind, rawBase64: b64 };
  }

  const trimmed = String(input || "").trim();
  if (!trimmed) throw new Error("Provide a Solana transaction signature or raw Base64 transaction");

  // Heuristic: Base58 Solana tx signature is 80..92 Base58 chars with no +/=
  const looksLikeSig = /^[1-9A-HJ-NP-Za-km-z]{64,96}$/.test(trimmed);
  if (looksLikeSig) {
    const res = await fetchParsedTransactionRpc(trimmed, { rpcUrl, timeoutMs: 8000 });
    if (!res.ok || !res.transaction) {
      throw new Error(`Could not fetch Solana transaction ${trimmed.slice(0, 12)}...: ${res.error || "not found"}`);
    }
    return analyzeParsedRpcTransaction(res.transaction, trimmed);
  }

  return inspectRawTransactionBase64(trimmed, { simulate, rpcUrl, simulationFixture });
}
