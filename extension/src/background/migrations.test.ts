import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetMockChrome, setChromeStorageSetOverride } from '../test-setup';
import { clearAllData } from '../shared/storage';
import { withStorageLock } from '../shared/storage-lock';
import type { StorageData, VariantAction } from '../shared/types';
import { migrateStorage } from './migrations';

/** What the generic variant reader saved with version 1. */
const GENERIC_ACTIONS: VariantAction[] = [
  { type: 'select', selector: 'select[name="size"]', value: '7' },
  {
    type: 'waitForMutation',
    selector:
      '[itemprop="price"], [data-price], .price, [class*="ProductPrice"], [class*="product-price"]',
    timeout: 3000,
  },
];
const WOO_ACTIONS: VariantAction[] = [
  { type: 'select', selector: '.variations select[name="attribute_size"]', value: 'm-pre-order' },
  { type: 'waitForMutation', selector: '.woocommerce-variation-price, .price', timeout: 3000 },
];

const saved = (fields: Record<string, unknown>) => ({
  id: 'p1',
  url: 'https://shop.test/p',
  title: 'Shirt',
  priceHistory: [
    { price: 120, timestamp: 1 },
    { price: 100, timestamp: 2 },
  ],
  ...fields,
});

const stored = () => chrome.storage.local.get<StorageData>(null);

async function migrated(fields: Record<string, unknown>) {
  await chrome.storage.local.set({ schemaVersion: 1, products: [saved(fields)] });
  await migrateStorage();
  return (await stored()).products[0];
}

beforeEach(() => resetMockChrome());

describe('step 1 → 2', () => {
  it('drops the WooCommerce ID "0", which stood for no choice', async () => {
    const product = await migrated({ variantId: '0', variantAttributes: { size: 'm' } });
    expect(product).toEqual(saved({ variantAttributes: { size: 'm' } }));
  });

  it('keeps a real ID', async () => {
    expect(await migrated({ variantId: '10' })).toEqual(saved({ variantId: '10' }));
  });

  it('takes the stock note off an option, but not off the value to select', async () => {
    const variantSelector = { actions: GENERIC_ACTIONS };
    expect(
      await migrated({
        variantSelector,
        variantAttributes: { color: 'Black - Discontinued Edition', size: 'M - Sold out' },
      })
    ).toEqual(
      saved({
        variantSelector,
        variantAttributes: { color: 'Black - Discontinued Edition', size: 'M' },
      })
    );
  });

  it("leaves the options that a platform's own reader saved", async () => {
    const fields = {
      variantSelector: { actions: WOO_ACTIONS },
      variantAttributes: { size: 'm-pre-order' },
    };
    expect(await migrated(fields)).toEqual(saved(fields));
  });

  it('drops the fields that nothing reads', async () => {
    expect(
      await migrated({
        selectorSource: 'user_picked',
        parentProductUrl: 'https://shop.test/p',
        variantStock: { 'size=M': 'out_of_stock' },
        variantStockHistory: [{ variantKey: 'size=M', status: 'out_of_stock', timestamp: 1 }],
        recipeGeneratedAt: 1,
      })
    ).toEqual(saved({}));
  });
});

describe('step 3 → 4', () => {
  it.each([
    ['Failed to fetch', 'fetch_failed'],
    ['Price element not found', 'no_price_found'],
    ['captcha_blocked', 'captcha_blocked'],
    ['no_price_found', 'no_price_found'],
    ['permission_required', 'permission_required'],
  ])('a product whose checks stopped with "%s" gets the reason %s', async (before, after) => {
    const failed = { status: 'error', consecutiveErrors: 5 };
    await chrome.storage.local.set({
      schemaVersion: 3,
      products: [saved({ ...failed, errorMessage: before })],
    });
    await migrateStorage();
    expect((await stored()).products).toEqual([saved({ ...failed, errorMessage: after })]);
  });
});

