import { describe, expect, it } from 'vitest';
import { deriveEffectiveStock } from '../domain/upsert-product';
import { runExtraction } from '../shared/extraction-pipeline';
import { gatherProductObservation } from './gather-observation';

const PAGE = 'https://shop.example.com/p/jacket';

function page(body: string, variants: Array<[size: string, price: string, stock: string]>) {
  const jsonLd = {
    '@type': 'ProductGroup',
    name: 'Jacket',
    hasVariant: variants.map(([size, price, stock]) => ({
      '@type': 'Product',
      name: `Jacket ${size}`,
      size,
      offers: { '@type': 'Offer', price, priceCurrency: 'EUR', availability: stock },
    })),
  };
  return new DOMParser().parseFromString(
    `<html><head><script type="application/ld+json">${JSON.stringify(jsonLd)}</script></head>
     <body><h1>Jacket</h1>${body}</body></html>`,
    'text/html'
  );
}

const select = (selected: string) =>
  `<select aria-label="Size">${['S', 'M']
    .map((size) => `<option ${size === selected ? 'selected' : ''}>${size}</option>`)
    .join('')}</select>`;

const gather = (doc: Document) =>
  gatherProductObservation(doc, PAGE, { runStructuredExtraction: true });

describe('gatherProductObservation: selected variant', () => {
  it('takes the price and stock of the selected size', async () => {
    const doc = page(select('M'), [
      ['S', '90', 'InStock'],
      ['M', '120', 'OutOfStock'],
    ]);
    const observation = await gather(doc);
    expect(observation.price.text).toBe('120');
    expect(observation.availability.classified).toBe('out_of_stock');
    expect(observation.variant.selectedAvailable).not.toBe(true);
  });

  it('keeps an in-stock size in stock when another size is sold out', async () => {
    const doc = page(select('S'), [
      ['S', '90', 'InStock'],
      ['M', '120', 'OutOfStock'],
    ]);
    const observation = await gather(doc);
    expect(observation.price.text).toBe('90');
    expect(observation.availability.classified).toBe('in_stock');
    expect(observation.variant.selectedAvailable).toBe(true);
  });

  it.each([
    [true, 'InStock'],
    [false, 'OutOfStock'],
  ])('reads Shopify stock (%s) without ?variant= in the URL', async (available, stock) => {
    const variant = { id: 1, option1: 'M', price: 12000, available };
    const doc = page(
      `<script src="https://cdn.shopify.com/s/files/theme.js"></script>
       <fieldset><legend>Size</legend><input type="radio" name="Size-1" value="M" checked></fieldset>
       <script type="application/json" data-selected-variant>${JSON.stringify(variant)}</script>`,
      [['M', '120', stock]]
    );
    const observation = await gather(doc);
    expect(observation.platform).toBe('shopify');
    expect(observation.price).toMatchObject({ text: '120.00', method: 'platform_data' });
    expect(observation.variant.selectedAvailable).toBe(available);
  });

  it('does not take the stock of the default variant when Shopify states only the price', async () => {
    const stockAt = async (search: string, stock: string) => {
      const doc = page(
        `<script src="https://cdn.shopify.com/s/files/theme.js"></script>
         <fieldset><legend>Size</legend><input type="radio" value="M" checked></fieldset>
         <script type="application/json">${JSON.stringify({
           options: ['Size'],
           variants: [{ id: 2, option1: 'M', price: 12000 }],
         })}</script>`,
        []
      );
      doc.querySelector('script[type="application/ld+json"]')!.textContent = JSON.stringify({
        '@type': 'Product',
        offers: { price: 90, availability: stock },
      });
      const observation = await gatherProductObservation(doc, `${PAGE}${search}`, {
        runStructuredExtraction: true,
      });
      expect(observation.price.text).toBe('120.00');
      return observation.availability.classified;
    };
    expect(await stockAt('', 'InStock')).toBeNull();
    expect(await stockAt('', 'OutOfStock')).toBe('out_of_stock');
    expect(await stockAt('?variant=2', 'InStock')).toBe('in_stock');
  });

  it('keeps the sold-out status that the user confirmed, although the size can be chosen', async () => {
    const doc = page(select('M'), [['S', '90', 'InStock']]);
    const observation = await gatherProductObservation(doc, PAGE, {
      availabilityText: 'out_of_stock',
    });
    expect(deriveEffectiveStock(observation, 'availability')).toBe('out_of_stock');
  });

  it('offers a price only when the selected size is listed', async () => {
    expect((await gather(page(select('M'), [['S', '90', 'InStock']]))).price.text).toBeNull();
    const variations = [
      {
        variation_id: 1,
        display_price: 90,
        is_in_stock: true,
        attributes: { attribute_size: 'S' },
      },
    ];
    const woo = page(
      `<form class="variations_form cart" data-product_variations='${JSON.stringify(variations)}'>
         <div class="variations"><select name="attribute_size"><option>M</option></select></div>
         <input name="variation_id" value="2"></form>`,
      []
    );
    woo.querySelector('script')!.textContent =
      '{"@type":"Product","offers":{"price":"90","priceCurrency":"EUR"}}';
    expect((await gather(woo)).price.text).toBeNull();

    woo.querySelector('script')!.textContent =
      '{"@type":"ProductGroup","hasVariant":[{"@type":"Product","size":"M","offers":{"price":"95"}}]}';
    expect((await gather(woo)).price.text).toBe('95');
  });

  it('takes the price and the currency from the same source', async () => {
    const product = {
      currency: 'CAD',
      options: ['Size'],
      variants: [{ id: 9, price: 12000, option1: 'M', available: true }],
    };
    const doc = page(
      `<script src="https://cdn.shopify.com/s/files/theme.js"></script>
       <fieldset><legend>Size</legend><input type="radio" name="Size-1" value="M" checked></fieldset>
       <script type="application/json">${JSON.stringify({ product })}</script>`,
      [['M', '90', 'InStock']]
    );
    expect((await gather(doc)).price).toMatchObject({ text: '120.00', currency: 'CAD' });
  });
});

