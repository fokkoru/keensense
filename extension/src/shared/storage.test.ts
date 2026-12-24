import { afterEach, describe, it, expect, beforeEach, vi } from 'vitest';
import {
  finalizeCheckLog,
  changeProducts,
  getProductLists,
  removeProduct,
  updateProduct,
  getProducts,
  clearActiveCheck,
  checkLogKey,
  getCatalogSnapshot,
  getLlmSettings,
  getLlmTokensUsed,
  restoreProduct,
  setPausedByUser,
  clearPriceHistory,
  setListMembership,
  addProductList,
  moveProductList,
  recordLlmTokens,
  updateLlmSettings,
  recoverStaleActiveChecks,
  removeProductList,
  saveEnrichment,
  saveProductMeta,
  saveRecipe,
  setTargetPrice,
  DEFAULT_LLM_SETTINGS,
} from './storage';
import { MSG } from './messages';
import type { TrackedProduct, ActiveCheckEntry, CheckLogEntry } from './types';
import { STALE_CHECKING_UI_MS } from '../domain/constants';
import { isCheckable, isPermissionBlocked } from '../domain/predicates';
import { resetMockChrome, setChromeStorageSetOverride } from '../test-setup';

const addProduct = (product: TrackedProduct) =>
  changeProducts((products) => void products.push(product));

function makeActiveCheck(productId: string): ActiveCheckEntry {
  return {
    id: `log-${productId}`,
    productId,
    timestamp: Date.now(),
    acquisitionLayer: 'network',
    triggeredBy: 'manual_one',
  };
}

function makeProduct(id: string, overrides: Partial<TrackedProduct> = {}): TrackedProduct {
  return {
    id,
    url: `https://example.com/${id}`,
    title: `Item ${id}`,
    extractionMethod: 'schema_jsonld',
    originalPrice: 100,
    currentPrice: 100,
    currency: 'USD',
    priceHistory: [],
    createdAt: Date.now(),
    lastCheckedAt: Date.now(),
    consecutiveErrors: 0,
    consecutiveDowngrades: 0,
    status: 'active',
    ...overrides,
  };
}

beforeEach(() => {
  resetMockChrome();
});

describe('removeProduct vs updateProduct race', () => {
  it('removeProduct wins when racing with concurrent updateProduct', async () => {
    // Arrange: seed one product, prime the meta/enrichment for it
    const product = makeProduct('p-race');
    await addProduct(product);
    await chrome.storage.local.set({
      productMeta: { 'p-race': { firstSeenAt: 1 } },
      enrichment: { 'p-race': { brand: 'X' } },
      recipes: { 'p-race': { steps: [] } },
    });

    // Act: fire remove and update at the same tick
    await Promise.all([removeProduct('p-race'), updateProduct('p-race', { currentPrice: 999 })]);

    // Assert: product is gone, no resurrection in side-tables
    const products = await getProducts();
    expect(products.find((p) => p.id === 'p-race')).toBeUndefined();

    const all = await chrome.storage.local.get(['productMeta', 'enrichment', 'recipes']);
    expect((all.productMeta as Record<string, unknown>)['p-race']).toBeUndefined();
    expect((all.enrichment as Record<string, unknown>)['p-race']).toBeUndefined();
    expect((all.recipes as Record<string, unknown>)['p-race']).toBeUndefined();
  });

  it('updateProduct on a still-present product is preserved', async () => {
    // Arrange
    await addProduct(makeProduct('p-keep'));

    // Act
    await updateProduct('p-keep', { currentPrice: 50 });

    // Assert
    const products = await getProducts();
    expect(products.find((p) => p.id === 'p-keep')?.currentPrice).toBe(50);
  });

  it('removeProduct on a non-existent id is a no-op', async () => {
    // Arrange
    await addProduct(makeProduct('p1'));

    // Act
    await removeProduct('nonexistent');

    // Assert
    const products = await getProducts();
    expect(products).toHaveLength(1);
    expect(products[0].id).toBe('p1');
  });
});

