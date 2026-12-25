// Pure ES2020 binary, UTF-8, and Base64 primitives.
// Zero Node Buffer, zero atob/btoa, zero TextEncoder/TextDecoder dependencies.

const B64_ALPHA = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const B64_DEC = new Int16Array(128).fill(-1);
for (let i = 0; i < B64_ALPHA.length; i++) B64_DEC[B64_ALPHA.charCodeAt(i)] = i;

export function isUint8Array(v) {
  return v instanceof Uint8Array;
}

export function toUint8Array(input) {
  if (input instanceof Uint8Array) return input;
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  if (typeof input === "string") return decodeBase64(input);
  throw new TypeError("Expected Uint8Array or Base64 string");
}

export function encodeBase64(bytes) {
  let u8;
  if (bytes instanceof Uint8Array) u8 = bytes;
  else if (ArrayBuffer.isView(bytes)) u8 = new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  else if (bytes instanceof ArrayBuffer || Object.prototype.toString.call(bytes) === "[object ArrayBuffer]") u8 = new Uint8Array(bytes);
  else u8 = new Uint8Array(bytes);
  let out = "";
  const len = u8.length;
  for (let i = 0; i < len; i += 3) {
    const b0 = u8[i];
    const has1 = i + 1 < len;
    const has2 = i + 2 < len;
    const b1 = has1 ? u8[i + 1] : 0;
    const b2 = has2 ? u8[i + 2] : 0;
    const n = (b0 << 16) | (b1 << 8) | b2;
    out += B64_ALPHA[(n >> 18) & 63];
    out += B64_ALPHA[(n >> 12) & 63];
    out += has1 ? B64_ALPHA[(n >> 6) & 63] : "=";
    out += has2 ? B64_ALPHA[n & 63] : "=";
  }
  return out;
}

export const DEFAULT_MAX_BASE64_BYTES = 1024 * 1024;

export function decodeBase64Strict(str, { maxBytes = DEFAULT_MAX_BASE64_BYTES } = {}) {
  if (typeof str !== "string") throw new Error("Base64 input must be a string");
  const maxChars = Number.isFinite(maxBytes) ? Math.ceil(maxBytes / 3) * 4 + 64 : Infinity;
  if (str.length > maxChars * 2) {
    throw new RangeError(`Base64 input length ${str.length} exceeds max limit`);
  }
  const trimmed = str.trim();
  if (str.length > 0 && trimmed.length === 0) throw new Error("Invalid Base64 encoding (whitespace only)");
  if (trimmed.length === 0) return new Uint8Array(0);
  if (/[ \t]/.test(trimmed)) throw new Error("Invalid Base64 encoding (embedded whitespace)");
  const clean = trimmed.replace(/[\r\n]+/g, "");
  if (clean.length === 0) throw new Error("Invalid Base64 encoding");
  if (clean.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(clean)) {
    throw new Error("Invalid Base64 encoding");
  }
  let pad = 0;
  if (clean.endsWith("==")) pad = 2;
  else if (clean.endsWith("=")) pad = 1;
  if (pad > 0 && clean.length === 4 && (clean === "====" || clean.startsWith("==="))) {
    throw new Error("Invalid Base64 encoding (empty quartet)");
  }
  const outLen = (clean.length / 4) * 3 - pad;
  if (outLen < 0 || (Number.isFinite(maxBytes) && outLen > maxBytes)) {
    throw new RangeError(`Base64 decoded size ${outLen} exceeds max ${maxBytes}`);
  }
  const out = new Uint8Array(outLen);
  let oi = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const isLast = i + 4 === clean.length;
    const c0 = B64_DEC[clean.charCodeAt(i)];
    const c1 = B64_DEC[clean.charCodeAt(i + 1)];
    const c2 = clean[i + 2] === "=" ? 0 : B64_DEC[clean.charCodeAt(i + 2)];
    const c3 = clean[i + 3] === "=" ? 0 : B64_DEC[clean.charCodeAt(i + 3)];
    if (c0 < 0 || c1 < 0 || c2 < 0 || c3 < 0) throw new Error("Invalid Base64 character");
    if (isLast && pad === 2 && (c1 & 0x0f) !== 0) throw new Error("Non-canonical Base64 padding bits");
    if (isLast && pad === 1 && (c2 & 0x03) !== 0) throw new Error("Non-canonical Base64 padding bits");
    const n = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
    if (oi < outLen) out[oi++] = (n >> 16) & 0xff;
    if (oi < outLen) out[oi++] = (n >> 8) & 0xff;
    if (oi < outLen) out[oi++] = n & 0xff;
  }
  return out;
}

