// Main SolScope inspection orchestrator (v0.6.0):
// Combines direct Solana Mainnet RPC raw-byte mint/Token-2022 decoding, 1-hop Ed25519 PDA
// holder classification, optional Solscan Pro API v2 enrichment (top-5 traders, 1h swaps,
// CEX/DEX tags, funded_by clusters, 1D/7D/30D trends), DexScreener + Raydium v3 + Jupiter
// quotes, deterministic 0-100 Execution Risk scoring, AND 16-rule 5-State Risk Signals.

import { isValidSolanaAddress } from "./base58.js";
import { decodeBase64Strict } from "./core/bytes.js";
import { addCommas, computeExactSharePct, formatTokenAmount, toBigIntAmount } from "./bigint-math.js";
import { deriveExtraAccountMetaListPda, isOnEd25519CurveSolana } from "./ed25519-curve.js";
import { buildIntegrationReadiness } from "./integration-readiness.js";
import { evaluateLazorKitGuard } from "./lazorkit-guard.js";
import { buildMarketInsights } from "./market-insights.js";
import { buildMockClusterReport, buildWalletClusterGraph, enrichHoldersViaRpc, reclassifyClusterVerdict } from "./cluster-engine.js";
import { buildMicroscopeAlert } from "./microscope-adapter.js";
import { evaluateLpSafety, evaluateLpSafetyFromMarkets, decodePoolLpMint } from "./lp-verifier.js";
import { MAJOR_QUOTE_MINTS, classifyRegulatedIssuer, summarizeDexPools } from "./risk-constants.js";
import {
  fetchDexScreenerPools,
  fetchJupiterTokenMeta,
  fetchRaydiumPools,
  fetchRugCheckHolders
} from "./market-client.js";
import { decodeMintAccount, evaluateTransferFeeSchedule } from "./mint-decoder.js";
import { resolveMintInput, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID, WSOL_MINT } from "./presets.js";
import { inspectProgram } from "./program-inspector.js";
import { extractMintAuthorities } from "./core/authority-custody.js";
import { computeExecutionRisk,
  KNOWN_CANONICAL_VERIFIED
} from "./risk-engine.js";
import {
  detectRpcProvider,
  fetchAccountRaw,
  fetchEpochInfo,
  fetchLargestAccountsRpc,
  fetchMintAccountRaw,
  fetchMultipleAccountsRaw,
  fetchParsedTransactionRpc,
  fetchSignaturesForAddressRpc,
  fetchTokenSupplyRpc,
  redactRpcUrl
} from "./rpc-client.js";
import { classifyHolderExclusionTags, KNOWN_CEX_OWNERS, evaluateTokenSignals } from "./signal-engine.js";
import { buildSlippageReport } from "./slippage.js";
import { fetchSolscanTokenBundle, hasSolscanApiKey } from "./solscan-client.js";
import { buildMockBirdeyeBundle, detectSourceDivergence, fetchBirdeyeTokenBundle, hasBirdeyeApiKey } from "./birdeye-client.js";
import { buildAnalystBrief } from "./analyst-brief.js";
import {
  classifyHolderOwner,
  decodeExtraAccountMetaList,
  decodeStreamflowStreamAccount,
  decodeTokenAccount,
  extractVerifiedProtocolFromTx,
  isCancelableOrRevocableHolder,
  isRegistryVerifiedProtocolPda,
  LOCK_TERMS_REQUIRED_PROGRAMS,
  SYSTEM_PROGRAM_ID
} from "./token-account-decoder.js";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { canonicalJson, sha256Hex } from "./canonical.js";
import { VERSION } from "./version.js";

const __inspDir = path.dirname(fileURLToPath(import.meta.url));
const VERIFIED_L2_PACK_PATH = path.resolve(__inspDir, "../fixtures/live-solscan-captures/solscan-l2-proofs.json");

function loadVerifiedL2ProofForMint(mint) {
  try {
    if (!fs.existsSync(VERIFIED_L2_PACK_PATH)) return null;
    const pack = JSON.parse(fs.readFileSync(VERIFIED_L2_PACK_PATH, "utf8"));
    if (!pack || !pack.packSha256 || !pack.tokens) return null;
    const { packSha256, ...packCore } = pack;
    if (sha256Hex(canonicalJson(packCore)) !== packSha256) return null;
    const tok = pack.tokens[mint];
    if (!tok || !tok.snapshotSha256) return null;
    const { snapshotSha256, ...tokCore } = tok;
    if (sha256Hex(canonicalJson(tokCore)) !== snapshotSha256) return null;
    return { token: tok, packSha256, capturedAtUtc: pack.capturedAtUtc || tok.capturedAtUtc || null };
  } catch {
    return null;
  }
}

const CACHE_TTL_MS = 30_000;
const CACHE_MAX_ENTRIES = 200;
const reportCache = new Map();

async function inspectHookProgramSafe(programId, opts) {
  try {
    return await inspectProgram(programId, { rpcUrl: opts.rpcUrl });
  } catch (err) {
    return {
      programId,
      owner: null,
      executable: null,
      loaderType: "unknown",
      isUpgradeable: null,
      programDataAddress: null,
      lastDeploySlot: null,
      upgradeAuthority: null,
      immutable: null,
      error: err.message
    };
  }
}

async function inspectExtraAccountMetaListSafe(mint, hookProgramId, opts) {
  let derived;
  try {
    derived = deriveExtraAccountMetaListPda(mint, hookProgramId);
  } catch (err) {
    return {
      pda: null,
      bump: null,
      exists: null,
      owner: null,
      ownerMatchesHook: null,
      dataBytes: null,
      executeEntryFound: null,
      extraAccountCount: null,
      staticAccountCount: null,
      dynamicPdaCount: null,
      externalPdaCount: null,
      pubkeyDataCount: null,
      writableCount: null,
      signerCount: null,
      staticPubkeys: [],
      decodeError: err.message
    };
  }
  try {
    const raw = await fetchAccountRaw(derived.address, { rpcUrl: opts.rpcUrl });
    return decodeExtraAccountMetaList(raw?.base64 ?? null, {
      pda: derived.address,
      bump: derived.bump,
      owner: raw?.owner ?? null,
      hookProgramId
    });
  } catch (err) {
    return {
      pda: derived.address,
      bump: derived.bump,
      exists: null,
      owner: null,
      ownerMatchesHook: null,
      dataBytes: null,
      executeEntryFound: null,
      extraAccountCount: null,
      staticAccountCount: null,
      dynamicPdaCount: null,
      externalPdaCount: null,
      pubkeyDataCount: null,
      writableCount: null,
      signerCount: null,
      staticPubkeys: [],
      decodeError: err.message
    };
  }
}

function emptyHolderClassificationSummary(unknownCount = 0) {
  return {
    verifiedProtocolVaultCount: 0,
    verifiedProtocolVaultPct: null,
    verifiedProtocolVaultPctFormatted: "N/A",
    multisigPdaCount: 0,
    multisigPdaPct: null,
    unverifiedPdaCount: 0,
    unverifiedPdaPct: null,
    eoaWalletCount: 0,
    eoaTop10Pct: null,
    eoaTop10PctFormatted: "N/A",
    unknownOwnerCount: unknownCount,
    effectiveTop10Pct: null,
    effectiveTop10PctFormatted: "N/A",
    distinctOwnerCount: null,
    topOwnerPct: null,
    topOwnerPctFormatted: "N/A"
  };
}

const STREAMFLOW_PROGRAM_ID = "strmRqUCoQUgGUan5YhzUZa6KqdzwX5L6FpUxfmKg5m";

async function probeStreamflowLockTerms(escrowAddr, expectedMint, candidateAccounts, opts) {
  const skip = new Set([escrowAddr, expectedMint, SYSTEM_PROGRAM_ID, TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID, STREAMFLOW_PROGRAM_ID].filter(Boolean));
  const cands = [...new Set((Array.isArray(candidateAccounts) ? candidateAccounts : []).filter((a) => typeof a === "string" && isValidSolanaAddress(a) && !skip.has(a)))].slice(0, 6);
  if (cands.length === 0) return null;
  try {
    const res = await fetchMultipleAccountsRaw(cands, { rpcUrl: opts.rpcUrl, timeoutMs: 2200 });
    if (!res?.ok || !Array.isArray(res.accounts)) return null;
    for (let i = 0; i < cands.length; i++) {
      const acct = res.accounts[i];
      if (!acct?.base64 || acct.owner !== STREAMFLOW_PROGRAM_ID) continue;
      const decoded = decodeStreamflowStreamAccount(acct.base64);
      if (!decoded) continue;
      if (decoded.escrowTokens !== escrowAddr) continue;
      if (expectedMint && decoded.mint !== expectedMint) continue;
      return {
        programId: STREAMFLOW_PROGRAM_ID,
        streamAccount: cands[i],
        escrowAccount: escrowAddr,
        ...decoded,
        streamStateVerified: true,
        lockTermsVerified: decoded.nonCancelable === true
      };
    }
  } catch {
    // Fail-closed when Streamflow metadata decode/RPC fails
  }
  return null;
}

