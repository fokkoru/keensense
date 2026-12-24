import type {
  TrackedProduct,
  StockStatus,
  StoreProfile,
  LlmSettings,
  ExtensionSettings,
  PriceEntry,
} from '../shared/types';
import { PERMISSION_REQUIRED_ERROR } from '../shared/types';
import {
  MAX_CONSECUTIVE_ERRORS,
  MAX_PLAUSIBLE_DROP_PCT,
  MIN_HISTORY_SPAN_MS,
  MIN_OBSERVATIONS_FOR_AVG_FLAGS,
} from './constants';

// --- Price rules ---

export function hasDroppedBelowBaseline(product: TrackedProduct): boolean {
  return (
    product.currentPrice !== null &&
    product.originalPrice !== null &&
    product.currentPrice < product.originalPrice
  );
}

export function isAtTargetPrice(product: TrackedProduct): boolean {
  return (
    product.currentPrice !== null &&
    product.targetPrice !== undefined &&
    product.currentPrice <= product.targetPrice
  );
}

export function dropPercent(oldPrice: number, newPrice: number): number {
  if (oldPrice <= 0) return 0;
  return Math.round(((oldPrice - newPrice) / oldPrice) * 100);
}

export function meetsDropThreshold(
  oldPrice: number,
  newPrice: number,
  thresholdPct: number
): boolean {
  if (oldPrice <= 0 || newPrice >= oldPrice) return false;
  const pct = ((oldPrice - newPrice) / oldPrice) * 100;
  return pct >= thresholdPct;
}

export function discountPercent(listPrice: number, salePrice: number): number {
  if (listPrice <= 0 || salePrice >= listPrice) return 0;
  return Math.round(((listPrice - salePrice) / listPrice) * 100);
}

/**
 * Defense-in-depth sanity gate: a drop deeper than `MAX_PLAUSIBLE_DROP_PCT` is
 * treated as a parse/data error (e.g. a 1000x separator-shift), not a real sale.
 * Non-drops are "plausible" (N/A); zero/negative inputs are rejected.
 */
export function isPlausibleDrop(oldPrice: number, newPrice: number): boolean {
  if (oldPrice <= 0 || newPrice <= 0) return false;
  if (newPrice >= oldPrice) return true; // not a drop — plausibility N/A
  const dropPct = ((oldPrice - newPrice) / oldPrice) * 100;
  return dropPct <= MAX_PLAUSIBLE_DROP_PCT;
}

/**
 * The price that the next one is compared with. A reading too low to be true is not: the next one
 * would look like a rise. The same reading twice in a row is taken for true.
 */
export function lastPlausiblePrice(history: PriceEntry[]): number | undefined {
  const [before, last] = history.slice(-2).map((entry) => entry.price);
  if (last === undefined) return before;
  return last < before && !isPlausibleDrop(before, last) ? before : last;
}

export function hasMeaningfulHistory(history: PriceEntry[]): boolean {
  if (history.length < MIN_OBSERVATIONS_FOR_AVG_FLAGS) return false;
  const earliest = history[0].timestamp;
  const latest = history[history.length - 1].timestamp;
  return latest - earliest >= MIN_HISTORY_SPAN_MS;
}

// --- Product state ---

/**
 * False when checks are off, fail, or no longer find the price: the saved one may be out of date.
 * Also false for a degraded product, whose price may be that of something else on the page.
 */
export function isPriceCurrent(product: TrackedProduct): boolean {
  return (
    isCheckable(product) &&
    product.status !== 'degraded' &&
    product.consecutiveErrors === 0 &&
    !isPermissionBlocked(product) &&
    !product.priceMissingReason
  );
}

export function isTargetReached(product: TrackedProduct): boolean {
  return isAtTargetPrice(product) && isPriceCurrent(product);
}

export function isCheaperNow(product: TrackedProduct): boolean {
  return hasDroppedBelowBaseline(product) && isPriceCurrent(product);
}

/** A low price is of no use while nobody can buy the product. */
export function isCheaperAndAvailable(product: TrackedProduct): boolean {
  return isCheaperNow(product) && isAvailable(product.currentStock);
}

