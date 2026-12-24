import type { TrackedProduct } from '../shared/types';
import { hasKnownPrice } from '../shared/types';
import { currencyCode, extractDomain } from '../shared/price';
import { isPriceCurrent } from '../domain/predicates';

export const PRODUCT_SORTS = {
  drop: 'Biggest drop',
  recent: 'Newest',
  alpha: 'Name',
  store: 'Store',
  cheap: 'Lowest price',
  expensive: 'Highest price',
};

export type ProductSort = keyof typeof PRODUCT_SORTS;

export function parseProductSort(raw: string | null): ProductSort {
  return raw !== null && Object.hasOwn(PRODUCT_SORTS, raw) ? (raw as ProductSort) : 'drop';
}

/** Products without a price go last; by drop, so do those whose price may be out of date. */
export function sortProducts(products: TrackedProduct[], sort: ProductSort): TrackedProduct[] {
  return [...products].sort((a, b) => compare(a, b, sort));
}

function compare(a: TrackedProduct, b: TrackedProduct, sort: ProductSort): number {
  switch (sort) {
    case 'drop':
      return byNumber(change(a), change(b));
    case 'alpha':
      return a.title.localeCompare(b.title);
    case 'cheap':
      return byPrice(a, b, 1);
    case 'expensive':
      return byPrice(a, b, -1);
    case 'recent':
      return b.createdAt - a.createdAt;
    case 'store':
      return (
        extractDomain(a.url).localeCompare(extractDomain(b.url)) || a.title.localeCompare(b.title)
      );
  }
}

/** Amounts in different currencies cannot be compared, so each currency is a group of its own. */
function byPrice(a: TrackedProduct, b: TrackedProduct, direction: 1 | -1): number {
  if (a.currentPrice === null || b.currentPrice === null) {
    return Number(a.currentPrice === null) - Number(b.currentPrice === null);
  }
  return (
    currencyCode(a.currency ?? '').localeCompare(currencyCode(b.currency ?? '')) ||
    (a.currentPrice - b.currentPrice) * direction
  );
}

/** Infinity minus Infinity is not a number, so equal keys need their own case. */
function byNumber(a: number, b: number): number {
  return a === b ? 0 : a - b;
}

function change(product: TrackedProduct): number {
  if (!hasKnownPrice(product) || product.originalPrice === 0 || !isPriceCurrent(product)) {
    return Infinity;
  }
  return (product.currentPrice - product.originalPrice) / product.originalPrice;
}