async function enrichHoldersWithPdaClassification(holders, mintInfo, opts, solscanAcctMeta = null) {
  if (!holders || !Array.isArray(holders.topHolders) || holders.topHolders.length === 0) {
    return { ...holders, ...emptyHolderClassificationSummary(0) };
  }

  const top10 = holders.topHolders.slice(0, 10).map((h) => ({ ...h, accountFrozen: null }));

  const missingOwnerIdxs = [];
  for (let i = 0; i < top10.length; i++) {
    if (!top10[i].owner && top10[i].address) missingOwnerIdxs.push(i);
  }
  if (missingOwnerIdxs.length > 0) {
    const addrs = missingOwnerIdxs.map((i) => top10[i].address);
    const resA = await fetchMultipleAccountsRaw(addrs, { rpcUrl: opts.rpcUrl });
    if (resA.ok && resA.accounts.length > 0) {
      for (let j = 0; j < missingOwnerIdxs.length; j++) {
        const acct = resA.accounts[j];
        if (!acct?.base64 || !acct?.owner) continue;
        const idx = missingOwnerIdxs[j];
        try {
          const decoded = decodeTokenAccount(top10[idx].address, acct.base64, acct.owner);
          top10[idx].owner = decoded.owner;
          top10[idx].accountFrozen = Boolean(decoded.isFrozen);
        } catch {
          // Leave owner null on malformed account
        }
      }
    }
  }

  const offCurveOwners = [];
  const offCurveSet = new Set();
  for (const h of top10) {
    if (h.owner && !isOnEd25519CurveSolana(h.owner) && !offCurveSet.has(h.owner)) {
      offCurveSet.add(h.owner);
      offCurveOwners.push(h.owner);
    }
  }

  const ownerAccountMap = new Map();
  if (offCurveOwners.length > 0) {
    const resB = await fetchMultipleAccountsRaw(offCurveOwners, { rpcUrl: opts.rpcUrl });
    if (resB.ok && resB.accounts.length > 0) {
      for (let i = 0; i < offCurveOwners.length; i++) {
        ownerAccountMap.set(offCurveOwners[i], resB.accounts[i] ?? null);
      }
    }
  }

  for (const h of top10) {
    const ssMeta = solscanAcctMeta?.get(h.owner) || solscanAcctMeta?.get(h.address) || null;
    if (ssMeta) {
      h.accountLabel = ssMeta.accountLabel || h.knownLabel || null;
      h.accountTags = ssMeta.accountTags || [];
      h.fundedBy = ssMeta.fundedBy || null;
      h.fundedByTx = ssMeta.fundedByTx || null;
      h.fundedByMeta = h.fundedBy && solscanAcctMeta?.get(h.fundedBy) ? solscanAcctMeta.get(h.fundedBy) : null;
      if (!h.knownLabel && ssMeta.accountLabel) h.knownLabel = ssMeta.accountLabel;
    } else {
      h.accountLabel = h.knownLabel || null;
      h.accountTags = h.accountTags || [];
      h.fundedBy = h.fundedBy || null;
    }
    const cls = classifyHolderOwner({
      owner: h.owner,
      knownLabel: h.knownLabel,
      ownerAccount: h.owner ? (ownerAccountMap.get(h.owner) ?? null) : null
    });
    Object.assign(h, cls);
    const excl = classifyHolderExclusionTags(h);
    h.isPoolOrDex = excl.isPoolOrDex;
    h.isCex = excl.isCex;
    if (!h.accountLabel && h.owner && KNOWN_CEX_OWNERS.has(h.owner)) {
      h.accountLabel = KNOWN_CEX_OWNERS.get(h.owner);
    }
  }

  // v1.4.6 — Verify self-owned SPL Token Escrow PDAs (e.g. Streamflow vesting vaults) on-chain via fundedByTx.
  // Unverified custom-program PDAs remain strictly fail-closed ("unverified-pda").
  const escrowProbes = top10
    .filter((h) => h.ownerType === "unverified-pda" && h.pdaKind === "self-owned-token-escrow" && h.fundedByTx)
    .slice(0, 2);
  for (const h of escrowProbes) {
    try {
      const txRes = await fetchParsedTransactionRpc(h.fundedByTx, { rpcUrl: opts.rpcUrl, timeoutMs: 3500 });
      const matched = txRes.ok ? extractVerifiedProtocolFromTx(txRes.transaction, h.owner) : null;
      if (matched) {
        let lockTerms = null;
        if (matched.requiresLockTermsVerification && matched.programId === STREAMFLOW_PROGRAM_ID) {
          lockTerms = await probeStreamflowLockTerms(h.owner, mintInfo.mint, matched.instructionAccounts, opts);
        }
        const upgraded = classifyHolderOwner({
          owner: h.owner,
          knownLabel: h.knownLabel,
          ownerAccount: h.owner ? (ownerAccountMap.get(h.owner) ?? null) : null,
          verifiedInitProgramId: matched.programId,
          lockTerms
        });
        Object.assign(h, upgraded, {
          verifiedViaTx: h.fundedByTx,
          ...(lockTerms ? {
            cancelableBySender: lockTerms.cancelableBySender,
            cancelableByRecipient: lockTerms.cancelableByRecipient,
            unlockTs: lockTerms.endTime
          } : {})
        });
        const reExcl = classifyHolderExclusionTags(h);
        h.isPoolOrDex = reExcl.isPoolOrDex;
        h.isCex = reExcl.isCex;
      }
    } catch {
      // Fail-closed: leave as unverified-pda when RPC tx lookup fails
    }
  }

  const totalSupplyBig = toBigIntAmount(mintInfo.supplyRaw);
  const classifiedCount = top10.filter((h) => h.ownerType !== "unknown").length;
  if (classifiedCount === 0 || totalSupplyBig <= 0n) {
    return {
      ...holders,
      topHolders: top10,
      ...emptyHolderClassificationSummary(top10.length)
    };
  }

  let sumTop10Big = 0n;
  let verifiedSumBig = 0n;
  let multisigSumBig = 0n;
  let unverifiedSumBig = 0n;
  let eoaSumBig = 0n;
  let verifiedCount = 0;
  let multisigCount = 0;
  let unverifiedCount = 0;
  let eoaCount = 0;
  let unknownCount = 0;
  const ownerTotals = new Map();

  for (const h of top10) {
    const amt = toBigIntAmount(h.amountRaw);
    sumTop10Big += amt;
    const isVerifiedSafePda = isRegistryVerifiedProtocolPda(h);
    if (isVerifiedSafePda) {
      verifiedCount += 1;
      verifiedSumBig += amt;
    } else if (h.ownerType === "multisig-pda") {
      multisigCount += 1;
      multisigSumBig += amt;
    } else if (h.ownerType === "unverified-pda" || h.ownerType === "verified-protocol-pda") {
      unverifiedCount += 1;
      unverifiedSumBig += amt;
    } else if (h.ownerType === "eoa-wallet") {
      eoaCount += 1;
      eoaSumBig += amt;
    } else {
      unknownCount += 1;
    }
    if (h.owner) {
      ownerTotals.set(h.owner, (ownerTotals.get(h.owner) ?? 0n) + amt);
    }
  }

  const pctOf = (partBig) => {
    if (partBig <= 0n) return { pctNumber: 0, pctFormatted: "0.00%" };
    if (sumTop10Big <= totalSupplyBig) {
      return computeExactSharePct(partBig, totalSupplyBig);
    }
    const baseTop10 = typeof holders.top10Pct === "number" ? Math.min(100, holders.top10Pct) : 100;
    const ratio = Number((partBig * 1_000_000n) / sumTop10Big) / 1_000_000;
    const num = Math.min(100, Math.round(baseTop10 * ratio * 10000) / 10000);
    return { pctNumber: num, pctFormatted: `${num.toFixed(2)}%` };
  };

  const verifiedShare = pctOf(verifiedSumBig);
  const multisigShare = pctOf(multisigSumBig);
  const unverifiedShare = pctOf(unverifiedSumBig);
  const eoaShare = pctOf(eoaSumBig);
  const effectiveShare = pctOf(sumTop10Big - verifiedSumBig);

  let topOwnerBig = 0n;
  for (const v of ownerTotals.values()) {
    if (v > topOwnerBig) topOwnerBig = v;
  }
  const topOwnerShare = ownerTotals.size > 0 ? pctOf(topOwnerBig) : null;

  // v2.3.1 EX08/JG03: Preserve ranks #11..#50 in topHolders so F-04 Sybil split detection runs on full Top-20/Top-50!
  const preservedTail = Array.isArray(holders.topHolders) ? holders.topHolders.slice(top10.length) : [];
  return {
    ...holders,
    topHolders: [...top10, ...preservedTail],
    verifiedProtocolVaultCount: verifiedCount,
    verifiedProtocolVaultPct: verifiedShare.pctNumber,
    verifiedProtocolVaultPctFormatted: verifiedShare.pctFormatted,
    multisigPdaCount: multisigCount,
    multisigPdaPct: multisigShare.pctNumber,
    unverifiedPdaCount: unverifiedCount,
    unverifiedPdaPct: unverifiedShare.pctNumber,
    eoaWalletCount: eoaCount,
    eoaTop10Pct: eoaShare.pctNumber,
    eoaTop10PctFormatted: eoaShare.pctFormatted,
    unknownOwnerCount: unknownCount,
    effectiveTop10Pct: effectiveShare.pctNumber,
    effectiveTop10PctFormatted: effectiveShare.pctFormatted,
    distinctOwnerCount: ownerTotals.size > 0 ? ownerTotals.size : null,
    topOwnerPct: topOwnerShare ? topOwnerShare.pctNumber : null,
    topOwnerPctFormatted: topOwnerShare ? topOwnerShare.pctFormatted : "N/A"
  };
}

