import { describe, it, expect } from 'vitest';
import { bazaarPlatform } from '../bazaar';

const PAGE = new URL('https://shop.example.com/dp/B0C1Q937N1');

function makeDoc(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

describe('bazaarPlatform.detect', () => {
  it('matches a product page with an ASIN input', () => {
    // Arrange
    const html = '<html><body><input id="ASIN" value="B0C1Q937N1"></body></html>';
    const doc = makeDoc(html);
    const url = new URL('https://shop.example.com/dp/B0C1Q937N1');

    // Act / Assert
    expect(bazaarPlatform.detect(doc, html, url)).toBe(true);
  });

  it('rejects an ASIN-shaped input on a page with another kind of address', () => {
    const html = '<html><body><input id="ASIN" value="B0C1Q937N1"></body></html>';
    const url = new URL('https://shop.example.com/products/B0C1Q937N1');

    expect(bazaarPlatform.detect(makeDoc(html), html, url)).toBe(false);
  });

  it('rejects a page without an ASIN input', () => {
    // Arrange — a home or search page, without the ASIN form
    const html = '<html><body><h1>Hello</h1></body></html>';
    const doc = makeDoc(html);
    const url = new URL('https://shop.example.com/');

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
    const url = new URL('https://shop.example.com/dp/B0C1Q937N1');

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
    const url = new URL('https://shop.example.com/dp/B0C1Q937N1');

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
    const url = new URL('https://shop.example.com/Foo-Bar/dp/B09B8V1LZ3?ref_=foo');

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
    // Arrange — current layout (rolled out 2026): no .priceToPay class,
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
    // Arrange — B09642KTF3 layout: .apex-pricetopay-value .a-offscreen exists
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

describe('bazaarPlatform on a page with text swatches and used offers', () => {
  // Shortened from a real product page of December 2026.
  const priceToPay = (whole: string, fraction: string) =>
    `<span class="a-price priceToPay apex-pricetopay-value"><span class="a-offscreen"> </span><span aria-hidden="true"><span class="a-price-symbol">$</span><span class="a-price-whole">${whole}<span class="a-price-decimal">.</span></span><span class="a-price-fraction">${fraction}</span></span></span>`;
  const struck = (text: string) =>
    `<span class="a-price a-text-price apex-basisprice-value" data-a-strike="true"><span class="a-offscreen">${text}</span><span aria-hidden="true">${text}</span></span>`;
  const offer = (price: string, listPrice: string) =>
    `<div id="corePriceDisplay_desktop_feature_div">${price}<span class="basisPrice">List Price: ${listPrice}</span></div>
     <span id="price-block-amount"><span class="a-price"><span class="a-offscreen">$95.00</span></span></span>`;
  const swatch = (asin: string, title: string, slot: string, isSelected = false) =>
    `<li data-asin="${asin}" data-idxintoggleswatchlist="0" data-initiallyselected="${isSelected}" data-initiallyunavailable="false">
       <span class="swatch-title-text">
         ${title}
       </span>
       <div class="dimension-slot-info">${slot}</div>
     </li>`;

  function page({ offers = '', stock = '' }) {
    const html = `<html lang="en-ca"><body>
      <input id="ASIN" value="B0GH5N6M2T">
      ${stock}
      <div id="apex_desktop">${offers}</div>
      <div id="inline-twister-row-size_name"><ul>
        ${swatch('B0GH5WMC8D', '43&quot;', `$329.99 ${struck('$449.99')}<span id="twisterAvailability">Currently unavailable.</span>`)}
        ${swatch('B0GH5N6M2T', '50&quot;', '$379.99 <span id="twisterAvailability">In Stock</span>', true)}
      </ul></div></body></html>`;
    return { doc: makeDoc(html), html };
  }
  const extract = ({ doc, html }: ReturnType<typeof page>) =>
    bazaarPlatform.extractVariantPrice!(doc, html, 'B0GH5N6M2T', undefined, PAGE);

  const newOffer = offer(priceToPay('379', '99'), struck('$499.99'));
  const usedOffer = offer(priceToPay('349', '59'), struck('$499.99'));

  it('names the option by the title of its swatch, without the price below it', () => {
    const { doc } = page({ offers: newOffer });

    expect(bazaarPlatform.detectVariantState!(doc, PAGE).attributes).toEqual({ size_name: '50"' });
  });

  it('names the tracked option in a check, also when the page marks another one as selected', () => {
    const { doc, html } = page({ offers: newOffer });
    doc.querySelector('[data-asin="B0GH5N6M2T"]')!.setAttribute('data-initiallyselected', 'false');
    doc.querySelector('[data-asin="B0GH5WMC8D"]')!.setAttribute('data-initiallyselected', 'true');

    expect(extract({ doc, html })?.attributes).toEqual({ size_name: '50"' });
  });

  it('does not name the option in a check when the page is about another one', () => {
    const { doc, html } = page({ offers: newOffer });
    doc.querySelector<HTMLInputElement>('#ASIN')!.value = 'B0GH5WMC8D';

    expect(extract({ doc, html })?.attributes).toBeUndefined();
  });

  it('reads the visible price of the new offer when the hidden text is blank', () => {
    const result = extract(page({ offers: newOffer + usedOffer }));

    expect(result).toMatchObject({ price: 379.99, listPrice: '$499.99' });
  });

  it('does not take a struck price or an instalment for the price', () => {
    const blank = '<span class="a-price priceToPay"><span class="a-offscreen"> </span></span>';

    expect(extract(page({ offers: offer(blank, struck('$499.99')) }))?.price).toBeNull();
  });

  it('does not take the list price of another option', () => {
    const result = extract(page({ offers: offer(priceToPay('379', '99'), '') }));

    expect(result).toMatchObject({ price: 379.99, listPrice: null });
  });

  it('does not take the stock of another option', () => {
    expect(extract(page({ offers: newOffer }))?.availability).toBe('in_stock');
  });

  it('prefers the stock of the page to the stock on the swatch', () => {
    const stock = '<div id="availability">Currently unavailable.</div>';

    expect(extract(page({ offers: newOffer, stock }))?.availability).toBe('out_of_stock');
  });
});

describe('bazaarPlatform.readProductId', () => {
  it('prefers parentAsin when present', () => {
    // Arrange
    const html =
      '<html><body><input id="parentAsin" value="B09JQMJSXY"><input id="ASIN" value="B09JQMJSXZ"></body></html>';
    const doc = makeDoc(html);

    // Act
    const id = bazaarPlatform.readProductId!(
      doc,
      new URL('https://shop.example.com/dp/B09JQMJSXZ')
    );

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
    const id = bazaarPlatform.readProductId!(
      doc,
      new URL('https://shop.example.com/dp/B0C1Q937N1')
    );

    // Assert
    expect(id).toBe('pa:auto:B0C1Q937N1-B0C1Q937N3');
  });

  it('returns undefined when no parent ASIN and no swatches', () => {
    // Arrange
    const html = '<html><body><input id="ASIN" value="B0C1Q937N1"></body></html>';
    const doc = makeDoc(html);

    // Act
    const id = bazaarPlatform.readProductId!(
      doc,
      new URL('https://shop.example.com/dp/B0C1Q937N1')
    );

    // Assert
    expect(id).toBeUndefined();
  });
});

describe('bazaarPlatform.canonicalizeUrl', () => {
  it('strips slug, th, psc, and ref_ — collapses to /dp/{ASIN}', () => {
    // Arrange
    const url = new URL(
      'https://shop.example.com/Apple-iPhone-Global/dp/B0FRKK475P?th=1&psc=1&ref_=foo&keep=me'
    );

    // Act
    const canonical = bazaarPlatform.canonicalizeUrl!(url);

    // Assert
    expect(canonical?.toString()).toBe('https://shop.example.com/dp/B0FRKK475P?keep=me');
  });

  it.each(['/products/widget?th=1', '/shoes/dp/bluejacket?th=1', '/shoes/dp/12345678901?th=1'])(
    'leaves an address without an ASIN alone: %s',
    (path) => {
      expect(bazaarPlatform.canonicalizeUrl!(new URL(path, 'https://shop.example.com'))).toBeNull();
    }
  );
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
      finalUrl: 'https://shop.example.com/errors/validateCaptcha?foo=bar',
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
