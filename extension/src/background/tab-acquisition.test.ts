import { describe, expect, it, vi } from 'vitest';

vi.mock('../shared/storage', () => ({
  getLlmSettings: vi.fn(async () => ({
    llmEnabled: false,
    provider: 'openai',
    apiKey: '',
    model: 'gpt-4',
    chromeAiEnabled: false,
  })),
  getRecipe: vi.fn(async () => null),
  saveRecipe: vi.fn(async () => undefined),
}));

const { runExtraction } = await import('../shared/extraction-pipeline');
type PlatformAdapter = import('./platform').PlatformAdapter;
type ScrapeRequest = import('./platform').ScrapeRequest;

const BAZAAR_PASS2_HTML = `
<!doctype html>
<html>
  <head><title>Adidas Tiro 24 Pants</title></head>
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
      url: 'https://www.bazaar.com/dp/B0C1Q937N1',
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
      url: 'https://www.bazaar.com/dp/B0C1Q937N1',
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
