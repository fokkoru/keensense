import type {
  ProductEnrichment,
  ProductMeta,
  StockStatus,
  StoreProfile,
  TrackedProduct,
} from '../shared/types';
import { hasKnownPrice } from '../shared/types';
import { extractDomain, formatPrice, parsePrice } from '../shared/price';
import { isStatedUnavailable } from '../domain/predicates';

export const STOCK_LABEL: Record<StockStatus, string> = {
  in_stock: 'In stock',
  out_of_stock: 'Out of stock',
  back_order: 'On back order',
  discontinued: 'Discontinued',
  unknown: 'Unknown',
};

/** What to say about the stock beside a price, or null when there is nothing to say. */
export function stockNews({ currentStock }: TrackedProduct): string | null {
  return isStatedUnavailable(currentStock) ? STOCK_LABEL[currentStock] : null;
}

export function variantLabel(product: Pick<TrackedProduct, 'variantAttributes'>): string {
  return Object.values(product.variantAttributes ?? {}).join(', ');
}

/** Tells the variants of one product apart. */
export function productName(product: TrackedProduct): string {
  return [product.title, variantLabel(product)].filter(Boolean).join(', ');
}

export function shopName(product: TrackedProduct, stores: Record<string, StoreProfile>): string {
  const domain = extractDomain(product.url);
  return stores[domain]?.name ?? domain;
}

export function priceText(product: TrackedProduct, price: number): string {
  return formatPrice(price, product.currency ?? '');
}

export interface PriceChange {
  isLower: boolean;
  /** "$101.00 less", "€30.00 more" */
  text: string;
  /** "22%"; "under 1%" for a change that rounds to nothing */
  percent: string;
}

/** The change since the product was added, or null when there is none. */
export function priceChange(product: TrackedProduct): PriceChange | null {
  if (!hasKnownPrice(product) || product.currentPrice === product.originalPrice) return null;
  const difference = Math.abs(product.currentPrice - product.originalPrice);
  const isLower = product.currentPrice < product.originalPrice;
  const percent = Math.round((difference / product.originalPrice) * 100);
  return {
    isLower,
    text: `${priceText(product, difference)} ${isLower ? 'less' : 'more'}`,
    percent: percent === 0 ? 'under 1%' : `${percent}%`,
  };
}

/** The "was" price that the shop states. */
export function listPriceOf(
  enrichment: ProductEnrichment | undefined,
  meta: ProductMeta | undefined
): number | null {
  return enrichment?.listPrice ?? parsePrice(meta?.listPrice ?? '');
}
