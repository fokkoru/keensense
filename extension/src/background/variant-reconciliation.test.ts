import { describe, it, expect } from 'vitest';
import { reconcileVariantAttributes } from './variant-reconciliation';
import type { VariantMatchInfo } from '../shared/extraction';

const high = (axes: string[], complete: boolean): VariantMatchInfo => ({
  source: 'input_attributes',
  confidence: 'high',
  knownAxes: axes,
  selectedVariantComplete: complete,
});
const med = (axes: string[]): VariantMatchInfo => ({
  source: 'url_query',
  confidence: 'medium',
  knownAxes: axes,
  selectedVariantComplete: false,
});

describe('reconcileVariantAttributes', () => {
  it('returns existing unchanged when incoming is undefined', () => {
    const out = reconcileVariantAttributes({ color: 'Red' }, undefined, undefined);
    expect(out).toEqual({ color: 'Red' });
  });

  it('returns incoming when existing is undefined', () => {
    const out = reconcileVariantAttributes(undefined, { color: 'Red' }, undefined);
    expect(out).toEqual({ color: 'Red' });
  });

  it('medium-confidence partial match updates only confirmed axes (does not remove size)', () => {
    const out = reconcileVariantAttributes(
      { color: 'Red', size: 'M' },
      { color: 'Blue' },
      med(['color'])
    );
    expect(out).toEqual({ color: 'Blue', size: 'M' });
  });

  it('high-confidence complete match removes stale axes not in incoming', () => {
    const out = reconcileVariantAttributes(
      { color: 'Red', size: 'M', material: 'Cotton' },
      { color: 'Blue', size: 'L' },
      high(['color', 'size'], true)
    );
    expect(out).toEqual({ color: 'Blue', size: 'L' });
  });

  it('high-confidence partial match (selectedVariantComplete=false) preserves stale axes', () => {
    const out = reconcileVariantAttributes(
      { color: 'Red', size: 'M' },
      { color: 'Blue' },
      high(['color'], false)
    );
    expect(out).toEqual({ color: 'Blue', size: 'M' });
  });

  it('Shopify cross-path: stored full attributes survive a URL-query JSON-LD partial', () => {
    const stored = { color: 'Navy', size: 'Medium' };
    const out = reconcileVariantAttributes(stored, { color: 'Navy' }, med(['color']));
    expect(out).toEqual({ color: 'Navy', size: 'Medium' });
  });

  it('returns undefined when both inputs are empty/undefined', () => {
    expect(reconcileVariantAttributes(undefined, undefined, undefined)).toBeUndefined();
    expect(reconcileVariantAttributes({}, undefined, undefined)).toEqual({});
  });
});
