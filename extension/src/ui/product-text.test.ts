import { describe, it, expect } from 'vitest';
import { testProduct } from '../test-product';
import { priceChange } from './product-text';
import { formatDate, timeAgo, timeUntil } from './time';

describe('priceChange', () => {
  it('is null without a change or without a price', () => {
    expect(priceChange(testProduct())).toBeNull();
    expect(priceChange(testProduct({ currentPrice: null }))).toBeNull();
  });

  it('says how much and in which direction', () => {
    expect(priceChange(testProduct({ currentPrice: 80 }))).toEqual({
      isLower: true,
      text: '$20.00 less',
      percent: '20%',
    });
    expect(priceChange(testProduct({ currentPrice: 130 }))?.text).toBe('$30.00 more');
  });

  it('does not round a change down to 0%', () => {
    expect(priceChange(testProduct({ currentPrice: 99.9 }))?.percent).toBe('under 1%');
  });
});

it('names a past and a coming time', () => {
  const hour = 3_600_000;
  expect(timeAgo(0, 1000)).toBe('just now');
  expect(timeAgo(0, 2 * hour)).toBe('2 h ago');
  expect(timeAgo(0, 24 * hour)).toBe('1 day ago');
  expect(timeUntil(5 * 60_000, 0)).toBe('in 5 min');
  expect(timeUntil(0, 1000)).toBe('soon');
});

it('formatDate adds the year when it is another one', () => {
  const now = new Date(2026, 5, 1).getTime();
  expect(formatDate(new Date(2026, 0, 2).getTime(), now)).toBe('Jan 2');
  expect(formatDate(new Date(2025, 11, 21).getTime(), now)).toBe('Dec 21, 2025');
});
