// Zero-dependency raw binary decoders for:
// 1. SPL Token (165B) & Token-2022 (165B + AccountType=2 + TLV) Token Accounts
// 2. Verified 5-category 1-hop PDA Controller Classification (fail-closed)
// 3. SPL Transfer Hook ExtraAccountMetaList TLV binary decoder (spl-tlv-account-resolution layout)

import { encodeBase58 } from "./base58.js";
import { decodeBase64Strict } from "./core/bytes.js";
import { isValidSolanaAddress } from "./core/base58.js";
import { decodeExtraAccountMetaList as decodeExtraAccountMetaListCore } from "./core/mint-decoder.js";
import { VERIFIED_PROTOCOL_REGISTRY } from "./core/program-ids.js";
import { isOnEd25519Curve } from "./ed25519-curve.js";
import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from "./presets.js";

export { VERIFIED_PROTOCOL_REGISTRY };

export const SYSTEM_PROGRAM_ID = "11111111111111111111111111111111";

const ACCOUNT_STATE_NAMES = Object.freeze(["Uninitialized", "Initialized", "Frozen"]);
const MULTISIG_LEN = 355;

const ACCOUNT_EXTENSION_NAMES = Object.freeze({
  2: "TransferFeeAmount",
  5: "ConfidentialTransferAccount",
  7: "ImmutableOwner",
  8: "MemoTransfer",
  11: "CpiGuard",
  13: "NonTransferableAccount",
  15: "TransferHookAccount",
  17: "ConfidentialTransferFeeAmount",
  27: "PausableAccount"
});

// VERIFIED_PROTOCOL_REGISTRY imported from ./core/program-ids.js (single source of truth).
const EXCHANGE_LABEL_RE =
  /\b(binance|coinbase|okx|bybit|kraken|upbit|kucoin|gate|bitget|mexc|exchange|custody|hot\s+wallet|cold\s+wallet)\b/i;
const MULTISIG_LABEL_RE = /\b(multisig|squads|governance)\b/i;
const TEAM_EXCLUDE_RE = /\b(multisig|squads|team|founder|dev|treasury|cold)\b/i;
const PROTOCOL_LABEL_RE =
  /\b(raydium|launchlab|pumpswap|orca|whirlpool|meteora|fluxbeam|lifinity|phoenix|openbook|kamino|solend|drift|marginfi|streamflow|amm|pool|lp|liquidity|locker|staking|burn|incinerator)\b|jupiter\s+(lock|locker|perps|staking|swap)/i;

// sha256("spl-transfer-hook-interface:execute")[0..8]
const EXECUTE_DISCRIMINATOR = Uint8Array.from([105, 37, 101, 197, 75, 251, 102, 26]);

function readCOptionPubkey(buf, offset, label) {
  const tag = buf.readUInt32LE(offset);
  if (tag === 0) return null;
  if (tag === 1) return encodeBase58(buf.subarray(offset + 4, offset + 36));
  throw new Error(`Invalid COption<Pubkey> tag ${tag} for ${label} at offset ${offset}`);
}

function decodeAccountTlvExtension(typeId, payload) {
  const name = ACCOUNT_EXTENSION_NAMES[typeId] || `UnknownAccountExtension(${typeId})`;
  const ext = { typeId, name, byteLength: payload.length, data: {} };
  switch (typeId) {
    case 2: // TransferFeeAmount (8B)
      if (payload.length >= 8) ext.data = { withheldAmountRaw: payload.readBigUInt64LE(0).toString() };
      break;
    case 5: // ConfidentialTransferAccount
      ext.data = { rawByteLength: payload.length };
      break;
    case 7: // ImmutableOwner (0B)
      ext.data = { immutableOwner: true };
      break;
    case 8: // MemoTransfer (1B)
      if (payload.length >= 1) ext.data = { requireIncomingTransferMemos: payload.readUInt8(0) === 1 };
      break;
    case 11: // CpiGuard (1B)
      if (payload.length >= 1) ext.data = { lockCpi: payload.readUInt8(0) === 1 };
      break;
    case 13: // NonTransferableAccount (0B)
      ext.data = { nonTransferable: true };
      break;
    case 15: // TransferHookAccount (1B)
      if (payload.length >= 1) ext.data = { transferring: payload.readUInt8(0) === 1 };
      break;
    case 17: // ConfidentialTransferFeeAmount
      ext.data = { rawByteLength: payload.length };
      break;
    case 27: // PausableAccount (0B)
      ext.data = { pausable: true };
      break;
    default:
      break;
  }
  return ext;
}

