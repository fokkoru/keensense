import { describe, it, expect } from 'vitest';
import { upsertTrackedProduct, deriveEffectiveStock, buildVariantKey } from './upsert-product';
import type { ProductObservation } from '../shared/observation';
import type { TrackedProduct } from '../shared/types';

function emptySignals(): ProductObservation['detectedSignals'] {
  return {
    locale: {
      pageLocale: null,
      ogLocale: null,
      browserLanguage: null,
      hreflangCount: 0,
    },
    jsonLdFlags: {
      hasProduct: false,
      hasPrice: false,
      hasCurrency: false,
      hasAvailability: false,
      hasOrganization: false,
    },
    discount: {
      listPrice: null,
      discountBadge: null,
      hasCrossedOutPrice: false,
      priceContainerHtml: null,
    },
  };
}

function makeObservation(overrides: Partial<ProductObservation> = {}): ProductObservation {
  return {
    url: 'https://example.com/item',
    title: 'Test product',
    price: { text: '50.00', currency: 'USD', selector: null, method: 'schema_jsonld' },
    variant: {
      id: null,
      attributes: {},
      actions: [],
      familyId: null,
      selectedAvailable: null,
    },
    availability: { text: null, selector: null, classified: null },
    platform: null,
    detectedSignals: emptySignals(),
    meta: null,
    enrichment: null,
    ...overrides,
  };
}

describe('buildVariantKey', () => {
  it('returns null for empty attributes', () => {
    expect(buildVariantKey({})).toBeNull();
    expect(buildVariantKey(undefined)).toBeNull();
  });

  it('produces deterministic key sorted by attribute name', () => {
    expect(buildVariantKey({ size: 'M', color: 'Black' })).toBe('color=Black&size=M');
  });
});

describe('deriveEffectiveStock', () => {
  it('returns out_of_stock when selectedAvailable is false (priced)', () => {
    const obs = makeObservation({
      variant: {
        id: null,
        attributes: { size: 'M' },
        actions: [],
        familyId: null,
        selectedAvailable: false,
      },
      availability: { text: 'In stock', selector: null, classified: 'in_stock' },
    });
    expect(deriveEffectiveStock(obs, 'priced')).toBe('out_of_stock');
  });

  it('returns in_stock when selectedAvailable is true even if availability text says Sold out', () => {
    // Arrange — real-world case: page has a stray "Sold out" text from a per-size button,
    // but the URL-targeted variant is `available: true` per Shopify product-json.
    const obs = makeObservation({
      variant: {
        id: '47073686520113',
        attributes: { size: 'M10' },
        actions: [],
        familyId: null,
        selectedAvailable: true,
      },
      availability: { text: 'M7 Sold out', selector: null, classified: null },
    });

    // Act / Assert — symmetric high-confidence variant signal wins over text
    expect(deriveEffectiveStock(obs, 'priced')).toBe('in_stock');
  });

  it('returns out_of_stock from availability text when no variant signal exists', () => {
    // Arrange — preserves existing behavior when selectedAvailable is null
    const obs = makeObservation({
      variant: {
        id: null,
        attributes: {},
        actions: [],
        familyId: null,
        selectedAvailable: null,
      },
      availability: { text: 'Sold out', selector: null, classified: null },
    });

    // Act / Assert
    expect(deriveEffectiveStock(obs, 'priced')).toBe('out_of_stock');
  });

  it('falls back to availability text classification when variant unknown', () => {
    const obs = makeObservation({
      availability: { text: null, selector: null, classified: 'in_stock' },
    });
    expect(deriveEffectiveStock(obs, 'priced')).toBe('in_stock');
  });

  it('prefers classified over conflicting text (Dawn hidden-badge case)', () => {
    // Arrange — structured signal classified the page as in_stock, but a hidden
    // decoy badge left "Sold out" in availability.text. classified must win.
    const obs = makeObservation({
      variant: {
        id: null,
        attributes: {},
        actions: [],
        familyId: null,
        selectedAvailable: null,
      },
      availability: { text: 'Sold out', selector: null, classified: 'in_stock' },
    });

    // Act / Assert
    expect(deriveEffectiveStock(obs, 'priced')).toBe('in_stock');
  });

  it('returns out_of_stock for unknown availability in availability mode', () => {
    const obs = makeObservation();
    expect(deriveEffectiveStock(obs, 'availability')).toBe('out_of_stock');
  });

  it('returns unknown for unknown availability in priced mode', () => {
    const obs = makeObservation();
    expect(deriveEffectiveStock(obs, 'priced')).toBe('unknown');
  });
});

