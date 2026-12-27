// Single source of truth for canonical regulated/LST/verified Solana mints,
// authority-pinned issuer profiles, transfer-hook loaders, wash-volume haircuts,
// and shared DexScreener pool summarization.

import { WSOL_MINT } from "./program-ids.js";

export const REGULATED_STABLECOIN_MINTS = new Set([
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", // USDC (Circle)
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", // USDT (Tether)
  "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo", // PYUSD (Paxos)
  "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH", // USDG (Paxos)
  "USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA",  // USDS (Sky)
  "9zNQRsGLjNKwCUU5Gq5LR8beUCPzQMVMqKAi3SSZh54u"  // FDUSD (First Digital)
]);

export const REGULATED_RWA_MINTS = new Set([
  "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh", // NVDAx (Backed Finance xStocks)
  "XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB", // TSLAx (Backed Finance xStocks)
  "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W", // SPYx (Backed Finance xStocks)
  "XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp", // AAPLx (Backed Finance xStocks)
  "XsCPL9dNWBMvFtTmwcCA5v3xWPSMEBCszbQdiLLq6aN", // GOOGLx (Backed Finance xStocks)
  "Xs3eBt7uRfJX8QUs4suhyU8p2M6DoUDrJyWBa8LLZsg"  // AMZNx (Backed Finance xStocks, live-verified)
]);

export const KNOWN_LST_MINTS = new Set([
  "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn", // JitoSOL
  "mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So",  // mSOL
  "bSo13r4TkiE4KumL71LsHTPpL2euBYLFx6h9HP3piy1",  // bSOL
  "jupSoLaHXQiZZTSfEWMTRRgpnyFm8f6sZdosWBjx93v",  // jupSOL
  "5oVNBeEEQvYi1cX3ir8Dx5n1P7pdxydbGF2X4TxVusJm"  // INF
]);

// Verified classic-SPL protocol/governance mints whose sole live mintAuthority is a known on-chain DAO/pool PDA.
export const PINNED_PROTOCOL_MINT_PROFILES = Object.freeze({
  orcaEKTdK7LKz57vaAYr9QeNsVEPfiu6QeMU1kektZE: Object.freeze({
    symbol: "ORCA",
    isToken2022: false,
    mintAuthority: "GwH3Hiv5mACLX3ufTw1pFsrhSPon5tdw252DBs4Rx4PV"
  }),
  "27G8MtK7VtTcCHkpASjSDdkWWYfoqT6ggEuKidVJidD4": Object.freeze({
    symbol: "JLP",
    isToken2022: false,
    mintAuthority: "AVzP2GeRmqGphJsMxWoqjpUifPpCret7LqWhD8NWQK49",
    freezeAuthority: "AVzP2GeRmqGphJsMxWoqjpUifPpCret7LqWhD8NWQK49"
  })
});

export const KNOWN_PROTOCOL_MINT_AUTHORITY_MINTS = new Set(Object.keys(PINNED_PROTOCOL_MINT_PROFILES));

export const KNOWN_CANONICAL_VERIFIED = new Set([
  WSOL_MINT,
  ...REGULATED_STABLECOIN_MINTS,
  ...REGULATED_RWA_MINTS,
  ...KNOWN_LST_MINTS,
  "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R", // RAY
  "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", // JUP
  "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", // BONK
  "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm", // WIF
  "jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL",  // JTO
  "orcaEKTdK7LKz57vaAYr9QeNsVEPfiu6QeMU1kektZE", // ORCA
  "KMNo3nJsBXfcpJTVhZcXLW7RmTwTt4GVFE7suUBo9sS",  // KMNO
  "6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN", // TRUMP
  "9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump", // FARTCOIN
  "27G8MtK7VtTcCHkpASjSDdkWWYfoqT6ggEuKidVJidD4"  // JLP
]);

export const PINNED_LST_MINT_PROFILES = Object.freeze({
  J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn: Object.freeze({ symbol: "JitoSOL", mintAuthorities: Object.freeze(["6iQKfEyhr3bZMotVkW6beNZz5CPAkiwvgV2CTje9pVSS"]) }),
  mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So: Object.freeze({ symbol: "mSOL", mintAuthorities: Object.freeze(["3JLPCS1qM2zRw3Dp6V4hZnYHd4toMNPkNesXdX9tg6KM"]) }),
  bSo13r4TkiE4KumL71LsHTPpL2euBYLFx6h9HP3piy1: Object.freeze({ symbol: "bSOL", mintAuthorities: Object.freeze(["6WecYymEARvjG5ZyqkrVQ6YkhPfujNzWpSPwNKXHCbV2"]) }),
  jupSoLaHXQiZZTSfEWMTRRgpnyFm8f6sZdosWBjx93v: Object.freeze({ symbol: "jupSOL", mintAuthorities: Object.freeze(["EMjuABxELpYWYEwjkKmQKBNCwdaFAy4QYAs6W9bDQDNw"]) }),
  "5oVNBeEEQvYi1cX3ir8Dx5n1P7pdxydbGF2X4TxVusJm": Object.freeze({ symbol: "INF", mintAuthorities: Object.freeze(["AYhux5gJzCoeoc1PoJ1VxwPDe22RwcvpHviLDD1oCGvW"]) })
});

export const MAJOR_QUOTE_MINTS = new Set([
  WSOL_MINT,
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", // USDC
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", // USDT
  "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH", // USDG
  "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo", // PYUSD
  "USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA",  // USDS
  "9zNQRsGLjNKwCUU5Gq5LR8beUCPzQMVMqKAi3SSZh54u", // FDUSD
  "27G8MtK7VtTcCHkpASjSDdkWWYfoqT6ggEuKidVJidD4", // JLP
  "mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So",  // mSOL
  "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn", // JitoSOL
  "bSo13r4TkiE4KumL71LsHTPpL2euBYLFx6h9HP3piy1",  // bSOL
  "jupSoLaHXQiZZTSfEWMTRRgpnyFm8f6sZdosWBjx93v",  // jupSOL
  "5oVNBeEEQvYi1cX3ir8Dx5n1P7pdxydbGF2X4TxVusJm"  // INF
]);

export const KNOWN_T22_EXTENSION_NAMES = Object.freeze({
  1: "TransferFeeConfig",
  2: "TransferFeeAmount",
  3: "MintCloseAuthority",
  4: "ConfidentialTransferMint",
  5: "ConfidentialTransferAccount",
  6: "DefaultAccountState",
  7: "ImmutableOwner",
  8: "MemoTransfer",
  9: "NonTransferable",
  10: "InterestBearingConfig",
  11: "CpiGuard",
  12: "PermanentDelegate",
  13: "NonTransferableAccount",
  14: "TransferHook",
  15: "TransferHookAccount",
  16: "ConfidentialTransferFeeConfig",
  17: "ConfidentialTransferFeeAmount",
  18: "MetadataPointer",
  19: "TokenMetadata",
  20: "GroupPointer",
  21: "TokenGroup",
  22: "GroupMemberPointer",
  23: "TokenGroupMember",
  24: "ConfidentialMintBurn",
  25: "ScaledUiAmount",
  26: "Pausable",
  27: "PausableAccount",
  28: "PermissionedBurn"
});

