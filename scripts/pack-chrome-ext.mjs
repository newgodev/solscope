#!/usr/bin/env node
// Deterministic zero-dependency Chrome Web Store MV3 packager for SolScope.
// Packs strictly the 9 runtime files into solscope-chrome-v<VERSION>.zip (excluding README.md, tests, popups).
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { VERSION } from "../src/core/version.js";

const ROOT = path.resolve(import.meta.dirname, "..");
const EXT_DIR = path.join(ROOT, "extensions", "solscope-chrome");
const OUT_DIR = process.argv[2] ? path.resolve(process.argv[2]) : path.resolve("E:\\workspace\\solscope-chrome-store");
const OUT_ZIP = path.join(OUT_DIR, `solscope-chrome-v${VERSION}.zip`);

const REQUIRED_FILES = [
  "manifest.json",
  "background.js",
  "content.js",
  "sidepanel.html",
  "sidepanel.js",
  "lib/live-core.js",
  "icons/icon16.png",
  "icons/icon48.png",
  "icons/icon128.png"
];

const manifest = JSON.parse(fs.readFileSync(path.join(EXT_DIR, "manifest.json"), "utf8"));
if (manifest.version !== VERSION) {
  throw new Error(`manifest.json version (${manifest.version}) !== VERSION (${VERSION})`);
}
for (const rel of REQUIRED_FILES) {
  const full = path.join(EXT_DIR, rel);
  if (!fs.existsSync(full)) throw new Error(`Missing required extension file: ${rel}`);
}

fs.mkdirSync(OUT_DIR, { recursive: true });
if (fs.existsSync(OUT_ZIP)) fs.unlinkSync(OUT_ZIP);

// Use Python zipfile on Windows (or zip on POSIX) for clean forward-slash ZIP entries
const pyCode = `
import os, sys, zipfile
ext_dir, out_zip = sys.argv[1], sys.argv[2]
files = sys.argv[3:]
with zipfile.ZipFile(out_zip, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
    for rel in files:
        zf.write(os.path.join(ext_dir, rel), arcname=rel.replace("\\\\", "/"))
with zipfile.ZipFile(out_zip, "r") as zf:
    names = zf.namelist()
    assert len(names) == len(files), f"Expected {len(files)} entries, got {len(names)}"
    print("PACK_EXT_OK", out_zip, len(names), os.path.getsize(out_zip))
`;

const pyBin = process.platform === "win32" && fs.existsSync("E:\\ai\\venv\\Scripts\\python.exe")
  ? "E:\\ai\\venv\\Scripts\\python.exe"
  : "python3";
const res = execFileSync(pyBin, ["-c", pyCode, EXT_DIR, OUT_ZIP, ...REQUIRED_FILES], { encoding: "utf8" });
process.stdout.write(res);
