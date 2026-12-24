import { describe, it, expect } from 'vitest';
import { bazaarPlatform } from '../bazaar';

const PAGE = new URL('https://www.bazaar.com/dp/B0C1Q937N1');

function makeDoc(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

describe('bazaarPlatform.detect', () => {
  it('matches bazaar.com with ASIN input', () => {
    // Arrange
    const html = '<html><body><input id="ASIN" value="B0C1Q937N1"></body></html>';
    const doc = makeDoc(html);
    const url = new URL('https://www.bazaar.com/dp/B0C1Q937N1');

    // Act / Assert
    expect(bazaarPlatform.detect(doc, html, url)).toBe(true);
  });

  it('matches bazaar.ca and bazaar.co.uk with ASIN input', () => {
    // Arrange
    const html = '<html><body><input name="ASIN" value="B0C1Q937N1"></body></html>';
    const doc = makeDoc(html);

    // Act / Assert
    expect(bazaarPlatform.detect(doc, html, new URL('https://www.bazaar.ca/dp/B0C1Q937N1'))).toBe(
      true
    );
    expect(
      bazaarPlatform.detect(doc, html, new URL('https://www.bazaar.co.uk/dp/B0C1Q937N1'))
    ).toBe(true);
  });

  it('rejects non-Bazaar hosts even with ASIN-shaped element', () => {
    // Arrange
    const html = '<html><body><input id="ASIN" value="B0C1Q937N1"></body></html>';
    const doc = makeDoc(html);
    const url = new URL('https://example.com/dp/B0C1Q937N1');

    // Act / Assert
    expect(bazaarPlatform.detect(doc, html, url)).toBe(false);
  });

  it('rejects Bazaar hosts without an ASIN input', () => {
    // Arrange — Bazaar homepage / search result without ASIN form
    const html = '<html><body><h1>Hello</h1></body></html>';
    const doc = makeDoc(html);
    const url = new URL('https://www.bazaar.com/');

    // Act / Assert
    expect(bazaarPlatform.detect(doc, html, url)).toBe(false);
  });
});

describe('bazaarPlatform.detectVariantState', () => {
  const TWISTER_HTML = `
    <html>
      <body>
        <input id="ASIN" value="B0C1Q937N1">
        <div id="inline-twister-row-color_name">
          <ul>
            <li data-asin="B0C1Q937N1" data-idxintoggleswatchlist="0" data-initiallyselected="true" data-initiallyunavailable="false">
              <img alt="Black">
            </li>
            <li data-asin="B0C1Q937N2" data-idxintoggleswatchlist="1" data-initiallyselected="false" data-initiallyunavailable="false">
              <img alt="Navy">
            </li>
          </ul>
        </div>
        <div id="inline-twister-row-size_name">
          <ul>
            <li data-asin="B0C1Q937N1" data-idxintoggleswatchlist="0" data-initiallyselected="true" data-initiallyunavailable="false">
              <img alt="M">
            </li>
            <li data-asin="B0C1Q937N3" data-idxintoggleswatchlist="1" data-initiallyselected="false" data-initiallyunavailable="false">
              <img alt="L">
            </li>
          </ul>
        </div>
      </body>
    </html>`;

  it('parses Twister rows into selected attributes', () => {
    // Arrange
    const doc = makeDoc(TWISTER_HTML);
    const url = new URL('https://www.bazaar.com/dp/B0C1Q937N1');

    // Act
    const state = bazaarPlatform.detectVariantState!(doc, url);

    // Assert
    expect(state.variantId).toBe('B0C1Q937N1');
    expect(state.attributes).toEqual({ color_name: 'Black', size_name: 'M' });
    expect(state.selectedVariantAvailable).toBe(true);
  });

  it('emits a click action for the selected variant and a waitForMutation on buy-box scopes', () => {
    // Arrange
    const doc = makeDoc(TWISTER_HTML);
    const url = new URL('https://www.bazaar.com/dp/B0C1Q937N1');

    // Act
    const state = bazaarPlatform.detectVariantState!(doc, url);

    // Assert
    expect(state.actions[0]).toEqual({ type: 'click', selector: 'li[data-asin="B0C1Q937N1"]' });
    expect(state.actions[1]?.type).toBe('waitForMutation');
  });

  it('falls back to ASIN extracted from the URL path when ASIN input is missing', () => {
    // Arrange
    const html = '<html><body></body></html>';
    const doc = makeDoc(html);
    const url = new URL('https://www.bazaar.com/Foo-Bar/dp/B09B8V1LZ3?ref_=foo');

    // Act
    const state = bazaarPlatform.detectVariantState!(doc, url);

    // Assert
    expect(state.variantId).toBe('B09B8V1LZ3');
  });
});

describe('bazaarPlatform.extractVariantPrice', () => {
  it('returns the buy-box price scoped to corePrice_feature_div', () => {
    // Arrange
    const html = `
      <html><body>
        <div id="corePrice_feature_div">
          <span class="a-price priceToPay"><span class="a-offscreen">$24.99</span></span>
        </div>
        <div class="some-accessory-rail">
          <span class="a-price"><span class="a-offscreen">$3.99</span></span>
        </div>
      </body></html>`;
    const doc = makeDoc(html);

    // Act
    const result = bazaarPlatform.extractVariantPrice!(doc, html, 'B0C1Q937N1', undefined, PAGE);

    // Assert
    expect(result?.price).toBeCloseTo(24.99, 5);
    expect(result?.availability).toBe('in_stock');
  });

  it('returns null when no buy-box scope exists', () => {
    // Arrange — geo-blocked page or no price visible
    const html = '<html><body><h1>Not available in your region</h1></body></html>';
    const doc = makeDoc(html);

    // Act
    const result = bazaarPlatform.extractVariantPrice!(doc, html, 'B0C1Q937N1', undefined, PAGE);

    // Assert
    expect(result).toBeNull();
  });

  it('flags out_of_stock from twisterAvailability text', () => {
    // Arrange
    const html = `
      <html><body>
        <div id="corePrice_feature_div">
          <span class="a-price priceToPay"><span class="a-offscreen">$24.99</span></span>
        </div>
        <div id="availability">Currently unavailable.</div>
      </body></html>`;
    const doc = makeDoc(html);

    // Act
    const result = bazaarPlatform.extractVariantPrice!(doc, html, 'B0C1Q937N1', undefined, PAGE);

    // Assert
    expect(result?.availability).toBe('out_of_stock');
  });

  it('extracts buy-box price from the new centralizedApexPrice layout (apex-pricetopay-value)', () => {
    // Arrange — current Bazaar US layout (rolled out 2026): no .priceToPay class,
    // price-to-pay span carries the .apex-pricetopay-value class instead.
    const html = `
      <html><body>
        <div id="apex_desktop">
          <span class="a-price a-text-price aok-align-center centralizedApexPricePriceToPayMargin apex-pricetopay-value">
            <span class="a-offscreen">$24.99</span>
          </span>
          <span class="a-price a-text-price apex-basisprice-value">
            <span class="a-offscreen">$29.99</span>
          </span>
        </div>
      </body></html>`;
    const doc = makeDoc(html);

    // Act
    const result = bazaarPlatform.extractVariantPrice!(doc, html, 'B0C1Q937N1', undefined, PAGE);

    // Assert
    expect(result?.price).toBeCloseTo(24.99, 5);
    expect(result?.listPrice).toBe('$29.99');
    expect(result?.availability).toBe('in_stock');
  });

  it('prefers .apex-pricetopay-value over a sibling .a-price .a-offscreen on the new layout', () => {
    // Arrange — regression guard. Bazaar's #apex_desktop on the new layout
    // contains multiple .a-price .a-offscreen spans (basis, savings, etc.);
    // make sure the buy-box pickPrice locks onto the apex-pricetopay-value span.
    const html = `
      <html><body>
        <div id="apex_desktop">
          <span class="a-price apex-basisprice-value"><span class="a-offscreen">$54.61</span></span>
          <span class="a-price apex-pricetopay-value"><span class="a-offscreen">$39.99</span></span>
        </div>
      </body></html>`;
    const doc = makeDoc(html);

    // Act
    const result = bazaarPlatform.extractVariantPrice!(doc, html, 'B0C1Q937N1', undefined, PAGE);

    // Assert
    expect(result?.price).toBeCloseTo(39.99, 5);
    expect(result?.listPrice).toBe('$54.61');
  });

  it('skips an empty .apex-pricetopay-value and finds price in a sibling subtree (B09642KTF3 shape)', () => {
    // Arrange — Crocs B09642KTF3 layout: .apex-pricetopay-value .a-offscreen exists
    // but is empty; price lives in a sibling lowestPriceDevices_feature_div subtree.
    const html = `
      <html><body>
        <div id="apex_desktop">
          <span class="a-price apex-pricetopay-value"><span class="a-offscreen"></span></span>
          <div id="lowestPriceDevices_feature_div">
            <span class="a-price"><span class="a-offscreen">$54.74</span></span>
          </div>
        </div>
      </body></html>`;
    const doc = makeDoc(html);

    // Act
    const result = bazaarPlatform.extractVariantPrice!(doc, html, 'B09642KTF3', undefined, PAGE);

    // Assert — iterates past the empty match and finds the populated one
    expect(result?.price).toBeCloseTo(54.74, 5);
  });

  function buyBoxHtml(priceText: string): string {
    return `<html><body><input id="ASIN" value="B0FRKK475P">
       <div id="corePriceDisplay_desktop_feature_div">
         <span class="a-price"><span class="a-offscreen">${priceText}</span></span>
       </div></body></html>`;
  }

  it('parses a four-figure US price without 1000x truncation', () => {
    // Arrange
    const html = buyBoxHtml('$1,427.59');
    const doc = makeDoc(html);

    // Act
    const result = bazaarPlatform.extractVariantPrice!(doc, html, 'B0FRKK475P', undefined, PAGE);

    // Assert
    expect(result?.price).toBe(1427.59);
  });

  it('parses a four-figure Canadian price without 1000x truncation', () => {
    // Arrange
    const html = buyBoxHtml('C$1,427.59');
    const doc = makeDoc(html);

    // Act
    const result = bazaarPlatform.extractVariantPrice!(doc, html, 'B0FRKK475P', undefined, PAGE);

    // Assert
    expect(result?.price).toBe(1427.59);
  });

  it('parses a four-figure European-format price', () => {
    // Arrange
    const html = buyBoxHtml('1.299,99 €');
    const doc = makeDoc(html);

    // Act
    const result = bazaarPlatform.extractVariantPrice!(doc, html, 'B0FRKK475P', undefined, PAGE);

    // Assert
    expect(result?.price).toBe(1299.99);
  });

  it('parses a sub-$1000 price unchanged', () => {
    // Arrange
    const html = buyBoxHtml('$24.99');
    const doc = makeDoc(html);

    // Act
    const result = bazaarPlatform.extractVariantPrice!(doc, html, 'B0FRKK475P', undefined, PAGE);

    // Assert
    expect(result?.price).toBe(24.99);
  });

  it('returns null when every .a-offscreen in every scope has empty text', () => {
    // Arrange — degeneracy guard: all matching spans exist but none have text
    const html = `
      <html><body>
        <div id="corePriceDisplay_desktop_feature_div">
          <span class="a-price priceToPay"><span class="a-offscreen"></span></span>
        </div>
        <div id="apex_desktop">
          <span class="a-price apex-pricetopay-value"><span class="a-offscreen"></span></span>
        </div>
      </body></html>`;
    const doc = makeDoc(html);

    // Act
    const result = bazaarPlatform.extractVariantPrice!(doc, html, 'X', undefined, PAGE);

    // Assert
    expect(result).toBeNull();
  });
});

describe('bazaarPlatform.readProductId', () => {
  it('prefers parentAsin when present', () => {
    // Arrange
    const html =
      '<html><body><input id="parentAsin" value="B09JQMJSXY"><input id="ASIN" value="B09JQMJSXZ"></body></html>';
    const doc = makeDoc(html);

    // Act
    const id = bazaarPlatform.readProductId!(doc, new URL('https://www.bazaar.com/dp/B09JQMJSXZ'));

    // Assert
    expect(id).toBe('pa:B09JQMJSXY');
  });

  it('falls back to sorted-sibling ASIN derivation when parentAsin is missing', () => {
    // Arrange
    const html = `
      <html><body>
        <input id="ASIN" value="B0C1Q937N1">
        <div id="inline-twister-row-color_name">
          <ul>
            <li data-asin="B0C1Q937N3" data-idxintoggleswatchlist="0" data-initiallyselected="false" data-initiallyunavailable="false"><img alt="A"></li>
            <li data-asin="B0C1Q937N1" data-idxintoggleswatchlist="1" data-initiallyselected="true" data-initiallyunavailable="false"><img alt="B"></li>
          </ul>
        </div>
      </body></html>`;
    const doc = makeDoc(html);

    // Act
    const id = bazaarPlatform.readProductId!(doc, new URL('https://www.bazaar.com/dp/B0C1Q937N1'));

    // Assert
    expect(id).toBe('pa:auto:B0C1Q937N1-B0C1Q937N3');
  });

  it('returns undefined when no parent ASIN and no swatches', () => {
    // Arrange
    const html = '<html><body><input id="ASIN" value="B0C1Q937N1"></body></html>';
    const doc = makeDoc(html);

    // Act
    const id = bazaarPlatform.readProductId!(doc, new URL('https://www.bazaar.com/dp/B0C1Q937N1'));

    // Assert
    expect(id).toBeUndefined();
  });
});

describe('bazaarPlatform.canonicalizeUrl', () => {
  it('strips slug, th, psc, and ref_ — collapses to /dp/{ASIN}', () => {
    // Arrange
    const url = new URL(
      'https://www.bazaar.ca/Apple-iPhone-Global/dp/B0FRKK475P?th=1&psc=1&ref_=foo&keep=me'
    );

    // Act
    const canonical = bazaarPlatform.canonicalizeUrl!(url);

    // Assert
    expect(canonical?.toString()).toBe('https://www.bazaar.ca/dp/B0FRKK475P?keep=me');
  });

  it('returns null for non-Bazaar hosts', () => {
    // Arrange
    const url = new URL('https://example.com/dp/B0FRKK475P');

    // Act / Assert
    expect(bazaarPlatform.canonicalizeUrl!(url)).toBeNull();
  });
});

describe('bazaarPlatform.detectChallenge', () => {
  it('matches Robot Check title', () => {
    // Arrange
    const html = '<html><head><title>Robot Check</title></head><body></body></html>';
    const doc = makeDoc(html);

    // Act
    const sig = bazaarPlatform.detectChallenge!(doc, html);

    // Assert
    expect(sig?.isChallenge).toBe(true);
    expect(sig?.kind).toBe('robot-check');
  });

  it('matches the validateCaptcha form action', () => {
    // Arrange
    const html =
      '<html><body><form action="/errors/validateCaptcha" method="get"></form></body></html>';
    const doc = makeDoc(html);

    // Act / Assert
    expect(bazaarPlatform.detectChallenge!(doc, html)?.isChallenge).toBe(true);
  });

  it('matches a finalUrl redirect to /errors/validateCaptcha', () => {
    // Arrange
    const html = '<html><body>not even close to the captcha keyword</body></html>';
    const doc = makeDoc(html);

    // Act
    const sig = bazaarPlatform.detectChallenge!(doc, html, {
      finalUrl: 'https://www.bazaar.com/errors/validateCaptcha?foo=bar',
    });

    // Assert
    expect(sig?.isChallenge).toBe(true);
  });

  it('returns null for normal product pages', () => {
    // Arrange
    const html = '<html><body><div id="corePrice_feature_div"></div></body></html>';
    const doc = makeDoc(html);

    // Act / Assert
    expect(bazaarPlatform.detectChallenge!(doc, html)).toBeNull();
  });
});
