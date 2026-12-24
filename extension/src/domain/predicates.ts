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

export function hasMeaningfulHistory(history: PriceEntry[]): boolean {
  if (history.length < MIN_OBSERVATIONS_FOR_AVG_FLAGS) return false;
  const earliest = history[0].timestamp;
  const latest = history[history.length - 1].timestamp;
  return latest - earliest >= MIN_HISTORY_SPAN_MS;
}

// --- Product state ---

export function isCheckable(product: Pick<TrackedProduct, 'status' | 'pausedReason'>): boolean {
  if (product.pausedReason != null) return false;
  return product.status === 'active' || product.status === 'degraded';
}

export function isAvailable(stock: StockStatus | undefined): boolean {
  const s = stock ?? 'unknown';
  return s !== 'out_of_stock' && s !== 'discontinued';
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

export function shouldNotifyPriceDrop(
  oldPrice: number,
  newPrice: number,
  stock: StockStatus | undefined,
  settings: ExtensionSettings
): boolean {
  if (!settings.enableNotifications) return false;
  if (!isAvailable(stock)) return false;
  if (newPrice >= oldPrice) return false;
  if (!isPlausibleDrop(oldPrice, newPrice)) return false;
  const pct = ((oldPrice - newPrice) / oldPrice) * 100;
  return pct >= settings.priceDropThresholdPct;
}

export function shouldFireStockNotification(
  priority: 'high' | 'medium' | 'low' | null,
  settings: ExtensionSettings
): boolean {
  if (settings.enableStockNotifications === false) return false;
  if (priority === 'high' || priority === 'medium') return true;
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

export function storeTypeTrustLevel(storeType: string | null | undefined): 'neutral' | 'positive' {
  return storeType === 'marketplace' ? 'neutral' : 'positive';
}

// --- LLM ---

export function isLlmActive(settings: LlmSettings | null | undefined): boolean {
  return !!(settings?.llmEnabled && settings.apiKey && settings.model);
}
