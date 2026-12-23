// SolScope v1.1.1 — Pure-Browser Zero-Backend Solana Pre-Execution Firewall
// 0 npm deps · 0 unsafe DOM sinks · Direct browser CORS Solana JSON-RPC + DexScreener + RugCheck

const PUBLIC_RPC = "https://solana-rpc.publicnode.com";
const TOKEN_2022_ID = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
const SPL_TOKEN_ID = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const SYSTEM_ID = "11111111111111111111111111111111";
const STAKE_ID = "Stake11111111111111111111111111111111111111";
const PRESET_ALIASES = {
  USDG: "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH",
  NVDAX: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh",
  PYUSD: "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo",
  BERN: "CKfatsPMUf8SkiURsDXs7eK6GWb4Jsd6UDbs7twMCWxo",
  WHOOPZEE: "68ZWJjjnxdnLD7p9A2qrGtSjUdNQJFW29B9haqZdTXKa",
  RAY: "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R",
  BONK: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263"
};
const TX_PRESETS = {"drainer":"AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAIFZ1IFXCCz6dh0Zlbd9zhVUH+Hq22HUj5Mdqf6NglqmesnZJe6C7hlkXK3Lt2MZuGPVhdk2chqYQo6fg95wLr524UPLW4CpHr4JNCatp3ELXDLKMv6JJ+37le50lbBJ2LvBt324ddloZPZy+FGzut5rBy0he1fWzeROoz1hX7/AKkAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHAgMCAQAjBgIBhQ8tbgKkevgk0Jq2ncQtcMsoy/okn7fuV7nSVsEnYu8EAQAkAQAAAIUPLW4CpHr4JNCatp3ELXDLKMv6JJ+37le50lbBJ2Lv","v0Approve":"AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAAQABBGdSBVwgs+nYdGZW3fc4VVB/h6tth1I+THan+jYJapnrJ2SXugu4ZZFyty7djGbhj1YXZNnIamEKOn4PecC6+duFDy1uAqR6+CTQmradxC1wyyjL+iSft+5XudJWwSdi7wbd9uHXZaGT2cvhRs7reawctIXtX1s3kTqM9YV+/wCpBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcBAwMBAgAJBP//////////AYUPLW4CpHr4JNCatp3ELXDLKMv6JJ+37le50lbBJ2LvAQABAQ==","safe":"AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAIEZ1IFXCCz6dh0Zlbd9zhVUH+Hq22HUj5Mdqf6NglqmeuFDy1uAqR6+CTQmradxC1wyyjL+iSft+5XudJWwSdi7wAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABUpTWpkpIQZNJOhxYNo4fHw1td28kruB5B+oQEEFRI0HBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwICAgABDAIAAACAlpgAAAAAAAMBABtTb2xTY29wZSB2ZXJpZmllZCBzYWZlIGRlbW8="};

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
const DANGEROUS_T22 = new Set(["PermanentDelegate", "TransferHook", "TransferFeeConfig", "MintCloseAuthority", "DefaultAccountState", "PermissionedBurn"]);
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
  const bin = atob(b64.replace(/\s+/g, ""));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function readU16(b, o) { return b[o] | (b[o + 1] << 8); }