/**
 * Decode a raw base64 SPL Token (165B) or Token-2022 (165B + AccountType=2 + TLV) Token Account.
 * Rejects Multisig (355B), Mint accounts (AccountType=1), invalid owners, COption tags, and state bytes.
 */
export function decodeTokenAccount(address, base64Data, ownerProgram = TOKEN_PROGRAM_ID) {
  const isSplToken = ownerProgram === TOKEN_PROGRAM_ID;
  const isToken2022 = ownerProgram === TOKEN_2022_PROGRAM_ID;
  if (!isSplToken && !isToken2022) {
    throw new Error(`Token account is owned by ${ownerProgram}, not SPL Token or Token-2022 program`);
  }

  const buf = Buffer.isBuffer(base64Data)
    ? base64Data
    : (base64Data instanceof Uint8Array || (ArrayBuffer.isView(base64Data) && Object.prototype.toString.call(base64Data) === "[object Uint8Array]"))
      ? Buffer.from(base64Data.buffer, base64Data.byteOffset, base64Data.byteLength)
      : Buffer.from(decodeBase64Strict(String(base64Data ?? ""), { maxBytes: 65536 }));
  if (buf.length > 65536) {
    throw new Error(`Token account data exceeds 65536-byte safety cap (got ${buf.length} bytes)`);
  }

  if (buf.length === MULTISIG_LEN) {
    throw new Error(`Account ${address} is 355 bytes (SPL Multisig::LEN), not a Token Account`);
  }
  if (buf.length < 165) {
    throw new Error(`Token account data too short (${buf.length} bytes; expected >= 165 bytes)`);
  }
  if (isSplToken && buf.length !== 165) {
    throw new Error(`Classic SPL Token account must be exactly 165 bytes (got ${buf.length} bytes)`);
  }

  const mint = encodeBase58(buf.subarray(0, 32));
  const owner = encodeBase58(buf.subarray(32, 64));
  const amountRaw = buf.readBigUInt64LE(64).toString();
  const delegate = readCOptionPubkey(buf, 72, "delegate");

  const stateCode = buf.readUInt8(108);
  if (stateCode > 2) {
    throw new Error(`Invalid SPL Token account state code ${stateCode} (expected 0..2)`);
  }
  const state = ACCOUNT_STATE_NAMES[stateCode];

  const isNativeTag = buf.readUInt32LE(109);
  if (isNativeTag !== 0 && isNativeTag !== 1) {
    throw new Error(`Invalid COption<u64> tag ${isNativeTag} for isNative at offset 109`);
  }
  const isNative = isNativeTag === 1;
  const rentExemptReserveRaw = isNative ? buf.readBigUInt64LE(113).toString() : null;

  const delegatedAmountRaw = buf.readBigUInt64LE(121).toString();
  const closeAuthority = readCOptionPubkey(buf, 129, "closeAuthority");

  const extensions = [];
  if (isToken2022 && buf.length > 165) {
    const accountType = buf.readUInt8(165);
    if (accountType !== 2) {
      throw new Error(`Expected Token-2022 AccountType::Account (2), got ${accountType}`);
    }
    let offset = 166;
    const MAX_ACCOUNT_TLVS = 32;
    while (offset + 4 <= buf.length) {
      const typeId = buf.readUInt16LE(offset);
      const length = buf.readUInt16LE(offset + 2);
      offset += 4;
      if (typeId === 0) {
        if (length !== 0) {
          throw new Error(`Malformed Token-2022 account TLV: Uninitialized type 0 has non-zero length ${length}`);
        }
        for (let z = offset; z < buf.length; z++) {
          if (buf[z] !== 0) {
            throw new Error(`Malformed Token-2022 account TLV: non-zero trailing byte at offset ${z} after zero terminator`);
          }
        }
        break;
      }
      if (extensions.length >= MAX_ACCOUNT_TLVS) {
        throw new Error(`Token-2022 account TLV count exceeds ${MAX_ACCOUNT_TLVS}-extension safety cap`);
      }
      if (offset + length > buf.length) {
        throw new Error(`Malformed Token-2022 account TLV type ${typeId}: length ${length} exceeds buffer (${buf.length - offset}B remaining)`);
      }
      extensions.push(decodeAccountTlvExtension(typeId, buf.subarray(offset, offset + length)));
      offset += length;
    }
    if (offset < buf.length) {
      for (let z = offset; z < buf.length; z++) {
        if (buf[z] !== 0) {
          throw new Error(`Malformed Token-2022 account TLV: non-zero trailing byte at offset ${z} (${buf.length - offset}B remainder)`);
        }
      }
    }
  }

  return {
    address,
    programId: ownerProgram,
    isToken2022,
    accountBytes: buf.length,
    mint,
    owner,
    amountRaw,
    delegate,
    state,
    isFrozen: state === "Frozen",
    isNative,
    rentExemptReserveRaw,
    delegatedAmountRaw,
    closeAuthority,
    extensions
  };
}

