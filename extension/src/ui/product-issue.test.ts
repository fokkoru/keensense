import { it, expect } from 'vitest';
import type { TrackedProduct } from '../shared/types';
import { testProduct } from '../test-product';
import { needsAttention, productIssue } from './product-issue';

it('has nothing to say about a product that is checked without trouble', () => {
  expect(productIssue(testProduct())).toBeNull();
});

it.each<[Partial<TrackedProduct>, string, string | undefined, boolean]>([
  [{ pausedReason: 'user' }, 'Paused', 'resume', false],
  [{ pausedReason: 'page_not_found' }, 'Page is gone', 'reopen', true],
  [{ pausedReason: 'stock_discontinued' }, 'Discontinued', 'reopen', false],
  [{ status: 'error', consecutiveErrors: 5 }, 'Checks stopped', 'check', true],
  [{ priceMissingReason: 'not_listed' }, 'Price not updated', 'repick', true],
  [{ status: 'degraded' }, 'Compare with the page', 'repick', true],
  [{ isTabCheckDeferred: true }, 'Check postponed', undefined, false],
  [{ consecutiveErrors: 1 }, 'Last check failed', 'check', false],
])('%o is "%s"', (state, label, fix, attention) => {
  const product = testProduct(state);
  expect(productIssue(product)).toMatchObject({ label });
  expect(productIssue(product)?.fix).toBe(fix);
  expect(needsAttention(product)).toBe(attention);
});

it('names the pause of the user before older errors', () => {
  const product = testProduct({ pausedReason: 'user', status: 'error', consecutiveErrors: 5 });
  expect(productIssue(product)?.label).toBe('Paused');
});