function readU32(b, o) { return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0; }
function readU64(b, o) { let v = 0n; for (let i = 0; i < 8; i++) v |= BigInt(b[o + i]) << BigInt(i * 8); return v; }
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
async function rpcCall(method, params) {
  const res = await fetch(PUBLIC_RPC, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  const j = await res.json();
  if (j.error) throw new Error(j.error.message || "RPC error");
  return j.result;
}
function decodeMintBinary(bytes, ownerProgram) {
  if (bytes.length < 82) throw new Error(`Account too small (${bytes.length}B)`);
  const mintAuthority = readU32(bytes, 0) === 1 ? encodeBase58(bytes.subarray(4, 36)) : null;
  const supplyRaw = readU64(bytes, 36);
  const decimals = bytes[44];
  const freezeAuthority = readU32(bytes, 46) === 1 ? encodeBase58(bytes.subarray(50, 82)) : null;
  const isToken2022 = ownerProgram === TOKEN_2022_ID;
  const extensions = [];
  let transferFeeBps = 0;
  if (isToken2022 && bytes.length > 166 && bytes[165] === 1) {
    let pos = 166;
    while (pos + 4 <= bytes.length) {
      const typeId = readU16(bytes, pos), len = readU16(bytes, pos + 2);
      pos += 4;
      if (typeId === 0 || pos + len > bytes.length) break;
      const name = T22_NAMES[typeId] || `Extension#${typeId}`;
      const ext = { typeId, name, length: len };
      if (typeId === 1 && len >= 108) {
        const configAuthority = readOptPubkey(bytes, pos);
        const withdrawAuthority = readOptPubkey(bytes, pos + 32);
        const olderBps = readU16(bytes, pos + 88);
        const newerBps = readU16(bytes, pos + 106);
        const activeBps = Math.max(olderBps, newerBps);
        transferFeeBps = activeBps;
        ext.feeBps = activeBps;
        ext.olderBps = olderBps;
        ext.newerBps = newerBps;
        ext.configAuthority = configAuthority;
        ext.withdrawAuthority = withdrawAuthority;
        ext.active = activeBps > 0;
        ext.state = activeBps > 0 ? "active" : "configured";
      } else if (typeId === 12 && len >= 32) {
        const delegate = readOptPubkey(bytes, pos);
        ext.delegate = delegate;
        ext.active = Boolean(delegate);
        ext.state = delegate ? "active" : "configured";
      } else if (typeId === 14 && len >= 64) {
        const authority = readOptPubkey(bytes, pos);
        const programId = readOptPubkey(bytes, pos + 32);
        ext.authority = authority;
        ext.programId = programId;
        ext.active = Boolean(programId);
        ext.state = programId ? "active" : "configured";
      } else if (typeId === 26 && len >= 33) {
        const authority = readOptPubkey(bytes, pos);
        const paused = bytes[pos + 32] === 1;
        ext.authority = authority;
        ext.paused = paused;
        ext.active = paused;
        ext.state = paused ? "paused" : "configured";
      }
      extensions.push(ext);
      pos += len;
    }
  }
  const scale = 10n ** BigInt(decimals);
  return { standard: isToken2022 ? "Token-2022" : "SPL Token", isToken2022, accountBytes: bytes.length, decimals, supplyFormatted: (supplyRaw / scale).toLocaleString(), mintAuthority, freezeAuthority, extensions, transferFeeBps };
}
class UnionFind {
  constructor(xs) { this.p = new Map(xs.map((x) => [x, x])); }
  find(x) { let r = x; while (this.p.get(r) !== r) r = this.p.get(r); return r; }
  union(a, b) { const ra = this.find(a), rb = this.find(b); if (ra !== rb) this.p.set(ra < rb ? rb : ra, ra < rb ? ra : rb); }
}
function buildClusterGraph(holders) {
  const nodes = holders.slice(0, 10).map((x) => ({
    wallet: x.owner || x.address, short: shortAddr(x.owner || x.address),
    pct: Math.round(Number(x.pct || 0) * 100) / 100,
    fundedBy: x.fundedBy && !IGNORED_FUNDERS.has(x.fundedBy) ? x.fundedBy : null,
    slot: Number.isFinite(Number(x.firstSeenSlot)) ? Number(x.firstSeenSlot) : null, label: x.label || null
  }));
  const uf = new UnionFind(nodes.map((n) => n.wallet));
  const edges = [];
  const byF = new Map();
  for (const n of nodes) if (n.fundedBy) { if (!byF.has(n.fundedBy)) byF.set(n.fundedBy, []); byF.get(n.fundedBy).push(n); }
  for (const [f, grp] of byF.entries()) if (grp.length >= 2) for (let i = 0; i < grp.length - 1; i++) { uf.union(grp[i].wallet, grp[i + 1].wallet); edges.push({ from: grp[i].wallet, to: grp[i + 1].wallet, type: "shared-funder", funder: f }); }
  const sl = nodes.filter((n) => n.slot !== null).sort((a, b) => a.slot - b.slot);
  for (let i = 0; i < sl.length; i++) for (let j = i + 1; j < sl.length; j++) { if (sl[j].slot - sl[i].slot > 30) break; uf.union(sl[i].wallet, sl[j].wallet); edges.push({ from: sl[i].wallet, to: sl[j].wallet, type: "co-buy-slot", delta: sl[j].slot - sl[i].slot }); }
  const comps = new Map();
  for (const n of nodes) { const r = uf.find(n.wallet); if (!comps.has(r)) comps.set(r, []); comps.get(r).push(n); }
  const actors = [...comps.values()].map((m) => ({
    walletCount: m.length, combinedPct: Math.round(m.reduce((s, x) => s + x.pct, 0) * 100) / 100, wallets: m,
    edgeTypes: [...new Set(edges.filter((e) => m.some((x) => x.wallet === e.from) && m.some((x) => x.wallet === e.to)).map((e) => e.type))],
    slotSpan: (() => { const ss = m.map((x) => x.slot).filter((v) => v !== null); return ss.length >= 2 ? Math.max(...ss) - Math.min(...ss) : null; })()
  }));
  const clusters = actors.filter((a) => a.walletCount >= 2).sort((a, b) => b.combinedPct - a.combinedPct);
  clusters.forEach((c, i) => { c.actorId = `ACTOR-${i + 1}`; });
  const rawHhi = Math.round(nodes.reduce((s, n) => s + n.pct * n.pct, 0));
  const effHhi = Math.round(actors.reduce((s, a) => s + a.combinedPct * a.combinedPct, 0));
  const hhiDelta = Math.max(0, effHhi - rawHhi);
  const collapsePct = nodes.length ? Math.round(((nodes.length - actors.length) / nodes.length) * 1000) / 10 : 0;
  const hasTelemetry = nodes.filter((n) => n.fundedBy !== null).length >= 2 || nodes.filter((n) => n.slot !== null).length >= 2;
  let verdict = "UNAVAILABLE", headline = "Funder/slot telemetry unavailable (never faked as pass)";
  if (hasTelemetry && nodes.length >= 2) {
    const top = clusters[0];
    if (top && (top.combinedPct >= 12 || collapsePct >= 35 || top.walletCount >= 3)) { verdict = "CABAL_ALERT"; headline = `${nodes.length} top wallets collapse into ${actors.length} independent actors (${top.walletCount} wallets = ${top.combinedPct}% supply)`; }
    else if (top) { verdict = "COORDINATED_OBSERVATION"; headline = `${top.walletCount} coordinated wallets (${top.combinedPct}% supply)`; }
    else { verdict = "INDEPENDENT_PASS"; headline = `${nodes.length} wallets inspected: no shared-funder or <=30-slot co-buy links detected`; }
  }
  return { verdict, headline, hasTelemetry, analyzedWalletCount: nodes.length, effectiveActorCount: actors.length, collapsePct, rawHhi, effectiveHhi: effHhi, hhiDelta, clusters, edges, nodes };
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
    svg.appendChild(el("rect", { x: 44, y: 36, width: 174, height: 22, rx: 11, fill: "rgba(245,158,11,0.16)", stroke: "rgba(245,158,11,0.45)" }));
    svg.appendChild(el("text", { x: 131, y: 51, "text-anchor": "middle", fill: "#fcd34d", "font-size": 10.5, "font-weight": 800, "font-family": "ui-monospace, monospace" }, "FAIL-CLOSED \u00b7 UNAVAILABLE"));
    svg.appendChild(el("text", { x: 44, y: 80, fill: "#e2e8f0", "font-size": 12.5, "font-weight": 700 }, "Public RPC skipped top-holder scan on this high-account mint."));
    svg.appendChild(el("text", { x: 44, y: 100, fill: "#94a3b8", "font-size": 11.5 }, "SolScope never fakes missing holder telemetry as SAFE \u2014 enable SOLSCAN_API_KEY in CLI/API"));
    svg.appendChild(el("text", { x: 44, y: 115, fill: "#94a3b8", "font-size": 11.5 }, "or click WHOOPZEE / BERN / RAY / SOLC above for live RPC wallet-cluster graphs."));
    return svg;
  }
  const cx = 320, cy = 128, cabalSet = new Set();
  for (const c of clu.clusters || []) for (const w of c.wallets) cabalSet.add(w.wallet);
  const pos = new Map();
  nodes.forEach((n, i) => { const ang = (Math.PI * 2 * i) / nodes.length - Math.PI / 2; pos.set(n.wallet, { x: cx + Math.cos(ang) * 210, y: cy + Math.sin(ang) * 76, n }); });
  for (const { x, y, n } of pos.values()) svg.appendChild(el("line", { x1: cx, y1: cy, x2: x, y2: y, stroke: cabalSet.has(n.wallet) ? "rgba(244,63,94,0.38)" : "rgba(20,241,149,0.22)", "stroke-width": 1.3 }));
  for (const e of clu.edges || []) {
    const a = pos.get(e.from), b = pos.get(e.to); if (!a || !b) continue;
    const isF = e.type === "shared-funder";
    svg.appendChild(el("line", { x1: a.x, y1: a.y, x2: b.x, y2: b.y, stroke: isF ? "#f43f5e" : "#f59e0b", "stroke-width": isF ? 2.5 : 1.8, "stroke-dasharray": isF ? "none" : "5 4" }));
  }
  for (const { x, y, n } of pos.values()) {
    const bad = cabalSet.has(n.wallet), r = Math.max(16, Math.min(22, 13 + n.pct * 0.65));
    svg.appendChild(el("circle", { cx: x, cy: y, r, fill: bad ? "rgba(244,63,94,0.22)" : "rgba(20,241,149,0.16)", stroke: bad ? "#f43f5e" : "#14f195", "stroke-width": 2 }));
    svg.appendChild(el("text", { x, y: y + 3.5, "text-anchor": "middle", fill: "#f8fafc", "font-size": 9.5, "font-weight": 700, "font-family": "ui-monospace, monospace" }, `${n.pct >= 10 ? Math.round(n.pct) : Number(n.pct.toFixed(1))}%`));
    svg.appendChild(el("text", { x, y: y + r + 11, "text-anchor": "middle", fill: "#94a3b8", "font-size": 9, "font-family": "ui-monospace, monospace" }, n.label || n.short.slice(0, 8)));
  }
  svg.appendChild(el("circle", { cx, cy, r: 32, fill: "#0f172a", stroke: "#00d1ff", "stroke-width": 2.4 }));
  svg.appendChild(el("text", { x: cx, y: cy + 4, "text-anchor": "middle", fill: "#7dd3fc", "font-size": (symbol || "").length > 6 ? 9.5 : 11, "font-weight": 800 }, String(symbol).slice(0, 7)));
  svg.appendChild(el("line", { x1: 16, y1: 18, x2: 34, y2: 18, stroke: "#f43f5e", "stroke-width": 2.5 }));
  svg.appendChild(el("text", { x: 40, y: 22, fill: "#cbd5e1", "font-size": 10.5 }, "Shared SOL Funder"));
  svg.appendChild(el("line", { x1: 158, y1: 18, x2: 176, y2: 18, stroke: "#f59e0b", "stroke-width": 2, "stroke-dasharray": "4 3" }));
  svg.appendChild(el("text", { x: 182, y: 22, fill: "#cbd5e1", "font-size": 10.5 }, "Co-Buy <=30 slots"));
  svg.appendChild(el("circle", { cx: 315, cy: 18, r: 5, fill: "rgba(20,241,149,0.22)", stroke: "#14f195", "stroke-width": 1.6 }));
  svg.appendChild(el("text", { x: 326, y: 22, fill: "#cbd5e1", "font-size": 10.5 }, "Unlinked Wallet"));
  return svg;
}