describe('atomic multi-key writes', () => {
  it('removeProduct wipes all 5 keys in one transaction', async () => {
    // Arrange
    const p = makeProduct('p1');
    await addProduct(p);
    await chrome.storage.local.set({
      productMeta: { p1: { firstSeenAt: 1 } },
      enrichment: { p1: { brand: 'X' } },
      recipes: { p1: { steps: [] } },
      productLists: [{ id: 'list1', name: 'L', productIds: ['p1'], createdAt: 1, updatedAt: 1 }],
    });

    // Act
    await removeProduct('p1');

    // Assert
    const all = await chrome.storage.local.get([
      'products',
      'productMeta',
      'enrichment',
      'recipes',
      'productLists',
    ]);
    expect((all.products as TrackedProduct[]).find((p) => p.id === 'p1')).toBeUndefined();
    expect((all.productMeta as Record<string, unknown>).p1).toBeUndefined();
    expect((all.enrichment as Record<string, unknown>).p1).toBeUndefined();
    expect((all.recipes as Record<string, unknown>).p1).toBeUndefined();
    const list = (all.productLists as Array<{ productIds: string[] }>)[0];
    expect(list.productIds).not.toContain('p1');
  });
});

describe('clearActiveCheck', () => {
  it('removes only the targeted entry and leaves others and check logs untouched', async () => {
    // Arrange: two active checks plus a check log for the targeted product
    const logEntry = { id: 'log-a', productId: 'a' } as unknown as CheckLogEntry;
    await chrome.storage.local.set({
      activeChecks: { a: makeActiveCheck('a'), b: makeActiveCheck('b') },
      [checkLogKey('a')]: [logEntry],
    });

    // Act
    await clearActiveCheck('a');

    // Assert: 'a' is gone, 'b' remains, the check log is untouched
    const data = await chrome.storage.local.get(['activeChecks', checkLogKey('a')]);
    const active = data.activeChecks as Record<string, ActiveCheckEntry>;
    expect(active.a).toBeUndefined();
    expect(active.b).toBeDefined();
    expect(data[checkLogKey('a')]).toEqual([logEntry]);
  });

  it('no-ops cleanly when the entry is absent', async () => {
    // Arrange
    await chrome.storage.local.set({ activeChecks: { b: makeActiveCheck('b') } });

    // Act
    await clearActiveCheck('missing');

    // Assert: nothing removed
    const data = await chrome.storage.local.get('activeChecks');
    const active = data.activeChecks as Record<string, ActiveCheckEntry>;
    expect(Object.keys(active)).toEqual(['b']);
  });
});

describe('getCatalogSnapshot activeChecks filtering', () => {
  it('drops entries older than STALE_CHECKING_UI_MS and keeps fresh ones', async () => {
    // Arrange
    const now = Date.now();
    const fresh: ActiveCheckEntry = { ...makeActiveCheck('fresh'), timestamp: now - 1_000 };
    const stale: ActiveCheckEntry = {
      ...makeActiveCheck('stale'),
      timestamp: now - STALE_CHECKING_UI_MS - 1_000,
    };
    await chrome.storage.local.set({ activeChecks: { fresh, stale } });

    // Act
    const snapshot = await getCatalogSnapshot();

    // Assert
    expect(snapshot.activeChecks.fresh).toBeDefined();
    expect(snapshot.activeChecks.stale).toBeUndefined();
  });
});

describe('LLM storage in an offscreen document, which has no chrome.storage', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('goes through the service worker', async () => {
    const answers: Record<string, unknown> = {
      getLlmSettings: { ...DEFAULT_LLM_SETTINGS, model: 'some-model' },
      getLlmTokensUsed: 120,
    };
    const sendMessage = vi.fn(async ({ call }: { call: string }) => answers[call]);
    vi.stubGlobal('chrome', { runtime: { sendMessage } });
    expect((await getLlmSettings()).model).toBe('some-model');
    expect(await getLlmTokensUsed()).toBe(120);
    await recordLlmTokens(20);
    expect(sendMessage).toHaveBeenLastCalledWith({
      type: MSG.LLM_STORAGE,
      call: 'recordLlmTokens',
      tokens: 20,
    });
  });
});

