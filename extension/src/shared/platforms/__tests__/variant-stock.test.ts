import { describe, it, expect } from 'vitest';
import { bazaarPlatform } from '../bazaar';
import { magentoPlatform } from '../magento';
import { shopifyPlatform } from '../shopify';
import { woocommercePlatform } from '../woocommerce';
import type { PlatformModule } from '../types';

function read(
  platform: PlatformModule,
  html: string,
  variantId?: string,
  attributes?: Record<string, string>
) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return platform.extractVariantPrice!(
    doc,
    html,
    variantId,
    attributes,
    new URL('https://shop.example.com/products/p')
  );
}

const json = (data: unknown) => `<script type="application/json">${JSON.stringify(data)}</script>`;

describe('Bazaar', () => {
  it.each(['Currently unavailable.', 'Derzeit nicht verfügbar.'])(
    'reports a page without a price as sold out: %s',
    (text) => {
      const result = read(bazaarPlatform, `<div id="availability">${text}</div>`);
      expect(result).toMatchObject({ price: null, availability: 'out_of_stock' });
    }
  );

  it('reports nothing for a page without a price or a stock note', () => {
    expect(read(bazaarPlatform, '<div></div>')).toBeNull();
  });
});

describe('Shopify', () => {
  const variants = [
    { id: 1, price: 1000, available: false, option1: 'Red', option2: 'M' },
    { id: 2, price: 1200, available: true, option1: 'Red', option2: 'L' },
  ];

  it('reads the selected variant that Dawn inlines alone', () => {
    const result = read(shopifyPlatform, json(variants[0]), '1');
    expect(result).toMatchObject({ price: 10, availability: 'out_of_stock' });
  });

  it('reports nothing for a page without product data', () => {
    expect(read(shopifyPlatform, '<div></div>', undefined, { Size: 'M' })).toBeNull();
  });

  it('matches that variant by option values, since it has no option names', () => {
    const readBy = (Size: string) =>
      read(shopifyPlatform, json(variants[0]), undefined, { Color: 'Red', Size });
    expect(readBy('M')).toMatchObject({ availability: 'out_of_stock' });
    expect(readBy('L')).toBeNull();
  });

  it('reads a bare list of variants', () => {
    expect(read(shopifyPlatform, json(variants), '2')).toMatchObject({
      price: 12,
      availability: 'in_stock',
    });
  });

  it('takes the stock from the copy that has it', () => {
    const meta = { product: { variants: [{ id: 1, price: 1000 }] } };
    const result = read(shopifyPlatform, json(meta) + json(variants), '1');
    expect(result?.availability).toBe('out_of_stock');
  });

  it('reads decimal prices as amounts and integers as cents', () => {
    const priceOf = (price: unknown) =>
      read(shopifyPlatform, json([{ ...variants[0], price }]), '1')?.price;
    expect(priceOf(1999)).toBe(19.99);
    expect(priceOf('19.99')).toBe(19.99);
    expect(priceOf('20.00')).toBe(20);
    expect(priceOf({ amount: '19.99' })).toBeNull();
  });

  it('is in stock when only some variants of a half-made choice are sold out', () => {
    const page = json({ variants, options: ['Color', 'Size'] });
    expect(read(shopifyPlatform, page, undefined, { Color: 'Red' })?.availability).toBe('in_stock');
  });

  describe('when the store no longer lists the variant', () => {
    const form = '<form action="/cart/add"><input name="id" value="1"></form>';
    const product = json({ variants, options: ['Color', 'Size'] });
    const page = product + form;
    const removed = { price: null, availability: 'unknown' };

    it('gives no price', () => {
      expect(read(shopifyPlatform, page, '3')).toMatchObject(removed);
      expect(read(shopifyPlatform, json(variants) + form, '3', { Size: 'XL' })).toMatchObject(
        removed
      );
      expect(read(shopifyPlatform, page, '3', { Size: 'XL' })).toMatchObject(removed);
      expect(read(shopifyPlatform, page, undefined, { Size: 'XL' })).toMatchObject(removed);
    });

    it('is sold out if nothing else can be bought', () => {
      const soldOut = json([variants[0]]) + form;
      expect(read(shopifyPlatform, soldOut, '3')?.availability).toBe('out_of_stock');
    });

    it('still finds one that got another ID', () => {
      expect(read(shopifyPlatform, page, '3', { Size: 'L' })?.price).toBe(12);
    });

    it.each([
      ['nothing tells that the page sells this product', product, '3', undefined],
      [
        'a form sells a product that the page does not list',
        page + form.replace('1', '8'),
        '3',
        undefined,
      ],
      ['the page inlines only the selected variant', json(variants[0]) + form, '3', undefined],
      ['the options have other names', page, undefined, { Taille: 'XL' }],
      ['the list has no option names', json(variants) + form, undefined, { Size: 'XL' }],
      [
        'the list may be cut off',
        json(Array.from({ length: 250 }, (_, i) => ({ ...variants[0], id: i + 10 }))) +
          form.replace('1', '10'),
        '3',
        undefined,
      ],
    ])('reports nothing when %s', (_case, html, id, attributes) => {
      expect(read(shopifyPlatform, html, id, attributes as never)).toBeNull();
    });
  });

  describe('with a related product on the page', () => {
    const main = json({
      variants: [{ id: 1, price: 9000, option1: 'M', available: false }],
      options: ['Size'],
    });
    const related = json({
      variants: [
        { id: 8, price: 500, option1: 'M', available: true },
        { id: 9, price: 500, option1: 'L', available: true },
      ],
      options: ['Size'],
    });
    const readBy = (html: string, Size: string) => read(shopifyPlatform, html, undefined, { Size });

    it.each([
      ['var meta', '<script>var meta = {"product":{"variants":[{"id":1,"price":9000}]}};</script>'],
      [
        'the selected variant',
        '<script type="application/json" data-selected-variant>{"id":1,"price":9000,"option1":"M","available":false}</script>',
      ],
      [
        'the cart form',
        '<form action="/cart/add"><input type="hidden" name="id" value="1"></form>',
      ],
      ['its handle in the URL', json({ variants: [{ id: 1, price: 9000 }], handle: 'p' })],
    ])('finds the main one by %s', (_sign, sign) => {
      const page = related + main + sign;
      expect(readBy(page, 'M')).toMatchObject({ price: 90, availability: 'out_of_stock' });
      expect(readBy(page, 'L')?.price ?? null).toBeNull();
    });

    it('reports nothing when no sign tells which one is the main one', () => {
      expect(readBy(related + main, 'M')).toBeNull();
      const forms = [1, 8].map(
        (id) => `<form action="/cart/add"><input name="id" value="${id}"></form>`
      );
      expect(readBy(related + main + forms.join(''), 'M')).toBeNull();
    });
  });

  it('skips an empty list of variants', () => {
    expect(read(shopifyPlatform, json([]) + json(variants), undefined, { Size: 'L' })?.price).toBe(
      12
    );
  });

  it('matches options by name when the legend also shows the value', () => {
    const page = json({ variants, options: ['Color', 'Size'] });
    const attributes = { 'Color:\n Red': 'Red', 'options[Size]': 'L' };
    expect(read(shopifyPlatform, page, undefined, attributes)?.price).toBe(12);
  });
});

