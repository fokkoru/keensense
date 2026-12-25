import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const storageMock = vi.hoisted(() => ({
  getLlmSettings: vi.fn(),
}));

const chromeAiMock = vi.hoisted(() => ({
  isChromeAiAvailable: vi.fn(),
  extractViaChromeAi: vi.fn(),
}));

vi.mock('./storage', () => storageMock);
vi.mock('./chrome-ai', () => chromeAiMock);

import { runExtraction } from './extraction-pipeline';

function htmlWithMicrodataPrice(priceText: string, lang = 'en-US'): string {
  return `<!DOCTYPE html><html lang="${lang}"><body>
    <div itemscope itemtype="https://schema.org/Product">
      <span itemprop="name">Widget</span>
      <span itemprop="price">${priceText}</span>
    </div>
  </body></html>`;
}

describe('runExtraction — currency inference at response boundary', () => {
  beforeEach(() => {
    storageMock.getLlmSettings.mockResolvedValue({
      llmEnabled: false,
      provider: 'openai',
      apiKey: '',
      model: 'some-model',
      chromeAiEnabled: false,
    });
    chromeAiMock.isChromeAiAvailable.mockResolvedValue(false);
  });

  afterEach(() => {
    vi.resetAllMocks();
  });

  it('infers USD on microdata price with $ symbol and en-US locale', async () => {
    // Arrange
    const html = htmlWithMicrodataPrice('$3.48', 'en-US');

    // Act
    const response = await runExtraction({ url: 'https://example.com/p/1', html });

    // Assert — top-level currency is inferred
    expect(response.price).toBe('$3.48');
    expect(response.currency).toBe('USD');

    // Diagnostic preservation: the microdata attempt's currency is still null
    const microdataAttempt = response.attempts.find((a) => a.method === 'microdata');
    expect(microdataAttempt).toBeDefined();
    expect(microdataAttempt!.currency).toBeNull();
  });

  it('infers EUR for unambiguous € symbol regardless of locale', async () => {
    // Arrange
    const html = `<!DOCTYPE html><html lang="fr-FR"><body>
      <div itemscope itemtype="https://schema.org/Product">
        <span itemprop="name">Widget</span>
        <span itemprop="price">€12.99</span>
      </div>
    </body></html>`;

    // Act
    const response = await runExtraction({ url: 'https://example.com/p/1', html });

    // Assert
    expect(response.price).toBe('€12.99');
    expect(response.currency).toBe('EUR');
  });

  it('does not override an existing currency when one was already extracted', async () => {
    // Arrange — JSON-LD with explicit priceCurrency wins
    const html = `<!DOCTYPE html><html lang="en-CA"><head>
      <script type="application/ld+json">
        {"@type":"Product","offers":{"price":"5.50","priceCurrency":"USD"}}
      </script>
    </head><body></body></html>`;

    // Act
    const response = await runExtraction({ url: 'https://example.com/p/1', html });

    // Assert
    expect(response.currency).toBe('USD');
  });
});

