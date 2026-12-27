// Pure isomorphic Solana Program & Upgrade Authority binary inspector (Node === Browser).
// Zero Buffer / node:* dependencies. Closes V160-EV-17 (Browser executable & ProgramData owner checks).

import { decodeBase58, encodeBase58, isValidSolanaAddress } from "./base58.js";
import { decodeBase64Strict, readU32LE, readU64LE } from "./bytes.js";
import { findProgramAddressSync, isOnEd25519CurveSolana } from "./ed25519-curve.js";
import { BPF_LOADER_UPGRADEABLE_PROGRAM_ID } from "./program-ids.js";

export { BPF_LOADER_UPGRADEABLE_PROGRAM_ID };
export const BPF_LOADER_2_PROGRAM_ID = "BPFLoader2111111111111111111111111111111111";
export const BPF_LOADER_1_PROGRAM_ID = "BPFLoader1111111111111111111111111111111111";
export const LOADER_V4_PROGRAM_ID = "LoaderV411111111111111111111111111111111111";
export const NATIVE_LOADER_PROGRAM_ID = "NativeLoader1111111111111111111111111111111";

const STATE_NAMES = Object.freeze({
  0: "Uninitialized",
  1: "Buffer",
  2: "Program",
  3: "ProgramData"
});

function extractAccountPayload(acct) {
  if (!acct || typeof acct !== "object") return null;
  if (acct.base64 !== undefined && acct.base64 !== null) return acct.base64;
  if (acct.bytes !== undefined && acct.bytes !== null) return acct.bytes;
  if (Array.isArray(acct.data)) return acct.data[0] ?? null;
  if (acct.data !== undefined && acct.data !== null) return acct.data;
  return null;
}

const MAX_PROGRAM_DATA_BASE64_BYTES = 10 * 1024 * 1024; // Solana max account size (10 MiB)

function toU8Safe(data, maxBytes = MAX_PROGRAM_DATA_BASE64_BYTES) {
  if (ArrayBuffer.isView(data)) {
    if (Number.isFinite(maxBytes) && data.byteLength > maxBytes) {
      return { ok: false, error: `Account payload size ${data.byteLength} exceeds max ${maxBytes}` };
    }
    return { ok: true, u8: new Uint8Array(data.buffer, data.byteOffset, data.byteLength) };
  }
  if (data instanceof ArrayBuffer || Object.prototype.toString.call(data) === "[object ArrayBuffer]") {
    if (Number.isFinite(maxBytes) && data.byteLength > maxBytes) {
      return { ok: false, error: `Account payload size ${data.byteLength} exceeds max ${maxBytes}` };
    }
    return { ok: true, u8: new Uint8Array(data) };
  }
  if (typeof data === "string") {
    try {
      return { ok: true, u8: decodeBase64Strict(data, { maxBytes }) };
    } catch (err) {
      return { ok: false, error: `Invalid Base64 account payload: ${err.message}` };
    }
  }
  return { ok: true, u8: new Uint8Array(0) };
}

export function classifyLoader(owner) {
  switch (owner) {
    case BPF_LOADER_UPGRADEABLE_PROGRAM_ID: return "bpf-loader-upgradeable";
    case BPF_LOADER_2_PROGRAM_ID: return "bpf-loader-2";
    case BPF_LOADER_1_PROGRAM_ID: return "bpf-loader-1-deprecated";
    case LOADER_V4_PROGRAM_ID: return "loader-v4";
    case NATIVE_LOADER_PROGRAM_ID: return "native-loader";
    default: return "unknown";
  }
}

export function decodeUpgradeableProgramAccount(base64OrBytes, owner) {
  const loaderType = !owner ? "bpf-loader-upgradeable" : classifyLoader(owner);
  const out = { ok: false, loaderType, state: null, tag: null, programDataAddress: null };
  if (owner && owner !== BPF_LOADER_UPGRADEABLE_PROGRAM_ID) {
    out.state = (loaderType === "bpf-loader-2" || loaderType === "bpf-loader-1-deprecated")
      ? "LegacyProgram"
      : loaderType === "loader-v4"
        ? "LoaderV4Program"
        : loaderType === "native-loader"
          ? "NativeProgram"
          : "NotAProgramLoader";
    out.error = `Account owner is ${owner}, not BPFLoaderUpgradeable`;
    return out;
  }
  const parsedU8 = toU8Safe(base64OrBytes, 131072);
  if (!parsedU8.ok) {
    out.error = parsedU8.error;
    return out;
  }
  const u8 = parsedU8.u8;
  if (u8.length < 4) {
    out.error = `Account data too short (${u8.length} bytes) for an UpgradeableLoaderState tag`;
    return out;
  }
  out.tag = readU32LE(u8, 0);
  out.state = STATE_NAMES[out.tag] || `Unknown(${out.tag})`;
  if (out.tag !== 2) {
    out.error = `Expected UpgradeableLoaderState::Program (tag 2), found ${out.state}`;
    return out;
  }
  if (u8.length !== 36) {
    out.error = `Program account invalid length (${u8.length} bytes, expected exactly 36)`;
    return out;
  }
  out.ok = true;
  out.programDataAddress = encodeBase58(u8.subarray(4, 36));
  return out;
}

