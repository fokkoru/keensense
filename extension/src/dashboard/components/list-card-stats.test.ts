import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { ProductList, ProductMeta, TrackedProduct } from '../../shared/types';
import { computeListCardStats } from './list-card-stats';

const NOW = 1_700_000_000_000;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

function makeProduct(overrides: Partial<TrackedProduct> = {}): TrackedProduct {
  return {
    id: 'p1',
    url: 'https://example.com/p',
    title: 'Product',
    extractionMethod: 'schema_jsonld',
    originalPrice: null,
    currentPrice: null,
    currency: null,
    priceHistory: [],
    createdAt: NOW - 30 * DAY,
    lastCheckedAt: NOW,
    consecutiveErrors: 0,
    consecutiveDowngrades: 0,
    status: 'active',
    ...overrides,
  };
}

function makeList(overrides: Partial<ProductList> = {}): ProductList {
  return {
    id: 'l1',
    name: 'My list',
    productIds: [],
    createdAt: NOW - 30 * DAY,
    updatedAt: NOW,
    ...overrides,
  };
}

describe('computeListCardStats', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('returns null/empty stats for an empty list', () => {
    // Arrange
    const list = makeList({ productIds: [] });

    // Act
    const stats = computeListCardStats(list, [], {});

    // Assert
    expect(stats.thumbs).toEqual([]);
    expect(stats.totalValue).toBeNull();
    expect(stats.currency).toBeNull();
    expect(stats.sparkline).toEqual([]);
    expect(stats.biggestDrop).toBeNull();
    expect(stats.activityHours).toBeNull();
  });

  it('wraps a product imageUrl into a CSS url("…") thumb and escapes quotes', () => {
    // Arrange
    const list = makeList({ productIds: ['p1'] });
    const products = [makeProduct({ id: 'p1' })];
    const metas: Record<string, ProductMeta> = {
      p1: { imageUrl: 'https://cdn.test/img"weird".jpg' },
    };

    // Act
    const stats = computeListCardStats(list, products, metas);

    // Assert
    expect(stats.thumbs).toEqual(['url("https://cdn.test/img%22weird%22.jpg")']);
  });

  it('returns totalValue=null when products mix currencies', () => {
    // Arrange
    const list = makeList({ productIds: ['a', 'b'] });
    const products = [
      makeProduct({ id: 'a', currentPrice: 50, currency: 'USD' }),
      makeProduct({ id: 'b', currentPrice: 30, currency: 'EUR' }),
    ];

    // Act
    const stats = computeListCardStats(list, products, {});

    // Assert
    expect(stats.totalValue).toBeNull();
    expect(stats.currency).toBeNull();
  });

  it('picks biggestDrop using cumulative (originalPrice - currentPrice) / originalPrice — not a 30-day window', () => {
    // Arrange — recent (30d) drop is small; cumulative drop from originalPrice is large.
    const list = makeList({ productIds: ['a', 'b'] });
    const products = [
      makeProduct({
        id: 'a',
        title: 'Small recent drop',
        originalPrice: 100,
        currentPrice: 90,
        priceHistory: [
          { price: 95, timestamp: NOW - 5 * DAY },
          { price: 90, timestamp: NOW - 1 * DAY },
        ],
      }),
      makeProduct({
        id: 'b',
        title: 'Big cumulative drop',
        originalPrice: 200,
        currentPrice: 100,
        priceHistory: [
          // Note: only one in-window entry; if biggestDrop were a 30-day window calc,
          // product 'a' (-5%) would beat product 'b' (no in-window low). Cumulative wins.
          { price: 100, timestamp: NOW - 2 * DAY },
        ],
      }),
    ];

    // Act
    const stats = computeListCardStats(list, products, {});

    // Assert
    expect(stats.biggestDrop).toEqual({
      productId: 'b',
      title: 'Big cumulative drop',
      pct: 50,
      save: 100,
    });
  });

  it('uses most recent priceHistory[].timestamp for activityHours and IGNORES lastCheckedAt', () => {
    // Arrange — lastCheckedAt is "now" (would read 0h) but the latest price change was 3 days ago.
    const list = makeList({ productIds: ['a'] });
    const products = [
      makeProduct({
        id: 'a',
        lastCheckedAt: NOW,
        priceHistory: [
          { price: 50, timestamp: NOW - 10 * DAY },
          { price: 45, timestamp: NOW - 3 * DAY },
        ],
      }),
    ];

    // Act
    const stats = computeListCardStats(list, products, {});

    // Assert — 3 days = 72 hours
    expect(stats.activityHours).toBeCloseTo(72, 5);
  });

  it('falls back to product.createdAt for activityHours when priceHistory is empty', () => {
    // Arrange
    const list = makeList({ productIds: ['a'] });
    const products = [
      makeProduct({
        id: 'a',
        priceHistory: [],
        createdAt: NOW - 5 * DAY, // 120 hours ago
        lastCheckedAt: NOW,
      }),
    ];

    // Act
    const stats = computeListCardStats(list, products, {});

    // Assert
    expect(stats.activityHours).toBeCloseTo(120, 5);
  });
});