describe('runExtraction — platform_data without variant context', () => {
  beforeEach(() => {
    storageMock.getLlmSettings.mockResolvedValue({
      llmEnabled: false,
      provider: 'openai',
      apiKey: '',
      model: 'some-model',
      chromeAiEnabled: false,
    });
    chromeAiMock.isChromeAiAvailable.mockResolvedValue(false);
  });

  afterEach(() => {
    vi.resetAllMocks();
  });

  it('Bazaar buy-box price is returned via platform_data when no variant context is provided', async () => {
    // Arrange — Bazaar-style fixture with ASIN input and buy-box price scope
    const html = `<!DOCTYPE html><html><body>
      <input id="ASIN" value="B0C1Q937N1">
      <div id="corePriceDisplay_desktop_feature_div">
        <span class="a-price priceToPay"><span class="a-price-symbol">$</span><span class="a-offscreen">$179.99</span></span>
      </div>
    </body></html>`;

    // Act
    const response = await runExtraction({ url: 'https://shop.example.com/dp/B0C1Q937N1', html });

    // Assert
    expect(response.extractionMethod).toBe('platform_data');
    expect(response.price).toBe('179.99');
    expect(response.currency).toBe('USD');
    const platformAttempt = response.attempts.find((a) => a.method === 'platform_data');
    expect(platformAttempt).toBeDefined();
    expect(platformAttempt!.rawData).toBe('default:bazaar');
  });

  it('returns the name of the tracked option, which a product saved without one gets', async () => {
    const html = `<!DOCTYPE html><html><body>
      <input id="ASIN" value="B0C1Q937N1">
      <div id="corePriceDisplay_desktop_feature_div">
        <span class="a-price priceToPay"><span class="a-offscreen">$179.99</span></span>
      </div>
      <ul id="inline-twister-row-size_name">
        <li data-asin="B0C1Q937N1" data-idxintoggleswatchlist="0"><span class="swatch-title-text">Large</span></li>
      </ul>
    </body></html>`;

    const response = await runExtraction({
      url: 'https://shop.example.com/dp/B0C1Q937N1',
      html,
      variantId: 'B0C1Q937N1',
    });

    expect(response.variantAttributes).toEqual({ size_name: 'Large' });
  });

  it('Bazaar UK buy-box symbol £ is upgraded to GBP via inference', async () => {
    // Arrange — Bazaar UK fixture: platform_data returns symbol "£" → finalize upgrades to GBP
    const html = `<!DOCTYPE html><html lang="en-GB"><body>
      <input id="ASIN" value="B0AAAAAAAA">
      <div id="corePriceDisplay_desktop_feature_div">
        <span class="a-price priceToPay"><span class="a-price-symbol">£</span><span class="a-offscreen">£24.99</span></span>
      </div>
    </body></html>`;

    // Act
    const response = await runExtraction({ url: 'https://shop.example.com/dp/B0AAAAAAAA', html });

    // Assert
    expect(response.extractionMethod).toBe('platform_data');
    expect(response.price).toBe('24.99');
    expect(response.currency).toBe('GBP');
  });

  it('Shopify with structured JSON-LD and no variant context falls through to schema_jsonld', async () => {
    // Arrange — Shopify-fingerprinted page with JSON-LD, no variantId/variantAttributes
    const html = `<!DOCTYPE html><html><head>
      <link href="https://cdn.shopify.com/s/files/theme.css" rel="stylesheet">
      <script type="application/ld+json">
        {"@type":"Product","name":"Widget","offers":{"price":"42.00","priceCurrency":"USD"}}
      </script>
    </head><body></body></html>`;

    // Act
    const response = await runExtraction({
      url: 'https://shop.example.com/products/widget',
      html,
    });

    // Assert — Shopify returns null for no-variant Tier 1, structured wins
    expect(response.extractionMethod).toBe('schema_jsonld');
    expect(response.price).toBe('42.00');
    expect(response.currency).toBe('USD');
  });

  it('Shopify with variantId still uses platform_data (regression guard)', async () => {
    // Arrange — Shopify with embedded product JSON, variantId matches one variant
    const productPayload = {
      variants: [
        { id: 12345, price: '4200' },
        { id: 99999, price: '5500' },
      ],
      currency: 'USD',
    };
    const html = `<!DOCTYPE html><html><head>
      <link href="https://cdn.shopify.com/s/files/theme.css" rel="stylesheet">
      <script type="application/json">${JSON.stringify(productPayload)}</script>
    </head><body></body></html>`;

    // Act
    const response = await runExtraction({
      url: 'https://shop.example.com/products/widget',
      html,
      variantId: '12345',
    });

    // Assert
    expect(response.extractionMethod).toBe('platform_data');
    expect(response.price).toBe('42.00');
  });
});