describe('WooCommerce', () => {
  const form = (variations: unknown) =>
    `<form class="variations_form" data-product_variations='${JSON.stringify(variations)}'></form>`;

  it('matches a variation that accepts any value of an attribute', () => {
    const page = form([
      {
        variation_id: 5,
        display_price: 9.95,
        is_in_stock: false,
        backorders_allowed: false,
        attributes: { attribute_pa_color: 'red', attribute_size: '' },
      },
    ]);
    const result = read(woocommercePlatform, page, undefined, { pa_color: 'red', size: 'M' });
    expect(result).toMatchObject({ price: 9.95, availability: 'out_of_stock' });
  });

  it('is in stock when only some variations of a half-made choice are sold out', () => {
    const variation = (id: number, size: string, is_in_stock: boolean) => ({
      variation_id: id,
      display_price: 10,
      is_in_stock,
      backorders_allowed: false,
      attributes: { attribute_color: 'red', attribute_size: size },
    });
    const page = form([variation(1, 'S', false), variation(2, 'M', true)]);
    const result = read(woocommercePlatform, page, undefined, { color: 'red' });
    expect(result?.availability).toBe('in_stock');
  });

  it('has no ID while no option is chosen', () => {
    const html = `${form([])}<input name="variation_id" value="0">`;
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const url = new URL('https://shop.example.com/p');
    expect(woocommercePlatform.detectVariantState!(doc, url).variantId).toBeNull();
  });

  it('reports nothing for options that the store names differently', () => {
    const page = form([
      { variation_id: 1, is_in_stock: true, attributes: { attribute_pa_s: 'm' } },
    ]);
    expect(read(woocommercePlatform, page, undefined, { Size: 'M' })).toBeNull();
  });

  it('does not call a missing variation sold out when the store lists sold-out ones', () => {
    const small = { variation_id: 1, is_in_stock: false, attributes: { attribute_size: 'S' } };
    const large = { variation_id: 3, is_in_stock: true, attributes: { attribute_size: 'L' } };
    const sizes = '<select name="attribute_size"><option>S</option><option>M</option></select>';
    const readMedium = (...variations: object[]) => {
      const page = form(variations).replace('</form>', `${sizes}</form>`);
      return read(woocommercePlatform, page, undefined, { size: 'M' })?.availability;
    };
    expect(readMedium(large)).toBe('out_of_stock');
    expect(readMedium(small, large)).toBe('unknown');
  });

  it('reports nothing when the page leaves the variations out', () => {
    expect(read(woocommercePlatform, form(false), '5')).toBeNull();
  });

  describe('stock of one variation', () => {
    const medium = {
      variation_id: 1,
      display_price: 100,
      is_in_stock: false,
      backorders_allowed: false,
      attributes: { attribute_size: 'M' },
    };

    it('comes from the first variation that fits, as in the WooCommerce form', () => {
      const any = {
        ...medium,
        variation_id: 2,
        display_price: 90,
        is_in_stock: true,
        attributes: { attribute_size: '' },
      };
      const page = form([medium, any]);
      expect(read(woocommercePlatform, page, undefined, { size: 'M' })).toMatchObject({
        price: 100,
        availability: 'out_of_stock',
      });
    });

    it('is back order when WooCommerce says so, although it calls that in stock', () => {
      const page = form([
        {
          ...medium,
          is_in_stock: true,
          backorders_allowed: true,
          availability_html: '<p class=stock available-on-backorder>Available on backorder</p>',
        },
      ]);
      expect(read(woocommercePlatform, page, '1')?.availability).toBe('back_order');
    });

    it('is sold out when the store set it so, even if back orders are allowed', () => {
      const page = form([{ ...medium, backorders_allowed: true }]);
      expect(read(woocommercePlatform, page, '1')?.availability).toBe('out_of_stock');
    });
  });
});

