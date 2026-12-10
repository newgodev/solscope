// Zero-dependency Solana program upgradeability inspector.
// Decodes BPFLoaderUpgradeable `Program` / `ProgramData` accounts straight from raw bytes
// (bincode `UpgradeableLoaderState`) to answer one question: can this program still be changed, and by whom?
//
//   UpgradeableLoaderState (u32 LE tag):
//     0 Uninitialized
//     1 Buffer      { authority: Option<Pubkey> }
//     2 Program     { programdata_address: Pubkey }                      -> 4 + 32      = 36 bytes
//     3 ProgramData { slot: u64, upgrade_authority: Option<Pubkey> }     -> 4 + 8 + 1(+32) = 13 / 45 bytes

import { encodeBase58, isValidSolanaAddress } from "./base58.js";
import { fetchAccountRaw } from "./rpc-client.js";

export const BPF_LOADER_UPGRADEABLE_PROGRAM_ID = "BPFLoaderUpgradeab1e11111111111111111111111";
export const BPF_LOADER_2_PROGRAM_ID = "BPFLoader2111111111111111111111111111111111";
export const BPF_LOADER_1_PROGRAM_ID = "BPFLoader1111111111111111111111111111111111";
export const LOADER_V4_PROGRAM_ID = "LoaderV411111111111111111111111111111111111";
export const NATIVE_LOADER_PROGRAM_ID = "NativeLoader1111111111111111111111111111111";

const LOADER_TYPES = {
  [BPF_LOADER_UPGRADEABLE_PROGRAM_ID]: "bpf-loader-upgradeable",
  [BPF_LOADER_2_PROGRAM_ID]: "bpf-loader-2",
  [BPF_LOADER_1_PROGRAM_ID]: "bpf-loader-1-deprecated",
  [LOADER_V4_PROGRAM_ID]: "loader-v4",
  [NATIVE_LOADER_PROGRAM_ID]: "native-loader"
};

const STATE_NAMES = ["Uninitialized", "Buffer", "Program", "ProgramData"];

/** Map an account owner to a stable loader label ("unknown" for anything that is not a loader). */
export function classifyLoader(owner) {
  return (typeof owner === "string" && Object.hasOwn(LOADER_TYPES, owner) && LOADER_TYPES[owner]) || "unknown";
}

function toBuffer(data) {
  if (typeof data === "string") return Buffer.from(data, "base64");
  if (data instanceof Uint8Array) return Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  return Buffer.alloc(0);
}

/**
 * Decode a program account owned by BPFLoaderUpgradeable. Never throws.
 * Pass `owner` to get a graceful answer for legacy (BPFLoader2 / BPFLoader1) and non-upgradeable accounts,
 * whose data is raw ELF rather than an `UpgradeableLoaderState`.
 *
 * @param {string | Uint8Array} base64Data
 * @param {string} [owner]
 */
export function decodeUpgradeableProgramAccount(base64Data, owner) {
  const loaderType = owner === undefined ? "bpf-loader-upgradeable" : classifyLoader(owner);
  const out = {
    ok: false,
    loaderType,
    isUpgradeableLoader: loaderType === "bpf-loader-upgradeable",
    state: null,
    tag: null,
    programDataAddress: null
  };

  if (!out.isUpgradeableLoader) {
    out.state = loaderType === "unknown" ? "NotAProgramLoader" : "LegacyProgram";
    out.error = `Account is owned by ${loaderType}, not BPFLoaderUpgradeable`;
    return out;
  }

  const buf = toBuffer(base64Data);
  if (buf.length < 4) {
    out.error = `Account data too short (${buf.length} bytes) for an UpgradeableLoaderState tag`;
    return out;
  }
  out.tag = buf.readUInt32LE(0);
  out.state = STATE_NAMES[out.tag] || `Unknown(${out.tag})`;

  if (out.tag !== 2) {
    out.error = `Expected UpgradeableLoaderState::Program (tag 2), found ${out.state}`;
    return out;
  }
  if (buf.length < 36) {
    out.error = `Program account truncated (${buf.length} bytes, expected >= 36)`;
    return out;
  }
  out.ok = true;
  out.programDataAddress = encodeBase58(buf.subarray(4, 36));
  return out;
}

/**
 * Decode a BPFLoaderUpgradeable `ProgramData` account header. Never throws.
 * @param {string | Uint8Array} base64Data
 */
