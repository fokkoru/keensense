import { describe, it, expect } from 'vitest';
import {
  extractStructuredAvailability,
  extractProductMeta,
  extractWithLog,
  type ExtractionContext,
} from './extraction';

const priceIn = (doc: Document, ctx?: ExtractionContext) => extractWithLog(doc, ctx).result;

function docWithJsonLd(...payloads: unknown[]): Document {
  const scripts = payloads
    .map((p) => `<script type="application/ld+json">${JSON.stringify(p)}</script>`)
    .join('');
  return new DOMParser().parseFromString(`<html><head>${scripts}</head></html>`, 'text/html');
}

const IN = 'https://schema.org/InStock';
const OUT = 'https://schema.org/OutOfStock';
const PAGE = 'https://shop.example/products/boot';

function offer(price: number, availability: string | undefined, extra: object = {}) {
  return { '@type': 'Offer', price, priceCurrency: 'USD', availability, ...extra };
}

describe('stock of a product with several offers', () => {
  const product = {
    '@type': 'Product',
    name: 'Boot',
    offers: [
      offer(100, OUT, { sku: 'B-7', url: `${PAGE}?variant=7` }),
      offer(120, IN, { sku: 'B-8', url: `${PAGE}?variant=8` }),
    ],
  };

  it('is in stock when any offer can be bought', () => {
    expect(extractStructuredAvailability(docWithJsonLd(product))).toBe('in_stock');
  });

  it('reads the price and stock of the offer the page URL selects', () => {
    const doc = docWithJsonLd(product);
    const seven = { pageUrl: `${PAGE}?variant=7` };
    const eight = { pageUrl: `${PAGE}?utm_source=mail&variant=8` };

    expect(priceIn(doc, seven)?.price).toBe('100');
    expect(extractStructuredAvailability(doc, seven)).toBe('out_of_stock');
    expect(priceIn(doc, eight)?.price).toBe('120');
    expect(extractStructuredAvailability(doc, eight)).toBe('in_stock');
  });

  it('matches a tracked variant ID when the URL path differs', () => {
    const doc = docWithJsonLd(product);
    const ctx = { pageUrl: 'https://shop.example/collections/all/products/boot', variantId: '8' };

    expect(priceIn(doc, ctx)?.price).toBe('120');
  });

  it('does not name attributes, which would be stored, when only the ID or a shared URL matched', () => {
    const byId = { pageUrl: PAGE, variantId: '8', variantAttributes: { Color: 'Red' } };
    expect(priceIn(docWithJsonLd(product), byId)?.variantAttributes).toBeUndefined();

    const red = `${PAGE}?colour=red`;
    const hasVariant = [
      { '@type': 'Product', size: 'S', offers: offer(90, IN, { url: red }) },
      { '@type': 'Product', size: 'M', offers: offer(90, IN, { url: red }) },
      { '@type': 'Product', size: 'M', offers: offer(80, IN, { url: `${PAGE}?colour=blue` }) },
    ];
    const shared = docWithJsonLd({ '@type': 'ProductGroup', hasVariant });
    expect(priceIn(shared, { pageUrl: red })).toMatchObject({
      price: '90',
      variantAttributes: undefined,
    });
  });

  it('keeps the first price when nothing identifies a variant', () => {
    expect(priceIn(docWithJsonLd(product), { pageUrl: PAGE })?.price).toBe('100');
  });

  describe('when the tracked variant is not listed', () => {
    const ctx = { pageUrl: PAGE, variantId: '9' };
    const withStock = (...stock: string[]) => ({
      ...product,
      offers: product.offers.map((o, i) => ({ ...o, availability: stock[i] })),
    });

    it.each([
      ['differ', withStock(OUT, IN)],
      ['are all in stock', withStock(IN, IN)],
    ])('is unknown if its siblings %s', (_siblings, tracked) => {
      expect(extractStructuredAvailability(docWithJsonLd(tracked), ctx)).toBe('unknown');
    });

    it('is unknown if one sibling is left', () => {
      const doc = docWithJsonLd({ ...product, offers: product.offers[1] });
      expect(extractStructuredAvailability(doc, ctx)).toBe('unknown');
    });

    it('is unknown if a sibling has the bare product URL', () => {
      const offers = [offer(90, IN, { url: PAGE }), offer(95, IN, { url: `${PAGE}?variant=2` })];
      const doc = docWithJsonLd({ ...product, offers });
      expect(extractStructuredAvailability(doc, ctx)).toBe('unknown');
    });

    it('is sold out if all its siblings are', () => {
      const doc = docWithJsonLd(withStock(OUT, OUT));
      expect(extractStructuredAvailability(doc, ctx)).toBe('out_of_stock');
    });

    it('does not take the stock of a related product or of the whole page', () => {
      const doc = docWithJsonLd(product, { '@type': 'Product', offers: offer(5, IN) });
      doc.head.insertAdjacentHTML(
        'beforeend',
        '<meta property="product:availability" content="instock">'
      );
      expect(extractStructuredAvailability(doc, ctx)).toBe('unknown');
    });
  });

  it('prefers the tracked size over the variant that has the bare product URL', () => {
    const doc = docWithJsonLd({
      '@type': 'ProductGroup',
      hasVariant: [
        { '@type': 'Product', size: 'S', offers: offer(90, IN, { url: PAGE }) },
        { '@type': 'Product', size: 'M', offers: offer(120, OUT, { url: `${PAGE}?variant=2` }) },
      ],
    });
    const ctx = { pageUrl: PAGE, variantAttributes: { size: 'M' } };
    expect(priceIn(doc, ctx)?.price).toBe('120');
    expect(extractStructuredAvailability(doc, ctx)).toBe('out_of_stock');
  });

  it('reads offers nested in an AggregateOffer', () => {
    const offers = {
      '@type': 'AggregateOffer',
      lowPrice: 1,
      offers: [offer(1, OUT), offer(2, IN)],
    };
    expect(extractStructuredAvailability(docWithJsonLd({ '@type': 'Product', offers }))).toBe(
      'in_stock'
    );
  });
});

