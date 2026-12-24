import { describe, expect, it } from 'vitest';
import { detectPlatform, extractVariantPrice } from '../index';
import { styleColorPlatform } from '../style-color';

const RED = 'https://shop.example.com/ca/t/boot-Pcy8G0IR/AA0001-600';
const BLUE = 'https://shop.example.com/ca/t/boot-Pcy8G0IR/AA0001-400';

const colour = (styleColor: string, statusModifier: string, extra: object = {}) => ({
  styleColor,
  statusModifier,
  featuredAttributes: [],
  prices: { currency: 'CAD', currentPrice: 156.99, initialPrice: 185 },
  sizes: [
    { label: '10', localizedLabel: 'M 10 / W 11.5', status: 'ACTIVE' },
    { label: '11', localizedLabel: 'M 11 / W 12.5', status: 'ACTIVE' },
  ],
  ...extra,
});

/** `inStock` holds the sizes that the page's script lists, or null before it has run. */
function read(
  products: Array<ReturnType<typeof colour>>,
  { url = RED, size, inStock = null }: { url?: string; size?: string; inStock?: string[] | null }
) {
  const data = {
    props: {
      pageProps: {
        selectedProduct: products[0],
        productGroups: [{ products: Object.fromEntries(products.map((p) => [p.styleColor, p])) }],
      },
    },
  };
  const hasVariant = (inStock ?? ['10', '11']).map((label) => ({
    '@type': 'Product',
    mpn: 'AA0001-600',
    size: label,
    offers: {
      price: 156.99,
      ...(inStock ? { availability: 'https://schema.org/InStock' } : {}),
    },
  }));
  const html = `<html><body>
    <script id="__NEXT_DATA__" type="application/json">${JSON.stringify(data)}</script>
    <script type="application/ld+json">${JSON.stringify([{ '@type': 'ProductGroup', hasVariant }])}</script>
    </body></html>`;
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const attributes = size ? { size } : undefined;
  return extractVariantPrice(doc, html, undefined, attributes, styleColorPlatform, new URL(url));
}

describe('style-color shop', () => {
  it.each([
    [RED, '{"selectedProduct":{"styleColor":"AA0001-600"}}', 'style-color'],
    [RED, '{"selectedProduct":{}}', undefined],
    ['https://shop.example.com/products/boot', '{"styleColor":"AA0001-600"}', undefined],
  ])('is recognised by its address and page data: %s %s', (url, data, id) => {
    const html = `<script id="__NEXT_DATA__" type="application/json">${data}</script>`;
    const doc = new DOMParser().parseFromString(html, 'text/html');
    expect(detectPlatform(doc, html, new URL(url))?.id).toBe(id);
  });

  it.each([
    ['BUYABLE_BUY', 'in_stock'],
    ['BUYABLE_LINE', 'in_stock'],
    ['BUYABLE_PRE_ORDER', 'back_order'],
    ['OUT_OF_STOCK', 'out_of_stock'],
    ['OUT_OF_STOCK_SEARCHABLE', 'out_of_stock'],
    ['NOTIFY_ME', 'out_of_stock'],
    ['COMING_SOON', 'out_of_stock'],
    ['EXCLUSIVE_ACCESS', undefined],
  ])('reads the status of a colour: %s is %s', (status, availability) => {
    expect(read([colour('AA0001-600', status)], {})).toEqual({
      price: 156.99,
      currency: 'CAD',
      listPrice: '185',
      availability,
    });
  });

  it('trusts the sold-out mark over the status', () => {
    const product = colour('AA0001-600', 'BUYABLE_BUY', { featuredAttributes: ['OUT_OF_STOCK'] });
    expect(read([product], {})?.availability).toBe('out_of_stock');
  });

  it('reads the colour in the URL, not the one the page loaded first', () => {
    const products = [colour('AA0001-600', 'BUYABLE_BUY'), colour('AA0001-400', 'OUT_OF_STOCK')];
    expect(read(products, { url: BLUE })?.availability).toBe('out_of_stock');
    expect(read(products, { url: `${BLUE}?x=1` })?.availability).toBe('out_of_stock');
    expect(
      read(products, { url: 'https://shop.example.com/ca/t/boot-Pcy8G0IR' })?.availability
    ).toBe('in_stock');
    expect(
      read(products, { url: 'https://shop.example.com/ca/t/boot-Pcy8G0IR/AA0001-999' })
    ).toBeNull();
  });

  it('has no list price without a discount', () => {
    const prices = { currency: 'CAD', currentPrice: 185, initialPrice: 185 };
    expect(read([colour('AA0001-600', 'BUYABLE_BUY', { prices })], {})?.listPrice).toBeNull();
  });

  describe('stock of a size', () => {
    const product = colour('AA0001-600', 'BUYABLE_BUY');

    it('is in stock when the script lists it', () => {
      const size = 'M 11 / W 12.5';
      expect(read([product], { size, inStock: ['11'] })?.availability).toBe('in_stock');
    });

    it('is sold out when the script left it out', () => {
      const size = 'M 10 / W 11.5';
      expect(read([product], { size, inStock: ['11'] })).toMatchObject({
        price: 156.99,
        availability: 'out_of_stock',
      });
    });

    it.each([
      ['UK 4', 'in_stock'],
      ['UK 4.5', 'out_of_stock'],
    ])('is read by the local label, which the page shows with a prefix: %s', (size, stock) => {
      const sizes = [
        { label: '4', localizedLabel: '3.5' },
        { label: '4.5', localizedLabel: '4' },
        { label: '5', localizedLabel: '4.5' },
      ];
      const british = colour('AA0001-600', 'BUYABLE_BUY', { sizes });
      expect(read([british], { size, inStock: ['4.5'] })?.availability).toBe(stock);
    });

    it('is not known before the script has run', () => {
      expect(read([product], { size: 'M 10 / W 11.5' })).toMatchObject({
        price: 156.99,
        availability: 'unknown',
      });
    });

    it('is not taken from the colour that the script listed before', () => {
      const other = colour('AA0001-400', 'BUYABLE_BUY');
      const answer = read([product, other], { url: BLUE, size: 'M 10 / W 11.5', inStock: ['11'] });
      expect(answer?.availability).toBe('unknown');
    });

    it.each([
      [null, 'back_order'],
      [['10'], 'back_order'],
      [['11'], 'out_of_stock'],
    ])('stays on pre-order with the colour unless it is sold out: %j', (inStock, stock) => {
      const preOrder = colour('AA0001-600', 'BUYABLE_PRE_ORDER');
      const answer = read([preOrder], { size: 'M 10 / W 11.5', inStock });
      expect(answer?.availability).toBe(stock);
    });

    it('is sold out when the whole colour is', () => {
      const soldOut = colour('AA0001-600', 'OUT_OF_STOCK');
      expect(read([soldOut], { size: 'M 10 / W 11.5' })?.availability).toBe('out_of_stock');
    });

    it('comes without a price when the shop does not list the size', () => {
      expect(read([product], { size: 'M 17 / W 18.5' })).toMatchObject({
        price: null,
        availability: 'unknown',
      });
    });
  });

  it('reports nothing for a page without product data', () => {
    const doc = new DOMParser().parseFromString(
      '<script id="__NEXT_DATA__">{</script>',
      'text/html'
    );
    const url = new URL(RED);
    expect(extractVariantPrice(doc, '', undefined, undefined, styleColorPlatform, url)).toBeNull();
  });
});