const KNOWN_T22_NAME_TO_TYPE = Object.freeze(
  Object.fromEntries(Object.entries(KNOWN_T22_EXTENSION_NAMES).map(([k, v]) => [v, Number(k)]))
);

export function nonEmptyStr(...vals) {
  for (const v of vals) {
    if (typeof v === "string" && v.trim().length > 0) return v;
  }
  return null;
}

export function hasConsistentMintAddress(mintInfo) {
  if (!mintInfo || typeof mintInfo !== "object") return false;
  const a = typeof mintInfo.mint === "string" && mintInfo.mint.trim() ? mintInfo.mint.trim() : null;
  const b = typeof mintInfo.address === "string" && mintInfo.address.trim() ? mintInfo.address.trim() : null;
  if (a && b && a !== b) return false;
  return true;
}

export function isToken2022Mint(mintInfo) {
  if (!mintInfo || typeof mintInfo !== "object") return false;
  if (
    mintInfo.isToken2022 === true ||
    mintInfo.programId === "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb" ||
    mintInfo.owner === "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb" ||
    mintInfo.tokenStandard === "Token-2022" ||
    mintInfo.standard === "Token-2022"
  ) {
    return true;
  }
  if (Array.isArray(mintInfo.extensions) && mintInfo.extensions.length > 0) return true;
  const s = mintInfo.extensionSummary;
  if (s && typeof s === "object") {
    if (
      Number(s.count || 0) > 0 ||
      (Array.isArray(s.names) && s.names.length > 0) ||
      (s.transferFeeBps !== undefined && s.transferFeeBps !== null && (typeof s.transferFeeBps === "boolean" || (String(s.transferFeeBps).trim() !== "" && (!Number.isFinite(Number(s.transferFeeBps)) || Number(s.transferFeeBps) !== 0)))) ||
      s.hasActiveTransferFee === true ||
      Boolean(s.transferFeeSchedule) ||
      Boolean(nonEmptyStr(s.permanentDelegate)) ||
      Boolean(nonEmptyStr(s.transferHookProgram)) ||
      Boolean(nonEmptyStr(s.transferHookAuthority)) ||
      Boolean(nonEmptyStr(s.defaultAccountState)) ||
      Boolean(nonEmptyStr(s.mintCloseAuthority)) ||
      s.isPausable === true ||
      Boolean(nonEmptyStr(s.pausableAuthority)) ||
      s.isPaused === true ||
      s.isNonTransferable === true ||
      Number(s.unknownExtensionCount || 0) > 0 ||
      Boolean(s.scaledUiAmount) ||
      Boolean(s.interestBearing) ||
      Boolean(s.confidentialTransfer) ||
      Boolean(s.metadataPointer) ||
      Boolean(s.groupPointer) ||
      Boolean(s.tokenGroup) ||
      Boolean(s.groupMemberPointer) ||
      Boolean(s.tokenGroupMember) ||
      Boolean(nonEmptyStr(s.permissionedBurnAuthority)) ||
      Boolean(nonEmptyStr(s.transferFeeConfigAuthority)) ||
      Boolean(nonEmptyStr(s.withdrawWithheldAuthority))
    ) {
      return true;
    }
  }
  return false;
}

export function canonicalExtensionTypeId(ext) {
  if (!ext || typeof ext !== "object") return null;
  if (typeof ext.typeId === "number" && Number.isInteger(ext.typeId)) return ext.typeId;
  if (typeof ext.name === "string" && Object.hasOwn(KNOWN_T22_NAME_TO_TYPE, ext.name)) {
    return KNOWN_T22_NAME_TO_TYPE[ext.name];
  }
  return null;
}

export function findExtensionsByNameOrTypeId(extensions, name, typeId = null) {
  if (!Array.isArray(extensions)) return [];
  const tid = typeId !== null && typeId !== undefined ? typeId : (Object.hasOwn(KNOWN_T22_NAME_TO_TYPE, name) ? KNOWN_T22_NAME_TO_TYPE[name] : null);
  return extensions.filter((e) => e && typeof e === "object" && !e.decodeError && (e.name === name || (tid !== null && e.typeId === tid)));
}

export function findExtensionByNameOrTypeId(extensions, name, typeId = null) {
  const list = findExtensionsByNameOrTypeId(extensions, name, typeId);
  return list.length > 0 ? list[0] : null;
}

export function hasDuplicateExtensions(extensions) {
  if (!Array.isArray(extensions) || extensions.length < 2) return false;
  const seenTypes = new Set();
  const seenNames = new Set();
  for (const e of extensions) {
    if (!e || typeof e !== "object" || e.decodeError) continue;
    const tid = canonicalExtensionTypeId(e);
    if (tid !== null) {
      if (seenTypes.has(tid)) return true;
      seenTypes.add(tid);
    }
    const nm = typeof e.name === "string" && e.name ? e.name : (tid !== null && KNOWN_T22_EXTENSION_NAMES[tid] ? KNOWN_T22_EXTENSION_NAMES[tid] : null);
    if (nm) {
      if (seenNames.has(nm)) return true;
      seenNames.add(nm);
    }
  }
  return false;
}