it('believes the buy box, not the colour picker, that the item is unavailable', async () => {
  const doc = new DOMParser().parseFromString(
    `<input id="ASIN" value="B000000001">
     <ul id="inline-twister-row-color_name">
       <li data-asin="B000000001" data-idxintoggleswatchlist="0" data-initiallyselected="true"
           data-initiallyunavailable="false"><img alt="Red"></li>
     </ul>
     <div id="availability">Currently unavailable.</div>`,
    'text/html'
  );
  const url = 'https://www.bazaar.com/dp/B000000001';
  const observation = await gatherProductObservation(doc, url, { runStructuredExtraction: true });
  expect(observation.platform).toBe('bazaar');
  expect(deriveEffectiveStock(observation, 'priced')).toBe('out_of_stock');
});

it('reads the stock from the platform when the structured data has a price only', async () => {
  const product = {
    styleColor: 'AA0001-600',
    statusModifier: 'OUT_OF_STOCK',
    prices: { currency: 'CAD', currentPrice: 185 },
  };
  const data = { props: { pageProps: { productGroups: [{ products: { a: product } }] } } };
  const jsonLd = { '@type': 'Product', name: 'Boot', offers: { price: 185, priceCurrency: 'CAD' } };
  const doc = new DOMParser().parseFromString(
    `<script type="application/ld+json">${JSON.stringify(jsonLd)}</script>
     <script id="__NEXT_DATA__" type="application/json">${JSON.stringify(data)}</script>`,
    'text/html'
  );
  const url = 'https://www.stylecolor.com/ca/t/boot-Pcy8G0IR/AA0001-600';
  const observation = await gatherProductObservation(doc, url, { runStructuredExtraction: true });
  expect(observation.price.text).toBe('185.00');
  expect(deriveEffectiveStock(observation, 'priced')).toBe('out_of_stock');
});

