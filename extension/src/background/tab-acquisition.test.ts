import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../shared/storage', () => ({
  getLlmSettings: vi.fn(async () => ({
    llmEnabled: false,
    provider: 'openai',
    apiKey: '',
    model: 'some-model',
    chromeAiEnabled: false,
  })),
  getRecipe: vi.fn(async () => null),
  saveRecipe: vi.fn(async () => undefined),
  addPendingTabCheck: vi.fn(),
  updatePendingTabCheck: vi.fn(),
  removePendingTabCheck: vi.fn(),
}));

const { runExtraction } = await import('../shared/extraction-pipeline');
const { extractFromTab, tryScrapePriceWithTab } = await import('./tab-acquisition');
type PlatformAdapter = import('./platform').PlatformAdapter;
type ScrapeRequest = import('./platform').ScrapeRequest;

const BAZAAR_PASS2_HTML = `
<!doctype html>
<html>
  <head><title>Training Pants</title></head>
  <body>
    <input id="ASIN" value="B0C1Q937N1">
    <input id="parentAsin" value="B0C1QPARENT">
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
    <div id="corePriceDisplay_desktop_feature_div">
      <span class="a-price priceToPay">
        <span class="a-price-symbol">$</span>
        <span class="a-offscreen">$42.99</span>
      </span>
    </div>
    <div id="apex_desktop">
      <span class="a-price">
        <span class="a-offscreen">$1.99</span>
      </span>
    </div>
  </body>
</html>`;

const fakeOffscreenAdapter: PlatformAdapter = {
  openScrapeContext: async () => undefined,
  closeScrapeContext: async () => undefined,
  scrapePrice: async (request: ScrapeRequest) => {
    if (!request.html) throw new Error('test adapter expects pre-fetched HTML');
    return runExtraction({
      url: request.url,
      html: request.html,
      selector: request.selector,
      recipe: request.recipe,
      domainRecipe: request.domainRecipe,
      allowLlmRegeneration: request.allowLlmRegeneration,
      preferredMethod: request.preferredMethod,
      variantId: request.variantId,
      variantAttributes: request.variantAttributes,
      availabilitySelector: request.availabilitySelector,
    });
  },
  enrichProduct: async () => null,
};

describe('tab acquisition Pass 2 → runExtraction → platform extractVariantPrice', () => {
  it('dispatches Bazaar-captured outerHTML through extractVariantPrice and reports platform_data', async () => {
    // Arrange — the request shape `extractFromTab` produces after capturing outerHTML
    const passTwoRequest: ScrapeRequest = {
      url: 'https://shop.example.com/dp/B0C1Q937N1',
      html: BAZAAR_PASS2_HTML,
      extractionMethod: 'schema_jsonld',
      variantId: 'B0C1Q937N1',
    };

    // Act — same call site as tab-acquisition.ts:74 (ctx.adapter.scrapePrice)
    const result = await fakeOffscreenAdapter.scrapePrice(passTwoRequest);

    // Assert — Bazaar's extractVariantPrice ran and won; buy-box price (not accessory rail)
    expect(result.extractionMethod).toBe('platform_data');
    expect(result.price).toBe('42.99');
    expect(result.error).toBeNull();
    expect(result.technicalProfile?.platform).toBe('bazaar');
    const platformAttempt = result.attempts.find((a) => a.method === 'platform_data');
    expect(platformAttempt?.success).toBe(true);
  });

  it('falls through to no_price_found when no platform variant price is recoverable', async () => {
    // Arrange — Bazaar page without a buy-box block
    const html = `
      <html><body>
        <input id="ASIN" value="B0C1Q937N1">
      </body></html>`;
    const request: ScrapeRequest = {
      url: 'https://shop.example.com/dp/B0C1Q937N1',
      html,
      extractionMethod: 'schema_jsonld',
      variantId: 'B0C1Q937N1',
    };

    // Act
    const result = await fakeOffscreenAdapter.scrapePrice(request);

    // Assert — platform was identified, but variant price extraction returned null;
    // pipeline tail emits the structured enum directly (not a free-form string).
    expect(result.technicalProfile?.platform).toBe('bazaar');
    expect(result.price).toBeNull();
    expect(result.error).toBe('no_price_found');
  });
});

