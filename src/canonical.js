// SolScope v1.4.0 — Canonical JSON + SHA-256 primitives shared by the agent policy gate and the audit bundle.
//
// canonicalJson(): recursively sorts object keys (arrays keep order), drops `undefined`, rejects BigInt /
// non-finite numbers so a digest can never silently depend on a lossy value. The browser mirrors this
// byte-for-byte (docs/live-app.js `canonicalJson` + docs/audit-bundle.js), enforced by test/v14.test.js.

import { createHash } from "node:crypto";

export function canonicalJson(value) {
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
      if (k === "__proto__" || k === "constructor" || k === "prototype") {
        throw new TypeError(`canonicalJson: forbidden prototype key "${k}"`);
      }
    }
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(",")}}`;
  }
  throw new TypeError(`canonicalJson: unsupported value type "${t}"`);
}

export function sha256Hex(text) {
  return createHash("sha256").update(String(text), "utf8").digest("hex");
}

export function sha256Canonical(value) {
  return sha256Hex(canonicalJson(value));
}

/** Recursively assert that a JSON-bound structure contains zero raw BigInt values. */
export function assertNoBigInt(value, path = "$") {
  if (typeof value === "bigint") throw new TypeError(`Raw BigInt found at ${path}`);
  if (Array.isArray(value)) value.forEach((v, i) => assertNoBigInt(v, `${path}[${i}]`));
  else if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) assertNoBigInt(v, `${path}.${k}`);
  return true;
}
