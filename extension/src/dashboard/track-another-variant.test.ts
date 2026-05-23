import { describe, it, expect } from 'vitest';
import type { TrackedProduct } from '../shared/types';

/** Predicate: should we surface "Track another variant" affordance for this product? */
function shouldShowTrackAnother(p: TrackedProduct): boolean {
  return Boolean(p.variantFamilyId);
}

function mk(over: Partial<TrackedProduct>): TrackedProduct {
  return {
    id: 'x',
    url: 'https://example.com',
    title: 't',
    extractionMethod: 'dom_selector',
    originalPrice: 1,
    currentPrice: 1,
    currency: 'USD',
    priceHistory: [],
    createdAt: 0,
    lastCheckedAt: 0,
    consecutiveErrors: 0,
    consecutiveDowngrades: 0,
    status: 'active',
    ...over,
  };
}

describe('Track Another Variant button visibility', () => {
  it('is visible when product has variantFamilyId', () => {
    expect(shouldShowTrackAnother(mk({ variantFamilyId: 'plat:1' }))).toBe(true);
  });

  it('is hidden when product has no variantFamilyId (legacy products)', () => {
    expect(shouldShowTrackAnother(mk({ variantFamilyId: undefined }))).toBe(false);
  });

  it('is hidden when variantFamilyId is the empty string', () => {
    expect(shouldShowTrackAnother(mk({ variantFamilyId: '' }))).toBe(false);
  });
});
