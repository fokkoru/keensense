import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExtensionSettings, TrackedProduct } from '../shared/types';
import type { ScrapePriceResponse } from '../shared/messages';
import { checkLogKey, getProducts, removeProduct, updateProduct } from '../shared/storage';
import { resetMockChrome, setChromeStorageSetOverride } from '../test-setup';
import { testProduct } from '../test-product';
import type { CheckRunContext } from './check-context';
import { processProductCheck } from './check-orchestrator';
import { clearBadge, incrementBadge } from './notifier';
import { isCheaperNow } from '../domain/predicates';
import { productIssue } from '../ui/product-issue';

/** The messages that were shown, by title. */
let shown: string[];
let onShow: () => void;
let badge: string;
const realNavigator = navigator;

beforeEach(() => {
  resetMockChrome();
  shown = [];
  onShow = () => {};
  badge = '';
  vi.stubGlobal('chrome', {
    ...chrome,
    permissions: { contains: async () => true },
    tabs: { query: async () => [] },
    notifications: {
      create: async (_id: string, { title }: { title: string }) => {
        shown.push(title);
        onShow();
      },
    },
    action: {
      getBadgeText: async () => badge,
      setBadgeText: async ({ text }: { text: string }) => void (badge = text),
    },
  });
});

const store = (product: Partial<TrackedProduct>, settings: Partial<ExtensionSettings> = {}) =>
  chrome.storage.local.set({
    products: [testProduct({ currentStock: 'in_stock', ...product })],
    settings,
  });

/** Checks the stored product. `meanwhile` runs while the page loads. */
async function check(
  response: Partial<ScrapePriceResponse> | Error,
  meanwhile: () => Promise<unknown> = async () => {}
) {
  const [product] = structuredClone(await getProducts());
  const scrapePrice = async () => {
    await meanwhile();
    if (response instanceof Error) throw response;
    return {
      price: '80.00',
      currency: '$',
      extractionMethod: 'schema_jsonld',
      attempts: [],
      error: null,
      availability: 'InStock',
      ...response,
    };
  };
  const ctx = {
    adapter: { scrapePrice },
    signal: new AbortController().signal,
    remainingMs: () => 1000,
    tabScrapesBudget: 0,
    throwIfExpired: () => {},
  } as unknown as CheckRunContext;
  return processProductCheck(ctx, product, 'manual_one');
}

const stored = async () => (await getProducts())[0];
const logs = async () => {
  const data = await chrome.storage.local.get(checkLogKey('p'));
  return data[checkLogKey('p')] as { checkStatus: string }[] | undefined;
};

describe('a target price', () => {
  const soldOut = { availability: 'OutOfStock' };

  it('that was reached while sold out is reported at the first price that can be paid', async () => {
    await store({ targetPrice: 85 }, { backInStockNotifications: false });
    await check(soldOut);
    await check({ price: null, error: 'no_price_found' });
    expect(shown).toEqual([]);
    await check({});
    await check({});
    expect(shown).toEqual(['Target reached: $80.00']);
  });

  it('is not reached by a price that must be a misreading', async () => {
    await store({ targetPrice: 85 });
    await check({ ...soldOut, price: '1.00' });
    await check({ price: '1.00' });
    expect(shown).toEqual(['Back in stock']);
  });

  it('is reached once; a further drop is an ordinary one', async () => {
    await store({ targetPrice: 85 });
    await check({});
    await check({ price: '70.00' });
    expect(shown).toEqual(['Target reached: $80.00', 'Price dropped to $70.00']);
  });
});

describe('a check whose price is saved', () => {
  it.each(['enrichment', 'productMeta', 'recipes', 'storeProfiles'])(
    'succeeds and sends its message although %s cannot be written',
    async (key) => {
      await store({ targetPrice: 85 });
      setChromeStorageSetOverride((items) => {
        if (key in items) throw new Error('disk');
      });
      await check({
        listPrice: '120.00',
        meta: { brand: 'X', siteName: 'Shop' },
        newRecipe: { version: 1, fields: {} } as never,
        technicalProfile: { botProtection: [] } as never,
      });
      expect(shown).toEqual(['Target reached: $80.00']);
      expect(await stored()).toMatchObject({ currentPrice: 80, consecutiveErrors: 0 });
      expect(await logs()).toMatchObject([{ checkStatus: 'completed' }]);
    }
  );

  it('succeeds in quiet hours although the badge fails', async () => {
    await store({}, { quietHoursEnabled: true, quietHoursStart: '00:00', quietHoursEnd: '23:59' });
    vi.useFakeTimers({ now: new Date(2026, 0, 1, 12), toFake: ['Date'] });
    chrome.action.getBadgeText = () => Promise.reject(new Error('no badge')) as never;
    await check({});
    vi.useRealTimers();
    expect(await stored()).toMatchObject({ currentPrice: 80, consecutiveErrors: 0 });
    expect(await logs()).toMatchObject([{ checkStatus: 'completed' }]);
  });
});

