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
  function normalizeInputBytes(input) {
    if (input instanceof Uint8Array) return input;
    if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    if (input instanceof ArrayBuffer || (typeof SharedArrayBuffer !== "undefined" && input instanceof SharedArrayBuffer)) return new Uint8Array(input);
    if (Array.isArray(input)) {
      var out = new Uint8Array(input.length);
      for (var i = 0; i < input.length; i++) {
        var v = input[i];
        if (typeof v !== "number" || !Number.isInteger(v) || v < 0 || v > 255) throw new TypeError("sha256Bytes byte array elements must be integers in 0..255");
        out[i] = v;
      }
      return out;
    }
    throw new TypeError("sha256Bytes requires Uint8Array, ArrayBuffer, ArrayBufferView, or byte array");
  }
  function sha256RawWords(input) {
    var bytes = normalizeInputBytes(input);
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
    return H;
  }
  function sha256Bytes(bytes) {
    if (typeof globalThis !== "undefined" && globalThis.SolScopeCore && typeof globalThis.SolScopeCore.sha256Bytes === "function") {
      return globalThis.SolScopeCore.sha256Bytes(bytes);
    }
    var H = sha256RawWords(bytes);
    var out = new Uint8Array(32);
    for (var i = 0; i < 8; i++) {
      out[i * 4] = (H[i] >>> 24) & 255;
      out[i * 4 + 1] = (H[i] >>> 16) & 255;
      out[i * 4 + 2] = (H[i] >>> 8) & 255;
      out[i * 4 + 3] = H[i] & 255;
    }
    return out;
  }
  function sha256BytesHex(bytes) {
    if (typeof globalThis !== "undefined" && globalThis.SolScopeCore && typeof globalThis.SolScopeCore.sha256BytesHex === "function") {
      return globalThis.SolScopeCore.sha256BytesHex(bytes);
    }
    var H = sha256RawWords(bytes);
    return H.map(function (v) { return v.toString(16).padStart(8, "0"); }).join("");
  }
  function sha256Hex(text) { return sha256BytesHex(utf8Bytes(text)); }
  var FORBIDDEN_CANON_KEYS = ["__proto__", "constructor", "prototype"];
  var AB_BYTE_LEN_GET = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, "byteLength") && Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, "byteLength").get || null;
  var SAB_BYTE_LEN_GET = typeof SharedArrayBuffer !== "undefined" && Object.getOwnPropertyDescriptor(SharedArrayBuffer.prototype, "byteLength") ? Object.getOwnPropertyDescriptor(SharedArrayBuffer.prototype, "byteLength").get : null;
  var RE_SRC_GET = Object.getOwnPropertyDescriptor(RegExp.prototype, "source") && Object.getOwnPropertyDescriptor(RegExp.prototype, "source").get || null;
  var URL_HREF_GET = typeof URL !== "undefined" && Object.getOwnPropertyDescriptor(URL.prototype, "href") ? Object.getOwnPropertyDescriptor(URL.prototype, "href").get : null;
  var WEAKREF_DEREF = typeof WeakRef !== "undefined" ? WeakRef.prototype.deref : null;
  function hasBrand(v, fn) {
    if (typeof fn !== "function") return false;
    try { fn.call(v); return true; } catch (e) { return false; }
  }
  function isFastPlainBundleObj(v) {
    var proto = Object.getPrototypeOf(v);
    if (proto !== null && proto !== Object.prototype && !(Object.getPrototypeOf(proto) === null && Object.keys(proto).length === 0)) return false;
    if (typeof Symbol !== "undefined" && Symbol.toStringTag in v) return false;
    if (Object.prototype.toString.call(v) !== "[object Object]" || ArrayBuffer.isView(v)) return false;
    if (
      hasBrand(v, BigInt.prototype.valueOf) ||
      hasBrand(v, Symbol.prototype.valueOf) ||
      hasBrand(v, Number.prototype.valueOf) ||
      hasBrand(v, String.prototype.valueOf) ||
      hasBrand(v, Boolean.prototype.valueOf) ||
      hasBrand(v, Date.prototype.getTime) ||
      hasBrand(v, Map.prototype.has) ||
      hasBrand(v, Set.prototype.has) ||
      hasBrand(v, WeakMap.prototype.has) ||
      hasBrand(v, WeakSet.prototype.has) ||
      hasBrand(v, Promise.prototype.then) ||
      (RE_SRC_GET && hasBrand(v, RE_SRC_GET)) ||
      (URL_HREF_GET && hasBrand(v, URL_HREF_GET)) ||
      (WEAKREF_DEREF && hasBrand(v, WEAKREF_DEREF)) ||
      hasBrand(v, AB_BYTE_LEN_GET) ||
      (SAB_BYTE_LEN_GET && hasBrand(v, SAB_BYTE_LEN_GET))
    ) return false;
    return true;
  }
  function canonicalJsonInner(value, ancestors, depth) {
    var d = depth || 0;
    if (d > 128) throw new RangeError("canonicalJson max nesting depth (128) exceeded");
    if (value === null) return "null";
    if (value === undefined) throw new TypeError("Cannot canonicalize top-level undefined");
    var t = typeof value;
    if (t === "string") return JSON.stringify(value);
    if (t === "boolean") return value ? "true" : "false";
    if (t === "number") {
      if (!Number.isFinite(value)) throw new TypeError("canonicalJson: non-finite number is not serializable");
      return Object.is(value, -0) ? "0" : JSON.stringify(value);
    }
    if (t === "bigint") throw new TypeError("canonicalJson: raw BigInt is forbidden (serialize as a decimal string)");
    if (t === "object") {
      if (ancestors.has(value)) throw new TypeError("Cannot canonicalize circular reference");
      for (var fi = 0; fi < FORBIDDEN_CANON_KEYS.length; fi++) {
        if (Object.prototype.hasOwnProperty.call(value, FORBIDDEN_CANON_KEYS[fi])) {
          throw new TypeError('canonicalJson: forbidden prototype key "' + FORBIDDEN_CANON_KEYS[fi] + '"');
        }
      }
      if (Array.isArray(value)) {
        ancestors.add(value);
        try {
          var parts = new Array(value.length);
          for (var ai = 0; ai < value.length; ai++) {
            var el = value[ai];
            parts[ai] = el === undefined ? "null" : canonicalJsonInner(el, ancestors, d + 1);
          }
          return "[" + parts.join(",") + "]";
        } finally {
          ancestors.delete(value);
        }
      }
      if (!isFastPlainBundleObj(value)) {
        var tag = Object.prototype.toString.call(value);
        if (tag === "[object BigInt]" || hasBrand(value, BigInt.prototype.valueOf)) {
          throw new TypeError("Cannot canonicalize boxed BigInt");
        }
        throw new TypeError("Cannot canonicalize non-plain object (" + tag + ")");
      }
      ancestors.add(value);
      try {
        var keys = Object.keys(value).sort();
        var pairs = [];
        for (var ki = 0; ki < keys.length; ki++) {
          var kk = keys[ki];
          var kv = value[kk];
          if (kv === undefined) continue;
          pairs.push(JSON.stringify(kk) + ":" + canonicalJsonInner(kv, ancestors, d + 1));
        }
        return "{" + pairs.join(",") + "}";
      } finally {
        ancestors.delete(value);
      }
    }
    throw new TypeError('canonicalJson: unsupported value type "' + t + '"');
  }
  function canonicalJson(value) {
    if (typeof globalThis !== "undefined" && globalThis.SolScopeCore && typeof globalThis.SolScopeCore.canonicalJson === "function") {
      return globalThis.SolScopeCore.canonicalJson(value);
    }
    return canonicalJsonInner(value, new Set());
  }
  function assertNoBigInt(value, path, seen) {
    if (typeof globalThis !== "undefined" && globalThis.SolScopeCore && typeof globalThis.SolScopeCore.assertNoBigInt === "function" && !seen) {
      return globalThis.SolScopeCore.assertNoBigInt(value, path || "$");
    }
    var p = path || "$";
    if (typeof value === "bigint") throw new TypeError("Raw BigInt found at " + p);
    if (value && typeof value === "object") {
      if (!Array.isArray(value) && (Object.prototype.toString.call(value) === "[object BigInt]" || hasBrand(value, BigInt.prototype.valueOf))) {
        throw new TypeError("Boxed BigInt leaked at " + p);
      }
      var s = seen || new WeakSet();
      if (s.has(value)) return true;
      s.add(value);
      if (Array.isArray(value)) {
        for (var i = 0; i < value.length; i++) assertNoBigInt(value[i], p + "[" + i + "]", s);
      } else if (value instanceof Set || hasBrand(value, Set.prototype.has)) {
        var si2 = 0;
        Set.prototype.forEach.call(value, function (item) { assertNoBigInt(item, p + "<Set>[" + (si2++) + "]", s); });
      } else if (value instanceof Map || hasBrand(value, Map.prototype.has)) {
        var mi2 = 0;
        Map.prototype.forEach.call(value, function (mv, mk) {
          assertNoBigInt(mk, p + "<MapKey>[" + mi2 + "]", s);
          assertNoBigInt(mv, p + "<MapVal>[" + (mi2++) + "]", s);
        });
      } else {
        Object.keys(value).forEach(function (k) { assertNoBigInt(value[k], p + "." + k, s); });
      }
    }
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
  var B64_ALPHA = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  var B64_LUT = new Int16Array(128).fill(-1);
  for (var _bi = 0; _bi < B64_ALPHA.length; _bi++) B64_LUT[B64_ALPHA.charCodeAt(_bi)] = _bi;
  function b64ToBytes(b64) {
    if (typeof globalThis !== "undefined" && globalThis.SolScopeCore && typeof globalThis.SolScopeCore.decodeBase64Strict === "function") {
      return globalThis.SolScopeCore.decodeBase64Strict(b64, { maxBytes: 65536 });
    }
    if (typeof b64 !== "string") throw new TypeError("Base64 input must be a string");
    var s = b64.replace(/[\r\n]/g, "").trim();
    if (!s || s.length % 4 !== 0 || /[^A-Za-z0-9+/=]/.test(s)) throw new RangeError("Invalid Base64 string");
    var pad = s.endsWith("==") ? 2 : s.endsWith("=") ? 1 : 0;
    var outLen = (s.length / 4) * 3 - pad;
    if (outLen > 65536) throw new RangeError("Base64 payload exceeds 65536 bytes");
    var out = new Uint8Array(outLen);
    var oi = 0;
    for (var i = 0; i < s.length; i += 4) {
      var c0 = s.charCodeAt(i), c1 = s.charCodeAt(i + 1), c2 = s.charCodeAt(i + 2), c3 = s.charCodeAt(i + 3);
      var v0 = c0 < 128 ? B64_LUT[c0] : -1;
      var v1 = c1 < 128 ? B64_LUT[c1] : -1;
      var isLast = i + 4 === s.length;
      var v2 = c2 === 61 && isLast && pad === 2 ? 0 : (c2 < 128 ? B64_LUT[c2] : -1);
      var v3 = c3 === 61 && isLast && pad >= 1 ? 0 : (c3 < 128 ? B64_LUT[c3] : -1);
      if (v0 < 0 || v1 < 0 || v2 < 0 || v3 < 0) throw new RangeError("Invalid Base64 character or padding");
      if (isLast && pad === 2 && (v1 & 0x0f) !== 0) throw new RangeError("Non-canonical Base64 padding bits");
      if (isLast && pad === 1 && (v2 & 0x03) !== 0) throw new RangeError("Non-canonical Base64 padding bits");
      var n = (v0 << 18) | (v1 << 12) | (v2 << 6) | v3;
      if (oi < outLen) out[oi++] = (n >>> 16) & 255;
      if (oi < outLen) out[oi++] = (n >>> 8) & 255;
      if (oi < outLen) out[oi++] = n & 255;
    }
    return out;
  }
  function round2(n) { return Math.round(Number(n || 0) * 100) / 100; }
  function toNum(v) { if (typeof v !== "number" && typeof v !== "string") return null; if (typeof v === "string" && v.trim() === "") return null; var n = Number(v); return Number.isFinite(n) ? n : null; }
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
  var STABLE_LEG_MINTS = Object.assign(Object.create(null), {
    "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v": 1,
    "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB": 1,
    "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo": 1,
    "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH": 1
  });
  function parseStrictDec(v, maxDec) {
    if (v === null || v === undefined || v === "" || typeof v === "boolean" || Array.isArray(v)) return null;
    if (typeof v === "string" && !/^\d+$/.test(v.trim())) return null;
    var n = Number(v);
    return Number.isInteger(n) && n >= 0 && n <= maxDec ? n : null;
  }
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
    var d1 = parseStrictDec(first.token1_decimals, 18);
    var d2 = parseStrictDec(last.token2_decimals, 18);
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
        [r.token1, parseAmountStr(r.amount1_str !== undefined && r.amount1_str !== null ? r.amount1_str : r.amount1), parseStrictDec(r.token1_decimals, 12)],
        [r.token2, parseAmountStr(r.amount2_str !== undefined && r.amount2_str !== null ? r.amount2_str : r.amount2), parseStrictDec(r.token2_decimals, 12)]
      ];
      for (var k = 0; k < legs.length; k++) {
        var tok = legs[k][0], raw = legs[k][1], dec = legs[k][2];
        if (typeof tok === "string" && Object.prototype.hasOwnProperty.call(STABLE_LEG_MINTS, tok) && raw !== null && dec !== null) {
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
    var rawByType = Object.create(null);
    var rank = function (act) { return act.activity_type === "ACTIVITY_AGG_TOKEN_SWAP" ? 1 : 0; };
    for (var i = 0; i < input.length; i++) {
      var act = input[i];
      if (!act || typeof act !== "object") continue;
      var rawType = typeof act.activity_type === "string" && act.activity_type ? act.activity_type : "UNKNOWN";
      var type = (rawType === "__proto__" || rawType === "constructor" || rawType === "prototype") ? ("TYPE_" + rawType) : rawType;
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
        valueUsd: usdOf(a) > 0 ? Math.round(usdOf(a) * 100) / 100 : null,
        usdProvenance: usdWithProv(a).provenance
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
        fundedByBlockTime: isObj ? toNum(fb.block_time) : null,
        activeAgeDays: toNum(item.active_age)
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
          rawAccountSha256: sha256BytesHex(bytes),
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
    var segs = u.pathname.split("/").map(function (seg) {
      if (/^[A-Za-z0-9_\-.:%~]{16,}$/.test(seg) && !/^(v[0-9]+|rpc|mainnet|devnet|testnet|solana|jsonrpc|graphql)$/i.test(seg)) return "REDACTED";
      return seg;
    });
    var pathChanged = segs.join("/") !== u.pathname;
    var qParts = [];
    var seenQ = {};
    u.searchParams.forEach(function (v, k) {
      var isBare = v === "" || k.length >= 16;
      var part = isBare ? "REDACTED" : (encodeURIComponent(k) + "=REDACTED");
      if (!seenQ[part]) { seenQ[part] = true; qParts.push(part); }
    });
    if (!hasCreds && !pathChanged && qParts.length === 0 && !u.hash) return raw;
    var query = qParts.length > 0 ? "?" + qParts.join("&") : "";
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
  function safeStr(v) { return typeof v === "string" ? v : ""; }
  function safeDisp(v) {
    if (typeof v === "string") return v;
    if (typeof v === "number" || typeof v === "boolean" || v === null || v === undefined) return String(v);
    return "[" + typeof v + "]";
  }
  var STANDARD_OBJ_PROTO = Object.create(null);
  ["constructor", "__defineGetter__", "__defineSetter__", "hasOwnProperty", "__lookupGetter__", "__lookupSetter__", "isPrototypeOf", "propertyIsEnumerable", "toString", "valueOf", "__proto__", "toLocaleString"].forEach(function (k) { STANDARD_OBJ_PROTO[k] = 1; });
  var REQUIRED_BUILTIN_PROTO_METHODS = [
    ["constructor", /^function\s+Object\s*\(\)\s*\{\s*\[native code\]\s*\}$/],
    ["hasOwnProperty", /^function\s+hasOwnProperty\s*\(\)\s*\{\s*\[native code\]\s*\}$/],
    ["isPrototypeOf", /^function\s+isPrototypeOf\s*\(\)\s*\{\s*\[native code\]\s*\}$/],
    ["propertyIsEnumerable", /^function\s+propertyIsEnumerable\s*\(\)\s*\{\s*\[native code\]\s*\}$/],
    ["toString", /^function\s+toString\s*\(\)\s*\{\s*\[native code\]\s*\}$/],
    ["valueOf", /^function\s+valueOf\s*\(\)\s*\{\s*\[native code\]\s*\}$/],
    ["toLocaleString", /^function\s+toLocaleString\s*\(\)\s*\{\s*\[native code\]\s*\}$/]
  ];
  function isBuiltinObjectProto(proto) {
    if (proto === Object.prototype) return true;
    if (!proto || Object.getPrototypeOf(proto) !== null) return false;
    if (Object.keys(proto).length !== 0) return false;
    var ctorDesc = Object.getOwnPropertyDescriptor(proto, "constructor");
    if (!ctorDesc || ctorDesc.enumerable || typeof ctorDesc.value !== "function" || ctorDesc.value.name !== "Object" || ctorDesc.value.prototype !== proto) return false;
    for (var mi = 0; mi < REQUIRED_BUILTIN_PROTO_METHODS.length; mi++) {
      var d = Object.getOwnPropertyDescriptor(proto, REQUIRED_BUILTIN_PROTO_METHODS[mi][0]);
      if (!d || d.enumerable || typeof d.value !== "function") return false;
      try {
        if (!REQUIRED_BUILTIN_PROTO_METHODS[mi][1].test(Function.prototype.toString.call(d.value))) return false;
      } catch (e) {
        return false;
      }
    }
    var names = Object.getOwnPropertyNames(proto);
    for (var i = 0; i < names.length; i++) {
      if (!Object.prototype.hasOwnProperty.call(STANDARD_OBJ_PROTO, names[i])) return false;
    }
    return Object.getOwnPropertySymbols(proto).length === 0;
  }
  function isPlainBundleObj(v) {
    if (!v || typeof v !== "object" || Array.isArray(v)) return false;
    if (Object.prototype.toString.call(v) !== "[object Object]") return false;
    var proto = Object.getPrototypeOf(v);
    return proto === null || isBuiltinObjectProto(proto);
  }
  function makeNullSet(keys) {
    var m = Object.create(null);
    for (var i = 0; i < keys.length; i++) m[keys[i]] = 1;
    return m;
  }
  function hasKey(map, k) {
    return typeof k === "string" && Object.prototype.hasOwnProperty.call(map, k);
  }
  function isForbiddenProtoKey(k) { return k === "__proto__" || k === "constructor" || k === "prototype"; }
  var AUDIT_BUNDLE_INTEGRITY_MODE_UNSIGNED = "hash-linked-unsigned";
  var AUDIT_BUNDLE_INTEGRITY_MODE_SIGNED = "hash-linked-ed25519-signed";
  var AUDIT_BUNDLE_TRUST_NOTE_UNSIGNED = "Unkeyed 5-layer SHA-256 integrity checksum: detects accidental mutation and cross-layer semantic inconsistency, NOT cryptographic publisher authenticity unless accompanied by a verified detached Ed25519 signature.";
  var BUNDLE_TOP_KEYS = makeNullSet([
    "schema", "toolVersion", "generatedAt", "hashAlgorithm", "canonicalization",
    "integrityMode", "trustNote", "signature",
    "subject", "mintLayer", "clusterLayer", "executionLayer", "partnerLayer",
    "notConfirmed", "notConfirmedSeal", "chain", "bundleSha256",
    "verification", "untrustedFields", "trustBoundary"
  ]);
  var SIGNATURE_KEYS = makeNullSet(["algorithm", "publicKey", "signatureBase64"]);
  var SEAL_KEYS = makeNullSet(["prevLayerHash", "layerHash"]);
  var CHAIN_ITEM_KEYS = makeNullSet(["index", "name", "layerHash"]);
  function hasForbiddenProtoKey(obj, seen, depth) {
    if (!obj || typeof obj !== "object") return false;
    var d = depth || 0;
    if (d > 64) throw new Error("Audit bundle nesting exceeds maximum depth");
    var s = seen || new WeakSet();
    if (s.has(obj)) return false;
    s.add(obj);
    if (Object.getOwnPropertySymbols(obj).length > 0) throw new Error("Unexpected own Symbol property in audit bundle");
    if (Array.isArray(obj)) {
      if (Object.getOwnPropertyNames(obj).length !== obj.length + 1) throw new Error("Array contains non-index own property in audit bundle");
      for (var ai = 0; ai < obj.length; ai++) {
        var ad = Object.getOwnPropertyDescriptor(obj, String(ai));
        if (!ad || !ad.enumerable || ad.get !== undefined || ad.set !== undefined) throw new Error("Sparse or accessor array element in audit bundle");
        if (hasForbiddenProtoKey(ad.value, s, d + 1)) return true;
      }
      return false;
    }
    if (!isPlainBundleObj(obj)) throw new Error("Non-plain object or custom prototype in audit bundle");
    var ks = Object.getOwnPropertyNames(obj);
    for (var i = 0; i < ks.length; i++) {
      if (isForbiddenProtoKey(ks[i])) return true;
      var pd = Object.getOwnPropertyDescriptor(obj, ks[i]);
      if (!pd || !pd.enumerable || pd.get !== undefined || pd.set !== undefined) {
        throw new Error('Non-enumerable or accessor property "' + ks[i] + '" in audit bundle');
      }
      if (hasForbiddenProtoKey(pd.value, s, d + 1)) return true;
    }
    return false;
  }
  function layerBody(layer) {
    var body = Object.create(null);
    if (Object.getOwnPropertySymbols(layer).length > 0) throw new Error("Unexpected Symbol key in bundle layer");
    Object.getOwnPropertyNames(layer).forEach(function (k) {
      if (isForbiddenProtoKey(k)) throw new Error('Forbidden prototype key "' + k + '" in bundle layer');
      var pd = Object.getOwnPropertyDescriptor(layer, k);
      if (!pd || !pd.enumerable || pd.get !== undefined || pd.set !== undefined) throw new Error('Non-enumerable or accessor property "' + k + '" in bundle layer');
      if (k !== "prevLayerHash" && k !== "layerHash") body[k] = pd.value;
    });
    return body;
  }
  function sealAuditBundle(o) {
    if (!isPlainBundleObj(o)) throw new TypeError("sealAuditBundle requires an options object");
    if (!isPlainBundleObj(o.subject)) throw new TypeError("sealAuditBundle requires a plain subject object");
    if (!Array.isArray(o.notConfirmed)) throw new TypeError("sealAuditBundle requires a notConfirmed array");
    function cleanLayer(l, name) {
      if (!isPlainBundleObj(l)) throw new TypeError("sealAuditBundle requires a plain " + name + " object");
      return layerBody(l);
    }
    var defaultVer = (typeof globalThis !== "undefined" && globalThis.SolScopeCore && typeof globalThis.SolScopeCore.VERSION === "string") ? globalThis.SolScopeCore.VERSION : "2.3.2";
    var toolVersion = o.toolVersion !== undefined ? o.toolVersion : defaultVer;
    var bodies = {
      mintLayer: cleanLayer(o.mintLayer, "mintLayer"),
      clusterLayer: cleanLayer(o.clusterLayer, "clusterLayer"),
      executionLayer: cleanLayer(o.executionLayer, "executionLayer"),
      partnerLayer: cleanLayer(o.partnerLayer, "partnerLayer"),
      notConfirmed: { items: o.notConfirmed }
    };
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
    var bundleSha256 = computeBundleSha256({ schema: AUDIT_BUNDLE_SCHEMA, toolVersion: toolVersion, generatedAt: o.generatedAt, subject: o.subject, layerHashes: chain.map(function (c) { return c.layerHash; }) });
    var hasSig = o.signature !== undefined && o.signature !== null;
    var outBundle = {
      schema: AUDIT_BUNDLE_SCHEMA,
      toolVersion: toolVersion,
      generatedAt: o.generatedAt,
      hashAlgorithm: "sha256",
      canonicalization: "json-sorted-keys-utf8",
      integrityMode: hasSig ? AUDIT_BUNDLE_INTEGRITY_MODE_SIGNED : AUDIT_BUNDLE_INTEGRITY_MODE_UNSIGNED,
      trustNote: hasSig
        ? "5-layer SHA-256 hash chain with detached Ed25519 signature over bundleSha256 (verify signature against trusted issuer publicKey)."
        : AUDIT_BUNDLE_TRUST_NOTE_UNSIGNED,
      subject: o.subject,
      mintLayer: Object.assign({}, bodies.mintLayer, sealed.mintLayer),
      clusterLayer: Object.assign({}, bodies.clusterLayer, sealed.clusterLayer),
      executionLayer: Object.assign({}, bodies.executionLayer, sealed.executionLayer),
      partnerLayer: Object.assign({}, bodies.partnerLayer, sealed.partnerLayer),
      notConfirmed: o.notConfirmed,
      notConfirmedSeal: sealed.notConfirmed,
      chain: chain,
      bundleSha256: bundleSha256
    };
    if (hasSig) outBundle.signature = o.signature;
    return outBundle;
  }
  function verifyAuditBundle(bundle) {
    var errors = [];
    var layers = [];
    if (!isPlainBundleObj(bundle)) return { ok: false, bundleSha256Matches: false, brokenAt: "bundle", layers: layers, errors: ["Bundle is not an object"] };
    var brokenAt = null;
    if (bundle.schema !== AUDIT_BUNDLE_SCHEMA) { errors.push('Unexpected schema "' + safeDisp(bundle.schema) + '"'); brokenAt = "schema"; }
    var prev = GENESIS_HASH;
    var recomputed = [];
    AUDIT_LAYER_ORDER.forEach(function (name, index) {
      var body, stored, storedPrev;
      try {
        if (name === "notConfirmed") {
          if (!isPlainBundleObj(bundle.notConfirmedSeal)) throw new Error("Missing or non-plain notConfirmedSeal");
          body = { items: bundle.notConfirmed };
          stored = bundle.notConfirmedSeal.layerHash;
          storedPrev = bundle.notConfirmedSeal.prevLayerHash;
        } else {
          var layer = bundle[name];
          if (!isPlainBundleObj(layer)) throw new Error("Missing or non-plain layer " + name);
          body = layerBody(layer);
          stored = layer.layerHash;
          storedPrev = layer.prevLayerHash;
        }
        var expected = computeLayerHash(index, name, prev, body);
        var ok = expected === stored && storedPrev === prev;
        layers.push({ index: index, name: name, ok: ok, expectedHash: expected, storedHash: typeof stored === "string" ? stored : null });
        if (!ok && brokenAt === null) {
          brokenAt = name;
          errors.push('Layer "' + name + '" hash mismatch (expected hash != stored hash)');
        }
        recomputed.push(expected);
        prev = expected;
      } catch (err) {
        layers.push({ index: index, name: name, ok: false, expectedHash: null, storedHash: null });
        if (brokenAt === null) brokenAt = name;
        errors.push(name + ": " + safeDisp(err && err.message || "layer error"));
        recomputed.push(null);
      }
    });
    var expectedBundle = null;
    try {
      expectedBundle = computeBundleSha256({ schema: bundle.schema, toolVersion: bundle.toolVersion, generatedAt: bundle.generatedAt, subject: bundle.subject, layerHashes: recomputed });
    } catch (err2) {
      errors.push("bundleSha256: " + safeDisp(err2 && err2.message || "hash error"));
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
    if (bundle.integrityMode !== undefined && bundle.integrityMode !== AUDIT_BUNDLE_INTEGRITY_MODE_UNSIGNED && bundle.integrityMode !== AUDIT_BUNDLE_INTEGRITY_MODE_SIGNED) {
      errors.push('Invalid bundle integrityMode "' + safeDisp(bundle.integrityMode) + '"');
      if (brokenAt === null) brokenAt = "metadata";
    }
    if (bundle.integrityMode === AUDIT_BUNDLE_INTEGRITY_MODE_SIGNED && !bundle.signature) {
      errors.push("Bundle claims hash-linked-ed25519-signed integrityMode without a detached signature");
      if (brokenAt === null) brokenAt = "signature";
    }
    if (bundle.trustNote !== undefined && typeof bundle.trustNote !== "string") {
      errors.push("Bundle trustNote must be a string when present");
      if (brokenAt === null) brokenAt = "metadata";
    }
    var signatureVerified = false;
    if (bundle.signature !== undefined && bundle.signature !== null) {
      if (!isPlainBundleObj(bundle.signature)) {
        errors.push("Bundle signature must be a plain object");
        if (brokenAt === null) brokenAt = "signature";
      } else {
        var sigKeys = Object.getOwnPropertyNames(bundle.signature);
        if (sigKeys.length !== 3 || sigKeys.some(function (k) { return !hasKey(SIGNATURE_KEYS, k); })) {
          errors.push("Bundle signature must contain exact keys: algorithm, publicKey, signatureBase64");
          if (brokenAt === null) brokenAt = "signature";
        } else if (bundle.signature.algorithm !== "ed25519" || typeof bundle.signature.publicKey !== "string" || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(bundle.signature.publicKey) || typeof bundle.signature.signatureBase64 !== "string" || !bundle.signature.signatureBase64) {
          errors.push("Bundle signature requires algorithm='ed25519', valid Solana Base58 publicKey, and signatureBase64");
          if (brokenAt === null) brokenAt = "signature";
        } else {
          signatureVerified = null;
        }
      }
    }
    if (typeof bundle.toolVersion !== "string" || !/^\d+\.\d+\.\d+(?:-[A-Za-z0-9.-]+)?$/.test(bundle.toolVersion)) {
      errors.push("Invalid or missing bundle toolVersion");
      if (brokenAt === null) brokenAt = "metadata";
    }
    if (typeof bundle.generatedAt !== "string" || !/^\d{4}-\d{2}-\d{2}T/.test(bundle.generatedAt) || Number.isNaN(Date.parse(bundle.generatedAt))) {
      errors.push("Invalid or missing bundle generatedAt ISO timestamp");
      if (brokenAt === null) brokenAt = "metadata";
    }
    var topKeys = Object.getOwnPropertyNames(bundle);
    if (topKeys.some(function (k) { return !hasKey(BUNDLE_TOP_KEYS, k); })) {
      errors.push("Unexpected unhashed top-level key(s) in audit bundle");
      if (brokenAt === null) brokenAt = "schema";
    }
    if (isPlainBundleObj(bundle.notConfirmedSeal)) {
      var sealKeys = Object.getOwnPropertyNames(bundle.notConfirmedSeal);
      if (sealKeys.length !== 2 || sealKeys.some(function (k) { return !hasKey(SEAL_KEYS, k); })) {
        errors.push("Unexpected unhashed key(s) in notConfirmedSeal");
        if (brokenAt === null) brokenAt = "notConfirmed";
      }
    }
    try {
      if (hasForbiddenProtoKey(bundle)) {
        errors.push("Forbidden prototype-polluting key detected in audit bundle");
        if (brokenAt === null) brokenAt = "prototype";
      }
    } catch (err3) {
      errors.push("Prototype/structure scan failed: " + safeDisp(err3 && err3.message || "invalid object graph"));
      if (brokenAt === null) brokenAt = "prototype";
    }
    var chainOk = Array.isArray(bundle.chain) && bundle.chain.length === AUDIT_LAYER_ORDER.length && bundle.chain.every(function (c, i) {
      if (!isPlainBundleObj(c)) return false;
      var ck = Object.getOwnPropertyNames(c);
      if (ck.length !== 3 || ck.some(function (k) { return !hasKey(CHAIN_ITEM_KEYS, k); })) return false;
      return c.index === i && c.layerHash === recomputed[i] && c.name === AUDIT_LAYER_ORDER[i];
    });
    if (!chainOk && brokenAt === null) {
      brokenAt = "chain";
      errors.push("chain[] index does not match recomputed layer hashes");
    }
    var hashChainOk = errors.length === 0 && layers.every(function (l) { return l.ok; }) && bundleSha256Matches && chainOk;
    var semanticErrors;
    try {
      semanticErrors = validateAuditBundleSemantics(bundle);
    } catch (err4) {
      semanticErrors = ["Semantic validation failed: " + safeDisp(err4 && err4.message || "malformed bundle")];
    }
    var semanticOk = semanticErrors.length === 0;
    if (!semanticOk) {
      for (var si = 0; si < semanticErrors.length; si++) errors.push(semanticErrors[si]);
      if (brokenAt === null) brokenAt = "semantics";
    }
    var ok2 = hashChainOk && semanticOk;
    var trustLevel = !ok2
      ? "INVALID"
      : (bundle.subject && bundle.subject.mockMode ? "HASH_AND_SEMANTICS_VERIFIED_OFFLINE_MOCK" : "HASH_AND_SEMANTICS_VERIFIED_UNSIGNED");
    return { ok: ok2, hashChainOk: hashChainOk, semanticOk: semanticOk, integrityMode: AUDIT_BUNDLE_INTEGRITY_MODE_UNSIGNED, signatureVerified: signatureVerified, trustNote: AUDIT_BUNDLE_TRUST_NOTE_UNSIGNED, trustLevel: trustLevel, bundleSha256Matches: bundleSha256Matches, expectedBundleSha256: expectedBundle, brokenAt: brokenAt, layers: layers, errors: errors, semanticErrors: semanticErrors };
  }
  function validateAuditBundleSemantics(bundle) {
    var errs = [];
    if (!isPlainBundleObj(bundle)) return ["Bundle is not an object"];
    if (!isPlainBundleObj(bundle.subject)) {
      errs.push("Bundle subject must be a non-null plain object");
    } else if (typeof bundle.subject.mockMode !== "boolean") {
      errs.push("Bundle subject.mockMode must be a boolean");
    }
    if (!Array.isArray(bundle.notConfirmed)) {
      errs.push("Bundle notConfirmed must be an array");
    }
    var ml = bundle.mintLayer;
    var cl = bundle.clusterLayer;
    var el = bundle.executionLayer;
    var pl = bundle.partnerLayer;
    var isMock = Boolean(bundle.subject && bundle.subject.mockMode === true);
    var VALID_VERDICTS = makeNullSet(["ALLOW", "LIMIT", "BLOCK"]);
    var VALID_CL_VERDICTS = makeNullSet(["CABAL_ALERT", "COORDINATED_OBSERVATION", "INDEPENDENT_PASS", "INCONCLUSIVE", "UNAVAILABLE"]);
    var VALID_FW_V = makeNullSet(["SAFE", "WARN", "DRAINER_BLOCK", "REJECTED"]);
    var VALID_FW_SEVS = makeNullSet(["CRITICAL", "HIGH", "MEDIUM", "LOW", "INFO"]);
    var VALID_GD = makeNullSet(["ALLOW", "WARN", "DENY"]);
    var OFFLINE_MARKER_RE = /offline|mock|fixture/i;
    var UNCONDITIONAL_HARDBLOCK_FACTORS = makeNullSet(["t22-paused", "t22-non-transferable", "t22-default-frozen", "t22-malformed-extension", "t22-transfer-hook-untrusted", "liquidity-none"]);
    var FORBIDDEN_LIVE_NOT_CONFIRMED = makeNullSet(["live_mainnet_state_not_queried_mock_mode", "partner_payloads_are_offline_contract_fixtures", "tx_firewall_verdict_from_offline_fixture", "simulate_transaction_offline_fixture"]);

    var _subjMintRaw = bundle.subject && typeof bundle.subject.mint === "string" ? bundle.subject.mint : "";
    if (_subjMintRaw !== _subjMintRaw.trim()) errs.push("subject.mint must not contain leading or trailing whitespace");
    var _subjMint = _subjMintRaw.trim();
    var _hasMintClaims = Boolean(isPlainBundleObj(ml) && (ml.included === true || ml.risk !== undefined || ml.mint != null || ml.tradeTicket !== undefined || ml.rawAccountHashSource !== undefined || ml.rawAccountSha256 != null || /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(_subjMint)));
    if (isPlainBundleObj(ml) && ml.included === false && _hasMintClaims) {
      errs.push("mintLayer.included=false cannot coexist with mint/risk/tradeTicket/subject.mint claims");
    }
    if (!isMock && Array.isArray(bundle.notConfirmed)) {
      for (var nci = 0; nci < bundle.notConfirmed.length; nci++) {
        var ncv = bundle.notConfirmed[nci];
        var ncc = typeof ncv === "string" ? ncv : (ncv && typeof ncv === "object" && typeof ncv.code === "string" ? ncv.code : null);
        if (ncc && hasKey(FORBIDDEN_LIVE_NOT_CONFIRMED, ncc)) {
          errs.push('Live audit bundle cannot contain offline/mock notConfirmed marker "' + ncc + '"');
        }
      }
    }
    if (isMock && ml && ml.tradeTicket && ml.tradeTicket.provenance && ml.tradeTicket.provenance.sourceMode === "live-rpc") {
      errs.push("Mock audit bundle cannot claim tradeTicket.provenance.sourceMode=live-rpc");
    }
    if (
      !isMock &&
      isPlainBundleObj(ml) &&
      (ml.mockMode === true ||
        OFFLINE_MARKER_RE.test(safeStr(ml.sourceMode)) ||
        (ml.tlvByteOffsetTable && OFFLINE_MARKER_RE.test(safeStr(ml.tlvByteOffsetTable.offsetsSource))) ||
        (ml.tradeTicket && (ml.tradeTicket.mockMode === true || /^FIXTURE\b/i.test(safeStr(ml.tradeTicket.exitCost && ml.tradeTicket.exitCost.value)))) ||
        (ml.tradeTicket && ml.tradeTicket.provenance && (ml.tradeTicket.provenance.mockMode === true || OFFLINE_MARKER_RE.test(safeStr(ml.tradeTicket.provenance.sourceMode)) || OFFLINE_MARKER_RE.test(safeStr(ml.tradeTicket.provenance.mode)))))
    ) {
      errs.push("Live audit bundle cannot carry offline/mock mintLayer or tradeTicket provenance markers");
    }
    var _isRealMint = Boolean(isPlainBundleObj(ml) && ml.included !== false && _hasMintClaims);
    if (_isRealMint) {
      if (_subjMint && ml.mint !== _subjMint) errs.push('mintLayer.mint "' + safeDisp(ml.mint) + '" disagrees with subject.mint "' + _subjMint + '"');
      else if (!_subjMint && typeof ml.mint === "string" && ml.mint.length > 0) errs.push('mintLayer.mint "' + ml.mint + '" requires matching subject.mint');
      if (ml.rawAccountSha256 !== undefined && ml.rawAccountSha256 !== null) {
        if (typeof ml.rawAccountSha256 !== "string" || !/^[0-9a-f]{64}$/.test(ml.rawAccountSha256)) {
          errs.push("mintLayer.rawAccountSha256 must be a valid 64-character lowercase hex SHA-256 string");
        }
      }
      var r = isPlainBundleObj(ml.risk) ? ml.risk : {};
      var score = typeof r.score === "number" && Number.isFinite(r.score) ? r.score : null;
      var roundedScore = null;
      if (score === null || score < 0 || score > 100) {
        errs.push("mintLayer.risk.score must be a finite number in 0..100");
      } else {
        roundedScore = Math.max(0, Math.min(100, Math.round(score)));
        var expectedTier = roundedScore >= 70 ? "CRITICAL" : roundedScore >= 50 ? "HIGH" : roundedScore >= 30 ? "ELEVATED" : roundedScore >= 15 ? "MODERATE" : "LOW";
        if (typeof r.tier !== "string" || r.tier !== expectedTier) errs.push('mintLayer.risk.tier "' + safeDisp(r.tier) + '" contradicts score ' + score + " (expected " + expectedTier + ")");
        if (!hasKey(VALID_VERDICTS, r.verdict)) {
          errs.push('mintLayer.risk.verdict "' + safeDisp(r.verdict) + '" must be one of ALLOW, LIMIT, BLOCK');
        } else {
          if (roundedScore >= 50 && r.verdict !== "BLOCK") errs.push('mintLayer.risk.verdict "' + r.verdict + '" contradicts rounded score ' + roundedScore + " (must be BLOCK)");
          if (roundedScore >= 30 && roundedScore < 50 && r.verdict !== "LIMIT" && r.verdict !== "BLOCK") errs.push('mintLayer.risk.verdict "' + r.verdict + '" contradicts rounded score ' + roundedScore + " (must be LIMIT or BLOCK)");
        }
      }
      if (isPlainBundleObj(ml.tlvByteOffsetTable)) {
        var tlvEntries = Array.isArray(ml.tlvByteOffsetTable.entries) ? ml.tlvByteOffsetTable.entries : [];
        var hasMalformedTlv = Boolean(ml.tlvByteOffsetTable.decodeError);
        for (var tei = 0; tei < tlvEntries.length && !hasMalformedTlv; tei++) {
          var te = tlvEntries[tei];
          if (te && typeof te === "object" && (te.truncated === true || Boolean(te.decodeError))) hasMalformedTlv = true;
        }
        if (hasMalformedTlv && r.verdict !== "BLOCK") {
          errs.push('mintLayer.risk.verdict "' + safeDisp(r.verdict) + '" contradicts malformed/truncated TLV table (must be BLOCK)');
        }
      }
      var hasValidHardBlocks = Array.isArray(r.hardBlocks) && r.hardBlocks.length > 0;
      if (r.hardBlocks !== undefined && !Array.isArray(r.hardBlocks)) {
        errs.push("mintLayer.risk.hardBlocks must be an array when present");
      } else if (Array.isArray(r.hardBlocks)) {
        for (var hbi = 0; hbi < r.hardBlocks.length; hbi++) {
          if (typeof r.hardBlocks[hbi] !== "string" || r.hardBlocks[hbi].trim().length === 0) {
            errs.push("mintLayer.risk.hardBlocks elements must be non-empty strings");
            break;
          }
        }
        if (r.hardBlocks.length > 0 && r.verdict !== "BLOCK") {
          errs.push('mintLayer.risk.verdict "' + safeDisp(r.verdict) + '" contradicts active hardBlocks [' + r.hardBlocks.map(safeDisp).join(", ") + "]");
        }
      }
      if (r.transferTaxFloorApplied === true && r.verdict === "ALLOW") {
        errs.push("mintLayer.risk.verdict ALLOW contradicts transferTaxFloorApplied=true");
      }
      var hasUnconditionalHbFactor = false;
      if (r.activeFactors !== undefined && !Array.isArray(r.activeFactors)) {
        errs.push("mintLayer.risk.activeFactors must be an array when present");
      } else if (Array.isArray(r.activeFactors) && score !== null) {
        var factorSum = 0;
        var badFactor = false;
        for (var fi = 0; fi < r.activeFactors.length; fi++) {
          var af = r.activeFactors[fi];
          if (!af || typeof af !== "object" || Array.isArray(af) || typeof af.points !== "number" || !Number.isFinite(af.points) || af.points < 0) { badFactor = true; break; }
          if (hasKey(UNCONDITIONAL_HARDBLOCK_FACTORS, af.id)) hasUnconditionalHbFactor = true;
          factorSum += af.points;
        }
        if (badFactor) errs.push("mintLayer.risk.activeFactors contains non-finite or negative points");
        else if (Math.min(100, factorSum) > score + 1 && score < 100) errs.push("mintLayer.risk.score (" + score + ") is lower than sum of activeFactors (" + factorSum + ")");
        if (hasUnconditionalHbFactor && r.verdict !== "BLOCK") errs.push('mintLayer.risk.verdict "' + safeDisp(r.verdict) + '" contradicts unconditional hard-block factor in activeFactors (must be BLOCK)');
      }
      if (r.verdict === "BLOCK" && roundedScore !== null && roundedScore < 50 && !hasValidHardBlocks && !hasUnconditionalHbFactor && (!cl || cl.verdict !== "CABAL_ALERT")) {
        errs.push('mintLayer.risk.verdict "BLOCK" with score ' + score + " < 50 requires non-empty hardBlocks or CABAL_ALERT");
      }
      if (ml.tradeTicket !== undefined && ml.tradeTicket !== null) {
        if (!isPlainBundleObj(ml.tradeTicket)) {
          errs.push("mintLayer.tradeTicket must be a plain object when present");
        } else {
          var tt = ml.tradeTicket;
          if (typeof tt.mint === "string" && typeof ml.mint === "string" && tt.mint !== ml.mint) {
            errs.push('mintLayer.tradeTicket.mint "' + tt.mint + '" disagrees with mintLayer.mint "' + ml.mint + '"');
          }
          if ("verdict" in tt && (!tt.verdict || typeof tt.verdict !== "string" || (r.verdict && tt.verdict !== r.verdict))) {
            errs.push('mintLayer.tradeTicket.verdict "' + safeDisp(tt.verdict) + '" disagrees with mintLayer.risk.verdict "' + safeDisp(r.verdict) + '"');
          }
          if ("executionVerdict" in tt && (!tt.executionVerdict || typeof tt.executionVerdict !== "string" || (r.verdict && tt.executionVerdict !== r.verdict))) {
            errs.push('mintLayer.tradeTicket.executionVerdict "' + safeDisp(tt.executionVerdict) + '" disagrees with mintLayer.risk.verdict "' + safeDisp(r.verdict) + '"');
          }
          if ("riskScore" in tt && (typeof tt.riskScore !== "number" || !Number.isFinite(tt.riskScore) || (score !== null && tt.riskScore !== score))) {
            errs.push("mintLayer.tradeTicket.riskScore (" + safeDisp(tt.riskScore) + ") disagrees with mintLayer.risk.score (" + score + ")");
          }
          if ("riskTier" in tt && (!tt.riskTier || typeof tt.riskTier !== "string" || (r.tier && tt.riskTier !== r.tier))) {
            errs.push('mintLayer.tradeTicket.riskTier "' + safeDisp(tt.riskTier) + '" disagrees with mintLayer.risk.tier "' + safeDisp(r.tier) + '"');
          }
          if ("hardBlocks" in tt) {
            var badTtHb = !Array.isArray(tt.hardBlocks);
            if (!badTtHb) {
              for (var thbi = 0; thbi < tt.hardBlocks.length; thbi++) {
                if (typeof tt.hardBlocks[thbi] !== "string" || tt.hardBlocks[thbi].trim().length === 0) { badTtHb = true; break; }
              }
            }
            if (badTtHb) errs.push("mintLayer.tradeTicket.hardBlocks must be an array of non-empty strings when present");
            else if (tt.hardBlocks.length > 0 && r.verdict !== "BLOCK") errs.push('mintLayer.tradeTicket.hardBlocks [' + tt.hardBlocks.map(safeDisp).join(", ") + '] contradicts mintLayer.risk.verdict "' + safeDisp(r.verdict) + '"');
          }
          if (r.verdict === "ALLOW" && ((tt.drain && tt.drain.status === "danger") || (tt.cabal && tt.cabal.status === "danger") || (tt.tax && tt.tax.status === "danger") || (tt.exitCost && tt.exitCost.status === "danger"))) {
            errs.push("mintLayer.risk.verdict ALLOW contradicts danger drain/cabal/tax/exitCost status in tradeTicket");
          }
        }
      }
      if (isMock && ml.rawAccountHashSource === "live-rpc-account-bytes") errs.push("Mock audit bundle cannot claim rawAccountHashSource=live-rpc-account-bytes");
      if (!isMock && (ml.mockMode === true || OFFLINE_MARKER_RE.test(safeStr(ml.rawAccountHashSource)) || OFFLINE_MARKER_RE.test(safeStr(ml.tradeTicket && ml.tradeTicket.exitCost && ml.tradeTicket.exitCost.live && ml.tradeTicket.exitCost.live.source)))) {
        errs.push("Live audit bundle cannot carry offline/mock mintLayer markers");
      }
    }
    if (isPlainBundleObj(cl)) {
      var clHasClaims = Boolean(cl.verdict !== undefined || (Array.isArray(cl.clusters) && cl.clusters.length > 0) || cl.largestCluster != null || (cl.creatorLink && cl.creatorLink.detected === true));
      if (cl.included === false && clHasClaims) {
        errs.push("clusterLayer.included=false cannot coexist with cluster verdict or cluster findings");
      } else if (cl.included !== false) {
        if (!hasKey(VALID_CL_VERDICTS, cl.verdict)) {
          errs.push('clusterLayer.verdict "' + safeDisp(cl.verdict) + '" must be one of CABAL_ALERT, COORDINATED_OBSERVATION, INDEPENDENT_PASS, INCONCLUSIVE, UNAVAILABLE');
        }
      }
      if (!isMock && (cl.mockMode === true || (cl.provenance && cl.provenance.mockMode === true) || OFFLINE_MARKER_RE.test(safeStr(cl.sourceMode)) || OFFLINE_MARKER_RE.test(safeStr(cl.provenance && cl.provenance.mode)) || OFFLINE_MARKER_RE.test(safeStr(cl.provenance && cl.provenance.sourceMode)) || OFFLINE_MARKER_RE.test(safeStr(cl.solscanSourceLabel)))) {
        errs.push("Live audit bundle mixes an offline-fixture clusterLayer");
      }
      if (isMock && (/^live-/i.test(safeStr(cl.sourceMode)) || /^live-/i.test(safeStr(cl.provenance && cl.provenance.mode)) || /^live-/i.test(safeStr(cl.provenance && cl.provenance.sourceMode)))) {
        errs.push("Mock audit bundle cannot claim live clusterLayer provenance");
      }
      var lcCount = cl.largestCluster && typeof cl.largestCluster === "object" && typeof cl.largestCluster.walletCount === "number" && Number.isFinite(cl.largestCluster.walletCount) ? cl.largestCluster.walletCount : 0;
      var hasCollapseEvidence =
        lcCount >= 2 ||
        (typeof cl.collapseRatio === "number" && Number.isFinite(cl.collapseRatio) && cl.collapseRatio > 0) ||
        (typeof cl.collapsePct === "number" && Number.isFinite(cl.collapsePct) && cl.collapsePct > 0) ||
        (typeof cl.hhiDelta === "number" && Number.isFinite(cl.hhiDelta) && cl.hhiDelta > 0) ||
        (Array.isArray(cl.clusters) && cl.clusters.length > 0) ||
        Boolean(cl.creatorLink && cl.creatorLink.detected === true);
      if ((cl.verdict === "UNAVAILABLE" || cl.verdict === "INCONCLUSIVE") && hasCollapseEvidence) {
        errs.push("clusterLayer claims " + cl.verdict + " despite creatorLink/cluster collapse evidence");
      }
      if (cl.verdict === "INDEPENDENT_PASS") {
        var total = cl.analyzedWalletCount;
        var fc = cl.funderCoverage ? cl.funderCoverage.covered : undefined;
        var fcTotal = cl.funderCoverage ? cl.funderCoverage.total : undefined;
        var tc = cl.timingCoverage ? cl.timingCoverage.covered : undefined;
        var tcTotal = cl.timingCoverage ? cl.timingCoverage.total : undefined;
        var rawPubF = cl.walletsWithPublicFunder === undefined ? 0 : cl.walletsWithPublicFunder;
        var pubF = typeof rawPubF === "number" && Number.isFinite(rawPubF)
          ? Math.max(rawPubF, Array.isArray(cl.excludedPublicFunders) ? cl.excludedPublicFunders.length : 0)
          : rawPubF;
        var unresOk = Array.isArray(cl.unresolvedWallets);
        var exclMap = makeNullSet(["amm_pool_excluded", "protocol_pda_excluded"]);
        var unres = unresOk ? cl.unresolvedWallets.filter(function (u) {
          if (!u || typeof u !== "object" || Array.isArray(u)) return true;
          if (hasKey(exclMap, u.reason)) return false;
          return true;
        }).length : -1;
        var hasNodeUnvPda = Array.isArray(cl.nodes) && cl.nodes.some(function (n) { return n && typeof n === "object" && (n.ownerOnCurve === false || n.ownerType === "unverified-pda" || n.ownerType === "multisig-pda") && !n.verifiedProtocol; });
        var hasUnvPda = Boolean((cl.creatorLink && cl.creatorLink.unverifiedPdaWarning) || hasNodeUnvPda);
        var actorsMatch =
          Number.isInteger(cl.effectiveActorCount) &&
          cl.effectiveActorCount === total &&
          (cl.atMostEffectiveActors === undefined || cl.atMostEffectiveActors === null || (Number.isInteger(cl.atMostEffectiveActors) && cl.atMostEffectiveActors === total));
        if (!Number.isInteger(total) || !Number.isInteger(fc) || !Number.isInteger(tc) || fcTotal !== total || tcTotal !== total || typeof pubF !== "number" || !Number.isFinite(pubF) || pubF !== 0 || !unresOk || total < 2 || fc !== total || tc !== total || unres > 0 || hasUnvPda || hasCollapseEvidence || !actorsMatch) {
          errs.push("clusterLayer claims INDEPENDENT_PASS with incomplete coverage or contradictory cluster collapse");
        }
      }
      if (cl.verdict === "CABAL_ALERT" && _isRealMint && (!ml || !ml.risk || ml.risk.verdict !== "BLOCK")) {
        errs.push('mintLayer verdict "' + safeDisp(ml && ml.risk && ml.risk.verdict) + '" contradicts clusterLayer CABAL_ALERT (must be BLOCK)');
      }
    }
    if (el !== undefined && el !== null && !isPlainBundleObj(el)) {
      errs.push("executionLayer must be a plain object");
    } else if (isPlainBundleObj(el)) {
      if (el.included !== true && (el.txFirewall != null || el.agentPolicyGate != null)) {
        errs.push("executionLayer.included must be true when txFirewall or agentPolicyGate payloads are present");
      } else if (el.included === true) {
        var fw = el.txFirewall;
        var gate = el.agentPolicyGate;
        if (!isPlainBundleObj(fw)) {
          errs.push("executionLayer.included=true requires txFirewall plain object payload");
        } else {
          if (!hasKey(VALID_FW_V, fw.verdict)) {
            errs.push('executionLayer.txFirewall.verdict "' + safeDisp(fw.verdict) + '" must be one of SAFE, WARN, DRAINER_BLOCK, REJECTED');
          }
          if (fw.riskScore !== undefined && fw.riskScore !== null && (typeof fw.riskScore !== "number" || !Number.isFinite(fw.riskScore) || fw.riskScore < 0 || fw.riskScore > 100)) {
            errs.push("executionLayer.txFirewall.riskScore (" + safeDisp(fw.riskScore) + ") must be a finite number in 0..100");
          }
          if (fw.allowSign === true && fw.verdict !== "SAFE") errs.push('executionLayer.txFirewall has verdict "' + safeDisp(fw.verdict) + '" with allowSign=true');
          var fwFindings = [];
          var hasFwCrit = false;
          var hasFwHigh = false;
          if (fw.findings !== undefined) {
            if (!Array.isArray(fw.findings)) {
              errs.push("executionLayer.txFirewall.findings must be an array when present");
            } else {
              fwFindings = fw.findings;
              var ptsSum = 0;
              var badFinding = false;
              for (var ffi = 0; ffi < fwFindings.length; ffi++) {
                var ff = fwFindings[ffi];
                if (!isPlainBundleObj(ff)) { badFinding = true; break; }
                var fsev = safeStr(ff.severity !== undefined && ff.severity !== null ? ff.severity : ff.sev).trim().toUpperCase();
                if (!hasKey(VALID_FW_SEVS, fsev)) { badFinding = true; break; }
                if (fsev === "CRITICAL") hasFwCrit = true;
                if (fsev === "HIGH") hasFwHigh = true;
                if (ff.points !== undefined && ff.points !== null) {
                  if (typeof ff.points !== "number" || !Number.isFinite(ff.points) || ff.points < 0) { badFinding = true; break; }
                  ptsSum += ff.points;
                }
              }
              if (badFinding) {
                errs.push("executionLayer.txFirewall.findings contains invalid finding object, severity, or points");
              } else if (typeof fw.riskScore === "number" && Number.isFinite(fw.riskScore) && Math.min(100, ptsSum) > fw.riskScore + 1 && fw.riskScore < 100) {
                errs.push("executionLayer.txFirewall.riskScore (" + fw.riskScore + ") is lower than sum of findings points (" + ptsSum + ")");
              }
            }
          }
          var hasSimErr = Boolean(fw.simulation && typeof fw.simulation === "object" && fw.simulation.err !== undefined && fw.simulation.err !== null);
          var hasSimMismatch = Boolean(fw.simulation && fw.simulation.balanceDelta && fw.simulation.balanceDelta.mismatch === true);
          var rawUnexpLoss = fw.simulation && fw.simulation.balanceDelta ? fw.simulation.balanceDelta.unexplainedSolLossLamports : null;
          var hasUnexpLoss = (typeof rawUnexpLoss === "number" && Number.isFinite(rawUnexpLoss) && rawUnexpLoss > 0) || (typeof rawUnexpLoss === "string" && /^\d+$/.test(rawUnexpLoss) && BigInt(rawUnexpLoss) > 0n);
          var hasSimContradiction = Boolean(fw.simulation && fw.simulation.executed === false && fw.simulation.balanceDelta && fw.simulation.balanceDelta.evaluated === true);
          var fwOutSol = fw.decodedOutflow && typeof fw.decodedOutflow.solOutLamports === "string" && /^\d+$/.test(fw.decodedOutflow.solOutLamports) ? BigInt(fw.decodedOutflow.solOutLamports) : 0n;
          var fwHasExtOut = Boolean((fwOutSol > 0n && Array.isArray(fw.decodedOutflow && fw.decodedOutflow.recipients) && fw.decodedOutflow.recipients.length > 0) || (Array.isArray(fw.decodedOutflow && fw.decodedOutflow.unknownPrograms) && fw.decodedOutflow.unknownPrograms.length > 0));
          if ((fw.verdict === "SAFE" || fw.allowSign === true) && (fwFindings.length > 0 || fwHasExtOut || (typeof fw.riskScore === "number" && fw.riskScore >= 15) || hasSimErr || hasSimMismatch || hasUnexpLoss || hasSimContradiction)) {
            errs.push('executionLayer.txFirewall claims verdict="' + safeDisp(fw.verdict) + '" / allowSign=' + safeDisp(fw.allowSign) + " despite contradictory findings/riskScore/simulation");
          }
          if (fw.verdict === "WARN" && (hasFwCrit || (hasFwHigh && (typeof fw.riskScore !== "number" || !Number.isFinite(fw.riskScore) || fw.riskScore >= 50 || ptsSum >= 50)) || hasSimMismatch || hasUnexpLoss)) {
            errs.push("executionLayer.txFirewall claims WARN despite CRITICAL/HIGH>=50 finding or simulation balance-delta mismatch");
          }
          if (!isMock && (fw.mockMode === true || OFFLINE_MARKER_RE.test(safeStr(fw.source)) || OFFLINE_MARKER_RE.test(safeStr(fw.sourceMode)) || Boolean(fw.mockPreset) || OFFLINE_MARKER_RE.test(safeStr(fw.simulation && fw.simulation.source)) || (fw.simulation && fw.simulation.executed && fw.simulation.source !== "live-rpc"))) {
            errs.push("Live audit bundle mixes an offline fixture txFirewall or simulation into executionLayer");
          }
          var hasPosOfflineTx = Boolean(fw.mockMode === true || (typeof fw.mockPreset === "string" && fw.mockPreset.length > 0) || OFFLINE_MARKER_RE.test(safeStr(fw.source)) || OFFLINE_MARKER_RE.test(safeStr(fw.sourceMode)));
          if (isMock && (!hasPosOfflineTx || fw.mockMode === false || fw.source === "mainnet-signature" || fw.sourceMode === "live-tx" || fw.sourceMode === "live-rpc-signature" || (fw.simulation && fw.simulation.source === "live-rpc") || (fw.source === "raw-base64" && !fw.mockMode && !fw.mockPreset && !OFFLINE_MARKER_RE.test(safeStr(fw.sourceMode))))) {
            errs.push("Mock audit bundle cannot mix live mainnet/raw-base64 executionLayer or live-rpc simulation");
          }
          if (gate !== undefined && gate !== null) {
            if (!isPlainBundleObj(gate)) {
              errs.push("executionLayer.agentPolicyGate must be a plain object when present");
            } else {
              if (!hasKey(VALID_GD, gate.decision)) {
                errs.push('executionLayer.agentPolicyGate.decision "' + safeDisp(gate.decision) + '" must be one of ALLOW, WARN, DENY');
              }
              if (gate.allowSign === true && fw.allowSign !== true) errs.push("executionLayer.agentPolicyGate allows signing when txFirewall did not approve signing");
              if (gate.allowSign === true && gate.decision !== "ALLOW") errs.push('executionLayer.agentPolicyGate has decision="' + safeDisp(gate.decision) + '" with allowSign=true');
              var killActive = gate.killSwitchActive === true || Boolean(gate.policy && (gate.policy.killSwitchActive === true || gate.policy.killSwitch === true));
              if (gate.decision === "ALLOW" && (gate.allowSign !== true || killActive || fw.allowSign !== true || fw.verdict !== "SAFE")) {
                errs.push("executionLayer.agentPolicyGate decision=ALLOW contradicts allowSign/killSwitchActive/txFirewall state");
              }
              if (gate.decision === "WARN" && (killActive || fw.verdict === "DRAINER_BLOCK" || fw.verdict === "REJECTED")) {
                errs.push("executionLayer.agentPolicyGate decision=WARN contradicts killSwitchActive or DRAINER_BLOCK/REJECTED txFirewall verdict");
              }
              if (killActive && gate.allowSign === true) errs.push("executionLayer.agentPolicyGate allows signing while killSwitchActive=true");
              if (gate.violationCodes !== undefined) {
                var badVc = !Array.isArray(gate.violationCodes);
                if (!badVc) {
                  for (var vci = 0; vci < gate.violationCodes.length; vci++) {
                    if (typeof gate.violationCodes[vci] !== "string" || gate.violationCodes[vci].trim().length === 0) { badVc = true; break; }
                  }
                }
                if (badVc) errs.push("executionLayer.agentPolicyGate.violationCodes must be an array of non-empty strings when present");
                else if (gate.violationCodes.length > 0 && (gate.decision === "ALLOW" || gate.allowSign === true)) errs.push("executionLayer.agentPolicyGate cannot ALLOW signing with non-empty violationCodes");
              }
              if (gate.onChainEnforcement !== false || gate.advisoryOnly !== true) errs.push("executionLayer.agentPolicyGate must declare advisoryOnly=true and onChainEnforcement=false");
            }
          }
        }
      }
    }
    if (isPlainBundleObj(pl)) {
      var pSecs = [pl.solscan, pl.birdeye, pl.rpc, pl.solscanL2Capture];
      if (!isMock) {
        var hasOffP = /^mock:\/\//i.test(safeStr(pl.rpc && pl.rpc.endpoint).trim());
        for (var psi = 0; psi < pSecs.length && !hasOffP; psi++) {
          var psec = pSecs[psi];
          if (!psec || typeof psec !== "object") continue;
          if (psec.mockMode === true || OFFLINE_MARKER_RE.test(safeStr(psec.sourceMode)) || OFFLINE_MARKER_RE.test(safeStr(psec.mode)) || OFFLINE_MARKER_RE.test(safeStr(psec.provider))) { hasOffP = true; break; }
          if (Array.isArray(psec.endpointsCalled)) {
            for (var epi = 0; epi < psec.endpointsCalled.length; epi++) {
              if (/^mock:/i.test(safeStr(psec.endpointsCalled[epi]).trim())) { hasOffP = true; break; }
            }
          }
        }
        if (hasOffP) errs.push("Live audit bundle mixes offline-contract-fixture partner/RPC payloads");
      } else {
        for (var msi = 0; msi < pSecs.length; msi++) {
          if (pSecs[msi] && typeof pSecs[msi] === "object" && pSecs[msi].sourceMode === "live-keyed") {
            errs.push("Mock audit bundle cannot claim live-keyed partnerLayer payloads");
            break;
          }
        }
      }
    }
    return errs;
  }

  root.SolScopeBundle = {
    AUDIT_BUNDLE_SCHEMA: AUDIT_BUNDLE_SCHEMA,
    GENESIS_HASH: GENESIS_HASH,
    AUDIT_LAYER_ORDER: AUDIT_LAYER_ORDER,
    sha256Hex: sha256Hex,
    sha256Bytes: sha256Bytes,
    sha256BytesHex: sha256BytesHex,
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
    verifyAuditBundle: verifyAuditBundle,
    validateAuditBundleSemantics: validateAuditBundleSemantics
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
