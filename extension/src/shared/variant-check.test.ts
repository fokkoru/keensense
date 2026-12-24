import { describe, expect, it, vi } from 'vitest';

vi.mock('./storage', () => ({
  getLlmSettings: vi.fn(async () => ({ llmEnabled: false, chromeAiEnabled: false })),
}));

import { runExtraction } from './extraction-pipeline';

const URL = 'https://shop.example.com/products/tee';
const ld = (data: unknown) => `<script type="application/ld+json">${JSON.stringify(data)}</script>`;
const json = (data: unknown) => `<script type="application/json">${JSON.stringify(data)}</script>`;

function check(html: string, tracked: { variantId?: string; variantAttributes?: object }) {
  return runExtraction({
    url: URL,
    html: `<html><body>${html}</body></html>`,
    ...tracked,
  } as never);
}

const aggregate = ld({
  '@type': 'Product',
  offers: { '@type': 'AggregateOffer', lowPrice: 20, highPrice: 30, availability: 'InStock' },
});

describe('background check of a tracked variant', () => {
  it('does not record the price of a sibling for a sold-out variant without a price', async () => {
    const group = ld({
      '@type': 'ProductGroup',
      hasVariant: [
        { '@type': 'Product', size: 'S', offers: { price: 50, availability: 'InStock' } },
        { '@type': 'Product', size: 'M', offers: { availability: 'OutOfStock' } },
      ],
    });
    const meta = '<meta property="product:price:amount" content="50">';
    const result = await check(meta + group, { variantAttributes: { size: 'M' } });
    expect(result).toMatchObject({ price: null, availability: 'out_of_stock', error: null });
  });

  it('keeps the price of a sold-out product that lists no variants', async () => {
    const page = ld({ '@type': 'Product', offers: { price: '10.00', availability: 'OutOfStock' } });
    expect(await check(page, { variantAttributes: { size: 'M' } })).toMatchObject({
      price: '10.00',
      availability: 'out_of_stock',
    });
  });

  it('does not take the stock of the default variant when the page states only a range', async () => {
    const range = { '@type': 'AggregateOffer', lowPrice: 20, highPrice: 30 };
    const html = `<p id="stock">In stock</p>${ld({ '@type': 'Product', offers: range })}`;
    const tracked = { variantAttributes: { size: 'M' }, availabilitySelector: '#stock' };
    expect(await check(html, tracked)).toMatchObject({
      price: null,
      availability: 'unknown',
      trackedVariant: 'unresolved',
    });
  });

  it('takes the stock text only when the page shows the variant that the data lists', async () => {
    const offers = (url: string) => ({ price: 20, url });
    const listing = ld({
      '@type': 'ProductGroup',
      hasVariant: [
        { '@type': 'Product', size: 'S', offers: offers('?variant=1') },
        { '@type': 'Product', size: 'M', offers: offers('?variant=2') },
      ],
    });
    const html = `<html><body><p id="stock">In stock</p>${listing}</body></html>`;
    const stockAt = async (url: string) => {
      const tracked = { variantId: '2', variantAttributes: { size: 'M' } };
      return (await runExtraction({ url, html, availabilitySelector: '#stock', ...tracked }))
        .availability;
    };
    expect(await stockAt(URL)).toBe('unknown');
    expect(await stockAt(`${URL}?variant=2`)).toBe('in_stock');
  });

  it('takes the stock text when the URL names the options instead of an ID', async () => {
    const hasVariant = ['S', 'M'].map((size) => ({
      '@type': 'Product',
      size,
      offers: { price: 20, url: `?size=${size}` },
    }));
    const listing = ld({ '@type': 'ProductGroup', hasVariant });
    const html = `<html><body><p id="stock">In stock</p>${listing}</body></html>`;
    const tracked = { variantAttributes: { size: 'M' }, availabilitySelector: '#stock' };
    const result = await runExtraction({ url: `${URL}?size=M`, html, ...tracked });
    expect(result.availability).toBe('in_stock');
  });

  it('does not take another price for the sold-out variant that the URL alone names', async () => {
    const offers = [
      { url: '?variant=7', availability: 'OutOfStock' },
      { url: '?variant=8', availability: 'InStock', price: 20 },
    ];
    const html = `<html><head><meta property="og:price:amount" content="20"></head>
      <body>${ld({ '@type': 'Product', offers })}</body></html>`;
    const result = await runExtraction({ url: `${URL}?variant=7`, html });
    expect(result).toMatchObject({ price: null, availability: 'out_of_stock' });
  });

  describe('list price', () => {
    const listPrice = { price: 200, priceType: 'https://schema.org/ListPrice' };

    it('is not that of another offer when the URL alone selects one', async () => {
      const html = ld({
        '@type': 'Product',
        offers: [
          { price: 90, url: '?variant=1', priceSpecification: listPrice },
          { price: 120, url: '?variant=2' },
        ],
      });
      const url = `${URL}?variant=2`;
      expect(await runExtraction({ url, html })).toMatchObject({ price: '120', listPrice: null });
    });

    it('is not that of the whole product when the price of the variant is unknown', async () => {
      const range = { '@type': 'AggregateOffer', lowPrice: 20, highPrice: 30 };
      const html = ld({
        '@type': 'Product',
        offers: { ...range, priceSpecification: listPrice },
      });
      expect(await check(html, { variantAttributes: { size: 'M' } })).toMatchObject({
        price: null,
        listPrice: null,
      });
    });
  });

  describe('WooCommerce', () => {
    const page = (variations: unknown) =>
      `${aggregate}<div class="woocommerce"><form class="variations_form cart"
        data-product_variations='${JSON.stringify(variations)}'></form></div>`;
    const variation = {
      variation_id: 1,
      display_price: 18.327,
      is_in_stock: true,
      backorders_allowed: false,
      attributes: { attribute_size: 'S' },
    };

    it('takes the price from the product schema when only that lists the variation', async () => {
      const hasVariant = [{ '@type': 'Product', size: 'M', offers: { price: 25 } }];
      const html = page([variation]).replace(
        aggregate,
        ld({ '@type': 'ProductGroup', hasVariant })
      );
      expect(await check(html, { variantAttributes: { size: 'M' } })).toMatchObject({
        price: '25',
        trackedVariant: 'listed',
      });
    });

    describe('when the store no longer lists the variation', () => {
      const tracked = { variantId: '2', variantAttributes: { size: 'M' } };

      it('is sold out if the store still offers its size', async () => {
        const sizes = '<select name="attribute_size"><option>S</option><option>M</option></select>';
        const html = page([variation]).replace('</form>', `${sizes}</form>`);
        expect(await check(html, tracked)).toMatchObject({
          price: null,
          availability: 'out_of_stock',
        });
      });

      it('is sold out if no variation is listed', async () => {
        expect(await check(page([]), tracked)).toMatchObject({
          price: null,
          availability: 'out_of_stock',
        });
      });

      it('is unknown, without the price of another, if its size is gone too', async () => {
        for (const watched of [tracked, { variantId: '2' }]) {
          expect(await check(page([variation]), watched)).toMatchObject({
            price: null,
            availability: 'unknown',
            error: null,
          });
        }
      });
    });

    it('reads a price that a plugin wrote as text', async () => {
      const result = await check(page([{ ...variation, display_price: '20.00' }]), {
        variantId: '1',
      });
      expect(result.price).toBe('20.00');
    });

    it.each(['19,99', '19.99 €'])('reads the text %s', async (display_price) => {
      const result = await check(page([{ ...variation, display_price }]), { variantId: '1' });
      expect(result.price).toBe('19.99');
    });

    it('takes the price from elsewhere when it cannot read the text', async () => {
      const single = ld({ '@type': 'Product', offers: { price: 25 } });
      const html = page([{ ...variation, display_price: 'Call us' }]).replace(aggregate, single);
      expect((await check(html, { variantId: '1' })).price).toBe('25');
    });

    it('does not take the stock of the whole product when variations are not inlined', async () => {
      expect((await check(page(false), { variantId: '2' })).availability).toBe('unknown');
    });

    it('does not turn three decimals into thousands', async () => {
      expect((await check(page([variation]), { variantId: '1' })).price).toBe('18.33');
    });
  });

  describe('when the platform knows the variant but not its stock', () => {
    const boot = {
      styleColor: 'AA0001-600',
      statusModifier: 'BUYABLE_BUY',
      prices: { currency: 'USD', currentPrice: 120 },
      sizes: [{ label: '10', localizedLabel: '10' }],
    };
    const props = { pageProps: { productGroups: [{ products: { a: boot } }] } };
    const stockWhenPageSays = async (availability: string) => {
      const page =
        `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props })}</script>` +
        ld({ '@type': 'Product', offers: { price: 120, availability } });
      const result = await runExtraction({
        url: 'https://www.stylecolor.com/t/boot-Pcy8G0IR/AA0001-600',
        html: `<html><body>${page}</body></html>`,
        variantAttributes: { size: '10' },
      });
      return result.availability;
    };

    it('does not take that of the whole product, unless nothing can be bought', async () => {
      expect(await stockWhenPageSays('InStock')).toBe('unknown');
      expect(await stockWhenPageSays('OutOfStock')).toBe('out_of_stock');
    });
  });

  it('does not take the stock of the default variant when Shopify states only the price', async () => {
    const page =
      '<script src="https://cdn.shopify.com/s/theme.js"></script>' +
      '<script>var meta = {"product":{"variants":[{"id":1,"price":1000},{"id":2,"price":1200}]}};</script>';
    const stockAt = async (url: string, availability: string) => {
      const whole = ld({ '@type': 'Product', offers: { price: '10.00', availability } });
      const html = `<html><body>${page}${whole}</body></html>`;
      const result = await runExtraction({ url, html, variantId: '2' });
      expect(result.price).toBe('12.00');
      return result.availability;
    };
    expect(await stockAt(URL, 'InStock')).toBe('unknown');
    expect(await stockAt(URL, 'OutOfStock')).toBe('out_of_stock');
    expect(await stockAt(`${URL}?variant=2`, 'InStock')).toBe('in_stock');

    const offers = { price: 12, availability: 'InStock' };
    const hasVariant = [{ '@type': 'Product', sku: '2', offers }];
    const html = `<html><body>${page}${ld({ '@type': 'ProductGroup', hasVariant })}</body></html>`;
    expect((await runExtraction({ url: URL, html, variantId: '2' })).availability).toBe('in_stock');
  });

  it('takes the currency from structured data when the platform data has none', async () => {
    const page =
      '<script src="https://cdn.shopify.com/s/theme.js"></script>' +
      ld({ '@type': 'Product', offers: { price: '10.00', priceCurrency: 'CAD' } }) +
      json({ variants: [{ id: 1, price: 1000, available: true }] });
    expect(await check(page, { variantId: '1' })).toMatchObject({
      price: '10.00',
      currency: 'CAD',
      extractionMethod: 'platform_data',
    });
  });
});