describe('a check of a product that is another one by the time it ends', () => {
  const everything: Partial<ScrapePriceResponse> = {
    listPrice: '120.00',
    meta: { brand: 'X' },
    newRecipe: { version: 1, fields: {} } as never,
  };
  const pickAgain = () => updateProduct('p', { currentPrice: 95, lastCheckedAt: 5 });
  const deleteIt = () => removeProduct('p');

  it.each([
    ['picked again', everything, pickAgain],
    ['deleted', everything, deleteIt],
    ['picked again before the check failed', new Error('timeout'), pickAgain],
  ])('leaves no trace when it was %s', async (_, response, meanwhile) => {
    await store({ targetPrice: 85 });
    let before: unknown;
    const result = await check(response, async () => {
      await meanwhile();
      before = structuredClone(await chrome.storage.local.get(null));
    });
    expect(result).toBeNull();
    expect(shown).toEqual([]);
    const after = await chrome.storage.local.get(null);
    expect({ ...after, activeChecks: {} }).toEqual({ ...(before as object), activeChecks: {} });
    expect(after.activeChecks).toEqual({});
  });

  it.each([
    ['deleted', deleteIt],
    ['picked again', pickAgain],
  ])('saves and says nothing more when it was %s after its price was saved', async (_, change) => {
    await store({ targetPrice: 85 });
    let isDone = false;
    chrome.storage.onChanged.addListener(({ products }) => {
      const [product] = (products?.newValue ?? []) as TrackedProduct[];
      if (product?.currentPrice !== 80 || isDone) return;
      isDone = true;
      // Asks for the storage lock before the check asks for it again.
      void change();
    });
    await check(everything);
    expect(isDone).toBe(true);
    expect(shown).toEqual([]);
    const { recipes, enrichment, productMeta } = await chrome.storage.local.get(null);
    expect({
      ...(recipes as object),
      ...(enrichment as object),
      ...(productMeta as object),
    }).toEqual({});
  });
});

describe('a product that the user pauses during its check', () => {
  const pause = () => updateProduct('p', { pausedReason: 'user' });

  it('gets the price, but no message', async () => {
    await store({});
    await check({ listPrice: '120.00' }, pause);
    expect(await stored()).toMatchObject({ currentPrice: 80, pausedReason: 'user' });
    expect(shown).toEqual([]);
  });

  it('stays paused by the user when its page is gone', async () => {
    await store({});
    await check({ price: null, error: 'http_404' }, pause);
    expect((await stored()).pausedReason).toBe('user');
    expect(shown).toEqual([]);
  });

  it('gets no message about its new discount', async () => {
    await store({ currentPrice: 80 });
    await check({ listPrice: '120.00' }, pause);
    expect(shown).toEqual([]);
  });
});

describe('the badge', () => {
  it('is empty when it is cleared while a message is being counted', async () => {
    badge = '2';
    await Promise.all([incrementBadge(), clearBadge()]);
    expect(badge).toBe('');
  });

  it('counts on after a failure', async () => {
    const { getBadgeText } = chrome.action;
    chrome.action.getBadgeText = () => Promise.reject(new Error('no badge')) as never;
    await incrementBadge();
    chrome.action.getBadgeText = getBadgeText;
    await Promise.all([incrementBadge(), incrementBadge()]);
    expect(badge).toBe('2');
  });
});

describe('a price in another currency', () => {
  it('is not compared with the saved one', async () => {
    await store({ currency: 'USD', targetPrice: 85 });
    await check({ currency: 'EUR' });
    expect(shown).toEqual([]);
    expect(await stored()).toMatchObject({
      currentPrice: 100,
      currency: 'USD',
      priceMissingReason: 'other_currency',
      consecutiveErrors: 0,
    });
    expect(await logs()).toMatchObject([{ checkStatus: 'completed', resultPrice: null }]);
    await check({ currency: 'USD' });
    expect(shown).toEqual(['Target reached: $80.00']);
    expect((await stored()).priceMissingReason).toBeUndefined();
  });

  it.each([
    ['$', 'EUR'],
    ['€', 'EUR'],
    ['CAD', 'USD'],
  ])('is not assumed when the page says %s and then %s', async (before, after) => {
    await store({ currency: before });
    await check({ currency: after });
    expect(await stored()).toMatchObject({ currentPrice: 80 });
  });
});