describe('stock of a ProductGroup', () => {
  function group(variants: Array<{ name: string; stock?: string; url?: string; size?: string }>) {
    return {
      '@type': 'ProductGroup',
      name: "Beta Jacket Men's",
      variesBy: ['https://schema.org/size'],
      hasVariant: variants.map((v) => ({
        '@type': 'Product',
        name: v.name,
        size: v.size,
        offers: offer(100, v.stock, { url: v.url }),
      })),
    };
  }

  it('is in stock when the URL only names an audience and one size is left', () => {
    const doc = docWithJsonLd(
      group([
        { name: "Beta Jacket Men's, Size XXXL", stock: OUT },
        { name: "Beta Jacket Men's, Size S", stock: IN },
      ])
    );
    const ctx = { pageUrl: 'https://shop.example/shop/mens/beta-jacket' };
    expect(extractStructuredAvailability(doc, ctx)).toBe('in_stock');
  });

  it('does not take a women variant for a men page', () => {
    const doc = docWithJsonLd(
      group([
        { name: "Jacket Women's", stock: IN },
        { name: "Jacket Men's", stock: OUT },
      ])
    );
    const ctx = { pageUrl: 'https://shop.example/shop/mens/jacket' };
    expect(extractStructuredAvailability(doc, ctx)).toBe('out_of_stock');
  });

  it('matches size M as a word, not as a letter of another word', () => {
    const doc = docWithJsonLd(
      group([
        { name: "Men's Premium Jacket - S", stock: IN },
        { name: "Men's Premium Jacket - M", stock: OUT },
      ])
    );
    const ctx = { pageUrl: PAGE, variantAttributes: { size: 'M' } };
    expect(extractStructuredAvailability(doc, ctx)).toBe('out_of_stock');
  });

  it('prefers the exact property over a longer value that contains it', () => {
    const doc = docWithJsonLd({
      '@type': 'ProductGroup',
      hasVariant: [
        {
          '@type': 'Product',
          name: 'Jacket, Black Sapphire',
          color: 'Black Sapphire',
          offers: offer(90, IN),
        },
        { '@type': 'Product', name: 'Jacket, Black', color: 'Black', offers: offer(100, OUT) },
      ],
    });
    const ctx = { pageUrl: PAGE, variantAttributes: { color: 'Black' } };
    expect(priceIn(doc, ctx)?.price).toBe('100');
    expect(extractStructuredAvailability(doc, ctx)).toBe('out_of_stock');
  });

  it.each([
    ['M', 'Tee - M/L', 'Tee - M'],
    ['S', 'S-Works Tee - M', 'S-Works Tee - S'],
  ])('matches size %s as a separate word before a part of one', (size, other, own) => {
    const doc = docWithJsonLd({
      '@type': 'ProductGroup',
      hasVariant: [
        { '@type': 'Product', name: other, offers: offer(90, IN) },
        { '@type': 'Product', name: own, offers: offer(100, OUT) },
      ],
    });
    const ctx = { pageUrl: PAGE, variantAttributes: { size } };
    expect(extractStructuredAvailability(doc, ctx)).toBe('out_of_stock');
  });

  it('does not take a part of the name for a size when the variant states another', () => {
    const doc = docWithJsonLd({
      '@type': 'ProductGroup',
      hasVariant: [
        { '@type': 'Product', name: 'S-Works Tee', size: 'M', offers: offer(90, IN) },
        { '@type': 'Product', name: 'S-Works Tee', size: 'L', offers: offer(90, OUT) },
      ],
    });
    const ctx = { pageUrl: PAGE, variantAttributes: { size: 'S' } };
    expect(extractStructuredAvailability(doc, ctx)).toBe('unknown');
  });

  it('does not match size 6 to size 6.5', () => {
    const doc = docWithJsonLd(
      group([
        { name: 'Shoe - Size 6.5', stock: IN },
        { name: 'Shoe - Size 6', stock: OUT },
      ])
    );
    const ctx = { pageUrl: PAGE, variantAttributes: { size: '6' } };
    expect(extractStructuredAvailability(doc, ctx)).toBe('out_of_stock');
  });

  it('does not name one size when several share the URL of the chosen colour', () => {
    const doc = docWithJsonLd(
      group([
        { name: 'Shoe - Red - 6', stock: OUT, url: '/t/shoe/red' },
        { name: 'Shoe - Blue - 6', stock: OUT, url: '/t/shoe/blue' },
        { name: 'Shoe - Blue - 7', stock: IN, url: '/t/shoe/blue' },
      ])
    );
    const ctx = { pageUrl: 'https://shop.example/t/shoe/blue' };
    expect(priceIn(doc, ctx)?.title).toBe("Beta Jacket Men's");
    expect(extractStructuredAvailability(doc, ctx)).toBe('in_stock');
  });

  it('does not take the bare-URL variant when the page URL has a variant parameter', () => {
    const doc = docWithJsonLd(
      group([
        { name: 'Boot - 6', stock: IN, url: PAGE },
        { name: 'Boot - 7', stock: OUT, url: `${PAGE}?variant=7` },
      ])
    );
    const ctx = { pageUrl: `${PAGE}?variant=9`, variantId: '9' };
    expect(extractStructuredAvailability(doc, ctx)).toBe('unknown');
  });
});

