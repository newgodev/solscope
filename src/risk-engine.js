// Transparent, deterministic 0–100 Execution Risk Score engine.
// Every single risk point is traceable to a verifiable on-chain or live market signal.

import {
  REGULATED_STABLECOIN_MINTS,
  REGULATED_RWA_MINTS,
  KNOWN_LST_MINTS,
  KNOWN_CANONICAL_VERIFIED
} from "./risk-constants.js";

export { REGULATED_STABLECOIN_MINTS, REGULATED_RWA_MINTS, KNOWN_LST_MINTS, KNOWN_CANONICAL_VERIFIED };

/**
 * Static catalog of every factor ID the engine can emit (used by `--fail-on` validation, `--help`,
 * and as stable SARIF rule metadata). `severity` is the worst severity the factor can carry.
 */
export const RISK_FACTOR_CATALOG = Object.freeze({
  "concentration-elevated": { severity: "medium", description: "Top-10 holders control 40-60% of supply" },
  "concentration-extreme": { severity: "high", description: "Top-10 holders control 60%+ of supply" },
  "concentration-healthy": { severity: "info", description: "Top-10 holder concentration below 25%" },
  "concentration-moderate": { severity: "low", description: "Top-10 holders control 25-40% of supply" },
  "freeze-authority-active": { severity: "high", description: "Freeze authority can freeze holder token accounts" },
  "freeze-authority-regulated": { severity: "medium", description: "Freeze authority held by a regulated stablecoin issuer" },
  "freeze-authority-revoked": { severity: "info", description: "Freeze authority is revoked" },
  "liquidity-deep": { severity: "info", description: "Deepest pool holds $500K+ liquidity" },
  "liquidity-mid": { severity: "low", description: "Deepest pool holds $100K-$500K liquidity" },
  "liquidity-none": { severity: "critical", description: "No indexed Solana DEX liquidity" },
  "liquidity-shallow": { severity: "medium", description: "Deepest pool holds $25K-$100K liquidity" },
  "liquidity-thin": { severity: "high", description: "Deepest pool holds under $25K liquidity" },
  "lp-unlocked": { severity: "high", description: "Liquidity pool tokens are unlocked and withdrawable by LP holders" },
  "mint-authority-active": { severity: "high", description: "Mint authority can inflate supply" },
  "mint-authority-regulated": { severity: "medium", description: "Mint authority held by a regulated stablecoin issuer" },
  "mint-authority-revoked": { severity: "info", description: "Mint authority is revoked" },
  "slippage-high": { severity: "medium", description: "$10K round-trip costs 200-500 bps" },
  "slippage-moderate": { severity: "low", description: "$10K round-trip costs 75-200 bps" },
  "slippage-route-mismatch": { severity: "high", description: "Live quote conflicts sharply with constant-product depth (liquidity cliff/mirage)" },
  "slippage-severe": { severity: "high", description: "$10K round-trip costs 500+ bps" },
  "slippage-tight": { severity: "info", description: "$10K round-trip costs under 75 bps" },
  "t22-close-authority": { severity: "low", description: "Token-2022 MintCloseAuthority is set" },
  "t22-confidential-transfer": { severity: "medium", description: "Token-2022 confidential transfer extension encrypts balances/transfers" },
  "t22-default-frozen": { severity: "high", description: "Token-2022 accounts are frozen by default" },
  "t22-interest-bearing": { severity: "low", description: "Token-2022 InterestBearingConfig rescales UI display balances over time" },
  "t22-latent-authorities": { severity: "high", description: "Multiple live dormant Token-2022 control authorities can activate traps post-launch" },
  "t22-non-transferable": { severity: "critical", description: "Token-2022 mint is non-transferable" },
  "t22-pausable-authority": { severity: "medium", description: "Token-2022 Pausable authority is live and can halt transfers at any time" },
  "t22-paused": { severity: "critical", description: "Token-2022 mint is currently paused" },
  "t22-permanent-delegate": { severity: "critical", description: "Token-2022 permanent delegate can move or burn any balance" },
  "t22-permissioned-burn": { severity: "medium", description: "Token-2022 PermissionedBurn requires authority co-signature to burn tokens" },
  "t22-scaled-ui-amount": { severity: "medium", description: "Token-2022 ScaledUiAmount multiplier rescales displayed balances" },
  "t22-scaled-ui-pending-change": { severity: "high", description: "Token-2022 ScaledUiAmount has a future multiplier change scheduled" },
  "t22-transfer-fee": { severity: "high", description: "Token-2022 transfer fee withheld on every transfer" },
  "t22-transfer-fee-mutable": { severity: "medium", description: "Token-2022 transfer fee config authority can change fee rates" },
  "t22-transfer-fee-pending-increase": { severity: "high", description: "Token-2022 transfer fee increase is scheduled for an upcoming epoch" },
  "t22-transfer-hook": { severity: "medium", description: "Token-2022 transfer hook program runs on every transfer" },
  "t22-transfer-hook-immutable": { severity: "info", description: "Transfer hook program is verified immutable" },
  "t22-transfer-hook-upgradeable": { severity: "high", description: "Transfer hook program can still be upgraded" },
  "t22-unknown-extension": { severity: "medium", description: "Token-2022 mint carries unknown TLV extension(s)" },
  "unverified-token": { severity: "medium", description: "Token is not on the Jupiter verified list" }
});

export const RISK_FACTOR_IDS = Object.freeze(Object.keys(RISK_FACTOR_CATALOG).sort());

/**
 * Compute transparent 0-100 Execution Risk Score + itemized human-readable flags.
 * `transferHookProgram` (v0.2.0, optional) is the result of `inspectProgram()` for the mint's TransferHook program.
 */

function effectiveScaledMultiplier(scaled, nowUnixSec) {
  if (!scaled) return null;
  const ts = Number(scaled.newMultiplierEffectiveTimestamp || 0);
  if (Number.isFinite(ts) && ts > 0 && Math.floor(Date.now() / 1000) >= ts && scaled.newMultiplier != null) {
    return scaled.newMultiplier;
  }
  return scaled.multiplier;
}

