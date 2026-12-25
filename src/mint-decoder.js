// Zero-dependency raw binary decoder for Solana SPL Token (82B) and Token-2022 (165B + TLV) Mint accounts.
// Parses exact u64 supply as BigInt (zero precision loss) and decodes Token-2022 TLV extensions directly
// from on-chain base64 bytes.

import { encodeBase58 } from "./base58.js";
import { addCommas, formatTokenAmount } from "./bigint-math.js";
import { MAX_MINT_ACCOUNT_BYTES, MAX_MINT_TLV_EXTENSIONS } from "./risk-constants.js";
import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID, WSOL_MINT } from "./presets.js";

const ZERO_PUBKEY = "11111111111111111111111111111111";

const EXTENSION_NAMES = {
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
};

/**
 * Compute exact SPL Token-2022 transfer fee in raw base units (ceiling division capped at maxFee).
 * @param {bigint} amountBigInt
 * @param {number} bps
 * @param {bigint} maxFeeBigInt
 * @returns {bigint}
 */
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

/**
 * Evaluate a decoded Token-2022 TransferFeeConfig against an optional live Solana epoch.
 * Resolves the true epoch-active fee (fixing fee-reduction over-reporting) and detects scheduled fee hikes.
 */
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

  const newerEpochBig = BigInt(transferFeeData.newerTransferFee.epoch);
  const olderMaxBig = BigInt(transferFeeData.olderTransferFee.maximumFeeRaw);
  const newerMaxBig = BigInt(transferFeeData.newerTransferFee.maximumFeeRaw);
  const olderBps = transferFeeData.olderTransferFee.transferFeeBasisPoints;
  const newerBps = transferFeeData.newerTransferFee.transferFeeBasisPoints;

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

function readOptionalPubkey32(buf, offset) {
  const key = encodeBase58(buf.subarray(offset, offset + 32));
  return key === ZERO_PUBKEY ? null : key;
}

function hasNonZeroByte(buf, start, end) {
  for (let i = start; i < end && i < buf.length; i++) {
    if (buf[i] !== 0) return true;
  }
  return false;
}

// JSON.stringify turns NaN/Infinity into null silently; make that explicit and predictable.
function finiteOrNull(n) {
  return Number.isFinite(n) ? n : null;
}

function readCOptionPubkey(buf, offset) {
  const tag = buf.readUInt32LE(offset);
  if (tag === 0) return null;
  if (tag === 1) return encodeBase58(buf.subarray(offset + 4, offset + 36));
  throw new Error(`Invalid COption tag ${tag} at offset ${offset}`);
}

function readBorshString(buf, offset) {
  if (offset + 4 > buf.length) return { value: "", nextOffset: buf.length };
  const len = buf.readUInt32LE(offset);
  const start = offset + 4;
  const end = Math.min(start + len, buf.length);
  const value = buf.subarray(start, end).toString("utf8");
  return { value, nextOffset: end };
}

/**
 * Decode individual Token-2022 TLV extension payload.
 */