describe('migrateStorage', () => {
  const old = { schemaVersion: 1, products: [saved({ variantId: '0' })] };

  it('writes the data and the version together, and only once', async () => {
    await chrome.storage.local.set(old);
    const writes: string[][] = [];
    setChromeStorageSetOverride((items) => void writes.push(Object.keys(items).sort()));
    await migrateStorage();
    await migrateStorage();
    expect(writes).toEqual([['products', 'schemaVersion']]);
  });

  it('leaves everything as it was when the write fails, and works the next time', async () => {
    await chrome.storage.local.set({ ...old, storeProfiles: { 'shop.test': {} } });
    const before = structuredClone(await stored());
    setChromeStorageSetOverride(() => {
      throw new Error('QUOTA_BYTES quota exceeded');
    });
    await expect(migrateStorage()).rejects.toThrow('QUOTA_BYTES');
    expect(await stored()).toEqual(before);

    setChromeStorageSetOverride(undefined);
    await migrateStorage();
    expect((await stored()).products).toEqual([saved({})]);
  });

  it('only notes the version on a fresh install', async () => {
    await migrateStorage();
    expect(await stored()).toEqual({ schemaVersion: 4 });
  });

  it('leaves data of a later version alone', async () => {
    const later = { ...old, schemaVersion: 99 };
    await chrome.storage.local.set(later);
    await migrateStorage();
    expect(await stored()).toEqual(later);
  });

  it('waits for a write in progress', async () => {
    await chrome.storage.local.set(old);
    let finish!: () => void;
    const write = withStorageLock(() => new Promise<void>((resolve) => (finish = resolve)));
    const migration = migrateStorage();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect((await stored()).schemaVersion).toBe(1);
    finish();
    await Promise.all([write, migration]);
    expect((await stored()).schemaVersion).toBe(4);
  });

  it('knows the version after the user deletes everything', async () => {
    await chrome.storage.local.set({ ...old, schemaVersion: 4, 'checkLog:p1': [] });
    await clearAllData();
    expect(await stored()).toEqual({ schemaVersion: 4 });
  });
});

describe('step 2 → 3', () => {
  const llm = (fields: Record<string, unknown>) => ({
    llmEnabled: true,
    apiKey: 'sk',
    model: '',
    ...fields,
  });
  const spend = { month: '2026-12', cents: 8 };

  async function converted(data: Record<string, unknown>) {
    await chrome.storage.local.set({ schemaVersion: 2, ...data });
    await migrateStorage();
    return stored();
  }

  it('clears the model, which OpenAI shuts down, and keeps the rest', async () => {
    const data = await converted({ llmSettings: llm({ model: 'offered-by-version-2' }) });
    expect(data.llmSettings).toEqual(llm({}));
  });

  it('turns the budget into tokens', async () => {
    const data = await converted({ llmSettings: llm({ monthlyBudgetCents: 16 }) });
    expect(data.llmSettings).toEqual(llm({ monthlyTokenLimit: 100_000 }));
  });

  it('keeps a limit for the smallest budget', async () => {
    const data = await converted({ llmSettings: llm({ monthlyBudgetCents: 1 }) });
    expect(data.llmSettings?.monthlyTokenLimit).toBe(6250);
  });

  it('turns what was spent into tokens and drops the old key', async () => {
    const data = await converted({ llmSettings: llm({}), llmSpendCents: spend });
    expect(data).toEqual({
      schemaVersion: 4,
      llmSettings: llm({}),
      llmTokenUsage: { month: '2026-12', tokens: 50_000 },
    });
  });

  it.each([{ monthlyBudgetCents: 0 }, {}])('keeps %o as no limit', async (budget) => {
    const data = await converted({ llmSettings: llm(budget) });
    expect(data.llmSettings).toEqual(llm({}));
  });

  it('succeeds when only the removal of the old key fails', async () => {
    await chrome.storage.local.set({ schemaVersion: 2, llmSpendCents: spend });
    const remove = vi.spyOn(chrome.storage.local, 'remove').mockRejectedValue(new Error('busy'));
    await migrateStorage();
    remove.mockRestore();
    expect(await stored()).toMatchObject({ schemaVersion: 4, llmTokenUsage: { tokens: 50_000 } });
  });

  it('keeps the old keys when the write fails', async () => {
    const old = {
      schemaVersion: 2,
      llmSettings: llm({ monthlyBudgetCents: 16 }),
      llmSpendCents: spend,
    };
    await chrome.storage.local.set(old);
    setChromeStorageSetOverride(() => {
      throw new Error('QUOTA_BYTES quota exceeded');
    });
    await expect(migrateStorage()).rejects.toThrow('QUOTA_BYTES');
    expect(await stored()).toEqual(old);
  });
});
