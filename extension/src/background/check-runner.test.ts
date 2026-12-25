import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TrackedProduct } from '../shared/types';
import type { PlatformAdapter } from './platform';

const saved = vi.hoisted(() => [] as TrackedProduct[]);
const productsValue = vi.hoisted(() => ({ current: [] as TrackedProduct[] }));
const permittedUrls = vi.hoisted(() => new Set<string>());

vi.mock('../shared/storage', () => ({
  getProducts: vi.fn(async () => productsValue.current),
  getSettings: vi.fn(async () => ({ tabScrapeBudget: 'balanced' })),
  getStoreProfile: vi.fn(async () => null),
  changeProduct: vi.fn(async (id: string, change: (stored: TrackedProduct) => TrackedProduct) => {
    const stored = productsValue.current.find((p) => p.id === id);
    if (!stored) return null;
    const product = change(stored);
    saved.push(product);
    return product;
  }),
}));

vi.mock('./permissions', () => ({
  hasHostPermission: vi.fn(async (url: string) => permittedUrls.has(url)),
}));

vi.mock('./recover-orphans', () => ({
  recoverOrphans: vi.fn(async () => ({ staleActiveChecksCleared: 0, staleTabRowsCleared: 0 })),
}));

// Mock the run lock so the batch re-check is observable but inert (its task body
// never executes). withCheckRunLock is the entry point checkAllPrices funnels through.
vi.mock('./check-lock', () => ({
  withCheckRunLock: vi.fn(async () => undefined),
}));

vi.mock('./check-orchestrator', () => ({ processProductCheck: vi.fn(async () => null) }));

import { checkAllPrices, orderForRun, resumePermittedProducts } from './check-runner';
import { withCheckRunLock } from './check-lock';
import { processProductCheck } from './check-orchestrator';
import { hasHostPermission } from './permissions';

function makeBlocked(overrides: Partial<TrackedProduct> = {}): TrackedProduct {
  return {
    id: 'p1',
    url: 'https://example.com/item',
    title: 'Example',
    extractionMethod: 'schema_jsonld',
    originalPrice: 100,
    currentPrice: 100,
    currency: 'USD',
    priceHistory: [],
    createdAt: Date.now(),
    lastCheckedAt: Date.now(),
    consecutiveErrors: 0,
    consecutiveDowngrades: 0,
    status: 'error',
    errorMessage: 'permission_required',
    ...overrides,
  };
}

const adapter = {} as PlatformAdapter;

describe('orderForRun', () => {
  const limits = { regular: 1, variant: 1 };
  const actions = [{ type: 'click' as const, selector: '#m' }];
  const product = (id: string, lastCheckedAt: number, extra: Partial<TrackedProduct> = {}) =>
    makeBlocked({ id, lastCheckedAt, ...extra });
  const order = (...products: TrackedProduct[]) => orderForRun(products, limits).map((p) => p.id);

  it('checks the products first that have waited longest', () => {
    expect(order(product('new', 2), product('old', 1))).toEqual(['old', 'new']);
  });

  it('moves up as many products that still need a tab as each limit allows', () => {
    const deferred = { isTabCheckDeferred: true };
    const clicks = { variantSelector: { actions } };
    expect(
      order(
        product('plain', 1),
        product('variant 1', 2, { ...deferred, ...clicks }),
        product('variant 2', 3, { ...deferred, ...clicks }),
        product('regular 1', 4, deferred),
        product('regular 2', 5, deferred)
      )
    ).toEqual(['variant 1', 'regular 1', 'plain', 'variant 2', 'regular 2']);
  });
});

describe('checkAllPrices', () => {
  const idsOf = async (triggeredBy: 'alarm' | 'manual_all') => {
    vi.mocked(processProductCheck).mockClear();
    vi.mocked(withCheckRunLock).mockImplementationOnce(async (_, run) => void (await run()));
    const context = {
      openScrapeContext: async () => {},
      closeScrapeContext: async () => {},
    } as unknown as PlatformAdapter;
    await checkAllPrices(context, triggeredBy);
    return vi.mocked(processProductCheck).mock.calls.map(([, { id }]) => id);
  };

  it('includes the products whose checks stopped only when the user asks for it', async () => {
    productsValue.current = [
      makeBlocked({ id: 'active', status: 'active', errorMessage: undefined }),
      makeBlocked({ id: 'stopped', errorMessage: 'fetch_failed' }),
      makeBlocked({ id: 'paused', errorMessage: 'fetch_failed', pausedReason: 'user' }),
      makeBlocked({ id: 'blocked' }),
    ];
    expect(await idsOf('alarm')).toEqual(['active']);
    expect(await idsOf('manual_all')).toEqual(['active', 'stopped']);
  });
});

