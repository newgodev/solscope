// Deterministic canonical JSON serialization and pure-JS FIPS 180-4 SHA-256 hashing.
// Bit-for-bit identical to Node node:crypto across both Node and Browser with zero dependencies.

import { bytesToHex, utf8Encode } from "./bytes.js";

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
]);

export function sha256Bytes(inputBytes) {
  let data;
  if (inputBytes instanceof Uint8Array) {
    data = inputBytes;
  } else if (inputBytes instanceof ArrayBuffer || (typeof SharedArrayBuffer !== "undefined" && inputBytes instanceof SharedArrayBuffer)) {
    data = new Uint8Array(inputBytes);
  } else if (ArrayBuffer.isView(inputBytes)) {
    data = new Uint8Array(inputBytes.buffer, inputBytes.byteOffset, inputBytes.byteLength);
  } else if (Array.isArray(inputBytes) && inputBytes.every((b) => typeof b === "number" && Number.isInteger(b) && b >= 0 && b <= 255)) {
    data = Uint8Array.from(inputBytes);
  } else {
    throw new TypeError("sha256Bytes requires a Uint8Array, ArrayBuffer, ArrayBufferView, or byte array");
  }
  const len = data.length;
  const bitLenHi = Math.floor((len * 8) / 0x100000000);
  const bitLenLo = (len * 8) >>> 0;
  const totalLen = ((len + 9 + 63) >> 6) << 6;
  const buf = new Uint8Array(totalLen);
  buf.set(data, 0);
  buf[len] = 0x80;
  const dv = new DataView(buf.buffer);
  dv.setUint32(totalLen - 8, bitLenHi, false);
  dv.setUint32(totalLen - 4, bitLenLo, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;
  const w = new Uint32Array(64);

  for (let offset = 0; offset < totalLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = dv.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
      const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g; g = f; f = e;
      e = (d + temp1) >>> 0;
      d = c; c = b; b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const odv = new DataView(out.buffer);
  odv.setUint32(0, h0, false);
  odv.setUint32(4, h1, false);
  odv.setUint32(8, h2, false);
  odv.setUint32(12, h3, false);
  odv.setUint32(16, h4, false);
  odv.setUint32(20, h5, false);
  odv.setUint32(24, h6, false);
  odv.setUint32(28, h7, false);
  return out;
}

export function sha256BytesHex(inputBytes) {
  return bytesToHex(sha256Bytes(inputBytes));
}

export function sha256Hex(text) {
  return bytesToHex(sha256Bytes(utf8Encode(String(text))));
}

const FORBIDDEN_CANON_KEYS = ["__proto__", "constructor", "prototype"];

const AB_BYTE_LENGTH_GET = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, "byteLength")?.get || null;
const SAB_BYTE_LENGTH_GET = typeof SharedArrayBuffer !== "undefined" ? (Object.getOwnPropertyDescriptor(SharedArrayBuffer.prototype, "byteLength")?.get || null) : null;

function hasIntrinsicBrand(value, fn) {
  if (typeof fn !== "function") return false;
  try { fn.call(value); return true; } catch { return false; }
}

const STANDARD_OBJECT_PROTO_KEYS = new Set([
  "constructor", "__defineGetter__", "__defineSetter__", "hasOwnProperty",
  "__lookupGetter__", "__lookupSetter__", "isPrototypeOf", "propertyIsEnumerable",
  "toString", "valueOf", "__proto__", "toLocaleString"
]);
const REQUIRED_BUILTIN_PROTO_METHODS = [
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
  const ctorDesc = Object.getOwnPropertyDescriptor(proto, "constructor");
  if (!ctorDesc || ctorDesc.enumerable || typeof ctorDesc.value !== "function" || ctorDesc.value.name !== "Object" || ctorDesc.value.prototype !== proto) return false;
  for (const [m, re] of REQUIRED_BUILTIN_PROTO_METHODS) {
    const d = Object.getOwnPropertyDescriptor(proto, m);
    if (!d || d.enumerable || typeof d.value !== "function") return false;
    try {
      if (!re.test(Function.prototype.toString.call(d.value))) return false;
    } catch {
      return false;
    }
  }
  for (const k of Object.getOwnPropertyNames(proto)) {
    if (!STANDARD_OBJECT_PROTO_KEYS.has(k)) return false;
  }
  return Object.getOwnPropertySymbols(proto).length === 0;
}
function isFastPlainObject(value) {
  const proto = Object.getPrototypeOf(value);
  const simpleProto = proto === null || isBuiltinObjectProto(proto);
  if (!simpleProto) return false;
  if (typeof Symbol !== "undefined" && Symbol.toStringTag in value) return false;
  if (Object.prototype.toString.call(value) !== "[object Object]" || ArrayBuffer.isView(value)) return false;
  // W5-16: Unconditional brand checks for prototype-strippable intrinsics (BigInt, Map, Set, ArrayBuffer, SharedArrayBuffer)
  if (
    hasIntrinsicBrand(value, BigInt.prototype.valueOf) ||
    hasIntrinsicBrand(value, Map.prototype.has) ||
    hasIntrinsicBrand(value, Set.prototype.has) ||
    hasIntrinsicBrand(value, AB_BYTE_LENGTH_GET) ||
    (SAB_BYTE_LENGTH_GET && hasIntrinsicBrand(value, SAB_BYTE_LENGTH_GET))
  ) {
    return false;
  }
  return true;
}

function canonicalJsonInner(value, ancestors) {
  if (value === null) return "null";
  if (value === undefined) throw new TypeError("Cannot canonicalize top-level undefined");
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new TypeError(`Cannot canonicalize non-finite number: ${value}`);
    }
    return Object.is(value, -0) ? "0" : JSON.stringify(value);
  }
  if (typeof value === "bigint") {
    throw new TypeError("Cannot canonicalize BigInt directly; serialize as decimal string");
  }
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "object") {
    if (ancestors.has(value)) {
      throw new TypeError("Cannot canonicalize circular reference");
    }
    for (const fk of FORBIDDEN_CANON_KEYS) {
      if (Object.prototype.hasOwnProperty.call(value, fk)) {
        throw new TypeError(`Forbidden prototype-polluting key "${fk}" in canonicalJson`);
      }
    }
    if (Array.isArray(value)) {
      ancestors.add(value);
      try {
        const parts = new Array(value.length);
        for (let i = 0; i < value.length; i++) {
          const el = value[i];
          parts[i] = el === undefined ? "null" : canonicalJsonInner(el, ancestors);
        }
        return "[" + parts.join(",") + "]";
      } finally {
        ancestors.delete(value);
      }
    }
    if (!isFastPlainObject(value)) {
      const tag = Object.prototype.toString.call(value);
      if (tag === "[object BigInt]" || hasIntrinsicBrand(value, BigInt.prototype.valueOf)) {
        throw new TypeError("Cannot canonicalize boxed BigInt");
      }
      const isNonPlainIntrinsic =
        value instanceof Date || hasIntrinsicBrand(value, Date.prototype.getTime) ||
        value instanceof Map || hasIntrinsicBrand(value, Map.prototype.has) ||
        value instanceof Set || hasIntrinsicBrand(value, Set.prototype.has) ||
        value instanceof RegExp || hasIntrinsicBrand(value, RegExp.prototype.exec) ||
        ArrayBuffer.isView(value) ||
        value instanceof ArrayBuffer || hasIntrinsicBrand(value, AB_BYTE_LENGTH_GET) ||
        (typeof SharedArrayBuffer !== "undefined" && (value instanceof SharedArrayBuffer || hasIntrinsicBrand(value, SAB_BYTE_LENGTH_GET))) ||
        hasIntrinsicBrand(value, Number.prototype.valueOf) ||
        hasIntrinsicBrand(value, String.prototype.valueOf) ||
        hasIntrinsicBrand(value, Boolean.prototype.valueOf) ||
        tag === "[object Number]" ||
        tag === "[object String]" ||
        tag === "[object Boolean]";
      if (isNonPlainIntrinsic) {
        throw new TypeError(`Cannot canonicalize non-plain object (${tag})`);
      }
    }
    ancestors.add(value);
    try {
      const keys = Object.keys(value)
        .filter((k) => value[k] !== undefined)
        .sort();
      return "{" + keys.map((k) => `${JSON.stringify(k)}:${canonicalJsonInner(value[k], ancestors)}`).join(",") + "}";
    } finally {
      ancestors.delete(value);
    }
  }
  throw new TypeError(`Cannot canonicalize value of type ${typeof value}`);
}

