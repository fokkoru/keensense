import { describe, it, expect } from 'vitest';
import { ONE_DAY_MS } from '../domain/constants';
import { testProduct } from '../test-product';
import { DEFAULT_SETTINGS } from '../shared/storage';
import { priceNotes, stockNote } from './price-notes';

const NOW = new Date(2026, 5, 30, 12).getTime();

/** Pairs of days ago and price, from old to new. */
function notes(listPrice: number | null, ...points: [number, number][]) {
  const priceHistory = points.map(([days, price]) => ({
    price,
    timestamp: NOW - days * ONE_DAY_MS,
  }));
  const currentPrice = priceHistory.at(-1)!.price;
  return priceNotes(testProduct({ priceHistory, currentPrice }), listPrice, NOW).join(' ');
}

describe('priceNotes', () => {
  it('names a rise shortly before a drop', () => {
    expect(notes(null, [20, 100], [3, 130], [2, 130], [1, 95])).toContain(
      'raised the price to $130.00 on Jun 27'
    );
    expect(notes(null, [20, 100], [3, 100], [1, 95])).toBe('');
  });

  it('doubts a "was" price that no check found', () => {
    expect(notes(150, [20, 100], [10, 100], [1, 90])).toContain('compares with $150.00');
    expect(notes(100, [20, 100], [10, 100], [1, 90])).toBe('');
  });

  it('names a price that keeps moving', () => {
    expect(notes(null, [20, 100], [15, 160], [10, 90], [8, 170])).toContain('3 changes');
  });

  it('says nothing until there is some history', () => {
    expect(notes(150, [0, 90])).toBe('');
  });
});

describe('stockNote', () => {
  const soldOut = testProduct({ currentStock: 'out_of_stock' });
  it('promises a message only when one would be sent', () => {
    expect(stockNote(soldOut, DEFAULT_SETTINGS)).toContain('You get a message');
    expect(stockNote(soldOut, { ...DEFAULT_SETTINGS, enableNotifications: false })).toContain(
      'off'
    );
    expect(stockNote(soldOut, { ...DEFAULT_SETTINGS, backInStockNotifications: false })).toContain(
      'off'
    );
    expect(stockNote({ ...soldOut, pausedReason: 'user' }, DEFAULT_SETTINGS)).toBeNull();
    expect(stockNote(testProduct({ currentStock: 'in_stock' }), DEFAULT_SETTINGS)).toBeNull();
  });
});