export function countUnknownExtensions(extensions) {
  if (!Array.isArray(extensions)) return 0;
  let n = 0;
  for (const e of extensions) {
    if (!e || typeof e !== "object" || e.decodeError) continue;
    const hasValidType = typeof e.typeId === "number" && Object.hasOwn(KNOWN_T22_EXTENSION_NAMES, e.typeId);
    const hasValidName = typeof e.name === "string" && Object.hasOwn(KNOWN_T22_NAME_TO_TYPE, e.name);
    if (/^UnknownExtension\(/.test(String(e.name || "")) || (!hasValidType && !hasValidName)) {
      n++;
    } else if (typeof e.typeId === "number" && !Object.hasOwn(KNOWN_T22_EXTENSION_NAMES, e.typeId)) {
      n++;
    }
  }
  return n;
}

export const VERIFIED_STABLECOIN_ISSUER_PROFILES = Object.freeze({
  "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo": Object.freeze({
    id: "paxos_pyusd",
    isToken2022: true,
    mintAuthorities: new Set(["DRXA1H9SjZPyPCEeuAWpfwk8GqVW6dZsKFAtdfpFwApX"]),
    freezeAuthorities: new Set(["2apBGMsS6ti9RyF5TwQTDswXBWskiJP2LD4cUEDqYJjk"]),
    adminAuthorities: new Set(["2apBGMsS6ti9RyF5TwQTDswXBWskiJP2LD4cUEDqYJjk"]),
    allowedConfFeeElgamalPubkeys: new Set(["2u9rVXG8n3sN1ChKwrkQZaWoPapzC49iBXd2Y9Kpg5cJ"]),
    allowedExtensionTypes: new Set([1, 3, 4, 12, 14, 16, 18, 19])
  }),
  "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH": Object.freeze({
    id: "paxos_usdg",
    isToken2022: true,
    mintAuthorities: new Set(["8kC6WyMQvcKynL3oXxJdH1aH6sEpuL4KQHX2tY8nDkwy"]),
    freezeAuthorities: new Set(["2apBGMsS6ti9RyF5TwQTDswXBWskiJP2LD4cUEDqYJjk"]),
    adminAuthorities: new Set(["2apBGMsS6ti9RyF5TwQTDswXBWskiJP2LD4cUEDqYJjk"]),
    allowedConfFeeElgamalPubkeys: new Set(["3cY3JBNBCoUjhbM3HgruAvRwUv3mhYsG58pv6zGZ9utp"]),
    allowedExtensionTypes: new Set([1, 3, 4, 12, 14, 16, 18, 19])
  }),
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v": Object.freeze({
    id: "circle_usdc",
    isToken2022: false,
    mintAuthorities: new Set(["BJE5MMbqXjVwjAF7oxwPYXnTXDyspzZyt4vwenNw5ruG"]),
    freezeAuthorities: new Set(["7dGbd2QZcCKcTndnHcTL8q7SMVXAkp688NTQYwrRCrar"]),
    adminAuthorities: new Set(),
    allowedExtensionTypes: new Set()
  }),
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB": Object.freeze({
    id: "tether_usdt",
    isToken2022: false,
    mintAuthorities: new Set(["Q6XprfkF8RQQKoQVG33xT88H7wi8Uk1B1CC7YAs69Gi"]),
    freezeAuthorities: new Set(["Q6XprfkF8RQQKoQVG33xT88H7wi8Uk1B1CC7YAs69Gi"]),
    adminAuthorities: new Set(),
    allowedExtensionTypes: new Set()
  }),
  "USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA": Object.freeze({
    id: "sky_usds",
    isToken2022: false,
    mintAuthorities: new Set(["BEvTHkTyXooyaJzP8egDUC7WQK8cyRrq5WvERZNWhuah"]),
    freezeAuthorities: new Set(["AYPtjx4Hc8us1ikULUedkmZ3wtiD6tmL7gK3qe4V3oHt"]),
    adminAuthorities: new Set(),
    allowedExtensionTypes: new Set()
  }),
  "9zNQRsGLjNKwCUU5Gq5LR8beUCPzQMVMqKAi3SSZh54u": Object.freeze({
    id: "firstdigital_fdusd",
    isToken2022: false,
    mintAuthorities: new Set(["9eXtLy4zFu2kKdWDJBfAKD7TvwtTA1zrZHHJXnCkUpGf"]),
    freezeAuthorities: new Set(["83HyrPyXfzUoVFHrxBNPQzUKEarBa6HkAtL8z3bYj4QF"]),
    adminAuthorities: new Set(),
    allowedExtensionTypes: new Set()
  })
});

export const VERIFIED_RWA_ISSUER_PROFILES = Object.freeze({
  backed_xstocks: Object.freeze({
    id: "backed_xstocks",
    label: "Backed Finance xStocks",
    mintAuthorities: new Set([
      "7pt9tkctJPK7PPNQJ77GKg8ZffSF6QxoMiCFYHxrtaCj",
      "S7vYFFWH6BjJyEsdrPQpqpYTqLTrPRK6KW3VwsJuRaS"
    ]),
    freezeAuthorities: new Set(["91XxqBuCppj6vL9zTqjB651Fb6GoNgv2NU4o7aAueZ8c"]),
    delegateAuthorities: new Set(["FKyWvdEc677LgDJj7aZaPuq2GAe2RCcdqmk3R2NcoxPC"]),
    pausableAuthorities: new Set(["91XxqBuCppj6vL9zTqjB651Fb6GoNgv2NU4o7aAueZ8c"]),
    scaledUiAuthorities: new Set(["S7vYFFWH6BjJyEsdrPQpqpYTqLTrPRK6KW3VwsJuRaS"]),
    adminAuthorities: new Set([
      "FKyWvdEc677LgDJj7aZaPuq2GAe2RCcdqmk3R2NcoxPC",
      "7pt9tkctJPK7PPNQJ77GKg8ZffSF6QxoMiCFYHxrtaCj",
      "91XxqBuCppj6vL9zTqjB651Fb6GoNgv2NU4o7aAueZ8c",
      "S7vYFFWH6BjJyEsdrPQpqpYTqLTrPRK6KW3VwsJuRaS"
    ]),
    deployers: new Set(["S7vYFFWH6BjJyEsdrPQpqpYTqLTrPRK6KW3VwsJuRaS"]),
    allowedExtensionTypes: new Set([4, 6, 12, 14, 18, 19, 25, 26])
  })
});

export const VALID_TRANSFER_HOOK_LOADERS = new Set([
  "bpf-loader-upgradeable",
  "bpf-loader-2",
  "bpf-loader-1-deprecated"
]);

// Curated fail-closed audited TransferHook allowlist (empty by default; non-hook system/token programs are NEVER allowlisted).
export const AUDITED_TRANSFER_HOOK_PROGRAMS = new Map();

export const MAX_MINT_ACCOUNT_BYTES = 8192;
export const MAX_MINT_TLV_EXTENSIONS = 32;

export const WASH_LIQUIDITY_HAIRCUT = Object.freeze({
  CLEAN: 1.0,
  ELEVATED: 0.7,
  UNPROVEN: 0.25,
  SUSPECT_WASH: 0.35,
  NO_LIQUIDITY: 0
});

export function minProvenVolume24hUsd(totalLiqUsd) {
  const liq = Math.max(0, Number(totalLiqUsd) || 0);
  return Math.max(100, Math.min(1_000, liq * 0.001));
}

