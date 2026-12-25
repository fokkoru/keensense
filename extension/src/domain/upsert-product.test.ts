import { describe, it, expect } from 'vitest';
import {
  upsertTrackedProduct,
  deriveEffectiveStock,
  buildVariantKey,
  findTracked,
  isPriceOutdated,
  joinPast,
} from './upsert-product';
import { testProduct } from '../test-product';
import type { ProductObservation } from '../shared/observation';
import type { StockStatus, TrackedProduct } from '../shared/types';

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

describe('upsertTrackedProduct — a price that only its element has', () => {
  const save = (method: 'dom_selector' | 'schema_jsonld', products: TrackedProduct[]) =>
    upsertTrackedProduct(
      makeObservation({ price: { text: '$50', currency: 'USD', selector: '#now', method } }),
      products,
      { mode: 'priced' },
      1,
      () => 'id'
    );

  it('is marked until the user picks one that the data of the page has', () => {
    const created = save('dom_selector', []);
    expect(created).toMatchObject({ kind: 'created', product: { isPricePicked: true } });
    const { product } = created as { product: TrackedProduct };
    expect(save('schema_jsonld', [product])).toMatchObject({ kind: 'updated' });
    expect(product.isPricePicked).toBeUndefined();
    save('dom_selector', [product]);
    expect(product.isPricePicked).toBe(true);
  });
});

describe('upsertTrackedProduct — a product whose checks are off', () => {
  const pick = (saved: Partial<TrackedProduct>, classified: StockStatus | null = null) => {
    const created = upsertTrackedProduct(makeObservation(), [], { mode: 'priced' }, 1, () => 'id');
    if (created.kind !== 'created') throw new Error(created.kind);
    const observation = makeObservation({
      availability: { text: null, selector: null, classified },
    });
    const products = [{ ...created.product, ...saved }];
    const outcome = upsertTrackedProduct(observation, products, { mode: 'priced' }, 2, () => 'id');
    if (outcome.kind !== 'updated') throw new Error(outcome.kind);
    return outcome.product;
  };

  it('is checked again when its page turns out to be there', () => {
    const product = pick({ pausedReason: 'page_not_found', currentStock: 'discontinued' });
    expect(product.pausedReason).toBeUndefined();
    expect(product.currentStock).toBe('unknown');
  });

  it('stays off when the user paused it or the shop still calls it discontinued', () => {
    expect(pick({ pausedReason: 'user' }).pausedReason).toBe('user');
    const discontinued = {
      pausedReason: 'stock_discontinued',
      currentStock: 'discontinued',
    } as const;
    expect(pick(discontinued, 'discontinued')).toMatchObject(discontinued);
  });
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

  it('is found again when the page does not tell the ID this time', () => {
    const withId = savedWith(makeObservation({ variant: variant('130', 'M') }));
    const outcome = track(makeObservation({ variant: variant(null, 'M') }), withId);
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

describe('upsertTrackedProduct — a price picked for a tracked product', () => {
  const pick = (saved: Partial<TrackedProduct>, observed: Partial<ProductObservation> = {}) => {
    const created = upsertTrackedProduct(
      makeObservation(),
      [],
      { mode: 'availability' },
      1,
      () => 'id'
    );
    if (created.kind !== 'created') throw new Error(created.kind);
    const products = [{ ...created.product, ...saved }];
    const observation = makeObservation(observed);
    const outcome = upsertTrackedProduct(observation, products, { mode: 'priced' }, 2, () => 'id');
    if (outcome.kind !== 'updated') throw new Error(outcome.kind);
    return outcome.product;
  };

  it('starts price tracking when only the stock was tracked', () => {
    const product = pick({});
    expect(product).toMatchObject({ originalPrice: 50, currentPrice: 50 });
    expect(product.trackingMode).toBeUndefined();
  });

  it('keeps the price that tracking began with', () => {
    expect(pick({ originalPrice: 80, currentPrice: 60 }).originalPrice).toBe(80);
  });

  it('ends the wait to report the old target only with a new target or a product in stock', () => {
    const waiting = { targetPrice: 55, isTargetUnreported: true, currentStock: 'out_of_stock' };
    const isWaiting = (observed: Partial<ProductObservation>) =>
      !!pick(waiting as Partial<TrackedProduct>, observed).isTargetUnreported;
    expect(isWaiting({})).toBe(true);
    expect(isWaiting({ targetPrice: 40 })).toBe(false);
    const availability = { text: null, selector: null, classified: 'in_stock' as const };
    expect(isWaiting({ availability })).toBe(false);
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

describe('findTracked — a shop that names the page in the query', () => {
  const sizeM = { ...makeObservation().variant, attributes: { size: 'M' } };
  const tracked = (overrides: Partial<TrackedProduct>) =>
    testProduct({
      url: 'https://shop.example/?product=1',
      variantAttributes: { size: 'M' },
      ...overrides,
    });
  const onPage = (query: string, title: string) =>
    makeObservation({ url: `https://shop.example/?${query}`, title, variant: sizeM });

  it.each([undefined, '10'])('keeps two products apart (variant ID %s)', (variantId) => {
    expect(findTracked(onPage('product=2', 'Lamp'), [tracked({ variantId })])).toBeUndefined();
  });

  it.each(['Oak table', 'Oak table | Shop'])('knows %s under another query', (title) => {
    const product = tracked({});
    expect(findTracked(onPage('product=1&color=red', title), [product])).toBe(product);
  });

  it('knows the product when the page title was saved', () => {
    const product = tracked({ title: 'Oak table | Shop' });
    expect(findTracked(onPage('product=1&color=red', 'Oak table'), [product])).toBe(product);
  });
});

describe('isPriceOutdated', () => {
  const page = makeObservation(); // 50.00 USD in the JSON-LD

  it.each<[string, Partial<TrackedProduct>, boolean]>([
    ['another price is saved', {}, true],
    ['the same price is saved', { currentPrice: 50 }, false],
    ['the saved price was read in another way', { extractionMethod: 'dom_selector' }, false],
    ['the saved price is in another currency', { currency: 'EUR' }, false],
    ['the user paused the checks', { pausedReason: 'user' }, false],
  ])('when %s', (_case, saved, expected) => {
    expect(isPriceOutdated(testProduct(saved), page)).toBe(expected);
  });
});

describe('a price in another currency than before', () => {
  it('starts the history over when the user picks it', () => {
    const product = testProduct({
      url: 'https://example.com/item',
      currency: 'USD',
      targetPrice: 85,
    });
    const observation = makeObservation({
      price: { text: '80.00', currency: 'EUR', selector: null, method: 'schema_jsonld' },
    });
    upsertTrackedProduct(observation, [product], { mode: 'priced' }, 5, () => 'new');
    expect(product).toMatchObject({
      originalPrice: 80,
      currency: 'EUR',
      createdAt: 5,
      priceHistory: [{ price: 80, timestamp: 5 }],
    });
    expect(product.targetPrice).toBeUndefined();
  });

  it('is not joined with the past', () => {
    const current = testProduct({ currency: 'EUR', originalPrice: 80, createdAt: 5 });
    expect(joinPast(current, testProduct({ currency: 'USD' }))).toEqual(current);
  });
});