describe('Magento', () => {
  const config = {
    attributes: {
      '93': {
        id: '93',
        code: 'color',
        label: 'Color',
        options: [
          { id: '286', label: 'Oak', products: ['130'] },
          { id: '223', label: 'Sage', products: ['131'] },
          { id: '224', label: 'Teak', products: [] },
        ],
      },
    },
    index: { '130': { '93': '286' }, '131': { '93': '223' } },
    optionPrices: {
      '130': { finalPrice: { amount: 420 }, oldPrice: { amount: 500 } },
      '131': { finalPrice: { amount: 430 }, oldPrice: { amount: 430 } },
    },
    canDisplayShowOutOfStockStatus: true,
    salable: { '93': { '286': ['130'] } },
  };
  const luma = (spConfig: unknown) =>
    `<script type="text/x-magento-init">${JSON.stringify({
      '#form': { 'Magento_ConfigurableProduct/js/configurable': { spConfig } },
    })}</script>`;

  it.each([
    ['Luma', luma(config)],
    ['Hyvä', json(config)],
  ])('reads price and stock by option label in %s themes', (_theme, page) => {
    expect(read(magentoPlatform, page, undefined, { '93': 'Oak' })).toMatchObject({
      price: 420,
      listPrice: '500.00',
      availability: 'in_stock',
    });
    // The name of a <select>, as stored when it has no attribute code
    const byField = read(magentoPlatform, page, undefined, { 'super_attribute[93]': '286' });
    expect(byField?.price).toBe(420);
    expect(read(magentoPlatform, page, undefined, { color: '223' })).toMatchObject({
      price: 430,
      availability: 'out_of_stock',
    });
  });

  it('reports an option that no product has as sold out', () => {
    expect(read(magentoPlatform, luma(config), undefined, { '93': 'Teak' })).toMatchObject({
      price: null,
      availability: 'out_of_stock',
    });
  });

  describe('when the option is no longer listed', () => {
    const hiding = { ...config, canDisplayShowOutOfStockStatus: false };
    const readBy = (spConfig: unknown, id?: string) =>
      read(magentoPlatform, luma(spConfig), id, { '93': 'Walnut' });

    it('reads the product by its ID, since the option may have been renamed', () => {
      expect(readBy(config, '130')).toMatchObject({ price: 420, availability: 'in_stock' });
    });

    it('is sold out if the ID is gone too and the store hides sold-out options', () => {
      expect(readBy(hiding, '140')).toMatchObject({ price: null, availability: 'out_of_stock' });
    });

    it('is unknown without an ID or if the store shows sold-out options', () => {
      expect(readBy(hiding)).toMatchObject({ price: null, availability: 'unknown' });
      expect(readBy(config, '140')).toMatchObject({ price: null, availability: 'unknown' });
    });
  });

  it('saves the ID of the product that has the selected options', () => {
    const swatch = (id: string, label: string) =>
      `<div class="swatch-attribute" data-attribute-id="93">
         <div class="swatch-option selected" data-option-id="${id}" aria-label="${label}"></div></div>`;
    const detect = (html: string) =>
      magentoPlatform.detectVariantState!(
        new DOMParser().parseFromString(html, 'text/html'),
        new URL('https://shop.example.com/')
      );
    expect(detect(luma(config) + swatch('286', 'Oak'))).toMatchObject({
      variantId: '130',
      attributes: { '93': 'Oak' },
    });
    expect(detect(luma(config) + swatch('224', 'Teak')).variantId).toBeNull();
  });

  describe('when the label of one option is the ID of another', () => {
    const attribute = {
      id: '93',
      code: 'size',
      label: 'Size',
      options: [
        { id: '42', label: '41', products: ['130'] },
        { id: '43', label: '42', products: ['131'] },
      ],
    };
    const index = { '130': { '93': '42' }, '131': { '93': '43' } };
    const page = luma({ ...config, attributes: { '93': attribute }, index });
    const detect = (html: string) =>
      magentoPlatform.detectVariantState!(
        new DOMParser().parseFromString(page + html, 'text/html'),
        new URL('https://shop.example.com/')
      ).variantId;

    it('saves the product of the option that is selected', () => {
      const swatch = `<div class="swatch-attribute" data-attribute-id="93">
        <div class="swatch-option selected" data-option-id="43" aria-label="42"></div></div>`;
      const radio = `<input type="radio" name="super_attribute[93]" value="43"
        data-option-label="42" checked>`;
      const select = `<select class="super-attribute-select" name="super_attribute[93]">
        <option value="42" selected>41</option></select>`;
      expect(detect(swatch)).toBe('131');
      expect(detect(radio)).toBe('131');
      expect(detect(select)).toBe('130');
    });

    it('does not guess without the ID of the product', () => {
      expect(read(magentoPlatform, page, undefined, { '93': '42' })).toMatchObject({
        price: null,
        availability: 'unknown',
      });
      expect(read(magentoPlatform, page, '131', { '93': '42' })?.price).toBe(430);
    });
  });

  it('does not take the same option of a related product', () => {
    const page = (id: string) =>
      `${luma({ ...config, productId: id })}<input type="hidden" name="product" value="80">`;
    expect(read(magentoPlatform, page('81'), undefined, { '93': 'Oak' })).toBeNull();
    expect(read(magentoPlatform, page('80'), undefined, { '93': 'Oak' })?.price).toBe(420);
  });

  it('skips JSON of another shape', () => {
    const other = json({ index: 'products', attributes: ['color'] });
    expect(read(magentoPlatform, other, undefined, { '93': 'Oak' })).toBeNull();
  });

  it('reads the selected Hyvä swatch', () => {
    const doc = new DOMParser().parseFromString(
      `<input type="radio" name="super_attribute[93]" value="286" data-option-label="Oak" checked>`,
      'text/html'
    );
    const state = magentoPlatform.detectVariantState!(doc, new URL('https://shop.example.com/'));
    expect(state?.attributes).toEqual({ '93': 'Oak' });
  });

  it('reads stock from the option when the store hides sold-out options', () => {
    const hidden = { ...config, canDisplayShowOutOfStockStatus: false, salable: [] };
    expect(read(magentoPlatform, luma(hidden), undefined, { '93': 'Sage' })?.availability).toBe(
      'in_stock'
    );
  });
});
