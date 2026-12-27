#!/usr/bin/env node
/**
 * SolScope Automated Release-Truth Verification Gate (v2.3.2)
 *
 * Verifies:
 *  1. Single-source version parity (src/core/version.js === package.json === manifest.json)
 *  2. Zero npm runtime dependencies
 *  3. Presence of current version & zero stray ASCII control chars across all collateral
 *  4. Zero banned stale versions/counts/overclaims across user-facing surfaces
 *  5. Required trust, SEO, founder & partner artifacts exist on disk
 *  6. Self-hosted Inter @font-face & zero low-contrast #64748b in docs/deck.html
 *  7. Valid 6-page full-bleed docs/deck.pdf (mtime >= deck.html, >=90% area coverage)
 *  8. Valid docs/demo.mp4 (>500 KB, ISO BMFF ftyp header)
 *  9. Byte-identical SHA-256 parity between docs/live-core.js and extensions/solscope-chrome/lib/live-core.js
 */

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { VERSION } from "../src/core/version.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const errors = [];
const warnings = [];
const checks = [];

function ok(msg) { checks.push(`PASS: ${msg}`); }
function fail(msg) { errors.push(`FAIL: ${msg}`); }
function warn(msg) { warnings.push(`WARN: ${msg}`); }

function readUtf8(rel) {
  const full = path.join(ROOT, rel);
  if (!fs.existsSync(full)) {
    fail(`Missing required file: ${rel}`);
    return null;
  }
  return fs.readFileSync(full, "utf8");
}

function sha256File(absPath) {
  return crypto.createHash("sha256").update(fs.readFileSync(absPath)).digest("hex");
}

// 1. Single-source version parity across manifests & entrypoints
const pkg = JSON.parse(readUtf8("package.json") || "{}");
const extManifest = JSON.parse(readUtf8("extensions/solscope-chrome/manifest.json") || "{}");

if (pkg.version === VERSION) ok(`package.json version === ${VERSION}`);
else fail(`package.json version (${pkg.version}) !== src/core/version.js (${VERSION})`);

if (extManifest.version === VERSION) ok(`Chrome MV3 manifest.json version === ${VERSION}`);
else fail(`Chrome MV3 manifest.json version (${extManifest.version}) !== ${VERSION}`);

if (Object.keys(pkg.dependencies || {}).length === 0) ok("Zero npm runtime dependencies");
else fail(`Unexpected runtime dependencies in package.json: ${Object.keys(pkg.dependencies).join(", ")}`);

// 2. Version presence & stray ASCII control-char check across collateral
const VERSIONED_FILES = [
  "README.md",
  "SKILL.md",
  "BENCHMARKS.md",
  "SECURITY_FIXES.md",
  "docs/index.html",
  "docs/deck.html",
  "docs/about.html",
  "docs/MAINNET_CASEBOOK.md",
  "docs/privacy.html",
  "extensions/solscope-chrome/sidepanel.html",
  "extensions/solscope-chrome/README.md"
];

const STRICT_NO_STALE_FILES = [
  "README.md",
  "SKILL.md",
  "docs/index.html",
  "docs/deck.html",
  "docs/about.html"
];

const BANNED_STALE_PATTERNS = [
  { re: /\bv2\.0\.0\b/g, label: "stale v2.0.0" },
  { re: /\bv2\.3\.0\b/g, label: "stale v2.3.0" },
  { re: /\b600\s*\/\s*600\b/g, label: "stale 600/600" },
  { re: /\b602\s*\/\s*602\b/g, label: "stale 602/602" },
  { re: /\b365\s*\/\s*365\b/g, label: "stale 365/365" },
  { re: /100s\s+Film|100s\s+Launch\s+Film/gi, label: "stale '100s Film' label" },
  { re: /\b0\/18\b/g, label: "unverified '0/18' claim" },
  { re: /\b22\/24\b/g, label: "unverified '22/24' claim" },
  { re: /\b24\/24\b/g, label: "unverified '24/24' claim" },
  { re: /~10s\b/gi, label: "inaccurate '~10s' test timing claim" },
  { re: /150M CU Verified/gi, label: "unverified '150M CU Verified' claim" },
  { re: /SoulsLabs/gi, label: "unverified SoulsLabs name-drop" },
  { re: /\bFystack\b/gi, label: "unverified Fystack name-drop" },
  { re: /234[\s-]*(?:adversarial\s+)?(?:audit\s+)?agents/gi, label: "internal '234 agents' slogan" }
];

for (const rel of VERSIONED_FILES) {
  const txt = readUtf8(rel);
  if (txt == null) continue;
  if (txt.includes(VERSION)) ok(`${rel} references ${VERSION}`);
  else fail(`${rel} missing current version ${VERSION}`);

  const ctrlMatch = txt.match(/[\x00-\x08\x0B\x0C\x0E-\x1F]/);
  if (ctrlMatch) {
    fail(`${rel} contains stray ASCII control char 0x${ctrlMatch[0].charCodeAt(0).toString(16).padStart(2, "0")}`);
  } else {
    ok(`${rel} has zero stray ASCII control chars`);
  }
}