export function evaluateLatentControl(mintInfo) {
  const m = mintInfo || {};
  const e = m.extensionSummary || {};
  const exts = Array.isArray(m.extensions) ? m.extensions : [];
  const isReg = REGULATED_STABLECOIN_MINTS.has(m.mint) || REGULATED_RWA_MINTS.has(m.mint);
  const isLst = KNOWN_LST_MINTS.has(m.mint);
  const exempt = isReg || isLst;
  const pausExt = exts.find((x) => x && x.name === "Pausable" && !x.decodeError);
  const pausAuth = e.pausableAuthority ?? pausExt?.data?.authority ?? null;
  const ibExt = exts.find((x) => x && x.name === "InterestBearingConfig" && !x.decodeError);
  const ibAuth = e.interestBearing?.rateAuthority ?? ibExt?.data?.rateAuthority ?? null;
  const hookExt = exts.find((x) => x && x.name === "TransferHook" && !x.decodeError);
  const hookAuth = e.transferHookAuthority ?? hookExt?.data?.authority ?? null;
  const bits = {
    fee: Boolean(e.transferFeeConfigAuthority),
    pause: Boolean(pausAuth),
    scale: Boolean(e.scaledUiAmount && e.scaledUiAmount.authority),
    hookProgram: Boolean(e.transferHookProgram),
    hookAuth: Boolean(hookAuth),
    close: Boolean(e.mintCloseAuthority),
    interest: Boolean(ibAuth),
    permBurn: Boolean(e.permissionedBurnAuthority)
  };
  const activeKeys = Object.entries(bits).filter(([, v]) => v).map(([k]) => k);
  const count = activeKeys.length;
  const weighted = Math.min(30, (bits.fee ? 3 : 0) + (bits.pause ? 3 : 0) + (bits.scale ? 2 : 0) + (bits.hookProgram ? 3 : 0) + (bits.hookAuth ? 2 : 0) + (bits.close ? 2 : 0) + (bits.interest ? 2 : 0) + (bits.permBurn ? 2 : 0));
  const hardBlock = Boolean(m.isToken2022 && !exempt && (count >= 3 || (bits.fee && bits.pause)));
  const limitFloor = Boolean(m.isToken2022 && !exempt && count >= 1);
  return { bits, activeKeys, count, weighted, exempt, hardBlock, limitFloor };
}

export function feeCeilingBps(mintInfo) {
  const e = mintInfo?.extensionSummary || {};
  const s = e.transferFeeSchedule || null;
  const toSafeBps = (v) => {
    if (v === undefined || v === null || v === "") return 0;
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? n : 10000;
  };
  const rawFeeNow = toSafeBps(e.transferFeeBps);
  const feeNow = e.hasActiveTransferFee || rawFeeNow > 0 ? rawFeeNow : 0;
  let feeNext = 0;
  if (s) {
    const older = toSafeBps(s.olderBasisPoints);
    const newer = toSafeBps(s.newerBasisPoints);
    if (s.epochKnown === false || s.pendingIncrease === null) feeNext = Math.max(older, newer);
    else if (s.pendingIncrease === true) feeNext = newer;
    else if (s.currentEpoch != null && s.newerEpoch != null) {
      try { if (BigInt(s.currentEpoch) < BigInt(s.newerEpoch)) feeNext = newer; } catch {}
    }
  }
  const ceiling = e.transferFeeConfigAuthority ? 10000 : Math.max(feeNow, feeNext);
  return { feeNow, feeNext, ceiling };
}

