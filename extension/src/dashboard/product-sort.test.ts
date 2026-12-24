import { describe, it, expect } from 'vitest';
import { sortProducts } from './product-sort';
import type { TrackedProduct } from '../shared/types';

function makeProduct(overrides: Partial<TrackedProduct>): TrackedProduct {
  return {
    id: overrides.id ?? 'p',
    url: overrides.url ?? 'https://example.com/item',
    title: overrides.title ?? 'Item',
    extractionMethod: null,
    originalPrice: overrides.originalPrice ?? null,
    currentPrice: overrides.currentPrice ?? null,
    currency: '$',
    priceHistory: [],
    createdAt: 0,
    lastCheckedAt: overrides.lastCheckedAt ?? 0,
    consecutiveErrors: 0,
    consecutiveDowngrades: 0,
    status: 'active',
    ...overrides,
  };
}

describe('sortProducts', () => {
  it('returns an empty array when given empty input', () => {
    expect(sortProducts([], 'drop')).toEqual([]);
  });

  describe('drop', () => {
    it('orders biggest drop first, missing prices last', () => {
      const a = makeProduct({ id: 'a', originalPrice: 100, currentPrice: 80 }); // -20%
      const b = makeProduct({ id: 'b', originalPrice: 100, currentPrice: 90 }); // -10%
      const c = makeProduct({ id: 'c', originalPrice: 100, currentPrice: 120 }); // +20%
      const d = makeProduct({ id: 'd', originalPrice: null, currentPrice: null });
      const result = sortProducts([d, b, a, c], 'drop');
      expect(result.map((p) => p.id)).toEqual(['a', 'b', 'c', 'd']);
    });

    it('does not put a price that is no longer checked on top', () => {
      const gone = makeProduct({
        id: 'gone',
        originalPrice: 100,
        currentPrice: 10,
        pausedReason: 'page_not_found',
      });
      const same = makeProduct({ id: 'same', originalPrice: 100, currentPrice: 100 });
      expect(sortProducts([gone, same], 'drop').map((p) => p.id)).toEqual(['same', 'gone']);
    });
  });

  describe('alpha', () => {
    it('orders by title, case-insensitive', () => {
      const a = makeProduct({ id: 'a', title: 'Beta' });
      const b = makeProduct({ id: 'b', title: 'alpha' });
      const c = makeProduct({ id: 'c', title: 'Gamma' });
      const result = sortProducts([a, b, c], 'alpha');
      expect(result.map((p) => p.id)).toEqual(['b', 'a', 'c']);
    });
  });

  describe('cheap', () => {
    it('orders cheapest first, missing prices last', () => {
      const a = makeProduct({ id: 'a', currentPrice: 50 });
      const b = makeProduct({ id: 'b', currentPrice: 10 });
      const c = makeProduct({ id: 'c', currentPrice: null });
      const result = sortProducts([a, b, c], 'cheap');
      expect(result.map((p) => p.id)).toEqual(['b', 'a', 'c']);
    });
  });

  it('keeps currencies apart: an amount in one says nothing about an amount in another', () => {
    const products = [
      makeProduct({ id: 'usd', currentPrice: 99, currency: 'USD' }),
      makeProduct({ id: 'jpy', currentPrice: 150, currency: 'JPY' }),
      makeProduct({ id: 'usd2', currentPrice: 20, currency: 'USD' }),
    ];
    const order = (sort: 'cheap' | 'expensive') => sortProducts(products, sort).map((p) => p.id);
    expect(order('cheap')).toEqual(['jpy', 'usd2', 'usd']);
    expect(order('expensive')).toEqual(['jpy', 'usd', 'usd2']);
  });

  it('compares amounts whose currency is written as a sign and as a code', () => {
    const products = [
      makeProduct({ id: 'sign', currentPrice: 100, currency: '€' }),
      makeProduct({ id: 'code', currentPrice: 10, currency: 'EUR' }),
    ];
    expect(sortProducts(products, 'cheap').map((p) => p.id)).toEqual(['code', 'sign']);
  });

  describe('expensive', () => {
    it('orders priciest first, missing prices last', () => {
      const a = makeProduct({ id: 'a', currentPrice: 50 });
      const b = makeProduct({ id: 'b', currentPrice: 10 });
      const c = makeProduct({ id: 'c', currentPrice: null });
      const result = sortProducts([a, b, c], 'expensive');
      expect(result.map((p) => p.id)).toEqual(['a', 'b', 'c']);
    });
  });

  describe('recent', () => {
    it('orders the last added first', () => {
      const a = makeProduct({ id: 'a', createdAt: 1000 });
      const b = makeProduct({ id: 'b', createdAt: 3000 });
      const c = makeProduct({ id: 'c', createdAt: 2000 });
      const result = sortProducts([a, b, c], 'recent');
      expect(result.map((p) => p.id)).toEqual(['b', 'c', 'a']);
    });
  });

  describe('store', () => {
    it('groups by domain and sorts alphabetically, then by title within store', () => {
      const a = makeProduct({ id: 'a', url: 'https://shop.example.com/x', title: 'Zebra' });
      const b = makeProduct({ id: 'b', url: 'https://www.alpha.com/y', title: 'Bear' });
      const c = makeProduct({ id: 'c', url: 'https://shop.example.com/y', title: 'Apple' });
      const d = makeProduct({ id: 'd', url: 'https://www.alpha.com/z', title: 'Antelope' });
      const result = sortProducts([a, b, c, d], 'store');
      expect(result.map((p) => p.id)).toEqual(['d', 'b', 'c', 'a']);
    });
  });

  describe('stable sort', () => {
    it('preserves input order when sort keys tie', () => {
      const a = makeProduct({ id: 'a', title: 'Same' });
      const b = makeProduct({ id: 'b', title: 'Same' });
      const c = makeProduct({ id: 'c', title: 'Same' });
      const result = sortProducts([a, b, c], 'alpha');
      expect(result.map((p) => p.id)).toEqual(['a', 'b', 'c']);
    });
  });
});
