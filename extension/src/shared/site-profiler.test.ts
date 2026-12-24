import { describe, it, expect } from 'vitest';
import { profileSite } from './site-profiler';

function makeDoc(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

describe('profileSite', () => {
  it('detects Shopify', () => {
    const html = '<html><head><meta name="shopify-digital-wallet"></head><body></body></html>';
    const doc = makeDoc(html);
    const profile = profileSite({ domain: 'shop.example.com', doc, html });
    expect(profile.platform).toBe('shopify');
    expect(profile.preferredExtractionMethod).toBe('schema_jsonld');
  });

  it('detects Shopify from CDN link element', () => {
    const html =
      '<html><head><link href="https://cdn.shopify.com/s/files/theme.css" rel="stylesheet"></head><body></body></html>';
    const doc = makeDoc(html);
    const profile = profileSite({ domain: 'shop.example.com', doc, html });
    expect(profile.platform).toBe('shopify');
  });

  it('detects WooCommerce', () => {
    const html =
      '<html><body class="woocommerce"><form class="cart"><button>Add to cart</button></form><script>var wc_add_to_cart_params = {};</script></body></html>';
    const doc = makeDoc(html);
    const profile = profileSite({ domain: 'shop.example.com', doc, html });
    expect(profile.platform).toBe('woocommerce');
    expect(profile.preferredExtractionMethod).toBe('schema_jsonld');
  });

  it('detects Magento', () => {
    const html = '<html><body><script type="text/x-magento-init">{}</script></body></html>';
    const doc = makeDoc(html);
    const profile = profileSite({ domain: 'shop.example.com', doc, html });
    expect(profile.platform).toBe('magento');
  });

  it('detects BigCommerce', () => {
    const html =
      '<html><body><script src="https://cdn.bigcommerce.com/js/app.js"></script></body></html>';
    const doc = makeDoc(html);
    const profile = profileSite({ domain: 'shop.example.com', doc, html });
    expect(profile.platform).toBe('bigcommerce');
  });

  it('detects Next.js framework', () => {
    const html = '<html><body><script id="__NEXT_DATA__">{}</script></body></html>';
    const doc = makeDoc(html);
    const profile = profileSite({ domain: 'example.com', doc, html });
    expect(profile.framework).toBe('nextjs');
  });

  it('detects React framework', () => {
    const html = '<html><body><div data-reactroot></div></body></html>';
    const doc = makeDoc(html);
    const profile = profileSite({ domain: 'example.com', doc, html });
    expect(profile.framework).toBe('react');
  });

  it('detects bot protection (DataDome)', () => {
    const html = '<html><body>datadome.co script here</body></html>';
    const doc = makeDoc(html);
    const profile = profileSite({ domain: 'example.com', doc, html });
    expect(profile.botProtection).toContain('datadome');
  });

  it('detects Cloudflare challenge as bot protection', () => {
    const html = '<html><body><script>window._cf_chl_opt = {}</script></body></html>';
    const doc = makeDoc(html);
    const profile = profileSite({ domain: 'example.com', doc, html });
    expect(profile.botProtection).toContain('cloudflare-challenge');
    expect(profile.backgroundFetchBlocked).toBe(true);
  });

  it('detects backgroundFetchBlocked from HTTP 403', () => {
    const html = '<html><body>Access Denied</body></html>';
    const doc = makeDoc(html);
    const profile = profileSite({ domain: 'example.com', doc, html, httpStatus: 403 });
    expect(profile.backgroundFetchBlocked).toBe(true);
  });

  it('flags backgroundFetchBlocked from HTTP 200 + platform challenge body', () => {
    // Arrange — Cloudflare-challenge HTML returns 200 in some configurations
    const html =
      '<html><body><h1 data-translate="block_headline">Sorry, you have been blocked</h1></body></html>';
    const doc = makeDoc(html);

    // Act
    const profile = profileSite({ domain: 'example.com', doc, html, httpStatus: 200 });

    // Assert
    expect(profile.backgroundFetchBlocked).toBe(true);
    expect(profile.botProtection).toContain('cloudflare-challenge');
  });

  it('returns null platform for custom sites', () => {
    const html = '<html><body><p>A normal page</p></body></html>';
    const doc = makeDoc(html);
    const profile = profileSite({ domain: 'example.com', doc, html });
    expect(profile.platform).toBeNull();
    expect(profile.framework).toBeNull();
  });

  it('sets requiresJsForPrice for React SPA without structured data', () => {
    const html = '<html><body><div data-reactroot></div></body></html>';
    const doc = makeDoc(html);
    const profile = profileSite({ domain: 'example.com', doc, html });
    expect(profile.requiresJsForPrice).toBe(true);
  });

  it('does not require JS for React sites with JSON-LD', () => {
    const html =
      '<html><head><script type="application/ld+json">{"@type":"Product"}</script></head><body><div data-reactroot></div></body></html>';
    const doc = makeDoc(html);
    const profile = profileSite({ domain: 'example.com', doc, html });
    expect(profile.requiresJsForPrice).toBe(false);
  });

  it('detects Squarespace from generator meta tag', () => {
    const html =
      '<html><head><meta name="generator" content="Squarespace"></head><body></body></html>';
    const doc = makeDoc(html);
    const profile = profileSite({ domain: 'store.example.com', doc, html });
    expect(profile.platform).toBe('squarespace');
  });

  it('detects PrestaShop from generator meta tag', () => {
    const html =
      '<html><head><meta name="generator" content="PrestaShop"></head><body></body></html>';
    const doc = makeDoc(html);
    const profile = profileSite({ domain: 'store.example.com', doc, html });
    expect(profile.platform).toBe('prestashop');
  });
});

it.each([
  [503, false],
  [403, true],
])('takes HTTP %i for a block: %s', (httpStatus, blocked) => {
  const html = '<html><body>Service unavailable</body></html>';
  const profile = profileSite({ domain: 'example.com', doc: makeDoc(html), html, httpStatus });
  expect(profile.backgroundFetchBlocked).toBe(blocked);
});

describe('detectPlatform negative cases', () => {
  it('should not detect WooCommerce on a blog post mentioning woocommerce', () => {
    const html = '<html><body><p>WooCommerce is a popular plugin for WordPress</p></body></html>';
    const doc = makeDoc(html);
    const profile = profileSite({ domain: 'blog.example.com', doc, html });
    expect(profile.platform).toBeNull();
  });

  it('should not detect WooCommerce on a WordPress theme with inactive WooCommerce CSS', () => {
    const html = '<html><body class="woocommerce"><h1>My Blog</h1></body></html>';
    const doc = makeDoc(html);
    const profile = profileSite({ domain: 'blog.example.com', doc, html });
    expect(profile.platform).toBeNull();
  });

  it('should not detect BigCommerce on a comparison article', () => {
    const html =
      '<html><body><p>BigCommerce vs Shopify: visit bigcommerce.com for details</p></body></html>';
    const doc = makeDoc(html);
    const profile = profileSite({ domain: 'review.example.com', doc, html });
    expect(profile.platform).toBeNull();
  });

  it('should not detect Shopify from cdn.shopify.com mentioned in text', () => {
    const html = '<html><body><p>Images are served from cdn.shopify.com</p></body></html>';
    const doc = makeDoc(html);
    const profile = profileSite({ domain: 'docs.example.com', doc, html });
    expect(profile.platform).toBeNull();
  });

  it('should detect Shopify when link tag points to Shopify CDN', () => {
    const html =
      '<html><head><link href="https://cdn.shopify.com/s/files/theme.css" rel="stylesheet"></head><body></body></html>';
    const doc = makeDoc(html);
    const profile = profileSite({ domain: 'store.example.com', doc, html });
    expect(profile.platform).toBe('shopify');
  });

  it('should detect WooCommerce when product form and JS params are present', () => {
    const html =
      '<html><body class="woocommerce"><form class="cart"><button>Add to cart</button></form><script>var wc_add_to_cart_params = {};</script></body></html>';
    const doc = makeDoc(html);
    const profile = profileSite({ domain: 'shop.example.com', doc, html });
    expect(profile.platform).toBe('woocommerce');
  });
});
