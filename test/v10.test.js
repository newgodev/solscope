// Comprehensive deterministic test suite for SolScope v1.0.0:
// Pre-Sign Transaction Drainer Firewall (Legacy & Versioned v0 wire decoder, SetAuthority, System::Assign,
// Unlimited Approve + ALT), CLI `solscope tx`, MCP #7 tool `solscope_inspect_tx`, HTTP `/api/tx`, & SVG Graph UI.

import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readFile } from "node:fs/promises";

import {
  buildSyntheticTransactionBase64,
  decodeSolanaTransactionBytes,
  inspectRawTransactionBase64,
  inspectTransaction
} from "../src/tx-firewall.js";
import { parseCliArgs } from "../src/cli-args.js";
import { handleMcpRequest, MCP_TOOLS } from "../src/mcp-server.js";
import { createSolScopeServer } from "../src/server.js";

const execFileAsync = promisify(execFile);

test("v1.0 tx-firewall: decodes Legacy multi-instruction drainer (SetAuthority + System::Assign) -> DRAINER_BLOCK", async () => {
  const b64 = buildSyntheticTransactionBase64("drainer");
  const decoded = decodeSolanaTransactionBytes(Buffer.from(b64, "base64"));
  assert.equal(decoded.version, "legacy");
  assert.equal(decoded.instructions.length, 2);

  const rep = await inspectRawTransactionBase64(b64);
  assert.equal(rep.verdict, "DRAINER_BLOCK");
  assert.equal(rep.allowSign, false);
  assert.equal(rep.riskScore, 100);
  const ids = rep.findings.map((f) => f.id);
  assert.ok(ids.includes("DRN-001"), "Must catch SPL Token SetAuthority AccountOwner takeover");
  assert.ok(ids.includes("DRN-002"), "Must catch System::Assign wallet ownership hijack");
  assert.equal(rep.firewallDigest.length, 16);
});

test("v1.0 tx-firewall: decodes Versioned v0 tx with Address Lookup Table + Unlimited Approve -> DRAINER_BLOCK", async () => {
  const b64 = buildSyntheticTransactionBase64("v0-approve");
  const decoded = decodeSolanaTransactionBytes(Buffer.from(b64, "base64"));
  assert.equal(decoded.version, "v0");
  assert.equal(decoded.addressTableLookups.length, 1);

  const rep = await inspectRawTransactionBase64(b64);
  assert.equal(rep.verdict, "DRAINER_BLOCK");
  assert.equal(rep.altCount, 1);
  assert.ok(rep.findings.some((f) => f.id === "DRN-003"));
  assert.ok(rep.findings.some((f) => f.id === "DRN-007"));
});

test("v1.0 tx-firewall: clears legitimate small SOL transfer + Memo -> SAFE", async () => {
  const rep = await inspectTransaction("safe", { mock: true });
  assert.equal(rep.verdict, "SAFE");
  assert.equal(rep.allowSign, true);
  assert.equal(rep.riskScore, 0);
  assert.equal(rep.findings.length, 0);
  assert.equal(rep.instructionCount, 2);
});

test("v1.0 CLI `solscope tx`, MCP #7 `solscope_inspect_tx`, and HTTP `/api/tx` E2E", async () => {
  const parsed = parseCliArgs(["tx", "drainer", "--mock", "--json"]);
  assert.deepEqual([parsed.command, parsed.targets[0], parsed.mock, parsed.format], ["tx", "drainer", true, "json"]);

  // CLI exits code 2 on DRAINER_BLOCK (CI/agent hard gate!)
  let exitCode = 0;
  let stdout = "";
  try {
    const res = await execFileAsync(process.execPath, ["bin/solscope.js", "tx", "drainer", "--mock", "--json"], {
      cwd: new URL("..", import.meta.url)
    });
    stdout = res.stdout;
  } catch (err) {
    exitCode = err.code;
    stdout = err.stdout;
  }
  assert.equal(exitCode, 2);
  const cliJson = JSON.parse(stdout);
  assert.equal(cliJson.verdict, "DRAINER_BLOCK");

  // MCP tool #7
  assert.equal(MCP_TOOLS.length, 10);
  assert.ok(MCP_TOOLS.some((t) => t.name === "solscope_inspect_tx"));
  const mcpRes = await handleMcpRequest({
    jsonrpc: "2.0",
    id: 100,
    method: "tools/call",
    params: { name: "solscope_inspect_tx", arguments: { tx: "v0-approve", mock: true } }
  });
  const mcpOut = JSON.parse(mcpRes.result.content[0].text);
  assert.equal(mcpOut.verdict, "DRAINER_BLOCK");
  assert.equal(mcpOut.allowSign, false);

  // HTTP GET + POST /api/tx
  const server = createSolScopeServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  try {
    const r1 = await fetch(`http://127.0.0.1:${port}/api/tx?tx=safe&mock=1`);
    assert.equal(r1.status, 200);
    assert.equal((await r1.json()).verdict, "SAFE");

    const r2 = await fetch(`http://127.0.0.1:${port}/api/tx`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tx: buildSyntheticTransactionBase64("drainer") })
    });
    assert.equal(r2.status, 200);
    assert.equal((await r2.json()).verdict, "DRAINER_BLOCK");
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("v1.0 UI contract: SVG cluster graph container wired cleanly with zero innerHTML sinks", async () => {
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const js = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  assert.ok(html.includes('id="clustersSvgWrap"'));
  assert.ok(js.includes("buildClusterSvgGraph"));
  for (const forbidden of ["inner" + "HTML", "outer" + "HTML", "insertAdjacent" + "HTML", "document." + "write"]) {
    assert.equal(js.includes(forbidden), false, `public/app.js must never contain ${forbidden}`);
  }
});
