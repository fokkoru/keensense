import { describe, it, expect } from 'vitest';
import { extractStructuredAvailability } from '../shared/extraction';
import { collectJsonLdFlags, detectAvailabilityMulti } from './page-extraction';

// The live document: getComputedStyle() returns no styles in one made by DOMParser.
function makeDoc(html: string): Document {
  document.documentElement.innerHTML = html;
  return document;
}

const detect = (doc: Document) => detectAvailabilityMulti(doc, extractStructuredAvailability(doc));

describe('detectAvailabilityMulti — variant-picker exclusion', () => {
  it('ignores a size-grid button that has a -sold-out class', () => {
    // Arrange — Shopify-themed per-size button inside a variant picker
    const doc = makeDoc(`
      <html><body>
        <div class="page">
          <div class="price">$295</div>
          <button class="js-variant-size-btn -sold-out" data-variant-id="47073686290737">
            <span>M7</span><span>Sold out</span>
          </button>
        </div>
      </body></html>
    `);

    // Act
    const result = detect(doc);

    // Assert — the button is a variant-picker descendant; should not surface as product OOS
    expect(result).toBeUndefined();
  });

  it('still detects an add-to-cart button outside any variant picker', () => {
    // Arrange — typical product-level Sold Out button (e.g. real PDP for a fully-OOS product)
    const doc = makeDoc(`
      <html><body>
        <h1>Product Title</h1>
        <div class="price">$50</div>
        <button class="add-to-cart sold-out">Sold Out</button>
      </body></html>
    `);

    // Act
    const result = detect(doc);

    // Assert
    expect(result).toBeDefined();
    expect(result!.status).toBe('out_of_stock');
    expect(result!.method).toBe('css_class');
  });

  it('lets structured JSON-LD InStock win over a visible sold-out CSS class', () => {
    // Arrange — JSON-LD says InStock, but a visible [class*="sold-out"] element is present
    const doc = makeDoc(`
      <html><head>
        <script type="application/ld+json">
          {"@type":"Product","offers":{"@type":"Offer","availability":"http://schema.org/InStock"}}
        </script>
      </head><body>
        <h1>Product Title</h1>
        <div class="price">$17</div>
        <span class="price__badge price__badge--sold-out">Sold out</span>
      </body></html>
    `);

    // Act
    const result = detect(doc);

    // Assert — Strategy 0 (structured) is authoritative over the CSS heuristic
    expect(result).toBeDefined();
    expect(result!.status).toBe('in_stock');
    expect(result!.method).toBe('structured');
  });

  it('skips OOS markup inside a product form <fieldset> but still surfaces structured availability', () => {
    // Arrange — variant fieldset has a sold-out child, but the product also exposes
    // a structured itemprop=availability=InStock signal at page level
    const doc = makeDoc(`
      <html><body>
        <h1>Product Title</h1>
        <link itemprop="availability" href="https://schema.org/InStock">
        <fieldset class="size-picker">
          <legend>Size</legend>
          <label>
            <input type="radio" value="M" disabled>
            <span class="sold-out">M — Sold out</span>
          </label>
        </fieldset>
      </body></html>
    `);

    // Act
    const result = detect(doc);

    // Assert — Strategy 1 (structured) wins; Strategy 2 must skip the fieldset child
    expect(result).toBeDefined();
    expect(result!.status).toBe('in_stock');
    expect(result!.method).toBe('structured');
  });
});

describe('detectAvailabilityMulti — container text', () => {
  it('skips a cell of a stock table, which is about one variant or shop', () => {
    const doc = makeDoc(
      '<table><tr><td>M</td><td><i class="unavailable">Épuisé</i></td></tr></table>'
    );
    expect(detect(doc)).toBeUndefined();
  });

  it('reads the stock line, not the product container that has a stock class', () => {
    const doc = makeDoc(`
      <div class="product outofstock">
        <h1>Bookmark</h1>
        <p>${'A very good bookmark. '.repeat(6)} Pre-order the next batch by email.</p>
        <p class="stock out-of-stock">Out of stock</p>
      </div>`);
    expect(detect(doc)?.rawText).toBe('Out of stock');
    expect(detect(doc)?.status).toBe('out_of_stock');
  });
});

