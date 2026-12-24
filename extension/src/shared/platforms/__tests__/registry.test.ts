import { describe, it, expect } from 'vitest';
import {
  detectPlatform,
  detectVariantState,
  extractVariantPrice,
  findPlatform,
  getConstraints,
  getPreferredMethod,
  getRegistry,
  listPlatformIds,
} from '../index';

const PAGE = new URL('https://shop.example.com/products/widget');

function makeDoc(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

describe('platform registry', () => {
  it('returns null when looking up an unknown id (forward-compat with stale storage)', () => {
    // Arrange
    const staleId = 'platform-that-was-removed';

    // Act
    const result = findPlatform(staleId);

    // Assert
    expect(result).toBeNull();
  });

  it('returns null when given an empty/undefined id', () => {
    // Arrange / Act / Assert
    expect(findPlatform(null)).toBeNull();
    expect(findPlatform(undefined)).toBeNull();
    expect(findPlatform('')).toBeNull();
  });

  it('detectPlatform resolves to bazaar for the batch-04 B09642KTF3 PDP shape', () => {
    // Arrange — minimal Bazaar PDP shape that was returning platform=null
    // intermittently in the batch-04 probe. The registry-level entry point
    // (this is what gather-observation actually calls) must return the
    // bazaar module deterministically when ASIN input is present.
    const html = `<html><body>
      <input id="ASIN" value="B09642KTF3">
      <div id="apex_desktop"></div>
    </body></html>`;
    const doc = makeDoc(html);
    const url = new URL('https://shop.example.com/dp/B09642KTF3');

    // Act
    const platform = detectPlatform(doc, html, url);

    // Assert
    expect(platform?.id).toBe('bazaar');
  });

  it('detectPlatform returns a Shopify module for a Shopify-fingerprinted document', () => {
    // Arrange
    const html =
      '<html><head><link href="https://cdn.shopify.com/s/files/theme.css" rel="stylesheet"></head><body></body></html>';
    const doc = makeDoc(html);
    const url = new URL('https://shop.example.com/products/widget');

    // Act
    const platform = detectPlatform(doc, html, url);

    // Assert
    expect(platform?.id).toBe('shopify');
  });

  it('detectPlatform returns null for an unrelated page', () => {
    // Arrange
    const html = '<html><body><p>Just a blog</p></body></html>';
    const doc = makeDoc(html);
    const url = new URL('https://blog.example.com/post');

    // Act
    const platform = detectPlatform(doc, html, url);

    // Assert
    expect(platform).toBeNull();
  });

  it('listPlatformIds returns unique ids', () => {
    // Arrange / Act
    const ids = listPlatformIds();

    // Assert
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBeGreaterThan(0);
  });

  it('getRegistry exposes the same modules as listPlatformIds', () => {
    // Arrange / Act
    const ids = new Set(getRegistry().map((p) => p.id));

    // Assert
    expect(ids).toEqual(new Set(listPlatformIds()));
  });

  it('getConstraints returns default constraints for null platform', () => {
    // Arrange / Act
    const constraints = getConstraints(null);

    // Assert
    expect(constraints).toEqual({
      allowNetworkFetch: true,
      allowBackgroundTab: true,
      acquisitionPreference: 'auto',
    });
  });

  it('getPreferredMethod returns null for platforms without a preference', () => {
    // Arrange
    const magento = findPlatform('magento');

    // Act
    const method = getPreferredMethod(magento);

    // Assert
    expect(method).toBeNull();
  });

  it('getPreferredMethod returns the preferred method for Shopify', () => {
    // Arrange
    const shopify = findPlatform('shopify');

    // Act
    const method = getPreferredMethod(shopify);

    // Assert
    expect(method).toBe('schema_jsonld');
  });

  it('detectVariantState falls back to generic detector for null platform', () => {
    // Arrange
    const html =
      '<html><body><main><div class="price">$10</div><select name="color"><option value="red" selected>Red</option></select></main></body></html>';
    const doc = makeDoc(html);
    const url = new URL('https://example.com/products/x');

    // Act — null platform should not throw
    const result = detectVariantState(doc, url, null);

    // Assert
    expect(result).toBeDefined();
    expect(result.attributes).toBeDefined();
    expect(result.actions).toBeDefined();
  });

  it('extractVariantPrice returns null when platform module omits the hook', () => {
    // Arrange — BigCommerce has no extractVariantPrice
    const bigcommerce = findPlatform('bigcommerce');
    const html = '<html><body></body></html>';
    const doc = makeDoc(html);

    // Act
    const result = extractVariantPrice(doc, html, '123', undefined, bigcommerce, PAGE);

    // Assert
    expect(result).toBeNull();
  });

  it('extractVariantPrice returns null when no variantId and no attributes', () => {
    // Arrange
    const shopify = findPlatform('shopify');
    const html = '<html><body></body></html>';
    const doc = makeDoc(html);

    // Act
    const result = extractVariantPrice(doc, html, undefined, undefined, shopify, PAGE);

    // Assert
    expect(result).toBeNull();
  });

  it('every registered module has hasStructuredPriceData when preferring structured method', () => {
    // Arrange — modules with a JSON-LD-friendly preferred method should declare structured data
    // Act
    const offenders = getRegistry().filter(
      (p) =>
        p.preferredExtractionMethod === 'schema_jsonld' &&
        !p.siteCharacteristics?.hasStructuredPriceData
    );

    // Assert
    expect(offenders).toEqual([]);
  });
});
