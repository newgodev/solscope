import test from "node:test";
import assert from "node:assert/strict";

import { decodeBase58, encodeBase58, isValidSolanaAddress } from "../src/base58.js";
import {
  addCommas,
  computeExactSharePct,
  computeRoundTripLossBps,
  formatTokenAmount
} from "../src/bigint-math.js";
import { decodeMintAccount } from "../src/mint-decoder.js";
import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from "../src/presets.js";
import { computeExecutionRisk } from "../src/risk-engine.js";
import { estimateConstantProductTrade } from "../src/slippage.js";

test("base58 encode/decode round-trip and Solana address validation", () => {
  const usdc = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
  const raw = decodeBase58(usdc);
  assert.equal(raw.length, 32);
  assert.equal(encodeBase58(raw), usdc);

  const zeroKey = new Uint8Array(32);
  assert.equal(encodeBase58(zeroKey), "1".repeat(32));
  assert.equal(isValidSolanaAddress(usdc), true);
  assert.equal(isValidSolanaAddress("not-a-valid-address-0OIl"), false);
  assert.equal(isValidSolanaAddress(""), false);
});

test("bigint-math preserves full u64 precision beyond Number.MAX_SAFE_INTEGER", () => {
  // u64::MAX = 18446744073709551615 (20 digits; IEEE-754 float loses last 4 digits!)
  const u64Max = 18446744073709551615n;
  const formatted = formatTokenAmount(u64Max, 6);
  assert.equal(formatted, "18446744073709.551615");
  assert.equal(addCommas(formatted), "18,446,744,073,709.551615");

  // Exact share percentage on huge supply
  const share = computeExactSharePct(4611686018427387904n, u64Max);
  assert.equal(share.pctFormatted, "25.00%");
  assert.equal(share.bps, 2500);

  // Round-trip bps loss using BigInt
  const rt = computeRoundTripLossBps(1_000_000_000n, 995_000_000n);
  assert.equal(rt.lossBps, 50);
  assert.equal(rt.lossPct, 0.5);
});

test("mint-decoder parses 82-byte SPL Token mint with BigInt supply > MAX_SAFE_INTEGER", () => {
  const buf = Buffer.alloc(82);
  // mintAuthorityOption = 0 (revoked)
  buf.writeUInt32LE(0, 0);
  // supply = 99999999999999999n (above MAX_SAFE_INTEGER)
  const hugeSupply = 99999999999999999n;
  buf.writeBigUInt64LE(hugeSupply, 36);
  // decimals = 5
  buf.writeUInt8(5, 44);
  // isInitialized = 1
  buf.writeUInt8(1, 45);
  // freezeAuthorityOption = 1 + 32B pubkey
  buf.writeUInt32LE(1, 46);
  const freezeBytes = decodeBase58("4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R");
  Buffer.from(freezeBytes).copy(buf, 50);

  const decoded = decodeMintAccount(
    "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
    buf.toString("base64"),
    TOKEN_PROGRAM_ID
  );

  assert.equal(decoded.tokenStandard, "SPL Token");
  assert.equal(decoded.isToken2022, false);
  assert.equal(decoded.supplyRaw, hugeSupply.toString());
  assert.equal(decoded.supplyExact, "999999999999.99999");
  assert.equal(decoded.decimals, 5);
  assert.equal(decoded.mintAuthority, null);
  assert.equal(decoded.freezeAuthority, "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R");
  assert.equal(decoded.extensions.length, 0);
});