describe('upsertTrackedProduct — priced mode', () => {
  it('creates a new product when not present', () => {
    const obs = makeObservation();
    const outcome = upsertTrackedProduct(obs, [], { mode: 'priced' }, 1_000, () => 'test-id');
    expect(outcome.kind).toBe('created');
    if (outcome.kind === 'created') {
      expect(outcome.product.title).toBe('Test product');
      expect(outcome.product.currentPrice).toBe(50);
      expect(outcome.product.currency).toBe('USD');
      expect(outcome.product.priceHistory).toHaveLength(1);
    }
  });

  it('returns invalid_price when price text cannot be parsed', () => {
    const obs = makeObservation({
      price: { text: '', currency: null, selector: null, method: null },
    });
    const outcome = upsertTrackedProduct(obs, [], { mode: 'priced' }, 1_000, () => 'test-id');
    expect(outcome.kind).toBe('invalid_price');
  });

  it('is out of stock when the selected variant is', () => {
    const obs = makeObservation({
      variant: {
        id: null,
        attributes: { size: 'M 9.5 / W 11' },
        actions: [],
        familyId: null,
        selectedAvailable: false,
      },
    });
    const outcome = upsertTrackedProduct(obs, [], { mode: 'priced' }, 1_000, () => 'test-id');
    expect(outcome.kind).toBe('created');
    if (outcome.kind === 'created') {
      expect(outcome.product.currentStock).toBe('out_of_stock');
    }
  });

  it('persists availabilitySelector on create when the observation carries one', () => {
    // Arrange — CSS-only stock site: gather-observation captured a generated selector
    const obs = makeObservation({
      availability: { text: 'Sold out', selector: '.product .stock-status', classified: null },
    });

    // Act
    const outcome = upsertTrackedProduct(obs, [], { mode: 'priced' }, 1_000, () => 'test-id');

    // Assert
    expect(outcome.kind).toBe('created');
    if (outcome.kind === 'created') {
      expect(outcome.product.availabilitySelector).toBe('.product .stock-status');
    }
  });

  it('omits availabilitySelector on create when the observation has none', () => {
    // Arrange — structured-data product: selector coerced to null upstream
    const obs = makeObservation({
      availability: { text: null, selector: null, classified: null },
    });

    // Act
    const outcome = upsertTrackedProduct(obs, [], { mode: 'priced' }, 1_000, () => 'test-id');

    // Assert
    expect(outcome.kind).toBe('created');
    if (outcome.kind === 'created') {
      expect(outcome.product.availabilitySelector).toBeUndefined();
    }
  });

  it('persists a newly observed availabilitySelector onto an existing priced product', () => {
    // Arrange — existing product tracked before the selector bridge existed
    const existing: TrackedProduct = {
      id: 'p1',
      url: 'https://example.com/item',
      title: 'Old title',
      extractionMethod: 'schema_jsonld',
      originalPrice: 60,
      currentPrice: 60,
      currency: 'USD',
      priceHistory: [{ price: 60, timestamp: 100 }],
      createdAt: 100,
      lastCheckedAt: 100,
      consecutiveErrors: 0,
      consecutiveDowngrades: 0,
      status: 'active',
    };
    const obs = makeObservation({
      availability: { text: 'Sold out', selector: '.product .stock-status', classified: null },
    });

    // Act
    const outcome = upsertTrackedProduct(obs, [existing], { mode: 'priced' }, 2_000, () => 'x');

    // Assert
    expect(outcome.kind).toBe('updated');
    if (outcome.kind === 'updated') {
      expect(outcome.product.availabilitySelector).toBe('.product .stock-status');
    }
  });

  it('updates an existing product when found', () => {
    const existing: TrackedProduct = {
      id: 'p1',
      url: 'https://example.com/item',
      title: 'Old title',
      extractionMethod: 'schema_jsonld',
      originalPrice: 60,
      currentPrice: 60,
      currency: 'USD',
      priceHistory: [{ price: 60, timestamp: 100 }],
      createdAt: 100,
      lastCheckedAt: 100,
      consecutiveErrors: 0,
      consecutiveDowngrades: 0,
      status: 'active',
    };
    const obs = makeObservation({
      price: { text: '50.00', currency: 'USD', selector: null, method: 'schema_jsonld' },
    });
    const outcome = upsertTrackedProduct(
      obs,
      [existing],
      { mode: 'priced' },
      2_000,
      () => 'test-id'
    );
    expect(outcome.kind).toBe('updated');
    if (outcome.kind === 'updated') {
      expect(outcome.product.currentPrice).toBe(50);
      expect(outcome.product.priceHistory).toHaveLength(2);
    }
  });
});

