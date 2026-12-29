#!/usr/bin/env node
// Deterministic zero-dependency bundler for SolScope v2.3.1 Single Shared Pure Core.
// Compiles src/core/*.js into:
//   1. docs/live-core.js (classic IIFE attaching frozen globalThis.SolScopeCore)
//   2. Byte-synchronized inline fallback block inside docs/live-app.js (between BEGIN/END GENERATED SOLSCOPE LIVE-CORE)
//      so standalone VM test loaders & unmodified DSH fuzz_v160_10k.mjs self-heal with zero drift!
// Usage:
//   node scripts/build-live-core.mjs           # build / sync
//   node scripts/build-live-core.mjs --check   # fail closed (exit 1) if any 1-byte drift exists

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(__dirname, "..");
const CORE_DIR = path.join(REPO, "src", "core");
const OUT_CORE_JS = path.join(REPO, "docs", "live-core.js");
const EXT_CORE_JS = path.join(REPO, "extensions", "solscope-chrome", "lib", "live-core.js");
const LIVE_APP_JS = path.join(REPO, "docs", "live-app.js");

const BEGIN_MARKER = "// === BEGIN GENERATED SOLSCOPE LIVE-CORE ===";
const END_MARKER = "// === END GENERATED SOLSCOPE LIVE-CORE ===";

const MODULE_ORDER = [
  "version.js",
  "program-ids.js",
  "bytes.js",
  "base58.js",
  "bigint-math.js",
  "canonical.js",
  "ed25519-curve.js",
  "risk-constants.js",
  "mint-decoder.js",
  "lp-verifier.js",
  "slippage-core.js",
  "program-inspector-core.js",
  "report-utils.js",
  "authority-custody.js",
  "risk-engine.js",
  "trade-ticket.js",
  "csv-audit.js",
  "tx-firewall.js",
  "agent-policy-gate.js",
  "replay-core.js",
  "browser-compat.js"
];