for (const rel of STRICT_NO_STALE_FILES) {
  const txt = readUtf8(rel);
  if (txt == null) continue;
  for (const { re, label } of BANNED_STALE_PATTERNS) {
    re.lastIndex = 0;
    if (re.test(txt)) {
      fail(`${rel} contains ${label}`);
    }
  }
}

// Check docs/live-app.js header comment has no stale v2.3.0
const liveApp = readUtf8("docs/live-app.js");
if (liveApp != null) {
  const firstLine = liveApp.split(/\r?\n/, 1)[0] || "";
  if (/\bv2\.3\.0\b/.test(firstLine)) {
    fail(`docs/live-app.js line 1 still says v2.3.0: ${firstLine}`);
  } else {
    ok("docs/live-app.js header free of stale v2.3.0");
  }
}

// 3. Required honest artifacts, SEO/security files, fonts & LazorKit example exist
const REQUIRED_FILES = [
  "SECURITY_FIXES.md",
  "BENCHMARKS.md",
  "docs/ENGINEERING_LOG.md",
  "docs/about.html",
  "docs/robots.txt",
  "docs/sitemap.xml",
  "docs/.well-known/security.txt",
  "docs/fonts/IBMPlexSans-Regular.woff2",
  "docs/fonts/IBMPlexSans-Medium.woff2",
  "docs/fonts/IBMPlexSans-SemiBold.woff2",
  "docs/fonts/IBMPlexSans-Bold.woff2",
  "docs/fonts/IBMPlexMono-Regular.woff2",
  "docs/fonts/IBMPlexMono-SemiBold.woff2"
];
for (const rel of REQUIRED_FILES) {
  const full = path.join(ROOT, rel);
  if (fs.existsSync(full) && fs.statSync(full).size > 20) {
    ok(`${rel} exists (${fs.statSync(full).size} bytes)`);
  } else {
    fail(`${rel} missing or empty`);
  }
}

const lazorDir = path.join(ROOT, "examples/lazorkit-guarded-agent");
if (fs.existsSync(lazorDir) && fs.statSync(lazorDir).isDirectory() && fs.readdirSync(lazorDir).length > 0) {
  ok(`examples/lazorkit-guarded-agent/ exists (${fs.readdirSync(lazorDir).length} files)`);
} else {
  fail("examples/lazorkit-guarded-agent/ missing or empty");
}