it('a new price for a tracked variant ends the note that the page gave none', () => {
  const track = (products: TrackedProduct[]) =>
    upsertTrackedProduct(makeObservation(), products, { mode: 'priced' }, 1, () => 'id');
  const created = track([]);
  if (created.kind !== 'created') throw new Error(created.kind);
  const updated = track([{ ...created.product, priceMissingReason: 'unresolved' as const }]);
  if (updated.kind !== 'updated') throw new Error(updated.kind);
  expect(updated.product.priceMissingReason).toBeUndefined();
});

describe('upsertTrackedProduct — a product saved before its variant ID was read', () => {
  const variant = (id: string | null, size: string) => ({
    ...makeObservation().variant,
    id,
    attributes: { size },
  });
  const track = (observation: ProductObservation, products: TrackedProduct[] = []) =>
    upsertTrackedProduct(observation, products, { mode: 'priced' }, 1_000, () => 'test-id');
  // Tracking changes the saved product, so each test needs its own.
  const savedWith = (observation: ProductObservation) => {
    const outcome = track(observation);
    return outcome.kind === 'created' ? [outcome.product] : [];
  };
  const savedMedium = () => savedWith(makeObservation({ variant: variant(null, 'M') }));

  it('gets the ID instead of a duplicate', () => {
    const outcome = track(makeObservation({ variant: variant('130', 'M') }), savedMedium());
    expect(outcome).toMatchObject({ kind: 'updated', product: { variantId: '130' } });
  });

  it('stays apart from the product tracked without a variant', () => {
    const byIdOnly = { ...variant('131', 'L'), attributes: {} };
    const whole = savedWith(makeObservation({ variant: { ...byIdOnly, id: null } }));
    expect(track(makeObservation({ variant: byIdOnly }), whole).kind).toBe('created');
  });

  it('stays apart from another variant', () => {
    expect(track(makeObservation({ variant: variant('131', 'L') }), savedMedium()).kind).toBe(
      'created'
    );
  });
});

describe('upsertTrackedProduct — availability mode', () => {
  it('creates an availability product with default OOS when stock unknown', () => {
    const obs = makeObservation({
      price: { text: '', currency: null, selector: null, method: null },
    });
    const outcome = upsertTrackedProduct(obs, [], { mode: 'availability' }, 1_000, () => 'test-id');
    expect(outcome.kind).toBe('created');
    if (outcome.kind === 'created') {
      expect(outcome.product.currentStock).toBe('out_of_stock');
      expect(outcome.product.currentPrice).toBeNull();
    }
  });

  it('returns already_tracked when product exists', () => {
    const existing: TrackedProduct = {
      id: 'p1',
      url: 'https://example.com/item',
      title: 'X',
      extractionMethod: null,
      originalPrice: null,
      currentPrice: null,
      currency: null,
      priceHistory: [],
      createdAt: 100,
      lastCheckedAt: 100,
      consecutiveErrors: 0,
      consecutiveDowngrades: 0,
      status: 'active',
      currentStock: 'out_of_stock',
    };
    const obs = makeObservation({
      price: { text: '', currency: null, selector: null, method: null },
    });
    const outcome = upsertTrackedProduct(
      obs,
      [existing],
      { mode: 'availability' },
      2_000,
      () => 'test-id'
    );
    expect(outcome.kind).toBe('already_tracked');
  });
});
