import type { TrackedProduct } from './shared/types';

/** A checked product at $100, for tests. */
export function testProduct(overrides: Partial<TrackedProduct> = {}): TrackedProduct {
  return {
    id: 'p',
    url: 'https://shop.example/item',
    title: 'Oak table',
    extractionMethod: 'schema_jsonld',
    originalPrice: 100,
    currentPrice: 100,
    currency: '$',
    priceHistory: [{ price: 100, timestamp: 0 }],
    createdAt: 0,
    lastCheckedAt: 0,
    consecutiveErrors: 0,
    consecutiveDowngrades: 0,
    status: 'active',
    ...overrides,
  };
}
