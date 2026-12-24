import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TrackedProduct } from '../shared/types';
import type { PlatformAdapter } from './platform';

const updateProductCalls = vi.hoisted(
  () => [] as Array<{ id: string; updates: Partial<TrackedProduct> }>
);
const productsValue = vi.hoisted(() => ({ current: [] as TrackedProduct[] }));
const permittedUrls = vi.hoisted(() => new Set<string>());

vi.mock('../shared/storage', () => ({
  getProducts: vi.fn(async () => productsValue.current),
  getSettings: vi.fn(async () => ({ tabScrapeBudget: 'balanced' })),
  getStoreProfile: vi.fn(async () => null),
  updateProduct: vi.fn(async (id: string, updates: Partial<TrackedProduct>) => {
    updateProductCalls.push({ id, updates });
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

import { orderForRun, resumePermittedProducts } from './check-runner';
import { withCheckRunLock } from './check-lock';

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

describe('resumePermittedProducts', () => {
  beforeEach(() => {
    updateProductCalls.length = 0;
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
    expect(updateProductCalls).toHaveLength(1);
    expect(updateProductCalls[0]).toEqual({
      id: 'p1',
      updates: {
        status: 'active',
        pausedReason: undefined,
        errorMessage: undefined,
        consecutiveErrors: 0,
      },
    });

    // Batch re-check triggered exactly once, queued behind any in-flight run
    expect(vi.mocked(withCheckRunLock)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(withCheckRunLock).mock.calls[0][2]).toBe('wait-if-busy');
  });

  it('does not trigger a re-check when no blocked product is now permitted', async () => {
    // Arrange — one blocked product, still no access
    productsValue.current = [makeBlocked({ id: 'p1', url: 'https://a.com/x' })];

    // Act
    await resumePermittedProducts(adapter);

    // Assert
    expect(updateProductCalls).toHaveLength(0);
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
    expect(updateProductCalls).toHaveLength(1);
    expect(updateProductCalls[0].updates).toMatchObject({ status: 'active', consecutiveErrors: 0 });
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
    expect(updateProductCalls).toHaveLength(1);
    expect(updateProductCalls[0].updates).toEqual({
      status: 'active',
      pausedReason: 'user',
      errorMessage: undefined,
      consecutiveErrors: 0,
    });
  });
});