describe('schema.org spellings', () => {
  it.each([
    'InStock',
    'schema.org/InStock',
    'https://www.schema.org/InStock',
    ['https://schema.org/InStock'],
    { '@id': 'https://schema.org/InStock' },
  ])('reads availability %j', (availability) => {
    const doc = docWithJsonLd({ '@type': 'Product', offers: { '@type': 'Offer', availability } });
    expect(extractStructuredAvailability(doc)).toBe('in_stock');
  });

  it('reads types written as URLs and a product under mainEntity', () => {
    const doc = docWithJsonLd({
      '@type': 'ItemPage',
      mainEntity: {
        '@type': 'http://schema.org/Product',
        offers: { '@type': 'http://schema.org/AggregateOffer', lowPrice: 5, availability: OUT },
      },
    });
    expect(priceIn(doc)?.price).toBe('5');
    expect(extractStructuredAvailability(doc)).toBe('out_of_stock');
  });
});

it('reads a product in an array nested in @graph', () => {
  const doc = docWithJsonLd({ '@graph': [[{ '@type': 'Product', offers: offer(10, OUT) }]] });
  expect(priceIn(doc)?.price).toBe('10');
});

describe('price given only in priceSpecification', () => {
  it('reads the selling price and the list price by priceType', () => {
    const doc = docWithJsonLd({
      '@type': 'Product',
      offers: {
        '@type': 'Offer',
        priceSpecification: [
          { price: '19.99', priceCurrency: 'EUR', priceType: 'https://schema.org/ListPrice' },
          { price: '1.50', priceCurrency: 'EUR', referenceQuantity: { value: 100 } },
          { price: '14.99', priceCurrency: 'EUR' },
        ],
      },
    });
    expect(priceIn(doc)).toMatchObject({ price: '14.99', currency: 'EUR' });
    expect(extractProductMeta(doc).listPrice).toBe('19.99');
  });
});

