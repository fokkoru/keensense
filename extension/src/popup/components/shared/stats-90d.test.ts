import { describe, it, expect } from 'vitest';
import { compute90dStats } from './stats-90d';
import type { PriceEntry } from '../../../shared/types';

const DAY = 24 * 60 * 60 * 1000;

function entry(price: number, daysAgo: number): PriceEntry {
  return { price, timestamp: Date.now() - daysAgo * DAY };
}

describe('compute90dStats', () => {
  it('returns null stats when history is empty', () => {
    // Arrange
    const history: PriceEntry[] = [];

    // Act
    const result = compute90dStats(history);

    // Assert
    expect(result).toEqual({ avg: null, low: null, high: null });
  });

  it('returns avg/low/high for entries within the 90-day window', () => {
    // Arrange
    const history: PriceEntry[] = [entry(100, 10), entry(80, 30), entry(120, 60)];

    // Act
    const result = compute90dStats(history);

    // Assert
    expect(result.avg).toBe(100);
    expect(result.low).toBe(80);
    expect(result.high).toBe(120);
  });

  it('ignores entries older than 90 days', () => {
    // Arrange
    const history: PriceEntry[] = [entry(500, 200), entry(100, 30), entry(80, 10)];

    // Act
    const result = compute90dStats(history);

    // Assert
    expect(result.avg).toBe(90);
    expect(result.low).toBe(80);
    expect(result.high).toBe(100);
  });

  it('falls back to full history when nothing is within 90 days', () => {
    // Arrange
    const history: PriceEntry[] = [entry(500, 200), entry(400, 120)];

    // Act
    const result = compute90dStats(history);

    // Assert
    expect(result.avg).toBe(450);
    expect(result.low).toBe(400);
    expect(result.high).toBe(500);
  });
});
