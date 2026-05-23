import { describe, it, expect } from 'vitest';
import { computeProductView, domainToStoreName } from './product-view-model';
import type { TrackedProduct } from '../../shared/types';

function makeProduct(overrides: Partial<TrackedProduct> = {}): TrackedProduct {
  return {
    id: 'p1',
    url: 'https://example.com/item',
    title: 'Example',
    extractionMethod: 'schema_jsonld',
    originalPrice: 20,
    currentPrice: 17,
    currency: 'USD',
    priceHistory: [
      { price: 20, timestamp: Date.now() - 86400000 },
      { price: 17, timestamp: Date.now() },
    ],
    createdAt: Date.now() - 86400000,
    lastCheckedAt: Date.now(),
    consecutiveErrors: 0,
    consecutiveDowngrades: 0,
    status: 'active',
    ...overrides,
  };
}

describe('computeProductView hasDrop semantic purity', () => {
  it('reports hasDrop true for out_of_stock product with genuine price drop', () => {
    // Arrange
    const product = makeProduct({
      currentStock: 'out_of_stock',
      originalPrice: 20,
      currentPrice: 15,
    });

    // Act
    const view = computeProductView(product, null, null);

    // Assert
    expect(view.hasDrop).toBe(true);
    expect(view.showPriceChangeIndicators).toBe(false);
  });
});

describe('computeProductView showPriceChangeIndicators', () => {
  it('suppresses indicators when out_of_stock', () => {
    // Arrange
    const product = makeProduct({ currentStock: 'out_of_stock' });

    // Act
    const view = computeProductView(product, null, null);

    // Assert
    expect(view.showPriceChangeIndicators).toBe(false);
  });

  it('suppresses indicators when discontinued', () => {
    // Arrange
    const product = makeProduct({ currentStock: 'discontinued' });

    // Act
    const view = computeProductView(product, null, null);

    // Assert
    expect(view.showPriceChangeIndicators).toBe(false);
  });

  it('shows indicators when in_stock', () => {
    // Arrange
    const product = makeProduct({ currentStock: 'in_stock' });

    // Act
    const view = computeProductView(product, null, null);

    // Assert
    expect(view.showPriceChangeIndicators).toBe(true);
  });

  it('shows indicators when back_order', () => {
    // Arrange
    const product = makeProduct({ currentStock: 'back_order' });

    // Act
    const view = computeProductView(product, null, null);

    // Assert
    expect(view.showPriceChangeIndicators).toBe(true);
  });
});

describe('domainToStoreName', () => {
  it('derives a capitalised name from the SLD of an international domain', () => {
    // Arrange
    const domain = 'shop.example.de';

    // Act
    const result = domainToStoreName(domain);

    // Assert
    expect(result).toBe('Example');
  });

  it('falls back to capitalised SLD for an unknown domain', () => {
    // Arrange
    const domain = 'bluebottlecoffee.com';

    // Act
    const result = domainToStoreName(domain);

    // Assert
    expect(result).toBe('Bluebottlecoffee');
  });

  it('lowercases brand-cased domains via SLD capitalisation', () => {
    // Arrange
    const domain = 'sample-store.com';

    // Act
    const result = domainToStoreName(domain);

    // Assert
    expect(result).toBe('Sample-store');
  });
});

describe('computeProductView stats90d', () => {
  it('includes 90d stats computed from price history', () => {
    // Arrange
    const now = Date.now();
    const DAY = 86_400_000;
    const product = makeProduct({
      currentPrice: 80,
      priceHistory: [
        { price: 100, timestamp: now - 60 * DAY },
        { price: 90, timestamp: now - 30 * DAY },
        { price: 80, timestamp: now - 1 * DAY },
      ],
    });

    // Act
    const view = computeProductView(product, null, null);

    // Assert
    expect(view.stats90d.avg).toBe(90);
    expect(view.stats90d.low).toBe(80);
    expect(view.stats90d.high).toBe(100);
  });

  it('returns null stats for empty price history', () => {
    // Arrange
    const product = makeProduct({ priceHistory: [] });

    // Act
    const view = computeProductView(product, null, null);

    // Assert
    expect(view.stats90d).toEqual({ avg: null, low: null, high: null });
  });
});