function decodeTlvExtension(typeId, payload) {
  const name = EXTENSION_NAMES[typeId] || `UnknownExtension(${typeId})`;
  const base = { typeId, name, byteLength: payload.length, data: {} };

  try {
    const ACCOUNT_ONLY_T22_TYPES = new Set([2, 5, 7, 8, 11, 13, 15, 17, 27]);
    if (ACCOUNT_ONLY_T22_TYPES.has(typeId)) {
      base.decodeError = `Account-only extension ${base.name} (type ${typeId}) present on Mint account`;
      base.data = { rawByteLength: payload.length, malformed: true };
      return base;
    }
    switch (typeId) {
      case 1: { // TransferFeeConfig (108 bytes canonical)
        if (payload.length === 108) {
          const transferFeeConfigAuthority = readOptionalPubkey32(payload, 0);
          const withdrawWithheldAuthority = readOptionalPubkey32(payload, 32);
          const withheldAmount = payload.readBigUInt64LE(64);
          const olderEpoch = payload.readBigUInt64LE(72);
          const olderMaxFee = payload.readBigUInt64LE(80);
          const olderBps = payload.readUInt16LE(88);
          const newerEpoch = payload.readBigUInt64LE(90);
          const newerMaxFee = payload.readBigUInt64LE(98);
          const newerBps = payload.readUInt16LE(106);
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
          base.data = { rawByteLength: payload.length, malformed: true };
        }
        break;
      }
      case 3: { // MintCloseAuthority (32 bytes)
        if (payload.length === 32) {
          base.data = { closeAuthority: readOptionalPubkey32(payload, 0) };
        } else {
          base.decodeError = `Malformed MintCloseAuthority payload (${payload.length}B != 32B)`;
          base.data = { rawByteLength: payload.length, malformed: true };
        }
        break;
      }
      case 4: { // ConfidentialTransferMint (65 bytes canonical)
        if (payload.length === 65 && (payload.readUInt8(32) === 0 || payload.readUInt8(32) === 1)) {
          const authority = readOptionalPubkey32(payload, 0);
          const autoApproveNewAccounts = payload.readUInt8(32) === 1;
          const auditorElgamalPubkey = readOptionalPubkey32(payload, 33);
          base.data = {
            authority,
            autoApproveNewAccounts,
            auditorElgamalPubkey,
            isDormant: authority === null && !autoApproveNewAccounts && auditorElgamalPubkey === null
          };
        } else {
          base.decodeError = `Malformed ConfidentialTransferMint payload (${payload.length}B)`;
          base.data = { rawByteLength: payload.length, malformed: true };
        }
        break;
      }
      case 6: { // DefaultAccountState (1 byte canonical: 0..2)
        if (payload.length === 1 && payload.readUInt8(0) <= 2) {
          const states = ["Uninitialized", "Initialized", "Frozen"];
          const code = payload.readUInt8(0);
          base.data = { state: states[code] };
        } else {
          base.decodeError = `Malformed DefaultAccountState payload (${payload.length}B)`;
          base.data = { rawByteLength: payload.length, malformed: true };
        }
        break;
      }
      case 9: { // NonTransferable (0 bytes)
        base.data = { nonTransferable: true };
        break;
      }
      case 10: { // InterestBearingConfig (52 bytes)
        if (payload.length === 52) {
          base.data = {
            rateAuthority: readOptionalPubkey32(payload, 0),
            initializationTimestamp: payload.readBigInt64LE(32).toString(),
            preUpdateAverageRateBps: payload.readInt16LE(40),
            lastUpdateTimestamp: payload.readBigInt64LE(42).toString(),
            currentRateBps: payload.readInt16LE(50)
          };
        } else {
          base.decodeError = `Malformed InterestBearingConfig payload (${payload.length}B != 52B)`;
          base.data = { rawByteLength: payload.length, malformed: true };
        }
        break;
      }
      case 12: { // PermanentDelegate (32 bytes)
        if (payload.length === 32) {
          base.data = { delegate: readOptionalPubkey32(payload, 0) };
        } else {
          base.decodeError = `Malformed PermanentDelegate payload (${payload.length}B != 32B)`;
          base.data = { rawByteLength: payload.length, malformed: true };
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
          base.data = { rawByteLength: payload.length, malformed: true };
        }
        break;
      }
      case 16: { // ConfidentialTransferFeeConfig (129 bytes canonical)
        if (payload.length >= 129 && (payload.readUInt8(64) === 0 || payload.readUInt8(64) === 1)) {
          base.data = {
            authority: readOptionalPubkey32(payload, 0),
            withdrawWithheldAuthorityElgamalPubkey: readOptionalPubkey32(payload, 32),
            harvestToMintEnabled: payload.readUInt8(64) === 1,
            hasNonZeroWithheldAmount: hasNonZeroByte(payload, 65, 129)
          };
        } else {
          base.decodeError = `Truncated ConfidentialTransferFeeConfig payload (${payload.length}B < 129B)`;
          base.data = { rawByteLength: payload.length, truncated: true };
        }
        break;
      }
      case 18: { // MetadataPointer (64 bytes)
        if (payload.length >= 64) {
          base.data = {
            authority: readOptionalPubkey32(payload, 0),
            metadataAddress: readOptionalPubkey32(payload, 32)
          };
        }
        break;
      }
      case 19: { // TokenMetadata (variable Borsh layout — R-09/R-10 bounded & sanitized)
        if (payload.length >= 68) {
          const updateAuthority = readOptionalPubkey32(payload, 0);
          const mint = readOptionalPubkey32(payload, 32);
          const n = readBorshString(payload, 64);
          const s = readBorshString(payload, n.nextOffset);
          const u = readBorshString(payload, s.nextOffset);
          const cleanMeta = (raw, max) =>
            String(raw ?? "")
              .replace(/\x1b\[[0-9;?]*[A-Za-z]/g, " ")
              .replace(/[\u0000-\u001F\u007F-\u009F\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]+/g, " ")
              .replace(/\s+/g, " ")
              .trim()
              .slice(0, max);
          const rawNameLen = String(n.value ?? "").length;
          const rawSymLen = String(s.value ?? "").length;
          const rawUriLen = String(u.value ?? "").length;
          base.data = {
            updateAuthority,
            mint,
            name: cleanMeta(n.value, 96),
            symbol: cleanMeta(s.value, 24),
            uri: cleanMeta(u.value, 256),
            metadataTruncated: rawNameLen > 96 || rawSymLen > 24 || rawUriLen > 256
          };
        }
        break;
      }
      case 20: { // GroupPointer (64 bytes)
        if (payload.length >= 64) {
          base.data = {
            authority: readOptionalPubkey32(payload, 0),
            groupAddress: readOptionalPubkey32(payload, 32)
          };
        } else {
          base.data = { rawByteLength: payload.length };
        }
        break;
      }
      case 21: { // TokenGroup (80 bytes)
        if (payload.length >= 80) {
          base.data = {
            updateAuthority: readOptionalPubkey32(payload, 0),
            mint: encodeBase58(payload.subarray(32, 64)),
            size: payload.readBigUInt64LE(64).toString(),
            maxSize: payload.readBigUInt64LE(72).toString()
          };
        } else {
          base.data = { rawByteLength: payload.length };
        }
        break;
      }
      case 22: { // GroupMemberPointer (64 bytes)
        if (payload.length >= 64) {
          base.data = {
            authority: readOptionalPubkey32(payload, 0),
            memberAddress: readOptionalPubkey32(payload, 32)
          };
        } else {
          base.data = { rawByteLength: payload.length };
        }
        break;
      }
      case 23: { // TokenGroupMember (72 bytes)
        if (payload.length >= 72) {
          base.data = {
            mint: encodeBase58(payload.subarray(0, 32)),
            group: encodeBase58(payload.subarray(32, 64)),
            memberNumber: payload.readBigUInt64LE(64).toString()
          };
        } else {
          base.data = { rawByteLength: payload.length };
        }
        break;
      }
      case 24: { // ConfidentialMintBurn (196 bytes)
        // confidentialSupply ElGamal ciphertext(64) | decryptableSupply AES ciphertext(36) @64 |
        // supplyElgamalPubkey(32) @100 | pendingBurn ElGamal ciphertext(64) @132
        if (payload.length >= 196) {
          base.data = {
            supplyElgamalPubkey: readOptionalPubkey32(payload, 100),
            hasNonZeroConfidentialSupply: hasNonZeroByte(payload, 0, 64),
            hasNonZeroPendingBurn: hasNonZeroByte(payload, 132, 196)
          };
        } else {
          base.data = { rawByteLength: payload.length };
        }
        break;
      }
      case 25: { // ScaledUiAmount (56 bytes: authority 32 | f64 | i64 | f64)
        if (payload.length === 56) {
          const mult = finiteOrNull(payload.readDoubleLE(32));
          const newMult = finiteOrNull(payload.readDoubleLE(48));
          if (mult === null || newMult === null || mult <= 0 || newMult <= 0) {
            base.decodeError = `Malformed ScaledUiAmount non-finite/non-positive multiplier (${mult}, ${newMult})`;
          }
          base.data = {
            authority: readOptionalPubkey32(payload, 0),
            multiplier: mult,
            newMultiplierEffectiveTimestamp: payload.readBigInt64LE(40).toString(),
            newMultiplier: newMult
          };
        } else {
          base.decodeError = `Malformed ScaledUiAmount payload (${payload.length}B != 56B)`;
          base.data = { rawByteLength: payload.length, malformed: true };
        }
        break;
      }
      case 26: { // Pausable (33 bytes canonical: 32B authority + 1B bool 0|1)
        if (payload.length === 33 && (payload.readUInt8(32) === 0 || payload.readUInt8(32) === 1)) {
          base.data = {
            authority: readOptionalPubkey32(payload, 0),
            paused: payload.readUInt8(32) === 1
          };
        } else {
          base.decodeError = `Malformed Pausable payload (${payload.length}B, flag=${payload.length > 32 ? payload.readUInt8(32) : "missing"})`;
          base.data = { rawByteLength: payload.length, malformed: true };
        }
        break;
      }
      case 27: { // PausableAccount is a Token-Account-only extension, NEVER valid on a Mint!
        base.decodeError = "Account-only extension PausableAccount (type 27) present on Mint account";
        base.data = { rawByteLength: payload.length, malformed: true };
        break;
      }
      case 28: { // PermissionedBurn (32 bytes canonical)
        if (payload.length === 32) {
          base.data = {
            authority: readOptionalPubkey32(payload, 0)
          };
        } else {
          base.decodeError = `Malformed PermissionedBurn payload (${payload.length}B != 32B)`;
          base.data = { rawByteLength: payload.length, malformed: true };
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

/**
 * Decode raw base64 SPL Token or Token-2022 Mint account data.
 *
 * SPL Mint Layout (82 bytes):
 *   0..4    mintAuthorityOption (u32 LE)
 *   4..36   mintAuthority (Pubkey 32B)
 *   36..44  supply (u64 LE -> BigInt)
 *   44..45  decimals (u8)
 *   45..46  isInitialized (u8 bool)
 *   46..50  freezeAuthorityOption (u32 LE)
 *   50..82  freezeAuthority (Pubkey 32B)
 *
 * Token-2022 Extensions (when byteLength > 165):
 *   82..165 padding to match Account size (165B)
 *   165     AccountType (1 = Mint, 2 = Account)
 *   166..   TLV entries: [u16 LE type][u16 LE length][bytes payload]
 *
 * @param {string} mintAddress
 * @param {string} base64Data
 * @param {string} ownerProgram
 */
export function decodeMintAccount(mintAddress, base64Data, ownerProgram, opts = {}) {
  const currentEpoch = opts?.currentEpoch ?? null;
  const buf = Buffer.from(base64Data, "base64");
  if (buf.length < 82) {
    throw new Error(`Account data too short (${buf.length} bytes) to be an SPL Mint (expected >= 82 bytes)`);
  }

  const isToken2022 = ownerProgram === TOKEN_2022_PROGRAM_ID;
  const isSplToken = ownerProgram === TOKEN_PROGRAM_ID;
  if (!isSplToken && !isToken2022) {
    throw new Error(`Account is owned by ${ownerProgram}, not SPL Token or Token-2022 program`);
  }

  const mintAuthority = readCOptionPubkey(buf, 0);
  const supplyRaw = buf.readBigUInt64LE(36);
  const decimals = buf.readUInt8(44);
  const isInitialized = buf.readUInt8(45) === 1;
  const freezeAuthority = readCOptionPubkey(buf, 46);

  if (!isInitialized) {
    throw new Error("Account bytes do not match an initialized SPL Mint layout");
  }
  const extensions = [];
  let accountType = null;
  if (isToken2022 && buf.length > 165) {
    accountType = buf.readUInt8(165); // 1 = Mint
    if (accountType !== 1) {
      extensions.push({ typeId: -2, name: "AccountType", rawLength: 1, decodeError: `Invalid Token-2022 mint accountType=${accountType} (expected 1 = Mint)` });
    } else if (buf.length > MAX_MINT_ACCOUNT_BYTES) {
      extensions.push({ typeId: -4, name: "OversizedMintAccount", rawLength: buf.length, decodeError: `Token-2022 mint account (${buf.length}B) exceeds ${MAX_MINT_ACCOUNT_BYTES}B safety cap (DoS rejected fail-closed)` });
    } else {
      let offset = 166;
      const seenTypes = new Set();
      let hitZeroPad = false;
      while (offset + 4 <= buf.length) {
        if (extensions.length >= MAX_MINT_TLV_EXTENSIONS) {
          extensions.push({ typeId: -5, name: "ExcessiveTLVExtensions", rawLength: buf.length - offset, decodeError: `Token-2022 mint exceeds ${MAX_MINT_TLV_EXTENSIONS} TLV extensions cap (DoS rejected fail-closed)` });
          offset = buf.length;
          break;
        }
        const typeId = buf.readUInt16LE(offset);
        const length = buf.readUInt16LE(offset + 2);
        offset += 4;
        if (typeId === 0 && length === 0) { hitZeroPad = true; break; }
        if (typeId === 0 && length > 0) {
          extensions.push({ typeId: 0, name: "Uninitialized", rawLength: length, decodeError: `Non-zero length (${length}B) on Uninitialized TLV type 0` });
          break;
        }
        if (offset + length > buf.length) {
          extensions.push({
            typeId,
            name: EXTENSION_NAMES[typeId] || `UnknownExtension(${typeId})`,
            rawLength: length,
            decodeError: `Truncated TLV payload (declared ${length}B, only ${buf.length - offset}B remain)`
          });
          break;
        }
        const payload = buf.subarray(offset, offset + length);
        const decoded = decodeTlvExtension(typeId, payload);
        if (seenTypes.has(typeId)) {
          decoded.decodeError = `Duplicate TLV extension typeId=${typeId} (${decoded.name}) — shadowing rejected fail-closed`;
        }
        seenTypes.add(typeId);
        extensions.push(decoded);
        offset += length;
      }
      if (!hitZeroPad && offset < buf.length) {
        let hasNonZero = false;
        for (let i = offset; i < buf.length; i++) if (buf[i] !== 0) { hasNonZero = true; break; }
        if (hasNonZero) {
          extensions.push({ typeId: -3, name: "TrailingTLV", rawLength: buf.length - offset, decodeError: `Truncated trailing TLV header (${buf.length - offset}B non-zero remainder)` });
        }
      }
    }
  }

  const supplyExact = formatTokenAmount(supplyRaw, decimals);
  const supplyDisplay = addCommas(formatTokenAmount(supplyRaw, decimals, Math.min(decimals, 4)));

  // Extract inline Token-2022 metadata & extension summaries
  const metaExt = extensions.find((e) => e.name === "TokenMetadata");
  const metaPtrExt = extensions.find((e) => e.name === "MetadataPointer");
  const transferFeeExt = extensions.find((e) => e.name === "TransferFeeConfig");
  const permanentDelegateExt = extensions.find((e) => e.name === "PermanentDelegate");
  const transferHookExt = extensions.find((e) => e.name === "TransferHook");
  const defaultStateExt = extensions.find((e) => e.name === "DefaultAccountState");
  const mintCloseExt = extensions.find((e) => e.name === "MintCloseAuthority");
  const pausableExt = extensions.find((e) => e.name === "Pausable");
  const nonTransferableExt = extensions.find((e) => e.name === "NonTransferable");
  const scaledUiExt = extensions.find((e) => e.name === "ScaledUiAmount");
  const interestExt = extensions.find((e) => e.name === "InterestBearingConfig");
  const confMintExt = extensions.find((e) => e.name === "ConfidentialTransferMint");
  const confMintBurnExt = extensions.find((e) => e.name === "ConfidentialMintBurn");
  const confFeeExt = extensions.find((e) => e.name === "ConfidentialTransferFeeConfig");
  const permBurnExt = extensions.find((e) => e.name === "PermissionedBurn");

  const scaledUiData = scaledUiExt?.data && "multiplier" in scaledUiExt.data ? scaledUiExt.data : null;
  const transferFeeSchedule = transferFeeExt?.data
    ? evaluateTransferFeeSchedule(transferFeeExt.data, currentEpoch)
    : null;
  if (currentEpoch != null && transferFeeSchedule && transferFeeExt?.data) {
    transferFeeExt.data.activeBasisPoints = transferFeeSchedule.effectiveBasisPoints;
  }
  const effectiveFeeBps = transferFeeSchedule
    ? transferFeeSchedule.effectiveBasisPoints
    : (transferFeeExt?.data?.activeBasisPoints || 0);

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
          autoApproveNewAccounts:
            typeof confMintExt?.data?.autoApproveNewAccounts === "boolean"
              ? confMintExt.data.autoApproveNewAccounts
              : null,
          auditorElgamalPubkey: confMintExt?.data?.auditorElgamalPubkey ?? null,
          hasConfidentialMintBurn: Boolean(confMintBurnExt),
          hasConfidentialTransferFee: Boolean(confFeeExt)
        }
      : null;

  const metadataPointer = metaPtrExt
    ? {
        authority: metaPtrExt.data?.authority ?? null,
        metadataAddress: metaPtrExt.data?.metadataAddress ?? null,
        isSelfContained: metaPtrExt.data?.metadataAddress === mintAddress,
        isExternal: metaPtrExt.data?.metadataAddress != null && metaPtrExt.data.metadataAddress !== mintAddress,
        mintMatchesPointer: metaExt?.data?.mint ? metaExt.data.mint === mintAddress : null
      }
    : null;

  return {
    mint: mintAddress,
    address: mintAddress, // v0.2.0 additive alias of `mint`
    programId: ownerProgram,
    tokenStandard: isToken2022 ? "Token-2022" : "SPL Token",
    isToken2022,
    isNativeWrappedSol: mintAddress === WSOL_MINT,
    accountBytes: buf.length,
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
      hasActiveTransferFee: effectiveFeeBps > 0,
      transferFeeConfigAuthority: transferFeeExt?.data?.transferFeeConfigAuthority ?? null,
      withdrawWithheldAuthority: transferFeeExt?.data?.withdrawWithheldAuthority ?? null,
      transferFeeSchedule,
      permanentDelegate: permanentDelegateExt?.data?.delegate || null,
      transferHookProgram: transferHookExt?.data?.programId || null,
      transferHookAuthority: transferHookExt?.data?.authority ?? null,
      defaultAccountState: defaultStateExt?.data?.state || null,
      mintCloseAuthority: mintCloseExt?.data?.closeAuthority || null,
      isPausable: Boolean(pausableExt && !pausableExt.decodeError),
      pausableAuthority: pausableExt && !pausableExt.decodeError ? (pausableExt.data?.authority ?? null) : null,
      isPaused: Boolean(pausableExt?.data?.paused),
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
      permissionedBurnAuthority: permBurnExt?.data?.authority ?? null,
      inlineMetadata: metaExt?.data
        ? {
            name: metaExt.data.name,
            symbol: metaExt.data.symbol,
            uri: metaExt.data.uri
          }
        : null
    }
  };
}