it.each([
  ['a member price', { price: '9', validForMemberTier: { name: 'Gold' } }],
  ['the regular price of a sale', { price: '9', priceType: 'https://schema.org/RegularPrice' }],
])('does not read %s as the selling price', (_name, other) => {
  const sale = { price: '14.99', priceType: 'https://schema.org/SalePrice' };
  const doc = docWithJsonLd({ '@type': 'Product', offers: { priceSpecification: [other, sale] } });
  expect(priceIn(doc)?.price).toBe('14.99');
});

describe('products after the main one', () => {
  it('do not replace its availability', () => {
    const doc = docWithJsonLd(
      { '@type': 'Product', name: 'Main', offers: offer(10, OUT) },
      { '@type': 'Product', name: 'Related', offers: offer(20, IN) }
    );
    expect(extractProductMeta(doc).availability).toBe('out_of_stock');
  });
});

describe('microdata scopes', () => {
  const page = (related: string) =>
    new DOMParser().parseFromString(
      `<html><head><title>Alesis Nitro Max Kit</title></head><body>${related}
       <div itemscope itemtype="https://schema.org/Product">
         <ol itemscope itemtype="https://schema.org/BreadcrumbList">
           <li itemprop="itemListElement" itemscope itemtype="https://schema.org/ListItem">
             <meta itemprop="name" content="Home"></li></ol>
         <h1 itemprop="name">Alesis Nitro Max Kit</h1>
         <div itemprop="offers" itemscope itemtype="https://schema.org/Offer">
           <meta itemprop="price" content="359"><meta itemprop="priceCurrency" content="USD">
           <link itemprop="availability" href="https://schema.org/OutOfStock"></div>
       </div></body></html>`,
      'text/html'
    );

  it('reads the product name, not the breadcrumb name', () => {
    expect(priceIn(page(''))?.price).toBe('359');
  });

  it('reads the availability of the main product, not of a related one', () => {
    const related = `<div itemscope itemtype="https://schema.org/Product">
      <span itemprop="name">Drum Throne Deluxe</span>
      <link itemprop="availability" href="https://schema.org/InStock"></div>`;
    expect(extractStructuredAvailability(page(related))).toBe('out_of_stock');
  });

  it('does not count a related product nested in the main one', () => {
    const doc = page('');
    doc.querySelector('h1')!.insertAdjacentHTML(
      'afterend',
      `<div itemprop="isRelatedTo" itemscope itemtype="https://schema.org/Product">
         <link itemprop="availability" href="https://schema.org/InStock"></div>`
    );
    expect(extractStructuredAvailability(doc)).toBe('out_of_stock');
  });

  it('is unknown when no product is the main one and their stock differs', () => {
    const product = (stock: string) =>
      `<div itemscope itemtype="https://schema.org/Product">
         <link itemprop="availability" href="https://schema.org/${stock}"></div>`;
    const doc = new DOMParser().parseFromString(
      product('InStock') + product('SoldOut'),
      'text/html'
    );
    expect(extractStructuredAvailability(doc)).toBe('unknown');
  });
});

