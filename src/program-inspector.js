// Solana Program & Upgrade Authority inspector (delegates pure binary logic to src/core/program-inspector-core.js).

import { fetchAccountRaw } from "./rpc-client.js";
import {
  BPF_LOADER_1_PROGRAM_ID,
  BPF_LOADER_2_PROGRAM_ID,
  BPF_LOADER_UPGRADEABLE_PROGRAM_ID,
  LOADER_V4_PROGRAM_ID,
  NATIVE_LOADER_PROGRAM_ID,
  classifyAuthorityKind,
  classifyLoader,
  decodeLoaderV4Account,
  decodeProgramDataAccount,
  decodeUpgradeableProgramAccount,
  inspectProgramCore,
  verifyCanonicalProgramDataPda
} from "./core/program-inspector-core.js";

export {
  BPF_LOADER_UPGRADEABLE_PROGRAM_ID,
  BPF_LOADER_2_PROGRAM_ID,
  BPF_LOADER_1_PROGRAM_ID,
  LOADER_V4_PROGRAM_ID,
  NATIVE_LOADER_PROGRAM_ID,
  classifyAuthorityKind,
  classifyLoader,
  decodeLoaderV4Account,
  decodeUpgradeableProgramAccount,
  decodeProgramDataAccount,
  verifyCanonicalProgramDataPda
};

export async function inspectProgram(programId, opts = {}) {
  const baseFetch = opts.fetchAccount || ((addr, callOpts = {}) => fetchAccountRaw(addr, { ...opts, ...callOpts }));
  // TR-05: Always forward verifyProgramDataPda & includeAuthorityKind; default verifyProgramDataPda=true on live RPC paths.
  const verifyProgramDataPda = opts.verifyProgramDataPda !== undefined
    ? Boolean(opts.verifyProgramDataPda)
    : !opts.fetchAccount;
  return inspectProgramCore(programId, {
    rpcUrl: opts.rpcUrl,
    fetchAccount: baseFetch,
    verifyProgramDataPda,
    includeAuthorityKind: opts.includeAuthorityKind === true
  });
}