export function decodeProgramDataAccount(base64OrBytes) {
  const out = {
    ok: false,
    state: null,
    tag: null,
    lastDeploySlot: null,
    hasUpgradeAuthority: null,
    upgradeAuthority: null,
    immutable: null
  };
  const parsedU8 = toU8Safe(base64OrBytes);
  if (!parsedU8.ok) {
    out.error = parsedU8.error;
    return out;
  }
  const u8 = parsedU8.u8;
  if (u8.length < 4) {
    out.error = `Account data too short (${u8.length} bytes) for an UpgradeableLoaderState tag`;
    return out;
  }
  out.tag = readU32LE(u8, 0);
  out.state = STATE_NAMES[out.tag] || `Unknown(${out.tag})`;
  if (out.tag !== 3) {
    out.error = `Expected UpgradeableLoaderState::ProgramData (tag 3), found ${out.state}`;
    return out;
  }
  if (u8.length < 13) {
    out.error = `ProgramData account truncated (${u8.length} bytes, expected >= 13)`;
    return out;
  }
  out.lastDeploySlot = Number(readU64LE(u8, 4));
  const optionTag = u8[12];
  if (optionTag === 0) {
    out.ok = true;
    out.hasUpgradeAuthority = false;
    out.immutable = true;
    return out;
  }
  if (optionTag === 1) {
    if (u8.length < 45) {
      out.error = `ProgramData declares an upgrade authority but is truncated (${u8.length} bytes, expected >= 45)`;
      return out;
    }
    out.ok = true;
    out.hasUpgradeAuthority = true;
    out.upgradeAuthority = encodeBase58(u8.subarray(13, 45));
    out.immutable = false;
    return out;
  }
  out.error = `Invalid Option<Pubkey> tag ${optionTag} for upgrade authority`;
  return out;
}

export function decodeLoaderV4Account(base64OrBytes) {
  const out = {
    ok: false,
    loaderType: "loader-v4",
    lastDeploySlot: null,
    authority: null,
    statusCode: null,
    status: null,
    immutable: null,
    isUpgradeable: null
  };
  const parsedU8 = toU8Safe(base64OrBytes);
  if (!parsedU8.ok) { out.error = parsedU8.error; return out; }
  const u8 = parsedU8.u8;
  if (u8.length < 48) {
    out.error = `LoaderV4 account truncated (${u8.length} bytes, expected >= 48)`;
    return out;
  }
  const slot = Number(readU64LE(u8, 0));
  const authority = encodeBase58(u8.subarray(8, 40));
  const statusBig = readU64LE(u8, 40);
  const statusCode = statusBig <= 2n ? Number(statusBig) : -1;
  const statusNames = { 0: "Retracted", 1: "Deployed", 2: "Finalized" };
  if (statusCode < 0) {
    out.error = `Invalid LoaderV4 status value (${statusBig.toString()})`;
    return out;
  }
  out.ok = true;
  out.lastDeploySlot = slot;
  out.authority = authority;
  out.statusCode = statusCode;
  out.status = statusNames[statusCode];
  out.immutable = statusCode === 2;
  out.isUpgradeable = statusCode !== 2;
  return out;
}

export function verifyCanonicalProgramDataPda(programId, programDataAddress) {
  if (!isValidSolanaAddress(programId) || !isValidSolanaAddress(programDataAddress)) {
    return { ok: false, expected: null };
  }
  const expected = findProgramAddressSync([decodeBase58(programId)], BPF_LOADER_UPGRADEABLE_PROGRAM_ID).address;
  return { ok: expected === programDataAddress, expected };
}

export function classifyAuthorityKind(authority) {
  if (!authority || typeof authority !== "string" || !isValidSolanaAddress(authority)) return null;
  return isOnEd25519CurveSolana(authority) ? "eoa" : "pda";
}