it('saves a change of the LLM settings without undoing another', async () => {
  await updateLlmSettings({ monthlyTokenLimit: 100 });
  await updateLlmSettings({ model: 'some-model' });
  expect(await getLlmSettings()).toMatchObject({ monthlyTokenLimit: 100, model: 'some-model' });
});

describe('restoreProduct', () => {
  it('puts back everything that removeProduct deleted, in the same place', async () => {
    await chrome.storage.local.set({
      products: [makeProduct('a'), makeProduct('b'), makeProduct('c')],
      productMeta: { b: { brand: 'X' } },
      enrichment: { b: { enrichedAt: 1 } },
      recipes: { b: { version: 1, fields: {} } },
      productLists: [{ id: 'l1', name: 'L', productIds: ['b'], createdAt: 1, updatedAt: 1 }],
      [checkLogKey('b')]: [{ id: 'log-b', productId: 'b' }],
    });
    const before = await chrome.storage.local.get(null);

    const removed = await removeProduct('b');
    await restoreProduct(removed!);

    const after = await chrome.storage.local.get(null);
    const list = (after.productLists as { updatedAt: number }[])[0];
    expect({ ...after, productLists: [{ ...list, updatedAt: 1 }] }).toEqual(before);
  });

  it('does not add the product twice', async () => {
    await addProduct(makeProduct('a'));
    const removed = await removeProduct('a');
    await restoreProduct(removed!);
    await restoreProduct(removed!);
    expect(await getProducts()).toHaveLength(1);
  });
});

describe('restoreProduct after the page was tracked again', () => {
  const url = 'https://shop.example/lamp';
  const past = makeProduct('old', {
    url,
    createdAt: 1,
    originalPrice: 100,
    currentPrice: 90,
    targetPrice: 70,
    selector: '.wrong',
    priceHistory: [
      { price: 100, timestamp: 1 },
      { price: 90, timestamp: 2 },
    ],
    stockHistory: [{ status: 'in_stock', timestamp: 1 }],
  });
  const now = makeProduct('new', {
    url,
    createdAt: 5,
    originalPrice: 80,
    currentPrice: 80,
    selector: '.right',
    pausedReason: 'user',
    priceHistory: [{ price: 80, timestamp: 5 }],
    stockHistory: [{ status: 'out_of_stock', timestamp: 5 }],
  });
  const list = { id: 'l', name: 'L', createdAt: 1, updatedAt: 1 };

  async function restoreOver(current: TrackedProduct, removedProduct = past) {
    await addProduct(removedProduct);
    await addProductList({ ...list, productIds: [removedProduct.id] });
    const removed = await removeProduct(removedProduct.id);
    await addProduct(current);
    return removed!;
  }

  it('joins the past to the new entry, which keeps what the user chose since', async () => {
    await restoreProduct(await restoreOver(now));
    expect(await getProducts()).toEqual([
      {
        ...now,
        createdAt: 1,
        originalPrice: 100,
        priceHistory: [...past.priceHistory, ...now.priceHistory],
        stockHistory: [...past.stockHistory!, ...now.stockHistory!],
      },
    ]);
    expect((await getProductLists())[0].productIds).toEqual(['new']);
  });

  it('joins the past once when the undo runs twice', async () => {
    const removed = await restoreOver(now);
    await Promise.all([restoreProduct(removed), restoreProduct(removed)]);
    expect((await getProducts())[0].priceHistory).toHaveLength(3);
    expect((await getProductLists())[0].productIds).toEqual(['new']);
  });

  it.each([
    ['the new entry', {}, { variantId: '1' }],
    ['the removed one', { variantId: '1' }, {}],
  ])('knows the variant when only %s has its ID', async (_, before, after) => {
    const variantAttributes = { size: 'M' };
    const removed = await restoreOver(
      { ...now, variantAttributes, ...after },
      { ...past, variantAttributes, ...before }
    );
    await restoreProduct(removed);
    expect((await getProducts()).map((p) => p.id)).toEqual(['new']);
  });

  it('gives a product tracked for its stock no price to compare with', async () => {
    const stockOnly = { ...now, originalPrice: null, currentPrice: null, priceHistory: [] };
    await restoreProduct(await restoreOver(stockOnly));
    expect(await getProducts()).toMatchObject([{ originalPrice: null, createdAt: 1 }]);
  });

  it('leaves everything as it was when the write fails', async () => {
    const removed = await restoreOver(now);
    const before = structuredClone(await chrome.storage.local.get(null));
    setChromeStorageSetOverride(({ productLists }) => {
      if ((productLists as { productIds: string[] }[])[0].productIds.length)
        throw new Error('disk');
    });
    await expect(restoreProduct(removed)).rejects.toThrow('disk');
    expect(await chrome.storage.local.get(null)).toEqual(before);
  });

  it('writes once', async () => {
    const removed = await restoreOver(now);
    const writes: string[][] = [];
    setChromeStorageSetOverride((items) => void writes.push(Object.keys(items)));
    await restoreProduct(removed);
    expect(writes).toEqual([['products', 'productLists']]);
  });
});

