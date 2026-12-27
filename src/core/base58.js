// Pure zero-dependency Base58 codec for Solana public keys (32 bytes)

const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const ALPHABET_MAP = new Map();
for (let i = 0; i < ALPHABET.length; i++) {
  ALPHABET_MAP.set(ALPHABET[i], i);
}

export const DEFAULT_MAX_BASE58_BYTES = 2048;
export const DEFAULT_MAX_BASE58_CHARS = 4096;

export function encodeBase58(bytes, { maxBytes = DEFAULT_MAX_BASE58_BYTES } = {}) {
  if (!bytes || bytes.length === 0) return "";
  if (Number.isFinite(maxBytes) && bytes.length > maxBytes) {
    throw new RangeError(`Base58 input byte length ${bytes.length} exceeds max ${maxBytes}`);
  }
  let leadingZeros = 0;
  while (leadingZeros < bytes.length && bytes[leadingZeros] === 0) {
    leadingZeros++;
  }

  let num = 0n;
  for (let i = leadingZeros; i < bytes.length; i++) {
    num = (num << 8n) + BigInt(bytes[i]);
  }

  let encoded = "";
  while (num > 0n) {
    const rem = Number(num % 58n);
    num = num / 58n;
    encoded = ALPHABET[rem] + encoded;
  }

  return "1".repeat(leadingZeros) + encoded;
}

export function decodeBase58(str, { maxChars = DEFAULT_MAX_BASE58_CHARS } = {}) {
  if (typeof str !== "string" || str.length === 0) {
    throw new Error("Empty Base58 input");
  }
  if (Number.isFinite(maxChars) && str.length > maxChars) {
    throw new RangeError(`Base58 string length ${str.length} exceeds max ${maxChars}`);
  }

  let leadingOnes = 0;
  while (leadingOnes < str.length && str[leadingOnes] === "1") {
    leadingOnes++;
  }

  let num = 0n;
  for (let i = leadingOnes; i < str.length; i++) {
    const val = ALPHABET_MAP.get(str[i]);
    if (val === undefined) {
      throw new Error(`Invalid Base58 character '${str[i]}' at index ${i}`);
    }
    num = num * 58n + BigInt(val);
  }

  const bytes = [];
  while (num > 0n) {
    bytes.push(Number(num & 0xffn));
    num >>= 8n;
  }
  bytes.reverse();

  const out = new Uint8Array(leadingOnes + bytes.length);
  out.set(bytes, leadingOnes);
  return out;
}

export function isValidSolanaAddress(address) {
  if (typeof address !== "string") return false;
  if (address.length < 32 || address.length > 44) return false;
  if (/\s/.test(address)) return false;
  try {
    const decoded = decodeBase58(address);
    return decoded.length === 32 && encodeBase58(decoded) === address;
  } catch {
    return false;
  }
}