test("mint-decoder parses Token-2022 TLV extensions (TransferFeeConfig, PermanentDelegate, DefaultAccountState)", () => {
  // Base 165 bytes + 1 byte AccountType (1 = Mint) + TLV entries
  const parts = [];
  const header = Buffer.alloc(166);
  header.writeBigUInt64LE(1_000_000_000_000n, 36); // 1,000,000 tokens (6 dec)
  header.writeUInt8(6, 44);
  header.writeUInt8(1, 45);
  header.writeUInt8(1, 165); // AccountType::Mint
  parts.push(header);

  // TLV 1: TransferFeeConfig (type=1, len=108), newer fee = 500 bps (5%)
  const tlv1Hdr = Buffer.alloc(4);
  tlv1Hdr.writeUInt16LE(1, 0);
  tlv1Hdr.writeUInt16LE(108, 2);
  const tlv1Body = Buffer.alloc(108);
  tlv1Body.writeUInt16LE(500, 88); // olderTransferFee bps
  tlv1Body.writeUInt16LE(500, 106); // newerTransferFee bps
  parts.push(tlv1Hdr, tlv1Body);

  // TLV 2: PermanentDelegate (type=12, len=32)
  const tlv2Hdr = Buffer.alloc(4);
  tlv2Hdr.writeUInt16LE(12, 0);
  tlv2Hdr.writeUInt16LE(32, 2);
  const delegateBytes = Buffer.from(decodeBase58("JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN"));
  parts.push(tlv2Hdr, delegateBytes);

  // TLV 3: DefaultAccountState = Frozen (type=6, len=1, val=2)
  const tlv3 = Buffer.from([6, 0, 1, 0, 2]);
  parts.push(tlv3);

  const full = Buffer.concat(parts);
  const decoded = decodeMintAccount(
    "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo",
    full.toString("base64"),
    TOKEN_2022_PROGRAM_ID
  );

  assert.equal(decoded.isToken2022, true);
  assert.equal(decoded.extensions.length, 3);
  assert.equal(decoded.extensionSummary.transferFeeBps, 500);
  assert.equal(decoded.extensionSummary.hasActiveTransferFee, true);
  assert.equal(decoded.extensionSummary.permanentDelegate, "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN");
  assert.equal(decoded.extensionSummary.defaultAccountState, "Frozen");
});

test("constant-product slippage increases monotonically with trade size and compounds Token-2022 tax", () => {
  const s100 = estimateConstantProductTrade(100, 200_000, 25, 0);
  const s1k = estimateConstantProductTrade(1000, 200_000, 25, 0);
  const s10k = estimateConstantProductTrade(10000, 200_000, 25, 0);

  assert.equal(s100.available, true);
  assert.ok(s100.roundTripModelBps < s1k.roundTripModelBps);
  assert.ok(s1k.roundTripModelBps < s10k.roundTripModelBps);

  // 500 bps (5%) transfer fee applied on buy & sell => > 1000 bps round trip loss
  const taxed = estimateConstantProductTrade(100, 10_000_000, 25, 500);
  assert.ok(taxed.roundTripModelBps > 1000, `Expected >1000 bps with 5% tax, got ${taxed.roundTripModelBps}`);

  // Zero liquidity handled safely without NaN
  const empty = estimateConstantProductTrade(1000, 0, 25, 0);
  assert.equal(empty.available, false);
});

test("risk-engine scores clean token low and dangerous Token-2022 token critical", () => {
  const clean = computeExecutionRisk({
    mintInfo: {
      mint: "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R",
      isToken2022: false,
      isNativeWrappedSol: false,
      mintAuthority: null,
      freezeAuthority: null,
      extensionSummary: {}
    },
    holders: { top10Pct: 18.2, sourceLabel: "RPC Live" },
    pools: { totalLiquidityUsd: 5_000_000, topPoolLiquidityUsd: 2_000_000, poolCount: 12 },
    slippage: { effective10kRoundTripBps: 18 },
    jupiterMeta: { isVerified: true }
  });
  assert.equal(clean.score, 0);
  assert.equal(clean.tier, "LOW");

  const risky = computeExecutionRisk({
    mintInfo: {
      mint: "So11111111111111111111111111111111111111113",
      isToken2022: true,
      isNativeWrappedSol: false,
      mintAuthority: "SomeAuth11111111111111111111111111111111111",
      freezeAuthority: "SomeAuth11111111111111111111111111111111111",
      extensionSummary: {
        permanentDelegate: "SomeAuth11111111111111111111111111111111111",
        hasActiveTransferFee: true,
        transferFeeBps: 500,
        defaultAccountState: "Frozen"
      }
    },
    holders: { top10Pct: 72.5, sourceLabel: "RPC Live" },
    pools: { totalLiquidityUsd: 12_000, topPoolLiquidityUsd: 10_000, poolCount: 1 },
    slippage: { effective10kRoundTripBps: 1800 },
    jupiterMeta: { isVerified: false }
  });
  assert.equal(risky.score, 100);
  assert.equal(risky.tier, "CRITICAL");
  assert.ok(risky.activeRiskFlagsCount >= 7);
});