/**
 * Classify a token account's owner into 5 fail-closed categories using Ed25519 curve checks
 * plus 1-hop on-chain owner account verification.
 *
 * Note: Squads Vault PDAs on Solana are empty System-owned signer-only PDAs and therefore stay
 * fail-closed in `"unverified-pda"` when unlabeled.
 */
/**
 * v1.4.6 — Inspect a parsed Solana transaction (getTransaction jsonParsed) to see whether any
 * verified DeFi/vesting/multisig protocol in VERIFIED_PROTOCOL_REGISTRY (e.g. Streamflow)
 * was actually invoked as a program in top-level or inner instructions.
 */
const DIRECT_PDA_CREATE_TYPES = new Set(["createAccount"]);
const TOKEN_INIT_TYPES = new Set(["initializeAccount", "initializeAccount2", "initializeAccount3"]);

export function isCancelableOrRevocableHolder(h) {
  if (!h || typeof h !== "object") return false;
  return Boolean(
    h.cancelable === true ||
    h.cancellable === true ||
    h.revocable === true ||
    h.cancelableBySender === true ||
    h.cancelableByRecipient === true ||
    h.withdrawable === true ||
    h.mutable === true ||
    Boolean(h.cancelAuthority) ||
    Boolean(h.withdrawAuthority)
  );
}

export function extractVerifiedProtocolFromTx(tx, targetPda) {
  if (!tx || typeof tx !== "object") return null;
  if (!tx.meta || tx.meta.err !== null) return null;
  if (typeof targetPda !== "string" || !isValidSolanaAddress(targetPda)) return null;
  try {
    if (isOnEd25519Curve(targetPda)) return null;
  } catch {
    return null;
  }

  const msg = tx.transaction?.message;
  const topIxs = Array.isArray(msg?.instructions) ? msg.instructions : [];
  if (topIxs.length === 0) return null;

  const keys = Array.isArray(msg?.accountKeys)
    ? msg.accountKeys.map((k) => (typeof k === "string" ? k : k?.pubkey ?? null))
    : [];
  const loaded = tx.meta?.loadedAddresses;
  if (loaded) {
    for (const k of loaded.writable || []) keys.push(k);
    for (const k of loaded.readonly || []) keys.push(k);
  }

  const innerByIndex = new Map();
  const allInners = [];
  for (const grp of Array.isArray(tx.meta?.innerInstructions) ? tx.meta.innerInstructions : []) {
    if (grp && typeof grp.index === "number" && Array.isArray(grp.instructions)) {
      const list = grp.instructions.filter((x) => x && typeof x === "object");
      innerByIndex.set(grp.index, list);
      for (const inIx of list) allInners.push(inIx);
    }
  }

  const resolvePid = (ix) => {
    if (!ix || typeof ix !== "object") return null;
    if (ix.programId) return ix.programId;
    if (typeof ix.programIdIndex === "number") return keys[ix.programIdIndex] || null;
    if (ix.program === "system") return SYSTEM_PROGRAM_ID;
    if (ix.program === "spl-token") return TOKEN_PROGRAM_ID;
    if (ix.program === "spl-token-2022") return TOKEN_2022_PROGRAM_ID;
    return null;
  };
  const resolveAccounts = (ix) => {
    const rawAccs = Array.isArray(ix?.accounts)
      ? ix.accounts
      : Array.isArray(ix?.accountKeyIndexes)
        ? ix.accountKeyIndexes
        : [];
    return rawAccs
      .map((a) => (typeof a === "string" ? a : typeof a === "number" ? keys[a] : null))
      .filter(Boolean);
  };

  const isHostileTokenOp = (tIx, allowOmittedOwner = false) => {
    const tPid = resolvePid(tIx);
    if (tPid !== TOKEN_PROGRAM_ID && tPid !== TOKEN_2022_PROGRAM_ID) return false;
    const pType = tIx?.parsed?.type;
    const pInfo = tIx?.parsed?.info || {};
    if (!pType) {
      return resolveAccounts(tIx).includes(targetPda);
    }
    if (TOKEN_INIT_TYPES.has(pType) && pInfo.account === targetPda) {
      if (!pInfo.owner) return !allowOmittedOwner;
      return pInfo.owner !== targetPda && !Object.hasOwn(VERIFIED_PROTOCOL_REGISTRY.signerPdas, pInfo.owner);
    }
    if (pType === "setAuthority" && pInfo.account === targetPda) {
      const newAuth = pInfo.newAuthority;
      if (newAuth && newAuth !== targetPda && !Object.hasOwn(VERIFIED_PROTOCOL_REGISTRY.signerPdas, newAuth)) {
        return true;
      }
    }
    if (pType === "closeAccount" && pInfo.account === targetPda) {
      return true;
    }
    return false;
  };
  if (topIxs.some((tIx) => tIx && typeof tIx === "object" && isHostileTokenOp(tIx, false))) return null;

  for (let idx = 0; idx < topIxs.length; idx++) {
    const ix = topIxs[idx];
    const pid = resolvePid(ix);
    if (!pid || !Object.hasOwn(VERIFIED_PROTOCOL_REGISTRY.defiPrograms, pid)) continue;

    const topAccounts = resolveAccounts(ix);
    if (!topAccounts.includes(targetPda)) continue;

    const frameInners = innerByIndex.get(idx) || [];
    const frameInnerSet = new Set(frameInners);
    if (allInners.some((inIx) => isHostileTokenOp(inIx, frameInnerSet.has(inIx)))) continue;
    const directCreatedTarget = frameInners.some((inIx) => {
      if (inIx?.stackHeight != null && inIx.stackHeight !== 2) return false;
      if (resolvePid(inIx) !== SYSTEM_PROGRAM_ID) return false;
      const pType = inIx?.parsed?.type;
      const pInfo = inIx?.parsed?.info || {};
      if (!pType || !DIRECT_PDA_CREATE_TYPES.has(pType)) return false;
      if (pInfo.newAccount !== targetPda) return false;
      if (pInfo.owner != null && pInfo.owner !== TOKEN_PROGRAM_ID && pInfo.owner !== TOKEN_2022_PROGRAM_ID) return false;
      return true;
    });
    if (!directCreatedTarget) continue;

    return {
      programId: pid,
      label: VERIFIED_PROTOCOL_REGISTRY.defiPrograms[pid],
      category: "defi",
      instructionIndex: idx
    };
  }
  return null;
}

