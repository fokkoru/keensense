import { describe, it, expect } from 'vitest';
import { selectRecentDrops } from './selectors';
import type { TrackedProduct } from '../../../shared/types';

function makeProduct(overrides: Partial<TrackedProduct> = {}): TrackedProduct {
  return {
    id: 'p1',
    url: 'https://example.com/item',
    title: 'Example',
    extractionMethod: 'schema_jsonld',
    originalPrice: 100,
    currentPrice: 80,
    currency: 'USD',
    priceHistory: [],
    createdAt: Date.now() - 10 * 86400000,
    lastCheckedAt: Date.now(),
    consecutiveErrors: 0,
    consecutiveDowngrades: 0,
    status: 'active',
    ...overrides,
  };
}

describe('selectRecentDrops', () => {
  it('returns empty array when no products have dropped', () => {
    // Arrange
    const products = [makeProduct({ id: 'a', currentPrice: 100, originalPrice: 100 })];

    // Act
    const result = selectRecentDrops(products, 3);

    // Assert
    expect(result).toEqual([]);
  });

  it('returns only products where current price is below baseline', () => {
    // Arrange
    const dropped = makeProduct({ id: 'drop', currentPrice: 80, originalPrice: 100 });
    const flat = makeProduct({ id: 'flat', currentPrice: 100, originalPrice: 100 });
    const increased = makeProduct({ id: 'up', currentPrice: 110, originalPrice: 100 });

    // Act
    const result = selectRecentDrops([dropped, flat, increased], 3);

    // Assert
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('drop');
  });

  it('sorts by most recent lastCheckedAt descending', () => {
    // Arrange
    const older = makeProduct({ id: 'older', lastCheckedAt: 1000, currentPrice: 80 });
    const newer = makeProduct({ id: 'newer', lastCheckedAt: 2000, currentPrice: 80 });

    // Act
    const result = selectRecentDrops([older, newer], 5);

    // Assert
    expect(result.map((p) => p.id)).toEqual(['newer', 'older']);
  });

  it('respects the limit parameter', () => {
    // Arrange
    const products = Array.from({ length: 5 }, (_, i) =>
      makeProduct({ id: `p${i}`, lastCheckedAt: i, currentPrice: 80 })
    );

    // Act
    const result = selectRecentDrops(products, 3);

    // Assert
    expect(result).toHaveLength(3);
  });

  it('ignores paused products', () => {
    // Arrange
    const active = makeProduct({ id: 'a', status: 'active', currentPrice: 80 });
    const paused = makeProduct({ id: 'p', pausedReason: 'user', currentPrice: 80 });

    // Act
    const result = selectRecentDrops([active, paused], 5);

    // Assert
    expect(result.map((p) => p.id)).toEqual(['a']);
  });
});
