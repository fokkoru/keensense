import { describe, it, expect } from 'vitest';
import { deriveVariantFamilyId } from './variant-family';

describe('deriveVariantFamilyId', () => {
  it('prefers platform product ID over JSON-LD productGroupID', () => {
    expect(
      deriveVariantFamilyId({
        pageUrl: 'https://example.com/products/jacket?variant=99',
        platformProductId: '12345',
        productGroupId: 'pg-abc',
      })
    ).toBe('plat:12345');
  });

  it('falls back to JSON-LD productGroupID when no platform ID', () => {
    expect(
      deriveVariantFamilyId({
        pageUrl: 'https://example.com/products/jacket',
        productGroupId: 'PG-ABC',
      })
    ).toBe('pg:pg-abc');
  });

  it('falls back to canonical URL + name slug when no IDs', () => {
    expect(
      deriveVariantFamilyId({
        pageUrl: 'https://www.mec.ca/en/product/jacket?colour=Navy',
        productGroupName: 'AQUANATOR Rain Jacket',
      })
    ).toBe('url:www.mec.ca/en/product/jacket#aquanator-rain-jacket');
  });

  it('strips trailing slash and ignores variant query params', () => {
    expect(
      deriveVariantFamilyId({
        pageUrl: 'https://example.com/products/jacket/?variant=1',
        productGroupName: 'Foo',
      })
    ).toBe('url:example.com/products/jacket#foo');
  });

  it('returns URL-only fallback when no name provided', () => {
    expect(deriveVariantFamilyId({ pageUrl: 'https://example.com/p/jacket' })).toBe(
      'url:example.com/p/jacket'
    );
  });

  it('returns undefined when URL is malformed and no IDs', () => {
    expect(deriveVariantFamilyId({ pageUrl: 'not-a-url' })).toBeUndefined();
  });
});