describe('a misread price', () => {
  it.each([
    [{ targetPrice: 85 }, 'Target reached: $80.00'],
    [{}, 'Price dropped to $80.00'],
  ])('does not hide the real drop after it', async (product, title) => {
    await store({ priceHistory: [{ price: 100, timestamp: Date.now() }], ...product });
    await check({ price: '1.00' });
    await check({});
    expect(shown).toEqual([title]);
  });
});

describe('a check that finds no price', () => {
  it('leaves an old price that no longer counts as a deal', async () => {
    await store({ currentPrice: 80, currentStock: 'out_of_stock' });
    await check({ price: null, availability: 'BackOrder' });
    const product = await stored();
    expect(isCheaperNow(product)).toBe(false);
    expect(productIssue(product)).toBeNull();
  });
});

describe('a product tracked for its stock', () => {
  const stockOnly = {
    originalPrice: null,
    currentPrice: null,
    priceHistory: [],
    trackingMode: 'availability',
    currentStock: 'out_of_stock',
    availabilitySelector: '.stock',
  } as const;

  it.each(['http_404', 'fetch_failed'])('keeps its stock after %s', async (error) => {
    await store({ ...stockOnly, priceHistory: [] });
    await check({ price: null, availability: null, error });
    expect(shown).toEqual(error === 'http_404' ? ['Product page is gone'] : []);
    expect((await stored()).currentStock).toBe(
      error === 'http_404' ? 'discontinued' : 'out_of_stock'
    );
  });

  it('gets one message about its first price', async () => {
    await store({ ...stockOnly, priceHistory: [], currentStock: 'in_stock' });
    await check({ listPrice: '100.00' });
    expect(shown).toEqual(['Price available: $80.00']);
  });
});

it('checks of a product that is still discontinued stay off', async () => {
  await store({ currentStock: 'discontinued' });
  await check({ availability: 'Discontinued' });
  expect((await stored()).pausedReason).toBe('stock_discontinued');
});

describe('a product whose checks stopped', () => {
  const noPrice = { price: null, extractionMethod: null };
  const botProtected = {
    backgroundFetchBlocked: true,
    botProtection: [],
  } as unknown as NonNullable<ScrapePriceResponse['technicalProfile']>;

  it.each<[string, Partial<ScrapePriceResponse> | Error]>([
    ['The page did not load.', { ...noPrice, error: 'Failed to fetch' }],
    ['The page did not load.', new Error('No tab with id: 7')],
    ['The shop asked for a robot check.', { ...noPrice, error: 'captcha_blocked' }],
    [
      'The shop asked for a robot check.',
      { ...noPrice, error: 'no_price_found', technicalProfile: botProtected },
    ],
    ['No price was found on the page.', { ...noPrice, error: 'no_price_found' }],
    ['No price was found on the page.', { price: 'Ask in the shop' }],
  ])('says "%s" after %o', async (reason, response) => {
    await store({ consecutiveErrors: 4 });
    await check(response);
    expect(productIssue(await stored())).toMatchObject({
      label: 'Checks stopped',
      detail: `5 checks in a row failed. ${reason}`,
    });
  });
});

describe('a check without a connection', () => {
  const goOffline = async () => void vi.stubGlobal('navigator', { ...navigator, onLine: false });
  afterEach(() => vi.stubGlobal('navigator', realNavigator));

  it('does not start', async () => {
    await store({ consecutiveErrors: 4 });
    const before = await stored();
    await goOffline();
    const load = vi.fn(async () => {});
    await check(new Error('Failed to fetch'), load);
    expect(load).not.toHaveBeenCalled();
    expect(await stored()).toEqual(before);
  });

  it.each<[string, Partial<ScrapePriceResponse> | Error]>([
    ['the page did not load', { price: null, error: 'Failed to fetch' }],
    ['the tab showed an error page', { price: null, error: 'no_price_found' }],
    ['the check broke off', new Error('No tab with id: 7')],
  ])('is no failure of the product when it was lost and %s', async (_, response) => {
    await store({ consecutiveErrors: 4 });
    const before = await stored();
    await check(response, goOffline);
    expect(await stored()).toEqual(before);
  });

  it('counts when the price was read before the connection was lost', async () => {
    await store({});
    await check({ price: '80.00' }, goOffline);
    expect((await stored()).currentPrice).toBe(80);
  });
});
