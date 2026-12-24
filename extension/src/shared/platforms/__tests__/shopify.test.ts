import { describe, it, expect } from 'vitest';
import SAMPLE_HTML from './fixtures/example-sample-m-black-m10.html?raw';
import { shopifyPlatform } from '../shopify';

const PAGE = new URL('https://shop.example.com/products/boot');

function makeDoc(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

describe('shopifyPlatform.extractVariantPrice — top-level variants shape', () => {
  it('returns in_stock for an available variant from <script id="product-json">', () => {
    // Arrange — fixture PDP exposes variants at the top level of product-json
    const doc = makeDoc(SAMPLE_HTML);

    // Act — M10 (47073686520113) is available:true in the fixture
    const result = shopifyPlatform.extractVariantPrice!(
      doc,
      SAMPLE_HTML,
      '47073686520113',
      undefined,
      PAGE
    );

    // Assert
    expect(result).not.toBeNull();
    expect(result!.price).toBe(295);
    expect(result!.availability).toBe('in_stock');
  });

  it('returns out_of_stock for a sold-out variant from <script id="product-json">', () => {
    // Arrange
    const doc = makeDoc(SAMPLE_HTML);

    // Act — M7 (47073686290737) is available:false in the fixture
    const result = shopifyPlatform.extractVariantPrice!(
      doc,
      SAMPLE_HTML,
      '47073686290737',
      undefined,
      PAGE
    );

    // Assert
    expect(result).not.toBeNull();
    expect(result!.price).toBe(295);
    expect(result!.availability).toBe('out_of_stock');
  });
});

describe('shopifyPlatform.extractVariantPrice — missing `available` field', () => {
  it('returns availability:undefined when the variant has no `available` field', () => {
    // Arrange — synthetic var meta block where variants only have id/price/name (no `available`)
    const html = `<!DOCTYPE html><html><head>
<link rel="stylesheet" href="https://cdn.shopify.com/s/files/1/0/0/t/1/main.css">
</head><body>
<script>
var meta = {"product":{"id":1,"variants":[{"id":"123","price":1000,"name":"Foo","public_title":"F","sku":"X"}]}};
</script>
</body></html>`;
    const doc = makeDoc(html);

    // Act
    const result = shopifyPlatform.extractVariantPrice!(doc, html, '123', undefined, PAGE);

    // Assert — undefined means "the page didn't say"; orchestrator must fall back
    expect(result).not.toBeNull();
    expect(result!.price).toBe(10);
    expect(result!.availability).toBeUndefined();
  });
});

describe('shopifyPlatform.detectVariantState — selectedVariantAvailable', () => {
  it('populates selectedVariantAvailable=true for an in-stock variant URL', () => {
    // Arrange
    const doc = makeDoc(SAMPLE_HTML);
    const url = new URL('https://example-shop.com/products/sample-m-black?variant=47073686520113');

    // Act
    const state = shopifyPlatform.detectVariantState!(doc, url);

    // Assert
    expect(state.variantId).toBe('47073686520113');
    expect(state.selectedVariantAvailable).toBe(true);
  });

  it('populates selectedVariantAvailable=false for a sold-out variant URL', () => {
    // Arrange
    const doc = makeDoc(SAMPLE_HTML);
    const url = new URL('https://example-shop.com/products/sample-m-black?variant=47073686290737');

    // Act
    const state = shopifyPlatform.detectVariantState!(doc, url);

    // Assert
    expect(state.variantId).toBe('47073686290737');
    expect(state.selectedVariantAvailable).toBe(false);
  });

  it('leaves selectedVariantAvailable=null when no variant id is in the URL', () => {
    // Arrange
    const doc = makeDoc(SAMPLE_HTML);
    const url = new URL('https://example-shop.com/products/sample-m-black');

    // Act
    const state = shopifyPlatform.detectVariantState!(doc, url);

    // Assert
    expect(state.variantId).toBeNull();
    expect(state.selectedVariantAvailable).toBeNull();
  });
});
