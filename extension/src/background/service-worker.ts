import { MSG } from '../shared/messages';
import type { ScrapePriceResponse, EnrichProductResponse } from '../shared/messages';
import type { ProductEnrichment } from '../shared/types';
import type { PlatformAdapter, ScrapeRequest } from './platform';
import { registerBackground } from './background-core';

let creatingOffscreen: Promise<void> | null = null;

async function ensureOffscreenDocument() {
  const filter: chrome.runtime.ContextFilter = {
    contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
    documentUrls: [chrome.runtime.getURL('offscreen.html')],
  };
  if ((await chrome.runtime.getContexts(filter)).length > 0) return;

  if (creatingOffscreen) {
    await creatingOffscreen;
    return;
  }

  // Store a normalized promise that already absorbs the creation-race recovery,
  // so a concurrent waiter (the `await creatingOffscreen` above) sees the same
  // resolved/rejected outcome rather than the raw createDocument rejection.
  creatingOffscreen = (async () => {
    try {
      await chrome.offscreen.createDocument({
        url: 'offscreen.html',
        reasons: [chrome.offscreen.Reason.DOM_PARSER],
        justification: 'Parse fetched HTML to extract price elements',
      });
    } catch (e) {
      // Lost a creation race? If a doc exists now, treat as success; else rethrow.
      if ((await chrome.runtime.getContexts(filter)).length === 0) throw e;
    }
  })();
  try {
    await creatingOffscreen;
  } finally {
    creatingOffscreen = null;
  }
}

async function closeOffscreenDocument() {
  const contexts = await chrome.runtime.getContexts({
    contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
  });
  if (contexts.length > 0) {
    await chrome.offscreen.closeDocument();
  }
}

const chromeAdapter: PlatformAdapter = {
  openScrapeContext: ensureOffscreenDocument,
  closeScrapeContext: closeOffscreenDocument,
  async scrapePrice(request: ScrapeRequest): Promise<ScrapePriceResponse> {
    return chrome.runtime.sendMessage({
      type: MSG.SCRAPE_PRICE,
      url: request.url,
      html: request.html,
      extractionMethod: request.extractionMethod,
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
  async enrichProduct(url: string, html: string): Promise<ProductEnrichment | null> {
    await ensureOffscreenDocument();
    const response: EnrichProductResponse = await chrome.runtime.sendMessage({
      type: MSG.ENRICH_PRODUCT,
      url,
      html: html || undefined,
    });
    return response.enrichment;
  },
};

registerBackground(chromeAdapter);