function buildHolderConcentration({ mintInfo, rpcLargest, rugCheck, jupiterMeta, solscanHolders }) {
  if (mintInfo.isNativeWrappedSol || mintInfo.supplyRaw === "0") {
    return {
      source: "native-sol",
      sourceLabel: "Native Wrapped SOL (dynamic lamport supply)",
      rpcNote: "WSOL mint account stores supply=0 by protocol design; holder concentration is N/A.",
      totalHolders: jupiterMeta?.holderCount ?? null,
      top10Pct: null,
      top1Pct: null,
      topHolders: []
    };
  }

  const totalSupplyBig = toBigIntAmount(mintInfo.supplyRaw);

  // Prefer Solscan Pro Top-50 when Solscan returned deeper coverage (>20 holders) than RPC's 20-account ceiling (JG03)!
  if (Array.isArray(solscanHolders) && solscanHolders.length > 20) {
    const top50Raw = solscanHolders.slice(0, 50);
    let sumTop10 = 0n;
    let sumTop20 = 0n;
    let sumTop25 = 0n;
    let sumTop50 = 0n;
    const topHolders = top50Raw.map((h, i) => {
      const amtBig = toBigIntAmount(String(h.amount ?? "0"));
      if (i < 10) sumTop10 += amtBig;
      if (i < 20) sumTop20 += amtBig;
      if (i < 25) sumTop25 += amtBig;
      sumTop50 += amtBig;
      const share =
        amtBig <= totalSupplyBig && amtBig > 0n
          ? computeExactSharePct(amtBig, totalSupplyBig)
          : { pctNumber: Number(h.percentage || 0), pctFormatted: `${Number(h.percentage || 0).toFixed(2)}%` };
      return {
        rank: i + 1,
        address: h.address || h.token_account || h.owner,
        owner: h.owner || null,
        amountRaw: amtBig.toString(),
        amountDisplay: addCommas(formatTokenAmount(amtBig, mintInfo.decimals, Math.min(mintInfo.decimals, 2))),
        pct: share.pctNumber,
        pctFormatted: share.pctFormatted,
        knownLabel: null,
        insider: false
      };
    });
    const totalShare =
      sumTop10 <= totalSupplyBig && sumTop10 > 0n
        ? computeExactSharePct(sumTop10, totalSupplyBig)
        : { pctNumber: Math.min(100, topHolders.slice(0, 10).reduce((acc, h) => acc + h.pct, 0)), pctFormatted: `${Math.min(100, topHolders.slice(0, 10).reduce((acc, h) => acc + h.pct, 0)).toFixed(2)}%` };
    return {
      source: "solscan-indexed",
      sourceLabel: "Solscan Pro API v2 Top-50 Holders + Exact On-Chain Supply BigInt",
      rpcNote: null,
      totalHolders: jupiterMeta?.holderCount ?? rugCheck.totalHolders ?? null,
      top10Pct: totalShare.pctNumber,
      top10PctFormatted: totalShare.pctFormatted,
      top20Pct: sumTop20 <= totalSupplyBig && sumTop20 > 0n ? computeExactSharePct(sumTop20, totalSupplyBig).pctNumber : Math.min(100, topHolders.slice(0, 20).reduce((a, h) => a + h.pct, 0)),
      top25Pct: topHolders.length >= 25 ? (sumTop25 <= totalSupplyBig && sumTop25 > 0n ? computeExactSharePct(sumTop25, totalSupplyBig).pctNumber : Math.min(100, topHolders.slice(0, 25).reduce((a, h) => a + h.pct, 0))) : null,
      top50Pct: topHolders.length >= 30 ? (sumTop50 <= totalSupplyBig && sumTop50 > 0n ? computeExactSharePct(sumTop50, totalSupplyBig).pctNumber : Math.min(100, topHolders.reduce((a, h) => a + h.pct, 0))) : null,
      inspectedHolderCount: topHolders.length,
      top1Pct: topHolders[0]?.pct ?? 0,
      topHolders
    };
  }

  if (rpcLargest.ok && rpcLargest.accounts.length > 0) {
    const top20Raw = rpcLargest.accounts.slice(0, 20);
    let sumTop10 = 0n;
    let sumTop20 = 0n;
    const topHolders = top20Raw.map((acct, i) => {
      const amtBig = toBigIntAmount(acct.amount);
      if (i < 10) sumTop10 += amtBig;
      sumTop20 += amtBig;
      const share = computeExactSharePct(amtBig, totalSupplyBig);
      return {
        rank: i + 1,
        address: acct.address,
        owner: null,
        amountRaw: amtBig.toString(),
        amountDisplay: addCommas(formatTokenAmount(amtBig, mintInfo.decimals, Math.min(mintInfo.decimals, 2))),
        pct: share.pctNumber,
        pctFormatted: share.pctFormatted,
        knownLabel: null,
        insider: false
      };
    });
    const totalShare = computeExactSharePct(sumTop10, totalSupplyBig);
    const top20Share = computeExactSharePct(sumTop20, totalSupplyBig);
    return {
      source: "rpc-live",
      sourceLabel: `Solana RPC Live (${new URL(rpcLargest.endpoint).host})`,
      rpcNote: null,
      totalHolders: jupiterMeta?.holderCount ?? rugCheck.totalHolders ?? null,
      top10Pct: totalShare.pctNumber,
      top10PctFormatted: totalShare.pctFormatted,
      top20Pct: top20Share.pctNumber,
      inspectedHolderCount: topHolders.length,
      inspectedSupplyPct: top20Share.pctNumber,
      top1Pct: topHolders[0]?.pct ?? 0,
      topHolders
    };
  }

  // Optional Solscan /token/holders tier when SOLSCAN_API_KEY is active and public RPC throttles
  if (Array.isArray(solscanHolders) && solscanHolders.length > 0) {
    const top50Raw = solscanHolders.slice(0, 50);
    let sumTop10 = 0n;
    let sumTop20 = 0n;
    let sumTop50 = 0n;
    const topHolders = top50Raw.map((h, i) => {
      const amtBig = toBigIntAmount(String(h.amount ?? "0"));
      if (i < 10) sumTop10 += amtBig;
      if (i < 20) sumTop20 += amtBig;
      sumTop50 += amtBig;
      const share =
        amtBig <= totalSupplyBig && amtBig > 0n
          ? computeExactSharePct(amtBig, totalSupplyBig)
          : { pctNumber: Number(h.percentage || 0), pctFormatted: `${Number(h.percentage || 0).toFixed(2)}%` };
      return {
        rank: i + 1,
        address: h.address || h.token_account || h.owner,
        owner: h.owner || null,
        amountRaw: amtBig.toString(),
        amountDisplay: addCommas(formatTokenAmount(amtBig, mintInfo.decimals, Math.min(mintInfo.decimals, 2))),
        pct: share.pctNumber,
        pctFormatted: share.pctFormatted,
        knownLabel: null,
        insider: false
      };
    });
    const totalShare =
      sumTop10 <= totalSupplyBig && sumTop10 > 0n
        ? computeExactSharePct(sumTop10, totalSupplyBig)
        : {
            pctNumber: Math.min(100, topHolders.reduce((acc, h) => acc + h.pct, 0)),
            pctFormatted: `${Math.min(100, topHolders.reduce((acc, h) => acc + h.pct, 0)).toFixed(2)}%`
          };
    return {
      source: "solscan-indexed",
      sourceLabel: "Solscan Pro API v2 Holders + Exact On-Chain Supply BigInt",
      rpcNote: null,
      totalHolders: jupiterMeta?.holderCount ?? rugCheck.totalHolders ?? null,
      top10Pct: totalShare.pctNumber,
      top10PctFormatted: totalShare.pctFormatted,
      top20Pct: sumTop20 <= totalSupplyBig && sumTop20 > 0n ? computeExactSharePct(sumTop20, totalSupplyBig).pctNumber : Math.min(100, topHolders.slice(0, 20).reduce((a, h) => a + h.pct, 0)),
      top25Pct: topHolders.length >= 25 ? Math.min(100, Math.round(topHolders.slice(0, 25).reduce((a, h) => a + h.pct, 0) * 100) / 100) : null,
      top50Pct: topHolders.length >= 30 ? (sumTop50 <= totalSupplyBig && sumTop50 > 0n ? computeExactSharePct(sumTop50, totalSupplyBig).pctNumber : Math.min(100, topHolders.reduce((a, h) => a + h.pct, 0))) : null,
      inspectedHolderCount: topHolders.length,
      top1Pct: topHolders[0]?.pct ?? 0,
      topHolders
    };
  }

  if (rugCheck.ok && rugCheck.holders.length > 0) {
    const top50Raw = rugCheck.holders.slice(0, 50);
    let sumTop10 = 0n;
    let sumTop20 = 0n;
    let sumTop50 = 0n;
    const topHolders = top50Raw.map((h, i) => {
      const amtBig = toBigIntAmount(h.amountRaw);
      if (i < 10) sumTop10 += amtBig;
      if (i < 20) sumTop20 += amtBig;
      sumTop50 += amtBig;
      const share =
        amtBig <= totalSupplyBig
          ? computeExactSharePct(amtBig, totalSupplyBig)
          : { pctNumber: h.reportedPct ?? 0, pctFormatted: `${(h.reportedPct ?? 0).toFixed(2)}%` };
      return {
        rank: i + 1,
        address: h.address,
        owner: h.owner,
        amountRaw: amtBig.toString(),
        amountDisplay: addCommas(formatTokenAmount(amtBig, mintInfo.decimals, Math.min(mintInfo.decimals, 2))),
        pct: share.pctNumber,
        pctFormatted: share.pctFormatted,
        knownLabel: h.knownLabel,
        insider: h.insider
      };
    });
    const totalShare =
      sumTop10 <= totalSupplyBig
        ? computeExactSharePct(sumTop10, totalSupplyBig)
        : {
            pctNumber: Math.min(100, topHolders.reduce((acc, h) => acc + h.pct, 0)),
            pctFormatted: `${Math.min(100, topHolders.reduce((acc, h) => acc + h.pct, 0)).toFixed(2)}%`
          };
    return {
      source: "rugcheck-indexed",
      sourceLabel: "Indexed Fallback: RugCheck + Exact On-Chain Supply BigInt",
      rpcNote: `Public RPC getTokenLargestAccounts throttled/blocked (${rpcLargest.reason}); set SOLANA_RPC_URL or SOLSCAN_API_KEY for direct scan.`,
      totalHolders: jupiterMeta?.holderCount ?? rugCheck.totalHolders ?? null,
      top10Pct: totalShare.pctNumber,
      top10PctFormatted: totalShare.pctFormatted,
      top20Pct: sumTop20 <= totalSupplyBig && sumTop20 > 0n ? computeExactSharePct(sumTop20, totalSupplyBig).pctNumber : Math.min(100, topHolders.slice(0, 20).reduce((a, h) => a + h.pct, 0)),
      top25Pct: topHolders.length >= 25 ? Math.min(100, Math.round(topHolders.slice(0, 25).reduce((a, h) => a + h.pct, 0) * 100) / 100) : null,
      top50Pct: topHolders.length >= 30 ? (sumTop50 <= totalSupplyBig && sumTop50 > 0n ? computeExactSharePct(sumTop50, totalSupplyBig).pctNumber : Math.min(100, topHolders.reduce((a, h) => a + h.pct, 0))) : null,
      inspectedHolderCount: topHolders.length,
      top1Pct: topHolders[0]?.pct ?? 0,
      jupiterAuditTop10Pct: jupiterMeta?.topHoldersPctAudit ?? null,
      topHolders
    };
  }

  if (typeof jupiterMeta?.topHoldersPctAudit === "number") {
    return {
      source: "jupiter-audit",
      sourceLabel: "Indexed Fallback: Jupiter Tokens v2 Audit Summary",
      rpcNote: `Public RPC getTokenLargestAccounts throttled/blocked (${rpcLargest.reason}); set SOLANA_RPC_URL or SOLSCAN_API_KEY for per-account breakdown.`,
      totalHolders: jupiterMeta.holderCount ?? null,
      top10Pct: jupiterMeta.topHoldersPctAudit,
      top10PctFormatted: `${jupiterMeta.topHoldersPctAudit.toFixed(2)}%`,
      top1Pct: null,
      topHolders: []
    };
  }

  return {
    source: "unavailable",
    sourceLabel: "Unavailable on unauthenticated public RPC",
    rpcNote: `Public RPC getTokenLargestAccounts failed (${rpcLargest.reason}). Provide SOLANA_RPC_URL or SOLSCAN_API_KEY to enable.`,
    totalHolders: jupiterMeta?.holderCount ?? null,
    top10Pct: null,
    top10PctFormatted: "N/A",
    top1Pct: null,
    topHolders: []
  };
}

/**
 * Build a deterministic offline mock inspection report (?mock=1) that runs through the EXACT
 * SAME risk, 5-state signal, integration-readiness, wash-volume, and LazorKit guardrail rules.
 */
