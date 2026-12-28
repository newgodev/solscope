// Zero-dependency pure isomorphic binary decoder for Solana SPL Token (82B) & Token-2022 (165B + TLV) Mint accounts.
// Shared identically by Node and Browser (zero Buffer / node:* dependencies).

import { encodeBase58 } from "./base58.js";
import { addCommas, formatTokenAmount } from "./bigint-math.js";
import { decodeBase64, decodeBase64Strict, readF64LE, readI16LE, readI64LE, readU16LE, readU32LE, readU64LE, utf8Decode } from "./bytes.js";
import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID, WSOL_MINT } from "./program-ids.js";
import { MAX_MINT_ACCOUNT_BYTES, MAX_MINT_TLV_EXTENSIONS } from "./risk-constants.js";

const ZERO_PUBKEY = "11111111111111111111111111111111";

export const EXTENSION_NAMES = Object.freeze({
  0: "Uninitialized",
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

const ACCOUNT_ONLY_T22_TYPES = new Set([2, 5, 7, 8, 11, 13, 15, 17, 27]);

export function calculateTransferFeeRaw(amountBigInt, bps, maxFeeBigInt) {
  if (typeof amountBigInt !== "bigint" || amountBigInt < 0n) {
    throw new TypeError("amountBigInt must be a non-negative BigInt");
  }
  if (!Number.isInteger(bps) || bps < 0 || bps > 10000) {
    throw new TypeError("bps must be an integer between 0 and 10000");
  }
  if (typeof maxFeeBigInt !== "bigint" || maxFeeBigInt < 0n) {
    throw new TypeError("maxFeeBigInt must be a non-negative BigInt");
  }
  if (amountBigInt === 0n || bps === 0) return 0n;
  const fee = (amountBigInt * BigInt(bps) + 9999n) / 10000n;
  return fee > maxFeeBigInt ? maxFeeBigInt : fee;
}

export function evaluateTransferFeeSchedule(transferFeeData, currentEpoch = null) {
  if (!transferFeeData?.olderTransferFee || !transferFeeData?.newerTransferFee) return null;

  let epochBig = null;
  const epochKnown = currentEpoch != null;
  if (epochKnown) {
    if (typeof currentEpoch === "bigint") {
      if (currentEpoch < 0n) throw new TypeError("currentEpoch must be non-negative");
      epochBig = currentEpoch;
    } else if (typeof currentEpoch === "number") {
      if (!Number.isSafeInteger(currentEpoch) || currentEpoch < 0) {
        throw new TypeError("currentEpoch must be a non-negative safe integer");
      }
      epochBig = BigInt(currentEpoch);
    } else if (typeof currentEpoch === "string" && /^\d+$/.test(currentEpoch)) {
      epochBig = BigInt(currentEpoch);
    } else {
      throw new TypeError("currentEpoch must be a non-negative BigInt, safe integer, or digit string");
    }
  }

  const parseNonNegBig = (v, field) => {
    if (typeof v === "bigint") { if (v < 0n) throw new RangeError(`${field} must be non-negative`); return v; }
    if (typeof v === "number") { if (!Number.isSafeInteger(v) || v < 0) throw new TypeError(`${field} must be a non-negative integer`); return BigInt(v); }
    if (typeof v === "string" && /^\d+$/.test(v)) return BigInt(v);
    throw new TypeError(`${field} must be a non-negative BigInt, safe integer, or digit string`);
  };
  const newerEpochBig = parseNonNegBig(transferFeeData.newerTransferFee.epoch, "newerTransferFee.epoch");
  const olderMaxBig = parseNonNegBig(transferFeeData.olderTransferFee.maximumFeeRaw, "olderTransferFee.maximumFeeRaw");
  const newerMaxBig = parseNonNegBig(transferFeeData.newerTransferFee.maximumFeeRaw, "newerTransferFee.maximumFeeRaw");
  const olderBps = transferFeeData.olderTransferFee.transferFeeBasisPoints;
  const newerBps = transferFeeData.newerTransferFee.transferFeeBasisPoints;
  if (!Number.isInteger(olderBps) || olderBps < 0 || olderBps > 10000 || !Number.isInteger(newerBps) || newerBps < 0 || newerBps > 10000) {
    throw new RangeError("transferFeeBasisPoints must be an integer between 0 and 10000");
  }

  const useNewer = epochKnown ? epochBig >= newerEpochBig : newerBps >= olderBps;
  const effectiveBasisPoints = epochKnown
    ? (epochBig >= newerEpochBig ? newerBps : olderBps)
    : Math.max(olderBps, newerBps);
  const effectiveMaximumFeeRaw = String(useNewer ? newerMaxBig : olderMaxBig);
  const isFuture = epochKnown && epochBig < newerEpochBig;
  const isFeeHike = newerBps > olderBps || (newerBps > 0 && newerBps === olderBps && newerMaxBig > olderMaxBig);
  const pendingIncrease = epochKnown ? (isFuture && isFeeHike) : null;

  return {
    epochKnown,
    currentEpoch: epochKnown ? String(epochBig) : null,
    effectiveBasisPoints,
    effectiveMaximumFeeRaw,
    olderBasisPoints: olderBps,
    newerBasisPoints: newerBps,
    newerEpoch: String(newerEpochBig),
    pendingIncrease,
    feeConfigAuthorityMutable: transferFeeData.transferFeeConfigAuthority != null,
    withheldAmountRaw: String(transferFeeData.withheldAmountRaw ?? "0")
  };
}

function readOptionalPubkey32(u8, offset) {
  const key = encodeBase58(u8.subarray(offset, offset + 32));
  return key === ZERO_PUBKEY ? null : key;
}

function hasNonZeroByte(u8, start, end) {
  for (let i = start; i < end && i < u8.length; i++) {
    if (u8[i] !== 0) return true;
  }
  return false;
}

function finiteOrNull(n) {
  return Number.isFinite(n) ? n : null;
}

function readCOptionPubkey(u8, offset) {
  const tag = readU32LE(u8, offset);
  if (tag === 0) return null;
  if (tag === 1) return encodeBase58(u8.subarray(offset + 4, offset + 36));
  throw new Error(`Invalid COption tag ${tag} at offset ${offset}`);
}

function readBorshString(u8, offset) {
  if (offset + 4 > u8.length) return { value: "", nextOffset: u8.length, truncated: true };
  const len = readU32LE(u8, offset);
  const start = offset + 4;
  if (start + len > u8.length) {
    return { value: utf8Decode(u8, start, u8.length), nextOffset: u8.length, truncated: true };
  }
  const value = utf8Decode(u8, start, start + len);
  return { value, nextOffset: start + len, truncated: false };
}

const META_PROMPT_INJ_RE = /<\|[^|]{0,128}\|>|<\/?(?:system|assistant|user|developer|tool_call|tool_response|function_calls?|invoke|instructions?)\b[^>]{0,256}>|\[\/?INST\]|<<\/?SYS>>|<\||\|>/gi;

function cleanMetaStr(raw, max) {
  let s = String(raw ?? "").slice(0, Math.max(256, max * 8))
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)?/g, " ")
    .replace(/\x1b\[[0-9;?]*[A-Za-z]/g, " ")
    .replace(/[\u0000-\u001F\u007F-\u009F\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180E\u200B-\u200F\u2028-\u202E\u2060-\u206F\u3164\uFEFF\uFFA0\uFFF9-\uFFFB\u{E0000}-\u{E007F}]+/gu, " ");
  for (let pass = 0; pass < 4; pass++) {
    const next = s.replace(META_PROMPT_INJ_RE, " ");
    if (next === s) break;
    s = next;
  }
  return s.replace(/\s+/g, " ").trim().slice(0, max);
}

const SOLANA_MAX_ACCOUNT_BYTES = 10 * 1024 * 1024;

function coerceBytesCrossRealm(input) {
  if (ArrayBuffer.isView(input)) {
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  }
  if (input instanceof ArrayBuffer || Object.prototype.toString.call(input) === "[object ArrayBuffer]") {
    return new Uint8Array(input);
  }
  return null;
}

function decodeMintBase64Bounded(str) {
  if (typeof str !== "string") throw new Error("Base64 input must be a string");
  const trimmed = str.trim();
  if (str.length > 0 && trimmed.length === 0) throw new Error("Invalid Base64 encoding (whitespace only)");
  if (trimmed.length === 0) return { u8: new Uint8Array(0), totalBytes: 0 };
  if (/[ \t]/.test(trimmed)) throw new Error("Invalid Base64 encoding (embedded whitespace)");
  const clean = trimmed.replace(/[\r\n]+/g, "");
  if (clean.length === 0 || clean.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(clean)) {
    throw new Error("Invalid Base64 encoding");
  }
  let pad = 0;
  if (clean.endsWith("==")) pad = 2;
  else if (clean.endsWith("=")) pad = 1;
  if (pad > 0 && clean.length === 4 && (clean === "====" || clean.startsWith("==="))) {
    throw new Error("Invalid Base64 encoding (empty quartet)");
  }
  const outLen = (clean.length / 4) * 3 - pad;
  if (outLen < 0 || outLen > SOLANA_MAX_ACCOUNT_BYTES) {
    throw new RangeError(`Base64 decoded size ${outLen} exceeds max ${SOLANA_MAX_ACCOUNT_BYTES}`);
  }
  if (outLen <= MAX_MINT_ACCOUNT_BYTES) {
    const u8 = decodeBase64Strict(clean, { maxBytes: MAX_MINT_ACCOUNT_BYTES });
    return { u8, totalBytes: u8.length };
  }
  // Validate trailing padding bits strictly without allocating multi-MiB buffer, then decode 168B prefix for header+accountType
  decodeBase64Strict(clean.slice(-4), { maxBytes: 4 });
  const prefixChars = Math.min(clean.length, 224); // 224 b64 chars = 168 bytes
  const prefixU8 = decodeBase64Strict(clean.slice(0, prefixChars), { maxBytes: 256 });
  return { u8: prefixU8, totalBytes: outLen };
}

function decodeTlvExtension(typeId, payload, mintAddress = null) {
  const name = EXTENSION_NAMES[typeId] || `UnknownExtension(${typeId})`;
  const base = { typeId, name, byteLength: payload.length, data: {} };

  try {
    if (ACCOUNT_ONLY_T22_TYPES.has(typeId)) {
      base.decodeError = `Account-only extension ${base.name} (type ${typeId}) present on Mint account`;
      base.data = { rawByteLength: payload.length };
      return base;
    }
    switch (typeId) {
      case 1: { // TransferFeeConfig (108 bytes canonical)
        if (payload.length === 108) {
          const transferFeeConfigAuthority = readOptionalPubkey32(payload, 0);
          const withdrawWithheldAuthority = readOptionalPubkey32(payload, 32);
          const withheldAmount = readU64LE(payload, 64);
          const olderEpoch = readU64LE(payload, 72);
          const olderMaxFee = readU64LE(payload, 80);
          const olderBps = readU16LE(payload, 88);
          const newerEpoch = readU64LE(payload, 90);
          const newerMaxFee = readU64LE(payload, 98);
          const newerBps = readU16LE(payload, 106);
          if (olderBps > 10000 || newerBps > 10000) {
            base.decodeError = `Malformed TransferFeeConfig basis points (older=${olderBps}, newer=${newerBps} > 10000)`;
          }
          base.data = {
            transferFeeConfigAuthority,
            withdrawWithheldAuthority,
            withheldAmountRaw: withheldAmount.toString(),
            olderTransferFee: {
              epoch: olderEpoch.toString(),
              maximumFeeRaw: olderMaxFee.toString(),
              transferFeeBasisPoints: olderBps
            },
            newerTransferFee: {
              epoch: newerEpoch.toString(),
              maximumFeeRaw: newerMaxFee.toString(),
              transferFeeBasisPoints: newerBps
            },
            activeBasisPoints: Math.max(olderBps, newerBps)
          };
        } else {
          base.decodeError = `Malformed TransferFeeConfig payload (${payload.length}B != 108B)`;
          base.data = { rawByteLength: payload.length };
        }
        break;
      }
      case 3: { // MintCloseAuthority (32 bytes)
        if (payload.length === 32) {
          base.data = { closeAuthority: readOptionalPubkey32(payload, 0) };
        } else {
          base.decodeError = `Malformed MintCloseAuthority payload (${payload.length}B != 32B)`;
          base.data = { rawByteLength: payload.length };
        }
        break;
      }
      case 4: { // ConfidentialTransferMint (65 bytes)
        if (payload.length === 65 && (payload[32] === 0 || payload[32] === 1)) {
          const authority = readOptionalPubkey32(payload, 0);
          const autoApproveNewAccounts = payload[32] === 1;
          const auditorElgamalPubkey = readOptionalPubkey32(payload, 33);
          base.data = {
            authority,
            autoApproveNewAccounts,
            auditorElgamalPubkey,
            isDormant: authority === null && !autoApproveNewAccounts && auditorElgamalPubkey === null
          };
        } else {
          base.decodeError = `Malformed ConfidentialTransferMint payload (${payload.length}B)`;
          base.data = { rawByteLength: payload.length };
        }
        break;
      }
      case 6: { // DefaultAccountState (1 byte: 1=Initialized, 2=Frozen; 0=Uninitialized forbidden on Mint by spl-token-2022)
        if (payload.length === 1 && (payload[0] === 1 || payload[0] === 2)) {
          const states = ["Uninitialized", "Initialized", "Frozen"];
          base.data = { state: states[payload[0]] };
        } else if (payload.length === 1 && payload[0] === 0) {
          base.decodeError = "Invalid DefaultAccountState=0 (Uninitialized forbidden on Mint by spl-token-2022)";
          base.data = { state: "Uninitialized" };
        } else {
          base.decodeError = `Malformed DefaultAccountState payload (${payload.length}B)`;
          base.data = { rawByteLength: payload.length };
        }
        break;
      }
      case 9: { // NonTransferable (0 bytes)
        if (payload.length === 0) {
          base.data = { nonTransferable: true };
        } else {
          base.decodeError = `Malformed NonTransferable payload (${payload.length}B != 0B)`;
          base.data = { nonTransferable: true, rawByteLength: payload.length, malformed: true };
        }
        break;
      }
      case 10: { // InterestBearingConfig (52 bytes)
        if (payload.length === 52) {
          base.data = {
            rateAuthority: readOptionalPubkey32(payload, 0),
            initializationTimestamp: readI64LE(payload, 32).toString(),
            preUpdateAverageRateBps: readI16LE(payload, 40),
            lastUpdateTimestamp: readI64LE(payload, 42).toString(),
            currentRateBps: readI16LE(payload, 50)
          };
        } else {
          base.decodeError = `Malformed InterestBearingConfig payload (${payload.length}B != 52B)`;
          base.data = { rawByteLength: payload.length };
        }
        break;
      }
      case 12: { // PermanentDelegate (32 bytes)
        if (payload.length === 32) {
          base.data = { delegate: readOptionalPubkey32(payload, 0) };
        } else {
          base.decodeError = `Malformed PermanentDelegate payload (${payload.length}B != 32B)`;
          base.data = { rawByteLength: payload.length };
        }
        break;
      }
      case 14: { // TransferHook (64 bytes)
        if (payload.length === 64) {
          base.data = {
            authority: readOptionalPubkey32(payload, 0),
            programId: readOptionalPubkey32(payload, 32)
          };
        } else {
          base.decodeError = `Malformed TransferHook payload (${payload.length}B != 64B)`;
          base.data = { rawByteLength: payload.length };
        }
        break;
      }
      case 16: { // ConfidentialTransferFeeConfig (129 bytes)
        if (payload.length === 129 && (payload[64] === 0 || payload[64] === 1)) {
          base.data = {
            authority: readOptionalPubkey32(payload, 0),
            withdrawWithheldAuthorityElgamalPubkey: readOptionalPubkey32(payload, 32),
            harvestToMintEnabled: payload[64] === 1,
            hasNonZeroWithheldAmount: hasNonZeroByte(payload, 65, 129)
          };
        } else {
          base.decodeError = `Malformed ConfidentialTransferFeeConfig payload (${payload.length}B != 129B or invalid flag)`;
          base.data = { rawByteLength: payload.length, truncated: payload.length < 129 };
        }
        break;
      }
      case 18: { // MetadataPointer (64 bytes)
        if (payload.length === 64) {
          base.data = {
            authority: readOptionalPubkey32(payload, 0),
            metadataAddress: readOptionalPubkey32(payload, 32)
          };
        } else {
          base.decodeError = `Malformed MetadataPointer payload (${payload.length}B != 64B)`;
          base.data = { rawByteLength: payload.length };
        }
        break;
      }
      case 19: { // TokenMetadata (variable Borsh: updateAuth 32 | mint 32 | name | symbol | uri | Vec<(String, String)>)
        if (payload.length >= 76) {
          const updateAuthority = readOptionalPubkey32(payload, 0);
          const mint = encodeBase58(payload.subarray(32, 64));
          const n = readBorshString(payload, 64);
          const s = readBorshString(payload, n.nextOffset);
          const u = readBorshString(payload, s.nextOffset);
          const rawNameLen = String(n.value ?? "").length;
          const rawSymLen = String(s.value ?? "").length;
          const rawUriLen = String(u.value ?? "").length;
          let borshTruncated = Boolean(n.truncated || s.truncated || u.truncated);
          const additionalMetadata = [];
          let addMetaErr = null;
          if (!borshTruncated && u.nextOffset + 4 <= payload.length) {
            const vecLen = readU32LE(payload, u.nextOffset);
            let curOff = u.nextOffset + 4;
            if (vecLen > 32) {
              addMetaErr = `Excessive TokenMetadata additional_metadata count (${vecLen} > 32)`;
            } else {
              for (let ai = 0; ai < vecLen; ai++) {
                const ak = readBorshString(payload, curOff);
                const av = readBorshString(payload, ak.nextOffset);
                curOff = av.nextOffset;
                if (ak.truncated || av.truncated) {
                  borshTruncated = true;
                  break;
                }
                additionalMetadata.push([cleanMetaStr(ak.value, 64), cleanMetaStr(av.value, 128)]);
              }
              if (!borshTruncated && curOff < payload.length && hasNonZeroByte(payload, curOff, payload.length)) {
                addMetaErr = `Trailing non-zero bytes after TokenMetadata additional_metadata (${payload.length - curOff}B)`;
              }
            }
          } else if (!borshTruncated) {
            borshTruncated = true;
            addMetaErr = `Truncated TokenMetadata payload: missing mandatory 4-byte additional_metadata Vec length (${payload.length - u.nextOffset}B remain after uri)`;
          }
          if (borshTruncated) {
            base.decodeError = addMetaErr || `Truncated Borsh string inside TokenMetadata (${payload.length}B)`;
          } else if (addMetaErr) {
            base.decodeError = addMetaErr;
          } else if (mintAddress && mintAddress !== "UnknownMint11111111111111111111111111111111" && mint !== mintAddress) {
            base.decodeError = `TokenMetadata mint mismatch (${mint} != ${mintAddress})`;
          }
          const rawCleanUri = cleanMetaStr(u.value, 256);
          const safeUri = (rawCleanUri && /^(?:https?:\/\/|ipfs:\/\/|ar:\/\/|arweave:\/\/)/i.test(rawCleanUri)) ? rawCleanUri : (rawCleanUri ? "" : "");
          base.data = {
            updateAuthority,
            mint,
            name: cleanMetaStr(n.value, 64),
            symbol: cleanMetaStr(s.value, 24),
            uri: safeUri,
            ...(rawCleanUri && !safeUri ? { unsafeUriBlocked: true } : {}),
            ...(additionalMetadata.length > 0 ? { additionalMetadata } : {}),
            truncated: borshTruncated || rawNameLen > 64 || rawSymLen > 24 || rawUriLen > 256
          };
        } else {
          base.decodeError = `Truncated TokenMetadata payload (${payload.length}B < 76B)`;
          base.data = { rawByteLength: payload.length, truncated: true };
        }
        break;
      }
      case 20: { // GroupPointer (64 bytes canonical)
        if (payload.length === 64) {
          const authority = readOptionalPubkey32(payload, 0);
          const groupAddress = readOptionalPubkey32(payload, 32);
          base.data = { authority, groupAddress };
        } else {
          base.decodeError = `Malformed GroupPointer payload (${payload.length}B != 64B)`;
          base.data = { rawByteLength: payload.length };
        }
        break;
      }
      case 21: { // TokenGroup (80 bytes canonical: updateAuth 32 | mint 32 | size u64 | maxSize u64)
        if (payload.length === 80) {
          const updateAuthority = readOptionalPubkey32(payload, 0);
          const mint = encodeBase58(payload.subarray(32, 64));
          const size = readU64LE(payload, 64);
          const maxSize = readU64LE(payload, 72);
          base.data = {
            updateAuthority,
            mint,
            size: size.toString(),
            maxSize: maxSize.toString()
          };
          if (mintAddress && mint !== mintAddress) {
            base.decodeError = `TokenGroup mint mismatch (${mint} != ${mintAddress})`;
          } else if (size > maxSize) {
            base.decodeError = `TokenGroup size (${size}) exceeds maxSize (${maxSize})`;
          }
        } else {
          base.decodeError = `Malformed TokenGroup payload (${payload.length}B != 80B)`;
          base.data = { rawByteLength: payload.length };
        }
        break;
      }
      case 22: { // GroupMemberPointer (64 bytes canonical)
        if (payload.length === 64) {
          base.data = {
            authority: readOptionalPubkey32(payload, 0),
            memberAddress: readOptionalPubkey32(payload, 32)
          };
        } else {
          base.decodeError = `Malformed GroupMemberPointer payload (${payload.length}B != 64B)`;
          base.data = { rawByteLength: payload.length };
        }
        break;
      }
      case 23: { // TokenGroupMember (72 bytes canonical: mint 32 | group 32 | memberNumber u64)
        if (payload.length === 72) {
          const mint = encodeBase58(payload.subarray(0, 32));
          const group = encodeBase58(payload.subarray(32, 64));
          const memberNumber = readU64LE(payload, 64).toString();
          base.data = { mint, group, memberNumber };
          if (mintAddress && mint !== mintAddress) {
            base.decodeError = `TokenGroupMember mint mismatch (${mint} != ${mintAddress})`;
          }
        } else {
          base.decodeError = `Malformed TokenGroupMember payload (${payload.length}B != 72B)`;
          base.data = { rawByteLength: payload.length };
        }
        break;
      }
      case 24: { // ConfidentialMintBurn (196 bytes)
        if (payload.length === 196) {
          base.data = {
            supplyElgamalPubkey: readOptionalPubkey32(payload, 100),
            hasNonZeroConfidentialSupply: hasNonZeroByte(payload, 0, 64),
            hasNonZeroPendingBurn: hasNonZeroByte(payload, 132, 196)
          };
        } else {
          base.decodeError = `Malformed ConfidentialMintBurn payload (${payload.length}B != 196B)`;
          base.data = { rawByteLength: payload.length };
        }
        break;
      }
      case 25: { // ScaledUiAmount (56 bytes)
        if (payload.length === 56) {
          const mult = finiteOrNull(readF64LE(payload, 32));
          const newMult = finiteOrNull(readF64LE(payload, 48));
          if (mult === null || newMult === null || mult <= 0 || newMult <= 0) {
            base.decodeError = `Malformed ScaledUiAmount non-finite/non-positive multiplier (${mult}, ${newMult})`;
          }
          base.data = {
            authority: readOptionalPubkey32(payload, 0),
            multiplier: mult,
            newMultiplierEffectiveTimestamp: readI64LE(payload, 40).toString(),
            newMultiplier: newMult
          };
        } else {
          base.decodeError = `Malformed ScaledUiAmount payload (${payload.length}B != 56B)`;
          base.data = { rawByteLength: payload.length, malformed: true };
        }
        break;
      }
      case 26: { // Pausable (33 bytes)
        if (payload.length === 33 && (payload[32] === 0 || payload[32] === 1)) {
          base.data = {
            authority: readOptionalPubkey32(payload, 0),
            paused: payload[32] === 1
          };
        } else {
          base.decodeError = `Malformed Pausable payload (${payload.length}B, flag=${payload.length > 32 ? payload[32] : "missing"})`;
          base.data = { rawByteLength: payload.length };
        }
        break;
      }
      case 28: { // PermissionedBurn (32 bytes)
        if (payload.length === 32) {
          base.data = { authority: readOptionalPubkey32(payload, 0) };
        } else {
          base.decodeError = `Malformed PermissionedBurn payload (${payload.length}B != 32B)`;
          base.data = { rawByteLength: payload.length };
        }
        break;
      }
      default:
        break;
    }
  } catch (err) {
    base.decodeError = err.message;
  }

  return base;
}

export function decodeMintBytes(mintAddress, bytesInput, ownerProgram, opts = {}) {
  const currentEpoch = opts?.currentEpoch ?? null;
  let u8;
  let totalBytes;
  const xr = coerceBytesCrossRealm(bytesInput);
  if (xr) {
    u8 = xr;
    totalBytes = xr.length;
  } else if (typeof bytesInput === "string") {
    const dec = decodeMintBase64Bounded(bytesInput);
    u8 = dec.u8;
    totalBytes = dec.totalBytes;
  } else {
    u8 = new Uint8Array(bytesInput || 0);
    totalBytes = u8.length;
  }

  if (totalBytes < 82 || u8.length < 82) {
    throw new Error(`Account data too short (${totalBytes} bytes) to be an SPL Mint (expected >= 82 bytes)`);
  }

  const isToken2022 = ownerProgram === TOKEN_2022_PROGRAM_ID;
  const isSplToken = ownerProgram === TOKEN_PROGRAM_ID;
  if (!isSplToken && !isToken2022) {
    throw new Error(`Account is owned by ${ownerProgram}, not SPL Token or Token-2022 program`);
  }
  if (isSplToken && totalBytes !== 82) {
    throw new Error(`Invalid classic SPL Token Mint account length (${totalBytes} bytes, expected exactly 82 bytes)`);
  }

  const mintAuthority = readCOptionPubkey(u8, 0);
  const supplyRaw = readU64LE(u8, 36);
  const decimals = u8[44];
  const isInitialized = u8[45] === 1;
  const freezeAuthority = readCOptionPubkey(u8, 46);

  if (!isInitialized) {
    throw new Error("Account bytes do not match an initialized SPL Mint layout");
  }

  const extensions = [];
  let accountType = null;
  if (isToken2022 && totalBytes > 82 && totalBytes <= 165) {
    extensions.push({
      typeId: -6,
      name: "AccountLength",
      rawLength: totalBytes,
      decodeError: `Invalid Token-2022 mint length (${totalBytes}B; expected 82B base or >= 166B with AccountType + TLV)`
    });
  } else if (isToken2022 && totalBytes === 355) {
    extensions.push({
      typeId: -7,
      name: "MultisigAccount",
      rawLength: 355,
      decodeError: "Invalid Token-2022 mint length (355B matches Multisig::LEN, rejected by spl-token-2022)"
    });
  } else if (isToken2022 && totalBytes > 165) {
    accountType = u8[165];
    if (accountType !== 1) {
      extensions.push({
        typeId: -2,
        name: "AccountType",
        rawLength: 1,
        decodeError: `Invalid Token-2022 mint accountType=${accountType} (expected 1 = Mint)`
      });
    } else if (totalBytes > MAX_MINT_ACCOUNT_BYTES) {
      extensions.push({
        typeId: -4,
        name: "OversizedMintAccount",
        rawLength: totalBytes,
        decodeError: `Token-2022 mint account (${totalBytes}B) exceeds ${MAX_MINT_ACCOUNT_BYTES}B safety cap (DoS rejected fail-closed)`
      });
    } else if (hasNonZeroByte(u8, 82, 165)) {
      extensions.push({
        typeId: -8,
        name: "NonZeroPadding",
        rawLength: 83,
        decodeError: "Invalid Token-2022 mint account: non-zero byte(s) in mandatory zero-padding region (bytes 82..164)"
      });
    } else {
      let offset = 166;
      const seenTypes = new Set();
      let terminalError = false;
      while (offset + 4 <= u8.length) {
        const hdrOffset = offset;
        const typeId = readU16LE(u8, offset);
        const length = readU16LE(u8, offset + 2);
        offset += 4;
        // R-36 / EV-27: Check zero-terminator BEFORE MAX_MINT_TLV_EXTENSIONS cap so valid 32-TLV padded mints decode cleanly!
        if (typeId === 0 && length === 0) {
          break;
        }
        if (typeId === 0 && length > 0) {
          extensions.push({
            typeId: 0,
            name: "Uninitialized",
            rawLength: length,
            decodeError: `Non-zero length (${length}B) on Uninitialized TLV type 0`
          });
          terminalError = true;
          break;
        }
        if (extensions.length >= MAX_MINT_TLV_EXTENSIONS) {
          extensions.push({
            typeId: -5,
            name: "ExcessiveTLVExtensions",
            rawLength: u8.length - hdrOffset,
            decodeError: `Token-2022 mint exceeds ${MAX_MINT_TLV_EXTENSIONS} TLV extensions cap (DoS rejected fail-closed)`
          });
          offset = u8.length;
          terminalError = true;
          break;
        }
        if (offset + length > u8.length) {
          extensions.push({
            typeId,
            name: EXTENSION_NAMES[typeId] || `UnknownExtension(${typeId})`,
            rawLength: length,
            decodeError: `Truncated TLV payload (declared ${length}B, only ${u8.length - offset}B remain)`
          });
          terminalError = true;
          break;
        }
        const payload = u8.subarray(offset, offset + length);
        const decoded = decodeTlvExtension(typeId, payload, mintAddress);
        if (seenTypes.has(typeId)) {
          decoded.decodeError = `Duplicate TLV extension typeId=${typeId} (${decoded.name}) — shadowing rejected fail-closed`;
        }
        seenTypes.add(typeId);
        extensions.push(decoded);
        offset += length;
      }
      if (!terminalError && offset < u8.length) {
        let hasNonZero = false;
        for (let i = offset; i < u8.length; i++) if (u8[i] !== 0) { hasNonZero = true; break; }
        if (hasNonZero) {
          extensions.push({
            typeId: -3,
            name: "TrailingTLV",
            rawLength: u8.length - offset,
            decodeError: `Non-zero trailing TLV bytes (${u8.length - offset}B remainder)`
          });
        }
      }
    }
  }

  const supplyExact = formatTokenAmount(supplyRaw, decimals);
  const supplyDisplay = addCommas(formatTokenAmount(supplyRaw, decimals, Math.min(decimals, 4)));

  const uniqueValidExt = (name) => {
    const matches = extensions.filter((e) => e && e.name === name);
    if (matches.length === 0) return null;
    if (matches.length > 1 || matches.some((e) => Boolean(e.decodeError))) {
      return { ...matches[0], decodeError: matches.find((e) => e.decodeError)?.decodeError || `Duplicate ${name} TLV extension` };
    }
    return matches[0];
  };
  const metaExt = uniqueValidExt("TokenMetadata");
  const metaPtrExt = uniqueValidExt("MetadataPointer");
  const transferFeeExt = uniqueValidExt("TransferFeeConfig");
  const permanentDelegateExt = uniqueValidExt("PermanentDelegate");
  const transferHookExt = uniqueValidExt("TransferHook");
  const defaultStateExt = uniqueValidExt("DefaultAccountState");
  const mintCloseExt = uniqueValidExt("MintCloseAuthority");
  const pausableExt = uniqueValidExt("Pausable");
  const nonTransferableExt = uniqueValidExt("NonTransferable");
  const scaledUiExt = uniqueValidExt("ScaledUiAmount");
  const interestExt = uniqueValidExt("InterestBearingConfig");
  const confMintExt = uniqueValidExt("ConfidentialTransferMint");
  const confMintBurnExt = uniqueValidExt("ConfidentialMintBurn");
  const confFeeExt = uniqueValidExt("ConfidentialTransferFeeConfig");
  const permBurnExt = uniqueValidExt("PermissionedBurn");
  const groupPtrExt = uniqueValidExt("GroupPointer");
  const tokenGroupExt = uniqueValidExt("TokenGroup");
  const groupMemberPtrExt = uniqueValidExt("GroupMemberPointer");
  const tokenGroupMemberExt = uniqueValidExt("TokenGroupMember");

  const scaledUiData = scaledUiExt?.data && !scaledUiExt.decodeError && "multiplier" in scaledUiExt.data ? scaledUiExt.data : null;
  const transferFeeMalformed = Boolean(transferFeeExt?.decodeError);
  const transferFeeSchedule = transferFeeExt?.data && !transferFeeMalformed
    ? evaluateTransferFeeSchedule(transferFeeExt.data, currentEpoch)
    : null;
  if (currentEpoch != null && transferFeeSchedule && transferFeeExt?.data && !transferFeeMalformed) {
    transferFeeExt.data.activeBasisPoints = transferFeeSchedule.effectiveBasisPoints;
  }
  const effectiveFeeBps = transferFeeMalformed
    ? null
    : (transferFeeSchedule
        ? transferFeeSchedule.effectiveBasisPoints
        : (transferFeeExt?.data?.activeBasisPoints || 0));

  const interestBearing =
    interestExt?.data && "currentRateBps" in interestExt.data
      ? {
          rateAuthority: interestExt.data.rateAuthority,
          currentRateBps: interestExt.data.currentRateBps,
          preUpdateAverageRateBps: interestExt.data.preUpdateAverageRateBps
        }
      : null;

  const confidentialTransfer =
    confMintExt || confMintBurnExt || confFeeExt
      ? {
          authority: confMintExt?.data?.authority ?? null,
          feeAuthority: confFeeExt?.data?.authority ?? null,
          autoApproveNewAccounts:
            typeof confMintExt?.data?.autoApproveNewAccounts === "boolean"
              ? confMintExt.data.autoApproveNewAccounts
              : null,
          auditorElgamalPubkey: confMintExt?.data?.auditorElgamalPubkey ?? null,
          hasConfidentialMintBurn: Boolean(confMintBurnExt),
          hasConfidentialTransferFee: Boolean(confFeeExt)
        }
      : null;

  const hasRealMint = Boolean(mintAddress && mintAddress !== "UnknownMint11111111111111111111111111111111");
  const metadataPointer = metaPtrExt
    ? {
        authority: metaPtrExt.data?.authority ?? null,
        metadataAddress: metaPtrExt.data?.metadataAddress ?? null,
        isSelfContained: hasRealMint ? metaPtrExt.data?.metadataAddress === mintAddress : false,
        isExternal: hasRealMint ? (metaPtrExt.data?.metadataAddress != null && metaPtrExt.data?.metadataAddress !== mintAddress) : false,
        mintMatchesPointer: hasRealMint && metaExt?.data?.mint ? metaExt.data.mint === mintAddress : null
      }
    : null;

  const groupPointer = groupPtrExt
    ? {
        authority: groupPtrExt.data?.authority ?? null,
        groupAddress: groupPtrExt.data?.groupAddress ?? null,
        isExternal: hasRealMint ? (groupPtrExt.data?.groupAddress != null && groupPtrExt.data?.groupAddress !== mintAddress) : false
      }
    : null;

  const tokenGroup = tokenGroupExt?.data && "size" in tokenGroupExt.data
    ? {
        updateAuthority: tokenGroupExt.data.updateAuthority ?? null,
        mint: tokenGroupExt.data.mint ?? null,
        size: tokenGroupExt.data.size,
        maxSize: tokenGroupExt.data.maxSize
      }
    : null;

  const groupMemberPointer = groupMemberPtrExt
    ? {
        authority: groupMemberPtrExt.data?.authority ?? null,
        memberAddress: groupMemberPtrExt.data?.memberAddress ?? null,
        isExternal: hasRealMint ? (groupMemberPtrExt.data?.memberAddress != null && groupMemberPtrExt.data?.memberAddress !== mintAddress) : false
      }
    : null;

  const tokenGroupMember = tokenGroupMemberExt?.data && "memberNumber" in tokenGroupMemberExt.data
    ? {
        mint: tokenGroupMemberExt.data.mint ?? null,
        group: tokenGroupMemberExt.data.group ?? null,
        memberNumber: tokenGroupMemberExt.data.memberNumber
      }
    : null;

  const hookMalformed = Boolean(transferHookExt?.decodeError);

  return {
    mint: mintAddress,
    address: mintAddress,
    programId: ownerProgram,
    tokenStandard: isToken2022 ? "Token-2022" : "SPL Token",
    isToken2022,
    isNativeWrappedSol: isSplToken && mintAddress === WSOL_MINT && !mintAuthority && !freezeAuthority,
    accountBytes: totalBytes,
    accountType,
    isInitialized,
    decimals,
    supplyRaw: supplyRaw.toString(),
    supplyExact,
    supplyDisplay,
    mintAuthority,
    freezeAuthority,
    extensions,
    extensionSummary: {
      count: extensions.length,
      names: extensions.map((e) => e.name),
      transferFeeBps: effectiveFeeBps,
      hasActiveTransferFee: typeof effectiveFeeBps === "number" && effectiveFeeBps > 0,
      transferFeeConfigAuthority: transferFeeExt?.data?.transferFeeConfigAuthority ?? null,
      withdrawWithheldAuthority: transferFeeExt?.data?.withdrawWithheldAuthority ?? null,
      transferFeeSchedule,
      permanentDelegate: permanentDelegateExt?.data?.delegate || null,
      transferHookProgram: hookMalformed ? undefined : (transferHookExt?.data?.programId || null),
      transferHookAuthority: transferHookExt?.data?.authority ?? null,
      defaultAccountState: defaultStateExt?.data?.state || null,
      mintCloseAuthority: mintCloseExt?.data?.closeAuthority || null,
      isPausable: Boolean(pausableExt && !pausableExt.decodeError),
      pausableAuthority: pausableExt && !pausableExt.decodeError ? (pausableExt.data?.authority ?? null) : null,
      isPaused: Boolean(pausableExt && !pausableExt.decodeError && pausableExt.data?.paused),
      unknownExtensionCount: extensions.filter((e) => e && !e.decodeError && /^UnknownExtension\(/.test(String(e.name || ""))).length,
      isNonTransferable: Boolean(nonTransferableExt && !nonTransferableExt.decodeError),
      scaledUiAmount: scaledUiData
        ? {
            authority: scaledUiData.authority,
            multiplier: scaledUiData.multiplier,
            newMultiplier: scaledUiData.newMultiplier,
            newMultiplierEffectiveTimestamp: scaledUiData.newMultiplierEffectiveTimestamp
          }
        : null,
      interestBearing,
      confidentialTransfer,
      metadataPointer,
      groupPointer,
      tokenGroup,
      groupMemberPointer,
      tokenGroupMember,
      permissionedBurnAuthority: permBurnExt?.data?.authority ?? null,
      inlineMetadata: metaExt?.data && !metaExt.decodeError && typeof metaExt.data.name === "string"
        ? {
            name: metaExt.data.name,
            symbol: metaExt.data.symbol,
            uri: metaExt.data.uri,
            updateAuthority: metaExt.data.updateAuthority ?? null
          }
        : null
    }
  };
}

export function decodeMintAccount(mintAddress, base64OrBytes, ownerProgram, opts = {}) {
  return decodeMintBytes(mintAddress, base64OrBytes, ownerProgram, opts);
}

/**
 * Pure TLV byte-offset table builder shared by Node audit-bundle and Browser X-Ray visualizer.
 * Checks zero-terminator BEFORE MAX_MINT_TLV_EXTENSIONS cap identically to decodeMintBytes.
 */
export function buildTlvByteOffsetTable(rawBytes, ownerProgram, mintAddress = null) {
  let u8;
  let totalBytes;
  let decodeError = null;
  const isToken2022 = ownerProgram === TOKEN_2022_PROGRAM_ID;
  const isSplToken = ownerProgram === TOKEN_PROGRAM_ID;
  const xr = coerceBytesCrossRealm(rawBytes);
  if (xr) {
    u8 = xr;
    totalBytes = xr.length;
  } else if (typeof rawBytes === "string") {
    try {
      const dec = decodeMintBase64Bounded(rawBytes);
      u8 = dec.u8;
      totalBytes = dec.totalBytes;
    } catch (err) {
      return {
        totalBytes: 0,
        accountBytes: 0,
        isToken2022,
        offsetsSource: "raw-account-bytes",
        decodeError: `Invalid Base64 mint bytes: ${err?.message || err}`,
        regions: [],
        entries: []
      };
    }
  } else {
    u8 = new Uint8Array(rawBytes || 0);
    totalBytes = u8.length;
  }
  const regions = [];

  if (ownerProgram !== undefined && ownerProgram !== null && !isSplToken && !isToken2022) {
    return {
      totalBytes,
      accountBytes: totalBytes,
      isToken2022: false,
      offsetsSource: "raw-account-bytes",
      decodeError: `Account is owned by ${ownerProgram}, not SPL Token or Token-2022 program`,
      regions: [],
      entries: []
    };
  }
  if (totalBytes < 82) {
    return {
      totalBytes,
      accountBytes: totalBytes,
      isToken2022,
      offsetsSource: "raw-account-bytes",
      decodeError: `Account data too short (${totalBytes} bytes) to be an SPL Mint (expected >= 82 bytes)`,
      regions: [],
      entries: []
    };
  }
  if (isSplToken && totalBytes !== 82) {
    return {
      totalBytes,
      accountBytes: totalBytes,
      isToken2022: false,
      offsetsSource: "raw-account-bytes",
      decodeError: `Invalid classic SPL Token Mint account length (${totalBytes} bytes, expected exactly 82 bytes)`,
      regions: [{ name: "MintHeader", typeId: null, startByte: 0, endByte: 82, byteLength: 82, kind: "header", label: "MintHeader", start: 0, end: 82, length: 82 }],
      entries: []
    };
  }
  if (isToken2022 && totalBytes > MAX_MINT_ACCOUNT_BYTES) {
    return {
      totalBytes,
      accountBytes: totalBytes,
      isToken2022,
      offsetsSource: "raw-account-bytes",
      decodeError: `Token-2022 mint account (${totalBytes}B) exceeds ${MAX_MINT_ACCOUNT_BYTES}B safety cap (DoS rejected fail-closed)`,
      regions: [],
      entries: []
    };
  }
  if (totalBytes >= 82) {
    regions.push({ name: "MintHeader", typeId: null, startByte: 0, endByte: 82, byteLength: 82, kind: "header" });
  }
  if (isToken2022 && totalBytes > 82 && totalBytes <= 165) {
    decodeError = `Invalid Token-2022 mint length (${totalBytes}B; expected 82B base or >= 166B with AccountType + TLV)`;
    regions.push({ name: "AccountLength", typeId: -6, startByte: 82, endByte: totalBytes, byteLength: totalBytes - 82, kind: "malformed", decodeError });
  } else if (isToken2022 && totalBytes === 355) {
    decodeError = "Invalid Token-2022 mint length (355B matches Multisig::LEN, rejected by spl-token-2022)";
    regions.push({ name: "MultisigAccount", typeId: -7, startByte: 82, endByte: totalBytes, byteLength: totalBytes - 82, kind: "malformed", decodeError });
  } else if (isToken2022 && totalBytes > 165) {
    const paddingNonZero = hasNonZeroByte(u8, 82, Math.min(165, u8.length));
    if (paddingNonZero) {
      const padErr = "Invalid Token-2022 mint account: non-zero byte(s) in mandatory zero-padding region (bytes 82..164)";
      if (!decodeError) decodeError = padErr;
      regions.push({ name: "NonZeroPadding", typeId: -8, startByte: 82, endByte: 165, byteLength: 83, kind: "malformed", decodeError: padErr });
    } else {
      regions.push({ name: "Padding", typeId: null, startByte: 82, endByte: 165, byteLength: 83, kind: "padding" });
    }
    regions.push({ name: "AccountType", typeId: null, startByte: 165, endByte: 166, byteLength: 1, kind: "account-type", value: u8[165] });
    if (u8[165] !== 1) {
      decodeError = `Invalid Token-2022 mint accountType=${u8[165]} (expected 1 = Mint)`;
      regions.push({ name: "AccountType", typeId: -2, startByte: 165, endByte: 166, byteLength: 1, kind: "malformed", decodeError });
    } else if (!paddingNonZero) {
      let off = 166;
      let extCount = 0;
      let terminalError = false;
      const seenTypes = new Set();
      while (off + 4 <= totalBytes) {
        const hdr = off;
        const typeId = readU16LE(u8, off);
        const len = readU16LE(u8, off + 2);
        off += 4;
        if (typeId === 0 && len === 0) break;
        if (typeId === 0 && len > 0) {
          decodeError = `Non-zero length (${len}B) on Uninitialized TLV type 0`;
          regions.push({ name: "Uninitialized(Malformed)", typeId: 0, startByte: hdr, endByte: Math.min(totalBytes, off + len), byteLength: Math.min(totalBytes - hdr, 4 + len), kind: "malformed", decodeError });
          terminalError = true;
          break;
        }
        if (extCount >= MAX_MINT_TLV_EXTENSIONS) {
          decodeError = `Token-2022 mint exceeds ${MAX_MINT_TLV_EXTENSIONS} TLV extensions cap (DoS rejected fail-closed)`;
          regions.push({ name: "ExcessiveTLVExtensions", typeId: -5, startByte: hdr, endByte: totalBytes, byteLength: totalBytes - hdr, kind: "malformed", decodeError });
          terminalError = true;
          break;
        }
        const truncated = off + len > totalBytes;
        const end = Math.min(totalBytes, off + len);
        const extName = EXTENSION_NAMES[typeId] || `UnknownExtension(${typeId})`;
        let entryErr = truncated ? `Truncated TLV payload (declared ${len}B, only ${totalBytes - off}B remain)` : undefined;
        if (!entryErr && ACCOUNT_ONLY_T22_TYPES.has(typeId)) {
          entryErr = `Account-only extension ${extName} (type ${typeId}) present on Mint account`;
        }
        if (!entryErr && seenTypes.has(typeId)) {
          entryErr = `Duplicate TLV extension typeId=${typeId} (${extName}) — shadowing rejected fail-closed`;
        }
        if (!entryErr) {
          const decodedExt = decodeTlvExtension(typeId, u8.subarray(off, end), mintAddress);
          if (decodedExt && decodedExt.decodeError) {
            entryErr = decodedExt.decodeError;
          }
        }
        seenTypes.add(typeId);
        if (entryErr && !decodeError) decodeError = entryErr;
        regions.push({
          name: extName,
          typeId,
          startByte: hdr,
          endByte: end,
          byteLength: end - hdr,
          payloadStartByte: off,
          payloadLength: len,
          truncated,
          decodeError: entryErr,
          kind: entryErr ? "malformed" : "tlv"
        });
        extCount++;
        if (truncated) {
          terminalError = true;
          break;
        }
        off += len;
      }
      if (!terminalError && off < totalBytes) {
        let hasNonZero = false;
        for (let i = off; i < totalBytes; i++) if (u8[i] !== 0) { hasNonZero = true; break; }
        if (hasNonZero) {
          decodeError = `Non-zero trailing TLV bytes (${totalBytes - off}B remainder)`;
          regions.push({ name: "TrailingTLV", typeId: -3, startByte: off, endByte: totalBytes, byteLength: totalBytes - off, kind: "malformed", decodeError });
        }
      }
    }
  }
  const hexSlice = (start, end) => {
    const lim = Math.min(end, start + 16, totalBytes);
    let out = "";
    for (let i = start; i < lim; i++) out += u8[i].toString(16).padStart(2, "0");
    return out;
  };
  const entries = regions
    .filter((r) => r.kind === "tlv" || r.kind === "malformed")
    .map((r, index) => ({
      ...r,
      index,
      label: r.name,
      offset: r.startByte,
      tlvOffset: r.startByte,
      start: r.startByte,
      end: r.endByte,
      endOffset: r.endByte,
      length: r.payloadLength ?? r.byteLength,
      byteLength: r.byteLength,
      payloadOffset: r.payloadStartByte ?? r.startByte,
      payloadBytes: r.payloadLength ?? r.byteLength,
      hexPreview: hexSlice(r.payloadStartByte ?? r.startByte, r.endByte)
    }));
  const normalizedRegions = regions.map((r) => ({ ...r, label: r.name, start: r.startByte, end: r.endByte, length: r.byteLength }));
  return {
    totalBytes,
    accountBytes: totalBytes,
    isToken2022,
    offsetsSource: "raw-account-bytes",
    ...(decodeError ? { decodeError } : {}),
    regions: normalizedRegions,
    entries
  };
}

const EXTRA_META_EXEC_DISC = Uint8Array.from([105, 37, 101, 197, 75, 251, 102, 26]);

/**
 * Single canonical ExtraAccountMetaList TLV decoder shared 100% by Node & Browser (EV-04).
 * Uses strict Base64 (64 KiB cap), rejects trailing non-zero garbage & duplicate ExecuteInstruction TLVs.
 */
export function decodeExtraAccountMetaList(base64OrBytes, { pda = null, bump = null, owner = null, hookProgramId = null } = {}) {
  const base = {
    pda,
    bump,
    exists: false,
    owner: null,
    ownerMatchesHook: false,
    dataBytes: 0,
    executeEntryFound: false,
    extraAccountCount: 0,
    staticAccountCount: 0,
    dynamicPdaCount: 0,
    externalPdaCount: 0,
    pubkeyDataCount: 0,
    writableCount: 0,
    signerCount: 0,
    staticPubkeys: [],
    decodeError: null
  };
  if (base64OrBytes == null) return base;
  let u8;
  const xr = coerceBytesCrossRealm(base64OrBytes);
  if (xr) {
    u8 = xr;
  } else if (typeof base64OrBytes === "string") {
    try {
      u8 = decodeBase64Strict(base64OrBytes, { maxBytes: 65536 });
    } catch {
      return {
        ...base,
        exists: true,
        owner,
        ownerMatchesHook: Boolean(owner && hookProgramId && owner === hookProgramId),
        decodeError: "Invalid base64"
      };
    }
  } else {
    return {
      ...base,
      exists: true,
      owner,
      ownerMatchesHook: Boolean(owner && hookProgramId && owner === hookProgramId),
      decodeError: "Invalid ExtraAccountMetaList payload type"
    };
  }
  if (u8.length > 65536) {
    return {
      ...base,
      exists: true,
      owner,
      ownerMatchesHook: Boolean(owner && hookProgramId && owner === hookProgramId),
      dataBytes: u8.length,
      decodeError: `ExtraAccountMetaList exceeds 65536B safety cap (${u8.length}B)`
    };
  }
  const out = {
    ...base,
    exists: true,
    owner,
    ownerMatchesHook: Boolean(owner && hookProgramId && owner === hookProgramId),
    dataBytes: u8.length
  };
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const isZero = (a, b) => {
    for (let i = a; i < b && i < u8.length; i++) if (u8[i] !== 0) return false;
    return true;
  };
  let offset = 0;
  const seenDiscs = new Set();
  while (offset < u8.length) {
    if (offset + 8 > u8.length) {
      if (!isZero(offset, u8.length)) out.decodeError = "Truncated trailing TLV discriminator";
      break;
    }
    if (isZero(offset, offset + 8)) {
      if (!isZero(offset + 8, u8.length)) out.decodeError = "Non-zero trailing bytes after zero TLV terminator";
      break;
    }
    if (offset + 12 > u8.length) {
      out.decodeError = "Truncated TLV header";
      break;
    }
    let discHex = "";
    let isExec = true;
    for (let k = 0; k < 8; k++) {
      const b = u8[offset + k];
      discHex += b.toString(16).padStart(2, "0");
      if (b !== EXTRA_META_EXEC_DISC[k]) isExec = false;
    }
    const tlvLen = dv.getUint32(offset + 8, true);
    const vStart = offset + 12;
    if (vStart + tlvLen > u8.length) {
      out.decodeError = "TLV entry exceeds account length";
      break;
    }
    if (seenDiscs.has(discHex)) {
      out.decodeError = isExec ? "Duplicate ExecuteInstruction TLV entry" : `Duplicate TLV discriminator 0x${discHex}`;
      break;
    }
    seenDiscs.add(discHex);
    if (isExec) {
      out.executeEntryFound = true;
      if (tlvLen < 4) {
        out.decodeError = "ExecuteInstruction TLV value too short for ListView count";
        break;
      }
      if ((tlvLen - 4) % 35 !== 0) {
        out.decodeError = `ExecuteInstruction PodSlice unaligned length (${tlvLen - 4}B not divisible by 35)`;
        break;
      }
      const count = dv.getUint32(vStart, true);
      const maxFit = Math.floor((tlvLen - 4) / 35);
      if (count > maxFit) {
        out.decodeError = `ExtraAccountMeta count ${count} exceeds TLV capacity (${maxFit})`;
        break;
      }
      for (let i = 0; i < count; i++) {
        const eo = vStart + 4 + i * 35;
        const disc = u8[eo];
        const rawSigner = u8[eo + 33];
        const rawWritable = u8[eo + 34];
        if ((rawSigner !== 0 && rawSigner !== 1) || (rawWritable !== 0 && rawWritable !== 1)) {
          out.decodeError = `Invalid PodBool (signer=${rawSigner}, writable=${rawWritable}) at ExtraAccountMeta index ${i}`;
          break;
        }
        const isSigner = rawSigner === 1;
        const isWritable = rawWritable === 1;
        if (disc === 0) {
          out.staticAccountCount += 1;
          out.staticPubkeys.push(encodeBase58(u8.subarray(eo + 1, eo + 33)));
        } else if (disc === 1) {
          out.dynamicPdaCount += 1;
        } else if (disc === 2) {
          out.pubkeyDataCount += 1;
        } else if (disc >= 128) {
          out.externalPdaCount += 1;
        } else {
          out.decodeError = `Unknown ExtraAccountMeta discriminator ${disc} at index ${i}`;
          break;
        }
        out.extraAccountCount += 1;
        if (isSigner) out.signerCount += 1;
        if (isWritable) out.writableCount += 1;
      }
      if (out.decodeError) break;
    }
    offset = vStart + tlvLen;
  }
  if (out.decodeError) {
    out.extraAccountCount = 0;
    out.staticAccountCount = 0;
    out.dynamicPdaCount = 0;
    out.externalPdaCount = 0;
    out.pubkeyDataCount = 0;
    out.writableCount = 0;
    out.signerCount = 0;
    out.staticPubkeys = [];
  }
  return out;
}
