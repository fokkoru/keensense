import { describe, it, expect } from 'vitest';
import { computePriceIntelligence } from './price-intelligence';
import type { PriceEntry } from './types';

const DAY = 24 * 60 * 60 * 1000;

function makeHistory(prices: number[], startDaysAgo: number): PriceEntry[] {
  const now = Date.now();
  return prices.map((price, i) => ({
    price,
    timestamp: now - (startDaysAgo - i) * DAY,
  }));
}

describe('computePriceIntelligence', () => {
  it('returns empty intelligence for no history', () => {
    const intel = computePriceIntelligence([], 29.99);
    expect(intel.averagePrice).toBe(29.99);
    expect(intel.trendDirection).toBe('stable');
    expect(intel.flags).toEqual([]);
  });

  it('computes average price', () => {
    const history = makeHistory([10, 20, 30], 3);
    const intel = computePriceIntelligence(history, 30);
    expect(intel.averagePrice).toBe(20);
  });

  it('finds lowest and highest prices', () => {
    const history = makeHistory([15, 10, 25, 20], 4);
    const intel = computePriceIntelligence(history, 20);
    expect(intel.lowestPrice).toBe(10);
    expect(intel.highestPrice).toBe(25);
  });

  it('detects downward trend', () => {
    const history = makeHistory([100, 95, 90, 85, 80, 75, 70, 65, 60, 55], 10);
    const intel = computePriceIntelligence(history, 55);
    expect(intel.trendDirection).toBe('down');
  });

  it('detects upward trend', () => {
    const history = makeHistory([50, 55, 60, 65, 70, 75, 80, 85, 90, 100], 10);
    const intel = computePriceIntelligence(history, 100);
    expect(intel.trendDirection).toBe('up');
  });

  it('detects stable trend', () => {
    const history = makeHistory([50, 50, 50, 50, 50, 50], 6);
    const intel = computePriceIntelligence(history, 50);
    expect(intel.trendDirection).toBe('stable');
  });

  it('flags near historic low', () => {
    const history = makeHistory([100, 90, 80, 70, 60, 55, 60, 65], 8);
    const intel = computePriceIntelligence(history, 55);
    const nearLow = intel.flags.find((f) => f.type === 'near_historic_low');
    expect(nearLow).toBeDefined();
  });

  it('flags below average price', () => {
    const history = makeHistory([100, 100, 100, 80], 4);
    const intel = computePriceIntelligence(history, 80);
    const belowAvg = intel.flags.find((f) => f.type === 'below_average');
    expect(belowAvg).toBeDefined();
  });

  it('flags above average price', () => {
    const history = makeHistory([50, 50, 50, 50, 50, 50, 50, 80], 8);
    const intel = computePriceIntelligence(history, 80);
    const aboveAvg = intel.flags.find((f) => f.type === 'above_average');
    expect(aboveAvg).toBeDefined();
  });

  it('flags high volatility as dynamic pricing', () => {
    const prices: number[] = [];
    for (let i = 0; i < 30; i++) {
      prices.push(i % 2 === 0 ? 100 : 50);
    }
    const history = makeHistory(prices, 30);
    const intel = computePriceIntelligence(history, 50);
    const dynamic = intel.flags.find((f) => f.type === 'dynamic_pricing');
    expect(dynamic).toBeDefined();
  });

  it('flags fake was price when list price was never observed', () => {
    const history = makeHistory([50, 50, 50, 50, 50], 5);
    const enrichment = { listPrice: 100, enrichedAt: Date.now() };
    const intel = computePriceIntelligence(history, 50, enrichment);
    const fakeWas = intel.flags.find((f) => f.type === 'fake_was_price');
    expect(fakeWas).toBeDefined();
  });

  it('does not flag fake was price when list price was observed', () => {
    const history = makeHistory([100, 90, 80, 50], 4);
    const enrichment = { listPrice: 100, enrichedAt: Date.now() };
    const intel = computePriceIntelligence(history, 50, enrichment);
    const fakeWas = intel.flags.find((f) => f.type === 'fake_was_price');
    expect(fakeWas).toBeUndefined();
  });

  it('computes currentVsAvgPct', () => {
    const history = makeHistory([100, 100, 100, 100], 4);
    const intel = computePriceIntelligence(history, 80);
    expect(intel.currentVsAvgPct).toBe(-20);
  });

  it('does not flag below_average for a single observation', () => {
    const history = makeHistory([100], 1);
    const intel = computePriceIntelligence(history, 100);
    const belowAvg = intel.flags.find((f) => f.type === 'below_average');
    expect(belowAvg).toBeUndefined();
  });

  it('does not flag below_average when history span is < 24h', () => {
    const now = Date.now();
    const history: PriceEntry[] = [
      { price: 100, timestamp: now - 60 * 60 * 1000 },
      { price: 100, timestamp: now - 30 * 60 * 1000 },
      { price: 100, timestamp: now },
    ];
    const intel = computePriceIntelligence(history, 100);
    const belowAvg = intel.flags.find((f) => f.type === 'below_average');
    expect(belowAvg).toBeUndefined();
  });

  it('flags below_average once history is meaningful', () => {
    const history = makeHistory([100, 100, 100, 100, 80], 5);
    const intel = computePriceIntelligence(history, 80);
    const belowAvg = intel.flags.find((f) => f.type === 'below_average');
    expect(belowAvg).toBeDefined();
  });
});