describe('runExtraction — a price picked on the page', () => {
  beforeEach(() => {
    storageMock.getLlmSettings.mockResolvedValue({ llmEnabled: false, chromeAiEnabled: false });
  });

  afterEach(() => {
    vi.resetAllMocks();
  });

  const data = {
    '@type': 'Product',
    offers: { price: 100, priceCurrency: 'EUR', availability: 'InStock' },
  };
  const check = (body: string, preferredMethod?: 'dom_selector') =>
    runExtraction({
      url: 'https://shop.example.com/lamp',
      html: `${body}<script type="application/ld+json">${JSON.stringify(data)}</script>`,
      selector: '#now',
      preferredMethod,
    });

  it('is read before the data of the page, which states another one', async () => {
    expect(await check('<b id="now">€80.00</b>', 'dom_selector')).toMatchObject({
      price: '€80.00',
      currency: 'EUR',
      extractionMethod: 'dom_selector',
      availability: 'in_stock',
    });
  });

  it('gets its currency from the data of the page when it names none', async () => {
    expect(await check('<b id="now">80.00</b>', 'dom_selector')).toMatchObject({
      price: '80.00',
      currency: 'EUR',
    });
  });

  it.each(['', '<b id="now">…</b>'])(
    'is not replaced by that data when it is missing',
    async (body) => {
      expect(await check(body, 'dom_selector')).toMatchObject({
        price: null,
        error: 'no_price_found',
      });
    }
  );

  it('is read before the price of the platform', async () => {
    const response = await runExtraction({
      url: 'https://shop.example.com/dp/B0C1Q937N1',
      html: `<input id="ASIN" value="B0C1Q937N1"><b id="now">$150.00</b>
        <div id="corePriceDisplay_desktop_feature_div">
          <span class="a-price priceToPay"><span class="a-offscreen">$179.99</span></span>
        </div>`,
      selector: '#now',
      preferredMethod: 'dom_selector',
    });
    expect(response.price).toBe('$150.00');
  });

  it('does not count when the data of the page gave the price before', async () => {
    expect(await check('<b id="now">€80.00</b>')).toMatchObject({
      price: '100',
      extractionMethod: 'schema_jsonld',
    });
  });
});

describe('runExtraction — cloud LLM gate', () => {
  afterEach(() => {
    vi.resetAllMocks();
  });

  it('does not ask a cloud LLM without a model', async () => {
    storageMock.getLlmSettings.mockResolvedValue({
      llmEnabled: true,
      provider: 'openai',
      apiKey: 'sk',
      model: '',
      chromeAiEnabled: false,
    });

    const response = await runExtraction({
      url: 'https://example.com/p/1',
      html: '<p>nothing</p>',
      allowLlmRegeneration: true,
    });

    expect(response.attempts.map((a) => a.method)).not.toContain('llm');
  });
});

describe('runExtraction — AI', () => {
  const on = {
    llmEnabled: true,
    provider: 'openai',
    apiKey: 'sk',
    model: 'm',
    chromeAiEnabled: true,
  };
  const page = (body: string) =>
    runExtraction({
      url: 'https://example.com/p/1',
      html: `<html><body>${body}</body></html>`,
      allowLlmRegeneration: true,
    });
  const answer = (price: string) => ({
    price,
    currency: '$',
    originalPrice: null,
    discountPercent: null,
  });

  beforeEach(() => {
    storageMock.getLlmSettings.mockResolvedValue({ ...on, llmEnabled: false });
    chromeAiMock.isChromeAiAvailable.mockResolvedValue(true);
  });

  afterEach(() => {
    vi.resetAllMocks();
    vi.unstubAllGlobals();
  });

  it.each([
    ['<p>Only 1.299,00 €</p>', '1299.00', '1299.00'],
    ['<p>1 299,00 ₽</p>', '1299.00', '1299.00'],
    ['<p>Size 42 &nbsp; 1&nbsp;299,00 ₽</p>', '1299.00', '1299.00'],
    ["<p>CHF 1'299.00</p>", '1299.00', '1299.00'],
    ['<p>Call us</p>', '29.99', null],
  ])(
    'takes the price of the built-in AI only if the page states it: %s',
    async (body, found, price) => {
      chromeAiMock.extractViaChromeAi.mockResolvedValue(answer(found));
      expect((await page(body)).price).toBe(price);
    }
  );

  it('does not look for the price of a sold-out product, which may have none', async () => {
    const soldOut = { '@type': 'Product', offers: { availability: 'OutOfStock' } };
    chromeAiMock.extractViaChromeAi.mockResolvedValue(answer('$15'));
    const body = `<p>See also: Hat $15</p><script type="application/ld+json">${JSON.stringify(soldOut)}</script>`;
    expect(await page(body)).toMatchObject({ price: null, availability: 'out_of_stock' });
  });

  it('sends nothing to OpenAI once the user has turned it off during the check', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    storageMock.getLlmSettings.mockResolvedValueOnce(on);
    chromeAiMock.extractViaChromeAi.mockResolvedValue(answer(''));
    await page('<p>Call us</p>');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
