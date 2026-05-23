import { describe, it, expect } from 'vitest';
import { filterEntriesByRange } from './Sparkline';
import type { PriceEntry } from '../../shared/types';

const DAY = 24 * 60 * 60 * 1000;

function makeEntries(daysAgo: number[]): PriceEntry[] {
  const now = Date.now();
  return daysAgo.map((d, i) => ({ price: 100 - i, timestamp: now - d * DAY }));
}

describe('filterEntriesByRange', () => {
  it('returns only entries within the 30D window', () => {
    // Arrange
    const entries = makeEntries([1, 10, 29, 31, 60, 120]);

    // Act
    const filtered = filterEntriesByRange(entries, '30D');

    // Assert
    expect(filtered).toHaveLength(3);
  });

  it('returns all entries for ALL range', () => {
    // Arrange
    const entries = makeEntries([1, 60, 365, 800]);

    // Act
    const filtered = filterEntriesByRange(entries, 'ALL');

    // Assert
    expect(filtered).toHaveLength(4);
  });

  it('returns only entries within 7 days for 7D', () => {
    // Arrange
    const entries = makeEntries([0, 3, 7, 8, 30]);

    // Act
    const filtered = filterEntriesByRange(entries, '7D');

    // Assert
    expect(filtered.map((e) => Math.round((Date.now() - e.timestamp) / DAY))).toEqual([0, 3, 7]);
  });
});