export function classifyHolderOwner({ owner, knownLabel = null, ownerAccount = null, verifiedInitProgramId = null } = {}) {
  if (!owner || typeof owner !== "string") {
    return {
      ownerType: "unknown",
      ownerOnCurve: null,
      pdaKind: null,
      pdaControllerProgram: null,
      pdaControllerLabel: null,
      isKnownProtocolOrExchange: false
    };
  }

  if (!isValidSolanaAddress(owner)) {
    return {
      ownerType: "unknown",
      ownerOnCurve: null,
      pdaKind: null,
      pdaControllerProgram: null,
      pdaControllerLabel: null,
      isKnownProtocolOrExchange: false
    };
  }
  const label = typeof knownLabel === "string" ? knownLabel : "";
  const onCurve = isOnEd25519Curve(owner);

  if (onCurve) {
    return {
      ownerType: "eoa-wallet",
      ownerOnCurve: true,
      pdaKind: null,
      pdaControllerProgram: null,
      pdaControllerLabel: null,
      isKnownProtocolOrExchange: EXCHANGE_LABEL_RE.test(label)
    };
  }

  // Off-curve PDA (v1.4.5.2: distinguish self-owned SPL token escrow PDAs such as Streamflow vesting vaults)
  const isTokenProgOwned =
    ownerAccount &&
    (ownerAccount.owner === "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA" ||
      ownerAccount.owner === "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");
  const pdaKind = isTokenProgOwned
    ? "self-owned-token-escrow"
    : ownerAccount && typeof ownerAccount.owner === "string" && ownerAccount.owner && ownerAccount.owner !== SYSTEM_PROGRAM_ID
      ? "program-state"
      : "signer-only";

  const signerEntry = Object.hasOwn(VERIFIED_PROTOCOL_REGISTRY.signerPdas, owner)
    ? VERIFIED_PROTOCOL_REGISTRY.signerPdas[owner]
    : null;

  // NEVER emit SYSTEM_PROGRAM_ID or raw SPL Token Program as pdaControllerProgram.
  // For self-owned SPL Token Escrow PDAs (e.g. Streamflow vesting vaults), accept verifiedInitProgramId
  // ONLY when it was independently verified from on-chain init tx against VERIFIED_PROTOCOL_REGISTRY.
  const initProgVerified =
    pdaKind === "self-owned-token-escrow" &&
    typeof verifiedInitProgramId === "string" &&
    (Object.hasOwn(VERIFIED_PROTOCOL_REGISTRY.defiPrograms, verifiedInitProgramId) ||
      Object.hasOwn(VERIFIED_PROTOCOL_REGISTRY.multisigPrograms, verifiedInitProgramId))
      ? verifiedInitProgramId
      : null;
  const pdaControllerProgram =
    pdaKind === "program-state"
      ? ownerAccount.owner
      : (signerEntry?.programId ?? initProgVerified ?? null);

  // 3a. multisig-pda FIRST
  const isKnownMultisigProg =
    pdaControllerProgram != null && Object.hasOwn(VERIFIED_PROTOCOL_REGISTRY.multisigPrograms, pdaControllerProgram);
  if (isKnownMultisigProg) {
    return {
      ownerType: "multisig-pda",
      ownerOnCurve: false,
      pdaKind,
      pdaControllerProgram,
      pdaControllerLabel: isKnownMultisigProg ? VERIFIED_PROTOCOL_REGISTRY.multisigPrograms[pdaControllerProgram] : null,
      isKnownProtocolOrExchange: false
    };
  }

  // 3b. verified-protocol-pda SECOND
  const isKnownDefiProg =
    pdaControllerProgram != null && Object.hasOwn(VERIFIED_PROTOCOL_REGISTRY.defiPrograms, pdaControllerProgram);
  const labelIsProtocol = !TEAM_EXCLUDE_RE.test(label) && PROTOCOL_LABEL_RE.test(label);

  if (signerEntry != null || isKnownDefiProg) {
    return {
      ownerType: "verified-protocol-pda",
      ownerOnCurve: false,
      pdaKind,
      pdaControllerProgram,
      pdaControllerLabel:
        signerEntry?.label ?? (isKnownDefiProg ? VERIFIED_PROTOCOL_REGISTRY.defiPrograms[pdaControllerProgram] : null),
      isKnownProtocolOrExchange: true
    };
  }

  // 3c. unverified-pda OTHERWISE (fail-closed: NOT discounted)
  return {
    ownerType: "unverified-pda",
    ownerOnCurve: false,
    pdaKind,
    pdaControllerProgram,
    pdaControllerLabel: null,
    isKnownProtocolOrExchange: false
  };
}