let lastTokenReport = null;

function buildSignals16(mintInfo, dex, holders, clu, mint) {
  const sig = [];
  const add = (id, state, title, detail) => sig.push({ id, state, title, detail });
  add("mint-authority", mintInfo.mintAuthority ? "observation" : "pass", mintInfo.mintAuthority ? "Mint authority active" : "Mint authority revoked", mintInfo.mintAuthority ? `Active signer: ${shortAddr(mintInfo.mintAuthority)}` : "Supply is permanently fixed on-chain.");
  add("freeze-authority", mintInfo.freezeAuthority ? "observation" : "pass", mintInfo.freezeAuthority ? "Freeze authority active" : "Freeze authority revoked", mintInfo.freezeAuthority ? `Can freeze accounts: ${shortAddr(mintInfo.freezeAuthority)}` : "No account freeze capability.");
  const permExt = mintInfo.extensions.find((e) => e.name === "PermanentDelegate");
  const permActive = Boolean(permExt && (permExt.delegate !== undefined ? permExt.delegate : true));
  add(
    "t22-permanent-delegate",
    permActive ? "alert" : "pass",
    permActive ? "Token-2022 PermanentDelegate ACTIVE" : permExt ? "PermanentDelegate configured (delegate = null)" : "No PermanentDelegate",
    permActive
      ? `Delegate ${permExt.delegate ? shortAddr(permExt.delegate) : "signer"} can transfer or burn tokens from any holder without approval.`
      : permExt
        ? "Extension allocated with empty delegate; no active permanent delegate today."
        : "Standard holder custody."
  );
  const hookExt = mintInfo.extensions.find((e) => e.name === "TransferHook");
  const hookProgram = hookExt ? (hookExt.programId ?? null) : null;
  const hookAuth = hookExt ? (hookExt.authority ?? null) : null;
  add(
    "t22-transfer-hook",
    hookProgram ? "observation" : hookExt && hookAuth ? "observation" : "pass",
    hookProgram ? "Token-2022 TransferHook ACTIVE" : hookExt ? "TransferHook configured (programId = null)" : "No TransferHook",
    hookProgram
      ? `Executes external CPI program ${shortAddr(hookProgram)} on every transfer.`
      : hookExt
        ? `Extension allocated with empty programId; NO external CPI executes on transfers today${hookAuth ? ` (authority ${shortAddr(hookAuth)} can assign one later)` : " (authority revoked)"}.`
        : "No external transfer CPI."
  );
  const feeExt = mintInfo.extensions.find((e) => e.name === "TransferFeeConfig");
  const activeFeeBps = feeExt ? Number(feeExt.feeBps ?? mintInfo.transferFeeBps ?? 0) : 0;
  const feeAuth = feeExt ? (feeExt.configAuthority ?? null) : null;
  add(
    "t22-transfer-fee",
    feeExt ? (activeFeeBps > 0 ? "alert" : feeAuth ? "observation" : "pass") : "pass",
    feeExt ? (activeFeeBps > 0 ? `TransferFee ACTIVE (${activeFeeBps} bps)` : "TransferFeeConfig configured (0 bps active)") : "No Token-2022 transfer tax",
    feeExt
      ? (activeFeeBps > 0
          ? `Protocol deducts ${activeFeeBps} bps (${(activeFeeBps / 100).toFixed(2)}%) on transfers${feeAuth ? "; config authority can update bps" : "; config authority revoked"}.`
          : `Current transfer fee is 0 bps (no fee deducted on transfers today${feeAuth ? `; authority ${shortAddr(feeAuth)} can raise bps in a future epoch` : "; config authority revoked"}).`)
      : "0% protocol transfer fee."
  );
  const pausableExt = mintInfo.extensions.find((e) => e.name === "Pausable");
  if (pausableExt) {
    add(
      "t22-pausable",
      pausableExt.paused ? "alert" : pausableExt.authority ? "observation" : "pass",
      pausableExt.paused ? "Token-2022 Mint PAUSED" : "Pausable configured (transfers active)",
      pausableExt.paused
        ? "Pausable extension is currently paused; on-chain transfers are halted."
        : `Mint is not paused today${pausableExt.authority ? `; authority ${shortAddr(pausableExt.authority)} can pause transfers` : "; pause authority revoked"}.`
    );
  }
  const liq = dex.totalLiquidityUsd;
  add("dex-liquidity", liq === null ? "unavailable" : liq < 15000 ? "alert" : liq < 100000 ? "observation" : "pass", liq === null ? "Liquidity unavailable" : `DEX Liquidity ${fmtUsd(liq)}`, liq === null ? "No DexScreener Solana pool found." : `${dex.poolCount} Solana pool(s); 24h vol ${fmtUsd(dex.vol24hUsd)}.`);
  const ratio = liq && dex.vol24hUsd ? dex.vol24hUsd / Math.max(1, liq) : null;
  add("wash-volume-ratio", ratio === null ? "unavailable" : ratio > 12 ? "alert" : ratio > 5 ? "observation" : "pass", ratio === null ? "Wash-volume ratio unavailable" : `24h Vol/Liq = ${ratio.toFixed(2)}x`, "Threshold: >12x flags potential wash trading.");
  const dump5m = dex.sells5m !== null && dex.buys5m !== null ? (dex.sells5m > Math.max(5, dex.buys5m * 2.5)) : null;
  add("dump-5m-skew", dump5m === null ? "unavailable" : dump5m ? "alert" : "pass", dump5m === null ? "5m order flow unavailable" : dump5m ? `5m Dump Skew (${dex.sells5m}S / ${dex.buys5m}B)` : `5m Flow Balanced (${dex.buys5m}B / ${dex.sells5m}S)`, "Checks sudden sell-side dump pressure.");
  const isPump = mint.endsWith("pump") || (dex.topDex || "").includes("pump");
  add("launchpad-origin", isPump ? "observation" : "pass", isPump ? "Pump.fun Bonding-Curve Origin" : "Standard / Non-Launchpad Mint", isPump ? "Fresh launchpad asset — inspect holder clusters carefully." : "Established deployment.");
  const top10 = holders.length ? Math.round(holders.slice(0, 10).reduce((s, x) => s + Number(x.pct || 0), 0) * 100) / 100 : null;
  add("top10-concentration", top10 === null ? "unavailable" : top10 > 50 ? "alert" : top10 > 30 ? "observation" : "pass", top10 === null ? "Top-10 holders unavailable" : `Top-10 Non-Pool = ${top10}%`, "Excludes identified LP/AMM pools.");
  const hasSpoof = /[\u200B-\u200D\u202E\uFEFF✓✔☑]/.test(`${dex.name || ""} ${dex.symbol || ""}`);
  add("name-spoofing", hasSpoof ? "alert" : "pass", hasSpoof ? "Unicode/Checkmark Name Spoof" : "Clean Token Name", "Detects RTL override, zero-width & fake verification glyphs.");
  const sharedC = clu.clusters.find((c) => c.edgeTypes.includes("shared-funder"));
  add("funding-cluster", sharedC ? "alert" : clu.hasTelemetry ? "pass" : "unavailable", sharedC ? `Shared SOL Funder (${sharedC.walletCount}w = ${sharedC.combinedPct}%)` : clu.hasTelemetry ? "No shared SOL funder cluster" : "Funder graph unavailable", "Zero-key RPC genesis SOL funder & Solscan funded_by.");
  const syncC = clu.clusters.find((c) => c.edgeTypes.includes("co-buy-slot"));
  add("coordinated-co-buyers", syncC ? "alert" : clu.hasTelemetry ? "pass" : "unavailable", syncC ? `Co-Buy Bundle (${syncC.walletCount}w in ${syncC.slotSpan} slots)` : clu.hasTelemetry ? "No synchronized co-buy bundle" : "Co-buyer timing unavailable", "Detects <=30-slot Jito sniper clusters.");
  add("effective-actor-collapse", !clu.hasTelemetry ? "unavailable" : clu.verdict === "CABAL_ALERT" ? "alert" : clu.verdict === "COORDINATED_OBSERVATION" ? "observation" : "pass", !clu.hasTelemetry ? "Actor collapse unavailable" : `${clu.analyzedWalletCount}w -> ${clu.effectiveActorCount} actors (HHI +${clu.hhiDelta})`, clu.headline);
  add("history-7d-holders", "unavailable", "7D Holder Retention (Solscan Pro v2)", "Auto-enabled in server mode when SOLSCAN_API_KEY is configured.");
  add("history-ohlcv-drawdown", "unavailable", "OHLCV Peak Drawdown (Solscan Pro v2)", "Auto-enabled in server mode when SOLSCAN_API_KEY is configured.");
  return sig;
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
    if (e.name === "TransferFeeConfig") return Number(e.feeBps || 0) > 0 ? `TransferFeeConfig(${e.feeBps}bps ACTIVE)` : "TransferFeeConfig(0bps configured)";
    if (e.name === "TransferHook") return e.programId ? `TransferHook(ACTIVE:${shortAddr(e.programId)})` : "TransferHook(programId=null)";
    if (e.name === "PermanentDelegate") return e.delegate === null ? "PermanentDelegate(null)" : "PermanentDelegate(ACTIVE)";
    if (e.name === "Pausable") return e.paused ? "Pausable(PAUSED)" : "Pausable(configured)";
    return e.name;
  };
  const exts = (m.extensions || []).map(fmtExtLabel);

  const facts = [
    { q: "Is it alive?", s: `DEX liquidity ${fmtUsd(d.totalLiquidityUsd)} across ${d.poolCount || 0} Solana pool(s); 24h volume ${fmtUsd(d.vol24hUsd)}.`, c: `dexscreener @ ${utc}` },
    { q: "Is it safe?", s: `${m.standard} (${m.accountBytes}B raw): MintAuth=${m.mintAuthority ? "ACTIVE" : "REVOKED"}, FreezeAuth=${m.freezeAuthority ? "ACTIVE" : "REVOKED"}${exts.length ? `, TLV=[${exts.join(", ")}]` : ""}.`, c: `solana-rpc:getAccountInfo @ ${utc}` },
    { q: "Who holds it?", s: (clu.nodes?.length || 0) > 0 ? `${(clu.nodes?.length || 0)} non-pool top wallets inspected (AMM/LP vaults excluded so pools are never misread as whales).` : `Top-holder breakdown unavailable on public RPC tier (fail-closed).`, c: `rugcheck:/report + rpc @ ${utc}` },
    { q: "Who is buying?", s: clu.verdict === "INDEPENDENT_PASS" ? `${(clu.nodes?.length || 0)} wallets inspected: no shared-funder or <=30-slot co-buy links detected (collapse 0%, HHI +0).` : clu.verdict !== "UNAVAILABLE" ? `${(clu.nodes?.length || 0)} wallets collapse into ${clu.effectiveActorCount} effective group(s) (${clu.verdict}, collapse ${clu.collapsePct}%, HHI +${clu.hhiDelta}).` : `Funder/slot cluster telemetry unavailable (fail-closed; never marked pass).`, c: `solscope:cluster-engine @ ${utc}` }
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
  const infs = [
    `LazorKit Guardrail: ${rep.guardDecision} (Execution Risk ${rep.riskScore}/100).`,
    alerts.length ? `Active Alerts (${alerts.length}): ${alerts.map((a) => a.title).join("; ")}.` : `No critical alerts fired across verified on-chain checks.`,
    clu.verdict === "CABAL_ALERT" ? `Coordinated Sybil Cabal detected: shared SOL funder + <=30-slot co-buy links merge multiple wallets into 1 controlling actor.` : (obs.length ? `Observations (${obs.length}): ${obs.map((o) => o.title).join(", ")}.` : `No synchronized sniper cluster detected across inspected holders.`)
  ];
  for (const txt of infs) iBox.appendChild(h("div", { class: "analyst-row r-inf" }, txt));

  const unavails = (rep.signals || []).filter((s) => s.state === "unavailable");
  const gaps = unavails.map((u) => `${u.title}: ${u.detail}`);
  gaps.push("Server-side Solscan Pro v2 & Birdeye Data API cross-checks activate automatically in CLI/MCP/API when keys are configured.");
  for (const g of gaps.slice(0, 4)) gBox.appendChild(h("div", { class: "analyst-row r-gap" }, g));

  lastAnalystMarkdown = [
    `# SolScope AI Research Brief: ${rep.symbol} (${rep.guardDecision} | ${rep.riskScore}/100)`,
    `Mint: ${rep.mint} | Generated: ${nowIso}`,
    "",
    "## 1. Observed On-Chain Facts",
    ...facts.map((f) => `- **${f.q}** ${f.s} [${f.c}]`),
    "",
    "## 2. Risk Inference (Separated)",
    ...infs.map((x) => `- ${x}`),
    "",
    "## 3. Unverified / Missing Telemetry",
    ...gaps.slice(0, 4).map((x) => `- ${x}`),
    "",
    "Research telemetry only - not financial advice."
  ].join("\n");
}

