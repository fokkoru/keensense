import { describe, it, expect } from 'vitest';
import {
  extractWithLog,
  extractProductMeta,
  extractStructuredAvailability,
  normalizeAvailability,
  readVariesByFromJsonLd,
  normaliseAxisToken,
} from './extraction';

function makeDoc(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

describe('extractWithLog', () => {
  it('extracts price from JSON-LD Product', () => {
    const doc = makeDoc(`
      <html><head>
        <script type="application/ld+json">
          {"@type":"Product","name":"Widget","offers":{"price":"29.99","priceCurrency":"USD"}}
        </script>
      </head><body></body></html>
    `);

    const { result, attempts } = extractWithLog(doc);

    expect(result).not.toBeNull();
    expect(result!.price).toBe('29.99');
    expect(result!.currency).toBe('USD');
    expect(result!.method).toBe('schema_jsonld');
    expect(attempts.length).toBe(3);
    expect(attempts[0].method).toBe('schema_jsonld');
    expect(attempts[0].success).toBe(true);
  });

  it('extracts price from Open Graph meta tags', () => {
    const doc = makeDoc(`
      <html><head>
        <meta property="og:price:amount" content="19.99">
        <meta property="og:price:currency" content="EUR">
      </head><body></body></html>
    `);

    const { result } = extractWithLog(doc);

    expect(result).not.toBeNull();
    expect(result!.price).toBe('19.99');
    expect(result!.currency).toBe('EUR');
    expect(result!.method).toBe('open_graph');
  });

  it('extracts price from microdata', () => {
    const doc = makeDoc(`
      <html><body>
        <div itemscope itemtype="https://schema.org/Product">
          <span itemprop="price" content="15.50">$15.50</span>
          <meta itemprop="priceCurrency" content="USD">
        </div>
      </body></html>
    `);

    const { result } = extractWithLog(doc);

    expect(result).not.toBeNull();
    expect(result!.price).toBe('15.50');
    expect(result!.method).toBe('microdata');
  });

  it('logs all attempts when no data found', () => {
    const doc = makeDoc('<html><body><p>No price here</p></body></html>');

    const { result, attempts } = extractWithLog(doc);

    expect(result).toBeNull();
    expect(attempts.length).toBe(3);
    expect(attempts.every((a) => !a.success)).toBe(true);
  });

  it('returns first winner but logs all methods', () => {
    const doc = makeDoc(`
      <html><head>
        <script type="application/ld+json">
          {"@type":"Product","offers":{"price":"10.00","priceCurrency":"USD"}}
        </script>
        <meta property="og:price:amount" content="10.00">
      </head><body>
        <span itemprop="price" content="10.00">$10.00</span>
      </body></html>
    `);

    const { result, attempts } = extractWithLog(doc);

    expect(result!.method).toBe('schema_jsonld');
    expect(attempts.filter((a) => a.success).length).toBeGreaterThanOrEqual(2);
  });

  it('handles JSON-LD with @graph', () => {
    const doc = makeDoc(`
      <html><head>
        <script type="application/ld+json">
          {"@graph":[{"@type":"Product","offers":{"price":"5.99","priceCurrency":"GBP"}}]}
        </script>
      </head><body></body></html>
    `);

    const { result } = extractWithLog(doc);

    expect(result!.price).toBe('5.99');
    expect(result!.currency).toBe('GBP');
  });

  it('handles AggregateOffer lowPrice', () => {
    const doc = makeDoc(`
      <html><head>
        <script type="application/ld+json">
          {"@type":"Product","offers":{"@type":"AggregateOffer","lowPrice":"12.00","priceCurrency":"USD"}}
        </script>
      </head><body></body></html>
    `);

    const { result } = extractWithLog(doc);

    expect(result!.price).toBe('12.00');
  });
});

describe('JSON-LD product_schema_without_offers diagnostic', () => {
  it('Product schema with no offers field → schema_jsonld attempt error is product_schema_without_offers', () => {
    const doc = makeDoc(`
      <html><head>
        <script type="application/ld+json">
          {"@type":"Product","name":"AirPods Pro 3"}
        </script>
      </head><body></body></html>
    `);

    const { result, attempts } = extractWithLog(doc);

    expect(result).toBeNull();
    const jsonld = attempts.find((a) => a.method === 'schema_jsonld')!;
    expect(jsonld.success).toBe(false);
    expect(jsonld.error).toBe('product_schema_without_offers');
    expect(jsonld.rawData).not.toBeNull();
  });

  it('Product schema with offers but no price → product_schema_without_offers', () => {
    const doc = makeDoc(`
      <html><head>
        <script type="application/ld+json">
          {"@type":"Product","name":"AirPods Pro","offers":{"availability":"https://schema.org/InStock"}}
        </script>
      </head><body></body></html>
    `);

    const { result, attempts } = extractWithLog(doc);
    expect(result).toBeNull();
    const jsonld = attempts.find((a) => a.method === 'schema_jsonld')!;
    expect(jsonld.success).toBe(false);
    expect(jsonld.error).toBe('product_schema_without_offers');
  });

  it('multiple JSON-LD scripts, none priceable but at least one is a Product → product_schema_without_offers', () => {
    const doc = makeDoc(`
      <html><head>
        <script type="application/ld+json">
          {"@type":"Organization","name":"TestCo"}
        </script>
        <script type="application/ld+json">
          {"@type":"Product","name":"AirPods"}
        </script>
        <script type="application/ld+json">
          {"@type":"BreadcrumbList","itemListElement":[]}
        </script>
      </head><body></body></html>
    `);

    const { attempts } = extractWithLog(doc);
    const jsonld = attempts.find((a) => a.method === 'schema_jsonld')!;
    expect(jsonld.success).toBe(false);
    expect(jsonld.error).toBe('product_schema_without_offers');
  });

  it('mixed: priceless Product alongside priced Product → priced wins, success', () => {
    const doc = makeDoc(`
      <html><head>
        <script type="application/ld+json">
          {"@type":"Product","name":"Bare"}
        </script>
        <script type="application/ld+json">
          {"@type":"Product","name":"Priced","offers":{"price":"42.00","priceCurrency":"USD"}}
        </script>
      </head><body></body></html>
    `);

    const { result, attempts } = extractWithLog(doc);
    expect(result?.price).toBe('42.00');
    const jsonld = attempts.find((a) => a.method === 'schema_jsonld')!;
    expect(jsonld.success).toBe(true);
    expect(jsonld.error).toBeNull();
  });

  it('no JSON-LD at all → error is "No data found", reason not set', () => {
    const doc = makeDoc('<html><body><p>No structured data</p></body></html>');
    const { attempts } = extractWithLog(doc);
    const jsonld = attempts.find((a) => a.method === 'schema_jsonld')!;
    expect(jsonld.success).toBe(false);
    expect(jsonld.error).toBe('No data found');
  });

  it('malformed JSON-LD only → reason not set, legacy error string used', () => {
    const doc = makeDoc(
      `<html><head><script type="application/ld+json">{not json</script></head><body></body></html>`
    );
    const { attempts } = extractWithLog(doc);
    const jsonld = attempts.find((a) => a.method === 'schema_jsonld')!;
    expect(jsonld.success).toBe(false);
    expect(jsonld.error).toBe('Could not parse price from data');
  });
});

describe('microdata Product-scope disambiguation', () => {
  it('two Product scopes, neither name matches og:title → microdata returns null', () => {
    const doc = makeDoc(`
      <html><head>
        <meta property="og:title" content="Sony Bravia 8 OLED 65-inch Smart TV">
      </head><body>
        <div itemscope itemtype="https://schema.org/Product">
          <span itemprop="name">HDMI Cable Premium 6 ft</span>
          <span itemprop="price" content="39.99">$39.99</span>
        </div>
        <div itemscope itemtype="https://schema.org/Product">
          <span itemprop="name">Surge Protector Power Bar</span>
          <span itemprop="price" content="54.99">$54.99</span>
        </div>
      </body></html>
    `);

    const { attempts } = extractWithLog(doc);
    const microdata = attempts.find((a) => a.method === 'microdata')!;
    expect(microdata.success).toBe(false);
    expect(microdata.price).toBeNull();
  });

  it('two Product scopes, one name matches og:title → that scope is selected', () => {
    const doc = makeDoc(`
      <html><head>
        <meta property="og:title" content="Sony Bravia 8 OLED 65-inch Smart TV">
      </head><body>
        <div itemscope itemtype="https://schema.org/Product">
          <span itemprop="name">HDMI Cable Premium 6 ft</span>
          <span itemprop="price" content="39.99">$39.99</span>
          <meta itemprop="priceCurrency" content="CAD">
        </div>
        <div itemscope itemtype="https://schema.org/Product">
          <span itemprop="name">Sony Bravia 8 OLED 65-inch</span>
          <span itemprop="price" content="2199.99">$2199.99</span>
          <meta itemprop="priceCurrency" content="CAD">
        </div>
      </body></html>
    `);

    const { result, attempts } = extractWithLog(doc);
    const microdata = attempts.find((a) => a.method === 'microdata')!;
    expect(microdata.success).toBe(true);
    expect(result?.method).toBe('microdata');
    expect(result?.price).toBe('2199.99');
    expect(result?.currency).toBe('CAD');
  });

  it('two Product scopes, both names match og:title (tie) → microdata returns null', () => {
    const doc = makeDoc(`
      <html><head>
        <meta property="og:title" content="Sony Bravia 8 OLED Smart TV">
      </head><body>
        <div itemscope itemtype="https://schema.org/Product">
          <span itemprop="name">Sony Bravia 8 OLED Smart TV</span>
          <span itemprop="price" content="2199.99">$2199.99</span>
        </div>
        <div itemscope itemtype="https://schema.org/Product">
          <span itemprop="name">Sony Bravia 8 OLED Smart TV</span>
          <span itemprop="price" content="2299.99">$2299.99</span>
        </div>
      </body></html>
    `);

    const { attempts } = extractWithLog(doc);
    const microdata = attempts.find((a) => a.method === 'microdata')!;
    expect(microdata.success).toBe(false);
  });

  it('single priced scope whose name does NOT match og:title → microdata returns null (no cross-sell guess)', () => {
    // Arrange — BestBuy.ca-shaped: main iPad PDP has no microdata price
    // (likely JSON-LD only); a cross-sell add-on carries the lone priced scope.
    // Verdict should be MISS, not a wrong-price PASS.
    const doc = makeDoc(`
      <html><head>
        <meta property="og:title" content="Apple iPad A16 11&quot; 128GB Wi-Fi (11th Generation) - Blue">
      </head><body>
        <div itemscope itemtype="https://schema.org/Product">
          <span itemprop="name">Geek Squad Protection Plan</span>
          <span itemprop="price" content="94.00">$94.00</span>
          <meta itemprop="priceCurrency" content="CAD">
        </div>
      </body></html>
    `);

    const { attempts } = extractWithLog(doc);
    const microdata = attempts.find((a) => a.method === 'microdata')!;
    expect(microdata.success).toBe(false);
    expect(microdata.price).toBeNull();
  });

  it('single priced scope WITH matching name → microdata still passes (no regression)', () => {
    // Arrange — typical retail PDP with one product itemscope whose name
    // overlaps the page title. Tightening must not affect this happy path.
    const doc = makeDoc(`
      <html><head>
        <meta property="og:title" content="Sony Bravia 8 OLED 65-inch Smart TV">
      </head><body>
        <div itemscope itemtype="https://schema.org/Product">
          <span itemprop="name">Sony Bravia 8 OLED 65-inch</span>
          <span itemprop="price" content="2199.99">$2199.99</span>
          <meta itemprop="priceCurrency" content="CAD">
        </div>
      </body></html>
    `);

    const { result } = extractWithLog(doc);
    expect(result?.method).toBe('microdata');
    expect(result?.price).toBe('2199.99');
    expect(result?.currency).toBe('CAD');
  });

  it('single priced scope, no title metadata → accepted (legacy preserved on metadata-poor pages)', () => {
    // Arrange — a metadata-poor page (no og:title, no doc.title) with one
    // product itemscope. Refusing here would regress existing behaviour for
    // sites that ship microdata-only without OG/title tags.
    const doc = makeDoc(`
      <html><body>
        <div itemscope itemtype="https://schema.org/Product">
          <span itemprop="name">A Product</span>
          <span itemprop="price" content="42.00">$42.00</span>
        </div>
      </body></html>
    `);

    const { result } = extractWithLog(doc);
    expect(result?.method).toBe('microdata');
    expect(result?.price).toBe('42.00');
  });

  it('short scope name (< 8 chars) does not match longer og:title even as substring', () => {
    const doc = makeDoc(`
      <html><head>
        <meta property="og:title" content="Sony Bravia 8 OLED 65-inch Smart TV">
      </head><body>
        <div itemscope itemtype="https://schema.org/Product">
          <span itemprop="name">TV</span>
          <span itemprop="price" content="39.99">$39.99</span>
        </div>
        <div itemscope itemtype="https://schema.org/Product">
          <span itemprop="name">Sony Bravia 8 OLED 65-inch</span>
          <span itemprop="price" content="2199.99">$2199.99</span>
          <meta itemprop="priceCurrency" content="CAD">
        </div>
      </body></html>
    `);

    const { result } = extractWithLog(doc);
    expect(result?.method).toBe('microdata');
    expect(result?.price).toBe('2199.99');
  });

  it('falls back to og:title via document title when og:title is absent', () => {
    const doc = makeDoc(`
      <html><head>
        <title>Sony Bravia 8 OLED 65-inch Smart TV — Best Buy CA</title>
      </head><body>
        <div itemscope itemtype="https://schema.org/Product">
          <span itemprop="name">HDMI Cable Premium 6 ft</span>
          <span itemprop="price" content="39.99">$39.99</span>
        </div>
        <div itemscope itemtype="https://schema.org/Product">
          <span itemprop="name">Sony Bravia 8 OLED 65-inch</span>
          <span itemprop="price" content="2199.99">$2199.99</span>
        </div>
      </body></html>
    `);

    const { result } = extractWithLog(doc);
    expect(result?.method).toBe('microdata');
    expect(result?.price).toBe('2199.99');
  });

  it('no Product itemscope around price → legacy first-match still works', () => {
    const doc = makeDoc(`
      <html><body>
        <span itemprop="price" content="42.00">$42.00</span>
      </body></html>
    `);

    const { result } = extractWithLog(doc);
    expect(result?.method).toBe('microdata');
    expect(result?.price).toBe('42.00');
  });

  const itemtypeVariants = [
    'http://schema.org/Product',
    'https://schema.org/Product',
    'https://schema.org/Product/',
    'https://schema.org/IndividualProduct',
    'https://schema.org/ProductModel',
    'https://schema.org/SomeProducts',
    'https://schema.org/Vehicle',
    'https://schema.org/Drug',
    'https://schema.org/DietarySupplement',
  ];

  for (const itemtype of itemtypeVariants) {
    it(`accepts itemtype variant: ${itemtype}`, () => {
      const doc = makeDoc(`
        <html><body>
          <div itemscope itemtype="${itemtype}">
            <span itemprop="price" content="123.45">$123.45</span>
          </div>
          <div itemscope itemtype="https://schema.org/Product">
            <span itemprop="name">Recommended accessory item</span>
            <span itemprop="price" content="9.99">$9.99</span>
          </div>
        </body></html>
      `);

      const { attempts } = extractWithLog(doc);
      const microdata = attempts.find((a) => a.method === 'microdata')!;
      // Two Product-family scopes, no og:title/title → microdata returns null
      // (unable to disambiguate). What matters: the variant itemtype was
      // recognised as Product-family, so the second scope did not just win
      // by being the only candidate.
      expect(microdata.success).toBe(false);
    });
  }

  it('accepts space-separated multi-typed itemtype', () => {
    const doc = makeDoc(`
      <html><body>
        <div itemscope itemtype="https://schema.org/Thing https://schema.org/Product">
          <span itemprop="price" content="77.77">$77.77</span>
        </div>
      </body></html>
    `);

    const { result } = extractWithLog(doc);
    expect(result?.method).toBe('microdata');
    expect(result?.price).toBe('77.77');
  });
});

describe('variant-aware extraction (ProductGroup.hasVariant)', () => {
  function makeMecLikeDoc(): Document {
    const html = `
      <html><head>
      <script type="application/ld+json">${JSON.stringify({
        '@type': 'ProductGroup',
        name: 'AQUANATOR Rain Jacket',
        variesBy: ['color', 'size'],
        offers: { '@type': 'Offer', availability: 'https://schema.org/InStock' },
        hasVariant: [
          {
            '@type': 'Product',
            name: 'Black - Small',
            color: 'Black',
            size: 'Small',
            url: 'https://example.test/jacket?colour=Black',
            offers: {
              '@type': 'Offer',
              price: 139.95,
              priceCurrency: 'CAD',
              availability: 'https://schema.org/InStock',
              priceValidUntil: '2099-01-01',
            },
          },
          {
            '@type': 'Product',
            name: 'Black - Large',
            color: 'Black',
            size: 'Large',
            url: 'https://example.test/jacket?colour=Black',
            offers: {
              '@type': 'Offer',
              price: 139.95,
              priceCurrency: 'CAD',
              availability: 'https://schema.org/InStock',
              priceValidUntil: '2099-01-01',
            },
          },
          {
            '@type': 'Product',
            name: 'Deep Navy/Arctic Moss - Small',
            color: 'Deep Navy/Arctic Moss',
            size: 'Small',
            offers: {
              '@type': 'Offer',
              price: 104.96,
              priceCurrency: 'CAD',
              availability: 'https://schema.org/InStock',
              priceSpecification: { '@type': 'PriceSpecification', price: 139.95 },
            },
          },
          {
            '@type': 'Product',
            name: 'Deep Navy/Arctic Moss - Medium',
            color: 'Deep Navy/Arctic Moss',
            size: 'Medium',
            offers: {
              '@type': 'Offer',
              price: 104.96,
              priceCurrency: 'CAD',
              availability: 'https://schema.org/InStock',
              priceSpecification: { '@type': 'PriceSpecification', price: 139.95 },
            },
          },
          {
            '@type': 'Product',
            name: 'Alder - Small',
            color: 'Alder',
            size: 'Small',
            offers: {
              '@type': 'Offer',
              price: 83.97,
              priceCurrency: 'CAD',
              availability: 'https://schema.org/OutOfStock',
            },
          },
          {
            '@type': 'Product',
            name: 'Alder - Large',
            color: 'Alder',
            size: 'Large',
            offers: {
              '@type': 'Offer',
              price: 83.97,
              priceCurrency: 'CAD',
              availability: 'https://schema.org/InStock',
            },
          },
        ],
      })}</script>
      </head><body></body></html>`;
    return makeDoc(html);
  }

  it('returns first variant when no ctx (regression guard for current behaviour)', () => {
    const doc = makeMecLikeDoc();
    const { result } = extractWithLog(doc);
    expect(result?.price).toBe('139.95');
    expect(result?.variantMatch).toBeUndefined();
  });

  it('matches by URL query param (?colour=Deep+Navy%2FArctic+Moss)', () => {
    const doc = makeMecLikeDoc();
    const { result } = extractWithLog(doc, {
      pageUrl: 'https://example.test/jacket?colour=Deep+Navy%2FArctic+Moss',
    });
    expect(result?.price).toBe('104.96');
    expect(result?.currency).toBe('CAD');
    expect(result?.variantMatch?.source).toBe('url_query');
    expect(result?.variantAttributes).toMatchObject({ color: 'Deep Navy/Arctic Moss' });
    expect(result?.listPrice).toBe('139.95');
  });

  it('matches by exact variantAttributes', () => {
    const doc = makeMecLikeDoc();
    const { result } = extractWithLog(doc, {
      pageUrl: 'https://example.test/jacket',
      variantAttributes: { color: 'Deep Navy/Arctic Moss', size: 'Medium' },
    });
    expect(result?.price).toBe('104.96');
    expect(result?.variantMatch?.source).toBe('input_attributes');
    expect(result?.variantAttributes).toEqual({ color: 'Deep Navy/Arctic Moss', size: 'Medium' });
  });

  it('matches by variant.url exact match', () => {
    const doc = makeMecLikeDoc();
    const { result } = extractWithLog(doc, {
      pageUrl: 'https://example.test/jacket?colour=Black',
    });
    expect(result?.variantMatch?.source).toBe('variant_url');
    expect(result?.price).toBe('139.95');
  });

  it('falls back to variant[0] on no-match (preserves legacy behaviour)', () => {
    const doc = makeMecLikeDoc();
    const { result } = extractWithLog(doc, {
      pageUrl: 'https://example.test/jacket?colour=NonExistent',
    });
    expect(result?.price).toBe('139.95');
    expect(result?.variantMatch).toBeUndefined();
  });

  it('skips out-of-stock variant when in-stock alternative scores equally', () => {
    const doc = makeMecLikeDoc();
    const { result } = extractWithLog(doc, {
      variantAttributes: { color: 'Alder' },
    });
    expect(result?.price).toBe('83.97');
  });

  it('respects priceValidUntil when alternatives are non-expired', () => {
    const doc = makeDoc(
      `<html><head><script type="application/ld+json">${JSON.stringify({
        '@type': 'ProductGroup',
        hasVariant: [
          {
            '@type': 'Product',
            name: 'A',
            color: 'Red',
            offers: {
              '@type': 'Offer',
              price: 50,
              priceCurrency: 'USD',
              priceValidUntil: '2000-01-01',
            },
          },
          {
            '@type': 'Product',
            name: 'B',
            color: 'Red',
            offers: {
              '@type': 'Offer',
              price: 60,
              priceCurrency: 'USD',
              priceValidUntil: '2099-01-01',
            },
          },
        ],
      })}</script></head><body></body></html>`
    );
    const { result } = extractWithLog(doc, { variantAttributes: { color: 'Red' } });
    expect(result?.price).toBe('60');
  });

  it('accepts expired offer when no non-expired alternative exists', () => {
    const doc = makeDoc(
      `<html><head><script type="application/ld+json">${JSON.stringify({
        '@type': 'ProductGroup',
        hasVariant: [
          {
            '@type': 'Product',
            name: 'A',
            color: 'Red',
            offers: {
              '@type': 'Offer',
              price: 50,
              priceCurrency: 'USD',
              priceValidUntil: '2000-01-01',
            },
          },
        ],
      })}</script></head><body></body></html>`
    );
    const { result } = extractWithLog(doc, { variantAttributes: { color: 'Red' } });
    expect(result?.price).toBe('50');
  });

  it('single-variant ProductGroup unchanged', () => {
    const doc = makeDoc(
      `<html><head><script type="application/ld+json">${JSON.stringify({
        '@type': 'ProductGroup',
        hasVariant: [
          {
            '@type': 'Product',
            name: 'Solo',
            offers: { '@type': 'Offer', price: 19.99, priceCurrency: 'EUR' },
          },
        ],
      })}</script></head><body></body></html>`
    );
    const { result } = extractWithLog(doc);
    expect(result?.price).toBe('19.99');
    expect(result?.currency).toBe('EUR');
  });

  it('top-level concrete Offer wins over hasVariant when no ctx-match', () => {
    const doc = makeDoc(
      `<html><head><script type="application/ld+json">${JSON.stringify({
        '@type': 'ProductGroup',
        offers: { '@type': 'Offer', price: 99.99, priceCurrency: 'USD' },
        hasVariant: [
          {
            '@type': 'Product',
            offers: { '@type': 'Offer', price: 50, priceCurrency: 'USD' },
          },
        ],
      })}</script></head><body></body></html>`
    );
    const { result } = extractWithLog(doc);
    expect(result?.price).toBe('99.99');
  });

  it('ctx-match overrides top-level Offer for ProductGroup', () => {
    const doc = makeDoc(
      `<html><head><script type="application/ld+json">${JSON.stringify({
        '@type': 'ProductGroup',
        offers: { '@type': 'Offer', price: 99.99, priceCurrency: 'USD' },
        hasVariant: [
          {
            '@type': 'Product',
            color: 'Blue',
            offers: { '@type': 'Offer', price: 50, priceCurrency: 'USD' },
          },
        ],
      })}</script></head><body></body></html>`
    );
    const { result } = extractWithLog(doc, { variantAttributes: { color: 'Blue' } });
    expect(result?.price).toBe('50');
    expect(result?.variantMatch?.source).toBe('input_attributes');
  });

  it('does not return variantMatch on plain Product (non-ProductGroup) pages', () => {
    const doc = makeDoc(
      `<html><head><script type="application/ld+json">${JSON.stringify({
        '@type': 'Product',
        name: 'Plain',
        offers: { '@type': 'Offer', price: 10, priceCurrency: 'USD' },
      })}</script></head><body></body></html>`
    );
    const { result } = extractWithLog(doc, { pageUrl: 'https://x.test/?colour=anything' });
    expect(result?.price).toBe('10');
    expect(result?.variantMatch).toBeUndefined();
  });

  it('title falls back to ProductGroup name when matcher is partial (no variant[0] leak)', () => {
    const doc = makeDoc(
      `<html><head><script type="application/ld+json">${JSON.stringify({
        '@type': 'ProductGroup',
        name: 'AQUANATOR Rain Jacket',
        variesBy: ['color', 'size'],
        hasVariant: [
          {
            '@type': 'Product',
            name: 'Black - X-Small',
            color: 'Black',
            size: 'X-Small',
            offers: {
              '@type': 'Offer',
              price: 139.95,
              priceCurrency: 'CAD',
              availability: 'https://schema.org/InStock',
            },
          },
          {
            '@type': 'Product',
            name: 'Black - Medium',
            color: 'Black',
            size: 'Medium',
            offers: {
              '@type': 'Offer',
              price: 139.95,
              priceCurrency: 'CAD',
              availability: 'https://schema.org/InStock',
            },
          },
        ],
      })}</script></head><body></body></html>`
    );

    const { result } = extractWithLog(doc, { variantAttributes: { color: 'Black' } });

    expect(result?.title).toBe('AQUANATOR Rain Jacket');
  });

  it('uses variant.name when the matcher resolves all axes', () => {
    const doc = makeDoc(
      `<html><head><script type="application/ld+json">${JSON.stringify({
        '@type': 'ProductGroup',
        name: 'AQUANATOR Rain Jacket',
        variesBy: ['color', 'size'],
        hasVariant: [
          {
            '@type': 'Product',
            name: 'Black - Medium',
            color: 'Black',
            size: 'Medium',
            offers: {
              '@type': 'Offer',
              price: 139.95,
              priceCurrency: 'CAD',
              availability: 'https://schema.org/InStock',
            },
          },
        ],
      })}</script></head><body></body></html>`
    );

    const { result } = extractWithLog(doc, {
      variantAttributes: { color: 'Black', size: 'Medium' },
    });

    expect(result?.title).toBe('Black - Medium');
  });

  it('strips Schema.org URL-form variesBy when matching axes (style-color pattern)', () => {
    const doc = makeDoc(
      `<html><head><script type="application/ld+json">${JSON.stringify({
        '@type': 'ProductGroup',
        name: 'Tiempo',
        variesBy: ['https://schema.org/color', 'https://schema.org/size'],
        hasVariant: [
          {
            '@type': 'Product',
            name: 'Black 9.5',
            color: 'Black',
            size: '9.5',
            offers: { '@type': 'Offer', price: 185, priceCurrency: 'USD' },
          },
        ],
      })}</script></head><body></body></html>`
    );

    const { result } = extractWithLog(doc, {
      variantAttributes: { color: 'Black', size: '9.5' },
    });

    expect(result?.price).toBe('185');
    expect(result?.title).toBe('Black 9.5');
  });

  it('color/colour alias normalisation', () => {
    const doc = makeDoc(
      `<html><head><script type="application/ld+json">${JSON.stringify({
        '@type': 'ProductGroup',
        hasVariant: [
          {
            '@type': 'Product',
            colour: 'Navy',
            offers: { '@type': 'Offer', price: 30, priceCurrency: 'USD' },
          },
          {
            '@type': 'Product',
            colour: 'Black',
            offers: { '@type': 'Offer', price: 40, priceCurrency: 'USD' },
          },
        ],
      })}</script></head><body></body></html>`
    );
    const { result } = extractWithLog(doc, { variantAttributes: { color: 'Black' } });
    expect(result?.price).toBe('40');
  });
});

describe('variant-aware extraction (audience axis from URL path)', () => {
  function makeAgeGroupsDoc(): Document {
    // style-color-shaped ProductGroup: same silhouette across age buckets,
    // names carry the audience token (Baby/Toddler, Little Kids, Big Kids, Men's).
    return makeDoc(
      `<html><head><script type="application/ld+json">${JSON.stringify({
        '@type': 'ProductGroup',
        name: 'Air Jordan 1 Retro Low OG',
        hasVariant: [
          {
            '@type': 'Product',
            name: 'Air Jordan 1 Retro Low OG Baby/Toddler Shoes',
            offers: { '@type': 'Offer', price: 65, priceCurrency: 'USD' },
          },
          {
            '@type': 'Product',
            name: "Air Jordan 1 Retro Low OG Little Kids' Shoes",
            offers: { '@type': 'Offer', price: 85, priceCurrency: 'USD' },
          },
          {
            '@type': 'Product',
            name: "Air Jordan 1 Retro Low OG Big Kids' Shoes",
            offers: { '@type': 'Offer', price: 95, priceCurrency: 'USD' },
          },
          {
            '@type': 'Product',
            name: "Air Jordan 1 Retro Low OG Men's Shoes",
            offers: { '@type': 'Offer', price: 145, priceCurrency: 'USD' },
          },
        ],
      })}</script></head><body></body></html>`
    );
  }

  it("picks the men's variant when URL path contains /mens-shoes/", () => {
    // Arrange
    const doc = makeAgeGroupsDoc();

    // Act
    const { result } = extractWithLog(doc, {
      pageUrl:
        'https://www.stylecolor.com/t/air-jordan-1-retro-low-og-banned-mens-shoes-9ceTZAxR/IW6276-001',
    });

    // Assert
    expect(result?.price).toBe('145');
    expect(result?.variantMatch?.source).toBe('url_audience');
    expect(result?.variantMatch?.knownAxes).toContain('audience');
  });

  it('picks the big-kids variant when URL path contains /big-kids/', () => {
    // Arrange
    const doc = makeAgeGroupsDoc();

    // Act
    const { result } = extractWithLog(doc, {
      pageUrl:
        'https://www.stylecolor.com/t/air-jordan-1-retro-low-og-big-kids-shoes-abcdef/IW6276-002',
    });

    // Assert — Big Kids → kids audience token; matches the kids-named variant
    expect(result?.price).toBe('95');
    expect(result?.variantMatch?.source).toBe('url_audience');
  });

  it('falls through to first-priced variant when no audience token in URL', () => {
    // Arrange — generic path without audience token; preserves legacy behaviour
    const doc = makeAgeGroupsDoc();

    // Act
    const { result } = extractWithLog(doc, {
      pageUrl: 'https://www.stylecolor.com/t/air-jordan-1-retro-low-og/IW6276-001',
    });

    // Assert — first-priced variant in document order (Baby/Toddler)
    expect(result?.price).toBe('65');
    expect(result?.variantMatch).toBeUndefined();
  });

  it('does not engage audience matcher on non-audience ProductGroup (storage variants)', () => {
    // Arrange — Apple-shaped ProductGroup with storage variants; no audience axis
    const doc = makeDoc(
      `<html><head><script type="application/ld+json">${JSON.stringify({
        '@type': 'ProductGroup',
        name: 'iPhone 16',
        hasVariant: [
          {
            '@type': 'Product',
            name: 'iPhone 16 128GB',
            offers: { '@type': 'Offer', price: 799, priceCurrency: 'USD' },
          },
          {
            '@type': 'Product',
            name: 'iPhone 16 256GB',
            offers: { '@type': 'Offer', price: 899, priceCurrency: 'USD' },
          },
        ],
      })}</script></head><body></body></html>`
    );

    // Act — URL has no audience token; audience strategy must not match
    const { result } = extractWithLog(doc, {
      pageUrl: 'https://www.apple.com/shop/buy-iphone/iphone-16',
    });

    // Assert — fallback returns first-priced variant; no url_audience match
    expect(result?.price).toBe('799');
    expect(result?.variantMatch).toBeUndefined();
  });
});

describe('extractProductMeta', () => {
  it('extracts OG image', () => {
    const doc = makeDoc(`
      <html><head>
        <meta property="og:image" content="https://example.com/img.jpg">
      </head><body></body></html>
    `);

    const meta = extractProductMeta(doc);
    expect(meta.imageUrl).toBe('https://example.com/img.jpg');
  });

  it('extracts brand from JSON-LD', () => {
    const doc = makeDoc(`
      <html><head>
        <script type="application/ld+json">
          {"@type":"Product","brand":{"name":"Acme"}}
        </script>
      </head><body></body></html>
    `);

    const meta = extractProductMeta(doc);
    expect(meta.brand).toBe('Acme');
  });

  it('extracts rating from JSON-LD', () => {
    const doc = makeDoc(`
      <html><head>
        <script type="application/ld+json">
          {"@type":"Product","aggregateRating":{"ratingValue":"4.5","reviewCount":"120"}}
        </script>
      </head><body></body></html>
    `);

    const meta = extractProductMeta(doc);
    expect(meta.rating).toEqual({ value: 4.5, count: 120 });
  });

  it('extracts organization from JSON-LD', () => {
    const doc = makeDoc(`
      <html><head>
        <script type="application/ld+json">
          {"@type":"Organization","name":"TestCo","telephone":"+1-555-123"}
        </script>
      </head><body></body></html>
    `);

    const meta = extractProductMeta(doc);
    expect(meta.organization?.name).toBe('TestCo');
    expect(meta.organization?.telephone).toBe('+1-555-123');
  });

  it('falls back to microdata for brand', () => {
    const doc = makeDoc(`
      <html><body>
        <span itemprop="brand" content="FallbackBrand"></span>
      </body></html>
    `);

    const meta = extractProductMeta(doc);
    expect(meta.brand).toBe('FallbackBrand');
  });

  it('reads Open Graph product:availability when no JSON-LD/microdata availability', () => {
    // Arrange — OG-only availability page
    const doc = makeDoc(`
      <html><head>
        <meta property="product:availability" content="instock">
      </head><body></body></html>
    `);

    // Act
    const meta = extractProductMeta(doc);

    // Assert — pipeline now agrees with the content-script structured reader
    expect(meta.availability).toBe('in_stock');
  });

  it('normalizes an out-of-stock og:availability shape', () => {
    // Arrange
    const doc = makeDoc(`
      <html><head>
        <meta property="og:availability" content="out of stock">
      </head><body></body></html>
    `);

    // Act / Assert
    expect(extractProductMeta(doc).availability).toBe('out_of_stock');
  });

  it('keeps JSON-LD availability precedence over conflicting OG availability', () => {
    // Arrange — JSON-LD OutOfStock + OG instock; OG fallback must only fire when unset
    const doc = makeDoc(`
      <html><head>
        <script type="application/ld+json">
          {"@type":"Product","offers":{"@type":"Offer","availability":"https://schema.org/OutOfStock"}}
        </script>
        <meta property="product:availability" content="instock">
      </head><body></body></html>
    `);

    // Act / Assert
    expect(extractProductMeta(doc).availability).toBe('out_of_stock');
  });
});

describe('extractStructuredAvailability', () => {
  it('resolves JSON-LD top-level offer InStock to in_stock', () => {
    // Arrange
    const doc = makeDoc(`
      <html><head>
        <script type="application/ld+json">
          {"@type":"Product","offers":{"@type":"Offer","availability":"http://schema.org/InStock"}}
        </script>
      </head><body></body></html>
    `);

    // Act / Assert
    expect(extractStructuredAvailability(doc)).toBe('in_stock');
  });

  it('resolves JSON-LD top-level offer OutOfStock to out_of_stock', () => {
    // Arrange
    const doc = makeDoc(`
      <html><head>
        <script type="application/ld+json">
          {"@type":"Product","offers":{"@type":"Offer","availability":"https://schema.org/OutOfStock"}}
        </script>
      </head><body></body></html>
    `);

    // Act / Assert
    expect(extractStructuredAvailability(doc)).toBe('out_of_stock');
  });

  it('resolves an AggregateOffer availability', () => {
    // Arrange
    const doc = makeDoc(`
      <html><head>
        <script type="application/ld+json">
          {"@type":"Product","offers":{"@type":"AggregateOffer","lowPrice":"10","availability":"https://schema.org/InStock"}}
        </script>
      </head><body></body></html>
    `);

    // Act / Assert
    expect(extractStructuredAvailability(doc)).toBe('in_stock');
  });

  it('falls back to Open Graph product:availability', () => {
    // Arrange
    const doc = makeDoc(`
      <html><head>
        <meta property="product:availability" content="instock">
      </head><body></body></html>
    `);

    // Act / Assert
    expect(extractStructuredAvailability(doc)).toBe('in_stock');
  });

  it('falls back to microdata itemprop="availability"', () => {
    // Arrange
    const doc = makeDoc(`
      <html><body>
        <link itemprop="availability" href="https://schema.org/OutOfStock">
      </body></html>
    `);

    // Act / Assert
    expect(extractStructuredAvailability(doc)).toBe('out_of_stock');
  });

  it('returns unknown when no structured availability is present', () => {
    // Arrange
    const doc = makeDoc('<html><body><div class="price">$10</div></body></html>');

    // Act / Assert
    expect(extractStructuredAvailability(doc)).toBe('unknown');
  });

  it('is out of stock when every hasVariant offer is', () => {
    const doc = makeDoc(`
      <html><head>
        <script type="application/ld+json">
          {"@type":"ProductGroup","name":"Group",
           "hasVariant":[
             {"@type":"Product","offers":{"@type":"Offer","availability":"https://schema.org/OutOfStock"}},
             {"@type":"Product","offers":{"@type":"Offer","availability":"https://schema.org/OutOfStock"}}
           ]}
        </script>
      </head><body></body></html>
    `);

    expect(extractStructuredAvailability(doc)).toBe('out_of_stock');
  });
});

describe('normaliseAxisToken', () => {
  it('strips Schema.org URL prefix (style-color pattern)', () => {
    expect(normaliseAxisToken('https://schema.org/color')).toBe('color');
    expect(normaliseAxisToken('http://schema.org/size')).toBe('size');
  });

  it('lowercases', () => {
    expect(normaliseAxisToken('Color')).toBe('color');
    expect(normaliseAxisToken('SIZE')).toBe('size');
  });

  it('aliases colour → color', () => {
    expect(normaliseAxisToken('colour')).toBe('color');
    expect(normaliseAxisToken('https://schema.org/Colour')).toBe('color');
  });

  it('passes through bare axis names', () => {
    expect(normaliseAxisToken('material')).toBe('material');
  });
});

describe('readVariesByFromJsonLd', () => {
  function makeDocWithJsonLd(payload: unknown): Document {
    return new DOMParser().parseFromString(
      `<html><head><script type="application/ld+json">${JSON.stringify(payload)}</script></head><body></body></html>`,
      'text/html'
    );
  }

  it('returns axes from a ProductGroup, normalised', () => {
    const doc = makeDocWithJsonLd({
      '@type': 'ProductGroup',
      variesBy: ['https://schema.org/color', 'Size'],
      hasVariant: [],
    });

    expect(readVariesByFromJsonLd(doc)).toEqual(['color', 'size']);
  });

  it('returns undefined when no ProductGroup is present', () => {
    const doc = makeDocWithJsonLd({
      '@type': 'Product',
      name: 'Plain',
    });

    expect(readVariesByFromJsonLd(doc)).toBeUndefined();
  });

  it('skips malformed JSON gracefully', () => {
    const doc = new DOMParser().parseFromString(
      `<html><head><script type="application/ld+json">{not json</script></head><body></body></html>`,
      'text/html'
    );

    expect(readVariesByFromJsonLd(doc)).toBeUndefined();
  });
});

describe('normalizeAvailability', () => {
  it('normalizes InStock', () => {
    expect(normalizeAvailability('InStock')).toBe('in_stock');
  });

  it('normalizes schema.org URL', () => {
    expect(normalizeAvailability('https://schema.org/InStock')).toBe('in_stock');
  });

  it('normalizes OutOfStock', () => {
    expect(normalizeAvailability('OutOfStock')).toBe('out_of_stock');
  });

  it('normalizes BackOrder', () => {
    expect(normalizeAvailability('BackOrder')).toBe('back_order');
  });

  it('normalizes PreOrder', () => {
    expect(normalizeAvailability('PreOrder')).toBe('back_order');
  });

  it('normalizes Discontinued', () => {
    expect(normalizeAvailability('Discontinued')).toBe('discontinued');
  });

  it('returns unknown for null', () => {
    expect(normalizeAvailability(null)).toBe('unknown');
  });

  it('returns unknown for undefined', () => {
    expect(normalizeAvailability(undefined)).toBe('unknown');
  });

  it('returns unknown for unrecognized value', () => {
    expect(normalizeAvailability('SomethingElse')).toBe('unknown');
  });
});

describe('microdata of a product with a short name', () => {
  const read = (title: string) =>
    extractWithLog(
      makeDoc(`<html><head><title>${title}</title></head><body>
        <div itemscope itemtype="https://schema.org/Product">
          <span itemprop="name">Jacket</span>
          <span itemprop="price" content="120">$120</span>
        </div></body></html>`)
    ).result?.price;

  it.each(['Jacket', 'Jacket | Shop', 'Shop – Jacket', 'Jacket - Shop'])(
    'reads it: %s',
    (title) => {
      expect(read(title)).toBe('120');
    }
  );

  it.each(['Winter Jacket | Shop', 'Jackets | Shop', 'Jacket-Trousers'])(
    'leaves out what may be another product: %s',
    (title) => {
      expect(read(title)).toBeUndefined();
    }
  );
});

describe('JSON-LD that contradicts Open Graph', () => {
  const read = (product: object, ogStock: string, ctx?: { variantId: string }) =>
    extractWithLog(
      makeDoc(`<html><head><meta property="product:availability" content="${ogStock}">
        <script type="application/ld+json">${JSON.stringify({ '@type': 'Product', name: 'Blender', ...product })}</script>
        </head><body></body></html>`),
      ctx
    ).availability;
  const offer = (stock: string, url = 'https://shop.example.com/a') => ({
    '@type': 'Offer',
    price: 99,
    url,
    availability: `https://schema.org/${stock}`,
  });

  it('is sold out when Open Graph says so of a product with one offer', () => {
    expect(read({ offers: offer('InStock') }, 'out of stock')).toBe('out_of_stock');
  });

  it('keeps the stock of a tracked variant: Open Graph describes the default one', () => {
    expect(read({ offers: offer('InStock') }, 'out of stock', { variantId: '7' })).toBe('in_stock');
  });

  it('is sold out when only the JSON-LD says so', () => {
    expect(read({ offers: offer('OutOfStock') }, 'in stock')).toBe('out_of_stock');
  });

  it('keeps the stock of variants: Open Graph describes one of them', () => {
    const offers = [offer('OutOfStock'), offer('InStock', 'https://shop.example.com/b')];
    expect(read({ offers }, 'out of stock')).toBe('in_stock');
    const range = { '@type': 'AggregateOffer', lowPrice: 5, availability: 'InStock' };
    expect(read({ offers: range }, 'out of stock')).toBe('in_stock');
  });
});

describe('a size the page writes in another way', () => {
  const read = (size: string, listed: string[]) => {
    const hasVariant = listed.map((label, i) => ({
      '@type': 'Product',
      size: label,
      offers: { price: 10 + i, availability: i === 0 ? 'InStock' : 'OutOfStock' },
    }));
    const data = { '@type': 'ProductGroup', name: 'Jacket', hasVariant };
    const { result, availability, trackedVariant } = extractWithLog(
      makeDoc(`<script type="application/ld+json">${JSON.stringify(data)}</script>`),
      { variantAttributes: { Size: size } }
    );
    return [result?.price, availability, trackedVariant];
  };

  it('finds it', () => {
    expect(read('Medium', ['S', 'M'])).toEqual(['11', 'out_of_stock', 'listed']);
    expect(read('EU 42', ['42', '43'])).toEqual(['10', 'in_stock', 'listed']);
  });

  it('prefers the same spelling', () => {
    expect(read('42', ['EU 42', '42'])).toEqual(['11', 'out_of_stock', 'listed']);
  });

  it('does not choose between two', () => {
    expect(read('M', ['Medium', 'Size M'])).toEqual([undefined, 'unknown', 'not_listed']);
  });
});
