import { it, expect } from 'vitest';
import { testProduct } from '../test-product';
import { PRODUCT_FILTERS, matchesSearch, parseProductFilter } from './product-filter';

it('matchesSearch finds words of the title, the shop and the option in any order', () => {
  const product = testProduct({ variantAttributes: { color: 'Walnut' } });
  const matches = (search: string) => matchesSearch(product, 'Möbelhaus', search);
  expect(matches('')).toBe(true);
  expect(matches('walnut OAK')).toBe(true);
  expect(matches('möbel table')).toBe(true);
  expect(matches('shop.example')).toBe(true);
  expect(matches('oak chair')).toBe(false);
});

it('a low price that nobody can buy for is under its stock, not under the low prices', () => {
  const lower = testProduct({ originalPrice: 100, currentPrice: 80, targetPrice: 90 });
  const filtersOf = (product: typeof lower) =>
    Object.entries(PRODUCT_FILTERS)
      .filter(([, { matches }]) => matches(product))
      .map(([key]) => key);
  expect(filtersOf(lower)).toEqual(['cheaper', 'target']);
  expect(filtersOf({ ...lower, currentStock: 'out_of_stock' })).toEqual(['unavailable']);
  expect(filtersOf({ ...lower, currentStock: 'discontinued' })).toEqual(['discontinued']);
});

it('parseProductFilter takes only filters that exist', () => {
  expect(parseProductFilter('cheaper')).toBe('cheaper');
  expect(parseProductFilter('toString')).toBeNull();
  expect(parseProductFilter(null)).toBeNull();
});
