import { useMemo } from 'preact/hooks';
import { extractDomain } from '../../shared/price';
import { hasDroppedBelowBaseline, dropPercent } from '../../domain/predicates';
import { computePriceIntelligence } from '../../shared/price-intelligence';
import { compute90dStats } from './shared/stats-90d';
import { computeChips } from './chips';
import type {
  ProductEnrichment,
  ProductList,
  ProductMeta,
  ProductVariant,
  StockStatus,
  TrackedProduct,
} from '../../shared/types';

type KnownStockStatus = Exclude<StockStatus, 'unknown'>;

export const STOCK_BADGES: Record<KnownStockStatus, { label: string; cls: string }> = {
  in_stock: { label: 'In Stock', cls: 'stock-in' },
  out_of_stock: { label: 'Out of Stock', cls: 'stock-out' },
  back_order: { label: 'Back Order', cls: 'stock-backorder' },
  discontinued: { label: 'Discontinued', cls: 'stock-discontinued' },
};

export function formatRelativeTime(timestamp: number): string {
  const diff = Date.now() - timestamp;
  const min = Math.floor(diff / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const days = Math.floor(hr / 24);
  return `${days}d ago`;
}

export function formatShortDate(ts: number): string {
  return new Date(ts).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function domainToStoreName(domain: string): string {
  const sld = domain.split('.').slice(-2, -1)[0] ?? domain;
  return sld.charAt(0).toUpperCase() + sld.slice(1);
}

export function nextBusinessDayLabel(daysSince: number, interval: number): string {
  const daysToNext = Math.min(Math.max(1, interval - Math.max(0, daysSince)), 14);
  const target = new Date();
  target.setHours(0, 0, 0, 0);
  target.setDate(target.getDate() + daysToNext);
  const weekday = target.getDay();
  if (weekday === 6) target.setDate(target.getDate() + 2);
  else if (weekday === 0) target.setDate(target.getDate() + 1);
  return target.toLocaleDateString(undefined, { weekday: 'short' });
}

export function summarizeVariants(variants: ProductVariant[]): string {
  const groups: Record<string, number> = {};
  for (const variant of variants) {
    const key = variant.label || variant.type || 'option';
    groups[key] = (groups[key] || 0) + 1;
  }

  return Object.entries(groups)
    .map(([key, count]) => `${count} ${key}${count > 1 ? 's' : ''}`)
    .join(', ');
}

export function computeProductView(
  product: TrackedProduct,
  meta: ProductMeta | null,
  enrichment: ProductEnrichment | null,
  lists: ProductList[] = []
) {
  const { currentPrice, originalPrice, priceHistory, status, pausedReason, currentStock, url } =
    product;

  const hasBaseline = currentPrice !== null && originalPrice !== null;
  const hasDrop = hasDroppedBelowBaseline(product);
  const dropPct = hasDrop ? dropPercent(product.originalPrice!, product.currentPrice!) : 0;
  const prices = priceHistory.map((entry) => entry.price);

  const suppressPriceSignals = currentStock === 'out_of_stock' || currentStock === 'discontinued';
  const intel = hasBaseline
    ? computePriceIntelligence(priceHistory, currentPrice, enrichment)
    : null;
  const chips = computeChips({
    product,
    meta,
    enrichment,
    intel,
    lists,
    suppressInference: suppressPriceSignals,
  });

  return {
    categoryLabel: meta?.categoryPath?.at(-1) ?? null,
    chips,
    domain: extractDomain(url),
    dropPct,
    hasBaseline,
    hasDrop,
    intel,
    isDegraded: status === 'degraded',
    isError: status === 'error',
    isPaused: pausedReason != null,
    prices,
    showPriceChangeIndicators: !suppressPriceSignals,
    stats90d: compute90dStats(priceHistory),
  };
}

export function useProductViewModel(
  product: TrackedProduct,
  meta: ProductMeta | null,
  enrichment: ProductEnrichment | null,
  lists: ProductList[] = []
) {
  return useMemo(
    () => computeProductView(product, meta, enrichment, lists),
    [product, meta, enrichment, lists]
  );
}
