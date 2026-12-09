// Pure zero-dependency Base58 codec for Solana public keys (32 bytes)

const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const ALPHABET_MAP = new Map();
for (let i = 0; i < ALPHABET.length; i++) {
  ALPHABET_MAP.set(ALPHABET[i], i);
}

/**
 * Encode a Uint8Array / Buffer into Base58 string.
 * @param {Uint8Array} bytes
 * @returns {string}
 */
export function encodeBase58(bytes) {
  if (!bytes || bytes.length === 0) return "";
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

/**
 * Decode a Base58 string into Uint8Array.
 * Throws Error on invalid character.
 * @param {string} str
 * @returns {Uint8Array}
 */
export function decodeBase58(str) {
  if (typeof str !== "string" || str.length === 0) {
    throw new Error("Empty Base58 input");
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

/**
 * Validate whether a string is a canonical 32-byte Solana public key.
 * @param {string} address
 * @returns {boolean}
 */
export function isValidSolanaAddress(address) {
  if (typeof address !== "string") return false;
  const trimmed = address.trim();
  if (trimmed.length < 32 || trimmed.length > 44) return false;
  try {
    const decoded = decodeBase58(trimmed);
    return decoded.length === 32;
  } catch {
    return false;
  }
}