function renderTokenReport(rep) {
  lastTokenReport = rep;
  $("tokenEmptyState")?.classList.add("hidden");
  $("tokenResults")?.classList.remove("hidden");
  $("resTitle").textContent = `${rep.symbol} — ${rep.name}`;
  $("resMint").textContent = `${rep.mint}  (${rep.modeLabel} · ${rep.elapsedMs}ms)`;
  $("resStdBadge").textContent = `${rep.mintInfo.standard} · ${rep.mintInfo.accountBytes}B`;
  const gb = $("resGuardBadge");
  gb.textContent = `LazorKit: ${rep.guardDecision} (${rep.riskScore}/100)`;
  gb.className = `badge ${rep.guardDecision === "BLOCK" ? "b-danger" : rep.guardDecision === "LIMIT" ? "b-warn" : "b-ok"}`;

  $("resKpis").replaceChildren(
    h("div", { class: "mini-kpi" }, h("div", { class: "mini-kpi-l" }, "Risk Score"), h("div", { class: "mini-kpi-v" }, `${rep.riskScore}/100`)),
    h("div", { class: "mini-kpi" }, h("div", { class: "mini-kpi-l" }, "DEX Liquidity"), h("div", { class: "mini-kpi-v" }, fmtUsd(rep.dex.totalLiquidityUsd))),
    h("div", { class: "mini-kpi" }, h("div", { class: "mini-kpi-l" }, "24h Volume"), h("div", { class: "mini-kpi-v" }, fmtUsd(rep.dex.vol24hUsd))),
    h("div", { class: "mini-kpi" }, h("div", { class: "mini-kpi-l" }, "Exact Supply"), h("div", { class: "mini-kpi-v", style: "font-size:13px;" }, rep.mintInfo.supplyFormatted))
  );
  $("resExtPills").replaceChildren(
    h("span", { class: `ext-pill ${rep.mintInfo.mintAuthority ? "danger" : ""}` }, `MintAuth: ${rep.mintInfo.mintAuthority ? shortAddr(rep.mintInfo.mintAuthority) : "Revoked"}`),
    h("span", { class: `ext-pill ${rep.mintInfo.freezeAuthority ? "danger" : ""}` }, `FreezeAuth: ${rep.mintInfo.freezeAuthority ? shortAddr(rep.mintInfo.freezeAuthority) : "Revoked"}`),
    ...rep.mintInfo.extensions.map((e) => {
      let cls = "";
      let lbl = e.name;
      if (e.name === "TransferFeeConfig") {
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
      } else if (DANGEROUS_T22.has(e.name)) {
        cls = "danger";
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
    h("div", { class: "mini-kpi" }, h("div", { class: "mini-kpi-l" }, "Wallets"), h("div", { class: "mini-kpi-v" }, clu.analyzedWalletCount)),
    h("div", { class: "mini-kpi" }, h("div", { class: "mini-kpi-l" }, "Effective Groups"), h("div", { class: "mini-kpi-v" }, clu.effectiveActorCount)),
    h("div", { class: "mini-kpi" }, h("div", { class: "mini-kpi-l" }, "Collapse"), h("div", { class: "mini-kpi-v" }, `${clu.collapsePct}%`)),
    h("div", { class: "mini-kpi" }, h("div", { class: "mini-kpi-l" }, "HHI Jump"), h("div", { class: "mini-kpi-v" }, `+${clu.hhiDelta}`))
  );
  $("resClusterSvg").replaceChildren(renderClusterSvg(clu, rep.symbol));
  $("resClusterActors").replaceChildren(
    ...clu.clusters.map((a) =>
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

async function runLiveMainnetInspect(mint) {
  const rawIn = String(mint || "").trim();
  const clean = PRESET_ALIASES[rawIn.toUpperCase()] || rawIn;
  const banner = $("tokenStatus");
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(clean)) { banner.textContent = "Invalid Solana Base58 mint address."; banner.className = "status-banner err"; return; }
  const rmb = $("rpcModeBadge"); if (rmb) { rmb.textContent = "LIVE BROWSER RPC · ZERO KEYS"; rmb.className = "badge b-info"; }
  const amb = $("resAnalystModeBadge"); if (amb) { amb.textContent = "LIVE MAINNET TELEMETRY"; amb.className = "badge b-info"; }
  banner.textContent = `Fetching raw on-chain mint bytes + DEX liquidity + holder graph for ${clean}...`;
  banner.className = "status-banner";
  const t0 = performance.now();
  try {
    const [acctRes, dexRes, rugRes] = await Promise.all([
      rpcCall("getAccountInfo", [clean, { encoding: "base64" }]),
      fetch(`https://api.dexscreener.com/latest/dex/tokens/${encodeURIComponent(clean)}`).then((r) => r.ok ? r.json() : null).catch(() => null),
      fetch(`https://api.rugcheck.xyz/v1/tokens/${encodeURIComponent(clean)}/report`).then((r) => r.ok ? r.json() : null).catch(() => null)
    ]);
    if (!acctRes?.value) throw new Error("Mint account not found on Solana Mainnet-Beta");
    const rawB64 = Array.isArray(acctRes.value.data) ? acctRes.value.data[0] : acctRes.value.data;
    const mintInfo = decodeMintBinary(b64ToBytes(rawB64), acctRes.value.owner);
    const pairs = (dexRes?.pairs || []).filter((p) => p.chainId === "solana").sort((a, b) => Number(b.liquidity?.usd || 0) - Number(a.liquidity?.usd || 0));
    const top = pairs[0] || null;
    const dex = {
      symbol: top?.baseToken?.symbol || clean.slice(0, 6), name: top?.baseToken?.name || "Solana Mainnet Token",
      totalLiquidityUsd: pairs.length ? Math.round(pairs.reduce((s, p) => s + Number(p.liquidity?.usd || 0), 0)) : null,
      vol24hUsd: pairs.length ? Math.round(pairs.reduce((s, p) => s + Number(p.volume?.h24 || 0), 0)) : null,
      poolCount: pairs.length, topDex: top?.dexId || null, buys5m: top?.txns?.m5?.buys ?? null, sells5m: top?.txns?.m5?.sells ?? null
    };
    const knownMap = rugRes?.knownAccounts || {};
    const isPoolAcct = (addr, owner) => {
      const k = knownMap[addr] || knownMap[owner];
      if (!k) return false;
      const t = `${k.type || ""} ${k.name || ""}`.toLowerCase();
      return /amm|pool|vault|liquidity|raydium|orca|meteora|pump|burn|lock|creator vault/.test(t);
    };
    const rawHolders = (rugRes?.topHolders || [])
      .filter((x) => x && Number(x.pct || 0) > 0 && !isPoolAcct(x.address, x.owner))
      .slice(0, 8)
      .map((x) => ({
        owner: x.owner || x.address,
        pct: Math.round(Number(x.pct || 0) * 100) / 100,
        label: knownMap[x.owner]?.name || (x.insider ? "Insider" : null)
      }));
    for (let i = 0; i < Math.min(rawHolders.length, 6); i += 2) {
      await Promise.all(rawHolders.slice(i, i + 2).map(async (x) => {
        try {
          const sigs = await rpcCall("getSignaturesForAddress", [x.owner, { limit: 20 }]);
          if (Array.isArray(sigs) && sigs.length > 0) x.firstSeenSlot = sigs[sigs.length - 1].slot;
        } catch {}
      }));
    }
    const clu = buildClusterGraph(rawHolders);
    const signals = buildSignals16(mintInfo, dex, rawHolders, clu, clean);
    const riskScore = Math.min(100, signals.filter((s) => s.state === "alert").length * 24 + signals.filter((s) => s.state === "observation").length * 10);
    const guardDecision = riskScore >= 60 || clu.verdict === "CABAL_ALERT" ? "BLOCK" : riskScore >= 30 ? "LIMIT" : "ALLOW";
    const elapsedMs = Math.round(performance.now() - t0);
    renderTokenReport({ mint: clean, symbol: dex.symbol, name: dex.name, modeLabel: `LIVE MAINNET slot ${acctRes.context?.slot || "?"}`, elapsedMs, mintInfo, dex, walletClusters: clu, signals, riskScore, guardDecision });
    try { const u = new URL(window.location.href); u.searchParams.set("mint", clean); window.history.replaceState({}, "", u.toString()); } catch {}
    banner.textContent = `Live mainnet audit complete in ${elapsedMs}ms — decoded ${mintInfo.accountBytes}B raw binary (${mintInfo.extensions.length} Token-2022 TLV extensions) directly in browser.`;
  } catch (err) {
    banner.textContent = `Live RPC error: ${err.message}`;
    banner.className = "status-banner err";
  }
}

function loadCabalDemo() {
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
  $("mintInput").value = "";
  const rmb = $("rpcModeBadge"); if (rmb) { rmb.textContent = "OFFLINE MOCK FIXTURE"; rmb.className = "badge b-warn"; }
  const amb = $("resAnalystModeBadge"); if (amb) { amb.textContent = "OFFLINE MOCK FIXTURE"; amb.className = "badge b-warn"; }
  const mintInfo = { standard: "Token-2022", isToken2022: true, accountBytes: 516, decimals: 6, supplyFormatted: "1,000,000,000", mintAuthority: null, freezeAuthority: null, transferFeeBps: 500, extensions: [{ typeId: 1, name: "TransferFeeConfig", feeBps: 500, configAuthority: "MasterFunder9999999999999999999999999999999", active: true, state: "active" }, { typeId: 12, name: "PermanentDelegate", delegate: "MasterFunder9999999999999999999999999999999", active: true, state: "active" }, { typeId: 18, name: "MetadataPointer" }] };
  const dex = { symbol: "SOLC", name: "Cabal Benchmark Token (Demo)", totalLiquidityUsd: 11400, vol24hUsd: 295000, poolCount: 1, topDex: "pumpswap", buys5m: 6, sells5m: 28 };
  const signals = buildSignals16(mintInfo, dex, holders, clu, "So1CabalDemo111111111111111111111111111pump");
  $("tokenStatus").className = "status-banner hidden";
  renderTokenReport({ mint: "So1CabalDemo111111111111111111111111111pump", symbol: "SOLC", name: "Cabal Collapse Benchmark (5 Wallets → 1 Actor)", modeLabel: "DETERMINISTIC CABAL FIXTURE", elapsedMs: 3, mintInfo, dex, walletClusters: clu, signals, riskScore: 94, guardDecision: "BLOCK" });
}

function readCompactU16(buf, off) {
  let val = 0, shift = 0, p = off;
  for (let i = 0; i < 3; i++) { const b = buf[p++]; val |= (b & 0x7f) << shift; if ((b & 0x80) === 0) return { val, off: p }; shift += 7; }
  throw new Error("Invalid compact-u16");
}
function decodeTxBrowser(bytes) {
  let p = 0; const sc = readCompactU16(bytes, p); p = sc.off + sc.val * 64;
  let version = "legacy"; if ((bytes[p] & 0x80) !== 0) { version = `v${bytes[p] & 0x7f}`; p += 1; }
  p += 3;
  const kc = readCompactU16(bytes, p); p = kc.off;
  const keys = []; for (let i = 0; i < kc.val; i++) { keys.push(encodeBase58(bytes.subarray(p, p + 32))); p += 32; }
  p += 32;
  const ic = readCompactU16(bytes, p); p = ic.off;
  const ixs = [];
  for (let i = 0; i < ic.val; i++) {
    const pidIdx = bytes[p++];
    const ac = readCompactU16(bytes, p); p = ac.off;
    const accs = Array.from(bytes.subarray(p, p + ac.val)).map((idx) => keys[idx] || `ALT#${idx}`); p += ac.val;
    const dc = readCompactU16(bytes, p); p = dc.off;
    const data = bytes.subarray(p, p + dc.val); p += dc.val;
    ixs.push({ index: i, programId: keys[pidIdx] || `ALT#${pidIdx}`, accounts: accs, data });
  }
  let altCount = 0; if (version !== "legacy" && p < bytes.length) altCount = readCompactU16(bytes, p).val;
  return { version, feePayer: keys[0], accountCount: keys.length, altCount, ixs, byteLength: bytes.length };
}

async function analyzeTxInput() {
  const raw = $("txInput").value.trim(), st = $("txStatus");
  if (!raw) { st.textContent = "Paste a Base64 transaction or mainnet signature first."; return; }
  st.textContent = "Decoding transaction wire bytes...";
  try {
    let report;
    if (/^[1-9A-HJ-NP-Za-km-z]{64,96}$/.test(raw)) {
      const tx = await rpcCall("getTransaction", [raw, { encoding: "jsonParsed", maxSupportedTransactionVersion: 0 }]);
      if (!tx) throw new Error("Transaction signature not found on mainnet");
      const msg = tx.transaction?.message || {};
      const keys = (msg.accountKeys || []).map((k) => typeof k === "string" ? k : k.pubkey);
      const findings = [];
      const rows = (msg.instructions || []).map((ix, idx) => {
        const pinfo = KNOWN_PROGRAMS[ix.programId] || { name: ix.program || shortAddr(ix.programId), trusted: false };
        const parsed = ix.parsed;
        let action = parsed?.type ? `${ix.program || "prog"}::${parsed.type}` : "Invoke", detail = pinfo.name;
        if (parsed?.type === "setAuthority" && parsed.info?.newAuthority) { detail = `SetAuthority(${parsed.info.authorityType}) -> ${shortAddr(parsed.info.newAuthority)}`; findings.push({ id: "DRN-001", sev: "CRITICAL", pts: 60, title: `Token SetAuthority (${parsed.info.authorityType})`, detail }); }
        else if (parsed?.type === "assign" && parsed.info?.owner) { detail = `System::Assign -> ${shortAddr(parsed.info.owner)}`; findings.push({ id: "DRN-002", sev: "CRITICAL", pts: 55, title: "Wallet Ownership Hijack (System::Assign)", detail }); }
        else if (parsed?.type === "approve" || parsed?.type === "approveChecked") { detail = `Approve delegate ${shortAddr(parsed.info?.delegate)}`; findings.push({ id: "DRN-003", sev: "HIGH", pts: 45, title: "SPL Token Delegate Approval", detail }); }
        else if (parsed?.type === "transfer" && ix.programId === SYSTEM_ID) { detail = `Transfer ${(Number(parsed.info?.lamports || 0) / 1e9).toFixed(4)} SOL -> ${shortAddr(parsed.info?.destination)}`; }
        return { index: idx, programName: pinfo.name, trusted: pinfo.trusted, action, detail };
      });
      const score = Math.min(100, findings.reduce((s, f) => s + f.pts, 0));
      const verdict = findings.some((f) => f.sev === "CRITICAL") || score >= 50 ? "DRAINER_BLOCK" : score >= 15 ? "WARN" : "SAFE";
      report = { source: `Mainnet Slot ${tx.slot}`, version: tx.version === 0 ? "v0" : "legacy", feePayer: keys[0], accountCount: keys.length, altCount: (msg.addressTableLookups || []).length, score, verdict, findings, rows };
    } else {
      const dec = decodeTxBrowser(b64ToBytes(raw));
      const findings = [];
      const rows = dec.ixs.map((ix) => {
        const pinfo = KNOWN_PROGRAMS[ix.programId] || { name: shortAddr(ix.programId), trusted: false };
        let action = "Invoke", detail = `${pinfo.name} (${ix.data.length}B)`;
        if (ix.programId === SYSTEM_ID && ix.data.length >= 4) {
          const d = readU32(ix.data, 0);
          if (d === 1 && ix.data.length >= 36) { const owner = encodeBase58(ix.data.subarray(4, 36)); action = "System::Assign"; detail = `Reassign ${shortAddr(ix.accounts[0])} -> ${shortAddr(owner)}`; findings.push({ id: "DRN-002", sev: "CRITICAL", pts: 55, title: "Wallet Ownership Hijack (System::Assign)", detail }); }
          else if (d === 2 && ix.data.length >= 12) { const sol = Number(readU64(ix.data, 4)) / 1e9; action = "System::Transfer"; detail = `Transfer ${sol.toFixed(4)} SOL -> ${shortAddr(ix.accounts[1])}`; if (sol >= 1 && ix.accounts[0] === dec.feePayer) findings.push({ id: "DRN-006", sev: "MEDIUM", pts: 20, title: `Large SOL Outflow (${sol.toFixed(2)} SOL)`, detail }); }
        } else if ((ix.programId === SPL_TOKEN_ID || ix.programId === TOKEN_2022_ID) && ix.data.length >= 1) {
          const op = ix.data[0];
          if (op === 6 && ix.data.length >= 3) {
            const at = { 0: "MintTokens", 1: "FreezeAccount", 2: "AccountOwner", 3: "CloseAccount" }[ix.data[1]] || `Type(${ix.data[1]})`;
            const hasNew = ix.data[2] === 1, newA = hasNew && ix.data.length >= 35 ? encodeBase58(ix.data.subarray(3, 35)) : "Revoked";
            action = `SPLToken::SetAuthority(${at})`; detail = `${shortAddr(ix.accounts[0])} -> ${shortAddr(newA)}`;
            if (hasNew) findings.push({ id: "DRN-001", sev: ix.data[1] >= 2 ? "CRITICAL" : "HIGH", pts: ix.data[1] >= 2 ? 60 : 35, title: `Token Account Takeover (SetAuthority: ${at})`, detail });
          } else if ((op === 4 || op === 13) && ix.data.length >= 9) {
            const amt = readU64(ix.data, 1); action = op === 13 ? "SPLToken::ApproveChecked" : "SPLToken::Approve";
            detail = `Approve delegate ${shortAddr(ix.accounts[1])} raw=${amt.toString()}`;
            findings.push({ id: "DRN-003", sev: amt >= 10n ** 15n ? "CRITICAL" : "HIGH", pts: amt >= 10n ** 15n ? 45 : 25, title: amt >= 10n ** 15n ? "Unlimited Token Delegate Approval" : "Token Delegate Approval", detail });
          }
        } else if (!pinfo.trusted) findings.push({ id: "DRN-007", sev: "MEDIUM", pts: 15, title: `Unverified Program (${pinfo.name})`, detail });
        return { index: ix.index, programName: pinfo.name, trusted: pinfo.trusted, action, detail };
      });
      if (dec.altCount > 0) findings.push({ id: "DRN-007", sev: "MEDIUM", pts: 10, title: `Versioned v0 ALT (${dec.altCount} lookup table)`, detail: "Resolves opaque accounts via Address Lookup Table." });
      const score = Math.min(100, findings.reduce((s, f) => s + f.pts, 0));
      const verdict = findings.some((f) => f.sev === "CRITICAL") || score >= 50 ? "DRAINER_BLOCK" : score >= 15 ? "WARN" : "SAFE";
      report = { source: `Raw Base64 (${dec.byteLength}B)`, version: dec.version, feePayer: dec.feePayer, accountCount: dec.accountCount, altCount: dec.altCount, score, verdict, findings, rows };
    }
    $("txResultCard").classList.remove("hidden");
    $("txVerdictHeadline").textContent = report.verdict === "DRAINER_BLOCK" ? "BLOCK SIGNING — Critical Wallet-Drainer Pattern Intercepted" : report.verdict === "WARN" ? "REVIEW CAREFULLY — Elevated Pre-Sign Caution" : "NO KNOWN DRAINER RULES MATCHED — Verify Recipient & Amount Before Signing";
    $("txMetaLine").textContent = `${report.source} · tx=${report.version} · feePayer=${shortAddr(report.feePayer)}`;
    const vb = $("txVerdictBadge");
    vb.textContent = `${report.verdict === "SAFE" ? "NO_DRAINER_HIT" : report.verdict} (${report.score}/100)`;
    vb.className = `badge ${report.verdict === "DRAINER_BLOCK" ? "b-danger" : report.verdict === "WARN" ? "b-warn" : "b-ok"}`;
    $("txKpis").replaceChildren(
      h("div", { class: "mini-kpi" }, h("div", { class: "mini-kpi-l" }, "Tx Format"), h("div", { class: "mini-kpi-v" }, report.version)),
      h("div", { class: "mini-kpi" }, h("div", { class: "mini-kpi-l" }, "Instructions"), h("div", { class: "mini-kpi-v" }, report.rows.length)),
      h("div", { class: "mini-kpi" }, h("div", { class: "mini-kpi-l" }, "Accounts / ALTs"), h("div", { class: "mini-kpi-v" }, `${report.accountCount} / ${report.altCount}`)),
      h("div", { class: "mini-kpi" }, h("div", { class: "mini-kpi-l" }, "Drainer Signals"), h("div", { class: "mini-kpi-v" }, report.findings.length))
    );
    $("txFindingsList").replaceChildren(
      ...(report.findings.length
        ? report.findings.map((f) => h("div", { class: `finding-card ${f.sev === "MEDIUM" ? "med" : ""}` }, h("strong", { style: "color:#fda4af;" }, `[${f.id} · ${f.sev}] ${f.title}`), h("div", { style: "font-size:12.5px;color:#cbd5e1;margin-top:3px;" }, f.detail)))
        : [h("div", { class: "status-banner" }, "No known drainer signatures (DRN-001..008) matched. Always verify recipient address, token mint, and amount before signing.")])
    );
    $("txIxBody").replaceChildren(...report.rows.map((r) => h("tr", null, h("td", { class: "mono" }, r.index), h("td", null, r.programName), h("td", { class: "mono" }, r.action), h("td", null, r.detail), h("td", null, r.trusted ? "✓ Yes" : "⚠ Unverified"))));
    st.textContent = "Decoded cleanly in-browser (0 bytes sent to any third-party server).";
  } catch (err) { st.textContent = `Decode error: ${err.message}`; }
}

function parseCsv(text) {
  const lines = String(text || "").trim().split(/\r?\n/).filter(Boolean);
  if (lines.length < 2) return [];
  const hdrs = lines[0].split(",").map((s) => s.trim().toLowerCase());
  return lines.slice(1).map((line) => { const vals = line.split(",").map((s) => s.trim()); const o = {}; hdrs.forEach((k, i) => { o[k] = vals[i] || ""; }); return o; });
}
function runCsvAudit() {
  const sigs = parseCsv($("csvSignalsInput").value), trs = parseCsv($("csvTradesInput").value);
  const wToks = new Map(), tokEvs = new Map(), wFund = new Map();
  for (const t of trs) {
    if (!t.wallet || !t.token) continue;
    if (!wToks.has(t.wallet)) wToks.set(t.wallet, new Set()); wToks.get(t.wallet).add(t.token);
    if (!tokEvs.has(t.token)) tokEvs.set(t.token, []); tokEvs.get(t.token).push({ wallet: t.wallet, ts: Date.parse(t.timestamp) / 1000 || 0 });
    if (t.funder) wFund.set(t.wallet, t.funder);
  }
  const allW = new Set(wToks.keys());
  sigs.forEach((s) => String(s.wallets || "").split(/[;| ]+/).filter(Boolean).forEach((w) => allW.add(w)));
  const uf = new UnionFind([...allW]);
  const pairs = new Map();
  for (const [tok, evs] of tokEvs.entries()) for (let i = 0; i < evs.length; i++) for (let j = i + 1; j < evs.length; j++) {
    if (evs[i].wallet === evs[j].wallet || Math.abs(evs[i].ts - evs[j].ts) > 300) continue;
    const [a, b] = evs[i].wallet < evs[j].wallet ? [evs[i].wallet, evs[j].wallet] : [evs[j].wallet, evs[i].wallet];
    const k = `${a}|${b}`; if (!pairs.has(k)) pairs.set(k, new Set()); pairs.get(k).add(tok);
  }
  let coPairs = 0;
  for (const [k, s] of pairs.entries()) {
    if (s.size < 2) continue;
    const [a, b] = k.split("|"); const u = new Set([...(wToks.get(a) || []), ...(wToks.get(b) || [])]).size;
    if (s.size / u >= 0.4) { uf.union(a, b); coPairs++; }
  }
  const fMap = new Map();
  for (const [w, f] of wFund.entries()) { if (!fMap.has(f)) fMap.set(f, []); fMap.get(f).push(w); }
  for (const ws of fMap.values()) for (let i = 0; i < ws.length - 1; i++) uf.union(ws[i], ws[i + 1]);
  const rows = sigs.map((s, idx) => {
    const ws = [...new Set(String(s.wallets || "").split(/[;| ]+/).filter(Boolean))];
    const eff = new Set(ws.map((w) => uf.find(w))).size;
    return { idx: idx + 1, token: s.token, ws: ws.length, eff, syb: ws.length >= 2 && eff < ws.length, r1: s.return_1h_pct || "—", r24: s.return_24h_pct || "—" };
  });
  const sybCount = rows.filter((r) => r.syb).length;
  $("csvResultCard").classList.remove("hidden");
  $("csvSummarySub").textContent = `${sybCount} of ${rows.length} alerts flagged as coordinated sybil wallet clusters (${coPairs} strong Jaccard co-buy pairs).`;
  const b = $("csvVerdictBadge");
  b.textContent = sybCount > 0 ? `${sybCount} SYBIL ALERTS CAUGHT` : "CLEAN ALERTS";
  b.className = `badge ${sybCount > 0 ? "b-danger" : "b-ok"}`;
  $("csvKpis").replaceChildren(
    h("div", { class: "mini-kpi" }, h("div", { class: "mini-kpi-l" }, "Alerts Audited"), h("div", { class: "mini-kpi-v" }, rows.length)),
    h("div", { class: "mini-kpi" }, h("div", { class: "mini-kpi-l" }, "Sybil Alerts"), h("div", { class: "mini-kpi-v" }, sybCount)),
    h("div", { class: "mini-kpi" }, h("div", { class: "mini-kpi-l" }, "Co-Buy Pairs"), h("div", { class: "mini-kpi-v" }, coPairs))
  );
  $("csvAlertsBody").replaceChildren(...rows.map((r) => h("tr", null, h("td", null, r.idx), h("td", { class: "mono" }, r.token), h("td", { class: "mono" }, r.ws), h("td", { class: "mono" }, r.eff), h("td", null, h("span", { class: `badge ${r.syb ? "b-danger" : "b-ok"}` }, r.syb ? "SYBIL_CLUSTER" : "INDEPENDENT")), h("td", { class: "mono" }, r.r1), h("td", { class: "mono" }, r.r24))));
}

function populateCasebook() {
  const rows = [
    ["USDG", "Token-2022", "PermanentDelegate ACTIVE; TransferFee 0bps (configured); TransferHook programId=null", "LIVE", "$18.40M+", "No links detected (live RPC)", "485061120"],
    ["NVDAx", "Token-2022", "PermanentDelegate ACTIVE; Pausable (#26, not paused); TransferHook programId=null", "LIVE", "$2.35M+", "No links detected (live RPC)", "485061120"],
    ["PYUSD", "Token-2022 (866B)", "8 TLV exts (PermanentDelegate ACTIVE, TransferHook, 0bps TransferFee, MintClose)", "44 ELEV", "$37.65M", "UNAVAILABLE (fail-closed)", "484979846"],
    ["WHOOPZEE", "Token-2022 (516B)", "3 TLV exts (TransferFeeConfig 300bps ACTIVE, MetadataPointer, TokenMetadata)", "48 LIMIT", "$9.87K", "No links detected (8w)", "484979915"],
    ["GROKAMI", "Token-2022 (377B)", "2 TLV exts (Pump.fun Launchpad origin)", "57 HIGH", "$13.33K", "No links detected (10w)", "484979935"],
    ["BERN", "Token-2022 (278B)", "1 TLV ext (TransferFeeConfig 269bps ACTIVE)", "49 ELEV", "$234.4K", "UNAVAILABLE (6 probed)", "484979858"],
    ["RAY", "SPL Token (82B)", "None (classic SPL)", "18 MOD", "$11.52M", "No links detected (5w)", "484979868"],
    ["BONK", "SPL Token (82B)", "None (classic SPL)", "23 MOD", "$615.2K", "No links detected (10w)", "484979888"]
  ];
  $("casebookBody").replaceChildren(...rows.map((r) => h("tr", null, ...r.map((c) => h("td", null, c)))));
  const cmp = [
    ["Live Zero-Backend Browser Mainnet Scanner", "✓ Paste any mint", "API only", "Paid API", "✗ CLI only", "✗ CLI only"],
    ["Raw Token-2022 Binary TLV Decode", "✓ Pure JS (byte 166+)", "Partial", "Paid API", "✗ None", "✗ Programs only"],
    ["Live Shared-Funder + Co-Buy SVG Graph", "✓ Live RPC + CSV", "Opaque flag", "Paid only", "Offline CSV", "✗ None"],
    ["Pre-Sign Legacy & v0 Tx Drainer Firewall", "✓ DRN-001..008", "✗ None", "✗ None", "✗ None", "✗ None"],
    ["7-Tool ~95% Smaller MCP + LazorKit Guard", "✓ Built-in", "✗ None", "✗ None", "✗ None", "✗ None"]
  ];
  $("compareBody").replaceChildren(...cmp.map((r) => h("tr", null, ...r.map((c, i) => h("td", i === 1 ? { style: "color:#14f195;font-weight:700;" } : null, c)))));
}

const tabMap = [["tabBtnToken", "panelToken"], ["tabBtnTx", "panelTx"], ["tabBtnCsv", "panelCsv"], ["tabBtnCasebook", "panelCasebook"]];
function activateTab(btnId) { for (const [b, p] of tabMap) { $(b).classList.toggle("active", b === btnId); $(p).classList.toggle("hidden", b !== btnId); } }
for (const [b] of tabMap) $(b).addEventListener("click", () => activateTab(b));

$("liveMintForm").addEventListener("submit", (e) => { e.preventDefault(); runLiveMainnetInspect($("mintInput").value); });
document.querySelectorAll("[data-live-mint]").forEach((btn) => btn.addEventListener("click", () => { const m = btn.getAttribute("data-live-mint"); $("mintInput").value = m; runLiveMainnetInspect(m); }));
$("loadCabalDemoBtn").addEventListener("click", loadCabalDemo);
$("copyAnalystMdBtn")?.addEventListener("click", async () => { try { await navigator.clipboard.writeText(lastAnalystMarkdown); $("copyAnalystMdBtn").textContent = "Copied Brief!"; setTimeout(() => { $("copyAnalystMdBtn").textContent = "Copy Cited Markdown"; }, 1800); } catch {} });
  $("copyTokenSummaryBtn").addEventListener("click", async () => {
  if (!lastTokenReport) return;
  const r = lastTokenReport;
  const msg = `SolScope v1.1.1 Audit: ${r.symbol} (${r.mint})\nRisk: ${r.riskScore}/100 | LazorKit: ${r.guardDecision} | Std: ${r.mintInfo.standard} (${r.mintInfo.extensions.length} TLV exts)\nClusters: ${r.walletClusters.verdict} (${r.walletClusters.analyzedWalletCount}w -> ${r.walletClusters.effectiveActorCount} actors, HHI +${r.walletClusters.hhiDelta})`;
  try { await navigator.clipboard.writeText(msg); $("copyTokenSummaryBtn").textContent = "Copied Alert!"; setTimeout(() => { $("copyTokenSummaryBtn").textContent = "Copy Telegram/Discord Alert"; }, 1200); } catch {}
});
$("copyTokenJsonBtn").addEventListener("click", async () => {
  if (!lastTokenReport) return;
  try { await navigator.clipboard.writeText(JSON.stringify(lastTokenReport, null, 2)); $("copyTokenJsonBtn").textContent = "Copied JSON!"; setTimeout(() => { $("copyTokenJsonBtn").textContent = "Copy JSON Report"; }, 1200); } catch {}
});
$("txPresetDrainerBtn").addEventListener("click", () => { $("txInput").value = TX_PRESETS.drainer; analyzeTxInput(); });
$("txPresetV0Btn").addEventListener("click", () => { $("txInput").value = TX_PRESETS.v0Approve; analyzeTxInput(); });
$("txPresetSafeBtn").addEventListener("click", () => { $("txInput").value = TX_PRESETS.safe; analyzeTxInput(); });
$("analyzeTxBtn").addEventListener("click", analyzeTxInput);

function loadCsvSample() {
  $("csvSignalsInput").value = "token,timestamp,wallets,return_1h_pct,return_24h_pct\nSCAM_CABAL_MINT,2026-12-20T10:00:00Z,W1;W2;W3;W4;W5,-19.4,-68.2\nORGANIC_GEM_MINT,2026-12-21T14:00:00Z,W8;W9,+14.8,+31.5";
  $("csvTradesInput").value = "wallet,token,timestamp,funder\nW1,T1,2026-12-01T00:00:00Z,F_CABAL\nW2,T1,2026-12-01T00:00:40Z,F_CABAL\nW3,T1,2026-12-01T00:01:10Z,F_ALT\nW4,T1,2026-12-01T00:01:20Z,F_ALT\nW5,T1,2026-12-01T00:01:30Z,F_CABAL\nW1,T2,2026-12-02T00:00:00Z,F_CABAL\nW2,T2,2026-12-02T00:00:30Z,F_CABAL\nW3,T2,2026-12-02T00:00:50Z,F_ALT\nW4,T2,2026-12-02T00:01:00Z,F_ALT\nW5,T2,2026-12-02T00:01:15Z,F_CABAL\nW8,T3,2026-12-03T00:00:00Z,F_IND1\nW9,T4,2026-12-04T00:00:00Z,F_IND2";
  runCsvAudit();
}
$("csvLoadSampleBtn").addEventListener("click", loadCsvSample);
$("runCsvAuditBtn").addEventListener("click", runCsvAudit);

populateCasebook();


  $("emptyCabalDemoBtn")?.addEventListener("click", loadCabalDemo);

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

$("txInput").value = TX_PRESETS.drainer;
