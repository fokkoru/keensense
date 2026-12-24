import { describe, it, expect } from 'vitest';
import type {
  TrackedProduct,
  StoreProfile,
  ExtensionSettings,
  PriceEntry,
  StockStatus,
} from '../shared/types';
import {
  hasDroppedBelowBaseline,
  isAtTargetPrice,
  dropPercent,
  meetsDropThreshold,
  discountPercent,
  isPlausibleDrop,
  hasMeaningfulHistory,
  isCheckable,
  isAvailable,
  isPermissionBlocked,
  shouldTransitionToError,
  stockChangePriority,
  priceNews,
  shouldFireStockNotification,
  shouldNotifyDiscount,
  shouldNotifyProductGone,
  hasUsefulStoreDetails,
  isLlmActive,
  isCheaperNow,
  isTargetReached,
} from './predicates';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

function makePriceHistory(prices: number[], spans: number[]): PriceEntry[] {
  const start = 1_700_000_000_000;
  return prices.map((price, i) => ({ price, timestamp: start + spans[i] }));
}

function makeProduct(overrides: Partial<TrackedProduct> = {}): TrackedProduct {
  return {
    id: 'p1',
    url: 'https://example.com/item',
    title: 'Example',
    extractionMethod: 'schema_jsonld',
    originalPrice: 100,
    currentPrice: 80,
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

function makeStoreProfile(overrides: Partial<StoreProfile> = {}): StoreProfile {
  return {
    domain: 'example.com',
    socialProfiles: [],
    hasBusinessId: false,
    lastUpdatedAt: Date.now(),
    ...overrides,
  };
}

// --- hasDroppedBelowBaseline ---

describe('hasDroppedBelowBaseline', () => {
  it('returns true when current price is below original', () => {
    const product = makeProduct({ originalPrice: 100, currentPrice: 80 });
    expect(hasDroppedBelowBaseline(product)).toBe(true);
  });

  it('returns false when current price equals original', () => {
    const product = makeProduct({ originalPrice: 100, currentPrice: 100 });
    expect(hasDroppedBelowBaseline(product)).toBe(false);
  });

  it('returns false when current price is above original', () => {
    const product = makeProduct({ originalPrice: 100, currentPrice: 120 });
    expect(hasDroppedBelowBaseline(product)).toBe(false);
  });

  it('returns false when originalPrice is null', () => {
    const product = makeProduct({ originalPrice: null, currentPrice: 80 });
    expect(hasDroppedBelowBaseline(product)).toBe(false);
  });

  it('returns false when currentPrice is null', () => {
    const product = makeProduct({ originalPrice: 100, currentPrice: null });
    expect(hasDroppedBelowBaseline(product)).toBe(false);
  });

  it('returns false when both prices are null', () => {
    const product = makeProduct({ originalPrice: null, currentPrice: null });
    expect(hasDroppedBelowBaseline(product)).toBe(false);
  });
});

// --- isAtTargetPrice ---

describe('isAtTargetPrice', () => {
  it('returns true when current price is below target', () => {
    const product = makeProduct({ currentPrice: 80, targetPrice: 90 });
    expect(isAtTargetPrice(product)).toBe(true);
  });

  it('returns true when current price equals target', () => {
    const product = makeProduct({ currentPrice: 90, targetPrice: 90 });
    expect(isAtTargetPrice(product)).toBe(true);
  });

  it('returns false when current price is above target', () => {
    const product = makeProduct({ currentPrice: 100, targetPrice: 90 });
    expect(isAtTargetPrice(product)).toBe(false);
  });

  it('returns false when targetPrice is undefined', () => {
    const product = makeProduct({ currentPrice: 80, targetPrice: undefined });
    expect(isAtTargetPrice(product)).toBe(false);
  });

  it('returns false when currentPrice is null', () => {
    const product = makeProduct({ currentPrice: null, targetPrice: 90 });
    expect(isAtTargetPrice(product)).toBe(false);
  });
});

// --- dropPercent ---

describe('dropPercent', () => {
  it('calculates drop percentage', () => {
    expect(dropPercent(100, 80)).toBe(20);
  });

  it('returns 0 for zero old price', () => {
    expect(dropPercent(0, 50)).toBe(0);
  });

  it('rounds to nearest integer', () => {
    expect(dropPercent(100, 67)).toBe(33);
  });

  it('returns negative for price increase', () => {
    expect(dropPercent(100, 120)).toBe(-20);
  });
});

// --- meetsDropThreshold ---

describe('meetsDropThreshold', () => {
  it('returns true when drop meets threshold', () => {
    expect(meetsDropThreshold(100, 90, 10)).toBe(true);
  });

  it('returns true when drop exceeds threshold', () => {
    expect(meetsDropThreshold(100, 80, 10)).toBe(true);
  });

  it('returns false when drop is below threshold', () => {
    expect(meetsDropThreshold(100, 95, 10)).toBe(false);
  });

  it('returns false when price increased', () => {
    expect(meetsDropThreshold(100, 110, 5)).toBe(false);
  });

  it('returns false when old price is zero', () => {
    expect(meetsDropThreshold(0, 50, 5)).toBe(false);
  });

  it('returns false when prices are equal', () => {
    expect(meetsDropThreshold(100, 100, 5)).toBe(false);
  });
});

// --- discountPercent ---

describe('discountPercent', () => {
  it('calculates discount percentage', () => {
    expect(discountPercent(100, 80)).toBe(20);
  });

  it('returns 0 for zero list price', () => {
    expect(discountPercent(0, 50)).toBe(0);
  });

  it('returns 0 when sale price equals list price', () => {
    expect(discountPercent(100, 100)).toBe(0);
  });

  it('returns 0 when sale price exceeds list price', () => {
    expect(discountPercent(100, 120)).toBe(0);
  });
});

// --- isPlausibleDrop ---

describe('isPlausibleDrop', () => {
  it('returns true for a drop exactly at the 98% cap', () => {
    expect(isPlausibleDrop(100, 2)).toBe(true);
  });

  it('returns false for a drop just over the 98% cap', () => {
    expect(isPlausibleDrop(100, 1.5)).toBe(false);
  });

  it('returns false for the 1000x parse-error class (623.99 → 1.44)', () => {
    expect(isPlausibleDrop(623.99, 1.44)).toBe(false);
  });

  it('returns true for a modest realistic drop', () => {
    expect(isPlausibleDrop(100, 70)).toBe(true);
  });

  it('returns true when prices are equal (not a drop — N/A)', () => {
    expect(isPlausibleDrop(100, 100)).toBe(true);
  });

  it('returns true on a price increase (not a drop — N/A)', () => {
    expect(isPlausibleDrop(100, 120)).toBe(true);
  });

  it('returns false for a zero old price', () => {
    expect(isPlausibleDrop(0, 50)).toBe(false);
  });

  it('returns false for a zero new price', () => {
    expect(isPlausibleDrop(100, 0)).toBe(false);
  });

  it('returns false for a negative new price', () => {
    expect(isPlausibleDrop(100, -5)).toBe(false);
  });
});

// --- hasMeaningfulHistory ---

describe('hasMeaningfulHistory', () => {
  it('returns false for empty history', () => {
    expect(hasMeaningfulHistory([])).toBe(false);
  });

  it('returns false for single observation', () => {
    expect(hasMeaningfulHistory(makePriceHistory([100], [0]))).toBe(false);
  });

  it('returns false for two observations even spanning 48h (count gate)', () => {
    expect(hasMeaningfulHistory(makePriceHistory([100, 90], [0, 2 * DAY]))).toBe(false);
  });

  it('returns false for three observations spanning only 23h (span gate)', () => {
    expect(hasMeaningfulHistory(makePriceHistory([100, 95, 90], [0, HOUR, 23 * HOUR]))).toBe(false);
  });

  it('returns true for three observations spanning 25h', () => {
    expect(hasMeaningfulHistory(makePriceHistory([100, 95, 90], [0, HOUR, 25 * HOUR]))).toBe(true);
  });

  it('returns true for many observations across a week', () => {
    const spans = [0, DAY, 2 * DAY, 3 * DAY, 4 * DAY, 5 * DAY, 7 * DAY];
    expect(hasMeaningfulHistory(makePriceHistory([10, 10, 10, 10, 10, 10, 10], spans))).toBe(true);
  });
});

// --- isCheckable ---

describe('isCheckable', () => {
  it('returns true for active without pausedReason', () => {
    expect(isCheckable({ status: 'active', pausedReason: undefined })).toBe(true);
  });

  it('returns true for degraded without pausedReason', () => {
    expect(isCheckable({ status: 'degraded', pausedReason: undefined })).toBe(true);
  });

  it('returns false for error status', () => {
    expect(isCheckable({ status: 'error', pausedReason: undefined })).toBe(false);
  });

  it('returns false when pausedReason is set even if status is active', () => {
    expect(isCheckable({ status: 'active', pausedReason: 'user' })).toBe(false);
    expect(isCheckable({ status: 'active', pausedReason: 'page_not_found' })).toBe(false);
    expect(isCheckable({ status: 'active', pausedReason: 'stock_discontinued' })).toBe(false);
  });

  it('returns false when pausedReason is set even if status is degraded', () => {
    expect(isCheckable({ status: 'degraded', pausedReason: 'user' })).toBe(false);
  });
});

// --- isAvailable ---

describe('isAvailable', () => {
  it('returns true for in_stock', () => {
    expect(isAvailable('in_stock')).toBe(true);
  });

  it('returns true for back_order', () => {
    expect(isAvailable('back_order')).toBe(true);
  });

  it('returns true for unknown', () => {
    expect(isAvailable('unknown')).toBe(true);
  });

  it('returns true for undefined', () => {
    expect(isAvailable(undefined)).toBe(true);
  });

  it('returns false for out_of_stock', () => {
    expect(isAvailable('out_of_stock')).toBe(false);
  });

  it('returns false for discontinued', () => {
    expect(isAvailable('discontinued')).toBe(false);
  });
});

// --- isPermissionBlocked ---

describe('isPermissionBlocked', () => {
  it('returns true when errorMessage is the permission_required sentinel', () => {
    // Arrange
    const product = makeProduct({ errorMessage: 'permission_required' });

    // Act / Assert
    expect(isPermissionBlocked(product)).toBe(true);
  });

  it('returns true even when consecutiveErrors is non-zero (stale counter)', () => {
    // Arrange — failed extraction then lost access; gate never reset the counter
    const product = makeProduct({ errorMessage: 'permission_required', consecutiveErrors: 3 });

    // Act / Assert
    expect(isPermissionBlocked(product)).toBe(true);
  });

  it('returns false for a different error message', () => {
    // Arrange
    const product = makeProduct({ errorMessage: 'Price element not found' });

    // Act / Assert
    expect(isPermissionBlocked(product)).toBe(false);
  });

  it('returns false when errorMessage is undefined', () => {
    // Arrange
    const product = makeProduct({ errorMessage: undefined });

    // Act / Assert
    expect(isPermissionBlocked(product)).toBe(false);
  });
});

// --- shouldTransitionToError ---

describe('shouldTransitionToError', () => {
  it('returns true at threshold', () => {
    expect(shouldTransitionToError(5)).toBe(true);
  });

  it('returns true above threshold', () => {
    expect(shouldTransitionToError(10)).toBe(true);
  });

  it('returns false below threshold', () => {
    expect(shouldTransitionToError(4)).toBe(false);
  });
});

// --- stockChangePriority ---

describe('stockChangePriority', () => {
  it('returns high for out_of_stock → in_stock', () => {
    expect(stockChangePriority('out_of_stock', 'in_stock')).toBe('high');
  });

  it('returns high for unknown → in_stock', () => {
    expect(stockChangePriority('unknown', 'in_stock')).toBe('high');
  });

  it('returns low for in_stock → out_of_stock', () => {
    expect(stockChangePriority('in_stock', 'out_of_stock')).toBe('low');
  });

  it('returns medium for in_stock → back_order', () => {
    expect(stockChangePriority('in_stock', 'back_order')).toBe('medium');
  });

  it('returns low for any → discontinued', () => {
    expect(stockChangePriority('in_stock', 'discontinued')).toBe('low');
    expect(stockChangePriority('out_of_stock', 'discontinued')).toBe('low');
  });

  it('returns null for same status', () => {
    expect(stockChangePriority('in_stock', 'in_stock')).toBeNull();
  });

  it('returns null for unknown → out_of_stock', () => {
    expect(stockChangePriority('unknown', 'out_of_stock')).toBeNull();
  });

  it('returns null for back_order → out_of_stock', () => {
    expect(stockChangePriority('back_order', 'out_of_stock')).toBeNull();
  });
});

// --- priceNews ---

describe('priceNews', () => {
  const read = (
    oldPrice: number,
    newPrice: number,
    stock: StockStatus | undefined,
    settings: ExtensionSettings,
    product: Partial<TrackedProduct> = {}
  ) => priceNews(oldPrice, makeProduct({ ...product, currentPrice: newPrice }), stock, settings);

  it('is a drop for a significant drop with notifications enabled', () => {
    const settings = makeSettings({ priceDropThresholdPct: 5 });
    expect(read(100, 90, 'in_stock', settings).news).toBe('drop');
  });

  it('is nothing when notifications are disabled', () => {
    const settings = makeSettings({ enableNotifications: false });
    expect(read(100, 90, 'in_stock', settings).news).toBeNull();
  });

  it.each(['out_of_stock', 'discontinued'] as const)('is nothing for %s', (stock) => {
    expect(read(100, 90, stock, makeSettings()).news).toBeNull();
  });

  it('is nothing when the drop is below the threshold', () => {
    const settings = makeSettings({ priceDropThresholdPct: 15 });
    expect(read(100, 90, 'in_stock', settings).news).toBeNull();
  });

  it('is nothing when the price increased', () => {
    expect(read(100, 110, 'in_stock', makeSettings()).news).toBeNull();
  });

  it('is a drop for undefined stock (treated as available)', () => {
    const settings = makeSettings({ priceDropThresholdPct: 5 });
    expect(read(100, 90, undefined, settings).news).toBe('drop');
  });

  it('is nothing for an implausible drop (1000x parse error) even above threshold', () => {
    const settings = makeSettings({ priceDropThresholdPct: 5 });
    expect(read(623.99, 1.44, 'in_stock', settings).news).toBeNull();
  });

  describe('with a target price', () => {
    const settings = makeSettings({ priceDropThresholdPct: 10 });
    const news = (oldPrice: number, newPrice: number, targetPrice: number) =>
      read(oldPrice, newPrice, 'in_stock', settings, { targetPrice }).news;

    it('is nothing above the target, however deep the drop', () => {
      expect(news(100, 60, 50)).toBeNull();
    });

    it('is the target when the price reaches it, even below the threshold', () => {
      expect(news(51, 50, 50)).toBe('target');
    });

    it('is an ordinary drop, which needs the threshold, once the price is under the target', () => {
      expect(news(50, 49, 50)).toBeNull();
      expect(news(50, 40, 50)).toBe('drop');
    });
  });

  describe('when the target is reached while the product is sold out', () => {
    const settings = makeSettings();
    const waiting = { targetPrice: 85, isTargetUnreported: true };

    it('waits until it can be bought', () => {
      const soldOut = read(100, 80, 'out_of_stock', settings, { targetPrice: 85 });
      expect(soldOut).toEqual({ news: null, isTargetUnreported: true });
      expect(read(80, 80, 'out_of_stock', settings, waiting)).toEqual(soldOut);
      expect(read(80, 80, 'in_stock', settings, waiting)).toEqual({
        news: 'target',
        isTargetUnreported: false,
      });
    });

    it('stops waiting when the price rises above the target', () => {
      expect(read(80, 90, 'out_of_stock', settings, waiting).isTargetUnreported).toBe(false);
    });

    it('takes no implausible price for the target', () => {
      const parseError = read(100, 1, 'out_of_stock', settings, { targetPrice: 85 });
      expect(parseError).toEqual({ news: null, isTargetUnreported: false });
    });

    it('keeps waiting while the price that was read is implausible', () => {
      expect(read(80, 1, 'in_stock', settings, waiting)).toEqual({
        news: null,
        isTargetUnreported: true,
      });
    });
  });
});

// --- shouldFireStockNotification ---

describe('shouldFireStockNotification', () => {
  it('returns true for high priority', () => {
    const settings = makeSettings();
    expect(shouldFireStockNotification('high', settings)).toBe(true);
  });

  it('returns true for medium priority', () => {
    const settings = makeSettings();
    expect(shouldFireStockNotification('medium', settings)).toBe(true);
  });

  it('returns false for low priority without notifyOnOutOfStock', () => {
    const settings = makeSettings({ notifyOnOutOfStock: false });
    expect(shouldFireStockNotification('low', settings)).toBe(false);
  });

  it('returns true for low priority with notifyOnOutOfStock', () => {
    const settings = makeSettings({ notifyOnOutOfStock: true });
    expect(shouldFireStockNotification('low', settings)).toBe(true);
  });

  it('returns false for null priority', () => {
    const settings = makeSettings();
    expect(shouldFireStockNotification(null, settings)).toBe(false);
  });

  it('returns false when all notifications are off', () => {
    const settings = makeSettings({ enableNotifications: false });
    expect(shouldFireStockNotification('high', settings)).toBe(false);
  });

  it('returns false when stock notifications disabled', () => {
    const settings = makeSettings({ enableStockNotifications: false });
    expect(shouldFireStockNotification('high', settings)).toBe(false);
  });
});

// --- shouldNotifyDiscount ---

describe('shouldNotifyDiscount', () => {
  it('returns true for a plausible discount when both flags enabled', () => {
    const settings = makeSettings();
    expect(shouldNotifyDiscount(settings, 100, 80)).toBe(true);
  });

  it('returns false when notifications disabled', () => {
    const settings = makeSettings({ enableNotifications: false });
    expect(shouldNotifyDiscount(settings, 100, 80)).toBe(false);
  });

  it('returns false when discount notifications disabled', () => {
    const settings = makeSettings({ enableDiscountNotifications: false });
    expect(shouldNotifyDiscount(settings, 100, 80)).toBe(false);
  });

  it('suppresses an implausible discount (1000x parse error)', () => {
    const settings = makeSettings();
    expect(shouldNotifyDiscount(settings, 623.99, 1.44)).toBe(false);
  });
});

// --- shouldNotifyProductGone ---

describe('shouldNotifyProductGone', () => {
  it('returns true when notifications enabled', () => {
    const settings = makeSettings();
    expect(shouldNotifyProductGone(settings)).toBe(true);
  });

  it('returns false when notifications disabled', () => {
    const settings = makeSettings({ enableNotifications: false });
    expect(shouldNotifyProductGone(settings)).toBe(false);
  });
});

// --- hasUsefulStoreDetails ---

describe('hasUsefulStoreDetails', () => {
  it('returns true with return policy days', () => {
    const profile = makeStoreProfile({ returnPolicy: { days: 30 } });
    expect(hasUsefulStoreDetails(profile)).toBe(true);
  });

  it('returns true with telephone', () => {
    const profile = makeStoreProfile({ contactInfo: { telephone: '+1234567890' } });
    expect(hasUsefulStoreDetails(profile)).toBe(true);
  });

  it('returns true with address', () => {
    const profile = makeStoreProfile({ contactInfo: { address: '123 Main St' } });
    expect(hasUsefulStoreDetails(profile)).toBe(true);
  });

  it('returns true with social profiles', () => {
    const profile = makeStoreProfile({ socialProfiles: ['https://twitter.com/store'] });
    expect(hasUsefulStoreDetails(profile)).toBe(true);
  });

  it('returns true with business ID', () => {
    const profile = makeStoreProfile({ hasBusinessId: true });
    expect(hasUsefulStoreDetails(profile)).toBe(true);
  });

  it('returns false for empty profile', () => {
    const profile = makeStoreProfile();
    expect(hasUsefulStoreDetails(profile)).toBe(false);
  });
});

// --- isLlmActive ---

describe('isLlmActive', () => {
  it('returns true when enabled with API key', () => {
    expect(
      isLlmActive({
        llmEnabled: true,
        apiKey: 'sk-test',
        provider: 'openai',
        model: 'some-model',
        chromeAiEnabled: false,
      })
    ).toBe(true);
  });

  it('returns false without a model', () => {
    expect(
      isLlmActive({
        llmEnabled: true,
        apiKey: 'sk-test',
        provider: 'openai',
        model: '',
        chromeAiEnabled: false,
      })
    ).toBe(false);
  });

  it('returns false when enabled without API key', () => {
    expect(
      isLlmActive({
        llmEnabled: true,
        apiKey: '',
        provider: 'openai',
        model: 'some-model',
        chromeAiEnabled: false,
      })
    ).toBe(false);
  });

  it('returns false when disabled with API key', () => {
    expect(
      isLlmActive({
        llmEnabled: false,
        apiKey: 'sk-test',
        provider: 'openai',
        model: 'some-model',
        chromeAiEnabled: false,
      })
    ).toBe(false);
  });

  it('returns false for null', () => {
    expect(isLlmActive(null)).toBe(false);
  });

  it('returns false for undefined', () => {
    expect(isLlmActive(undefined)).toBe(false);
  });
});

describe('isCheaperNow and isTargetReached', () => {
  const lower = { originalPrice: 100, currentPrice: 80, targetPrice: 90 };

  it('need a price that checks still confirm', () => {
    expect(isCheaperNow(makeProduct(lower))).toBe(true);
    expect(isTargetReached(makeProduct(lower))).toBe(true);
    expect(isCheaperNow(makeProduct({ ...lower, currentPrice: 100 }))).toBe(false);
  });

  it.each<Partial<TrackedProduct>>([
    { pausedReason: 'page_not_found' },
    { pausedReason: 'user' },
    { status: 'error' },
    { priceMissingReason: 'not_listed' },
    { errorMessage: 'permission_required' },
    { consecutiveErrors: 1 },
    { status: 'degraded' },
  ])('are false for %o', (state) => {
    expect(isCheaperNow(makeProduct({ ...lower, ...state }))).toBe(false);
    expect(isTargetReached(makeProduct({ ...lower, ...state }))).toBe(false);
  });
});
