import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  TrackedProduct,
  ExtensionSettings,
  ExtractionMethod,
  AcquisitionLayer,
  TriggeredBy,
} from '../shared/types';
import type { ScrapePriceResponse } from '../shared/messages';

const updateProductCalls = vi.hoisted(
  () => [] as Array<{ id: string; updates: Partial<TrackedProduct> }>
);

const settingsValue = vi.hoisted(
  () =>
    ({
      checkIntervalMin: 60,
      priceDropThresholdPct: 5,
      enableNotifications: false,
      enableStockNotifications: false,
      notifyOnOutOfStock: false,
      enableDiscountNotifications: false,
    }) satisfies ExtensionSettings
);

vi.mock('../shared/storage', async () => {
  const actual = await vi.importActual<typeof import('../shared/storage')>('../shared/storage');
  return {
    permissionBlockedLogEntry: actual.permissionBlockedLogEntry,
    updateProduct: vi.fn(async (id: string, updates: Partial<TrackedProduct>) => {
      updateProductCalls.push({ id, updates });
    }),
    getSettings: vi.fn(async () => settingsValue),
    getRecipe: vi.fn(async () => null),
    saveRecipe: vi.fn(async () => undefined),
    getLlmSettings: vi.fn(async () => ({
      llmEnabled: false,
      provider: 'openai',
      apiKey: '',
      model: 'gpt-4',
      chromeAiEnabled: false,
    })),
    saveProductMeta: vi.fn(async () => undefined),
    getEnrichment: vi.fn(async () => null),
    saveEnrichment: vi.fn(async () => undefined),
    getStoreProfile: vi.fn(async () => null),
    beginCheckLog: vi.fn(async () => undefined),
    finalizeCheckLog: vi.fn(async () => undefined),
    clearActiveCheck: vi.fn(async () => undefined),
  };
});

vi.mock('./permissions', () => ({
  hasHostPermission: vi.fn(async () => false),
}));

vi.mock('./notifier', () => ({
  notifyStockChange: vi.fn(),
  notifyPriceDrop: vi.fn(async () => undefined),
  notifyPriceAppeared: vi.fn(async () => undefined),
  notifyDiscountDetected: vi.fn(async () => undefined),
  notifyVariantStockChange: vi.fn(),
  notifyProductGone: vi.fn(),
  notifyPageChanged: vi.fn(),
}));

vi.mock('./store-profile-manager', () => ({
  maybeUpdateStoreProfile: vi.fn(async () => undefined),
  mergeTechnicalProfile: vi.fn(async () => undefined),
  ensureStoreProfile: vi.fn(async () => undefined),
}));

import { applyCheckResult, processProductCheck } from './check-orchestrator';
import { finalizeCheckLog, clearActiveCheck } from '../shared/storage';
import { hasHostPermission } from './permissions';
import type { CheckLogEntry } from '../shared/types';

function makeProduct(overrides: Partial<TrackedProduct> = {}): TrackedProduct {
  return {
    id: 'p1',
    url: 'https://example.com/item',
    title: 'Example',
    extractionMethod: 'schema_jsonld',
    originalPrice: 100,
    currentPrice: 100,
    currency: 'USD',
    priceHistory: [{ price: 100, timestamp: Date.now() - 86400000 }],
    createdAt: Date.now() - 86400000,
    lastCheckedAt: Date.now() - 3600000,
    consecutiveErrors: 0,
    consecutiveDowngrades: 0,
    status: 'active',
    ...overrides,
  };
}

function makeState(product: TrackedProduct) {
  return {
    product,
    triggeredBy: 'manual_one' as TriggeredBy,
    domain: 'example.com',
    now: Date.now(),
    recipe: null,
    allowLlmRegeneration: false,
    technicalProfile: undefined,
    domainRecipe: undefined,
    priceDelay: undefined,
    extractionParams: { url: product.url, allowLlmRegeneration: false },
    acquisitionLayer: 'network' as AcquisitionLayer,
    layersAttempted: [] as AcquisitionLayer[],
  };
}

function makeResponse(method: ExtractionMethod | null): ScrapePriceResponse {
  return {
    price: '80.00',
    currency: 'USD',
    extractionMethod: method,
    attempts: [],
    error: null,
  };
}