describe('setPausedByUser', () => {
  it('leaves the products that are paused for another reason as they are', async () => {
    await chrome.storage.local.set({
      products: [makeProduct('a'), makeProduct('gone', { pausedReason: 'page_not_found' })],
    });

    await setPausedByUser(true);
    expect((await getProducts()).map((p) => p.pausedReason)).toEqual(['user', 'page_not_found']);

    await setPausedByUser(false);
    expect((await getProducts()).map((p) => p.pausedReason)).toEqual([undefined, 'page_not_found']);
  });

  it('resumes the checks of a product that failed before the pause', async () => {
    const failed = { pausedReason: 'user', status: 'error', consecutiveErrors: 5 } as const;
    await chrome.storage.local.set({
      products: [
        makeProduct('a', { ...failed, errorMessage: 'fetch_failed' }),
        makeProduct('blocked', { ...failed, errorMessage: 'permission_required' }),
      ],
    });

    await setPausedByUser(false);
    const [a, blocked] = await getProducts();
    expect(isCheckable(a)).toBe(true);
    expect(a.consecutiveErrors).toBe(0);
    expect(isPermissionBlocked(blocked)).toBe(true);
  });

  it('touches only the given products', async () => {
    await chrome.storage.local.set({ products: [makeProduct('a'), makeProduct('b')] });
    await setPausedByUser(true, ['b']);
    expect((await getProducts()).map((p) => p.pausedReason)).toEqual([undefined, 'user']);
  });
});

it('clearPriceHistory keeps the last price and the price at the start', async () => {
  const priceHistory = [
    { price: 100, timestamp: 1 },
    { price: 80, timestamp: 2 },
  ];
  await addProduct(makeProduct('a', { priceHistory, currentPrice: 80 }));

  await clearPriceHistory();

  const [product] = await getProducts();
  expect(product.priceHistory).toEqual([{ price: 80, timestamp: 2 }]);
  expect(product.originalPrice).toBe(100);
});

describe('product lists', () => {
  const list = (id: string, productIds: string[] = []) => ({
    id,
    name: id,
    productIds,
    createdAt: 0,
    updatedAt: 0,
  });
  const stored = async () =>
    (await chrome.storage.local.get('productLists')).productLists as ReturnType<typeof list>[];

  it('adds and removes members without repeating one', async () => {
    const products = [makeProduct('a'), makeProduct('b')];
    await chrome.storage.local.set({ products, productLists: [list('l1', ['a'])] });
    await setListMembership('l1', ['a', 'b'], true);
    expect((await stored())[0].productIds).toEqual(['a', 'b']);
    await setListMembership('l1', ['a'], false);
    expect((await stored())[0].productIds).toEqual(['b']);
  });

  it('takes no product that was deleted, but can still drop one', async () => {
    await chrome.storage.local.set({ productLists: [list('l1', ['old'])] });
    await setListMembership('l1', ['gone'], true);
    expect((await stored())[0].productIds).toEqual(['old']);
    await setListMembership('l1', ['old'], false);
    expect((await stored())[0].productIds).toEqual([]);
  });

  it('gives back the deleted list as it was stored, and adds it once', async () => {
    await chrome.storage.local.set({ products: [makeProduct('a')] });
    await chrome.storage.local.set({ productLists: [list('l1', ['a'])] });
    const removed = await removeProductList('l1');
    expect(removed).toEqual(list('l1', ['a']));
    expect(await removeProductList('l1')).toBeNull();
    await addProductList(removed!);
    await addProductList(removed!);
    expect(await stored()).toEqual([list('l1', ['a'])]);
  });

  it('puts a list back in its place', async () => {
    await chrome.storage.local.set({ productLists: [list('l1'), list('l3')] });
    await addProductList(list('l2'), 1);
    await addProductList(list('l4'));
    expect((await stored()).map((l) => l.id)).toEqual(['l1', 'l2', 'l3', 'l4']);
  });

  it('moves a list by one place and stops at the end', async () => {
    await chrome.storage.local.set({ productLists: [list('l1'), list('l2')] });
    await moveProductList('l1', 1);
    await moveProductList('l1', 1);
    expect((await stored()).map((l) => l.id)).toEqual(['l2', 'l1']);
  });
});

