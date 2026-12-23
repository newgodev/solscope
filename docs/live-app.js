// SolScope v1.3.0 — Pure-Browser Zero-Backend Solana Pre-Execution Firewall
// 0 npm deps · 0 unsafe DOM sinks · Direct browser CORS Solana JSON-RPC + DexScreener + RugCheck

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
  JITOSOL: "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn"
};
const REGULATED_STABLE_MINTS = new Set([
  "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH", // USDG
  "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo", // PYUSD
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", // USDC
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB"  // USDT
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
  safe: "AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAIEZ1IFXCCz6dh0Zlbd9zhVUH+Hq22HUj5Mdqf6NglqmeuFDy1uAqR6+CTQmradxC1wyyjL+iSft+5XudJWwSdi7wAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABUpTWpkpIQZNJOhxYNo4fHw1td28kruB5B+oQEEFRI0HBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwICAgABDAIAAACAlpgAAAAAAAMBABtTb2xTY29wZSB2ZXJpZmllZCBzYWZlIGRlbW8="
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
  "FWznbcNXWQuHTawe9RxvQ2LdCENssh12dsznf4RiouN5", "BmFdpraQhkiDQE6SnfG5omcA1VwzqfXrwtNYBwWTymy6"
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
  "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc": { name: "Orca Whirlpool", trusted: true }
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
  if (!Number.isFinite(topPoolLiqUsd) || topPoolLiqUsd <= 0) return null;
  const reserveOneSide = topPoolLiqUsd / 2;
  const impactOneWay = tradeUsd / (reserveOneSide + tradeUsd);
  const lpFeeRoundTrip = 0.005; // ~25 bps x 2
  const taxRoundTrip = (Number(activeFeeBps || 0) * 2) / 10000;
  return Math.min(99.9, Math.round((impactOneWay * 2 + lpFeeRoundTrip + taxRoundTrip) * 10000) / 100);
}
function readU16(b, o) { return b[o] | (b[o + 1] << 8); }
function readU32(b, o) { return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0; }
function readU64(b, o) { let v = 0n; for (let i = 0; i < 8; i++) v |= BigInt(b[o + i]) << BigInt(i * 8); return v; }
function readI64(b, o) { const u = readU64(b, o); return u >= (1n << 63n) ? u - (1n << 64n) : u; }
function readF64(b, o) { return new DataView(b.buffer, b.byteOffset + o, 8).getFloat64(0, true); }
function isZero32(b, o) { for (let i = 0; i < 32; i++) if (b[o + i] !== 0) return false; return true; }
function readOptPubkey(b, o) { return isZero32(b, o) ? null : encodeBase58(b.subarray(o, o + 32)); }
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
  if (isToken2022 && bytes.length > 166 && bytes[165] === 1) {
    let pos = 166;
    while (pos + 4 <= bytes.length) {
      const typeId = readU16(bytes, pos), len = readU16(bytes, pos + 2);
      pos += 4;
      if (typeId === 0 && len === 0) break;
      if (pos + len > bytes.length) {
        extensions.push({ typeId, name: T22_NAMES[typeId] || `Extension#${typeId}`, length: len, decodeError: "Truncated TLV extension payload" });
        break;
      }
      const name = T22_NAMES[typeId] || `Extension#${typeId}`;
      const ext = { typeId, name, length: len };
      if (ACCOUNT_ONLY_T22.has(typeId)) {
        ext.invalidOnMint = true;
        ext.decodeError = "Account-only extension found on Mint account";
      } else if (typeId === 1) {
        if (len >= 108) {
          const configAuthority = readOptPubkey(bytes, pos);
          const withdrawAuthority = readOptPubkey(bytes, pos + 32);
          const olderEpoch = Number(readU64(bytes, pos + 72));
          const olderBps = readU16(bytes, pos + 88);
          const newerEpoch = Number(readU64(bytes, pos + 90));
          const newerBps = readU16(bytes, pos + 106);
          const effEpoch = Number.isFinite(currentEpoch) && currentEpoch !== null ? currentEpoch : null;
          const activeBps = effEpoch !== null
            ? (effEpoch >= newerEpoch ? newerBps : olderBps)
            : (newerEpoch === 0 ? newerBps : Math.max(olderBps, newerBps));
          transferFeeBps = activeBps;
          ext.feeBps = activeBps;
          ext.olderBps = olderBps;
          ext.newerBps = newerBps;
          ext.olderEpoch = olderEpoch;
          ext.newerEpoch = newerEpoch;
          ext.pendingIncrease = effEpoch !== null && newerEpoch > effEpoch && newerBps > olderBps;
          ext.configAuthority = configAuthority;
          ext.withdrawAuthority = withdrawAuthority;
          ext.active = activeBps > 0;
          ext.state = activeBps > 0 ? "active" : "configured";
        } else ext.decodeError = `Truncated TransferFeeConfig (${len}B < 108B)`;
      } else if (typeId === 3) {
        if (len >= 32) {
          const closeAuthority = readOptPubkey(bytes, pos);
          ext.closeAuthority = closeAuthority;
          ext.active = Boolean(closeAuthority);
          ext.state = closeAuthority ? "active" : "configured";
        } else ext.decodeError = `Truncated MintCloseAuthority (${len}B < 32B)`;
      } else if (typeId === 4) {
        if (len >= 65) {
          const authority = readOptPubkey(bytes, pos);
          const autoApprove = bytes[pos + 32] === 1;
          const auditor = readOptPubkey(bytes, pos + 33);
          ext.authority = authority;
          ext.autoApprove = autoApprove;
          ext.auditor = auditor;
          ext.active = Boolean(authority || auditor || autoApprove);
          ext.state = ext.active ? "active" : "dormant";
        } else ext.decodeError = `Truncated ConfidentialTransferMint (${len}B < 65B)`;
      } else if (typeId === 6) {
        if (len >= 1) {
          const states = ["Uninitialized", "Initialized", "Frozen"];
          const st = states[bytes[pos]] || `Unknown(${bytes[pos]})`;
          ext.accountState = st;
          ext.active = st === "Frozen";
          ext.state = st === "Frozen" ? "frozen" : "initialized";
        } else ext.decodeError = "Truncated DefaultAccountState";
      } else if (typeId === 9) {
        ext.nonTransferable = true;
        ext.active = true;
        ext.state = "active";
      } else if (typeId === 12) {
        if (len >= 32) {
          const delegate = readOptPubkey(bytes, pos);
          ext.delegate = delegate;
          ext.active = Boolean(delegate);
          ext.state = delegate ? "active" : "configured";
        } else ext.decodeError = `Truncated PermanentDelegate (${len}B < 32B)`;
      } else if (typeId === 14) {
        if (len >= 64) {
          const authority = readOptPubkey(bytes, pos);
          const programId = readOptPubkey(bytes, pos + 32);
          ext.authority = authority;
          ext.programId = programId;
          ext.active = Boolean(programId);
          ext.state = programId ? "active" : "configured";
        } else ext.decodeError = `Truncated TransferHook (${len}B < 64B)`;
      } else if (typeId === 16) {
        if (len >= 129) {
          const authority = readOptPubkey(bytes, pos);
          const harvestEnabled = bytes[pos + 64] === 1;
          ext.authority = authority;
          ext.harvestEnabled = harvestEnabled;
          ext.active = Boolean(authority || harvestEnabled);
          ext.state = ext.active ? "active" : "dormant";
        } else ext.decodeError = `Truncated ConfidentialTransferFeeConfig (${len}B < 129B)`;
      } else if (typeId === 25) {
        if (len >= 56) {
          const authority = readOptPubkey(bytes, pos);
          const mult = readF64(bytes, pos + 32);
          const effTs = Number(readI64(bytes, pos + 40));
          const newMult = readF64(bytes, pos + 48);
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
        if (len >= 33 && (bytes[pos + 32] === 0 || bytes[pos + 32] === 1)) {
          const authority = readOptPubkey(bytes, pos);
          const paused = bytes[pos + 32] === 1;
          ext.authority = authority;
          ext.paused = paused;
          ext.active = paused;
          ext.state = paused ? "paused" : "configured";
        } else ext.decodeError = `Malformed Pausable payload (${len}B)`;
      } else if (typeId === 28) {
        if (len >= 32) {
          const authority = readOptPubkey(bytes, pos);
          ext.authority = authority;
          ext.active = Boolean(authority);
          ext.state = authority ? "active" : "configured";
        } else ext.decodeError = `Truncated PermissionedBurn (${len}B < 32B)`;
      }
      extensions.push(ext);
      pos += len;
    }
  }
  const scale = 10n ** BigInt(decimals);
  return {
    standard: isToken2022 ? "Token-2022" : "SPL Token",
    isToken2022,
    accountBytes: bytes.length,
    decimals,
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

function buildClusterGraph(holders) {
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
  const minCovered = Math.max(2, Math.ceil(nodes.length * 0.6));
  const hasSufficientCoverage = nodes.length >= 2 && (walletsWithFunder >= 2 || walletsWithTiming >= minCovered);
  const clusters = actors.filter((a) => a.walletCount >= 2 && a.edgeTypes.length > 0);
  const hasTelemetry = hasSufficientCoverage || clusters.length > 0;

  const rawHhi = Math.round(nodes.reduce((s, n) => s + n.pct * n.pct, 0));
  const effHhi = Math.round(actors.reduce((s, a) => s + a.combinedPct * a.combinedPct, 0));
  const hhiDelta = hasTelemetry ? Math.max(0, effHhi - rawHhi) : 0;
  const collapsePct = hasTelemetry && nodes.length ? Math.round(((nodes.length - actors.length) / nodes.length) * 1000) / 10 : 0;
  let verdict = "UNAVAILABLE", headline = `Insufficient cluster telemetry (funder ${walletsWithFunder}/${nodes.length}, timing ${walletsWithTiming}/${nodes.length} — fail-closed)`;
  if (hasTelemetry && nodes.length >= 2) {
    const top = clusters[0];
    if (top && (top.combinedPct >= 15 || collapsePct >= 30 || top.walletCount >= 3)) {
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
  return {
    verdict, headline, hasTelemetry, analyzedWalletCount: nodes.length,
    effectiveActorCount: hasTelemetry ? actors.length : nodes.length,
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
  for (const c of clu.clusters || []) for (const w of c.wallets) cabalW.add(w.wallet);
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
  const isRegStable = REGULATED_STABLE_MINTS.has(mint);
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
  const hasSpoof = /[\u200B-\u200D\u202E\uFEFF\u2713\u2714\u2611]/.test(`${dex.name || ""} ${dex.symbol || ""}`);
  add("name-spoofing", hasSpoof ? "alert" : "pass", hasSpoof ? "Unicode/Checkmark Name Spoof" : "Clean Token Name", "Detects RTL override, zero-width & fake verification glyphs.", hasSpoof ? 18 : 0);

  const sharedC = clu.clusters.find((c) => c.edgeTypes.includes("shared-funder"));
  const hasFunderCov = (clu.walletsWithFunder || 0) >= 2;
  add("funding-cluster", sharedC ? "alert" : hasFunderCov ? "pass" : "unavailable",
    sharedC ? `Shared SOL Funder (${sharedC.walletCount}w = ${sharedC.combinedPct}%)` : hasFunderCov ? `No shared funder (${clu.walletsWithFunder}/${clu.analyzedWalletCount} covered)` : `Funder telemetry unavailable (${clu.walletsWithFunder || 0}/${clu.analyzedWalletCount || 0})`,
    "Public browser RPC does not trace genesis funders across deep wallets; CLI + Solscan Pro v2 expands coverage.",
    sharedC ? 24 : 0);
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

function computeBrowserRisk(mintInfo, signals, clu) {
  const activeFeeBps = Number(mintInfo.transferFeeBps || 0);
  let rawScore = signals.reduce((s, x) => s + Number(x.weight || 0), 0);
  // BUG-2 fix: active transfer tax >= 100 bps (1%+) must NEVER display green ALLOW!
  if (activeFeeBps >= 100 && rawScore < 36) rawScore = 36;
  const score = Math.min(100, rawScore);
  const hasHardBlock =
    clu.verdict === "CABAL_ALERT" ||
    mintInfo.extensions.some((e) =>
      (e.name === "PermanentDelegate" && e.active) ||
      e.name === "NonTransferable" ||
      (e.name === "Pausable" && e.paused) ||
      (e.name === "DefaultAccountState" && e.accountState === "Frozen")
    );
  const guardDecision = hasHardBlock || score >= 60 ? "BLOCK" : (score >= 30 || activeFeeBps >= 100) ? "LIMIT" : "ALLOW";
  return { riskScore: score, guardDecision };
}

function readCompactU16Checked(buf, off) {
  let val = 0, shift = 0, p = off;
  for (let i = 0; i < 3; i++) {
    if (p >= buf.length) throw new Error("Truncated compact-u16 length");
    const b = buf[p++];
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
  if (sc.val > 16 || sc.off + sc.val * 64 > bytes.length) throw new Error(`Invalid signature section (count=${sc.val})`);
  p = sc.off + sc.val * 64;
  if (p + 4 > bytes.length) throw new Error("Truncated transaction message header");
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
  p += 3;
  const kc = readCompactU16Checked(bytes, p);
  p = kc.off;
  if (kc.val === 0 || kc.val > 128 || p + kc.val * 32 > bytes.length) throw new Error(`Invalid static account table (count=${kc.val})`);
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
    const accs = Array.from(bytes.subarray(p, p + ac.val)).map((idx) => keys[idx] || `ALT#${idx}`); p += ac.val;
    const dc = readCompactU16Checked(bytes, p); p = dc.off;
    if (p + dc.val > bytes.length) throw new Error(`Truncated instruction #${i} data`);
    const data = bytes.subarray(p, p + dc.val); p += dc.val;
    ixs.push({ index: i, programId: keys[pidIdx] || `ALT#${pidIdx}`, accounts: accs, data });
  }
  let altCount = 0;
  if (version !== "legacy" && p < bytes.length) {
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
  return { version, feePayer: keys[0], accountCount: keys.length, altCount, ixs, byteLength: bytes.length };
}

function analyzeRawBase64Browser(rawB64) {
  const bytes = b64ToBytes(rawB64);
  const dec = decodeTxBrowser(bytes);
  if (dec.unsupportedVersion !== undefined) {
    const findings = [{ id: "DRN-007", sev: "HIGH", pts: 35, title: `Unsupported Transaction Version (${dec.version})`, detail: "Fail-closed: transaction uses a newer wire format beyond v0." }];
    return { source: `Raw Base64 (${dec.byteLength}B)`, version: dec.version, feePayer: "unknown", accountCount: 0, altCount: 0, score: 35, verdict: "WARN", allowSign: false, findings, rows: [] };
  }
  const findings = [];
  const rows = dec.ixs.map((ix) => {
    const pinfo = KNOWN_PROGRAMS[ix.programId] || { name: shortAddr(ix.programId), trusted: false };
    let action = "Invoke", detail = `${pinfo.name} (${ix.data.length}B)`;
    if (ix.programId === SYSTEM_ID && ix.data.length >= 4) {
      const d = readU32(ix.data, 0);
      if (d === 0 && ix.data.length >= 52) {
        const lam = readU64(ix.data, 4);
        const sol = Number(lam) / 1e9;
        const owner = encodeBase58(ix.data.subarray(20, 52));
        action = "System::CreateAccount";
        detail = `Fund ${shortAddr(ix.accounts[1])} with ${sol.toFixed(4)} SOL (owner=${shortAddr(owner)})`;
        if (lam >= 500_000_000n) findings.push({ id: "DRN-006", sev: lam >= 2_000_000_000n ? "CRITICAL" : "HIGH", pts: lam >= 2_000_000_000n ? 60 : 35, title: `Large SOL Outflow via CreateAccount (${sol.toFixed(2)} SOL)`, detail });
        if (!KNOWN_PROGRAMS[owner]) findings.push({ id: "DRN-002", sev: "HIGH", pts: 35, title: "CreateAccount Owned by Unverified Program", detail: `New funded account assigned to non-allowlisted owner ${shortAddr(owner)}.` });
      } else if (d === 1 && ix.data.length >= 36) {
        const owner = encodeBase58(ix.data.subarray(4, 36));
        action = "System::Assign"; detail = `Reassign ${shortAddr(ix.accounts[0])} -> ${shortAddr(owner)}`;
        findings.push({ id: "DRN-002", sev: "CRITICAL", pts: 55, title: "Wallet Ownership Hijack (System::Assign)", detail });
      } else if (d === 2 && ix.data.length >= 12) {
        const sol = Number(readU64(ix.data, 4)) / 1e9;
        action = "System::Transfer"; detail = `Transfer ${sol.toFixed(4)} SOL -> ${shortAddr(ix.accounts[1])}`;
        if (sol >= 1 && ix.accounts[0] === dec.feePayer) findings.push({ id: "DRN-006", sev: "MEDIUM", pts: 20, title: `Large SOL Outflow (${sol.toFixed(2)} SOL)`, detail });
      } else if (d === 3 && ix.data.length >= 44) {
        action = "System::CreateAccountWithSeed"; detail = `CreateAccountWithSeed -> ${shortAddr(ix.accounts[1])}`;
        findings.push({ id: "DRN-006", sev: "HIGH", pts: 35, title: "System::CreateAccountWithSeed SOL Outflow", detail });
      } else if (d === 5 && ix.data.length >= 12) {
        const sol = Number(readU64(ix.data, 4)) / 1e9;
        action = "System::WithdrawNonceAccount"; detail = `Withdraw ${sol.toFixed(4)} SOL -> ${shortAddr(ix.accounts[1])}`;
        if (sol >= 0.5) findings.push({ id: "DRN-006", sev: "HIGH", pts: 35, title: `Nonce SOL Withdrawal (${sol.toFixed(2)} SOL)`, detail });
      } else if (d === 7 && ix.data.length >= 36) {
        const newAuth = encodeBase58(ix.data.subarray(4, 36));
        action = "System::AuthorizeNonceAccount"; detail = `Reassign nonce authority -> ${shortAddr(newAuth)}`;
        findings.push({ id: "DRN-002", sev: "CRITICAL", pts: 55, title: "Nonce Account Authority Hijack", detail });
      } else if (d === 10) {
        action = "System::AssignWithSeed"; detail = `Reassign ${shortAddr(ix.accounts[0])} via AssignWithSeed`;
        findings.push({ id: "DRN-002", sev: "CRITICAL", pts: 55, title: "Wallet Ownership Hijack (System::AssignWithSeed)", detail });
      } else if (d === 11 && ix.data.length >= 12) {
        const sol = Number(readU64(ix.data, 4)) / 1e9;
        action = "System::TransferWithSeed"; detail = `TransferWithSeed ${sol.toFixed(4)} SOL`;
        if (sol >= 0.5) findings.push({ id: "DRN-006", sev: "HIGH", pts: 35, title: `SOL Outflow via TransferWithSeed (${sol.toFixed(2)} SOL)`, detail });
      }
    } else if ((ix.programId === SPL_TOKEN_ID || ix.programId === TOKEN_2022_ID) && ix.data.length >= 1) {
      const op = ix.data[0], pfx = ix.programId === TOKEN_2022_ID ? "Token2022" : "SPL";
      if (op === 6 && ix.data.length >= 3) {
        const aType = ["MintTokens", "FreezeAccount", "AccountOwner", "CloseAccount"][ix.data[1]] || `Type#${ix.data[1]}`;
        const hasNew = ix.data[2] === 1 && ix.data.length >= 35;
        const newAuth = hasNew ? encodeBase58(ix.data.subarray(3, 35)) : "REVOKED";
        action = `${pfx}::SetAuthority`; detail = `SetAuthority(${aType}) -> ${shortAddr(newAuth)}`;
        if (hasNew) findings.push({ id: "DRN-001", sev: "CRITICAL", pts: 60, title: `Token SetAuthority (${aType})`, detail });
      } else if ((op === 4 || op === 13) && ix.data.length >= 9) {
        const amt = readU64(ix.data, 1);
        const isMax = amt >= 0xffffffffffff0000n;
        const delegate = op === 13 ? ix.accounts[2] : ix.accounts[1];
        action = op === 13 ? `${pfx}::ApproveChecked` : `${pfx}::Approve`;
        detail = `Approve delegate ${shortAddr(delegate)} (${isMax ? "UNLIMITED" : amt.toString()})`;
        findings.push({ id: "DRN-003", sev: isMax ? "CRITICAL" : "HIGH", pts: isMax ? 45 : 30, title: isMax ? "Unlimited SPL Token Delegate Approval" : "SPL Token Delegate Approval", detail });
      } else if (op === 9) {
        const dest = ix.accounts[1] || "unknown";
        const authority = ix.accounts[2] || null;
        action = `${pfx}::CloseAccount`; detail = `Close ${shortAddr(ix.accounts[0])} -> rent to ${shortAddr(dest)}`;
        const awayFromOwner = authority && dest !== authority;
        const awayFromPayer = dec.feePayer && dest !== dec.feePayer;
        if (awayFromOwner || awayFromPayer) {
          findings.push({ id: "DRN-004", sev: "HIGH", pts: 35, title: awayFromOwner && !awayFromPayer ? "Token Account Close Sweeps Rent to Fee Payer (Non-Owner)" : "Token Account Close to Third-Party Destination", detail: `Closes ${shortAddr(ix.accounts[0])} (owner ${shortAddr(authority || "unknown")}) and sweeps rent SOL to ${shortAddr(dest)}.` });
        }
      } else if ((op === 3 || op === 12) && ix.data.length >= 9) {
        const amt = readU64(ix.data, 1);
        const dest = ix.accounts[op === 12 ? 2 : 1] || "unknown";
        const auth = ix.accounts[op === 12 ? 3 : 2] || null;
        action = op === 12 ? `${pfx}::TransferChecked` : `${pfx}::Transfer`;
        detail = `Transfer raw ${amt.toString()} from ${shortAddr(ix.accounts[0])} -> ${shortAddr(dest)}`;
        if (amt > 0n && (!auth || auth === dec.feePayer) && dest !== ix.accounts[0]) {
          findings.push({ id: "DRN-006", sev: "MEDIUM", pts: 20, title: `SPL Token Outflow (${action})`, detail: `Transfers raw ${amt.toString()} token units to ${shortAddr(dest)}. Verify recipient and token mint before signing.` });
        }
      }
    } else if (ix.programId === STAKE_ID && ix.data.length >= 4) {
      const d = readU32(ix.data, 0);
      if ((d === 1 || d === 8) && ix.data.length >= 36) {
        const newAuth = encodeBase58(ix.data.subarray(4, 36));
        action = d === 8 ? "Stake::AuthorizeWithSeed" : "Stake::Authorize";
        detail = `Reassign stake authority on ${shortAddr(ix.accounts[0])} -> ${shortAddr(newAuth)}`;
        findings.push({ id: "DRN-005", sev: "CRITICAL", pts: 55, title: "Stake Account Authority Takeover", detail });
      }
    } else if (!pinfo.trusted) {
      findings.push({ id: "DRN-007", sev: "MEDIUM", pts: 15, title: `Unverified Program Invocation (${shortAddr(ix.programId)})`, detail: `Invokes non-allowlisted program ${shortAddr(ix.programId)}. Verify program upgrade authority before signing.` });
    }
    return { index: ix.index, programName: pinfo.name, trusted: pinfo.trusted, action, detail };
  });
  if (dec.altCount > 0) findings.push({ id: "DRN-007", sev: "MEDIUM", pts: 10, title: `Versioned v0 ALT (${dec.altCount} lookup table)`, detail: "Resolves opaque accounts via Address Lookup Table." });
  const score = Math.min(100, findings.reduce((s, f) => s + f.pts, 0));
  const verdict = findings.some((f) => f.sev === "CRITICAL") || score >= 50 ? "DRAINER_BLOCK" : score >= 15 ? "WARN" : "SAFE";
  const allowSign = verdict === "SAFE" && findings.length === 0 && rows.length > 0;
  return { source: `Raw Base64 (${dec.byteLength}B)`, version: dec.version, feePayer: dec.feePayer, accountCount: dec.accountCount, altCount: dec.altCount, score, verdict, allowSign, findings, rows };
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
    } else if (ch === '"') {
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
  const records = rows.slice(1).map((vals) => {
    const o = {};
    headers.forEach((k, idx) => { o[k] = vals[idx] || ""; });
    return o;
  });
  return { headers, records };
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

  const facts = [
    { q: "Is it alive?", s: `DEX liquidity ${fmtUsd(d.totalLiquidityUsd)} across ${d.poolCount || 0} Solana pool(s); 24h volume ${fmtUsd(d.vol24hUsd)}.`, c: `dexscreener @ ${utc}` },
    { q: "Is it safe?", s: `${m.standard} (${m.accountBytes}B raw): MintAuth=${m.mintAuthority ? "ACTIVE" : "REVOKED"}, FreezeAuth=${m.freezeAuthority ? "ACTIVE" : "REVOKED"}${exts.length ? `, TLV=[${exts.join(", ")}]` : ""}.`, c: `solana-rpc:getAccountInfo @ ${utc}` },
    { q: "Who holds it?", s: (clu.nodes?.length || 0) > 0 ? `${clu.nodes.length} unique non-pool owner(s) inspected (multiple token accounts per owner aggregated; AMM/LP vaults excluded).` : `Top-holder breakdown unavailable on public RPC tier (fail-closed).`, c: `rugcheck:/report + rpc @ ${utc}` },
    { q: "Who is buying?", s: clu.verdict === "INDEPENDENT_PASS" ? `${clu.nodes.length} owners inspected (timing ${clu.walletsWithTiming}/${clu.analyzedWalletCount}, funder ${clu.walletsWithFunder}/${clu.analyzedWalletCount}): no shared-funder or <=30-slot co-buy links detected.` : clu.verdict !== "UNAVAILABLE" ? `${clu.nodes.length} owners collapse into ${clu.effectiveActorCount} effective group(s) (${clu.verdict}, collapse ${clu.collapsePct}%, HHI +${clu.hhiDelta}).` : `Cluster telemetry unavailable on public RPC (funder ${clu.walletsWithFunder || 0}/${clu.analyzedWalletCount || 0}, timing ${clu.walletsWithTiming || 0}/${clu.analyzedWalletCount || 0}; fail-closed).`, c: `solscope:cluster-engine @ ${utc}` }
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
  const cluInf = clu.verdict === "CABAL_ALERT"
    ? "Coordinated Sybil Cabal detected: shared SOL funder + <=30-slot co-buy links merge multiple wallets into 1 controlling group."
    : clu.verdict === "UNAVAILABLE"
      ? "Cluster coverage incomplete on public browser RPC — cannot rule out coordinated holders (fail-closed)."
      : obs.length
        ? `Observations (${obs.length}): ${obs.map((o) => o.title).join(", ")}.`
        : "No qualifying synchronized cluster links found within covered timing window.";
  const infs = [
    `Browser Risk Advisory (Not On-Chain Enforced): ${rep.guardDecision} (Estimated Risk ${rep.riskScore}/100).`,
    alerts.length ? `Active Alerts (${alerts.length}): ${alerts.map((a) => a.title).join("; ")}.` : "No critical alerts fired across verified on-chain checks.",
    cluInf
  ];
  for (const txt of infs) iBox.appendChild(h("div", { class: "analyst-row r-inf" }, txt));

  const unavails = (rep.signals || []).filter((s) => s.state === "unavailable");
  const gaps = unavails.map((u) => `${u.title}: ${u.detail}`);
  for (const g of gaps.slice(0, 5)) gBox.appendChild(h("div", { class: "analyst-row r-gap" }, g));

  lastAnalystMarkdown = [
    `# SolScope v1.3.0 AI Research Brief: ${rep.symbol} (${rep.guardDecision} | ${rep.riskScore}/100)`,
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
  const m = rep.mintInfo, d = rep.dex, clu = rep.walletClusters;
  const isReg = REGULATED_STABLE_MINTS.has(rep.mint);
  const perm = m.extensions.find((e) => e.name === "PermanentDelegate" && e.active);
  const paused = m.extensions.find((e) => e.name === "Pausable" && e.paused);
  const frozen = m.extensions.find((e) => e.name === "DefaultAccountState" && e.accountState === "Frozen");
  const nt = m.extensions.find((e) => e.name === "NonTransferable");

  let drainCls = "tc-ok", drainVal = "NO ACTIVE DRAIN EXT", drainSub = "No clawback, soulbound, or active pause extension decoded.";
  if (paused || nt || frozen) {
    drainCls = "tc-danger"; drainVal = "YES — LOCK / UNSELLABLE";
    drainSub = paused ? "Mint is currently PAUSED on-chain." : nt ? "NonTransferable (cannot sell on DEX)." : "DefaultAccountState=Frozen.";
  } else if (perm) {
    drainCls = isReg ? "tc-warn" : "tc-danger";
    drainVal = isReg ? "ISSUER-CONTROLLED" : "YES — PERMANENT DELEGATE";
    drainSub = isReg ? "Regulated issuer retains clawback/freeze authority (expected for fiat stables, not a honeypot)." : "Delegate can transfer or burn tokens from any holder without approval.";
  }

  const bps = Number(m.transferFeeBps || 0);
  const feeExt = m.extensions.find((e) => e.name === "TransferFeeConfig");
  const taxCls = bps >= 100 ? "tc-danger" : bps > 0 || feeExt ? "tc-warn" : "tc-ok";
  const taxVal = bps > 0 ? `${(bps / 100).toFixed(2)}% (${bps} bps ACTIVE)` : feeExt ? "0% (0 bps configured)" : "0% TAX";
  const taxSub = bps >= 100 ? `Every buy + sell loses ~${((bps * 2) / 100).toFixed(2)}% to protocol tax (cannot ALLOW).` : bps > 0 ? `Small active protocol transfer fee (${bps} bps).` : feeExt ? "0 bps deducted today; check fee config authority." : "Standard 0% protocol transfer fee.";

  const fCov = clu.walletsWithFunder || 0, nW = clu.analyzedWalletCount || 0;
  let cabCls = "tc-warn", cabVal = `UNKNOWN (${fCov}/${nW} funder cov.)`, cabSub = "Public browser RPC cannot trace genesis funders; use CLI + Solscan Pro v2 for full cabal check.";
  if (clu.verdict === "CABAL_ALERT") {
    cabCls = "tc-danger"; cabVal = `YES — CABAL (${clu.collapsePct}% collapse)`;
    cabSub = clu.headline;
  } else if (clu.verdict === "INDEPENDENT_PASS" && fCov >= 2) {
    cabCls = "tc-ok"; cabVal = `NO LINKS (${fCov}/${nW} funders)`;
    cabSub = "Covered wallets show no shared funder or <=30-slot co-buy overlap.";
  }

  const topLiq = d.topPoolLiquidityUsd ?? d.totalLiquidityUsd;
  const rt1k = calcExitRoundTripPct(topLiq, 1000, bps);
  const rt10k = calcExitRoundTripPct(topLiq, 10000, bps);
  const exCls = rt10k === null ? "tc-warn" : rt10k >= 15 ? "tc-danger" : rt10k >= 5 ? "tc-warn" : "tc-ok";
  const exVal = rt10k === null ? "UNAVAILABLE" : `$1k: ${rt1k}% · $10k: ${rt10k}%`;
  const exSub = rt10k === null ? "No Solana DEX pool liquidity returned to model exit slippage." : rt10k >= 15 ? `THIN TOP POOL (${fmtUsd(topLiq)}) — a $10k buy+sell loses ~${rt10k}% to impact + fees.` : `Estimated round-trip exit cost (top pool ${fmtUsd(topLiq)} + LP + tax).`;

  const tb = $("ticketModeBadge");
  if (tb) {
    tb.textContent = `${rep.guardDecision} · ${rep.riskScore}/100`;
    tb.className = `badge ${rep.guardDecision === "BLOCK" ? "b-danger" : rep.guardDecision === "LIMIT" ? "b-warn" : "b-ok"}`;
  }
  grid.replaceChildren(
    h("div", { class: `t-cell ${drainCls}` }, h("div", { class: "t-k" }, "1. Drain / Clawback"), h("div", { class: "t-v" }, drainVal), h("div", { class: "t-s" }, drainSub)),
    h("div", { class: `t-cell ${taxCls}` }, h("div", { class: "t-k" }, "2. Transfer Tax"), h("div", { class: "t-v" }, taxVal), h("div", { class: "t-s" }, taxSub)),
    h("div", { class: `t-cell ${cabCls}` }, h("div", { class: "t-k" }, "3. Cabal / Bundles"), h("div", { class: "t-v" }, cabVal), h("div", { class: "t-s" }, cabSub)),
    h("div", { class: `t-cell ${exCls}` }, h("div", { class: "t-k" }, "4. Exit Cost (RT)"), h("div", { class: "t-v" }, exVal), h("div", { class: "t-s" }, exSub))
  );
}

function renderTokenReport(rep) {
  lastTokenReport = rep;
  $("tokenEmptyState")?.classList.add("hidden");
  $("tokenResults")?.classList.remove("hidden");
  renderTradeTicket(rep);
  $("resTitle").textContent = `${rep.symbol} — ${rep.name}`;
  $("resMint").textContent = `${rep.mint}  (${rep.modeLabel} · ${rep.elapsedMs}ms)`;
  $("resStdBadge").textContent = `${rep.mintInfo.standard} · ${rep.mintInfo.accountBytes}B`;
  const gb = $("resGuardBadge");
  gb.textContent = `Advisory: ${rep.guardDecision} (${rep.riskScore}/100)`;
  gb.className = `badge ${rep.guardDecision === "BLOCK" ? "b-danger" : rep.guardDecision === "LIMIT" ? "b-warn" : "b-ok"}`;

  $("resKpis").replaceChildren(
    h("div", { class: "mini-kpi" }, h("div", { class: "mini-kpi-l" }, "Risk Estimate"), h("div", { class: "mini-kpi-v" }, `${rep.riskScore}/100`)),
    h("div", { class: "mini-kpi" }, h("div", { class: "mini-kpi-l" }, "DEX Liquidity"), h("div", { class: "mini-kpi-v" }, fmtUsd(rep.dex.totalLiquidityUsd))),
    h("div", { class: "mini-kpi" }, h("div", { class: "mini-kpi-l" }, "24h Volume"), h("div", { class: "mini-kpi-v" }, fmtUsd(rep.dex.vol24hUsd))),
    h("div", { class: "mini-kpi" }, h("div", { class: "mini-kpi-l" }, "Exact Supply"), h("div", { class: "mini-kpi-v", style: "font-size:13px;" }, rep.mintInfo.supplyFormatted))
  );
  $("resExtPills").replaceChildren(
    h("span", { class: `ext-pill ${rep.mintInfo.mintAuthority ? "warn" : ""}` }, `MintAuth: ${rep.mintInfo.mintAuthority ? shortAddr(rep.mintInfo.mintAuthority) : "Revoked"}`),
    h("span", { class: `ext-pill ${rep.mintInfo.freezeAuthority ? "warn" : ""}` }, `FreezeAuth: ${rep.mintInfo.freezeAuthority ? shortAddr(rep.mintInfo.freezeAuthority) : "Revoked"}`),
    ...rep.mintInfo.extensions.map((e) => {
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
  cb.textContent = clu.verdict === "INDEPENDENT_PASS" ? "NO_LINKS_DETECTED" : clu.verdict;
  cb.className = `badge ${clu.verdict === "CABAL_ALERT" ? "b-danger" : clu.verdict === "COORDINATED_OBSERVATION" ? "b-warn" : clu.verdict === "INDEPENDENT_PASS" ? "b-ok" : "b-muted"}`;
  $("resClusterSub").textContent = clu.headline;
  $("resClusterCard").className = `card ${clu.verdict === "CABAL_ALERT" ? "card-danger" : ""}`;
  $("resClusterKpis").replaceChildren(
    h("div", { class: "mini-kpi" }, h("div", { class: "mini-kpi-l" }, "Unique Owners"), h("div", { class: "mini-kpi-v" }, clu.analyzedWalletCount)),
    h("div", { class: "mini-kpi" }, h("div", { class: "mini-kpi-l" }, "Effective Groups"), h("div", { class: "mini-kpi-v" }, clu.hasTelemetry ? clu.effectiveActorCount : "N/A")),
    h("div", { class: "mini-kpi" }, h("div", { class: "mini-kpi-l" }, "Collapse"), h("div", { class: "mini-kpi-v" }, clu.hasTelemetry ? `${clu.collapsePct}%` : "N/A")),
    h("div", { class: "mini-kpi" }, h("div", { class: "mini-kpi-l" }, "HHI Jump"), h("div", { class: "mini-kpi-v" }, clu.hasTelemetry ? `+${clu.hhiDelta}` : "N/A"))
  );
  $("resClusterSvg").replaceChildren(renderClusterSvg(clu, rep.symbol));
  $("resClusterActors").replaceChildren(
    ...(clu.hasTelemetry ? clu.clusters : []).map((a) =>
      h("div", { class: "actor-card" },
        h("div", { style: "font-weight:800;font-size:13px;color:#fda4af;" }, `${a.actorId}: ${a.walletCount} wallets -> ${a.combinedPct}% supply [${a.edgeTypes.join(", ")}]${a.slotSpan !== null ? ` (span ${a.slotSpan} slots)` : ""}`),
        h("div", null, ...a.wallets.map((w) => h("span", { class: "wallet-chip" }, `${w.short} (${w.pct}%)${w.label ? ` · ${w.label}` : ""}`)))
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
  $("tokenResults")?.classList.add("hidden");

  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(clean)) {
    clearTimeout(timeoutId);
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
    const mintInfo = decodeMintBinary(b64ToBytes(rawB64), acctRes.value.owner, currentEpoch);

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
    const rawHolders = (rugRes?.topHolders || [])
      .filter((x) => {
        const ka = knownMap[x.owner] || knownMap[x.address] || {};
        const lbl = `${ka.name || ""} ${ka.type || ""}`;
        return ka.type !== "AMM" && !/amm|pool|vault|raydium|orca|meteora|whirlpool|pump\.fun/i.test(lbl);
      })
      .slice(0, 12)
      .map((x) => ({
        owner: x.owner || x.address,
        pct: Number(x.pct || 0),
        fundedBy: null,
        firstSeenSlot: null,
        label: knownMap[x.owner]?.name || KNOWN_WALLET_LABELS[x.owner] || (x.insider ? "Insider" : null)
      }));

    // Deduplicate owners before probing RPC signatures so we don't waste calls on duplicate token accounts
    const uniqOwners = [...new Set(rawHolders.map((x) => x.owner))].slice(0, 8);
    const slotByOwner = new Map();
    for (let i = 0; i < uniqOwners.length; i += 2) {
      if (seq !== activeInspectSeq) return;
      await Promise.all(uniqOwners.slice(i, i + 2).map(async (owner) => {
        try {
          const sigs = await rpcCall("getSignaturesForAddress", [owner, { limit: 20 }], sig);
          if (Array.isArray(sigs) && sigs.length > 0 && sigs.length < 20) slotByOwner.set(owner, sigs[sigs.length - 1].slot);
        } catch {}
      }));
    }
    if (seq !== activeInspectSeq) return;
    for (const hItem of rawHolders) {
      if (slotByOwner.has(hItem.owner)) hItem.firstSeenSlot = slotByOwner.get(hItem.owner);
    }

    const clu = buildClusterGraph(rawHolders);
    const signals = buildSignals16(mintInfo, dex, rawHolders, clu, clean);
    const { riskScore, guardDecision } = computeBrowserRisk(mintInfo, signals, clu);
    const elapsedMs = Math.round(performance.now() - t0);
    renderTokenReport({
      mint: clean, symbol: dex.symbol, name: dex.name,
      modeLabel: `LIVE MAINNET slot ${slot || "?"}${currentEpoch ? ` · epoch ${currentEpoch}` : ""}`,
      elapsedMs, mintInfo, dex, walletClusters: clu, signals, riskScore, guardDecision
    });
    try { const u = new URL(window.location.href); u.searchParams.set("mint", clean); window.history.replaceState({}, "", u.toString()); } catch {}
    banner.textContent = `Live mainnet audit complete in ${elapsedMs}ms — decoded ${mintInfo.accountBytes}B raw binary (${mintInfo.extensions.length} Token-2022 TLV extensions) directly in browser.`;
  } catch (err) {
    if (seq !== activeInspectSeq) return;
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
  const mintInfo = { standard: "Token-2022", isToken2022: true, accountBytes: 516, decimals: 6, supplyFormatted: "1,000,000,000", mintAuthority: null, freezeAuthority: null, transferFeeBps: 500, extensions: [{ typeId: 1, name: "TransferFeeConfig", feeBps: 500, configAuthority: "MasterFunder9999999999999999999999999999999", active: true, state: "active" }, { typeId: 12, name: "PermanentDelegate", delegate: "MasterFunder9999999999999999999999999999999", active: true, state: "active" }, { typeId: 18, name: "MetadataPointer" }] };
  const dex = { symbol: "SOLC", name: "Cabal Benchmark Token (Offline Fixture)", totalLiquidityUsd: 11400, vol24hUsd: 295000, poolCount: 1, topDex: "pumpswap", buys5m: 6, sells5m: 28 };
  const signals = buildSignals16(mintInfo, dex, holders, clu, "So1CabalDemo111111111111111111111111111pump");
  $("tokenStatus").className = "status-banner hidden";
  renderTokenReport({ mint: "So1CabalDemo111111111111111111111111111pump", symbol: "SOLC", name: "Cabal Collapse Benchmark (7 Wallets -> 3 Groups · Offline Mock)", modeLabel: "DETERMINISTIC OFFLINE MOCK FIXTURE", elapsedMs: 3, mintInfo, dex, walletClusters: clu, signals, riskScore: 94, guardDecision: "BLOCK" });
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
    } else if ((parsed?.type === "assign" || parsed?.type === "assignWithSeed") && parsed.info?.owner) {
      detail = `${isInner ? "[CPI] " : ""}System::Assign -> ${shortAddr(parsed.info.owner)}`;
      findings.push({ id: "DRN-002", sev: "CRITICAL", pts: 55, title: "Wallet Ownership Hijack (System::Assign)", detail });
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
    } else if (parsed?.type === "authorize" && pid === STAKE_ID) {
      detail = `${isInner ? "[CPI] " : ""}Stake::Authorize -> ${shortAddr(parsed.info?.newAuthority)}`;
      findings.push({ id: "DRN-005", sev: "CRITICAL", pts: 55, title: "Stake Authority Takeover", detail });
    } else if ((parsed?.type === "transfer" || parsed?.type === "transferChecked") && (pid === SPL_TOKEN_ID || pid === TOKEN_2022_ID)) {
      const amtStr = String(parsed.info?.amount || parsed.info?.tokenAmount?.uiAmountString || parsed.info?.tokenAmount?.amount || "0");
      const dest = parsed.info?.destination || "unknown";
      detail = `${isInner ? "[CPI] " : ""}Token ${parsed.type} ${amtStr} -> ${shortAddr(dest)}`;
      if (amtStr !== "0" && (!parsed.info?.authority || parsed.info.authority === feePayer)) {
        findings.push({ id: "DRN-006", sev: "MEDIUM", pts: 20, title: `SPL Token Outflow (${parsed.type})`, detail });
      }
    } else if (parsed?.type === "transfer" && pid === SYSTEM_ID) {
      const sol = Number(parsed.info?.lamports || 0) / 1e9;
      detail = `${isInner ? "[CPI] " : ""}Transfer ${sol.toFixed(4)} SOL -> ${shortAddr(parsed.info?.destination)}`;
      if (sol >= 1 && parsed.info?.source === feePayer) findings.push({ id: "DRN-006", sev: "MEDIUM", pts: 20, title: `Large SOL Outflow (${sol.toFixed(2)} SOL)`, detail });
    } else if (pid && !pinfo.trusted) {
      findings.push({ id: "DRN-007", sev: "MEDIUM", pts: 15, title: `Unverified Program (${shortAddr(pid)})`, detail: `${isInner ? "[CPI] " : ""}Invokes non-allowlisted program ${shortAddr(pid)}.` });
    }
    rows.push({ index: isInner ? `CPI.${rows.length}` : rows.length, programName: pinfo.name, trusted: pinfo.trusted, action, detail });
  }
}

async function analyzeTxInput() {
  const raw = $("txInput").value.trim(), st = $("txStatus");
  $("txResultCard").classList.add("hidden");
  if (!raw) { st.textContent = "Paste a Base64 transaction or mainnet signature first."; return; }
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
      const verdict = findings.some((f) => f.sev === "CRITICAL") || score >= 50 ? "DRAINER_BLOCK" : score >= 15 ? "WARN" : "SAFE";
      const allowSign = verdict === "SAFE" && findings.length === 0 && rows.length > 0;
      report = { source: `Mainnet Slot ${tx.slot} (via Public RPC)`, version: verStr, feePayer: keys[0], accountCount: keys.length, altCount: (msg.addressTableLookups || []).length, score, verdict, allowSign, findings, rows };
    } else {
      report = analyzeRawBase64Browser(raw);
    }
    $("txResultCard").classList.remove("hidden");
    $("txVerdictHeadline").textContent = report.verdict === "DRAINER_BLOCK" ? "BLOCK SIGNING — Critical Wallet-Drainer Pattern Intercepted" : report.verdict === "WARN" ? "REVIEW CAREFULLY — Elevated Pre-Sign Caution" : "NO KNOWN DRAINER RULES MATCHED — Verify Recipient & Amount Before Signing";
    $("txMetaLine").textContent = `${report.source} · tx=${report.version} · feePayer=${shortAddr(report.feePayer)} · allowSign=${report.allowSign}`;
    const vb = $("txVerdictBadge");
    vb.textContent = `${report.verdict === "SAFE" ? "NO_DRAINER_HIT" : report.verdict} (${report.score}/100)`;
    vb.className = `badge ${report.verdict === "DRAINER_BLOCK" ? "b-danger" : report.verdict === "WARN" ? "b-warn" : "b-ok"}`;
    $("txKpis").replaceChildren(
      h("div", { class: "mini-kpi" }, h("div", { class: "mini-kpi-l" }, "Tx Format"), h("div", { class: "mini-kpi-v" }, report.version)),
      h("div", { class: "mini-kpi" }, h("div", { class: "mini-kpi-l" }, "Instructions"), h("div", { class: "mini-kpi-v" }, report.rows.length)),
      h("div", { class: "mini-kpi" }, h("div", { class: "mini-kpi-l" }, "Accounts / ALTs"), h("div", { class: "mini-kpi-v" }, `${report.accountCount} / ${report.altCount}`)),
      h("div", { class: "mini-kpi" }, h("div", { class: "mini-kpi-l" }, "Allow Sign"), h("div", { class: "mini-kpi-v" }, report.allowSign ? "YES*" : "NO (BLOCKED)"))
    );
    $("txFindingsList").replaceChildren(
      ...(report.findings.length
        ? report.findings.map((f) => h("div", { class: `finding-card ${f.sev === "MEDIUM" ? "med" : ""}` }, h("strong", { style: "color:#fda4af;" }, `[${f.id} · ${f.sev}] ${f.title}`), h("div", { style: "font-size:12.5px;color:#cbd5e1;margin-top:3px;" }, f.detail)))
        : [h("div", { class: "status-banner" }, "No known drainer signatures (DRN-001..008) matched. Always verify recipient address, token mint, and amount before signing.")])
    );
    $("txIxBody").replaceChildren(...report.rows.map((r) => h("tr", null, h("td", { class: "mono" }, r.index), h("td", null, r.programName), h("td", { class: "mono" }, r.action), h("td", null, r.detail), h("td", null, r.trusted ? "✓ Yes" : "⚠ Unverified"))));
    st.textContent = report.source.startsWith("Raw Base64")
      ? "Decoded locally in-browser (0 bytes sent over network)."
      : "Fetched via Solana public RPC and scanned top-level + inner CPI instructions.";
  } catch (err) {
    $("txResultCard").classList.add("hidden");
    st.textContent = `Rejected (fail-closed): ${err.message}`;
  }
}

async function sha256Hex(str) {
  try {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(str));
    return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
  } catch {
    return "fallback-hash";
  }
}

async function runJudgeReplaySuite() {
  const cases = [
    { name: "SetAuthority + System::Assign", b64: TX_PRESETS.drainer, expectVerdict: "DRAINER_BLOCK", expectAllow: false },
    { name: "v0 ALT + Unlimited Approve", b64: TX_PRESETS.v0Approve, expectVerdict: "DRAINER_BLOCK", expectAllow: false },
    { name: "CloseAccount Fee-Payer Rent Sweep", b64: TX_PRESETS.closeSweep, expectVerdict: "WARN", expectAllow: false },
    { name: "System CreateAccount 5 SOL Drain", b64: TX_PRESETS.createDrain, expectVerdict: "DRAINER_BLOCK", expectAllow: false },
    { name: "Stake::Authorize Takeover", b64: TX_PRESETS.stakeHijack, expectVerdict: "DRAINER_BLOCK", expectAllow: false },
    { name: "Unknown Program + 2 SOL Outflow", b64: TX_PRESETS.unknownOutflow, expectVerdict: "WARN", expectAllow: false },
    { name: "Malformed Base64 Wire ('AAAA')", b64: TX_PRESETS.malformed, expectVerdict: "REJECTED", expectAllow: false },
    { name: "0.01 SOL Transfer + SPL Memo", b64: TX_PRESETS.safe, expectVerdict: "SAFE", expectAllow: true }
  ];
  let prevHash = "0000000000000000";
  let passed = 0;
  const rows = [];
  for (let i = 0; i < cases.length; i++) {
    const c = cases[i];
    let actual = "REJECTED", rules = "FAIL-CLOSED", allow = false;
    try {
      const rep = analyzeRawBase64Browser(c.b64);
      actual = rep.verdict;
      rules = rep.findings.map((f) => f.id).join(", ") || "NONE";
      allow = rep.allowSign;
    } catch {
      actual = "REJECTED";
      rules = "CODEC_REJECT";
      allow = false;
    }
    const ok = actual === c.expectVerdict && allow === c.expectAllow;
    if (ok) passed++;
    prevHash = (await sha256Hex(`${prevHash}|${i}|${c.name}|${actual}|${rules}|${allow}`)).slice(0, 24);
    rows.push({ idx: i + 1, name: c.name, expect: c.expectVerdict, actual: actual === "SAFE" ? "NO_DRAINER_HIT" : actual, rules, allow, ok });
  }
  $("txReplayCard").classList.remove("hidden");
  $("txReplayBadge").textContent = `${passed} / ${cases.length} PASS`;
  $("txReplayBadge").className = `badge ${passed === cases.length ? "b-ok" : "b-danger"}`;
  $("txReplayDigest").textContent = `Tamper-Evident Replay Chain SHA-256 Head: ${prevHash} · ${cases.length} deterministic wire-byte scenarios executed locally @ ${new Date().toISOString()}`;
  $("txReplayBody").replaceChildren(...rows.map((r) =>
    h("tr", null,
      h("td", { class: "mono" }, r.idx),
      h("td", null, r.name),
      h("td", { class: "mono" }, r.expect === "SAFE" ? "NO_DRAINER_HIT" : r.expect),
      h("td", { class: "mono" }, r.actual),
      h("td", { class: "mono" }, r.rules),
      h("td", { class: "mono" }, r.allow ? "true" : "false"),
      h("td", null, h("span", { class: `badge ${r.ok ? "b-ok" : "b-danger"}` }, r.ok ? "PASS" : "FAIL"))
    )
  ));
}

function runCsvAudit() {
  const st = $("csvStatus");
  const sigParsed = parseCsvRfc($("csvSignalsInput").value);
  const trParsed = parseCsvRfc($("csvTradesInput").value);
  $("csvResultCard").classList.add("hidden");
  if (!sigParsed.records.length) {
    st.textContent = "Validation error: signals.csv must include a header row and at least 1 data row (required columns: token, wallets).";
    st.className = "status-banner err";
    return;
  }
  if (!sigParsed.headers.includes("token") || !sigParsed.headers.includes("wallets")) {
    st.textContent = `Validation error: signals.csv missing required columns "token" and "wallets" (found: ${sigParsed.headers.join(", ") || "none"}).`;
    st.className = "status-banner err";
    return;
  }
  if (trParsed.records.length > 0 && (!trParsed.headers.includes("wallet") || !trParsed.headers.includes("token"))) {
    st.textContent = `Validation error: trades.csv missing required columns "wallet" and "token".`;
    st.className = "status-banner err";
    return;
  }
  const MAX_TRADES = 5000;
  let truncated = false;
  let trs = trParsed.records;
  if (trs.length > MAX_TRADES) { trs = trs.slice(0, MAX_TRADES); truncated = true; }
  const sigs = sigParsed.records.slice(0, 500);

  const wToks = new Map(), tokEvs = new Map(), wFund = new Map();
  let invalidTs = 0;
  for (const t of trs) {
    if (!t.wallet || !t.token) continue;
    if (!wToks.has(t.wallet)) wToks.set(t.wallet, new Set());
    wToks.get(t.wallet).add(t.token);
    if (t.funder) wFund.set(t.wallet, t.funder);
    const tsMs = Date.parse(t.timestamp);
    if (Number.isFinite(tsMs)) {
      if (!tokEvs.has(t.token)) tokEvs.set(t.token, []);
      tokEvs.get(t.token).push({ wallet: t.wallet, ts: tsMs / 1000 });
    } else if (t.timestamp) {
      invalidTs++;
    }
  }
  const allW = new Set(wToks.keys());
  sigs.forEach((s) => String(s.wallets || "").split(/[;| ]+/).filter(Boolean).forEach((w) => allW.add(w)));
  if (allW.size > 600) {
    st.textContent = `Safety cap: ${allW.size} unique wallets exceeds browser interactive cap (600). Run CLI "solscope clusters --csv" for large datasets.`;
    st.className = "status-banner err";
    return;
  }
  const uf = new UnionFind([...allW]);
  const pairs = new Map();
  for (const [tok, evs] of tokEvs.entries()) {
    evs.sort((a, b) => a.ts - b.ts);
    for (let i = 0; i < evs.length; i++) {
      for (let j = i + 1; j < evs.length; j++) {
        if (evs[j].ts - evs[i].ts > 300) break;
        if (evs[i].wallet === evs[j].wallet) continue;
        const [a, b] = evs[i].wallet < evs[j].wallet ? [evs[i].wallet, evs[j].wallet] : [evs[j].wallet, evs[i].wallet];
        const k = `${a}|${b}`;
        if (!pairs.has(k)) pairs.set(k, new Set());
        pairs.get(k).add(tok);
      }
    }
  }
  let coPairs = 0;
  for (const [k, s] of pairs.entries()) {
    const [a, b] = k.split("|");
    const ta = wToks.get(a) || new Set(), tb = wToks.get(b) || new Set();
    const uni = new Set([...ta, ...tb]).size;
    if (s.size >= 2 && (uni ? s.size / uni : 0) >= 0.4) { coPairs++; uf.union(a, b); }
  }
  const byF = new Map();
  for (const [w, f] of wFund.entries()) { if (!byF.has(f)) byF.set(f, []); byF.get(f).push(w); }
  for (const ws of byF.values()) if (ws.length >= 2) for (let i = 0; i < ws.length - 1; i++) uf.union(ws[i], ws[i + 1]);

  const rows = sigs.map((s, idx) => {
    const ws = [...new Set(String(s.wallets || "").split(/[;| ]+/).filter(Boolean))];
    const eff = new Set(ws.map((w) => uf.find(w))).size;
    return { idx: idx + 1, token: s.token, ws: ws.length, eff, syb: ws.length >= 2 && eff < ws.length, r1: s.return_1h_pct || "—", r24: s.return_24h_pct || "—" };
  });
  const sybCount = rows.filter((r) => r.syb).length;
  st.textContent = `Audited ${rows.length} signal alert(s) and ${trs.length} trade row(s)${truncated ? " (capped at 5,000 rows)" : ""}${invalidTs ? ` · skipped ${invalidTs} invalid timestamp(s)` : ""}.`;
  st.className = "status-banner";
  $("csvResultCard").classList.remove("hidden");
  $("csvSummarySub").textContent = `${sybCount} of ${rows.length} alerts flagged as coordinated sybil wallet clusters (${coPairs} strong Jaccard co-buy pairs).`;
  const b = $("csvVerdictBadge");
  b.textContent = sybCount > 0 ? `${sybCount} SYBIL ALERTS CAUGHT` : "NO LINKS DETECTED";
  b.className = `badge ${sybCount > 0 ? "b-danger" : "b-ok"}`;
  $("csvKpis").replaceChildren(
    h("div", { class: "mini-kpi" }, h("div", { class: "mini-kpi-l" }, "Alerts Audited"), h("div", { class: "mini-kpi-v" }, rows.length)),
    h("div", { class: "mini-kpi" }, h("div", { class: "mini-kpi-l" }, "Sybil Alerts"), h("div", { class: "mini-kpi-v" }, sybCount)),
    h("div", { class: "mini-kpi" }, h("div", { class: "mini-kpi-l" }, "Co-Buy Pairs"), h("div", { class: "mini-kpi-v" }, coPairs))
  );
  $("csvAlertsBody").replaceChildren(...rows.map((r) => h("tr", null, h("td", null, r.idx), h("td", { class: "mono" }, r.token), h("td", { class: "mono" }, r.ws), h("td", { class: "mono" }, r.eff), h("td", null, h("span", { class: `badge ${r.syb ? "b-danger" : "b-ok"}` }, r.syb ? "SYBIL_CLUSTER" : "NO_LINK")), h("td", { class: "mono" }, r.r1), h("td", { class: "mono" }, r.r24))));
}

function populateCasebook() {
  const rows = [
    ["USDG", "Token-2022 (866B)", "PermanentDelegate ACTIVE; TransferFee 0bps (configured); TransferHook programId=null", "44 ELEV (CLI)", "$29.3M total / $18.4M top", "UNAVAILABLE (0% funder cov.)", "485061120"],
    ["NVDAx", "Token-2022 (679B)", "PermanentDelegate ACTIVE; Pausable (not paused); DefaultAccountState (Initialized); Hook null", "92 CRIT (CLI)", "$4.1M total / $2.35M top", "UNAVAILABLE (0% funder cov.)", "485061120"],
    ["PYUSD", "Token-2022 (866B)", "8 TLV exts (PermanentDelegate ACTIVE, 0bps TransferFee, TransferHook null, MintClose)", "44 ELEV (CLI)", "$37.65M total", "UNAVAILABLE (fail-closed)", "484979846"],
    ["WHOOPZEE", "Token-2022 (516B)", "3 TLV exts (TransferFeeConfig 300bps ACTIVE, MetadataPointer, TokenMetadata)", "75 CRIT (CLI)", "$8.1K total", "UNAVAILABLE / pool excl.", "484979915"],
    ["BERN", "Token-2022 (278B)", "1 TLV ext (Epoch-aware TransferFeeConfig 269bps ACTIVE since epoch 698)", "49 ELEV (CLI)", "$234.4K total", "UNAVAILABLE (fail-closed)", "484979858"],
    ["RAY", "SPL Token (82B)", "None (classic SPL)", "23 MOD (CLI)", "$11.52M total", "UNAVAILABLE (owner dedup)", "484979868"],
    ["BONK", "SPL Token (82B)", "None (classic SPL)", "23 MOD (CLI)", "$615.2K total", "UNAVAILABLE (0% funder cov.)", "484979888"]
  ];
  $("casebookBody").replaceChildren(...rows.map((r) => h("tr", null, ...r.map((c) => h("td", null, c)))));
  const cmp = [
    ["Raw Token-2022 TLV Decode (Configured vs Active)", "✓ Full Browser + CLI", "Partial", "Partial", "—", "—"],
    ["Wallet-Cluster Collapse + SVG Graph", "✓ Owner-Deduped Live SVG", "Limited", "Limited", "CLI CSV only", "—"],
    ["Pre-Sign Tx Firewall (8 Checks + Replay Suite)", "✓ Browser + CLI + MCP", "—", "—", "—", "—"],
    ["5-State Missing-Data Honesty (Fail-Closed)", "✓ Explicit Unavailable", "Single score", "Single score", "Partial", "Partial"],
    ["8-Tool Compact AI Agent MCP + Advisory Policy", "✓ 0 npm deps", "—", "API / MCP", "2-tool MCP", "—"]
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
  const msg = `SolScope v1.3.0 Audit: ${r.symbol} (${r.mint})\nRisk Estimate: ${r.riskScore}/100 | Advisory: ${r.guardDecision} | Std: ${r.mintInfo.standard} (${r.mintInfo.extensions.length} TLV exts)\nClusters: ${r.walletClusters.verdict} (${r.walletClusters.analyzedWalletCount} owners)`;
  try { await navigator.clipboard.writeText(msg); $("copyTokenSummaryBtn").textContent = "Copied Alert!"; setTimeout(() => { $("copyTokenSummaryBtn").textContent = "Copy Telegram/Discord Alert"; }, 1200); } catch {}
});
$("copyTokenJsonBtn").addEventListener("click", async () => {
  if (!lastTokenReport) return;
  try { await navigator.clipboard.writeText(JSON.stringify(lastTokenReport, null, 2)); $("copyTokenJsonBtn").textContent = "Copied JSON!"; setTimeout(() => { $("copyTokenJsonBtn").textContent = "Copy JSON Report"; }, 1200); } catch {}
});

function wireTxPreset(btnId, key) {
  $(btnId)?.addEventListener("click", () => { $("txInput").value = TX_PRESETS[key]; analyzeTxInput(); });
}
wireTxPreset("txPresetDrainerBtn", "drainer");
wireTxPreset("txPresetV0Btn", "v0Approve");
wireTxPreset("txPresetCloseBtn", "closeSweep");
wireTxPreset("txPresetCreateBtn", "createDrain");
wireTxPreset("txPresetStakeBtn", "stakeHijack");
wireTxPreset("txPresetUnknownBtn", "unknownOutflow");
wireTxPreset("txPresetBadBtn", "malformed");
wireTxPreset("txPresetSafeBtn", "safe");
$("analyzeTxBtn").addEventListener("click", analyzeTxInput);
$("runReplaySuiteBtn")?.addEventListener("click", runJudgeReplaySuite);
$("clearReplayLogBtn")?.addEventListener("click", () => { $("txReplayCard").classList.add("hidden"); $("txReplayBody").replaceChildren(); });

function loadCsvSample() {
  $("csvSignalsInput").value = "token,timestamp,wallets,return_1h_pct,return_24h_pct\nSCAM_CABAL_MINT,2026-12-20T10:00:00Z,W1;W2;W3;W4;W5,-19.4,-68.2\nORGANIC_GEM_MINT,2026-12-21T14:00:00Z,W8;W9,+14.8,+31.5";
  $("csvTradesInput").value = "wallet,token,timestamp,funder\nW1,T1,2026-12-01T00:00:00Z,F_CABAL\nW2,T1,2026-12-01T00:00:40Z,F_CABAL\nW3,T1,2026-12-01T00:01:10Z,F_ALT\nW4,T1,2026-12-01T00:01:20Z,F_ALT\nW5,T1,2026-12-01T00:01:30Z,F_CABAL\nW1,T2,2026-12-02T00:00:00Z,F_CABAL\nW2,T2,2026-12-02T00:00:30Z,F_CABAL\nW3,T2,2026-12-02T00:00:50Z,F_ALT\nW4,T2,2026-12-02T00:01:00Z,F_ALT\nW5,T2,2026-12-02T00:01:15Z,F_CABAL\nW8,T3,2026-12-03T00:00:00Z,F_IND1\nW9,T4,2026-12-04T00:00:00Z,F_IND2";
  runCsvAudit();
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

if ((qTab || qMintRaw) && window.innerWidth <= 640) {
  setTimeout(() => { document.querySelector(".main-tabs")?.scrollIntoView({ behavior: "auto", block: "start" }); }, 60);
}

$("txInput").value = TX_PRESETS.drainer;

// --- Interactive Build & Break Tx Sandbox (v1.3.0 — Real Solana Legacy Wire Serializer) ---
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
  const isMax = /^max$/i.test(String(amountStr || "").trim());
  const numVal = Number(amountStr);
  const lamports = isMax ? 10_000_000_000n : BigInt(Math.max(0, Math.round((Number.isFinite(numVal) ? numVal : 0.01) * 1e9)));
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
    await analyzeTxInput();
    const rep = analyzeRawBase64Browser(b64);
    sandboxRunCount++;
    const rules = rep.findings.map((f) => f.id).join(", ") || "NONE";
    sandboxChainHead = (await sha256Hex(`${sandboxChainHead}|${sandboxRunCount}|${act}|${amt}|${rep.verdict}|${rules}`)).slice(0, 24);
    outEl.textContent = `Rebuilt real Legacy wire (${rep.source}) → ${rep.verdict === "SAFE" ? "NO_DRAINER_HIT" : rep.verdict} (${rep.score}/100, allowSign=${rep.allowSign}, rules=${rules}) · SHA-256 Chain #${sandboxRunCount}: ${sandboxChainHead}`;
    outEl.className = `status-banner ${rep.allowSign ? "" : "err"}`;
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
$("sbSimulateBtn")?.addEventListener("click", async () => {
  const outEl = $("sbSimOutput");
  const b64 = $("txInput").value.trim();
  if (!b64) return;
  outEl.textContent = "Dry-running simulateTransaction (sigVerify=false, zero broadcast) on Solana mainnet RPC...";
  outEl.className = "status-banner";
  try {
    const res = await rpcCall("simulateTransaction", [b64, { encoding: "base64", sigVerify: false, replaceRecentBlockhash: true }]);
    const v = res?.value || {};
    if (v.err) {
      outEl.textContent = `Mainnet RPC simulateTransaction [DRN-008 fail-closed]: err=${JSON.stringify(v.err)} · unitsConsumed=${v.unitsConsumed ?? 0} (never rewritten as SAFE).`;
      outEl.className = "status-banner err";
    } else {
      outEl.textContent = `Mainnet RPC simulateTransaction OK · unitsConsumed=${v.unitsConsumed ?? 0} · logs=${(v.logs || []).length} line(s) (dry-run only; never broadcast).`;
      outEl.className = "status-banner";
    }
  } catch (err) {
    outEl.textContent = `Simulation unavailable (fail-closed): ${err.message}`;
    outEl.className = "status-banner err";
  }
});
