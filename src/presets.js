// Verified Solana Mainnet token presets for 1-click CLI & Dashboard inspection

export const TOKEN_PROGRAM_ID = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const TOKEN_2022_PROGRAM_ID = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";

export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const WSOL_MINT = "So11111111111111111111111111111111111111112";

export const PRESETS = [
  {
    symbol: "SOL",
    name: "Wrapped SOL",
    mint: WSOL_MINT,
    tag: "Native Wrapped",
    note: "SPL Token (supply=0 on mint; dynamic lamport wrapping)"
  },
  {
    symbol: "USDC",
    name: "USD Coin",
    mint: USDC_MINT,
    tag: "Regulated Stable",
    note: "SPL Token with active Circle mint & freeze authorities"
  },
  {
    symbol: "RAY",
    name: "Raydium",
    mint: "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R",
    tag: "DeFi DEX",
    note: "SPL Token, revoked mint & freeze authority"
  },
  {
    symbol: "JUP",
    name: "Jupiter",
    mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
    tag: "Aggregator",
    note: "SPL Token, deep liquidity & governance vaults"
  },
  {
    symbol: "BONK",
    name: "Bonk",
    mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
    tag: "Memecoin",
    note: "SPL Token, 5 decimals, huge supply (BigInt stress test)"
  },
  {
    symbol: "PYUSD",
    name: "PayPal USD",
    mint: "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo",
    tag: "Token-2022",
    note: "Token-2022 with 8 TLV extensions (PermanentDelegate, TransferFee, Metadata)"
  },
  {
    symbol: "BERN",
    name: "BonkEarn",
    mint: "CKfatsPMUf8SkiURsDXs7eK6GWb4Jsd6UDbs7twMCWxo",
    tag: "Token-2022 Fee",
    note: "Token-2022 with live non-zero TransferFeeConfig extension"
  },
  {
    symbol: "USDG",
    name: "Global Dollar",
    mint: "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH",
    tag: "Token-2022",
    note: "Token-2022 with active PermanentDelegate, 0 bps TransferFeeConfig, null TransferHook"
  },
  {
    symbol: "NVDAX",
    name: "NVIDIA xStock",
    mint: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh",
    tag: "Token-2022",
    note: "Token-2022 with active PermanentDelegate, Pausable (#26), null TransferHook"
  },
  {
    symbol: "WHOOPZEE",
    name: "WHOOPZEE",
    mint: "68ZWJjjnxdnLD7p9A2qrGtSjUdNQJFW29B9haqZdTXKa",
    tag: "Token-2022 Fee",
    note: "Token-2022 with active 300 bps TransferFeeConfig"
  },
  {
    symbol: "GTR",
    name: "GETTR Token",
    mint: "CatEvkKVmK2fsiVJZ3EzEBuCW8bmNoHKxsXvbBggdebp",
    tag: "Vesting PDA Guard",
    note: "Live Solscan L2 proof — Ed25519 off-curve guard recognizes 87.56% Streamflow 5-yr vesting escrow PDA (0 false cabal alerts)"
  },
  {
    symbol: "KOLMAS",
    name: "KolMas",
    mint: "3hZDcUFZLUUj6wyUmharAmySu5X7NhhXdddbCXvdpump",
    tag: "Live Cabal Proof",
    note: "Pump.fun token — Solscan Pro L2 proved 9 top on-curve EOA holders collapse into 1 actor + serial_token_creator"
  },
  {
    symbol: "JUNE",
    name: "JUNE",
    mint: "4zNvaRvz75H8GvNEzKJ1vBoAgBJd7zvC4gqpNdxjpump",
    tag: "CEX Filter Proof",
    note: "Pump.fun token — Solscan Pro L2 2-hop filtered 4 CEX/bridge hot wallets (ChangeNow/Gate/Relay/SideShift) with 0 false Sybil merges"
  }
];

/**
 * Resolve either a preset symbol (e.g., "RAY", "sol", "pyusd") or a raw Solana mint address.
 * @param {string} input
 * @returns {{ mint: string, preset: object | null }}
 */
export function resolveMintInput(input) {
  const clean = String(input || "").trim();
  const upper = clean.toUpperCase();
  const bySymbol = PRESETS.find((p) => p.symbol === upper);
  if (bySymbol) {
    return { mint: bySymbol.mint, preset: bySymbol };
  }
  const byMint = PRESETS.find((p) => p.mint === clean);
  return { mint: clean, preset: byMint || null };
}