export function decodeBase64(str, { maxBytes = DEFAULT_MAX_BASE64_BYTES } = {}) {
  if (typeof str !== "string") throw new Error("Base64 input must be a string");
  const maxChars = Number.isFinite(maxBytes) ? Math.ceil(maxBytes / 3) * 4 + 64 : Infinity;
  if (str.length > maxChars * 2) {
    throw new RangeError(`Base64 input length ${str.length} exceeds max limit`);
  }
  const clean = str.replace(/[\r\n\t ]+/g, "");
  if (clean.length === 0) return new Uint8Array(0);
  if (clean.length % 4 === 1) throw new Error("Invalid Base64 length (mod 4 === 1)");
  const padded = clean.length % 4 === 0 ? clean : clean + "=".repeat((4 - (clean.length % 4)) % 4);
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(padded)) {
    throw new Error("Invalid Base64 encoding");
  }
  let pad = 0;
  if (padded.endsWith("==")) pad = 2;
  else if (padded.endsWith("=")) pad = 1;
  const outLen = (padded.length / 4) * 3 - pad;
  if (outLen < 0 || (Number.isFinite(maxBytes) && outLen > maxBytes)) {
    throw new RangeError(`Base64 decoded size ${outLen} exceeds max ${maxBytes}`);
  }
  const out = new Uint8Array(outLen);
  let oi = 0;
  for (let i = 0; i < padded.length; i += 4) {
    const c0 = B64_DEC[padded.charCodeAt(i)];
    const c1 = B64_DEC[padded.charCodeAt(i + 1)];
    const c2 = padded[i + 2] === "=" ? 0 : B64_DEC[padded.charCodeAt(i + 2)];
    const c3 = padded[i + 3] === "=" ? 0 : B64_DEC[padded.charCodeAt(i + 3)];
    if (c0 < 0 || c1 < 0 || c2 < 0 || c3 < 0) throw new Error("Invalid Base64 character");
    const n = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
    if (oi < outLen) out[oi++] = (n >> 16) & 0xff;
    if (oi < outLen) out[oi++] = (n >> 8) & 0xff;
    if (oi < outLen) out[oi++] = n & 0xff;
  }
  return out;
}

export function utf8Encode(str) {
  const s = String(str);
  const out = [];
  for (let i = 0; i < s.length; i++) {
    let cp = s.charCodeAt(i);
    if (cp >= 0xd800 && cp <= 0xdbff) {
      if (i + 1 < s.length) {
        const lo = s.charCodeAt(i + 1);
        if (lo >= 0xdc00 && lo <= 0xdfff) {
          cp = ((cp - 0xd800) << 10) + (lo - 0xdc00) + 0x10000;
          i++;
        } else {
          cp = 0xfffd;
        }
      } else {
        cp = 0xfffd;
      }
    } else if (cp >= 0xdc00 && cp <= 0xdfff) {
      cp = 0xfffd;
    }
    if (cp < 0x80) {
      out.push(cp);
    } else if (cp < 0x800) {
      out.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    } else if (cp < 0x10000) {
      out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    } else {
      out.push(
        0xf0 | (cp >> 18),
        0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f)
      );
    }
  }
  return new Uint8Array(out);
}

