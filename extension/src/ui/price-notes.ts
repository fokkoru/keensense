import type { CatalogSnapshot, ExtensionSettings, TrackedProduct } from '../shared/types';
import { hasKnownPrice } from '../shared/types';
import {
  DYNAMIC_PRICING_VOLATILITY_PCT,
  PRE_SALE_INFLATION_PCT,
  PRICE_EPSILON,
  SEVEN_DAYS_MS,
  THIRTY_DAYS_MS,
} from '../domain/constants';
import {
  hasMeaningfulHistory,
  isCheckable,
  isPermissionBlocked,
  shouldFireStockNotification,
} from '../domain/predicates';
import { entriesInRange } from './price-chart';
import { listPriceOf, priceText } from './product-text';
import { formatDate } from './time';

export function productNotes(product: TrackedProduct, snapshot: CatalogSnapshot): string[] {
  const { enrichments, productMetas, settings } = snapshot;
  const listPrice = listPriceOf(enrichments[product.id], productMetas[product.id]);
  return [stockNote(product, settings), ...priceNotes(product, listPrice)].filter(
    (note) => note !== null
  );
}

/** What the history says about the price that the price alone does not. */
export function priceNotes(
  product: TrackedProduct,
  listPrice: number | null,
  now = Date.now()
): string[] {
  const { priceHistory } = product;
  if (!hasKnownPrice(product) || !hasMeaningfulHistory(priceHistory)) return [];
  const notes: string[] = [];

  const week = entriesInRange(priceHistory, now - SEVEN_DAYS_MS);
  const peak = week.reduce((a, b) => (b.price > a.price ? b : a));
  if (
    peak.price > week[0].price * (1 + PRE_SALE_INFLATION_PCT / 100) &&
    product.currentPrice < peak.price
  ) {
    notes.push(
      `The shop raised the price to ${priceText(product, peak.price)} on ${formatDate(peak.timestamp, now)}, before it went down.`
    );
  }

  if (
    listPrice !== null &&
    listPrice > product.currentPrice &&
    priceHistory.every((entry) => Math.abs(entry.price - listPrice) >= PRICE_EPSILON)
  ) {
    notes.push(
      `The shop compares with ${priceText(product, listPrice)}. No check since ${formatDate(priceHistory[0].timestamp, now)} found that price.`
    );
  }

  const month = entriesInRange(priceHistory, now - THIRTY_DAYS_MS).map((entry) => entry.price);
  if (spreadPercent(month) > DYNAMIC_PRICING_VOLATILITY_PCT) {
    const changes = month.filter((price, i) => i > 0 && price !== month[i - 1]).length;
    if (changes > 1) notes.push(`The price moves a lot: ${changes} changes in the last 30 days.`);
  }
  return notes;
}

/** What to expect from KeenSense while the product is sold out. */
export function stockNote(product: TrackedProduct, settings: ExtensionSettings): string | null {
  if (product.currentStock !== 'out_of_stock') return null;
  if (!isCheckable(product) || isPermissionBlocked(product)) return null;
  return shouldFireStockNotification('high', settings)
    ? 'You get a message when it is back in stock.'
    : 'Messages about stock are off in Settings.';
}

/** Standard deviation as a share of the mean. */
function spreadPercent(prices: number[]): number {
  const mean = prices.reduce((a, b) => a + b, 0) / prices.length;
  const variance = prices.reduce((sum, price) => sum + (price - mean) ** 2, 0) / prices.length;
  return mean === 0 ? 0 : (Math.sqrt(variance) / mean) * 100;
}