export function computeExecutionRisk({
  mintInfo,
  holders,
  pools,
  slippage,
  jupiterMeta,
  transferHookProgram = null,
  lpSafety = null,
  nowUnixSec = Math.floor(Date.now() / 1000)
}) {
  const factors = [];
  let score = 0;

  const isRegulatedStable = REGULATED_STABLECOIN_MINTS.has(mintInfo.mint);
  const isRegulatedRwa = REGULATED_RWA_MINTS.has(mintInfo.mint);
  const isRegulatedIssuer = isRegulatedStable || isRegulatedRwa;
  const isKnownLst = KNOWN_LST_MINTS.has(mintInfo.mint);
  const addFactor = (id, severity, points, title, detail) => {
    score += points;
    factors.push({ id, severity, points, title, detail });
  };

  // 1. Mint Authority
  if (mintInfo.mintAuthority) {
    if (isRegulatedIssuer) {
      addFactor(
        "mint-authority-regulated",
        "medium",
        8,
        isRegulatedRwa ? "Active Mint Authority (Regulated RWA Issuer)" : "Active Mint Authority (Regulated Issuer)",
        isRegulatedRwa
          ? `Mint authority ${mintInfo.mintAuthority.slice(0, 8)}... can mint/redeem tokenized-equity supply (expected for regulated Backed xStocks RWA, still carries issuer custody risk).`
          : `Mint authority ${mintInfo.mintAuthority.slice(0, 8)}... can mint supply. Expected for fiat-backed stablecoins, but still represents issuer custody risk.`
      );
    } else if (isKnownLst) {
      addFactor(
        "mint-authority-regulated",
        "low",
        4,
        "Stake-Pool Withdraw Authority (Liquid Staking Token)",
        `Authority ${mintInfo.mintAuthority.slice(0, 8)}... is a known Solana LST stake-pool withdraw authority (mints/burns on stake deposit/withdrawal), not an arbitrary token-team inflation key.`
      );
    } else {
      addFactor(
        "mint-authority-active",
        "high",
        20,
        "Active Mint Authority",
        `Authority ${mintInfo.mintAuthority.slice(0, 8)}... can arbitrarily inflate supply at any time.`
      );
    }
  } else {
    addFactor(
      "mint-authority-revoked",
      "info",
      0,
      "Mint Authority Revoked",
      "Fixed on-chain mint authority is null — supply cannot be inflated."
    );
  }

  // 2. Freeze Authority
  if (mintInfo.freezeAuthority) {
    if (isRegulatedIssuer) {
      addFactor(
        "freeze-authority-regulated",
        "medium",
        7,
        isRegulatedRwa ? "Active Freeze Authority (Regulated RWA Compliance)" : "Active Freeze Authority (Compliance Control)",
        isRegulatedRwa
          ? `Freeze authority ${mintInfo.freezeAuthority.slice(0, 8)}... can freeze holder token accounts (standard compliance control for regulated tokenized stocks).`
          : `Freeze authority ${mintInfo.freezeAuthority.slice(0, 8)}... can freeze holder token accounts (standard for regulated stablecoins).`
      );
    } else {
      addFactor(
        "freeze-authority-active",
        "high",
        15,
        "Active Freeze Authority",
        `Authority ${mintInfo.freezeAuthority.slice(0, 8)}... can freeze user token accounts and block exits (honeypot vector).`
      );
    }
  } else {
    addFactor(
      "freeze-authority-revoked",
      "info",
      0,
      "Freeze Authority Revoked",
      "No account can freeze user token balances."
    );
  }

  // 3. Token-2022 Extensions Audit
  const ext = mintInfo?.extensionSummary || {};
  const extensions = Array.isArray(mintInfo?.extensions) ? mintInfo.extensions : [];
  if (mintInfo.isToken2022) {
    if (ext.permanentDelegate) {
      const pts = isRegulatedIssuer ? 8 : 18;
      addFactor(
        "t22-permanent-delegate",
        isRegulatedIssuer ? "medium" : "critical",
        pts,
        isRegulatedRwa ? "Token-2022 Permanent Delegate (Regulated RWA Custody)" : "Token-2022 Permanent Delegate",
        isRegulatedRwa
          ? `Delegate ${ext.permanentDelegate.slice(0, 8)}... holds compliance clawback/burn authority for this regulated tokenized stock (expected for Backed xStocks, not a meme rug honeypot).`
          : `Delegate ${ext.permanentDelegate.slice(0, 8)}... has protocol-level authority to transfer or burn tokens from any holder account.`
      );
    }
    if (ext.hasActiveTransferFee) {
      const bps = ext.transferFeeBps;
      const pts = bps >= 500 ? 20 : bps >= 100 ? 12 : 6;
      addFactor(
        "t22-transfer-fee",
        bps >= 500 ? "high" : "medium",
        pts,
        `Token-2022 Transfer Fee (${(bps / 100).toFixed(2)}% / ${bps} bps)`,
        `Protocol withholds ${bps} bps on every transfer — doubled (~${(bps * 2 / 100).toFixed(2)}%) on a buy+sell DEX round trip.`
      );
    }
    if (ext.transferHookProgram) {
      addFactor(
        "t22-transfer-hook",
        "medium",
        10,
        "Token-2022 Transfer Hook Program",
        `Custom hook program ${ext.transferHookProgram.slice(0, 8)}... executes on every transfer; verify program audit before trading.`
      );
      if (transferHookProgram?.isUpgradeable === true && transferHookProgram?.immutable === false) {
        const auth = transferHookProgram.upgradeAuthority;
        addFactor(
          "t22-transfer-hook-upgradeable",
          "high",
          12,
          "Transfer Hook Program Is Upgradeable",
          `Upgrade authority ${auth ? `${String(auth).slice(0, 8)}...` : "(unknown)"} can replace the hook's bytecode at any time, changing transfer rules after you buy.`
        );
      } else if (transferHookProgram?.immutable === true) {
        addFactor(
          "t22-transfer-hook-immutable",
          "info",
          0,
          "Transfer Hook Program Is Immutable",
          "Hook program has no upgrade authority — its on-chain bytecode cannot change."
        );
      }
    }
    if (ext.defaultAccountState === "Frozen") {
      addFactor(
        "t22-default-frozen",
        "high",
        15,
        "Token-2022 DefaultAccountState = Frozen",
        "Newly created token accounts start frozen until thawed by the freeze authority."
      );
    }
    if (ext.isNonTransferable) {
      addFactor(
        "t22-non-transferable",
        "critical",
        25,
        "Token-2022 Non-Transferable (Soulbound)",
        "Tokens cannot be transferred or sold on secondary DEX markets."
      );
    }
    if (ext.isPaused) {
      addFactor(
        "t22-paused",
        "critical",
        25,
        "Token-2022 Mint Currently Paused",
        "Pausable extension is active and transfers are currently halted."
      );
    } else if (!isRegulatedIssuer && (ext.pausableAuthority || extensions.some((e) => e?.name === "Pausable" && !e.decodeError && e.data?.authority))) {
      addFactor(
        "t22-pausable-authority",
        "medium",
        6,
        "Token-2022 Pausable Authority Live (Can Halt Transfers)",
        "Mint is not paused yet, but a live Pausable authority can freeze all transfers in a single transaction."
      );
    }
    if (ext.mintCloseAuthority && !isRegulatedIssuer) {
      addFactor(
        "t22-close-authority",
        "low",
        4,
        "Token-2022 MintCloseAuthority",
        `Authority ${ext.mintCloseAuthority.slice(0, 8)}... may close the mint when supply reaches zero.`
      );
    }
    // v0.3.0 Token-2022 fee schedule & mutability signals
    const feeExt = extensions.find((e) => e?.name === "TransferFeeConfig");
    const feeSchedule = ext.transferFeeSchedule ?? null;
    const feeInfo = feeCeilingBps(mintInfo);
    if (feeSchedule?.pendingIncrease === true || (!isRegulatedIssuer && feeInfo.feeNext >= 100 && feeInfo.feeNext > feeInfo.feeNow)) {
      const nextBps = Number(feeSchedule?.newerBasisPoints ?? feeInfo.feeNext);
      const isBomb = nextBps >= 500;
      addFactor(
        "t22-transfer-fee-pending-increase",
        isBomb ? "critical" : "high",
        isBomb ? 20 : 14,
        `Pending Token-2022 Transfer Fee Increase (to ${nextBps} bps${feeSchedule?.newerEpoch != null ? ` at epoch ${feeSchedule.newerEpoch}` : ""})`,
        `Scheduled fee increase to ${nextBps} bps (${(nextBps / 100).toFixed(2)}%)${feeSchedule?.newerEpoch != null ? ` activates at epoch ${feeSchedule.newerEpoch}` : ""}; trades across the epoch boundary can face higher withholding.`
      );
    }
    const feeConfigAuth =
      ext.transferFeeConfigAuthority !== undefined
        ? ext.transferFeeConfigAuthority
        : (feeExt?.data?.transferFeeConfigAuthority ?? null);
    if (
      feeConfigAuth != null &&
      !(isRegulatedIssuer && (ext.transferFeeBps || 0) === 0 && feeSchedule?.pendingIncrease !== true)
    ) {
      addFactor(
        "t22-transfer-fee-mutable",
        "medium",
        6,
        "Mutable Token-2022 Transfer Fee Authority",
        `Fee config authority ${String(feeConfigAuth).slice(0, 8)}... can change transfer fee rates or maximum fees in future epochs.`
      );
    }

    const scaledExt = extensions.find((e) => e?.name === "ScaledUiAmount");
    const scaled =
      ext.scaledUiAmount || (scaledExt?.data && "multiplier" in scaledExt.data ? scaledExt.data : null);
    if (scaled) {
      if (scaled.authority != null) {
        addFactor(
          "t22-scaled-ui-amount",
          isRegulatedRwa ? "low" : "medium",
          isRegulatedRwa ? 4 : 10,
          isRegulatedRwa
            ? `Token-2022 Scaled UI Amount (${effectiveScaledMultiplier(scaled, nowUnixSec)}× · Regulated RWA Corporate Actions)`
            : `Token-2022 Scaled UI Amount (multiplier ${effectiveScaledMultiplier(scaled, nowUnixSec)}×, live authority)`,
          `Authority ${String(scaled.authority).slice(0, 8)}... can change the UI multiplier — displayed balances and per-token prices can be rescaled without any transfer (used for splits/dividends on tokenized equities).`
        );
      } else if (effectiveScaledMultiplier(scaled, nowUnixSec) !== 1) {
        addFactor(
          "t22-scaled-ui-amount",
          "low",
          4,
          `Token-2022 Scaled UI Amount (fixed multiplier ${effectiveScaledMultiplier(scaled, nowUnixSec)}×)`,
          "Displayed balances differ from raw amounts by a fixed multiplier; integrations that ignore it will misprice the token."
        );
      }
      if (
        typeof effectiveScaledMultiplier(scaled, nowUnixSec) === "number" &&
        Number.isFinite(effectiveScaledMultiplier(scaled, nowUnixSec)) &&
        typeof scaled.newMultiplier === "number" &&
        Number.isFinite(scaled.newMultiplier) &&
        scaled.newMultiplier !== effectiveScaledMultiplier(scaled, nowUnixSec) &&
        scaled.newMultiplierEffectiveTimestamp != null &&
        /^-?\d+$/.test(String(scaled.newMultiplierEffectiveTimestamp)) &&
        BigInt(scaled.newMultiplierEffectiveTimestamp) > BigInt(nowUnixSec)
      ) {
        addFactor(
          "t22-scaled-ui-pending-change",
          "high",
          12,
          `Pending Scaled UI Multiplier Change (${effectiveScaledMultiplier(scaled, nowUnixSec)}× → ${scaled.newMultiplier}×)`,
          `Scheduled UI multiplier change takes effect at Unix timestamp ${scaled.newMultiplierEffectiveTimestamp}; integrations pricing UI amounts face sudden re-denomination.`
        );
      }
    }

    const interestExt = extensions.find((e) => e?.name === "InterestBearingConfig");
    const interest =
      ext.interestBearing !== undefined
        ? ext.interestBearing
        : (interestExt?.data && "currentRateBps" in interestExt.data ? interestExt.data : null);
    if (interest != null) {
      addFactor(
        "t22-interest-bearing",
        "low",
        4,
        `Token-2022 Interest-Bearing (${(interest.currentRateBps / 100).toFixed(2)}% APR)`,
        "InterestBearingConfig accrues UI-only interest without minting base units; protocols must account in raw base units."
      );
    }

    const confMintExt = extensions.find((e) => e?.name === "ConfidentialTransferMint");
    const confMintActive = Boolean(
      confMintExt && !confMintExt.decodeError && !(confMintExt.data && confMintExt.data.isDormant === true) &&
      !(confMintExt.data && confMintExt.data.authority === null && !confMintExt.data.autoApproveNewAccounts && confMintExt.data.auditorElgamalPubkey === null)
    );
    const confSummaryActive = Boolean(
      ext.confidentialTransfer != null &&
      !(ext.confidentialTransfer.authority === null && !ext.confidentialTransfer.autoApproveNewAccounts && ext.confidentialTransfer.auditorElgamalPubkey === null)
    );
    const confFeeActive = extensions.some(
      (e) =>
        e?.name === "ConfidentialTransferFeeConfig" &&
        (Boolean(e.decodeError) ||
          (!(e.data && e.data.isDormant === true) &&
            (!e.data ||
              e.data.authority != null ||
              e.data.withdrawWithheldAuthorityElgamalPubkey != null ||
              e.data.harvestToMintEnabled === true ||
              e.data.hasNonZeroWithheldAmount === true)))
    );
    const confPresent =
      confSummaryActive ||
      confMintActive ||
      confFeeActive ||
      extensions.some((e) => e?.name === "ConfidentialMintBurn" && !e.decodeError);
    if (confPresent) {
      addFactor(
        "t22-confidential-transfer",
        isRegulatedIssuer ? "low" : "medium",
        isRegulatedIssuer ? 3 : 6,
        "Token-2022 Confidential Transfer Extensions",
        "Mint enables confidential balance/transfer or confidential fee extensions requiring ElGamal proof awareness and encrypted withheld-fee handling."
      );
    }

    const permBurnExt = extensions.find((e) => e?.name === "PermissionedBurn");
    const permBurnAuth =
      ext.permissionedBurnAuthority !== undefined
        ? ext.permissionedBurnAuthority
        : (permBurnExt?.data?.authority ?? null);
    if (permBurnAuth != null) {
      addFactor(
        "t22-permissioned-burn",
        "medium",
        8,
        "Token-2022 Permissioned Burn",
        `Burn authority ${String(permBurnAuth).slice(0, 8)}... must co-sign token burns; permissionless burn/redeem integrations will revert.`
      );
    }
    const latent = evaluateLatentControl(mintInfo);
    if (!latent.exempt && latent.count >= 2) {
      addFactor(
        "t22-latent-authorities",
        latent.hardBlock ? "critical" : "medium",
        latent.weighted,
        `Live Token-2022 Control Authorities (${latent.count}: ${latent.activeKeys.join(", ")})`,
        latent.hardBlock
          ? `${latent.count} live dormant Token-2022 authorities (${latent.activeKeys.join(", ")}) can activate honeypot/pause/fee traps post-launch (hard BLOCK).`
          : `Live dormant Token-2022 authority (${latent.activeKeys.join(", ")}) retains post-launch control (cannot ALLOW until revoked).`
      );
    }
    const unknownExtCount = Number(ext.unknownExtensionCount ?? extensions.filter((e) => e && !e.decodeError && /^UnknownExtension\(/.test(String(e.name || ""))).length);
    if (unknownExtCount > 0) {
      addFactor(
        "t22-unknown-extension",
        "medium",
        8,
        `Unknown Token-2022 TLV Extension (${unknownExtCount})`,
        `Mint carries ${unknownExtCount} unrecognized Token-2022 TLV extension(s) — fail-closed LIMIT until extension schema is audited.`
      );
    }
  }

  // 4. Top-10 Holder Concentration (v0.3.0: discounts ONLY verified protocol PDAs when present)
  if (!mintInfo.isNativeWrappedSol && typeof holders?.top10Pct === "number") {
    const useEffective =
      typeof holders.effectiveTop10Pct === "number" && (holders.verifiedProtocolVaultCount ?? 0) > 0;
    const pct = useEffective ? holders.effectiveTop10Pct : holders.top10Pct;
    const unverifiedNote =
      useEffective && (holders.unverifiedPdaPct ?? 0) >= 20
        ? ` Unverified off-curve PDAs (${holders.unverifiedPdaPct.toFixed(2)}%) are NOT discounted.`
        : "";
    const detailBase = useEffective
      ? `Raw top-10 is ${holders.top10Pct.toFixed(2)}%, of which ${(holders.verifiedProtocolVaultPct ?? 0).toFixed(2)}% sits in ${holders.verifiedProtocolVaultCount} verified protocol PDA vault(s); effective non-protocol concentration is ${pct.toFixed(2)}%.${unverifiedNote}`
      : null;

    if (pct >= 60) {
      addFactor(
        "concentration-extreme",
        "high",
        18,
        useEffective
          ? `High Effective Top-10 Concentration (${pct.toFixed(2)}%)`
          : `High Top-10 Concentration (${pct.toFixed(2)}%)`,
        detailBase ||
          `Top 10 accounts hold ${pct.toFixed(2)}% of supply (${holders.sourceLabel}). Check whether large wallets are exchange/DAO/vesting vaults.`
      );
    } else if (pct >= 40) {
      addFactor(
        "concentration-elevated",
        "medium",
        12,
        useEffective
          ? `Elevated Effective Top-10 Concentration (${pct.toFixed(2)}%)`
          : `Elevated Top-10 Concentration (${pct.toFixed(2)}%)`,
        detailBase || `Top 10 accounts control ${pct.toFixed(2)}% of total supply (${holders.sourceLabel}).`
      );
    } else if (pct >= 25) {
      addFactor(
        "concentration-moderate",
        "low",
        5,
        useEffective
          ? `Moderate Effective Top-10 Concentration (${pct.toFixed(2)}%)`
          : `Moderate Top-10 Concentration (${pct.toFixed(2)}%)`,
        detailBase || `Top 10 accounts hold ${pct.toFixed(2)}% of supply (${holders.sourceLabel}).`
      );
    } else {
      addFactor(
        "concentration-healthy",
        "info",
        0,
        useEffective
          ? `Distributed Effective Top-10 Holders (${pct.toFixed(2)}%)`
          : `Distributed Top-10 Holders (${pct.toFixed(2)}%)`,
        detailBase || `Top 10 concentration is ${pct.toFixed(2)}% (${holders.sourceLabel}).`
      );
    }
  }

  // 5. Pool Liquidity Depth
  const totalLiq = pools.totalLiquidityUsd || 0;
  const topLiq = pools.topPoolLiquidityUsd || 0;
  if (totalLiq === 0) {
    addFactor(
      "liquidity-none",
      "critical",
      30,
      "No Indexed Solana DEX Liquidity",
      "No active Solana DEX liquidity pools found on DexScreener."
    );
  } else if (topLiq < 25000) {
    addFactor(
      "liquidity-thin",
      "high",
      24,
      `Thin Top Pool Depth ($${Math.round(topLiq).toLocaleString()})`,
      `Deepest pool has under $25K liquidity — even small trades suffer heavy slippage.`
    );
  } else if (topLiq < 100000) {
    addFactor(
      "liquidity-shallow",
      "medium",
      14,
      `Shallow Top Pool Depth ($${Math.round(topLiq).toLocaleString()})`,
      `Deepest single pool is below $100K; $10K swaps require aggregator routing.`
    );
  } else if (topLiq < 500000) {
    addFactor(
      "liquidity-mid",
      "low",
      6,
      `Moderate Pool Depth ($${Math.round(topLiq).toLocaleString()})`,
      `Usable for retail sizes; monitor slippage above $10K.`
    );
  } else {
    addFactor(
      "liquidity-deep",
      "info",
      0,
      `Deep DEX Liquidity ($${Math.round(totalLiq).toLocaleString()} total)`,
      `Deepest single pool holds $${Math.round(topLiq).toLocaleString()} across ${pools.poolCount} active Solana pools.`
    );
  }

  // 5b. R-05 (v1.6.0): Wired LP Safety (unlocked LP riskDelta)
  if (!mintInfo.isNativeWrappedSol && lpSafety && lpSafety.status === "unlocked") {
    const lpPts = Number(lpSafety.riskDelta || 12);
    addFactor(
      "lp-unlocked",
      "high",
      lpPts,
      `Unlocked Pool LP Tokens (${Number(lpSafety.securedPct || 0).toFixed(1)}% secured)`,
      lpSafety.summary || "LP tokens are unlocked and withdrawable by LP holders (rug-pull liquidity withdrawal risk)."
    );
  }

  // 6. $10,000 Round-Trip Execution Cost (R-07 monotonic + negative clamp + routeMismatch + rows fallback)
  const row10k = Array.isArray(slippage?.rows) ? slippage.rows.find((r) => r && r.tradeUsd === 10000) : null;
  const live10kRaw = row10k?.jupiterLive?.available && typeof row10k.jupiterLive.roundTripBps === "number" && Number.isFinite(row10k.jupiterLive.roundTripBps)
    ? row10k.jupiterLive.roundTripBps
    : null;
  const cp10kRaw = row10k?.constantProduct?.available && typeof row10k.constantProduct.roundTripModelBps === "number" && Number.isFinite(row10k.constantProduct.roundTripModelBps)
    ? row10k.constantProduct.roundTripModelBps
    : null;
  const rawRt10k = slippage?.effective10kRoundTripBps;
  const quoteAnomaly = Boolean(
    slippage?.quoteAnomaly ||
      (typeof rawRt10k === "number" && Number.isFinite(rawRt10k) && rawRt10k < 0) ||
      (live10kRaw !== null && live10kRaw < 0)
  );
  const routeMismatch = Boolean(
    slippage?.routeMismatch ||
      (cp10kRaw !== null && cp10kRaw >= 1500 && live10kRaw !== null && live10kRaw < 75)
  );
  const liveQuoteFailed = Boolean(row10k?.jupiterLive && row10k.jupiterLive.available === false && row10k.jupiterLive.error);
  let rt10k = typeof rawRt10k === "number" && Number.isFinite(rawRt10k)
    ? Math.max(0, rawRt10k)
    : (live10kRaw !== null ? Math.max(0, live10kRaw) : (cp10kRaw !== null ? Math.max(0, cp10kRaw) : null));
  if (routeMismatch && cp10kRaw !== null) {
    rt10k = Math.max(rt10k ?? 0, cp10kRaw);
  }
  if (routeMismatch || quoteAnomaly) {
    addFactor(
      "slippage-route-mismatch",
      "high",
      quoteAnomaly && !routeMismatch ? 12 : 14,
      quoteAnomaly && !routeMismatch
        ? "Anomalous Negative Slippage Quote (Fail-Closed)"
        : "Live Quote vs Constant-Product Liquidity Cliff Mismatch",
      quoteAnomaly && !routeMismatch
        ? "Live aggregator returned a negative round-trip slippage quote (clamped to 0 bps with anomaly penalty)."
        : "Live spot quote looks tight (<75 bps) while constant-product pool depth predicts >=15% exit loss (classic single-sided/narrow CLMM mirage)."
    );
  }
  if (typeof rt10k === "number") {
    if (rt10k >= 500) {
      addFactor(
        "slippage-severe",
        "high",
        20,
        `Severe $10K Round-Trip Cost (${(rt10k / 100).toFixed(2)}% / ${rt10k.toFixed(0)} bps)`,
        "Entering and exiting a $10,000 position loses over 5% to price impact and fees."
      );
    } else if (rt10k >= 200) {
      addFactor(
        "slippage-high",
        "medium",
        12,
        `High $10K Round-Trip Cost (${(rt10k / 100).toFixed(2)}% / ${rt10k.toFixed(0)} bps)`,
        "Significant execution drag on $10K swaps; split orders or use limit orders."
      );
    } else if (rt10k >= 75) {
      addFactor(
        "slippage-moderate",
        "low",
        5,
        `Moderate $10K Round-Trip Cost (${(rt10k / 100).toFixed(2)}% / ${rt10k.toFixed(0)} bps)`,
        "Noticeable spread/fee friction on $10K round-trip trades."
      );
    } else {
      addFactor(
        "slippage-tight",
        "info",
        0,
        `Tight $10K Execution (${rt10k.toFixed(1)} bps round-trip)`,
        "Low round-trip execution cost on $10,000 trade size."
      );
    }
  }

  // 7. Jupiter Verification signal (v1.4.7.1 P1-1/P1-7: monotonic fail-closed on HTTP 429 / explicit null!)
  const jupUnavailable = jupiterMeta === null || Boolean(jupiterMeta && jupiterMeta.unavailable === true);
  if ((jupiterMeta === null || (jupiterMeta && !jupiterMeta.isVerified)) && !mintInfo.isNativeWrappedSol) {
    if (jupUnavailable && KNOWN_CANONICAL_VERIFIED.has(mintInfo.mint)) {
      // Canonical known mint: do not penalize rate-limit on already-canonical mint
    } else {
      addFactor(
        "unverified-token",
        "medium",
        8,
        jupUnavailable ? "Jupiter Verification Unavailable (Fail-Closed)" : "Not on Jupiter Verified List",
        jupUnavailable
          ? "Jupiter Tokens v2 returned unavailable/HTTP 429 — conservative +8 unverified-token risk retained (missing telemetry never lowers risk)."
          : "Token is not flagged as verified on Jupiter Tokens v2 — verify mint address carefully against impersonators."
      );
    }
  }

  const hasMalformedExtension = extensions.some((e) => Boolean(e && e.decodeError));
  const hasHolders = Boolean(mintInfo.isNativeWrappedSol || (holders && typeof holders.top10Pct === "number" && Number.isFinite(holders.top10Pct)));
  const hasPools = Boolean(mintInfo.isNativeWrappedSol || (pools && typeof pools.totalLiquidityUsd === "number" && Number.isFinite(pools.totalLiquidityUsd)));
  const hasSlippage = Boolean(mintInfo.isNativeWrappedSol || (slippage && ((typeof slippage.effective10kRoundTripBps === "number" && Number.isFinite(slippage.effective10kRoundTripBps)) || (Array.isArray(slippage.rows) && slippage.rows.some((r) => r.tradeUsd === 10000 && (r.jupiterLive?.available || r.constantProduct?.available))))));
  const missingTelemetry = [];
  if (!hasHolders) missingTelemetry.push("holders");
  if (!hasPools) missingTelemetry.push("pools");
  if (!hasSlippage) missingTelemetry.push("slippage");
  if (jupUnavailable) missingTelemetry.push("jupiter-meta");
  const telemetryCoverage = { hasHolders, hasPools, hasSlippage, hasJupiterMeta: !jupUnavailable, coveredCount: 3 - [hasHolders, hasPools, hasSlippage].filter((x) => !x).length, totalCount: 3, missing: missingTelemetry };

  const clampedScore = Math.max(0, Math.min(100, Math.round(hasMalformedExtension ? Math.max(score, 55) : score)));
  let tier = "LOW";
  let color = "#14f195"; // Solana green
  if (clampedScore >= 70) {
    tier = "CRITICAL";
    color = "#ff4d6d";
  } else if (clampedScore >= 50) {
    tier = "HIGH";
    color = "#ff7b54";
  } else if (clampedScore >= 30) {
    tier = "ELEVATED";
    color = "#f7b801";
  } else if (clampedScore >= 15) {
    tier = "MODERATE";
    color = "#38bdf8";
  }

  const latentControl = evaluateLatentControl(mintInfo);
  const feeCeiling = feeCeilingBps(mintInfo);
  const hookUntrusted = Boolean(mintInfo.isToken2022 && !isRegulatedIssuer && ext.transferHookProgram && transferHookProgram?.immutable !== true);
  const hookImmutableActive = Boolean(mintInfo.isToken2022 && !isRegulatedIssuer && ext.transferHookProgram && transferHookProgram?.immutable === true);
  const unknownExtensionCount = Number(ext.unknownExtensionCount ?? extensions.filter((e) => e && !e.decodeError && /^UnknownExtension\(/.test(String(e.name || ""))).length);
  const liquidityNone = Boolean(!mintInfo.isNativeWrappedSol && hasPools && ((pools?.totalLiquidityUsd || 0) <= 0 || (pools?.poolCount === 0)));
  const effectiveTop10 =
    typeof holders?.ownerTop10Pct === "number" && Number.isFinite(holders.ownerTop10Pct)
      ? Math.max(holders.ownerTop10Pct, typeof holders?.effectiveTop10Pct === "number" ? holders.effectiveTop10Pct : 0)
      : (typeof holders?.effectiveTop10Pct === "number" && (holders?.verifiedProtocolVaultCount ?? 0) > 0
          ? holders.effectiveTop10Pct
          : (typeof holders?.top10Pct === "number" && Number.isFinite(holders.top10Pct) ? holders.top10Pct : null));
  const isMatureBlueChip = Boolean(
    isRegulatedIssuer ||
      isKnownLst ||
      KNOWN_CANONICAL_VERIFIED.has(mintInfo.mint) ||
      (typeof pools?.tokenAgeDays === "number" && pools.tokenAgeDays >= 30)
  );
  const isYoungOrMutable = Boolean(!isMatureBlueChip && !mintInfo.isNativeWrappedSol);
  const unverifiedPdaPct = typeof holders?.unverifiedPdaPct === "number" && Number.isFinite(holders.unverifiedPdaPct) ? holders.unverifiedPdaPct : 0;
  return {
    score: clampedScore,
    tier,
    color,
    isRegulatedStable,
    isRegulatedRwa,
    hasMalformedExtension,
    latentControl,
    feeCeiling,
    hookUntrusted,
    hookImmutableActive,
    unknownExtensionCount,
    liquidityNone,
    effective10kRoundTripBps: rt10k,
    routeMismatch,
    quoteAnomaly,
    liveQuoteFailed,
    lpSafety: lpSafety || null,
    effectiveTop10Pct: effectiveTop10,
    unverifiedPdaPct,
    isMatureBlueChip,
    isYoungOrMutable,
    telemetryCoverage,
    activeRiskFlagsCount: factors.filter((f) => f.points > 0).length,
    factors
  };
}

/**
 * v1.4.0 — Unified ALLOW / LIMIT / BLOCK execution verdict shared verbatim by the CLI, MCP, audit bundle,
 * and the browser (`docs/live-app.js` mirrors this function line-for-line; parity is enforced by
 * `test/v14.test.js`).
 *
 * Rules (deterministic, evaluated in order):
 *   BLOCK  — any hard block (CABAL_ALERT cluster, NonTransferable, paused mint, DefaultAccountState=Frozen,
 *            non-regulated PermanentDelegate) OR score >= 50 (HIGH / CRITICAL tier).
 *   LIMIT  — score >= 30 (ELEVATED tier) OR the active transfer-tax floor: an ACTIVE Token-2022 transfer fee
 *            >= TRANSFER_TAX_FLOOR_BPS (1%) can never be shown as ALLOW, whatever the numeric score is.
 *   ALLOW  — everything else.
 */
export const TRANSFER_TAX_FLOOR_BPS = 100;

export function deriveExecutionVerdict({ risk, mintInfo, walletClusters, transferHookProgram, lpSafety, pools, holders, slippage } = {}) {
  const rawScore = Number(risk?.score ?? 100);
  const score = Number.isFinite(rawScore) ? rawScore : 100;
  const ext = mintInfo?.extensionSummary || {};
  const isRegulatedStable = REGULATED_STABLECOIN_MINTS.has(mintInfo?.mint);
  const isRegulatedRwa = REGULATED_RWA_MINTS.has(mintInfo?.mint);
  const isRegulatedIssuer = isRegulatedStable || isRegulatedRwa;
  const isKnownLst = KNOWN_LST_MINTS.has(mintInfo?.mint);
  const latent = risk?.latentControl || evaluateLatentControl(mintInfo);
  const feeInfo = risk?.feeCeiling || feeCeilingBps(mintInfo);
  const activeFeeBps = feeInfo.feeNow;
  const pendingFeeBps = feeInfo.feeNext;
  const effLp = lpSafety || risk?.lpSafety || null;
  const effRt10k = typeof risk?.effective10kRoundTripBps === "number" ? risk.effective10kRoundTripBps : (typeof slippage?.effective10kRoundTripBps === "number" && Number.isFinite(slippage.effective10kRoundTripBps) ? Math.max(0, slippage.effective10kRoundTripBps) : null);
  const effTop10 = typeof risk?.effectiveTop10Pct === "number" ? risk.effectiveTop10Pct : (typeof holders?.effectiveTop10Pct === "number" ? holders.effectiveTop10Pct : (typeof holders?.top10Pct === "number" ? holders.top10Pct : null));
  const isMatureBlueChip = risk?.isMatureBlueChip !== undefined
    ? Boolean(risk.isMatureBlueChip)
    : Boolean(isRegulatedIssuer || isKnownLst || KNOWN_CANONICAL_VERIFIED.has(mintInfo?.mint) || (typeof pools?.tokenAgeDays === "number" && pools.tokenAgeDays >= 30));
  const isYoungOrMutable = risk?.isYoungOrMutable !== undefined
    ? Boolean(risk.isYoungOrMutable)
    : Boolean(!isMatureBlueChip && !mintInfo?.isNativeWrappedSol);
  const hardBlocks = [];
  const limitReasons = [];
  if (walletClusters?.verdict === "CABAL_ALERT") hardBlocks.push("cabal-alert");
  // R-06/R-07: Zero liquidity & extreme slippage cliff (>= 1500 bps) hard-block; severe slippage (>= 500 bps) LIMIT floor
  if (risk?.liquidityNone || (!mintInfo?.isNativeWrappedSol && pools && (pools.poolCount === 0 || pools.totalLiquidityUsd === 0))) {
    hardBlocks.push("liquidity-none");
  }
  if (!isRegulatedIssuer && typeof effRt10k === "number") {
    if (effRt10k >= 1500) hardBlocks.push("slippage-cliff");
    else if (effRt10k >= 500) limitReasons.push("slippage-severe");
  }
  if (risk?.routeMismatch || slippage?.routeMismatch) limitReasons.push("slippage-route-mismatch");
  if (risk?.quoteAnomaly || slippage?.quoteAnomaly) limitReasons.push("slippage-quote-anomaly");
  if (isYoungOrMutable && risk?.liveQuoteFailed) limitReasons.push("slippage-live-failed");
  // R-05: Unlocked LP floor (young/mutable non-bluechip tokens)
  if (!isMatureBlueChip && effLp && effLp.status === "unlocked") {
    if (Number(effLp.top1LpPct || 0) >= 80 && Number(effLp.securedPct || 0) === 0) hardBlocks.push("lp-deployer-withdrawable");
    else limitReasons.push("lp-unlocked");
  }
  // R-04: Young/mutable concentration & unverified PDA / coordinated observation floors (blue chips like RAY/JUP/GTR exempt!)
  if (isYoungOrMutable) {
    const unvPdaPct = Number(walletClusters?.creatorLink?.unverifiedPdaPct ?? holders?.unverifiedPdaPct ?? risk?.unverifiedPdaPct ?? 0);
    if (unvPdaPct >= 10) hardBlocks.push("unverified-pda-young");
    if (typeof effTop10 === "number") {
      if (effTop10 >= 60) hardBlocks.push("concentration-extreme-young");
      else if (effTop10 >= 45) limitReasons.push("concentration-high-young");
    }
    if (walletClusters?.verdict === "COORDINATED_OBSERVATION") limitReasons.push("cabal-coordinated-young");
  }
  if (mintInfo?.isToken2022) {
    if (ext.isNonTransferable) hardBlocks.push("t22-non-transferable");
    if (ext.isPaused) hardBlocks.push("t22-paused");
    if (ext.defaultAccountState === "Frozen") hardBlocks.push("t22-default-frozen");
    if (ext.permanentDelegate && !isRegulatedIssuer) hardBlocks.push("t22-permanent-delegate");
    if ((Array.isArray(mintInfo?.extensions) && mintInfo.extensions.some((e) => Boolean(e && e.decodeError))) || risk?.hasMalformedExtension) {
      hardBlocks.push("t22-malformed-extension");
    }
    if (latent.hardBlock) hardBlocks.push("t22-latent-authorities");
    if (!isRegulatedIssuer && pendingFeeBps >= 500) hardBlocks.push("t22-fee-timebomb");
    if (!isRegulatedIssuer && activeFeeBps >= 500) hardBlocks.push("t22-excessive-transfer-fee");
    const hookUntrusted = risk?.hookUntrusted !== undefined ? Boolean(risk.hookUntrusted) : Boolean(!isRegulatedIssuer && ext.transferHookProgram && transferHookProgram?.immutable !== true);
    if (hookUntrusted) hardBlocks.push("t22-transfer-hook-untrusted");
    if (latent.limitFloor) limitReasons.push("t22-latent-authorities");
    if (!isRegulatedIssuer && (activeFeeBps > 0 || pendingFeeBps >= 100)) limitReasons.push("t22-transfer-fee");
    if (!isRegulatedIssuer && ext.transferHookProgram && !hookUntrusted) limitReasons.push("t22-transfer-hook-active");
    const unkExt = Number(risk?.unknownExtensionCount ?? ext.unknownExtensionCount ?? (Array.isArray(mintInfo?.extensions) ? mintInfo.extensions.filter((e) => e && !e.decodeError && /^UnknownExtension\(/.test(String(e.name || ""))).length : 0));
    if (unkExt > 0) limitReasons.push("t22-unknown-extension");
  }
  const missingTelemetry = Array.isArray(risk?.telemetryCoverage?.missing) ? risk.telemetryCoverage.missing : [];
  const transferTaxFloorApplied = (activeFeeBps >= TRANSFER_TAX_FLOOR_BPS || (!isRegulatedIssuer && (activeFeeBps > 0 || pendingFeeBps >= 100))) && hardBlocks.length === 0 && score < 30;
  const latentFloorApplied = limitReasons.length > 0 && hardBlocks.length === 0 && score < 30;
  const coverageFloorApplied = missingTelemetry.length > 0 && hardBlocks.length === 0 && score < 30 && !transferTaxFloorApplied;
  const verdict =
    hardBlocks.length > 0 || score >= 50
      ? "BLOCK"
      : score >= 30 || transferTaxFloorApplied || latentFloorApplied || coverageFloorApplied
        ? "LIMIT"
        : "ALLOW";
  return { verdict, hardBlocks, limitReasons, transferTaxFloorApplied, latentFloorApplied, coverageFloorApplied, missingTelemetry, activeFeeBps, pendingFeeBps };
}