describe('microdata with an offer per variant', () => {
  const microOffer = (id: string, price: number, stock: string) =>
    `<div itemprop="offers" itemscope itemtype="https://schema.org/Offer">
       <meta itemprop="sku" content="${id}"><meta itemprop="price" content="${price}">
       <meta itemprop="priceCurrency" content="USD">
       <link itemprop="availability" href="https://schema.org/${stock}"></div>`;
  const page = (...offers: string[]) =>
    new DOMParser().parseFromString(
      `<html><head><title>Winter Jacket</title></head><body>
       <meta property="product:price:amount" content="90">
       <div itemscope itemtype="https://schema.org/Product">
         <h1 itemprop="name">Winter Jacket</h1>${offers.join('')}</div></body></html>`,
      'text/html'
    );
  const medium = microOffer('M1', 120, 'OutOfStock');
  const small = microOffer('S1', 90, 'InStock');

  it.each([
    ['first', page(medium, small)],
    ['last', page(small, medium)],
  ])('reads the tracked one when it comes %s', (_place, doc) => {
    expect(priceIn(doc, { variantId: 'M1' })?.price).toBe('120');
    expect(extractStructuredAvailability(doc, { variantId: 'M1' })).toBe('out_of_stock');
  });

  it('does not take the price per 100 g for that of the offer', () => {
    const perUnit = `<div itemprop="priceSpecification" itemscope
      itemtype="https://schema.org/UnitPriceSpecification"><meta itemprop="price" content="2.5"></div>`;
    const doc = page(...[small, medium].map((o) => o.replace('</div>', `${perUnit}</div>`)));
    expect(priceIn(doc, { variantId: 'M1' })?.price).toBe('120');
  });

  it('reads a size that is an item of its own', () => {
    const size = (name: string) =>
      `<div itemprop="size" itemscope><meta itemprop="name" content="${name}"></div>`;
    const doc = page(
      small.replace('</div>', `${size('S')}</div>`),
      medium.replace('</div>', `${size('M')}</div>`)
    );
    expect(priceIn(doc, { variantAttributes: { size: 'M' } })?.price).toBe('120');
  });

  it('gives no price and no stock when the tracked one is not listed', () => {
    const doc = page(small, microOffer('L1', 95, 'OutOfStock'));
    expect(priceIn(doc, { variantId: 'M1' })).toBeNull();
    expect(extractStructuredAvailability(doc, { variantId: 'M1' })).toBe('unknown');
  });
});

