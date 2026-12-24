import type { TrackedProduct } from '../shared/types';
import { extractDomain } from '../shared/price';
import { isAvailable, isCheaperAndAvailable, isTargetReached } from '../domain/predicates';
import { needsAttention } from '../ui/product-issue';
import { variantLabel } from '../ui/product-text';

export const PRODUCT_FILTERS = {
  cheaper: { label: 'Cheaper now', matches: isCheaperAndAvailable },
  target: {
    label: 'At target',
    matches: (product: TrackedProduct) =>
      isTargetReached(product) && isAvailable(product.currentStock),
  },
  attention: { label: 'Needs attention', matches: needsAttention },
  unavailable: {
    label: 'Out of stock',
    matches: (product: TrackedProduct) => product.currentStock === 'out_of_stock',
  },
  discontinued: {
    label: 'Discontinued',
    matches: (product: TrackedProduct) => product.currentStock === 'discontinued',
  },
  paused: {
    label: 'Paused',
    matches: (product: TrackedProduct) => product.pausedReason === 'user',
  },
};

export type ProductFilter = keyof typeof PRODUCT_FILTERS;

export function parseProductFilter(raw: string | null): ProductFilter | null {
  return raw !== null && Object.hasOwn(PRODUCT_FILTERS, raw) ? (raw as ProductFilter) : null;
}

/** Every word has to occur in the title, the shop or the option. */
export function matchesSearch(product: TrackedProduct, shop: string, search: string): boolean {
  const text = [product.title, shop, extractDomain(product.url), variantLabel(product)]
    .join(' ')
    .toLowerCase();
  return search
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
}