export function isCheckable(product: Pick<TrackedProduct, 'status' | 'pausedReason'>): boolean {
  if (product.pausedReason != null) return false;
  return product.status === 'active' || product.status === 'degraded';
}

export function isAvailable(stock: StockStatus | undefined): boolean {
  const s = stock ?? 'unknown';
  return s !== 'out_of_stock' && s !== 'discontinued';
}

/** The shop says that it is not in stock. True for a back order, which `isAvailable` lets pass. */
export function isStatedUnavailable(
  stock: StockStatus | null | undefined
): stock is 'out_of_stock' | 'back_order' | 'discontinued' {
  return stock === 'back_order' || !isAvailable(stock ?? undefined);
}

export function shouldTransitionToError(consecutiveErrors: number): boolean {
  return consecutiveErrors >= MAX_CONSECUTIVE_ERRORS;
}

export function isPermissionBlocked(product: Pick<TrackedProduct, 'errorMessage'>): boolean {
  return product.errorMessage === PERMISSION_REQUIRED_ERROR;
}

// --- Stock change priority ---

export function stockChangePriority(
  prev: StockStatus,
  next: StockStatus
): 'high' | 'medium' | 'low' | null {
  if (prev !== 'in_stock' && next === 'in_stock') return 'high';
  if (prev === 'in_stock' && next === 'out_of_stock') return 'low';
  if (prev === 'in_stock' && next === 'back_order') return 'medium';
  if (next === 'discontinued') return 'low';
  return null;
}

// --- Notification eligibility ---

/**
 * What the price that a check just read, `product.currentPrice`, means for the user. The target is
 * news once: when the price crosses it or, if the product is sold out then, when it can be bought.
 */
export function priceNews(
  oldPrice: number,
  product: TrackedProduct,
  stock: StockStatus | undefined,
  settings: ExtensionSettings
): { news: 'target' | 'drop' | null; isTargetUnreported: boolean } {
  const { targetPrice, isTargetUnreported = false } = product;
  const newPrice = product.currentPrice!;
  if (!isPlausibleDrop(oldPrice, newPrice)) return { news: null, isTargetUnreported };

  const isAtTarget = isAtTargetPrice(product);
  const isTargetNews = isAtTarget && (isTargetUnreported || oldPrice > targetPrice!);
  if (!isAvailable(stock)) return { news: null, isTargetUnreported: isTargetNews };

  const isDrop =
    (targetPrice === undefined || isAtTarget) &&
    meetsDropThreshold(oldPrice, newPrice, settings.priceDropThresholdPct);
  // The user named the target, so the general threshold does not hold it back.
  const news = isTargetNews ? 'target' : isDrop ? 'drop' : null;
  return { news: settings.enableNotifications ? news : null, isTargetUnreported: false };
}

export function shouldFireStockNotification(
  priority: 'high' | 'medium' | 'low' | null,
  settings: ExtensionSettings
): boolean {
  if (!settings.enableNotifications || settings.enableStockNotifications === false) return false;
  // Only a product that is in stock again has a high priority.
  if (priority === 'high') return settings.backInStockNotifications !== false;
  if (priority === 'medium') return true;
  if (priority === 'low' && settings.notifyOnOutOfStock) return true;
  return false;
}

export function shouldNotifyDiscount(
  settings: ExtensionSettings,
  listPrice: number,
  salePrice: number
): boolean {
  if (!(settings.enableDiscountNotifications !== false && settings.enableNotifications)) {
    return false;
  }
  return isPlausibleDrop(listPrice, salePrice);
}

export function shouldNotifyProductGone(settings: ExtensionSettings): boolean {
  return settings.enableNotifications;
}

// --- Store ---

export function hasUsefulStoreDetails(profile: StoreProfile): boolean {
  return !!(
    profile.returnPolicy?.days ||
    profile.contactInfo?.telephone ||
    profile.contactInfo?.address ||
    profile.socialProfiles.length > 0 ||
    profile.hasBusinessId
  );
}

// --- LLM ---

export function isLlmActive(settings: LlmSettings | null | undefined): boolean {
  return !!(settings?.llmEnabled && settings.apiKey && settings.model);
}
