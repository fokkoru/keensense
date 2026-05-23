import type { TrackedProduct } from '../shared/types';
import { extractDomain } from '../shared/price';
import type { ProductSort } from './tabs';

/**
 * Stable sort of products by the given sort key. Returns a new array.
 * Products missing the relevant field sort last (biggest drop / cheap / expensive / recent).
 * Store sort groups by domain, then by title within each store.
 */
export function sortProducts(products: TrackedProduct[], sort: ProductSort): TrackedProduct[] {
  const indexed = products.map((p, i) => ({ p, i }));
  indexed.sort((a, b) => {
    const cmp = compare(a.p, b.p, sort);
    return cmp !== 0 ? cmp : a.i - b.i;
  });
  return indexed.map((x) => x.p);
}

function compare(a: TrackedProduct, b: TrackedProduct, sort: ProductSort): number {
  switch (sort) {
    case 'drop':
      return dropKey(a) - dropKey(b);
    case 'alpha':
      return a.title.localeCompare(b.title);
    case 'cheap':
      return priceKey(a.currentPrice, Infinity) - priceKey(b.currentPrice, Infinity);
    case 'expensive':
      return priceKey(b.currentPrice, -Infinity) - priceKey(a.currentPrice, -Infinity);
    case 'recent':
      return (b.lastCheckedAt ?? 0) - (a.lastCheckedAt ?? 0);
    case 'store': {
      const cmp = extractDomain(a.url).localeCompare(extractDomain(b.url));
      return cmp !== 0 ? cmp : a.title.localeCompare(b.title);
    }
  }
}

function dropKey(p: TrackedProduct): number {
  if (p.originalPrice == null || p.currentPrice == null || p.originalPrice === 0) {
    return Infinity;
  }
  return (p.currentPrice - p.originalPrice) / p.originalPrice;
}

function priceKey(price: number | null, fallback: number): number {
  return price == null ? fallback : price;
}
