import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const platformsMock = vi.hoisted(() => ({
  detectPlatform: vi.fn(),
  detectVariantState: vi.fn(),
  findPlatform: vi.fn(),
  extractVariantPrice: vi.fn(),
}));

const extractionMock = vi.hoisted(() => ({
  readVariesByFromJsonLd: vi.fn(),
  readProductGroupIdFromJsonLd: vi.fn(),
  extractWithLog: vi.fn(),
  extractProductMeta: vi.fn(),
}));

vi.mock('../shared/platforms', async (original) => ({
  ...(await original<object>()),
  ...platformsMock,
}));
vi.mock('../shared/extraction', async (original) => ({
  ...(await original<object>()),
  ...extractionMock,
}));

import { gatherProductObservation } from './gather-observation';

function makeDoc(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

function setDefaults(): void {
  platformsMock.detectPlatform.mockReturnValue(null);
  platformsMock.detectVariantState.mockReturnValue({
    variantId: null,
    attributes: {},
    actions: [],
    selectedVariantAvailable: null,
  });
  platformsMock.findPlatform.mockReturnValue(null);
  platformsMock.extractVariantPrice.mockReturnValue(null);
  extractionMock.readVariesByFromJsonLd.mockReturnValue(undefined);
  extractionMock.readProductGroupIdFromJsonLd.mockReturnValue(undefined);
  extractionMock.extractWithLog.mockReturnValue({ result: null, availability: 'unknown' });
  extractionMock.extractProductMeta.mockReturnValue(null);
}

describe('gatherProductObservation — per-stage isolation', () => {
  beforeEach(() => {
    vi.stubGlobal('chrome', {
      storage: { local: { get: vi.fn().mockResolvedValue({}) } },
    });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    setDefaults();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.resetAllMocks();
  });

  it('returns an observation when detectVariantState throws and logs the stage', async () => {
    // Arrange
    platformsMock.detectVariantState.mockImplementation(() => {
      throw new Error('boom');
    });
    const doc = makeDoc('<html><body><h1>Product</h1></body></html>');

    // Act
    const observation = await gatherProductObservation(doc, 'https://example.com/p/1');

    // Assert
    expect(observation.variant.id).toBeNull();
    expect(observation.variant.attributes).toEqual({});
    expect(observation.variant.actions).toEqual([]);
    expect(observation.variant.selectedAvailable).toBeNull();

    const warnCalls = (console.warn as ReturnType<typeof vi.fn>).mock.calls;
    expect(
      warnCalls.some(
        (args: unknown[]) =>
          typeof args[2] === 'object' &&
          args[2] !== null &&
          (args[2] as { stage?: string }).stage === 'detectVariantState'
      )
    ).toBe(true);
  });

  it('returns an observation with null price when extractWithLog throws', async () => {
    // Arrange
    extractionMock.extractWithLog.mockImplementation(() => {
      throw new Error('extraction boom');
    });
    const doc = makeDoc('<html><body><h1>Product</h1></body></html>');

    // Act
    const observation = await gatherProductObservation(doc, 'https://example.com/p/1', {
      runStructuredExtraction: true,
    });

    // Assert
    expect(observation.price.text).toBeNull();
    expect(observation.price.currency).toBeNull();
    expect(observation.price.method).toBeNull();

    const warnCalls = (console.warn as ReturnType<typeof vi.fn>).mock.calls;
    expect(
      warnCalls.some(
        (args: unknown[]) =>
          typeof args[2] === 'object' &&
          args[2] !== null &&
          (args[2] as { stage?: string }).stage === 'extractWithLog'
      )
    ).toBe(true);
  });

  it('returns an observation when detectPlatform throws', async () => {
    // Arrange
    platformsMock.detectPlatform.mockImplementation(() => {
      throw new Error('platform boom');
    });
    const doc = makeDoc('<html><body></body></html>');

    // Act
    const observation = await gatherProductObservation(doc, 'https://example.com/p/1');

    // Assert
    expect(observation.platform).toBeNull();
    const warnCalls = (console.warn as ReturnType<typeof vi.fn>).mock.calls;
    expect(
      warnCalls.some(
        (args: unknown[]) =>
          typeof args[2] === 'object' &&
          args[2] !== null &&
          (args[2] as { stage?: string }).stage === 'detectPlatform'
      )
    ).toBe(true);
  });
});

describe('gatherProductObservation — platform_data fallback', () => {
  beforeEach(() => {
    vi.stubGlobal('chrome', {
      storage: { local: { get: vi.fn().mockResolvedValue({}) } },
    });
    setDefaults();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.resetAllMocks();
  });

  it('falls back to extractVariantPrice when structured returns null and a platform is detected', async () => {
    // Arrange — Bazaar-shaped scenario: structured null, platform present, Tier-1 returns price
    const bazaarModule = { id: 'bazaar' } as Parameters<typeof platformsMock.findPlatform>[0];
    platformsMock.detectPlatform.mockReturnValue(bazaarModule as never);
    platformsMock.extractVariantPrice.mockReturnValue({
      price: 179.99,
      currency: '$',
      availability: 'in_stock',
      listPrice: null,
    });
    const doc = makeDoc('<html lang="en-US"><body><h1>Bazaar Product</h1></body></html>');

    // Act
    const observation = await gatherProductObservation(
      doc,
      'https://shop.example.com/dp/B0C1Q937N1',
      {
        runStructuredExtraction: true,
      }
    );

    // Assert — platform_data wins; price is numeric, method labeled correctly
    expect(platformsMock.extractVariantPrice).toHaveBeenCalledTimes(1);
    expect(observation.price.text).toBe('179.99');
    expect(observation.price.method).toBe('platform_data');
    expect(observation.price.currency).toBe('$');
  });

  it('skips platform_data when no platform module is detected', async () => {
    // Arrange — null platform, structured null → no price, no fallback attempt
    platformsMock.detectPlatform.mockReturnValue(null);
    const doc = makeDoc('<html><body></body></html>');

    // Act
    const observation = await gatherProductObservation(doc, 'https://example.com/p/1', {
      runStructuredExtraction: true,
    });

    // Assert
    expect(platformsMock.extractVariantPrice).not.toHaveBeenCalled();
    expect(observation.price.text).toBeNull();
    expect(observation.price.method).toBeNull();
  });
});

describe('gatherProductObservation — availability.classified propagation', () => {
  beforeEach(() => {
    vi.stubGlobal('chrome', {
      storage: { local: { get: vi.fn().mockResolvedValue({}) } },
    });
    setDefaults();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.resetAllMocks();
  });

  it('propagates the detected availability status into observation.availability.classified', async () => {
    // Arrange — visible product-level sold-out element (Strategy 2 CSS class)
    const doc = makeDoc(`
      <html><body>
        <h1>Product</h1>
        <div class="price">$50</div>
        <button class="add-to-cart sold-out">Sold Out</button>
      </body></html>
    `);

    // Act
    const observation = await gatherProductObservation(doc, 'https://example.com/p/1');

    // Assert — classified is no longer hardcoded null; it mirrors detectAvailabilityMulti's status
    expect(observation.availability.classified).toBe('out_of_stock');
    expect(observation.availability.text).toBe('Sold Out');
  });

  it('leaves classified null when no availability signal is detected', async () => {
    // Arrange — no availability markup anywhere
    const doc = makeDoc('<html><body><h1>Product</h1><div class="price">$50</div></body></html>');

    // Act
    const observation = await gatherProductObservation(doc, 'https://example.com/p/1');

    // Assert
    expect(observation.availability.classified).toBeNull();
  });
});

describe('gatherProductObservation — availability.selector propagation', () => {
  beforeEach(() => {
    vi.stubGlobal('chrome', {
      storage: { local: { get: vi.fn().mockResolvedValue({}) } },
    });
    setDefaults();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.resetAllMocks();
  });

  it('persists the auto-detected css_class selector so Path B can re-resolve stock', async () => {
    // Arrange — visible product-level sold-out element (Strategy 2 CSS class) yields
    // a real generated selector
    const doc = makeDoc(`
      <html><body>
        <h1>Product</h1>
        <div class="price">$50</div>
        <button class="add-to-cart sold-out">Sold Out</button>
      </body></html>
    `);

    // Act
    const observation = await gatherProductObservation(doc, 'https://example.com/p/1');

    // Assert — the generated selector is captured and round-trips to the OOS element
    expect(observation.availability.selector).toBeTruthy();
    expect(doc.querySelector(observation.availability.selector as string)).not.toBeNull();
  });

  it('coerces the structured method empty-string selector to null', async () => {
    // Arrange — structured availability fires (Strategy 0), which returns selector ''
    extractionMock.extractWithLog.mockReturnValue({ result: null, availability: 'out_of_stock' });
    const doc = makeDoc('<html><body><h1>Product</h1></body></html>');

    // Act
    const observation = await gatherProductObservation(doc, 'https://example.com/p/1');

    // Assert — '' must become null (structured products re-resolve without a selector)
    expect(observation.availability.classified).toBe('out_of_stock');
    expect(observation.availability.selector).toBeNull();
  });
});

describe('gatherProductObservation — a picked price', () => {
  const profiles = vi.fn();
  beforeEach(() => {
    profiles.mockResolvedValue({});
    vi.stubGlobal('chrome', { storage: { local: { get: profiles } } });
    setDefaults();
    extractionMock.extractWithLog.mockReturnValue({
      result: { price: '80', currency: 'EUR', method: 'schema_jsonld' },
      availability: 'unknown',
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetAllMocks();
  });

  const pick = async (priceText: string) => {
    const { price } = await gatherProductObservation(
      makeDoc('<b id="now"></b>'),
      'https://shop.example.com/lamp',
      { priceText, method: 'dom_selector', selector: '#now' }
    );
    return price;
  };

  it('is read from the data of the page later when that states the same one', async () => {
    expect(await pick('€80.00')).toMatchObject({ selector: '#now', method: 'schema_jsonld' });
  });

  it.each(['€100.00', '$80.00'])(
    'is read from its element when it is another one: %s',
    async (text) => {
      expect((await pick(text)).method).toBe('dom_selector');
    }
  );

  it('is read from its element when the recipe of the store would be read before the data', async () => {
    profiles.mockResolvedValue({
      storeProfiles: { 'shop.example.com': { domainRecipe: { version: 1, fields: {} } } },
    });
    expect((await pick('€80.00')).method).toBe('dom_selector');
  });
});
