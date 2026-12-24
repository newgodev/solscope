// Transparent, deterministic 0–100 Execution Risk Score engine.
// Every single risk point is traceable to a verifiable on-chain or live market signal.

export const REGULATED_STABLECOIN_MINTS = new Set([
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", // USDC
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", // USDT
  "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo", // PYUSD
  "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH"  // USDG
]);

export const REGULATED_RWA_MINTS = new Set([
  "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh", // NVDAx (Backed Finance xStocks)
  "XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB", // TSLAx (Backed Finance xStocks)
  "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W", // SPYx (Backed Finance xStocks)
  "XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp", // AAPLx (Backed Finance xStocks)
  "XsCPL9dNWBMvFtTmwcCA5v3xWPSMEBCszbQdiLLq6aN"  // GOOGLx (Backed Finance xStocks)
]);

export const KNOWN_CANONICAL_VERIFIED = new Set([
  "So11111111111111111111111111111111111111112",
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
  "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo",
  "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH",
  "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R",
  "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
  "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn",
  "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
  "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm",
  "mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So",
  "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh",
]);

const KNOWN_LST_MINTS = new Set([
  "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn", // JitoSOL
  "mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So",  // mSOL
  "bSo13r4TkiE4KumL71LsHTPpL2euBYLFx6h9HP3piy1",  // bSOL
  "jupSoLaHXQiZZTSfEWMTRRgpnyFm8f6sZdosWBjx93v",  // jupSOL
  "5oVNBeEEQvYi1cX3ir8Dx5n1P7pdxydbGF2X4TxVusJm"  // INF
]);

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
  "mint-authority-active": { severity: "high", description: "Mint authority can inflate supply" },
  "mint-authority-regulated": { severity: "medium", description: "Mint authority held by a regulated stablecoin issuer" },
  "mint-authority-revoked": { severity: "info", description: "Mint authority is revoked" },
  "slippage-high": { severity: "medium", description: "$10K round-trip costs 200-500 bps" },
  "slippage-moderate": { severity: "low", description: "$10K round-trip costs 75-200 bps" },
  "slippage-severe": { severity: "high", description: "$10K round-trip costs 500+ bps" },
  "slippage-tight": { severity: "info", description: "$10K round-trip costs under 75 bps" },
  "t22-close-authority": { severity: "low", description: "Token-2022 MintCloseAuthority is set" },
  "t22-confidential-transfer": { severity: "medium", description: "Token-2022 confidential transfer extension encrypts balances/transfers" },
  "t22-default-frozen": { severity: "high", description: "Token-2022 accounts are frozen by default" },
  "t22-interest-bearing": { severity: "low", description: "Token-2022 InterestBearingConfig rescales UI display balances over time" },
  "t22-non-transferable": { severity: "critical", description: "Token-2022 mint is non-transferable" },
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

export function computeExecutionRisk({
  mintInfo,
  holders,
  pools,
  slippage,
  jupiterMeta,
  transferHookProgram,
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
    if (feeSchedule?.pendingIncrease === true) {
      addFactor(
        "t22-transfer-fee-pending-increase",
        "high",
        14,
        `Pending Token-2022 Transfer Fee Increase (to ${feeSchedule.newerBasisPoints} bps at epoch ${feeSchedule.newerEpoch})`,
        `Scheduled fee increase from ${feeSchedule.olderBasisPoints} bps to ${feeSchedule.newerBasisPoints} bps activates at epoch ${feeSchedule.newerEpoch}; trades across the epoch boundary can face higher withholding.`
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

  // 6. $10,000 Round-Trip Execution Cost
  const rt10k = slippage.effective10kRoundTripBps;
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
  const hasHolders = Boolean(mintInfo.isNativeWrappedSol || (holders && typeof holders.top10Pct === "number"));
  const hasPools = Boolean(mintInfo.isNativeWrappedSol || (pools && typeof pools.totalLiquidityUsd === "number"));
  const hasSlippage = Boolean(mintInfo.isNativeWrappedSol || (slippage && (typeof slippage.effective10kRoundTripBps === "number" || (Array.isArray(slippage.rows) && slippage.rows.some((r) => r.tradeUsd === 10000 && (r.jupiterLive?.available || r.constantProduct?.available))))));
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

  return {
    score: clampedScore,
    tier,
    color,
    isRegulatedStable,
    isRegulatedRwa,
    hasMalformedExtension,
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

export function deriveExecutionVerdict({ risk, mintInfo, walletClusters } = {}) {
  const score = Number(risk?.score ?? 100);
  const ext = mintInfo?.extensionSummary || {};
  const isRegulatedStable = REGULATED_STABLECOIN_MINTS.has(mintInfo?.mint);
  const isRegulatedRwa = REGULATED_RWA_MINTS.has(mintInfo?.mint);
  const isRegulatedIssuer = isRegulatedStable || isRegulatedRwa;
  const activeFeeBps = ext.hasActiveTransferFee ? Number(ext.transferFeeBps || 0) : 0;
  const hardBlocks = [];
  if (walletClusters?.verdict === "CABAL_ALERT") hardBlocks.push("cabal-alert");
  if (mintInfo?.isToken2022) {
    if (ext.isNonTransferable) hardBlocks.push("t22-non-transferable");
    if (ext.isPaused) hardBlocks.push("t22-paused");
    if (ext.defaultAccountState === "Frozen") hardBlocks.push("t22-default-frozen");
    if (ext.permanentDelegate && !isRegulatedIssuer) hardBlocks.push("t22-permanent-delegate");
    if ((Array.isArray(mintInfo?.extensions) && mintInfo.extensions.some((e) => Boolean(e && e.decodeError))) || risk?.hasMalformedExtension) {
      hardBlocks.push("t22-malformed-extension");
    }
  }
  const missingTelemetry = Array.isArray(risk?.telemetryCoverage?.missing) ? risk.telemetryCoverage.missing : [];
  const coverageFloorApplied = missingTelemetry.length > 0 && hardBlocks.length === 0 && score < 30 && activeFeeBps < TRANSFER_TAX_FLOOR_BPS;
  const transferTaxFloorApplied = activeFeeBps >= TRANSFER_TAX_FLOOR_BPS && hardBlocks.length === 0 && score < 30;
  const verdict =
    hardBlocks.length > 0 || score >= 50
      ? "BLOCK"
      : score >= 30 || activeFeeBps >= TRANSFER_TAX_FLOOR_BPS || coverageFloorApplied
        ? "LIMIT"
        : "ALLOW";
  return { verdict, hardBlocks, transferTaxFloorApplied, coverageFloorApplied, missingTelemetry, activeFeeBps };
}