const FORBIDDEN_CODE_PATTERNS = [
  { re: /\bnode:[a-z]+/g, label: "node:* import" },
  { re: /\bBuffer\s*\./g, label: "Node Buffer reference" },
  { re: /\bprocess\./g, label: "Node process reference" },
  { re: /\beval\s*\(|\bnew\s+Function\s*\(/g, label: "dynamic eval/Function" }
];
const FORBIDDEN_RAW_PATTERNS = [
  { re: /\binnerHTML\b|\bouterHTML\b|\binsertAdjacentHTML\b|\bdocument\.write\b|\.srcdoc\b/g, label: "unsafe DOM sink" },
  { re: /\beval\s*\(|\bnew\s+Function\s*\(/g, label: "dynamic eval/Function" }
];
function stripComments(js) {
  let out = "";
  let i = 0;
  const n = js.length;
  let state = "code"; // code | single | double | template | line | block
  while (i < n) {
    const ch = js[i];
    const next = i + 1 < n ? js[i + 1] : "";
    if (state === "code") {
      if (ch === "/" && next === "/") { state = "line"; out += "  "; i += 2; continue; }
      if (ch === "/" && next === "*") { state = "block"; out += "  "; i += 2; continue; }
      if (ch === "'") { state = "single"; out += ch; i++; continue; }
      if (ch === '"') { state = "double"; out += ch; i++; continue; }
      if (ch === "`") { state = "template"; out += ch; i++; continue; }
      out += ch; i++;
    } else if (state === "line") {
      if (ch === "\n") { state = "code"; out += "\n"; }
      else { out += " "; }
      i++;
    } else if (state === "block") {
      if (ch === "*" && next === "/") { state = "code"; out += "  "; i += 2; }
      else { out += ch === "\n" ? "\n" : " "; i++; }
    } else if (state === "single") {
      out += ch;
      if (ch === "\\" && i + 1 < n) { out += next; i += 2; }
      else { if (ch === "'") state = "code"; i++; }
    } else if (state === "double") {
      out += ch;
      if (ch === "\\" && i + 1 < n) { out += next; i += 2; }
      else { if (ch === '"') state = "code"; i++; }
    } else if (state === "template") {
      out += ch;
      if (ch === "\\" && i + 1 < n) { out += next; i += 2; }
      else { if (ch === "`") state = "code"; i++; }
    }
  }
  return out;
}

/**
 * Deterministic ESM -> CommonJS-closure transformer strictly for our own pure src/core/*.js files.
 */
function transformEsmToFactoryModule(src, filename) {
  let code = src.replace(/\r\n/g, "\n");

  const stripped = stripComments(code);
  for (const fp of FORBIDDEN_CODE_PATTERNS) {
    const m = stripped.match(fp.re);
    if (m) throw new Error(`Security/purity gate failed in src/core/${filename}: forbidden ${fp.label} (${m[0]})`);
  }
  for (const fp of FORBIDDEN_RAW_PATTERNS) {
    const m = code.match(fp.re);
    if (m) throw new Error(`Security/purity gate failed in src/core/${filename}: forbidden ${fp.label} (${m[0]})`);
  }

  const exportedNames = new Set();

  // 1. Transform `import { a, b as c } from "./foo.js";` (single-line or multi-line)
  code = code.replace(
    /^import\s*\{([\s\S]*?)\}\s*from\s*["'](\.\/[^"']+\.js)["'];?/gm,
    (_, specList, modPath) => {
      const bindings = specList
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s) => {
          const m = s.match(/^([A-Za-z0-9_$]+)\s+as\s+([A-Za-z0-9_$]+)$/);
          return m ? `${m[1]}: ${m[2]}` : s;
        })
        .join(", ");
      return `const { ${bindings} } = __require("${modPath}");`;
    }
  );

  // 2. Transform `export { a, b as c } from "./foo.js";`
  code = code.replace(
    /^export\s*\{([\s\S]*?)\}\s*from\s*["'](\.\/[^"']+\.js)["'];?/gm,
    (_, specList, modPath) => {
      const lines = [`const __re_${modPath.replace(/[^a-z0-9]/gi, "_")} = __require("${modPath}");`];
      for (const raw of specList.split(",").map((s) => s.trim()).filter(Boolean)) {
        const m = raw.match(/^([A-Za-z0-9_$]+)\s+as\s+([A-Za-z0-9_$]+)$/);
        const origName = m ? m[1] : raw;
        const asName = m ? m[2] : raw;
        lines.push(`__exports.${asName} = __re_${modPath.replace(/[^a-z0-9]/gi, "_")}.${origName};`);
      }
      return lines.join("\n");
    }
  );

  // 3. Transform `export { a, b as c };`
  code = code.replace(
    /^export\s*\{([\s\S]*?)\};?/gm,
    (_, specList) => {
      const lines = [];
      for (const raw of specList.split(",").map((s) => s.trim()).filter(Boolean)) {
        const m = raw.match(/^([A-Za-z0-9_$]+)\s+as\s+([A-Za-z0-9_$]+)$/);
        const localName = m ? m[1] : raw;
        const asName = m ? m[2] : raw;
        lines.push(`__exports.${asName} = ${localName};`);
      }
      return lines.join("\n");
    }
  );

  // 4. Transform `export async function NAME`, `export function NAME`, `export class NAME`, `export const/let/var NAME`
  code = code.replace(/^export\s+async\s+function\s+([A-Za-z0-9_$]+)/gm, (_, name) => {
    exportedNames.add(name);
    return `async function ${name}`;
  });
  code = code.replace(/^export\s+function\s+([A-Za-z0-9_$]+)/gm, (_, name) => {
    exportedNames.add(name);
    return `function ${name}`;
  });
  code = code.replace(/^export\s+class\s+([A-Za-z0-9_$]+)/gm, (_, name) => {
    exportedNames.add(name);
    return `class ${name}`;
  });
  code = code.replace(/^export\s+(const|let|var)\s+([A-Za-z0-9_$]+)/gm, (_, decl, name) => {
    exportedNames.add(name);
    return `${decl} ${name}`;
  });

  if (/^\s*(import|export)\s/m.test(code)) {
    const offending = code.split("\n").find((l) => /^\s*(import|export)\s/.test(l));
    throw new Error(`Untransformed ESM statement in src/core/${filename}: ${offending}`);
  }

  const trailer = [...exportedNames].map((n) => `__exports.${n} = ${n};`).join("\n");
  return `${code}\n${trailer}\n`;
}

function generateFactoryBody() {
  const diskCoreFiles = fs.readdirSync(CORE_DIR).filter((f) => f.endsWith(".js") && f !== "index.js").sort();
  const listedSet = new Set(MODULE_ORDER);
  const unlisted = diskCoreFiles.filter((f) => !listedSet.has(f));
  const missing = MODULE_ORDER.filter((f) => !diskCoreFiles.includes(f));
  if (unlisted.length > 0 || missing.length > 0) {
    throw new Error(`MODULE_ORDER mismatch with src/core/*.js (unlisted: [${unlisted.join(", ")}], missing: [${missing.join(", ")}])`);
  }

  const hash = crypto.createHash("sha256");
  const modEntries = [];

  for (const modFile of MODULE_ORDER) {
    const fullPath = path.join(CORE_DIR, modFile);
    const raw = fs.readFileSync(fullPath, "utf8").replace(/\r\n/g, "\n");
    hash.update(modFile + "\n" + raw + "\n");
    const transformed = transformEsmToFactoryModule(raw, modFile);
    modEntries.push(`  __mods["./${modFile}"] = function(__require, __exports) {\n${transformed}\n  };`);
  }

  const sourceSha = hash.digest("hex");
  const barrelLines = [
    `  function __mergeExports(modName, exp) {`,
    `    for (var k of Object.keys(exp)) {`,
    `      if (Object.prototype.hasOwnProperty.call(__api, k) && !Object.is(__api[k], exp[k])) {`,
    `        throw new Error("SolScopeCore export collision on '" + k + "' from " + modName);`,
    `      }`,
    `      __api[k] = exp[k];`,
    `    }`,
    `  }`,
    ...MODULE_ORDER.map((m) => `  __mergeExports("./${m}", __require("./${m}"));`)
  ].join("\n");

  const factoryFn = [
    `function __createSolScopeCore() {`,
    `  "use strict";`,
    `  var __mods = Object.create(null);`,
    `  var __cache = Object.create(null);`,
    `  function __require(id) {`,
    `    if (__cache[id]) return __cache[id];`,
    `    if (!__mods[id]) throw new Error("SolScopeCore missing module: " + id);`,
    `    var exp = {};`,
    `    __cache[id] = exp;`,
    `    __mods[id](__require, exp);`,
    `    return exp;`,
    `  }`,
    ...modEntries,
    `  var __api = {};`,
    barrelLines,
    `  __api.__CORE_SOURCE_SHA256__ = "${sourceSha}";`,
    `  return Object.freeze(__api);`,
    `}`
  ].join("\n");

  return { factoryFn, sourceSha };
}

function buildArtifacts() {
  const { factoryFn, sourceSha } = generateFactoryBody();

  const liveCoreJs = [
    `// GENERATED FILE — DO NOT HAND-EDIT.`,
    `// Source: src/core/*.js | Generator: scripts/build-live-core.mjs`,
    `// CORE_SOURCE_SHA256: ${sourceSha}`,
    `(function (root) {`,
    `  "use strict";`,
    factoryFn,
    `  var core = __createSolScopeCore();`,
    `  if (root && typeof root === "object") {`,
    `    root.SolScopeCore = core;`,
    `  }`,
    `})(typeof globalThis !== "undefined" ? globalThis : (typeof self !== "undefined" ? self : this));`,
    ``
  ].join("\n");

  // Validate classic-script + XSS gates on emitted docs/live-core.js
  if (/^\s*(import|export)\s/m.test(liveCoreJs)) {
    throw new Error("Generated docs/live-core.js contains top-level import/export!");
  }
  for (const fp of FORBIDDEN_RAW_PATTERNS) {
    if (fp.re.test(liveCoreJs)) {
      throw new Error(`Generated docs/live-core.js failed gate: ${fp.label}`);
    }
  }

  // Smoke-execute in an austere bare VM (ZERO Buffer, process, window, document, atob, btoa, TextEncoder, crypto!)
  const bareCtx = vm.createContext({
    BigInt, Uint8Array, Int16Array, Int32Array, Uint16Array, Uint32Array, Float64Array,
    DataView, ArrayBuffer, Map, Set, Math, Date, JSON, RegExp, Error, TypeError,
    Number, String, Boolean, Array, Object, Promise
  });
  bareCtx.globalThis = bareCtx;
  vm.runInContext(liveCoreJs, bareCtx);
  if (!bareCtx.SolScopeCore || bareCtx.SolScopeCore.__CORE_SOURCE_SHA256__ !== sourceSha) {
    throw new Error("Austere VM smoke test failed: SolScopeCore not attached or SHA mismatch!");
  }

  const inlineBindings = Object.keys(bareCtx.SolScopeCore).filter((k) => !k.startsWith("__") && /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(k));

  // Verify every binding actually exists on bareCtx.SolScopeCore
  for (const name of inlineBindings) {
    if (!(name in bareCtx.SolScopeCore)) {
      throw new Error(`SolScopeCore missing expected binding: ${name}`);
    }
  }

  const inlineBlock = [
    BEGIN_MARKER,
    `// AUTO-GENERATED from src/core/*.js (SHA-256: ${sourceSha}) — DO NOT HAND-EDIT.`,
    `// Uses globalThis.SolScopeCore when docs/live-core.js is loaded, else self-heals identically in isolated VM sandboxes.`,
    `var __SOLSCOPE_CORE__ =`,
    `  (typeof globalThis !== "undefined" && globalThis && globalThis.SolScopeCore && globalThis.SolScopeCore.__CORE_SOURCE_SHA256__ === "${sourceSha}")`,
    `    ? globalThis.SolScopeCore`,
    `    : (function () {`,
    `        "use strict";`,
    factoryFn,
    `        return __createSolScopeCore();`,
    `      })();`,
    `var {`,
    `  ${inlineBindings.join(",\n  ")}`,
    `} = __SOLSCOPE_CORE__;`,
    END_MARKER
  ].join("\n");

  return { liveCoreJs, inlineBlock, sourceSha, exportCount: Object.keys(bareCtx.SolScopeCore).length };
}

const checkOnly = process.argv.includes("--check");
const { liveCoreJs, inlineBlock, sourceSha, exportCount } = buildArtifacts();

if (checkOnly) {
  let ok = true;
  if (!fs.existsSync(OUT_CORE_JS)) {
    console.error("DRIFT: docs/live-core.js does not exist!");
    ok = false;
  } else {
    const cur = fs.readFileSync(OUT_CORE_JS, "utf8").replace(/\r\n/g, "\n");
    if (cur !== liveCoreJs) {
      console.error("DRIFT: docs/live-core.js is out of sync with src/core/*.js! Run: node scripts/build-live-core.mjs");
      ok = false;
    }
  }
  if (!fs.existsSync(EXT_CORE_JS)) {
    console.error("DRIFT: extensions/solscope-chrome/lib/live-core.js does not exist!");
    ok = false;
  } else {
    const extCur = fs.readFileSync(EXT_CORE_JS, "utf8").replace(/\r\n/g, "\n");
    if (extCur !== liveCoreJs) {
      console.error("DRIFT: extensions/solscope-chrome/lib/live-core.js is out of sync with src/core/*.js! Run: node scripts/build-live-core.mjs");
      ok = false;
    }
  }
  if (!fs.existsSync(LIVE_APP_JS)) {
    console.error("DRIFT: docs/live-app.js does not exist!");
    ok = false;
  } else {
    const appSrc = fs.readFileSync(LIVE_APP_JS, "utf8").replace(/\r\n/g, "\n");
    const bi = appSrc.indexOf(BEGIN_MARKER);
    const biLast = appSrc.lastIndexOf(BEGIN_MARKER);
    const ei = appSrc.indexOf(END_MARKER);
    const eiLast = appSrc.lastIndexOf(END_MARKER);
    if (bi >= 0 && ei > bi && bi === biLast && ei === eiLast) {
      const existingBlock = appSrc.slice(bi, ei + END_MARKER.length);
      if (existingBlock !== inlineBlock) {
        console.error("DRIFT: Inline SOLSCOPE LIVE-CORE block in docs/live-app.js is out of sync with src/core/*.js!");
        ok = false;
      }
    } else {
      console.error("DRIFT: docs/live-app.js has missing or duplicate GENERATED SOLSCOPE LIVE-CORE markers!");
      ok = false;
    }
  }
  if (!ok) process.exit(1);
  console.log(`CHECK_CORE_OK: ${exportCount} exports, CORE_SOURCE_SHA256=${sourceSha.slice(0, 16)}...`);
} else {
  fs.writeFileSync(OUT_CORE_JS, liveCoreJs, "utf8");
  fs.mkdirSync(path.dirname(EXT_CORE_JS), { recursive: true });
  fs.writeFileSync(EXT_CORE_JS, liveCoreJs, "utf8");
  console.log(`BUILT docs/live-core.js + extensions/solscope-chrome/lib/live-core.js (${liveCoreJs.length} bytes, ${exportCount} exports, sha=${sourceSha.slice(0, 16)}...)`);
  if (!fs.existsSync(LIVE_APP_JS)) {
    throw new Error("Missing docs/live-app.js — cannot sync inline core block (fail-closed)");
  }
  const appSrc = fs.readFileSync(LIVE_APP_JS, "utf8").replace(/\r\n/g, "\n");
  const bi = appSrc.indexOf(BEGIN_MARKER);
  const biLast = appSrc.lastIndexOf(BEGIN_MARKER);
  const ei = appSrc.indexOf(END_MARKER);
  const eiLast = appSrc.lastIndexOf(END_MARKER);
  if (bi >= 0 && ei > bi && bi === biLast && ei === eiLast) {
    const updated = appSrc.slice(0, bi) + inlineBlock + appSrc.slice(ei + END_MARKER.length);
    fs.writeFileSync(LIVE_APP_JS, updated, "utf8");
    console.log(`SYNCED inline core block into docs/live-app.js (${inlineBlock.length} bytes)`);
  } else {
    throw new Error("docs/live-app.js has missing or duplicate GENERATED SOLSCOPE LIVE-CORE markers (fail-closed)");
  }
}
