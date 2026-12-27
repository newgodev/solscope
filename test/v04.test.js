import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateLpSafety,
  renderRiskBadgeSvg,
  INCINERATOR_ADDRESS,
  KNOWN_LP_LOCKERS
} from '../src/lp-verifier.js';

describe('lp-verifier v0.4', () => {
  describe('evaluateLpSafety', () => {
    it('burned LP (>=90% to incinerator) -> status "burned", riskDelta 0', () => {
      const result = evaluateLpSafety({
        lpSupplyRaw: '1000000000',
        largestLpAccounts: [
          { amount: '950000000', owner: INCINERATOR_ADDRESS },
          { amount: '50000000', owner: 'random1111111111111111111111111111111111111' }
        ],
        poolLiquidityUsd: 2500000
      });

      assert.strictEqual(result.status, 'burned');
      assert.strictEqual(result.riskDelta, 0);
      assert.strictEqual(result.burnedPct, 95);
      assert.strictEqual(result.lockedPct, 0);
      assert.strictEqual(result.securedPct, 95);
      assert.deepStrictEqual(result.lockersUsed, []);
      assert.strictEqual(result.summary, '95.0% of LP supply permanently burned');
    });

    it('locked LP (Streamflow / Raydium Lockr / Jupiter Lock) -> status "locked", lockersUsed populated', () => {
      const result = evaluateLpSafety({
        lpSupplyRaw: '1000000000',
        largestLpAccounts: [
          { amount: '400000000', address: '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU', owner: 'strmRqUCoQUgGUan5YhzUZa6KqdzwX5L6FpUxfmKg5m', lockStateVerified: true, lockProof: { programId: 'strmRqUCoQUgGUan5YhzUZa6KqdzwX5L6FpUxfmKg5m', escrowAccount: '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU', nonCancelable: true }, cancelableBySender: false, cancelableByRecipient: false, unlockDate: Math.floor(Date.now() / 1000) + 86400 * 365 },
          { amount: '450000000', ownerProgram: 'LockrWmn6K5twhz3y9w1dQERbmgSaRkfnTeTKbpofwE' },
          { amount: '50000000', owner: INCINERATOR_ADDRESS }
        ],
        poolLiquidityUsd: 1200000
      });

      assert.strictEqual(result.status, 'locked');
      assert.strictEqual(result.riskDelta, 0);
      assert.strictEqual(result.burnedPct, 5);
      assert.strictEqual(result.lockedPct, 85);
      assert.strictEqual(result.securedPct, 90);
      assert.deepStrictEqual(result.lockersUsed, ['Raydium Burn & Earn', 'Streamflow']);
      assert.ok(result.summary.includes('90.0% LP secured'));
      assert.ok(result.summary.includes('(Raydium Burn & Earn, Streamflow)'));
    });

    it('partial lock (~50% secured) -> status "partial"', () => {
      const result = evaluateLpSafety({
        lpSupplyRaw: '2000000000',
        largestLpAccounts: [
          { amount: '400000000', owner: INCINERATOR_ADDRESS },
          { amount: '600000000', owner: 'FEESngU3neckdwib9X3KWqdL7Mjmqk9XNp3uh5JbP4KP' }
        ],
        poolLiquidityUsd: 450000
      });

      assert.strictEqual(result.status, 'partial');
      assert.strictEqual(result.riskDelta, 4);
      assert.strictEqual(result.burnedPct, 20);
      assert.strictEqual(result.lockedPct, 30);
      assert.strictEqual(result.securedPct, 50);
      assert.deepStrictEqual(result.lockersUsed, ['Meteora Stake2Earn']);
      assert.match(result.summary, /^50\.0% LP burned\/locked.*Meteora Stake2Earn/);
    });

    it('unlocked LP on small pool ($80k) -> status "unlocked", riskDelta 12', () => {
      const result = evaluateLpSafety({
        lpSupplyRaw: '1000000000',
        largestLpAccounts: [
          { amount: '80000000', owner: 'randomTrader1111111111111111111111111111' }
        ],
        poolLiquidityUsd: 80000
      });

      assert.strictEqual(result.status, 'unlocked');
      assert.strictEqual(result.riskDelta, 12);
      assert.strictEqual(result.burnedPct, 0);
      assert.strictEqual(result.lockedPct, 0);
      assert.strictEqual(result.securedPct, 0);
      assert.deepStrictEqual(result.lockersUsed, []);
      assert.match(result.summary, /^LP tokens unlocked \(100\.0% circulating/);
    });

    it('unlocked LP on deep pool ($5M) -> status "unlocked", riskDelta 6', () => {
      const result = evaluateLpSafety({
        lpSupplyRaw: '5000000000',
        largestLpAccounts: [
          { amount: '499000000', owner: 'someOtherAddress111111111111111111111' }
        ],
        poolLiquidityUsd: 5000000
      });

      assert.strictEqual(result.status, 'unlocked');
      assert.strictEqual(result.riskDelta, 6);
      assert.strictEqual(result.burnedPct, 0);
      assert.strictEqual(result.lockedPct, 0);
      assert.strictEqual(result.securedPct, 0);
      assert.deepStrictEqual(result.lockersUsed, []);
      assert.match(result.summary, /^LP tokens unlocked \(100\.0% circulating/);
    });

    it('BigInt precision (>2^53 raw supply) returns plain numbers and JSON.stringify succeeds', () => {
      const hugeSupply = '18000000000000000000';
      const result = evaluateLpSafety({
        lpSupplyRaw: hugeSupply,
        largestLpAccounts: [
          { amount: '17100000000000000000', owner: INCINERATOR_ADDRESS }
        ],
        poolLiquidityUsd: 4500000
      });

      assert.strictEqual(result.status, 'burned');
      assert.strictEqual(result.burnedPct, 95);
      assert.strictEqual(result.lockedPct, 0);
      assert.strictEqual(result.securedPct, 95);
      assert.strictEqual(typeof result.burnedPct, 'number');
      assert.strictEqual(typeof result.securedPct, 'number');
      assert.strictEqual(typeof result.riskDelta, 'number');

      let json = '';
      assert.doesNotThrow(() => {
        json = JSON.stringify(result);
      });
      assert.ok(json.includes('"burnedPct":95'));
      assert.ok(json.includes('"status":"burned"'));
      assert.ok(!/\d+n\b/.test(json)); // no BigInt literal suffix
    });

    it('empty/null/zero supply -> status "unknown", riskDelta 0', () => {
      const cases = [
        { lpSupplyRaw: null, largestLpAccounts: [] },
        { lpSupplyRaw: undefined, largestLpAccounts: [] },
        { lpSupplyRaw: '0', largestLpAccounts: [] },
        { lpSupplyRaw: 0, largestLpAccounts: [{ amount: '100' }] },
        { lpSupplyRaw: '', largestLpAccounts: [{ amount: '100' }] },
        { lpSupplyRaw: 'abc', largestLpAccounts: [{ amount: '100' }] }
      ];

      for (const input of cases) {
        const result = evaluateLpSafety(input);
        assert.strictEqual(result.status, 'unknown');
        assert.strictEqual(result.riskDelta, 0);
        assert.strictEqual(result.burnedPct, 0);
        assert.strictEqual(result.lockedPct, 0);
        assert.strictEqual(result.securedPct, 0);
        assert.strictEqual(result.summary, 'LP safety could not be determined');
      }
    });

    it('handles zero-amount accounts, non-objects, and unknown owners gracefully', () => {
      const result = evaluateLpSafety({
        lpSupplyRaw: '1000000',
        largestLpAccounts: [
          null,
          undefined,
          'string',
          123,
          {},
          { amount: 0 },
          { amount: '0' },
          { amount: '-100' },
          { amount: '100', owner: 'unknownOwner123456789' },
          { amount: '200000', owner: INCINERATOR_ADDRESS }
        ],
        poolLiquidityUsd: 100000
      });

      assert.strictEqual(result.status, 'unlocked');
      assert.strictEqual(result.burnedPct, 20);
      assert.strictEqual(result.securedPct, 20);
    });
  });

  describe('renderRiskBadgeSvg', () => {
    it('produces valid SVG with correct emerald/amber/crimson color bands', () => {
      const low = renderRiskBadgeSvg({ symbol: 'SAFE', score: 15, band: 'LOW', version: '0.4.0' });
      assert.ok(low.startsWith('<svg xmlns="http://www.w3.org/2000/svg"'));
      assert.ok(low.includes('width="'));
      assert.ok(low.includes('height="20"'));
      assert.ok(low.includes('#10b981'));
      assert.ok(low.endsWith('</svg>'));
      assert.ok(low.includes('SolScope'));
      assert.ok(low.includes('SAFE LOW 15/100'));

      const medium = renderRiskBadgeSvg({ symbol: 'MED', score: 45, band: 'MEDIUM' });
      assert.ok(medium.includes('#f59e0b'));
      assert.ok(medium.includes('MED MEDIUM 45/100'));

      const high = renderRiskBadgeSvg({ symbol: 'RISK', score: 85, band: 'HIGH' });
      assert.ok(high.includes('#ef4444'));
      assert.ok(high.includes('RISK HIGH 85/100'));
    });

    it('strictly escapes XSS and dangerous characters', () => {
      const xssSymbol = '<script>alert(1)</script>&"\'';
      const svg = renderRiskBadgeSvg({
        symbol: xssSymbol,
        score: 10,
        band: 'LOW'
      });

      assert.ok(svg.includes('&lt;script&gt;alert(1)&lt;/script&gt;&amp;&quot;&apos;'));
      assert.ok(!svg.includes('<script>'));
      assert.ok(!svg.includes('<script'));
      assert.ok(!svg.includes('</script>'));
      assert.ok(svg.includes('&quot;'));
      assert.ok(svg.includes('&apos;'));

      const svg2 = renderRiskBadgeSvg({ symbol: 'A&B<C>D"E\'F', score: 99, band: 'HIGH' });
      assert.ok(svg2.includes('A&amp;B&lt;C&gt;D&quot;E&apos;F'));
      assert.ok(!svg2.includes('<C>'));
      assert.ok(!svg2.includes('&"'));
    });

    it('calculates dynamic width and uses safe defaults', () => {
      const short = renderRiskBadgeSvg({ symbol: 'A', score: 0, band: 'N/A' });
      assert.ok(short.includes('width="178"'));

      const long = renderRiskBadgeSvg({
        symbol: 'VERYLONGTOKENNAMEHERE',
        score: 100,
        band: 'EXTREMELYHIGH'
      });
      const widthMatch = long.match(/width="(\d+)"/);
      assert.ok(widthMatch);
      assert.ok(Number(widthMatch[1]) > 200);
    });
  });
});