export function isPlainCanonicalObject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  if (isFastPlainObject(value)) return true;
  const tag = Object.prototype.toString.call(value);
  if (
    tag === "[object BigInt]" || hasIntrinsicBrand(value, BigInt.prototype.valueOf) ||
    value instanceof Date || hasIntrinsicBrand(value, Date.prototype.getTime) ||
    value instanceof Map || hasIntrinsicBrand(value, Map.prototype.has) ||
    value instanceof Set || hasIntrinsicBrand(value, Set.prototype.has) ||
    value instanceof RegExp || hasIntrinsicBrand(value, RegExp.prototype.exec) ||
    value instanceof Error || tag === "[object Error]" ||
    ArrayBuffer.isView(value) ||
    value instanceof ArrayBuffer || hasIntrinsicBrand(value, AB_BYTE_LENGTH_GET) ||
    (typeof SharedArrayBuffer !== "undefined" && (value instanceof SharedArrayBuffer || hasIntrinsicBrand(value, SAB_BYTE_LENGTH_GET))) ||
    hasIntrinsicBrand(value, Number.prototype.valueOf) ||
    hasIntrinsicBrand(value, String.prototype.valueOf) ||
    hasIntrinsicBrand(value, Boolean.prototype.valueOf) ||
    tag === "[object Number]" || tag === "[object String]" || tag === "[object Boolean]"
  ) {
    return false;
  }
  return tag === "[object Object]";
}