export function evaluateVolumeProvenance(pools, mintInfo) {
  const mA = mintInfo?.mint;
  const mB = mintInfo?.address;
  const wsolAddrOk = Boolean((mA === WSOL_MINT || mB === WSOL_MINT) && (!mA || mA === WSOL_MINT) && (!mB || mB === WSOL_MINT));
  const isCleanWsol = Boolean(
    mintInfo?.isNativeWrappedSol &&
    wsolAddrOk &&
    !mintInfo?.isToken2022 &&
    (!mintInfo?.programId || mintInfo.programId === "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA") &&
    !mintInfo?.mintAuthority &&
    !mintInfo?.freezeAuthority &&
    (!Array.isArray(mintInfo?.extensions) || mintInfo.extensions.length === 0)
  );
  const effTotalLiq = Number(pools?.totalLiquidityUsd ?? pools?.topPoolLiquidityUsd ?? 0);
  if (isCleanWsol || !pools || effTotalLiq <= 0) {
    return { hasVolumeTelemetry: false, totalVolume24hUsd: 0, minProvenVolUsd: 0, isVolumeUnproven: false };
  }
  const topPools = Array.isArray(pools.topPools) ? pools.topPools : [];
  const hasTopVol = topPools.some((p) => p && p.volume24hUsd !== undefined);
  const hasVolumeTelemetry = pools.totalVolume24hUsd !== undefined || pools.deepPoolVolume24hUsd !== undefined || pools.majorPoolVolume24hUsd !== undefined || pools.topPoolVolume24hUsd !== undefined || hasTopVol;
  if (!hasVolumeTelemetry) {
    return { hasVolumeTelemetry: false, totalVolume24hUsd: 0, minProvenVolUsd: 0, isVolumeUnproven: false };
  }
  let raw;
  if (pools.totalVolume24hUsd !== undefined) {
    raw = pools.totalVolume24hUsd === null || pools.totalVolume24hUsd === "" ? NaN : Number(pools.totalVolume24hUsd);
  } else {
    raw = topPools.reduce((sum, p) => {
      const v = p && p.volume24hUsd !== null && p.volume24hUsd !== "" ? Number(p.volume24hUsd) : 0;
      return Number.isFinite(v) && v > 0 ? sum + v : sum;
    }, 0);
  }
  const volValid = Number.isFinite(raw) && raw >= 0;
  const effVol = volValid ? raw : 0;
  const minVol = minProvenVolume24hUsd(pools.totalLiquidityUsd);
  // W4-13 / W5-04: Prevent dust/non-major-quote wash volume from masking a zero-volume deep or mid-sized top pool!
  let deepPoolUnproven = false;
  if (typeof pools.deepPoolVolume24hUsd === "number" && Number.isFinite(pools.deepPoolVolume24hUsd) && Number(pools.topPoolLiquidityUsd || 0) >= 100_000) {
    if (pools.deepPoolVolume24hUsd < minProvenVolume24hUsd(pools.topPoolLiquidityUsd)) deepPoolUnproven = true;
  } else if (typeof pools.majorPoolVolume24hUsd === "number" && Number.isFinite(pools.majorPoolVolume24hUsd) && Number(pools.majorQuotePoolCount || 0) > 0) {
    if (pools.majorPoolVolume24hUsd < minVol) deepPoolUnproven = true;
  }
  if (typeof pools.topPoolVolume24hUsd === "number" && Number.isFinite(pools.topPoolVolume24hUsd) && Number(pools.topPoolLiquidityUsd || 0) >= 10_000) {
    if (pools.topPoolVolume24hUsd < minProvenVolume24hUsd(pools.topPoolLiquidityUsd)) deepPoolUnproven = true;
  }
  if (pools.majorQuotePoolCount === 0 && (Number(pools.totalLiquidityUsd || 0) > 0 || Number(pools.poolCount || 0) > 0)) {
    deepPoolUnproven = true;
  }
  return {
    hasVolumeTelemetry: true,
    totalVolume24hUsd: effVol,
    minProvenVolUsd: minVol,
    isVolumeUnproven: !volValid || effVol < minVol || deepPoolUnproven
  };
}

/**
 * Verify whether a Token-2022 mint structurally matches a verified RWA issuer authority profile
 * (e.g. Backed Finance xStocks) with zero foreign/attacker keys and zero forbidden extensions.
 */
/**
 * W5-14: Unified Token-2022 flag resolver reading extensionSummary AND falling back to non-errored extensions[].
 * Ensures high-risk Token-2022 traps never fail open when callers supply mint.extensions[] without extensionSummary.
 */
export function resolveT22Flags(mintInfo) {
  if (!isToken2022Mint(mintInfo)) {
    return {
      permanentDelegate: null,
      isNonTransferable: false,
      isPaused: false,
      pausableAuthority: null,
      defaultAccountState: null,
      transferHookProgram: null,
      transferHookAuthority: null,
      mintCloseAuthority: null,
      transferFeeConfigAuthority: null
    };
  }
  const summary = mintInfo?.extensionSummary || {};
  const exts = Array.isArray(mintInfo?.extensions) ? mintInfo.extensions : [];
  const findAll = (name, typeId) => findExtensionsByNameOrTypeId(exts, name, typeId);
  const permExts = findAll("PermanentDelegate", 12);
  const ntExts = findAll("NonTransferable", 9);
  const pauseExts = findAll("Pausable", 26);
  const defExts = findAll("DefaultAccountState", 6);
  const hookExts = findAll("TransferHook", 14);
  const closeExts = findAll("MintCloseAuthority", 3);
  const feeExts = findAll("TransferFeeConfig", 1);
  const isFrozenRaw = (v) => typeof v === "string" && v.trim().toLowerCase() === "frozen";
  const defStates = [summary.defaultAccountState, ...defExts.map((e) => e?.data?.state)];
  const defaultAccountState = defStates.some(isFrozenRaw)
    ? "Frozen"
    : nonEmptyStr(summary.defaultAccountState, ...defExts.map((e) => e?.data?.state));
  return {
    permanentDelegate: nonEmptyStr(summary.permanentDelegate, ...permExts.map((e) => e?.data?.delegate)),
    isNonTransferable: Boolean(summary.isNonTransferable === true || ntExts.length > 0),
    isPaused: Boolean(summary.isPaused === true || pauseExts.some((e) => e?.data?.paused === true)),
    pausableAuthority: nonEmptyStr(summary.pausableAuthority, ...pauseExts.map((e) => e?.data?.authority)),
    defaultAccountState,
    transferHookProgram: nonEmptyStr(summary.transferHookProgram, ...hookExts.map((e) => e?.data?.programId)),
    transferHookAuthority: nonEmptyStr(summary.transferHookAuthority, ...hookExts.map((e) => e?.data?.authority)),
    mintCloseAuthority: nonEmptyStr(summary.mintCloseAuthority, ...closeExts.map((e) => e?.data?.closeAuthority)),
    transferFeeConfigAuthority: nonEmptyStr(summary.transferFeeConfigAuthority, ...feeExts.map((e) => e?.data?.transferFeeConfigAuthority))
  };
}

function hasInvalidOrPositiveFeeVal(v) {
  if (v === undefined || v === null) return false;
  if (typeof v === "boolean") return true;
  if (typeof v === "string" && v.trim() === "") return false;
  if (typeof v !== "number" && typeof v !== "string") return true;
  const n = Number(v);
  return !Number.isFinite(n) || n !== 0;
}

function hasHostileFeeTelemetry(summary, feeExts) {
  if (hasInvalidOrPositiveFeeVal(summary?.transferFeeBps)) return true;
  const sched = summary?.transferFeeSchedule;
  if (sched && typeof sched === "object") {
    if (sched.pendingIncrease === true) return true;
    if (hasInvalidOrPositiveFeeVal(sched.effectiveBasisPoints)) return true;
    if (hasInvalidOrPositiveFeeVal(sched.olderBasisPoints)) return true;
    if (hasInvalidOrPositiveFeeVal(sched.newerBasisPoints)) return true;
  }
  for (const e of feeExts) {
    const d = e?.data;
    if (!d || typeof d !== "object") return true;
    if (hasInvalidOrPositiveFeeVal(d.activeBasisPoints)) return true;
    if (hasInvalidOrPositiveFeeVal(d.olderTransferFee?.transferFeeBasisPoints)) return true;
    if (hasInvalidOrPositiveFeeVal(d.newerTransferFee?.transferFeeBasisPoints)) return true;
  }
  return false;
}