export async function inspectProgramCore(programId, { fetchAccount, rpcUrl, verifyProgramDataPda = false, includeAuthorityKind = false } = {}) {
  const id = String(programId ?? "").trim();
  if (!isValidSolanaAddress(id)) {
    throw new Error(`Invalid Solana program address: "${id.slice(0, 64)}"`);
  }
  if (typeof fetchAccount !== "function") {
    throw new TypeError("inspectProgramCore requires a fetchAccount transport function");
  }
  const rpcOpts = { rpcUrl };
  const account = await fetchAccount(id, { ...rpcOpts, dataSlice: { offset: 0, length: 48 } });
  if (!account) {
    throw new Error(`Program account not found on Solana mainnet: ${id}`);
  }
  const loaderType = classifyLoader(account.owner);
  const result = {
    programId: id,
    owner: account.owner ?? null,
    executable: Boolean(account.executable),
    loaderType,
    isUpgradeable: null,
    programDataAddress: null,
    lastDeploySlot: null,
    upgradeAuthority: null,
    immutable: null
  };

  // CRITICAL (EV-17): Must check executable === true BEFORE classifying legacy loaders as immutable!
  if (!result.executable) {
    result.note = "Account is not executable — this address is not a deployed program.";
    return result;
  }

  if (loaderType === "bpf-loader-2" || loaderType === "bpf-loader-1-deprecated" || loaderType === "native-loader") {
    result.isUpgradeable = false;
    result.immutable = true;
    result.note = `Deployed with ${loaderType}; this loader has no upgrade path.`;
    return result;
  }

  if (loaderType === "loader-v4") {
    const v4 = decodeLoaderV4Account(extractAccountPayload(account));
    if (!v4.ok) {
      result.isUpgradeable = null;
      result.error = v4.error;
      return result;
    }
    result.lastDeploySlot = v4.lastDeploySlot;
    result.upgradeAuthority = v4.immutable ? null : v4.authority;
    result.upgradeAuthorityKind = result.upgradeAuthority ? (isOnEd25519CurveSolana(result.upgradeAuthority) ? "eoa" : "pda") : null;
    result.immutable = v4.immutable;
    result.isUpgradeable = v4.isUpgradeable;
    result.loaderV4Status = v4.status;
    return result;
  }

  if (loaderType !== "bpf-loader-upgradeable") {
    result.isUpgradeable = null;
    result.note = `Loader ${loaderType} (${result.owner}) is not decoded by SolScope; upgradeability unknown.`;
    return result;
  }

  const program = decodeUpgradeableProgramAccount(extractAccountPayload(account), account.owner);
  if (!program.ok) {
    result.isUpgradeable = null;
    result.error = program.error;
    return result;
  }
  // JG01: Cryptographically cross-verify canonical ProgramData PDA against RPC MITM when enabled!
  if (verifyProgramDataPda) {
    try {
      const pdaCheck = verifyCanonicalProgramDataPda(id, program.programDataAddress);
      if (!pdaCheck.ok) {
        result.programDataAddress = program.programDataAddress;
        result.isUpgradeable = null;
        result.error = `ProgramData PDA mismatch (account points to ${program.programDataAddress}, canonical PDA is ${pdaCheck.expected})`;
        return result;
      }
    } catch (err) {
      result.isUpgradeable = null;
      result.error = `ProgramData PDA derivation failed: ${err.message}`;
      return result;
    }
  }
  result.programDataAddress = program.programDataAddress;
  result.isUpgradeable = null;

  let raw = null;
  try {
    raw = await fetchAccount(program.programDataAddress, { ...rpcOpts, dataSlice: { offset: 0, length: 45 } });
    if (!raw) {
      result.error = `ProgramData account ${program.programDataAddress} not found`;
      return result;
    }
  } catch (err) {
    result.error = `ProgramData fetch failed: ${err.message}`;
    return result;
  }

  if (raw.owner !== BPF_LOADER_UPGRADEABLE_PROGRAM_ID) {
    result.error = `ProgramData account owner mismatch (${raw.owner ?? "missing"} != BPFLoaderUpgradeable)`;
    return result;
  }

  const programData = decodeProgramDataAccount(extractAccountPayload(raw));
  if (!programData.ok) {
    result.error = programData.error;
    return result;
  }
  result.lastDeploySlot = programData.lastDeploySlot;
  result.upgradeAuthority = programData.upgradeAuthority;
  if (includeAuthorityKind) {
    result.upgradeAuthorityKind = classifyAuthorityKind(programData.upgradeAuthority);
  }
  result.immutable = programData.immutable;
  result.isUpgradeable = !programData.immutable;
  return result;
}