function bytesEqual(buf, offset, target) {
  for (let i = 0; i < target.length; i++) {
    if (buf[offset + i] !== target[i]) return false;
  }
  return true;
}

function isAllZero(buf, start, end) {
  for (let i = start; i < end && i < buf.length; i++) {
    if (buf[i] !== 0) return false;
  }
  return true;
}

/**
 * Decode an SPL Transfer Hook ExtraAccountMetaList account (spl-tlv-account-resolution layout).
 * Zero padding bytes between outer TLV entries: [8B ArrayDiscriminator][4B u32 LE length][value].
 * Inside ExecuteInstruction value: [4B u32 LE count][count * 35B ExtraAccountMeta].
 */
export function decodeExtraAccountMetaList(base64OrBuffer, opts = {}) {
  return decodeExtraAccountMetaListCore(base64OrBuffer, opts);
}

export function isRegistryVerifiedProtocolPda(holder) {
  if (!holder || typeof holder !== "object" || holder.ownerType !== "verified-protocol-pda") return false;
  if (holder.ownerOnCurve === true) return false;
  if (isCancelableOrRevocableHolder(holder)) return false;
  const ownerCands = [holder.owner, holder.wallet].filter((v) => v !== undefined && v !== null && v !== "");
  const cands = ownerCands.length > 0
    ? ownerCands
    : [holder.address].filter((v) => v !== undefined && v !== null && v !== "");
  if (cands.length === 0) return false;
  const firstAddr = cands[0];
  for (const a of cands) {
    if (typeof a !== "string" || !isValidSolanaAddress(a)) return false;
    if (isOnEd25519Curve(a)) return false;
  }
  if (holder.owner && holder.wallet && holder.owner !== holder.wallet) return false;
  const prog = holder.pdaControllerProgram || null;
  if (prog && Object.hasOwn(VERIFIED_PROTOCOL_REGISTRY.defiPrograms, prog)) return true;
  if (Object.hasOwn(VERIFIED_PROTOCOL_REGISTRY.signerPdas, firstAddr)) return true;
  return false;
}