function hasNonAllowedExtension(exts, allowedTypes) {
  for (const e of exts) {
    if (!e || typeof e !== "object") return true;
    if (e.decodeError) return true;
    const tid = canonicalExtensionTypeId(e);
    if (tid === null || !allowedTypes.has(tid)) return true;
    if (typeof e.name === "string" && e.name && KNOWN_T22_EXTENSION_NAMES[tid] && e.name !== KNOWN_T22_EXTENSION_NAMES[tid]) {
      return true;
    }
  }
  return false;
}

function checkAuthoritiesAllowed(values, allowedSet) {
  for (const v of values) {
    if (v === undefined || v === null || v === "") continue;
    if (typeof v !== "string" || !allowedSet.has(v)) return false;
  }
  return true;
}

function hasGroupOrMemberExtension(summary, exts) {
  return Boolean(
    summary?.groupPointer || summary?.groupMemberPointer || summary?.tokenGroup || summary?.tokenGroupMember ||
    findExtensionsByNameOrTypeId(exts, "GroupPointer", 20).length > 0 ||
    findExtensionsByNameOrTypeId(exts, "TokenGroup", 21).length > 0 ||
    findExtensionsByNameOrTypeId(exts, "GroupMemberPointer", 22).length > 0 ||
    findExtensionsByNameOrTypeId(exts, "TokenGroupMember", 23).length > 0
  );
}

export function matchesRwaIssuerProfile(mintInfo) {
  if (!mintInfo || !hasConsistentMintAddress(mintInfo) || !isToken2022Mint(mintInfo)) return null;
  const exts = Array.isArray(mintInfo.extensions) ? mintInfo.extensions : [];
  const summary = mintInfo.extensionSummary || {};
  const t22 = resolveT22Flags(mintInfo);
  if (exts.some((e) => e && e.decodeError) || hasDuplicateExtensions(exts)) return null;
  if (Number(summary.unknownExtensionCount || 0) > 0 || countUnknownExtensions(exts) > 0) return null;
  if (t22.isPaused || t22.isNonTransferable || t22.defaultAccountState === "Frozen") return null;
  if (t22.transferHookProgram != null) return null;
  if (hasGroupOrMemberExtension(summary, exts)) return null;
  const feeExts = findExtensionsByNameOrTypeId(exts, "TransferFeeConfig", 1);
  if (hasHostileFeeTelemetry(summary, feeExts)) return null;
  const mintAddr = nonEmptyStr(mintInfo.mint, mintInfo.address) || "";
  const permExts = findExtensionsByNameOrTypeId(exts, "PermanentDelegate", 12);
  const pauseExts = findExtensionsByNameOrTypeId(exts, "Pausable", 26);
  const hookExts = findExtensionsByNameOrTypeId(exts, "TransferHook", 14);
  const scaledExts = findExtensionsByNameOrTypeId(exts, "ScaledUiAmount", 25);
  const confMintExts = findExtensionsByNameOrTypeId(exts, "ConfidentialTransferMint", 4);
  const confFeeExts = findExtensionsByNameOrTypeId(exts, "ConfidentialTransferFeeConfig", 16);
  const confMbExts = findExtensionsByNameOrTypeId(exts, "ConfidentialMintBurn", 24);
  const metaPtrExts = findExtensionsByNameOrTypeId(exts, "MetadataPointer", 18);
  const tokenMetaExts = findExtensionsByNameOrTypeId(exts, "TokenMetadata", 19);
  const permBurnExts = findExtensionsByNameOrTypeId(exts, "PermissionedBurn", 28);
  const interestExts = findExtensionsByNameOrTypeId(exts, "InterestBearingConfig", 10);
  const closeExts = findExtensionsByNameOrTypeId(exts, "MintCloseAuthority", 3);

  const hasConfMB = Boolean(summary.confidentialTransfer?.hasConfidentialMintBurn || confMbExts.length > 0);
  const hasConfFee = Boolean(summary.confidentialTransfer?.hasConfidentialTransferFee || confFeeExts.length > 0);
  const hasInterest = Boolean(summary.interestBearing || interestExts.length > 0);
  const hasPermBurn = Boolean(nonEmptyStr(summary.permissionedBurnAuthority) || permBurnExts.length > 0);
  const hasClose = Boolean(t22.mintCloseAuthority || closeExts.some((e) => nonEmptyStr(e?.data?.closeAuthority)));
  const hasWithdraw = Boolean(nonEmptyStr(summary.withdrawWithheldAuthority) || feeExts.some((e) => nonEmptyStr(e?.data?.withdrawWithheldAuthority)));
  const hasFeeCfg = Boolean(t22.transferFeeConfigAuthority || feeExts.some((e) => nonEmptyStr(e?.data?.transferFeeConfigAuthority)));
  const metaPtrExternal = Boolean(
    summary.metadataPointer?.isExternal ||
    (summary.metadataPointer?.metadataAddress && mintAddr && summary.metadataPointer.metadataAddress !== mintAddr) ||
    metaPtrExts.some((e) => e?.data?.metadataAddress && mintAddr && e.data.metadataAddress !== mintAddr)
  );
  const metaMintMismatch = Boolean(
    summary.metadataPointer?.mintMatchesPointer === false ||
    tokenMetaExts.some((e) => e?.data?.mint && mintAddr && e.data.mint !== mintAddr)
  );
  const confAutoApprove = Boolean(
    summary.confidentialTransfer?.autoApproveNewAccounts === true ||
    Boolean(nonEmptyStr(summary.confidentialTransfer?.auditorElgamalPubkey)) ||
    confMintExts.some((e) => e?.data?.autoApproveNewAccounts === true || Boolean(nonEmptyStr(e?.data?.auditorElgamalPubkey)))
  );

  for (const profile of Object.values(VERIFIED_RWA_ISSUER_PROFILES)) {
    if (typeof mintInfo.mintAuthority !== "string" || !profile.mintAuthorities.has(mintInfo.mintAuthority)) continue;
    if (typeof mintInfo.freezeAuthority !== "string" || !profile.freezeAuthorities.has(mintInfo.freezeAuthority)) continue;
    if (!t22.permanentDelegate || !checkAuthoritiesAllowed([summary.permanentDelegate, ...permExts.map((e) => e?.data?.delegate)], profile.delegateAuthorities)) continue;
    if (exts.length > 0 && hasNonAllowedExtension(exts, profile.allowedExtensionTypes)) continue;
    if (hasClose || hasPermBurn || hasInterest || hasFeeCfg || hasWithdraw) continue;
    if (hasConfMB || hasConfFee || confAutoApprove || metaPtrExternal || metaMintMismatch) continue;
    if (!checkAuthoritiesAllowed([summary.pausableAuthority, ...pauseExts.map((e) => e?.data?.authority)], profile.pausableAuthorities)) continue;
    if (!checkAuthoritiesAllowed([summary.scaledUiAmount?.authority, ...scaledExts.map((e) => e?.data?.authority)], profile.scaledUiAuthorities)) continue;
    if (!checkAuthoritiesAllowed([summary.transferHookAuthority, ...hookExts.map((e) => e?.data?.authority)], profile.adminAuthorities)) continue;
    if (!checkAuthoritiesAllowed([summary.confidentialTransfer?.authority, summary.confidentialTransfer?.feeAuthority, ...confMintExts.map((e) => e?.data?.authority), ...confFeeExts.map((e) => e?.data?.authority)], profile.adminAuthorities)) continue;
    if (!checkAuthoritiesAllowed([summary.metadataPointer?.authority, summary.inlineMetadata?.updateAuthority, ...metaPtrExts.map((e) => e?.data?.authority), ...tokenMetaExts.map((e) => e?.data?.updateAuthority)], profile.adminAuthorities)) continue;
    return profile;
  }
  return null;
}