export function decodeProgramDataAccount(base64Data) {
  const out = {
    ok: false,
    state: null,
    tag: null,
    lastDeploySlot: null,
    hasUpgradeAuthority: null,
    upgradeAuthority: null,
    immutable: null
  };

  const buf = toBuffer(base64Data);
  if (buf.length < 4) {
    out.error = `Account data too short (${buf.length} bytes) for an UpgradeableLoaderState tag`;
    return out;
  }
  out.tag = buf.readUInt32LE(0);
  out.state = STATE_NAMES[out.tag] || `Unknown(${out.tag})`;
  if (out.tag !== 3) {
    out.error = `Expected UpgradeableLoaderState::ProgramData (tag 3), found ${out.state}`;
    return out;
  }
  if (buf.length < 13) {
    out.error = `ProgramData account truncated (${buf.length} bytes, expected >= 13)`;
    return out;
  }

  // Slots are far below 2^53, so Number() is exact here and keeps the JSON free of BigInt.
  out.lastDeploySlot = Number(buf.readBigUInt64LE(4));
  const optionTag = buf.readUInt8(12);

  if (optionTag === 0) {
    out.ok = true;
    out.hasUpgradeAuthority = false;
    out.immutable = true;
    return out;
  }
  if (optionTag === 1) {
    if (buf.length < 45) {
      out.error = `ProgramData declares an upgrade authority but is truncated (${buf.length} bytes, expected >= 45)`;
      return out;
    }
    out.ok = true;
    out.hasUpgradeAuthority = true;
    out.upgradeAuthority = encodeBase58(buf.subarray(13, 45));
    out.immutable = false;
    return out;
  }
  out.error = `Invalid Option<Pubkey> tag ${optionTag} for upgrade authority`;
  return out;
}

/**
 * Inspect any Solana program's loader and upgrade authority.
 *
 * `isUpgradeable` is true only while an upgrade is still possible (or cannot be ruled out because the
 * ProgramData account could not be read — in that case `immutable` is null and `error` explains why).
 * `immutable` is true only when it has been positively verified on-chain.
 *
 * @param {string} programId
 * @param {{ rpcUrl?: string, fetchAccount?: (address: string, opts: object) => Promise<object | null> }} [opts]
 */
export async function inspectProgram(programId, opts = {}) {
  const id = String(programId ?? "").trim();
  if (!isValidSolanaAddress(id)) {
    throw new Error(`Invalid Solana program address: "${id.slice(0, 64)}"`);
  }
  const fetchAccount = opts.fetchAccount || fetchAccountRaw;
  const rpcOpts = { rpcUrl: opts.rpcUrl };

  const account = await fetchAccount(id, rpcOpts);
  if (!account) {
    throw new Error(`Program account not found on Solana mainnet: ${id}`);
  }

  const loaderType = classifyLoader(account.owner);
  const result = {
    programId: id,
    owner: account.owner ?? null,
    executable: Boolean(account.executable),
    loaderType,
    isUpgradeable: false,
    programDataAddress: null,
    lastDeploySlot: null,
    upgradeAuthority: null,
    immutable: null
  };

  if (!result.executable) {
    result.note = "Account is not executable — this address is not a deployed program.";
    return result;
  }

  if (loaderType === "bpf-loader-2" || loaderType === "bpf-loader-1-deprecated" || loaderType === "native-loader") {
    // Legacy loaders have no upgrade instruction: once deployed and finalized the bytecode is fixed.
    result.immutable = true;
    result.note = `Deployed with ${loaderType}; this loader has no upgrade path.`;
    return result;
  }

  if (loaderType !== "bpf-loader-upgradeable") {
    result.isUpgradeable = null;
    result.note = `Loader ${loaderType} (${result.owner}) is not decoded by SolScope; upgradeability unknown.`;
    return result;
  }

  const program = decodeUpgradeableProgramAccount(account.base64, account.owner);
  if (!program.ok) {
    result.isUpgradeable = null;
    result.error = program.error;
    return result;
  }
  result.programDataAddress = program.programDataAddress;
  result.isUpgradeable = true;

  let programData = null;
  try {
    const raw = await fetchAccount(program.programDataAddress, rpcOpts);
    if (!raw) {
      result.error = `ProgramData account ${program.programDataAddress} not found`;
      return result;
    }
    programData = decodeProgramDataAccount(raw.base64);
  } catch (err) {
    result.error = `ProgramData fetch failed: ${err.message}`;
    return result;
  }

  if (!programData.ok) {
    result.error = programData.error;
    return result;
  }
  result.lastDeploySlot = programData.lastDeploySlot;
  result.upgradeAuthority = programData.upgradeAuthority;
  result.immutable = programData.immutable;
  result.isUpgradeable = !programData.immutable;
  return result;
}