describe('applyCheckResult — persistence of consecutiveDowngrades', () => {
  beforeEach(() => {
    updateProductCalls.length = 0;
  });

  it('persists consecutiveDowngrades in the updateProduct payload on a downgrade', async () => {
    // Arrange — picker created product (dom_selector), then JSON-LD downgrade scenario inverted:
    // prev was schema_jsonld, network returns dom_selector → downgrade
    const product = makeProduct({
      extractionMethod: 'schema_jsonld',
      consecutiveDowngrades: 0,
    });
    const state = makeState(product);
    const response = makeResponse('dom_selector');

    // Act
    await applyCheckResult(state as unknown as Parameters<typeof applyCheckResult>[0], response);

    // Assert — the persisted payload must include the bumped counter so it survives restarts
    expect(updateProductCalls).toHaveLength(1);
    expect(updateProductCalls[0].updates).toMatchObject({ consecutiveDowngrades: 1 });
    expect(product.consecutiveDowngrades).toBe(1);
  });

  it('style-color-scenario regression: dom_selector → schema_jsonld is an upgrade, not a downgrade', async () => {
    // Arrange — picker-created product (dom_selector), next check returns schema_jsonld
    const product = makeProduct({
      extractionMethod: 'dom_selector',
      consecutiveDowngrades: 0,
      status: 'active',
    });
    const state = makeState(product);
    const response = makeResponse('schema_jsonld');

    // Act
    await applyCheckResult(state as unknown as Parameters<typeof applyCheckResult>[0], response);

    // Assert — must remain active and counter must remain 0
    expect(product.status).toBe('active');
    expect(product.consecutiveDowngrades).toBe(0);
    expect(updateProductCalls).toHaveLength(1);
    expect(updateProductCalls[0].updates).toMatchObject({
      status: 'active',
      consecutiveDowngrades: 0,
    });
  });

  it('persists reset counter on recovery from degraded', async () => {
    // Arrange — product currently degraded with high streak
    const product = makeProduct({
      extractionMethod: 'dom_selector',
      consecutiveDowngrades: 5,
      status: 'degraded',
    });
    const state = makeState(product);
    const response = makeResponse('schema_jsonld');

    // Act
    await applyCheckResult(state as unknown as Parameters<typeof applyCheckResult>[0], response);

    // Assert
    expect(product.status).toBe('active');
    expect(product.consecutiveDowngrades).toBe(0);
    expect(updateProductCalls[0].updates).toMatchObject({
      status: 'active',
      consecutiveDowngrades: 0,
    });
  });
});

describe('processProductCheck — permission gate', () => {
  beforeEach(() => {
    updateProductCalls.length = 0;
    vi.mocked(finalizeCheckLog).mockClear();
    vi.mocked(clearActiveCheck).mockClear();
    vi.mocked(hasHostPermission).mockResolvedValue(false);
  });

  it('writes a failed permission_required log, sets error state, and leaves consecutiveErrors untouched when host permission is absent', async () => {
    // Arrange — an active product whose host permission has been revoked
    const product = makeProduct({ status: 'active', consecutiveErrors: 2 });
    const ctx = {} as unknown as Parameters<typeof processProductCheck>[0];

    // Act
    const result = await processProductCheck(ctx, product, 'alarm');

    // Assert — gate short-circuits the check
    expect(result).toBeNull();

    // Coherent product state: error + sentinel message, counter not bumped
    expect(product.status).toBe('error');
    expect(product.consecutiveErrors).toBe(2);
    const stateUpdate = updateProductCalls.find((c) => c.id === product.id);
    expect(stateUpdate?.updates).toMatchObject({
      status: 'error',
      errorMessage: 'permission_required',
    });
    expect(stateUpdate?.updates).not.toHaveProperty('consecutiveErrors');

    // Exactly one visible failed log entry
    expect(vi.mocked(finalizeCheckLog)).toHaveBeenCalledTimes(1);
    const [, entry] = vi.mocked(finalizeCheckLog).mock.calls[0] as [string, CheckLogEntry];
    expect(entry).toMatchObject({
      error: 'permission_required',
      checkStatus: 'failed',
      resultPrice: null,
    });

    // Spinner cleared via finalize — no orphaned activeChecks cleanup needed
    expect(vi.mocked(clearActiveCheck)).not.toHaveBeenCalled();
  });
});
