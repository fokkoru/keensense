import { describe, it, expect } from 'vitest';
import type { CheckLogEntry, TrackedProduct, StoreIntelligence } from '../shared/types';
import { avgCheckDurationMs, healthBucket, dropCadence, tierMatches } from './store-formatters';

function makeLog(durationMs: number | undefined): CheckLogEntry {
  return {
    id: 'log',
    productId: 'p1',
    timestamp: Date.now(),
    acquisitionLayer: 'network',
    attempts: [],
    resultPrice: null,
    resultCurrency: null,
    resultMethod: null,
    error: null,
    durationMs,
  };
}

function makeProduct(history: Array<{ price: number; daysAgo: number }>): TrackedProduct {
  const now = Date.now();
  return {
    id: 'p1',
    url: 'https://example.com',
    title: 't',
    extractionMethod: null,
    originalPrice: null,
    currentPrice: null,
    currency: null,
    priceHistory: history.map((h) => ({
      price: h.price,
      timestamp: now - h.daysAgo * 86400000,
    })),
    createdAt: now,
    lastCheckedAt: now,
    consecutiveErrors: 0,
    consecutiveDowngrades: 0,
    status: 'active',
  };
}

describe('avgCheckDurationMs', () => {
  it('returns null when no logs have durationMs', () => {
    // Arrange
    const logs = [makeLog(undefined), makeLog(undefined)];

    // Act
    const result = avgCheckDurationMs(logs);

    // Assert
    expect(result).toBeNull();
  });

  it('averages durationMs across sampled logs', () => {
    // Arrange
    const logs = [makeLog(100), makeLog(200), makeLog(300), makeLog(undefined)];

    // Act
    const result = avgCheckDurationMs(logs);

    // Assert
    expect(result).toBe(200);
  });
});

describe('healthBucket', () => {
  it('returns null when rate is null', () => {
    // Arrange
    const rate = null;

    // Act
    const result = healthBucket(rate);

    // Assert
    expect(result).toBeNull();
  });

  it('buckets rates into ok/warn/bad bands', () => {
    // Arrange & Act & Assert
    expect(healthBucket(95)).toBe('ok');
    expect(healthBucket(90)).toBe('ok');
    expect(healthBucket(80)).toBe('warn');
    expect(healthBucket(70)).toBe('warn');
    expect(healthBucket(50)).toBe('bad');
  });
});

describe('dropCadence', () => {
  it('returns insufficient when fewer than 3 drops observed', () => {
    // Arrange
    const products = [
      makeProduct([
        { price: 100, daysAgo: 30 },
        { price: 90, daysAgo: 20 },
      ]),
    ];

    // Act
    const result = dropCadence(products);

    // Assert
    expect(result).toBe('insufficient');
  });

  it('returns weekly when median drop interval is ~7 days', () => {
    // Arrange
    const products = [
      makeProduct([
        { price: 100, daysAgo: 30 },
        { price: 90, daysAgo: 23 },
        { price: 85, daysAgo: 16 },
        { price: 80, daysAgo: 9 },
        { price: 75, daysAgo: 2 },
      ]),
    ];

    // Act
    const result = dropCadence(products);

    // Assert
    expect(result).toBe('weekly');
  });

  it('returns ~monthly when median drop interval is ~30 days', () => {
    // Arrange
    const products = [
      makeProduct([
        { price: 100, daysAgo: 120 },
        { price: 90, daysAgo: 90 },
        { price: 85, daysAgo: 60 },
        { price: 80, daysAgo: 30 },
      ]),
    ];

    // Act
    const result = dropCadence(products);

    // Assert
    expect(result).toBe('~monthly');
  });
});

describe('tierMatches', () => {
  it('matches all when filter is all', () => {
    // Arrange
    const intelligence = { analysisSource: 'cloud_llm' } as StoreIntelligence;

    // Act & Assert
    expect(tierMatches(intelligence, 'all')).toBe(true);
    expect(tierMatches(undefined, 'all')).toBe(true);
  });

  it('matches tier-1 only for heuristic source', () => {
    // Arrange
    const heuristic = { analysisSource: 'heuristic' } as StoreIntelligence;
    const cloud = { analysisSource: 'cloud_llm' } as StoreIntelligence;

    // Act & Assert
    expect(tierMatches(heuristic, 'tier-1')).toBe(true);
    expect(tierMatches(cloud, 'tier-1')).toBe(false);
    expect(tierMatches(undefined, 'tier-1')).toBe(false);
  });

  it('matches fallback for non-heuristic sources', () => {
    // Arrange
    const heuristic = { analysisSource: 'heuristic' } as StoreIntelligence;
    const cloud = { analysisSource: 'cloud_llm' } as StoreIntelligence;
    const chrome = { analysisSource: 'chrome_ai' } as StoreIntelligence;

    // Act & Assert
    expect(tierMatches(heuristic, 'fallback')).toBe(false);
    expect(tierMatches(cloud, 'fallback')).toBe(true);
    expect(tierMatches(chrome, 'fallback')).toBe(true);
    expect(tierMatches(undefined, 'fallback')).toBe(true);
  });
});
