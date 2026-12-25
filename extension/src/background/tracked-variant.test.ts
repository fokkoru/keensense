import { productIssue } from '../ui/product-issue';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProductEnrichment, TrackedProduct, TriggeredBy } from '../shared/types';
import type { ScrapePriceResponse } from '../shared/messages';
import type { CheckRunContext } from './check-context';

const alerts = vi.hoisted(() => [] as string[]);
const saved = vi.hoisted(() => ({ product: {} as Record<string, unknown> }));

vi.mock('../shared/storage', async () => ({
  ...(await vi.importActual<object>('../shared/storage')),
  changeProduct: vi.fn(async (_id: string, change: (stored: object) => object) =>
    Object.assign(saved.product, change(saved.product))
  ),
  getProducts: vi.fn(async () => [saved.product]),
  getSettings: vi.fn(async () => ({
    checkIntervalMin: 60,
    priceDropThresholdPct: 5,
    enableNotifications: true,
    enableStockNotifications: true,
    notifyOnOutOfStock: false,
    enableDiscountNotifications: true,
  })),
  getRecipe: vi.fn(async () => null),
  getLlmSettings: vi.fn(async () => ({ llmEnabled: false, chromeAiEnabled: false })),
  saveProductMeta: vi.fn(),
  getEnrichment: vi.fn(async () => null),
  saveEnrichment: vi.fn(),
  getStoreProfile: vi.fn(async () => null),
  beginCheckLog: vi.fn(),
  finalizeCheckLog: vi.fn(),
  clearActiveCheck: vi.fn(),
}));
vi.mock('./permissions', () => ({ hasHostPermission: vi.fn(async () => true) }));
vi.mock('./store-profile-manager', () => ({
  maybeUpdateStoreProfile: vi.fn(),
  mergeTechnicalProfile: vi.fn(),
  ensureStoreProfile: vi.fn(),
}));
vi.mock('./notifier', () => ({
  notifyStockChange: (_p: unknown, stock: string) => alerts.push(stock),
  notifyPriceDrop: () => alerts.push('price_drop'),
  notifyPriceAppeared: () => alerts.push('price_appeared'),
  notifyDiscountDetected: () => alerts.push('discount'),
  notifyProductGone: () => alerts.push('gone'),
  notifyPageChanged: () => alerts.push('page_changed'),
}));

import { runExtraction } from '../shared/extraction-pipeline';
import { applyPriceObservation, processProductCheck } from './check-orchestrator';
import {
  finalizeCheckLog,
  getEnrichment,
  getStoreProfile,
  saveEnrichment,
} from '../shared/storage';

const PAGE = 'https://shop.example.com/products/jacket';

function watch(overrides: Partial<TrackedProduct>): TrackedProduct {
  return {
    id: 'p1',
    url: PAGE,
    title: 'Jacket',
    extractionMethod: 'schema_jsonld',
    originalPrice: 120,
    currentPrice: 120,
    currency: 'USD',
    priceHistory: [{ price: 120, timestamp: Date.now() - 1000 }],
    createdAt: 0,
    lastCheckedAt: 0,
    consecutiveErrors: 0,
    consecutiveDowngrades: 0,
    status: 'active',
    currentStock: 'in_stock',
    ...overrides,
  };
}

/** One background check of `body`, as the hourly alarm runs it; `tabs` is what is left to open. */
async function check(
  body: string,
  product: TrackedProduct,
  recipe?: unknown,
  tabs = 0,
  by: TriggeredBy = 'alarm'
) {
  const signal = new AbortController().signal;
  const scrapePrice = (request: { url: string; html?: string }): Promise<ScrapePriceResponse> =>
    runExtraction({
      html: `<html><head><title>Jacket</title></head><body>${body}</body></html>`,
      ...request,
      ...(recipe ? { recipe, preferredMethod: 'recipe' } : {}),
    } as never);
  const ctx = {
    adapter: { scrapePrice },
    signal,
    tabScrapesBudget: tabs,
    variantTabScrapesBudget: tabs,
    remainingMs: () => 1000,
    throwIfExpired: () => undefined,
  } as unknown as CheckRunContext;
  saved.product = { ...product };
  await processProductCheck(ctx, product, by);
  return saved.product as unknown as TrackedProduct;
}