/**
 * Authority-aware regulated issuer classification shared across Node and Browser.
 * Prevents TA-02 forged-extension spoofing on pinned addresses while cleanly recognizing
 * verified Paxos/Circle/Tether/Sky/FDUSD stablecoins and Backed xStocks.
 */
export function classifyRegulatedIssuer(mintInfo, { jupiterMeta = null } = {}) {
  if (typeof mintInfo === "string") mintInfo = { mint: mintInfo };
  const consistentAddr = hasConsistentMintAddress(mintInfo);
  const mint = consistentAddr ? (nonEmptyStr(mintInfo?.mint, mintInfo?.address) || "") : "";
  const isPinnedStable = consistentAddr && REGULATED_STABLECOIN_MINTS.has(mint);
  const isPinnedRwa = consistentAddr && REGULATED_RWA_MINTS.has(mint);
  const ext = mintInfo?.extensionSummary || {};
  const exts = Array.isArray(mintInfo?.extensions) ? mintInfo.extensions : [];
  const isT22Flag = isToken2022Mint(mintInfo);
  const t22 = resolveT22Flags(mintInfo);

  const feeExts = findExtensionsByNameOrTypeId(exts, "TransferFeeConfig", 1);
  const closeExts = findExtensionsByNameOrTypeId(exts, "MintCloseAuthority", 3);
  const confMintExts = findExtensionsByNameOrTypeId(exts, "ConfidentialTransferMint", 4);
  const permExts = findExtensionsByNameOrTypeId(exts, "PermanentDelegate", 12);
  const hookExts = findExtensionsByNameOrTypeId(exts, "TransferHook", 14);
  const confFeeExts = findExtensionsByNameOrTypeId(exts, "ConfidentialTransferFeeConfig", 16);
  const metaPtrExts = findExtensionsByNameOrTypeId(exts, "MetadataPointer", 18);
  const tokenMetaExts = findExtensionsByNameOrTypeId(exts, "TokenMetadata", 19);
  const confMbExts = findExtensionsByNameOrTypeId(exts, "ConfidentialMintBurn", 24);
  const scaledExts = findExtensionsByNameOrTypeId(exts, "ScaledUiAmount", 25);
  const pauseExts = findExtensionsByNameOrTypeId(exts, "Pausable", 26);
  const permBurnExts = findExtensionsByNameOrTypeId(exts, "PermissionedBurn", 28);
  const interestExts = findExtensionsByNameOrTypeId(exts, "InterestBearingConfig", 10);

  const dupExts = hasDuplicateExtensions(exts);
  const hostileFee = hasHostileFeeTelemetry(ext, feeExts);
  const extUnkCount = Math.max(Number(ext.unknownExtensionCount || 0) || 0, countUnknownExtensions(exts));
  const hasScaledVal = Boolean(ext.scaledUiAmount || scaledExts.length > 0);
  const hasInterestVal = Boolean(ext.interestBearing || interestExts.length > 0);
  const hasConfMintBurn = Boolean(ext.confidentialTransfer?.hasConfidentialMintBurn || confMbExts.length > 0);
  const hasConfFee = Boolean(ext.confidentialTransfer?.hasConfidentialTransferFee || confFeeExts.length > 0);
  const hasPermBurn = Boolean(nonEmptyStr(ext.permissionedBurnAuthority) || permBurnExts.length > 0);
  const hasGroupExt = hasGroupOrMemberExtension(ext, exts);
  const metaPtrExternal = Boolean(
    ext.metadataPointer?.isExternal ||
    (ext.metadataPointer?.metadataAddress && mint && ext.metadataPointer.metadataAddress !== mint) ||
    metaPtrExts.some((e) => e?.data?.metadataAddress && mint && e.data.metadataAddress !== mint)
  );
  const metaMintMismatch = Boolean(
    ext.metadataPointer?.mintMatchesPointer === false ||
    tokenMetaExts.some((e) => e?.data?.mint && mint && e.data.mint !== mint)
  );
  const confAutoApprove = Boolean(
    ext.confidentialTransfer?.autoApproveNewAccounts === true ||
    Boolean(nonEmptyStr(ext.confidentialTransfer?.auditorElgamalPubkey)) ||
    confMintExts.some((e) => e?.data?.autoApproveNewAccounts === true || Boolean(nonEmptyStr(e?.data?.auditorElgamalPubkey)))
  );

  const stableProf = isPinnedStable && Object.hasOwn(VERIFIED_STABLECOIN_ISSUER_PROFILES, mint)
    ? VERIFIED_STABLECOIN_ISSUER_PROFILES[mint]
    : null;
  const hasForeignStableAuthority = Boolean(
    stableProf && (
      !checkAuthoritiesAllowed([mintInfo?.mintAuthority], stableProf.mintAuthorities) ||
      !checkAuthoritiesAllowed([mintInfo?.freezeAuthority], stableProf.freezeAuthorities) ||
      !checkAuthoritiesAllowed([ext.permanentDelegate, ...permExts.map((e) => e?.data?.delegate)], stableProf.adminAuthorities) ||
      !checkAuthoritiesAllowed([ext.mintCloseAuthority, ...closeExts.map((e) => e?.data?.closeAuthority)], stableProf.adminAuthorities) ||
      !checkAuthoritiesAllowed([ext.transferHookAuthority, ...hookExts.map((e) => e?.data?.authority)], stableProf.adminAuthorities) ||
      !checkAuthoritiesAllowed([ext.transferFeeConfigAuthority, ...feeExts.map((e) => e?.data?.transferFeeConfigAuthority)], stableProf.adminAuthorities) ||
      !checkAuthoritiesAllowed([ext.withdrawWithheldAuthority, ...feeExts.map((e) => e?.data?.withdrawWithheldAuthority)], stableProf.adminAuthorities) ||
      !checkAuthoritiesAllowed([ext.metadataPointer?.authority, ext.inlineMetadata?.updateAuthority, ...metaPtrExts.map((e) => e?.data?.authority), ...tokenMetaExts.map((e) => e?.data?.updateAuthority)], stableProf.adminAuthorities) ||
      !checkAuthoritiesAllowed([ext.confidentialTransfer?.authority, ...confMintExts.map((e) => e?.data?.authority)], stableProf.adminAuthorities) ||
      !checkAuthoritiesAllowed([ext.confidentialTransfer?.feeAuthority, ...confFeeExts.map((e) => e?.data?.authority)], stableProf.adminAuthorities)
    )
  );
  const allowedElgamal = stableProf?.allowedConfFeeElgamalPubkeys || new Set();
  const confFeeElgamalKeys = [
    ext.confidentialTransfer?.withdrawWithheldAuthorityElgamalPubkey,
    ...confFeeExts.map((e) => e?.data?.withdrawWithheldAuthorityElgamalPubkey)
  ].filter((k) => typeof k === "string" && k.length > 0);
  const hasForeignConfFeeElgamal = confFeeElgamalKeys.some((k) => !allowedElgamal.has(k));
  const hasNonZeroConfWithheld = Boolean(
    ext.confidentialTransfer?.hasNonZeroWithheldAmount === true ||
    confFeeExts.some((e) => e?.data?.hasNonZeroWithheldAmount === true)
  );
  const hasHarvestOnNonZeroOrUnpinned = Boolean(
    (ext.confidentialTransfer?.harvestToMintEnabled === true || confFeeExts.some((e) => e?.data?.harvestToMintEnabled === true)) &&
    (hostileFee || Number(ext.transferFeeBps || 0) > 0 || allowedElgamal.size === 0)
  );
  const hasHostileConfFee = Boolean(
    hasConfFee && (
      !stableProf?.isToken2022 ||
      !checkAuthoritiesAllowed([ext.confidentialTransfer?.feeAuthority ?? ext.confidentialTransfer?.authority, ...confFeeExts.map((e) => e?.data?.authority)], stableProf.adminAuthorities) ||
      !(nonEmptyStr(ext.confidentialTransfer?.feeAuthority, ext.confidentialTransfer?.authority, ...confFeeExts.map((e) => e?.data?.authority))) ||
      hasForeignConfFeeElgamal ||
      hasNonZeroConfWithheld ||
      hasHarvestOnNonZeroOrUnpinned
    )
  );
  const hasHostileStableViolation = Boolean(
    isPinnedStable && (
      exts.some((e) => e && e.decodeError) ||
      dupExts ||
      hostileFee ||
      extUnkCount > 0 ||
      t22.isPaused ||
      t22.isNonTransferable ||
      t22.defaultAccountState === "Frozen" ||
      t22.transferHookProgram != null ||
      Boolean(t22.pausableAuthority) ||
      pauseExts.length > 0 ||
      hasPermBurn ||
      hasConfMintBurn ||
      hasHostileConfFee ||
      confAutoApprove ||
      hasScaledVal ||
      hasInterestVal ||
      metaPtrExternal ||
      metaMintMismatch ||
      hasGroupExt ||
      (!stableProf?.isToken2022 && isT22Flag) ||
      (stableProf && exts.length > 0 && hasNonAllowedExtension(exts, stableProf.allowedExtensionTypes)) ||
      hasForeignStableAuthority
    )
  );

  // Pin verified Backed xStocks authority keys on pinned RWA mints so forged attacker keys NEVER qualify as regulated RWA (TA-02 / W6)!
  const backed = VERIFIED_RWA_ISSUER_PROFILES.backed_xstocks;
  const hasForeignRwaAuthority = Boolean(
    !checkAuthoritiesAllowed([mintInfo?.mintAuthority], backed.mintAuthorities) ||
    !checkAuthoritiesAllowed([mintInfo?.freezeAuthority], backed.freezeAuthorities) ||
    !checkAuthoritiesAllowed([ext.permanentDelegate, ...permExts.map((e) => e?.data?.delegate)], backed.delegateAuthorities) ||
    !checkAuthoritiesAllowed([ext.pausableAuthority, ...pauseExts.map((e) => e?.data?.authority)], backed.pausableAuthorities) ||
    !checkAuthoritiesAllowed([ext.scaledUiAmount?.authority, ...scaledExts.map((e) => e?.data?.authority)], backed.scaledUiAuthorities) ||
    !checkAuthoritiesAllowed([ext.transferHookAuthority, ...hookExts.map((e) => e?.data?.authority)], backed.adminAuthorities) ||
    !checkAuthoritiesAllowed([ext.confidentialTransfer?.authority, ext.confidentialTransfer?.feeAuthority, ...confMintExts.map((e) => e?.data?.authority), ...confFeeExts.map((e) => e?.data?.authority)], backed.adminAuthorities) ||
    !checkAuthoritiesAllowed([ext.metadataPointer?.authority, ext.inlineMetadata?.updateAuthority, ...metaPtrExts.map((e) => e?.data?.authority), ...tokenMetaExts.map((e) => e?.data?.updateAuthority)], backed.adminAuthorities)
  );
  const hasHostileRwaViolation = Boolean(
    isPinnedRwa && (
      exts.some((e) => e && e.decodeError) ||
      dupExts ||
      hostileFee ||
      extUnkCount > 0 ||
      t22.isPaused ||
      t22.isNonTransferable ||
      t22.defaultAccountState === "Frozen" ||
      t22.transferHookProgram != null ||
      Boolean(t22.mintCloseAuthority) ||
      closeExts.length > 0 ||
      hasPermBurn ||
      Boolean(t22.transferFeeConfigAuthority) ||
      Boolean(nonEmptyStr(ext.withdrawWithheldAuthority, ...feeExts.map((e) => e?.data?.withdrawWithheldAuthority))) ||
      feeExts.length > 0 ||
      hasInterestVal ||
      hasConfMintBurn ||
      hasConfFee ||
      confAutoApprove ||
      metaPtrExternal ||
      metaMintMismatch ||
      hasGroupExt ||
      (exts.length > 0 && hasNonAllowedExtension(exts, backed.allowedExtensionTypes)) ||
      hasForeignRwaAuthority
    )
  );

  const profileMatch = matchesRwaIssuerProfile(mintInfo);
  const isRegulatedStable = Boolean(isPinnedStable && !hasHostileStableViolation);
  const isProfileRwa = Boolean(!isPinnedRwa && profileMatch !== null && jupiterMeta?.isVerified === true);
  const isRegulatedRwa = Boolean((isPinnedRwa && !hasHostileRwaViolation) || isProfileRwa);
  const isRegulatedIssuer = isRegulatedStable || isRegulatedRwa;

  return {
    isRegulatedStable,
    isRegulatedRwa,
    isRegulatedIssuer,
    isRegulated: isRegulatedIssuer,
    isPinnedRegulated: Boolean((isPinnedStable && !hasHostileStableViolation) || (isPinnedRwa && !hasHostileRwaViolation)),
    issuerId: profileMatch?.id || (isRegulatedStable ? "regulated_stablecoin" : (isRegulatedRwa ? "regulated_rwa" : null)),
    matchSource: isRegulatedStable
      ? "pinned-stable"
      : (isPinnedRwa && !hasHostileRwaViolation)
        ? "pinned-verified"
        : isProfileRwa
          ? "issuer-profile-verified"
          : null
  };
}