export function canonicalJson(value) {
  return canonicalJsonInner(value, new Set());
}

export function sha256Canonical(value) {
  return sha256Hex(canonicalJson(value));
}

export function assertNoBigInt(value, path = "$", seen = new WeakSet()) {
  if (typeof value === "bigint") {
    throw new TypeError(`BigInt leaked at ${path}`);
  }
  if (value && typeof value === "object") {
    if (!Array.isArray(value) && !isFastPlainObject(value)) {
      if (Object.prototype.toString.call(value) === "[object BigInt]" || hasIntrinsicBrand(value, BigInt.prototype.valueOf)) {
        throw new TypeError(`Boxed BigInt leaked at ${path}`);
      }
    }
    if (seen.has(value)) return true;
    seen.add(value);
    if (Array.isArray(value)) {
      for (let i = 0; i < value.length; i++) assertNoBigInt(value[i], `${path}[${i}]`, seen);
    } else if (value instanceof Set || hasIntrinsicBrand(value, Set.prototype.has)) {
      let i = 0;
      Set.prototype.forEach.call(value, (item) => { assertNoBigInt(item, `${path}[set:${i++}]`, seen); });
    } else if (value instanceof Map || hasIntrinsicBrand(value, Map.prototype.has)) {
      Map.prototype.forEach.call(value, (mv, mk) => {
        assertNoBigInt(mk, `${path}[mapKey]`, seen);
        assertNoBigInt(mv, `${path}[mapVal]`, seen);
      });
    } else {
      for (const [k, v] of Object.entries(value)) assertNoBigInt(v, `${path}.${k}`, seen);
    }
  }
  return true;
}
