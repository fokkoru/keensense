import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExtensionSettings, TrackedProduct } from '../shared/types';
import type { ScrapePriceResponse } from '../shared/messages';
import { openFromNotification } from './background-core';
import { applyCheckResult } from './check-orchestrator';
import { clearBadge, incrementBadge } from './notifier';
import { getProducts } from '../shared/storage';
import { resetMockChrome } from '../test-setup';

const product: TrackedProduct = {
  id: 'p1',
  url: 'https://shop.example/p1',
  title: 'Lamp',
  extractionMethod: 'schema_jsonld',
  originalPrice: 100,
  currentPrice: 100,
  currency: '$',
  priceHistory: [{ price: 100, timestamp: 1 }],
  createdAt: 1,
  lastCheckedAt: 1,
  consecutiveErrors: 0,
  consecutiveDowngrades: 0,
  status: 'active',
  currentStock: 'in_stock',
};

let created: string[];
let badge: string;

beforeEach(() => {
  resetMockChrome();
  created = [];
  vi.stubGlobal('chrome', {
    ...chrome,
    runtime: { ...chrome.runtime, getURL: (path: string) => path },
    notifications: { create: (_id: string, o: { title: string }) => created.push(o.title) },
    action: {
      getBadgeText: async () => badge,
      setBadgeText: ({ text }: { text: string }) => (badge = text),
      setBadgeBackgroundColor: () => {},
    },
  });
  clearBadge();
});

async function check(
  response: Partial<ScrapePriceResponse>,
  settings: Partial<ExtensionSettings> = {},
  overrides: Partial<TrackedProduct> = {},
  /** What the user changed while the page was loading; null for a deleted product. */
  meanwhile: Partial<TrackedProduct> | null = {}
) {
  const draft = { ...structuredClone(product), ...overrides };
  const products = meanwhile ? [{ ...draft, ...meanwhile }] : [];
  await chrome.storage.local.set({ products, settings });
  const state = { product: draft, domain: 'shop.example', now: Date.now() };
  await applyCheckResult(
    { ...state, allowLlmRegeneration: false } as Parameters<typeof applyCheckResult>[0],
    {
      price: '80.00',
      currency: '$',
      extractionMethod: 'schema_jsonld',
      attempts: [],
      error: null,
      ...response,
    } as ScrapePriceResponse
  );
}

describe('notifications after a check', () => {
  it('sends one message when a drop also brings a list price', async () => {
    await check({ listPrice: '120.00' });
    expect(created).toEqual(['Price dropped to $80.00']);
  });

  it('says that the target is reached', async () => {
    await check({}, {}, { targetPrice: 85 });
    expect(created).toEqual(['Target reached: $80.00']);
  });

  it('names the option that is tracked', async () => {
    const create = vi.spyOn(chrome.notifications, 'create');
    await check({}, {}, { variantAttributes: { color: 'Red', size: 'M' } });
    expect(create.mock.calls[0]).toMatchObject([
      {},
      { message: expect.stringMatching(/^Lamp, Red, M\n/) },
    ]);
  });

  it('says nothing about a price above the target', async () => {
    await check({ listPrice: '120.00' }, {}, { targetPrice: 70 });
    expect(created).toEqual([]);
  });

  it('counts the drop on the badge during quiet hours', async () => {
    vi.useFakeTimers({ now: new Date(2026, 0, 1, 23), toFake: ['Date'] });
    await check({}, { quietHoursEnabled: true, quietHoursStart: '22:00', quietHoursEnd: '08:00' });
    vi.useRealTimers();
    expect(created).toEqual([]);
    expect(badge).toBe('1');
  });

  it('counts on from the number that an earlier run left on the badge', async () => {
    badge = '2';
    await incrementBadge();
    expect(badge).toBe('3');
  });

  it('says once that the target was reached while the product was sold out', async () => {
    const off = { backInStockNotifications: false };
    await check({}, off, { targetPrice: 85, currentStock: 'out_of_stock' });
    expect(created).toEqual([]);
    const [cheaper] = await getProducts();
    await check({ availability: 'InStock' }, off, cheaper);
    expect(created).toEqual(['Target reached: $80.00']);
    const [reported] = await getProducts();
    await check({ availability: 'OutOfStock' }, off, reported);
    const [soldOut] = await getProducts();
    await check({ availability: 'InStock' }, off, soldOut);
    expect(created).toHaveLength(1);
  });

  it('keeps the result of a check whose message could not be shown', async () => {
    chrome.notifications.create = () => Promise.reject(new Error('disabled'));
    await check({});
    expect(await getProducts()).toMatchObject([{ currentPrice: 80, consecutiveErrors: 0 }]);
  });

  it('drops the result when the user picked the price again meanwhile', async () => {
    await check({}, {}, {}, { currentPrice: 90, lastCheckedAt: 2 });
    expect(await getProducts()).toMatchObject([{ currentPrice: 90 }]);
    expect(created).toEqual([]);
  });

  it('keeps what the user did while the page was loading', async () => {
    await check({}, {}, {}, { pausedReason: 'user', targetPrice: 70, priceHistory: [] });
    const [saved] = await getProducts();
    expect(saved).toMatchObject({ pausedReason: 'user', targetPrice: 70, currentPrice: 80 });
    expect(saved.priceHistory).toHaveLength(1);
    expect(created).toEqual([]);
  });

  it('says nothing about a product that was deleted meanwhile', async () => {
    await check({}, {}, {}, null);
    expect(created).toEqual([]);
    expect(await getProducts()).toEqual([]);
  });

  it('sends nothing about stock when notifications are off', async () => {
    await check(
      { price: '100.00', availability: 'InStock' },
      { enableNotifications: false },
      { currentStock: 'out_of_stock' }
    );
    expect(created).toEqual([]);
  });
});

describe('a click on a notification', () => {
  it.each([
    ['drop-p1', 'https://shop.example/p1'],
    ['gone-p1', 'dashboard.html#products?id=p1'],
  ])('%s opens %s', async (notificationId, url) => {
    await chrome.storage.local.set({ products: [product] });
    const create = vi.fn();
    vi.stubGlobal('chrome', { ...chrome, tabs: { create } });
    await openFromNotification(notificationId);
    expect(create).toHaveBeenCalledWith({ url });
  });
});