/**
 * Pure shared DexScreener pool summarizer (used by both Node inspector and Browser live-app).
 * Guarantees identical poolCount, majorQuotePoolCount, topPoolLiquidityUsd, totalVolume24hUsd,
 * tokenAgeDays, majorTopPoolAgeDays, and deepPoolAgeDays across runtimes.
 */
export function summarizeDexPools(pairs, mint, nowMs = Date.now()) {
  let effectiveMint = mint;
  let effectiveNowMs = nowMs;
  if (typeof mint === "number" && arguments.length === 2) {
    effectiveNowMs = mint;
    effectiveMint = null;
  }
  const effNow = Number.isFinite(effectiveNowMs) ? effectiveNowMs : Date.now();
  const solPairs = (Array.isArray(pairs) ? pairs : [])
    .filter((p) => {
      if (!p || (p.chainId && p.chainId !== "solana")) return false;
      if (effectiveMint) {
        const bAddr = p?.baseToken?.address || p?.baseAddress || p?.baseMint || null;
        const qAddr = p?.quoteToken?.address || p?.quoteAddress || p?.quoteMint || null;
        if ((bAddr || qAddr) && bAddr !== effectiveMint && qAddr !== effectiveMint) return false;
      }
      return true;
    });

  const posFin = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };
  const normalized = solPairs.map((p) => {
    const liqUsd = posFin(p?.liquidity?.usd ?? p?.liquidityUsd ?? 0);
    const vol24h = posFin(p?.volume?.h24 ?? p?.volume24hUsd ?? 0);
    const buys24h = posFin(p?.txns?.h24?.buys ?? p?.txns24h?.buys ?? p?.buys24h ?? 0);
    const sells24h = posFin(p?.txns?.h24?.sells ?? p?.txns24h?.sells ?? p?.sells24h ?? 0);
    const baseAddr = p?.baseToken?.address || p?.baseAddress || p?.baseMint || null;
    const quoteAddr = p?.quoteToken?.address || p?.quoteAddress || p?.quoteMint || null;
    const baseSym = p?.baseToken?.symbol || p?.baseSymbol || null;
    const quoteSym = p?.quoteToken?.symbol || p?.quoteSymbol || null;
    const otherMint = effectiveMint && baseAddr === effectiveMint ? quoteAddr : (effectiveMint && quoteAddr === effectiveMint ? baseAddr : quoteAddr);
    const otherSym = effectiveMint && baseAddr === effectiveMint ? quoteSym : (effectiveMint && quoteAddr === effectiveMint ? baseSym : quoteSym);
    // v2.3.1 EX10: Never trust unaddressed symbol-only quote strings — require verified MAJOR_QUOTE_MINTS pubkey!
    const isMajorQuote = Boolean(otherMint && MAJOR_QUOTE_MINTS.has(otherMint));
    let createdMs = null;
    const rawTs = Number(p?.pairCreatedAt);
    if (Number.isFinite(rawTs) && rawTs > 0) {
      const candidate = rawTs > 1e12 ? rawTs : rawTs * 1000;
      if (candidate >= 1_500_000_000_000 && candidate <= effNow + 60_000) {
        createdMs = candidate;
      }
    }
    return {
      dexId: p?.dexId || "unknown",
      pairAddress: p?.pairAddress || null,
      labels: Array.isArray(p?.labels) ? p.labels : [],
      baseMint: baseAddr,
      quoteMint: quoteAddr,
      baseSymbol: baseSym,
      quoteSymbol: quoteSym,
      liquidityUsd: liqUsd,
      volume24hUsd: vol24h,
      txns24h: { buys: buys24h, sells: sells24h },
      priceUsd: p?.priceUsd != null && Number.isFinite(Number(p.priceUsd)) ? Number(p.priceUsd) : null,
      pairCreatedAt: createdMs,
      isMajorQuote,
      raw: p
    };
  }).sort((a, b) => b.liquidityUsd - a.liquidityUsd);

  const majorQuotePools = normalized.filter((p) => p.isMajorQuote);
  const majorNonDustPools = majorQuotePools.filter((p) => p.liquidityUsd >= 5_000);
  const topPool = normalized[0] || null;
  const majorTopPool = majorQuotePools[0] || null;
  const totalLiquidityUsd = normalized.reduce((s, p) => s + p.liquidityUsd, 0);
  const majorQuoteLiquidityUsd = majorQuotePools.reduce((s, p) => s + p.liquidityUsd, 0);
  const totalVolume24hUsd = normalized.reduce((s, p) => s + p.volume24hUsd, 0);
  const majorPoolVolume24hUsd = majorQuotePools.reduce((s, p) => s + p.volume24hUsd, 0);
  const deepMajorPools = majorQuotePools.filter((p) => p.liquidityUsd >= 100_000);
  const deepPoolVolume24hUsd = deepMajorPools.length > 0 ? deepMajorPools.reduce((s, p) => s + p.volume24hUsd, 0) : null;

  const majorCreated = majorQuotePools.map((p) => p.pairCreatedAt).filter((t) => typeof t === "number");
  const allCreated = normalized.map((p) => p.pairCreatedAt).filter((t) => typeof t === "number");
  const earliestPairMs = majorCreated.length > 0
    ? Math.min(...majorCreated)
    : (allCreated.length > 0 ? Math.min(...allCreated) : null);

  const deepCreated = majorQuotePools
    .filter((p) => p.liquidityUsd >= 100_000 && typeof p.pairCreatedAt === "number")
    .map((p) => p.pairCreatedAt);
  const deepPoolEarliestMs = deepCreated.length > 0 ? Math.min(...deepCreated) : null;

  const toAgeDays = (ms) => (typeof ms === "number" ? Math.max(0, Math.round(((effNow - ms) / 86_400_000) * 100) / 100) : null);

  return {
    poolCount: normalized.length,
    majorQuotePoolCount: majorQuotePools.length,
    majorQuoteNonDustPoolCount: majorNonDustPools.length,
    totalLiquidityUsd: Math.round(totalLiquidityUsd * 100) / 100,
    majorQuoteLiquidityUsd: Math.round(majorQuoteLiquidityUsd * 100) / 100,
    topPoolLiquidityUsd: Math.round((majorTopPool?.liquidityUsd || 0) * 100) / 100,
    topPoolDex: majorTopPool?.dexId || topPool?.dexId || null,
    topPoolPairAddress: majorTopPool?.pairAddress || topPool?.pairAddress || null,
    totalVolume24hUsd: Math.round(totalVolume24hUsd * 100) / 100,
    topPoolVolume24hUsd: Math.round((majorTopPool?.volume24hUsd || 0) * 100) / 100,
    majorPoolVolume24hUsd: Math.round(majorPoolVolume24hUsd * 100) / 100,
    deepPoolVolume24hUsd: deepPoolVolume24hUsd !== null ? Math.round(deepPoolVolume24hUsd * 100) / 100 : null,
    earliestPairMs,
    tokenAgeDays: toAgeDays(earliestPairMs),
    majorTopPoolAgeDays: toAgeDays(majorTopPool?.pairCreatedAt ?? null),
    deepPoolAgeDays: toAgeDays(deepPoolEarliestMs),
    topPools: [...majorQuotePools, ...normalized.filter((p) => !p.isMajorQuote)].slice(0, 10)
  };
}