export function buildMockInspectionReport(mintOrSymbol) {
  const { mint } = resolveMintInput(mintOrSymbol);
  const key = String(mintOrSymbol || "").trim();
  const upper = key.toUpperCase();
  const nowSec = Math.floor(Date.now() / 1000);

  const isWashDemo = key.includes("7xWashBotDemo") || upper === "SOLC" || upper === "WASH" || upper === "CABAL";
  const isSpoofDemo = key.includes("5xSpoofDemo") || upper === "SPOOF";
  const isPumpClean = key.includes("9xPumpCleanDemo") || upper === "GOONM" || upper === "PUMP";
  const isPyusd = upper === "PYUSD" || mint === "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo";
  const ALLOWED_MOCK_FIXTURES = new Set(["BONK", "SAFE", "CLEAN", "DEZXAZ8Z7PNRNRJJZ3WXBORGIXCA6XJNB7YAB1PPB263"]);
  if (!key || (!isWashDemo && !isSpoofDemo && !isPumpClean && !isPyusd && !ALLOWED_MOCK_FIXTURES.has(upper))) {
    throw new Error(`Unknown mock fixture "${key}": --mock only supports deterministic fixtures (SOLC, wash, spoof, pump, PYUSD, BONK) and never fabricates a clean result for live mints.`);
  }

  const resolvedMint = isValidSolanaAddress(mint)
    ? mint
    : isWashDemo
      ? "7xWashBotDemo11111111111111111111111111pump"
      : isSpoofDemo
        ? "5xSpoofDemo11111111111111111111111111111111"
        : isPumpClean
          ? "9xPumpCleanDemo111111111111111111111111pump"
          : "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";

  const identity = isWashDemo
    ? { mint: resolvedMint, symbol: "SOLC", name: "Solana WashBot Demo", icon: null, isVerified: false, organicScore: 14.2, priceUsd: 0.0012, mcapUsd: 120_000, fdvUsd: 120_000, priceChange24h: -68.5 }
    : isSpoofDemo
      ? { mint: resolvedMint, symbol: "USD\u202EC", name: "USD Coin \u2705\u200B", icon: null, isVerified: false, organicScore: 8.0, priceUsd: 0.998, mcapUsd: 450_000, fdvUsd: 450_000, priceChange24h: -19.2 }
      : isPumpClean
        ? { mint: resolvedMint, symbol: "GOONM", name: "Goonman Demo", icon: null, isVerified: false, organicScore: 68.4, priceUsd: 0.0000406, mcapUsd: 40_629, fdvUsd: 40_629, priceChange24h: 21.4 }
        : isPyusd
          ? { mint: resolvedMint, symbol: "PYUSD", name: "PayPal USD", icon: null, isVerified: true, organicScore: 95.0, priceUsd: 1.0, mcapUsd: 690_000_000, fdvUsd: 690_000_000, priceChange24h: 0.01 }
          : { mint: resolvedMint, symbol: "BONK", name: "Bonk", icon: null, isVerified: true, organicScore: 96.4, priceUsd: 0.0000184, mcapUsd: 1_420_000_000, fdvUsd: 1_420_000_000, priceChange24h: 3.8 };

  const mintInfo = {
    mint: resolvedMint,
    address: resolvedMint,
    programId: isPyusd ? "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb" : "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
    tokenStandard: isPyusd ? "Token-2022" : "SPL Token",
    isToken2022: isPyusd,
    isNativeWrappedSol: false,
    accountBytes: isPyusd ? 866 : 82,
    decimals: isPyusd ? 6 : 5,
    supplyRaw: "100000000000000",
    supplyExact: "1000000000",
    supplyDisplay: "1,000,000,000",
    isInitialized: true,
    mintAuthority: isSpoofDemo ? "SpoofAuth1111111111111111111111111111111111" : isPyusd ? "DRXA1H9SjZPyPCEeuAWpfwk8GqVW6dZsKFAtdfpFwApX" : null,
    freezeAuthority: isSpoofDemo ? "SpoofAuth1111111111111111111111111111111111" : isPyusd ? "2apBGMsS6ti9RyF5TwQTDswXBWskiJP2LD4cUEDqYJjk" : null,
    extensions: isPyusd ? [{ typeId: 12, name: "PermanentDelegate", byteLength: 32, data: { delegate: "2apBGMsS6ti9RyF5TwQTDswXBWskiJP2LD4cUEDqYJjk" } }] : [],
    extensionSummary: {
      names: isPyusd ? ["PermanentDelegate"] : [],
      hasActiveTransferFee: false,
      transferFeeBps: 0,
      permanentDelegate: isPyusd ? "2apBGMsS6ti9RyF5TwQTDswXBWskiJP2LD4cUEDqYJjk" : null,
      transferHookProgram: null,
      defaultAccountState: null,
      isNonTransferable: false,
      isPaused: false,
      mintCloseAuthority: null
    }
  };

  const sharedFunder = "FunderCluster999999999999999999999999999999";
  const rawHolders = isWashDemo
    ? [
        { rank: 1, address: "PoolVault1111111111111111111111111111111111", owner: "5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1", amountRaw: "20000000000000", amountDisplay: "200,000,000", pct: 20.0, pctFormatted: "20.00%", ownerType: "verified-protocol-pda", pdaControllerLabel: "Pump.fun AMM Pool", knownLabel: "Pump.fun AMM Pool", accountLabel: "Pump.fun AMM Pool", accountTags: ["pool", "dex"], fundedBy: null, insider: false },
        { rank: 2, address: "WashWhaleA111111111111111111111111111111111", owner: "WashWhaleA111111111111111111111111111111111", amountRaw: "38400000000000", amountDisplay: "384,000,000", pct: 38.4, pctFormatted: "38.40%", ownerType: "eoa-wallet", knownLabel: null, accountLabel: null, accountTags: [], fundedBy: sharedFunder, insider: true },
        { rank: 3, address: "WashWhaleB111111111111111111111111111111111", owner: "WashWhaleB111111111111111111111111111111111", amountRaw: "19200000000000", amountDisplay: "192,000,000", pct: 19.2, pctFormatted: "19.20%", ownerType: "eoa-wallet", knownLabel: null, accountLabel: null, accountTags: [], fundedBy: sharedFunder, insider: true },
        { rank: 4, address: "WashWhaleC111111111111111111111111111111111", owner: "WashWhaleC111111111111111111111111111111111", amountRaw: "8400000000000", amountDisplay: "84,000,000", pct: 8.4, pctFormatted: "8.40%", ownerType: "eoa-wallet", knownLabel: null, accountLabel: null, accountTags: [], fundedBy: sharedFunder, insider: false }
      ]
    : [
        { rank: 1, address: "PoolVault1111111111111111111111111111111111", owner: "5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1", amountRaw: "17400000000000", amountDisplay: "174,000,000", pct: 17.4, pctFormatted: "17.40%", ownerType: "verified-protocol-pda", pdaControllerLabel: "Raydium / Pump AMM", knownLabel: "Raydium AMM Pool", accountLabel: "Raydium AMM Pool", accountTags: ["pool", "dex"], fundedBy: null, insider: false },
        { rank: 2, address: "BinanceHot111111111111111111111111111111111", owner: "BinanceHot111111111111111111111111111111111", amountRaw: "12600000000000", amountDisplay: "126,000,000", pct: 12.6, pctFormatted: "12.60%", ownerType: "eoa-wallet", knownLabel: "Binance Hot Wallet", accountLabel: "Binance Hot Wallet", accountTags: ["cex", "exchange"], fundedBy: null, insider: false },
        { rank: 3, address: "HolderEoa1111111111111111111111111111111111", owner: "HolderEoa1111111111111111111111111111111111", amountRaw: "4100000000000", amountDisplay: "41,000,000", pct: 4.1, pctFormatted: "4.10%", ownerType: "eoa-wallet", knownLabel: "FOMO Trader", accountLabel: "FOMO Trader", accountTags: ["fomo"], fundedBy: "DistinctFunderA1111111111111111111111111111", insider: false },
        { rank: 4, address: "HolderEoa2222222222222222222222222222222222", owner: "HolderEoa2222222222222222222222222222222222", amountRaw: "3200000000000", amountDisplay: "32,000,000", pct: 3.2, pctFormatted: "3.20%", ownerType: "eoa-wallet", knownLabel: null, accountLabel: null, accountTags: [], fundedBy: "DistinctFunderB2222222222222222222222222222", insider: false }
      ];

  const topHolders = rawHolders.map((h) => ({ ...h, ...classifyHolderExclusionTags(h) }));
  const top10Pct = Math.round(topHolders.reduce((s, h) => s + h.pct, 0) * 100) / 100;
  const poolPct = Math.round(topHolders.filter((h) => h.isPoolOrDex).reduce((s, h) => s + h.pct, 0) * 100) / 100;
  const effPct = Math.round((top10Pct - poolPct) * 100) / 100;

  const holders = {
    source: "mock-fixture",
    sourceLabel: "Offline Mock Fixture (Solscan Pro API v2 + 1-Hop PDA)",
    rpcNote: "Mock demo mode (?mock=1) — running the exact same SolScope rule & signal engine with zero outbound calls.",
    totalHolders: isWashDemo ? 142 : isPumpClean ? 436 : 925_000,
    top10Pct,
    top10PctFormatted: `${top10Pct.toFixed(2)}%`,
    top1Pct: topHolders[0].pct,
    effectiveTop10Pct: effPct,
    effectiveTop10PctFormatted: `${effPct.toFixed(2)}%`,
    verifiedProtocolVaultCount: 1,
    verifiedProtocolVaultPct: poolPct,
    verifiedProtocolVaultPctFormatted: `${poolPct.toFixed(2)}%`,
    eoaWalletCount: topHolders.length - 1,
    distinctOwnerCount: topHolders.length,
    topOwnerPct: topHolders[0].pct,
    topOwnerPctFormatted: topHolders[0].pctFormatted,
    topHolders
  };

  const pools = isWashDemo
    ? {
        poolCount: 1,
        totalLiquidityUsd: 8_200,
        totalVolume24hUsd: 210_000,
        topPoolLiquidityUsd: 8_200,
        topPoolDex: "pumpswap",
        topPools: [{ source: "mock", dexId: "pumpswap", poolType: "CPMM", pairAddress: "MockPoolWash111", url: "https://dexscreener.com", baseSymbol: "SOLC", quoteSymbol: "SOL", priceUsd: 0.0012, liquidityUsd: 8_200, volume24hUsd: 210_000, buys24h: 190, sells24h: 34, buys5m: 12, sells5m: 41, priceChange5m: -54.2, priceChange24h: -68.5, pairCreatedAt: Date.now() - 5 * 3600 * 1000, feeRateBps: 25 }]
      }
    : isPumpClean
      ? {
          poolCount: 2,
          totalLiquidityUsd: 12_435,
          totalVolume24hUsd: 48_920,
          topPoolLiquidityUsd: 10_200,
          topPoolDex: "pumpswap",
          topPools: [{ source: "mock", dexId: "pumpswap", poolType: "CPMM", pairAddress: "MockPoolPump111", url: "https://dexscreener.com", baseSymbol: "GOONM", quoteSymbol: "SOL", priceUsd: 0.0000406, liquidityUsd: 12_435, volume24hUsd: 48_920, buys24h: 320, sells24h: 295, buys5m: 34, sells5m: 38, priceChange5m: -13.3, priceChange24h: 21.4, pairCreatedAt: Date.now() - 2 * 3600 * 1000, feeRateBps: 25 }]
        }
      : {
          poolCount: 5,
          totalLiquidityUsd: 4_850_000,
          totalVolume24hUsd: 24_900_000,
          topPoolLiquidityUsd: 2_100_000,
          topPoolDex: "raydium",
          topPools: [{ source: "mock", dexId: "raydium", poolType: "Concentrated", pairAddress: "MockPoolBonk111", url: "https://dexscreener.com", baseSymbol: identity.symbol, quoteSymbol: "SOL", priceUsd: identity.priceUsd, liquidityUsd: 2_100_000, volume24hUsd: 11_400_000, buys24h: 4820, sells24h: 4510, buys5m: 64, sells5m: 58, priceChange5m: 0.4, priceChange24h: identity.priceChange24h, pairCreatedAt: Date.now() - 365 * 86400 * 1000, feeRateBps: 25 }]
        };

  const slippage = {
    topPoolLiquidityUsd: pools.topPoolLiquidityUsd,
    lpFeeBpsUsed: 25,
    transferFeeBpsUsed: 0,
    effective10kRoundTripBps: isWashDemo ? 2480 : isPumpClean ? 1650 : 28.4,
    rows: [
      { tradeUsd: 100, constantProduct: { available: true, oneWayImpactBps: isWashDemo ? 120 : 1.2, roundTripModelBps: isWashDemo ? 290 : 52.4, roundTripLossUsd: isWashDemo ? 2.9 : 0.52 }, jupiterLive: { available: true, roundTripBps: isWashDemo ? 310 : 12.1, roundTripLossUsd: isWashDemo ? 3.1 : 0.12, quoteSymbol: "USDC", buyRoute: ["Raydium CLMM"] }, modelVsLiveDeltaBps: isWashDemo ? 20 : -40.3 },
      { tradeUsd: 1000, constantProduct: { available: true, oneWayImpactBps: isWashDemo ? 1080 : 9.5, roundTripModelBps: isWashDemo ? 2210 : 69.0, roundTripLossUsd: isWashDemo ? 221.0 : 6.9 }, jupiterLive: { available: true, roundTripBps: isWashDemo ? 2350 : 18.4, roundTripLossUsd: isWashDemo ? 235.0 : 1.84, quoteSymbol: "USDC", buyRoute: ["Raydium CLMM", "Whirlpool"] }, modelVsLiveDeltaBps: isWashDemo ? 140 : -50.6 },
      { tradeUsd: 10000, constantProduct: { available: true, oneWayImpactBps: isWashDemo ? 5500 : 95.0, roundTripModelBps: isWashDemo ? 11050 : 240.0, roundTripLossUsd: isWashDemo ? 11050 : 240 }, jupiterLive: { available: true, roundTripBps: isWashDemo ? 2480 : 28.4, roundTripLossUsd: isWashDemo ? 2480 : 28.4, quoteSymbol: "USDC", buyRoute: ["Raydium CLMM", "Meteora DLMM"] }, modelVsLiveDeltaBps: isWashDemo ? -8570 : -211.6 }
    ]
  };

  const solscan = {
    enabled: true,
    mode: "mock-demo",
    endpointsCalled: [
      "mock:/v2.0/token/meta",
      "mock:/v2.0/token/statistic",
      "mock:/v2.0/token/holders",
      "mock:/v2.0/account/metadata/multi",
      "mock:/v2.0/token/defi/activities",
      "mock:/v2.0/token/historical-data",
      "mock:/v2.0/token/price-ohlcv"
    ],
    statistic: {
      liquidityUsd: pools.totalLiquidityUsd,
      marketCapUsd: identity.mcapUsd,
      numPool: pools.poolCount,
      buyVolume5m: pools.topPools[0].buys5m,
      sellVolume5m: pools.topPools[0].sells5m,
      price5mChangePct: pools.topPools[0].priceChange5m,
      traderTop5VolumePct24h: isWashDemo ? 99.42 : isSpoofDemo ? 88.1 : isPumpClean ? 7.7 : 24.91,
      holderTop1BalancePct: topHolders[0].pct,
      firstListingTime: Math.floor(pools.topPools[0].pairCreatedAt / 1000),
      updatedTime: nowSec,
      platform: isWashDemo || isPumpClean ? "pumpfun" : isSpoofDemo ? "raydium_launchlab" : null
    },
    topTraders1h: {
      totalSwaps: isWashDemo ? 186 : 199,
      uniqueTraders: isWashDemo ? 9 : 142,
      totalVolumeUsd: isWashDemo ? 41_200 : 128_450,
      coverageMinutes: isWashDemo ? 58 : 7,
      truncatedAtLimit: !isWashDemo,
      traders: isWashDemo
        ? [
            { address: "WashBot111111111111111111111111111111111111", swaps: 64, buyUsd: 9800, sellUsd: 9950, volumeUsd: 19750, sharePct: 47.94 },
            { address: "WashBot222222222222222222222222222222222222", swaps: 52, buyUsd: 7200, sellUsd: 7100, volumeUsd: 14300, sharePct: 34.71 },
            { address: "WashBot333333333333333333333333333333333333", swaps: 38, buyUsd: 3100, sellUsd: 3050, volumeUsd: 6150, sharePct: 14.93 }
          ]
        : [
            { address: "TraderA111111111111111111111111111111111111", swaps: 4, buyUsd: 5420, sellUsd: 4890, volumeUsd: 10310, sharePct: 8.03 },
            { address: "TraderB222222222222222222222222222222222222", swaps: 3, buyUsd: 3910, sellUsd: 3120, volumeUsd: 7030, sharePct: 5.47 },
            { address: "TraderC333333333333333333333333333333333333", swaps: 2, buyUsd: 2650, sellUsd: 2800, volumeUsd: 5450, sharePct: 4.24 }
          ]
    },
    history:
      isWashDemo || isPumpClean || isSpoofDemo
        ? null
        : {
            window: "30D",
            holdersStart: 882_000,
            holdersEnd: 925_000,
            holdersChangePct: 4.88,
            supplyChangePct: 0.0,
            volumeEarlierAvgUsd: 21_500_000,
            volumeRecentAvgUsd: 24_900_000,
            volumeRecentToEarlierRatio: 1.16,
            priceDrawdownPct: -18.4,
            candleCount: 30,
            historyDaysCount: 30
          }
  };

  const risk = computeExecutionRisk({
    transferHookProgram: null,
    mintInfo,
    holders,
    pools,
    slippage,
    jupiterMeta: { isVerified: identity.isVerified }
  });

  const walletClusters = buildMockClusterReport(isWashDemo || isSpoofDemo ? "SOLC" : isPumpClean ? "PUMP" : "PYUSD");
  const signals = evaluateTokenSignals({ identity, mintInfo, holders, pools, solscan, walletClusters });

  const report = {
    schemaVersion: "1.0.0",
    toolVersion: VERSION,
    inspectedAt: new Date().toISOString(),
    elapsedMs: 4,
    fromCache: false,
    mockMode: true,
    identity,
    mint: mintInfo,
    transferHookProgram: null,
    holders,
    pools,
    slippage,
    lpSafety: null,
    risk,
    signals,
    walletClusters,
    solscan: {
      enabled: true,
      mode: "mock-demo",
      statistic: solscan.statistic,
      topTraders1h: solscan.topTraders1h,
      history: solscan.history
    },
    telemetry: {
      rpcEndpoint: "mock://offline-fixture",
      rpcSlot: 389412880,
      rpcMintLatencyMs: 1,
      dexScreenerOk: true,
      dexScreenerLatencyMs: 1,
      raydiumOk: true,
      jupiterMetaOk: true,
      rugCheckOk: true,
      solscanEnabled: true,
      dataMode: "mock-demo",
      endpointsCalled: solscan.endpointsCalled
    }
  };
  report.integrationReadiness = buildIntegrationReadiness(report);
  report.marketInsights = buildMarketInsights({
    identity,
    mintInfo,
    holders,
    pools,
    slippage,
    risk,
    solscan,
    signals,
    walletClusters: report.walletClusters,
    transferHookProgram: report.transferHookProgram,
    lpSafety: report.lpSafety
  });
  report.lazorkitGuard = evaluateLazorKitGuard(report, { amountUsd: 1000, action: "swap", preset: "agent-wallet" });
  report.birdeye = buildMockBirdeyeBundle(mint);
  report.crossCheck = detectSourceDivergence({ mintInfo, pools, birdeye: report.birdeye, solscan });
  report.microscopeAlert = buildMicroscopeAlert(report);
  report.analystBrief = buildAnalystBrief(report);
  return report;
}

