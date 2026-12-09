// Transparent, deterministic 0–100 Execution Risk Score engine.
// Every single risk point is traceable to a verifiable on-chain or live market signal.

const REGULATED_STABLECOIN_MINTS = new Set([
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", // USDC
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", // USDT
  "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo", // PYUSD
  "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH"  // USDG
]);

/**
 * Compute transparent 0-100 Execution Risk Score + itemized human-readable flags.
 */
export function computeExecutionRisk({ mintInfo, holders, pools, slippage, jupiterMeta }) {
  const factors = [];
  let score = 0;

  const isRegulatedStable = REGULATED_STABLECOIN_MINTS.has(mintInfo.mint);
  const addFactor = (id, severity, points, title, detail) => {
    score += points;
    factors.push({ id, severity, points, title, detail });
  };

  // 1. Mint Authority
  if (mintInfo.mintAuthority) {
    if (isRegulatedStable) {
      addFactor(
        "mint-authority-regulated",
        "medium",
        8,
        "Active Mint Authority (Regulated Issuer)",
        `Mint authority ${mintInfo.mintAuthority.slice(0, 8)}... can mint supply. Expected for fiat-backed stablecoins, but still represents issuer custody risk.`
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
    if (isRegulatedStable) {
      addFactor(
        "freeze-authority-regulated",
        "medium",
        7,
        "Active Freeze Authority (Compliance Control)",
        `Freeze authority ${mintInfo.freezeAuthority.slice(0, 8)}... can freeze holder token accounts (standard for regulated stablecoins).`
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
  const ext = mintInfo.extensionSummary;
  if (mintInfo.isToken2022) {
    if (ext.permanentDelegate) {
      const pts = isRegulatedStable ? 8 : 18;
      addFactor(
        "t22-permanent-delegate",
        isRegulatedStable ? "medium" : "critical",
        pts,
        "Token-2022 Permanent Delegate",
        `Delegate ${ext.permanentDelegate.slice(0, 8)}... has protocol-level authority to transfer or burn tokens from any holder account.`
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
    if (ext.mintCloseAuthority && !isRegulatedStable) {
      addFactor(
        "t22-close-authority",
        "low",
        4,
        "Token-2022 MintCloseAuthority",
        `Authority ${ext.mintCloseAuthority.slice(0, 8)}... may close the mint when supply reaches zero.`
      );
    }
  }

  // 4. Top-10 Holder Concentration
  if (!mintInfo.isNativeWrappedSol && typeof holders.top10Pct === "number") {
    const pct = holders.top10Pct;
    if (pct >= 60) {
      addFactor(
        "concentration-extreme",
        "high",
        18,
        `High Top-10 Concentration (${pct.toFixed(2)}%)`,
        `Top 10 accounts hold ${pct.toFixed(2)}% of supply (${holders.sourceLabel}). Check whether large wallets are exchange/DAO/vesting vaults.`
      );
    } else if (pct >= 40) {
      addFactor(
        "concentration-elevated",
        "medium",
        12,
        `Elevated Top-10 Concentration (${pct.toFixed(2)}%)`,
        `Top 10 accounts control ${pct.toFixed(2)}% of total supply (${holders.sourceLabel}).`
      );
    } else if (pct >= 25) {
      addFactor(
        "concentration-moderate",
        "low",
        5,
        `Moderate Top-10 Concentration (${pct.toFixed(2)}%)`,
        `Top 10 accounts hold ${pct.toFixed(2)}% of supply (${holders.sourceLabel}).`
      );
    } else {
      addFactor(
        "concentration-healthy",
        "info",
        0,
        `Distributed Top-10 Holders (${pct.toFixed(2)}%)`,
        `Top 10 concentration is ${pct.toFixed(2)}% (${holders.sourceLabel}).`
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

  // 7. Jupiter Verification signal
  if (jupiterMeta && !jupiterMeta.isVerified && !mintInfo.isNativeWrappedSol) {
    addFactor(
      "unverified-token",
      "medium",
      8,
      "Not on Jupiter Verified List",
      "Token is not flagged as verified on Jupiter Tokens v2 — verify mint address carefully against impersonators."
    );
  }

  const clampedScore = Math.max(0, Math.min(100, Math.round(score)));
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
    activeRiskFlagsCount: factors.filter((f) => f.points > 0).length,
    factors
  };
}
