import { describe, it, expect } from 'vitest';
import { computeChips } from './chips';
import type {
  TrackedProduct,
  ProductEnrichment,
  ProductMeta,
  ProductList,
  PriceIntelligence,
} from '../../shared/types';

function makeProduct(overrides: Partial<TrackedProduct> = {}): TrackedProduct {
  return {
    id: 'p1',
    url: 'https://example.com/item',
    title: 'Example',
    extractionMethod: 'schema_jsonld',
    originalPrice: null,
    currentPrice: 50,
    currency: 'USD',
    priceHistory: [],
    createdAt: 1,
    lastCheckedAt: 1,
    consecutiveErrors: 0,
    consecutiveDowngrades: 0,
    status: 'active',
    ...overrides,
  };
}

function ctx(overrides: {
  product?: TrackedProduct;
  meta?: ProductMeta | null;
  enrichment?: ProductEnrichment | null;
  intel?: PriceIntelligence | null;
  lists?: ProductList[];
  suppressInference?: boolean;
}) {
  return {
    product: overrides.product ?? makeProduct(),
    meta: overrides.meta ?? null,
    enrichment: overrides.enrichment ?? null,
    intel: overrides.intel ?? null,
    lists: overrides.lists ?? [],
    suppressInference: overrides.suppressInference ?? false,
  };
}

describe('computeChips — stock', () => {
  it('emits stock chip for known stock', () => {
    const product = makeProduct({ currentStock: 'in_stock' });
    const chips = computeChips(ctx({ product }));
    const stock = chips.find((c) => c.category === 'stock');
    expect(stock).toMatchObject({ label: 'In Stock', variant: 'stock-in' });
  });

  it('omits stock chip when stock is unknown', () => {
    const product = makeProduct({ currentStock: 'unknown' });
    const chips = computeChips(ctx({ product }));
    expect(chips.find((c) => c.category === 'stock')).toBeUndefined();
  });
});

describe('computeChips — variant', () => {
  it('joins variant attribute values with " / "', () => {
    const product = makeProduct({
      variantAttributes: { color: 'Black', size: 'M' },
    });
    const chips = computeChips(ctx({ product }));
    const variant = chips.find((c) => c.category === 'variant');
    expect(variant?.label).toBe('Black / M');
  });

  it('omits variant chip when no attributes', () => {
    const chips = computeChips(ctx({}));
    expect(chips.find((c) => c.category === 'variant')).toBeUndefined();
  });
});

describe('computeChips — list-price (page_observed)', () => {
  it('emits "X% off list" when listPrice > currentPrice and in stock', () => {
    const product = makeProduct({ currentPrice: 80, currency: 'USD' });
    const enrichment: ProductEnrichment = { listPrice: 100, enrichedAt: 1 };
    const chips = computeChips(ctx({ product, enrichment }));
    const lp = chips.find((c) => c.category === 'page_observed');
    expect(lp).toBeDefined();
    expect(lp?.label).toContain('20%');
    expect(lp?.label).toContain('off list');
  });

  it('uses neutral copy when stock is out_of_stock', () => {
    const product = makeProduct({
      currentPrice: 80,
      currency: 'USD',
      currentStock: 'out_of_stock',
    });
    const enrichment: ProductEnrichment = { listPrice: 100, enrichedAt: 1 };
    const chips = computeChips(ctx({ product, enrichment }));
    const lp = chips.find((c) => c.category === 'page_observed');
    expect(lp?.label).toMatch(/^Listed at /);
  });

  it('omits when listPrice <= currentPrice', () => {
    const product = makeProduct({ currentPrice: 100, currency: 'USD' });
    const enrichment: ProductEnrichment = { listPrice: 80, enrichedAt: 1 };
    const chips = computeChips(ctx({ product, enrichment }));
    expect(chips.find((c) => c.category === 'page_observed')).toBeUndefined();
  });

  it('omits when originalPrice ~equals listPrice (dedup)', () => {
    const product = makeProduct({
      currentPrice: 80,
      originalPrice: 100,
      currency: 'USD',
    });
    const enrichment: ProductEnrichment = { listPrice: 100, enrichedAt: 1 };
    const chips = computeChips(ctx({ product, enrichment }));
    expect(chips.find((c) => c.category === 'page_observed')).toBeUndefined();
  });

  it('emits regardless of suppressInference (page-observed bypass)', () => {
    const product = makeProduct({
      currentPrice: 80,
      currency: 'USD',
      currentStock: 'out_of_stock',
    });
    const enrichment: ProductEnrichment = { listPrice: 100, enrichedAt: 1 };
    const chips = computeChips(ctx({ product, enrichment, suppressInference: true }));
    expect(chips.find((c) => c.category === 'page_observed')).toBeDefined();
  });
});

describe('computeChips — history_inference', () => {
  function makeIntel(): PriceIntelligence {
    return {
      averagePrice: 100,
      lowestPrice: 80,
      lowestPriceDate: 1,
      highestPrice: 120,
      highestPriceDate: 1,
      currentVsAvgPct: -20,
      priceChanges30d: 1,
      volatilityPct: 5,
      daysSinceLastChange: 0,
      trendDirection: 'stable',
      daysAtCurrentPrice: 0,
      flags: [{ type: 'below_average', message: '20% below average', severity: 'info' }],
    };
  }

  it('emits inference chips when not suppressed', () => {
    const chips = computeChips(ctx({ intel: makeIntel(), suppressInference: false }));
    expect(chips.find((c) => c.category === 'history_inference')).toBeDefined();
  });

  it('omits inference chips when suppressed', () => {
    const chips = computeChips(ctx({ intel: makeIntel(), suppressInference: true }));
    expect(chips.find((c) => c.category === 'history_inference')).toBeUndefined();
  });
});

describe('computeChips — lists', () => {
  it('emits list chip with cssVar when color is set', () => {
    const lists: ProductList[] = [
      {
        id: 'l1',
        name: 'Wishlist',
        color: '#ff0',
        productIds: [],
        createdAt: 1,
        updatedAt: 1,
      },
    ];
    const chips = computeChips(ctx({ lists }));
    const list = chips.find((c) => c.category === 'list');
    expect(list?.label).toBe('Wishlist');
    expect(list?.cssVar).toEqual({ name: '--list-accent', value: '#ff0' });
  });

  it('emits list chip without cssVar when no color', () => {
    const lists: ProductList[] = [
      { id: 'l1', name: 'Wishlist', productIds: [], createdAt: 1, updatedAt: 1 },
    ];
    const chips = computeChips(ctx({ lists }));
    const list = chips.find((c) => c.category === 'list');
    expect(list?.cssVar).toBeUndefined();
  });
});