/**
 * Inspect any Solana mainnet SPL Token or Token-2022 mint.
 * @param {string} mintOrSymbol
 * @param {{ rpcUrl?: string, enableLiveQuotes?: boolean, fresh?: boolean, mock?: boolean, historyWindow?: string }} [opts]
 */
export async function inspectToken(mintOrSymbol, opts = {}) {
  if (opts.mock) {
    return buildMockInspectionReport(mintOrSymbol);
  }

  const { mint, preset } = resolveMintInput(mintOrSymbol);
  if (!isValidSolanaAddress(mint)) {
    throw new Error(`Invalid Solana mint address or preset symbol: "${mintOrSymbol}"`);
  }

  const cacheKey = `${mint}|${opts.rpcUrl || ""}|${opts.enableLiveQuotes !== false}|${opts.historyWindow || ""}|${hasSolscanApiKey()}|${hasBirdeyeApiKey()}|${opts.useVerifiedL2Proofs !== false}|${opts.offlineCapture === true}`;
  if (!opts.fresh && !opts.lpAccounts) {
    const cached = reportCache.get(cacheKey);
    if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
      return { ...cached.report, fromCache: true };
    }
  }

  const t0 = Date.now();
  const endpointsCalled = [
    "rpc:getAccountInfo",
    "rpc:getTokenLargestAccounts",
    "dexscreener:/latest/dex/tokens/:mint",
    "raydium:/pools/info/mint",
    "jupiter:/tokens/v2/search",
    "rugcheck:/v1/tokens/:mint/report"
  ];

  const [rawMint, rpcLargest, dexRes, raydiumRes, jupMetaRes, rugRes, solscanBundle, birdeyeBundle] = await Promise.all([
    fetchMintAccountRaw(mint, { rpcUrl: opts.rpcUrl }),
    fetchLargestAccountsRpc(mint, { rpcUrl: opts.rpcUrl }),
    fetchDexScreenerPools(mint),
    fetchRaydiumPools(mint),
    fetchJupiterTokenMeta(mint),
    fetchRugCheckHolders(mint),
    fetchSolscanTokenBundle(mint, { historyWindow: opts.historyWindow }),
    fetchBirdeyeTokenBundle(mint)
  ]);

  if (solscanBundle.enabled && solscanBundle.endpointsCalled.length > 0) {
    endpointsCalled.push(...solscanBundle.endpointsCalled);
  }
  if (birdeyeBundle.enabled && birdeyeBundle.endpointsCalled.length > 0) {
    endpointsCalled.push(...birdeyeBundle.endpointsCalled);
  }

  const mintInfo = decodeMintAccount(mint, rawMint.base64, rawMint.owner);

  const hookProgramId = mintInfo.isToken2022 ? mintInfo.extensionSummary.transferHookProgram : null;
  const hookPromise = hookProgramId ? inspectHookProgramSafe(hookProgramId, opts) : Promise.resolve(null);
  const extraMetaPromise = hookProgramId
    ? inspectExtraAccountMetaListSafe(mint, hookProgramId, opts)
    : Promise.resolve(null);

  const tfExts = mintInfo.isToken2022 && Array.isArray(mintInfo.extensions)
    ? mintInfo.extensions.filter((e) => e && (e.name === "TransferFeeConfig" || e.typeId === 1))
    : [];
  const transferFeeExt = tfExts.length === 1 && !tfExts[0].decodeError ? tfExts[0] : null;
  const epochPromise = transferFeeExt ? fetchEpochInfo({ rpcUrl: opts.rpcUrl }) : Promise.resolve(null);
  if (transferFeeExt) endpointsCalled.push("rpc:getEpochInfo");

  const baseHolders = buildHolderConcentration({
    mintInfo,
    rpcLargest,
    rugCheck: rugRes,
    jupiterMeta: jupMetaRes.token,
    solscanHolders: solscanBundle.holders
  });
  const holdersPromise = enrichHoldersWithPdaClassification(baseHolders, mintInfo, opts, solscanBundle.accountMeta);

  const enrichedPools = dexRes.pools.map((p) => {
    const ray = raydiumRes.byId.get(p.pairAddress);
    if (ray) {
      return {
        ...p,
        poolType: ray.poolType || p.poolType,
        feeRateBps: ray.feeRateBps ?? p.feeRateBps
      };
    }
    return p;
  });

  const poolQuoteOf = (p) => {
    const bm = p?.baseMint || p?.baseAddress || p?.baseToken?.address || null;
    const qm = p?.quoteMint || p?.quoteAddress || p?.quoteToken?.address || null;
    if (bm === mint) return qm;
    if (qm === mint) return bm;
    return qm;
  };
  const isMajorPoolEntry = (p) => {
    if (p?.isMajorQuote === true) return true;
    const other = poolQuoteOf(p);
    return Boolean(other && MAJOR_QUOTE_MINTS.has(other));
  };
  const majorFirstPools = [
    ...enrichedPools.filter(isMajorPoolEntry),
    ...enrichedPools.filter((p) => !isMajorPoolEntry(p))
  ];
  const topPools = majorFirstPools.slice(0, 8);
  const totalLiquidityUsd = enrichedPools.reduce((sum, p) => sum + (p.liquidityUsd || 0), 0);
  const totalVolume24hUsd = enrichedPools.reduce((sum, p) => sum + (p.volume24hUsd || 0), 0);
  const topPool = topPools[0] || null;

  // R-06 & EV-05: Compute summarizeDexPools BEFORE buildSlippageReport so non-major-quote pools cannot spoof CP slippage!
  const dexSummary = summarizeDexPools(enrichedPools, mint, Date.now());
  const hasExplicitQuoteMints = enrichedPools.some((p) => Boolean(p?.baseMint || p?.quoteMint || p?.baseAddress || p?.quoteAddress || p?.baseToken?.address || p?.quoteToken?.address));
  const matchedMajorTopPool = enrichedPools.find((p) => {
    const otherMint = poolQuoteOf(p);
    return otherMint ? MAJOR_QUOTE_MINTS.has(otherMint) : false;
  }) || (hasExplicitQuoteMints ? null : topPool);
  const slippageTopPoolLiqUsd = hasExplicitQuoteMints
    ? dexSummary.topPoolLiquidityUsd
    : (dexSummary.topPoolLiquidityUsd > 0 ? dexSummary.topPoolLiquidityUsd : (topPool?.liquidityUsd || 0));
  const slippageTopPoolFeeBps = matchedMajorTopPool?.feeRateBps || topPool?.feeRateBps || 25;

  const currentEpoch = await epochPromise;
  if (currentEpoch != null && transferFeeExt?.data && !transferFeeExt.decodeError) {
    const schedule = evaluateTransferFeeSchedule(transferFeeExt.data, currentEpoch);
    if (schedule) {
      mintInfo.extensionSummary.transferFeeSchedule = schedule;
      mintInfo.extensionSummary.transferFeeBps = schedule.effectiveBasisPoints;
      mintInfo.extensionSummary.hasActiveTransferFee = schedule.effectiveBasisPoints > 0;
      transferFeeExt.data.activeBasisPoints = schedule.effectiveBasisPoints;
    }
  }

  let solUsdPrice = 150;
  if (mint === "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v") {
    const wsolMeta = await fetchJupiterTokenMeta(WSOL_MINT);
    if (wsolMeta.ok && wsolMeta.token?.usdPrice) {
      solUsdPrice = wsolMeta.token.usdPrice;
    } else {
      const wsolDex = await fetchDexScreenerPools(WSOL_MINT);
      const p = wsolDex.pools.find((x) => x.priceUsd)?.priceUsd;
      if (p) solUsdPrice = p;
    }
  }

  if (opts.enableLiveQuotes !== false) endpointsCalled.push("jupiter:/swap/v1/quote");
  const slippage = await buildSlippageReport({
    mint,
    topPoolLiquidityUsd: slippageTopPoolLiqUsd,
    topPoolFeeBps: slippageTopPoolFeeBps,
    transferFeeBps: mintInfo.extensionSummary.transferFeeBps,
    solUsdPrice,
    enableLiveQuotes: opts.enableLiveQuotes !== false
  });

  const inlineMeta = mintInfo.extensionSummary.inlineMetadata;
  const dexTop = topPools.find((p) => p.baseSymbol);
  const resolvedPrice = jupMetaRes.token?.usdPrice ?? topPool?.priceUsd ?? null;
  const onChainFdv =
    !mintInfo.isNativeWrappedSol && typeof resolvedPrice === "number" && resolvedPrice > 0
      ? Number(mintInfo.supplyExact) * resolvedPrice
      : null;
  const identity = {
    mint,
    symbol:
      jupMetaRes.token?.symbol ||
      solscanBundle.meta?.symbol ||
      inlineMeta?.symbol ||
      dexTop?.baseSymbol ||
      preset?.symbol ||
      mint.slice(0, 6),
    name:
      jupMetaRes.token?.name ||
      solscanBundle.meta?.name ||
      inlineMeta?.name ||
      dexTop?.baseName ||
      preset?.name ||
      "Unknown Solana Token",
    icon: jupMetaRes.token?.icon || solscanBundle.meta?.icon || null,
    isVerified: jupMetaRes.token?.isVerified ?? KNOWN_CANONICAL_VERIFIED.has(mint),
    organicScore: jupMetaRes.token?.organicScore ?? null,
    priceUsd: resolvedPrice,
    mcapUsd: jupMetaRes.token?.mcapUsd ?? solscanBundle.statistic?.marketCapUsd ?? onChainFdv ?? topPool?.marketCapUsd ?? null,
    fdvUsd: jupMetaRes.token?.fdvUsd ?? onChainFdv ?? topPool?.fdvUsd ?? null,
    priceChange24h: topPool?.priceChange24h ?? null
  };

  const poolsSummary = {
    poolCount: enrichedPools.length,
    totalLiquidityUsd: Math.round(totalLiquidityUsd),
    totalVolume24hUsd: Math.round(totalVolume24hUsd),
    topPoolLiquidityUsd: Math.round(hasExplicitQuoteMints ? dexSummary.topPoolLiquidityUsd : (dexSummary.topPoolLiquidityUsd || topPool?.liquidityUsd || 0)),
    topPoolVolume24hUsd: Math.round(dexSummary.topPoolVolume24hUsd || 0),
    majorPoolVolume24hUsd: Math.round(dexSummary.majorPoolVolume24hUsd || 0),
    deepPoolVolume24hUsd: dexSummary.deepPoolVolume24hUsd === null || dexSummary.deepPoolVolume24hUsd === undefined ? null : Math.round(dexSummary.deepPoolVolume24hUsd),
    majorQuotePoolCount: dexSummary.majorQuotePoolCount,
    majorQuoteLiquidityUsd: Math.round(dexSummary.majorQuoteLiquidityUsd || 0),
    majorQuoteNonDustPoolCount: dexSummary.majorQuoteNonDustPoolCount ?? 0,
    tokenAgeDays: dexSummary.tokenAgeDays,
    deepPoolAgeDays: dexSummary.deepPoolAgeDays,
    majorTopPoolAgeDays: dexSummary.majorTopPoolAgeDays,
    topPoolDex: dexSummary.topPoolDex || (hasExplicitQuoteMints ? null : topPool?.dexId || null),
    topPools
  };

  const jupUnavailable = jupMetaRes.unavailable === true || jupMetaRes.status === "unavailable" || (!jupMetaRes.ok && jupMetaRes.status !== "unverified" && jupMetaRes.unavailable !== false);
  const jupiterMeta = jupMetaRes.token
    ? {
        ...jupMetaRes.token,
        status: jupMetaRes.token.isVerified === true ? "verified" : "unverified",
        unavailable: false
      }
    : (jupUnavailable
        ? { isVerified: false, status: "unavailable", unavailable: true, error: jupMetaRes.error || "unavailable" }
        : { isVerified: false, status: "unverified", unavailable: false });

  const regulatedInfo = classifyRegulatedIssuer(mintInfo, { jupiterMeta });
  const isRegulatedIssuer = Boolean(regulatedInfo.isRegulatedIssuer);

  // R-05 & EV-06: 3-tier live LP safety resolution (caller override -> markets/lockers -> bounded live RPC LP-mint probe)
  let lpSafety = null;
  if (opts.lpAccounts) {
    lpSafety = evaluateLpSafety({ ...opts.lpAccounts, poolLiquidityUsd: poolsSummary.topPoolLiquidityUsd });
  } else {
    const rugMarkets = Array.isArray(rugRes?.raw?.markets) ? rugRes.raw.markets : (Array.isArray(rugRes?.markets) ? rugRes.markets : []);
    const rugLockers = rugRes?.raw?.lockers || rugRes?.lockers || [];
    const lpMarketRes = evaluateLpSafetyFromMarkets({
      markets: rugMarkets,
      dexPools: enrichedPools,
      raydiumPools: raydiumRes?.pools || [],
      lockers: rugLockers,
      poolLiquidityUsd: poolsSummary.topPoolLiquidityUsd
    });
    lpSafety = lpMarketRes?.lpSafety || (mintInfo.isNativeWrappedSol ? null : evaluateLpSafety({ poolLiquidityUsd: poolsSummary.topPoolLiquidityUsd, source: "none" }));
    // Tier 3: Bounded parallel <=1500ms on-chain LP-mint probe for AMM pools (Raydium V4 / CPMM / PumpSwap)
    const shouldProbeRpcLp =
      (!lpSafety || lpSafety.status === "unknown" || lpMarketRes?.needsRpcVerification === true) &&
      opts.enableRpcLpProbe !== false &&
      !mintInfo.isNativeWrappedSol &&
      !isRegulatedIssuer &&
      (enrichedPools.length > 0 || Boolean(lpMarketRes?.candidateLpMint) || Boolean(lpMarketRes?.candidatePoolAddress));
    if (shouldProbeRpcLp) {
      const directLpMint = lpMarketRes?.candidateLpMint && isValidSolanaAddress(lpMarketRes.candidateLpMint) ? lpMarketRes.candidateLpMint : null;
      const candPoolAddr = lpMarketRes?.candidatePoolAddress && isValidSolanaAddress(lpMarketRes.candidatePoolAddress) ? lpMarketRes.candidatePoolAddress : null;
      const ammCandidate = candPoolAddr
        ? { pairAddress: candPoolAddr }
        : enrichedPools.find((p) => {
            const dex = String(p?.dexId || "").toLowerCase();
            const pt = String(p?.poolType || "").toLowerCase();
            const lbl = Array.isArray(p?.labels) ? p.labels.join(" ").toLowerCase() : "";
            return p?.pairAddress && isValidSolanaAddress(p.pairAddress) && /(raydium|pumpswap|pumpfun|meteora)/.test(dex) && !/(clmm|dlmm|whirlpool|concentrated|\bwp\b)/.test(`${dex} ${pt} ${lbl}`);
          });
      if (directLpMint || ammCandidate) {
        let probeTimer = null;
        try {
          const probePromise = (async () => {
            let lpMint = directLpMint;
            let lpProtocol = "amm";
            if (!lpMint && ammCandidate) {
              const poolAcc = await fetchAccountRaw(ammCandidate.pairAddress, { rpcUrl: opts.rpcUrl, timeoutMs: 1200 });
              if (!poolAcc?.base64) return null;
              const rawPoolBytes = decodeBase64Strict(poolAcc.base64, { maxBytes: 131072 });
              const decodedLp = decodePoolLpMint(rawPoolBytes, poolAcc.owner, mint);
              if (decodedLp?.kind === "concentrated-lp") {
                endpointsCalled.push("rpc:lpMintProbe");
                return evaluateLpSafety({ poolArchitecture: "clmm-nft-positions", source: "solana-rpc:clmm-nft" });
              }
              if (!decodedLp?.lpMint || !isValidSolanaAddress(decodedLp.lpMint)) return null;
              lpMint = decodedLp.lpMint;
              lpProtocol = decodedLp.protocol || "amm";
            }
            if (!lpMint || !isValidSolanaAddress(lpMint)) return null;
            const [supplyRes, largestRes] = await Promise.all([
              fetchTokenSupplyRpc(lpMint, { rpcUrl: opts.rpcUrl, timeoutMs: 1200 }),
              fetchLargestAccountsRpc(lpMint, { rpcUrl: opts.rpcUrl, timeoutMs: 1200 })
            ]);
            if (!supplyRes?.ok) return null;
            const lpAccounts = (largestRes?.accounts || []).slice(0, 10);
            const accAddrs = lpAccounts.map((a) => a.address).filter(Boolean);
            const ownerByTa = new Map();
            if (accAddrs.length > 0) {
              const rawTas = await fetchMultipleAccountsRaw(accAddrs, { rpcUrl: opts.rpcUrl, timeoutMs: 1200 });
              if (rawTas?.ok && Array.isArray(rawTas.accounts)) {
                for (let i = 0; i < accAddrs.length; i++) {
                  const info = rawTas.accounts[i];
                  if (info?.base64) {
                    try {
                      const decoded = decodeTokenAccount(accAddrs[i], info.base64, info.owner);
                      if (decoded?.owner) ownerByTa.set(accAddrs[i], decoded.owner);
                    } catch {
                      // Skip malformed individual LP token account without aborting probe
                    }
                  }
                }
              } else if (rawTas?.accounts instanceof Map || rawTas instanceof Map) {
                const tasMap = rawTas?.accounts instanceof Map ? rawTas.accounts : rawTas;
                for (const [addr, info] of tasMap.entries()) {
                  if (info?.base64) {
                    try {
                      const decoded = decodeTokenAccount(addr, info.base64, info.owner);
                      if (decoded?.owner) ownerByTa.set(addr, decoded.owner);
                    } catch {
                      // Skip malformed individual LP token account
                    }
                  }
                }
              }
            }
            // 2nd-hop ownerProgram lookup for off-curve LP owners (e.g. Raydium Burn & Earn / Meteora Stake2Earn / Streamflow escrow PDAs)
            const offCurveOwners = [...new Set([...ownerByTa.values()].filter((o) => o && !isOnEd25519CurveSolana(o)))];
            const ownerProgramByAddr = new Map();
            if (offCurveOwners.length > 0) {
              try {
                const ownerInfos = await fetchMultipleAccountsRaw(offCurveOwners, { rpcUrl: opts.rpcUrl, timeoutMs: 1000 });
                if (ownerInfos?.ok && Array.isArray(ownerInfos.accounts)) {
                  for (let i = 0; i < offCurveOwners.length; i++) {
                    const oi = ownerInfos.accounts[i];
                    if (oi?.owner) ownerProgramByAddr.set(offCurveOwners[i], oi.owner);
                  }
                }
              } catch {
                // Non-fatal: off-curve owners stay unverified fail-closed
              }
            }
            // LP-07: Probe up to 2 self-owned SPL token escrow PDAs to decode verified Streamflow lock proofs on-chain.
            const lpEscrowProofByOwner = new Map();
            const selfOwnedLpEscrows = offCurveOwners
              .filter((o) => {
                const op = ownerProgramByAddr.get(o);
                return op === TOKEN_PROGRAM_ID || op === TOKEN_2022_PROGRAM_ID;
              })
              .slice(0, 2);
            for (const escrowOwner of selfOwnedLpEscrows) {
              try {
                const sigRes = await fetchSignaturesForAddressRpc(escrowOwner, { limit: 25, rpcUrl: opts.rpcUrl, timeoutMs: 900 });
                const okSigs = sigRes?.ok && Array.isArray(sigRes.signatures) ? sigRes.signatures.filter((s) => s && s.err == null) : [];
                const oldest = okSigs.length > 0 ? okSigs[okSigs.length - 1] : null;
                if (!oldest?.signature) continue;
                const txRes = await fetchParsedTransactionRpc(oldest.signature, { rpcUrl: opts.rpcUrl, timeoutMs: 900 });
                const matched = txRes?.ok ? extractVerifiedProtocolFromTx(txRes.transaction, escrowOwner) : null;
                if (!matched) continue;
                let lockProof = null;
                let unlockTs = null;
                if (matched.programId === STREAMFLOW_PROGRAM_ID) {
                  const lt = await probeStreamflowLockTerms(escrowOwner, lpMint, matched.instructionAccounts, opts);
                  if (lt) {
                    unlockTs = lt.endTime || null;
                    if (lt.nonCancelable === true) {
                      lockProof = {
                        programId: STREAMFLOW_PROGRAM_ID,
                        escrowAccount: escrowOwner,
                        streamAccount: lt.streamAccount,
                        nonCancelable: true,
                        cancelableBySender: false,
                        cancelableByRecipient: false,
                        unlockTs,
                        verifiedViaTx: oldest.signature
                      };
                    }
                  }
                }
                lpEscrowProofByOwner.set(escrowOwner, {
                  pdaControllerProgram: matched.programId,
                  lockProof,
                  unlockTs
                });
              } catch {
                // Fail-closed: self-owned escrow remains unverified-lock-state
              }
            }
            const enrichedLpHolders = lpAccounts.map((a) => {
              const resolvedOwner = ownerByTa.get(a.address) || a.address;
              const escrowProof = lpEscrowProofByOwner.get(resolvedOwner) || null;
              return {
                address: a.address,
                owner: resolvedOwner,
                ownerProgram: ownerProgramByAddr.get(resolvedOwner) || null,
                ...(escrowProof?.pdaControllerProgram ? { pdaControllerProgram: escrowProof.pdaControllerProgram } : {}),
                ...(escrowProof?.lockProof ? { lockProof: escrowProof.lockProof } : {}),
                ...(escrowProof?.unlockTs ? { unlockTs: escrowProof.unlockTs } : {}),
                amountRaw: String(a.amount || "0")
              };
            });
            const evalRes = evaluateLpSafety({
              lpMint,
              lpSupplyRaw: supplyRes.amount,
              largestLpAccounts: enrichedLpHolders,
              poolLiquidityUsd: poolsSummary.topPoolLiquidityUsd,
              requireVerifiedLockState: true,
              source: `solana-rpc:${lpProtocol}`
            });
            if (evalRes) endpointsCalled.push("rpc:lpMintProbe");
            return evalRes;
          })();
          const probed = await Promise.race([
            probePromise,
            new Promise((resolve) => {
              probeTimer = setTimeout(() => resolve(null), 1500);
              probeTimer.unref?.();
            })
          ]);
          if (probed && (probed.status !== "unknown" || !lpSafety || lpSafety.status === "unknown")) {
            const isMultiPool = Number(lpSafety?.multiPoolCount || 0) > 1;
            const prevUnlocked = Number(lpSafety?.unlockedPct ?? 0);
            const nextUnlocked = typeof probed.unlockedPct === "number" && Number.isFinite(probed.unlockedPct) ? probed.unlockedPct : null;
            if (!isMultiPool || (probed.status !== "clmm-nft-liquidity" && probed.status !== "clmm-nft-unverified" && nextUnlocked !== null && nextUnlocked >= prevUnlocked)) {
              lpSafety = probed;
            }
          }
        } catch {
          // Non-fatal: keep market-level LP safety or unknown
        } finally {
          if (probeTimer) clearTimeout(probeTimer);
        }
      }
    }
  }

  const [rawHookProgram, extraAccountMetaList, holders] = await Promise.all([
    hookPromise,
    extraMetaPromise,
    holdersPromise
  ]);
  const transferHookProgram = rawHookProgram
    ? { ...rawHookProgram, extraAccountMetaList }
    : null;

  // R-04: Owner-normalized holder concentration (collapses multi-ATA same-owner splits)
  if (holders && Array.isArray(holders.topHolders) && holders.topHolders.length > 0) {
    const byOwner = new Map();
    for (const h of holders.topHolders) {
      if (isRegistryVerifiedProtocolPda(h)) continue;
      const key = h.owner || h.tokenAccount || h.address;
      if (!key) continue;
      byOwner.set(key, (byOwner.get(key) || 0) + Number(h.pct || 0));
    }
    const sorted = [...byOwner.values()].sort((a, b) => b - a);
    holders.ownerTop10Pct = Math.round(sorted.slice(0, 10).reduce((s, v) => s + v, 0) * 100) / 100;
    holders.ownerTop1Pct = sorted.length > 0 ? Math.round(sorted[0] * 100) / 100 : 0;
  }

  const hasSolscanFunders = (holders?.topHolders || []).some((h) => Boolean(h.fundedBy));
  const rpcEnrichment =
    opts.enableClusterEnrichment !== false && (holders?.topHolders?.length || 0) >= 2
      ? await enrichHoldersViaRpc(holders.topHolders, {
          rpcUrl: opts.rpcUrl,
          maxWallets: opts.maxClusterWallets ?? 6,
          budgetMs: opts.clusterBudgetMs ?? 3200,
          relayOnly: hasSolscanFunders,
          enableTwoHop: opts.enableTwoHopCluster !== false
        }).catch(() => null)
      : null;
  if (rpcEnrichment?.telemetry?.walletsProbed > 0 || rpcEnrichment?.telemetry?.relaysProbed > 0) {
    endpointsCalled.push("rpc:getSignaturesForAddress");
    if (rpcEnrichment.telemetry.fundersResolved > 0 || rpcEnrichment.telemetry.mastersResolved > 0) endpointsCalled.push("rpc:getTransaction");
  }
  let walletClusters = buildWalletClusterGraph({
    topHolders: holders?.topHolders || [],
    defiActivities: solscanBundle.defiActivities || [],
    rpcEnrichment,
    creatorProfile: solscanBundle.creatorProfile || null,
    isRegulatedIssuer
  });
  walletClusters.provenance = {
    mode: hasSolscanApiKey() ? "live-solscan-l2" : "live-rpc",
    isCached: false,
    capturedAtUtc: new Date().toISOString(),
    packSha256: null,
    snapshotSha256: null
  };
  // LP-02: Never overwrite live UNAVAILABLE/INCONCLUSIVE verdicts with stale cached L2 snapshots by default.
  // Retain verified snapshots strictly as separate non-verdict-driving cachedEvidence metadata unless caller explicitly passes offlineCapture: true.
  let cachedEvidence = null;
  if (!hasSolscanApiKey() && opts.useVerifiedL2Proofs !== false) {
    const l2Proof = loadVerifiedL2ProofForMint(mintInfo.mint);
    if (l2Proof?.token?.walletClusters) {
      const ts = String(l2Proof.capturedAtUtc || "").slice(0, 16).replace("T", " ");
      const normalizedL2 = reclassifyClusterVerdict(l2Proof.token.walletClusters);
      const cachedSnapshot = {
        ...normalizedL2,
        sourceMode: "cached-solscan-l2-snapshot",
        snapshotSha256: l2Proof.token.snapshotSha256,
        packSha256: l2Proof.packSha256,
        solscanSourceLabel: `CACHED L2 SNAPSHOT (${ts} UTC · SHA-256 verified)`,
        provenance: {
          mode: "cached-solscan-l2",
          isCached: true,
          capturedAtUtc: l2Proof.capturedAtUtc || null,
          packSha256: l2Proof.packSha256,
          snapshotSha256: l2Proof.token.snapshotSha256
        }
      };
      cachedEvidence = {
        available: true,
        appliedToVerdict: false,
        reason: "Cached L2 snapshot retained as non-verdict historical metadata (pass offlineCapture: true for offline replay)",
        walletClusters: cachedSnapshot
      };
      if (opts.offlineCapture === true && (walletClusters.verdict === "UNAVAILABLE" || walletClusters.verdict === "INCONCLUSIVE")) {
        walletClusters = cachedSnapshot;
        cachedEvidence.appliedToVerdict = true;
        cachedEvidence.reason = "Explicit offlineCapture: true replay";
        endpointsCalled.push("solscan-l2-cached-snapshot");
      }
    }
  }

  // v2.3.3 EXT-08: Lightweight single-batch authority account owner lookup (Squads/Governance multisig vs PDA vs single-key EOA)
  let authorityAccounts = null;
  try {
    const authMap = extractMintAuthorities(mintInfo);
    const uniqueAuths = [...new Set(Object.values(authMap).filter(Boolean))];
    if (uniqueAuths.length > 0) {
      const authRes = await fetchMultipleAccountsRaw(uniqueAuths, { rpcUrl, timeoutMs: 3500 });
      if (authRes?.ok && Array.isArray(authRes.accounts)) {
        authorityAccounts = {};
        for (let i = 0; i < uniqueAuths.length; i++) {
          const a = authRes.accounts[i];
          if (a) authorityAccounts[uniqueAuths[i]] = { owner: a.owner || null, executable: Boolean(a.executable), lamports: a.lamports ?? null };
        }
        endpointsCalled.push("rpc:getMultipleAccounts(authorities)");
      }
    }
  } catch {
    authorityAccounts = null;
  }

  const risk = computeExecutionRisk({
    transferHookProgram,
    mintInfo,
    authorityAccounts,
    holders,
    pools: poolsSummary,
    slippage,
    lpSafety,
    walletClusters,
    jupiterMeta,
    birdeye: birdeyeBundle
  });

  const signals = evaluateTokenSignals({
    identity,
    mintInfo,
    holders,
    pools: poolsSummary,
    solscan: solscanBundle,
    walletClusters,
    birdeye: birdeyeBundle
  });

  const report = {
    schemaVersion: "1.0.0",
    toolVersion: VERSION,
    inspectedAt: new Date().toISOString(),
    elapsedMs: Date.now() - t0,
    fromCache: false,
    mockMode: false,
    identity,
    jupiterMeta,
    mint: mintInfo,
    transferHookProgram,
    holders,
    pools: poolsSummary,
    slippage,
    lpSafety,
    risk,
    signals,
    walletClusters,
    cachedEvidence,
    solscan: {
      enabled: solscanBundle.enabled,
      mode: solscanBundle.mode,
      statistic: solscanBundle.statistic,
      topTraders1h: solscanBundle.topTraders1h,
      history: solscanBundle.history,
      creatorProfile: solscanBundle.creatorProfile || null
    },
    birdeye: {
      enabled: birdeyeBundle.enabled,
      mode: birdeyeBundle.mode,
      fetchedAt: birdeyeBundle.fetchedAt,
      overview: birdeyeBundle.overview,
      security: birdeyeBundle.security,
      holders: birdeyeBundle.holders,
      topTraders24h: birdeyeBundle.topTraders24h,
      washMetrics: birdeyeBundle.washMetrics || null,
      provenance: birdeyeBundle.provenance
    },
    crossCheck: detectSourceDivergence({ mintInfo, pools: poolsSummary, birdeye: birdeyeBundle, solscan: solscanBundle }),
    telemetry: {
      rpcEndpoint: redactRpcUrl(rawMint.endpoint),
      rpcProvider: rawMint.provider || detectRpcProvider(rawMint.endpoint),
      rpcSlot: rawMint.slot,
      rpcMintLatencyMs: rawMint.latencyMs,
      dexScreenerOk: dexRes.ok,
      dexScreenerLatencyMs: dexRes.latencyMs,
      raydiumOk: raydiumRes.ok,
      jupiterMetaOk: jupMetaRes.ok,
      rugCheckOk: rugRes.ok,
      solscanEnabled: solscanBundle.enabled,
      birdeyeEnabled: birdeyeBundle.enabled,
      solscanSucceeded: Boolean(solscanBundle.enabled && (solscanBundle.statistic || solscanBundle.holders?.length || solscanBundle.defiActivities?.length)),
      birdeyeSucceeded: Boolean(birdeyeBundle.enabled && (birdeyeBundle.overview || birdeyeBundle.security)),
      dataMode: (solscanBundle.enabled && (solscanBundle.statistic || solscanBundle.holders?.length)) && (birdeyeBundle.enabled && (birdeyeBundle.overview || birdeyeBundle.security))
        ? "dual-partner-hybrid"
        : (birdeyeBundle.enabled && (birdeyeBundle.overview || birdeyeBundle.security))
          ? "hybrid-birdeye"
          : (solscanBundle.enabled && (solscanBundle.statistic || solscanBundle.holders?.length))
            ? "hybrid-solscan"
            : "zero-key-public",
      endpointsCalled: [...new Set(endpointsCalled)]
    }
  };
  report.integrationReadiness = buildIntegrationReadiness(report);
  report.marketInsights = buildMarketInsights({
    identity,
    mintInfo,
    holders,
    pools: poolsSummary,
    slippage,
    risk,
    solscan: solscanBundle,
    signals,
    walletClusters: report.walletClusters,
    transferHookProgram: report.transferHookProgram,
    lpSafety: report.lpSafety,
    birdeye: birdeyeBundle
  });
  report.lazorkitGuard = evaluateLazorKitGuard(report, { amountUsd: 1000, action: "swap", preset: "agent-wallet" });
  report.microscopeAlert = buildMicroscopeAlert(report);
  report.analystBrief = buildAnalystBrief(report);

  while (reportCache.size >= CACHE_MAX_ENTRIES) {
    reportCache.delete(reportCache.keys().next().value);
  }
  reportCache.set(cacheKey, { ts: Date.now(), report });
  return report;
}
