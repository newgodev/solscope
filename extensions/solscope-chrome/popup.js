const tMint = document.getElementById("tMint");
const tTx = document.getElementById("tTx");
const pMint = document.getElementById("pMint");
const pTx = document.getElementById("pTx");
const mintIn = document.getElementById("mintIn");
const txIn = document.getElementById("txIn");
const out = document.getElementById("out");

let reqSeq = 0;
let activeMode = "mint";

function setMode(mode) {
  activeMode = mode === "tx" ? "tx" : "mint";
  reqSeq += 1;
  const isMint = activeMode === "mint";
  tMint.classList.toggle("active", isMint);
  tTx.classList.toggle("active", !isMint);
  pMint.style.display = isMint ? "" : "none";
  pTx.style.display = isMint ? "none" : "";
  out.className = "out";
  while (out.firstChild) out.removeChild(out.firstChild);
}
tMint.addEventListener("click", () => setMode("mint"));
tTx.addEventListener("click", () => setMode("tx"));

function renderLines(tone, lines, linkUrl) {
  out.className = `out show ${tone || ""}`.trim();
  while (out.firstChild) out.removeChild(out.firstChild);
  for (const [k, v] of lines) {
    const row = document.createElement("div");
    const strong = document.createElement("strong");
    strong.textContent = `${k}: `;
    row.appendChild(strong);
    row.appendChild(document.createTextNode(String(v)));
    out.appendChild(row);
  }
  if (linkUrl) {
    const a = document.createElement("a");
    a.href = linkUrl;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.textContent = "Open Full TLV X-Ray & Cabal Graph ↗";
    a.style.cssText = "display:inline-block;margin-top:8px;color:#14f195;font-weight:700;text-decoration:none;";
    out.appendChild(a);
  }
}

async function runMint() {
  const raw = mintIn.value.trim();
  if (!raw) return;
  const mySeq = ++reqSeq;
  renderLines("", [["Status", "Auditing live Solana mainnet bytes..."]]);
  chrome.runtime.sendMessage({ type: "SOLSCOPE_AUDIT_MINT", input: raw }, (res) => {
    if (mySeq !== reqSeq || activeMode !== "mint") return;
    if (chrome.runtime.lastError || !res || !res.ok) {
      renderLines("v-limit", [["Error", chrome.runtime.lastError?.message || res?.error || "Audit failed"]]);
      return;
    }
    const tone = res.verdict === "BLOCK" ? "v-block" : res.verdict === "LIMIT" ? "v-limit" : "v-allow";
    const taxStr = res.pendingTransferFeeBps > res.transferFeeBps
      ? `${res.transferFeeBps} bps now -> ${res.pendingTransferFeeBps} bps pending`
      : `${res.transferFeeBps} bps`;
    renderLines(tone, [
      ["Token", `${res.symbol} (${res.isToken2022 ? `Token-2022 · ${res.extensionCount} TLV` : "SPL"})`],
      ["Verdict", `${res.verdict} (${res.score}/100 ${res.tier})`],
      ["Transfer Tax", taxStr],
      ["LP Safety", res.lpStatus],
      ["Top-10 Own", res.top10Pct !== null && res.top10Pct !== undefined ? `${res.top10Pct}%` : "N/A"],
      ["Triggers", res.hardBlocks?.length ? res.hardBlocks.join(", ") : (res.limitReasons?.length ? res.limitReasons.join(", ") : "None")]
    ], res.fullReportUrl);
  });
}

function runTx() {
  const raw = txIn.value.trim();
  if (!raw) return;
  const mySeq = ++reqSeq;
  chrome.runtime.sendMessage({ type: "SOLSCOPE_AUDIT_TX", rawBase64: raw }, (res) => {
    if (mySeq !== reqSeq || activeMode !== "tx") return;
    if (chrome.runtime.lastError || !res || !res.ok) {
      renderLines("v-block", [["Blocked (Parse Error)", chrome.runtime.lastError?.message || res?.error || "Malformed Base64 tx"]]);
      return;
    }
    const isBlocked = !res.allowSign || res.policyDecision === "DENY" || res.verdict === "DRAINER_BLOCK" || res.verdict === "REJECTED";
    const isWarn = !isBlocked && (res.policyDecision === "WARN" || res.verdict === "WARN");
    const tone = isBlocked ? "v-block" : isWarn ? "v-limit" : "v-allow";
    const rows = [
      ["Firewall", `${res.verdict} (${res.score}/100 · allowSign=${res.allowSign})`],
      ["Policy Gate", res.policyDecision],
      ["Findings", res.findings?.length ? res.findings.map((f) => `${f.id} ${f.title}`).join(" | ") : "No drainer patterns detected"]
    ];
    if (Array.isArray(res.policyViolations) && res.policyViolations.length > 0) {
      rows.push(["Policy Violations", res.policyViolations.map((v) => `${v.code}: ${v.message}`).join(" | ")]);
    }
    rows.push(["Digest", `${String(res.firewallDigest || "").slice(0, 16)}...`]);
    renderLines(tone, rows);
  });
}

document.getElementById("scanMint").addEventListener("click", runMint);
document.getElementById("scanTx").addEventListener("click", runTx);
document.getElementById("pasteMint").addEventListener("click", async () => {
  try {
    const t = await navigator.clipboard.readText();
    if (t) { mintIn.value = t.trim(); runMint(); }
  } catch {}
});
document.getElementById("pasteTx").addEventListener("click", async () => {
  try {
    const t = await navigator.clipboard.readText();
    if (t) { txIn.value = t.trim(); runTx(); }
  } catch {}
});
