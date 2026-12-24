import { afterEach, describe, it, expect, beforeEach, vi } from 'vitest';
import {
  addProduct,
  removeProduct,
  updateProduct,
  getProducts,
  clearActiveCheck,
  checkLogKey,
  getCatalogSnapshot,
  getLlmSettings,
  getLlmTokensUsed,
  recordLlmTokens,
  updateLlmSettings,
  DEFAULT_LLM_SETTINGS,
} from './storage';
import { MSG } from './messages';
import type { TrackedProduct, ActiveCheckEntry, CheckLogEntry } from './types';
import { STALE_CHECKING_UI_MS } from '../domain/constants';
import { resetMockChrome } from '../test-setup';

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