describe('tracking and the first check read the same page alike', () => {
  const wooPage = (availabilityHtml: string) => {
    const variation = {
      variation_id: 7,
      display_price: 120,
      is_in_stock: true,
      availability_html: availabilityHtml,
      attributes: { attribute_size: 'M' },
    };
    return page(
      `<form class="variations_form cart" data-product_variations='${JSON.stringify([variation])}'>
         <div class="variations"><select name="attribute_size"><option>M</option></select></div>
         <input name="variation_id" value="7"></form>`,
      [['M', '120', 'InStock']]
    );
  };

  const styleColor = (() => {
    const product = {
      styleColor: 'AA0001-600',
      statusModifier: 'OUT_OF_STOCK',
      prices: { currency: 'USD', currentPrice: 80 },
    };
    const props = { pageProps: { productGroups: [{ products: { a: product } }] } };
    return `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props })}</script>`;
  })();
  const wooForm = (variations: object[], choice = '') =>
    `<div class="woocommerce"><form class="variations_form cart"
       data-product_variations='${JSON.stringify(variations)}'>${choice}</form></div>`;
  const sizeM =
    '<div class="variations"><select name="attribute_size"><option>M</option></select></div>' +
    '<input name="variation_id" value="7">';
  const variation = (stock: boolean) => ({
    variation_id: 7,
    display_price: '',
    is_in_stock: stock,
    attributes: { attribute_size: 'M' },
  });
  const whole = { '@type': 'Product', name: 'Boot' };
  const inStock = { price: 100, priceCurrency: 'USD', availability: 'InStock' };
  const listed = {
    '@type': 'ProductGroup',
    name: 'Boot',
    hasVariant: [{ '@type': 'Product', size: 'M', offers: inStock }],
  };

  it.each([
    ['a style-color page without a chosen size', styleColor, whole, '80.00', 'out_of_stock'],
    ['a WooCommerce page without variations', wooForm([]), whole, null, 'out_of_stock'],
    [
      'a sold-out variation that the structured data offers',
      wooForm([variation(false)], sizeM),
      listed,
      '100',
      'in_stock',
    ],
    ['a variation without a price', wooForm([variation(true)], sizeM), whole, null, 'unknown'],
  ])('%s', async (name, body, data, price, stock) => {
    const url = name.includes('style-color')
      ? 'https://www.stylecolor.com/t/boot-Pcy8G0IR/AA0001-600'
      : PAGE;
    const ld = JSON.stringify(data === whole ? { ...whole, offers: inStock } : data);
    const html = `<script type="application/ld+json">${ld}</script>${body}`;
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const observation = await gatherProductObservation(doc, url, { runStructuredExtraction: true });
    const { id, attributes } = observation.variant;
    const check = await runExtraction({
      url,
      html: doc.documentElement.outerHTML,
      variantId: id ?? undefined,
      variantAttributes: attributes,
    });
    expect(check).toMatchObject({ price, availability: stock });
    expect(observation.price.text).toBe(price);
    expect(deriveEffectiveStock(observation, 'priced')).toBe(stock);
  });

  it('take the currency of a page that states only a price range', async () => {
    const doc = wooPage('');
    const range = { '@type': 'AggregateOffer', lowPrice: 90, highPrice: 120, priceCurrency: 'EUR' };
    doc.querySelector('script')!.textContent = JSON.stringify({
      '@type': 'Product',
      offers: range,
    });
    const observation = await gather(doc);
    expect(observation.price).toMatchObject({ text: '120.00', currency: 'EUR' });
    const { id, attributes } = observation.variant;
    const html = doc.documentElement.outerHTML;
    const tracked = { variantId: id ?? undefined, variantAttributes: attributes };
    expect(await runExtraction({ url: PAGE, html, ...tracked })).toMatchObject({
      price: '120.00',
      currency: 'EUR',
    });
  });

  it.each([
    ['a back order', wooPage('<p class="stock available-on-backorder">Later</p>'), 'back_order'],
    ['an item in stock', wooPage(''), 'in_stock'],
  ])('%s that the structured data calls InStock', async (_name, doc, stock) => {
    const observation = await gather(doc);
    const { id, attributes } = observation.variant;
    const check = await runExtraction({
      url: PAGE,
      html: doc.documentElement.outerHTML,
      variantId: id ?? undefined,
      variantAttributes: attributes,
    });
    expect(check).toMatchObject({ price: '120.00', availability: stock });
    expect(observation.price.text).toBe(check.price);
    expect(deriveEffectiveStock(observation, 'priced')).toBe(stock);
  });
});