export function utf8Decode(bytes, start = 0, end) {
  if (bytes === null || bytes === undefined || (typeof bytes !== "object" && !Array.isArray(bytes))) {
    throw new TypeError("utf8Decode requires a Uint8Array, ArrayBufferView, or byte array");
  }
  let u8;
  if (bytes instanceof Uint8Array) u8 = bytes;
  else if (ArrayBuffer.isView(bytes)) u8 = new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  else if (bytes instanceof ArrayBuffer || Object.prototype.toString.call(bytes) === "[object ArrayBuffer]") u8 = new Uint8Array(bytes);
  else u8 = new Uint8Array(bytes);
  const s = Math.max(0, Number(start) || 0);
  const e = Math.min(u8.length, end === undefined ? u8.length : Number(end));
  let out = "";
  let i = s;
  while (i < e) {
    const b0 = u8[i++];
    if (b0 < 0x80) {
      out += String.fromCharCode(b0);
    } else if ((b0 & 0xe0) === 0xc0) {
      if (b0 < 0xc2) { out += "\uFFFD"; continue; }
      if (i >= e || (u8[i] & 0xc0) !== 0x80) { out += "\uFFFD"; continue; }
      const b1 = u8[i++];
      const cp = ((b0 & 0x1f) << 6) | (b1 & 0x3f);
      out += String.fromCharCode(cp);
    } else if ((b0 & 0xf0) === 0xe0) {
      const b1Min = b0 === 0xe0 ? 0xa0 : 0x80;
      const b1Max = b0 === 0xed ? 0x9f : 0xbf;
      if (i >= e || u8[i] < b1Min || u8[i] > b1Max) { out += "\uFFFD"; continue; }
      const b1 = u8[i];
      if (i + 1 >= e || (u8[i + 1] & 0xc0) !== 0x80) { out += "\uFFFD"; i += 1; continue; }
      const b2 = u8[i + 1];
      i += 2;
      const cp = ((b0 & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (b2 & 0x3f);
      out += String.fromCharCode(cp);
    } else if ((b0 & 0xf8) === 0xf0) {
      if (b0 > 0xf4) { out += "\uFFFD"; continue; }
      const b1Min = b0 === 0xf0 ? 0x90 : 0x80;
      const b1Max = b0 === 0xf4 ? 0x8f : 0xbf;
      if (i >= e || u8[i] < b1Min || u8[i] > b1Max) { out += "\uFFFD"; continue; }
      const b1 = u8[i];
      if (i + 1 >= e || (u8[i + 1] & 0xc0) !== 0x80) { out += "\uFFFD"; i += 1; continue; }
      const b2 = u8[i + 1];
      if (i + 2 >= e || (u8[i + 2] & 0xc0) !== 0x80) { out += "\uFFFD"; i += 2; continue; }
      const b3 = u8[i + 2];
      i += 3;
      const cp = ((b0 & 0x07) << 18) | ((b1 & 0x3f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f);
      const adj = cp - 0x10000;
      out += String.fromCharCode(0xd800 + (adj >> 10), 0xdc00 + (adj & 0x3ff));
    } else {
      out += "\uFFFD";
    }
  }
  return out;
}

export function concatBytes(parts) {
  if (!Array.isArray(parts)) {
    throw new TypeError("concatBytes requires an array of Uint8Array / byte arrays");
  }
  let total = 0;
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (!p || typeof p.length !== "number") {
      throw new TypeError(`concatBytes element at index ${i} must be a Uint8Array or byte array`);
    }
    total += p.length;
  }
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

export function readU16LE(u8, off) {
  return u8[off] | (u8[off + 1] << 8);
}

export function readI16LE(u8, off) {
  const v = readU16LE(u8, off);
  return v & 0x8000 ? v - 0x10000 : v;
}

export function readU32LE(u8, off) {
  return (u8[off] | (u8[off + 1] << 8) | (u8[off + 2] << 16) | (u8[off + 3] << 24)) >>> 0;
}

export function readI32LE(u8, off) {
  return (u8[off] | (u8[off + 1] << 8) | (u8[off + 2] << 16) | (u8[off + 3] << 24)) | 0;
}

export function readU64LE(u8, off) {
  const lo = BigInt(readU32LE(u8, off));
  const hi = BigInt(readU32LE(u8, off + 4));
  return (hi << 32n) | lo;
}

export function readI64LE(u8, off) {
  const v = readU64LE(u8, off);
  return v >= (1n << 63n) ? v - (1n << 64n) : v;
}

export function readF64LE(u8, off) {
  if (!ArrayBuffer.isView(u8) || !Number.isInteger(off) || off < 0 || off + 8 > u8.byteLength) {
    throw new RangeError(`readF64LE out of bounds (off=${off}, byteLength=${u8?.byteLength ?? "invalid"})`);
  }
  const dv = new DataView(u8.buffer, u8.byteOffset + off, 8);
  return dv.getFloat64(0, true);
}

export function writeU32LE(u8, off, value) {
  const v = value >>> 0;
  u8[off] = v & 0xff;
  u8[off + 1] = (v >>> 8) & 0xff;
  u8[off + 2] = (v >>> 16) & 0xff;
  u8[off + 3] = (v >>> 24) & 0xff;
}

export function writeU64LE(u8, off, value) {
  const v = BigInt(value);
  const lo = Number(v & 0xffffffffn) >>> 0;
  const hi = Number((v >> 32n) & 0xffffffffn) >>> 0;
  writeU32LE(u8, off, lo);
  writeU32LE(u8, off + 4, hi);
}

export function bytesToHex(u8) {
  if (!u8 || typeof u8.length !== "number") {
    throw new TypeError("bytesToHex requires a Uint8Array or byte array");
  }
  let out = "";
  for (let i = 0; i < u8.length; i++) {
    out += u8[i].toString(16).padStart(2, "0");
  }
  return out;
}