const ld = (data: unknown) => `<script type="application/ld+json">${JSON.stringify(data)}</script>`;
const offer = (price: number | null, availability: string) => ({
  '@type': 'Offer',
  ...(price === null ? {} : { price, priceCurrency: 'USD' }),
  availability,
});
const variant = (fields: object, price: number | null, stock: string) => ({
  '@type': 'Product',
  ...fields,
  offers: offer(price, stock),
});
const group = (...hasVariant: object[]) =>
  ld({ '@type': 'ProductGroup', name: 'Jacket', hasVariant });

beforeEach(() => {
  alerts.length = 0;
  vi.stubGlobal('chrome', {
    ...globalThis.chrome,
    tabs: { query: async () => [] },
  });
});

describe('a check when the tracked variant is no longer listed', () => {
  const soldOut = { currentStock: 'out_of_stock' as const };
  const unchanged = {
    currentPrice: 120,
    currentStock: 'out_of_stock',
    consecutiveErrors: 0,
    status: 'active',
  };
  const history = (product: TrackedProduct) => product.priceHistory.map((entry) => entry.price);

  it.each([
    ['by property', { color: 'Black', size: 'M' }, { color: 'Black Sapphire', size: 'M' }],
    ['by name', { color: 'Black' }, { name: 'Jacket, Black Sapphire' }],
    ['by a capitalised key', { Color: 'Black' }, { name: 'Jacket - Black Sapphire' }],
    ['by an unknown key', { '93': 'Black' }, { name: 'Jacket Black Sapphire' }],
  ])('does not take Black Sapphire for Black (%s)', async (_how, variantAttributes, left) => {
    const product = watch({ ...soldOut, variantAttributes });
    const after = await check(group(variant(left, 90, 'InStock')), product);
    expect(after).toMatchObject({ ...unchanged, variantAttributes });
    expect(history(after)).toEqual([120]);
    expect(alerts).toEqual([]);
  });

  it.each(['/blue', 'https://shop.example.com/blue'])(
    'does not take another size that shares the URL %s',
    async (url) => {
      const url_ = 'https://shop.example.com/blue';
      const variantAttributes = { color: 'Blue', size: 'M' };
      const small = variant({ color: 'Blue', size: 'S', url }, 90, 'InStock');
      const large = variant({ color: 'Blue', size: 'L', url }, 90, 'OutOfStock');
      const red = variant({ color: 'Red', size: 'S', url: '/red' }, 80, 'InStock');
      for (const listed of [group(small, large, red), group(small, red)]) {
        const product = watch({ ...soldOut, url: url_, variantAttributes });
        expect(await check(listed, product)).toMatchObject(unchanged);
      }
      expect(alerts).toEqual([]);
    }
  );

  it.each([
    ['', '<meta property="product:price:amount" content="90">'],
    [' or the lowest of a range', ''],
  ])('does not record the price of another variant%s', async (_name, meta) => {
    const range = {
      '@type': 'AggregateOffer',
      lowPrice: 90,
      highPrice: 150,
      availability: 'InStock',
    };
    const page = meta
      ? meta + group(variant({ size: 'S' }, 90, 'InStock'), variant({ size: 'L' }, 150, 'InStock'))
      : ld({ '@type': 'Product', name: 'Jacket', offers: range });
    const after = await check(page, watch({ variantAttributes: { size: 'M' } }));
    expect(after).toMatchObject({ ...unchanged, currentStock: 'in_stock' });
    expect(history(after)).toEqual([120]);
    expect(alerts).toEqual([]);
  });

  it('keeps checking after more failures than a broken page is allowed', async () => {
    const product = watch({ variantAttributes: { size: 'M' } });
    const page = group(variant({ size: 'S' }, 90, 'InStock'));
    for (let i = 0; i < 10; i++) await check(page, product);
    expect(product).toMatchObject({ status: 'active', consecutiveErrors: 0 });
    expect(finalizeCheckLog).toHaveBeenLastCalledWith(
      'p1',
      expect.objectContaining({ checkStatus: 'completed', resultPrice: null })
    );
  });

  it('opens a tab only if the page states no more than a range and the tab can show the size', async () => {
    const create = vi.fn(async () => ({}));
    vi.stubGlobal('chrome', { ...globalThis.chrome, tabs: { query: async () => [], create } });
    const range = ld({
      '@type': 'Product',
      offers: { '@type': 'AggregateOffer', lowPrice: 90, highPrice: 150 },
    });
    const listing = group(variant({ size: 'S' }, 90, 'InStock'));
    const variantAttributes = { size: 'M' };
    const actions = [{ type: 'select' as const, selector: '#size', value: 'M' }];
    const picked = { variantAttributes, selector: '#price', variantSelector: { actions } };

    await check(range, watch({ variantAttributes }), undefined, 1);
    await check(listing, watch(picked), undefined, 1);
    expect(create).not.toHaveBeenCalled();
    const after = await check(range, watch(picked), undefined, 1);
    expect(after).toMatchObject({ ...unchanged, currentStock: 'in_stock' });
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('keeps the last known stock, so that a restock is announced', async () => {
    const variantAttributes = { size: 'M' };
    const product = watch({
      variantAttributes,
      ...soldOut,
      trackingMode: 'availability',
      availabilitySelector: '#stock',
    });
    const gone = `${group(variant({ size: 'S' }, 90, 'InStock'))}<i id="stock">In stock</i>`;
    expect((await check(gone, product)).currentStock).toBe('out_of_stock');
    expect(alerts).toEqual([]);
    await check(group(variant({ size: 'M' }, 120, 'InStock')), product);
    expect(alerts).toEqual(['in_stock']);
  });

  it('is sold out, but not discontinued, when all its siblings are discontinued', async () => {
    const page = group(
      variant({ size: 'S' }, 90, 'Discontinued'),
      variant({ size: 'L' }, 90, 'Discontinued')
    );
    const after = await check(page, watch({ variantAttributes: { size: 'M' } }));
    expect(after.currentStock).toBe('out_of_stock');
    expect(after.pausedReason).toBeUndefined();
  });

  it('does not read a recipe, which sees the default variant', async () => {
    const page = `${group(variant({ size: 'S' }, 90, 'InStock'))}<b id="price">$90</b>`;
    const recipe = {
      version: 1,
      fields: {
        currentPrice: {
          steps: [{ op: 'select', css: '#price' }, { op: 'readText' }, { op: 'extractNumber' }],
        },
      },
    };
    const after = await check(page, watch({ variantAttributes: { size: 'M' } }), recipe);
    expect(after.currentPrice).toBe(120);
  });
});

it('prefers the listed variant to a recipe that reads the default one', async () => {
  const page =
    group(variant({ size: 'M' }, 120, 'OutOfStock'), variant({ size: 'S' }, 90, 'InStock')) +
    '<b id="price">$90</b><i id="stock">In stock</i>';
  const read = (css: string, ...then: object[]) => ({
    steps: [{ op: 'select', css }, { op: 'readText' }, ...then],
  });
  const recipe = {
    version: 1,
    fields: { currentPrice: read('#price', { op: 'extractNumber' }), availability: read('#stock') },
  };
  const product = watch({ variantAttributes: { size: 'M' }, currentStock: 'out_of_stock' });
  const after = await check(page, product, recipe);
  expect(after).toMatchObject({ currentPrice: 120, currentStock: 'out_of_stock' });
  expect(alerts).toEqual([]);
});

it('counts a price it cannot read as an error', async () => {
  const offers = { '@type': 'Offer', price: 'Call us', availability: 'InStock' };
  const page = group({ '@type': 'Product', size: 'M', offers });
  const after = await check(page, watch({ variantAttributes: { size: 'M' } }));
  expect(after).toMatchObject({ currentPrice: 120, consecutiveErrors: 1 });
});

it('never rewrites the attributes the user tracks', async () => {
  const variantAttributes = { color: 'black', size: 'M', fit: 'Slim' };
  const page = group(
    variant({ name: 'Jacket - M / Slim', color: 'Black' }, 110, 'InStock'),
    variant({ name: 'Jacket - L / Slim', color: 'Black' }, 110, 'InStock')
  );
  const after = await check(page, watch({ variantAttributes }));
  expect(after).toMatchObject({ currentPrice: 110, variantAttributes });
});

it('takes the price of a size in stock when the first one is sold out and has none', async () => {
  const page = group(
    variant({ name: "Men's Jacket S" }, null, 'OutOfStock'),
    variant({ name: "Men's Jacket L" }, 90, 'InStock'),
    variant({ name: "Women's Jacket" }, 95, 'InStock')
  );
  const after = await check(page, watch({ url: 'https://shop.example.com/mens/jacket' }));
  expect(after).toMatchObject({ currentPrice: 90, currentStock: 'in_stock', consecutiveErrors: 0 });
});

describe('alerts', () => {
  const size = { variantAttributes: { size: 'M' } };

  it('does not announce a lower price of an item that has just sold out', async () => {
    const after = await check(group(variant({ size: 'M' }, 90, 'OutOfStock')), watch(size));
    expect(after).toMatchObject({ currentPrice: 90, currentStock: 'out_of_stock' });
    expect(alerts).toEqual([]);
  });

  it('announces a lower price of an item that is back in stock', async () => {
    const product = watch({ ...size, currentStock: 'out_of_stock' });
    await check(group(variant({ size: 'M' }, 90, 'InStock')), product);
    expect(alerts).toEqual(['price_drop', 'in_stock']);
  });

  it('does not announce a discount on a sold-out item', async () => {
    const offers = {
      ...offer(120, 'OutOfStock'),
      priceSpecification: { price: 200, priceType: 'https://schema.org/ListPrice' },
    };
    await check(ld({ '@type': 'Product', offers }), watch({}));
    expect(alerts).toEqual([]);
  });

  it('announces the first price once', async () => {
    const product = watch({ ...size, originalPrice: null, currentPrice: null, priceHistory: [] });
    const page = group(variant({ size: 'M' }, 90, 'InStock'));
    const after = await check(page, product);
    expect(after.originalPrice).toBe(90);
    await check(page, { ...after });
    expect(alerts).toEqual(['price_appeared']);
  });

  it('does not take the highest price of the variants for a list price', async () => {
    const range = {
      '@type': 'AggregateOffer',
      lowPrice: 90,
      highPrice: 150,
      availability: 'InStock',
    };
    const variations = [
      {
        variation_id: 1,
        display_price: 120,
        display_regular_price: 120,
        is_in_stock: true,
        attributes: { attribute_size: 'M' },
      },
    ];
    const page = `${ld({ '@type': 'Product', offers: range })}<form class="variations_form cart"
      data-product_variations='${JSON.stringify(variations)}'></form>`;
    await check(page, watch({ variantId: '1' }));
    await check(
      ld({ '@type': 'Product', offers: range }),
      watch({ currentPrice: 90, priceHistory: [] })
    );
    expect(alerts).toEqual([]);
  });

  it('does not take the list price of another variant', async () => {
    const listPrice = { price: 200, priceType: 'https://schema.org/ListPrice' };
    const page = ld({
      '@type': 'Product',
      offers: [
        { ...offer(150, 'InStock'), url: `${PAGE}?variant=1`, priceSpecification: listPrice },
        { ...offer(120, 'InStock'), url: `${PAGE}?variant=2` },
      ],
    });
    await check(page, watch({ variantId: '2', url: `${PAGE}?variant=2` }));
    expect(alerts).toEqual([]);
  });
});

describe('a price that is no longer updated', () => {
  const listed = group(
    variant({ size: 'M' }, 90, 'InStock'),
    variant({ size: 'L' }, 95, 'InStock')
  );
  const gone = group(variant({ size: 'S' }, 90, 'InStock'), variant({ size: 'L' }, 95, 'InStock'));
  const tracked = watch({ variantAttributes: { size: 'M' } });

  it('is marked while the page gives none for the tracked variant', async () => {
    const after = await check(gone, tracked);
    expect(after).toMatchObject({ currentPrice: 120, priceMissingReason: 'not_listed' });
    expect(await check(listed, after)).toMatchObject({
      currentPrice: 90,
      priceMissingReason: undefined,
    });
  });

  it('is not marked when a tab showed the price that the data lacks', () => {
    const draft = watch({});
    const prev = {
      price: 120,
      stock: 'in_stock',
      extractionMethod: null,
    } as const;
    const response = { price: '90', currency: 'USD', trackedVariant: 'unresolved' };
    applyPriceObservation(prev, draft, response as ScrapePriceResponse, {} as never, []);
    expect(draft).toMatchObject({ currentPrice: 90, priceMissingReason: undefined });
  });

  it('asks for nothing when the variant is listed as sold out without a price', async () => {
    const page = group(
      variant({ size: 'M' }, null, 'OutOfStock'),
      variant({ size: 'L' }, 95, 'InStock')
    );
    expect(productIssue(await check(page, tracked))).toBeNull();
  });
});

describe('which page a check reads', () => {
  const range = ld({
    '@type': 'Product',
    offers: { '@type': 'AggregateOffer', lowPrice: 90, highPrice: 150 },
  });
  const listed = group(
    variant({ size: 'M' }, 110, 'InStock'),
    variant({ size: 'S' }, 90, 'InStock')
  );
  const selectM = { type: 'select' as const, selector: '#size', value: 'M' };
  const picked = watch({
    variantAttributes: { size: 'M' },
    selector: '#price',
    variantSelector: { actions: [selectM] },
  });
  const create = vi.fn(async () => ({}));

  /** `open` is the HTML of a tab that the user has open on the product page. */
  function stubTabs(open?: string) {
    create.mockClear();
    vi.stubGlobal('chrome', {
      storage: { local: { get: async () => ({}), set: async () => undefined } },
      tabs: { query: async () => (open ? [{ id: 7, url: PAGE }] : []), create },
      scripting: {
        executeScript: async ({ func }: { func?: () => unknown }) => [
          { result: String(func).includes('outerHTML') ? `<body>${open}</body>` : null },
        ],
      },
    });
  }

  const layer = () =>
    vi.mocked(finalizeCheckLog).mock.lastCall?.[1] as { acquisitionLayer?: string };

  it('is the open tab when that has the answer', async () => {
    stubTabs(listed);
    expect((await check(range, picked, undefined, 1)).currentPrice).toBe(110);
    expect(create).not.toHaveBeenCalled();
    expect(layer().acquisitionLayer).toBe('existing_tab');
  });

  it('is a new tab when the open one shows another variant', async () => {
    stubTabs(range);
    expect((await check(listed, picked, undefined, 1)).status).toBe('active');
    expect(create).toHaveBeenCalledTimes(1);
    // The new tab failed here.
    expect(layer().acquisitionLayer).toBe('existing_tab');
  });

  it('is a new tab for a price that only the selected variant shows, also on request', async () => {
    stubTabs();
    await check(range, picked, undefined, 1, 'manual_one');
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('is a new tab for a price in another currency than the saved one', async () => {
    stubTabs();
    const page = ld({ '@type': 'Product', offers: { price: 90, priceCurrency: 'EUR' } });
    await check(page, watch({ currency: 'EUR' }), undefined, 1, 'manual_one');
    expect(create).not.toHaveBeenCalled();
    await check(page, watch({ currency: 'USD' }), undefined, 1, 'manual_one');
    expect(create).toHaveBeenCalledTimes(1);
  });

  describe('for a price picked on the page, while its data states another one', () => {
    const data = ld({ '@type': 'Product', offers: { price: 120, priceCurrency: 'USD' } });
    const lamp = watch({
      selector: '#price',
      extractionMethod: 'dom_selector',
      isPricePicked: true,
      currentPrice: 80,
      priceHistory: [{ price: 80, timestamp: Date.now() - 1000 }],
    });

    it('does not matter: each gives the picked one', async () => {
      const page = `<b id="price">$80.00</b>${data}`;
      for (const open of [undefined, page, undefined]) {
        stubTabs(open);
        expect((await check(page, lamp)).currentPrice).toBe(80);
      }
      expect(alerts).toEqual([]);
    });

    it('is a new tab when the fetched one lacks it, also on request', async () => {
      stubTabs();
      await check(data, lamp, undefined, 1, 'manual_one');
      expect(create).toHaveBeenCalledTimes(1);
    });

    it('is no new tab when the product is sold out and has no price', async () => {
      stubTabs();
      const soldOut = ld({ '@type': 'Product', offers: { availability: 'OutOfStock' } });
      await check(soldOut, lamp, undefined, 1, 'manual_one');
      expect(create).not.toHaveBeenCalled();
    });

    it('still counts after an AI recipe has read the price in between', async () => {
      stubTabs();
      const page = `<b id="price">$80.00</b>${data}`;
      const after = await check(page, { ...lamp, extractionMethod: 'recipe' });
      expect(after).toMatchObject({ currentPrice: 80, extractionMethod: 'dom_selector' });
    });

    // Version 0.1.0 read any product through a selector that it had found by itself.
    it('gives the price in the data when the user did not pick another one', async () => {
      stubTabs();
      const found = { ...lamp, isPricePicked: undefined, selector: '[data-price="80"]' };
      const after = await check(data, found, undefined, 1);
      expect(after).toMatchObject({ currentPrice: 120, extractionMethod: 'schema_jsonld' });
      expect(create).not.toHaveBeenCalled();
    });

    it('keeps the last price when no tab may be opened', async () => {
      stubTabs();
      expect(await check(data, lamp)).toMatchObject({ currentPrice: 80, isTabCheckDeferred: true });
    });
  });

  it('remembers that the tab it needed was over the limit', async () => {
    stubTabs();
    const after = await check(range, picked, undefined, 0);
    expect(after.isTabCheckDeferred).toBe(true);
    expect((await check(range, after, undefined, 1)).isTabCheckDeferred).toBe(false);
    expect((await check(listed, after, undefined, 0)).isTabCheckDeferred).toBe(false);
  });

  it('does not need the tab that was over the limit when the fetched page has the answer', async () => {
    stubTabs();
    const technical = { requiresJsForPrice: true, technicalLastVerifiedAt: Date.now() };
    vi.mocked(getStoreProfile).mockResolvedValueOnce({ technical } as never);
    expect((await check(listed, picked, undefined, 0)).isTabCheckDeferred).toBe(false);
  });
});

describe('a store that loads the stock of sizes by script', () => {
  const url = 'https://shop.example.com/ca/t/boot-Pcy8G0IR/AA0001-600';
  const product = {
    styleColor: 'AA0001-600',
    statusModifier: 'BUYABLE_BUY',
    prices: { currency: 'USD', currentPrice: 120 },
    sizes: [{ label: '10', localizedLabel: 'M 10 / W 11.5' }],
  };
  const page = (status = 'BUYABLE_BUY') =>
    `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
      props: {
        pageProps: { productGroups: [{ products: { a: { ...product, statusModifier: status } } }] },
      },
    })}</script>`;
  const create = vi.fn(async () => ({}));

  beforeEach(() => {
    create.mockClear();
    vi.stubGlobal('chrome', {
      storage: { local: { get: async () => ({}), set: async () => undefined } },
      tabs: { query: async () => [], create },
    });
  });

  const size = watch({ url, variantAttributes: { size: 'M 10 / W 11.5' } });

  it('opens a tab for the stock of a size, also when the user asks for the check', async () => {
    await check(page(), size, undefined, 1);
    expect(create).toHaveBeenCalledTimes(1);
    await check(page(), size, undefined, 1, 'manual_one');
    expect(create).toHaveBeenCalledTimes(2);
  });

  it('keeps the price when the tab fails', async () => {
    const after = await check(page(), size, undefined, 1);
    expect(after).toMatchObject({ currentPrice: 120, currentStock: 'in_stock', status: 'active' });
    expect(after.consecutiveErrors).toBe(0);
  });

  it('remembers that the limit on tabs kept the stock from being read', async () => {
    expect((await check(page(), size)).isTabCheckDeferred).toBe(true);
  });

  it('opens none when the page itself tells the stock', async () => {
    await check(page('OUT_OF_STOCK'), size, undefined, 1);
    await check(page(), watch({ url }), undefined, 1);
    await check(page('EXCLUSIVE_ACCESS'), watch({ url }), undefined, 1);
    expect(create).not.toHaveBeenCalled();
  });
});

describe('a product in the error state', () => {
  it('is checked on schedule again once a check goes well without a price', async () => {
    const page = group(variant({ size: 'S' }, 90, 'InStock'));
    const failed = { status: 'error' as const, consecutiveErrors: 5, errorMessage: 'fetch_failed' };
    const product = await check(page, watch({ ...failed, variantAttributes: { size: 'M' } }));
    expect(product).toMatchObject({
      status: 'active',
      consecutiveErrors: 0,
      priceMissingReason: 'not_listed',
    });
  });
});

describe('a discount that starts while the item is sold out', () => {
  it('is announced when the item can be bought', async () => {
    let enrichment: ProductEnrichment | null = null;
    vi.mocked(getEnrichment).mockImplementation(async () => enrichment);
    vi.mocked(saveEnrichment).mockImplementation(async (_id, saved) => {
      enrichment = saved;
    });
    const page = (stock: string) =>
      ld({
        '@type': 'Product',
        offers: {
          ...offer(120, stock),
          priceSpecification: { price: 200, priceType: 'https://schema.org/ListPrice' },
        },
      });
    const soldOut = await check(page('OutOfStock'), watch({ currentStock: 'out_of_stock' }));
    expect(alerts).not.toContain('discount');
    const back = await check(page('InStock'), soldOut);
    expect(alerts).toContain('discount');
    alerts.length = 0;
    await check(page('InStock'), back);
    expect(alerts).toEqual([]);
  });
});
