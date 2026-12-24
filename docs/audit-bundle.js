// SolScope v1.4.0 — Browser audit-bundle + offline partner contract replay engine (classic script).
// Exposes `globalThis.SolScopeBundle`. Mirrors src/canonical.js, src/solscan-client.js normalization,
// src/partner-contracts.js and the seal/verify half of src/audit-bundle.js byte-for-byte, so:
//   - a bundle exported by this page verifies with `node bin/solscope.js bundle --verify <file>`
//   - a bundle produced by the CLI / MCP verifies in this page
// Pure functions only: no DOM access, no network, no API keys (parity-tested in test/v14.test.js via Node vm).
(function (root) {
  "use strict";

  var AUDIT_BUNDLE_SCHEMA = "solscope.audit-bundle.v1";
  var GENESIS_HASH = "0000000000000000000000000000000000000000000000000000000000000000";
  var AUDIT_LAYER_ORDER = ["mintLayer", "clusterLayer", "executionLayer", "partnerLayer", "notConfirmed"];
  var LIQUIDITY_DIVERGENCE_THRESHOLD = 2.2;
  var IGNORED_FUNDERS = {
    "11111111111111111111111111111111": 1,
    "5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9": 1,
    "2ojv9BAiHUrvsm9gxDe7fJSzbNZSJcxZvf8dqmWGHG8S": 1,
    "H8sMJSCQxfKiFTCfDR3DUMLPwcRbM61LGFJ8N4dK3WjS": 1,
    "GJRs4FwHtemZ5ZE9x3FNvJ8TMwitKTh21yxdRPqn7npE": 1,
    "5VCwKtCXgCJ6kit5FybXjvriW3xELsFDhYrPSqtJNmcD": 1,
    "AC5RDfQFmDS1deWZos921JfqscXdByf8BKHs5ACWjtW2": 1,
    "FWznbcNXWQuHTawe9RxvQ2LdCENssh12dsznf4RiouN5": 1,
    "BmFdpraQhkiDQE6SnfG5omcA1VwzqfXrwtNYBwWTymy6": 1
  };

  // ---- SHA-256 + canonical JSON ---------------------------------------------------------------------
  var K = [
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
    var s = String(str);
    var out = [];
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
        var d = s.charCodeAt(i + 1);
        if (d >= 0xdc00 && d <= 0xdfff) { c = 0x10000 + ((c - 0xd800) << 10) + (d - 0xdc00); i++; }
      }
      if (c >= 0xd800 && c <= 0xdfff) c = 0xfffd;
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
      else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
      else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 0x3f), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    }
    return Uint8Array.from(out);
  }
  function sha256Bytes(bytes) {
    var H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    var len = bytes.length;
    var padLen = (((len + 9) + 63) >> 6) << 6;
    var m = new Uint8Array(padLen);
    m.set(bytes);
    m[len] = 0x80;
    var hi = Math.floor(len / 0x20000000);
    var lo = (len << 3) >>> 0;
    m[padLen - 8] = (hi >>> 24) & 255; m[padLen - 7] = (hi >>> 16) & 255; m[padLen - 6] = (hi >>> 8) & 255; m[padLen - 5] = hi & 255;
    m[padLen - 4] = (lo >>> 24) & 255; m[padLen - 3] = (lo >>> 16) & 255; m[padLen - 2] = (lo >>> 8) & 255; m[padLen - 1] = lo & 255;
    var w = new Array(64);
    for (var off = 0; off < padLen; off += 64) {
      var i;
      for (i = 0; i < 16; i++) {
        var j = off + i * 4;
        w[i] = ((m[j] << 24) | (m[j + 1] << 16) | (m[j + 2] << 8) | m[j + 3]) >>> 0;
      }
      for (i = 16; i < 64; i++) {
        var x = w[i - 15], y = w[i - 2];
        var s0 = ((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3);
        var s1 = ((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
      }
      var a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], hh = H[7];
      for (i = 0; i < 64; i++) {
        var S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
        var ch = (e & f) ^ (~e & g);
        var t1 = (hh + S1 + ch + K[i] + w[i]) >>> 0;
        var S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
        var mj = (a & b) ^ (a & c) ^ (b & c);
        var t2 = (S0 + mj) >>> 0;
        hh = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
      H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + hh) >>> 0;
    }
    return H.map(function (v) { return v.toString(16).padStart(8, "0"); }).join("");
  }
  function sha256Hex(text) { return sha256Bytes(utf8Bytes(text)); }
  function canonicalJson(value) {
    if (value === null) return "null";
    var t = typeof value;
    if (t === "string") return JSON.stringify(value);
    if (t === "boolean") return value ? "true" : "false";
    if (t === "number") {
      if (!Number.isFinite(value)) throw new TypeError("canonicalJson: non-finite number is not serializable");
      return JSON.stringify(value);
    }
    if (t === "bigint") throw new TypeError("canonicalJson: raw BigInt is forbidden (serialize as a decimal string)");
    if (Array.isArray(value)) return "[" + value.map(function (v) { return v === undefined ? "null" : canonicalJson(v); }).join(",") + "]";
    if (t === "object") {
      var keys = Object.keys(value).filter(function (k) { return value[k] !== undefined; }).sort();
      for (var ki = 0; ki < keys.length; ki++) {
        if (keys[ki] === "__proto__" || keys[ki] === "constructor" || keys[ki] === "prototype") {
          throw new TypeError('canonicalJson: forbidden prototype key "' + keys[ki] + '"');
        }
      }
      return "{" + keys.map(function (k) { return JSON.stringify(k) + ":" + canonicalJson(value[k]); }).join(",") + "}";
    }
    throw new TypeError('canonicalJson: unsupported value type "' + t + '"');
  }
  function assertNoBigInt(value, path) {
    var p = path || "$";
    if (typeof value === "bigint") throw new TypeError("Raw BigInt found at " + p);
    if (Array.isArray(value)) value.forEach(function (v, i) { assertNoBigInt(v, p + "[" + i + "]"); });
    else if (value && typeof value === "object") Object.keys(value).forEach(function (k) { assertNoBigInt(value[k], p + "." + k); });
    return true;
  }

  // ---- byte helpers ---------------------------------------------------------------------------------
  var B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  function encodeBase58(bytes) {
    if (!bytes || !bytes.length) return "";
    var zeros = 0;
    while (zeros < bytes.length && bytes[zeros] === 0) zeros++;
    if (zeros === bytes.length) return "1".repeat(zeros);
    var digits = [0];
    for (var i = zeros; i < bytes.length; i++) {
      var carry = bytes[i];
      for (var j = 0; j < digits.length; j++) { carry += digits[j] << 8; digits[j] = carry % 58; carry = (carry / 58) | 0; }
      while (carry > 0) { digits.push(carry % 58); carry = (carry / 58) | 0; }
    }
    var out = "1".repeat(zeros);
    for (var k = digits.length - 1; k >= 0; k--) out += B58[digits[k]];
    return out;
  }
  function b64ToBytes(b64) {
    var bin = atob(String(b64 || "").replace(/\s+/g, ""));
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function round2(n) { return Math.round(Number(n || 0) * 100) / 100; }
  function toNum(v) { var n = Number(v); return Number.isFinite(n) ? n : null; }
  function finiteOrNull(v) {
    if (v === undefined || v === null || v === "") return null;
    var n = Number(v);
    return Number.isFinite(n) ? n : null;
  }

  // ---- Solscan Pro v2 normalization (mirrors src/solscan-client.js) ----------------------------------
  function parseAmountStr(value) {
    if (value === undefined || value === null) return null;
    if (typeof value === "string") {
      var t = value.trim();
      return /^\d{1,40}$/.test(t) ? BigInt(t).toString() : null;
    }
    if (typeof value === "number") return Number.isSafeInteger(value) && value >= 0 ? String(value) : null;
    if (typeof value === "bigint") return value >= 0n ? value.toString() : null;
    return null;
  }
  function formatRawAmount(rawStr, decimals) {
    var raw = parseAmountStr(rawStr);
    var d = Number(decimals);
    if (raw === null || !Number.isInteger(d) || d < 0 || d > 30) return null;
    var big = BigInt(raw);
    if (d === 0) return big.toString();
    var scale = 10n ** BigInt(d);
    var whole = big / scale;
    var frac = (big % scale).toString().padStart(d, "0").replace(/0+$/, "");
    return frac ? whole + "." + frac : whole.toString();
  }
  function normalizeSolscanPlatforms(value) {
    var list = Array.isArray(value) ? value : value === undefined || value === null || value === "" ? [] : [value];
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var v = list[i];
      var s = typeof v === "string" ? v.trim() : v && typeof v === "object" ? String(v.address || v.name || "").trim() : "";
      if (s && out.indexOf(s) === -1) out.push(s);
    }
    return out;
  }
  var STABLE_LEG_MINTS = {
    "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v": 1,
    "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB": 1,
    "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo": 1,
    "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH": 1
  };
  function extractRouterArray(routers) {
    if (Array.isArray(routers)) return routers.filter(function (r) { return r && typeof r === "object"; });
    if (routers && typeof routers === "object") return [routers];
    return [];
  }
  function normalizeRouterLeg(routers) {
    var arr = extractRouterArray(routers);
    if (arr.length === 0) return null;
    var first = arr[0];
    var last = arr[arr.length - 1];
    var amount1Raw = parseAmountStr(first.amount1_str !== undefined && first.amount1_str !== null ? first.amount1_str : first.amount1);
    var amount2Raw = parseAmountStr(last.amount2_str !== undefined && last.amount2_str !== null ? last.amount2_str : last.amount2);
    var d1 = Number.isInteger(Number(first.token1_decimals)) ? Number(first.token1_decimals) : null;
    var d2 = Number.isInteger(Number(last.token2_decimals)) ? Number(last.token2_decimals) : null;
    var childCount = Math.max(0, arr.length - 1);
    for (var i = 0; i < arr.length; i++) {
      if (Array.isArray(arr[i].child_routers)) childCount += arr[i].child_routers.length;
    }
    return {
      token1: first.token1 || null,
      token1Decimals: d1,
      amount1Raw: amount1Raw,
      amount1Ui: d1 !== null ? formatRawAmount(amount1Raw, d1) : null,
      amount1Exact: first.amount1_str !== undefined && amount1Raw !== null,
      token2: last.token2 || null,
      token2Decimals: d2,
      amount2Raw: amount2Raw,
      amount2Ui: d2 !== null ? formatRawAmount(amount2Raw, d2) : null,
      amount2Exact: last.amount2_str !== undefined && amount2Raw !== null,
      legCount: arr.length,
      childRouterCount: childCount
    };
  }
  function usdWithProv(act) {
    var direct = Number(act.value !== undefined && act.value !== null ? act.value : act.amount_usd);
    if (Number.isFinite(direct) && direct > 0) return { usd: direct, provenance: "direct" };
    var arr = extractRouterArray(act.routers);
    var routedSum = 0;
    for (var i = 0; i < arr.length; i++) {
      var rv = Number(arr[i].value !== undefined && arr[i].value !== null ? arr[i].value : arr[i].amount_usd);
      if (Number.isFinite(rv) && rv > 0) routedSum += rv;
    }
    if (routedSum > 0) return { usd: routedSum, provenance: "router-value" };
    for (var j = 0; j < arr.length; j++) {
      var r = arr[j];
      var legs = [
        [r.token1, parseAmountStr(r.amount1_str !== undefined && r.amount1_str !== null ? r.amount1_str : r.amount1), Number(r.token1_decimals)],
        [r.token2, parseAmountStr(r.amount2_str !== undefined && r.amount2_str !== null ? r.amount2_str : r.amount2), Number(r.token2_decimals)]
      ];
      for (var k = 0; k < legs.length; k++) {
        var tok = legs[k][0], raw = legs[k][1], dec = legs[k][2];
        if (STABLE_LEG_MINTS[String(tok || "")] && raw !== null && Number.isInteger(dec) && dec >= 0 && dec <= 12) {
          var ui = Number(formatRawAmount(raw, dec));
          if (Number.isFinite(ui) && ui > 0) return { usd: ui, provenance: "stable-leg" };
        }
      }
    }
    return { usd: 0, provenance: "unavailable" };
  }
  function usdOf(act) { return usdWithProv(act).usd; }
  function normalizeSolscanDefiActivities(rows) {
    var input = Array.isArray(rows) ? rows : [];
    var byTx = new Map();
    var duplicateTransIds = [];
    var skippedNoTransId = 0;
    var rawByType = {};
    var rank = function (act) { return act.activity_type === "ACTIVITY_AGG_TOKEN_SWAP" ? 1 : 0; };
    for (var i = 0; i < input.length; i++) {
      var act = input[i];
      if (!act || typeof act !== "object") continue;
      var type = String(act.activity_type || "UNKNOWN");
      rawByType[type] = (rawByType[type] || 0) + 1;
      var txId = String(act.trans_id || act.tx_hash || "").trim();
      if (!txId) { skippedNoTransId += 1; continue; }
      var prev = byTx.get(txId);
      if (!prev) { byTx.set(txId, act); continue; }
      if (duplicateTransIds.indexOf(txId) === -1) duplicateTransIds.push(txId);
      if (rank(act) > rank(prev) || (rank(act) === rank(prev) && usdOf(act) > usdOf(prev))) byTx.set(txId, act);
    }
    var dedupedRows = Array.from(byTx.values());
    var activities = dedupedRows.map(function (a) {
      return {
        transId: String(a.trans_id || a.tx_hash),
        blockTime: toNum(a.block_time),
        activityType: String(a.activity_type || "UNKNOWN"),
        isAggregated: a.activity_type === "ACTIVITY_AGG_TOKEN_SWAP",
        fromAddress: a.from_address || a.signer || null,
        platforms: normalizeSolscanPlatforms(a.platform),
        sources: normalizeSolscanPlatforms(a.sources),
        router: normalizeRouterLeg(a.routers),
        valueUsd: usdOf(a) > 0 ? Math.round(usdOf(a) * 100) / 100 : null
      };
    });
    var totalSwapUsd = Math.round(activities.reduce(function (s, a) { return s + (a.valueUsd || 0); }, 0) * 100) / 100;
    return {
      rawCount: input.length,
      rawByType: rawByType,
      dedupedCount: activities.length,
      duplicateTransIds: duplicateTransIds,
      duplicateRowsDropped: input.length - skippedNoTransId - activities.length,
      skippedNoTransId: skippedNoTransId,
      aggregatedSwapCount: activities.filter(function (a) { return a.isAggregated; }).length,
      plainSwapCount: activities.filter(function (a) { return a.activityType === "ACTIVITY_TOKEN_SWAP"; }).length,
      totalSwapUsd: totalSwapUsd,
      activities: activities,
      dedupedRows: dedupedRows
    };
  }
  function normalizeSolscanAccountMetadata(items) {
    var out = [];
    var list = Array.isArray(items) ? items : [];
    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      var address = item && (item.account_address || item.address);
      if (!address) continue;
      var fb = item.funded_by;
      var isObj = fb && typeof fb === "object";
      out.push({
        address: address,
        accountLabel: item.account_label || item.label || null,
        accountTags: Array.isArray(item.account_tags) ? item.account_tags : [],
        accountType: item.account_type || null,
        fundedBy: isObj ? fb.funded_by || null : typeof fb === "string" && fb ? fb : null,
        fundedByTx: isObj ? fb.tx_hash || null : null,
        fundedByBlockTime: isObj ? toNum(fb.block_time) : null
      });
    }
    return out;
  }

  // ---- Partner contract replay (mirrors src/partner-contracts.js) ------------------------------------
  function replaySolscanContract(sample) {
    var eps = (sample && sample.endpoints) || {};
    var defi = eps["/v2.0/token/defi/activities"];
    var meta0 = eps["/v2.0/account/metadata/multi"];
    var hold = eps["/v2.0/token/holders"];
    var defiRows = defi && Array.isArray(defi.data) ? defi.data : [];
    var metaRows = meta0 && Array.isArray(meta0.data) ? meta0.data : [];
    var holderRows = hold && hold.data && Array.isArray(hold.data.items) ? hold.data.items : [];

    var norm = normalizeSolscanDefiActivities(defiRows);
    var routers = norm.activities.map(function (a) {
      return {
        transId: a.transId,
        activityType: a.activityType,
        isAggregated: a.isAggregated,
        fromAddress: a.fromAddress,
        platforms: a.platforms,
        sources: a.sources,
        token1: a.router ? a.router.token1 : null,
        amount1Raw: a.router ? a.router.amount1Raw : null,
        amount1Ui: a.router ? a.router.amount1Ui : null,
        token2: a.router ? a.router.token2 : null,
        amount2Raw: a.router ? a.router.amount2Raw : null,
        amount2Ui: a.router ? a.router.amount2Ui : null,
        childRouterCount: a.router ? a.router.childRouterCount : 0,
        valueUsd: a.valueUsd
      };
    });
    var exactAmountLegs = 0;
    var beyondSafeIntegerLegs = 0;
    norm.activities.forEach(function (a) {
      if (!a.router) return;
      [a.router.amount1Exact ? a.router.amount1Raw : null, a.router.amount2Exact ? a.router.amount2Raw : null].forEach(function (raw) {
        if (raw === null) return;
        exactAmountLegs += 1;
        if (raw.length > 16 || Number(raw) > Number.MAX_SAFE_INTEGER) beyondSafeIntegerLegs += 1;
      });
    });

    var byTrader = new Map();
    norm.activities.forEach(function (a) {
      var k = a.fromAddress || "unknown";
      var prev = byTrader.get(k) || { address: k, swaps: 0, volumeUsd: 0 };
      prev.swaps += 1;
      prev.volumeUsd = round2(prev.volumeUsd + (a.valueUsd || 0));
      byTrader.set(k, prev);
    });
    var traders = Array.from(byTrader.values()).sort(function (x, y) { return y.volumeUsd - x.volumeUsd || (x.address < y.address ? -1 : 1); });

    var meta = normalizeSolscanAccountMetadata(metaRows);
    var metaByAddr = new Map(meta.map(function (m) { return [m.address, m]; }));
    var owners = [];
    holderRows.forEach(function (h) {
      var o = h.owner || h.address;
      if (o && owners.indexOf(o) === -1) owners.push(o);
    });
    var links = [];
    var unresolvedWallets = [];
    var groups = new Map();
    owners.forEach(function (wallet) {
      var m = metaByAddr.get(wallet);
      if (!m || !m.fundedBy) { unresolvedWallets.push({ wallet: wallet, reason: "funded_by_missing_in_solscan_metadata" }); return; }
      if (IGNORED_FUNDERS[m.fundedBy] === 1 || m.accountTags.indexOf("exchange_wallet") !== -1) { unresolvedWallets.push({ wallet: wallet, reason: "exchange_wallet_excluded" }); return; }
      links.push({ wallet: wallet, fundedBy: m.fundedBy, txHash: m.fundedByTx, blockTime: m.fundedByBlockTime });
      if (!groups.has(m.fundedBy)) groups.set(m.fundedBy, []);
      groups.get(m.fundedBy).push(wallet);
    });
    var sharedFunderGroups = Array.from(groups.entries())
      .filter(function (e) { return e[1].length >= 2; })
      .map(function (e) { return { funder: e[0], walletCount: e[1].length, wallets: e[1] }; })
      .sort(function (x, y) { return y.walletCount - x.walletCount || (x.funder < y.funder ? -1 : 1); });

    return {
      partner: "solscan-pro-v2",
      sourceMode: "offline-contract-fixture",
      subjectMint: (sample && sample.mint) || null,
      endpointsReplayed: Object.keys(eps).sort(),
      defi: {
        rawCount: norm.rawCount,
        rawByType: norm.rawByType,
        dedupedCount: norm.dedupedCount,
        duplicateTransIds: norm.duplicateTransIds,
        duplicateRowsDropped: norm.duplicateRowsDropped,
        aggregatedSwapCount: norm.aggregatedSwapCount,
        plainSwapCount: norm.plainSwapCount,
        totalSwapUsd: norm.totalSwapUsd,
        exactAmountLegs: exactAmountLegs,
        beyondSafeIntegerLegs: beyondSafeIntegerLegs,
        routers: routers
      },
      topTraders: { uniqueTraders: traders.length, totalVolumeUsd: norm.totalSwapUsd, traders: traders },
      fundedBy: {
        walletsAnalyzed: owners.length,
        walletsWithFunder: links.length,
        links: links,
        sharedFunderGroups: sharedFunderGroups,
        unresolvedWallets: unresolvedWallets,
        atMostEffectiveActors: groups.size + unresolvedWallets.length
      }
    };
  }

  function decodeMintHeaderAuthorities(bytes) {
    if (!bytes || bytes.length < 82) return null;
    var u32 = function (o) { return (bytes[o] | (bytes[o + 1] << 8) | (bytes[o + 2] << 16) | (bytes[o + 3] << 24)) >>> 0; };
    var mintTag = u32(0);
    var freezeTag = u32(46);
    if ((mintTag !== 0 && mintTag !== 1) || (freezeTag !== 0 && freezeTag !== 1) || bytes[45] !== 1) return null;
    return {
      mintAuthority: mintTag === 1 ? encodeBase58(bytes.subarray(4, 36)) : null,
      freezeAuthority: freezeTag === 1 ? encodeBase58(bytes.subarray(50, 82)) : null,
      decimals: bytes[44],
      accountBytes: bytes.length
    };
  }

  function replayBirdeyeContract(sample) {
    var eps = (sample && sample.endpoints) || {};
    var ovE = eps["/defi/token_overview"];
    var secE = eps["/defi/token_security"];
    var ov = (ovE && ovE.data) || null;
    var sec = (secE && secE.data) || null;
    var cross = (sample && sample.crossSources) || {};

    var overview = ov
      ? {
          symbol: ov.symbol || null,
          name: ov.name || null,
          priceUsd: finiteOrNull(ov.price),
          liquidityUsd: finiteOrNull(ov.liquidity),
          mcapUsd: finiteOrNull(ov.mc !== undefined && ov.mc !== null ? ov.mc : ov.marketCap),
          vol24hUsd: finiteOrNull(ov.v24hUSD),
          holderCount: finiteOrNull(ov.holder)
        }
      : null;

    var authorityFieldsOmitted = [];
    if (sec) {
      ["mintAuthority", "freezeAuthority"].forEach(function (k) {
        if (!Object.prototype.hasOwnProperty.call(sec, k)) authorityFieldsOmitted.push(k);
      });
    }
    var nn = function (v) { return v === undefined || v === null ? null : v; };
    var security = sec
      ? {
          creatorAddress: sec.creatorAddress || null,
          top10HolderPercent: finiteOrNull(sec.top10HolderPercent),
          mintAuthority: nn(sec.mintAuthority),
          freezeAuthority: nn(sec.freezeAuthority),
          isToken2022: Boolean(sec.isToken2022),
          transferFeeEnable: sec.transferFeeEnable === null || sec.transferFeeEnable === undefined ? null : Boolean(sec.transferFeeEnable),
          mutableMetadata: nn(sec.mutableMetadata),
          authorityFieldsOmitted: authorityFieldsOmitted
        }
      : null;

    var points = [];
    var dexLiq = finiteOrNull(cross.dexscreener ? cross.dexscreener.totalLiquidityUsd : null);
    if (dexLiq !== null && dexLiq > 0) points.push({ source: "dexscreener", usd: dexLiq });
    if (overview && overview.liquidityUsd !== null && overview.liquidityUsd > 0) points.push({ source: "birdeye:/defi/token_overview", usd: overview.liquidityUsd });
    var usds = points.map(function (p) { return p.usd; });
    var lo = points.length ? Math.min.apply(null, usds) : null;
    var hi = points.length ? Math.max.apply(null, usds) : null;
    var divergenceRatio = points.length >= 2 && lo > 0 ? round2(hi / lo) : null;
    var diverges = divergenceRatio !== null && divergenceRatio >= LIQUIDITY_DIVERGENCE_THRESHOLD;

    var rpcAuthorityRescue = { evaluated: false, rescuedFields: [], rpcMintAuthority: null, rpcFreezeAuthority: null, rawAccountSha256: null, rawAccountBytes: null };
    var rawB64 = cross.rawRpcMint ? cross.rawRpcMint.dataBase64 : null;
    if (typeof rawB64 === "string" && rawB64) {
      var bytes = b64ToBytes(rawB64);
      var hdr = decodeMintHeaderAuthorities(bytes);
      if (hdr) {
        var rescuedFields = [];
        if (hdr.mintAuthority && !(security && security.mintAuthority)) rescuedFields.push("mintAuthority");
        if (hdr.freezeAuthority && !(security && security.freezeAuthority)) rescuedFields.push("freezeAuthority");
        rpcAuthorityRescue = {
          evaluated: true,
          rescuedFields: rescuedFields,
          rpcMintAuthority: hdr.mintAuthority,
          rpcFreezeAuthority: hdr.freezeAuthority,
          rawAccountSha256: sha256Bytes(bytes),
          rawAccountBytes: hdr.accountBytes
        };
      }
    }

    var findings = [];
    if (diverges) {
      findings.push({
        id: "liquidity-source-divergence",
        severity: "observation",
        title: "Liquidity sources diverge " + divergenceRatio + "x",
        detail: points.map(function (p) { return p.source + "=$" + Math.round(p.usd).toLocaleString("en-US"); }).join(" vs ") + ". Size execution against the lower conservative bound ($" + Math.round(lo).toLocaleString("en-US") + ")."
      });
    }
    rpcAuthorityRescue.rescuedFields.forEach(function (f) {
      findings.push({
        id: f === "mintAuthority" ? "rpc-rescued-mint-authority" : "rpc-rescued-freeze-authority",
        severity: "alert",
        title: "Raw RPC binary decode caught active " + f + " omitted by indexer",
        detail: "token_security carried no usable " + f + ", but the raw mint account bytes decode an ACTIVE " + f + " " + (f === "mintAuthority" ? rpcAuthorityRescue.rpcMintAuthority : rpcAuthorityRescue.rpcFreezeAuthority) + "."
      });
    });

    return {
      partner: "birdeye-data",
      sourceMode: "offline-contract-fixture",
      subjectMint: (sample && sample.mint) || null,
      endpointsReplayed: Object.keys(eps).sort(),
      overview: overview,
      security: security,
      liquidityCrossCheck: { points: points, conservativeLiquidityUsd: lo, divergenceRatio: divergenceRatio, threshold: LIQUIDITY_DIVERGENCE_THRESHOLD, diverges: diverges },
      rpcAuthorityRescue: rpcAuthorityRescue,
      findings: findings
    };
  }

  // ---- RPC endpoint hygiene (mirrors src/rpc-client.js) ----------------------------------------------
  function redactRpcUrl(rawUrl) {
    var raw = String(rawUrl === undefined || rawUrl === null ? "" : rawUrl).trim();
    if (!raw) return "";
    if (raw.indexOf("mock://") === 0) return raw;
    var u;
    try { u = new URL(raw); } catch (e) { return "invalid-rpc-url(REDACTED)"; }
    var hasCreds = Boolean(u.username || u.password);
    var segs = u.pathname.split("/").map(function (seg) { return /^[A-Za-z0-9_\-]{20,}$/.test(seg) ? "REDACTED" : seg; });
    var pathChanged = segs.join("/") !== u.pathname;
    var keys = [];
    u.searchParams.forEach(function (_v, k) { if (keys.indexOf(k) === -1) keys.push(k); });
    if (!hasCreds && !pathChanged && keys.length === 0 && !u.hash) return raw;
    var query = keys.length > 0 ? "?" + keys.map(function (k) { return encodeURIComponent(k) + "=REDACTED"; }).join("&") : "";
    return u.protocol + "//" + (hasCreds ? "REDACTED@" : "") + u.host + segs.join("/") + query;
  }
  function detectRpcProvider(rawUrl) {
    var raw = String(rawUrl === undefined || rawUrl === null ? "" : rawUrl).trim();
    if (!raw) return "Solana Public RPC";
    if (raw.indexOf("mock://") === 0) return "Offline Fixture";
    var host = "";
    try { host = new URL(raw).hostname.toLowerCase(); } catch (e) { return "Custom RPC"; }
    if (host === "fluxrpc.com" || host.endsWith(".fluxrpc.com") || host.indexOf("fluxrpc") !== -1 || host.indexOf("fluxbeam") !== -1) return "FluxRPC";
    if (host.indexOf("helius") !== -1) return "Helius";
    if (host === "api.mainnet-beta.solana.com" || host.endsWith(".publicnode.com") || host === "solana-rpc.publicnode.com") return "Solana Public RPC";
    return "Custom RPC";
  }

  function buildPartnerReplay(args) {
    var a = args || {};
    var rpcUrl = a.rpcUrl || "";
    var latency = a.rpcLatencyMs === undefined || a.rpcLatencyMs === null ? null : a.rpcLatencyMs;
    return {
      schema: "solscope.partner-replay.v1",
      sourceMode: "offline-contract-fixture",
      serverSideKeysOnly: true,
      solscan: a.solscan ? replaySolscanContract(a.solscan) : null,
      birdeye: a.birdeye ? replayBirdeyeContract(a.birdeye) : null,
      rpc: {
        provider: detectRpcProvider(rpcUrl),
        endpoint: redactRpcUrl(rpcUrl) || "https://solana-rpc.publicnode.com",
        latencyMs: latency,
        sourceMode: latency === null ? "not-probed-offline" : "live-rpc"
      }
    };
  }

  // ---- Seal + verify (mirrors src/audit-bundle.js) ---------------------------------------------------
  function computeLayerHash(index, name, prevLayerHash, body) {
    return sha256Hex(canonicalJson({ index: index, name: name, prevLayerHash: prevLayerHash, body: body }));
  }
  function computeBundleSha256(o) {
    return sha256Hex(canonicalJson({ schema: o.schema, toolVersion: o.toolVersion, generatedAt: o.generatedAt, subject: o.subject, layerHashes: o.layerHashes }));
  }
  function isForbiddenProtoKey(k) { return k === "__proto__" || k === "constructor" || k === "prototype"; }
  function hasForbiddenProtoKey(obj) {
    if (!obj || typeof obj !== "object") return false;
    if (Array.isArray(obj)) return obj.some(hasForbiddenProtoKey);
    var ks = Object.keys(obj);
    for (var i = 0; i < ks.length; i++) {
      if (isForbiddenProtoKey(ks[i])) return true;
      if (hasForbiddenProtoKey(obj[ks[i]])) return true;
    }
    return false;
  }
  function layerBody(layer) {
    var body = Object.create(null);
    Object.keys(layer).forEach(function (k) {
      if (isForbiddenProtoKey(k)) throw new Error('Forbidden prototype key "' + k + '" in bundle layer');
      if (k !== "prevLayerHash" && k !== "layerHash") body[k] = layer[k];
    });
    return body;
  }
  function sealAuditBundle(o) {
    var bodies = { mintLayer: o.mintLayer, clusterLayer: o.clusterLayer, executionLayer: o.executionLayer, partnerLayer: o.partnerLayer, notConfirmed: { items: o.notConfirmed } };
    assertNoBigInt(bodies);
    var prev = GENESIS_HASH;
    var chain = [];
    var sealed = {};
    AUDIT_LAYER_ORDER.forEach(function (name, index) {
      var hash = computeLayerHash(index, name, prev, bodies[name]);
      sealed[name] = { prevLayerHash: prev, layerHash: hash };
      chain.push({ index: index, name: name, layerHash: hash });
      prev = hash;
    });
    var bundleSha256 = computeBundleSha256({ schema: AUDIT_BUNDLE_SCHEMA, toolVersion: o.toolVersion, generatedAt: o.generatedAt, subject: o.subject, layerHashes: chain.map(function (c) { return c.layerHash; }) });
    return {
      schema: AUDIT_BUNDLE_SCHEMA,
      toolVersion: o.toolVersion,
      generatedAt: o.generatedAt,
      hashAlgorithm: "sha256",
      canonicalization: "json-sorted-keys-utf8",
      subject: o.subject,
      mintLayer: Object.assign({}, o.mintLayer, sealed.mintLayer),
      clusterLayer: Object.assign({}, o.clusterLayer, sealed.clusterLayer),
      executionLayer: Object.assign({}, o.executionLayer, sealed.executionLayer),
      partnerLayer: Object.assign({}, o.partnerLayer, sealed.partnerLayer),
      notConfirmed: o.notConfirmed,
      notConfirmedSeal: sealed.notConfirmed,
      chain: chain,
      bundleSha256: bundleSha256
    };
  }
  function verifyAuditBundle(bundle) {
    var errors = [];
    var layers = [];
    if (!bundle || typeof bundle !== "object") return { ok: false, bundleSha256Matches: false, brokenAt: "bundle", layers: layers, errors: ["Bundle is not an object"] };
    var brokenAt = null;
    if (bundle.schema !== AUDIT_BUNDLE_SCHEMA) { errors.push('Unexpected schema "' + bundle.schema + '"'); brokenAt = "schema"; }
    var prev = GENESIS_HASH;
    var recomputed = [];
    AUDIT_LAYER_ORDER.forEach(function (name, index) {
      var body, stored, storedPrev;
      try {
        if (name === "notConfirmed") {
          body = { items: bundle.notConfirmed };
          stored = bundle.notConfirmedSeal ? bundle.notConfirmedSeal.layerHash : undefined;
          storedPrev = bundle.notConfirmedSeal ? bundle.notConfirmedSeal.prevLayerHash : undefined;
        } else {
          var layer = bundle[name];
          if (!layer || typeof layer !== "object") throw new Error("Missing layer " + name);
          body = layerBody(layer);
          stored = layer.layerHash;
          storedPrev = layer.prevLayerHash;
        }
        var expected = computeLayerHash(index, name, prev, body);
        var ok = expected === stored && storedPrev === prev;
        layers.push({ index: index, name: name, ok: ok, expectedHash: expected, storedHash: stored || null });
        if (!ok && brokenAt === null) {
          brokenAt = name;
          errors.push('Layer "' + name + '" hash mismatch (expected hash != stored hash)');
        }
        recomputed.push(expected);
        prev = expected;
      } catch (err) {
        layers.push({ index: index, name: name, ok: false, expectedHash: null, storedHash: null });
        if (brokenAt === null) brokenAt = name;
        errors.push(name + ": " + err.message);
        recomputed.push(null);
      }
    });
    var expectedBundle = null;
    try {
      expectedBundle = computeBundleSha256({ schema: bundle.schema, toolVersion: bundle.toolVersion, generatedAt: bundle.generatedAt, subject: bundle.subject, layerHashes: recomputed });
    } catch (err2) {
      errors.push("bundleSha256: " + err2.message);
    }
    var bundleSha256Matches = expectedBundle !== null && expectedBundle === bundle.bundleSha256;
    if (!bundleSha256Matches && brokenAt === null) {
      brokenAt = "bundleSha256";
      errors.push("Top-level bundleSha256 mismatch");
    }
    if (bundle.hashAlgorithm !== "sha256" || bundle.canonicalization !== "json-sorted-keys-utf8") {
      errors.push("Invalid bundle hashAlgorithm or canonicalization metadata");
      if (brokenAt === null) brokenAt = "metadata";
    }
    if (hasForbiddenProtoKey(bundle)) {
      errors.push("Forbidden prototype-polluting key detected in audit bundle");
      if (brokenAt === null) brokenAt = "prototype";
    }
    var chainOk = Array.isArray(bundle.chain) && bundle.chain.length === AUDIT_LAYER_ORDER.length && bundle.chain.every(function (c, i) { return c && c.index === i && c.layerHash === recomputed[i] && c.name === AUDIT_LAYER_ORDER[i]; });
    if (!chainOk && brokenAt === null) {
      brokenAt = "chain";
      errors.push("chain[] index does not match recomputed layer hashes");
    }
    var ok2 = errors.length === 0 && layers.every(function (l) { return l.ok; }) && bundleSha256Matches && chainOk;
    return { ok: ok2, bundleSha256Matches: bundleSha256Matches, expectedBundleSha256: expectedBundle, brokenAt: brokenAt, layers: layers, errors: errors };
  }

  root.SolScopeBundle = {
    AUDIT_BUNDLE_SCHEMA: AUDIT_BUNDLE_SCHEMA,
    GENESIS_HASH: GENESIS_HASH,
    AUDIT_LAYER_ORDER: AUDIT_LAYER_ORDER,
    sha256Hex: sha256Hex,
    sha256Bytes: sha256Bytes,
    canonicalJson: canonicalJson,
    assertNoBigInt: assertNoBigInt,
    parseAmountStr: parseAmountStr,
    formatRawAmount: formatRawAmount,
    normalizeSolscanPlatforms: normalizeSolscanPlatforms,
    normalizeSolscanDefiActivities: normalizeSolscanDefiActivities,
    normalizeSolscanAccountMetadata: normalizeSolscanAccountMetadata,
    replaySolscanContract: replaySolscanContract,
    replayBirdeyeContract: replayBirdeyeContract,
    decodeMintHeaderAuthorities: decodeMintHeaderAuthorities,
    redactRpcUrl: redactRpcUrl,
    detectRpcProvider: detectRpcProvider,
    buildPartnerReplay: buildPartnerReplay,
    computeLayerHash: computeLayerHash,
    computeBundleSha256: computeBundleSha256,
    sealAuditBundle: sealAuditBundle,
    verifyAuditBundle: verifyAuditBundle
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
