import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TrackedProduct, CheckLogEntry } from '../shared/types';
import type { ProductObservation } from '../shared/observation';
import type { ElementSelectedMsg } from '../shared/messages';
import type { PlatformAdapter } from './platform';

const updateProductCalls = vi.hoisted(
  () => [] as Array<{ id: string; updates: Partial<TrackedProduct> }>
);
const addedProducts = vi.hoisted(() => [] as TrackedProduct[]);

vi.mock('../shared/storage', async () => {
  const actual = await vi.importActual<typeof import('../shared/storage')>('../shared/storage');
  return {
    permissionBlockedLogEntry: actual.permissionBlockedLogEntry,
    getProducts: vi.fn(async () => []),
    saveProducts: vi.fn(async () => undefined),
    addProduct: vi.fn(async (p: TrackedProduct) => {
      addedProducts.push(p);
    }),
    updateProduct: vi.fn(async (id: string, updates: Partial<TrackedProduct>) => {
      updateProductCalls.push({ id, updates });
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
    getProductLists: vi.fn(async () => []),
    updateProductList: vi.fn(async () => undefined),
    finalizeCheckLog: vi.fn(async () => undefined),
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

import { handleElementSelected } from './product-handlers';
import { finalizeCheckLog } from '../shared/storage';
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
    updateProductCalls.length = 0;
    addedProducts.length = 0;
    vi.mocked(finalizeCheckLog).mockClear();
    vi.mocked(hasHostPermission).mockReset();
  });

  it('marks a born-blocked product error and writes a visible permission_required log when host access is absent', async () => {
    // Arrange
    vi.mocked(hasHostPermission).mockResolvedValue(false);
    const msg = { observation: makeObservation() } as ElementSelectedMsg;

    // Act
    const response = await handleElementSelected(msg, makeAdapter());

    // Assert — created and marked blocked
    expect(response).toEqual({ ok: true, reason: 'created' });
    const created = addedProducts[0];
    const stateUpdate = updateProductCalls.find((c) => c.id === created.id);
    expect(stateUpdate?.updates).toMatchObject({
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
    expect(response).toEqual({ ok: true, reason: 'created' });
    const created = addedProducts[0];
    const errorUpdate = updateProductCalls.find(
      (c) => c.id === created.id && c.updates.errorMessage === 'permission_required'
    );
    expect(errorUpdate).toBeUndefined();
    expect(vi.mocked(finalizeCheckLog)).not.toHaveBeenCalled();
  });
});