describe('detectAvailabilityMulti — visibility gating', () => {
  it('skips a sold-out badge hidden via inline display:none (no structured data)', () => {
    // Arrange — Dawn-style decoy badge, hidden, with no JSON-LD/microdata/OG signal
    const doc = makeDoc(`
      <html><body>
        <h1>Product</h1>
        <span class="price">$17</span>
        <span class="price__badge price__badge--sold-out" style="display:none">Sold out</span>
      </body></html>
    `);

    // Act
    const result = detect(doc);

    // Assert — the only OOS signal is hidden; nothing surfaces
    expect(result).toBeUndefined();
  });

  it('skips a sold-out badge hidden via a display:none ancestor', () => {
    // Arrange — badge itself is visible, but a wrapping ancestor is display:none
    const doc = makeDoc(`
      <html><body>
        <h1>Product</h1>
        <span class="price">$17</span>
        <div style="display:none">
          <span class="price__badge price__badge--sold-out">Sold out</span>
        </div>
      </body></html>
    `);

    // Act
    const result = detect(doc);

    // Assert — ancestor walk catches the hidden wrapper
    expect(result).toBeUndefined();
  });

  it('skips a sold-out badge carrying the hidden attribute', () => {
    // Arrange
    const doc = makeDoc(`
      <html><body>
        <h1>Product</h1>
        <span class="price">$17</span>
        <span class="sold-out" hidden>Sold out</span>
      </body></html>
    `);

    // Act / Assert
    expect(detect(doc)).toBeUndefined();
  });

  it('skips a sold-out badge with aria-hidden="true"', () => {
    // Arrange
    const doc = makeDoc(`
      <html><body>
        <h1>Product</h1>
        <span class="price">$17</span>
        <span class="sold-out" aria-hidden="true">Sold out</span>
      </body></html>
    `);

    // Act / Assert
    expect(detect(doc)).toBeUndefined();
  });

  it('combined Dawn regression: structured InStock + OOS hasVariant + hidden badge → in_stock', () => {
    // Arrange — top-level offer InStock, a sold-out variant, and a hidden decoy badge
    const doc = makeDoc(`
      <html><head>
        <script type="application/ld+json">
          {"@type":"ProductGroup","name":"Pure Sleeves",
           "offers":{"@type":"AggregateOffer","lowPrice":"17","priceCurrency":"CAD","availability":"https://schema.org/InStock"},
           "hasVariant":[{"@type":"Product","offers":{"@type":"Offer","availability":"https://schema.org/OutOfStock"}}]}
        </script>
      </head><body>
        <div class="price">CA$17.00</div>
        <span class="price__badge price__badge--sold-out" style="display:none">Sold out</span>
      </body></html>
    `);

    // Act
    const result = detect(doc);

    // Assert — Strategy 0 resolves the top-level InStock; no hasVariant rollup, no decoy read
    expect(result).toBeDefined();
    expect(result!.status).toBe('in_stock');
    expect(result!.method).toBe('structured');
  });
});

function docWithJsonLd(payload: unknown): Document {
  const doc = new DOMParser().parseFromString(
    '<!DOCTYPE html><html><head></head><body></body></html>',
    'text/html'
  );
  const script = doc.createElement('script');
  script.setAttribute('type', 'application/ld+json');
  script.textContent = JSON.stringify(payload);
  doc.head.appendChild(script);
  return doc;
}

describe('collectJsonLdFlags — hasVariant recursion', () => {
  it('reports hasPrice=true when price lives only in hasVariant[].offers', () => {
    // Arrange — ProductGroup with empty top-level offer + priced variants (Helly Hansen shape)
    const doc = docWithJsonLd({
      '@type': 'ProductGroup',
      name: 'Loke Jacket',
      offers: { '@type': 'Offer', availability: 'https://schema.org/InStock' },
      hasVariant: [
        {
          '@type': 'Product',
          offers: {
            '@type': 'Offer',
            price: 130,
            priceCurrency: 'USD',
            availability: 'https://schema.org/InStock',
          },
        },
      ],
    });

    // Act
    const flags = collectJsonLdFlags(doc);

    // Assert
    expect(flags.hasProduct).toBe(true);
    expect(flags.hasPrice).toBe(true);
    expect(flags.hasCurrency).toBe(true);
    expect(flags.hasAvailability).toBe(true);
  });

  it('reports hasPrice=false when no variant has a priced offer', () => {
    // Arrange — ProductGroup with no top-level price + variants without price
    const doc = docWithJsonLd({
      '@type': 'ProductGroup',
      name: 'No-price group',
      hasVariant: [
        { '@type': 'Product', color: 'Black' },
        { '@type': 'Product', color: 'White' },
      ],
    });

    // Act
    const flags = collectJsonLdFlags(doc);

    // Assert
    expect(flags.hasProduct).toBe(true);
    expect(flags.hasPrice).toBe(false);
    expect(flags.hasCurrency).toBe(false);
    expect(flags.hasAvailability).toBe(false);
  });

  it('still detects top-level offers when no hasVariant present (regression guard)', () => {
    // Arrange — plain Product with concrete offer
    const doc = docWithJsonLd({
      '@type': 'Product',
      name: 'Plain product',
      offers: {
        '@type': 'Offer',
        price: '42.00',
        priceCurrency: 'USD',
        availability: 'https://schema.org/InStock',
      },
    });

    // Act
    const flags = collectJsonLdFlags(doc);

    // Assert
    expect(flags.hasProduct).toBe(true);
    expect(flags.hasPrice).toBe(true);
    expect(flags.hasCurrency).toBe(true);
    expect(flags.hasAvailability).toBe(true);
  });
});
