import { describe, it, expect } from 'vitest';
import type { CheckLogEntry } from '../shared/types';
import { checkRows, failureText } from './check-result';

function entry(overrides: Partial<CheckLogEntry>): CheckLogEntry {
  return {
    id: 'e',
    productId: 'p',
    timestamp: 0,
    acquisitionLayer: 'network',
    attempts: [],
    resultPrice: null,
    resultCurrency: null,
    resultMethod: null,
    error: null,
    checkStatus: 'completed',
    ...overrides,
  };
}

const results = (...oldToNew: CheckLogEntry[]) =>
  checkRows(oldToNew.reverse())
    .map((row) => row.result)
    .reverse();

describe('checkRows', () => {
  it('compares each price with the one before', () => {
    const prices = [100, 99.9, 99.9, 120].map((resultPrice) => entry({ resultPrice }));
    expect(results(...prices)).toEqual(['first', 'lower', 'same', 'higher']);
  });

  it('compares across a check without a price', () => {
    const failed = entry({ error: 'fetch_failed', checkStatus: 'failed' });
    expect(results(entry({ resultPrice: 100 }), failed, entry({ resultPrice: 80 }))).toEqual([
      'first',
      'failed',
      'lower',
    ]);
  });

  it('makes no difference between two currencies', () => {
    const prices = [
      entry({ resultPrice: 100, resultCurrency: 'USD' }),
      entry({ resultPrice: 90, resultCurrency: '$' }),
      entry({ resultPrice: 80, resultCurrency: 'EUR' }),
      entry({ resultPrice: 70, resultCurrency: 'USD' }),
    ];
    expect(results(...prices)).toEqual(['first', 'lower', 'lower', 'other_currency']);
  });

  it('keeps products apart', () => {
    expect(
      results(entry({ resultPrice: 100 }), entry({ productId: 'other', resultPrice: 80 }))
    ).toEqual(['first', 'first']);
  });

  it('tells a page without a price from a failed check', () => {
    expect(results(entry({}), entry({ checkStatus: 'crashed' }))).toEqual(['no_price', 'failed']);
  });
});

it('explains a check that left no error', () => {
  expect(failureText(entry({ checkStatus: 'crashed' }))).toBe('The check did not finish');
  expect(failureText(entry({ error: 'http_404' }))).toBe('The page is gone');
});
