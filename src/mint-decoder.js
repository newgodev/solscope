// Zero-dependency raw binary decoder for Solana SPL Token (82B) and Token-2022 (165B + TLV) Mint accounts.
// Parses exact u64 supply as BigInt (zero precision loss) and decodes Token-2022 TLV extensions directly
// from on-chain base64 bytes.

import { encodeBase58 } from "./base58.js";
import { addCommas, formatTokenAmount } from "./bigint-math.js";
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
  27: "PausableAccount"
};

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
    switch (typeId) {
      case 1: { // TransferFeeConfig (108 bytes)
        if (payload.length >= 108) {
          const transferFeeConfigAuthority = readOptionalPubkey32(payload, 0);
          const withdrawWithheldAuthority = readOptionalPubkey32(payload, 32);
          const withheldAmount = payload.readBigUInt64LE(64);
          const olderEpoch = payload.readBigUInt64LE(72);
          const olderMaxFee = payload.readBigUInt64LE(80);
          const olderBps = payload.readUInt16LE(88);
          const newerEpoch = payload.readBigUInt64LE(90);
          const newerMaxFee = payload.readBigUInt64LE(98);
          const newerBps = payload.readUInt16LE(106);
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
        }
        break;
      }
      case 3: { // MintCloseAuthority (32 bytes)
        if (payload.length >= 32) {
          base.data = { closeAuthority: readOptionalPubkey32(payload, 0) };
        }
        break;
      }
      case 4: { // ConfidentialTransferMint (65 bytes)
        if (payload.length >= 65) {
          base.data = {
            authority: readOptionalPubkey32(payload, 0),
            autoApproveNewAccounts: payload.readUInt8(32) === 1,
            auditorElgamalPubkey: readOptionalPubkey32(payload, 33)
          };
        }
        break;
      }
      case 6: { // DefaultAccountState (1 byte)
        if (payload.length >= 1) {
          const states = ["Uninitialized", "Initialized", "Frozen"];
          const code = payload.readUInt8(0);
          base.data = { state: states[code] || `Unknown(${code})` };
        }
        break;
      }
      case 9: { // NonTransferable (0 bytes)
        base.data = { nonTransferable: true };
        break;
      }
      case 10: { // InterestBearingConfig (52 bytes)
        if (payload.length >= 52) {
          // rateAuthority(32) | initializationTimestamp i64 @32 | preUpdateAverageRate i16 @40 |
          // lastUpdateTimestamp i64 @42 | currentRate i16 @50
          base.data = {
            rateAuthority: readOptionalPubkey32(payload, 0),
            initializationTimestamp: payload.readBigInt64LE(32).toString(),
            preUpdateAverageRateBps: payload.readInt16LE(40),
            lastUpdateTimestamp: payload.readBigInt64LE(42).toString(),
            currentRateBps: payload.readInt16LE(50)
          };
        }
        break;
      }
      case 12: { // PermanentDelegate (32 bytes)
        if (payload.length >= 32) {
          base.data = { delegate: readOptionalPubkey32(payload, 0) };
        }
        break;
      }
      case 14: { // TransferHook (64 bytes)
        if (payload.length >= 64) {
          base.data = {
            authority: readOptionalPubkey32(payload, 0),
            programId: readOptionalPubkey32(payload, 32)
          };
        }
        break;
      }
      case 16: { // ConfidentialTransferFeeConfig (129 bytes)
        if (payload.length >= 65) {
          base.data = {
            authority: readOptionalPubkey32(payload, 0),
            harvestToMintEnabled: payload.readUInt8(64) === 1
          };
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
      case 19: { // TokenMetadata (variable Borsh layout)
        if (payload.length >= 68) {
          const updateAuthority = readOptionalPubkey32(payload, 0);
          const mint = readOptionalPubkey32(payload, 32);
          const n = readBorshString(payload, 64);
          const s = readBorshString(payload, n.nextOffset);
          const u = readBorshString(payload, s.nextOffset);
          base.data = {
            updateAuthority,
            mint,
            name: n.value,
            symbol: s.value,
            uri: u.value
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
        if (payload.length >= 56) {
          base.data = {
            authority: readOptionalPubkey32(payload, 0),
            multiplier: finiteOrNull(payload.readDoubleLE(32)),
            newMultiplierEffectiveTimestamp: payload.readBigInt64LE(40).toString(),
            newMultiplier: finiteOrNull(payload.readDoubleLE(48))
          };
        } else {
          base.data = { rawByteLength: payload.length };
        }
        break;
      }
      case 26: { // Pausable (33 bytes)
        if (payload.length >= 33) {
          base.data = {
            authority: readOptionalPubkey32(payload, 0),
            paused: payload.readUInt8(32) === 1
          };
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
export function decodeMintAccount(mintAddress, base64Data, ownerProgram) {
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

  const extensions = [];
  let accountType = null;
  if (isToken2022 && buf.length > 165) {
    accountType = buf.readUInt8(165); // 1 = Mint
    let offset = 166;
    while (offset + 4 <= buf.length) {
      const typeId = buf.readUInt16LE(offset);
      const length = buf.readUInt16LE(offset + 2);
      offset += 4;
      if (typeId === 0 && length === 0) break; // Uninitialized trailing TLV padding
      if (offset + length > buf.length) break;
      const payload = buf.subarray(offset, offset + length);
      extensions.push(decodeTlvExtension(typeId, payload));
      offset += length;
    }
  }

  const supplyExact = formatTokenAmount(supplyRaw, decimals);
  const supplyDisplay = addCommas(formatTokenAmount(supplyRaw, decimals, Math.min(decimals, 4)));

  // Extract inline Token-2022 metadata if present
  const metaExt = extensions.find((e) => e.name === "TokenMetadata");
  const transferFeeExt = extensions.find((e) => e.name === "TransferFeeConfig");
  const permanentDelegateExt = extensions.find((e) => e.name === "PermanentDelegate");
  const transferHookExt = extensions.find((e) => e.name === "TransferHook");
  const defaultStateExt = extensions.find((e) => e.name === "DefaultAccountState");
  const mintCloseExt = extensions.find((e) => e.name === "MintCloseAuthority");
  const pausableExt = extensions.find((e) => e.name === "Pausable");
  const nonTransferableExt = extensions.find((e) => e.name === "NonTransferable");
  const scaledUiExt = extensions.find((e) => e.name === "ScaledUiAmount");
  const scaledUiData = scaledUiExt?.data && "multiplier" in scaledUiExt.data ? scaledUiExt.data : null;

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
      transferFeeBps: transferFeeExt?.data?.activeBasisPoints || 0,
      hasActiveTransferFee: (transferFeeExt?.data?.activeBasisPoints || 0) > 0,
      permanentDelegate: permanentDelegateExt?.data?.delegate || null,
      transferHookProgram: transferHookExt?.data?.programId || null,
      defaultAccountState: defaultStateExt?.data?.state || null,
      mintCloseAuthority: mintCloseExt?.data?.closeAuthority || null,
      isPausable: Boolean(pausableExt),
      isPaused: Boolean(pausableExt?.data?.paused),
      isNonTransferable: Boolean(nonTransferableExt),
      scaledUiAmount: scaledUiData
        ? {
            authority: scaledUiData.authority,
            multiplier: scaledUiData.multiplier,
            newMultiplier: scaledUiData.newMultiplier,
            newMultiplierEffectiveTimestamp: scaledUiData.newMultiplierEffectiveTimestamp
          }
        : null,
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
