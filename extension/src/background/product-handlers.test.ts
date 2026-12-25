import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TrackedProduct, CheckLogEntry } from '../shared/types';
import type { ProductObservation } from '../shared/observation';
import type { ElementSelectedMsg, TrackAvailabilityMsg } from '../shared/messages';
import type { PlatformAdapter } from './platform';

const addedProducts = vi.hoisted(() => [] as TrackedProduct[]);

vi.mock('../shared/storage', async () => {
  const actual = await vi.importActual<typeof import('../shared/storage')>('../shared/storage');
  return {
    permissionBlockedLogEntry: actual.permissionBlockedLogEntry,
    changeProducts: vi.fn(async (change: (products: TrackedProduct[]) => unknown) =>
      change(addedProducts)
    ),
    updateProduct: vi.fn(),
    changeProduct: vi.fn(async (id: string, change: (stored: TrackedProduct) => TrackedProduct) => {
      const index = addedProducts.findIndex((p) => p.id === id);
      if (index === -1) return null;
      return (addedProducts[index] = change(addedProducts[index]));
    }),
    getStoreProfile: vi.fn(async () => null),
    setStoreAnalysisPending: vi.fn(async () => undefined),
    getLlmSettings: vi.fn(async () => ({
      llmEnabled: false,
      provider: 'openai',
      apiKey: '',
      model: 'some-model',
      chromeAiEnabled: false,
    })),
    saveEnrichment: vi.fn(async () => undefined),
    finalizeCheckLog: vi.fn(async () => undefined),
    removeRecipe: vi.fn(async () => undefined),
  };
});

vi.mock('./permissions', () => ({
  hasHostPermission: vi.fn(async () => false),
}));

vi.mock('./store-profile-manager', () => ({
  ensureStoreProfile: vi.fn(async () => undefined),
  maybeUpdateStoreProfile: vi.fn(async () => undefined),
  mergeTechnicalProfile: vi.fn(async () => undefined),
}));

vi.mock('./store-analysis', () => ({
  runStoreAnalysis: vi.fn(async () => undefined),
}));

vi.mock('./html-cache', () => ({
  cacheHtml: vi.fn(),
  getCachedHtml: vi.fn(() => undefined),
}));

import { handleElementSelected, handleTrackAvailability } from './product-handlers';
import { finalizeCheckLog, removeRecipe } from '../shared/storage';
import { hasHostPermission } from './permissions';

function makeObservation(overrides: Partial<ProductObservation> = {}): ProductObservation {
  return {
    url: 'https://shop.example.com/launch/shoe',
    title: 'Air Max',
    price: { text: '$120.00', currency: '$', selector: '.price', method: 'dom_selector' },
    variant: { id: null, attributes: {}, actions: [], familyId: null, selectedAvailable: null },
    availability: { text: null, selector: null, classified: null },
    platform: null,
    detectedSignals: {
      locale: { pageLocale: null, ogLocale: null, browserLanguage: null, hreflangCount: 0 },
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
    },
    meta: null,
    enrichment: null,
    ...overrides,
  };
}

function makeAdapter(): PlatformAdapter {
  return {
    openScrapeContext: vi.fn(async () => undefined),
    closeScrapeContext: vi.fn(async () => undefined),
    scrapePrice: vi.fn(async () => ({
      price: null,
      currency: null,
      extractionMethod: null,
      attempts: [],
      error: null,
    })),
    enrichProduct: vi.fn(async () => null),
  } as unknown as PlatformAdapter;
}

describe('handleElementSelected — permission marking at creation', () => {
  beforeEach(() => {
    addedProducts.length = 0;
    vi.mocked(finalizeCheckLog).mockClear();
    vi.mocked(removeRecipe).mockClear();
    vi.mocked(hasHostPermission).mockReset();
  });

  it('marks a born-blocked product error and writes a visible permission_required log when host access is absent', async () => {
    // Arrange
    vi.mocked(hasHostPermission).mockResolvedValue(false);
    const msg = { observation: makeObservation() } as ElementSelectedMsg;

    // Act
    const response = await handleElementSelected(msg, makeAdapter());

    // Assert — created and marked blocked
    expect(response).toEqual({ ok: true, reason: 'created', isBlocked: true });
    expect(addedProducts[0]).toMatchObject({
      status: 'error',
      errorMessage: 'permission_required',
    });

    // Exactly one visible failed log entry written at creation time
    expect(vi.mocked(finalizeCheckLog)).toHaveBeenCalledTimes(1);
    const [, entry] = vi.mocked(finalizeCheckLog).mock.calls[0] as [string, CheckLogEntry];
    expect(entry).toMatchObject({ error: 'permission_required', checkStatus: 'failed' });
  });

  it('does not mark error or write a log when host access is already granted', async () => {
    // Arrange
    vi.mocked(hasHostPermission).mockResolvedValue(true);
    const msg = { observation: makeObservation() } as ElementSelectedMsg;

    // Act
    const response = await handleElementSelected(msg, makeAdapter());

    // Assert — created without a permission-blocked state or log
    expect(response).toEqual({ ok: true, reason: 'created', isBlocked: false });
    expect(addedProducts[0].errorMessage).toBeUndefined();
    expect(vi.mocked(finalizeCheckLog)).not.toHaveBeenCalled();
  });

  it('keeps a pause that the user made while the access was looked up', async () => {
    vi.mocked(hasHostPermission).mockResolvedValue(true);
    const msg = { observation: makeObservation() } as ElementSelectedMsg;
    await handleElementSelected(msg, makeAdapter());
    vi.mocked(hasHostPermission).mockImplementation(async () => {
      addedProducts[0] = { ...addedProducts[0], pausedReason: 'user' };
      return false;
    });
    const response = await handleElementSelected(msg, makeAdapter());
    expect(response).toMatchObject({ ok: true, reason: 'updated', isBlocked: true });
    expect(addedProducts[0]).toMatchObject({ status: 'error', pausedReason: 'user' });
  });

  it('forgets the recipe of the price that the user picked anew', async () => {
    vi.mocked(hasHostPermission).mockResolvedValue(true);
    const msg = { observation: makeObservation() } as ElementSelectedMsg;
    await handleElementSelected(msg, makeAdapter());
    expect(removeRecipe).not.toHaveBeenCalled();
    msg.observation.price.method = 'schema_jsonld';
    await handleElementSelected(msg, makeAdapter());
    expect(removeRecipe).toHaveBeenCalledWith(addedProducts[0].id);
  });

  it('tells that the checks of a product tracked for its stock are blocked', async () => {
    vi.mocked(hasHostPermission).mockResolvedValue(false);
    const msg = { observation: makeObservation() } as TrackAvailabilityMsg;
    const response = await handleTrackAvailability(msg, makeAdapter());
    expect(response).toEqual({ ok: true, reason: 'created', isBlocked: true });
  });
});