describe('finalizeCheckLog', () => {
  it('keeps no log of a product deleted during its check', async () => {
    await chrome.storage.local.set({ activeChecks: { gone: makeActiveCheck('gone') } });
    await finalizeCheckLog('gone', { id: 'log' } as CheckLogEntry);
    const data = await chrome.storage.local.get(null);
    expect(data[checkLogKey('gone')]).toBeUndefined();
    expect(data.activeChecks).toEqual({});
  });
});

it('puts a deleted list back without the products deleted since', async () => {
  await addProduct(makeProduct('a'));
  const list = { id: 'l', name: 'L', createdAt: 1, updatedAt: 1 };
  await addProductList({ ...list, productIds: ['a', 'gone'] });
  expect((await getProductLists())[0].productIds).toEqual(['a']);
});

describe('the check of a deleted product', () => {
  it('is no longer listed as active', async () => {
    await chrome.storage.local.set({
      products: [makeProduct('a'), makeProduct('b')],
      activeChecks: { a: makeActiveCheck('a'), b: makeActiveCheck('b') },
    });
    await removeProduct('a');
    const { activeChecks } = await chrome.storage.local.get('activeChecks');
    expect(Object.keys(activeChecks as object)).toEqual(['b']);
  });

  it('gets no log from the recovery', async () => {
    await chrome.storage.local.set({
      products: [makeProduct('a')],
      activeChecks: { a: makeActiveCheck('a'), gone: makeActiveCheck('gone') },
    });
    await recoverStaleActiveChecks();
    const data = await chrome.storage.local.get(null);
    expect(data[checkLogKey('a')]).toHaveLength(1);
    expect(data).not.toHaveProperty(checkLogKey('gone'));
    expect(data.activeChecks).toEqual({});
  });
});

describe('what a check found besides the price', () => {
  const saveAll = async (id: string, checkedAt?: number) => {
    await saveRecipe(id, { version: 1, fields: {} } as never, checkedAt);
    await saveEnrichment(id, { enrichedAt: 1 }, checkedAt);
    await saveProductMeta(id, { brand: 'X' }, checkedAt);
  };
  const savedKeys = async () =>
    Object.keys(await chrome.storage.local.get(['recipes', 'enrichment', 'productMeta']));

  it('is not saved for a deleted product', async () => {
    await saveAll('gone');
    expect(await savedKeys()).toEqual([]);
  });

  it('is not saved when the price was picked again since', async () => {
    await addProduct(makeProduct('a', { lastCheckedAt: 2 }));
    await saveAll('a', 1);
    expect(await savedKeys()).toEqual([]);
    await saveAll('a', 2);
    expect(await savedKeys()).toHaveLength(3);
  });
});

it('a new target ends the wait to report the old one', async () => {
  await addProduct(makeProduct('a', { targetPrice: 85, isTargetUnreported: true }));
  await setTargetPrice('a', 70);
  const [changed] = await getProducts();
  expect(changed).toMatchObject({ targetPrice: 70, isTargetUnreported: undefined });
  await setTargetPrice('a', undefined);
  expect((await getProducts())[0].targetPrice).toBeUndefined();
});