describe('matching a tracked variant', () => {
  const medium = { variantAttributes: { size: 'M' } };
  const group = (...hasVariant: object[]) =>
    docWithJsonLd({ '@type': 'ProductGroup', name: 'Trail Tee', hasVariant });
  const listed = (fields: object, price: number, stock = IN) => ({
    '@type': 'Product',
    ...fields,
    offers: offer(price, stock),
  });

  it.each([
    [{ size: { '@type': 'SizeSpecification', name: 'M' } }],
    [{ size: 'M' }, { 'options[Size]': 'M' }],
    [{ name: 'Trail Tee - Red / M' }],
    [{ name: 'Trail Tee Red/M' }, { size: 'M', color: 'Red' }],
    [{ name: 'Trail Tee, Size M' }],
  ] as Array<[object, Record<string, string>?]>)('finds it by %j', (fields, attributes) => {
    const doc = group(listed({ size: 'S' }, 90), listed(fields, 120));
    const ctx = { variantAttributes: attributes ?? { size: 'M' } };
    expect(priceIn(doc, ctx)?.price).toBe('120');
  });

  it('ignores a store code in the page URL that no variant states', () => {
    const doc = group(
      listed({ color: 'Red', size: 'S' }, 90),
      listed({ color: 'Red', size: 'M' }, 120)
    );
    const pageUrl = 'https://shop.example.com/tee?color=12&size=M';
    expect(priceIn(doc, { pageUrl })?.price).toBe('120');
  });

  it('matches a number by value', () => {
    const doc = group(listed({ size: 41 }, 90), listed({ size: 42 }, 120));
    expect(priceIn(doc, { variantAttributes: { size: '42' } })?.price).toBe('120');
  });

  it.each([{ variantId: '5' }, {}])('reads a product that the page states twice (%j)', (id) => {
    const product = listed({ name: 'Trail Tee' }, 90);
    const doc = docWithJsonLd(listed({ name: 'Trail Tee', sku: 'T1' }, 90), product);
    expect(priceIn(doc, { ...medium, ...id })?.price).toBe('90');
    expect(extractStructuredAvailability(doc, { ...medium, ...id })).toBe('in_stock');
  });

  it('does not take a separate product that states another size', () => {
    const doc = docWithJsonLd(listed({ size: 'S' }, 90), listed({ size: 'M' }, 120, OUT));
    expect(priceIn(doc, medium)?.price).toBe('120');
    expect(extractStructuredAvailability(doc, medium)).toBe('out_of_stock');
  });

  it('takes the price, but not the stock, of a colour when the page lists no sizes', () => {
    const ctx = { variantAttributes: { color: 'Blue', size: 'M' } };
    const doc = group(listed({ color: 'Blue' }, 120), listed({ color: 'Red' }, 90));
    expect(priceIn(doc, ctx)?.price).toBe('120');
    expect(extractStructuredAvailability(doc, ctx)).toBe('unknown');
    const soldOut = group(listed({ color: 'Blue' }, 120, OUT), listed({ color: 'Red' }, 90));
    expect(extractStructuredAvailability(soldOut, ctx)).toBe('out_of_stock');
  });

  it('takes a price that all offers share when nothing tells them apart', () => {
    const offers = (...prices: number[]) =>
      docWithJsonLd({ '@type': 'Product', offers: prices.map((price) => offer(price, IN)) });
    expect(priceIn(offers(90, 90), medium)?.price).toBe('90');
    expect(priceIn(offers(90, 120), medium)).toBeNull();
  });

  it('takes the price of the group for a variant that has no offer', () => {
    const doc = docWithJsonLd({
      '@type': 'ProductGroup',
      offers: offer(100, IN),
      hasVariant: [
        { '@type': 'Product', size: 'S' },
        { '@type': 'Product', size: 'M' },
      ],
    });
    expect(priceIn(doc, medium)?.price).toBe('100');
  });
});

