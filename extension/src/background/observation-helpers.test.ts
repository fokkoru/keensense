import { describe, expect, it } from 'vitest';
import type { ScrapePriceResponse } from '../shared/messages';
import type { TrackedProduct } from '../shared/types';
import { hasSufficientObservation } from './observation-helpers';

const priced = { originalPrice: 10, currentPrice: 10, trackingMode: 'price' } as TrackedProduct;
const response = (availability?: string) => ({ price: null, availability }) as ScrapePriceResponse;

describe('hasSufficientObservation: product with a price, page without one', () => {
  it.each(['out_of_stock', 'discontinued'])('accepts %s', (stock) => {
    expect(hasSufficientObservation(priced, response(stock))).toBe(true);
  });

  it.each(['in_stock', undefined])('keeps looking for the price when stock is %s', (stock) => {
    expect(hasSufficientObservation(priced, response(stock))).toBe(false);
  });
});