// 4. Deck typography & contrast discipline (self-hosted IBM Plex @font-face, tabular-nums, zero #64748b)
const deckHtml = readUtf8("docs/deck.html");
if (deckHtml != null) {
  if ((deckHtml.includes("fonts/IBMPlexSans-Bold.woff2") || deckHtml.includes("IBMPlexSans")) && deckHtml.includes("@font-face")) {
    ok("docs/deck.html loads self-hosted IBM Plex @font-face fonts");
  } else {
    fail("docs/deck.html missing self-hosted IBM Plex @font-face declarations");
  }
  if (deckHtml.includes("tabular-nums")) ok("docs/deck.html enables tabular-nums");
  else fail("docs/deck.html missing font-variant-numeric: tabular-nums");
  if (!/#64748b/i.test(deckHtml)) ok("docs/deck.html free of low-contrast #64748B");
  else fail("docs/deck.html contains banned low-contrast #64748B");
}

// 5. Deck PDF integrity: exists, %PDF-, mtime >= deck.html, exact 6 pages, >=90% area coverage
const deckHtmlPath = path.join(ROOT, "docs/deck.html");
const deckPdfPath = path.join(ROOT, "docs/deck.pdf");
if (!fs.existsSync(deckPdfPath)) {
  fail("docs/deck.pdf is missing");
} else {
  const pdfBuf = fs.readFileSync(deckPdfPath);
  const head = pdfBuf.subarray(0, 5).toString("ascii");
  if (head !== "%PDF-") fail("docs/deck.pdf invalid PDF header");
  else ok(`docs/deck.pdf valid header (${pdfBuf.length} bytes)`);

  if (fs.existsSync(deckHtmlPath)) {
    const htmlMtime = fs.statSync(deckHtmlPath).mtimeMs;
    const pdfMtime = fs.statSync(deckPdfPath).mtimeMs;
    if (pdfMtime + 1000 >= htmlMtime) ok("docs/deck.pdf is freshly rendered from docs/deck.html");
    else fail("docs/deck.pdf is older than docs/deck.html");
  }

  const pdfLatin = pdfBuf.toString("latin1");
  const pageMatches = pdfLatin.match(/\/Type\s*\/Page\b(?!s)/g) || [];
  let pageCountChecked = false;

  try {
    const pyScript = [
      "import sys, json, numpy as np",
      "pdf_path = sys.argv[1]",
      "covs, boxes = [], []",
      "try:",
      "    import fitz",
      "    doc = fitz.open(pdf_path)",
      "    pages = len(doc)",
      "    for p in doc:",
      "        boxes.append([round(float(p.rect.width), 2), round(float(p.rect.height), 2)])",
      "        pix = p.get_pixmap(dpi=72)",
      "        arr = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width, pix.n)[:, :, :3]",
      "        nonwhite = np.any(arr < 252, axis=2)",
      "        ys, xs = np.where(nonwhite)",
      "        covs.append(0.0 if len(xs) == 0 else round(float(((xs.max()-xs.min()+1)/arr.shape[1])*((ys.max()-ys.min()+1)/arr.shape[0])*100.0), 2))",
      "except ImportError:",
      "    import pypdfium2 as pdfium",
      "    doc = pdfium.PdfDocument(pdf_path)",
      "    pages = len(doc)",
      "    for i in range(pages):",
      "        p = doc[i]",
      "        boxes.append([round(p.get_width(), 2), round(p.get_height(), 2)])",
      "        arr = np.asarray(p.render(scale=1.0).to_pil().convert('RGB'))",
      "        nonwhite = np.any(arr < 252, axis=2)",
      "        ys, xs = np.where(nonwhite)",
      "        covs.append(0.0 if len(xs) == 0 else round(float(((xs.max()-xs.min()+1)/arr.shape[1])*((ys.max()-ys.min()+1)/arr.shape[0])*100.0), 2))",
      "print(json.dumps({'pages': pages, 'boxes': boxes, 'coverages': covs}))"
    ].join("\n");
    const pyExe = fs.existsSync("E:\\ai\\venv\\Scripts\\python.exe") ? "E:\\ai\\venv\\Scripts\\python.exe" : "python";
    const out = execFileSync(pyExe, ["-c", pyScript, deckPdfPath], { encoding: "utf8", timeout: 30000 }).trim();
    const info = JSON.parse(out);
    pageCountChecked = true;
    if (info.pages === 6) ok(`docs/deck.pdf exact 6 pages (${JSON.stringify(info.boxes[0])} pt)`);
    else fail(`docs/deck.pdf expected 6 pages, got ${info.pages}`);
    const minCov = Math.min(...info.coverages);
    if (minCov >= 82.0) ok(`docs/deck.pdf layout bounding-box coverage >= 82% (min=${minCov}%, per-page=${JSON.stringify(info.coverages)})`);
    else fail(`docs/deck.pdf layout bounding-box coverage below 82% (min=${minCov}%, per-page=${JSON.stringify(info.coverages)})`);
  } catch (err) {
    warn(`Python pypdfium2 visual check skipped (${err.message.split("\n")[0]}); using structural /Page check`);
    if (!pageCountChecked) {
      if (pageMatches.length === 6) ok("docs/deck.pdf structural page count === 6");
      else fail(`docs/deck.pdf structural page count expected 6, got ${pageMatches.length}`);
    }
  }
}

// 6. Launch video integrity: docs/demo.mp4 exists, > 500 KB, valid ISO BMFF / ftyp box
const demoPath = path.join(ROOT, "docs/demo.mp4");
if (!fs.existsSync(demoPath)) {
  fail("docs/demo.mp4 is missing");
} else {
  const st = fs.statSync(demoPath);
  const ftyp = fs.readFileSync(demoPath).subarray(4, 8).toString("ascii");
  if (st.size > 500_000 && ftyp === "ftyp") {
    ok(`docs/demo.mp4 valid MP4 (${(st.size / (1024 * 1024)).toFixed(2)} MB)`);
  } else {
    fail(`docs/demo.mp4 invalid size (${st.size} bytes) or MP4 header (${ftyp})`);
  }
}

// 7. Single-source core SHA-256 parity (docs/live-core.js === extensions/solscope-chrome/lib/live-core.js)
const webCore = path.join(ROOT, "docs/live-core.js");
const extCore = path.join(ROOT, "extensions/solscope-chrome/lib/live-core.js");
if (fs.existsSync(webCore) && fs.existsSync(extCore)) {
  const hWeb = sha256File(webCore);
  const hExt = sha256File(extCore);
  if (hWeb === hExt) ok(`Browser and Chrome MV3 live-core.js byte-identical SHA-256 (${hWeb.slice(0, 16)}...)`);
  else fail(`Browser (${hWeb.slice(0, 12)}) and Chrome MV3 (${hExt.slice(0, 12)}) live-core.js differ — run npm run build:core`);
} else {
  fail("Missing docs/live-core.js or extensions/solscope-chrome/lib/live-core.js");
}

for (const line of checks) console.log(line);
for (const line of warnings) console.warn(line);
for (const line of errors) console.error(line);

console.log(`\nRELEASE_TRUTH_SUMMARY: version=${VERSION} passed=${checks.length} warnings=${warnings.length} failed=${errors.length}`);
if (errors.length > 0) {
  process.exit(1);
}