describe('resumePermittedProducts', () => {
  beforeEach(() => {
    saved.length = 0;
    permittedUrls.clear();
    vi.mocked(withCheckRunLock).mockClear();
  });

  it('resumes only the blocked product whose host access is now present and re-checks once', async () => {
    // Arrange — two blocked products, only p1 is now permitted
    productsValue.current = [
      makeBlocked({ id: 'p1', url: 'https://a.com/x' }),
      makeBlocked({ id: 'p2', url: 'https://b.com/y' }),
    ];
    permittedUrls.add('https://a.com/x');

    // Act
    await resumePermittedProducts(adapter);

    // Assert — only p1 flips to active with cleared error and reset counter
    expect(saved).toEqual([
      {
        ...productsValue.current[0],
        status: 'active',
        pausedReason: undefined,
        errorMessage: undefined,
        consecutiveErrors: 0,
      },
    ]);

    // Batch re-check triggered exactly once, queued behind any in-flight run
    expect(vi.mocked(withCheckRunLock)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(withCheckRunLock).mock.calls[0][2]).toBe('wait-if-busy');
  });

  it('checks only the products that were waiting for the access', async () => {
    productsValue.current = [
      makeBlocked({ id: 'other', status: 'active', errorMessage: undefined }),
      makeBlocked({ id: 'stopped', errorMessage: 'fetch_failed' }),
      makeBlocked({ id: 'waiting' }),
    ];
    permittedUrls.add('https://example.com/item');
    vi.mocked(processProductCheck).mockClear();
    vi.mocked(withCheckRunLock).mockImplementationOnce(async (_, run) => {
      productsValue.current = [...productsValue.current.slice(0, 2), saved.at(-1)!];
      await run();
    });
    await resumePermittedProducts({
      openScrapeContext: async () => {},
      closeScrapeContext: async () => {},
    } as unknown as PlatformAdapter);
    const checked = vi.mocked(processProductCheck).mock.calls.map(([, { id }]) => id);
    expect(checked).toEqual(['waiting']);
  });

  it('does not trigger a re-check when no blocked product is now permitted', async () => {
    // Arrange — one blocked product, still no access
    productsValue.current = [makeBlocked({ id: 'p1', url: 'https://a.com/x' })];

    // Act
    await resumePermittedProducts(adapter);

    // Assert
    expect(saved).toHaveLength(0);
    expect(vi.mocked(withCheckRunLock)).not.toHaveBeenCalled();
  });

  it('resumes a blocked product carrying a stale non-zero consecutiveErrors and resets it', async () => {
    // Arrange — blocked product that had failed extraction before losing access
    productsValue.current = [
      makeBlocked({ id: 'p1', url: 'https://a.com/x', consecutiveErrors: 3 }),
    ];
    permittedUrls.add('https://a.com/x');

    // Act
    await resumePermittedProducts(adapter);

    // Assert — resumed and counter reset to 0
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ status: 'active', consecutiveErrors: 0 });
    expect(vi.mocked(withCheckRunLock)).toHaveBeenCalledTimes(1);
  });

  it('preserves pausedReason for a user-paused blocked product on grant', async () => {
    // Arrange — user-paused AND permission-blocked
    productsValue.current = [
      makeBlocked({ id: 'p1', url: 'https://a.com/x', pausedReason: 'user' }),
    ];
    permittedUrls.add('https://a.com/x');

    // Act
    await resumePermittedProducts(adapter);

    // Assert — status recovers and error clears, but it stays paused
    expect(saved).toEqual([
      {
        ...productsValue.current[0],
        status: 'active',
        pausedReason: 'user',
        errorMessage: undefined,
        consecutiveErrors: 0,
      },
    ]);
  });

  it('keeps what the user did while the access was looked up', async () => {
    const blocked = makeBlocked({ id: 'p1' });
    productsValue.current = [blocked, makeBlocked({ id: 'gone' })];
    vi.mocked(hasHostPermission).mockImplementation(async () => {
      productsValue.current = [{ ...blocked, pausedReason: 'user', targetPrice: 50 }];
      return true;
    });
    await resumePermittedProducts(adapter);
    expect(saved).toMatchObject([{ id: 'p1', pausedReason: 'user', targetPrice: 50 }]);
  });

  it('changes nothing in a product that was picked again and is no longer blocked', async () => {
    const blocked = makeBlocked({ id: 'p1' });
    productsValue.current = [blocked];
    const picked = { ...blocked, errorMessage: undefined, consecutiveErrors: 2 };
    vi.mocked(hasHostPermission).mockImplementation(async () => {
      productsValue.current = [picked];
      return true;
    });
    await resumePermittedProducts(adapter);
    expect(saved).toEqual([picked]);
  });
});