describe('a saved price selector in a tab', () => {
  const url = 'https://shop.example.com/products/tee';
  const params = { url, selector: '#price', variantAttributes: { size: 'M' } };
  const page = (...variants: object[]) =>
    `<html><body><b id="price">$90</b><script type="application/ld+json">${JSON.stringify({
      '@type': 'ProductGroup',
      hasVariant: variants,
    })}</script></body></html>`;
  const small = { '@type': 'Product', size: 'S', offers: { price: 90, availability: 'InStock' } };
  const medium = (offers: object) => ({ '@type': 'Product', size: 'M', offers });

  /** A tab that shows `html` with `selectedSize` selected. */
  function openTab(html: string, selectedSize: string, price = '$90') {
    vi.stubGlobal('chrome', {
      runtime: { getManifest: () => ({}) },
      tabs: {
        create: async () => ({ id: 1 }),
        get: async () => ({ status: 'complete' }),
        update: async () => undefined,
        remove: async () => undefined,
        onUpdated: { addListener: () => undefined, removeListener: () => undefined },
      },
      scripting: {
        executeScript: async ({ func }: { func?: () => unknown }) => {
          const code = String(func);
          const live = {
            price,
            currency: null,
            extractionMethod: 'dom_selector',
            selectedAttributes: { size: selectedSize },
          };
          if (code.includes('outerHTML')) return [{ result: html }];
          if (code.includes('__keensenseExtractionResult')) return [{ result: live }];
          return [{ result: selectedSize }];
        },
      },
    });
    return {
      signal: new AbortController().signal,
      scrapeGroupId: null,
      adapter: fakeOffscreenAdapter,
    } as never;
  }

  const product = (actions: object[]) => ({ id: 'p1', url, variantSelector: { actions } }) as never;
  const selectM = { type: 'select', selector: '#size', value: 'M' };

  async function openBackgroundTab(html: string, selectedSize: string, actions = [selectM]) {
    vi.useFakeTimers();
    const ctx = openTab(html, selectedSize);
    const result = tryScrapePriceWithTab(ctx, product(actions), undefined, params);
    await vi.runAllTimersAsync();
    return result;
  }

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('gives the price when the page lists no variants', async () => {
    const html = '<html><body><b id="price">$90</b></body></html>';
    expect((await extractFromTab(openTab(html, 'S'), 1, params)).price).toBe('$90');
  });

  it('counts in a tab as it does in fetched HTML when the page states another price', async () => {
    const data = { '@type': 'Product', offers: { price: 100, priceCurrency: 'USD' } };
    const html = `<html><body><b id="price">$90</b><script type="application/ld+json">
      ${JSON.stringify(data)}</script></body></html>`;
    for (const preferredMethod of ['dom_selector', undefined] as const) {
      const wanted = { url, selector: '#price', preferredMethod };
      const fromTab = await extractFromTab(openTab(html, 'S'), 1, wanted);
      const fetched = await runExtraction({ ...wanted, html });
      expect(fromTab).toMatchObject({
        price: fetched.price,
        extractionMethod: fetched.extractionMethod,
      });
    }
  });

  it('does not replace what the page says about the tracked variant', async () => {
    const soldOut = page(small, medium({ availability: 'OutOfStock' }));
    expect(await extractFromTab(openTab(soldOut, 'S'), 1, params)).toMatchObject({
      price: null,
      availability: 'out_of_stock',
    });
    const priced = page(small, medium({ price: 120, availability: 'InStock' }));
    expect((await extractFromTab(openTab(priced, 'S'), 1, params)).price).toBe('120');
  });

  it('is ignored in an open tab when the variant is not listed', async () => {
    expect((await extractFromTab(openTab(page(small), 'S'), 1, params)).price).toBeNull();
  });

  describe('after the variant has been selected again', () => {
    const range = `<html><body><b id="price">$90</b><script type="application/ld+json">
      {"@type":"Product","offers":{"@type":"AggregateOffer","lowPrice":80,"highPrice":150}}
      </script></body></html>`;

    it('gives the price when the page states only a range', async () => {
      expect(await openBackgroundTab(range, 'M')).toMatchObject({ price: '$90' });
    });

    it('is ignored when it holds no price', async () => {
      const tab = openTab(range, 'M', 'Select a size');
      expect(await extractFromTab(tab, 1, params)).toMatchObject({
        price: null,
        trackedVariant: 'unresolved',
      });
    });

    it('is ignored when the tab still shows another variant', async () => {
      const click = { type: 'click', selector: '#m' } as never;
      expect((await openBackgroundTab(range, 'S', [click])).price).toBeNull();
      expect((await openBackgroundTab(range, 'S', [])).price).toBeNull();
    });

    it('is taken from an open tab where the user has selected the variant', async () => {
      expect((await extractFromTab(openTab(range, 'M'), 1, params)).price).toBe('$90');
      expect((await extractFromTab(openTab(range, 'S'), 1, params)).price).toBeNull();
    });

    it('is ignored when only the ID is tracked, which the tab cannot confirm', async () => {
      const byId = { ...params, variantId: '1', variantAttributes: undefined };
      expect((await extractFromTab(openTab(range, 'M'), 1, byId)).price).toBeNull();
    });

    it('is ignored when the page lists the variants without this one or as sold out', async () => {
      expect((await openBackgroundTab(page(small), 'M')).price).toBeNull();
      const soldOut = page(small, medium({ availability: 'OutOfStock' }));
      expect((await openBackgroundTab(soldOut, 'M')).price).toBeNull();
    });
  });
});
