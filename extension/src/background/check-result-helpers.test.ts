import { describe, it, expect } from 'vitest';
import type { TrackedProduct, ExtensionSettings, StockStatus } from '../shared/types';
import type { ScrapePriceResponse } from '../shared/messages';
import {
  applyRecipeOutcome,
  applyPriceObservation,
  applyStockObservation,
  type NotificationIntent,
} from './check-orchestrator';

function makeProduct(overrides: Partial<TrackedProduct> = {}): TrackedProduct {
  return {
    id: 'p1',
    url: 'https://example.com/item',
    title: 'Example Product',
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

function makeSettings(overrides: Partial<ExtensionSettings> = {}): ExtensionSettings {
  return {
    checkIntervalMin: 60,
    priceDropThresholdPct: 5,
    enableNotifications: true,
    enableStockNotifications: true,
    notifyOnOutOfStock: false,
    enableDiscountNotifications: true,
    ...overrides,
  };
}

function makeResponse(overrides: Partial<ScrapePriceResponse> = {}): ScrapePriceResponse {
  return {
    price: '80.00',
    currency: 'USD',
    extractionMethod: 'schema_jsonld',
    attempts: [],
    error: null,
    ...overrides,
  };
}

function makePrevSnapshot(
  overrides: Partial<{
    price: number | null;
    stock: StockStatus;
    extractionMethod: TrackedProduct['extractionMethod'];
    variantStock: Record<string, StockStatus>;
  }> = {}
) {
  return {
    price: 100 as number | null,
    stock: 'unknown' as StockStatus,
    extractionMethod: 'schema_jsonld' as TrackedProduct['extractionMethod'],
    variantStock: {} as Record<string, StockStatus>,
    ...overrides,
  };
}

// --- applyRecipeOutcome ---

describe('applyRecipeOutcome', () => {
  it('stamps recipe fields when new recipe present', () => {
    // Arrange
    const draft = makeProduct();
    const response = makeResponse({
      newRecipe: { version: 1, fields: { currentPrice: { steps: [{ op: 'readText' }] } } },
    });
    const now = Date.now();

    // Act
    applyRecipeOutcome(draft, response, false, now);

    // Assert
    expect(draft.recipeGeneratedAt).toBe(now);
    expect(draft.lastRegenAttemptAt).toBe(now);
    expect(draft.extractionMethod).toBe('recipe');
  });

  it('stamps lastRegenAttemptAt when LLM regeneration attempted', () => {
    // Arrange
    const draft = makeProduct();
    const response = makeResponse();
    const now = Date.now();

    // Act
    applyRecipeOutcome(draft, response, true, now);

    // Assert
    expect(draft.lastRegenAttemptAt).toBe(now);
    expect(draft.recipeGeneratedAt).toBeUndefined();
  });

  it('does nothing when no recipe and no regeneration', () => {
    // Arrange
    const draft = makeProduct();
    const response = makeResponse();
    const now = Date.now();
    const before = { ...draft };

    // Act
    applyRecipeOutcome(draft, response, false, now);

    // Assert
    expect(draft.recipeGeneratedAt).toBe(before.recipeGeneratedAt);
    expect(draft.lastRegenAttemptAt).toBe(before.lastRegenAttemptAt);
  });
});

// --- applyPriceObservation ---

describe('applyPriceObservation', () => {
  it('pushes price_drop intent for significant price drop', () => {
    // Arrange
    const draft = makeProduct({ currentPrice: 100, originalPrice: 100 });
    const prev = makePrevSnapshot({ price: 100 });
    const settings = makeSettings({ priceDropThresholdPct: 5 });
    const intents: NotificationIntent[] = [];
    const response = makeResponse({ price: '80.00' });

    // Act
    const result = applyPriceObservation(prev, draft, response, settings, intents);

    // Assert
    expect(result).toBe(80);
    expect(draft.currentPrice).toBe(80);
    expect(intents).toHaveLength(1);
    expect(intents[0]).toMatchObject({ type: 'price_drop', oldPrice: 100, newPrice: 80 });
  });

  it('pushes price_appeared intent for first price', () => {
    // Arrange
    const draft = makeProduct({ originalPrice: null, currentPrice: null });
    const prev = makePrevSnapshot({ price: null });
    const settings = makeSettings();
    const intents: NotificationIntent[] = [];
    const response = makeResponse({ price: '50.00' });

    // Act
    const result = applyPriceObservation(prev, draft, response, settings, intents);

    // Assert
    expect(result).toBe(50);
    expect(draft.originalPrice).toBe(50);
    expect(intents).toHaveLength(1);
    expect(intents[0]).toMatchObject({ type: 'price_appeared' });
  });

  it('pushes product_gone intent on page_not_found', () => {
    // Arrange
    const draft = makeProduct();
    const prev = makePrevSnapshot();
    const settings = makeSettings();
    const intents: NotificationIntent[] = [];
    const response = makeResponse({ price: null, error: 'http_404' });

    // Act
    const result = applyPriceObservation(prev, draft, response, settings, intents);

    // Assert
    expect(result).toBeNull();
    expect(draft.pausedReason).toBe('page_not_found');
    expect(intents).toHaveLength(1);
    expect(intents[0]).toMatchObject({ type: 'product_gone' });
  });

  it('transitions to error status on reaching error threshold', () => {
    // Arrange
    const draft = makeProduct({ consecutiveErrors: 4 });
    const prev = makePrevSnapshot();
    const settings = makeSettings();
    const intents: NotificationIntent[] = [];
    const response = makeResponse({
      price: null,
      currency: null,
      extractionMethod: null,
      error: 'Network error',
    });

    // Act
    applyPriceObservation(prev, draft, response, settings, intents);

    // Assert
    expect(draft.consecutiveErrors).toBe(5);
    expect(draft.status).toBe('error');
    expect(intents).toHaveLength(0);
  });

  it('does not push intent when notifications disabled', () => {
    // Arrange
    const draft = makeProduct({ currentPrice: 100, originalPrice: 100 });
    const prev = makePrevSnapshot({ price: 100 });
    const settings = makeSettings({ enableNotifications: false });
    const intents: NotificationIntent[] = [];
    const response = makeResponse({ price: '80.00' });

    // Act
    applyPriceObservation(prev, draft, response, settings, intents);

    // Assert
    expect(intents).toHaveLength(0);
  });

  it('single downgrade does not flip status; bumps streak counter', () => {
    // Arrange: prev had schema_jsonld, response uses dom_selector (downgrade)
    const draft = makeProduct({
      extractionMethod: 'schema_jsonld',
      consecutiveDowngrades: 0,
    });
    const prev = makePrevSnapshot({ price: 100, extractionMethod: 'schema_jsonld' });
    const settings = makeSettings();
    const intents: NotificationIntent[] = [];
    const response = makeResponse({ price: '80.00', extractionMethod: 'dom_selector' });

    // Act
    applyPriceObservation(prev, draft, response, settings, intents);

    // Assert — single downgrade is below threshold, status stays active, streak bumped
    expect(draft.status).toBe('active');
    expect(draft.consecutiveDowngrades).toBe(1);
  });

  it('three consecutive downgrades flip status to degraded', () => {
    // Arrange: streak already at 2, this is the third consecutive downgrade
    const draft = makeProduct({
      extractionMethod: 'schema_jsonld',
      consecutiveDowngrades: 2,
    });
    const prev = makePrevSnapshot({ price: 100, extractionMethod: 'schema_jsonld' });
    const settings = makeSettings();
    const intents: NotificationIntent[] = [];
    const response = makeResponse({ price: '80.00', extractionMethod: 'dom_selector' });

    // Act
    applyPriceObservation(prev, draft, response, settings, intents);

    // Assert
    expect(draft.status).toBe('degraded');
    expect(draft.consecutiveDowngrades).toBe(3);
  });

  it('upgrade clears streak and clears degraded status', () => {
    // Arrange: product is currently degraded with high streak
    const draft = makeProduct({
      extractionMethod: 'dom_selector',
      consecutiveDowngrades: 5,
      status: 'degraded',
    });
    const prev = makePrevSnapshot({ price: 100, extractionMethod: 'dom_selector' });
    const settings = makeSettings();
    const intents: NotificationIntent[] = [];
    const response = makeResponse({ price: '80.00', extractionMethod: 'schema_jsonld' });

    // Act
    applyPriceObservation(prev, draft, response, settings, intents);

    // Assert
    expect(draft.status).toBe('active');
    expect(draft.consecutiveDowngrades).toBe(0);
  });

  it('lateral structured move does not bump streak', () => {
    // Arrange
    const draft = makeProduct({
      extractionMethod: 'schema_jsonld',
      consecutiveDowngrades: 0,
    });
    const prev = makePrevSnapshot({ price: 100, extractionMethod: 'schema_jsonld' });
    const settings = makeSettings();
    const intents: NotificationIntent[] = [];
    const response = makeResponse({ price: '80.00', extractionMethod: 'open_graph' });

    // Act
    applyPriceObservation(prev, draft, response, settings, intents);

    // Assert
    expect(draft.status).toBe('active');
    expect(draft.consecutiveDowngrades).toBe(0);
  });

  it('sets active when method matches prev extraction method', () => {
    // Arrange
    const draft = makeProduct({ extractionMethod: 'schema_jsonld' });
    const prev = makePrevSnapshot({ price: 100, extractionMethod: 'schema_jsonld' });
    const settings = makeSettings();
    const intents: NotificationIntent[] = [];
    const response = makeResponse({ price: '80.00', extractionMethod: 'schema_jsonld' });

    // Act
    applyPriceObservation(prev, draft, response, settings, intents);

    // Assert
    expect(draft.status).toBe('active');
    expect(draft.consecutiveDowngrades).toBe(0);
  });
});

// --- applyStockObservation ---

describe('applyStockObservation', () => {
  it('pushes stock_changed intent for high priority change', () => {
    // Arrange
    const draft = makeProduct({ currentStock: 'out_of_stock' });
    const prev = makePrevSnapshot({ stock: 'out_of_stock' });
    const settings = makeSettings();
    const intents: NotificationIntent[] = [];
    const response = makeResponse({ availability: 'InStock' });

    // Act
    applyStockObservation(prev, draft, response, settings, intents);

    // Assert
    expect(draft.currentStock).toBe('in_stock');
    expect(intents).toHaveLength(1);
    expect(intents[0]).toMatchObject({ type: 'stock_changed', priority: 'high' });
  });

  it('sets pausedReason to stock_discontinued on discontinued', () => {
    // Arrange
    const draft = makeProduct({ currentStock: 'in_stock' });
    const prev = makePrevSnapshot({ stock: 'in_stock' });
    const settings = makeSettings();
    const intents: NotificationIntent[] = [];
    const response = makeResponse({ availability: 'Discontinued' });

    // Act
    applyStockObservation(prev, draft, response, settings, intents);

    // Assert
    expect(draft.pausedReason).toBe('stock_discontinued');
    expect(draft.currentStock).toBe('discontinued');
  });

  it('does not push intent when stock notifications disabled', () => {
    // Arrange
    const draft = makeProduct({ currentStock: 'out_of_stock' });
    const prev = makePrevSnapshot({ stock: 'out_of_stock' });
    const settings = makeSettings({ enableStockNotifications: false });
    const intents: NotificationIntent[] = [];
    const response = makeResponse({ availability: 'InStock' });

    // Act
    applyStockObservation(prev, draft, response, settings, intents);

    // Assert
    expect(intents).toHaveLength(0);
  });
});
