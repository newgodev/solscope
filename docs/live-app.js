// SolScope v1.6.0 — Pure-Browser Zero-Backend Solana Pre-Execution Firewall + Solscan Pro L2 Hybrid
// 0 npm deps · 0 unsafe DOM sinks · Direct browser CORS Solana JSON-RPC + DexScreener + RugCheck + Jupiter Lite
// Classic-script compatible on purpose: the pure helpers above renderTradeTicket() are executed inside
// Node vm.runInNewContext by the test suites, so this file never uses module syntax or top-level Web APIs.

const PUBLIC_RPC = "https://solana-rpc.publicnode.com";
const TOKEN_2022_ID = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
const SPL_TOKEN_ID = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const SYSTEM_ID = "11111111111111111111111111111111";
const STAKE_ID = "Stake11111111111111111111111111111111111111";
const SLOTS_PER_EPOCH = 432000;
const PRESET_ALIASES = {
  USDG: "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH",
  NVDAX: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh",
  PYUSD: "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo",
  BERN: "CKfatsPMUf8SkiURsDXs7eK6GWb4Jsd6UDbs7twMCWxo",
  WHOOPZEE: "68ZWJjjnxdnLD7p9A2qrGtSjUdNQJFW29B9haqZdTXKa",
  RAY: "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R",
  BONK: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
  JITOSOL: "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn",
  GTR: "CatEvkKVmK2fsiVJZ3EzEBuCW8bmNoHKxsXvbBggdebp",
  KOLMAS: "3hZDcUFZLUUj6wyUmharAmySu5X7NhhXdddbCXvdpump",
  JUNE: "4zNvaRvz75H8GvNEzKJ1vBoAgBJd7zvC4gqpNdxjpump"
};
const REGULATED_STABLE_MINTS = new Set([
  "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH", // USDG
  "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo", // PYUSD
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", // USDC
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB"  // USDT
]);
const REGULATED_RWA_MINTS = new Set([
  "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh", // NVDAx
  "XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB", // TSLAx
  "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W", // SPYx
  "XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp", // AAPLx
  "XsCPL9dNWBMvFtTmwcCA5v3xWPSMEBCszbQdiLLq6aN"  // GOOGLx
]);
const KNOWN_LST_MINTS = new Set([
  "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn", // JitoSOL
  "mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So",  // mSOL
  "bSo13r4TkiE4KumL71LsHTPpL2euBYLFx6h9HP3piy1",  // bSOL
  "jupSoLaHXQiZZTSfEWMTRRgpnyFm8f6sZdosWBjx93v",  // jupSOL
  "5oVNBeEEQvYi1cX3ir8Dx5n1P7pdxydbGF2X4TxVusJm"  // INF
]);
const KNOWN_WALLET_LABELS = {
  "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM": "Binance Cold",
  "5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9": "Binance Hot",
  "GThUX1Atko4tqhN2NaiTazWSeFWMuiUvfFnyJyUghFMJ": "Upbit Cold",
  "8pFhUqCU7Fkxfg2DLytRDf7a9oK4XGtN92PrYwtVQc6G": "Raydium Treasury",
  "DdHDoz94o2WJmD9myRobHCwtx1bESpHTd4SSPe6VEZaz": "Raydium Vault",
  "2ojv9BAiHUrvsm9gxDe7fJSzbNZSJcxZvf8dqmWGHG8S": "Coinbase Hot",
  "H8sMJSCQxfKiFTCfDR3DUMLPwcRbM61LGFJ8N4dK3WjS": "Coinbase Cold"
};
const TX_PRESETS = {
  drainer: "AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAIFZ1IFXCCz6dh0Zlbd9zhVUH+Hq22HUj5Mdqf6NglqmesnZJe6C7hlkXK3Lt2MZuGPVhdk2chqYQo6fg95wLr524UPLW4CpHr4JNCatp3ELXDLKMv6JJ+37le50lbBJ2LvBt324ddloZPZy+FGzut5rBy0he1fWzeROoz1hX7/AKkAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHAgMCAQAjBgIBhQ8tbgKkevgk0Jq2ncQtcMsoy/okn7fuV7nSVsEnYu8EAQAkAQAAAIUPLW4CpHr4JNCatp3ELXDLKMv6JJ+37le50lbBJ2Lv",
  v0Approve: "AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAAQABBGdSBVwgs+nYdGZW3fc4VVB/h6tth1I+THan+jYJapnrJ2SXugu4ZZFyty7djGbhj1YXZNnIamEKOn4PecC6+duFDy1uAqR6+CTQmradxC1wyyjL+iSft+5XudJWwSdi7wbd9uHXZaGT2cvhRs7reawctIXtX1s3kTqM9YV+/wCpBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcBAwMBAgAJBP//////////AYUPLW4CpHr4JNCatp3ELXDLKMv6JJ+37le50lbBJ2LvAQABAQ==",
  closeSweep: "AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAEEhQ8tbgKkevgk0Jq2ncQtcMsoy/okn7fuV7nSVsEnYu9BV7BYDzHF/ORKYlgtvPnXjudZQ6CEo5OzUDaNIomTCGdSBVwgs+nYdGZW3fc4VVB/h6tth1I+THan+jYJapnrBt324ddloZPZy+FGzut5rBy0he1fWzeROoz1hX7/AKkHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwEDAwEAAgEJ",
  createDrain: "AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAEDZ1IFXCCz6dh0Zlbd9zhVUH+Hq22HUj5Mdqf6NglqmeuFDy1uAqR6+CTQmradxC1wyyjL+iSft+5XudJWwSdi7wAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcBAgIAATQAAAAAAPIFKgEAAAAAAAAAAAAAAIUPLW4CpHr4JNCatp3ELXDLKMv6JJ+37le50lbBJ2Lv",
  stakeHijack: "AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAEDZ1IFXCCz6dh0Zlbd9zhVUH+Hq22HUj5Mdqf6NglqmetBV7BYDzHF/ORKYlgtvPnXjudZQ6CEo5OzUDaNIomTCAah2BeRN1QqmDQ3vf4qerJVf1NcinhyK2ikncAAAAAABwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcBAgIBACgBAAAAhQ8tbgKkevgk0Jq2ncQtcMsoy/okn7fuV7nSVsEnYu8AAAAA",
  unknownOutflow: "AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAEEZ1IFXCCz6dh0Zlbd9zhVUH+Hq22HUj5Mdqf6NglqmeuFDy1uAqR6+CTQmradxC1wyyjL+iSft+5XudJWwSdi7wAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA0sIC21AcNkOvNtilv8YgHk6VF5uhSJZVnJwYAAAAAAHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwICAgABDAIAAAAAlDV3AAAAAAMCAAEEAQIDBA==",
  malformed: "AAAA",
  safe: "AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAIEZ1IFXCCz6dh0Zlbd9zhVUH+Hq22HUj5Mdqf6NglqmeuFDy1uAqR6+CTQmradxC1wyyjL+iSft+5XudJWwSdi7wAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABUpTWpkpIQZNJOhxYNo4fHw1td28kruB5B+oQEEFRI0HBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwICAgABDAIAAACAlpgAAAAAAAMBABtTb2xTY29wZSB2ZXJpZmllZCBzYWZlIGRlbW8=",
  splTransfer500: "AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAEFZ1IFXCCz6dh0Zlbd9zhVUH+Hq22HUj5Mdqf6NglqmetBV7BYDzHF/ORKYlgtvPnXjudZQ6CEo5OzUDaNIomTCMb6evO+2606PWXzaqvJdDGxu+TC0vbg5HymAgNFL11hhQ8tbgKkevgk0Jq2ncQtcMsoy/okn7fuV7nSVsEnYu8G3fbh12Whk9nL4UbO63msHLSF7V9bN5E6jPWFfv8AqQcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHAQQEAQIDAAoMAGXNHQAAAAAG",
  solTransfer09: "AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAEDZ1IFXCCz6dh0Zlbd9zhVUH+Hq22HUj5Mdqf6NglqmeuFDy1uAqR6+CTQmradxC1wyyjL+iSft+5XudJWwSdi7wAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcBAgIAAQwCAAAAAOmkNQAAAAA=",
  hiddenCpi: "AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAIEZ1IFXCCz6dh0Zlbd9zhVUH+Hq22HUj5Mdqf6NglqmeuFDy1uAqR6+CTQmradxC1wyyjL+iSft+5XudJWwSdi7wAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABHnVW/IxwG7udMVuzmgVB/2xst6j9I5RArHNola8E48HBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwICAgABDAIAAACAlpgAAAAAAAMCAAEK5RfLl3rjrSoBAA=="
};

const T22_NAMES = {
  1: "TransferFeeConfig", 2: "TransferFeeAmount", 3: "MintCloseAuthority",
  4: "ConfidentialTransferMint", 5: "ConfidentialTransferAccount", 6: "DefaultAccountState",
  7: "ImmutableOwner", 8: "MemoTransfer", 9: "NonTransferable", 10: "InterestBearingConfig",
  11: "CpiGuard", 12: "PermanentDelegate", 13: "NonTransferableAccount",
  14: "TransferHook", 15: "TransferHookAccount", 16: "ConfidentialTransferFeeConfig",
  17: "ConfidentialTransferFeeAmount", 18: "MetadataPointer", 19: "TokenMetadata",
  20: "GroupPointer", 21: "TokenGroup", 22: "GroupMemberPointer", 23: "TokenGroupMember",
  24: "ConfidentialMintBurn", 25: "ScaledUiAmount", 26: "Pausable", 27: "PausableAccount", 28: "PermissionedBurn"
};
const ACCOUNT_ONLY_T22 = new Set([2, 5, 7, 8, 11, 13, 15, 17, 27]);
const IGNORED_FUNDERS = new Set([
  SYSTEM_ID, SPL_TOKEN_ID, TOKEN_2022_ID,
  "5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9", "2ojv9BAiHUrvsm9gxDe7fJSzbNZSJcxZvf8dqmWGHG8S",
  "H8sMJSCQxfKiFTCfDR3DUMLPwcRbM61LGFJ8N4dK3WjS", "GJRs4FwHtemZ5ZE9x3FNvJ8TMwitKTh21yxdRPqn7npE",
  "5VCwKtCXgCJ6kit5FybXjvriW3xELsFDhYrPSqtJNmcD", "AC5RDfQFmDS1deWZos921JfqscXdByf8BKHs5ACWjtW2",
  "FWznbcNXWQuHTawe9RxvQ2LdCENssh12dsznf4RiouN5", "BmFdpraQhkiDQE6SnfG5omcA1VwzqfXrwtNYBwWTymy6",
  "2AQdpHJ2JpcEgPiATUXjQxA8QmafFegfQwSLWSprPicm",
  "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM",
  "u6PJ8DtQuPFnfmwHbGFULQ4u4EgjDiyYKjVEsynXq2w"
]);
const KNOWN_PROGRAMS = {
  [SYSTEM_ID]: { name: "System Program", trusted: true },
  [SPL_TOKEN_ID]: { name: "SPL Token Program", trusted: true },
  [TOKEN_2022_ID]: { name: "SPL Token-2022", trusted: true },
  "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL": { name: "Associated Token Program", trusted: true },
  "ComputeBudget111111111111111111111111111111": { name: "Compute Budget", trusted: true },
  [STAKE_ID]: { name: "Stake Program", trusted: true },
  "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr": { name: "SPL Memo v2", trusted: true },
  "Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo": { name: "SPL Memo v1", trusted: true },
  "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4": { name: "Jupiter v6", trusted: true },
  "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8": { name: "Raydium AMM v4", trusted: true },
  "CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK": { name: "Raydium CLMM", trusted: true },
  "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc": { name: "Orca Whirlpool", trusted: true },
  "LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo": { name: "Meteora DLMM", trusted: true }
};

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function encodeBase58(bytes) {
  if (!bytes || !bytes.length) return "";
  let zeros = 0;
  while (zeros < bytes.length && bytes[zeros] === 0) zeros++;
  if (zeros === bytes.length) return "1".repeat(zeros);
  const digits = [0];
  for (let i = zeros; i < bytes.length; i++) {
    let carry = bytes[i];
    for (let j = 0; j < digits.length; j++) { carry += digits[j] << 8; digits[j] = carry % 58; carry = (carry / 58) | 0; }
    while (carry > 0) { digits.push(carry % 58); carry = (carry / 58) | 0; }
  }
  let out = "1".repeat(zeros);
  for (let i = digits.length - 1; i >= 0; i--) out += B58[digits[i]];
  return out;
}
function b64ToBytes(b64) {
  const clean = String(b64 || "").trim().replace(/\s+/g, "");
  if (!clean || clean.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(clean)) {
    throw new Error("Invalid canonical Base64 encoding");
  }
  const bin = atob(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function bytesToB64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}
function decodeBase58(str) {
  const s = String(str || "").trim();
  if (!s) throw new Error("Empty Base58 address");
  let zeros = 0;
  while (zeros < s.length && s[zeros] === "1") zeros++;
  let num = 0n;
  for (let i = zeros; i < s.length; i++) {
    const val = B58.indexOf(s[i]);
    if (val < 0) throw new Error(`Invalid Base58 character "${s[i]}"`);
    num = num * 58n + BigInt(val);
  }
  const bytes = [];
  while (num > 0n) { bytes.push(Number(num & 0xffn)); num >>= 8n; }
  bytes.reverse();
  const out = new Uint8Array(zeros + bytes.length);
  out.set(bytes, zeros);
  return out;
}
function calcExitRoundTripPct(topPoolLiqUsd, tradeUsd, activeFeeBps = 0) {
  // v1.4.0: one exit model for browser + CLI — delegates to the exact port of src/slippage.js (25 bps LP fee).
  const m = estimateCpTrade(tradeUsd, topPoolLiqUsd, 25, Number(activeFeeBps || 0));
  return m.available ? Math.min(99.9, Math.round(m.roundTripModelBps) / 100) : null;
}
function readU16(b, o) { return b[o] | (b[o + 1] << 8); }
function readU32(b, o) { return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0; }
function readU64(b, o) { let v = 0n; for (let i = 0; i < 8; i++) v |= BigInt(b[o + i]) << BigInt(i * 8); return v; }
function readI64(b, o) { const u = readU64(b, o); return u >= (1n << 63n) ? u - (1n << 64n) : u; }
function readF64(b, o) { return new DataView(b.buffer, b.byteOffset + o, 8).getFloat64(0, true); }
function isZero32(b, o) { for (let i = 0; i < 32; i++) if (b[o + i] !== 0) return false; return true; }
function readOptPubkey(b, o) { return isZero32(b, o) ? null : encodeBase58(b.subarray(o, o + 32)); }
const ED_P = (1n << 255n) - 19n;
const ED_D = 37095705934669439343138083508754565189542113879843219016388785533085940283555n;
const ED_SQRT_M1 = 19681161376707505956807079304988542015446066515923890162744021073123829784752n;
const ED_EXP = (ED_P - 5n) / 8n;
function edModPow(base, exp, mod) {
  let res = 1n, b = ((base % mod) + mod) % mod, e = exp;
  while (e > 0n) { if ((e & 1n) === 1n) res = (res * b) % mod; b = (b * b) % mod; e >>= 1n; }
  return res;
}
function isOnEd25519CurveBrowser(b58) {
  try {
    const bytes = decodeBase58(String(b58 || ""));
    if (!bytes || bytes.length !== 32) return false;
    const sign = (bytes[31] >> 7) & 1;
    let y = 0n;
    for (let i = 31; i >= 0; i--) y = (y << 8n) | BigInt(i === 31 ? (bytes[i] & 0x7f) : bytes[i]);
    if (y >= ED_P) return false;
    const y2 = (y * y) % ED_P;
    const u = (y2 - 1n + ED_P) % ED_P;
    const v = (ED_D * y2 + 1n) % ED_P;
    const v3 = (((v * v) % ED_P) * v) % ED_P;
    const v7 = (((v3 * v3) % ED_P) * v) % ED_P;
    let x = (((u * v3) % ED_P) * edModPow((u * v7) % ED_P, ED_EXP, ED_P)) % ED_P;
    const vx2 = (((v * x) % ED_P) * x) % ED_P;
    if (vx2 === u) { /* ok */ }
    else if (vx2 === (ED_P - u) % ED_P) x = (x * ED_SQRT_M1) % ED_P;
    else return false;
    if (x === 0n && sign === 1) return false;
    return true;
  } catch { return false; }
}
function shortAddr(a) { const s = String(a || ""); return s.length > 12 ? `${s.slice(0, 6)}...${s.slice(-4)}` : s; }
function fmtUsd(n) {
  if (n === null || n === undefined || !Number.isFinite(Number(n))) return "N/A";
  const v = Number(n);
  return v >= 1e6 ? `$${(v / 1e6).toFixed(2)}M` : v >= 1e3 ? `$${(v / 1e3).toFixed(1)}K` : `$${v.toFixed(2)}`;
}
const $ = (id) => document.getElementById(id);
function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined) continue;
    if (k === "class") el.className = v; else el.setAttribute(k, String(v));
  }
  for (const ch of children.flat()) {
    if (ch === null || ch === undefined || ch === false) continue;
    el.appendChild(typeof ch === "string" || typeof ch === "number" ? document.createTextNode(String(ch)) : ch);
  }
  return el;
}

async function rpcCall(method, params, signal) {
  const res = await fetch(PUBLIC_RPC, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    signal
  });
  if (res.status === 429) throw new Error("Public Solana RPC rate-limited (HTTP 429) — wait a few seconds and retry");
  if (!res.ok) throw new Error(`Solana RPC HTTP ${res.status}`);
  const ct = (res.headers.get("content-type") || "").toLowerCase();
  if (!ct.includes("application/json")) throw new Error("Solana RPC returned non-JSON response (upstream throttle)");
  const j = await res.json();
  if (j.error) throw new Error(j.error.message || "RPC error");
  return j.result;
}

function decodeMintBinary(bytes, ownerProgram, currentEpoch = null) {
  if (ownerProgram && ownerProgram !== SPL_TOKEN_ID && ownerProgram !== TOKEN_2022_ID) {
    throw new Error(`Not an SPL/Token-2022 mint (account owner: ${shortAddr(ownerProgram)})`);
  }
  if (bytes.length < 82) throw new Error(`Account too small (${bytes.length}B < 82B mint)`);
  const mintAuthorityOpt = readU32(bytes, 0);
  const freezeAuthorityOpt = readU32(bytes, 46);
  const isInitialized = bytes[45];
  if ((mintAuthorityOpt !== 0 && mintAuthorityOpt !== 1) || (freezeAuthorityOpt !== 0 && freezeAuthorityOpt !== 1) || isInitialized !== 1) {
    throw new Error("Account bytes do not match an initialized SPL Mint layout");
  }
  const mintAuthority = mintAuthorityOpt === 1 ? encodeBase58(bytes.subarray(4, 36)) : null;
  const supplyRaw = readU64(bytes, 36);
  const decimals = bytes[44];
  const freezeAuthority = freezeAuthorityOpt === 1 ? encodeBase58(bytes.subarray(50, 82)) : null;
  const isToken2022 = ownerProgram === TOKEN_2022_ID;
  const extensions = [];
  let transferFeeBps = 0;
  const nowSec = Math.floor(Date.now() / 1000);
  const MAX_MINT_ACCOUNT_BYTES = 8192;
  const MAX_MINT_TLV_EXTENSIONS = 32;
  if (isToken2022 && bytes.length > 166 && bytes[165] === 1) {
    if (bytes.length > MAX_MINT_ACCOUNT_BYTES) {
      extensions.push({ typeId: -4, name: "OversizedMintAccount", length: bytes.length, tlvOffset: 166, decodeError: `Token-2022 mint account (${bytes.length}B) exceeds ${MAX_MINT_ACCOUNT_BYTES}B safety cap (DoS rejected fail-closed)` });
    } else {
    let pos = 166;
    const seenTypes = new Set();
    let hitZeroPad = false;
    while (pos + 4 <= bytes.length) {
      if (extensions.length >= MAX_MINT_TLV_EXTENSIONS) {
        extensions.push({ typeId: -5, name: "ExcessiveTLVExtensions", length: bytes.length - pos, tlvOffset: pos, decodeError: `Token-2022 mint exceeds ${MAX_MINT_TLV_EXTENSIONS} TLV extensions cap (DoS rejected fail-closed)` });
        pos = bytes.length;
        break;
      }
      const typeId = readU16(bytes, pos), len = readU16(bytes, pos + 2);
      pos += 4;
      if (typeId === 0 && len === 0) { hitZeroPad = true; break; }
      if (typeId === 0 && len > 0) {
        extensions.push({ typeId: 0, name: "Uninitialized", length: len, tlvOffset: pos - 4, decodeError: `Non-zero length (${len}B) on Uninitialized TLV type 0` });
        break;
      }
      if (pos + len > bytes.length) {
        extensions.push({ typeId, name: T22_NAMES[typeId] || `UnknownExtension(${typeId})`, length: len, tlvOffset: pos - 4, decodeError: "Truncated TLV extension payload" });
        break;
      }
      const name = T22_NAMES[typeId] || `UnknownExtension(${typeId})`;
      const ext = { typeId, name, length: len, tlvOffset: pos - 4 };
      if (ACCOUNT_ONLY_T22.has(typeId)) {
        ext.invalidOnMint = true;
        ext.decodeError = "Account-only extension found on Mint account";
      } else if (typeId === 1) {
        if (len === 108) {
          const configAuthority = readOptPubkey(bytes, pos);
          const withdrawAuthority = readOptPubkey(bytes, pos + 32);
          const olderEpochBig = readU64(bytes, pos + 72);
          const olderBps = readU16(bytes, pos + 88);
          const newerEpochBig = readU64(bytes, pos + 90);
          const newerBps = readU16(bytes, pos + 106);
          if (olderBps > 10000 || newerBps > 10000) {
            ext.decodeError = `Malformed TransferFeeConfig basis points (older=${olderBps}, newer=${newerBps} > 10000)`;
          }
          let effEpochBig = null;
          if (typeof currentEpoch === "bigint" && currentEpoch >= 0n) effEpochBig = currentEpoch;
          else if (typeof currentEpoch === "number" && Number.isSafeInteger(currentEpoch) && currentEpoch >= 0) effEpochBig = BigInt(currentEpoch);
          else if (typeof currentEpoch === "string" && /^\d+$/.test(currentEpoch.trim())) effEpochBig = BigInt(currentEpoch.trim());
          const activeBps = effEpochBig !== null
            ? (effEpochBig >= newerEpochBig ? newerBps : olderBps)
            : Math.max(olderBps, newerBps);
          if (!seenTypes.has(typeId)) transferFeeBps = activeBps;
          ext.feeBps = activeBps;
          ext.olderBps = olderBps;
          ext.newerBps = newerBps;
          ext.olderEpoch = olderEpochBig.toString();
          ext.newerEpoch = newerEpochBig.toString();
          const olderMaxFee = readU64(bytes, pos + 80);
          const newerMaxFee = readU64(bytes, pos + 98);
          const isFeeHike = newerBps > olderBps || (newerBps > 0 && newerBps === olderBps && newerMaxFee > olderMaxFee);
          ext.pendingIncrease = effEpochBig !== null && newerEpochBig > effEpochBig && isFeeHike;
          ext.olderMaxFeeRaw = olderMaxFee.toString();
          ext.newerMaxFeeRaw = newerMaxFee.toString();
          ext.configAuthority = configAuthority;
          ext.withdrawAuthority = withdrawAuthority;
          ext.active = activeBps > 0;
          ext.state = activeBps > 0 ? "active" : "configured";
        } else ext.decodeError = `Malformed TransferFeeConfig (${len}B != 108B)`;
      } else if (typeId === 3) {
        if (len === 32) {
          const closeAuthority = readOptPubkey(bytes, pos);
          ext.closeAuthority = closeAuthority;
          ext.active = Boolean(closeAuthority);
          ext.state = closeAuthority ? "active" : "configured";
        } else ext.decodeError = `Malformed MintCloseAuthority (${len}B != 32B)`;
      } else if (typeId === 4) {
        if (len === 65 && (bytes[pos + 32] === 0 || bytes[pos + 32] === 1)) {
          const authority = readOptPubkey(bytes, pos);
          const autoApprove = bytes[pos + 32] === 1;
          const auditor = readOptPubkey(bytes, pos + 33);
          ext.authority = authority;
          ext.autoApprove = autoApprove;
          ext.auditor = auditor;
          ext.active = Boolean(authority || auditor || autoApprove);
          ext.state = ext.active ? "active" : "dormant";
        } else ext.decodeError = `Malformed ConfidentialTransferMint (${len}B)`;
      } else if (typeId === 6) {
        if (len === 1 && bytes[pos] <= 2) {
          const states = ["Uninitialized", "Initialized", "Frozen"];
          const st = states[bytes[pos]];
          ext.accountState = st;
          ext.active = st === "Frozen";
          ext.state = st === "Frozen" ? "frozen" : "initialized";
        } else ext.decodeError = `Malformed DefaultAccountState (${len}B, state=${len >= 1 ? bytes[pos] : "empty"})`;
      } else if (typeId === 9) {
        ext.nonTransferable = true;
        ext.active = true;
        ext.state = "active";
      } else if (typeId === 10) {
        if (len === 52) {
          const rateRaw = readU16(bytes, pos + 50);
          ext.rateAuthority = readOptPubkey(bytes, pos);
          ext.currentRateBps = rateRaw >= 0x8000 ? rateRaw - 0x10000 : rateRaw;
          ext.active = true;
          ext.state = "active";
        } else ext.decodeError = `Malformed InterestBearingConfig (${len}B != 52B)`;
      } else if (typeId === 12) {
        if (len === 32) {
          const delegate = readOptPubkey(bytes, pos);
          ext.delegate = delegate;
          ext.active = Boolean(delegate);
          ext.state = delegate ? "active" : "configured";
        } else ext.decodeError = `Malformed PermanentDelegate (${len}B != 32B)`;
      } else if (typeId === 14) {
        if (len === 64) {
          const authority = readOptPubkey(bytes, pos);
          const programId = readOptPubkey(bytes, pos + 32);
          ext.authority = authority;
          ext.programId = programId;
          ext.active = Boolean(programId);
          ext.state = programId ? "active" : "configured";
        } else ext.decodeError = `Malformed TransferHook (${len}B != 64B)`;
      } else if (typeId === 16) {
        if (len >= 129 && (bytes[pos + 64] === 0 || bytes[pos + 64] === 1)) {
          const authority = readOptPubkey(bytes, pos);
          const withdrawAuth = readOptPubkey(bytes, pos + 32);
          const harvestEnabled = bytes[pos + 64] === 1;
          let withheldNonZero = false;
          for (let wi = 65; wi < Math.min(len, 129); wi++) if (bytes[pos + wi] !== 0) { withheldNonZero = true; break; }
          ext.authority = authority;
          ext.withdrawWithheldAuthorityElgamalPubkey = withdrawAuth;
          ext.harvestEnabled = harvestEnabled;
          ext.hasNonZeroWithheldAmount = withheldNonZero;
          ext.active = Boolean(authority || withdrawAuth || harvestEnabled || withheldNonZero);
          ext.state = ext.active ? "active" : "dormant";
        } else ext.decodeError = `Malformed ConfidentialTransferFeeConfig (${len}B)`;
      } else if (typeId === 25) {
        if (len === 56) {
          const authority = readOptPubkey(bytes, pos);
          const mult = readF64(bytes, pos + 32);
          const effTs = Number(readI64(bytes, pos + 40));
          const newMult = readF64(bytes, pos + 48);
          if (!Number.isFinite(mult) || !Number.isFinite(newMult) || mult <= 0 || newMult <= 0) {
            ext.decodeError = `Malformed ScaledUiAmount non-finite/non-positive multiplier (${mult}, ${newMult})`;
          }
          const newActive = effTs > 0 && nowSec >= effTs && Number.isFinite(newMult);
          const effMult = newActive ? newMult : mult;
          ext.authority = authority;
          ext.multiplier = mult;
          ext.effectiveMultiplier = effMult;
          ext.newMultiplier = newMult;
          ext.effectiveTimestamp = effTs;
          ext.pendingChange = effTs > nowSec && Number.isFinite(newMult) && newMult !== mult;
          ext.active = Boolean(authority || (Number.isFinite(effMult) && effMult !== 1) || ext.pendingChange);
          ext.state = ext.active ? "active" : "configured";
        } else ext.decodeError = `Truncated ScaledUiAmount (${len}B < 56B)`;
      } else if (typeId === 26) {
        if (len === 33 && (bytes[pos + 32] === 0 || bytes[pos + 32] === 1)) {
          const authority = readOptPubkey(bytes, pos);
          const paused = bytes[pos + 32] === 1;
          ext.authority = authority;
          ext.paused = paused;
          ext.active = paused;
          ext.state = paused ? "paused" : "configured";
        } else ext.decodeError = `Malformed Pausable payload (${len}B)`;
      } else if (typeId === 28) {
        if (len === 32) {
          const authority = readOptPubkey(bytes, pos);
          ext.authority = authority;
          ext.active = Boolean(authority);
          ext.state = authority ? "active" : "configured";
        } else ext.decodeError = `Malformed PermissionedBurn (${len}B != 32B)`;
      }
      if (seenTypes.has(typeId)) {
        ext.decodeError = `Duplicate TLV extension typeId=${typeId} (${name}) — shadowing rejected fail-closed`;
      }
      seenTypes.add(typeId);
      extensions.push(ext);
      pos += len;
    }
    if (!hitZeroPad && pos < bytes.length) {
      let hasNZ = false;
      for (let ti = pos; ti < bytes.length; ti++) if (bytes[ti] !== 0) { hasNZ = true; break; }
      if (hasNZ) extensions.push({ typeId: -3, name: "TrailingTLV", length: bytes.length - pos, tlvOffset: pos, decodeError: `Truncated trailing TLV header (${bytes.length - pos}B)` });
    }
    }
  } else if (isToken2022 && bytes.length > 165 && bytes[165] !== 1) {
    extensions.push({ typeId: -2, name: "AccountType", length: 1, tlvOffset: 165, decodeError: `Invalid Token-2022 mint accountType=${bytes[165]} (expected 1 = Mint)` });
  }
  const scale = 10n ** BigInt(decimals);
  return {
    standard: isToken2022 ? "Token-2022" : "SPL Token",
    isToken2022,
    accountBytes: bytes.length,
    decimals,
    supplyRaw: supplyRaw.toString(),
    supplyFormatted: (supplyRaw / scale).toLocaleString(),
    mintAuthority,
    freezeAuthority,
    extensions,
    transferFeeBps
  };
}

class UnionFind {
  constructor(xs) { this.p = new Map(xs.map((x) => [x, x])); }
  find(x) { let r = x; while (this.p.get(r) !== r) r = this.p.get(r); return r; }
  union(a, b) { const ra = this.find(a), rb = this.find(b); if (ra !== rb) this.p.set(ra < rb ? rb : ra, ra < rb ? ra : rb); }
}

function buildClusterGraph(holders, excluded) {
  const byOwner = new Map();
  for (const x of Array.isArray(holders) ? holders : []) {
    const wallet = x.owner || x.address;
    if (!wallet) continue;
    const prev = byOwner.get(wallet);
    const pct = Number(x.pct || 0);
    const fundedBy = x.fundedBy && !IGNORED_FUNDERS.has(x.fundedBy) ? x.fundedBy : null;
    const slot = (x.firstSeenSlot !== null && x.firstSeenSlot !== undefined && x.firstSeenSlot !== "" && Number.isFinite(Number(x.firstSeenSlot)) && Number(x.firstSeenSlot) > 0) ? Number(x.firstSeenSlot) : null;
    if (prev) {
      prev.pct = Math.round((prev.pct + pct) * 100) / 100;
      prev.fundedBy = prev.fundedBy || fundedBy;
      prev.slot = prev.slot === null ? slot : slot === null ? prev.slot : Math.min(prev.slot, slot);
      prev.label = prev.label || x.label || null;
      prev.accountCount += 1;
    } else {
      byOwner.set(wallet, {
        wallet, short: shortAddr(wallet), pct: Math.round(pct * 100) / 100,
        fundedBy, slot, label: x.label || null, accountCount: 1
      });
    }
  }
  const nodes = [...byOwner.values()].sort((a, b) => b.pct - a.pct).slice(0, 10);
  const uf = new UnionFind(nodes.map((n) => n.wallet));
  const edges = [];
  const byF = new Map();
  for (const n of nodes) if (n.fundedBy) { if (!byF.has(n.fundedBy)) byF.set(n.fundedBy, []); byF.get(n.fundedBy).push(n); }
  for (const [f, grp] of byF.entries()) if (grp.length >= 2) for (let i = 0; i < grp.length - 1; i++) { uf.union(grp[i].wallet, grp[i + 1].wallet); edges.push({ from: grp[i].wallet, to: grp[i + 1].wallet, type: "shared-funder", funder: f }); }
  const sNodes = nodes.filter((n) => n.slot !== null).sort((a, b) => a.slot - b.slot);
  for (let i = 0; i < sNodes.length; i++) for (let j = i + 1; j < sNodes.length; j++) {
    if (sNodes[j].slot - sNodes[i].slot > 30) break;
    uf.union(sNodes[i].wallet, sNodes[j].wallet);
    edges.push({ from: sNodes[i].wallet, to: sNodes[j].wallet, type: "co-buy-slot", delta: sNodes[j].slot - sNodes[i].slot });
  }
  const groups = new Map();
  for (const n of nodes) { const r = uf.find(n.wallet); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(n); }
  const actors = [...groups.values()].map((members, idx) => {
    const mset = new Set(members.map((m) => m.wallet));
    const medges = edges.filter((e) => mset.has(e.from) && mset.has(e.to));
    const slots = members.map((m) => m.slot).filter((s) => s !== null);
    return {
      actorId: `ACTOR-${idx + 1}`, walletCount: members.length,
      combinedPct: Math.round(members.reduce((s, m) => s + m.pct, 0) * 100) / 100,
      edgeTypes: [...new Set(medges.map((e) => e.type))],
      slotSpan: slots.length >= 2 ? Math.max(...slots) - Math.min(...slots) : null,
      wallets: members
    };
  }).sort((a, b) => b.combinedPct - a.combinedPct);

  const walletsWithFunder = nodes.filter((n) => n.fundedBy !== null).length;
  const walletsWithTiming = nodes.filter((n) => n.slot !== null).length;
  const minFunderPass = Math.max(2, Math.ceil(nodes.length * 0.5));
  const hasSufficientFunderCoverage = nodes.length >= 2 && walletsWithFunder >= minFunderPass;
  const clusters = actors.filter((a) => a.walletCount >= 2 && a.edgeTypes.length > 0);
  const hasTelemetry = hasSufficientFunderCoverage || clusters.length > 0;

  const rawHhi = Math.round(nodes.reduce((s, n) => s + n.pct * n.pct, 0));
  const effHhi = Math.round(actors.reduce((s, a) => s + a.combinedPct * a.combinedPct, 0));
  const hhiDelta = hasTelemetry ? Math.max(0, effHhi - rawHhi) : 0;
  const collapsePct = hasTelemetry && nodes.length ? Math.round(((nodes.length - actors.length) / nodes.length) * 1000) / 10 : 0;
  let verdict = "UNAVAILABLE", headline = `Insufficient cluster telemetry (funder ${walletsWithFunder}/${nodes.length}, timing ${walletsWithTiming}/${nodes.length} — fail-closed)`;
  if (hasTelemetry && nodes.length >= 2) {
    const top = clusters[0];
    if (top && (top.combinedPct >= 12 || collapsePct >= 35 || (top.walletCount >= 3 && top.edgeTypes.includes("shared-funder")))) {
      verdict = "CABAL_ALERT";
      headline = `${nodes.length} top wallets collapse into ${actors.length} effective group(s) (${top.walletCount} wallets = ${top.combinedPct}% supply)`;
    } else if (top) {
      verdict = "COORDINATED_OBSERVATION";
      headline = `${top.walletCount} coordinated wallets (${top.combinedPct}% supply)`;
    } else {
      verdict = "INDEPENDENT_PASS";
      headline = `${nodes.length} wallets inspected (timing ${walletsWithTiming}/${nodes.length}, funder ${walletsWithFunder}/${nodes.length}): no shared-funder or <=30-slot co-buy links detected`;
    }
  }
  // v1.4.0 evidence bounds: reason-coded unresolved wallets + an explicit upper bound on effective actors
  const unresolvedWallets = [];
  for (const x of Array.isArray(excluded) ? excluded : []) {
    if (x && x.wallet && x.reason && !unresolvedWallets.some((u) => u.wallet === x.wallet)) unresolvedWallets.push({ wallet: x.wallet, reason: x.reason });
  }
  for (const n of nodes) {
    if (n.fundedBy !== null || n.slot !== null) continue;
    if (unresolvedWallets.some((u) => u.wallet === n.wallet)) continue;
    const srcRow = (Array.isArray(holders) ? holders : []).find((x) => (x.owner || x.address) === n.wallet) || {};
    const badSlot = srcRow.firstSeenSlot !== null && srcRow.firstSeenSlot !== undefined && srcRow.firstSeenSlot !== "" && !(Number.isFinite(Number(srcRow.firstSeenSlot)) && Number(srcRow.firstSeenSlot) > 0);
    const reason = badSlot ? "invalid_timestamp" : srcRow.fundedBy && IGNORED_FUNDERS.has(srcRow.fundedBy) ? "exchange_wallet_excluded" : srcRow.probe === "deep" ? "deep_history_skipped" : srcRow.probe === "throttled" ? "public_rpc_throttled" : "no_funder_or_timing_telemetry";
    unresolvedWallets.push({ wallet: n.wallet, reason });
  }
  const effCount = hasTelemetry ? actors.length : nodes.length;
  const covPct = (c) => (nodes.length ? Math.round((c / nodes.length) * 10000) / 100 : 0);
  const fullCoverage = nodes.length > 0 && walletsWithFunder === nodes.length && walletsWithTiming === nodes.length;
  const analyzedUnresolved = unresolvedWallets.filter((u) => nodes.some((n) => n.wallet === u.wallet)).length;
  return {
    verdict, headline, hasTelemetry, analyzedWalletCount: nodes.length,
    effectiveActorCount: effCount,
    atMostEffectiveActors: effCount,
    actorBound: "at_most",
    actorBoundStatement: actorBoundStatement(effCount, analyzedUnresolved, fullCoverage),
    funderCoverage: { covered: walletsWithFunder, total: nodes.length, pct: covPct(walletsWithFunder) },
    timingCoverage: { covered: walletsWithTiming, total: nodes.length, pct: covPct(walletsWithTiming) },
    unresolvedWallets,
    walletsWithFunder, walletsWithTiming,
    collapsePct, rawHhi, effectiveHhi: hasTelemetry ? effHhi : rawHhi, hhiDelta,
    clusters: hasTelemetry ? clusters : [],
    edges: hasTelemetry ? edges : [],
    nodes
  };
}

function renderClusterSvg(clu, symbol) {
  const ns = "http://www.w3.org/2000/svg";
  const el = (tag, attrs = {}, txt = null) => { const n = document.createElementNS(ns, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v)); if (txt !== null) n.textContent = txt; return n; };
  const svg = el("svg", { viewBox: "0 0 640 240", width: "100%", height: "240" });
  svg.appendChild(el("rect", { x: 0, y: 0, width: 640, height: 240, rx: 12, fill: "#040710", stroke: "rgba(148,163,184,0.18)" }));
  const nodes = clu.nodes || [];
  if (!nodes.length) {
    svg.setAttribute("viewBox", "0 0 640 148");
    const bg = svg.firstChild; if (bg) bg.setAttribute("height", 148);
    svg.appendChild(el("rect", { x: 24, y: 20, width: 592, height: 108, rx: 10, fill: "rgba(15,23,42,0.72)", stroke: "rgba(148,163,184,0.28)", "stroke-dasharray": "4,4" }));
    svg.appendChild(el("rect", { x: 44, y: 36, width: 204, height: 22, rx: 11, fill: "rgba(245,158,11,0.16)", stroke: "rgba(245,158,11,0.45)" }));
    svg.appendChild(el("text", { x: 146, y: 51, "text-anchor": "middle", fill: "#fcd34d", "font-size": 10.5, "font-weight": 800, "font-family": "monospace" }, "FAIL-CLOSED · UNAVAILABLE"));
    svg.appendChild(el("text", { x: 44, y: 80, fill: "#e2e8f0", "font-size": 13, "font-weight": 700 }, "Per-wallet holder graph unavailable on public RPC tier."));
    svg.appendChild(el("text", { x: 44, y: 102, fill: "#94a3b8", "font-size": 11.5 }, "SolScope never fakes missing holder telemetry as safe. Run CLI with SOLSCAN_API_KEY for full funder tracing."));
    return svg;
  }
  const cx = 320, cy = 122, r = 82;
  const pos = new Map();
  const cabalW = new Set();
  for (const c of clu.clusters || []) for (const w of (c.wallets || c.members || [])) cabalW.add(w.wallet);
  for (const w of (clu.creatorLink?.directFundedHolders || [])) cabalW.add(w.wallet);
  for (const w of (clu.creatorLink?.sharedFunderHolders || [])) cabalW.add(w.wallet);
  for (const w of (clu.creatorLink?.transitiveFundedHolders || [])) cabalW.add(w.wallet);
  nodes.forEach((n, i) => {
    const ang = (Math.PI * 2 * i) / nodes.length - Math.PI / 2;
    pos.set(n.wallet, { x: cx + Math.cos(ang) * r * 1.48, y: cy + Math.sin(ang) * r * 0.96, n });
  });
  for (const e of clu.edges || []) {
    const a = pos.get(e.from), b = pos.get(e.to);
    if (!a || !b) continue;
    svg.appendChild(el("line", { x1: a.x, y1: a.y, x2: b.x, y2: b.y, stroke: e.type === "shared-funder" ? "#f43f5e" : "#f59e0b", "stroke-width": e.type === "shared-funder" ? 2.6 : 1.8, "stroke-dasharray": e.type === "co-buy-slot" ? "5,3" : "none", opacity: 0.85 }));
  }
  const sym = String(symbol || "TOKEN").slice(0, 10);
  svg.appendChild(el("circle", { cx, cy, r: 32, fill: "#0f172a", stroke: "#00d1ff", "stroke-width": 2.4 }));
  svg.appendChild(el("text", { x: cx, y: cy + 4, "text-anchor": "middle", fill: "#f8fafc", "font-size": sym.length > 7 ? 10 : 12, "font-weight": 800, "font-family": "monospace" }, sym));
  for (const [w, pt] of pos.entries()) {
    const isC = cabalW.has(w);
    const nr = Math.max(13, Math.min(24, 12 + Math.sqrt(Math.max(0.5, pt.n.pct)) * 3.1));
    svg.appendChild(el("circle", { cx: pt.x, cy: pt.y, r: nr, fill: isC ? "rgba(244,63,94,0.28)" : "rgba(20,241,149,0.20)", stroke: isC ? "#f43f5e" : "#14f195", "stroke-width": 2.1 }));
    svg.appendChild(el("text", { x: pt.x, y: pt.y + 4, "text-anchor": "middle", fill: "#f8fafc", "font-size": 10.5, "font-weight": 700, "font-family": "monospace" }, `${pt.n.pct}%`));
    svg.appendChild(el("text", { x: pt.x, y: pt.y + nr + 13, "text-anchor": "middle", fill: "#cbd5e1", "font-size": 9.5, "font-family": "monospace" }, pt.n.label ? pt.n.label.slice(0, 12) : pt.n.short));
  }
  svg.appendChild(el("circle", { cx: 22, cy: 18, r: 5, fill: "#f43f5e" }));
  svg.appendChild(el("text", { x: 32, y: 22, fill: "#cbd5e1", "font-size": 10.5 }, "Shared Funder"));
  svg.appendChild(el("line", { x1: 126, y1: 18, x2: 146, y2: 18, stroke: "#f59e0b", "stroke-width": 2, "stroke-dasharray": "4,2" }));
  svg.appendChild(el("text", { x: 152, y: 22, fill: "#cbd5e1", "font-size": 10.5 }, "<=30-Slot Co-Buy"));
  svg.appendChild(el("circle", { cx: 274, cy: 18, r: 5, fill: "#14f195" }));
  svg.appendChild(el("text", { x: 284, y: 22, fill: "#cbd5e1", "font-size": 10.5 }, clu.hasTelemetry ? "Unlinked Wallet" : "Holder (Partial Telemetry)"));
  return svg;
}

let lastTokenReport = null;

function buildSignals16(mintInfo, dex, holders, clu, mint) {
  const sig = [];
  const add = (id, state, title, detail, weight = 0) => sig.push({ id, state, title, detail, weight });
  const isKnownLst = KNOWN_LST_MINTS.has(mint);
  const isRegStable = REGULATED_STABLE_MINTS.has(mint) || REGULATED_RWA_MINTS.has(mint);
  add("mint-authority", mintInfo.mintAuthority ? "observation" : "pass", mintInfo.mintAuthority ? (isKnownLst ? "Stake-pool withdraw authority (LST)" : isRegStable ? "Mint authority active (regulated issuer)" : "Mint authority active") : "Mint authority revoked", mintInfo.mintAuthority ? (isKnownLst ? `Stake-pool authority ${shortAddr(mintInfo.mintAuthority)} mints LST against staked SOL.` : `Active signer: ${shortAddr(mintInfo.mintAuthority)}`) : "Supply is permanently fixed on-chain.", mintInfo.mintAuthority ? (isKnownLst || isRegStable ? 6 : 14) : 0);
  add("freeze-authority", mintInfo.freezeAuthority ? "observation" : "pass", mintInfo.freezeAuthority ? "Freeze authority active" : "Freeze authority revoked", mintInfo.freezeAuthority ? `Can freeze accounts: ${shortAddr(mintInfo.freezeAuthority)}` : "No account freeze capability.", mintInfo.freezeAuthority ? 12 : 0);

  const permExt = mintInfo.extensions.find((e) => e.name === "PermanentDelegate");
  const permActive = Boolean(permExt && !permExt.decodeError && (permExt.delegate !== undefined ? permExt.delegate : true));
  add("t22-permanent-delegate", permActive ? "alert" : permExt?.decodeError ? "alert" : "pass",
    permExt?.decodeError ? "PermanentDelegate malformed TLV" : permActive ? "Token-2022 PermanentDelegate ACTIVE" : permExt ? "PermanentDelegate configured (delegate = null)" : "No PermanentDelegate",
    permExt?.decodeError || (permActive ? `Delegate ${permExt.delegate ? shortAddr(permExt.delegate) : "signer"} can transfer or burn tokens from any holder without approval.` : permExt ? "Extension allocated with empty delegate; no active permanent delegate today." : "Standard holder custody."),
    permActive ? 18 : 0);

  const hookExt = mintInfo.extensions.find((e) => e.name === "TransferHook");
  const hookProgram = hookExt ? (hookExt.programId ?? null) : null;
  const hookAuth = hookExt ? (hookExt.authority ?? null) : null;
  add("t22-transfer-hook", hookProgram ? "observation" : hookExt && hookAuth ? "observation" : "pass",
    hookProgram ? "Token-2022 TransferHook ACTIVE" : hookExt ? "TransferHook configured (programId = null)" : "No TransferHook",
    hookProgram ? `Executes external CPI program ${shortAddr(hookProgram)} on every transfer.` : hookExt ? `Extension allocated with empty programId; NO external CPI executes on transfers today${hookAuth ? ` (authority ${shortAddr(hookAuth)} can assign one later)` : " (authority revoked)"}.` : "No external transfer CPI.",
    hookProgram ? 10 : hookExt && hookAuth ? 4 : 0);

  const feeExt = mintInfo.extensions.find((e) => e.name === "TransferFeeConfig");
  const activeFeeBps = feeExt ? Number(feeExt.feeBps ?? mintInfo.transferFeeBps ?? 0) : 0;
  const feeAuth = feeExt ? (feeExt.configAuthority ?? null) : null;
  const feeWeight = activeFeeBps >= 500 ? 20 : activeFeeBps >= 100 ? 12 : activeFeeBps > 0 ? 6 : (feeExt && feeAuth ? 6 : 0);
  add("t22-transfer-fee", feeExt ? (activeFeeBps > 0 ? "alert" : feeAuth ? "observation" : "pass") : "pass",
    feeExt ? (activeFeeBps > 0 ? `TransferFee ACTIVE (${activeFeeBps} bps)` : "TransferFeeConfig configured (0 bps active)") : "No Token-2022 transfer tax",
    feeExt ? (activeFeeBps > 0 ? `Protocol deducts ${activeFeeBps} bps (${(activeFeeBps / 100).toFixed(2)}%) on transfers${feeAuth ? "; config authority can update bps" : "; config authority revoked"}.` : `Current transfer fee is 0 bps (no fee deducted on transfers today${feeAuth ? `; authority ${shortAddr(feeAuth)} can raise bps in a future epoch` : "; config authority revoked"}).`) : "0% protocol transfer fee.",
    feeWeight);

  const defExt = mintInfo.extensions.find((e) => e.name === "DefaultAccountState");
  if (defExt && defExt.accountState === "Frozen") {
    add("t22-default-frozen", "alert", "DefaultAccountState = Frozen", "Newly created token accounts start frozen until thawed by freeze authority.", 15);
  }
  const ntExt = mintInfo.extensions.find((e) => e.name === "NonTransferable");
  if (ntExt) {
    add("t22-non-transferable", "alert", "Token-2022 NonTransferable (Soulbound)", "Tokens cannot be transferred or sold on secondary DEX markets.", 25);
  }
  const pausableExt = mintInfo.extensions.find((e) => e.name === "Pausable");
  if (pausableExt) {
    add("t22-pausable", pausableExt.paused || pausableExt.decodeError ? "alert" : pausableExt.authority ? "observation" : "pass",
      pausableExt.decodeError ? "Pausable malformed TLV" : pausableExt.paused ? "Token-2022 Mint PAUSED" : "Pausable configured (transfers active)",
      pausableExt.decodeError || (pausableExt.paused ? "Pausable extension is currently paused; on-chain transfers are halted." : `Mint is not paused today${pausableExt.authority ? `; authority ${shortAddr(pausableExt.authority)} can pause transfers` : "; pause authority revoked"}.`),
      pausableExt.paused ? 25 : pausableExt.authority ? 5 : 0);
  }
  const pbExt = mintInfo.extensions.find((e) => e.name === "PermissionedBurn");
  if (pbExt && pbExt.authority) {
    add("t22-permissioned-burn", "alert", "PermissionedBurn ACTIVE", `Authority ${shortAddr(pbExt.authority)} controls/permits token burns.`, 8);
  }
  const mcExt = mintInfo.extensions.find((e) => e.name === "MintCloseAuthority");
  if (mcExt && mcExt.closeAuthority) {
    add("t22-close-authority", "observation", "MintCloseAuthority active", `Authority ${shortAddr(mcExt.closeAuthority)} can close the mint when supply reaches zero.`, 4);
  }
  const scExt = mintInfo.extensions.find((e) => e.name === "ScaledUiAmount");
  if (scExt && scExt.active) {
    add("t22-scaled-ui", "observation", `ScaledUiAmount (${Number(scExt.effectiveMultiplier || 1).toFixed(4)}x)`, scExt.authority ? `Authority ${shortAddr(scExt.authority)} can re-denominate UI balances.` : "UI balance multiplier differs from 1.0x.", scExt.pendingChange ? 14 : 8);
  }
  const cfExt = mintInfo.extensions.find((e) => e.name === "ConfidentialTransferFeeConfig" || e.name === "ConfidentialTransferMint");
  if (cfExt && (cfExt.active || cfExt.decodeError)) {
    add("t22-confidential", cfExt.decodeError ? "alert" : "observation", cfExt.decodeError ? `${cfExt.name} truncated TLV` : `${cfExt.name} active`, cfExt.decodeError || "Encrypted transfer balances/fees limit transparent auditing.", 6);
  }

  const liq = dex.totalLiquidityUsd;
  add("dex-liquidity", liq === null ? "unavailable" : liq < 15000 ? "alert" : liq < 100000 ? "observation" : "pass", liq === null ? "Liquidity unavailable" : `DEX Liquidity ${fmtUsd(liq)}`, liq === null ? "No DexScreener Solana pool found." : `${dex.poolCount} Solana pool(s); 24h vol ${fmtUsd(dex.vol24hUsd)}.`, liq !== null && liq < 15000 ? 22 : liq !== null && liq < 100000 ? 8 : 0);
  const ratio = liq && dex.vol24hUsd ? dex.vol24hUsd / Math.max(1, liq) : null;
  add("wash-volume-ratio", ratio === null ? "unavailable" : ratio > 12 ? "alert" : ratio > 5 ? "observation" : "pass", ratio === null ? "Wash-volume ratio unavailable" : `24h Vol/Liq = ${ratio.toFixed(2)}x`, "Threshold: >12x flags potential wash trading.", ratio !== null && ratio > 12 ? 16 : ratio !== null && ratio > 5 ? 6 : 0);
  const dump5m = dex.sells5m !== null && dex.buys5m !== null ? (dex.sells5m > Math.max(5, dex.buys5m * 2.5)) : null;
  add("dump-5m-skew", dump5m === null ? "unavailable" : dump5m ? "alert" : "pass", dump5m === null ? "5m order flow unavailable" : dump5m ? `5m Dump Skew (${dex.sells5m}S / ${dex.buys5m}B)` : `5m Flow Balanced (${dex.buys5m}B / ${dex.sells5m}S)`, "Checks sudden sell-side dump pressure.", dump5m ? 12 : 0);
  const isPump = mint.endsWith("pump") || (dex.topDex || "").includes("pump");
  const ageHours = dex.earliestPairMs ? Math.max(0, (Date.now() - dex.earliestPairMs) / 3600000) : null;
  const isFreshPool = ageHours !== null && ageHours < 24;
  add("launchpad-origin", isPump || isFreshPool ? "observation" : "pass", isPump ? "Pump.fun Bonding-Curve Origin" : isFreshPool ? `Recently Listed Pool (${Math.max(1, Math.round(ageHours))}h old)` : "Standard / Non-Launchpad Mint", isPump ? "Fresh launchpad asset — inspect holder clusters carefully." : isFreshPool ? `Earliest Solana DEX pool is only ~${Math.max(1, Math.round(ageHours))}h old.` : "Non-launchpad deployment (>24h or unindexed launch time).", isPump ? 6 : isFreshPool ? 8 : 0);
  const top10 = clu.nodes?.length ? Math.round(clu.nodes.reduce((s, x) => s + Number(x.pct || 0), 0) * 100) / 100 : null;
  add("top10-concentration", top10 === null ? "unavailable" : top10 > 50 ? "alert" : top10 > 30 ? "observation" : "pass", top10 === null ? "Top-10 holders unavailable" : `Top Non-Pool = ${top10}%`, "Aggregated by unique owner; AMM/LP pools excluded.", top10 !== null && top10 > 50 ? 18 : top10 !== null && top10 > 30 ? 8 : 0);
  const hasSpoof = /[\u200B-\u200D\u202E\uFEFF\u2705\u2713\u2714\u2611]/.test(`${dex.name || ""} ${dex.symbol || ""}`);
  add("name-spoofing", hasSpoof ? "alert" : "pass", hasSpoof ? "Unicode/Checkmark Name Spoof" : "Clean Token Name", "Detects RTL override, zero-width & fake verification glyphs.", hasSpoof ? 18 : 0);

  const sharedC = clu.clusters.find((c) => c.edgeTypes.includes("shared-funder"));
  const creatorHit = Boolean(clu.creatorLink?.detected);
  const hasFunderCov = clu.verdict === "INDEPENDENT_PASS" && (clu.walletsWithFunder || 0) >= 2;
  add("funding-cluster", (sharedC || creatorHit) ? "alert" : hasFunderCov ? "pass" : "unavailable",
    sharedC ? `Shared SOL Funder (${sharedC.walletCount}w = ${sharedC.combinedPct}%)` : creatorHit ? `Creator-Linked Cabal (${clu.creatorLink.linkedHolderCount}w = ${clu.creatorLink.linkedPct}%)` : hasFunderCov ? `No shared funder (${clu.walletsWithFunder}/${clu.analyzedWalletCount} covered)` : `Funder telemetry unavailable (${clu.walletsWithFunder || 0}/${clu.analyzedWalletCount || 0})`,
    "Public browser RPC does not trace genesis funders across deep wallets; CLI + Solscan Pro v2 expands coverage.",
    (sharedC || creatorHit) ? 24 : 0);
  const syncC = clu.clusters.find((c) => c.edgeTypes.includes("co-buy-slot"));
  const hasTimeCov = clu.hasTelemetry && (clu.walletsWithTiming || 0) >= Math.max(2, Math.ceil((clu.analyzedWalletCount || 0) * 0.6));
  add("coordinated-co-buyers", syncC ? "alert" : hasTimeCov ? "pass" : "unavailable",
    syncC ? `Co-Buy Bundle (${syncC.walletCount}w in ${syncC.slotSpan} slots)` : hasTimeCov ? `No <=30-slot bundle (${clu.walletsWithTiming}/${clu.analyzedWalletCount} timed)` : `Co-buyer timing unavailable (${clu.walletsWithTiming || 0}/${clu.analyzedWalletCount || 0})`,
    "Checks synchronized <=30-slot wallet timing overlap.",
    syncC ? 20 : 0);
  add("cabal-collapse", clu.verdict === "CABAL_ALERT" ? "alert" : clu.verdict === "COORDINATED_OBSERVATION" ? "observation" : clu.verdict === "INDEPENDENT_PASS" ? "pass" : "unavailable",
    clu.verdict === "CABAL_ALERT" ? `Cabal Collapse (${clu.collapsePct}%, HHI +${clu.hhiDelta})` : clu.verdict === "INDEPENDENT_PASS" ? "No qualifying cluster collapse" : "Cluster collapse unavailable (fail-closed)",
    clu.headline,
    clu.verdict === "CABAL_ALERT" ? 20 : 0);
  add("solscan-pro-telemetry", "unavailable", "Solscan/Birdeye Paid Enrichment (Server-Side)", "Server-side Solscan Pro v2 & Birdeye Data cross-checks run in CLI/API/MCP (never exposed in browser).", 0);
  return sig;
}

function readCompactU16Checked(buf, off) {
  let val = 0, shift = 0, p = off;
  for (let i = 0; i < 3; i++) {
    if (p >= buf.length) throw new Error("Truncated compact-u16 length");
    const b = buf[p++];
    if (i > 0 && b === 0) throw new Error("Non-canonical compact-u16 encoding");
    if (i === 2 && ((b & 0x80) !== 0 || b > 3)) throw new Error("Invalid compact-u16 encoding (exceeds u16 range)");
    val |= (b & 0x7f) << shift;
    if ((b & 0x80) === 0) return { val, off: p };
    shift += 7;
  }
  throw new Error("Invalid compact-u16 encoding");
}

function decodeTxBrowser(bytes) {
  if (!bytes || bytes.length < 70) throw new Error(`Wire payload too short (${bytes?.length || 0}B < 70B minimum Solana transaction)`);
  let p = 0;
  const sc = readCompactU16Checked(bytes, p);
  if (sc.val < 1 || sc.val > 64 || sc.off + sc.val * 64 >= bytes.length) throw new Error(`Invalid signature section (count=${sc.val})`);
  p = sc.off + sc.val * 64;
  let version = "legacy";
  if ((bytes[p] & 0x80) !== 0) {
    const vNum = bytes[p] & 0x7f;
    version = `v${vNum}`;
    p += 1;
    if (vNum > 0) {
      return { version, unsupportedVersion: vNum, feePayer: null, accountCount: 0, altCount: 0, ixs: [], byteLength: bytes.length };
    }
  }
  if (p + 3 > bytes.length) throw new Error("Truncated message header bytes");
  const numSigners = bytes[p];
  p += 3;
  const kc = readCompactU16Checked(bytes, p);
  p = kc.off;
  if (kc.val < 1 || kc.val > 128 || p + kc.val * 32 > bytes.length) throw new Error(`Invalid static account table (count=${kc.val})`);
  if (numSigners < 1 || numSigners !== sc.val || numSigners > kc.val) throw new Error(`Invalid header.numRequiredSignatures (${numSigners}) vs sigCount (${sc.val}) / keyCount (${kc.val})`);
  const keys = [];
  for (let i = 0; i < kc.val; i++) { keys.push(encodeBase58(bytes.subarray(p, p + 32))); p += 32; }
  if (p + 32 > bytes.length) throw new Error("Truncated recent blockhash");
  p += 32;
  const ic = readCompactU16Checked(bytes, p);
  p = ic.off;
  if (ic.val === 0 || ic.val > 64) throw new Error(`Invalid instruction count (${ic.val}; expected 1..64)`);
  const ixs = [];
  for (let i = 0; i < ic.val; i++) {
    if (p >= bytes.length) throw new Error(`Truncated instruction #${i}`);
    const pidIdx = bytes[p++];
    const ac = readCompactU16Checked(bytes, p); p = ac.off;
    if (p + ac.val > bytes.length) throw new Error(`Truncated instruction #${i} account indexes`);
    const accs = Array.from(bytes.subarray(p, p + ac.val)).map((idx) => keys[idx] || `ALT_INDEX_${idx}`); p += ac.val;
    const dc = readCompactU16Checked(bytes, p); p = dc.off;
    if (p + dc.val > bytes.length) throw new Error(`Truncated instruction #${i} data`);
    const data = bytes.subarray(p, p + dc.val); p += dc.val;
    ixs.push({ index: i, programId: keys[pidIdx] || `ALT_INDEX_${pidIdx}`, accounts: accs, data });
  }
  let altCount = 0;
  if (version !== "legacy") {
    if (p >= bytes.length) throw new Error("Missing mandatory v0 addressTableLookups compact-u16 count");
    const lc = readCompactU16Checked(bytes, p);
    altCount = lc.val; p = lc.off;
    for (let i = 0; i < altCount; i++) {
      if (p + 32 > bytes.length) throw new Error("Truncated ALT address");
      p += 32;
      const w = readCompactU16Checked(bytes, p); p = w.off;
      if (p + w.val > bytes.length) throw new Error("Truncated ALT writable indexes");
      p += w.val;
      const r = readCompactU16Checked(bytes, p); p = r.off;
      if (p + r.val > bytes.length) throw new Error("Truncated ALT readonly indexes");
      p += r.val;
    }
  }
  if (p !== bytes.length) throw new Error(`Trailing garbage bytes (${bytes.length - p}B unparsed)`);
  return { version, feePayer: keys[0], accountCount: keys.length, altCount, ixs, byteLength: bytes.length, keys, numSigners };
}

const ATOKEN_ID_BR = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
const JUP6_ID_BR = "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4";
const RAY_AMM_ID_BR = "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8";
const RAY_CLMM_ID_BR = "CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK";
const ORCA_ID_BR = "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc";
const METEORA_ID_BR = "LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo";
const TRUSTED_DEX_SET_BR = new Set([JUP6_ID_BR, RAY_AMM_ID_BR, RAY_CLMM_ID_BR, ORCA_ID_BR, METEORA_ID_BR]);
const CREATE_ACCOUNT_SAFE_OWNERS_BR = new Set([SYSTEM_ID, SPL_TOKEN_ID, TOKEN_2022_ID, STAKE_ID, ATOKEN_ID_BR]);
const KNOWN_STABLE_TX_BR = new Set([
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
  "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo",
  "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH",
  "USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA",
  "9zNQRsGLjNKwCUU5Gq5LR8beUCPzQMVMqKAi3SSZh54u"
]);
const JUP_SWAP_DISCS_BR = new Set(["e517cb977ae3ad2a", "c1209b3341d69c81", "d033ef977b2bed5c", "b0d169a89a7d453e"]);
const CLMM_SWAP_DISCS_BR = new Set(["f8c69e91e17587c8", "2b04ed0b1ac91e62", "c360ed6c44a2dbe6"]);
const METEORA_SWAP_DISCS_BR = new Set(["f8c69e91e17587c8", "fa49652126cf4bb8", "38ade6d0ade49cce"]);
const LP_WITHDRAW_DISCS_BR = new Set(["a026d06f685b2c01", "3a7fbc3e4f52c460", "7b86510031446262", "5055d14818ce6e3c", "0a333d2370691855"]);
function hexSliceBr(bytes, n) {
  let out = "";
  for (let i = 0; i < Math.min(bytes.length, n); i++) out += bytes[i].toString(16).padStart(2, "0");
  return out;
}
function estimateKnownTokenUsdBr(mint, amountBig, decimals) {
  if (!mint || amountBig <= 0n) return null;
  const d = Number.isInteger(decimals) && decimals >= 0 && decimals <= 18 ? decimals : null;
  if (KNOWN_STABLE_TX_BR.has(mint)) return Number(amountBig) / (10 ** (d !== null ? d : 6));
  if (mint === "So11111111111111111111111111111111111111112") return (Number(amountBig) / (10 ** (d !== null ? d : 9))) * 150;
  return null;
}
const JUP_SHARED_DISCS_BR = new Set(["c1209b3341d69c81", "b0d169a89a7d453e"]);
const JUP_EXACT_OUT_DISCS_BR = new Set(["d033ef977b2bed5c", "b0d169a89a7d453e"]);
function isDustMinOutBr(inAmt, outAmt) {
  if (outAmt === 0n) return true;
  return inAmt >= 1_000_000n && outAmt <= 100n && (inAmt / outAmt) >= 100_000n;
}
function decodeDexInstructionBr(programId, data, accounts = [], signers = new Set()) {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(0);
  const accts = Array.isArray(accounts) ? accounts : [];
  const signerSet = signers instanceof Set ? signers : new Set(Array.isArray(signers) ? signers : []);
  const pinfo = KNOWN_PROGRAMS[programId] || { name: shortAddr(programId), trusted: false };
  const hasSigner = signerSet.size === 0 || accts.some((a) => signerSet.has(a));
  const findings = [];
  if (programId === JUP6_ID_BR) {
    const disc = bytes.length >= 8 ? hexSliceBr(bytes, 8) : "";
    const isShared = JUP_SHARED_DISCS_BR.has(disc);
    const isExactOut = JUP_EXACT_OUT_DISCS_BR.has(disc);
    const vecOff = isShared ? 9 : 8;
    const minLen = isShared ? 32 : 31;
    if (JUP_SWAP_DISCS_BR.has(disc) && bytes.length >= minLen && accts.length >= 4) {
      const vecLen = readU32(bytes, vecOff);
      const tailOff = bytes.length - 19;
      if (vecLen >= 1 && vecLen <= 16 && vecOff + 4 + vecLen * 6 <= tailOff) {
        const tailA = readU64(bytes, tailOff);
        const tailB = readU64(bytes, tailOff + 8);
        const inAmount = isExactOut ? tailB : tailA;
        const minOut = isExactOut ? tailA : tailB;
        const slippageBps = bytes[tailOff + 16] | (bytes[tailOff + 17] << 8);
        if (!hasSigner) findings.push({ id: "DRN-009", sev: "CRITICAL", pts: 60, title: "Jupiter Swap Authority Not a Signer", detail: `Decoded Jupiter v6 route lacks a transaction signer among its ${accts.length} accounts.` });
        if (inAmount >= 1_000_000_000_000_000n || isDustMinOutBr(inAmount, minOut) || slippageBps >= 5000) findings.push({ id: "DRN-010", sev: "CRITICAL", pts: 60, title: `Unbounded Jupiter Swap Slippage (in=${inAmount.toString()}, minOut=${minOut.toString()}, slippage=${slippageBps} bps)`, detail: `Jupiter v6 ${isExactOut ? "exact-out " : ""}swap specifies zero/dust minimum output, extreme input magnitude, or >=50% slippage (${slippageBps} bps).` });
        else if (slippageBps > 500) findings.push({ id: "DRN-010", sev: "HIGH", pts: 35, title: `High Jupiter Swap Slippage (${slippageBps} bps)`, detail: `Jupiter v6 swap allows ${slippageBps} bps (>5%) slippage.` });
        return { decoded: true, opaque: false, action: isExactOut ? "Jupiter::ExactOutRoute" : "Jupiter::Route", detail: `Jupiter v6 swap in=${inAmount.toString()} minOut=${minOut.toString()} slippage=${slippageBps}bps (${vecLen} hop(s))`, inAmountRaw: inAmount.toString(), minOutRaw: minOut.toString(), slippageBps, findings };
      }
    }
    findings.push({ id: "DRN-007", sev: "HIGH", pts: 35, title: `Opaque / Undecoded Trusted DEX Instruction (${pinfo.name})`, detail: `Trusted program ${pinfo.name} received undecodable or truncated payload (${bytes.length}B, ${accts.length} accts, disc=${disc || "none"}) — fail-closed.` });
    return { decoded: false, opaque: true, reason: "undecodable_jupiter_route", action: "Jupiter::OpaqueInstruction", detail: findings[0].detail, findings };
  }
  if (programId === RAY_AMM_ID_BR) {
    const op = bytes.length >= 1 ? bytes[0] : -1;
    if ((op === 9 || op === 11) && bytes.length >= 17) {
      const a1 = readU64(bytes, 1), a2 = readU64(bytes, 9);
      if (a1 >= 1_000_000_000_000_000n || isDustMinOutBr(a1, a2)) findings.push({ id: "DRN-010", sev: "CRITICAL", pts: 60, title: `Unbounded Raydium AMM v4 Swap (amount=${a1.toString()}, minOut=${a2.toString()})`, detail: `Raydium AMM v4 op=${op} sets zero/dust output floor or max-like input amount.` });
      if (accts.length < 17) {
        findings.push({ id: "DRN-007", sev: "HIGH", pts: 35, title: `Opaque / Truncated Raydium AMM v4 Account Layout (${accts.length} < 17)`, detail: `Raydium AMM v4 swap carries only ${accts.length} accounts (expected >=17) — fail-closed.` });
        return { decoded: false, opaque: true, reason: "truncated_raydium_accounts", action: "RaydiumAMM::OpaqueSwap", detail: findings[0].detail, findings };
      }
      if (!hasSigner) findings.push({ id: "DRN-009", sev: "CRITICAL", pts: 60, title: "Raydium AMM Swap Authority Not a Signer", detail: "Decoded Raydium AMM v4 swap lacks a signer account." });
      return { decoded: true, opaque: false, action: op === 9 ? "RaydiumAMM::SwapBaseIn" : "RaydiumAMM::SwapBaseOut", detail: `Raydium AMM v4 op=${op} in=${a1.toString()} minOut=${a2.toString()}`, inAmountRaw: a1.toString(), minOutRaw: a2.toString(), slippageBps: null, findings };
    }
    if (op === 4) {
      findings.push({ id: "DRN-013", sev: hasSigner ? "HIGH" : "CRITICAL", pts: hasSigner ? 35 : 60, title: "Raydium AMM LP Withdrawal", detail: `Raydium AMM v4 withdraw LP instruction (${bytes.length}B, ${accts.length} accts).` });
      return { decoded: true, opaque: false, action: "RaydiumAMM::WithdrawLP", detail: findings[0].detail, findings };
    }
    findings.push({ id: "DRN-007", sev: "HIGH", pts: 35, title: `Opaque / Undecoded Trusted DEX Instruction (${pinfo.name})`, detail: `Trusted program ${pinfo.name} received unrecognized opcode ${op} (${bytes.length}B, ${accts.length} accts) — fail-closed.` });
    return { decoded: false, opaque: true, reason: "undecodable_raydium_amm", action: "RaydiumAMM::OpaqueInstruction", detail: findings[0].detail, findings };
  }
  const disc = bytes.length >= 8 ? hexSliceBr(bytes, 8) : "";
  if (LP_WITHDRAW_DISCS_BR.has(disc)) {
    findings.push({ id: "DRN-013", sev: hasSigner ? "HIGH" : "CRITICAL", pts: hasSigner ? 35 : 60, title: `DEX Liquidity Removal / Position Close (${pinfo.name})`, detail: `${pinfo.name} liquidity withdrawal or position close (disc=${disc}).` });
    return { decoded: true, opaque: false, action: `${pinfo.name.replace(/\s+/g, "")}::WithdrawOrClosePosition`, detail: findings[0].detail, findings };
  }
  const isMeteora = programId === METEORA_ID_BR;
  const isOrcaTwoHop = disc === "c360ed6c44a2dbe6";
  const isSwapDisc = isMeteora ? METEORA_SWAP_DISCS_BR.has(disc) : isOrcaTwoHop ? programId === ORCA_ID_BR : CLMM_SWAP_DISCS_BR.has(disc);
  const minBytes = isMeteora ? 24 : isOrcaTwoHop ? 59 : 41;
  const flagOff = isOrcaTwoHop ? 24 : 40;
  if (isSwapDisc && bytes.length >= minBytes && accts.length >= (isMeteora ? 14 : 10)) {
    const badBoolFlag = !isMeteora && (bytes[flagOff] > 1 || (isOrcaTwoHop && (bytes[25] > 1 || bytes[26] > 1)));
    if (badBoolFlag) {
      findings.push({ id: "DRN-007", sev: "HIGH", pts: 35, title: `Opaque / Malformed ${pinfo.name} Swap Flag`, detail: `${pinfo.name} swap carries non-boolean direction/input flag byte (${bytes[flagOff]}) — fail-closed.` });
      return { decoded: false, opaque: true, reason: "malformed_clmm_flag", action: `${pinfo.name.replace(/\s+/g, "")}::OpaqueInstruction`, detail: findings[0].detail, findings };
    }
    const a1 = readU64(bytes, 8), a2 = readU64(bytes, 16);
    const isExactIn = isMeteora ? true : bytes[flagOff] === 1;
    const inAmt = isExactIn ? a1 : a2;
    const minOut = isExactIn ? a2 : a1;
    if (!hasSigner) findings.push({ id: "DRN-009", sev: "CRITICAL", pts: 60, title: `${pinfo.name} Swap Authority Not a Signer`, detail: `Decoded ${pinfo.name} swap lacks a transaction signer.` });
    if (inAmt >= 1_000_000_000_000_000n || isDustMinOutBr(inAmt, minOut)) findings.push({ id: "DRN-010", sev: "CRITICAL", pts: 60, title: `Unbounded ${pinfo.name} Swap (in=${inAmt.toString()}, minOut=${minOut.toString()})`, detail: `${pinfo.name} ${isExactIn ? "exact-in" : "exact-out"} swap sets zero/dust output threshold or max-like input amount.` });
    return { decoded: true, opaque: false, action: `${pinfo.name.replace(/\s+/g, "")}::Swap`, detail: `${pinfo.name} swap in=${inAmt.toString()} minOut=${minOut.toString()}`, inAmountRaw: inAmt.toString(), minOutRaw: minOut.toString(), slippageBps: null, findings };
  }
  findings.push({ id: "DRN-007", sev: "HIGH", pts: 35, title: `Opaque / Undecoded Trusted DEX Instruction (${pinfo.name})`, detail: `Trusted DEX ${pinfo.name} received undecodable or truncated payload (${bytes.length}B, ${accts.length} accts, disc=${disc || "none"}) — fail-closed.` });
  return { decoded: false, opaque: true, reason: "undecodable_dex_instruction", action: `${pinfo.name.replace(/\s+/g, "")}::OpaqueInstruction`, detail: findings[0].detail, findings };
}

function analyzeRawBase64Browser(rawB64, opts) {
  const bytes = b64ToBytes(rawB64);
  const dec = decodeTxBrowser(bytes);
  if (dec.unsupportedVersion !== undefined) {
    const findings = [{ id: "DRN-007", sev: "HIGH", pts: 35, title: `Unsupported Transaction Version (${dec.version})`, detail: "Fail-closed: transaction uses a newer wire format beyond v0." }];
    return { source: `Raw Base64 (${dec.byteLength}B)`, version: dec.version, feePayer: "unknown", accountCount: 0, altCount: 0, score: 35, verdict: "WARN", allowSign: false, findings, rows: [], decodedOutflow: null, simulation: null };
  }
  const findings = [];
  const rows = dec.ixs.map((ix) => {
    const pinfo = KNOWN_PROGRAMS[ix.programId] || { name: shortAddr(ix.programId), trusted: false };
    const findingsBefore = findings.length;
    let action = "Invoke", detail = `${pinfo.name} (${ix.data.length}B)`, flowTarget = null;
    if (ix.programId === SYSTEM_ID && ix.data.length >= 4) {
      const d = readU32(ix.data, 0);
      if (d === 0 && ix.data.length >= 52) {
        const lam = readU64(ix.data, 4);
        const sol = Number(lam) / 1e9;
        const owner = encodeBase58(ix.data.subarray(20, 52));
        action = "System::CreateAccount";
        detail = `Fund ${shortAddr(ix.accounts[1])} with ${sol.toFixed(4)} SOL (owner=${shortAddr(owner)})`;
        if (lam >= 500_000_000n) findings.push({ id: "DRN-006", sev: lam >= 2_000_000_000n ? "CRITICAL" : "HIGH", pts: lam >= 2_000_000_000n ? 60 : 35, title: `Large SOL Outflow via CreateAccount (${sol.toFixed(2)} SOL)`, detail });
        if (!CREATE_ACCOUNT_SAFE_OWNERS_BR.has(owner)) findings.push({ id: "DRN-002", sev: "HIGH", pts: 35, title: "CreateAccount Owned by Non-System/Token Program", detail: `New funded account assigned to program ${shortAddr(owner)} outside safe system/token owners.` });
      } else if (d === 1) {
        const owner = ix.data.length >= 36 ? encodeBase58(ix.data.subarray(4, 36)) : "TRUNCATED";
        flowTarget = owner;
        action = "System::Assign"; detail = `Reassign ${shortAddr(ix.accounts[0])} -> ${ix.data.length >= 36 ? shortAddr(owner) : "TRUNCATED"}`;
        findings.push({ id: "DRN-002", sev: "CRITICAL", pts: 55, title: "Wallet Ownership Hijack (System::Assign)", detail });
      } else if (d === 2 && ix.data.length >= 12) {
        const lam = readU64(ix.data, 4);
        const sol = Number(lam) / 1e9;
        const from = ix.accounts[0], to = ix.accounts[1];
        const signerSet = new Set((dec.keys || []).slice(0, dec.numSigners || 1));
        const isAltHidden = String(from || "").startsWith("ALT_INDEX_") || String(to || "").startsWith("ALT_INDEX_");
        const isCosignerDrain = Boolean(from && to && from !== to && from !== dec.feePayer && (signerSet.size === 0 || signerSet.has(from)));
        action = "System::Transfer"; detail = `Transfer ${sol.toFixed(4)} SOL -> ${shortAddr(to)}`;
        if (isAltHidden && lam > 0n) {
          findings.push({ id: "DRN-006", sev: lam >= 1000000000n ? "HIGH" : "MEDIUM", pts: lam >= 1000000000n ? 35 : 20, title: `Hidden ALT Native SOL Outflow (${sol.toFixed(2)} SOL)`, detail });
        } else if (isCosignerDrain && lam > 0n) {
          findings.push({ id: "DRN-006", sev: lam >= 1000000000n ? "HIGH" : "MEDIUM", pts: lam >= 1000000000n ? 35 : 20, title: `Co-Signer Native SOL Outflow (${sol.toFixed(2)} SOL)`, detail });
        } else if (lam >= 1000000000n && from === dec.feePayer && to !== dec.feePayer) {
          findings.push({ id: "DRN-006", sev: "MEDIUM", pts: 20, title: `Large SOL Outflow (${sol.toFixed(2)} SOL)`, detail });
        }
      } else if (d === 3 && ix.data.length >= 44) {
        action = "System::CreateAccountWithSeed"; detail = `CreateAccountWithSeed -> ${shortAddr(ix.accounts[1])}`;
        findings.push({ id: "DRN-006", sev: "HIGH", pts: 35, title: "System::CreateAccountWithSeed SOL Outflow", detail });
      } else if (d === 4) {
        action = "System::AdvanceNonceAccount"; detail = `Durable nonce advance on ${shortAddr(ix.accounts[0] || "unknown")}`;
        findings.push({ id: "DRN-002", sev: "MEDIUM", pts: 20, title: "Durable Nonce Transaction (System::AdvanceNonceAccount)", detail });
      } else if (d === 5 && ix.data.length >= 12) {
        const lam = readU64(ix.data, 4);
        const sol = Number(lam) / 1e9;
        action = "System::WithdrawNonceAccount"; detail = `Withdraw ${sol.toFixed(4)} SOL -> ${shortAddr(ix.accounts[1])}`;
        if (lam >= 100_000_000n || (lam > 0n && ix.accounts[0] && ix.accounts[0] !== dec.feePayer)) {
          findings.push({ id: "DRN-006", sev: "HIGH", pts: 35, title: `Nonce SOL Withdrawal (${sol.toFixed(2)} SOL)`, detail });
        }
      } else if (d === 6) {
        if (ix.data.length < 36) {
          action = "System::InitializeNonceAccount(Truncated)"; detail = `Truncated System::InitializeNonceAccount (${ix.data.length}B)`;
          findings.push({ id: "DRN-002", sev: "HIGH", pts: 35, title: "Truncated Nonce Account Initialization", detail });
        } else {
          const auth = encodeBase58(ix.data.subarray(4, 36));
          flowTarget = auth;
          action = "System::InitializeNonceAccount"; detail = `Initialize durable nonce -> ${shortAddr(auth)}`;
          if (auth !== dec.feePayer) findings.push({ id: "DRN-002", sev: "HIGH", pts: 35, title: "Durable Nonce Initialized to External Authority", detail });
        }
      } else if (d === 7) {
        const newAuth = ix.data.length >= 36 ? encodeBase58(ix.data.subarray(4, 36)) : "TRUNCATED";
        flowTarget = newAuth;
        action = "System::AuthorizeNonceAccount"; detail = `Reassign nonce authority -> ${ix.data.length >= 36 ? shortAddr(newAuth) : "TRUNCATED"}`;
        findings.push({ id: "DRN-002", sev: "CRITICAL", pts: 55, title: "Nonce Account Authority Hijack", detail });
      } else if (d === 9) {
        action = "System::AllocateWithSeed"; detail = `Allocate & assign ownership of ${shortAddr(ix.accounts[0])} via AllocateWithSeed`;
        findings.push({ id: "DRN-002", sev: "CRITICAL", pts: 55, title: "Wallet Ownership Hijack (System::AllocateWithSeed)", detail });
      } else if (d === 10) {
        action = "System::AssignWithSeed"; detail = `Reassign ${shortAddr(ix.accounts[0])} via AssignWithSeed`;
        findings.push({ id: "DRN-002", sev: "CRITICAL", pts: 55, title: "Wallet Ownership Hijack (System::AssignWithSeed)", detail });
      } else if (d === 11 && ix.data.length >= 12) {
        const lam = readU64(ix.data, 4);
        const sol = Number(lam) / 1e9;
        action = "System::TransferWithSeed"; detail = `TransferWithSeed ${sol.toFixed(4)} SOL`;
        if (lam >= 100_000_000n) findings.push({ id: "DRN-006", sev: "HIGH", pts: 35, title: `SOL Outflow via TransferWithSeed (${sol.toFixed(2)} SOL)`, detail });
      } else if (![0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].includes(d) || (d === 0 && ix.data.length < 52) || ((d === 2 || d === 5 || d === 11) && ix.data.length < 12) || (d === 3 && ix.data.length < 44)) {
        action = `System::Unparsed(#${d})`; detail = `Unparsed/truncated System instruction opcode ${d} (${ix.data.length}B)`;
        findings.push({ id: "DRN-006", sev: "HIGH", pts: 35, title: `Unparsed System Program Instruction (opcode ${d})`, detail });
      }
    } else if (ix.programId === SYSTEM_ID && ix.data.length < 4) {
      action = "System::TruncatedInstruction"; detail = `Truncated System Program payload (${ix.data.length}B < 4B)`;
      findings.push({ id: "DRN-006", sev: "HIGH", pts: 35, title: "Truncated System Program Instruction", detail });
    } else if ((ix.programId === SPL_TOKEN_ID || ix.programId === TOKEN_2022_ID) && ix.data.length === 0) {
      const pfx = ix.programId === TOKEN_2022_ID ? "Token2022" : "SPL";
      action = `${pfx}::EmptyInstruction`; detail = `Empty ${pfx} instruction payload (0B) — fail-closed`;
      findings.push({ id: "DRN-006", sev: "HIGH", pts: 35, title: `Empty ${pfx} Instruction Payload`, detail });
    } else if ((ix.programId === SPL_TOKEN_ID || ix.programId === TOKEN_2022_ID) && ix.data.length >= 1) {
      const op = ix.data[0], pfx = ix.programId === TOKEN_2022_ID ? "Token2022" : "SPL";
      if (op === 6 && ix.data.length >= 3) {
        const aType = ["MintTokens", "FreezeAccount", "AccountOwner", "CloseAccount"][ix.data[1]] || `Type#${ix.data[1]}`;
        const optTag = ix.data[2];
        const hasNew = optTag === 1;
        const invalidOpt = optTag !== 0 && optTag !== 1;
        const newAuth = hasNew && ix.data.length >= 35 ? encodeBase58(ix.data.subarray(3, 35)) : (invalidOpt ? "MALFORMED" : (hasNew ? "TRUNCATED" : "REVOKED"));
        flowTarget = newAuth;
        action = `${pfx}::SetAuthority`; detail = invalidOpt ? `Malformed SetAuthority(${aType}) COption tag=${optTag} — fail-closed` : `SetAuthority(${aType}) -> ${hasNew && ix.data.length >= 35 ? shortAddr(newAuth) : newAuth}`;
        if (invalidOpt) {
          findings.push({ id: "DRN-006", sev: "HIGH", pts: 35, title: `Malformed SetAuthority COption Tag (${optTag})`, detail });
        } else if (hasNew && (ix.data[1] === 2 || ix.data[1] === 3 || ix.data[1] === 8 || ix.data.length < 35)) {
          findings.push({ id: "DRN-001", sev: "CRITICAL", pts: 60, title: `Token SetAuthority (${aType})`, detail });
        } else if (hasNew) {
          findings.push({ id: "DRN-001", sev: "HIGH", pts: 35, title: `Mint/Freeze Authority Transfer (${aType})`, detail });
        }
      } else if ((op === 4 || op === 13) && ix.data.length >= 9) {
        const amt = readU64(ix.data, 1);
        const isMax = amt >= 1_000_000_000_000_000n;
        const delegate = op === 13 ? ix.accounts[2] : ix.accounts[1];
        action = op === 13 ? `${pfx}::ApproveChecked` : `${pfx}::Approve`;
        detail = `Approve delegate ${shortAddr(delegate)} (${isMax ? "UNLIMITED" : amt.toString()})`;
        findings.push({ id: "DRN-003", sev: isMax ? "CRITICAL" : "HIGH", pts: isMax ? 45 : 25, title: isMax ? "Unlimited SPL Token Delegate Approval" : "SPL Token Delegate Approval", detail });
      } else if (op === 9) {
        const dest = ix.accounts[1] || "unknown";
        const authority = ix.accounts[2] || null;
        action = `${pfx}::CloseAccount`; detail = `Close ${shortAddr(ix.accounts[0])} -> rent to ${shortAddr(dest)}`;
        const awayFromOwner = authority && dest !== authority;
        const awayFromPayer = dec.feePayer && dest !== dec.feePayer;
        if (awayFromOwner || awayFromPayer) {
          findings.push({ id: "DRN-004", sev: "HIGH", pts: 35, title: awayFromOwner && !awayFromPayer ? "Token Account Close Sweeps Rent to Fee Payer (Non-Owner)" : "Token Account Close to Third-Party Destination", detail: `Closes ${shortAddr(ix.accounts[0])} (owner ${shortAddr(authority || "unknown")}) and sweeps rent SOL to ${shortAddr(dest)}.` });
        }
      } else if ((op === 3 && ix.data.length >= 9) || (op === 12 && ix.data.length >= 10)) {
        const amt = readU64(ix.data, 1);
        const mint = op === 12 ? ix.accounts[1] || null : null;
        const decVal = op === 12 ? ix.data[9] : null;
        const dest = ix.accounts[op === 12 ? 2 : 1] || "unknown";
        const auth = ix.accounts[op === 12 ? 3 : 2] || null;
        action = op === 12 ? `${pfx}::TransferChecked` : `${pfx}::Transfer`;
        detail = `Transfer raw ${amt.toString()} from ${shortAddr(ix.accounts[0])} -> ${shortAddr(dest)}`;
        if (amt > 0n && dest !== ix.accounts[0]) {
          const isCosigner = Boolean(auth && dec.feePayer && auth !== dec.feePayer);
          const estUsd = estimateKnownTokenUsdBr(mint, amt, decVal);
          const isCritUsd = estUsd !== null && estUsd >= 1000;
          const isCritRaw = op === 3 && amt >= 10_000_000_000n;
          const sev = isCritUsd || isCritRaw ? "CRITICAL" : "MEDIUM";
          const pts = isCritUsd ? 60 : isCritRaw ? 50 : 20;
          const usdTag = estUsd !== null ? ` (~$${estUsd.toFixed(2)})` : "";
          findings.push({ id: "DRN-006", sev, pts, title: isCritUsd ? `Large Verified-Value Token Outflow${usdTag} (${action})` : isCritRaw ? `High-Magnitude Raw SPL Token Outflow (${action})` : isCosigner ? `SPL Token Outflow via Co-Signer (${action})` : `SPL Token Outflow (${action})`, detail: `Transfers raw ${amt.toString()} token units${usdTag} to ${shortAddr(dest)}${isCosigner ? ` (authority ${shortAddr(auth)})` : ""}. Verify recipient and token mint before signing.` });
        }
      } else if (ix.programId === TOKEN_2022_ID && op === 26 && ix.data.length >= 2) {
        const sub = ix.data[1];
        if (sub === 1 && ix.data.length >= 19) {
          const amt = readU64(ix.data, 2);
          const mint = ix.accounts[1] || null;
          const decVal = ix.data[10];
          const dest = ix.accounts[2] || "unknown";
          const auth = ix.accounts[3] || null;
          action = "Token2022::TransferCheckedWithFee";
          detail = `TransferCheckedWithFee raw ${amt.toString()} from ${shortAddr(ix.accounts[0])} -> ${shortAddr(dest)}`;
          if (amt > 0n && dest !== ix.accounts[0]) {
            const estUsd = estimateKnownTokenUsdBr(mint, amt, decVal);
            const isCritUsd = estUsd !== null && estUsd >= 1000;
            const usdTag = estUsd !== null ? ` (~$${estUsd.toFixed(2)})` : "";
            findings.push({ id: "DRN-006", sev: isCritUsd ? "CRITICAL" : "MEDIUM", pts: isCritUsd ? 60 : 20, title: isCritUsd ? `Large Token-2022 Fee-Bearing Outflow${usdTag}` : "Token-2022 Fee-Bearing Outflow (TransferCheckedWithFee)", detail: `Transfers raw ${amt.toString()} Token-2022 units${usdTag} to ${shortAddr(dest)}${auth ? ` (authority ${shortAddr(auth)})` : ""}. Verify recipient, mint, and transfer fee before signing.` });
          }
        } else if (sub === 2 || sub === 3) {
          action = sub === 2 ? "Token2022::WithdrawWithheldTokensFromMint" : "Token2022::WithdrawWithheldTokensFromAccounts";
          detail = `${action} -> ${shortAddr(ix.accounts[1] || "unknown")}`;
          findings.push({ id: "DRN-006", sev: "MEDIUM", pts: 20, title: `Token-2022 Withheld Fee Withdrawal (${action})`, detail });
        } else if (sub === 5) {
          action = "Token2022::SetTransferFee";
          detail = `Modify Token-2022 transfer fee on ${shortAddr(ix.accounts[0])}`;
          findings.push({ id: "DRN-001", sev: "HIGH", pts: 35, title: "Token-2022 Transfer Fee Rate Change (SetTransferFee)", detail });
        } else if (sub === 1 && ix.data.length < 19) {
          action = "Token2022::TruncatedTransferCheckedWithFee";
          const partialAmt = ix.data.length >= 10 ? readU64(ix.data, 2) : 0n;
          const partialDec = ix.data.length >= 11 ? ix.data[10] : 6;
          const estUsd = estimateKnownTokenUsdBr(ix.accounts[1] || null, partialAmt, partialDec);
          const isCrit = estUsd !== null && estUsd >= 1000;
          detail = `Truncated Token-2022 TransferCheckedWithFee (${ix.data.length}B < 19B)`;
          findings.push({ id: "DRN-006", sev: isCrit ? "CRITICAL" : "HIGH", pts: isCrit ? 60 : 35, title: isCrit ? "Large Truncated Token-2022 TransferCheckedWithFee" : "Truncated Token-2022 TransferCheckedWithFee", detail });
        } else if (sub === 0) {
          action = "Token2022::InitializeTransferFeeConfig";
          detail = `Configure Token-2022 transfer fee on ${shortAddr(ix.accounts[0])}`;
          findings.push({ id: "DRN-001", sev: "HIGH", pts: 35, title: "Token-2022 Transfer Fee Initialization (InitializeTransferFeeConfig)", detail });
        } else if (sub === 4) {
          action = "Token2022::HarvestWithheldTokensToMint";
          detail = `Benign Token-2022 fee harvest on ${shortAddr(ix.accounts[0] || "unknown")}`;
        } else {
          action = `Token2022::TransferFeeExt(#${sub})`;
          detail = `Unhandled Token-2022 TransferFee sub-opcode #${sub} (${ix.data.length}B) — fail-closed`;
          findings.push({ id: "DRN-006", sev: "MEDIUM", pts: 20, title: `Unhandled Token-2022 TransferFee Sub-Opcode (#${sub})`, detail });
        }
      } else if (op === 8 || op === 15) {
        const trunc = ix.data.length < 9;
        const amt = !trunc ? readU64(ix.data, 1) : 0n;
        action = op === 15 ? `${pfx}::BurnChecked` : `${pfx}::Burn`;
        detail = trunc ? `Truncated ${action} (${ix.data.length}B)` : `Burn raw ${amt.toString()} from ${shortAddr(ix.accounts[0])}`;
        if (trunc || amt > 0n) findings.push({ id: "DRN-006", sev: "HIGH", pts: 35, title: `Token Balance Destruction (${action})`, detail });
      } else if (op === 10) {
        action = `${pfx}::FreezeAccount`; detail = `Freeze token account ${shortAddr(ix.accounts[0])}`;
        findings.push({ id: "DRN-001", sev: "HIGH", pts: 35, title: "Token Account Freeze Instruction", detail });
      } else if (ix.programId === TOKEN_2022_ID && op === 38) {
        action = "Token2022::WithdrawExcessLamports"; detail = `Withdraw excess SOL from ${shortAddr(ix.accounts[0])} -> ${shortAddr(ix.accounts[1] || "unknown")}`;
        findings.push({ id: "DRN-006", sev: "HIGH", pts: 35, title: "Token-2022 Native SOL Sweep (WithdrawExcessLamports)", detail });
      } else if (ix.programId === TOKEN_2022_ID && (op === 27 || op === 37 || op === 42)) {
        const sub = ix.data.length >= 2 ? ix.data[1] : -1;
        action = `Token2022::ConfidentialExt(${op}/${sub})`; detail = `Encrypted Token-2022 confidential op ${op}/${sub} on ${shortAddr(ix.accounts[0])}`;
        findings.push({ id: "DRN-006", sev: "HIGH", pts: 35, title: "Opaque Token-2022 Confidential Extension Outflow", detail });
      } else if (ix.programId === TOKEN_2022_ID && (op === 28 || op === 34 || op === 35 || op === 36 || op === 43 || op === 44 || op === 45)) {
        const sub = ix.data.length >= 2 ? ix.data[1] : -1;
        action = `Token2022::SensitiveExtension(${op}/${sub})`; detail = `Token-2022 sensitive extension control op ${op}/${sub} on ${shortAddr(ix.accounts[0])}`;
        findings.push({ id: op === 45 ? "DRN-006" : "DRN-001", sev: "HIGH", pts: 35, title: `Token-2022 Sensitive Extension Instruction (${op}/${sub})`, detail });
      } else if ((((op === 3 || op === 4 || op === 13) && ix.data.length < 9) || (op === 12 && ix.data.length < 10)) || (op === 6 && ix.data.length < 3) || (ix.programId === TOKEN_2022_ID && op === 26 && ix.data.length < 2)) {
        action = `${pfx}::TruncatedOpcode(${op})`; detail = `Truncated ${pfx} opcode ${op} (${ix.data.length}B)`;
        findings.push({ id: "DRN-006", sev: "HIGH", pts: 35, title: `Truncated ${pfx} Instruction (${op})`, detail });
      } else if (op === 2 || op === 19) {
        action = op === 19 ? `${pfx}::InitializeMultisig2` : `${pfx}::InitializeMultisig`;
        detail = `Multisig custody setup (${action}) on ${shortAddr(ix.accounts[0] || "unknown")}`;
        findings.push({ id: "DRN-001", sev: "HIGH", pts: 35, title: `Token Multisig Custody Setup (${action})`, detail });
      } else if (op === 5 || op === 17 || op === 21 || op === 22) {
        const benign = { 5: "Revoke", 17: "SyncNative", 21: "GetAccountDataSize", 22: "InitializeImmutableOwner" };
        action = `${pfx}::${benign[op]}`; detail = `Benign ${action} on ${shortAddr(ix.accounts[0] || "unknown")}`;
      } else {
        action = `${pfx}::UnhandledOpcode(${op})`; detail = `Unhandled or unknown ${pfx} opcode #${op} (${ix.data.length}B) — fail-closed`;
        findings.push({ id: "DRN-006", sev: "MEDIUM", pts: 20, title: `Unknown / Unhandled ${pfx} Opcode (#${op})`, detail });
      }
    } else if (ix.programId === STAKE_ID) {
      if (ix.data.length < 4) {
        action = "Stake::TruncatedInstruction"; detail = `Truncated Stake payload (${ix.data.length}B < 4B)`;
        findings.push({ id: "DRN-005", sev: "HIGH", pts: 35, title: "Truncated Stake Program Instruction", detail });
      } else {
        const d = readU32(ix.data, 0);
        if (d === 1 || d === 8 || d === 10 || d === 11) {
          const names = { 1: "Stake::Authorize", 8: "Stake::AuthorizeWithSeed", 10: "Stake::AuthorizeChecked", 11: "Stake::AuthorizeCheckedWithSeed" };
          action = names[d]; detail = `Reassign stake authority on ${shortAddr(ix.accounts[0])} via ${action}`;
          findings.push({ id: "DRN-005", sev: "CRITICAL", pts: 55, title: `Stake Account Authority Takeover (${action})`, detail });
        } else if (d === 4 || d === 3 || d === 16 || d === 17) {
          const names = { 3: "Stake::Split", 4: "Stake::Withdraw", 16: "Stake::MoveStake", 17: "Stake::MoveLamports" };
          const lam = ix.data.length >= 12 ? readU64(ix.data, 4) : 0n;
          action = names[d]; detail = `${action} ${ix.data.length >= 12 ? (Number(lam) / 1e9).toFixed(4) + " SOL" : "(truncated)"} -> ${shortAddr(ix.accounts[1] || "unknown")}`;
          findings.push({ id: "DRN-006", sev: "HIGH", pts: 35, title: `Stake SOL/Position Outflow (${action})`, detail });
        } else if (d === 6 || d === 12 || d === 7 || d === 0 || d === 5) {
          const names = { 0: "Stake::Initialize", 5: "Stake::Deactivate", 6: "Stake::SetLockup", 7: "Stake::Merge", 12: "Stake::SetLockupChecked" };
          action = names[d]; detail = `${action} on ${shortAddr(ix.accounts[0])}`;
          findings.push({ id: "DRN-005", sev: "MEDIUM", pts: 25, title: `Stake Account Modification (${action})`, detail });
        } else if (d !== 2 && d !== 9 && d !== 13 && d !== 14 && d !== 15) {
          action = `Stake::UnparsedOpcode(${d})`; detail = `Unrecognized Stake opcode ${d} (${ix.data.length}B)`;
          findings.push({ id: "DRN-005", sev: "HIGH", pts: 35, title: `Unparsed Stake Program Opcode (${d})`, detail });
        }
      }
    } else if (TRUSTED_DEX_SET_BR.has(ix.programId)) {
      const signerSet = new Set((dec.keys || []).slice(0, dec.numSigners || 1));
      const dexRes = decodeDexInstructionBr(ix.programId, ix.data, ix.accounts || [], signerSet);
      action = dexRes.action;
      detail = dexRes.detail;
      findings.push(...dexRes.findings);
    } else if (!pinfo.trusted) {
      const isAltProg = String(ix.programId || "").startsWith("ALT_INDEX_");
      findings.push({ id: "DRN-007", sev: isAltProg ? "HIGH" : "MEDIUM", pts: isAltProg ? 35 : 15, title: isAltProg ? `Unresolved ALT Program Invocation (${ix.programId})` : `Unverified Program Invocation (${shortAddr(ix.programId)})`, detail: `Invokes non-allowlisted program ${shortAddr(ix.programId)}. Verify program upgrade authority before signing.` });
    }
    // v1.4.0: per-instruction severity + rule IDs + target (drives the lamport-flow diagram)
    const mine = findings.slice(findingsBefore);
    const sev = mine.some((f) => f.sev === "CRITICAL") ? "CRITICAL" : mine.some((f) => f.sev === "HIGH") ? "HIGH" : mine.some((f) => f.sev === "MEDIUM") ? "MEDIUM" : "NONE";
    const isTok = ix.programId === SPL_TOKEN_ID || ix.programId === TOKEN_2022_ID;
    const op = ix.data.length ? ix.data[0] : -1;
    const tgt = flowTarget || (ix.programId === SYSTEM_ID
      ? ix.accounts[1] || ix.accounts[0]
      : isTok
        ? ((op === 12 || op === 13 || (ix.programId === TOKEN_2022_ID && op === 26)) ? ix.accounts[2] : ix.accounts[1]) || ix.accounts[0]
        : null);
    const targetDisplay = tgt ? (tgt === "REVOKED" || tgt === "TRUNCATED" ? tgt : shortAddr(tgt)) : pinfo.name;
    return { index: ix.index, programName: pinfo.name, trusted: pinfo.trusted, action, detail, sev, flags: [...new Set(mine.map((f) => f.id))], target: targetDisplay };
  });
  const decodedOutflow = extractDecodedOutflow(dec);
  if (BigInt(decodedOutflow.solOutLamports) >= 1000000000n && !findings.some((f) => f.id === "DRN-006")) {
    findings.push({ id: "DRN-006", sev: "MEDIUM", pts: 20, title: `Cumulative Native SOL Outflow (${decodedOutflow.solOutSol.toFixed(2)} SOL)`, detail: `Aggregate native SOL outflow of ${decodedOutflow.solOutSol.toFixed(4)} SOL across multiple instructions exceeds 1.0 SOL threshold.` });
  }
  if (dec.altCount > 0) {
    const hasUnres = Number(decodedOutflow.unresolvedAltRefs || 0) > 0;
    findings.push({ id: "DRN-007", sev: hasUnres ? "HIGH" : "MEDIUM", pts: hasUnres ? 35 : 15, title: hasUnres ? `Unresolved v0 ALT (${dec.altCount} lookup table)` : `Versioned v0 ALT (${dec.altCount} lookup table)`, detail: "Resolves opaque accounts via Address Lookup Table." });
  }
  const report = finalizeBrowserTxVerdict({ source: `Raw Base64 (${dec.byteLength}B)`, version: dec.version, feePayer: dec.feePayer, accountCount: dec.accountCount, altCount: dec.altCount, score: 0, verdict: "SAFE", allowSign: false, findings, rows, decodedOutflow, simulation: null });
  Object.defineProperty(report, "_simCtx", { value: { keys: dec.keys || [], numSigners: dec.numSigners || 1 }, enumerable: false, configurable: true });
  const fx = opts && opts.simulationFixture ? opts.simulationFixture : null;
  // Offline simulateTransaction fixture (never a live RPC call) -> same DRN-008 balance-delta diff as live.
  return fx ? applySimulationToReport(report, fx.pre || [], fx.value || null, "offline-fixture") : report;
}

function parseCsvRfc(text) {
  const src = String(text || "").replace(/^\uFEFF/, "");
  const rows = [];
  let row = [], cur = "", inQ = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQ) {
      if (ch === '"') {
        if (src[i + 1] === '"') { cur += '"'; i++; } else inQ = false;
      } else cur += ch;
    } else if (ch === '"' && cur === "") {
      inQ = true;
    } else if (ch === ",") {
      row.push(cur.trim()); cur = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cur.trim());
      if (row.some((c) => c !== "")) rows.push(row);
      row = []; cur = "";
    } else cur += ch;
  }
  row.push(cur.trim());
  if (row.some((c) => c !== "")) rows.push(row);
  if (rows.length < 2) return { headers: rows[0] ? rows[0].map((s) => s.toLowerCase()) : [], records: [] };
  const headers = rows[0].map((s) => s.toLowerCase());
  const records = rows.slice(1, 20001).map((vals) => {
    const o = Object.create(null);
    headers.forEach((k, idx) => { o[k] = vals[idx] || ""; });
    return o;
  });
  return { headers, records };
}

// ======================================================================================================
// v1.4.0 UNIFIED CORE — pure, deterministic, DOM-free helpers shared with the Node engine.
// Everything in this block mirrors src/*.js line-for-line and is parity-tested in test/v14.test.js
// (docs/live-app.js is executed inside Node `vm.runInNewContext`, so nothing here may touch the DOM,
// `window`, `crypto`, `TextEncoder`, or any other Web API at evaluation time).
// ======================================================================================================

const WSOL_MINT = "So11111111111111111111111111111111111111112";
const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const TRANSFER_TAX_FLOOR_BPS = 100;

// --- SHA-256 (FIPS 180-4) + canonical JSON: byte-identical digests to node:crypto / src/canonical.js ---
const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
];
function utf8Bytes(str) {
  const s = String(str);
  const out = [];
  for (let i = 0; i < s.length; i++) {
    let c = s.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      const d = s.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) { c = 0x10000 + ((c - 0xd800) << 10) + (d - 0xdc00); i++; }
    }
    if (c >= 0xd800 && c <= 0xdfff) c = 0xfffd; // lone surrogate -> U+FFFD (matches Buffer/TextEncoder)
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 0x3f), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
  }
  return Uint8Array.from(out);
}
function sha256Bytes(bytes) {
  const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const len = bytes.length;
  const padLen = (((len + 9) + 63) >> 6) << 6;
  const m = new Uint8Array(padLen);
  m.set(bytes);
  m[len] = 0x80;
  const hi = Math.floor(len / 0x20000000);
  const lo = (len << 3) >>> 0;
  m[padLen - 8] = (hi >>> 24) & 255; m[padLen - 7] = (hi >>> 16) & 255; m[padLen - 6] = (hi >>> 8) & 255; m[padLen - 5] = hi & 255;
  m[padLen - 4] = (lo >>> 24) & 255; m[padLen - 3] = (lo >>> 16) & 255; m[padLen - 2] = (lo >>> 8) & 255; m[padLen - 1] = lo & 255;
  const w = new Array(64);
  for (let off = 0; off < padLen; off += 64) {
    for (let i = 0; i < 16; i++) {
      const j = off + i * 4;
      w[i] = ((m[j] << 24) | (m[j + 1] << 16) | (m[j + 2] << 8) | m[j + 3]) >>> 0;
    }
    for (let i = 16; i < 64; i++) {
      const x = w[i - 15], y = w[i - 2];
      const s0 = ((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3);
      const s1 = ((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], hh = H[7];
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const t1 = (hh + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const mj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + mj) >>> 0;
      hh = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + hh) >>> 0;
  }
  return H.map((x) => x.toString(16).padStart(8, "0")).join("");
}
function sha256HexSync(text) { return sha256Bytes(utf8Bytes(text)); }
function canonicalJson(value) {
  if (value === null) return "null";
  const t = typeof value;
  if (t === "string") return JSON.stringify(value);
  if (t === "boolean") return value ? "true" : "false";
  if (t === "number") {
    if (!Number.isFinite(value)) throw new TypeError("canonicalJson: non-finite number is not serializable");
    return JSON.stringify(value);
  }
  if (t === "bigint") throw new TypeError("canonicalJson: raw BigInt is forbidden (serialize as a decimal string)");
  if (Array.isArray(value)) return `[${value.map((v) => (v === undefined ? "null" : canonicalJson(v))).join(",")}]`;
  if (t === "object") {
    const keys = Object.keys(value).filter((k) => value[k] !== undefined).sort();
    for (const k of keys) {
      if (k === "__proto__" || k === "constructor" || k === "prototype") throw new TypeError(`canonicalJson: forbidden prototype key "${k}"`);
    }
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(",")}}`;
  }
  throw new TypeError(`canonicalJson: unsupported value type "${t}"`);
}
function isValidBase58Address(address) {
  if (typeof address !== "string") return false;
  const trimmed = address.trim();
  if (trimmed.length < 32 || trimmed.length > 44) return false;
  try { return decodeBase58(trimmed).length === 32; } catch { return false; }
}

// --- Constant-product exit model: mirrors src/slippage.js estimateConstantProductTrade() exactly ---
function estimateCpTrade(tradeUsd, poolLiquidityUsd, lpFeeBps = 30, transferFeeBps = 0) {
  if (!Number.isFinite(poolLiquidityUsd) || poolLiquidityUsd <= 0) {
    return { tradeUsd, available: false, oneWayImpactBps: null, roundTripModelBps: null, roundTripLossUsd: null, lpFeeBps, transferFeeBps };
  }
  const R = poolLiquidityUsd / 2;
  const f = Math.max(0, lpFeeBps) / 10000;
  const t = Math.max(0, Math.min(9999, transferFeeBps)) / 10000;
  const effIn = tradeUsd * (1 - f);
  const buySlippageFrac = effIn / (R + effIn);
  const tokensBoughtValue = (R * effIn) / (R + effIn);
  const afterBuyTransfer = tokensBoughtValue * (1 - t);
  const afterSellTransfer = afterBuyTransfer * (1 - t);
  const effSell = afterSellTransfer * (1 - f);
  const usdReturned = (R * effSell) / (R + effSell);
  const roundTripLossFrac = Math.max(0, (tradeUsd - usdReturned) / tradeUsd);
  const oneWayImpactBps = Math.round(buySlippageFrac * 10000 * 100) / 100;
  const roundTripModelBps = Math.round(roundTripLossFrac * 10000 * 100) / 100;
  const roundTripLossUsd = Math.round((tradeUsd - usdReturned) * 100) / 100;
  return {
    tradeUsd, available: true, oneWayImpactBps, oneWayImpactPct: Math.round(oneWayImpactBps) / 100,
    roundTripModelBps, roundTripModelPct: Math.round(roundTripModelBps) / 100, roundTripLossUsd, lpFeeBps, transferFeeBps
  };
}
// Mirrors src/bigint-math.js computeRoundTripLossBps() (exact BigInt, 0.01 bps precision)
function computeRoundTripLossBps(inRaw, outRaw) {
  const inAmt = BigInt(String(inRaw));
  const outAmt = BigInt(String(outRaw));
  if (inAmt <= 0n) return { lossBps: 0, lossPct: 0, netOutRaw: outAmt.toString() };
  const scaled = ((inAmt - outAmt) * 1000000n) / inAmt;
  const lossBps = Number(scaled) / 100;
  return { lossBps: Math.round(lossBps * 100) / 100, lossPct: Math.round((lossBps / 100) * 10000) / 10000, netOutRaw: outAmt.toString() };
}
/** Slippage summary shaped like src/slippage.js buildSlippageReport(): live Jupiter quote wins, else x*y=k. */
function buildBrowserSlippage(topPoolLiquidityUsd, transferFeeBps, jupiterQuotes, lpFeeBps = 25) {
  const q = jupiterQuotes && typeof jupiterQuotes === "object" ? jupiterQuotes : null;
  const rows = [1000, 10000].map((tradeUsd) => {
    const model = estimateCpTrade(tradeUsd, Number(topPoolLiquidityUsd || 0), lpFeeBps, Number(transferFeeBps || 0));
    const live = q && q.rows ? q.rows.find((r) => r.tradeUsd === tradeUsd) || null : null;
    return {
      tradeUsd,
      modelBps: model.available ? model.roundTripModelBps : null,
      liveBps: live && live.available ? live.roundTripBps : null
    };
  });
  const r10 = rows[1];
  const rawLive = typeof r10.liveBps === "number" && Number.isFinite(r10.liveBps) ? r10.liveBps : null;
  const quoteAnomaly = rawLive !== null && rawLive < 0;
  const live10 = rawLive !== null ? Math.max(0, rawLive) : null;
  const cp10 = typeof r10.modelBps === "number" && Number.isFinite(r10.modelBps) ? Math.max(0, r10.modelBps) : null;
  const routeMismatch = cp10 !== null && live10 !== null && cp10 >= 1500 && live10 < 75;
  const effective10kRoundTripBps = live10 !== null && !routeMismatch ? live10 : (cp10 !== null ? Math.max(cp10, live10 ?? 0) : null);
  return {
    lpFeeBpsUsed: lpFeeBps,
    transferFeeBpsUsed: Number(transferFeeBps || 0),
    topPoolLiquidityUsd: Number(topPoolLiquidityUsd || 0),
    effective10kRoundTripBps,
    routeMismatch,
    quoteAnomaly,
    liveUnavailable: live10 === null,
    liveStatus: q ? q.status : "pending",
    rows
  };
}

// --- Browser-decoded mint -> Node-shaped mintInfo (so ONE risk engine scores both runtimes) ---
function finiteOrNullNum(v) { return typeof v === "number" && Number.isFinite(v) ? v : null; }
function toUnifiedMintInfo(bm, mint) {
  const src = bm || {};
  const exts = Array.isArray(src.extensions) ? src.extensions : [];
  const find = (n) => exts.find((e) => e.name === n && !e.invalidOnMint) || null;
  const usable = (e) => (e && !e.decodeError ? e : null);
  const fee = usable(find("TransferFeeConfig"));
  const perm = usable(find("PermanentDelegate"));
  const hook = usable(find("TransferHook"));
  const def = usable(find("DefaultAccountState"));
  const close = usable(find("MintCloseAuthority"));
  const paus = usable(find("Pausable"));
  const sc = usable(find("ScaledUiAmount"));
  const ib = usable(find("InterestBearingConfig"));
  const pb = usable(find("PermissionedBurn"));
  const isToken2022 = src.isToken2022 !== undefined ? Boolean(src.isToken2022) : exts.length > 0;
  const feeBps = fee ? Number(fee.feeBps ?? src.transferFeeBps ?? 0) : Number(src.transferFeeBps || 0);
  const hasSchedule = fee && fee.olderBps !== undefined && fee.newerBps !== undefined;
  const confActive = exts.some((e) => (!e.decodeError && (e.name === "ConfidentialMintBurn" || (e.name === "ConfidentialTransferMint" && e.active !== false))) || (e.name === "ConfidentialTransferFeeConfig" && (Boolean(e.decodeError) || e.active !== false)));
  return {
    mint: mint || src.mint || "",
    mintAuthority: src.mintAuthority || null,
    freezeAuthority: src.freezeAuthority || null,
    isToken2022,
    isNativeWrappedSol: (mint || src.mint) === WSOL_MINT,
    extensions: exts.map((e) => {
      if (e.decodeError) return { name: e.name, decodeError: e.decodeError };
      if (e.name === "ConfidentialTransferMint" || e.name === "ConfidentialTransferFeeConfig") {
        return { name: e.name, data: { isDormant: e.active === false, authority: e.authority ?? null, withdrawWithheldAuthorityElgamalPubkey: e.withdrawWithheldAuthorityElgamalPubkey ?? null, harvestToMintEnabled: Boolean(e.harvestEnabled), hasNonZeroWithheldAmount: Boolean(e.hasNonZeroWithheldAmount) } };
      }
      return { name: e.name };
    }),
    extensionSummary: {
      names: exts.map((e) => e.name),
      transferFeeBps: feeBps,
      hasActiveTransferFee: feeBps > 0,
      transferFeeConfigAuthority: fee ? fee.configAuthority ?? null : null,
      transferFeeSchedule: hasSchedule
        ? { pendingIncrease: fee.pendingIncrease === undefined ? null : fee.pendingIncrease, olderBasisPoints: fee.olderBps, newerBasisPoints: fee.newerBps, newerEpoch: String(fee.newerEpoch ?? 0) }
        : null,
      permanentDelegate: perm ? perm.delegate || null : null,
      transferHookProgram: hook ? hook.programId || null : null,
      transferHookAuthority: hook ? hook.authority ?? null : null,
      defaultAccountState: def ? def.accountState || null : null,
      mintCloseAuthority: close ? close.closeAuthority || null : null,
      isPausable: Boolean(paus),
      pausableAuthority: paus ? paus.authority ?? null : null,
      isPaused: Boolean(paus && paus.paused),
      unknownExtensionCount: exts.filter((e) => e && !e.decodeError && /^UnknownExtension\(/.test(String(e.name || ""))).length,
      isNonTransferable: Boolean((() => { const nt = find("NonTransferable"); return nt && !nt.decodeError; })()),
      scaledUiAmount: sc && sc.multiplier !== undefined
        ? { authority: sc.authority ?? null, multiplier: finiteOrNullNum(sc.multiplier), newMultiplier: finiteOrNullNum(sc.newMultiplier), newMultiplierEffectiveTimestamp: String(sc.effectiveTimestamp ?? 0) }
        : null,
      interestBearing: ib && ib.currentRateBps !== undefined ? { currentRateBps: ib.currentRateBps, rateAuthority: ib.rateAuthority ?? null } : null,
      confidentialTransfer: confActive ? { present: true, isDormant: false } : null,
      permissionedBurnAuthority: pb ? pb.authority ?? null : null
    }
  };
}

function effectiveScaledMultiplierUnified(scaled, nowUnixSec) {
  if (!scaled) return null;
  const nowBig = BigInt(nowUnixSec != null && Number.isFinite(Number(nowUnixSec)) ? Math.floor(Number(nowUnixSec)) : Math.floor(Date.now() / 1000));
  const tsRaw = scaled.newMultiplierEffectiveTimestamp;
  if (tsRaw !== undefined && tsRaw !== null && /^-?\d+$/.test(String(tsRaw))) {
    const tsBig = BigInt(String(tsRaw));
    if (tsBig > 0n && nowBig >= tsBig && scaled.newMultiplier != null) return scaled.newMultiplier;
  }
  return scaled.multiplier;
}

/**
 * Unified 0-100 Execution Risk — an exact port of src/risk-engine.js computeExecutionRisk():
 * same factor IDs, same weights, same regulated-stablecoin / known-LST handling, same Token-2022 TLV weights,
 * same liquidity-depth and $10k exit-slippage bands, same tier cut-offs.
 */
const REGULATED_STABLECOIN_MINTS = REGULATED_STABLE_MINTS;
const KNOWN_CANONICAL_VERIFIED = new Set([
  "So11111111111111111111111111111111111111112",
  ...REGULATED_STABLE_MINTS,
  ...REGULATED_RWA_MINTS,
  ...KNOWN_LST_MINTS,
  "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R",
  "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
  "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
  "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm"
]);
function evaluateLatentControl(mintInfo) {
  const m = mintInfo || {};
  const e = m.extensionSummary || {};
  const exts = Array.isArray(m.extensions) ? m.extensions : [];
  const isReg = REGULATED_STABLE_MINTS.has(m.mint) || REGULATED_RWA_MINTS.has(m.mint);
  const isLst = KNOWN_LST_MINTS.has(m.mint);
  const exempt = isReg || isLst;
  const pausExt = exts.find((x) => x && x.name === "Pausable" && !x.decodeError);
  const pausAuth = e.pausableAuthority ?? pausExt?.data?.authority ?? pausExt?.authority ?? null;
  const ibExt = exts.find((x) => x && x.name === "InterestBearingConfig" && !x.decodeError);
  const ibAuth = e.interestBearing?.rateAuthority ?? ibExt?.data?.rateAuthority ?? ibExt?.rateAuthority ?? null;
  const hookExt = exts.find((x) => x && x.name === "TransferHook" && !x.decodeError);
  const hookAuth = e.transferHookAuthority ?? hookExt?.data?.authority ?? hookExt?.authority ?? null;
  const bits = {
    fee: Boolean(e.transferFeeConfigAuthority),
    pause: Boolean(pausAuth),
    scale: Boolean(e.scaledUiAmount && e.scaledUiAmount.authority),
    hookProgram: Boolean(e.transferHookProgram),
    hookAuth: Boolean(hookAuth),
    close: Boolean(e.mintCloseAuthority),
    interest: Boolean(ibAuth),
    permBurn: Boolean(e.permissionedBurnAuthority)
  };
  const activeKeys = Object.entries(bits).filter(([, v]) => v).map(([k]) => k);
  const count = activeKeys.length;
  const weighted = Math.min(30, (bits.fee ? 3 : 0) + (bits.pause ? 3 : 0) + (bits.scale ? 2 : 0) + (bits.hookProgram ? 3 : 0) + (bits.hookAuth ? 2 : 0) + (bits.close ? 2 : 0) + (bits.interest ? 2 : 0) + (bits.permBurn ? 2 : 0));
  const hardBlock = Boolean(m.isToken2022 && !exempt && (count >= 3 || (bits.fee && bits.pause)));
  const limitFloor = Boolean(m.isToken2022 && !exempt && count >= 1);
  return { bits, activeKeys, count, weighted, exempt, hardBlock, limitFloor };
}

function feeCeilingBps(mintInfo) {
  const e = mintInfo?.extensionSummary || {};
  const s = e.transferFeeSchedule || null;
  const toSafeBps = (v) => {
    if (v === undefined || v === null || v === "") return 0;
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? n : 10000;
  };
  const rawFeeNow = toSafeBps(e.transferFeeBps);
  const feeNow = e.hasActiveTransferFee || rawFeeNow > 0 ? rawFeeNow : 0;
  let feeNext = 0;
  if (s) {
    const older = toSafeBps(s.olderBasisPoints);
    const newer = toSafeBps(s.newerBasisPoints);
    if (s.epochKnown === false || s.pendingIncrease === null) feeNext = Math.max(older, newer);
    else if (s.pendingIncrease === true) feeNext = newer;
    else if (s.currentEpoch != null && s.newerEpoch != null) {
      try { if (BigInt(s.currentEpoch) < BigInt(s.newerEpoch)) feeNext = newer; } catch {}
    }
  }
  const ceiling = e.transferFeeConfigAuthority ? 10000 : Math.max(feeNow, feeNext);
  return { feeNow, feeNext, ceiling };
}

function computeUnifiedRisk(input) {
  const inp = input || {};
  const mintInfo = inp.mintInfo || {};
  const holders = inp.holders || null;
  const pools = inp.pools || {};
  const slippage = inp.slippage || {};
  const jupiterMeta = inp.jupiterMeta === undefined ? undefined : inp.jupiterMeta;
  const transferHookProgram = inp.transferHookProgram || null;
  const nowUnixSec = typeof inp.nowUnixSec === "number" ? inp.nowUnixSec : Math.floor(Date.now() / 1000);
  const factors = [];
  let score = 0;
  const isRegulatedStable = REGULATED_STABLE_MINTS.has(mintInfo.mint);
  const isRegulatedRwa = REGULATED_RWA_MINTS.has(mintInfo.mint);
  const isRegulatedIssuer = isRegulatedStable || isRegulatedRwa;
  const isKnownLst = KNOWN_LST_MINTS.has(mintInfo.mint);
  const addFactor = (id, severity, points, title, detail) => { score += points; factors.push({ id, severity, points, title, detail }); };
  const s8 = (a) => `${String(a).slice(0, 8)}...`;

  // 1. Mint Authority
  if (mintInfo.mintAuthority) {
    if (isRegulatedIssuer) addFactor("mint-authority-regulated", "medium", 8, isRegulatedRwa ? "Active Mint Authority (Regulated RWA Issuer)" : "Active Mint Authority (Regulated Issuer)", isRegulatedRwa ? `Mint authority ${s8(mintInfo.mintAuthority)} can mint/redeem tokenized-equity supply (expected for regulated Backed xStocks RWA; issuer custody risk).` : `Mint authority ${s8(mintInfo.mintAuthority)} can mint supply (expected for fiat-backed stablecoins; issuer custody risk).`);
    else if (isKnownLst) addFactor("mint-authority-regulated", "low", 4, "Stake-Pool Withdraw Authority (Liquid Staking Token)", `Authority ${s8(mintInfo.mintAuthority)} is a known Solana LST stake-pool withdraw authority, not an arbitrary inflation key.`);
    else addFactor("mint-authority-active", "high", 20, "Active Mint Authority", `Authority ${s8(mintInfo.mintAuthority)} can arbitrarily inflate supply at any time.`);
  } else {
    addFactor("mint-authority-revoked", "info", 0, "Mint Authority Revoked", "Fixed on-chain mint authority is null — supply cannot be inflated.");
  }

  // 2. Freeze Authority
  if (mintInfo.freezeAuthority) {
    if (isRegulatedIssuer) addFactor("freeze-authority-regulated", "medium", 7, isRegulatedRwa ? "Active Freeze Authority (Regulated RWA Compliance)" : "Active Freeze Authority (Compliance Control)", isRegulatedRwa ? `Freeze authority ${s8(mintInfo.freezeAuthority)} can freeze holder token accounts (standard compliance control for regulated tokenized stocks).` : `Freeze authority ${s8(mintInfo.freezeAuthority)} can freeze holder token accounts (standard for regulated stablecoins).`);
    else addFactor("freeze-authority-active", "high", 15, "Active Freeze Authority", `Authority ${s8(mintInfo.freezeAuthority)} can freeze user token accounts and block exits (honeypot vector).`);
  } else {
    addFactor("freeze-authority-revoked", "info", 0, "Freeze Authority Revoked", "No account can freeze user token balances.");
  }

  // 3. Token-2022 Extensions Audit
  const ext = mintInfo.extensionSummary || {};
  const extensions = Array.isArray(mintInfo.extensions) ? mintInfo.extensions : [];
  if (mintInfo.isToken2022) {
    if (ext.permanentDelegate) {
      addFactor("t22-permanent-delegate", isRegulatedIssuer ? "medium" : "critical", isRegulatedIssuer ? 8 : 18, isRegulatedRwa ? "Token-2022 Permanent Delegate (Regulated RWA Custody)" : "Token-2022 Permanent Delegate", isRegulatedRwa ? `Delegate ${s8(ext.permanentDelegate)} holds compliance clawback/burn authority for this regulated tokenized stock (not a meme rug honeypot).` : `Delegate ${s8(ext.permanentDelegate)} can transfer or burn tokens from any holder account.`);
    }
    if (ext.hasActiveTransferFee) {
      const bps = ext.transferFeeBps;
      addFactor("t22-transfer-fee", bps >= 500 ? "high" : "medium", bps >= 500 ? 20 : bps >= 100 ? 12 : 6, `Token-2022 Transfer Fee (${(bps / 100).toFixed(2)}% / ${bps} bps)`, `Protocol withholds ${bps} bps on every transfer — doubled (~${((bps * 2) / 100).toFixed(2)}%) on a buy+sell round trip.`);
    }
    if (ext.transferHookProgram) {
      addFactor("t22-transfer-hook", "medium", 10, "Token-2022 Transfer Hook Program", `Custom hook program ${s8(ext.transferHookProgram)} executes on every transfer.`);
      if (transferHookProgram && transferHookProgram.isUpgradeable === true && transferHookProgram.immutable === false) {
        addFactor("t22-transfer-hook-upgradeable", "high", 12, "Transfer Hook Program Is Upgradeable", `Upgrade authority ${transferHookProgram.upgradeAuthority ? s8(transferHookProgram.upgradeAuthority) : "(unknown)"} can replace the hook bytecode at any time.`);
      } else if (transferHookProgram && transferHookProgram.immutable === true) {
        addFactor("t22-transfer-hook-immutable", "info", 0, "Transfer Hook Program Is Immutable", "Hook program has no upgrade authority.");
      }
    }
    if (ext.defaultAccountState === "Frozen") addFactor("t22-default-frozen", "high", 15, "Token-2022 DefaultAccountState = Frozen", "Newly created token accounts start frozen until thawed by the freeze authority.");
    if (ext.isNonTransferable) addFactor("t22-non-transferable", "critical", 25, "Token-2022 Non-Transferable (Soulbound)", "Tokens cannot be transferred or sold on secondary DEX markets.");
    if (ext.isPaused) addFactor("t22-paused", "critical", 25, "Token-2022 Mint Currently Paused", "Pausable extension is active and transfers are currently halted.");
    else if (!isRegulatedIssuer && (ext.pausableAuthority || extensions.some((e) => e && e.name === "Pausable" && !e.decodeError && (e.data?.authority || e.authority)))) addFactor("t22-pausable-authority", "medium", 6, "Token-2022 Pausable Authority Live (Can Halt Transfers)", "Mint is not paused yet, but a live Pausable authority can freeze all transfers in a single transaction.");
    if (ext.mintCloseAuthority && !isRegulatedIssuer) addFactor("t22-close-authority", "low", 4, "Token-2022 MintCloseAuthority", `Authority ${s8(ext.mintCloseAuthority)} may close the mint when supply reaches zero.`);

    const feeExt = extensions.find((e) => e && e.name === "TransferFeeConfig");
    const feeSchedule = ext.transferFeeSchedule ?? null;
    const feeInfo = feeCeilingBps(mintInfo);
    if ((feeSchedule && feeSchedule.pendingIncrease === true) || (!isRegulatedIssuer && feeInfo.feeNext >= 100 && feeInfo.feeNext > feeInfo.feeNow)) {
      const nextBps = Number(feeSchedule?.newerBasisPoints ?? feeInfo.feeNext);
      const isBomb = nextBps >= 500;
      addFactor("t22-transfer-fee-pending-increase", isBomb ? "critical" : "high", isBomb ? 20 : 14, `Pending Token-2022 Transfer Fee Increase (to ${nextBps} bps${feeSchedule?.newerEpoch != null ? ` at epoch ${feeSchedule.newerEpoch}` : ""})`, `Scheduled fee increase to ${nextBps} bps.`);
    }
    const feeConfigAuth = ext.transferFeeConfigAuthority !== undefined ? ext.transferFeeConfigAuthority : (feeExt && feeExt.data ? feeExt.data.transferFeeConfigAuthority ?? null : null);
    if (feeConfigAuth != null && !(isRegulatedIssuer && (ext.transferFeeBps || 0) === 0 && !(feeSchedule && feeSchedule.pendingIncrease === true))) {
      addFactor("t22-transfer-fee-mutable", "medium", 6, "Mutable Token-2022 Transfer Fee Authority", `Fee config authority ${s8(feeConfigAuth)} can change transfer fee rates in future epochs.`);
    }

    const scaledExt = extensions.find((e) => e && e.name === "ScaledUiAmount");
    const scaled = ext.scaledUiAmount || (scaledExt && scaledExt.data && "multiplier" in scaledExt.data ? scaledExt.data : null);
    if (scaled) {
      const eff = effectiveScaledMultiplierUnified(scaled, nowUnixSec);
      if (scaled.authority != null) addFactor("t22-scaled-ui-amount", isRegulatedRwa ? "low" : "medium", isRegulatedRwa ? 4 : 10, isRegulatedRwa ? `Token-2022 Scaled UI Amount (${eff}× · Regulated RWA Corporate Actions)` : `Token-2022 Scaled UI Amount (multiplier ${eff}×, live authority)`, `Authority ${s8(scaled.authority)} can change the UI multiplier.`);
      else if (eff !== 1) addFactor("t22-scaled-ui-amount", "low", 4, `Token-2022 Scaled UI Amount (fixed multiplier ${eff}×)`, "Displayed balances differ from raw amounts by a fixed multiplier.");
      if (
        typeof eff === "number" && Number.isFinite(eff) &&
        typeof scaled.newMultiplier === "number" && Number.isFinite(scaled.newMultiplier) &&
        scaled.newMultiplier !== eff &&
        scaled.newMultiplierEffectiveTimestamp != null &&
        /^-?\d+$/.test(String(scaled.newMultiplierEffectiveTimestamp)) &&
        BigInt(scaled.newMultiplierEffectiveTimestamp) > BigInt(nowUnixSec)
      ) {
        addFactor("t22-scaled-ui-pending-change", "high", 12, `Pending Scaled UI Multiplier Change (${eff}× → ${scaled.newMultiplier}×)`, `Scheduled UI multiplier change at Unix timestamp ${scaled.newMultiplierEffectiveTimestamp}.`);
      }
    }

    const interestExt = extensions.find((e) => e && e.name === "InterestBearingConfig");
    const interest = ext.interestBearing !== undefined ? ext.interestBearing : (interestExt && interestExt.data && "currentRateBps" in interestExt.data ? interestExt.data : null);
    if (interest != null) addFactor("t22-interest-bearing", "low", 4, `Token-2022 Interest-Bearing (${(interest.currentRateBps / 100).toFixed(2)}% APR)`, "InterestBearingConfig accrues UI-only interest without minting base units.");

    const confMintExt = extensions.find((e) => e && e.name === "ConfidentialTransferMint");
    const confMintActive = Boolean(confMintExt && !confMintExt.decodeError && !(confMintExt.data && confMintExt.data.isDormant === true) && !(confMintExt.data && confMintExt.data.authority === null && !confMintExt.data.autoApproveNewAccounts && confMintExt.data.auditorElgamalPubkey === null));
    const confSummaryActive = Boolean(ext.confidentialTransfer != null && !(ext.confidentialTransfer.authority === null && !ext.confidentialTransfer.autoApproveNewAccounts && ext.confidentialTransfer.auditorElgamalPubkey === null));
    const confFeeActive = extensions.some((e) => e && e.name === "ConfidentialTransferFeeConfig" && (Boolean(e.decodeError) || (!(e.data && e.data.isDormant === true) && (!e.data || e.data.authority != null || e.data.withdrawWithheldAuthorityElgamalPubkey != null || e.data.harvestToMintEnabled === true || e.data.hasNonZeroWithheldAmount === true))));
    const confPresent = confSummaryActive || confMintActive || confFeeActive || extensions.some((e) => e && e.name === "ConfidentialMintBurn" && !e.decodeError);
    if (confPresent) addFactor("t22-confidential-transfer", isRegulatedIssuer ? "low" : "medium", isRegulatedIssuer ? 3 : 6, "Token-2022 Confidential Transfer Extensions", "Mint enables confidential balance/transfer or confidential fee extensions.");

    const permBurnExt = extensions.find((e) => e && e.name === "PermissionedBurn");
    const permBurnAuth = ext.permissionedBurnAuthority !== undefined ? ext.permissionedBurnAuthority : (permBurnExt && permBurnExt.data ? permBurnExt.data.authority ?? null : null);
    if (permBurnAuth != null) addFactor("t22-permissioned-burn", "medium", 8, "Token-2022 Permissioned Burn", `Burn authority ${s8(permBurnAuth)} must co-sign token burns.`);
    const latent = evaluateLatentControl(mintInfo);
    if (!latent.exempt && latent.count >= 2) {
      addFactor("t22-latent-authorities", latent.hardBlock ? "critical" : "medium", latent.weighted, `Live Token-2022 Control Authorities (${latent.count}: ${latent.activeKeys.join(", ")})`, latent.hardBlock ? `${latent.count} live dormant Token-2022 authorities can activate traps post-launch (hard BLOCK).` : `Live dormant Token-2022 authority (${latent.activeKeys.join(", ")}) retains post-launch control.`);
    }
    const unkExtCount = Number(ext.unknownExtensionCount ?? extensions.filter((e) => e && !e.decodeError && /^UnknownExtension\(/.test(String(e.name || ""))).length);
    if (unkExtCount > 0) addFactor("t22-unknown-extension", "medium", 8, `Unknown Token-2022 TLV Extension (${unkExtCount})`, `Mint carries ${unkExtCount} unrecognized Token-2022 TLV extension(s) — fail-closed LIMIT.`);
  }

  // 4. Top-10 Holder Concentration (discounts ONLY verified protocol PDAs when present)
  if (!mintInfo.isNativeWrappedSol && holders && typeof holders.top10Pct === "number") {
    const useEffective = typeof holders.effectiveTop10Pct === "number" && (holders.verifiedProtocolVaultCount ?? 0) > 0;
    const pct = useEffective ? holders.effectiveTop10Pct : holders.top10Pct;
    const lbl = useEffective ? "Effective Top-10" : "Top-10";
    const detail = useEffective
      ? `Raw top-10 is ${holders.top10Pct.toFixed(2)}%, of which ${(holders.verifiedProtocolVaultPct ?? 0).toFixed(2)}% sits in ${holders.verifiedProtocolVaultCount} verified protocol vault(s); effective concentration is ${pct.toFixed(2)}%.`
      : `Top 10 accounts hold ${pct.toFixed(2)}% of supply (${holders.sourceLabel || "indexed holders"}).`;
    if (pct >= 60) addFactor("concentration-extreme", "high", 18, `High ${lbl} Concentration (${pct.toFixed(2)}%)`, detail);
    else if (pct >= 40) addFactor("concentration-elevated", "medium", 12, `Elevated ${lbl} Concentration (${pct.toFixed(2)}%)`, detail);
    else if (pct >= 25) addFactor("concentration-moderate", "low", 5, `Moderate ${lbl} Concentration (${pct.toFixed(2)}%)`, detail);
    else addFactor("concentration-healthy", "info", 0, `Distributed ${lbl} Holders (${pct.toFixed(2)}%)`, detail);
  }

  // 5. Pool Liquidity Depth
  const totalLiq = pools.totalLiquidityUsd || 0;
  const topLiq = pools.topPoolLiquidityUsd || 0;
  if (totalLiq === 0) addFactor("liquidity-none", "critical", 30, "No Indexed Solana DEX Liquidity", "No active Solana DEX liquidity pools found on DexScreener.");
  else if (topLiq < 25000) addFactor("liquidity-thin", "high", 24, `Thin Top Pool Depth ($${Math.round(topLiq).toLocaleString("en-US")})`, "Deepest pool has under $25K liquidity — even small trades suffer heavy slippage.");
  else if (topLiq < 100000) addFactor("liquidity-shallow", "medium", 14, `Shallow Top Pool Depth ($${Math.round(topLiq).toLocaleString("en-US")})`, "Deepest single pool is below $100K; $10K swaps require aggregator routing.");
  else if (topLiq < 500000) addFactor("liquidity-mid", "low", 6, `Moderate Pool Depth ($${Math.round(topLiq).toLocaleString("en-US")})`, "Usable for retail sizes; monitor slippage above $10K.");
  else addFactor("liquidity-deep", "info", 0, `Deep DEX Liquidity ($${Math.round(totalLiq).toLocaleString("en-US")} total)`, `Deepest single pool holds $${Math.round(topLiq).toLocaleString("en-US")}.`);

  // 5b. R-05: Wired LP Safety
  const lpSafety = inp.lpSafety || null;
  if (!mintInfo.isNativeWrappedSol && lpSafety && lpSafety.status === "unlocked") {
    addFactor("lp-unlocked", "high", Number(lpSafety.riskDelta || 12), `Unlocked Pool LP Tokens (${Number(lpSafety.securedPct || 0).toFixed(1)}% secured)`, lpSafety.summary || "LP tokens are unlocked and withdrawable by LP holders.");
  }

  // 6. $10,000 Round-Trip Execution Cost (R-07 monotonic + negative clamp + routeMismatch + rows fallback)
  const row10k = Array.isArray(slippage.rows) ? slippage.rows.find((r) => r && r.tradeUsd === 10000) : null;
  const live10kRaw = row10k?.jupiterLive?.available && typeof row10k.jupiterLive.roundTripBps === "number" && Number.isFinite(row10k.jupiterLive.roundTripBps)
    ? row10k.jupiterLive.roundTripBps : null;
  const cp10kRaw = row10k?.constantProduct?.available && typeof row10k.constantProduct.roundTripModelBps === "number" && Number.isFinite(row10k.constantProduct.roundTripModelBps)
    ? row10k.constantProduct.roundTripModelBps : null;
  const rawRt10k = slippage.effective10kRoundTripBps;
  const quoteAnomaly = Boolean(
    slippage.quoteAnomaly ||
      (typeof rawRt10k === "number" && Number.isFinite(rawRt10k) && rawRt10k < 0) ||
      (live10kRaw !== null && live10kRaw < 0)
  );
  const routeMismatch = Boolean(
    slippage.routeMismatch ||
      (cp10kRaw !== null && cp10kRaw >= 1500 && live10kRaw !== null && live10kRaw < 75)
  );
  const liveQuoteFailed = Boolean(row10k?.jupiterLive && row10k.jupiterLive.available === false && row10k.jupiterLive.error);
  let rt10k = typeof rawRt10k === "number" && Number.isFinite(rawRt10k)
    ? Math.max(0, rawRt10k)
    : (live10kRaw !== null ? Math.max(0, live10kRaw) : (cp10kRaw !== null ? Math.max(0, cp10kRaw) : null));
  if (routeMismatch && cp10kRaw !== null) rt10k = Math.max(rt10k ?? 0, cp10kRaw);
  if (routeMismatch || quoteAnomaly) {
    addFactor(
      "slippage-route-mismatch",
      "high",
      quoteAnomaly && !routeMismatch ? 12 : 14,
      quoteAnomaly && !routeMismatch ? "Anomalous Negative Slippage Quote (Fail-Closed)" : "Live Quote vs Constant-Product Liquidity Cliff Mismatch",
      "Live spot quote diverges from constant-product pool depth or returned negative bps."
    );
  }
  if (typeof rt10k === "number") {
    if (rt10k >= 500) addFactor("slippage-severe", "high", 20, `Severe $10K Round-Trip Cost (${(rt10k / 100).toFixed(2)}% / ${rt10k.toFixed(0)} bps)`, "Entering and exiting a $10,000 position loses over 5% to price impact and fees.");
    else if (rt10k >= 200) addFactor("slippage-high", "medium", 12, `High $10K Round-Trip Cost (${(rt10k / 100).toFixed(2)}% / ${rt10k.toFixed(0)} bps)`, "Significant execution drag on $10K swaps.");
    else if (rt10k >= 75) addFactor("slippage-moderate", "low", 5, `Moderate $10K Round-Trip Cost (${(rt10k / 100).toFixed(2)}% / ${rt10k.toFixed(0)} bps)`, "Noticeable spread/fee friction on $10K round-trip trades.");
    else addFactor("slippage-tight", "info", 0, `Tight $10K Execution (${rt10k.toFixed(1)} bps round-trip)`, "Low round-trip execution cost on $10,000 trade size.");
  }

  // 7. Jupiter Verification signal (v1.4.8 P1-1: monotonic fail-closed on HTTP 429 / unavailable!)
  const jupUnavailable = jupiterMeta === null || Boolean(jupiterMeta && jupiterMeta.unavailable === true);
  if ((jupiterMeta === null || (jupiterMeta && !jupiterMeta.isVerified)) && !mintInfo.isNativeWrappedSol) {
    if (!(jupUnavailable && KNOWN_CANONICAL_VERIFIED.has(mintInfo.mint))) {
      addFactor(
        "unverified-token",
        "medium",
        8,
        jupUnavailable ? "Jupiter Verification Unavailable (Fail-Closed)" : "Not on Jupiter Verified List",
        jupUnavailable
          ? "Jupiter Tokens v2 returned unavailable/HTTP 429 — conservative +8 unverified-token risk retained (missing telemetry never lowers risk)."
          : "Token is not flagged as verified on Jupiter Tokens v2."
      );
    }
  }

  const hasMalformedExtension = extensions.some((e) => Boolean(e && e.decodeError));
  const hasHolders = Boolean(mintInfo.isNativeWrappedSol || (holders && typeof holders.top10Pct === "number" && Number.isFinite(holders.top10Pct)));
  const hasPools = Boolean(mintInfo.isNativeWrappedSol || (pools && typeof pools.totalLiquidityUsd === "number" && Number.isFinite(pools.totalLiquidityUsd)));
  const hasSlippage = Boolean(mintInfo.isNativeWrappedSol || (slippage && ((typeof slippage.effective10kRoundTripBps === "number" && Number.isFinite(slippage.effective10kRoundTripBps)) || (Array.isArray(slippage.rows) && slippage.rows.some((r) => r.tradeUsd === 10000 && (r.jupiterLive?.available || r.constantProduct?.available))))));
  const missingTelemetry = [];
  if (!hasHolders) missingTelemetry.push("holders");
  if (!hasPools) missingTelemetry.push("pools");
  if (!hasSlippage) missingTelemetry.push("slippage");
  if (jupUnavailable) missingTelemetry.push("jupiter-meta");
  const telemetryCoverage = { hasHolders, hasPools, hasSlippage, hasJupiterMeta: !jupUnavailable, coveredCount: 3 - [hasHolders, hasPools, hasSlippage].filter((x) => !x).length, totalCount: 3, missing: missingTelemetry };
  const clampedScore = Math.max(0, Math.min(100, Math.round(hasMalformedExtension ? Math.max(score, 55) : score)));
  let tier = "LOW";
  let color = "#14f195";
  if (clampedScore >= 70) { tier = "CRITICAL"; color = "#ff4d6d"; }
  else if (clampedScore >= 50) { tier = "HIGH"; color = "#ff7b54"; }
  else if (clampedScore >= 30) { tier = "ELEVATED"; color = "#f7b801"; }
  else if (clampedScore >= 15) { tier = "MODERATE"; color = "#38bdf8"; }
  const latentControl = evaluateLatentControl(mintInfo);
  const feeCeiling = feeCeilingBps(mintInfo);
  const hookUntrusted = Boolean(mintInfo.isToken2022 && !isRegulatedIssuer && ext.transferHookProgram && transferHookProgram?.immutable !== true);
  const hookImmutableActive = Boolean(mintInfo.isToken2022 && !isRegulatedIssuer && ext.transferHookProgram && transferHookProgram?.immutable === true);
  const unknownExtensionCount = Number(ext.unknownExtensionCount ?? extensions.filter((e) => e && !e.decodeError && /^UnknownExtension\(/.test(String(e.name || ""))).length);
  const liquidityNone = Boolean(!mintInfo.isNativeWrappedSol && hasPools && ((pools?.totalLiquidityUsd || 0) <= 0 || pools?.poolCount === 0));
  const effectiveTop10 = typeof holders?.ownerTop10Pct === "number" && Number.isFinite(holders.ownerTop10Pct) ? Math.max(holders.ownerTop10Pct, typeof holders?.effectiveTop10Pct === "number" ? holders.effectiveTop10Pct : 0) : (typeof holders?.effectiveTop10Pct === "number" && (holders?.verifiedProtocolVaultCount ?? 0) > 0 ? holders.effectiveTop10Pct : (typeof holders?.top10Pct === "number" && Number.isFinite(holders.top10Pct) ? holders.top10Pct : null));
  const isMatureBlueChip = Boolean(isRegulatedIssuer || isKnownLst || KNOWN_CANONICAL_VERIFIED.has(mintInfo.mint) || (typeof pools?.tokenAgeDays === "number" && pools.tokenAgeDays >= 30));
  const isYoungOrMutable = Boolean(!isMatureBlueChip && !mintInfo.isNativeWrappedSol);
  const unverifiedPdaPct = typeof holders?.unverifiedPdaPct === "number" && Number.isFinite(holders.unverifiedPdaPct) ? holders.unverifiedPdaPct : 0;
  return { score: clampedScore, tier, color, isRegulatedStable, isRegulatedRwa, hasMalformedExtension, latentControl, feeCeiling, hookUntrusted, hookImmutableActive, unknownExtensionCount, liquidityNone, effective10kRoundTripBps: rt10k, routeMismatch, quoteAnomaly, liveQuoteFailed, lpSafety, effectiveTop10Pct: effectiveTop10, unverifiedPdaPct, isMatureBlueChip, isYoungOrMutable, telemetryCoverage, activeRiskFlagsCount: factors.filter((f) => f.points > 0).length, factors };
}

/** Mirrors src/risk-engine.js deriveExecutionVerdict(): ALLOW / LIMIT / BLOCK + transfer-tax >= 100 bps floor. */
function deriveExecutionVerdict(args) {
  const a = args || {};
  const risk = a.risk, mintInfo = a.mintInfo || {}, walletClusters = a.walletClusters || null, transferHookProgram = a.transferHookProgram || null, lpSafety = a.lpSafety || risk?.lpSafety || null, pools = a.pools || null, holders = a.holders || null, slippage = a.slippage || null;
  const rawScore = Number(risk && risk.score !== undefined && risk.score !== null ? risk.score : 100);
  const score = Number.isFinite(rawScore) ? rawScore : 100;
  const ext = mintInfo.extensionSummary || {};
  const isRegulatedStable = REGULATED_STABLE_MINTS.has(mintInfo.mint);
  const isRegulatedRwa = REGULATED_RWA_MINTS.has(mintInfo.mint);
  const isRegulatedIssuer = isRegulatedStable || isRegulatedRwa;
  const isKnownLst = KNOWN_LST_MINTS.has(mintInfo.mint);
  const latent = risk?.latentControl || evaluateLatentControl(mintInfo);
  const feeInfo = risk?.feeCeiling || feeCeilingBps(mintInfo);
  const activeFeeBps = feeInfo.feeNow;
  const pendingFeeBps = feeInfo.feeNext;
  const effRt10k = typeof risk?.effective10kRoundTripBps === "number" ? risk.effective10kRoundTripBps : (typeof slippage?.effective10kRoundTripBps === "number" && Number.isFinite(slippage.effective10kRoundTripBps) ? Math.max(0, slippage.effective10kRoundTripBps) : null);
  const effTop10 = typeof risk?.effectiveTop10Pct === "number" ? risk.effectiveTop10Pct : (typeof holders?.effectiveTop10Pct === "number" ? holders.effectiveTop10Pct : (typeof holders?.top10Pct === "number" ? holders.top10Pct : null));
  const isMatureBlueChip = risk?.isMatureBlueChip !== undefined ? Boolean(risk.isMatureBlueChip) : Boolean(isRegulatedIssuer || isKnownLst || KNOWN_CANONICAL_VERIFIED.has(mintInfo.mint) || (typeof pools?.tokenAgeDays === "number" && pools.tokenAgeDays >= 30));
  const isYoungOrMutable = risk?.isYoungOrMutable !== undefined ? Boolean(risk.isYoungOrMutable) : Boolean(!isMatureBlueChip && !mintInfo.isNativeWrappedSol);
  const hardBlocks = [];
  const limitReasons = [];
  if (walletClusters && walletClusters.verdict === "CABAL_ALERT") hardBlocks.push("cabal-alert");
  if (risk?.liquidityNone || (!mintInfo.isNativeWrappedSol && pools && (pools.poolCount === 0 || pools.totalLiquidityUsd === 0))) hardBlocks.push("liquidity-none");
  if (!isRegulatedIssuer && typeof effRt10k === "number") {
    if (effRt10k >= 1500) hardBlocks.push("slippage-cliff");
    else if (effRt10k >= 500) limitReasons.push("slippage-severe");
  }
  if (risk?.routeMismatch || slippage?.routeMismatch) limitReasons.push("slippage-route-mismatch");
  if (risk?.quoteAnomaly || slippage?.quoteAnomaly) limitReasons.push("slippage-quote-anomaly");
  if (isYoungOrMutable && risk?.liveQuoteFailed) limitReasons.push("slippage-live-failed");
  if (!isMatureBlueChip && lpSafety && lpSafety.status === "unlocked") {
    if (Number(lpSafety.top1LpPct || 0) >= 80 && Number(lpSafety.securedPct || 0) === 0) hardBlocks.push("lp-deployer-withdrawable");
    else limitReasons.push("lp-unlocked");
  }
  if (isYoungOrMutable) {
    const unvPdaPct = Number(walletClusters?.creatorLink?.unverifiedPdaPct ?? holders?.unverifiedPdaPct ?? risk?.unverifiedPdaPct ?? 0);
    if (unvPdaPct >= 10) hardBlocks.push("unverified-pda-young");
    if (typeof effTop10 === "number") {
      if (effTop10 >= 60) hardBlocks.push("concentration-extreme-young");
      else if (effTop10 >= 45) limitReasons.push("concentration-high-young");
    }
    if (walletClusters?.verdict === "COORDINATED_OBSERVATION") limitReasons.push("cabal-coordinated-young");
  }
  if (mintInfo.isToken2022) {
    if (ext.isNonTransferable) hardBlocks.push("t22-non-transferable");
    if (ext.isPaused) hardBlocks.push("t22-paused");
    if (ext.defaultAccountState === "Frozen") hardBlocks.push("t22-default-frozen");
    if (ext.permanentDelegate && !isRegulatedIssuer) hardBlocks.push("t22-permanent-delegate");
    if ((Array.isArray(mintInfo.extensions) && mintInfo.extensions.some((e) => Boolean(e && e.decodeError))) || (risk && risk.hasMalformedExtension)) {
      hardBlocks.push("t22-malformed-extension");
    }
    if (latent.hardBlock) hardBlocks.push("t22-latent-authorities");
    if (!isRegulatedIssuer && pendingFeeBps >= 500) hardBlocks.push("t22-fee-timebomb");
    if (!isRegulatedIssuer && activeFeeBps >= 500) hardBlocks.push("t22-excessive-transfer-fee");
    const hookUntrusted = risk?.hookUntrusted !== undefined ? Boolean(risk.hookUntrusted) : Boolean(!isRegulatedIssuer && ext.transferHookProgram && transferHookProgram?.immutable !== true);
    if (hookUntrusted) hardBlocks.push("t22-transfer-hook-untrusted");
    if (latent.limitFloor) limitReasons.push("t22-latent-authorities");
    if (!isRegulatedIssuer && (activeFeeBps > 0 || pendingFeeBps >= 100)) limitReasons.push("t22-transfer-fee");
    if (!isRegulatedIssuer && ext.transferHookProgram && !hookUntrusted) limitReasons.push("t22-transfer-hook-active");
    const unkExt = Number(risk?.unknownExtensionCount ?? ext.unknownExtensionCount ?? (Array.isArray(mintInfo.extensions) ? mintInfo.extensions.filter((e) => e && !e.decodeError && /^UnknownExtension\(/.test(String(e.name || ""))).length : 0));
    if (unkExt > 0) limitReasons.push("t22-unknown-extension");
  }
  const missingTelemetry = Array.isArray(risk && risk.telemetryCoverage && risk.telemetryCoverage.missing) ? risk.telemetryCoverage.missing : [];
  const transferTaxFloorApplied = (activeFeeBps >= TRANSFER_TAX_FLOOR_BPS || (!isRegulatedIssuer && (activeFeeBps > 0 || pendingFeeBps >= 100))) && hardBlocks.length === 0 && score < 30;
  const latentFloorApplied = limitReasons.length > 0 && hardBlocks.length === 0 && score < 30;
  const coverageFloorApplied = missingTelemetry.length > 0 && hardBlocks.length === 0 && score < 30 && !transferTaxFloorApplied;
  const verdict = hardBlocks.length > 0 || score >= 50 ? "BLOCK" : score >= 30 || transferTaxFloorApplied || latentFloorApplied || coverageFloorApplied ? "LIMIT" : "ALLOW";
  return { verdict, hardBlocks, limitReasons, transferTaxFloorApplied, latentFloorApplied, coverageFloorApplied, missingTelemetry, activeFeeBps, pendingFeeBps };
}

/** Mirrors src/trade-ticket.js buildTradeTicketCore(): identical DRAIN / TAX / CABAL / EXIT COST cells. */
function buildTradeTicketCore(input) {
  const inp = input || {};
  const d = inp.drain || {};
  const t = inp.tax || {};
  const c = inp.cabal || {};
  const e = inp.exit || {};
  const isRegStable = Boolean(inp.isRegulatedStable);
  const isRegRwa = Boolean(inp.isRegulatedRwa);
  const isReg = isRegStable || isRegRwa;
  const pct2 = (bps) => (Math.round(Number(bps)) / 100).toFixed(2);

  let drain = { status: "ok", value: "NO ACTIVE DRAIN EXT", detail: "No clawback, soulbound, or active pause extension decoded." };
  if (d.isPaused || d.isNonTransferable || d.defaultFrozen) {
    drain = { status: "danger", value: "YES — LOCK / UNSELLABLE", detail: d.isPaused ? "Mint is currently PAUSED on-chain." : d.isNonTransferable ? "NonTransferable (cannot sell on DEX)." : "DefaultAccountState=Frozen." };
  } else if (d.permanentDelegate) {
    drain = isRegRwa
      ? { status: "warn", value: "ISSUER-CONTROLLED (RWA)", detail: "Regulated tokenized-stock issuer retains compliance clawback/freeze authority (not a rug honeypot)." }
      : isRegStable
        ? { status: "warn", value: "ISSUER-CONTROLLED", detail: "Regulated issuer retains clawback/freeze authority (expected for fiat stables, not a honeypot)." }
        : { status: "danger", value: "YES — PERMANENT DELEGATE", detail: "Delegate can transfer or burn tokens from any holder without approval." };
  } else if (d.freezeAuthority) {
    drain = isReg
      ? { status: "warn", value: "ISSUER FREEZE AUTHORITY", detail: "Regulated issuer can freeze token accounts (compliance control)." }
      : { status: "warn", value: "CAUTION — FREEZE AUTHORITY", detail: "Active freeze authority can freeze holder token accounts and block exits." };
  }

  const bps = Number(t.activeFeeBps || 0);
  let tax;
  if (bps >= TRANSFER_TAX_FLOOR_BPS) tax = { status: "danger", value: `${pct2(bps)}% (${bps} bps ACTIVE)`, detail: `Every buy + sell loses ~${pct2(bps * 2)}% to protocol tax (cannot ALLOW).` };
  else if (bps > 0) tax = { status: "warn", value: `${pct2(bps)}% (${bps} bps ACTIVE)`, detail: `Small active protocol transfer fee (${bps} bps).` };
  else if (t.hasFeeConfig) tax = { status: "warn", value: "0% (0 bps configured)", detail: "0 bps deducted today; check fee config authority." };
  else tax = { status: "ok", value: "0% TAX", detail: "Standard 0% protocol transfer fee." };

  const fCov = Number(c.walletsWithFunder || 0);
  const tCov = Number(c.walletsWithTiming || 0);
  const nW = Number(c.analyzedWalletCount || 0);
  let cabal = tCov >= 2
    ? { status: "unknown", value: `UNKNOWN (${fCov}/${nW} funder · ${tCov}/${nW} timing)`, detail: `ATA timing checked ${tCov}/${nW} holders (no <=30-slot co-buys), but funder lineage is unverified (${fCov}/${nW}) — fail-closed.` }
    : { status: "unknown", value: `UNKNOWN (${fCov}/${nW} funder cov.)`, detail: "Cluster telemetry unavailable — cannot rule out coordinated holders (fail-closed). Solscan Pro v2 funded_by expands coverage." };
  if (c.verdict === "CABAL_ALERT") {
    const cVal = c.creatorLinkDetected && Number(c.collapsePct || 0) === 0
      ? `YES — CREATOR CABAL (${Number(c.creatorLinkedPct || 0)}% linked)`
      : `YES — CABAL (${Number(c.collapsePct || 0)}% collapse)`;
    cabal = { status: "danger", value: cVal, detail: String(c.headline || "Top wallets collapse into a coordinated actor group.") };
  } else if (c.verdict === "COORDINATED_OBSERVATION") {
    cabal = { status: "warn", value: "COORDINATED WALLETS", detail: String(c.headline || "Linked wallets observed below the cabal alert threshold.") };
  } else if (c.verdict === "INDEPENDENT_PASS" && fCov >= 2) {
    const pdaPct = Number(c.creatorFundedPdaPct || 0);
    const pdaLbl = c.creatorFundedPdaLabel ? `${c.creatorFundedPdaLabel} ` : "vesting ";
    const pdaTag = Number(c.creatorFundedPdaCount || 0) > 0
      ? (pdaPct > 0 ? ` · ${pdaPct}% ${pdaLbl}PDA` : ` · ${c.creatorFundedPdaCount} vesting PDA`)
      : "";
    const hasTiming = tCov >= 2;
    cabal = {
      status: hasTiming ? "ok" : "warn",
      value: hasTiming
        ? `NO LINKS (${fCov}/${nW} funders · ${tCov}/${nW} timed${pdaTag})`
        : `NO FUNDER LINKS (${fCov}/${nW} · timing ${tCov}/${nW}${pdaTag})`,
      detail: String(c.headline || `Covered wallets show no shared funder overlap${hasTiming ? " or <=30-slot co-buys" : " (co-buy timing unverified)"} (at most ${Number(c.atMostEffectiveActors ?? nW)} effective actors).`)
    };
  } else if (Number(c.excludedPublicFunderCount || 0) > 0) {
    cabal = { status: "unknown", value: `INCONCLUSIVE (${c.excludedPublicFunderCount} CEX filtered)`, detail: String(c.headline || `${Number(c.walletsWithPublicFunder || 0)}/${nW} funded via public CEX/bridges (0 false Sybil merges; fail-closed).`) };
  }

  const clampBps = (v) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(9990, v)) : null);
  const m1 = clampBps(e.model1kBps);
  const m10 = clampBps(e.model10kBps);
  const l1 = clampBps(e.live1kBps);
  const l10 = clampBps(e.live10kBps);
  const eff10 = l10 !== null ? l10 : m10;
  let exitCost;
  if (eff10 === null) {
    exitCost = { status: "unknown", value: "UNAVAILABLE", detail: "No Solana DEX pool liquidity returned to model exit slippage." };
  } else {
    const status = eff10 >= 1500 ? "danger" : eff10 >= 500 ? "warn" : "ok";
    const modelTxt = m10 !== null ? `x*y=k $1k: ${m1 !== null ? pct2(m1) : "N/A"}% / $10k: ${pct2(m10)}%` : "x*y=k n/a";
    if (l10 !== null) {
      const delta = m10 !== null ? Math.round(l10 - m10) / 100 : null;
      const isFixture = e.liveSource === "offline-fixture";
      exitCost = {
        status,
        value: `${isFixture ? "FIXTURE" : "LIVE"} $1k: ${l1 !== null ? pct2(l1) : "N/A"}% · $10k: ${pct2(l10)}%`,
        detail: `${isFixture ? "Offline fixture quote" : "Live Jupiter CLMM"} · ${modelTxt}${delta !== null ? ` (Δ ${delta > 0 ? "+" : ""}${delta.toFixed(2)} pts)` : ""}.`
      };
    } else {
      exitCost = {
        status,
        value: `$1k: ${m1 !== null ? pct2(m1) : "N/A"}% · $10k: ${pct2(m10)}%`,
        detail: `x*y=k (${e.liveStatus === "skipped" ? "Jupiter quotes skipped" : "Jupiter unavailable"}) — constant-product estimate on the top pool${typeof e.topPoolLiquidityUsd === "number" ? ` ($${Math.round(e.topPoolLiquidityUsd).toLocaleString("en-US")})` : ""}.`
      };
    }
  }
  exitCost.model = { rt1kBps: m1, rt10kBps: m10 };
  exitCost.live = { rt1kBps: l1, rt10kBps: l10, source: l10 !== null ? (e.liveSource === "offline-fixture" ? "offline-fixture" : "jupiter-lite-quote") : null };
  exitCost.effective10kBps = eff10;

  const rawVerdict = String(inp.verdict || "").trim().toUpperCase();
  const verdictStr = rawVerdict === "ALLOW" || rawVerdict === "LIMIT" || rawVerdict === "BLOCK" ? rawVerdict : "BLOCK";
  const pendingFeeBps = Number(t.pendingFeeBps || 0);
  const latentCount = Number(d.latentAuthorityCount || 0);
  let bottomLine;
  if (verdictStr === "BLOCK") {
    if (drain.status === "danger") {
      bottomLine = "DO NOT BUY — On-chain contract controls can pause, lock, or claw back your balance without approval.";
    } else if (pendingFeeBps >= 500) {
      bottomLine = `DO NOT BUY — Scheduled Token-2022 transfer fee time-bomb (${pct2(pendingFeeBps)}% upcoming tax); exit can be trapped next epoch.`;
    } else if (cabal.status === "danger" && tax.status === "danger") {
      bottomLine = `DO NOT BUY — Coordinated cabal cluster detected plus ${pct2(bps)}% active transfer tax (~${pct2(bps * 2)}% round-trip loss).`;
    } else if (cabal.status === "danger") {
      bottomLine = `DO NOT BUY — Coordinated cabal cluster detected (${cabal.value}); high insider dump risk.`;
    } else if (exitCost.status === "unknown" && tax.status === "danger") {
      bottomLine = `DO NOT BUY — No indexed DEX exit liquidity and ${pct2(bps)}% active transfer tax; you cannot exit.`;
    } else if (exitCost.status === "unknown") {
      bottomLine = "DO NOT BUY — No indexed Solana DEX liquidity found; you cannot safely exit this position.";
    } else if (tax.status === "danger" || bps >= 500) {
      bottomLine = `DO NOT BUY — ${pct2(bps)}% active protocol transfer tax (~${pct2(bps * 2)}% round-trip loss) plus elevated structural risk.`;
    } else if (exitCost.status === "danger") {
      bottomLine = "DO NOT BUY — High structural risk and severe exit slippage; capital preservation fail-closed.";
    } else {
      bottomLine = "DO NOT BUY — High-risk on-chain signals crossed the BLOCK threshold (fail-closed).";
    }
  } else if (verdictStr === "LIMIT") {
    if (isReg) {
      bottomLine = bps > 0
        ? `CAUTION (Regulated Issuer) — ${pct2(bps)}% active transfer tax (~${pct2(bps * 2)}% round-trip) and regulated compliance freeze/clawback control.`
        : "CAUTION (Regulated Issuer) — Healthy liquidity and 0% active tax, but the regulated issuer retains compliance freeze/clawback control.";
    } else if (bps > 0) {
      bottomLine = `CAUTION (LIMIT) — ${pct2(bps)}% active protocol transfer tax (~${pct2(bps * 2)}% round-trip loss); never size blindly.`;
    } else if (pendingFeeBps > 0) {
      bottomLine = `CAUTION (LIMIT) — Scheduled transfer fee increase to ${pct2(pendingFeeBps)}%; verify epoch timing before entering.`;
    } else if (latentCount > 0) {
      bottomLine = `CAUTION (LIMIT) — ${latentCount} live Token-2022 control authority/authorities retained on-chain; verify before sizing up.`;
    } else if (Number(c.creatorFundedPdaCount || 0) > 0 && (exitCost.status === "warn" || exitCost.status === "danger")) {
      bottomLine = `CAUTION (LIMIT) — Major holder verified as ${c.creatorFundedPdaLabel || "protocol"} vesting PDA (not a rug), but exit cost is elevated (${exitCost.value}).`;
    } else if (exitCost.status === "danger" || exitCost.status === "warn") {
      bottomLine = "CAUTION (LIMIT) — Elevated exit slippage or incomplete cluster coverage; keep size small and verify before signing.";
    } else {
      bottomLine = "CAUTION (LIMIT) — Moderate risk or missing cluster telemetry (fail-closed); verify holder lineage before sizing up.";
    }
  } else {
    bottomLine = bps > 0
      ? `CAUTION — ${pct2(bps)}% active transfer tax detected; verify exit cost and exact tx before signing.`
      : "LOOKS SAFE TO TRADE — No active drain traps, 0% transfer tax, and healthy exit depth (still verify the exact tx before signing).";
  }

  const safeSymbol = inp.symbol
    ? String(inp.symbol)
        .replace(/\x1b\[[0-9;?]*[A-Za-z]/g, " ")
        .replace(/[\u0000-\u001F\u007F-\u009F\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]+/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 24)
    : null;
  return {
    schema: "solscope.trade-ticket.v1",
    mint: inp.mint || null,
    symbol: safeSymbol,
    riskScore: typeof inp.riskScore === "number" ? inp.riskScore : null,
    riskTier: inp.riskTier || "UNKNOWN",
    verdict: verdictStr,
    bottomLine,
    drain, tax, cabal, exitCost
  };
}

/** Flat ticket input from a browser token report (live or offline fixture). */
function ticketInputFromBrowserReport(rep) {
  const um = rep.unifiedMintInfo || toUnifiedMintInfo(rep.mintInfo, rep.mint);
  const ext = um.extensionSummary;
  const clu = rep.walletClusters || {};
  const sl = rep.slippage || buildBrowserSlippage(rep.dex ? rep.dex.topPoolLiquidityUsd ?? rep.dex.totalLiquidityUsd : 0, ext.transferFeeBps, rep.jupiterQuotes || null);
  const row = (usd) => sl.rows.find((r) => r.tradeUsd === usd) || { modelBps: null, liveBps: null };
  const n = Number(clu.analyzedWalletCount || 0);
  const collapsed = Math.max(0, n - Number(clu.effectiveActorCount ?? n));
  return {
    mint: rep.mint,
    symbol: rep.symbol,
    riskScore: rep.riskScore,
    riskTier: rep.riskTier || "UNKNOWN",
    verdict: rep.guardDecision,
    isRegulatedStable: REGULATED_STABLE_MINTS.has(rep.mint),
    isRegulatedRwa: REGULATED_RWA_MINTS.has(rep.mint),
    drain: {
      permanentDelegate: um.isToken2022 ? ext.permanentDelegate || null : null,
      isPaused: Boolean(um.isToken2022 && ext.isPaused),
      isNonTransferable: Boolean(um.isToken2022 && ext.isNonTransferable),
      defaultFrozen: Boolean(um.isToken2022 && ext.defaultAccountState === "Frozen"),
      freezeAuthority: um.freezeAuthority || null
    },
    tax: { activeFeeBps: ext.hasActiveTransferFee ? Number(ext.transferFeeBps || 0) : 0, hasFeeConfig: ext.names.includes("TransferFeeConfig") },
    cabal: {
      verdict: clu.verdict || "UNAVAILABLE",
      collapsePct: clu.hasTelemetry && n > 0 ? Math.round((Math.round((collapsed / n) * 100) / 100) * 1000) / 10 : 0,
      walletsWithFunder: clu.walletsWithFunder ?? 0,
      walletsWithTiming: clu.walletsWithTiming ?? 0,
      analyzedWalletCount: n,
      atMostEffectiveActors: clu.atMostEffectiveActors ?? clu.effectiveActorCount ?? null,
      creatorLinkDetected: Boolean(clu.creatorLink?.detected),
      creatorLinkedPct: clu.creatorLink?.linkedPct ?? 0,
      creatorFundedPdaCount: (clu.creatorLink?.creatorFundedPdas || []).length,
      creatorFundedPdaPct: Math.round(((clu.creatorLink?.creatorFundedPdas || []).reduce((s, p) => s + Number(p?.pct || 0), 0)) * 100) / 100,
      creatorFundedPdaLabel: (clu.creatorLink?.creatorFundedPdas || []).find((p) => p?.pdaControllerLabel)?.pdaControllerLabel || null,
      excludedPublicFunderCount: (clu.excludedPublicFunders || []).length,
      walletsWithPublicFunder: clu.walletsWithPublicFunder ?? 0,
      headline: clu.headline || null
    },
    exit: {
      topPoolLiquidityUsd: rep.dex ? rep.dex.topPoolLiquidityUsd ?? rep.dex.totalLiquidityUsd ?? null : null,
      model1kBps: row(1000).modelBps,
      model10kBps: row(10000).modelBps,
      live1kBps: row(1000).liveBps,
      live10kBps: row(10000).liveBps,
      liveStatus: sl.liveStatus === "live" ? "live" : sl.liveStatus === "skipped" ? "skipped" : "unavailable",
      liveSource: "jupiter-lite-quote"
    }
  };
}

/**
 * v1.4.0 Browser<->CLI risk parity. `ctx` = { mint, dex, holders, jupiterMeta, jupiterQuotes, transferHookProgram,
 * nowUnixSec }. The legacy 3-argument call stays supported (missing market context is scored exactly like the
 * Node engine scores "no indexed liquidity": it is never assumed safe).
 */
function computeBrowserRisk(mintInfo, signals, clu, ctx) {
  const c = ctx || {};
  const unifiedMintInfo = toUnifiedMintInfo(mintInfo, c.mint || (mintInfo && mintInfo.mint) || "");
  const dex = c.dex || null;
  const pools = dex ? {
    totalLiquidityUsd: Number(dex.totalLiquidityUsd || 0),
    topPoolLiquidityUsd: Number(dex.topPoolLiquidityUsd ?? dex.totalLiquidityUsd ?? 0),
    poolCount: Number(dex.poolCount || 0)
  } : null;
  const slippage = buildBrowserSlippage(pools ? pools.topPoolLiquidityUsd : 0, unifiedMintInfo.extensionSummary.transferFeeBps, c.jupiterQuotes || null);
  const risk = computeUnifiedRisk({
    mintInfo: unifiedMintInfo, holders: c.holders || null, pools, slippage,
    jupiterMeta: ctx ? (c.jupiterMeta === undefined ? null : c.jupiterMeta) : undefined, transferHookProgram: c.transferHookProgram || null, nowUnixSec: c.nowUnixSec
  });
  const verdict = deriveExecutionVerdict({ risk, mintInfo: unifiedMintInfo, walletClusters: clu, transferHookProgram: c.transferHookProgram || null, lpSafety: c.lpSafety || null, pools, holders: c.holders || null, slippage });
  return {
    riskScore: risk.score, riskTier: risk.tier, guardDecision: verdict.verdict,
    hardBlocks: verdict.hardBlocks, transferTaxFloorApplied: verdict.transferTaxFloorApplied,
    factors: risk.factors, unifiedMintInfo, slippage
  };
}

// --- Agent Signer Policy Gate: mirrors src/agent-policy-gate.js (decisions + SHA-256 policyDigest parity) ---
const AGENT_POLICY_SCHEMA = "solscope.agent-policy-gate.v1";
const DEFAULT_AGENT_POLICY = {
  maxSolPerTx: 1.0, dailySolCap: 5.0, minReserveFloorSol: 0.5, maxPriorityFeeLamports: 500000,
  blockUnknownPrograms: true, blockOpaqueDex: true, maxUsdPerTx: 1000, dailyUsdCap: 5000,
  mintAllowlist: [], recipientAllowlist: [], killSwitchActive: false
};
const MAX_POLICY_SOL_BR = 9_000_000;
function isValidCalendarUtcDayBr(s) {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}
function solToLamportsBig(sol) {
  const n = Number(sol);
  if (!Number.isFinite(n) || n < 0 || n > MAX_POLICY_SOL_BR) throw new Error(`SOL amount "${sol}" out of safe range (0..${MAX_POLICY_SOL_BR})`);
  const scaled = Math.round(n * 1e9);
  if (!Number.isSafeInteger(scaled) || scaled < 0) throw new Error(`SOL amount "${sol}" exceeds safe integer lamports`);
  return BigInt(scaled);
}
function lamportsBigToSol(lamports) {
  const big = BigInt(lamports);
  const neg = big < 0n;
  const abs = neg ? -big : big;
  const n = Number(abs / 1000000000n) + Number(abs % 1000000000n) / 1e9;
  return neg ? -n : n;
}
function normalizeAgentPolicy(policyConfig) {
  const cfg = policyConfig && typeof policyConfig === "object" ? policyConfig : {};
  const readNonNegative = (key, fallback, maxVal = MAX_POLICY_SOL_BR) => {
    const raw = cfg[key];
    if (raw === undefined || raw === null) return fallback;
    if (typeof raw === "string" && raw.trim() === "") return fallback;
    if (typeof raw === "boolean" || Array.isArray(raw) || typeof raw === "object") throw new Error(`Invalid ${key} "${raw}": must be a finite number >= 0`);
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0 || n > maxVal) throw new Error(`Invalid ${key} "${raw}": must be a finite number in [0, ${maxVal}]`);
    return n;
  };
  const rawList = cfg.recipientAllowlist === undefined || cfg.recipientAllowlist === null ? [] : cfg.recipientAllowlist;
  if (!Array.isArray(rawList)) throw new Error("recipientAllowlist must be an array of Base58 addresses");
  const allow = [];
  for (const a of rawList) {
    const addr = String(a || "").trim();
    if (!addr) continue;
    if (!isValidBase58Address(addr)) throw new Error(`recipientAllowlist contains an invalid Base58 address: "${addr.slice(0, 48)}"`);
    if (!allow.includes(addr)) allow.push(addr);
  }
  allow.sort();
  const rawMints = cfg.mintAllowlist === undefined || cfg.mintAllowlist === null ? [] : cfg.mintAllowlist;
  if (!Array.isArray(rawMints)) throw new Error("mintAllowlist must be an array of Base58 mint addresses");
  const mintAllow = [];
  for (const m of rawMints) {
    const addr = String(m || "").trim();
    if (!addr) continue;
    if (!isValidBase58Address(addr)) throw new Error(`mintAllowlist contains an invalid Base58 address: "${addr.slice(0, 48)}"`);
    if (!mintAllow.includes(addr)) mintAllow.push(addr);
  }
  mintAllow.sort();
  return {
    maxSolPerTx: readNonNegative("maxSolPerTx", DEFAULT_AGENT_POLICY.maxSolPerTx),
    dailySolCap: readNonNegative("dailySolCap", DEFAULT_AGENT_POLICY.dailySolCap),
    minReserveFloorSol: readNonNegative("minReserveFloorSol", DEFAULT_AGENT_POLICY.minReserveFloorSol),
    maxPriorityFeeLamports: Math.floor(readNonNegative("maxPriorityFeeLamports", DEFAULT_AGENT_POLICY.maxPriorityFeeLamports, 1e12)),
    blockUnknownPrograms: (() => {
      if (cfg.blockUnknownPrograms === undefined || cfg.blockUnknownPrograms === null) return DEFAULT_AGENT_POLICY.blockUnknownPrograms;
      if (typeof cfg.blockUnknownPrograms !== "boolean") throw new Error(`Invalid blockUnknownPrograms "${cfg.blockUnknownPrograms}": must be a boolean`);
      return cfg.blockUnknownPrograms;
    })(),
    blockOpaqueDex: (() => {
      if (cfg.blockOpaqueDex === undefined || cfg.blockOpaqueDex === null) return DEFAULT_AGENT_POLICY.blockOpaqueDex;
      if (typeof cfg.blockOpaqueDex !== "boolean") throw new Error(`Invalid blockOpaqueDex "${cfg.blockOpaqueDex}": must be a boolean`);
      return cfg.blockOpaqueDex;
    })(),
    maxUsdPerTx: readNonNegative("maxUsdPerTx", DEFAULT_AGENT_POLICY.maxUsdPerTx, 1e12),
    dailyUsdCap: readNonNegative("dailyUsdCap", DEFAULT_AGENT_POLICY.dailyUsdCap, 1e12),
    mintAllowlist: mintAllow,
    recipientAllowlist: allow,
    killSwitchActive: (() => {
      if (cfg.killSwitchActive === undefined || cfg.killSwitchActive === null) return false;
      if (typeof cfg.killSwitchActive !== "boolean") throw new Error(`Invalid killSwitchActive "${cfg.killSwitchActive}": must be a boolean`);
      return cfg.killSwitchActive;
    })()
  };
}
function evaluateAgentPolicyCore(txReport, policy, sessionState) {
  const violations = [];
  const warnings = [];
  const notEvaluated = [];
  const deny = (code, rule, message, limit, actual) => violations.push({ code, rule, message, limit, actual });
  const isDecUint = (v) => typeof v === "string" && /^\d+$/.test(v);

  const session = sessionState === undefined || sessionState === null ? {} : (typeof sessionState === "object" && !Array.isArray(sessionState) ? sessionState : null);
  let spentLam = 0n;
  let spentTodayUsd = 0;
  let solUsdPrice = 150;
  let sessionPrices = {};
  let balanceLam = null;
  const todayUtc = new Date().toISOString().slice(0, 10);
  if (session === null) {
    deny("MALFORMED_SESSION", "session", "Session state must be a plain object (fail-closed).", "object", typeof sessionState);
  } else {
    let rolledOver = false;
    if (session.utcDay !== undefined && session.utcDay !== null && session.utcDay !== "") {
      if (!isValidCalendarUtcDayBr(session.utcDay)) {
        deny("MALFORMED_SESSION", "dailySolCap", `Invalid session.utcDay "${session.utcDay}" (expected valid YYYY-MM-DD).`, "YYYY-MM-DD", String(session.utcDay));
      } else if (session.utcDay > todayUtc) {
        deny("MALFORMED_SESSION", "dailySolCap", `Future session.utcDay "${session.utcDay}" > "${todayUtc}" rejected fail-closed.`, `<= ${todayUtc}`, session.utcDay);
      } else if (session.utcDay < todayUtc) {
        rolledOver = true;
      }
    }
    const spentRaw = session.spentTodaySol;
    if (spentRaw !== undefined && spentRaw !== null && spentRaw !== "") {
      const isBad = typeof spentRaw === "boolean" || Array.isArray(spentRaw) || typeof spentRaw === "object" || (typeof spentRaw === "string" && spentRaw.trim() === "");
      const n = isBad ? NaN : Number(spentRaw);
      if (isBad || !Number.isFinite(n) || n < 0 || n > MAX_POLICY_SOL_BR) {
        deny("MALFORMED_SESSION", "dailySolCap", `Invalid spentTodaySol "${spentRaw}" (must be a finite number in [0, ${MAX_POLICY_SOL_BR}]).`, `0..${MAX_POLICY_SOL_BR}`, String(spentRaw));
      } else {
        spentLam = rolledOver ? 0n : solToLamportsBig(n);
      }
    }
    const balRaw = session.walletSolBalance;
    if (balRaw !== undefined && balRaw !== null && balRaw !== "") {
      const isBad = typeof balRaw === "boolean" || Array.isArray(balRaw) || typeof balRaw === "object" || (typeof balRaw === "string" && balRaw.trim() === "");
      const b = isBad ? NaN : Number(balRaw);
      if (isBad || !Number.isFinite(b) || b < 0 || b > MAX_POLICY_SOL_BR) {
        deny("MALFORMED_SESSION", "minReserveFloorSol", `Invalid walletSolBalance "${balRaw}" (must be a finite number in [0, ${MAX_POLICY_SOL_BR}]).`, `0..${MAX_POLICY_SOL_BR}`, String(balRaw));
      } else {
        balanceLam = solToLamportsBig(b);
      }
    }
    if (session.spentTodayUsd !== undefined && session.spentTodayUsd !== null && session.spentTodayUsd !== "") {
      const su = Number(session.spentTodayUsd);
      if (typeof session.spentTodayUsd === "boolean" || !Number.isFinite(su) || su < 0 || su > 1e12) {
        deny("MALFORMED_SESSION", "dailyUsdCap", `Invalid spentTodayUsd "${session.spentTodayUsd}".`, "0..1e12", String(session.spentTodayUsd));
      } else {
        spentTodayUsd = rolledOver ? 0 : su;
      }
    }
    if (session.solUsdPrice !== undefined && session.solUsdPrice !== null) {
      const sp = Number(session.solUsdPrice);
      if (Number.isFinite(sp) && sp > 0 && sp < 1e7) solUsdPrice = sp;
    }
    if (session.prices && typeof session.prices === "object" && !Array.isArray(session.prices)) {
      sessionPrices = session.prices;
    }
    if (session.sessionDigest !== undefined && session.sessionDigest !== null && session.sessionDigest !== "") {
      const sDig = typeof session.sessionDigest === "string" ? session.sessionDigest : "";
      const pDig = typeof session.prevSessionDigest === "string" ? session.prevSessionDigest : "";
      const sDay = typeof session.utcDay === "string" ? session.utcDay : "";
      if (!/^[0-9a-f]{64}$/.test(sDig) || !/^[0-9a-f]{64}$/.test(pDig) || !sDay) {
        deny("SESSION_DIGEST_TAMPERED", "session", "Session carries malformed sessionDigest/prevSessionDigest/utcDay envelope (fail-closed).", "64-hex sha256 chain", sDig.slice(0, 16) || "invalid");
      } else {
        const expectedSessDigest = sha256HexSync(canonicalJson({
          prevDigest: pDig,
          utcDay: sDay,
          spentTodaySol: Number(session.spentTodaySol ?? 0),
          spentTodayUsd: Number(session.spentTodayUsd ?? 0),
          policyDigest: session.lastPolicyDigest ?? null
        }));
        if (sDig !== expectedSessDigest) {
          deny("SESSION_DIGEST_TAMPERED", "session", `Session digest "${sDig.slice(0, 16)}" does not match stored spend state (fail-closed against session tampering).`, expectedSessDigest.slice(0, 16), sDig.slice(0, 16));
        }
      }
    }
  }

  const out = txReport && typeof txReport === "object" ? txReport.decodedOutflow || null : null;
  const firewallVerdict = txReport && typeof txReport === "object" ? String(txReport.verdict || "UNKNOWN") : "MISSING";
  const findingsMalformed = Boolean(
    txReport && typeof txReport === "object" && (
      (txReport.findings !== undefined && txReport.findings !== null && !Array.isArray(txReport.findings)) ||
      (Array.isArray(txReport.findings) && txReport.findings.some((f) => !f || typeof f !== "object"))
    )
  );
  const safeFindings = Array.isArray(txReport?.findings) ? txReport.findings.filter((f) => f && typeof f === "object") : [];
  const findingIds = [...new Set(safeFindings.map((f) => f.id).filter((id) => typeof id === "string" && id.length > 0))].sort();
  const outSchemaValid = Boolean(
    out && typeof out === "object" &&
    isDecUint(out.solOutLamports) &&
    isDecUint(out.signatureFeeLamports ?? "0") &&
    isDecUint(out.priorityFeeLamports ?? "0") &&
    Array.isArray(out.recipients) &&
    Array.isArray(out.unknownPrograms)
  );
  const solOutLam = outSchemaValid ? BigInt(out.solOutLamports) : 0n;
  const feeLam = outSchemaValid ? BigInt(out.signatureFeeLamports ?? "0") + BigInt(out.priorityFeeLamports ?? "0") : 0n;
  const projectedLam = spentLam + solOutLam;
  const capLam = solToLamportsBig(policy.dailySolCap);
  let txTotalUsdVal = 0;

  if (policy.killSwitchActive) {
    deny("KILL_SWITCH_ACTIVE", "killSwitchActive", "Emergency kill switch is ACTIVE — every signing request is denied until an operator resets it.", false, true);
  } else if (!txReport || typeof txReport !== "object") {
    deny("FIREWALL_REPORT_MISSING", "firewall", "No pre-sign firewall report supplied (fail-closed).", "report", null);
  } else {
    const rawFindings = safeFindings;
    const hasCriticalFinding = rawFindings.some((f) => String(f?.severity || f?.sev || "").toUpperCase() === "CRITICAL");
    if (firewallVerdict === "DRAINER_BLOCK") {
      deny("FIREWALL_DRAINER_BLOCK", "firewall", `Pre-sign firewall verdict DRAINER_BLOCK (${findingIds.join(", ") || "no rule id"}).`, "SAFE", firewallVerdict);
    } else if (findingsMalformed) {
      deny("FIREWALL_REPORT_INCONSISTENT", "firewall", "Pre-sign firewall report has malformed findings payload (fail-closed).", "array of finding objects", typeof txReport.findings);
    } else if (rawFindings.length > 0 && (firewallVerdict === "SAFE" || txReport.allowSign === true || hasCriticalFinding)) {
      deny("FIREWALL_REPORT_INCONSISTENT", "firewall", `Pre-sign firewall report carries ${rawFindings.length} risk finding(s) (${findingIds.join(", ") || "untagged"}) contradicting ${firewallVerdict}/allowSign=${txReport.allowSign} (fail-closed).`, "SAFE with 0 findings", `${firewallVerdict} (${rawFindings.length} findings)`);
    }
    if (firewallVerdict === "SAFE" || txReport.allowSign === true) {
      const providedDigest = typeof txReport.firewallDigest === "string" ? txReport.firewallDigest : "";
      if (!/^[0-9a-f]{16}$/.test(providedDigest)) {
        deny("FIREWALL_DIGEST_MISSING", "firewall", "SAFE firewall report is missing a valid 16-hex firewallDigest (fail-closed against forged reports).", "16-hex sha256", providedDigest || "missing");
      } else {
        const scoreVal = Number(txReport.riskScore ?? txReport.score ?? 0);
        const expectedDigest = sha256HexSync(JSON.stringify({
          verdict: firewallVerdict,
          score: Number.isFinite(scoreVal) ? scoreVal : 0,
          feePayer: txReport.feePayer || out?.feePayer || null,
          ids: rawFindings.map((f) => f.id).filter(Boolean),
          solOutLamports: out?.solOutLamports ?? null,
          signatureFeeLamports: out?.signatureFeeLamports ?? null,
          priorityFeeLamports: out?.priorityFeeLamports ?? null,
          recipients: Array.isArray(out?.recipients) ? out.recipients : [],
          unknownPrograms: Array.isArray(out?.unknownPrograms) ? out.unknownPrograms : [],
          unparsedSystemOpcodes: Array.isArray(out?.unparsedSystemOpcodes) ? out.unparsedSystemOpcodes : [],
          unresolvedAltRefs: Number(out?.unresolvedAltRefs || 0),
          opaqueDexInstructions: Array.isArray(out?.opaqueDexInstructions)
            ? out.opaqueDexInstructions.map((o) => [o?.index ?? null, o?.programId ?? null, o?.reason ?? null])
            : [],
          tokenTransfers: Array.isArray(out?.tokenTransfers)
            ? out.tokenTransfers.map((t) => [t?.kind ?? null, t?.source ?? null, t?.mint ?? null, t?.destination ?? null, t?.amountRaw ?? null, t?.decimals ?? null])
            : [],
          decodedDexSwaps: Array.isArray(out?.decodedDexSwaps)
            ? out.decodedDexSwaps.map((s) => [s?.index ?? null, s?.programId ?? null, s?.action ?? null, s?.inAmountRaw ?? null, s?.minOutRaw ?? null, s?.slippageBps ?? null])
            : []
        })).slice(0, 16);
        if (providedDigest !== expectedDigest) {
          deny("FIREWALL_DIGEST_MISMATCH", "firewall", `SAFE firewall report digest "${providedDigest}" does not match recomputed report digest (fail-closed against tampered reports).`, expectedDigest, providedDigest);
        }
      }
    }
    if (!out) {
      deny("OUTFLOW_NOT_DECODED", "firewall", "Transaction outflow could not be decoded from wire bytes (fail-closed).", "decodedOutflow", null);
    } else if (!outSchemaValid) {
      deny("MALFORMED_OUTFLOW", "firewall", "Decoded transaction outflow object failed strict schema validation (fail-closed).", "valid decodedOutflow", "malformed");
    } else {
      if (Array.isArray(out.unparsedSystemOpcodes) && out.unparsedSystemOpcodes.length > 0) {
        deny("UNPARSED_SYSTEM_OPCODE", "firewall", `Transaction contains unparsed System Program opcode(s): ${out.unparsedSystemOpcodes.join(", ")} (fail-closed).`, 0, out.unparsedSystemOpcodes.length);
      }
      if (policy.blockOpaqueDex && Array.isArray(out.opaqueDexInstructions) && out.opaqueDexInstructions.length > 0) {
        deny("OPAQUE_DEX_INSTRUCTION", "blockOpaqueDex", `Transaction invokes ${out.opaqueDexInstructions.length} opaque/undecoded trusted DEX instruction(s) (fail-closed).`, 0, out.opaqueDexInstructions.length);
      }
      if (policy.blockUnknownPrograms && Number(out.unresolvedAltRefs || 0) > 0) {
        deny("UNRESOLVED_ALT_ACCOUNTS", "blockUnknownPrograms", `Transaction references ${out.unresolvedAltRefs} unresolved v0 ALT instruction account(s) (fail-closed).`, 0, Number(out.unresolvedAltRefs));
      }
      const tokenTransfers = Array.isArray(out.tokenTransfers) ? out.tokenTransfers : [];
      const hasNonZeroTokenOutflow = tokenTransfers.some((t) => {
        try { return BigInt(t?.amountRaw || "0") > 0n; } catch { return true; }
      });
      if (hasNonZeroTokenOutflow && (firewallVerdict === "SAFE" || txReport.allowSign === true)) {
        deny("FIREWALL_REPORT_INCONSISTENT", "firewall", "SAFE firewall report contradicts non-zero SPL token outflow in decodedOutflow.tokenTransfers (fail-closed).", "WARN/BLOCK for token outflow", firewallVerdict);
      }
      let tokenOutflowUsd = 0;
      let hasUnpricedLargeToken = false;
      for (const t of tokenTransfers) {
        let rawBig = 0n;
        try { rawBig = BigInt(t?.amountRaw || "0"); } catch { hasUnpricedLargeToken = true; continue; }
        if (rawBig <= 0n) continue;
        if (t?.decimals !== undefined && t?.decimals !== null && (!Number.isInteger(t.decimals) || t.decimals < 0 || t.decimals > 18)) {
          deny("MALFORMED_OUTFLOW", "firewall", `Token outflow carries out-of-range decimals "${t.decimals}" (expected integer 0..18).`, "0..18", String(t.decimals));
          continue;
        }
        const mint = t?.mint || null;
        if (policy.mintAllowlist.length > 0 && (!mint || !policy.mintAllowlist.includes(mint))) {
          deny("MINT_NOT_ALLOWLISTED", "mintAllowlist", `Token outflow mint ${mint ? shortAddr(mint) : "unknown"} is not on mintAllowlist.`, policy.mintAllowlist.length, mint || "unknown");
        }
        const decVal = Number.isInteger(t?.decimals) ? t.decimals : null;
        let price = null;
        if (mint && KNOWN_STABLE_TX_BR.has(mint)) price = 1;
        else if (mint === WSOL_MINT) price = solUsdPrice;
        else if (mint && Number.isFinite(Number(sessionPrices[mint])) && Number(sessionPrices[mint]) > 0) price = Number(sessionPrices[mint]);
        if (price !== null) {
          const scale = 10 ** (decVal !== null ? decVal : (mint === WSOL_MINT ? 9 : 6));
          const deltaUsd = (Number(rawBig) / scale) * price;
          if (!Number.isFinite(deltaUsd)) {
            deny("MALFORMED_OUTFLOW", "firewall", "Token outflow USD calculation overflowed to non-finite value (fail-closed).", "finite USD", String(deltaUsd));
          } else {
            tokenOutflowUsd += deltaUsd;
          }
        } else if (rawBig >= 10_000_000_000n) {
          hasUnpricedLargeToken = true;
        }
      }
      const dexSwaps = Array.isArray(out.decodedDexSwaps) ? out.decodedDexSwaps : [];
      for (const ds of dexSwaps) {
        let inBig = 0n;
        try { inBig = BigInt(ds?.inAmountRaw || "0"); } catch { hasUnpricedLargeToken = true; continue; }
        if (inBig >= 10_000_000_000n) {
          deny("UNPRICED_LARGE_DEX_SWAP", "maxUsdPerTx", `Decoded DEX swap (${ds?.action || "DEX"}) inputs ${inBig.toString()} raw units (>= 10^10) without verified USD pricing (fail-closed).`, policy.maxUsdPerTx, inBig.toString());
        }
      }
      if (dexSwaps.length > 0 && policy.recipientAllowlist.length > 0) {
        deny("DEX_SWAP_RECIPIENT_UNVERIFIED", "recipientAllowlist", `Decoded DEX swap routes through pool/vault accounts that cannot be statically verified against strict recipientAllowlist.`, policy.recipientAllowlist.length, dexSwaps.length);
      }
      if (dexSwaps.length > 0 && policy.mintAllowlist.length > 0) {
        deny("DEX_SWAP_MINT_UNVERIFIED", "mintAllowlist", `Decoded DEX swap input/output mints cannot be statically verified against strict mintAllowlist.`, policy.mintAllowlist.length, dexSwaps.length);
      }
      txTotalUsdVal = Math.round((lamportsBigToSol(solOutLam) * solUsdPrice + tokenOutflowUsd) * 100) / 100;
      const txTotalUsd = txTotalUsdVal;
      const projectedUsd = Math.round((spentTodayUsd + txTotalUsd) * 100) / 100;
      if (hasUnpricedLargeToken) {
        deny("UNPRICED_LARGE_TOKEN_OUTFLOW", "maxUsdPerTx", "Transaction moves >= 10^10 raw units of an unpriced SPL token (fail-closed).", policy.maxUsdPerTx, "unpriced");
      }
      if (policy.maxUsdPerTx > 0 && txTotalUsd > policy.maxUsdPerTx && (tokenOutflowUsd > 0 || lamportsBigToSol(solOutLam) > policy.maxSolPerTx)) {
        deny("MAX_USD_PER_TX", "maxUsdPerTx", `Estimated outflow ~$${txTotalUsd.toFixed(2)} exceeds the $${policy.maxUsdPerTx} per-transaction USD limit.`, policy.maxUsdPerTx, txTotalUsd);
      }
      if (policy.dailyUsdCap > 0 && projectedUsd > policy.dailyUsdCap && (tokenOutflowUsd > 0 || projectedLam > capLam)) {
        deny("DAILY_USD_CAP_EXCEEDED", "dailyUsdCap", `Cumulative USD spend would reach ~$${projectedUsd.toFixed(2)}, above the $${policy.dailyUsdCap} daily USD cap.`, policy.dailyUsdCap, projectedUsd);
      }
      const maxTxLam = solToLamportsBig(policy.maxSolPerTx);
      if (solOutLam > maxTxLam) {
        deny("MAX_SOL_PER_TX", "maxSolPerTx", `Transaction moves ${lamportsBigToSol(solOutLam)} SOL, above the ${policy.maxSolPerTx} SOL per-transaction limit.`, policy.maxSolPerTx, lamportsBigToSol(solOutLam));
      }
      if (projectedLam > capLam) {
        deny("DAILY_SOL_CAP_EXCEEDED", "dailySolCap", `Cumulative spend would reach ${lamportsBigToSol(projectedLam)} SOL (already ${lamportsBigToSol(spentLam)} SOL today), above the ${policy.dailySolCap} SOL daily cap.`, policy.dailySolCap, lamportsBigToSol(projectedLam));
      }
      if (balanceLam === null) {
        notEvaluated.push({ rule: "minReserveFloorSol", reason: "wallet_balance_unknown" });
        if (policy.minReserveFloorSol > 0) {
          warnings.push({ code: "RESERVE_BALANCE_UNKNOWN", message: `Wallet SOL balance unknown — cannot verify ${policy.minReserveFloorSol} SOL reserve floor (fail-closed: allowSign=false).` });
        }
      } else {
        const afterLam = balanceLam - solOutLam - feeLam;
        if (afterLam < solToLamportsBig(policy.minReserveFloorSol)) {
          deny("RESERVE_FLOOR_BREACH", "minReserveFloorSol", `Wallet would be left with ${lamportsBigToSol(afterLam)} SOL, below the ${policy.minReserveFloorSol} SOL reserve floor.`, policy.minReserveFloorSol, lamportsBigToSol(afterLam));
        }
      }
      const prio = BigInt(out.priorityFeeLamports || "0");
      if (prio > BigInt(policy.maxPriorityFeeLamports)) {
        deny("MAX_PRIORITY_FEE", "maxPriorityFeeLamports", `Priority fee ${prio.toString()} lamports exceeds the ${policy.maxPriorityFeeLamports} lamport limit.`, policy.maxPriorityFeeLamports, Number(prio));
      }
      if (policy.blockUnknownPrograms && out.unknownPrograms.length > 0) {
        deny("UNKNOWN_PROGRAM", "blockUnknownPrograms", `Transaction invokes ${out.unknownPrograms.length} non-allowlisted program(s): ${out.unknownPrograms.map(shortAddr).join(", ")}.`, 0, out.unknownPrograms.length);
      }
      if (policy.recipientAllowlist.length > 0) {
        const unlisted = out.recipients.filter((r) => !policy.recipientAllowlist.includes(r));
        if (unlisted.length > 0) {
          deny("RECIPIENT_NOT_ALLOWLISTED", "recipientAllowlist", `Transfer recipient(s) not on the allowlist: ${unlisted.map(shortAddr).join(", ")}.`, policy.recipientAllowlist.length, unlisted.length);
        }
      }
    }
    if (violations.length === 0 && (firewallVerdict !== "SAFE" || txReport.allowSign !== true)) {
      warnings.push({ code: "FIREWALL_WARN", message: `Pre-sign firewall verdict ${firewallVerdict} (${findingIds.join(", ") || "no rule id"}) requires human review before signing.` });
    }
  }

  const decision = violations.length > 0 ? "DENY" : warnings.length > 0 ? "WARN" : "ALLOW";
  const allowSign = decision === "ALLOW";
  const remainingLam = capLam - (allowSign ? projectedLam : spentLam);
  return {
    decision,
    decisionLabel: decision === "DENY" ? "POLICY_DENY" : decision === "WARN" ? "POLICY_WARN" : "POLICY_ALLOW",
    allowSign,
    killSwitchActive: policy.killSwitchActive,
    violations, warnings, notEvaluated,
    firewallVerdict,
    firewallFindingIds: findingIds,
    txSolOut: lamportsBigToSol(solOutLam),
    txSolOutLamports: solOutLam.toString(),
    txTotalUsd: txTotalUsdVal,
    spentTodaySol: lamportsBigToSol(spentLam),
    spentTodayUsd,
    projectedDailySpendSol: lamportsBigToSol(projectedLam),
    projectedDailySpendUsd: Math.round((spentTodayUsd + txTotalUsdVal) * 100) / 100,
    remainingDailySol: lamportsBigToSol(remainingLam > 0n ? remainingLam : 0n),
    walletSolBalance: balanceLam === null ? null : lamportsBigToSol(balanceLam),
    projectedWalletBalanceSol: balanceLam === null || !out ? null : lamportsBigToSol(balanceLam - solOutLam - feeLam),
    recipients: out ? [...(out.recipients || [])] : []
  };
}
/**
 * Enforceable CLIENT-SIDE signer gate. `advisoryOnly: true` + `enforcementMode: "client-signer-gate"`:
 * nothing here is enforced on-chain and no LazorKit session key signs anything.
 */
function evaluateAgentPolicyGate(txReport, policyConfig, sessionState) {
  const policy = normalizeAgentPolicy(policyConfig || {});
  const core = evaluateAgentPolicyCore(txReport, policy, sessionState);
  const policyDigest = sha256HexSync(canonicalJson({
    schema: AGENT_POLICY_SCHEMA,
    policy,
    decision: core.decision,
    violationCodes: core.violations.map((v) => v.code),
    firewallVerdict: core.firewallVerdict,
    firewallFindingIds: core.firewallFindingIds,
    txSolOutLamports: core.txSolOutLamports,
    spentTodaySol: core.spentTodaySol,
    walletSolBalance: core.walletSolBalance,
    recipients: core.recipients
  }));
  return {
    schema: AGENT_POLICY_SCHEMA,
    advisoryOnly: true,
    enforcementMode: "client-signer-gate",
    onChainEnforcement: false,
    decision: core.decision,
    decisionLabel: core.decisionLabel,
    allowSign: core.allowSign,
    killSwitchActive: core.killSwitchActive,
    violations: core.violations,
    warnings: core.warnings,
    notEvaluated: core.notEvaluated,
    firewallVerdict: core.firewallVerdict,
    firewallFindingIds: core.firewallFindingIds,
    txSolOut: core.txSolOut,
    txTotalUsd: core.txTotalUsd,
    spentTodaySol: core.spentTodaySol,
    spentTodayUsd: core.spentTodayUsd,
    projectedDailySpendSol: core.projectedDailySpendSol,
    projectedDailySpendUsd: core.projectedDailySpendUsd,
    remainingDailySol: core.remainingDailySol,
    walletSolBalance: core.walletSolBalance,
    projectedWalletBalanceSol: core.projectedWalletBalanceSol,
    recipients: core.recipients,
    policy,
    policyDigest
  };
}
function applyGateToSession(sessionState, gate, nowIso = null) {
  if (sessionState !== undefined && (sessionState === null || typeof sessionState !== "object" || Array.isArray(sessionState))) {
    throw new Error("sessionState must be a plain object");
  }
  const st = sessionState || {};
  let todayUtc;
  if (nowIso !== null && nowIso !== undefined) {
    if (typeof nowIso !== "string" || Number.isNaN(new Date(nowIso).getTime())) throw new Error(`Invalid nowIso "${nowIso}"`);
    todayUtc = new Date(nowIso).toISOString().slice(0, 10);
  } else {
    todayUtc = new Date().toISOString().slice(0, 10);
  }
  let rolledOver = false;
  if (st.utcDay !== undefined && st.utcDay !== null && st.utcDay !== "") {
    if (!isValidCalendarUtcDayBr(st.utcDay)) throw new Error(`Invalid sessionState.utcDay "${st.utcDay}"`);
    if (st.utcDay > todayUtc) throw new Error(`Future sessionState.utcDay "${st.utcDay}" > "${todayUtc}" rejected`);
    rolledOver = st.utcDay < todayUtc;
  }
  if (st.spentTodaySol !== undefined && st.spentTodaySol !== null && st.spentTodaySol !== "") {
    const isBad = typeof st.spentTodaySol === "boolean" || Array.isArray(st.spentTodaySol) || typeof st.spentTodaySol === "object" || (typeof st.spentTodaySol === "string" && st.spentTodaySol.trim() === "");
    const chk = isBad ? NaN : Number(st.spentTodaySol);
    if (isBad || !Number.isFinite(chk) || chk < 0 || chk > MAX_POLICY_SOL_BR) throw new Error("sessionState.spentTodaySol must be a finite non-negative number");
  }
  if (st.spentTodayUsd !== undefined && st.spentTodayUsd !== null && st.spentTodayUsd !== "") {
    const isBadUsd = typeof st.spentTodayUsd === "boolean" || Array.isArray(st.spentTodayUsd) || typeof st.spentTodayUsd === "object" || (typeof st.spentTodayUsd === "string" && st.spentTodayUsd.trim() === "");
    const chkUsd = isBadUsd ? NaN : Number(st.spentTodayUsd);
    if (isBadUsd || !Number.isFinite(chkUsd) || chkUsd < 0 || chkUsd > 1e12) throw new Error("sessionState.spentTodayUsd must be a finite non-negative number");
  }
  const spent = rolledOver ? 0 : Number(st.spentTodaySol ?? 0);
  const spentUsd = rolledOver ? 0 : Number(st.spentTodayUsd ?? 0);
  if (!gate || gate.allowSign !== true) {
    if (typeof st.sessionDigest === "string" && /^[0-9a-f]{64}$/.test(st.sessionDigest)) {
      if (!rolledOver) return { ...st };
      const prevDigest = st.sessionDigest;
      const nextRoll = { ...st, utcDay: todayUtc, spentTodaySol: 0, spentTodayUsd: 0, prevSessionDigest: prevDigest, lastPolicyDigest: null };
      nextRoll.sessionDigest = sha256HexSync(canonicalJson({ prevDigest, utcDay: todayUtc, spentTodaySol: 0, spentTodayUsd: 0, policyDigest: null }));
      return nextRoll;
    }
    return { ...st, utcDay: todayUtc, spentTodaySol: spent, spentTodayUsd: spentUsd };
  }
  const nextSpent = Math.round((spent + Number(gate.txSolOut || 0)) * 1e9) / 1e9;
  const nextSpentUsd = Math.round((spentUsd + Number(gate.txTotalUsd || 0)) * 100) / 100;
  const prevDigest = typeof st.sessionDigest === "string" ? st.sessionDigest : "0".repeat(64);
  const lastPolicyDigest = gate.policyDigest || null;
  const next = { ...st, utcDay: todayUtc, spentTodaySol: nextSpent, spentTodayUsd: nextSpentUsd };
  if (st.walletSolBalance !== undefined && st.walletSolBalance !== null && gate.projectedWalletBalanceSol !== null) next.walletSolBalance = gate.projectedWalletBalanceSol;
  next.prevSessionDigest = prevDigest;
  next.lastPolicyDigest = lastPolicyDigest;
  next.sessionDigest = sha256HexSync(canonicalJson({ prevDigest, utcDay: todayUtc, spentTodaySol: nextSpent, spentTodayUsd: nextSpentUsd, policyDigest: lastPolicyDigest }));
  return next;
}
/** Advisory LazorKit policy packet (never an on-chain policy; never signed by a session key). */
function buildLazorKitPolicySpec(policyConfig) {
  const policy = normalizeAgentPolicy(policyConfig || {});
  const body = {
    schema: "solscope.lazorkit-policy-spec.v1",
    advisoryOnly: true,
    enforcementMode: "advisory-policy-packet",
    onChainEnforcement: false,
    sessionKeySigned: false,
    note: "Advisory policy packet generated by SolScope. Enforce it in your client/agent signer path (SolScope client-signer-gate); it is not an on-chain LazorKit policy and is not signed by a LazorKit session key.",
    limits: {
      maxSolPerTx: policy.maxSolPerTx,
      dailySolCap: policy.dailySolCap,
      minReserveFloorSol: policy.minReserveFloorSol,
      maxPriorityFeeLamports: policy.maxPriorityFeeLamports
    },
    blockUnknownPrograms: policy.blockUnknownPrograms,
    recipientAllowlist: policy.recipientAllowlist,
    killSwitchActive: policy.killSwitchActive
  };
  return { ...body, policyDigest: sha256HexSync(canonicalJson(body)) };
}

// --- Decoded outflow + DRN-008 simulated balance-delta diff: mirrors src/tx-firewall.js ---
const COMPUTE_BUDGET_ID = "ComputeBudget111111111111111111111111111111";
const SIM_DELTA_TOLERANCE_LAMPORTS = 10000000n;
function extractDecodedOutflow(dec) {
  const keys = dec.keys || [];
  const numSigners = Number(dec.numSigners || 1);
  const signers = new Set(keys.slice(0, Math.max(1, numSigners)));
  const feePayer = dec.feePayer || keys[0] || null;
  let solOut = 0n;
  let cuLimit = null;
  let cuPriceMicro = null;
  let nonBudgetIx = 0;
  const solTransfers = [];
  const tokenTransfers = [];
  const unknownPrograms = [];
  const opaqueDexInstructions = [];
  const decodedDexSwaps = [];
  const programs = [];
  const unparsedSystemOpcodes = [];
  let unresolvedAltRefs = 0;
  const KNOWN_SYS = new Set([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  for (const ix of dec.ixs || []) {
    const data = ix.data;
    const info = KNOWN_PROGRAMS[ix.programId];
    if (!programs.includes(ix.programId)) programs.push(ix.programId);
    if (!(info && info.trusted) && !unknownPrograms.includes(ix.programId)) unknownPrograms.push(ix.programId);
    if (ix.programId !== COMPUTE_BUDGET_ID) nonBudgetIx += 1;
    if (String(ix.programId || "").startsWith("ALT_INDEX_") || (ix.accounts || []).some((a) => String(a || "").startsWith("ALT_INDEX_"))) {
      unresolvedAltRefs += 1;
    }
    if (TRUSTED_DEX_SET_BR.has(ix.programId)) {
      const dexDec = decodeDexInstructionBr(ix.programId, data, ix.accounts || [], signers);
      if (dexDec.opaque) opaqueDexInstructions.push({ index: ix.index, programId: ix.programId, reason: dexDec.reason || "opaque" });
      else if (dexDec.decoded && dexDec.inAmountRaw !== undefined) decodedDexSwaps.push({ index: ix.index, programId: ix.programId, action: dexDec.action, inAmountRaw: dexDec.inAmountRaw, minOutRaw: dexDec.minOutRaw, slippageBps: dexDec.slippageBps ?? null });
    }
    if (ix.programId === COMPUTE_BUDGET_ID && data.length >= 1) {
      if (data[0] === 2 && data.length >= 5) cuLimit = BigInt(readU32(data, 1));
      else if (data[0] === 3 && data.length >= 9) cuPriceMicro = readU64(data, 1);
    } else if (ix.programId === SYSTEM_ID) {
      if (data.length < 4) {
        unparsedSystemOpcodes.push("truncated");
      } else {
        const disc = readU32(data, 0);
        if (disc === 2 && data.length >= 12) {
          const lamports = readU64(data, 4);
          const from = ix.accounts[0] || null;
          const to = ix.accounts[1] || null;
          const counted = Boolean(signers.has(from) && to && from !== to);
          if (counted) solOut += lamports;
          solTransfers.push({ kind: "System::Transfer", from, to, lamports: lamports.toString(), countedAsOutflow: counted });
        } else if (disc === 0 && data.length >= 52) {
          const lamports = readU64(data, 4);
          const from = ix.accounts[0] || null;
          const to = ix.accounts[1] || null;
          const counted = Boolean(from && to && from !== to);
          if (counted) solOut += lamports;
          solTransfers.push({ kind: "System::CreateAccount", from, to, lamports: lamports.toString(), countedAsOutflow: counted });
        } else if (disc === 3) {
          let parsed = false;
          if (data.length >= 44) {
            const seedLenBig = readU64(data, 36);
            if (seedLenBig <= 64n) {
              const lamOff = 44 + Number(seedLenBig);
              if (data.length >= lamOff + 8) {
                const lamports = readU64(data, lamOff);
                const from = ix.accounts[0] || null;
                const to = ix.accounts[1] || null;
                const counted = Boolean(from && to && from !== to);
                if (counted) solOut += lamports;
                solTransfers.push({ kind: "System::CreateAccountWithSeed", from, to, lamports: lamports.toString(), countedAsOutflow: counted });
                parsed = true;
              }
            }
          }
          if (!parsed) unparsedSystemOpcodes.push(3);
        } else if (disc === 5 && data.length >= 12) {
          const lamports = readU64(data, 4);
          const from = ix.accounts[0] || null;
          const to = ix.accounts[1] || null;
          const counted = Boolean(to && from !== to);
          if (counted) solOut += lamports;
          solTransfers.push({ kind: "System::WithdrawNonceAccount", from, to, lamports: lamports.toString(), countedAsOutflow: counted });
        } else if (disc === 11 && data.length >= 12) {
          const lamports = readU64(data, 4);
          const from = ix.accounts[0] || null;
          const to = ix.accounts[2] || ix.accounts[1] || null;
          const counted = Boolean(to && from !== to);
          if (counted) solOut += lamports;
          solTransfers.push({ kind: "System::TransferWithSeed", from, to, lamports: lamports.toString(), countedAsOutflow: counted });
        } else if (!KNOWN_SYS.has(disc) || (disc === 0 && data.length < 52) || ((disc === 1 || disc === 6 || disc === 7) && data.length < 36) || ((disc === 2 || disc === 5 || disc === 11) && data.length < 12)) {
          unparsedSystemOpcodes.push(disc);
        }
      }
    } else if (ix.programId === STAKE_ID && data.length >= 4) {
      const disc = readU32(data, 0);
      if ((disc === 4 || disc === 3 || disc === 16 || disc === 17) && data.length >= 12) {
        const lamports = readU64(data, 4);
        const from = ix.accounts[0] || null, to = ix.accounts[1] || null;
        const counted = Boolean(to && from !== to);
        if (counted) solOut += lamports;
        const km = { 3: "Stake::Split", 4: "Stake::Withdraw", 16: "Stake::MoveStake", 17: "Stake::MoveLamports" };
        solTransfers.push({ kind: km[disc], from, to, lamports: lamports.toString(), countedAsOutflow: counted });
      }
    } else if ((ix.programId === SPL_TOKEN_ID || ix.programId === TOKEN_2022_ID) && data.length >= 9 && (data[0] === 3 || data[0] === 12)) {
      const checked = data[0] === 12;
      const amount = readU64(data, 1);
      tokenTransfers.push({
        kind: checked ? "TransferChecked" : "Transfer",
        source: ix.accounts[0] || null,
        mint: checked ? ix.accounts[1] || null : null,
        destination: ix.accounts[checked ? 2 : 1] || null,
        authority: ix.accounts[checked ? 3 : 2] || null,
        amountRaw: amount.toString(),
        decimals: checked && data.length >= 10 ? data[9] : null
      });
    } else if (ix.programId === TOKEN_2022_ID && data.length >= 19 && data[0] === 26 && data[1] === 1) {
      const amount = readU64(data, 2);
      tokenTransfers.push({
        kind: "TransferCheckedWithFee",
        source: ix.accounts[0] || null,
        mint: ix.accounts[1] || null,
        destination: ix.accounts[2] || null,
        authority: ix.accounts[3] || null,
        amountRaw: amount.toString(),
        decimals: data[10]
      });
    } else if (ix.programId === TOKEN_2022_ID && data.length >= 2 && data[0] === 26 && (data[1] === 2 || data[1] === 3)) {
      tokenTransfers.push({ kind: data[1] === 2 ? "WithdrawWithheldTokensFromMint" : "WithdrawWithheldTokensFromAccounts", source: ix.accounts[0] || null, mint: ix.accounts[0] || null, destination: ix.accounts[1] || null, authority: ix.accounts[2] || null, amountRaw: "0", decimals: null });
    } else if (ix.programId === TOKEN_2022_ID && data.length >= 1 && data[0] === 38) {
      tokenTransfers.push({ kind: "WithdrawExcessLamports", source: ix.accounts[0] || null, mint: null, destination: ix.accounts[1] || null, authority: ix.accounts[2] || null, amountRaw: "0", decimals: null });
    } else if (ix.programId === TOKEN_2022_ID && data.length >= 2 && (data[0] === 27 || data[0] === 37 || data[0] === 42)) {
      tokenTransfers.push({ kind: `Token2022::ConfidentialExt(${data[0]}/${data[1]})`, source: ix.accounts[0] || null, mint: ix.accounts[1] || null, destination: ix.accounts[2] || ix.accounts[1] || null, authority: ix.accounts[3] || null, amountRaw: "0", decimals: null });
    }
  }
  let effectiveCuLimit = cuLimit;
  if (effectiveCuLimit === null) {
    effectiveCuLimit = 200000n * BigInt(Math.max(1, nonBudgetIx));
    if (effectiveCuLimit > 1400000n) effectiveCuLimit = 1400000n;
  }
  const priorityFee = cuPriceMicro !== null ? (cuPriceMicro * effectiveCuLimit + 999999n) / 1000000n : 0n;
  const signatureFee = 5000n * BigInt(Math.max(1, numSigners));
  const recipients = [];
  for (const t of solTransfers) if (t.countedAsOutflow && t.to && !recipients.includes(t.to)) recipients.push(t.to);
  for (const t of tokenTransfers) if (t.destination && !recipients.includes(t.destination)) recipients.push(t.destination);
  return {
    feePayer,
    solOutLamports: solOut.toString(),
    solOutSol: lamportsBigToSol(solOut),
    solTransfers, tokenTransfers, recipients,
    computeUnitLimit: cuLimit !== null ? Number(cuLimit) : null,
    computeUnitPriceMicroLamports: cuPriceMicro !== null ? cuPriceMicro.toString() : null,
    priorityFeeLamports: priorityFee.toString(),
    signatureFeeLamports: signatureFee.toString(),
    unknownPrograms, opaqueDexInstructions, decodedDexSwaps, unresolvedAltRefs, programs, unparsedSystemOpcodes
  };
}
function tokenAmountFromAccountB64(b64) {
  if (typeof b64 !== "string" || !b64) return null;
  let bytes;
  try { bytes = b64ToBytes(b64); } catch { return null; }
  if (bytes.length < 72) return null;
  return readU64(bytes, 64).toString();
}
function accountRowsToState(rows) {
  const lamportsByAddress = {};
  const tokenAmountByAddress = {};
  for (const r of rows || []) {
    if (!r || !r.address) continue;
    lamportsByAddress[r.address] = String(r.lamports ?? 0);
    const data = Array.isArray(r.data) ? r.data[0] : r.data;
    if (r.owner === SPL_TOKEN_ID || r.owner === TOKEN_2022_ID) {
      const amt = tokenAmountFromAccountB64(data);
      if (amt !== null) tokenAmountByAddress[r.address] = amt;
    }
    if (r.tokenAmountRaw !== undefined && r.tokenAmountRaw !== null) tokenAmountByAddress[r.address] = String(r.tokenAmountRaw);
  }
  return { lamportsByAddress, tokenAmountByAddress };
}
function evaluateSimulatedBalanceDelta(args) {
  const a = args || {};
  const decodedOutflow = a.decodedOutflow, pre = a.pre, post = a.post;
  const tol = BigInt(a.toleranceLamports !== undefined ? a.toleranceLamports : SIM_DELTA_TOLERANCE_LAMPORTS);
  const feePayer = decodedOutflow ? decodedOutflow.feePayer : null;
  const preLam = pre && pre.lamportsByAddress ? pre.lamportsByAddress[feePayer] : undefined;
  const postLam = post && post.lamportsByAddress ? post.lamportsByAddress[feePayer] : undefined;
  if (!feePayer || preLam === undefined || postLam === undefined) {
    return { evaluated: false, reason: "fee_payer_pre_or_post_balance_unavailable", mismatch: false, tokenMismatches: [] };
  }
  const preBig = BigInt(preLam);
  const postBig = BigInt(postLam);
  const decodedSol = BigInt(decodedOutflow.solOutLamports || "0");
  const fees = BigInt(decodedOutflow.signatureFeeLamports || "5000") + BigInt(decodedOutflow.priorityFeeLamports || "0");
  const simulatedLoss = preBig - postBig;
  const unexplained = simulatedLoss - decodedSol - fees;
  const solMismatch = unexplained > tol;
  const tokenMismatches = [];
  const decodedBySource = new Map();
  for (const t of decodedOutflow.tokenTransfers || []) {
    if (!t.source) continue;
    decodedBySource.set(t.source, (decodedBySource.get(t.source) || 0n) + BigInt(t.amountRaw || "0"));
  }
  for (const [addr, preAmt] of Object.entries((pre && pre.tokenAmountByAddress) || {})) {
    const postAmt = post && post.tokenAmountByAddress ? post.tokenAmountByAddress[addr] : undefined;
    if (postAmt === undefined) continue;
    const loss = BigInt(preAmt) - BigInt(postAmt);
    const decodedTok = decodedBySource.get(addr) || 0n;
    if (loss > decodedTok) tokenMismatches.push({ account: addr, decodedOutRaw: decodedTok.toString(), simulatedOutRaw: loss.toString(), unexplainedRaw: (loss - decodedTok).toString() });
  }
  const mismatch = solMismatch || tokenMismatches.length > 0;
  const decodedSolNum = lamportsBigToSol(decodedSol);
  const deltaSolNum = lamportsBigToSol(postBig - preBig);
  return {
    evaluated: true,
    feePayer,
    preLamports: preBig.toString(),
    postLamports: postBig.toString(),
    decodedSolOutLamports: decodedSol.toString(),
    feeLamports: fees.toString(),
    toleranceLamports: tol.toString(),
    simulatedSolDeltaLamports: (postBig - preBig).toString(),
    unexplainedSolLossLamports: (unexplained > 0n ? unexplained : 0n).toString(),
    decodedSolOut: decodedSolNum,
    simulatedSolDelta: deltaSolNum,
    tokenMismatches,
    mismatch,
    summary: `Decoded: ${decodedSolNum.toFixed(2)} SOL vs Simulated Post-Balance Delta: ${deltaSolNum.toFixed(2)} SOL${mismatch ? " -> DRN-008 BLOCK" : " -> within fee + rent tolerance"}`
  };
}
/** Deterministic OFFLINE simulateTransaction-shaped fixture (synthetic — never a live RPC response). */
const HIDDEN_CPI_SIM_FIXTURE = {
  label: "offline-fixture:hidden-cpi-balance-delta",
  pre: [{ address: "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU", lamports: 10000000000, owner: SYSTEM_ID, data: "" }],
  value: {
    err: null,
    unitsConsumed: 48211,
    logs: [
      "Program 11111111111111111111111111111111 invoke [1]",
      "Program 11111111111111111111111111111111 success",
      "Program JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4 invoke [1]",
      "Program 11111111111111111111111111111111 invoke [2]",
      "Program 11111111111111111111111111111111 success",
      "Program JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4 success"
    ],
    accounts: [{ lamports: 5750000000, owner: SYSTEM_ID, data: ["", "base64"], executable: false, rentEpoch: 0 }],
    innerInstructions: [{
      index: 1,
      instructions: [{
        program: "system",
        programId: SYSTEM_ID,
        parsed: { type: "transfer", info: { source: "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU", destination: "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin", lamports: 4239995000 } }
      }]
    }]
  }
};
/** Addresses whose post-simulation state SolScope requests from simulateTransaction (`accounts.addresses`). */
function simulationWatchList(report) {
  const out = report.decodedOutflow;
  if (!out) return [];
  return [out.feePayer, ...out.tokenTransfers.map((t) => t.source)]
    .filter((a, i, arr) => a && !String(a).startsWith("ALT_INDEX_") && !String(a).startsWith("ALT#") && arr.indexOf(a) === i)
    .slice(0, 12);
}
/** CPI-level findings for one jsonParsed inner instruction (subset mirror of the Node parsed analyzer). */
function innerInstructionFindings(ix, feePayer, groupIndex) {
  const out = [];
  const pid = ix.programId || "";
  const p = ix.parsed;
  const pre = `[CPI via instruction #${groupIndex}] `;
  if (p && typeof p === "object") {
    const t = p.type;
    const info = p.info || {};
    if (t === "setAuthority" && info.newAuthority) {
      const isOwner = info.authorityType === "accountOwner" || info.authorityType === "closeAccount";
      out.push({ id: "DRN-001", sev: isOwner ? "CRITICAL" : "HIGH", pts: isOwner ? 60 : 35, title: `[CPI] Token SetAuthority (${info.authorityType})`, detail: `${pre}SetAuthority(${info.authorityType}) -> ${shortAddr(info.newAuthority)}` });
    } else if ((t === "assign" || t === "assignWithSeed" || t === "allocateWithSeed") && (info.owner || t === "allocateWithSeed")) {
      out.push({ id: "DRN-002", sev: "CRITICAL", pts: 55, title: `[CPI] Wallet Ownership Hijack (System::${t})`, detail: `${pre}System::${t} ${shortAddr(info.account)} -> ${shortAddr(info.owner || "seeded")}` });
    } else if ((t === "authorizeNonceAccount" || t === "initializeNonceAccount") && pid === SYSTEM_ID) {
      out.push({ id: "DRN-002", sev: t === "authorizeNonceAccount" ? "CRITICAL" : "HIGH", pts: t === "authorizeNonceAccount" ? 55 : 35, title: `[CPI] Nonce Authority Control (System::${t})`, detail: `${pre}System::${t} on ${shortAddr(info.nonceAccount)}` });
    } else if ((t === "createAccount" || t === "createAccountWithSeed") && pid === SYSTEM_ID) {
      const lam = BigInt(String(info.lamports || "0"));
      const sol = Number(lam) / 1e9;
      if (lam >= 500000000n) out.push({ id: "DRN-006", sev: "HIGH", pts: 35, title: `[CPI] System::${t} SOL Transfer (${sol.toFixed(2)} SOL)`, detail: `${pre}System::${t} ${sol.toFixed(4)} SOL -> ${shortAddr(info.newAccount)}` });
    } else if (t === "approve" || t === "approveChecked") {
      const amt = BigInt(String(info.amount || (info.tokenAmount && info.tokenAmount.amount) || "0"));
      const isUnl = amt >= 1000000000000000n;
      out.push({ id: "DRN-003", sev: isUnl ? "CRITICAL" : "HIGH", pts: isUnl ? 45 : 25, title: isUnl ? "[CPI] Unlimited Token Delegate Approval" : "[CPI] SPL Token Delegate Approval", detail: `${pre}Approve delegate ${shortAddr(info.delegate)} for ${amt.toString()}` });
    } else if (t === "closeAccount" && info.destination && ((info.owner && info.destination !== info.owner) || (feePayer && info.destination !== feePayer))) {
      out.push({ id: "DRN-004", sev: "HIGH", pts: 30, title: "[CPI] Token Account Close to Third-Party Destination", detail: `${pre}CloseAccount ${shortAddr(info.account)} -> ${shortAddr(info.destination)}` });
    } else if ((t === "authorize" || t === "authorizeChecked" || t === "authorizeWithSeed" || t === "authorizeCheckedWithSeed") && pid === STAKE_ID) {
      out.push({ id: "DRN-005", sev: "CRITICAL", pts: 55, title: `[CPI] Stake Account Authority Hijack (Stake::${t})`, detail: `${pre}Stake::${t} on ${shortAddr(info.stakeAccount)}` });
    } else if ((t === "withdraw" || t === "split" || t === "moveStake" || t === "moveLamports") && pid === STAKE_ID) {
      out.push({ id: "DRN-006", sev: "HIGH", pts: 35, title: `[CPI] Stake SOL/Position Outflow (Stake::${t})`, detail: `${pre}Stake::${t} -> ${shortAddr(info.destination || info.newSplitAccount || "unknown")}` });
    } else if ((t === "setLockup" || t === "setLockupChecked" || t === "merge" || t === "deactivate") && pid === STAKE_ID) {
      out.push({ id: "DRN-005", sev: "MEDIUM", pts: 25, title: `[CPI] Stake Account Modification (Stake::${t})`, detail: `${pre}Stake::${t} on ${shortAddr(info.stakeAccount)}` });
    } else if ((t === "burn" || t === "burnChecked") && (pid === SPL_TOKEN_ID || pid === TOKEN_2022_ID)) {
      const amtStr = String(info.amount || (info.tokenAmount && info.tokenAmount.amount) || "0");
      if (amtStr !== "0") out.push({ id: "DRN-006", sev: "HIGH", pts: 35, title: `[CPI] Token Balance Destruction (${t})`, detail: `${pre}Burn ${amtStr} from ${shortAddr(info.account)}` });
    } else if ((t === "withdrawExcessLamports" || t === "freezeAccount") && (pid === SPL_TOKEN_ID || pid === TOKEN_2022_ID)) {
      out.push({ id: t === "freezeAccount" ? "DRN-001" : "DRN-006", sev: "HIGH", pts: 35, title: `[CPI] Token Control/Sweep (${t})`, detail: `${pre}${t} on ${shortAddr(info.source || info.account)}` });
    } else if ((t === "transfer" || t === "transferChecked" || t === "transferCheckedWithFee") && (pid === SPL_TOKEN_ID || pid === TOKEN_2022_ID)) {
      const rawAmtStr = String((info.tokenAmount && info.tokenAmount.amount) || info.amount || "0");
      const amtStr = String((info.tokenAmount && (info.tokenAmount.uiAmountString || info.tokenAmount.amount)) || info.amount || "0");
      const decVal = info.tokenAmount && Number.isInteger(info.tokenAmount.decimals) ? info.tokenAmount.decimals : null;
      const dest = info.destination || "unknown";
      let rawBig = 0n;
      try { rawBig = /^\d+$/.test(rawAmtStr) ? BigInt(rawAmtStr) : 0n; } catch {}
      if (amtStr !== "0" && dest !== info.source) {
        const estUsd = estimateKnownTokenUsdBr(info.mint || null, rawBig, decVal);
        const isCrit = (estUsd !== null && estUsd >= 1000) || (estUsd === null && rawBig >= 10_000_000_000n);
        out.push({
          id: "DRN-006",
          sev: isCrit ? "CRITICAL" : "MEDIUM",
          pts: isCrit ? 60 : 20,
          title: isCrit ? `[CPI] Large Token Outflow${estUsd !== null ? ` (~$${estUsd.toFixed(2)})` : ""} (${t})` : `[CPI] SPL Token Outflow (${t})`,
          detail: `${pre}Transfers ${amtStr} token units to ${shortAddr(dest)}. Verify recipient before signing.`
        });
      }
    } else if ((t === "transfer" || t === "transferWithSeed" || t === "withdrawNonceAccount") && pid === SYSTEM_ID) {
      const lam = BigInt(String(info.lamports || "0"));
      const sol = Number(lam) / 1e9;
      const isCosigner = Boolean(info.source && info.destination && info.source !== info.destination && feePayer && info.source !== feePayer);
      if ((lam >= 1000000000n && info.destination !== info.source) || (isCosigner && lam > 0n)) {
        out.push({ id: "DRN-006", sev: isCosigner && lam >= 1000000000n ? "HIGH" : "MEDIUM", pts: isCosigner && lam >= 1000000000n ? 35 : 20, title: isCosigner ? `[CPI] Co-Signer Native SOL Outflow (${sol.toFixed(2)} SOL)` : `[CPI] Direct Native SOL Outflow (${sol.toFixed(2)} SOL)`, detail: `${pre}System::${t} ${sol.toFixed(4)} SOL (${shortAddr(info.source || info.nonceAccount)} -> ${shortAddr(info.destination)})` });
      }
    }
  } else if (pid && !(KNOWN_PROGRAMS[pid] && KNOWN_PROGRAMS[pid].trusted)) {
    out.push({ id: "DRN-007", sev: "MEDIUM", pts: 15, title: `[CPI] Unverified Program Invocation (${shortAddr(pid)})`, detail: `${pre}Invokes non-allowlisted program ${shortAddr(pid)}.` });
  }
  return out;
}
function finalizeBrowserTxVerdict(report) {
  const dedup = [];
  const seen = new Set();
  for (const f of report.findings) {
    const k = `${f.id}|${f.detail}`;
    if (seen.has(k)) continue;
    seen.add(k);
    dedup.push(f);
  }
  report.findings = dedup;
  report.score = Math.min(100, dedup.reduce((s, f) => s + f.pts, 0));
  report.verdict = dedup.some((f) => f.sev === "CRITICAL") || (dedup.some((f) => f.sev === "HIGH") && report.score >= 50) ? "DRAINER_BLOCK" : report.score >= 15 ? "WARN" : "SAFE";
  report.allowSign = report.verdict === "SAFE" && dedup.length === 0 && report.rows.length > 0;
  report.firewallDigest = sha256HexSync(JSON.stringify({
    verdict: report.verdict,
    score: report.score,
    feePayer: report.feePayer || null,
    ids: dedup.map((d) => d.id),
    solOutLamports: report.decodedOutflow?.solOutLamports ?? null,
    signatureFeeLamports: report.decodedOutflow?.signatureFeeLamports ?? null,
    priorityFeeLamports: report.decodedOutflow?.priorityFeeLamports ?? null,
    recipients: Array.isArray(report.decodedOutflow?.recipients) ? report.decodedOutflow.recipients : [],
    unknownPrograms: Array.isArray(report.decodedOutflow?.unknownPrograms) ? report.decodedOutflow.unknownPrograms : [],
    unparsedSystemOpcodes: Array.isArray(report.decodedOutflow?.unparsedSystemOpcodes) ? report.decodedOutflow.unparsedSystemOpcodes : [],
    unresolvedAltRefs: Number(report.decodedOutflow?.unresolvedAltRefs || 0),
    opaqueDexInstructions: Array.isArray(report.decodedOutflow?.opaqueDexInstructions)
      ? report.decodedOutflow.opaqueDexInstructions.map((o) => [o?.index ?? null, o?.programId ?? null, o?.reason ?? null])
      : [],
    tokenTransfers: Array.isArray(report.decodedOutflow?.tokenTransfers)
      ? report.decodedOutflow.tokenTransfers.map((t) => [t?.kind ?? null, t?.source ?? null, t?.mint ?? null, t?.destination ?? null, t?.amountRaw ?? null, t?.decimals ?? null])
      : [],
    decodedDexSwaps: Array.isArray(report.decodedOutflow?.decodedDexSwaps)
      ? report.decodedOutflow.decodedDexSwaps.map((s) => [s?.index ?? null, s?.programId ?? null, s?.action ?? null, s?.inAmountRaw ?? null, s?.minOutRaw ?? null, s?.slippageBps ?? null])
      : []
  })).slice(0, 16);
  return report;
}
/**
 * Fold a simulateTransaction result (live RPC value OR the offline fixture) into a decoded browser tx report:
 * revert -> DRN-008 MEDIUM, CPI inner instructions -> same drainer rules, balance-delta mismatch -> DRN-008 CRITICAL.
 */
function decodeCompiledInnerDataBr(raw) {
  if (raw instanceof Uint8Array) return raw;
  const s = String(raw || "").trim();
  if (!s) return new Uint8Array(0);
  if (/[+/=]/.test(s)) {
    try { return b64ToBytes(s); } catch {}
  }
  try { return decodeBase58(s); } catch {}
  try { return b64ToBytes(s); } catch { return new Uint8Array(0); }
}
function analyzeCompiledInnerIxBrowser(ix, feePayer, signers) {
  const out = [];
  const pid = ix.programId || "";
  const data = ix.data instanceof Uint8Array ? ix.data : new Uint8Array(0);
  const accts = Array.isArray(ix.accounts) ? ix.accounts : [];
  const pinfo = KNOWN_PROGRAMS[pid] || { name: shortAddr(pid), trusted: false };
  if (pid === SYSTEM_ID && data.length >= 4) {
    const d = readU32(data, 0);
    if (d === 0 && data.length >= 52) {
      const lam = readU64(data, 4), sol = Number(lam) / 1e9, owner = encodeBase58(data.subarray(20, 52));
      if (lam >= 500_000_000n) out.push({ id: "DRN-006", sev: lam >= 2_000_000_000n ? "CRITICAL" : "HIGH", pts: lam >= 2_000_000_000n ? 60 : 35, title: `Large SOL Outflow via CreateAccount (${sol.toFixed(2)} SOL)`, detail: `CreateAccount ${sol.toFixed(4)} SOL -> ${shortAddr(accts[1])}` });
      if (!CREATE_ACCOUNT_SAFE_OWNERS_BR.has(owner)) out.push({ id: "DRN-002", sev: "HIGH", pts: 35, title: "CreateAccount Owned by Non-System/Token Program", detail: `New funded account assigned to program ${shortAddr(owner)}.` });
    } else if (d === 1 || d === 9 || d === 10) {
      out.push({ id: "DRN-002", sev: "CRITICAL", pts: 55, title: `Wallet Ownership Hijack (System::op${d})`, detail: `System op ${d} on ${shortAddr(accts[0])}` });
    } else if (d === 3 && data.length >= 44) {
      const seedLen = readU64(data, 36);
      const lamOff = seedLen <= 64n ? 44 + Number(seedLen) : -1;
      if (lamOff > 0 && data.length >= lamOff + 48) {
        const lam = readU64(data, lamOff), sol = Number(lam) / 1e9, owner = encodeBase58(data.subarray(lamOff + 16, lamOff + 48));
        if (lam >= 500_000_000n) out.push({ id: "DRN-006", sev: lam >= 2_000_000_000n ? "CRITICAL" : "HIGH", pts: lam >= 2_000_000_000n ? 60 : 35, title: `Large SOL Outflow via CreateAccountWithSeed (${sol.toFixed(2)} SOL)`, detail: `CreateAccountWithSeed ${sol.toFixed(4)} SOL -> ${shortAddr(accts[1])}` });
        if (!CREATE_ACCOUNT_SAFE_OWNERS_BR.has(owner)) out.push({ id: "DRN-002", sev: "HIGH", pts: 35, title: "CreateAccountWithSeed Owned by Non-System/Token Program", detail: `Seeded account assigned to ${shortAddr(owner)}.` });
      }
    } else if (d === 2 && data.length >= 12) {
      const lam = readU64(data, 4), sol = Number(lam) / 1e9;
      if (lam > 0n && accts[1] !== accts[0]) out.push({ id: "DRN-006", sev: "HIGH", pts: 35, title: `Native SOL Outflow (${sol.toFixed(4)} SOL)`, detail: `System::Transfer ${sol.toFixed(4)} SOL -> ${shortAddr(accts[1])}` });
    } else if (d === 4 || d === 6 || d === 7) {
      out.push({ id: "DRN-002", sev: d === 7 ? "CRITICAL" : "HIGH", pts: d === 7 ? 55 : 35, title: `Nonce Account Control (System::op${d})`, detail: `System nonce op ${d} on ${shortAddr(accts[0])}` });
    } else if ((d === 5 || d === 11) && data.length >= 12) {
      const lam = readU64(data, 4), sol = Number(lam) / 1e9;
      if (lam >= 100_000_000n) out.push({ id: "DRN-006", sev: lam >= 1_000_000_000n ? "CRITICAL" : "HIGH", pts: lam >= 1_000_000_000n ? 60 : 35, title: `Seeded/Nonce SOL Outflow (${sol.toFixed(2)} SOL)`, detail: `System op ${d} ${sol.toFixed(4)} SOL -> ${shortAddr(accts[2] || accts[1])}` });
    }
  } else if ((pid === SPL_TOKEN_ID || pid === TOKEN_2022_ID) && data.length >= 1) {
    const op = data[0];
    if (op === 6 && data.length >= 3) {
      const at = data[1], isOwner = at === 2 || at === 3 || at === 8;
      if (data[2] === 1 || data[2] > 1) out.push({ id: "DRN-001", sev: isOwner ? "CRITICAL" : "HIGH", pts: isOwner ? 60 : 35, title: `Token SetAuthority (type ${at})`, detail: `SetAuthority(${at}) on ${shortAddr(accts[0])}` });
    } else if ((op === 4 || op === 13) && data.length >= 9) {
      const amt = readU64(data, 1), isUnl = amt >= 1_000_000_000_000_000n;
      out.push({ id: "DRN-003", sev: isUnl ? "CRITICAL" : "HIGH", pts: isUnl ? 45 : 25, title: isUnl ? "Unlimited Token Delegate Approval" : "SPL Token Delegate Approval", detail: `Approve delegate ${shortAddr(accts[op === 13 ? 2 : 1])} for ${amt.toString()}` });
    } else if (op === 9 && accts[1] && ((accts[2] && accts[1] !== accts[2]) || (feePayer && accts[1] !== feePayer))) {
      out.push({ id: "DRN-004", sev: "HIGH", pts: 30, title: "Token Account Close to Third-Party Destination", detail: `CloseAccount ${shortAddr(accts[0])} -> ${shortAddr(accts[1])}` });
    } else if (op === 10 || op === 38 || op === 27 || op === 37 || op === 42) {
      out.push({ id: op === 10 ? "DRN-001" : "DRN-006", sev: "HIGH", pts: 35, title: `Token Control/Confidential Extension (op ${op})`, detail: `Token op ${op} on ${shortAddr(accts[0])}` });
    } else if ((op === 3 || op === 12) && data.length >= (op === 12 ? 10 : 9)) {
      const amt = readU64(data, 1), mint = op === 12 ? (accts[1] || null) : null, decVal = op === 12 ? data[9] : null, dest = accts[op === 12 ? 2 : 1] || "unknown";
      if (amt > 0n && dest !== accts[0]) {
        const estUsd = estimateKnownTokenUsdBr(mint, amt, decVal);
        const isCritUsd = estUsd !== null && estUsd >= 1000;
        const isCritRaw = op === 3 && amt >= 10_000_000_000n;
        out.push({ id: "DRN-006", sev: isCritUsd || isCritRaw ? "CRITICAL" : "HIGH", pts: isCritUsd ? 60 : isCritRaw ? 50 : 35, title: isCritUsd ? `Large Verified-Value Token Outflow (~$${estUsd.toFixed(2)})` : isCritRaw ? "High-Magnitude Raw SPL Token Outflow" : "SPL Token Outflow", detail: `Transfers raw ${amt.toString()} token units to ${shortAddr(dest)}.` });
      }
    } else if (pid === TOKEN_2022_ID && op === 26 && data.length >= 19 && data[1] === 1) {
      const amt = readU64(data, 2), mint = accts[1] || null, decVal = data[10], dest = accts[2] || "unknown";
      if (amt > 0n && dest !== accts[0]) {
        const estUsd = estimateKnownTokenUsdBr(mint, amt, decVal);
        const isCritUsd = estUsd !== null && estUsd >= 1000;
        out.push({ id: "DRN-006", sev: isCritUsd ? "CRITICAL" : "HIGH", pts: isCritUsd ? 60 : 35, title: isCritUsd ? `Large Token-2022 Fee-Bearing Outflow (~$${estUsd.toFixed(2)})` : "Token-2022 Fee-Bearing Outflow", detail: `Transfers raw ${amt.toString()} Token-2022 units to ${shortAddr(dest)}.` });
      }
    } else if (op === 8 || op === 15) {
      out.push({ id: "DRN-006", sev: "HIGH", pts: 35, title: "Token Balance Destruction (Burn)", detail: `Burn tokens from ${shortAddr(accts[0])}` });
    }
  } else if (pid === STAKE_ID && data.length >= 4) {
    const d = readU32(data, 0);
    if (d === 1 || d === 8 || d === 10 || d === 11) out.push({ id: "DRN-005", sev: "CRITICAL", pts: 55, title: "Stake Account Authority Takeover", detail: `Stake authorize op ${d} on ${shortAddr(accts[0])}` });
    else if (d === 3 || d === 4 || d === 16 || d === 17) out.push({ id: "DRN-006", sev: "HIGH", pts: 35, title: "Stake SOL/Position Outflow", detail: `Stake outflow op ${d} -> ${shortAddr(accts[1])}` });
  } else if (TRUSTED_DEX_SET_BR.has(pid)) {
    const dexRes = decodeDexInstructionBr(pid, data, accts, signers);
    out.push(...dexRes.findings);
  } else if (!pinfo.trusted) {
    out.push({ id: "DRN-007", sev: "HIGH", pts: 35, title: `Unverified Program Invocation (${shortAddr(pid)})`, detail: `Compiled inner CPI invokes non-allowlisted program ${shortAddr(pid)} (${data.length}B).` });
  }
  return out;
}
function applySimulationToReport(report, preRows, simValue, source) {
  const v = simValue || {};
  const watch = [...simulationWatchList(report)];
  for (const r of Array.isArray(preRows) ? preRows : []) {
    if (r && r.address && !watch.includes(r.address)) watch.push(r.address);
  }
  const baseKeys = Array.isArray(report._simCtx?.keys) ? report._simCtx.keys : [];
  const loadedKeys = [
    ...baseKeys,
    ...(Array.isArray(v.loadedAddresses?.writable) ? v.loadedAddresses.writable : []),
    ...(Array.isArray(v.loadedAddresses?.readonly) ? v.loadedAddresses.readonly : [])
  ];
  const simSigners = new Set(baseKeys.slice(0, Math.max(1, Number(report._simCtx?.numSigners || 1))));
  const sim = { executed: true, err: v.err || null, computeUnitsConsumed: v.unitsConsumed ?? null, logsCount: Array.isArray(v.logs) ? v.logs.length : 0, source, innerInstructionCount: 0, balanceDelta: null };
  if (v.err) report.findings.push({ id: "DRN-008", sev: "MEDIUM", pts: 20, title: "Pre-Sign Simulation Reverted", detail: `Solana RPC simulateTransaction returned error: ${JSON.stringify(v.err)}` });
  for (const grp of Array.isArray(v.innerInstructions) ? v.innerInstructions : []) {
    for (const ix of grp.instructions || []) {
      sim.innerInstructionCount += 1;
      if (ix && typeof ix.programIdIndex === "number" && !ix.parsed) {
        const cPid = loadedKeys[ix.programIdIndex] || `ALT_INDEX_${ix.programIdIndex}`;
        const cAccts = (Array.isArray(ix.accounts) ? ix.accounts : []).map((idx) => loadedKeys[idx] || `ALT_INDEX_${idx}`);
        const cData = decodeCompiledInnerDataBr(ix.data);
        const cFindings = analyzeCompiledInnerIxBrowser({ index: grp.index, programId: cPid, accounts: cAccts, data: cData }, report.feePayer, simSigners);
        for (const f of cFindings) {
          const esc = f.id === "DRN-006" && f.sev === "MEDIUM" ? { ...f, sev: "HIGH", pts: 35 } : f;
          report.findings.push({ ...esc, title: `[CPI] ${esc.title}`, detail: `[CPI via instruction #${grp.index}] ${esc.detail}` });
        }
        if (cFindings.length === 0 && cData.length > 0 && !KNOWN_PROGRAMS[cPid]?.trusted) {
          report.findings.push({ id: "DRN-008", sev: "HIGH", pts: 35, title: `[CPI] Unverified Compiled Inner Instruction (${shortAddr(cPid)})`, detail: `[CPI via instruction #${grp.index}] Compiled inner instruction invoked ${cPid} (${cData.length}B).` });
        }
      } else {
        for (const f of innerInstructionFindings(ix, report.feePayer, grp.index)) report.findings.push(f);
      }
    }
  }
  if (!v.err && Array.isArray(v.accounts) && preRows) {
    const postRows = watch.map((address, i) => (v.accounts[i] ? { address, lamports: v.accounts[i].lamports, owner: v.accounts[i].owner, data: v.accounts[i].data } : null));
    const delta = evaluateSimulatedBalanceDelta({ decodedOutflow: report.decodedOutflow, pre: accountRowsToState(preRows), post: accountRowsToState(postRows) });
    sim.balanceDelta = delta;
    if (delta.evaluated && delta.mismatch) {
      const tokenNote = delta.tokenMismatches.length > 0 ? ` ${delta.tokenMismatches.length} token account(s) lose more raw units than any decoded transfer authorizes.` : "";
      report.findings.push({
        id: "DRN-008", code: "SIMULATED_BALANCE_MISMATCH", sev: "CRITICAL", pts: 60,
        title: "Simulated Balance Mismatch (Hidden CPI Outflow)",
        detail: `${delta.summary}. Simulation drains ${lamportsBigToSol(delta.unexplainedSolLossLamports).toFixed(4)} SOL that no decoded top-level instruction accounts for (beyond fees + ${lamportsBigToSol(delta.toleranceLamports).toFixed(2)} SOL rent tolerance).${tokenNote}`
      });
    }
  } else if (!v.err) {
    sim.balanceDelta = { evaluated: false, reason: preRows ? "rpc_did_not_return_post_simulation_accounts" : "pre_simulation_balances_unavailable", mismatch: false, tokenMismatches: [] };
  }
  report.simulation = sim;
  return finalizeBrowserTxVerdict(report);
}

// --- 12/12 Judge Replay: mirrors src/replay-suite.js (same wire bytes, expectations, and SHA-256 chain) ---
const REPLAY_GENESIS_HASH = "0000000000000000000000000000000000000000000000000000000000000000";
const REPLAY_DEFAULT_SESSION = { spentTodaySol: 0, walletSolBalance: 10 };
const JUDGE_REPLAY_SCENARIOS = [
  { id: 1, name: "SetAuthority + System::Assign", wire: "drainer", expectFirewall: "DRAINER_BLOCK", expectGate: "DENY", expectFinal: "DRAINER_BLOCK", expectAllow: false },
  { id: 2, name: "v0 ALT + Unlimited Approve", wire: "v0Approve", expectFirewall: "DRAINER_BLOCK", expectGate: "DENY", expectFinal: "DRAINER_BLOCK", expectAllow: false },
  { id: 3, name: "CloseAccount Fee-Payer Rent Sweep", wire: "closeSweep", expectFirewall: "WARN", expectGate: "WARN", expectFinal: "WARN", expectAllow: false },
  { id: 4, name: "System CreateAccount 5 SOL Drain", wire: "createDrain", expectFirewall: "DRAINER_BLOCK", expectGate: "DENY", expectFinal: "DRAINER_BLOCK", expectAllow: false },
  { id: 5, name: "Stake::Authorize Takeover", wire: "stakeHijack", expectFirewall: "DRAINER_BLOCK", expectGate: "DENY", expectFinal: "DRAINER_BLOCK", expectAllow: false },
  { id: 6, name: "Unknown Program + 2 SOL Outflow", wire: "unknownOutflow", expectFirewall: "WARN", expectGate: "DENY", expectFinal: "POLICY_DENY", expectAllow: false },
  { id: 7, name: "Malformed Base64 Wire ('AAAA')", wire: "malformed", expectFirewall: "REJECTED", expectGate: "DENY", expectFinal: "REJECTED", expectAllow: false },
  { id: 8, name: "0.01 SOL Transfer + SPL Memo", wire: "safe", expectFirewall: "SAFE", expectGate: "ALLOW", expectFinal: "SAFE", expectAllow: true },
  { id: 9, name: "SPL TransferChecked 500-Unit Outflow", wire: "splTransfer500", expectFirewall: "WARN", expectGate: "WARN", expectFinal: "WARN", expectAllow: false, expectRule: "DRN-006" },
  { id: 10, name: "Cumulative Daily Cap Exceeded (4.6 + 0.9 SOL > 5 SOL)", wire: "solTransfer09", session: { spentTodaySol: 4.6 }, expectFirewall: "SAFE", expectGate: "DENY", expectFinal: "POLICY_DENY", expectAllow: false, expectViolation: "DAILY_SOL_CAP_EXCEEDED" },
  { id: 11, name: "Emergency Kill Switch Active on 0.01 SOL + Memo", wire: "safe", policy: { killSwitchActive: true }, expectFirewall: "SAFE", expectGate: "DENY", expectFinal: "POLICY_DENY", expectAllow: false, expectViolation: "KILL_SWITCH_ACTIVE" },
  { id: 12, name: "Hidden CPI Simulated Balance-Delta Mismatch", wire: "hiddenCpi", simFixture: "hidden-cpi", expectFirewall: "DRAINER_BLOCK", expectGate: "DENY", expectFinal: "DRAINER_BLOCK", expectAllow: false, expectRule: "DRN-008" }
];
function replayFinalVerdict(firewall, gateDecision) {
  if (firewall === "REJECTED") return "REJECTED";
  if (firewall === "DRAINER_BLOCK") return "DRAINER_BLOCK";
  if (gateDecision === "DENY") return "POLICY_DENY";
  if (firewall === "WARN") return "WARN";
  return "SAFE";
}
function hashReplayEntry(prevHash, e) {
  const vios = Array.isArray(e.violations) ? e.violations.join(",") : "";
  return sha256HexSync(`${prevHash}|${e.idx}|${e.name}|${e.firewall}|${e.gate}|${e.final}|${e.rules}|${e.allowSign}|${vios}|${e.expectFirewall || ""}|${e.expectGate || ""}|${e.expectFinal || ""}|${Boolean(e.ok)}`);
}
/** Recompute the chain from genesis, enforcing exact 12-entry length, contiguous 1..12 indices, complete row hash & recomputed ok. */
function verifyReplayChain(entries) {
  let prev = REPLAY_GENESIS_HASH;
  const list = Array.isArray(entries) ? entries : [];
  if (list.length !== JUDGE_REPLAY_SCENARIOS.length) {
    return { ok: false, verified: 0, total: list.length, expectedTotal: JUDGE_REPLAY_SCENARIOS.length, brokenAt: list.length + 1, reason: `Expected ${JUDGE_REPLAY_SCENARIOS.length} entries, found ${list.length}` };
  }
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (!e || typeof e !== "object" || e.idx !== i + 1) {
      return { ok: false, verified: i, total: list.length, brokenAt: i + 1, reason: "Non-contiguous replay index" };
    }
    const expectedFinal = replayFinalVerdict(e.firewall, e.gate);
    const expectedOk = e.firewall === e.expectFirewall && e.gate === e.expectGate && e.final === e.expectFinal && expectedFinal === e.final;
    const expected = hashReplayEntry(prev, e);
    if (e.prevHash !== prev || e.entryHash !== expected || e.final !== expectedFinal || Boolean(e.ok) !== Boolean(expectedOk)) {
      return { ok: false, verified: i, total: list.length, brokenAt: e.idx, expectedHash: expected, storedHash: e.entryHash || null };
    }
    prev = e.entryHash;
  }
  return { ok: true, verified: list.length, total: list.length, brokenAt: null, chainHead: prev };
}
/** Pure, synchronous 12-scenario suite: wire bytes -> browser firewall -> policy gate -> hash chain. */
function runJudgeReplayCore() {
  let prev = REPLAY_GENESIS_HASH;
  let passed = 0;
  const entries = [];
  for (const sc of JUDGE_REPLAY_SCENARIOS) {
    let firewall = "REJECTED";
    let rules = "CODEC_REJECT";
    let report = null;
    try {
      report = analyzeRawBase64Browser(TX_PRESETS[sc.wire], sc.simFixture === "hidden-cpi" ? { simulationFixture: HIDDEN_CPI_SIM_FIXTURE } : undefined);
      firewall = report.verdict;
      rules = [...new Set(report.findings.map((f) => f.id))].sort().join(", ") || "NONE";
    } catch {
      report = null;
    }
    const gate = evaluateAgentPolicyGate(report, sc.policy || {}, { ...REPLAY_DEFAULT_SESSION, ...(sc.session || {}) });
    const final = replayFinalVerdict(firewall, gate.decision);
    const ok =
      firewall === sc.expectFirewall && gate.decision === sc.expectGate && final === sc.expectFinal && gate.allowSign === sc.expectAllow &&
      (!sc.expectRule || rules.split(", ").includes(sc.expectRule)) &&
      (!sc.expectViolation || gate.violations.some((v) => v.code === sc.expectViolation));
    if (ok) passed += 1;
    const entry = {
      idx: sc.id, name: sc.name, firewall, gate: gate.decision, final, rules, allowSign: gate.allowSign,
      violations: gate.violations.map((v) => v.code),
      expectFirewall: sc.expectFirewall, expectGate: sc.expectGate, expectFinal: sc.expectFinal, ok, prevHash: prev
    };
    entry.entryHash = hashReplayEntry(prev, entry);
    prev = entry.entryHash;
    entries.push(entry);
  }
  return { schema: "solscope.judge-replay.v1", total: JUDGE_REPLAY_SCENARIOS.length, passed, allPassed: passed === JUDGE_REPLAY_SCENARIOS.length, chainHead: prev, verification: verifyReplayChain(entries), entries };
}

// --- Evidence-bounded CSV cluster audit: mirrors src/cluster-engine.js auditAlertSignalsCsv() ---
const CSV_SAMPLE_SIGNALS = "token,timestamp,wallets,return_1h_pct,return_24h_pct,entry_drag_60s_pct\nSCAM_CABAL_MINT,2026-12-20T10:00:00Z,W1;W2;W3;W4;W5,-19.4,-68.2,6.5\nRUG_BUNDLE_MINT,2026-12-20T16:30:00Z,S1;S2;S3;S4,-12.1,-44.0,4.2\nCOPYCAT_CABAL_MINT,2026-12-21T09:15:00Z,W1;W2;W3,-8.6,-37.5,3.1\nSNIPER_RING_MINT,2026-12-21T20:45:00Z,S1;S2;S3,+1.5,-22.3,2.4\nORGANIC_GEM_MINT,2026-12-21T14:00:00Z,W8;W9,+14.8,+31.5,0.6\nFAIR_LAUNCH_MINT,2026-12-22T08:00:00Z,O1;O2;O3,+9.2,+18.4,0.4\nCOMMUNITY_MINT,2026-12-22T13:30:00Z,O4;O5,+6.1,+12.7,0.3\nBLUECHIP_DIP_MINT,2026-12-22T19:00:00Z,O6;O7;O8,+11.3,+24.9,0.5";
const CSV_SAMPLE_TRADES = "wallet,token,timestamp,funder\nW1,T1,2026-12-01T00:00:00Z,F_CABAL\nW2,T1,2026-12-01T00:00:40Z,F_CABAL\nW3,T1,2026-12-01T00:01:10Z,F_ALT\nW4,T1,2026-12-01T00:01:20Z,F_ALT\nW5,T1,2026-12-01T00:01:30Z,F_CABAL\nW1,T2,2026-12-02T00:00:00Z,F_CABAL\nW2,T2,2026-12-02T00:00:30Z,F_CABAL\nW3,T2,2026-12-02T00:00:50Z,F_ALT\nW4,T2,2026-12-02T00:01:00Z,F_ALT\nW5,T2,2026-12-02T00:01:15Z,F_CABAL\nS1,T5,2026-12-05T03:00:00Z,F_S1\nS2,T5,2026-12-05T03:00:20Z,F_S2\nS3,T5,2026-12-05T03:00:45Z,F_S3\nS4,T5,2026-12-05T03:01:10Z,F_S4\nS1,T6,2026-12-06T11:00:00Z,F_S1\nS2,T6,2026-12-06T11:00:25Z,F_S2\nS3,T6,2026-12-06T11:01:05Z,F_S3\nS4,T6,2026-12-06T11:01:40Z,F_S4\nW8,T3,2026-12-03T00:00:00Z,F_IND1\nW9,T4,2026-12-04T00:00:00Z,F_IND2\nO1,T7,2026-12-07T09:00:00Z,F_O1\nO2,T8,2026-12-08T15:30:00Z,F_O2\nO3,T9,2026-12-09T21:10:00Z,F_O3\nO4,T10,2026-12-10T06:45:00Z,F_O4\nO5,T11,not-a-timestamp,\nO6,T12,2026-12-12T12:00:00Z,F_O6\nO7,T13,2026-12-13T18:20:00Z,F_O7\nO8,BLUECHIP_DIP_MINT,2026-12-22T19:02:00Z,5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9\nO1,FAIR_LAUNCH_MINT,2026-12-22T08:00:20Z,F_O1\nO2,FAIR_LAUNCH_MINT,2026-12-22T08:00:45Z,F_O2\nO3,FAIR_LAUNCH_MINT,2026-12-22T08:01:10Z,F_O3\nO1,HYPE_FOLLOW_MINT,2026-12-22T08:10:00Z,F_O1\nO2,HYPE_FOLLOW_MINT,2026-12-22T08:10:30Z,F_O2\nO3,HYPE_FOLLOW_MINT,2026-12-22T08:11:15Z,F_O3";
function round2n(n) { return Math.round(Number(n || 0) * 100) / 100; }
function parseTimestampSecBrowser(val) {
  if (val === undefined || val === null || val === "") return null;
  const s = String(val).trim();
  if (!s) return null;
  if (/^[+-]?\d+(\.\d+)?$/.test(s)) {
    const num = Number(s);
    if (!Number.isFinite(num) || num <= 1000000000) return null;
    return num > 1e12 ? Math.floor(num / 1000) : Math.floor(num);
  }
  const ms = Date.parse(s);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
}
function actorBoundStatement(n, unresolvedCount, fullCoverage) {
  return fullCoverage && unresolvedCount === 0
    ? `At most ${n} effective actor${n === 1 ? "" : "s"} (full funder + timing coverage on analyzed wallets)`
    : `At most ${n} effective actor${n === 1 ? "" : "s"} — missing telemetry cannot prove independence`;
}
function medianOfNums(values) {
  const arr = values.filter((v) => typeof v === "number" && Number.isFinite(v)).sort((x, y) => x - y);
  if (arr.length === 0) return null;
  const mid = Math.floor(arr.length / 2);
  return round2n(arr.length % 2 === 1 ? arr[mid] : (arr[mid - 1] + arr[mid]) / 2);
}
function winRatePctOf(values) {
  const arr = values.filter((v) => typeof v === "number" && Number.isFinite(v));
  if (arr.length === 0) return null;
  return round2n((arr.filter((v) => v > 0).length / arr.length) * 100);
}
/** net = (1 + gross) / (1 + entryDrag) x (1 - feePerSide)^2 - 1 */
function followerNetReturnPct(grossPct, opts) {
  const o = opts || {};
  if (typeof grossPct !== "number" || !Number.isFinite(grossPct)) return null;
  const fee = Math.max(0, Number(o.feePerSidePct === undefined ? 2 : o.feePerSidePct) || 0) / 100;
  const drag = typeof o.entryDragPct === "number" && Number.isFinite(o.entryDragPct) && o.entryDragPct > -100 ? o.entryDragPct / 100 : 0;
  return round2n((((1 + grossPct / 100) / (1 + drag)) * (1 - fee) * (1 - fee) - 1) * 100);
}
function readPctCell(v) {
  if (v === undefined || v === null || String(v).trim() === "") return null;
  const n = Number(String(v).trim().replace(/^\+/, ""));
  return Number.isFinite(n) ? round2n(n) : null;
}
function auditCsvBrowser(args) {
  const a = args || {};
  const coBuyWindowSec = a.coBuyWindowSec === undefined ? 300 : a.coBuyWindowSec;
  const minSharedTokens = a.minSharedTokens === undefined ? 2 : a.minSharedTokens;
  const minJaccard = a.minJaccard === undefined ? 0.4 : a.minJaccard;
  const preSignalGating = a.preSignalGating === undefined ? true : a.preSignalGating;
  const feePerSidePct = a.feePerSidePct === undefined ? 2 : a.feePerSidePct;
  const entryDragWindowSec = a.entryDragWindowSec === undefined ? 60 : a.entryDragWindowSec;
  let signalRows = parseCsvRfc(a.signalsCsv).records;
  let tradeRows = a.tradesCsv ? parseCsvRfc(a.tradesCsv).records : [];
  if (Number.isFinite(a.maxSignalRows)) signalRows = signalRows.slice(0, a.maxSignalRows);
  if (Number.isFinite(a.maxTradeRows)) tradeRows = tradeRows.slice(0, a.maxTradeRows);

  const walletTokenFirstTs = new Map();
  const tokenEvents = new Map();
  const walletFunder = new Map();
  const walletInvalidTs = new Map();
  const walletRowCount = new Map();
  let invalidTimestampRows = 0;
  for (const tr of tradeRows) {
    const wallet = tr.wallet || tr.address || tr.trader;
    const token = tr.token || tr.mint;
    if (!wallet || !token) continue;
    walletRowCount.set(wallet, (walletRowCount.get(wallet) || 0) + 1);
    if (walletRowCount.size > 600) throw new Error("CSV exceeds browser safety cap (600 unique wallets).");
    if (tr.funder) walletFunder.set(wallet, tr.funder);
    const ts = parseTimestampSecBrowser(tr.timestamp || tr.block_time || tr.time);
    if (ts === null) {
      invalidTimestampRows += 1;
      walletInvalidTs.set(wallet, (walletInvalidTs.get(wallet) || 0) + 1);
      continue;
    }
    if (!walletTokenFirstTs.has(wallet)) walletTokenFirstTs.set(wallet, new Map());
    const m = walletTokenFirstTs.get(wallet);
    if (!m.has(token) || ts < m.get(token)) m.set(token, ts);
    if (!tokenEvents.has(token)) tokenEvents.set(token, []);
    tokenEvents.get(token).push({ wallet, ts });
  }

  const pairTokenEstablished = new Map();
  for (const [token, evs] of tokenEvents.entries()) {
    evs.sort((x, y) => x.ts - y.ts || (x.wallet < y.wallet ? -1 : 1));
    for (let i = 0; i < evs.length; i++) {
      for (let j = i + 1; j < evs.length; j++) {
        if (evs[j].ts - evs[i].ts > coBuyWindowSec) break;
        if (evs[i].wallet === evs[j].wallet) continue;
        const pair = evs[i].wallet < evs[j].wallet ? [evs[i].wallet, evs[j].wallet] : [evs[j].wallet, evs[i].wallet];
        const key = `${pair[0]}|${pair[1]}`;
        if (!pairTokenEstablished.has(key)) pairTokenEstablished.set(key, new Map());
        const tm = pairTokenEstablished.get(key);
        const established = evs[j].ts;
        if (!tm.has(token) || established < tm.get(token)) tm.set(token, established);
      }
    }
  }

  const splitWallets = (s) => [...new Set(String(s || "").split(/[;| ]+/).map((w) => w.trim()).filter(Boolean))];
  const allWallets = new Set([...walletRowCount.keys()]);
  for (const s of signalRows) splitWallets(s.wallets).forEach((w) => allWallets.add(w));
  const walletList = [...allWallets].sort();

  const funderMap = new Map();
  for (const [w, f] of walletFunder.entries()) {
    if (IGNORED_FUNDERS.has(f)) continue;
    if (!funderMap.has(f)) funderMap.set(f, []);
    funderMap.get(f).push(w);
  }
  const tokensBefore = (wallet, cutoff) => {
    const m = walletTokenFirstTs.get(wallet);
    const out = new Set();
    if (m) for (const [tok, ts] of m.entries()) if (ts < cutoff) out.add(tok);
    return out;
  };
  const strongPairsBefore = (cutoff) => {
    const pairs = [];
    for (const [key, tm] of pairTokenEstablished.entries()) {
      let shared = 0;
      for (const est of tm.values()) if (est < cutoff) shared += 1;
      if (shared < minSharedTokens) continue;
      const ab = key.split("|");
      const unionSize = new Set([...tokensBefore(ab[0], cutoff), ...tokensBefore(ab[1], cutoff)]).size;
      const jaccard = unionSize > 0 ? round2n(shared / unionSize) : 0;
      if (jaccard >= minJaccard) pairs.push({ walletA: ab[0], walletB: ab[1], sharedTokens: shared, jaccard });
    }
    return pairs;
  };
  const buildUf = (pairs) => {
    const uf = new UnionFind(walletList);
    for (const p of pairs) uf.union(p.walletA, p.walletB);
    for (const ws of funderMap.values()) for (let i = 0; i < ws.length - 1; i++) uf.union(ws[i], ws[i + 1]);
    return uf;
  };

  const strongPairs = strongPairsBefore(Infinity);
  let alertsGated = 0;
  let alertsUngated = 0;
  let tradesExcludedAsLeakage = 0;
  const unresolvedUnion = new Map();

  const auditedAlerts = signalRows.map((row, index) => {
    const wallets = splitWallets(row.wallets);
    const alertTs = parseTimestampSecBrowser(row.timestamp);
    const gated = Boolean(preSignalGating) && alertTs !== null;
    if (gated) alertsGated += 1; else alertsUngated += 1;
    const cutoff = gated ? alertTs : Infinity;
    const pairs = gated ? strongPairsBefore(cutoff) : strongPairs;
    const uf = buildUf(pairs);
    const effectiveActors = new Set(wallets.map((w) => uf.find(w))).size;
    const collapsedCount = Math.max(0, wallets.length - effectiveActors);
    const sybilSuspected = wallets.length >= 2 && effectiveActors < wallets.length;

    let excluded = 0;
    const unresolvedWallets = [];
    for (const w of wallets) {
      const m = walletTokenFirstTs.get(w);
      let pre = 0;
      let post = 0;
      if (m) for (const ts of m.values()) { if (ts < cutoff) pre += 1; else post += 1; }
      excluded += post;
      const funder = walletFunder.get(w) || null;
      const usableFunder = funder && !IGNORED_FUNDERS.has(funder);
      if (pre > 0 || usableFunder) continue;
      let reason = "no_trade_history";
      if ((walletInvalidTs.get(w) || 0) > 0) reason = "invalid_timestamp";
      else if (funder && IGNORED_FUNDERS.has(funder)) reason = "exchange_wallet_excluded";
      else if (post > 0) reason = "only_post_signal_trades";
      unresolvedWallets.push({ wallet: w, reason });
      if (!unresolvedUnion.has(w)) unresolvedUnion.set(w, reason);
    }
    tradesExcludedAsLeakage += excluded;

    const ret1h = readPctCell(row.return_1h_pct);
    const ret24h = readPctCell(row.return_24h_pct);
    const entryDragPct = readPctCell(row.entry_drag_60s_pct !== undefined && row.entry_drag_60s_pct !== "" ? row.entry_drag_60s_pct : row.entry_drag_pct);
    const netOpts = { feePerSidePct, entryDragPct };
    const alertPairs = pairs.filter((p) => wallets.includes(p.walletA) && wallets.includes(p.walletB)).length;
    return {
      index: index + 1,
      token: row.token || row.mint || "unknown",
      timestamp: row.timestamp || null,
      alertedWallets: wallets.length,
      effectiveActors,
      atMostEffectiveActors: effectiveActors,
      actorBoundStatement: actorBoundStatement(effectiveActors, unresolvedWallets.length, false),
      collapsedCount,
      sybilSuspected,
      verdict: sybilSuspected ? "SYBIL_CLUSTER" : "INDEPENDENT",
      cohort: sybilSuspected ? "SYBIL_CLUSTER" : "ORGANIC_UNLINKED",
      preSignalGated: gated,
      preSignalCoBuyPairs: alertPairs,
      tradesAtOrAfterSignalExcluded: gated ? excluded : 0,
      unresolvedWallets,
      return1hPct: ret1h,
      return24hPct: ret24h,
      followerOutcome: {
        entryDragPct,
        gross1hPct: ret1h,
        net1hPct: followerNetReturnPct(ret1h, netOpts),
        gross24hPct: ret24h,
        net24hPct: followerNetReturnPct(ret24h, netOpts)
      }
    };
  });

  const sybilAlertCount = auditedAlerts.filter((x) => x.sybilSuspected).length;
  const r1h = auditedAlerts.map((x) => x.return1hPct).filter((v) => v !== null);
  const r24h = auditedAlerts.map((x) => x.return24hPct).filter((v) => v !== null);
  const avg = (arr) => (arr.length ? round2n(arr.reduce((s, v) => s + v, 0) / arr.length) : null);
  const cohortStats = (name) => {
    const rows = auditedAlerts.filter((x) => x.cohort === name);
    const g1 = rows.map((x) => x.followerOutcome.gross1hPct);
    const n1 = rows.map((x) => x.followerOutcome.net1hPct);
    const g24 = rows.map((x) => x.followerOutcome.gross24hPct);
    const n24 = rows.map((x) => x.followerOutcome.net24hPct);
    return {
      alerts: rows.length,
      withReturns1h: g1.filter((v) => v !== null).length,
      withReturns24h: g24.filter((v) => v !== null).length,
      grossMedian1hPct: medianOfNums(g1),
      netMedian1hPct: medianOfNums(n1),
      grossWinRate1hPct: winRatePctOf(g1),
      netWinRate1hPct: winRatePctOf(n1),
      grossMedian24hPct: medianOfNums(g24),
      netMedian24hPct: medianOfNums(n24),
      grossWinRate24hPct: winRatePctOf(g24),
      netWinRate24hPct: winRatePctOf(n24)
    };
  };
  const sybilStats = cohortStats("SYBIL_CLUSTER");
  const organicStats = cohortStats("ORGANIC_UNLINKED");
  const fee = Math.max(0, Number(feePerSidePct) || 0) / 100;
  const dragApplied = auditedAlerts.some((x) => x.followerOutcome.entryDragPct !== null);
  let outcomeVerdict = "INSUFFICIENT_RETURN_DATA";
  if (sybilStats.netMedian24hPct !== null && organicStats.netMedian24hPct !== null) {
    outcomeVerdict = sybilStats.netMedian24hPct < organicStats.netMedian24hPct ? "SYBIL_ALERTS_UNDERPERFORM" : "NO_SYBIL_PENALTY_DETECTED";
  }
  return {
    mode: "offline-csv-audit",
    totalAlerts: auditedAlerts.length,
    sybilAlertCount,
    sybilAlertPct: auditedAlerts.length ? round2n((sybilAlertCount / auditedAlerts.length) * 100) : 0,
    strongCoBuyPairs: strongPairs.sort((x, y) => y.jaccard - x.jaccard || y.sharedTokens - x.sharedTokens),
    avgReturn1hPct: avg(r1h),
    avgReturn24hPct: avg(r24h),
    preSignalGating: {
      enabled: Boolean(preSignalGating),
      rule: "co-buy edges only count trades strictly before alert.timestamp",
      alertsGated, alertsUngated, tradesExcludedAsLeakage, invalidTimestampRows
    },
    atMostEffectiveActors: auditedAlerts.reduce((s, x) => s + x.atMostEffectiveActors, 0),
    unresolvedWallets: [...unresolvedUnion.entries()].map(([wallet, reason]) => ({ wallet, reason })),
    followerOutcomeReplay: {
      model: {
        feePerSidePct: round2n(fee * 100),
        nominalRoundTripPct: round2n(fee * 200),
        compoundedRoundTripPct: round2n((1 - (1 - fee) * (1 - fee)) * 100),
        entryDragWindowSec,
        entryDragColumn: "entry_drag_60s_pct",
        entryDragApplied: dragApplied,
        formula: "net = (1 + gross) / (1 + entryDrag) x (1 - feePerSide)^2 - 1"
      },
      cohorts: { SYBIL_CLUSTER: sybilStats, ORGANIC_UNLINKED: organicStats },
      verdict: outcomeVerdict
    },
    alerts: auditedAlerts
  };
}

// --- Pure SVG spec helpers: one spec renders to a DOM tree (createElementNS) OR a standalone SVG string ---
function svgNode(tag, attrs, text, children) { return { tag, attrs: attrs || {}, text: text === undefined ? null : text, children: children || [] }; }
function escapeXml(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;"); }
function svgSpecToString(node) {
  const attrs = Object.entries(node.attrs).map(([k, v]) => ` ${k}="${escapeXml(v)}"`).join("");
  const inner = (node.text !== null ? escapeXml(node.text) : "") + node.children.map(svgSpecToString).join("");
  const ns = node.tag === "svg" && node.attrs.xmlns === undefined ? ' xmlns="http://www.w3.org/2000/svg"' : "";
  return `<${node.tag}${ns}${attrs}>${inner}</${node.tag}>`;
}
function svgSpecToDom(node) {
  const el = document.createElementNS("http://www.w3.org/2000/svg", node.tag);
  for (const [k, v] of Object.entries(node.attrs)) el.setAttribute(k, String(v));
  if (node.text !== null) el.textContent = String(node.text);
  for (const ch of node.children) el.appendChild(svgSpecToDom(ch));
  return el;
}

/** Sybil vs Organic follower outcome chart (gross vs fee-adjusted net median return + net win rate). */
function buildFollowerChartSpec(audit, horizon) {
  const hz = horizon === "1h" ? "1h" : "24h";
  const fr = audit.followerOutcomeReplay;
  const pick = (st) => ({ n: st.alerts, gross: hz === "1h" ? st.grossMedian1hPct : st.grossMedian24hPct, net: hz === "1h" ? st.netMedian1hPct : st.netMedian24hPct, win: hz === "1h" ? st.netWinRate1hPct : st.netWinRate24hPct });
  const groups = [
    { key: "SYBIL_CLUSTER", label: "SYBIL CLUSTER ALERTS", color: "#f43f5e", data: pick(fr.cohorts.SYBIL_CLUSTER) },
    { key: "ORGANIC_UNLINKED", label: "ORGANIC / UNLINKED ALERTS", color: "#14f195", data: pick(fr.cohorts.ORGANIC_UNLINKED) }
  ];
  const vals = groups.flatMap((g) => [g.data.gross, g.data.net]).filter((v) => typeof v === "number");
  const W = 640, H = 268, padL = 46, padR = 14, top = 44, bottom = 62;
  const kids = [svgNode("rect", { x: 0, y: 0, width: W, height: H, rx: 12, fill: "#040710", stroke: "rgba(148,163,184,0.18)" })];
  kids.push(svgNode("text", { x: 16, y: 22, fill: "#e2e8f0", "font-size": 12.5, "font-weight": 800 }, `Follower Outcome Replay · ${hz} median return (gross vs net of ${fr.model.feePerSidePct}%/side${fr.model.entryDragApplied ? ` + ${fr.model.entryDragWindowSec}s entry drag` : ""})`));
  if (vals.length === 0) {
    kids.push(svgNode("text", { x: W / 2, y: H / 2, "text-anchor": "middle", fill: "#94a3b8", "font-size": 12 }, "No return_1h_pct / return_24h_pct columns supplied — outcome replay unavailable."));
    return svgNode("svg", { viewBox: `0 0 ${W} ${H}`, width: "100%", role: "img", "aria-label": "Follower outcome replay chart" }, null, kids);
  }
  const lo = Math.min(0, ...vals), hi = Math.max(0, ...vals);
  const span = hi - lo || 1;
  const plotH = H - top - bottom;
  const y = (v) => top + ((hi - v) / span) * plotH;
  const zeroY = y(0);
  for (const tick of [lo, 0, hi].filter((v, i, arr) => arr.indexOf(v) === i)) {
    kids.push(svgNode("line", { x1: padL, y1: y(tick), x2: W - padR, y2: y(tick), stroke: tick === 0 ? "rgba(226,232,240,0.55)" : "rgba(148,163,184,0.16)", "stroke-width": tick === 0 ? 1.2 : 1 }));
    kids.push(svgNode("text", { x: padL - 6, y: y(tick) + 4, "text-anchor": "end", fill: "#94a3b8", "font-size": 10, "font-family": "monospace" }, `${tick > 0 ? "+" : ""}${Math.round(tick)}%`));
  }
  const groupW = (W - padL - padR) / groups.length;
  groups.forEach((g, gi) => {
    const gx = padL + gi * groupW;
    const bw = Math.min(74, groupW * 0.26);
    [["gross", g.data.gross, 0.38], ["net", g.data.net, 1]].forEach(([kind, v, opacity], bi) => {
      if (typeof v !== "number") return;
      const bx = gx + groupW / 2 - bw - 6 + bi * (bw + 12);
      const by = Math.min(zeroY, y(v));
      const bh = Math.max(2, Math.abs(y(v) - zeroY));
      kids.push(svgNode("rect", { x: bx, y: by, width: bw, height: bh, rx: 4, fill: g.color, opacity, "data-cohort": g.key, "data-kind": kind, "data-value": v }));
      kids.push(svgNode("text", { x: bx + bw / 2, y: v >= 0 ? by - 5 : by + bh + 12, "text-anchor": "middle", fill: "#f8fafc", "font-size": 11, "font-weight": 700, "font-family": "monospace" }, `${kind} ${v > 0 ? "+" : ""}${v}%`));
    });
    kids.push(svgNode("text", { x: gx + groupW / 2, y: H - 24, "text-anchor": "middle", fill: g.color, "font-size": 11, "font-weight": 800 }, `${g.label} (n=${g.data.n})`));
    kids.push(svgNode("text", { x: gx + groupW / 2, y: H - 9, "text-anchor": "middle", fill: "#94a3b8", "font-size": 10.5, "font-family": "monospace" }, `net win rate ${g.data.win === null ? "n/a" : `${g.data.win}%`}`));
  });
  return svgNode("svg", { viewBox: `0 0 ${W} ${H}`, width: "100%", role: "img", "aria-label": "Sybil vs organic follower outcome chart" }, null, kids);
}

// --- Token-2022 Binary TLV Byte-Map X-Ray: mirrors src/audit-bundle.js buildTlvByteOffsetTable() ---
function hexSlice(bytes, start, end) {
  let out = "";
  for (let i = start; i < end && i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, "0");
  return out;
}
function buildTlvByteMap(rawBytes, ownerProgram) {
  const bytes = rawBytes || new Uint8Array(0);
  const regions = [];
  const entries = [];
  if (bytes.length < 82) return { accountBytes: bytes.length, offsetsSource: "raw-account-bytes", regions, entries };
  regions.push({ name: "MintHeader", start: 0, end: 82, length: 82 });
  const isT22 = ownerProgram === TOKEN_2022_ID && bytes.length > 165;
  if (isT22) {
    regions.push({ name: "Padding", start: 82, end: 165, length: 83 });
    regions.push({ name: "AccountType", start: 165, end: 166, length: 1, value: bytes[165] });
    let pos = 166;
    let index = 0;
    while (pos + 4 <= bytes.length && bytes.length <= 8192 && entries.length < 32) {
      const typeId = bytes[pos] | (bytes[pos + 1] << 8);
      const length = bytes[pos + 2] | (bytes[pos + 3] << 8);
      if (typeId === 0 && length === 0) break;
      const payloadOffset = pos + 4;
      const endOffset = payloadOffset + length;
      const truncated = endOffset > bytes.length;
      entries.push({
        index, typeId, name: T22_NAMES[typeId] || `Extension#${typeId}`, tlvOffset: pos, payloadOffset, length,
        endOffset: truncated ? bytes.length : endOffset, truncated,
        hexPreview: hexSlice(bytes, payloadOffset, Math.min(payloadOffset + 16, truncated ? bytes.length : endOffset))
      });
      index += 1;
      if (truncated) break;
      pos = endOffset;
    }
    const tlvEnd = entries.length ? entries[entries.length - 1].endOffset : 166;
    regions.push({ name: "TlvBlocks", start: 166, end: tlvEnd, length: tlvEnd - 166 });
    if (tlvEnd < bytes.length) regions.push({ name: "TrailingPadding", start: tlvEnd, end: bytes.length, length: bytes.length - tlvEnd });
  }
  return { accountBytes: bytes.length, offsetsSource: "raw-account-bytes", regions, entries };
}
const XRAY_DANGER_EXT = new Set(["PermanentDelegate", "NonTransferable", "Pausable", "DefaultAccountState", "TransferHook", "TransferFeeConfig", "PermissionedBurn"]);
/** Flat, ordered, clickable segments for the X-ray bar (header | padding | account type | each TLV block). */
function buildXraySegments(map, decodedExtensions) {
  const segs = [];
  const exts = Array.isArray(decodedExtensions) ? decodedExtensions : [];
  for (const r of map.regions) {
    if (r.name === "TlvBlocks") {
      map.entries.forEach((e) => {
        const dec = exts[e.index] || null;
        const active = Boolean(dec && (dec.active || dec.decodeError));
        const tone = dec && dec.decodeError ? "danger" : active && XRAY_DANGER_EXT.has(e.name) ? "danger" : active ? "warn" : "neutral";
        segs.push({ kind: "tlv", label: e.name, start: e.tlvOffset, end: e.endOffset, length: e.endOffset - e.tlvOffset, tone, entry: e });
      });
    } else {
      segs.push({ kind: "region", label: r.name, start: r.start, end: r.end, length: r.length, tone: r.name === "MintHeader" ? "header" : r.name === "AccountType" ? "type" : "pad", value: r.value });
    }
  }
  return segs;
}
function buildTlvXraySpec(map, decodedExtensions, selected) {
  const segs = buildXraySegments(map, decodedExtensions);
  const W = 1000, barY = 34, barH = 46, H = 118;
  const tones = { header: "#00d1ff", pad: "#334155", type: "#9945ff", neutral: "#64748b", warn: "#f59e0b", danger: "#f43f5e" };
  const kids = [svgNode("rect", { x: 0, y: 0, width: W, height: H, rx: 10, fill: "#040710", stroke: "rgba(148,163,184,0.18)" })];
  kids.push(svgNode("text", { x: 12, y: 20, fill: "#e2e8f0", "font-size": 13, "font-weight": 800 }, `Raw account byte map · ${map.accountBytes} bytes · ${map.entries.length} TLV block(s) — click a segment`));
  if (segs.length === 0) return svgNode("svg", { viewBox: `0 0 ${W} ${H}`, width: "100%", role: "img", "aria-label": "Token-2022 TLV byte map" }, null, kids);
  // proportional widths with a readable minimum, renormalized to the bar width
  const minW = 26;
  const total = segs.reduce((s, x) => s + x.length, 0) || 1;
  const raw = segs.map((s) => Math.max(minW, (s.length / total) * (W - 24)));
  const scale = (W - 24) / raw.reduce((s, x) => s + x, 0);
  let x = 12;
  segs.forEach((s, i) => {
    const w = raw[i] * scale;
    const isSel = selected === i;
    kids.push(svgNode("rect", {
      x, y: barY, width: Math.max(1, w - 2), height: barH, rx: 5, fill: tones[s.tone], opacity: isSel ? 1 : 0.72,
      stroke: isSel ? "#f8fafc" : "none", "stroke-width": isSel ? 2 : 0, "data-seg": i, "data-start": s.start, "data-end": s.end, style: "cursor:pointer"
    }));
    if (w >= 54) kids.push(svgNode("text", { x: x + w / 2, y: barY + 20, "text-anchor": "middle", fill: "#03060d", "font-size": 11, "font-weight": 800, "pointer-events": "none" }, s.label.length > Math.floor(w / 7) ? `${s.label.slice(0, Math.max(3, Math.floor(w / 7) - 1))}…` : s.label));
    if (w >= 40) kids.push(svgNode("text", { x: x + w / 2, y: barY + 36, "text-anchor": "middle", fill: "#03060d", "font-size": 10, "font-family": "monospace", "pointer-events": "none" }, `${s.length}B`));
    kids.push(svgNode("text", { x: x + 1, y: barY + barH + 14, fill: "#94a3b8", "font-size": 10, "font-family": "monospace" }, String(s.start)));
    x += w;
  });
  kids.push(svgNode("text", { x: W - 12, y: barY + barH + 14, "text-anchor": "end", fill: "#94a3b8", "font-size": 10, "font-family": "monospace" }, `${map.accountBytes} EOF`));
  kids.push(svgNode("text", { x: 12, y: H - 8, fill: "#64748b", "font-size": 10.5 }, "0..82 Mint header · 82..165 padding · 165 AccountType · 166..EOF TLV blocks (u16 type · u16 length · payload). Widths use a readable minimum; offsets are exact."));
  return svgNode("svg", { viewBox: `0 0 ${W} ${H}`, width: "100%", role: "img", "aria-label": "Token-2022 TLV byte map" }, null, kids);
}
/** Synthetic-but-genuine mint account bytes (exact SPL / Token-2022 layout) for offline fixtures. */
function buildSyntheticMintBytes(spec) {
  const s = spec || {};
  const exts = Array.isArray(s.extensions) ? s.extensions : [];
  const tlvLen = exts.reduce((n, e) => n + 4 + e.payload.length, 0);
  const out = new Uint8Array(exts.length ? 166 + tlvLen : 82);
  const putKey = (key32, off) => { if (key32) out.set(key32, off); };
  if (s.mintAuthority) { out[0] = 1; putKey(s.mintAuthority, 4); }
  let supply = BigInt(s.supplyRaw || 0);
  for (let i = 0; i < 8; i++) { out[36 + i] = Number(supply & 0xffn); supply >>= 8n; }
  out[44] = Number(s.decimals || 0);
  out[45] = 1;
  if (s.freezeAuthority) { out[46] = 1; putKey(s.freezeAuthority, 50); }
  if (exts.length) {
    out[165] = 1;
    let pos = 166;
    for (const e of exts) {
      out[pos] = e.typeId & 0xff; out[pos + 1] = (e.typeId >> 8) & 0xff;
      out[pos + 2] = e.payload.length & 0xff; out[pos + 3] = (e.payload.length >> 8) & 0xff;
      out.set(e.payload, pos + 4);
      pos += 4 + e.payload.length;
    }
  }
  return out;
}
function transferFeePayload(o) {
  const p = new Uint8Array(108);
  if (o.configAuthority) p.set(o.configAuthority, 0);
  if (o.withdrawAuthority) p.set(o.withdrawAuthority, 32);
  const putU64 = (v, off) => { let x = BigInt(v || 0); for (let i = 0; i < 8; i++) { p[off + i] = Number(x & 0xffn); x >>= 8n; } };
  putU64(o.olderEpoch, 72); putU64(o.maxFee, 80); p[88] = o.olderBps & 0xff; p[89] = (o.olderBps >> 8) & 0xff;
  putU64(o.newerEpoch, 90); putU64(o.maxFee, 98); p[106] = o.newerBps & 0xff; p[107] = (o.newerBps >> 8) & 0xff;
  return p;
}

// --- Instruction & lamport-flow diagram model (Fee Payer -> [Instruction #n] -> Program / Destination / Delegate) ---
function buildTxFlowModel(report) {
  const rows = Array.isArray(report.rows) ? report.rows : [];
  const lanes = rows.map((r) => {
    const sev = r.sev || "NONE";
    const tone = sev === "CRITICAL" ? "danger" : sev === "HIGH" || sev === "MEDIUM" ? "warn" : r.trusted ? "ok" : "muted";
    return { index: r.index, action: r.action, program: r.programName, target: r.target || r.programName, flags: r.flags || [], sev, tone, trusted: Boolean(r.trusted) };
  });
  const sim = report.simulation && report.simulation.balanceDelta && report.simulation.balanceDelta.evaluated ? report.simulation.balanceDelta : null;
  if (sim && sim.mismatch) {
    lanes.push({ index: "CPI", action: "Hidden CPI balance delta", program: "simulateTransaction", target: `${sim.simulatedSolDelta.toFixed(2)} SOL vs decoded ${sim.decodedSolOut.toFixed(2)} SOL`, flags: ["DRN-008"], sev: "CRITICAL", tone: "danger", trusted: false });
  }
  return { feePayer: report.feePayer || "unknown", verdict: report.verdict, lanes };
}
function buildTxFlowSpec(report) {
  const model = buildTxFlowModel(report);
  const W = 720, rowH = 48, top = 34;
  const n = Math.max(1, model.lanes.length);
  const H = top + n * rowH + 16;
  const tones = { danger: "#f43f5e", warn: "#f59e0b", ok: "#14f195", muted: "#94a3b8" };
  const kids = [svgNode("rect", { x: 0, y: 0, width: W, height: H, rx: 12, fill: "#040710", stroke: "rgba(148,163,184,0.18)" })];
  kids.push(svgNode("text", { x: 14, y: 21, fill: "#e2e8f0", "font-size": 12.5, "font-weight": 800 }, "Instruction & lamport flow — crimson = drainer path · amber = review · mint = allowlisted"));
  const midY = top + (n * rowH) / 2;
  kids.push(svgNode("rect", { x: 14, y: midY - 22, width: 132, height: 44, rx: 9, fill: "#0f172a", stroke: "#00d1ff", "stroke-width": 1.8 }));
  kids.push(svgNode("text", { x: 80, y: midY - 4, "text-anchor": "middle", fill: "#7dd3fc", "font-size": 10.5, "font-weight": 800 }, "FEE PAYER"));
  kids.push(svgNode("text", { x: 80, y: midY + 12, "text-anchor": "middle", fill: "#f8fafc", "font-size": 10.5, "font-family": "monospace" }, shortAddr(model.feePayer)));
  model.lanes.forEach((ln, i) => {
    const cy = top + i * rowH + rowH / 2;
    const col = tones[ln.tone];
    kids.push(svgNode("path", { d: `M146 ${midY} C 180 ${midY}, 180 ${cy}, 212 ${cy}`, fill: "none", stroke: col, "stroke-width": ln.tone === "danger" ? 2.6 : 1.6, opacity: 0.9, "data-tone": ln.tone }));
    kids.push(svgNode("rect", { x: 212, y: cy - 18, width: 262, height: 36, rx: 8, fill: "rgba(15,23,42,0.92)", stroke: col, "stroke-width": ln.tone === "danger" ? 2.2 : 1.3, "data-ix": ln.index, "data-tone": ln.tone }));
    kids.push(svgNode("text", { x: 222, y: cy - 3, fill: "#f8fafc", "font-size": 11, "font-weight": 700, "font-family": "monospace" }, `#${ln.index} ${String(ln.action).slice(0, 30)}`));
    kids.push(svgNode("text", { x: 222, y: cy + 11, fill: col, "font-size": 10, "font-family": "monospace" }, ln.flags.length ? `${ln.flags.join(" · ")} · ${ln.sev}` : ln.trusted ? "allowlisted program · no rule hit" : "unverified program"));
    kids.push(svgNode("line", { x1: 474, y1: cy, x2: 528, y2: cy, stroke: col, "stroke-width": ln.tone === "danger" ? 2.6 : 1.6, "data-tone": ln.tone }));
    kids.push(svgNode("path", { d: `M528 ${cy} l-7 -4 v8 z`, fill: col }));
    kids.push(svgNode("rect", { x: 530, y: cy - 16, width: 176, height: 32, rx: 8, fill: ln.tone === "danger" ? "rgba(244,63,94,0.16)" : "rgba(15,23,42,0.92)", stroke: col, "stroke-width": 1.2 }));
    kids.push(svgNode("text", { x: 618, y: cy + 4, "text-anchor": "middle", fill: "#e2e8f0", "font-size": 10.5, "font-family": "monospace" }, String(ln.target).slice(0, 26)));
  });
  return svgNode("svg", { viewBox: `0 0 ${W} ${H}`, width: "100%", role: "img", "aria-label": "Transaction instruction flow diagram" }, null, kids);
}

// --- Live Jupiter Lite CLMM exit quotes (zero API key, strict timeout, graceful x*y=k fallback) ---
const JUP_QUOTE_URL = "https://lite-api.jup.ag/swap/v1/quote";
const JUP_TOKEN_SEARCH_URL = "https://lite-api.jup.ag/tokens/v2/search";
const JUP_QUOTE_TIMEOUT_MS = 4000;
const JUP_TRADE_SIZES_USD = [1000, 10000];
function buildJupiterQuoteUrl(inputMint, outputMint, amountRaw, slippageBps) {
  return `${JUP_QUOTE_URL}?inputMint=${encodeURIComponent(inputMint)}&outputMint=${encodeURIComponent(outputMint)}&amount=${encodeURIComponent(String(amountRaw))}&slippageBps=${slippageBps === undefined ? 150 : slippageBps}`;
}
/**
 * USDC -> mint -> USDC round trips for $1,000 and $10,000 (WSOL quote asset when inspecting USDC itself).
 * Never throws: returns { status: "live" | "unavailable", reason, rows } so the ticket can fall back to x*y=k.
 */
async function fetchJupiterExitQuotes(mint, opts) {
  const o = opts || {};
  const fetchImpl = o.fetchImpl || fetch;
  const timeoutMs = o.timeoutMs === undefined ? JUP_QUOTE_TIMEOUT_MS : o.timeoutMs;
  const solUsd = o.solUsd && o.solUsd > 1 ? o.solUsd : 150;
  const poolCount = o.poolCount;
  const topLiqUsd = o.topPoolLiquidityUsd;
  if (poolCount === 0 || (typeof topLiqUsd === "number" && Number.isFinite(topLiqUsd) && topLiqUsd < 2000)) {
    const why = poolCount === 0 ? "no indexed DEX pool" : `pool too thin (${Math.round(topLiqUsd).toLocaleString()} < $2,000)`;
    return { status: "unavailable", reason: why, source: "jupiter-lite-quote", rows: JUP_TRADE_SIZES_USD.map((tradeUsd) => ({ tradeUsd, available: false, error: why })) };
  }
  const isUsdc = mint === USDC_MINT;
  const quoteMint = isUsdc ? WSOL_MINT : USDC_MINT;
  const ac = new AbortController();
  const timer = setTimeout(() => { try { ac.abort(); } catch {} }, timeoutMs);
  if (o.signal) { try { o.signal.addEventListener("abort", () => { try { ac.abort(); } catch {} }); } catch {} }
  const getQuote = async (inputMint, outputMint, amountRaw) => {
    const res = await fetchImpl(buildJupiterQuoteUrl(inputMint, outputMint, amountRaw, 150), { signal: ac.signal });
    if (!res.ok) throw new Error(res.status === 429 ? "rate-limited (HTTP 429)" : `HTTP ${res.status}`);
    const j = await res.json();
    if (!j || !j.outAmount) throw new Error((j && j.error) || "no route");
    return String(j.outAmount);
  };
  let reason = null;
  const rows = await Promise.all(JUP_TRADE_SIZES_USD.map(async (tradeUsd) => {
    const inRaw = isUsdc ? BigInt(Math.max(1, Math.round((tradeUsd / solUsd) * 1e9))) : BigInt(tradeUsd) * 1000000n;
    try {
      const mid = await getQuote(quoteMint, mint, inRaw.toString());
      const out = await getQuote(mint, quoteMint, mid);
      const rt = computeRoundTripLossBps(inRaw.toString(), out);
      return { tradeUsd, available: true, roundTripBps: rt.lossBps, inAmountRaw: inRaw.toString(), outAmountRaw: out };
    } catch (err) {
      const msg = err && err.name === "AbortError" ? `timeout after ${timeoutMs}ms` : String((err && err.message) || "network error");
      if (!reason) reason = msg;
      return { tradeUsd, available: false, error: msg };
    }
  }));
  clearTimeout(timer);
  const anyLive = rows.some((r) => r.available);
  return { status: anyLive ? "live" : "unavailable", reason: anyLive ? null : reason || "unavailable", source: "jupiter-lite-quote", rows };
}
async function fetchJupiterVerified(mint, opts) {
  const o = opts || {};
  const fetchImpl = o.fetchImpl || fetch;
  const ac = new AbortController();
  const timer = setTimeout(() => { try { ac.abort(); } catch {} }, o.timeoutMs === undefined ? JUP_QUOTE_TIMEOUT_MS : o.timeoutMs);
  try {
    const res = await fetchImpl(`${JUP_TOKEN_SEARCH_URL}?query=${encodeURIComponent(mint)}`, { signal: ac.signal });
    if (!res.ok) return null;
    const list = await res.json();
    const exact = Array.isArray(list) ? list.find((t) => t.id === mint) : null;
    const topPct = Number(exact?.audit?.topHoldersPercentage);
    return exact ? { isVerified: Boolean(exact.isVerified), topHoldersPercentage: Number.isFinite(topPct) && topPct > 0 ? Math.min(100, Math.round(topPct * 100) / 100) : null } : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
/** Decode BPF Upgradeable Loader `Program` (enum 2) and `ProgramData` (enum 3) account headers. */
const BPF_UPGRADEABLE_LOADER = "BPFLoaderUpgradeab1e11111111111111111111111";
function decodeUpgradeableProgramAccount(bytes) {
  if (!bytes || bytes.length < 36 || readU32(bytes, 0) !== 2) return null;
  return { programData: encodeBase58(bytes.subarray(4, 36)) };
}
function decodeProgramDataHeader(bytes) {
  if (!bytes || bytes.length < 13 || readU32(bytes, 0) !== 3) return null;
  const hasAuthority = bytes[12] === 1 && bytes.length >= 45;
  const upgradeAuthority = hasAuthority ? encodeBase58(bytes.subarray(13, 45)) : null;
  return { lastDeploySlot: Number(readU64(bytes, 4)), isUpgradeable: Boolean(upgradeAuthority), immutable: !upgradeAuthority, upgradeAuthority };
}

// --- Holder concentration summary from RugCheck (parity with src/token-account-decoder.js VERIFIED_PROTOCOL_REGISTRY) ---
const VERIFIED_PROTOCOL_SIGNER_PDAS = new Set([
  "5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1", // Raydium V4 Authority
  "GpMZbSM2GgvTKHJirzeGfMFoaZ8UR2X7F4v8vHTvxFbL", // Raydium CPMM Authority
  "GugU1tP7doLeTw9hQP51xRJyS8Da1fWxuiy2rVrnMD2m", // Wormhole Custody
  "WLHv2UAZm6z4KyaaELi5pjdbJh6RESMva1Rnn8pJVVh", // Raydium LaunchLab Authority
  "DdZR6zRFiUt4S5mg7AV1uKB2z1f1WzcNYCaTEEWPAuby", // Save (Solend) Main Pool Authority
  "9DrvZvyWh1HuAoZxvYWMvkf2XCzryCpGgHqrMjyDWpmo"  // Kamino Lending Vault Authority
]);
function buildBrowserHolderSummary(rugTopHolders, knownAccounts) {
  const list = Array.isArray(rugTopHolders) ? rugTopHolders.slice(0, 10) : [];
  if (list.length === 0) return null;
  const known = knownAccounts || {};
  let top10 = 0;
  let vaultPct = 0;
  let vaultCount = 0;
  for (const x of list) {
    const pct = Number(x.pct || 0);
    top10 += pct;
    const ka = known[x.owner] || known[x.address] || {};
    const desc = `${ka.name || ""} ${ka.type || ""}`;
    const isTeamOrInsider = /founder|team|dev|insider|deployer|marketing|advisor/i.test(desc);
    const isVerifiedSignerPda = VERIFIED_PROTOCOL_SIGNER_PDAS.has(x.owner) || VERIFIED_PROTOCOL_SIGNER_PDAS.has(x.address);
    if (isVerifiedSignerPda || (!isTeamOrInsider && (ka.type === "AMM" || /amm|pool|raydium|launchlab|pumpswap|orca|meteora|whirlpool|kamino|solend|drift|marginfi|pump[\s.]?fun|streamflow|vesting/i.test(desc)))) { vaultPct += pct; vaultCount += 1; }
  }
  const r4 = (v) => Math.round(Math.min(100, v) * 10000) / 10000;
  return {
    top10Pct: r4(top10),
    effectiveTop10Pct: r4(Math.max(0, top10 - vaultPct)),
    verifiedProtocolVaultCount: vaultCount,
    verifiedProtocolVaultPct: r4(vaultPct),
    sourceLabel: "RugCheck indexed holders (browser)"
  };
}

// --- 30-Second Judge Guided Tour (4 steps, one per tab) ---
const JUDGE_TOUR_STEPS = [
  { step: 1, tab: "tabBtnToken", anchor: "tradeTicketCard", action: "token", title: "1 / 4 · 3-Second Trade Ticket + TLV X-Ray", body: "Unified CLI-parity risk, DRAIN / TAX / CABAL / EXIT COST, configured-vs-active Token-2022 TLV with a clickable raw byte map, live Jupiter CLMM exit quote beside x*y=k, and a 1-click PNG receipt." },
  { step: 2, tab: "tabBtnTx", anchor: "agentPolicyBar", action: "replay", title: "2 / 4 · Agent Policy Gate + 12/12 Wire-Byte Replay", body: "Edit Max SOL/Tx, Daily Cap, Reserve Floor and the recipient allowlist, flip the EMERGENCY KILL SWITCH, replay 12 real Legacy/v0 wire-byte scenarios (incl. DRN-008 hidden-CPI balance delta), then tamper row #3 to break the SHA-256 chain." },
  { step: 3, tab: "tabBtnCsv", anchor: "csvResultCard", action: "csv", title: "3 / 4 · 8-Alert Pre-Signal Sybil Benchmark", body: "Strict pre-signal co-buy gating (no current-alert leakage), atMostEffectiveActors with reason-coded unresolved wallets, and a 2%/side fee-adjusted follower outcome chart: Sybil vs organic alerts." },
  { step: 4, tab: "tabBtnCasebook", anchor: "solscanLiveL2Card", action: "partner", title: "4 / 4 · Partner Contract Replay + auditBundle.json", body: "Offline Solscan v2 + Birdeye contract replay (routers, trans_id dedup, funded_by, lower-bound liquidity, raw-RPC authority rescue), a SHA-256 hash-linked audit bundle export, and the 10-tool MCP config. Keys stay server-side." }
];
function nextTourIndex(current, delta) {
  const n = JUDGE_TOUR_STEPS.length;
  const next = Number(current) + Number(delta);
  return next < 0 ? 0 : next >= n ? n - 1 : next;
}

// --- Browser audit-bundle layer bodies (sealed by docs/audit-bundle.js SolScopeBundle.sealAuditBundle) ---
const APP_VERSION = "1.6.0";
const DRN_RULE_IDS = ["DRN-001", "DRN-002", "DRN-003", "DRN-004", "DRN-005", "DRN-006", "DRN-007", "DRN-008"];
function buildBrowserBundleLayers(state) {
  const st = state || {};
  const rep = st.tokenReport || null;
  const tx = st.txReport || null;
  const gate = st.gate || null;
  const partner = st.partnerReplay || null;
  const notConfirmed = [];
  const add = (code, layer, detail) => notConfirmed.push({ code, layer, detail });

  let mintLayer;
  let clusterLayer;
  if (rep) {
    const ticket = rep.ticket || buildTradeTicketCore(ticketInputFromBrowserReport(rep));
    mintLayer = {
      included: true,
      mint: rep.mint, symbol: rep.symbol, name: rep.name,
      tokenStandard: rep.mintInfo.standard, accountBytes: rep.mintInfo.accountBytes,
      slot: rep.slot === undefined ? null : rep.slot,
      rawAccountSha256: rep.rawAccountSha256 || null,
      rawAccountHashSource: rep.isFixture ? "synthetic-fixture-account-bytes" : rep.rawAccountSha256 ? "live-rpc-account-bytes" : "not-captured",
      mintAuthority: rep.mintInfo.mintAuthority || null,
      freezeAuthority: rep.mintInfo.freezeAuthority || null,
      tlvByteOffsetTable: rep.tlvMap || null,
      tradeTicket: ticket,
      risk: {
        score: rep.riskScore, tier: rep.riskTier || "UNKNOWN", verdict: rep.guardDecision,
        hardBlocks: rep.hardBlocks || [], transferTaxFloorApplied: Boolean(rep.transferTaxFloorApplied),
        activeFactors: (rep.factors || []).filter((f) => Number(f.points) > 0).map((f) => ({ id: f.id, points: f.points }))
      }
    };
    const clu = rep.walletClusters || {};
    const cluSourceMode = clu.solscanSourceLabel
      ? (/LIVE LOCAL/i.test(clu.solscanSourceLabel) ? "live-local-solscan-l2" : /LIVE BYOK/i.test(clu.solscanSourceLabel) ? "live-byok-solscan-l2" : "verified-solscan-l2-capture")
      : rep.isFixture ? "offline-fixture" : "zero-key-public";
    clusterLayer = {
      included: true,
      sourceMode: cluSourceMode,
      solscanSourceLabel: clu.solscanSourceLabel || rep.solscanSourceLabel || null,
      snapshotSha256: clu.snapshotSha256 || rep.solscanProofSha256 || null,
      verdict: clu.verdict || "UNAVAILABLE",
      headline: clu.headline || null,
      analyzedWalletCount: clu.analyzedWalletCount ?? 0,
      effectiveActorCount: clu.effectiveActorCount ?? 0,
      atMostEffectiveActors: clu.atMostEffectiveActors ?? null,
      actorBoundStatement: clu.actorBoundStatement || null,
      funderCoverage: clu.funderCoverage || { covered: 0, total: 0, pct: 0 },
      timingCoverage: clu.timingCoverage || { covered: 0, total: 0, pct: 0 },
      walletsWithPublicFunder: clu.walletsWithPublicFunder ?? 0,
      excludedPublicFunders: (clu.excludedPublicFunders || []).slice(0, 8),
      creatorLink: clu.creatorLink ? {
        detected: Boolean(clu.creatorLink.detected),
        creator: clu.creatorLink.creator || null,
        isSerialCreator: Boolean(clu.creatorLink.isSerialCreator),
        linkedHolderCount: clu.creatorLink.linkedHolderCount ?? 0,
        linkedPct: clu.creatorLink.linkedPct ?? 0,
        creatorFundedPdaCount: (clu.creatorLink.creatorFundedPdas || []).length,
        proofTxs: (clu.creatorLink.proofTxs || []).slice(0, 6)
      } : null,
      unresolvedWallets: (clu.unresolvedWallets || []).map((u) => ({ wallet: u.wallet, reason: u.reason })),
      collapsePct: clu.collapsePct ?? 0,
      hhiDelta: clu.hhiDelta ?? 0
    };
    if (rep.isFixture) add("live_mainnet_state_not_queried_mock_mode", "mintLayer", "Offline fixture: synthetic account bytes were decoded; no Solana RPC account was fetched.");
    if (!rep.rawAccountSha256) add("raw_mint_account_bytes_not_captured", "mintLayer", "Raw account bytes were not retained for hashing.");
    if (ticket.exitCost.live.source !== "jupiter-lite-quote") add("jupiter_clmm_quote_unavailable", "mintLayer", "No live Jupiter CLMM round-trip quote in this run; exit cost uses the x*y=k model.");
    if (rep.holdersSummary) add("holder_pda_classification_requires_cli_1hop_rpc", "mintLayer", "Browser discounts RugCheck-labelled AMM vaults; the CLI verifies protocol PDAs with a 1-hop RPC owner lookup.");
    if (clusterLayer.verdict === "UNAVAILABLE") add("cluster_telemetry_unavailable", "clusterLayer", "Insufficient funder/timing coverage to prove or rule out coordinated wallets (fail-closed).");
    if (clusterLayer.unresolvedWallets.length > 0) add("cluster_wallets_unresolved", "clusterLayer", `${clusterLayer.unresolvedWallets.length} wallet(s) could not be resolved; atMostEffectiveActors is an upper bound, not proof of independence.`);
  } else {
    mintLayer = { included: false, note: "No token inspected in this browser session" };
    clusterLayer = { included: false, note: "No token inspected in this browser session" };
    add("mint_layer_not_supplied", "mintLayer", "No token was inspected in this browser session before sealing the bundle.");
  }

  const executionLayer = {
    included: Boolean(tx),
    drnRulesEvaluated: tx ? DRN_RULE_IDS.slice() : [],
    txFirewall: tx
      ? {
          source: tx.source, version: tx.version, feePayer: tx.feePayer,
          instructionCount: (tx.rows || []).length,
          verdict: tx.verdict, allowSign: Boolean(tx.allowSign), riskScore: tx.score,
          findings: (tx.findings || []).map((f) => ({ id: f.id, code: f.code || null, severity: f.sev, points: f.pts, title: f.title })),
          decodedOutflow: tx.decodedOutflow
            ? { solOutLamports: tx.decodedOutflow.solOutLamports, recipients: tx.decodedOutflow.recipients, tokenTransferCount: tx.decodedOutflow.tokenTransfers.length, priorityFeeLamports: tx.decodedOutflow.priorityFeeLamports, unknownPrograms: tx.decodedOutflow.unknownPrograms }
            : null,
          simulation: tx.simulation
            ? {
                executed: Boolean(tx.simulation.executed), source: tx.simulation.source,
                err: tx.simulation.err ? JSON.stringify(tx.simulation.err) : null,
                balanceDelta: tx.simulation.balanceDelta
                  ? {
                      evaluated: Boolean(tx.simulation.balanceDelta.evaluated), mismatch: Boolean(tx.simulation.balanceDelta.mismatch),
                      decodedSolOutLamports: tx.simulation.balanceDelta.decodedSolOutLamports ?? null,
                      simulatedSolDeltaLamports: tx.simulation.balanceDelta.simulatedSolDeltaLamports ?? null,
                      unexplainedSolLossLamports: tx.simulation.balanceDelta.unexplainedSolLossLamports ?? null,
                      summary: tx.simulation.balanceDelta.summary || null
                    }
                  : null
              }
            : null
        }
      : null,
    agentPolicyGate: gate
      ? {
          schema: gate.schema, advisoryOnly: true, enforcementMode: gate.enforcementMode, onChainEnforcement: false,
          decision: gate.decision, allowSign: Boolean(gate.allowSign), killSwitchActive: Boolean(gate.killSwitchActive),
          violationCodes: gate.violations.map((v) => v.code),
          projectedDailySpendSol: gate.projectedDailySpendSol, remainingDailySol: gate.remainingDailySol,
          policy: gate.policy, policyDigest: gate.policyDigest
        }
      : null
  };
  if (!tx) add("tx_execution_layer_not_supplied", "executionLayer", "No transaction was decoded in Tab 2 before sealing; the pre-sign firewall and policy gate were not evaluated.");
  else if (!tx.simulation || !tx.simulation.executed) add("simulate_transaction_not_executed", "executionLayer", "simulateTransaction was not executed; DRN-008 balance-delta diff was not evaluated.");
  else if (tx.simulation.source !== "live-rpc") add("simulate_transaction_offline_fixture", "executionLayer", "Simulation result is a deterministic offline fixture, not a live RPC simulateTransaction response.");

  const verifiedPackInfo = verifyL2ProofPackRuntime();
  const solscanL2Provenance = rep && (rep.solscanSourceLabel || rep.walletClusters?.solscanSourceLabel)
    ? {
        sourceMode: clusterLayer.sourceMode,
        sourceLabel: rep.solscanSourceLabel || rep.walletClusters?.solscanSourceLabel,
        snapshotSha256: rep.solscanProofSha256 || rep.walletClusters?.snapshotSha256 || null,
        packSha256: verifiedPackInfo.ok ? verifiedPackInfo.packSha256 : null,
        packSha256VerifiedAtRuntime: Boolean(verifiedPackInfo.ok),
        capturedAtUtc: rep.solscanCapturedAtUtc || null
      }
    : null;
  const liveRpcInfo = { provider: "solana-public-rpc", endpoint: PUBLIC_RPC, mode: "browser-live-rpc" };
  const partnerLayer = partner
    ? { serverSideKeysOnly: !byokSolscanKey, solscan: partner.solscan, solscanL2Capture: solscanL2Provenance, birdeye: partner.birdeye, rpc: partner.rpc }
    : { serverSideKeysOnly: !byokSolscanKey, solscan: solscanL2Provenance, birdeye: null, rpc: liveRpcInfo };
  if (!solscanL2Provenance) {
    add("genesis_funder_trace_requires_solscan_pro_v2", "partnerLayer", "Full genesis funded_by tracing needs a server-side SOLSCAN_API_KEY (CLI / MCP) or optional memory-only BYOK key.");
  } else if (clusterLayer.sourceMode === "verified-solscan-l2-capture") {
    add("solscan_l2_verified_capture_not_live_browser_key", "partnerLayer", `Solscan Pro L2 cluster & 30D history overlay uses a SHA-256 verified capture (${solscanL2Provenance.capturedAtUtc || "timestamped"}); live RPC mint/DEX/Jupiter ran in real time.`);
  }
  add("birdeye_token_security_not_fetched_live", "partnerLayer", "Birdeye token_overview / token_security are fetched only server-side (CLI / MCP); the browser never holds partner keys.");
  if (partner) add("partner_payloads_are_offline_contract_fixtures", "partnerLayer", "Solscan / Birdeye sections replay official-shape offline contract fixtures with synthetic values, not live API responses.");
  add("onchain_lazorkit_session_key_not_signed", "executionLayer", "SolScope policy packets are advisory (client-signer-gate). Nothing was signed or enforced on-chain by a LazorKit session key.");

  return {
    subject: { mint: rep ? rep.mint : null, symbol: rep ? rep.symbol : null, mockMode: Boolean(rep && rep.isFixture) },
    mintLayer, clusterLayer, executionLayer, partnerLayer, notConfirmed
  };
}

// --- Receipt card inputs (consumed by docs/receipt-card.js SolScopeReceipt) ---
function buildTokenReceiptData(rep, utcIso, bundleSha256) {
  const t = rep.ticket || buildTradeTicketCore(ticketInputFromBrowserReport(rep));
  const cell = (label, c) => ({ label, value: c.value, status: c.status, detail: c.detail });
  return {
    kind: "token",
    symbol: rep.symbol, name: rep.name, mint: rep.mint,
    slot: rep.slot === undefined || rep.slot === null ? "n/a" : rep.slot,
    utc: utcIso,
    modeLabel: rep.isFixture
      ? "OFFLINE FIXTURE (NOT LIVE)"
      : rep.solscanSourceLabel
        ? (/LIVE /i.test(rep.solscanSourceLabel) ? "LIVE MAINNET + SOLSCAN L2" : "LIVE MAINNET + VERIFIED L2 PROOF")
        : "LIVE MAINNET · ZERO KEYS",
    isFixture: Boolean(rep.isFixture),
    verdict: rep.guardDecision, riskScore: rep.riskScore, riskTier: rep.riskTier || "",
    cells: [cell("Drain / Clawback", t.drain), cell("Transfer Tax", t.tax), cell("Cabal / Bundles", t.cabal), cell("Exit Cost (RT)", t.exitCost)],
    bundleSha256: bundleSha256 || null
  };
}
function buildTxReceiptData(report, gate, utcIso, bundleSha256) {
  const final = replayFinalVerdict(report.verdict, gate ? gate.decision : "ALLOW");
  const rules = [...new Set(report.findings.map((f) => f.id))].sort();
  const fwStatus = report.verdict === "DRAINER_BLOCK" ? "danger" : report.verdict === "WARN" ? "warn" : "ok";
  const gateStatus = !gate ? "unknown" : gate.decision === "DENY" ? "danger" : gate.decision === "WARN" ? "warn" : "ok";
  const out = report.decodedOutflow;
  return {
    kind: "tx",
    symbol: "TX", name: `${report.source} · ${report.version} · ${(report.rows || []).length} instruction(s)`,
    mint: report.feePayer || "unknown",
    slot: "pre-sign", utc: utcIso,
    modeLabel: report.simulation && report.simulation.source === "offline-fixture" ? "OFFLINE SIM FIXTURE" : "LOCAL WIRE DECODE",
    isFixture: Boolean(report.simulation && report.simulation.source === "offline-fixture"),
    verdict: final === "SAFE" ? (gate && gate.allowSign ? "ALLOW" : "WARN") : final,
    riskScore: report.score, riskTier: "",
    cells: [
      { label: "Firewall", value: report.verdict === "SAFE" ? "NO_DRAINER_HIT" : report.verdict, status: fwStatus, detail: `allowSign=${report.allowSign} · ${report.findings.length} finding(s)` },
      { label: "Policy Gate", value: gate ? gate.decisionLabel : "NOT EVALUATED", status: gateStatus, detail: gate ? (gate.violations.map((v) => v.code).join(", ") || "advisoryOnly · client-signer-gate") : "Gate not evaluated for this transaction." },
      { label: "Decoded SOL Out", value: out ? `${out.solOutSol} SOL` : "UNAVAILABLE", status: out ? (out.solOutSol >= 1 ? "warn" : "ok") : "unknown", detail: out ? `${out.recipients.length} recipient(s) · ${out.tokenTransfers.length} token transfer(s)` : "Outflow could not be decoded." },
      { label: "Rule IDs", value: rules.join(" ") || "NONE", status: rules.length ? fwStatus : "ok", detail: report.simulation && report.simulation.balanceDelta && report.simulation.balanceDelta.evaluated ? report.simulation.balanceDelta.summary : "DRN-001..008 evaluated on decoded wire bytes." }
    ],
    bundleSha256: bundleSha256 || null
  };
}

let lastAnalystMarkdown = "";
function renderAnalystBrief(rep) {
  const fBox = $("resAnalystFacts"), iBox = $("resAnalystInf"), gBox = $("resAnalystGaps");
  if (!fBox || !iBox || !gBox) return;
  fBox.replaceChildren(); iBox.replaceChildren(); gBox.replaceChildren();
  const nowIso = new Date().toISOString();
  const utc = (nowIso.match(/T(\d{2}:\d{2}:\d{2})/) || [,"now"])[1] + "Z";
  const m = rep.mintInfo, d = rep.dex, clu = rep.walletClusters;
  const fmtExtLabel = (e) => {
    if (e.decodeError) return `${e.name}(MALFORMED)`;
    if (e.name === "TransferFeeConfig") return Number(e.feeBps || 0) > 0 ? `TransferFeeConfig(${e.feeBps}bps ACTIVE)` : "TransferFeeConfig(0bps configured)";
    if (e.name === "TransferHook") return e.programId ? `TransferHook(ACTIVE:${shortAddr(e.programId)})` : "TransferHook(programId=null)";
    if (e.name === "PermanentDelegate") return e.delegate === null ? "PermanentDelegate(null)" : "PermanentDelegate(ACTIVE)";
    if (e.name === "Pausable") return e.paused ? "Pausable(PAUSED)" : "Pausable(not paused)";
    if (e.name === "DefaultAccountState") return `DefaultAccountState(${e.accountState || "Unknown"})`;
    if (e.name === "ScaledUiAmount") return `ScaledUiAmount(${Number(e.effectiveMultiplier || 1).toFixed(4)}x)`;
    if (e.name === "MintCloseAuthority") return e.closeAuthority ? "MintCloseAuthority(ACTIVE)" : "MintCloseAuthority(null)";
    if (e.name === "PermissionedBurn") return e.authority ? "PermissionedBurn(ACTIVE)" : "PermissionedBurn(null)";
    return e.name;
  };
  const exts = (m.extensions || []).map(fmtExtLabel);

  const srcDex = rep.isFixture ? `solscope:offline-fixture @ ${utc}` : `dexscreener @ ${utc}`;
  const srcRpc = rep.isFixture ? `solscope:offline-fixture @ ${utc}` : `solana-rpc:getAccountInfo @ ${utc}`;
  const srcHold = rep.isFixture ? `solscope:offline-fixture @ ${utc}` : `rugcheck:/report + rpc @ ${utc}`;
  const facts = [
    { q: "Is it alive?", s: `DEX liquidity ${fmtUsd(d.totalLiquidityUsd)} across ${d.poolCount || 0} Solana pool(s); 24h volume ${fmtUsd(d.vol24hUsd)}.`, c: srcDex },
    { q: "Is it safe?", s: `${m.standard} (${m.accountBytes}B raw): MintAuth=${m.mintAuthority ? "ACTIVE" : "REVOKED"}, FreezeAuth=${m.freezeAuthority ? "ACTIVE" : "REVOKED"}${exts.length ? `, TLV=[${exts.join(", ")}]` : ""}.`, c: srcRpc },
    { q: "Who holds it?", s: (clu.nodes?.length || 0) > 0 ? `${clu.nodes.length} unique non-pool owner(s) inspected (multiple token accounts per owner aggregated; AMM/LP vaults excluded).` : `Top-holder breakdown unavailable on public RPC tier (fail-closed).`, c: srcHold },
    {
      q: "Who is buying?",
      s: clu.creatorLink?.detected
        ? `${clu.headline || `CREATOR-LINKED CABAL: deployer linked to ${clu.creatorLink.linkedHolderCount} top EOA holder(s) (${clu.creatorLink.linkedPct}% supply).`}`
        : clu.verdict === "INDEPENDENT_PASS"
          ? `${clu.headline || `${clu.nodes.length} owners inspected (funder ${clu.walletsWithFunder}/${clu.analyzedWalletCount}, CEX-filtered ${clu.walletsWithPublicFunder || 0}): no shared-funder or <=30-slot co-buy links detected.`}`
          : clu.verdict !== "UNAVAILABLE"
            ? `${clu.nodes.length} owners collapse into ${clu.effectiveActorCount} effective group(s) (${clu.verdict}, collapse ${clu.collapsePct}%, HHI +${clu.hhiDelta}).`
            : (clu.excludedPublicFunders?.length > 0
              ? `${clu.headline || `Cluster forensics inconclusive (${clu.walletsWithPublicFunder || 0} wallet(s) funded via public CEX/bridges — 0 false Sybil merges).`}`
              : `Cluster telemetry unavailable on public RPC (funder ${clu.walletsWithFunder || 0}/${clu.analyzedWalletCount || 0}, timing ${clu.walletsWithTiming || 0}/${clu.analyzedWalletCount || 0}; fail-closed).`),
      c: clu.solscanSourceLabel ? `${clu.solscanSourceLabel}` : `solscope:cluster-engine @ ${utc}`
    }
  ];
  for (const f of facts) {
    const row = h("div", { class: "analyst-row r-fact" });
    row.appendChild(h("strong", {}, `${f.q} `));
    row.appendChild(document.createTextNode(f.s));
    row.appendChild(h("span", { class: "cite-pill" }, f.c));
    fBox.appendChild(row);
  }

  const alerts = (rep.signals || []).filter((s) => s.state === "alert");
  const obs = (rep.signals || []).filter((s) => s.state === "observation");
  const cluInf = clu.creatorLink?.detected
    ? `Creator-Linked Cabal detected: ${clu.headline || `deployer funded ${clu.creatorLink.linkedHolderCount} top EOA holder(s) (${clu.creatorLink.linkedPct}% supply).`}`
    : clu.verdict === "CABAL_ALERT"
      ? (() => { const es = [...new Set((clu.clusters || []).flatMap((g) => g.edgeTypes || []))]; const ed = es.includes("shared-funder") && es.includes("co-buy-slot") ? "shared SOL funder + <=30-slot co-buy links" : es.includes("shared-funder") ? "shared SOL funder links" : es.includes("co-buy-slot") ? "chained <=30-slot ATA co-buy timing links (0 shared funders traced)" : "observed wallet links"; return `Coordinated Sybil Cabal detected via ${ed}, collapsing apparent holder diversity.`; })()
      : clu.verdict === "UNAVAILABLE"
        ? (clu.excludedPublicFunders?.length > 0
          ? `Funder lineage filtered ${clu.excludedPublicFunders.length} public CEX/bridge hot wallet(s) with 0 false Sybil merges (fail-closed inconclusive).`
          : "Cluster coverage incomplete on public browser RPC — cannot rule out coordinated holders (fail-closed).")
      : obs.length
        ? `Observations (${obs.length}): ${obs.map((o) => o.title).join(", ")}.`
        : "No qualifying synchronized cluster links found within covered timing window.";
  const infs = [
    `Unified Risk Advisory (Not On-Chain Enforced · same engine as the CLI): ${rep.guardDecision} (${rep.riskScore}/100 ${rep.riskTier || ""}).`,
    alerts.length ? `Active Alerts (${alerts.length}): ${alerts.map((a) => a.title).join("; ")}.` : "No critical alerts fired across verified on-chain checks.",
    cluInf
  ];
  for (const txt of infs) iBox.appendChild(h("div", { class: "analyst-row r-inf" }, txt));

  const unavails = (rep.signals || []).filter((s) => s.state === "unavailable");
  const gaps = unavails.map((u) => `${u.title}: ${u.detail}`);
  for (const g of gaps.slice(0, 5)) gBox.appendChild(h("div", { class: "analyst-row r-gap" }, g));

  lastAnalystMarkdown = [
    `# SolScope v1.6.0 AI Research Brief: ${String(rep.symbol || "TOKEN").replace(/\x1b(?:\[[0-9;?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)?)|[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 24)} (${rep.guardDecision} | ${rep.riskScore}/100 ${rep.riskTier || ""})`,
    `Mint: ${rep.mint} | Generated: ${nowIso}`,
    "", "## 1. Observed On-Chain Facts", ...facts.map((f) => `- **${f.q}** ${f.s} [${f.c}]`),
    "", "## 2. Risk Inference (Separated)", ...infs.map((x) => `- ${x}`),
    "", "## 3. Unverified / Missing Telemetry", ...gaps.slice(0, 5).map((x) => `- ${x}`),
    "", "Research telemetry only - advisory, not on-chain enforcement or financial advice."
  ].join("\n");
}

function renderTradeTicket(rep) {
  const grid = $("tradeTicketGrid");
  if (!grid) return;
  // v1.4.0: the browser renders the SAME unified ticket model the CLI prints (src/trade-ticket.js parity).
  const ticket = buildTradeTicketCore(ticketInputFromBrowserReport(rep));
  rep.ticket = ticket;
  const cls = { ok: "tc-ok", warn: "tc-warn", danger: "tc-danger", unknown: "tc-unknown" };
  const cellEl = (title, c) =>
    h("div", { class: `t-cell ${cls[c.status] || "tc-unknown"}` },
      h("div", { class: "t-k" }, title, c.status === "unknown" ? h("span", { class: "t-badge" }, "UNKNOWN") : null),
      h("div", { class: "t-v" }, c.value),
      h("div", { class: "t-s" }, c.detail));
  const tb = $("ticketModeBadge");
  const isHardBlockOverride = rep.guardDecision === "BLOCK" && Number(rep.riskScore || 0) < 50 && Array.isArray(rep.hardBlocks) && rep.hardBlocks.length > 0;
  if (tb) {
    tb.textContent = isHardBlockOverride
      ? `BLOCK · ${rep.riskScore}/100 (HARD-BLOCK)`
      : `${rep.guardDecision} · ${rep.riskScore}/100 ${rep.riskTier || ""}`.trim();
    tb.className = `badge ${rep.guardDecision === "BLOCK" ? "b-danger" : rep.guardDecision === "LIMIT" ? "b-warn" : "b-ok"}`;
  }
  const tSub = $("ticketSub");
  if (tSub) {
    tSub.textContent = isHardBlockOverride
      ? `Hard-block override (${rep.hardBlocks.join(", ")}) triggered BLOCK despite score ${rep.riskScore}/100 · agent-wallet: ALLOW <30 · LIMIT 30–49 · BLOCK ≥50 / hard-block`
      : `Unified Browser = CLI policy (agent-wallet: ALLOW <30 · LIMIT 30–49 · BLOCK ≥50 / hard-block)`;
    tSub.classList.toggle("ticket-sub-hardblock", isHardBlockOverride);
  }
  const bl = $("ticketBottomLine");
  if (bl) {
    bl.textContent = ticket.bottomLine || "";
    bl.className = `ticket-bottomline ${rep.guardDecision === "BLOCK" ? "tb-danger" : rep.guardDecision === "LIMIT" ? "tb-warn" : "tb-ok"}`;
  }
  grid.replaceChildren(
    cellEl("1. Drain / Clawback", ticket.drain),
    cellEl("2. Transfer Tax", ticket.tax),
    cellEl("3. Cabal / Bundles", ticket.cabal),
    cellEl("4. Exit Cost (RT)", ticket.exitCost)
  );
  const note = $("ticketExitNote");
  if (note) {
    const ex = ticket.exitCost;
    const pc = (bps) => (bps === null ? "N/A" : `${(Math.round(bps) / 100).toFixed(2)}%`);
    const model = `x*y=k model $1k: ${pc(ex.model.rt1kBps)} · $10k: ${pc(ex.model.rt10kBps)}`;
    const q = rep.jupiterQuotes || null;
    if (ex.live.rt10kBps !== null || ex.live.rt1kBps !== null) {
      const delta = ex.live.rt10kBps !== null && ex.model.rt10kBps !== null ? Math.round(ex.live.rt10kBps - ex.model.rt10kBps) / 100 : null;
      note.textContent = `Live Jupiter CLMM Exit Cost $1k: ${pc(ex.live.rt1kBps)} · $10k: ${pc(ex.live.rt10kBps)}  |  ${model}${delta !== null ? `  |  Δ $10k (live − model) = ${delta > 0 ? "+" : ""}${delta.toFixed(2)} pts` : ""}`;
    } else if (rep.isFixture) {
      note.textContent = `Offline fixture — Jupiter quote not requested. ${model}`;
    } else if (!q || q.status === "pending") {
      note.textContent = `${model}  |  live Jupiter CLMM quote pending (4s timeout)…`;
    } else {
      note.textContent = `x*y=k (Jupiter unavailable${q.reason ? `: ${q.reason}` : ""}) — ${model}`;
    }
  }
}

function renderRiskBreakdown(rep) {
  const list = $("riskFactorList");
  if (!list) return;
  const badge = $("riskParityBadge");
  if (badge) {
    badge.textContent = `${rep.riskScore}/100 · ${rep.riskTier} · ${rep.guardDecision}${rep.transferTaxFloorApplied ? " · TAX FLOOR" : ""}`;
    badge.className = `badge ${rep.guardDecision === "BLOCK" ? "b-danger" : rep.guardDecision === "LIMIT" ? "b-warn" : "b-ok"}`;
  }
  const rows = (rep.factors || []).map((f) =>
    h("div", { class: `factor-row ${f.points > 0 ? (f.severity === "critical" || f.severity === "high" ? "f-crit" : "f-hit") : ""}` },
      h("div", { class: "factor-pts" }, `+${f.points}`),
      h("div", { class: "factor-txt" }, h("strong", null, f.title), h("div", { class: "factor-id" }, f.id), h("div", { class: "sig-detail" }, f.detail))));
  if ((rep.hardBlocks || []).length) {
    rows.unshift(h("div", { class: "factor-row f-crit" }, h("div", { class: "factor-pts" }, "BLOCK"), h("div", { class: "factor-txt" }, h("strong", null, "Hard block rule(s)"), h("div", { class: "factor-id" }, rep.hardBlocks.join(" · ")), h("div", { class: "sig-detail" }, "Any hard block forces BLOCK regardless of the numeric score."))));
  }
  list.replaceChildren(...rows);
}

let lastTokenRawBytes = null;
let xraySelected = null;
function renderXray(rep) {
  const box = $("xraySvg"), det = $("xrayDetail"), badge = $("xrayBadge");
  if (!box || !det) return;
  const bytes = lastTokenRawBytes;
  if (!bytes || !rep.tlvMap) {
    box.replaceChildren();
    det.textContent = "Raw account bytes unavailable for this report.";
    return;
  }
  if (badge) {
    badge.textContent = rep.isFixture ? "SYNTHETIC FIXTURE BYTES" : `LIVE RAW BYTES · SHA-256 ${String(rep.rawAccountSha256 || "").slice(0, 12)}…`;
    badge.className = `badge ${rep.isFixture ? "b-warn" : "b-info"}`;
  }
  const segs = buildXraySegments(rep.tlvMap, rep.mintInfo.extensions);
  if (xraySelected === null || xraySelected >= segs.length) xraySelected = segs.findIndex((s) => s.kind === "tlv");
  if (xraySelected < 0) xraySelected = 0;
  const svg = svgSpecToDom(buildTlvXraySpec(rep.tlvMap, rep.mintInfo.extensions, xraySelected));
  svg.addEventListener("click", (ev) => {
    const t = ev.target;
    const idx = t && t.getAttribute ? t.getAttribute("data-seg") : null;
    if (idx === null || idx === undefined) return;
    xraySelected = Number(idx);
    renderXray(rep);
  });
  box.replaceChildren(svg);
  const s = segs[xraySelected];
  if (!s) { det.textContent = "Select a segment above."; return; }
  const kv = (k, v) => h("div", null, h("span", { class: "xk" }, `${k}: `), String(v));
  const parts = [];
  if (s.kind === "tlv") {
    const e = s.entry;
    const dec = rep.mintInfo.extensions[e.index] || {};
    parts.push(kv("Extension", `${e.name} (TLV type ID ${e.typeId})${dec.decodeError ? ` — ${dec.decodeError}` : ""}`));
    parts.push(kv("TLV header offset", `${e.tlvOffset}..${e.payloadOffset} (u16 type + u16 length)`));
    parts.push(kv("Payload", `bytes ${e.payloadOffset}..${e.endOffset} · ${e.length} byte(s)${e.truncated ? " · TRUNCATED" : ""}`));
    parts.push(kv("Decoded state", dec.state || (dec.active ? "active" : "present")));
    const hex = hexSlice(bytes, e.payloadOffset, Math.min(e.endOffset, e.payloadOffset + 96));
    parts.push(h("span", { class: "xray-hex" }, `raw hex [${e.payloadOffset}..${Math.min(e.endOffset, e.payloadOffset + 96)}]: ${hex || "(empty payload)"}${e.length > 96 ? " …" : ""}`));
  } else {
    parts.push(kv("Region", s.label));
    parts.push(kv("Bytes", `${s.start}..${s.end} · ${s.length} byte(s)`));
    if (s.label === "MintHeader") parts.push(kv("Layout", "0..4 mintAuthority COption · 4..36 mintAuthority · 36..44 supply u64 · 44 decimals · 45 isInitialized · 46..50 freezeAuthority COption · 50..82 freezeAuthority"));
    if (s.label === "AccountType") parts.push(kv("Value", `${s.value} (${s.value === 1 ? "Mint" : s.value === 2 ? "Account" : "unknown"})`));
    parts.push(h("span", { class: "xray-hex" }, `raw hex [${s.start}..${Math.min(s.end, s.start + 96)}]: ${hexSlice(bytes, s.start, Math.min(s.end, s.start + 96))}${s.length > 96 ? " …" : ""}`));
  }
  det.replaceChildren(...parts);
}

function renderTokenReport(rep) {
  lastTokenReport = rep;
  lastBundle = null;
  $("tokenEmptyState")?.classList.add("hidden");
  $("tokenResults")?.classList.remove("hidden");
  if (typeof document !== "undefined" && document.body) {
    const wasActive = document.body.classList.contains("results-active");
    document.body.classList.add("results-active");
    if (!wasActive && typeof window !== "undefined" && window.innerWidth <= 899 && window.scrollY > 0) {
      try { window.scrollTo(0, 0); } catch {}
    }
  }
  renderTradeTicket(rep);
  renderRiskBreakdown(rep);
  renderXray(rep);
  $("resTitle").textContent = `${rep.symbol} — ${rep.name}`;
  $("resMint").textContent = `${rep.mint}  (${rep.modeLabel} · ${rep.elapsedMs}ms)`;
  $("resStdBadge").textContent = `${rep.mintInfo.standard} · ${rep.mintInfo.accountBytes}B`;
  const gb = $("resGuardBadge");
  gb.textContent = `Advisory: ${rep.guardDecision} (${rep.riskScore}/100 ${rep.riskTier || ""})`;
  gb.className = `badge ${rep.guardDecision === "BLOCK" ? "b-danger" : rep.guardDecision === "LIMIT" ? "b-warn" : "b-ok"}`;

  $("resKpis").replaceChildren(
    h("div", { class: "mini-kpi" }, h("div", { class: "mini-kpi-l" }, "Unified Risk"), h("div", { class: "mini-kpi-v" }, `${rep.riskScore}/100`)),
    h("div", { class: "mini-kpi" }, h("div", { class: "mini-kpi-l" }, "DEX Liquidity"), h("div", { class: "mini-kpi-v" }, fmtUsd(rep.dex.totalLiquidityUsd))),
    h("div", { class: "mini-kpi" }, h("div", { class: "mini-kpi-l" }, "24h Volume"), h("div", { class: "mini-kpi-v" }, fmtUsd(rep.dex.vol24hUsd))),
    h("div", { class: "mini-kpi" }, h("div", { class: "mini-kpi-l" }, "Exact Supply"), h("div", { class: "mini-kpi-v", style: "font-size:13px;" }, rep.mintInfo.supplyFormatted))
  );
  $("resExtPills").replaceChildren(
    h("span", { class: `ext-pill ${rep.mintInfo.mintAuthority ? "warn" : ""}` }, `MintAuth: ${rep.mintInfo.mintAuthority ? shortAddr(rep.mintInfo.mintAuthority) : "Revoked"}`),
    h("span", { class: `ext-pill ${rep.mintInfo.freezeAuthority ? "warn" : ""}` }, `FreezeAuth: ${rep.mintInfo.freezeAuthority ? shortAddr(rep.mintInfo.freezeAuthority) : "Revoked"}`),
    ...rep.mintInfo.extensions.slice(0, 40).map((e) => {
      let cls = "muted", lbl = e.name;
      if (e.decodeError) { cls = "danger"; lbl = `${e.name} (MALFORMED)`; }
      else if (e.name === "TransferFeeConfig") {
        const bps = Number(e.feeBps || 0);
        cls = bps > 0 ? "danger" : "warn";
        lbl = bps > 0 ? `TransferFeeConfig (${bps}bps ACTIVE)` : "TransferFeeConfig (0bps configured)";
      } else if (e.name === "TransferHook") {
        cls = e.programId ? "danger" : "muted";
        lbl = e.programId ? "TransferHook (ACTIVE)" : "TransferHook (programId=null)";
      } else if (e.name === "PermanentDelegate") {
        const act = e.delegate !== undefined ? Boolean(e.delegate) : true;
        cls = act ? "danger" : "muted";
        lbl = act ? "PermanentDelegate (ACTIVE)" : "PermanentDelegate (null)";
      } else if (e.name === "Pausable") {
        cls = e.paused ? "danger" : "warn";
        lbl = e.paused ? "Pausable (PAUSED)" : "Pausable (not paused)";
      } else if (e.name === "DefaultAccountState") {
        cls = e.accountState === "Frozen" ? "danger" : "muted";
        lbl = `DefaultAccountState (${e.accountState || "Initialized"})`;
      } else if (e.name === "NonTransferable") {
        cls = "danger"; lbl = "NonTransferable (Soulbound)";
      } else if (e.name === "PermissionedBurn") {
        cls = e.authority ? "danger" : "muted";
        lbl = e.authority ? "PermissionedBurn (ACTIVE)" : "PermissionedBurn (null)";
      } else if (e.name === "MintCloseAuthority") {
        cls = e.closeAuthority ? "warn" : "muted";
        lbl = e.closeAuthority ? "MintCloseAuthority (ACTIVE)" : "MintCloseAuthority (null)";
      } else if (e.name === "ScaledUiAmount") {
        cls = e.active ? "warn" : "muted";
        lbl = `ScaledUiAmount (${Number(e.effectiveMultiplier || 1).toFixed(4)}x)`;
      } else if (e.name === "ConfidentialTransferMint" || e.name === "ConfidentialTransferFeeConfig") {
        cls = e.active ? "warn" : "muted";
        lbl = `${e.name} (${e.active ? "active" : "dormant"})`;
      } else {
        cls = "";
      }
      return h("span", { class: `ext-pill ${cls}` }, lbl);
    })
  );

  const clu = rep.walletClusters;
  const cb = $("resClusterBadge");
  cb.textContent = clu.verdict === "INDEPENDENT_PASS" ? "INDEPENDENT_PASS (NO LINKS)" : clu.verdict;
  cb.className = `badge ${clu.verdict === "CABAL_ALERT" ? "b-danger" : clu.verdict === "COORDINATED_OBSERVATION" ? "b-warn" : clu.verdict === "INDEPENDENT_PASS" ? "b-ok" : "b-muted"}`;
  const ct = $("resClusterTitle");
  if (ct) ct.textContent = rep.isFixture ? "Offline Cabal & Wallet-Cluster Graph (Synthetic SOLC Fixture)" : "Live Cabal & Wallet-Cluster Network Graph";
  $("resClusterSub").textContent = clu.headline;
  $("resClusterCard").className = `card ${clu.verdict === "CABAL_ALERT" ? "card-danger" : ""}`;
  $("resClusterKpis").replaceChildren(
    h("div", { class: "mini-kpi" }, h("div", { class: "mini-kpi-l" }, "Unique Owners"), h("div", { class: "mini-kpi-v" }, clu.analyzedWalletCount)),
    h("div", { class: "mini-kpi" }, h("div", { class: "mini-kpi-l" }, "Effective Groups"), h("div", { class: "mini-kpi-v" }, clu.hasTelemetry ? clu.effectiveActorCount : "N/A")),
    h("div", { class: "mini-kpi" }, h("div", { class: "mini-kpi-l" }, "Collapse"), h("div", { class: "mini-kpi-v" }, clu.hasTelemetry ? `${clu.collapsePct}%` : "N/A")),
    h("div", { class: "mini-kpi" }, h("div", { class: "mini-kpi-l" }, "HHI Jump"), h("div", { class: "mini-kpi-v" }, clu.hasTelemetry ? `+${clu.hhiDelta}` : "N/A"))
  );
  const bound = $("resClusterBound");
  if (bound) bound.textContent = `${clu.actorBoundStatement || ""} · funder coverage ${clu.funderCoverage ? `${clu.funderCoverage.covered}/${clu.funderCoverage.total}` : "0/0"} · timing coverage ${clu.timingCoverage ? `${clu.timingCoverage.covered}/${clu.timingCoverage.total}` : "0/0"}`;
  const unres = $("resClusterUnresolved");
  if (unres) unres.replaceChildren(...(clu.unresolvedWallets || []).slice(0, 12).map((u) => h("span", { class: "ext-pill muted", title: u.wallet }, `${shortAddr(u.wallet)} · ${u.reason}`)));
  $("resClusterSvg").replaceChildren(renderClusterSvg(clu, rep.symbol));
  renderSolscanL2Extras(rep);
  $("resClusterActors").replaceChildren(
    ...(clu.hasTelemetry ? clu.clusters : []).map((a) =>
      h("div", { class: "actor-card" },
        h("div", { style: "font-weight:800;font-size:13px;color:#fda4af;" }, `${a.actorId || a.id}: ${a.walletCount} wallets -> ${a.combinedPct}% supply [${(a.edgeTypes || []).join(", ")}]${a.slotSpan !== null && a.slotSpan !== undefined ? ` (span ${a.slotSpan} slots)` : ""}`),
        h("div", null, ...(a.wallets || a.members || []).map((w) => {
          const txt = `${w.short || shortAddr(w.wallet)} (${w.pct}%)${w.label ? ` · ${w.label}` : ""}`;
          return w.fundedByTx
            ? (/^[1-9A-HJ-NP-Za-km-z]{64,96}$/.test(String(w.fundedByTx)) ? h("a", { class: "wallet-chip", href: `https://solscan.io/tx/${encodeURIComponent(w.fundedByTx)}`, target: "_blank", rel: "noopener noreferrer", title: `Verify genesis funding tx on Solscan: ${w.fundedByTx}` }, `${txt} ↗`) : h("span", { class: "wallet-chip" }, txt))
            : h("span", { class: "wallet-chip" }, txt);
        }))
      )
    )
  );

  const counts = { alert: 0, observation: 0, pass: 0, unavailable: 0 };
  for (const s of rep.signals) counts[s.state] = (counts[s.state] || 0) + 1;
  $("resSigCounts").textContent = `${counts.alert} Alert · ${counts.observation} Obs · ${counts.pass} Pass · ${counts.unavailable} Unavail`;
  renderAnalystBrief(rep);
  $("resSigGrid").replaceChildren(
    ...rep.signals.map((s) =>
      h("div", { class: `sig-item s-${s.state}` },
        h("div", { class: "sig-head" }, h("span", null, s.title), h("span", { class: `badge ${s.state === "alert" ? "b-danger" : s.state === "observation" ? "b-warn" : s.state === "pass" ? "b-ok" : "b-muted"}`, style: "padding:1px 6px;font-size:10px;" }, s.state.toUpperCase())),
        h("div", { class: "sig-detail" }, s.detail)
      )
    )
  );
}

/** Decode a TransferHook program's upgrade authority via 2 getAccountInfo calls (never throws). */
async function inspectHookProgramBrowser(programId, signal) {
  try {
    const acct = await rpcCall("getAccountInfo", [programId, { encoding: "base64" }], signal);
    const v = acct && acct.value;
    if (!v) return null;
    if (v.owner !== BPF_UPGRADEABLE_LOADER) return { isUpgradeable: false, immutable: true, upgradeAuthority: null };
    const prog = decodeUpgradeableProgramAccount(b64ToBytes(Array.isArray(v.data) ? v.data[0] : v.data));
    if (!prog) return null;
    const pd = await rpcCall("getAccountInfo", [prog.programData, { encoding: "base64", dataSlice: { offset: 0, length: 45 } }], signal);
    const pv = pd && pd.value;
    if (!pv) return null;
    return decodeProgramDataHeader(b64ToBytes(Array.isArray(pv.data) ? pv.data[0] : pv.data));
  } catch {
    return null;
  }
}

function assembleTokenReport(base, clu, ctx) {
  const signals = buildSignals16(base.mintInfo, base.dex, base.holders, clu, base.mint);
  const r = computeBrowserRisk(base.mintInfo, signals, clu, ctx);
  return {
    mint: base.mint, symbol: base.dex.symbol, name: base.dex.name,
    modeLabel: base.modeLabel, elapsedMs: base.elapsedMs, slot: base.slot, isFixture: Boolean(base.isFixture),
    mintInfo: base.mintInfo, dex: base.dex, walletClusters: clu, signals,
    riskScore: r.riskScore, riskTier: r.riskTier, guardDecision: r.guardDecision,
    factors: r.factors, hardBlocks: r.hardBlocks, transferTaxFloorApplied: r.transferTaxFloorApplied,
    unifiedMintInfo: r.unifiedMintInfo, slippage: r.slippage,
    jupiterQuotes: ctx.jupiterQuotes || null, holdersSummary: ctx.holders || null,
    rawAccountSha256: base.rawAccountSha256 || null, tlvMap: base.tlvMap || null,
    solscanHistory: ctx.solscanHistory || null,
    solscanSourceLabel: ctx.solscanSourceLabel || null,
    solscanProofSha256: ctx.solscanProofSha256 || null,
    solscanCapturedAtUtc: ctx.solscanCapturedAtUtc || null,
    auditedAtUtc: base.auditedAtUtc || new Date().toISOString()
  };
}

let activeInspectSeq = 0;
let activeInspectAbort = null;

async function runLiveMainnetInspect(mint) {
  const rawIn = String(mint || "").trim();
  const clean = PRESET_ALIASES[rawIn.toUpperCase()] || rawIn;
  const banner = $("tokenStatus");
  const seq = ++activeInspectSeq;
  if (activeInspectAbort) { try { activeInspectAbort.abort(); } catch {} }
  activeInspectAbort = new AbortController();
  const timeoutId = setTimeout(() => { try { activeInspectAbort?.abort(); } catch {} }, 14000);
  lastTokenReport = null;
  lastBundle = null;
  $("tokenResults")?.classList.add("hidden");

  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(clean)) {
    clearTimeout(timeoutId);
    document.body?.classList.remove("results-active");
    $("tokenEmptyState")?.classList.remove("hidden");
    banner.textContent = "Invalid Solana Base58 mint address.";
    banner.className = "status-banner err";
    return;
  }
  const rmb = $("rpcModeBadge"); if (rmb) { rmb.textContent = "LIVE BROWSER RPC · ZERO KEYS"; rmb.className = "badge b-info"; }
  const amb = $("resAnalystModeBadge"); if (amb) { amb.textContent = "LIVE MAINNET TELEMETRY"; amb.className = "badge b-info"; }
  banner.textContent = `Fetching raw on-chain mint bytes + DEX liquidity + holder graph for ${clean}...`;
  banner.className = "status-banner";
  const t0 = performance.now();
  const sig = activeInspectAbort.signal;
  try {
    const [acctRes, dexRes, rugRes] = await Promise.all([
      rpcCall("getAccountInfo", [clean, { encoding: "base64" }], sig),
      fetch(`https://api.dexscreener.com/latest/dex/tokens/${encodeURIComponent(clean)}`, { signal: sig }).then((r) => r.ok ? r.json() : null).catch(() => null),
      fetch(`https://api.rugcheck.xyz/v1/tokens/${encodeURIComponent(clean)}/report`, { signal: sig }).then((r) => r.ok ? r.json() : null).catch(() => null)
    ]);
    if (seq !== activeInspectSeq) return;
    if (!acctRes?.value) throw new Error("Mint account not found on Solana Mainnet-Beta");
    const rawB64 = Array.isArray(acctRes.value.data) ? acctRes.value.data[0] : acctRes.value.data;
    const slot = Number(acctRes.context?.slot || 0);
    const currentEpoch = slot > 0 ? Math.floor(slot / SLOTS_PER_EPOCH) : null;
    const rawBytes = b64ToBytes(rawB64);
    const mintInfo = decodeMintBinary(rawBytes, acctRes.value.owner, currentEpoch);

    const pairs = (dexRes?.pairs || []).filter((p) => p.chainId === "solana");
    const topP = pairs.sort((a, b) => Number(b.liquidity?.usd || 0) - Number(a.liquidity?.usd || 0))[0] || null;
    const pairTimes = pairs.map((p) => Number(p.pairCreatedAt || 0)).filter((t) => Number.isFinite(t) && t > 1e12);
    const has5m = pairs.some((p) => p.txns?.m5 && (typeof p.txns.m5.buys === "number" || typeof p.txns.m5.sells === "number"));
    const dex = {
      symbol: topP?.baseToken?.symbol || rugRes?.tokenMeta?.symbol || clean.slice(0, 6),
      name: topP?.baseToken?.name || rugRes?.tokenMeta?.name || "Solana Token",
      totalLiquidityUsd: pairs.length ? pairs.reduce((s, p) => s + Number(p.liquidity?.usd || 0), 0) : null,
      topPoolLiquidityUsd: topP ? Number(topP.liquidity?.usd || 0) : null,
      vol24hUsd: pairs.length ? pairs.reduce((s, p) => s + Number(p.volume?.h24 || 0), 0) : null,
      poolCount: pairs.length, topDex: topP?.dexId || "",
      earliestPairMs: pairTimes.length ? Math.min(...pairTimes) : null,
      buys5m: has5m ? pairs.reduce((s, p) => s + Number(p.txns?.m5?.buys || 0), 0) : null,
      sells5m: has5m ? pairs.reduce((s, p) => s + Number(p.txns?.m5?.sells || 0), 0) : null
    };

    const knownMap = rugRes?.knownAccounts || {};
    const excludedHolders = [];
    let holderSourceRows = Array.isArray(rugRes?.topHolders) && rugRes.topHolders.length > 0 ? rugRes.topHolders : [];
    // v1.4.2 NR-03 fix: when RugCheck omits topHolders (e.g. PYUSD), fall back to Solana Mainnet RPC getTokenLargestAccounts
    if (holderSourceRows.length === 0 && mintInfo.supplyRaw && BigInt(mintInfo.supplyRaw) > 0n) {
      try {
        const lgCtrl = new AbortController();
        const lgTid = setTimeout(() => lgCtrl.abort(), 5000);
        const lgRes = await fetch("https://api.mainnet-beta.solana.com", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getTokenLargestAccounts", params: [clean] }),
          signal: lgCtrl.signal
        }).then((r) => r.ok ? r.json() : null).finally(() => clearTimeout(lgTid));
        const vals = Array.isArray(lgRes?.result?.value) ? lgRes.result.value : [];
        const supplyFloat = Number(mintInfo.supplyRaw) / (10 ** Number(mintInfo.decimals || 0));
        if (vals.length > 0 && Number.isFinite(supplyFloat) && supplyFloat > 0) {
          holderSourceRows = vals.slice(0, 12).map((v) => {
            const ui = Number(v.uiAmountString ?? v.uiAmount ?? 0);
            const pct = Math.min(100, Math.max(0, (ui / supplyFloat) * 100));
            return { address: v.address, owner: v.address, pct: Math.round(pct * 100) / 100 };
          });
        }
      } catch {}
    }
    const rawHolders = holderSourceRows
      .filter((x) => {
        const ka = knownMap[x.owner] || knownMap[x.address] || {};
        const lbl = `${ka.name || ""} ${ka.type || ""}`;
        const isPool = ka.type === "AMM" || /amm|pool|vault|raydium|orca|meteora|whirlpool|pump[\s.]?fun/i.test(lbl);
        const isOffCurveOwnerPda = Boolean(x.owner && x.address && x.owner !== x.address && !isOnEd25519CurveBrowser(x.owner));
        const isProtocolPda = isOffCurveOwnerPda || VERIFIED_PROTOCOL_SIGNER_PDAS.has(x.owner) || VERIFIED_PROTOCOL_SIGNER_PDAS.has(x.address) || ka.type === "LOCKER" || /streamflow|vesting|locker/i.test(lbl);
        if (isPool) excludedHolders.push({ wallet: x.owner || x.address, reason: "amm_pool_excluded" });
        else if (isProtocolPda) excludedHolders.push({ wallet: x.owner || x.address, reason: isOffCurveOwnerPda ? "off_curve_pda_excluded" : "protocol_pda_excluded" });
        return !isPool && !isProtocolPda;
      })
      .slice(0, 12)
      .map((x) => ({
        owner: x.owner || x.address,
        tokenAccount: x.address && x.address !== x.owner ? x.address : null,
        pct: Number(x.pct || 0),
        fundedBy: null,
        firstSeenSlot: null,
        label: knownMap[x.owner]?.name || KNOWN_WALLET_LABELS[x.owner] || (x.insider ? "Insider" : null)
      }));

    // v1.4.1 Zero-Key Cluster Upgrade: probe each holder's mint-specific Token Account (ATA) FIRST!
    // Active sniper wallets often have 10,000+ lifetime owner txs (deep_history_skipped),
    // but only 1-10 txs on a newly bought mint's ATA — exposing real <=30-slot co-buy slots with ZERO API keys.
    const probeTargets = [];
    const seenOwner = new Set();
    for (const row of rawHolders) {
      if (seenOwner.has(row.owner)) continue;
      seenOwner.add(row.owner);
      probeTargets.push({ owner: row.owner, target: row.tokenAccount || row.owner });
      if (probeTargets.length >= 8) break;
    }
    const uniqOwners = probeTargets.map((p) => p.owner);
    const slotByOwner = new Map();
    const probeByOwner = new Map();
    for (let i = 0; i < probeTargets.length; i += 2) {
      if (seq !== activeInspectSeq) return;
      await Promise.all(probeTargets.slice(i, i + 2).map(async ({ owner, target }) => {
        try {
          let sigs = await rpcCall("getSignaturesForAddress", [target, { limit: 20 }], sig);
          if ((!Array.isArray(sigs) || sigs.length === 0) && target !== owner) {
            sigs = await rpcCall("getSignaturesForAddress", [owner, { limit: 20 }], sig);
          }
          if (Array.isArray(sigs) && sigs.length > 0 && sigs.length < 20) slotByOwner.set(owner, sigs[sigs.length - 1].slot);
          else if (Array.isArray(sigs) && sigs.length >= 20) probeByOwner.set(owner, "deep");
        } catch { probeByOwner.set(owner, "throttled"); }
      }));
    }
    if (seq !== activeInspectSeq) return;
    for (const hItem of rawHolders) {
      if (slotByOwner.has(hItem.owner)) hItem.firstSeenSlot = slotByOwner.get(hItem.owner);
      else if (probeByOwner.has(hItem.owner)) hItem.probe = probeByOwner.get(hItem.owner);
      else if (!uniqOwners.includes(hItem.owner)) hItem.probe = "deep";
    }

    let clu = buildClusterGraph(rawHolders, excludedHolders);
    let solscanHistory = null;
    let solscanSourceLabel = null;
    let solscanProofSha256 = null;
    let solscanCapturedAtUtc = null;

    // v1.5.0 P0-03: NEVER downgrade a live RPC CABAL_ALERT with a cached non-CABAL L2 capture, and NEVER let an UNAVAILABLE
    // L2 capture discard live RPC timing/funder coverage. Overlay a verified L2 capture ONLY when live clu.verdict === "UNAVAILABLE"
    // (mirroring src/inspector.js) OR when upgrading a non-CABAL live observation to a verified Solscan L2 CABAL_ALERT.
    const l2PackStatus = verifyL2ProofPackRuntime();
    const verifiedProof = (l2PackStatus.ok && l2PackStatus.pack?.tokens && Object.hasOwn(l2PackStatus.pack.tokens, clean)) ? l2PackStatus.pack.tokens[clean] : null;
    const proofVerdict = verifiedProof?.walletClusters?.verdict || "UNAVAILABLE";
    const liveHasFunderEvidence = Number(clu.funderCoverage?.covered || clu.walletsWithFunder || 0) >= 2;
    const shouldOverlayL2 = Boolean(
      verifiedProof &&
      !liveHasFunderEvidence &&
      proofVerdict !== "UNAVAILABLE" &&
      (clu.verdict === "UNAVAILABLE" || (clu.verdict !== "CABAL_ALERT" && proofVerdict === "CABAL_ALERT"))
    );
    if (shouldOverlayL2) {
      clu = normalizeSolscanClusterForBrowser(verifiedProof.walletClusters, {
        sourceLabel: `VERIFIED SOLSCAN PRO L2 CAPTURE (${String(verifiedProof.capturedAtUtc || "").slice(0, 16).replace("T", " ")} UTC)`,
        snapshotSha256: verifiedProof.snapshotSha256
      });
      solscanHistory = verifiedProof.history || null;
      solscanSourceLabel = `VERIFIED L2 CAPTURE · SHA-256 ${String(verifiedProof.snapshotSha256 || "").slice(0, 10)}`;
      solscanProofSha256 = verifiedProof.snapshotSha256 || null;
      solscanCapturedAtUtc = verifiedProof.capturedAtUtc || null;
    } else if (verifiedProof?.history) {
      solscanHistory = verifiedProof.history;
      solscanSourceLabel = `VERIFIED L2 CAPTURE · SHA-256 ${String(verifiedProof.snapshotSha256 || "").slice(0, 10)}`;
      solscanProofSha256 = verifiedProof.snapshotSha256 || null;
      solscanCapturedAtUtc = verifiedProof.capturedAtUtc || null;
    }

    const elapsedMs = Math.round(performance.now() - t0);
    lastTokenRawBytes = rawBytes;
    xraySelected = null;
    const base = {
      mint: clean, mintInfo, dex, holders: rawHolders,
      modeLabel: `LIVE MAINNET slot ${slot || "?"}${currentEpoch ? ` · epoch ${currentEpoch}` : ""}`,
      elapsedMs, slot: slot || null, isFixture: false,
      rawAccountSha256: sha256Bytes(rawBytes), tlvMap: buildTlvByteMap(rawBytes, acctRes.value.owner),
      auditedAtUtc: new Date().toISOString()
    };
    const initialHolders = buildBrowserHolderSummary(holderSourceRows, knownMap);
    const ctx = {
      mint: clean, dex, holders: initialHolders,
      jupiterMeta: { isVerified: false, unavailable: true, pending: true, topHoldersPercentage: null },
      jupiterQuotes: { status: "pending", rows: [] },
      solscanHistory, solscanSourceLabel, solscanProofSha256, solscanCapturedAtUtc
    };
    // 1) Render immediately with the x*y=k exit model (same unified risk engine as the CLI).
    renderTokenReport(assembleTokenReport(base, clu, ctx));
    // 2) Non-blocking enrichment: live Jupiter CLMM exit quotes (4s timeout), Jupiter verified flag and
    //    TransferHook upgrade authority. Any failure degrades to the model — it never blocks or fakes data.
    const hookProgram = toUnifiedMintInfo(mintInfo, clean).extensionSummary.transferHookProgram;
    const enrichCtrl = new AbortController();
    const enrichTimer = setTimeout(() => enrichCtrl.abort(), 5500);
    const enrichState = { jupiterQuotes: null, jupiterMeta: null, transferHookProgram: null };
    const applyEnrich = () => {
      if (seq !== activeInspectSeq) return;
      const effHolders = ctx.holders || (enrichState.jupiterMeta && enrichState.jupiterMeta.topHoldersPercentage !== null
        ? { top10Pct: enrichState.jupiterMeta.topHoldersPercentage, effectiveTop10Pct: enrichState.jupiterMeta.topHoldersPercentage, verifiedProtocolVaultCount: 0, verifiedProtocolVaultPct: 0, sourceLabel: "Jupiter Tokens v2 Audit Summary" }
        : null);
      renderTokenReport(assembleTokenReport(base, clu, { ...ctx, ...enrichState, holders: effHolders }));
      const q = enrichState.jupiterQuotes;
      const liveTxt = q === null
        ? "live Jupiter CLMM quote pending…"
        : q.status === "live"
          ? "live Jupiter CLMM exit quote applied"
          : `x*y=k exit model (Jupiter ${q.reason || "unavailable"})`;
      banner.textContent = `Live mainnet audit complete in ${elapsedMs}ms — decoded ${mintInfo.accountBytes}B raw binary (${mintInfo.extensions.length} Token-2022 TLV extensions) directly in browser · ${liveTxt}.`;
    };
    const pQuotes = fetchJupiterExitQuotes(clean, { signal: enrichCtrl.signal, timeoutMs: 4500, poolCount: dex.poolCount, topPoolLiquidityUsd: dex.topPoolLiquidityUsd })
      .catch(() => ({ status: "unavailable", reason: "timeout/network", rows: [] }))
      .then((q) => { enrichState.jupiterQuotes = q; applyEnrich(); });
    const pVer = fetchJupiterVerified(clean).catch(() => null)
      .then((jm) => {
        enrichState.jupiterMeta = jm || { isVerified: false, unavailable: true, topHoldersPercentage: null };
        applyEnrich();
      });
    const pHook = hookProgram
      ? inspectHookProgramBrowser(hookProgram, enrichCtrl.signal).catch(() => null).then((hi) => { if (hi) { enrichState.transferHookProgram = hi; applyEnrich(); } })
      : Promise.resolve();
    const pLiveSolscan = fetchLiveSolscanOverlayBrowser(clean, enrichCtrl.signal)
      .catch(() => null)
      .then((liveOv) => {
        if (!liveOv || seq !== activeInspectSeq) return;
        if (liveOv.cluster) clu = liveOv.cluster;
        if (liveOv.history) ctx.solscanHistory = liveOv.history;
        if (liveOv.sourceLabel) ctx.solscanSourceLabel = liveOv.sourceLabel;
        ctx.solscanProofSha256 = null;
        ctx.solscanCapturedAtUtc = new Date().toISOString();
        const rmb2 = $("rpcModeBadge");
        if (rmb2) { rmb2.textContent = liveOv.badgeText || "LIVE SOLSCAN PRO L2"; rmb2.className = "badge b-ok"; }
        applyEnrich();
      });
    Promise.allSettled([pQuotes, pVer, pHook, pLiveSolscan]).finally(() => clearTimeout(enrichTimer));
    try { const u = new URL(window.location.href); u.searchParams.set("mint", clean); window.history.replaceState({}, "", u.toString()); } catch {}
    banner.textContent = `Live mainnet audit complete in ${elapsedMs}ms — decoded ${mintInfo.accountBytes}B raw binary (${mintInfo.extensions.length} Token-2022 TLV extensions) directly in browser.`;
  } catch (err) {
    if (seq !== activeInspectSeq) return;
    document.body?.classList.remove("results-active");
    $("tokenEmptyState")?.classList.remove("hidden");
    const msg = err?.name === "AbortError" ? "RPC request timed out after 14s — public RPC may be throttled, please retry." : err.message;
    banner.textContent = `Live RPC error: ${msg}`;
    banner.className = "status-banner err";
  } finally {
    clearTimeout(timeoutId);
  }
}

function loadCabalDemo() {
  activeInspectSeq++;
  if (activeInspectAbort) { try { activeInspectAbort.abort(); } catch {} }
  $("mintInput").value = "";
  try { const u = new URL(window.location.href); u.searchParams.set("mint", "SOLC"); window.history.replaceState({}, "", u.toString()); } catch {}
  const rmb = $("rpcModeBadge"); if (rmb) { rmb.textContent = "OFFLINE MOCK FIXTURE"; rmb.className = "badge b-warn"; }
  const amb = $("resAnalystModeBadge"); if (amb) { amb.textContent = "OFFLINE MOCK FIXTURE"; amb.className = "badge b-warn"; }
  const holders = [
    { owner: "CabalW1111111111111111111111111111111111111", pct: 9.4, fundedBy: "MasterFunder9999999999999999999999999999999", firstSeenSlot: 328401100, label: "Sniper #1" },
    { owner: "CabalW2222222222222222222222222222222222222", pct: 8.6, fundedBy: "MasterFunder9999999999999999999999999999999", firstSeenSlot: 328401101, label: "Sniper #2" },
    { owner: "CabalW3333333333333333333333333333333333333", pct: 7.8, fundedBy: "MasterFunder9999999999999999999999999999999", firstSeenSlot: 328401102, label: "Sniper #3" },
    { owner: "CabalW4444444444444444444444444444444444444", pct: 6.9, fundedBy: "MasterFunder9999999999999999999999999999999", firstSeenSlot: 328401104, label: "Sniper #4" },
    { owner: "CabalW5555555555555555555555555555555555555", pct: 5.7, fundedBy: "AltRelay88888888888888888888888888888888888", firstSeenSlot: 328401104, label: "Bundle #5" },
    { owner: "RetailA666666666666666666666666666666666666", pct: 2.1, fundedBy: "IndepFunderA1111111111111111111111111111111", firstSeenSlot: 328409200 },
    { owner: "RetailB777777777777777777777777777777777777", pct: 1.8, fundedBy: "IndepFunderB2222222222222222222222222222222", firstSeenSlot: 328418500 }
  ];
  const clu = buildClusterGraph(holders);
  // v1.4.0: the offline fixture is a GENUINE Token-2022 account layout (synthetic bytes) run through the
  // real binary decoder + unified risk engine — nothing about its verdict is hard-coded.
  const key = (b) => Uint8Array.from({ length: 32 }, (_, i) => (b + i * 3) & 0xff);
  const rawBytes = buildSyntheticMintBytes({
    supplyRaw: 1000000000n * 1000000n, decimals: 6,
    extensions: [
      { typeId: 1, payload: transferFeePayload({ configAuthority: key(0x4d), withdrawAuthority: key(0x4d), olderEpoch: 0, olderBps: 500, newerEpoch: 0, newerBps: 500, maxFee: 1000000000000n }) },
      { typeId: 12, payload: key(0x4d) },
      { typeId: 18, payload: new Uint8Array(64) }
    ]
  });
  const mint = "So1CabalDemo111111111111111111111111111pump";
  const mintInfo = decodeMintBinary(rawBytes, TOKEN_2022_ID, 760);
  const dex = { symbol: "SOLC", name: "Cabal Collapse Benchmark (7 Wallets -> 3 Groups · Offline Mock)", totalLiquidityUsd: 11400, topPoolLiquidityUsd: 11400, vol24hUsd: 295000, poolCount: 1, topDex: "pumpswap", buys5m: 6, sells5m: 28 };
  const top10 = Math.round(holders.reduce((s, x) => s + x.pct, 0) * 100) / 100;
  lastTokenRawBytes = rawBytes;
  xraySelected = null;
  const rep = assembleTokenReport(
    { mint, mintInfo, dex, holders, modeLabel: "DETERMINISTIC OFFLINE MOCK FIXTURE", elapsedMs: 3, slot: null, isFixture: true, rawAccountSha256: sha256Bytes(rawBytes), tlvMap: buildTlvByteMap(rawBytes, TOKEN_2022_ID) },
    clu,
    { mint, dex, holders: { top10Pct: top10, sourceLabel: "offline fixture holders" }, jupiterQuotes: { status: "skipped", reason: "offline fixture", rows: [] } }
  );
  $("tokenStatus").className = "status-banner hidden";
  renderTokenReport(rep);
}

// ---------------------------------------------------------------------------------------------------
// Tab 2 state: last decoded tx, agent policy + session (persisted in localStorage), replay log
// ---------------------------------------------------------------------------------------------------
const LS_SESSION_KEY = "solscope.agentSession.v1";
const LS_REPLAY_KEY = "solscope.replayLog.v1";
let lastTxReport = null;
let lastTxGate = null;
let lastBundle = null;
let agentKillSwitch = false;
let agentSession = { dayUtc: "", spentTodaySol: 0 };
function lsGet(key) { try { return window.localStorage.getItem(key); } catch { return null; } }
function lsSet(key, val) { try { window.localStorage.setItem(key, val); return true; } catch { return false; } }
function lsDel(key) { try { window.localStorage.removeItem(key); } catch {} }
function todayUtc() { return new Date().toISOString().slice(0, 10); }
function loadAgentSession() {
  let saved = null;
  try { saved = JSON.parse(lsGet(LS_SESSION_KEY) || "null"); } catch { saved = null; }
  const day = todayUtc();
  // The daily cap is per UTC day: yesterday's spend never carries over.
  agentSession = saved && saved.dayUtc === day && Number.isFinite(Number(saved.spentTodaySol)) ? { dayUtc: day, spentTodaySol: Math.max(0, Number(saved.spentTodaySol)) } : { dayUtc: day, spentTodaySol: 0 };
}
function saveAgentSession() { lsSet(LS_SESSION_KEY, JSON.stringify(agentSession)); }
function readPolicyFromUi() {
  return {
    maxSolPerTx: $("apMaxSol").value.trim(),
    dailySolCap: $("apDailyCap").value.trim(),
    minReserveFloorSol: $("apReserve").value.trim(),
    maxPriorityFeeLamports: $("apMaxPrio").value.trim(),
    blockUnknownPrograms: Boolean($("apBlockUnknown").checked),
    recipientAllowlist: $("apAllowlist").value.split(/[\s,]+/).map((x) => x.trim()).filter(Boolean),
    killSwitchActive: agentKillSwitch
  };
}
function readSessionFromUi() {
  const balRaw = $("apBalance").value.trim();
  return { utcDay: agentSession.dayUtc, spentTodaySol: agentSession.spentTodaySol, walletSolBalance: balRaw === "" ? null : balRaw };
}
function renderSpendMeter(cap) {
  const fill = $("apSpendMeterFill"), label = $("apSpendLabel");
  const c = Number(cap);
  const spent = agentSession.spentTodaySol;
  const pct = Number.isFinite(c) && c > 0 ? Math.min(100, (spent / c) * 100) : spent > 0 ? 100 : 0;
  fill.style.width = `${pct.toFixed(1)}%`;
  fill.className = `spend-fill ${pct >= 100 ? "over" : ""}`;
  label.textContent = `Session spend (UTC ${agentSession.dayUtc}): ${spent} / ${Number.isFinite(c) ? c : "?"} SOL · remaining ${Number.isFinite(c) ? Math.max(0, Math.round((c - spent) * 1e9) / 1e9) : "?"} SOL`;
}
function renderKillSwitch() {
  const b = $("apKillSwitchBtn");
  b.setAttribute("aria-pressed", agentKillSwitch ? "true" : "false");
  b.textContent = agentKillSwitch ? "EMERGENCY KILL SWITCH: ACTIVE — ALL SIGNING DENIED" : "EMERGENCY KILL SWITCH: OFF";
}
/** Evaluate the current policy against the last decoded tx and paint the Policy Bar (fail-closed on bad input). */
function syncTxAllowSignKpi(gate, invalidPolicy) {
  const el = $("txKpiAllowSign");
  if (!el || !lastTxReport) return;
  if (invalidPolicy) { el.textContent = "NO (INVALID POLICY)"; return; }
  if (gate && gate.allowSign === false) { el.textContent = `NO (${gate.decisionLabel})`; return; }
  if (!gate) {
    el.textContent = lastTxPolicyInvalid ? "NO (INVALID POLICY)" : (String(lastTxReport.source || "").startsWith("Mainnet") ? "N/A (EXECUTED)" : "NO (GATE N/A)");
    return;
  }
  const ok = lastTxReport.allowSign === true && gate.allowSign === true;
  el.textContent = ok ? "YES*" : "NO (BLOCKED)";
}
let lastTxPolicyInvalid = false;
function evaluateAndRenderGate() {
  lastTxPolicyInvalid = false;
  const badge = $("apDecisionBadge"), detail = $("apDecisionDetail"), dig = $("apDigest"), line = $("txGateLine");
  renderKillSwitch();
  let policy;
  try {
    policy = normalizeAgentPolicy(readPolicyFromUi());
  } catch (err) {
    lastTxPolicyInvalid = true;
    lastTxGate = null;
    lastBundle = null;
    renderSpendMeter($("apDailyCap").value);
    badge.textContent = "INVALID POLICY · DENY";
    badge.className = "badge b-danger";
    detail.replaceChildren(h("span", { class: "viol" }, `Policy input rejected (fail-closed): ${err.message}`));
    dig.classList.add("hidden");
    if (line) line.replaceChildren();
    syncTxAllowSignKpi(null, true);
    return null;
  }
  renderSpendMeter(policy.dailySolCap);
  if (!lastTxReport && !policy.killSwitchActive) {
    lastTxGate = null;
    badge.textContent = "NO TX EVALUATED";
    badge.className = "badge b-muted";
    detail.textContent = "Decode a transaction to evaluate it against this policy. Limits are compared in exact integer lamports.";
    dig.classList.add("hidden");
    if (line) line.replaceChildren();
    return null;
  }
  if (lastTxReport && !lastTxReport.decodedOutflow && String(lastTxReport.source || "").startsWith("Mainnet")) {
    lastTxGate = null;
    lastBundle = null;
    badge.textContent = "GATE N/A (ALREADY EXECUTED)";
    badge.className = "badge b-muted";
    detail.textContent = "The signer policy gate applies to unsigned Base64 transactions before signing. A mainnet signature lookup is post-execution forensics.";
    dig.classList.add("hidden");
    if (line) line.replaceChildren();
    syncTxAllowSignKpi(null, false);
    return null;
  }
  let gate;
  try {
    gate = evaluateAgentPolicyGate(lastTxReport, policy, readSessionFromUi());
  } catch (err) {
    lastTxPolicyInvalid = true;
    lastTxGate = null;
    lastBundle = null;
    badge.textContent = "INVALID POLICY · DENY";
    badge.className = "badge b-danger";
    detail.replaceChildren(h("span", { class: "viol" }, `Policy/session rejected (fail-closed): ${err.message}`));
    dig.classList.add("hidden");
    if (line) line.replaceChildren();
    syncTxAllowSignKpi(null, true);
    return null;
  }
  lastTxGate = gate;
  lastBundle = null;
  syncTxAllowSignKpi(gate, false);
  badge.textContent = `${gate.decisionLabel} · allowSign=${gate.allowSign}`;
  badge.className = `badge ${gate.decision === "DENY" ? "b-danger" : gate.decision === "WARN" ? "b-warn" : "b-ok"}`;
  const kids = [h("div", null, `Tx SOL out ${gate.txSolOut} · projected daily spend ${gate.projectedDailySpendSol} / ${gate.policy.dailySolCap} SOL · remaining ${gate.remainingDailySol} SOL${gate.projectedWalletBalanceSol !== null ? ` · wallet after tx ${gate.projectedWalletBalanceSol} SOL` : ""}`)];
  for (const v of gate.violations) kids.push(h("span", { class: "viol" }, `[${v.code}] ${v.message}`));
  for (const w of gate.warnings) kids.push(h("span", { class: "viol", style: "color:#fde68a;" }, `[${w.code}] ${w.message}`));
  for (const n of gate.notEvaluated) kids.push(h("span", { class: "viol", style: "color:#94a3b8;" }, `[not evaluated] ${n.rule}: ${n.reason}`));
  if (gate.decision === "ALLOW") kids.push(h("div", { style: "color:#86efac;" }, "All policy limits satisfied — a client signer wrapper would be allowed to sign (advisory; nothing is enforced on-chain)."));
  detail.replaceChildren(...kids);
  dig.textContent = `policyDigest SHA-256: ${gate.policyDigest} · advisoryOnly: true · enforcementMode: ${gate.enforcementMode}`;
  dig.classList.remove("hidden");
  if (line) {
    line.replaceChildren(
      h("span", { class: `badge ${gate.decision === "DENY" ? "b-danger" : gate.decision === "WARN" ? "b-warn" : "b-ok"}` }, `Agent Policy Gate: ${gate.decisionLabel}`),
      ` ${gate.violations.map((v) => v.code).join(" · ") || (gate.decision === "WARN" ? "firewall requires human review" : "within all limits")} · advisoryOnly`
    );
  }
  return gate;
}

function inspectParsedIxList(ixList, feePayer, findings, rows, isInner = false) {
  for (const ix of ixList || []) {
    const pid = ix.programId || "";
    const pinfo = KNOWN_PROGRAMS[pid] || { name: ix.program || shortAddr(pid), trusted: false };
    const parsed = ix.parsed;
    let action = parsed?.type ? `${ix.program || "prog"}::${parsed.type}` : "Invoke";
    let detail = isInner ? `[CPI] ${pinfo.name}` : pinfo.name;
    if (parsed?.type === "setAuthority" && parsed.info?.newAuthority) {
      detail = `${isInner ? "[CPI] " : ""}SetAuthority(${parsed.info.authorityType}) -> ${shortAddr(parsed.info.newAuthority)}`;
      findings.push({ id: "DRN-001", sev: "CRITICAL", pts: 60, title: `Token SetAuthority (${parsed.info.authorityType})`, detail });
    } else if ((parsed?.type === "assign" || parsed?.type === "assignWithSeed" || parsed?.type === "allocateWithSeed") && parsed.info?.owner) {
      detail = `${isInner ? "[CPI] " : ""}System::${parsed.type} -> ${shortAddr(parsed.info.owner)}`;
      findings.push({ id: "DRN-002", sev: "CRITICAL", pts: 55, title: `Wallet Ownership Hijack (System::${parsed.type})`, detail });
    } else if (parsed?.type === "createAccount" || parsed?.type === "createAccountWithSeed") {
      const sol = Number(parsed.info?.lamports || 0) / 1e9;
      detail = `${isInner ? "[CPI] " : ""}CreateAccount ${sol.toFixed(4)} SOL (owner=${shortAddr(parsed.info?.owner)})`;
      if (sol >= 0.5) findings.push({ id: "DRN-006", sev: sol >= 2 ? "CRITICAL" : "HIGH", pts: sol >= 2 ? 60 : 35, title: `SOL Outflow via CreateAccount (${sol.toFixed(2)} SOL)`, detail });
      if (parsed.info?.owner && !KNOWN_PROGRAMS[parsed.info.owner]) findings.push({ id: "DRN-002", sev: "HIGH", pts: 35, title: "CreateAccount Owned by Unverified Program", detail });
    } else if (parsed?.type === "approve" || parsed?.type === "approveChecked") {
      detail = `${isInner ? "[CPI] " : ""}Approve delegate ${shortAddr(parsed.info?.delegate)}`;
      findings.push({ id: "DRN-003", sev: "HIGH", pts: 45, title: "SPL Token Delegate Approval", detail });
    } else if (parsed?.type === "closeAccount") {
      const dest = parsed.info?.destination, owner = parsed.info?.owner;
      detail = `${isInner ? "[CPI] " : ""}CloseAccount -> ${shortAddr(dest)}`;
      if ((owner && dest !== owner) || (feePayer && dest !== feePayer)) {
        findings.push({ id: "DRN-004", sev: "HIGH", pts: 35, title: "Token Account Close Rent Sweep", detail });
      }
    } else if ((parsed?.type === "authorize" || parsed?.type === "authorizeChecked" || parsed?.type === "authorizeWithSeed" || parsed?.type === "authorizeCheckedWithSeed") && pid === STAKE_ID) {
      detail = `${isInner ? "[CPI] " : ""}Stake::${parsed.type} -> ${shortAddr(parsed.info?.newAuthority)}`;
      findings.push({ id: "DRN-005", sev: "CRITICAL", pts: 55, title: `Stake Authority Takeover (Stake::${parsed.type})`, detail });
    } else if ((parsed?.type === "withdraw" || parsed?.type === "split" || parsed?.type === "moveStake" || parsed?.type === "moveLamports") && pid === STAKE_ID) {
      detail = `${isInner ? "[CPI] " : ""}Stake::${parsed.type} -> ${shortAddr(parsed.info?.destination || parsed.info?.newSplitAccount)}`;
      findings.push({ id: "DRN-006", sev: "HIGH", pts: 35, title: `Stake SOL/Position Outflow (Stake::${parsed.type})`, detail });
    } else if ((parsed?.type === "setLockup" || parsed?.type === "setLockupChecked" || parsed?.type === "merge" || parsed?.type === "deactivate") && pid === STAKE_ID) {
      detail = `${isInner ? "[CPI] " : ""}Stake::${parsed.type}`;
      findings.push({ id: "DRN-005", sev: "MEDIUM", pts: 25, title: `Stake Account Modification (Stake::${parsed.type})`, detail });
    } else if ((parsed?.type === "burn" || parsed?.type === "burnChecked") && (pid === SPL_TOKEN_ID || pid === TOKEN_2022_ID)) {
      const amtStr = String(parsed.info?.amount || parsed.info?.tokenAmount?.amount || "0");
      detail = `${isInner ? "[CPI] " : ""}Token ${parsed.type} ${amtStr}`;
      if (amtStr !== "0") findings.push({ id: "DRN-006", sev: "HIGH", pts: 35, title: `Token Balance Destruction (${parsed.type})`, detail });
    } else if ((parsed?.type === "transfer" || parsed?.type === "transferChecked" || parsed?.type === "transferCheckedWithFee") && (pid === SPL_TOKEN_ID || pid === TOKEN_2022_ID)) {
      const amtStr = String(parsed.info?.amount || parsed.info?.tokenAmount?.uiAmountString || parsed.info?.tokenAmount?.amount || "0");
      const dest = parsed.info?.destination || "unknown";
      detail = `${isInner ? "[CPI] " : ""}Token ${parsed.type} ${amtStr} -> ${shortAddr(dest)}`;
      if (amtStr !== "0" && dest !== parsed.info?.source) {
        findings.push({ id: "DRN-006", sev: "MEDIUM", pts: 20, title: `SPL Token Outflow (${parsed.type})`, detail });
      }
    } else if ((parsed?.type === "transfer" || parsed?.type === "transferWithSeed" || parsed?.type === "withdrawNonceAccount") && pid === SYSTEM_ID) {
      const sol = Number(parsed.info?.lamports || 0) / 1e9;
      detail = `${isInner ? "[CPI] " : ""}System::${parsed.type} ${sol.toFixed(4)} SOL -> ${shortAddr(parsed.info?.destination)}`;
      const isCosigner = Boolean(parsed.info?.source && parsed.info?.destination && parsed.info.source !== parsed.info.destination && feePayer && parsed.info.source !== feePayer);
      if ((sol >= 1 && parsed.info?.destination !== parsed.info?.source) || (isCosigner && sol > 0)) {
        findings.push({ id: "DRN-006", sev: isCosigner && sol >= 1 ? "HIGH" : "MEDIUM", pts: isCosigner && sol >= 1 ? 35 : 20, title: isCosigner ? `Co-Signer SOL Outflow (${sol.toFixed(2)} SOL)` : `Large SOL Outflow (${sol.toFixed(2)} SOL)`, detail });
      }
    } else if (pid && !pinfo.trusted) {
      findings.push({ id: "DRN-007", sev: "MEDIUM", pts: 15, title: `Unverified Program (${shortAddr(pid)})`, detail: `${isInner ? "[CPI] " : ""}Invokes non-allowlisted program ${shortAddr(pid)}.` });
    }
    rows.push({ index: isInner ? `CPI.${rows.length}` : rows.length, programName: pinfo.name, trusted: pinfo.trusted, action, detail });
  }
}

/** Paint the Tx Verdict Card (KPIs, gate line, lamport-flow diagram, findings, decoded instruction table). */
function renderTxReport(report, statusText) {
  lastTxReport = report;
  const gate = evaluateAndRenderGate();
  $("txResultCard").classList.remove("hidden");
  $("txVerdictHeadline").textContent = report.verdict === "DRAINER_BLOCK" ? "BLOCK SIGNING — Critical Wallet-Drainer Pattern Intercepted" : report.verdict === "WARN" ? "REVIEW CAREFULLY — Elevated Pre-Sign Caution" : lastTxPolicyInvalid ? "INVALID POLICY · DENY — Fix Policy Inputs Before Signing" : gate && gate.decision === "DENY" ? "POLICY DENY — No Drainer Rule Hit, But The Agent Policy Gate Refuses To Sign" : gate && gate.decision === "WARN" ? "POLICY WARN — Human Review Required Before Signing" : "NO KNOWN DRAINER RULES MATCHED — Verify Recipient & Amount Before Signing";
  $("txMetaLine").textContent = `${report.source} · tx=${report.version} · feePayer=${shortAddr(report.feePayer)} · allowSign=${report.allowSign}${report.simulation && report.simulation.executed ? ` · sim=${report.simulation.source}` : ""}`;
  const vb = $("txVerdictBadge");
  vb.textContent = `${report.verdict === "SAFE" ? "NO_DRAINER_HIT" : report.verdict} (${report.score}/100)`;
  vb.className = `badge ${report.verdict === "DRAINER_BLOCK" ? "b-danger" : report.verdict === "WARN" ? "b-warn" : "b-ok"}`;
  const signOk = Boolean(report.allowSign === true && gate && gate.allowSign === true);
  const kpiSignText = lastTxPolicyInvalid
    ? "NO (INVALID POLICY)"
    : !gate && String(report.source || "").startsWith("Mainnet")
      ? "N/A (EXECUTED)"
      : signOk
        ? "YES*"
        : gate && gate.decisionLabel
          ? `NO (${gate.decisionLabel})`
          : "NO (BLOCKED)";
  $("txKpis").replaceChildren(
    h("div", { class: "mini-kpi" }, h("div", { class: "mini-kpi-l" }, "Tx Format"), h("div", { class: "mini-kpi-v" }, report.version)),
    h("div", { class: "mini-kpi" }, h("div", { class: "mini-kpi-l" }, "Instructions"), h("div", { class: "mini-kpi-v" }, report.rows.length)),
    h("div", { class: "mini-kpi" }, h("div", { class: "mini-kpi-l" }, "Accounts / ALTs"), h("div", { class: "mini-kpi-v" }, `${report.accountCount} / ${report.altCount}`)),
    h("div", { class: "mini-kpi" }, h("div", { class: "mini-kpi-l" }, "Decoded SOL Out"), h("div", { class: "mini-kpi-v" }, report.decodedOutflow ? `${report.decodedOutflow.solOutSol}` : "N/A")),
    h("div", { class: "mini-kpi" }, h("div", { class: "mini-kpi-l" }, "Allow Sign"), h("div", { class: "mini-kpi-v", id: "txKpiAllowSign" }, kpiSignText))
  );
  $("txFlowSvg").replaceChildren(report.rows.length ? svgSpecToDom(buildTxFlowSpec(report)) : h("div", { class: "status-banner" }, "No decoded instructions to diagram."));
  const bd = report.simulation && report.simulation.balanceDelta && report.simulation.balanceDelta.evaluated ? report.simulation.balanceDelta : null;
  $("txFindingsList").replaceChildren(
    ...(bd ? [h("div", { class: `status-banner ${bd.mismatch ? "err" : ""}` }, `Balance-delta diff (${report.simulation.source === "offline-fixture" ? "OFFLINE FIXTURE — not a live RPC response" : "live simulateTransaction"}): ${bd.summary}`)] : []),
    ...(report.findings.length
      ? report.findings.map((f) => h("div", { class: `finding-card ${f.sev === "MEDIUM" ? "med" : ""}` }, h("strong", { style: "color:#fda4af;" }, `[${f.id}${f.code ? ` · ${f.code}` : ""} · ${f.sev}] ${f.title}`), h("div", { style: "font-size:12.5px;color:#cbd5e1;margin-top:3px;" }, f.detail)))
      : [h("div", { class: "status-banner" }, "No known drainer signatures (DRN-001..008) matched. Always verify recipient address, token mint, and amount before signing.")])
  );
  $("txIxBody").replaceChildren(...report.rows.map((r) => h("tr", null, h("td", { class: "mono" }, r.index), h("td", null, r.programName), h("td", { class: "mono" }, r.action), h("td", null, r.detail), h("td", null, r.trusted ? "✓ Yes" : "⚠ Unverified"))));
  if (statusText) $("txStatus").textContent = statusText;
  return report;
}

async function analyzeTxInput() {
  const raw = $("txInput").value.trim(), st = $("txStatus");
  $("txResultCard").classList.add("hidden");
  if (!raw) { st.textContent = "Paste a Base64 transaction or mainnet signature first."; return null; }
  st.textContent = "Decoding transaction wire bytes...";
  try {
    let report;
    if (/^[1-9A-HJ-NP-Za-km-z]{64,96}$/.test(raw)) {
      const tx = await rpcCall("getTransaction", [raw, { encoding: "jsonParsed", maxSupportedTransactionVersion: 1 }]);
      if (!tx) throw new Error("Transaction signature not found on mainnet");
      const msg = tx.transaction?.message || {};
      const keys = (msg.accountKeys || []).map((k) => typeof k === "string" ? k : k.pubkey);
      const findings = [];
      const rows = [];
      inspectParsedIxList(msg.instructions || [], keys[0], findings, rows, false);
      for (const grp of tx.meta?.innerInstructions || []) {
        inspectParsedIxList(grp.instructions || [], keys[0], findings, rows, true);
      }
      const verStr = tx.version === "legacy" || tx.version === undefined ? "legacy" : `v${tx.version}`;
      if (typeof tx.version === "number" && tx.version >= 1) {
        findings.push({ id: "DRN-007", sev: "MEDIUM", pts: 15, title: `Newer Transaction Version (${verStr})`, detail: "Versioned >=1 transaction; verify account tables & inner CPI carefully." });
      }
      const score = Math.min(100, findings.reduce((s, f) => s + f.pts, 0));
      const hasCritical = findings.some((f) => f.sev === "CRITICAL");
  const hasHigh = findings.some((f) => f.sev === "HIGH");
  const verdict = hasCritical || (hasHigh && score >= 50) ? "DRAINER_BLOCK" : score >= 15 ? "WARN" : "SAFE";
      const allowSign = verdict === "SAFE" && findings.length === 0 && rows.length > 0;
      report = { source: `Mainnet Slot ${tx.slot} (via Public RPC)`, version: verStr, feePayer: keys[0], accountCount: keys.length, altCount: (msg.addressTableLookups || []).length, score, verdict, allowSign, findings, rows, decodedOutflow: null, simulation: null };
    } else {
      report = analyzeRawBase64Browser(raw);
    }
    return renderTxReport(report, report.source.startsWith("Raw Base64")
      ? "Decoded locally in-browser (0 bytes sent over network)."
      : "Fetched via Solana public RPC and scanned top-level + inner CPI instructions.");
  } catch (err) {
    lastTxReport = null;
    $("txResultCard").classList.add("hidden");
    st.textContent = `Rejected (fail-closed): ${err.message}`;
    evaluateAndRenderGate();
    return null;
  }
}

/** Offline DRN-008 demo: static decode says "no drainer hit"; the simulated balance delta proves a hidden CPI drain. */
function runHiddenCpiFixture() {
  const out = $("sbSimOutput");
  $("txInput").value = TX_PRESETS.hiddenCpi;
  const staticOnly = analyzeRawBase64Browser(TX_PRESETS.hiddenCpi);
  const report = analyzeRawBase64Browser(TX_PRESETS.hiddenCpi, { simulationFixture: HIDDEN_CPI_SIM_FIXTURE });
  renderTxReport(report, "Offline simulateTransaction fixture applied (deterministic; not a live RPC response).");
  const bd = report.simulation.balanceDelta;
  out.textContent = `OFFLINE FIXTURE (not live RPC) · static decode alone: ${staticOnly.verdict === "SAFE" ? "NO_DRAINER_HIT" : staticOnly.verdict} (allowSign=${staticOnly.allowSign}) → with simulated pre/post balances: ${bd.summary} · ${report.verdict} (allowSign=${report.allowSign})`;
  out.className = "status-banner err";
  return report;
}

/** Live dry-run: fetch pre-state, simulateTransaction with `accounts` + `innerInstructions`, diff the balances. */
async function runLiveSimulation() {
  const outEl = $("sbSimOutput");
  const b64 = $("txInput").value.trim();
  if (!b64) return null;
  outEl.textContent = "Dry-running simulateTransaction (sigVerify=false, zero broadcast; requesting accounts + innerInstructions) on Solana mainnet RPC...";
  outEl.className = "status-banner";
  let report;
  try {
    report = analyzeRawBase64Browser(b64);
  } catch (err) {
    outEl.textContent = `Simulation skipped — wire bytes rejected (fail-closed): ${err.message}`;
    outEl.className = "status-banner err";
    return null;
  }
  try {
    const watch = simulationWatchList(report);
    let preRows = null;
    try {
      const pre = await rpcCall("getMultipleAccounts", [watch, { encoding: "base64" }]);
      preRows = watch.map((address, i) => {
        const v = pre && pre.value ? pre.value[i] : null;
        return v ? { address, lamports: v.lamports, owner: v.owner, data: Array.isArray(v.data) ? v.data[0] : v.data } : { address, lamports: 0, owner: null, data: null };
      });
    } catch { preRows = null; }
    const res = await rpcCall("simulateTransaction", [b64, { encoding: "base64", sigVerify: false, replaceRecentBlockhash: true, innerInstructions: true, accounts: { encoding: "base64", addresses: watch } }]);
    const v = res?.value || {};
    applySimulationToReport(report, preRows, v, "live-rpc");
    renderTxReport(report, "Live simulateTransaction result folded into the verdict (dry-run only; never broadcast).");
    const bd = report.simulation.balanceDelta;
    if (v.err) {
      outEl.textContent = `Mainnet RPC simulateTransaction [DRN-008 fail-closed]: err=${JSON.stringify(v.err)} · unitsConsumed=${v.unitsConsumed ?? 0} (never rewritten as SAFE).`;
      outEl.className = "status-banner err";
    } else {
      outEl.textContent = `Mainnet RPC simulateTransaction OK · unitsConsumed=${v.unitsConsumed ?? 0} · inner CPI ix=${report.simulation.innerInstructionCount} · ${bd && bd.evaluated ? bd.summary : `balance-delta diff not evaluated (${bd ? bd.reason : "no account state returned"})`} (dry-run only; never broadcast).`;
      outEl.className = `status-banner ${bd && bd.mismatch ? "err" : ""}`;
    }
    return report;
  } catch (err) {
    outEl.textContent = `Simulation unavailable (fail-closed): ${err.message}`;
    outEl.className = "status-banner err";
    return null;
  }
}

// --- 12/12 Judge Replay Workbench: persistent SHA-256 chain + interactive tamper verifier ---
let replayState = null;
function renderReplay(entries, opts) {
  const o = opts || {};
  const total = entries.length;
  const passed = entries.filter((e) => e.ok).length;
  $("txReplayCard").classList.remove("hidden");
  const v = verifyReplayChain(entries);
  $("txReplayBadge").textContent = !v.ok ? `TAMPERED AT #${v.brokenAt}` : `${passed} / ${total} PASS`;
  $("txReplayBadge").className = `badge ${v.ok && passed === total ? "b-ok" : "b-danger"}`;
  const banner = $("txReplayIntegrity");
  banner.classList.remove("hidden");
  if (v.ok) {
    banner.textContent = `${v.verified} / ${v.total} VERIFIED INTACT — every entry hash recomputes from genesis (chain head ${String(v.chainHead).slice(0, 24)}…)`;
    banner.className = "integrity-banner intact";
  } else {
    banner.textContent = `CHAIN INTEGRITY BROKEN AT ENTRY #${v.brokenAt} (expected hash != stored hash) — expected ${String(v.expectedHash).slice(0, 20)}… vs stored ${String(v.storedHash).slice(0, 20)}… · ${v.verified} / ${v.total} entries verified before the break`;
    banner.className = "integrity-banner broken";
  }
  const head = entries.length ? entries[entries.length - 1].entryHash : REPLAY_GENESIS_HASH;
  $("txReplayDigest").textContent = `Tamper-Evident Replay Chain SHA-256 Head: ${head} · ${total} deterministic wire-byte scenarios executed locally${o.when ? ` @ ${o.when}` : ""}${o.restored ? " · restored from localStorage" : ""}${o.persisted === false ? " · localStorage unavailable (not persisted)" : ""}`;
  const disp = (x) => (x === "SAFE" ? "NO_DRAINER_HIT" : x);
  $("txReplayBody").replaceChildren(...entries.map((r) =>
    h("tr", { class: !v.ok && r.idx === v.brokenAt ? "row-tampered" : null },
      h("td", { class: "mono" }, r.idx),
      h("td", null, r.name),
      h("td", { class: "mono" }, disp(r.firewall)),
      h("td", { class: "mono" }, r.gate),
      h("td", { class: "mono" }, disp(r.final)),
      h("td", { class: "mono" }, `${r.rules}${r.violations && r.violations.length ? ` · ${r.violations.join("+")}` : ""}`),
      h("td", { class: "mono" }, r.allowSign ? "true" : "false"),
      h("td", { class: "hash-cell" }, `${String(r.entryHash).slice(0, 14)}…`),
      h("td", null, h("span", { class: `badge ${!v.ok && r.idx === v.brokenAt ? "b-danger" : r.ok ? "b-ok" : "b-danger"}` }, !v.ok && r.idx === v.brokenAt ? "TAMPERED" : r.ok ? "PASS" : "FAIL"))
    )
  ));
  return v;
}
function runJudgeReplaySuite() {
  const res = runJudgeReplayCore();
  const when = new Date().toISOString();
  replayState = { entries: res.entries, when };
  const persisted = lsSet(LS_REPLAY_KEY, JSON.stringify(replayState));
  renderReplay(res.entries, { when, persisted });
  return res;
}
function restoreReplayFromStorage() {
  let saved = null;
  try { saved = JSON.parse(lsGet(LS_REPLAY_KEY) || "null"); } catch { saved = null; }
  if (!saved || !Array.isArray(saved.entries) || saved.entries.length === 0) return false;
  replayState = saved;
  renderReplay(saved.entries, { when: saved.when, restored: true });
  return true;
}
/** Mutate a COPY of entry #3's verdict in memory, re-verify, and show exactly where the chain breaks. */
function tamperReplayRow3() {
  if (!replayState) runJudgeReplaySuite();
  const copy = JSON.parse(JSON.stringify(replayState.entries));
  if (copy.length < 3) return null;
  copy[2].final = copy[2].final === "SAFE" ? "DRAINER_BLOCK" : "SAFE";
  copy[2].firewall = copy[2].final;
  copy[2].allowSign = true;
  return renderReplay(copy, { when: replayState.when });
}
function restoreReplayAndVerify() {
  if (!replayState) { runJudgeReplaySuite(); return verifyReplayChain(replayState.entries); }
  return renderReplay(replayState.entries, { when: replayState.when });
}

// --- Tab 3: evidence-bounded CSV audit + follower outcome chart ---
function runCsvAudit() {
  const st = $("csvStatus");
  const sigText = $("csvSignalsInput").value, trText = $("csvTradesInput").value;
  const sigParsed = parseCsvRfc(sigText);
  const trParsed = parseCsvRfc(trText);
  $("csvResultCard").classList.add("hidden");
  if (!sigParsed.records.length) {
    st.textContent = "Validation error: signals.csv must include a header row and at least 1 data row (required columns: token, wallets).";
    st.className = "status-banner err";
    return null;
  }
  if (!sigParsed.headers.includes("token") || !sigParsed.headers.includes("wallets")) {
    st.textContent = `Validation error: signals.csv missing required columns "token" and "wallets" (found: ${sigParsed.headers.join(", ") || "none"}).`;
    st.className = "status-banner err";
    return null;
  }
  if (trParsed.records.length > 0 && (!trParsed.headers.includes("wallet") || !trParsed.headers.includes("token"))) {
    st.textContent = `Validation error: trades.csv missing required columns "wallet" and "token".`;
    st.className = "status-banner err";
    return null;
  }
  const MAX_SIGNALS = 500;
  const MAX_TRADES = 5000;
  const sigTruncated = sigParsed.records.length > MAX_SIGNALS;
  const tradeTruncated = trParsed.records.length > MAX_TRADES;
  const allW = new Set();
  trParsed.records.slice(0, MAX_TRADES).forEach((t) => { const w = t.wallet || t.address || t.trader; if (w) allW.add(w); });
  sigParsed.records.slice(0, MAX_SIGNALS).forEach((s) => String(s.wallets || "").split(/[;| ]+/).filter(Boolean).forEach((w) => allW.add(w)));
  if (allW.size > 600) {
    st.textContent = `Safety cap: ${allW.size} unique wallets exceeds browser interactive cap (600). Run CLI "solscope clusters --csv" for large datasets.`;
    st.className = "status-banner err";
    return null;
  }
  const feeRaw = Number($("csvFeeSide").value);
  const fee = Number.isFinite(feeRaw) && feeRaw >= 0 && feeRaw <= 50 ? feeRaw : 2;
  const audit = auditCsvBrowser({ signalsCsv: sigText, tradesCsv: trText, preSignalGating: Boolean($("csvGateToggle").checked), feePerSidePct: fee, maxTradeRows: MAX_TRADES, maxSignalRows: MAX_SIGNALS });
  audit.inputRowCounts = { signalsInput: sigParsed.records.length, signalsAudited: audit.totalAlerts, signalsCapped: sigTruncated, tradesInput: trParsed.records.length, tradesAudited: Math.min(trParsed.records.length, MAX_TRADES), tradesCapped: tradeTruncated };
  const capNotes = [];
  if (sigTruncated) capNotes.push(`signals capped at ${MAX_SIGNALS} of ${sigParsed.records.length.toLocaleString()}`);
  if (tradeTruncated) capNotes.push(`trades capped at 5,000 of ${trParsed.records.length.toLocaleString()}`);
  const g = audit.preSignalGating;
  st.textContent = `Audited ${audit.totalAlerts} signal alert(s) and ${Math.min(trParsed.records.length, MAX_TRADES)} trade row(s)${capNotes.length ? ` (${capNotes.join("; ")})` : ""}${g.invalidTimestampRows ? ` · ${g.invalidTimestampRows} invalid-timestamp row(s) never used for co-buy links` : ""}.`;
  st.className = "status-banner";
  const isOfflineSample = sigText.trim() === CSV_SAMPLE_SIGNALS.trim() && trText.trim() === CSV_SAMPLE_TRADES.trim();
  const fb = $("csvFixtureBanner");
  if (fb) {
    if (isOfflineSample) {
      fb.textContent = "SYNTHETIC OFFLINE BENCHMARK (NOT LIVE MAINNET) — 8-alert toy fixture dataset demonstrating Union-Find collapse & 2%/side follower outcome replay. Paste your own real signals.csv + trades.csv above to audit live channels.";
      fb.className = "status-banner warn";
    } else {
      fb.className = "status-banner warn hidden";
    }
  }
  $("csvResultCard").classList.remove("hidden");
  $("csvSummarySub").textContent = `${audit.sybilAlertCount} of ${audit.totalAlerts} alerts flagged as coordinated sybil wallet clusters (${audit.strongCoBuyPairs.length} strong Jaccard co-buy pairs) · follower verdict: ${audit.followerOutcomeReplay.verdict}`;
  const b = $("csvVerdictBadge");
  b.textContent = audit.sybilAlertCount > 0 ? `${audit.sybilAlertCount} SYBIL ALERTS CAUGHT` : "NO LINKS DETECTED";
  b.className = `badge ${audit.sybilAlertCount > 0 ? "b-danger" : "b-ok"}`;
  const sy = audit.followerOutcomeReplay.cohorts.SYBIL_CLUSTER, og = audit.followerOutcomeReplay.cohorts.ORGANIC_UNLINKED;
  const pctTxt = (v) => (v === null ? "n/a" : `${v > 0 ? "+" : ""}${v}%`);
  $("csvKpis").replaceChildren(
    h("div", { class: "mini-kpi" }, h("div", { class: "mini-kpi-l" }, "Alerts Audited"), h("div", { class: "mini-kpi-v" }, audit.totalAlerts)),
    h("div", { class: "mini-kpi" }, h("div", { class: "mini-kpi-l" }, "Sybil Alerts"), h("div", { class: "mini-kpi-v" }, audit.sybilAlertCount)),
    h("div", { class: "mini-kpi" }, h("div", { class: "mini-kpi-l" }, "At Most Actors (Σ)"), h("div", { class: "mini-kpi-v" }, audit.atMostEffectiveActors)),
    h("div", { class: "mini-kpi" }, h("div", { class: "mini-kpi-l" }, "Sybil Net 24h"), h("div", { class: "mini-kpi-v" }, pctTxt(sy.netMedian24hPct))),
    h("div", { class: "mini-kpi" }, h("div", { class: "mini-kpi-l" }, "Organic Net 24h"), h("div", { class: "mini-kpi-v" }, pctTxt(og.netMedian24hPct)))
  );
  $("csvGatingNote").textContent = `Pre-signal gating ${g.enabled ? "ON" : "OFF"}: ${g.rule}. ${g.alertsGated} alert(s) gated · ${g.tradesExcludedAsLeakage} post-signal trade(s) excluded as current-alert leakage · ${audit.unresolvedWallets.length} unresolved wallet(s)${audit.unresolvedWallets.length ? ` (${audit.unresolvedWallets.map((u) => `${u.wallet}: ${u.reason}`).join(", ")})` : ""}. Effective-actor counts are upper bounds — missing telemetry cannot prove independence.`;
  $("csvChartSvg").replaceChildren(svgSpecToDom(buildFollowerChartSpec(audit, "24h")));
  $("csvAlertsBody").replaceChildren(...audit.alerts.map((r) => h("tr", null,
    h("td", null, r.index),
    h("td", { class: "mono" }, r.token),
    h("td", { class: "mono" }, r.alertedWallets),
    h("td", { class: "mono" }, `≤ ${r.atMostEffectiveActors}`),
    h("td", null, h("span", { class: `badge ${r.sybilSuspected ? "b-danger" : "b-ok"}` }, r.sybilSuspected ? "SYBIL_CLUSTER" : "NO_LINK")),
    h("td", { class: "mono" }, r.unresolvedWallets.length ? r.unresolvedWallets.map((u) => `${u.wallet}:${u.reason}`).join(" ") : "—"),
    h("td", { class: "mono" }, pctTxt(r.followerOutcome.gross24hPct)),
    h("td", { class: "mono" }, pctTxt(r.followerOutcome.net24hPct)))));
  return audit;
}

// --- Tab 4: offline partner contract replay + SHA-256 hash-linked audit bundle ---
function renderBundle(bundle, verification) {
  const v = verification || globalThis.SolScopeBundle.verifyAuditBundle(bundle);
  const st = $("bundleStatus");
  st.classList.remove("hidden");
  if (v.ok) {
    st.textContent = `${v.layers.length} / ${v.layers.length} LAYERS VERIFIED INTACT · bundleSha256 ${bundle.bundleSha256}`;
    st.className = "status-banner";
  } else {
    st.textContent = `CHAIN INTEGRITY BROKEN AT ${String(v.brokenAt).toUpperCase()} (expected hash != stored hash) · ${v.errors[0] || ""}`;
    st.className = "status-banner err";
  }
  const mode = (name) => {
    if (name === "partnerLayer") return bundle.partnerLayer?.solscanL2Capture?.sourceMode || bundle.partnerLayer?.solscan?.sourceMode || "offline-contract-fixture";
    if (name === "clusterLayer") return bundle.clusterLayer && bundle.clusterLayer.included === false ? "not-supplied" : bundle.clusterLayer?.sourceMode || (bundle.subject.mockMode ? "offline-fixture" : "zero-key-public");
    if (name === "mintLayer") return bundle.mintLayer && bundle.mintLayer.included === false ? "not-supplied" : bundle.subject.mockMode ? "offline-fixture" : "zero-key-public";
    if (name === "executionLayer") return bundle.executionLayer.included ? (bundle.executionLayer.txFirewall.simulation && bundle.executionLayer.txFirewall.simulation.source === "live-rpc" ? "local-wire-decode + live-sim" : "local-wire-decode") : "not-supplied";
    return "ledger";
  };
  $("bundleChainBody").replaceChildren(...v.layers.map((l) => h("tr", null,
    h("td", { class: "mono" }, l.index),
    h("td", { class: "mono" }, l.name),
    h("td", { class: "mono" }, mode(l.name)),
    h("td", { class: "hash-cell" }, `${String(l.storedHash || "(missing)").slice(0, 32)}…`),
    h("td", null, h("span", { class: `badge ${l.ok ? "b-ok" : "b-danger"}` }, l.ok ? "OK" : "BROKEN")))));
  $("bundleDigest").textContent = `bundleSha256: ${bundle.bundleSha256} ${v.bundleSha256Matches ? "(recomputed · matches)" : `(MISMATCH · expected ${v.expectedBundleSha256})`} · verify offline: node bin/solscope.js bundle --verify solscope-audit-bundle.json`;
  $("bundleNotConfirmed").replaceChildren(...bundle.notConfirmed.map((n) => h("span", { class: "ext-pill muted", title: n.detail }, `${n.code} [${n.layer}]`)));
  return v;
}
function runPartnerReplay() {
  const SB = globalThis.SolScopeBundle, FX = globalThis.SolScopePartnerFixtures;
  const st = $("bundleStatus");
  if (!SB || !FX) {
    st.classList.remove("hidden");
    st.textContent = "Partner replay engine not loaded (audit-bundle.js / partner-fixtures.js missing).";
    st.className = "status-banner err";
    return null;
  }
  const replay = SB.buildPartnerReplay({ solscan: FX.solscan, birdeye: FX.birdeye, rpcUrl: PUBLIC_RPC });
  const row = (txt, cite) => h("div", { class: "analyst-row r-fact" }, txt, cite ? h("span", { class: "cite-pill" }, cite) : null);
  const s = replay.solscan, be = replay.birdeye;
  const big = s.defi.routers.find((r) => r.amount2Raw && r.amount2Raw.length > 16) || s.defi.routers[0];
  $("partnerSolscanBox").replaceChildren(
    row(`${s.defi.rawCount} raw swap rows (${Object.entries(s.defi.rawByType).map(([k, n]) => `${n}× ${k}`).join(" + ")}) → ${s.defi.dedupedCount} unique transactions after trans_id dedup (${s.defi.duplicateRowsDropped} duplicate row(s) dropped; aggregator view wins over its own hops).`, "/v2.0/token/defi/activities"),
    row(`Swap USD total $${s.defi.totalSwapUsd.toLocaleString("en-US")} across ${s.topTraders.uniqueTraders} traders — not double-counted through router legs.`, "routers"),
    row(`${s.defi.exactAmountLegs} router legs parsed from amount*_str with exact BigInt string math; ${s.defi.beyondSafeIntegerLegs} exceed 2^53 (e.g. ${big.amount2Raw} raw = ${big.amount2Ui} UI).`, "amount_str"),
    row(`funded_by: ${s.fundedBy.walletsWithFunder}/${s.fundedBy.walletsAnalyzed} holders traced; ${s.fundedBy.sharedFunderGroups.map((gp) => `${gp.walletCount} wallets ← ${shortAddr(gp.funder)}`).join("; ") || "no shared funder"} → at most ${s.fundedBy.atMostEffectiveActors} effective actors.`, "/v2.0/account/metadata/multi"),
    ...s.fundedBy.unresolvedWallets.map((u) => h("div", { class: "analyst-row r-gap" }, `Unresolved ${shortAddr(u.wallet)}: ${u.reason}`))
  );
  $("partnerBirdeyeBox").replaceChildren(
    h("div", { class: "analyst-row r-inf" }, `Liquidity: ${be.liquidityCrossCheck.points.map((p) => `${p.source} $${Math.round(p.usd).toLocaleString("en-US")}`).join(" vs ")} → diverges ${be.liquidityCrossCheck.divergenceRatio}x; size against the conservative lower bound $${Math.round(be.liquidityCrossCheck.conservativeLiquidityUsd).toLocaleString("en-US")}.`, h("span", { class: "cite-pill" }, "/defi/token_overview")),
    h("div", { class: "analyst-row r-inf" }, `token_security omitted: [${be.security.authorityFieldsOmitted.join(", ") || "none"}] · raw mint bytes (${be.rpcAuthorityRescue.rawAccountBytes}B, SHA-256 ${String(be.rpcAuthorityRescue.rawAccountSha256).slice(0, 12)}…) decode an ACTIVE mintAuthority ${shortAddr(be.rpcAuthorityRescue.rpcMintAuthority || "none")} → rescued: [${be.rpcAuthorityRescue.rescuedFields.join(", ") || "none"}].`, h("span", { class: "cite-pill" }, "/defi/token_security + rpc:getAccountInfo")),
    ...be.findings.map((f) => h("div", { class: "analyst-row r-inf" }, `[${f.severity}] ${f.title}`))
  );
  $("partnerRpcBox").replaceChildren(h("div", { class: "analyst-row r-gap" }, `${replay.rpc.provider} · ${replay.rpc.endpoint} · latency ${replay.rpc.latencyMs === null ? "not probed (offline replay)" : `${replay.rpc.latencyMs}ms`} · custom RPC URLs are always printed with keys / tokens / basic-auth redacted.`));
  // v1.4.8 P1-4: NEVER overwrite a live mainnet token bundle with synthetic offline partner fixtures!
  const replaySubject = lastTokenReport && lastTokenReport.isFixture ? lastTokenReport : null;
  const layers = buildBrowserBundleLayers({ tokenReport: replaySubject, txReport: lastTxReport, gate: lastTxGate, partnerReplay: replay });
  const replayBundle = SB.sealAuditBundle({ ...layers, generatedAt: new Date().toISOString(), toolVersion: APP_VERSION });
  if (!lastTokenReport || lastTokenReport.isFixture) lastBundle = replayBundle;
  $("partnerReplayOut").classList.remove("hidden");
  renderBundle(replayBundle);
  return replayBundle;
}
function sealCurrentAuditBundle() {
  const SB = globalThis.SolScopeBundle;
  if (!SB) return null;
  if (lastTokenReport && !lastTokenReport.isFixture) {
    const layers = buildBrowserBundleLayers({ tokenReport: lastTokenReport, txReport: lastTxReport, gate: lastTxGate, partnerReplay: null });
    lastBundle = SB.sealAuditBundle({ ...layers, generatedAt: new Date().toISOString(), toolVersion: APP_VERSION });
    renderBundle(lastBundle);
    return lastBundle;
  }
  return runPartnerReplay();
}
function downloadBundle() {
  // Always freshly seal a live token bundle so prior Partner Replay clicks can NEVER contaminate it!
  if (lastTokenReport && !lastTokenReport.isFixture) sealCurrentAuditBundle();
  else if (!lastBundle) sealCurrentAuditBundle();
  if (!lastBundle) return null;
  const blob = new Blob([JSON.stringify(lastBundle, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = h("a", { href: url, download: "solscope-audit-bundle.json", style: "display:none;" });
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => { try { URL.revokeObjectURL(url); } catch {} }, 4000);
  return "solscope-audit-bundle.json";
}
function tamperBundle() {
  if (!lastBundle) sealCurrentAuditBundle();
  if (!lastBundle) return null;
  const copy = JSON.parse(JSON.stringify(lastBundle));
  copy.clusterLayer.verdict = "INDEPENDENT_PASS";
  copy.clusterLayer.atMostEffectiveActors = 99;
  return renderBundle(copy);
}

// --- Receipt card wiring (docs/receipt-card.js) ---
function currentVerifiedBundleShaFor(kind) {
  if (!lastBundle || !globalThis.SolScopeBundle) return null;
  const ver = globalThis.SolScopeBundle.verifyAuditBundle(lastBundle);
  if (!ver || !ver.ok) return null;
  if (kind === "token") {
    const bScore = lastBundle.mintLayer?.risk?.score ?? lastBundle.mintLayer?.riskScore;
    return lastTokenReport && lastBundle.subject && lastBundle.subject.mint === lastTokenReport.mint && bScore === lastTokenReport.riskScore ? lastBundle.bundleSha256 : null;
  }
  const ex = lastBundle.executionLayer;
  if (!ex || !ex.included || !lastTxReport) return null;
  const bDigest = ex.agentPolicyGate?.policyDigest ?? ex.policyDigest;
  const bVerdict = ex.txFirewall?.verdict ?? ex.firewallVerdict;
  const gateMatch = !lastTxGate || bDigest === lastTxGate.policyDigest;
  const verMatch = bVerdict === lastTxReport.verdict;
  return gateMatch && verMatch ? lastBundle.bundleSha256 : null;
}
function currentReceiptData(kind) {
  const srcRep = kind === "token" ? lastTokenReport : lastTxReport;
  if (srcRep && !srcRep.auditedAtUtc) srcRep.auditedAtUtc = new Date().toISOString();
  const utc = (srcRep && srcRep.auditedAtUtc) || new Date().toISOString();
  const sha = currentVerifiedBundleShaFor(kind);
  const data = kind === "token"
    ? (lastTokenReport ? buildTokenReceiptData(lastTokenReport, utc, sha) : null)
    : (lastTxReport ? buildTxReceiptData(lastTxReport, lastTxGate, utc, sha) : null);
  if (data && sha) data.bundleVerified = true;
  return data;
}
async function handleReceipt(kind, action, statusId) {
  const st = $(statusId);
  const R = globalThis.SolScopeReceipt;
  const data = currentReceiptData(kind);
  if (!R || !data) { if (st) st.textContent = kind === "token" ? "Inspect a token first." : "Decode a transaction first."; return null; }
  try {
    if (action === "png") { const f = await R.downloadReceiptPng(data); st.textContent = `Saved ${f} (1200×630).`; return f; }
    if (action === "svg") { const f = R.downloadReceiptSvg(data); st.textContent = `Saved ${f}.`; return f; }
    const txt = R.formatSocialShareText(data);
    await navigator.clipboard.writeText(txt);
    st.textContent = "Copied X/TG post to clipboard.";
    return txt;
  } catch (err) {
    st.textContent = `Receipt action failed: ${err.message}`;
    return null;
  }
}

function populateCasebook() {
  const rows = [
    ["USDG", "Token-2022 (866B)", "PermanentDelegate ACTIVE; TransferFee 0bps (configured); TransferHook programId=null", "44 ELEV (LIMIT)", "$29.3M total / $18.40M top (capture)", "INDEPENDENT_PASS (L2 2/5 funders) · UNAVAILABLE (pure-RPC)", "485061120"],
    ["NVDAx", "Token-2022 (679B)", "Regulated RWA Custody (PermDelegate + ScaledUi 1.003×); Pausable (not paused); Hook null", "48 ELEV (RWA · LIMIT)", "$4.63M total / $2.35M top (capture)", "INDEPENDENT_PASS (L2 2/4 funders) · UNAVAILABLE (pure-RPC)", "485061120"],
    ["PYUSD", "Token-2022 (866B)", "8 TLV exts (PermanentDelegate ACTIVE, 0bps TransferFee, TransferHook null, MintClose)", "44 ELEV (LIMIT)", "$37.65M total / $20.5M top (capture)", "UNAVAILABLE (fail-closed)", "484979846"],
    ["WHOOPZEE", "Token-2022 (516B)", "3 TLV exts (TransferFeeConfig 300bps ACTIVE, MetadataPointer, TokenMetadata)", "75 CRIT (BLOCK)", "$8.1K top pool ($10k exit >55%)", "CABAL_ALERT 9w→5a (L2; Binance 2 + Coinbase HW2 excl.)", "484979915"],
    ["BERN", "Token-2022 (278B)", "1 TLV ext (Epoch-aware TransferFeeConfig 269bps ACTIVE since epoch 698)", "49 ELEV (BLOCK w/ L2 · LIMIT pure-RPC)", "$234.4K total / $198K top (capture)", "CABAL_ALERT 9w→6a (L2) / UNAVAILABLE (pure-RPC)", "484979858"],
    ["KolMas", "SPL Token (82B)", "Pump.fun mint · 7 EOA holders (2.24%) funded by 1 private EOA · Bybit HW10 excl.", "42 HIGH at L2 capture (52 live thin-pool)", "$1.8K–$3.2K live DEX (volatile)", "CABAL_ALERT 9w→3a (L2 2026-12-24 07:09 UTC)", "L2-0709UTC"],
    ["GTR", "SPL Token (82B)", "87.56% off-curve Streamflow vesting PDA verified on-chain (excluded from EOA cabal)", "46 at L2 capture (38–46 live)", "$48K+ live DEX ($10k exit ~4%)", "INDEPENDENT_PASS (L2 5/8 funders · 87.56% Streamflow PDA)", "L2-0709UTC"],
    ["RAY", "SPL Token (82B)", "None (classic SPL; Binance Hot Wallet 2 CEX labeled)", "18 MOD (ALLOW)", "$11.52M total / $7.9M top (capture)", "UNAVAILABLE (owner dedup; 0 fake red cards)", "484979868"],
    ["BONK", "SPL Token (82B)", "None (classic SPL)", "23 MOD (ALLOW)", "$615.2K+ total DEX", "UNAVAILABLE (0% funder cov.)", "484979888"],
    ["JitoSOL", "SPL Token (82B)", "Stake-pool withdraw authority (LST allowlist)", "9 LOW (ALLOW)", "$6.69M+ live DEX pools", "UNAVAILABLE (0% funder cov.)", "485061120"]
  ];
  $("casebookBody").replaceChildren(...rows.map((r) => h("tr", null, ...r.map((c) => h("td", null, c)))));
  const cmp = [
    ["Raw Token-2022 TLV Decode (Configured vs Active)", "✓ Full Browser + CLI", "Partial", "Partial", "—", "—"],
    ["Wallet-Cluster Collapse + SVG Graph", "✓ Owner-Deduped Live SVG", "Limited", "Limited", "CLI CSV only", "—"],
    ["Pre-Sign Tx Firewall (DRN-001..008 + 12-Scenario Replay)", "✓ Browser + CLI + MCP", "—", "—", "—", "—"],
    ["Editable Agent Signer Policy Gate + Kill Switch", "✓ Browser + CLI + MCP (advisory)", "—", "—", "—", "—"],
    ["SHA-256 Hash-Linked Cross-Layer Audit Bundle", "✓ Browser ⇄ CLI verifiable", "—", "—", "—", "—"],
    ["5-State Missing-Data Honesty (Fail-Closed)", "✓ Explicit Unavailable", "Single score", "Single score", "Partial", "Partial"],
    ["10-Tool Compact AI Agent MCP + Advisory Policy", "✓ 0 npm deps", "—", "API / MCP", "2-tool MCP", "—"]
  ];
  $("compareBody").replaceChildren(...cmp.map((r) => h("tr", null, ...r.map((c, i) => h("td", i === 1 ? { style: "color:#14f195;font-weight:700;" } : null, c)))));
}

const TABS = [
  ["tabBtnToken", "panelToken"],
  ["tabBtnTx", "panelTx"],
  ["tabBtnCsv", "panelCsv"],
  ["tabBtnCasebook", "panelCasebook"]
];
function activateTab(btnId) {
  for (const [b, p] of TABS) {
    $(b).classList.toggle("active", b === btnId);
    $(b).setAttribute("aria-selected", b === btnId ? "true" : "false");
    $(p).classList.toggle("hidden", b !== btnId);
  }
}
TABS.forEach(([b]) => $(b).addEventListener("click", () => activateTab(b)));

$("liveMintForm").addEventListener("submit", (e) => { e.preventDefault(); runLiveMainnetInspect($("mintInput").value); });
document.querySelectorAll("[data-live-mint]").forEach((btn) => btn.addEventListener("click", () => { const m = btn.getAttribute("data-live-mint"); $("mintInput").value = m; runLiveMainnetInspect(m); }));
$("loadCabalDemoBtn").addEventListener("click", loadCabalDemo);
$("emptyCabalDemoBtn")?.addEventListener("click", loadCabalDemo);
$("copyAnalystMdBtn")?.addEventListener("click", async () => { try { await navigator.clipboard.writeText(lastAnalystMarkdown); $("copyAnalystMdBtn").textContent = "Copied Brief!"; setTimeout(() => { $("copyAnalystMdBtn").textContent = "Copy Cited Markdown"; }, 1800); } catch {} });
$("copyTokenSummaryBtn").addEventListener("click", async () => {
  if (!lastTokenReport) return;
  const r = lastTokenReport;
  const msg = `SolScope v${APP_VERSION} Audit: ${r.symbol} (${r.mint})\nUnified Risk: ${r.riskScore}/100 ${r.riskTier || ""} | Advisory: ${r.guardDecision} | Std: ${r.mintInfo.standard} (${r.mintInfo.extensions.length} TLV exts)\nClusters: ${r.walletClusters.verdict} (${r.walletClusters.actorBoundStatement || `${r.walletClusters.analyzedWalletCount} owners`})`;
  try { await navigator.clipboard.writeText(msg); $("copyTokenSummaryBtn").textContent = "Copied Alert!"; setTimeout(() => { $("copyTokenSummaryBtn").textContent = "Copy Telegram/Discord Alert"; }, 1200); } catch {}
});
$("copyTokenJsonBtn").addEventListener("click", async () => {
  if (!lastTokenReport) return;
  try { await navigator.clipboard.writeText(JSON.stringify(lastTokenReport, null, 2)); $("copyTokenJsonBtn").textContent = "Copied JSON!"; setTimeout(() => { $("copyTokenJsonBtn").textContent = "Copy JSON Report"; }, 1200); } catch {}
});

function scrollTxVerdictIntoView() {
  const el = $("txVerdictBanner") || $("txResultCard") || $("txResults");
  if (el && typeof el.scrollIntoView === "function") {
    requestAnimationFrame(() => el.scrollIntoView({ behavior: "smooth", block: "start" }));
  }
}
function wireTxPreset(btnId, key) {
  $(btnId)?.addEventListener("click", async () => { $("txInput").value = TX_PRESETS[key]; await analyzeTxInput(); scrollTxVerdictIntoView(); });
}
wireTxPreset("txPresetDrainerBtn", "drainer");
wireTxPreset("txPresetV0Btn", "v0Approve");
wireTxPreset("txPresetCloseBtn", "closeSweep");
wireTxPreset("txPresetCreateBtn", "createDrain");
wireTxPreset("txPresetStakeBtn", "stakeHijack");
wireTxPreset("txPresetUnknownBtn", "unknownOutflow");
wireTxPreset("txPresetBadBtn", "malformed");
wireTxPreset("txPresetSafeBtn", "safe");
wireTxPreset("txPresetSplBtn", "splTransfer500");
// Scenario 10 preloads 4.6 SOL of prior approved session spend so a clean 0.9 SOL transfer trips the daily cap.
$("txPresetDailyBtn")?.addEventListener("click", () => {
  agentKillSwitch = false;
  $("apDailyCap").value = "5";
  agentSession = { dayUtc: todayUtc(), spentTodaySol: 4.6 };
  saveAgentSession();
  $("txInput").value = TX_PRESETS.solTransfer09;
  analyzeTxInput().then(scrollTxVerdictIntoView);
});
// Scenario 11 arms the kill switch: even a clean 0.01 SOL + Memo transaction is denied.
$("txPresetKillBtn")?.addEventListener("click", () => {
  agentKillSwitch = true;
  $("txInput").value = TX_PRESETS.safe;
  analyzeTxInput().then(scrollTxVerdictIntoView);
});
$("txPresetHiddenBtn")?.addEventListener("click", () => { runHiddenCpiFixture(); scrollTxVerdictIntoView(); });
$("analyzeTxBtn").addEventListener("click", () => { analyzeTxInput().then(scrollTxVerdictIntoView); });

function loadCsvSample() {
  $("csvSignalsInput").value = CSV_SAMPLE_SIGNALS;
  $("csvTradesInput").value = CSV_SAMPLE_TRADES;
  return runCsvAudit();
}
$("csvLoadSampleBtn").addEventListener("click", loadCsvSample);
$("runCsvAuditBtn").addEventListener("click", runCsvAudit);

populateCasebook();

$("copyShareLinkBtn")?.addEventListener("click", async () => {
  const m = ($("resMint")?.textContent?.trim().split(/\s+/)[0]) || $("mintInput")?.value?.trim() || "";
  const u = new URL(window.location.href);
  u.search = "";
  if (m && !m.startsWith("So1CabalDemo")) u.searchParams.set("mint", m);
  try {
    await navigator.clipboard.writeText(u.toString());
    $("copyShareLinkBtn").textContent = "Copied URL!";
    setTimeout(() => { $("copyShareLinkBtn").textContent = "Copy Share Link"; }, 1800);
  } catch {}
});

$("copyMcpConfigBtn")?.addEventListener("click", async () => {
  const txt = $("mcpConfigPre")?.textContent || "";
  try {
    await navigator.clipboard.writeText(txt);
    $("copyMcpConfigBtn").textContent = "Copied mcp.json!";
    setTimeout(() => { $("copyMcpConfigBtn").textContent = "Copy mcp.json"; }, 1800);
  } catch {}
});

const qp = new URLSearchParams(window.location.search);
const qTab = (qp.get("tab") || "").toLowerCase();
const qMintRaw = (qp.get("mint") || "").trim();
if (qTab === "tx") activateTab("tabBtnTx");
else if (qTab === "csv") activateTab("tabBtnCsv");
else if (qTab === "casebook" || qTab === "mcp") activateTab("tabBtnCasebook");

if (qMintRaw) {
  if (qMintRaw.toUpperCase() === "SOLC" || qMintRaw.toUpperCase() === "DEMO") {
    loadCabalDemo();
  } else {
    const resolved = PRESET_ALIASES[qMintRaw.toUpperCase()] || qMintRaw;
    $("mintInput").value = resolved;
    runLiveMainnetInspect(resolved);
  }
}

if (qTab && !qMintRaw && window.innerWidth <= 640) {
  setTimeout(() => { document.querySelector(".main-tabs")?.scrollIntoView({ behavior: "auto", block: "start" }); }, 60);
}

$("txInput").value = TX_PRESETS.drainer;

// --- Interactive Build & Break Tx Sandbox (Real Solana Legacy Wire Serializer) ---
function encCompactU16(v) {
  const out = []; let n = v;
  do { let b = n & 0x7f; n >>= 7; if (n > 0) b |= 0x80; out.push(b); } while (n > 0);
  return new Uint8Array(out);
}
function concatU8(parts) {
  const total = parts.reduce((s, a) => s + a.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const a of parts) { out.set(a, o); o += a.length; }
  return out;
}
function writeU32LE(v) { const b = new Uint8Array(4); b[0] = v & 0xff; b[1] = (v >> 8) & 0xff; b[2] = (v >> 16) & 0xff; b[3] = (v >> 24) & 0xff; return b; }
function writeU64LE(big) { const b = new Uint8Array(8); let x = BigInt(big); for (let i = 0; i < 8; i++) { b[i] = Number(x & 0xffn); x >>= 8n; } return b; }
function buildLegacyWireTxB64(keysB58, ixs) {
  const sig = new Uint8Array(64);
  const hdr = new Uint8Array([1, 0, 1]);
  const keyBytes = keysB58.map((k) => { const kb = decodeBase58(k); if (kb.length !== 32) throw new Error(`Address ${k} is not 32 bytes`); return kb; });
  const bh = new Uint8Array(32).fill(7);
  const ixBufs = ixs.map((ix) => concatU8([new Uint8Array([ix.progIdx]), encCompactU16(ix.accs.length), new Uint8Array(ix.accs), encCompactU16(ix.data.length), ix.data]));
  const raw = concatU8([new Uint8Array([1]), sig, hdr, encCompactU16(keysB58.length), ...keyBytes, bh, encCompactU16(ixs.length), ...ixBufs]);
  return bytesToB64(raw);
}
function buildSandboxTxB64(action, amountStr, targetB58) {
  const VICTIM = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
  const TOKEN_SRC = "5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1";
  const MINT_DUMMY = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
  const target = String(targetB58 || "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin").trim();
  if (!isValidBase58Address(target)) throw new Error(`Invalid target Solana Base58 address: "${target.slice(0, 48)}"`);
  const isMax = /^max$/i.test(String(amountStr || "").trim());
  const numVal = Number(amountStr);
  if (!isMax && amountStr !== "" && (!Number.isFinite(numVal) || numVal < 0 || numVal > MAX_POLICY_SOL_BR)) {
    throw new Error(`Sandbox amount "${amountStr}" out of safe range (0..${MAX_POLICY_SOL_BR})`);
  }
  const lamports = isMax ? 10_000_000_000n : solToLamportsBig(Number.isFinite(numVal) ? numVal : 0.01);
  if (action === "sol_transfer") {
    const data = concatU8([writeU32LE(2), writeU64LE(lamports)]);
    return buildLegacyWireTxB64([VICTIM, target, SYSTEM_ID], [{ progIdx: 2, accs: [0, 1], data }]);
  }
  if (action === "spl_transfer") {
    const rawUnits = isMax ? 0xffffffffffffffffn : BigInt(Math.max(1, Math.round((Number.isFinite(numVal) ? numVal : 100) * 1e6)));
    const data = concatU8([new Uint8Array([12]), writeU64LE(rawUnits), new Uint8Array([6])]);
    return buildLegacyWireTxB64([VICTIM, TOKEN_SRC, MINT_DUMMY, target, SPL_TOKEN_ID], [{ progIdx: 4, accs: [1, 2, 3, 0], data }]);
  }
  if (action === "spl_approve") {
    const rawUnits = isMax ? 0xffffffffffffffffn : BigInt(Math.max(1, Math.round((Number.isFinite(numVal) ? numVal : 100) * 1e6)));
    const data = concatU8([new Uint8Array([4]), writeU64LE(rawUnits)]);
    return buildLegacyWireTxB64([VICTIM, TOKEN_SRC, target, SPL_TOKEN_ID], [{ progIdx: 3, accs: [1, 2, 0], data }]);
  }
  if (action === "close_sweep") {
    return buildLegacyWireTxB64([target, TOKEN_SRC, VICTIM, SPL_TOKEN_ID], [{ progIdx: 3, accs: [1, 0, 2], data: new Uint8Array([9]) }]);
  }
  if (action === "create_drain") {
    const data = concatU8([writeU32LE(0), writeU64LE(lamports), writeU64LE(0n), decodeBase58(target)]);
    return buildLegacyWireTxB64([VICTIM, target, SYSTEM_ID], [{ progIdx: 2, accs: [0, 1], data }]);
  }
  if (action === "sys_assign") {
    const data = concatU8([writeU32LE(1), decodeBase58(target)]);
    return buildLegacyWireTxB64([VICTIM, SYSTEM_ID], [{ progIdx: 1, accs: [0], data }]);
  }
  if (action === "stake_auth") {
    const data = concatU8([writeU32LE(1), decodeBase58(target), writeU32LE(0)]);
    return buildLegacyWireTxB64([VICTIM, TOKEN_SRC, STAKE_ID], [{ progIdx: 2, accs: [1, 0], data }]);
  }
  throw new Error(`Unknown sandbox action: ${action}`);
}

let sandboxChainHead = "0000000000000000";
let sandboxRunCount = 0;
async function runSandboxBuild() {
  const outEl = $("sbSimOutput");
  try {
    const act = $("sbAction").value;
    const amt = $("sbAmount").value.trim();
    const tgt = $("sbTarget").value.trim();
    const b64 = buildSandboxTxB64(act, amt, tgt);
    $("txInput").value = b64;
    const rep = await analyzeTxInput();
    if (!rep) throw new Error("rebuilt wire bytes were rejected by the decoder");
    sandboxRunCount++;
    const rules = rep.findings.map((f) => f.id).join(", ") || "NONE";
    const gateTxt = lastTxGate ? lastTxGate.decisionLabel : "GATE_N/A";
    sandboxChainHead = sha256HexSync(`${sandboxChainHead}|${sandboxRunCount}|${act}|${amt}|${rep.verdict}|${rules}|${gateTxt}`).slice(0, 24);
    outEl.textContent = `Rebuilt real Legacy wire (${rep.source}) → ${rep.verdict === "SAFE" ? "NO_DRAINER_HIT" : rep.verdict} (${rep.score}/100, allowSign=${rep.allowSign}, rules=${rules}) → ${gateTxt} · SHA-256 Chain #${sandboxRunCount}: ${sandboxChainHead}`;
    outEl.className = `status-banner ${rep.allowSign && (!lastTxGate || lastTxGate.allowSign) ? "" : "err"}`;
    scrollTxVerdictIntoView();
  } catch (err) {
    outEl.textContent = `Sandbox error: ${err.message}`;
    outEl.className = "status-banner err";
  }
}
$("sbBuildBtn")?.addEventListener("click", runSandboxBuild);
$("sbQuickSafeBtn")?.addEventListener("click", () => { $("sbAction").value = "sol_transfer"; $("sbAmount").value = "0.01"; runSandboxBuild(); });
$("sbQuickWarnBtn")?.addEventListener("click", () => { $("sbAction").value = "sol_transfer"; $("sbAmount").value = "1.5"; runSandboxBuild(); });
$("sbQuickTokenBtn")?.addEventListener("click", () => { $("sbAction").value = "spl_transfer"; $("sbAmount").value = "500"; runSandboxBuild(); });
$("sbQuickBlockBtn")?.addEventListener("click", () => { $("sbAction").value = "spl_approve"; $("sbAmount").value = "MAX"; runSandboxBuild(); });
$("sbSimulateBtn")?.addEventListener("click", runLiveSimulation);
$("sbSimFixtureBtn")?.addEventListener("click", runHiddenCpiFixture);

// --- Agent Guardrail Policy Bar wiring ---
for (const id of ["apMaxSol", "apDailyCap", "apReserve", "apBalance", "apMaxPrio", "apAllowlist"]) {
  $(id)?.addEventListener("input", () => { evaluateAndRenderGate(); });
}
$("apBlockUnknown")?.addEventListener("change", () => { evaluateAndRenderGate(); });
$("apKillSwitchBtn")?.addEventListener("click", () => { agentKillSwitch = !agentKillSwitch; evaluateAndRenderGate(); });
$("apResetSessionBtn")?.addEventListener("click", () => { agentSession = { dayUtc: todayUtc(), spentTodaySol: 0 }; saveAgentSession(); evaluateAndRenderGate(); });
$("apApproveSpendBtn")?.addEventListener("click", () => {
  const gate = evaluateAndRenderGate();
  const detail = $("apDecisionDetail");
  if (!gate || gate.allowSign !== true) {
    detail.appendChild(h("span", { class: "viol" }, `Signing refused — gate decision is ${gate ? gate.decisionLabel : "not available"}; no spend recorded.`));
    return;
  }
  // Only an ALLOWed transaction consumes daily budget; the wallet balance input is the operator's configured value.
  const nextSess = applyGateToSession(agentSession, gate);
  agentSession = { ...nextSess, dayUtc: nextSess.utcDay || todayUtc() };
  saveAgentSession();
  evaluateAndRenderGate();
  $("apDecisionDetail").appendChild(h("div", { style: "color:#7dd3fc;" }, `Recorded ${gate.txSolOut} SOL of approved spend (simulated signature — nothing was signed or broadcast). Repeat to watch the cumulative daily cap trip.`));
});
$("apCopyLazorSpecBtn")?.addEventListener("click", async () => {
  const btn = $("apCopyLazorSpecBtn");
  try {
    const spec = buildLazorKitPolicySpec(readPolicyFromUi());
    await navigator.clipboard.writeText(JSON.stringify(spec, null, 2));
    btn.textContent = "Copied (advisoryOnly: true)";
  } catch (err) {
    btn.textContent = "Copy failed — fix policy inputs";
  }
  setTimeout(() => { btn.textContent = "Copy LazorKit Policy Spec JSON"; }, 1800);
});

// --- Judge Replay Workbench wiring ---
$("runReplaySuiteBtn")?.addEventListener("click", runJudgeReplaySuite);
$("tamperReplayBtn")?.addEventListener("click", tamperReplayRow3);
$("restoreReplayBtn")?.addEventListener("click", restoreReplayAndVerify);
$("clearReplayLogBtn")?.addEventListener("click", () => { replayState = null; lsDel(LS_REPLAY_KEY); $("txReplayCard").classList.add("hidden"); $("txReplayBody").replaceChildren(); });

// --- Partner replay + audit bundle wiring ---
$("runPartnerReplayBtn")?.addEventListener("click", runPartnerReplay);
$("downloadBundleBtn")?.addEventListener("click", downloadBundle);
$("verifyBundleBtn")?.addEventListener("click", () => { if (!lastBundle) sealCurrentAuditBundle(); if (lastBundle) renderBundle(lastBundle); });
$("tamperBundleBtn")?.addEventListener("click", tamperBundle);

// --- Receipt card wiring ---
$("ticketPngBtn")?.addEventListener("click", () => handleReceipt("token", "png", "ticketReceiptStatus"));
$("ticketSvgBtn")?.addEventListener("click", () => handleReceipt("token", "svg", "ticketReceiptStatus"));
$("ticketShareBtn")?.addEventListener("click", () => handleReceipt("token", "share", "ticketReceiptStatus"));
$("txPngBtn")?.addEventListener("click", () => handleReceipt("tx", "png", "txReceiptStatus"));
$("txSvgBtn")?.addEventListener("click", () => handleReceipt("tx", "svg", "txReceiptStatus"));
$("txShareBtn")?.addEventListener("click", () => handleReceipt("tx", "share", "txReceiptStatus"));

// --- 30-Second Judge Guided Tour ---
let tourIndex = -1;
function clearTourFocus() { document.querySelectorAll(".tour-focus").forEach((el) => el.classList.remove("tour-focus")); }
function runTourAction(action) {
  if (action === "token") { if (!lastTokenReport || lastTokenReport.isFixture) { $("mintInput").value = PRESET_ALIASES.USDG; runLiveMainnetInspect(PRESET_ALIASES.USDG); } }
  else if (action === "replay") { runJudgeReplaySuite(); }
  else if (action === "csv") { loadCsvSample(); }
  else if (action === "partner") { runPartnerReplay(); }
}
function renderTourStep() {
  const step = JUDGE_TOUR_STEPS[tourIndex];
  if (!step) return;
  activateTab(step.tab);
  runTourAction(step.action);
  $("tourTitle").textContent = step.title;
  $("tourBody").textContent = step.body;
  $("tourDots").textContent = `${step.step} / ${JUDGE_TOUR_STEPS.length}`;
  $("tourBackBtn").disabled = tourIndex === 0;
  $("tourNextBtn").textContent = tourIndex === JUDGE_TOUR_STEPS.length - 1 ? "Finish ✓" : "Next →";
  clearTourFocus();
  const anchor = $(step.anchor);
  if (anchor) {
    anchor.classList.add("tour-focus");
    try { anchor.scrollIntoView({ behavior: "smooth", block: "start" }); } catch {}
  }
}
function openTour(index) {
  tourIndex = Math.max(0, Math.min(JUDGE_TOUR_STEPS.length - 1, Number(index) || 0));
  $("tourRibbon").classList.remove("hidden");
  document.body.classList.add("tour-open");
  renderTourStep();
}
function closeTour() {
  tourIndex = -1;
  $("tourRibbon").classList.add("hidden");
  document.body.classList.remove("tour-open");
  clearTourFocus();
}
$("startTourBtn")?.addEventListener("click", () => openTour(0));
$("tourCloseBtn")?.addEventListener("click", closeTour);
$("tourBackBtn")?.addEventListener("click", () => { if (tourIndex > 0) { tourIndex = nextTourIndex(tourIndex, -1); renderTourStep(); } });
$("tourNextBtn")?.addEventListener("click", () => {
  if (tourIndex >= JUDGE_TOUR_STEPS.length - 1) { closeTour(); return; }
  tourIndex = nextTourIndex(tourIndex, 1);
  renderTourStep();
});

// --- Keyboard shortcuts: "/" focus mint input · 1-4 switch tabs · Esc closes the tour ---
document.addEventListener("keydown", (ev) => {
  if (ev.key === "Escape") { if (tourIndex >= 0) closeTour(); return; }
  if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
  const tag = String((ev.target && ev.target.tagName) || "").toLowerCase();
  if (tag === "input" || tag === "textarea" || tag === "select" || (ev.target && ev.target.isContentEditable)) return;
  if (ev.key === "/") {
    ev.preventDefault();
    activateTab("tabBtnToken");
    $("mintInput").focus();
  } else if (ev.key >= "1" && ev.key <= "4") {
    activateTab(TABS[Number(ev.key) - 1][0]);
  }
});

// --- Boot: restore persisted session + replay log, then honour ?tour=judge ---
loadAgentSession();
evaluateAndRenderGate();
restoreReplayFromStorage();
if ((qp.get("tour") || "").toLowerCase() === "judge") openTour(0);

// ============================================================================================
// SolScope v1.4.5.3 — Solscan Pro L2 Verified Captures, Vesting PDA Guard, 30D SVG & Hardened BYOK
// ============================================================================================

let byokSolscanKey = null; // Strictly memory-only (NEVER written to localStorage or sessionStorage)
let localServerCaps = { detected: false, solscanConfigured: false, birdeyeConfigured: false };

function isSafeSolscanTx(tx) { return /^[1-9A-HJ-NP-Za-km-z]{64,96}$/.test(String(tx || "")); }
function isSafeSolscanAddr(addr) { return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(String(addr || "")); }

function setByokUiStatus(msg, tone) {
  const el = $("byokStatus");
  if (!el) return;
  if (!msg) { el.className = "byok-status hidden"; el.textContent = ""; return; }
  el.textContent = msg;
  el.className = `byok-status ${tone || ""}`.trim();
}

function normalizeSolscanClusterForBrowser(rawClu, meta) {
  const c = rawClu || {};
  const analyzed = Number(c.analyzedWalletCount || 0);
  const effective = Number(c.effectiveActorCount ?? analyzed);
  const fCov = Number(c.walletsWithFunder || 0);
  const tCov = Number(c.walletsWithTiming || 0);
  const pctOf = (v) => (analyzed > 0 ? Math.round((v / analyzed) * 10000) / 100 : 0);
  const nodes = (c.nodes || []).map((n) => ({
    wallet: n.wallet,
    short: n.short || shortAddr(n.wallet),
    pct: Number(n.pct || 0),
    fundedBy: n.fundedBy || null,
    fundedByTx: n.fundedByTx || null,
    ignoredFunder: n.ignoredFunder || null,
    ignoredFunderLabel: n.ignoredFunderLabel || null,
    ownerOnCurve: n.ownerOnCurve ?? true,
    ownerType: n.ownerType || "eoa-wallet",
    pdaKind: n.pdaKind || null,
    label: n.label || null
  }));
  const clusters = (c.clusters || []).map((g, idx) => {
    let ws = (g.wallets || g.members || []).map((m) => ({
      wallet: m.wallet,
      short: m.short || shortAddr(m.wallet),
      pct: Number(m.pct || 0),
      label: m.label || null,
      fundedBy: m.fundedBy || null,
      fundedByTx: m.fundedByTx || null
    }));
    if (ws.length === 0 && Array.isArray(g.funders) && g.funders.length > 0) {
      ws = nodes.filter((n) => n.fundedBy && g.funders.includes(n.fundedBy)).map((n) => ({ ...n }));
    }
    if (ws.length === 0 && (c.clusters || []).length === 1 && Number(g.walletCount || 0) === nodes.length) {
      ws = nodes.map((n) => ({ ...n }));
    }
    return {
      actorId: g.actorId || g.id || `ACTOR-${idx + 1}`,
      walletCount: g.walletCount || ws.length,
      combinedPct: Number(g.combinedPct || 0),
      edgeTypes: Array.isArray(g.edgeTypes) ? g.edgeTypes : [],
      slotSpan: g.slotSpan ?? null,
      wallets: ws
    };
  });
  const edges =
    Array.isArray(c.edges) && c.edges.length > 0
      ? c.edges
      : clusters.flatMap((g) => {
          const ws = g.wallets || [];
          const et = (g.edgeTypes || []).some((t) => /funder|creator/i.test(t)) ? "shared-funder" : "co-buy-slot";
          const out = [];
          for (let i = 0; i < ws.length - 1; i++) out.push({ from: ws[i].wallet, to: ws[i + 1].wallet, type: et });
          return out;
        });
  return {
    verdict: c.verdict || "UNAVAILABLE",
    headline: c.headline || "Solscan Pro L2 cluster analysis",
    hasTelemetry: Boolean(c.hasTelemetry || c.creatorLink?.detected || fCov > 0 || tCov > 0),
    analyzedWalletCount: analyzed,
    effectiveActorCount: effective,
    atMostEffectiveActors: Number(c.atMostEffectiveActors ?? effective),
    actorBoundStatement: c.actorBoundStatement || `At most ${effective} independent actor${effective === 1 ? "" : "s"} across ${analyzed} top non-pool owners (${meta?.sourceLabel || "Solscan Pro L2"})`,
    collapsePct: Math.round(Number(c.collapseRatio || 0) * 1000) / 10,
    collapseRatio: Number(c.collapseRatio || 0),
    rawHhi: Number(c.rawHhi || 0),
    effectiveHhi: Number(c.effectiveHhi || 0),
    hhiDelta: Number(c.hhiDelta || 0),
    walletsWithFunder: fCov,
    walletsWithTiming: tCov,
    walletsWithPublicFunder: Number(c.walletsWithPublicFunder || 0),
    excludedPublicFunders: Array.isArray(c.excludedPublicFunders) ? c.excludedPublicFunders : [],
    creatorLink: c.creatorLink || null,
    funderCoverage: { covered: fCov, total: analyzed, pct: pctOf(fCov) },
    timingCoverage: { covered: tCov, total: analyzed, pct: pctOf(tCov) },
    unresolvedWallets: Array.isArray(c.unresolvedWallets) ? c.unresolvedWallets : [],
    clusters,
    nodes,
    edges,
    solscanSourceLabel: meta?.sourceLabel || null,
    snapshotSha256: meta?.snapshotSha256 || null
  };
}

function renderSolscanL2Extras(rep) {
  const cBox = $("resCreatorBox");
  const clu = rep?.walletClusters || {};
  const cl = clu.creatorLink || null;
  const ex = Array.isArray(clu.excludedPublicFunders) ? clu.excludedPublicFunders : [];

  if (cBox) {
    const items = [];
    if (cl) {
      if (cl.detected) {
        const directCount = (cl.directFundedHolders || []).length;
        const sharedCount = (cl.sharedFunderHolders || []).length;
        const transCount = (cl.transitiveFundedHolders || []).length;
        items.push(
          h("div", { style: "font-weight:800;color:#fda4af;" },
            `CREATOR-LINKED CABAL: Deployer ${cl.creatorShort || shortAddr(cl.creator)} linked to ${cl.linkedHolderCount} top EOA holder(s) (${cl.linkedPct}% supply — ${directCount} direct, ${sharedCount} shared-funder${transCount ? `, ${transCount} transitive` : ""})`)
        );
      }
      const allPdas = Array.isArray(cl.creatorFundedPdas) ? cl.creatorFundedPdas : [];
      const vPdas = Array.isArray(cl.verifiedPdas)
        ? cl.verifiedPdas
        : allPdas.filter((p) => p.pdaVerificationStatus === "verified-protocol-pda" || p.ownerType === "verified-protocol-pda" || p.ownerType === "multisig-pda");
      const uPdas = Array.isArray(cl.unverifiedPdas)
        ? cl.unverifiedPdas
        : allPdas.filter((p) => !(p.pdaVerificationStatus === "verified-protocol-pda" || p.ownerType === "verified-protocol-pda" || p.ownerType === "multisig-pda"));
      if (vPdas.length > 0) {
        const vSum = vPdas.reduce((a, b) => a + Number(b.pct || 0), 0);
        const vDesc = vPdas
          .map((p) => `${p.pdaControllerLabel || "Verified Protocol"}${p.pdaControllerProgram ? ` (${shortAddr(p.pdaControllerProgram)})` : ""}`)
          .join(", ");
        items.push(
          h("div", { style: "font-weight:700;color:#86efac;" },
            `Verified Protocol PDA / Vesting Guard (0 false cabal alerts): Deployer ${cl.creatorShort || shortAddr(cl.creator)} initialized ${vPdas.length} on-chain verified off-curve PDA (${vSum.toFixed(2)}% supply · ${vDesc}), excluded from EOA cabal flags.`)
        );
      }
      if (uPdas.length > 0) {
        const uSum = uPdas.reduce((a, b) => a + Number(b.pct || 0), 0);
        items.push(
          h("div", { style: "font-weight:700;color:#fcd34d;" },
            `Unverified Off-Curve PDA Warning: Deployer ${cl.creatorShort || shortAddr(cl.creator)} initialized ${uPdas.length} off-curve PDA(s) (${uSum.toFixed(2)}% supply) whose controlling program is NOT verified as an immutable vesting lock — custom withdraw authority not ruled out.`)
        );
      }
      if (!cl.detected && cl.isSerialCreator && !cl.isRegulatedIssuer) {
        items.push(
          h("div", { style: "font-weight:700;color:#fcd34d;" },
            `Solscan Tag: Deployer ${cl.creatorShort || shortAddr(cl.creator)} is marked serial_token_creator${cl.accountLabel ? ` (${cl.accountLabel})` : ""}${cl.activeAgeDays != null ? ` · active age ${cl.activeAgeDays}d` : ""}`)
        );
      }
      if (cl.creatorIgnoredPublicFunderLabel) {
        items.push(
          h("div", { style: "margin-top:4px;color:#86efac;" },
            `Deployer Funder Excluded (2-Hop CEX/Bridge Guard): ${cl.creatorIgnoredPublicFunderLabel}${cl.creatorIgnoredPublicFunder ? ` (${shortAddr(cl.creatorIgnoredPublicFunder)})` : ""} — excluded from creator-shared-funder links`)
        );
      }
      const proofLinks = (cl.proofTxs || []).filter(isSafeSolscanTx).slice(0, 3);
      if (proofLinks.length > 0) {
        items.push(
          h("div", { style: "margin-top:4px;display:flex;gap:10px;flex-wrap:wrap;" },
            h("span", { style: "color:#94a3b8;" }, "Verify on Solscan:"),
            ...proofLinks.map((tx, i) =>
              h("a", { href: `https://solscan.io/tx/${encodeURIComponent(tx)}`, target: "_blank", rel: "noopener noreferrer" },
                `${i === 0 ? "Create/Genesis Tx" : `On-Chain Proof #${i}`} (${tx.slice(0, 8)}…) ↗`)
            )
          )
        );
      }
    }
    if (ex.length > 0) {
      items.push(
        h("div", { style: "margin-top:4px;color:#86efac;" },
          `2-Hop CEX/Bridge Filter (0 false Sybil merges): excluded ${ex.map((x) => `${x.label || shortAddr(x.funder)} (${x.walletCount}w)`).join(", ")}`)
      );
    }
    if (clu.solscanSourceLabel || rep.solscanSourceLabel) {
      items.push(
        h("div", { style: "margin-top:4px;font-size:11px;color:#7dd3fc;" },
          `Telemetry Provenance: ${clu.solscanSourceLabel || rep.solscanSourceLabel}`)
      );
    }
    if (items.length > 0) {
      cBox.replaceChildren(...items);
      cBox.className = `creator-box ${cl?.detected ? "creator-danger" : (cl?.unverifiedPdaWarning || (cl?.isSerialCreator && !cl?.isRegulatedIssuer)) ? "creator-warn" : ""}`;
    } else {
      cBox.replaceChildren();
      cBox.className = "creator-box hidden";
    }
  }

  const tCard = $("resTrendCard");
  const tSvg = $("resTrendSvg");
  const tBadge = $("resTrendBadge");
  const tSub = $("resTrendSub");
  if (tCard && tSvg && rep?.solscanHistory && globalThis.SolScopeTrendChart) {
    tCard.classList.remove("hidden");
    if (tBadge) tBadge.textContent = `${rep.solscanHistory.window || "30D"} · SOLSCAN PRO L2`;
    if (tSub) tSub.textContent = `Pure-code SVG divergence curve · ${rep.solscanSourceLabel || "Solscan Pro API v2"}`;
    globalThis.SolScopeTrendChart.mountTrendDivergenceSvg(tSvg, rep.solscanHistory, rep.symbol, {
      sourceLabel: rep.solscanSourceLabel || "SOLSCAN PRO L2"
    });
  } else if (tCard) {
    tCard.classList.add("hidden");
  }
}

let byokEpoch = 0;
let byokProbeAbort = null;
let byokFetchAbort = null;
async function fetchLiveSolscanOverlayBrowser(mint, signal) {
  if (localServerCaps.detected && localServerCaps.solscanConfigured) {
    const res = await fetch(`/api/inspect?mint=${encodeURIComponent(mint)}&quotes=0`, { signal });
    if (res.ok) {
      const data = await res.json();
      if (data?.solscan?.enabled) {
        return {
          cluster: normalizeSolscanClusterForBrowser(data.walletClusters, { sourceLabel: "LIVE LOCAL SOLSCAN PRO L2 (/api/inspect)" }),
          history: data.solscan.history || null,
          sourceLabel: "LIVE LOCAL SOLSCAN PRO L2",
          badgeText: "LIVE LOCAL SOLSCAN L2"
        };
      }
    }
  }
  if (byokSolscanKey) {
    const epoch = byokEpoch;
    if (byokFetchAbort) { try { byokFetchAbort.abort(); } catch {} }
    byokFetchAbort = new AbortController();
    const sig = signal ? (typeof AbortSignal !== "undefined" && AbortSignal.any ? AbortSignal.any([signal, byokFetchAbort.signal]) : byokFetchAbort.signal) : byokFetchAbort.signal;
    const hdrs = { token: byokSolscanKey };
    const enc = encodeURIComponent(mint);
    const metaResp = await fetch(`https://pro-api.solscan.io/v2.0/token/meta?address=${enc}`, { headers: hdrs, signal: sig }).catch(() => null);
    if (epoch !== byokEpoch || !byokSolscanKey) return null;
    if (!metaResp || metaResp.status === 401 || metaResp.status === 403 || metaResp.status === 429) {
      const code = metaResp ? metaResp.status : "NETWORK";
      if (metaResp && (metaResp.status === 401 || metaResp.status === 403)) byokSolscanKey = null;
      const b = $("solscanLiveStatusBadge");
      if (b) { b.textContent = `BYOK REJECTED (${code})`; b.className = "badge b-danger"; }
      setByokUiStatus(`BYOK key rejected by Solscan (HTTP ${code}) — cleared from memory; keeping verified L2 capture / public RPC.`, "err");
      return null;
    }
    const metaRes = metaResp.ok ? await metaResp.json().catch(() => null) : null;
    if (metaRes && metaRes.success === false) {
      byokSolscanKey = null;
      const b = $("solscanLiveStatusBadge");
      if (b) { b.textContent = "BYOK KEY REJECTED"; b.className = "badge b-danger"; }
      setByokUiStatus("BYOK key rejected by Solscan API — cleared from memory; keeping verified L2 capture.", "err");
      return null;
    }
    if (epoch !== byokEpoch || !byokSolscanKey) return null;
    const [holdRes, ohlcvRes] = await Promise.all([
      fetch(`https://pro-api.solscan.io/v2.0/token/holders?address=${enc}&page=1&page_size=12`, { headers: hdrs, signal }).then((r) => r.ok ? r.json() : null).catch(() => null),
      fetch(`https://pro-api.solscan.io/v2.0/token/price-ohlcv?address=${enc}&res=1d`, { headers: hdrs, signal }).then((r) => r.ok ? r.json() : null).catch(() => null)
    ]);
    const hItems = Array.isArray(holdRes?.data?.items) ? holdRes.data.items : Array.isArray(holdRes?.data) ? holdRes.data : [];
    const creator = metaRes?.data?.creator || null;
    const addrs = [...new Set([...(creator ? [creator] : []), ...hItems.map((x) => x.owner || x.address).filter(Boolean)])].slice(0, 15);
    const acctMeta = new Map();
    if (addrs.length > 0) {
      const q = addrs.map((a) => `address[]=${encodeURIComponent(a)}`).join("&");
      const m1 = await fetch(`https://pro-api.solscan.io/v2.0/account/metadata/multi?${q}`, { headers: hdrs, signal }).then((r) => r.ok ? r.json() : null).catch(() => null);
      for (const it of Array.isArray(m1?.data) ? m1.data : []) {
        const a = it.account_address || it.address;
        if (!a) continue;
        acctMeta.set(a, { label: it.account_label || null, tags: Array.isArray(it.account_tags) ? it.account_tags : [], type: it.account_type || null, fundedBy: it.funded_by?.funded_by || null, fundedByTx: it.funded_by?.tx_hash || null });
      }
      const fAddrs = [...new Set([...acctMeta.values()].map((m) => m.fundedBy).filter((x) => x && !acctMeta.has(x)))].slice(0, 15);
      if (fAddrs.length > 0) {
        const fq = fAddrs.map((a) => `address[]=${encodeURIComponent(a)}`).join("&");
        const m2 = await fetch(`https://pro-api.solscan.io/v2.0/account/metadata/multi?${fq}`, { headers: hdrs, signal }).then((r) => r.ok ? r.json() : null).catch(() => null);
        for (const it of Array.isArray(m2?.data) ? m2.data : []) {
          const a = it.account_address || it.address;
          if (!a) continue;
          acctMeta.set(a, { label: it.account_label || null, tags: Array.isArray(it.account_tags) ? it.account_tags : [], type: it.account_type || null, fundedBy: it.funded_by?.funded_by || null, fundedByTx: it.funded_by?.tx_hash || null });
        }
      }
    }
    const rawCandles = Array.isArray(ohlcvRes?.data?.data) ? ohlcvRes.data.data : Array.isArray(ohlcvRes?.data) ? ohlcvRes.data : [];
    const priceSeries = rawCandles.slice(-30).map((c) => ({ time: Number(c.time || c.unix_time || 0), close: Number(c.close_price ?? c.close ?? c.c ?? 0) })).filter((c) => c.close >= 0);
    let dd = null;
    if (priceSeries.length >= 2) {
      const peak = Math.max(...priceSeries.map((x) => x.close));
      const latest = priceSeries[priceSeries.length - 1].close;
      if (peak > 0) dd = ((latest - peak) / peak) * 100;
    }
    const history = priceSeries.length >= 2 ? { window: "30D", priceDrawdownPct: dd, priceSeries, historySeries: [] } : null;
    if (acctMeta.size > 0 || history) {
      const isCexTag = (m) => /binance|coinbase|kraken|bybit|okx|gate|kucoin|mexc|changenow|sideshift|relay|robinhood|crypto\.com|hot wallet|exchange|bridge|solver/.test(`${m?.label || ""} ${(m?.tags || []).join(" ")}`.toLowerCase());
      const isPoolTag = (m) => /pool|amm|clmm|dlmm|vault|liquidity|raydium|orca|meteora|pump[\s.]?fun|bonding|market/.test(`${m?.label || ""} ${(m?.tags || []).join(" ")}`.toLowerCase());
      const exMap = new Map();
      const byFunder = new Map();
      const nodes = [];
      for (const hRow of hItems.slice(0, 12)) {
        const w = hRow.owner || hRow.address;
        if (!w) continue;
        const m = acctMeta.get(w) || {};
        if (isPoolTag(m) || isCexTag(m) || m.type === "program") continue;
        const f = m.fundedBy || null;
        const fm = f ? acctMeta.get(f) : null;
        const pub = f && isCexTag(fm);
        const pct = Math.round(Number(hRow.percentage || 0) * 100) / 100;
        if (pub) {
          const cur = exMap.get(f) || { funder: f, label: fm?.label || shortAddr(f), walletCount: 0 };
          cur.walletCount += 1;
          exMap.set(f, cur);
        } else if (f) {
          if (!byFunder.has(f)) byFunder.set(f, []);
          byFunder.get(f).push({ wallet: w, short: shortAddr(w), pct, fundedBy: f, fundedByTx: m.fundedByTx || null });
        }
        nodes.push({ wallet: w, short: shortAddr(w), pct, fundedBy: pub ? null : f, fundedByTx: m.fundedByTx || null, ownerOnCurve: m.type !== "token_account" && m.type !== "program" });
      }
      const clusters = [];
      let ci = 0;
      for (const [f, grp] of byFunder.entries()) {
        if (grp.length < 2) continue;
        clusters.push({ actorId: `ACTOR-${++ci}`, walletCount: grp.length, combinedPct: Math.round(grp.reduce((a, b) => a + b.pct, 0) * 100) / 100, edgeTypes: ["shared-funder"], slotSpan: null, wallets: grp });
      }
      const cMeta = creator ? acctMeta.get(creator) : null;
      const cFunderRaw = cMeta?.fundedBy || null;
      const cFunderMeta = cFunderRaw ? acctMeta.get(cFunderRaw) : null;
      const cFunderPub = cFunderRaw && isCexTag(cFunderMeta);
      const cPrivateFunder = cFunderRaw && !cFunderPub ? cFunderRaw : null;
      const cIgnoredFunder = cFunderPub ? cFunderRaw : null;
      const cIgnoredFunderLabel = cFunderPub ? (cFunderMeta?.label || "Known CEX/Bridge Hot Wallet") : null;
      const directFunded = creator && !isCexTag(cMeta) ? nodes.filter((n) => n.wallet !== creator && n.fundedBy === creator && n.ownerOnCurve) : [];
      const sharedFunded = creator && cPrivateFunder ? nodes.filter((n) => n.wallet !== creator && (n.fundedBy === cPrivateFunder || n.wallet === cPrivateFunder) && n.ownerOnCurve) : [];
      const linkedSet = new Map();
      for (const x of [...directFunded, ...sharedFunded]) linkedSet.set(x.wallet, x.pct);
      const isSerial = (cMeta?.tags || []).some((t) => /serial[_ -]?token[_ -]?creator/i.test(String(t)));
      const creatorLink = creator ? {
        creator, creatorShort: shortAddr(creator), createTx: metaRes?.data?.create_tx || null,
        isSerialCreator: isSerial,
        creatorIgnoredPublicFunder: cIgnoredFunder,
        creatorIgnoredPublicFunderLabel: cIgnoredFunderLabel,
        directFundedHolders: directFunded, sharedFunderHolders: sharedFunded,
        creatorFundedPdas: [], verifiedPdas: [], unverifiedPdas: [], unverifiedPdaPct: 0, unverifiedPdaWarning: false,
        linkedHolderCount: linkedSet.size, linkedPct: Math.round([...linkedSet.values()].reduce((a, b) => a + b, 0) * 100) / 100,
        detected: linkedSet.size > 0,
        severity: linkedSet.size > 0 ? "CRITICAL" : isSerial ? "WARN" : "NONE",
        proofTxs: [metaRes?.data?.create_tx, ...directFunded.map((x) => x.fundedByTx), ...sharedFunded.map((x) => x.fundedByTx)].filter(isSafeSolscanTx)
      } : null;
      const collapsed = clusters.reduce((a, c) => a + (c.walletCount - 1), 0);
      const verdict = creatorLink?.detected || clusters.some((c) => c.walletCount >= 3) ? "CABAL_ALERT" : clusters.length > 0 ? "COORDINATED_OBSERVATION" : nodes.filter((n) => n.fundedBy).length >= 2 ? "INDEPENDENT_PASS" : "UNAVAILABLE";
      if (epoch !== byokEpoch || !byokSolscanKey) return null;
      setByokUiStatus(`Live BYOK connected — ${nodes.length} owners analyzed, ${exMap.size} CEX/bridge hot wallet(s) filtered.`, "ok");
      return {
        cluster: normalizeSolscanClusterForBrowser({
          verdict,
          headline: creatorLink?.detected ? `CREATOR-LINKED CABAL (Live BYOK): deployer ${creatorLink.creatorShort} linked to ${creatorLink.linkedHolderCount} top EOA holder(s) (${creatorLink.linkedPct}%)` : `Live BYOK Solscan Pro L2 (${nodes.length} owners, ${exMap.size} CEX/bridge hot wallets filtered)`,
          hasTelemetry: nodes.some((n) => n.fundedBy) || Boolean(creatorLink?.detected),
          analyzedWalletCount: nodes.length,
          effectiveActorCount: Math.max(1, nodes.length - collapsed),
          collapseRatio: nodes.length > 0 ? collapsed / nodes.length : 0,
          walletsWithFunder: nodes.filter((n) => n.fundedBy).length,
          walletsWithTiming: 0,
          walletsWithPublicFunder: [...exMap.values()].reduce((a, b) => a + b.walletCount, 0),
          excludedPublicFunders: [...exMap.values()],
          creatorLink,
          clusters,
          nodes
        }, { sourceLabel: "LIVE BYOK SOLSCAN PRO L2 (Direct Browser CORS)" }),
        history,
        sourceLabel: "LIVE BYOK SOLSCAN PRO L2",
        badgeText: "LIVE BYOK SOLSCAN L2"
      };
    }
  }
  return null;
}

function renderL2RadarTable(radar, badgeText) {
  const kpis = $("l2RadarKpis");
  const tbody = $("l2RadarBody");
  const dig = $("l2RadarDigest");
  const badge = $("l2RadarModeBadge");
  if (!radar || !tbody) return;
  const s = radar.summary || {};
  if (badge && badgeText) badge.textContent = badgeText;
  if (kpis) {
    kpis.replaceChildren(
      h("div", { class: "mini-kpi" }, h("div", { class: "mini-kpi-l" }, "Trending Audited"), h("div", { class: "mini-kpi-v" }, s.scannedCount ?? (radar.items || []).length)),
      h("div", { class: "mini-kpi" }, h("div", { class: "mini-kpi-l" }, "Cabal Alerts"), h("div", { class: "mini-kpi-v", style: "color:#fda4af;" }, s.cabalAlerts ?? 0)),
      h("div", { class: "mini-kpi" }, h("div", { class: "mini-kpi-l" }, "Creator-Linked"), h("div", { class: "mini-kpi-v", style: "color:#fda4af;" }, s.creatorLinkedCount ?? 0)),
      h("div", { class: "mini-kpi" }, h("div", { class: "mini-kpi-l" }, "CEX False-Pos Filtered"), h("div", { class: "mini-kpi-v", style: "color:#86efac;" }, s.cexFalsePositivesFiltered ?? 0))
    );
  }
  tbody.replaceChildren(
    ...(radar.items || []).map((it) => {
      const verdictCls = it.verdict === "BLOCK" ? "b-danger" : it.verdict === "LIMIT" ? "b-warn" : "b-ok";
      const cabalTxt = it.creatorLinked
        ? "CREATOR-LINKED CABAL"
        : Number(it.creatorFundedPdaCount || 0) > 0
          ? `${it.cabalVerdict} · Vesting PDA Guard`
          : it.isSerialCreator
            ? `${it.cabalVerdict} · serial_creator`
            : it.cabalVerdict;
      const cexTxt = it.excludedPublicFunderCount > 0
        ? `${it.excludedPublicFunderCount} (${(it.excludedPublicFunders || []).slice(0, 2).join(", ")})`
        : "0";
      const p24 = typeof it.price24hChangePct === "number" ? `${it.price24hChangePct >= 0 ? "+" : ""}${it.price24hChangePct.toFixed(1)}%` : "N/A";
      const inspectBtn = h("button", { class: "btn btn-sm", type: "button", style: "padding:3px 8px;font-size:11px;margin-right:6px;" }, "Inspect");
      inspectBtn.addEventListener("click", () => {
        activateTab("tabBtnToken");
        $("mintInput").value = it.mint;
        runLiveMainnetInspect(it.mint);
      });
      const proofLink = isSafeSolscanTx(it.topProofTx)
        ? h("a", { class: "btn btn-sm", style: "padding:3px 8px;font-size:11px;", href: `https://solscan.io/tx/${encodeURIComponent(it.topProofTx)}`, target: "_blank", rel: "noopener noreferrer" }, "Solscan Tx ↗")
        : isSafeSolscanAddr(it.mint)
          ? h("a", { class: "btn btn-sm", style: "padding:3px 8px;font-size:11px;", href: `https://solscan.io/token/${encodeURIComponent(it.mint)}`, target: "_blank", rel: "noopener noreferrer" }, "Solscan ↗")
          : null;
      return h("tr", null,
        h("td", { class: "mono" }, `#${it.rank}`),
        h("td", null, h("strong", null, it.symbol || "?"), h("div", { class: "mono", style: "font-size:10.5px;color:#94a3b8;" }, shortAddr(it.mint))),
        h("td", null, h("span", { class: `badge ${verdictCls}` }, `${it.verdict} ${it.riskScore ?? "?"}`)),
        h("td", { style: it.creatorLinked || it.cabalVerdict === "CABAL_ALERT" ? "color:#fda4af;font-weight:700;" : Number(it.creatorFundedPdaCount || 0) > 0 ? "color:#86efac;" : "" }, cabalTxt),
        h("td", { style: it.excludedPublicFunderCount > 0 ? "color:#86efac;" : "color:#94a3b8;" }, cexTxt),
        h("td", { class: "mono" }, p24),
        h("td", null, inspectBtn, proofLink)
      );
    })
  );
  if (dig) {
    const vp = verifyL2ProofPackRuntime();
    const packSha = vp.packSha256 || "";
    const shaNote = packSha ? (vp.ok ? ` · Proof Pack SHA-256: ${packSha.slice(0, 16)}… (runtime verified)` : ` · Proof Pack SHA-256 MISMATCH (FAIL-CLOSED)`) : "";
    dig.textContent = `Scanned UTC: ${radar.scannedAt || "N/A"} · Radar SHA-256: ${radar.radarSha256 || "N/A"}${shaNote}`;
  }
}

function verifyL2ProofPackRuntime() {
  // v1.4.8 P1-5: NEVER return a stale cached verification result — always recompute SHA-256 over the live object!
  const pack = typeof globalThis !== "undefined" ? globalThis.SolScopeLiveL2Proofs : null;
  if (!pack || typeof pack !== "object" || !pack.packSha256) {
    return { ok: false, pack: null, packSha256: null, reason: "missing_pack" };
  }
  const SB = typeof globalThis !== "undefined" ? globalThis.SolScopeBundle : null;
  const canonFn = SB?.canonicalJson;
  const shaFn = SB?.sha256Hex || sha256HexSync;
  if (typeof canonFn !== "function" || typeof shaFn !== "function") {
    return { ok: false, pack: null, packSha256: pack.packSha256, reason: "canonicalizer_missing" };
  }
  try {
    const { packSha256, ...core } = pack;
    const recomputed = shaFn(canonFn(core));
    if (recomputed !== packSha256) {
      return { ok: false, pack: null, packSha256, recomputed, reason: "sha256_mismatch" };
    }
    if (pack.tokens && typeof pack.tokens === "object") {
      for (const mintKey of Object.keys(pack.tokens)) {
        const tok = pack.tokens[mintKey];
        if (!tok || typeof tok !== "object" || !tok.snapshotSha256) {
          return { ok: false, pack: null, packSha256, recomputed, reason: "token_snapshot_missing" };
        }
        const { snapshotSha256, ...tCore } = tok;
        if (shaFn(canonFn(tCore)) !== snapshotSha256) {
          return { ok: false, pack: null, packSha256, recomputed, reason: "token_snapshot_sha256_mismatch" };
        }
      }
    }
    return { ok: true, pack, packSha256, recomputed, reason: "verified" };
  } catch (err) {
    return { ok: false, pack: null, packSha256: pack.packSha256, recomputed: null, reason: "canonicalize_error", error: err.message };
  }
}

function restoreVerifiedL2Radar() {
  const vp = verifyL2ProofPackRuntime();
  if (vp.ok && vp.pack?.radar) {
    const ts = String(vp.pack.capturedAtUtc || "").slice(0, 16).replace("T", " ");
    renderL2RadarTable(vp.pack.radar, `VERIFIED L2 CAPTURE (${ts} UTC)`);
  } else if (vp.reason === "sha256_mismatch") {
    const badge = $("l2RadarModeBadge");
    if (badge) { badge.textContent = "L2 PACK TAMPERED (FAIL-CLOSED)"; badge.className = "badge b-danger"; }
    const dig = $("l2RadarDigest");
    if (dig) dig.textContent = `FAIL-CLOSED: SolScopeLiveL2Proofs packSha256 mismatch (stored=${vp.packSha256}, recomputed=${vp.recomputed}).`;
  }
}

if (typeof document !== "undefined") {
  restoreVerifiedL2Radar();

  if (typeof window !== "undefined" && /^(localhost|127\.0\.0\.1)$/i.test(window.location.hostname || "") && String(window.location.pathname || "").startsWith("/live")) {
    fetch("/api/capabilities").then((r) => r.ok ? r.json() : null).then((caps) => {
      if (caps && caps.ok) {
        localServerCaps = { detected: true, solscanConfigured: Boolean(caps.solscanConfigured), birdeyeConfigured: Boolean(caps.birdeyeConfigured) };
        const stBadge = $("solscanLiveStatusBadge");
        if (stBadge && localServerCaps.solscanConfigured) {
          stBadge.textContent = "LIVE LOCAL SOLSCAN L2 READY";
          stBadge.className = "badge b-ok";
        }
      }
    }).catch(() => {});
  }

  $("jumpByokBtn")?.addEventListener("click", () => {
    activateTab("tabBtnToken");
    const dr = $("byokDrawer");
    if (dr) {
      dr.open = true;
      try { dr.scrollIntoView({ behavior: "smooth", block: "center" }); } catch {}
    }
    setTimeout(() => { try { $("byokSolscanInput")?.focus(); } catch {} }, 120);
  });

  $("byokApplyBtn")?.addEventListener("click", async () => {
    const inp = $("byokSolscanInput");
    const btn = $("byokApplyBtn");
    const val = String(inp?.value || "").trim();
    if (!val || val.length < 16) {
      setByokUiStatus("Key too short — paste a valid Solscan Pro API v2 JWT/token (>= 16 chars).", "err");
      return;
    }
    const epoch = ++byokEpoch;
    if (byokProbeAbort) { try { byokProbeAbort.abort(); } catch {} }
    byokProbeAbort = new AbortController();
    const b = $("solscanLiveStatusBadge");
    if (b) { b.textContent = "VERIFYING BYOK KEY…"; b.className = "badge b-warn"; }
    if (btn) { btn.disabled = true; btn.textContent = "Verifying…"; }
    setByokUiStatus("Probing Solscan Pro API v2 (/v2.0/token/trending?limit=1) before activating BYOK…", "");
    try {
      const r = await fetch("https://pro-api.solscan.io/v2.0/token/trending?limit=1", { headers: { token: val }, signal: byokProbeAbort.signal });
      const d = await r.json().catch(() => null);
      if (epoch !== byokEpoch) return;
      if (!r.ok || d?.success === false) {
        byokSolscanKey = null;
        if (b) { b.textContent = `BYOK REJECTED (${r.status})`; b.className = "badge b-danger"; }
        setByokUiStatus(`BYOK key rejected by Solscan Pro API v2 (HTTP ${r.status}) — never activated; verified L2 capture preserved.`, "err");
        return;
      }
      byokSolscanKey = val;
      if (inp) inp.value = "";
      if (b) { b.textContent = "LIVE BYOK VERIFIED (MEMORY ONLY)"; b.className = "badge b-ok"; }
      setByokUiStatus("Solscan Pro v2 HTTP 200 verified! Key kept in JS memory only (never stored in localStorage/sessionStorage).", "ok");
      if (lastTokenReport?.mint && !lastTokenReport.isFixture) runLiveMainnetInspect(lastTokenReport.mint);
    } catch (e) {
      if (epoch !== byokEpoch) return;
      byokSolscanKey = null;
      if (b) { b.textContent = "BYOK PROBE ERROR"; b.className = "badge b-danger"; }
      setByokUiStatus(`BYOK verification failed (${e.message || "network error"}) — key not activated.`, "err");
    } finally {
      if (epoch === byokEpoch && btn) { btn.disabled = false; btn.textContent = "Enable Live BYOK"; }
    }
  });

  $("byokClearBtn")?.addEventListener("click", () => {
    byokEpoch++;
    if (byokProbeAbort) { try { byokProbeAbort.abort(); } catch {} byokProbeAbort = null; }
    if (byokFetchAbort) { try { byokFetchAbort.abort(); } catch {} byokFetchAbort = null; }
    const btn = $("byokApplyBtn");
    if (btn) { btn.disabled = false; btn.textContent = "Enable Live BYOK"; }
    byokSolscanKey = null;
    const inp = $("byokSolscanInput");
    if (inp) inp.value = "";
    const b = $("solscanLiveStatusBadge");
    if (b) {
      b.textContent = localServerCaps.solscanConfigured ? "LIVE LOCAL SOLSCAN L2 READY" : "VERIFIED L2 CAPTURE MODE";
      b.className = localServerCaps.solscanConfigured ? "badge b-ok" : "badge b-muted";
    }
    setByokUiStatus("BYOK key cleared from memory. Restored verified Solscan L2 capture mode.", "");
    restoreVerifiedL2Radar();
    if (lastTokenReport?.mint && !lastTokenReport.isFixture) runLiveMainnetInspect(lastTokenReport.mint);
  });

  $("refreshLiveRadarBtn")?.addEventListener("click", async () => {
    const btn = $("refreshLiveRadarBtn");
    const dig = $("l2RadarDigest");
    if (localServerCaps.detected && localServerCaps.solscanConfigured) {
      if (btn) btn.textContent = "Scanning Live…";
      try {
        const res = await fetch("/api/radar?limit=8");
        const data = await res.json();
        if (res.ok && data?.ok) renderL2RadarTable(data, "LIVE LOCAL SOLSCAN PRO L2");
        else if (dig) dig.textContent = `Live local radar returned HTTP ${res.status}: ${data?.error || "unavailable"} (keeping verified capture).`;
      } catch (e) {
        if (dig) dig.textContent = `Live local radar error: ${e.message} (keeping verified capture).`;
      } finally {
        if (btn) btn.textContent = "Refresh Live Radar";
      }
    } else if (byokSolscanKey) {
      const epoch = byokEpoch;
      if (btn) btn.textContent = "Fetching Trending…";
      try {
        const r = await fetch("https://pro-api.solscan.io/v2.0/token/trending?limit=8", { headers: { token: byokSolscanKey } });
        const d = await r.json().catch(() => null);
        if (epoch !== byokEpoch || !byokSolscanKey) return;
        if (!r.ok || d?.success === false || !Array.isArray(d?.data) || d.data.length === 0) {
          const b = $("solscanLiveStatusBadge");
          if (b) { b.textContent = `BYOK REJECTED (${r.status})`; b.className = "badge b-danger"; }
          setByokUiStatus(`BYOK key rejected on /token/trending (HTTP ${r.status}) — verified L2 Radar preserved.`, "err");
          if (dig) dig.textContent = `BYOK key rejected (HTTP ${r.status}) — keeping SHA-256 verified L2 Radar table intact.`;
          return;
        }
        const items = d.data.slice(0, 8).map((x, idx) => ({
          rank: idx + 1, mint: x.address, symbol: x.symbol || "?", verdict: "SCAN", riskScore: "—",
          cabalVerdict: "CLICK INSPECT", creatorLinked: false, isSerialCreator: false,
          excludedPublicFunderCount: 0, excludedPublicFunders: [], price24hChangePct: Number(x.price_24h_change_pct || 0), topProofTx: null
        }));
        renderL2RadarTable({ scannedAt: new Date().toISOString(), summary: { scannedCount: items.length, cabalAlerts: "CLICK INSPECT", creatorLinkedCount: "CLICK INSPECT", cexFalsePositivesFiltered: "CLICK INSPECT" }, items, radarSha256: "live-byok-trending" }, "LIVE BYOK TRENDING (CLICK INSPECT FOR FULL SCAN)");
      } catch (e) {
        if (dig) dig.textContent = `BYOK Solscan network error: ${e.message} (keeping verified capture).`;
      } finally {
        if (btn) btn.textContent = "Refresh Live Radar";
      }
    } else {
      if (dig) dig.textContent = "Showing SHA-256 verified Solscan Pro L2 mainnet capture. To re-scan live trending tokens right now, run locally (npm start with SOLSCAN_API_KEY) or enter a memory-only BYOK key in Tab 1.";
    }
  });
}
