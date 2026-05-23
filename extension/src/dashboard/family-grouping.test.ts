import { describe, it, expect } from 'vitest';
import type { TrackedProduct } from '../shared/types';
import { groupByFamily, stripVariantSuffix } from './family-grouping';

function mk(over: Partial<TrackedProduct>): TrackedProduct {
  return {
    id: over.id ?? 'x',
    url: over.url ?? 'https://example.com/p',
    title: over.title ?? 'Title',
    extractionMethod: 'dom_selector',
    originalPrice: 10,
    currentPrice: 10,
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

describe('groupByFamily', () => {
  it('groups products with the same variantFamilyId', () => {
    const a = mk({ id: 'a', variantFamilyId: 'plat:1' });
    const b = mk({ id: 'b', variantFamilyId: 'plat:1' });
    const c = mk({ id: 'c' });

    const groups = groupByFamily([a, b, c]);

    expect(groups).toHaveLength(2);
    const family = groups.find((g) => g.length === 2);
    expect(family?.map((p) => p.id).sort()).toEqual(['a', 'b']);
  });

  it('singleton families fold into single rows alongside ungrouped legacy products', () => {
    const a = mk({ id: 'a', variantFamilyId: 'plat:1' });
    const b = mk({ id: 'b' });

    const groups = groupByFamily([a, b]);

    expect(groups).toHaveLength(2);
    expect(groups.every((g) => g.length === 1)).toBe(true);
  });

  it('orders multi-member families before singletons', () => {
    const a = mk({ id: 'a' }); // ungrouped first in input
    const b = mk({ id: 'b', variantFamilyId: 'plat:2' });
    const c = mk({ id: 'c', variantFamilyId: 'plat:2' });

    const groups = groupByFamily([a, b, c]);

    expect(groups[0].map((p) => p.id).sort()).toEqual(['b', 'c']);
    expect(groups[1].map((p) => p.id)).toEqual(['a']);
  });

  it('returns empty array for empty input', () => {
    expect(groupByFamily([])).toEqual([]);
  });
});

describe('stripVariantSuffix', () => {
  it('strips a trailing variant value separated by " - "', () => {
    expect(stripVariantSuffix('AQUANATOR Rain Jacket - Deep Navy', { color: 'Deep Navy' })).toBe(
      'AQUANATOR Rain Jacket'
    );
  });

  it('strips multiple trailing variant values when present', () => {
    expect(
      stripVariantSuffix('Jacket - Deep Navy - Medium', {
        color: 'Deep Navy',
        size: 'Medium',
      })
    ).toBe('Jacket');
  });

  it('preserves title when no variant value matches the suffix', () => {
    expect(stripVariantSuffix('AQUANATOR Rain Jacket', { color: 'Deep Navy' })).toBe(
      'AQUANATOR Rain Jacket'
    );
  });

  it('is case-insensitive for value match', () => {
    expect(stripVariantSuffix('Jacket - DEEP NAVY', { color: 'Deep Navy' })).toBe('Jacket');
  });

  it('returns original title when attributes are undefined', () => {
    expect(stripVariantSuffix('Plain Title', undefined)).toBe('Plain Title');
  });
});