describe('which variant the page data is about', () => {
  const variant = (extra: object, offers: object) => ({ '@type': 'Product', ...extra, offers });
  const read = (ctx: object, ...payloads: unknown[]) => {
    const { result, availability, trackedVariant } = extractWithLog(
      docWithJsonLd(...payloads),
      ctx
    );
    return { price: result?.price, availability, trackedVariant };
  };
  const group = (hasVariant: object[], extra: object = {}) => ({
    '@type': 'ProductGroup',
    name: 'Trail Tee',
    hasVariant,
    ...extra,
  });

  it('gives neither price nor stock when variants that share the page URL differ', () => {
    const url = `${PAGE}?colour=red`;
    const page = group([
      variant({ size: 'S' }, offer(90, IN, { url })),
      variant({ size: 'M' }, offer(120, OUT, { url })),
      variant({ size: 'M' }, offer(80, IN, { url: `${PAGE}?colour=blue` })),
    ]);
    expect(read({ pageUrl: url, variantId: '5' }, page)).toEqual({
      price: undefined,
      availability: 'unknown',
      trackedVariant: 'unresolved',
    });
  });

  it('does not claim stock when only some variants at the page URL are sold out', () => {
    const url = `${PAGE}?colour=red`;
    const page = group([
      variant({ size: 'S' }, offer(90, IN, { url })),
      variant({ size: 'M' }, offer(90, OUT, { url })),
      variant({ size: 'M' }, offer(80, IN, { url: `${PAGE}?colour=blue` })),
    ]);
    expect(read({ pageUrl: url, variantId: '5' }, page)).toMatchObject({
      price: '90',
      availability: 'unknown',
    });
  });

  it('knows a size that only the variant names state, in another spelling', () => {
    const page = (...names: string[]) =>
      group(names.map((name, i) => variant({ name }, offer(90 + i, IN))));
    const priceOf = (size: string, ...names: string[]) =>
      read({ variantAttributes: { size, color: 'Red' } }, page(...names)).price;
    expect(priceOf('Medium', 'Trail Tee - S / Red', 'Trail Tee - M / Red')).toBe('91');
    expect(priceOf('42', 'Trail Tee - EU 41 / Red', 'Trail Tee - EU 42 / Red')).toBe('91');
    expect(priceOf('Medium', 'Trail Tee Red S', 'Trail Tee Red M')).toBe('91');
    expect(priceOf('Medium', 'Trail Tee - S/M / Red', 'Trail Tee - L / Red')).toBeUndefined();
  });

  it('leaves the price to the saved selector when no variant is tracked', () => {
    const page = group([
      variant({ name: 'Trail Tee Kids' }, { '@type': 'Offer', availability: IN }),
      variant({ name: 'Trail Tee Men' }, offer(120, IN)),
    ]);
    const pageUrl = 'https://shop.example/kids/trail-tee';
    expect(read({ pageUrl }, page)).toMatchObject({ price: undefined, trackedVariant: undefined });
  });

  it('tells products of one name apart by SKU', () => {
    const products = ['5', '6'].map((sku) =>
      variant({ name: 'Trail Tee', sku }, offer(Number(sku) * 10, sku === '6' ? OUT : IN))
    );
    expect(read({ variantId: '6' }, ...products)).toMatchObject({
      price: '60',
      availability: 'out_of_stock',
    });
  });

  it('reads the variants when a plugin states the whole product too', () => {
    const page = group(
      [variant({ size: 'S' }, offer(90, IN)), variant({ size: 'M' }, offer(120, OUT))],
      { sku: 'T1' }
    );
    const whole = variant({ name: 'Trail Tee', sku: 'T2' }, offer(90, IN));
    expect(read({ variantAttributes: { size: 'M' } }, page, whole)).toMatchObject({
      price: '120',
      availability: 'out_of_stock',
    });
    expect(read({ variantAttributes: { size: 'L' } }, page, whole).trackedVariant).toBe(
      'not_listed'
    );
  });

  it("does not take the product's price for a variant whose offer has none", () => {
    const page = group([variant({ size: 'M' }, { '@type': 'Offer', availability: IN })], {
      offers: offer(90, IN),
    });
    expect(read({ variantAttributes: { size: 'M' } }, page).price).toBeUndefined();
  });

  it('cannot tell the price when only variants of another axis are listed, at several prices', () => {
    const page = group([
      variant({ color: 'Red', name: 'Trail Tee Red S' }, offer(90, IN)),
      variant({ color: 'Red', name: 'Trail Tee Red L' }, offer(120, IN)),
    ]);
    const bare = group([
      variant({ color: 'Red' }, offer(90, IN)),
      variant({ color: 'Red' }, offer(120, IN)),
    ]);
    const ctx = { variantAttributes: { color: 'Red', size: 'M' } };
    expect(read(ctx, page).trackedVariant).toBe('not_listed');
    expect(read(ctx, bare)).toMatchObject({ price: undefined, trackedVariant: 'unresolved' });
  });

  it('does not take another size because its URL names the chosen colour', () => {
    const page = group([
      variant({ color: 'Blue', size: 'S' }, offer(90, IN, { url: `${PAGE}?colour=blue` })),
      variant({ color: 'Red', size: 'M' }, offer(120, IN, { url: `${PAGE}?colour=red` })),
    ]);
    const ctx = {
      pageUrl: `${PAGE}?colour=blue`,
      variantAttributes: { color: 'Blue', size: 'M' },
    };
    expect(read(ctx, page)).toEqual({
      price: undefined,
      availability: 'unknown',
      trackedVariant: 'not_listed',
    });
  });

  it('does not take the only variant left when its URL has another ID', () => {
    const left = (extra: object) =>
      variant({ name: 'Trail Tee' }, [offer(90, IN, { url: `${PAGE}?variant=1`, ...extra })]);
    const ctx = { pageUrl: PAGE, variantId: '2', variantAttributes: { size: 'M' } };
    expect(read(ctx, left({})).trackedVariant).toBe('not_listed');
    const blue = { ...ctx, variantAttributes: { color: 'Blue', size: 'M' } };
    expect(read(blue, left({ color: 'Blue' })).trackedVariant).toBe('not_listed');
    expect(read(ctx, left({ size: 'M' })).price).toBe('90');
  });

  describe('when the page states the product as a whole and by variant', () => {
    const whole = variant({ name: 'Trail Tee' }, offer(90, IN));
    const byVariant = group([
      variant({ size: 'S' }, offer(90, IN)),
      variant({ size: 'M' }, offer(120, OUT)),
    ]);
    const ctx = { variantAttributes: { size: 'M' } };

    it.each([
      ['first', [whole, byVariant]],
      ['last', [byVariant, whole]],
    ])('reads the variant when the whole comes %s', (_place, page) => {
      expect(read(ctx, ...page)).toMatchObject({ price: '120', availability: 'out_of_stock' });
    });

    it('does not take the variant of a related product', () => {
      const related = { ...byVariant, name: 'Rain Hat' };
      expect(read(ctx, whole, related)).toMatchObject({ price: '90', availability: 'in_stock' });
    });
  });

  it.each([
    [{ color: 'Midnight Navy' }, { color: 'Navy' }],
    [{ size: 'S, M, L' }, { size: 'M' }],
  ])('takes the only price, but not the stock, of a product that states %j', (stated, tracked) => {
    const page = (stock: string) => variant({ name: 'Trail Tee', ...stated }, offer(90, stock));
    const ctx = { variantAttributes: tracked as Record<string, string> };
    expect(read(ctx, page(IN))).toEqual({
      price: '90',
      availability: 'unknown',
      trackedVariant: undefined,
    });
    expect(read(ctx, page(OUT)).availability).toBe('out_of_stock');
  });

  it.each([
    [{ seller: { name: 'A' } }, { seller: { name: 'B' } }],
    [{ priceCurrency: 'USD' }, { priceCurrency: 'EUR' }],
    [{ itemCondition: 'NewCondition' }, { itemCondition: 'UsedCondition' }],
    [{ eligibleRegion: 'US' }, { eligibleRegion: 'CA' }],
  ])('does not take offers of one item for its variants: %j, %j', (one, other) => {
    const ctx = { variantAttributes: { size: 'M' } };
    const page = (extra: object) =>
      variant({ name: 'Trail Tee' }, [offer(90, IN, one), offer(120, IN, { ...other, ...extra })]);
    expect(read(ctx, page({})).price).toBe('90');
    expect(read(ctx, page({ size: 'S' })).price).toBeUndefined();
  });

  it.each([
    [{ offerCount: 1 }, '90', undefined],
    [{ offerCount: 4 }, undefined, 'unresolved'],
    [{}, undefined, 'unresolved'],
  ])('takes the lowest price for that of the only offer: %j', (count, price, trackedVariant) => {
    const offers = { '@type': 'AggregateOffer', lowPrice: 90, ...count };
    const page = variant({ name: 'Trail Tee' }, offers);
    expect(read({ variantAttributes: { size: 'M' } }, page)).toMatchObject({
      price,
      trackedVariant,
    });
  });

  it('prefers the colour code to the colour name for ?colorcode=', () => {
    const page = group([
      variant({ color: 'Red', colorCode: '11' }, offer(90, IN)),
      variant({ color: 'Red', colorCode: '12' }, offer(120, IN)),
    ]);
    expect(read({ pageUrl: `${PAGE}?colorcode=12` }, page).price).toBe('120');
  });
});
