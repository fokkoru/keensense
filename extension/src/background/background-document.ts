import type { ScrapePriceResponse } from '../shared/messages';
import type { ProductEnrichment } from '../shared/types';
import type { PlatformAdapter, ScrapeRequest } from './platform';
import { registerBackground } from './background-core';
import { runExtractionPipeline, runExtraction } from '../shared/extraction-pipeline';
import { fetchHtml } from '../shared/fetch-html';
import { getLlmSettings } from '../shared/storage';
import { enrichProduct } from '../shared/llm-extraction';
import { isLlmActive } from '../domain/predicates';

const firefoxAdapter: PlatformAdapter = {
  async openScrapeContext() {},
  async closeScrapeContext() {},
  async scrapePrice(request: ScrapeRequest): Promise<ScrapePriceResponse> {
    if (request.html) {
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
        signal: request.signal,
      });
    }
    return runExtractionPipeline({
      url: request.url,
      selector: request.selector,
      recipe: request.recipe,
      domainRecipe: request.domainRecipe,
      allowLlmRegeneration: request.allowLlmRegeneration,
      preferredMethod: request.preferredMethod,
      variantId: request.variantId,
      variantAttributes: request.variantAttributes,
      availabilitySelector: request.availabilitySelector,
      signal: request.signal,
    });
  },
  async enrichProduct(url: string, html: string): Promise<ProductEnrichment | null> {
    try {
      if (!html) {
        const { html: fetched } = await fetchHtml(url);
        html = fetched;
      }
      const settings = await getLlmSettings();
      if (!isLlmActive(settings)) return null;
      return await enrichProduct(html, settings);
    } catch {
      return null;
    }
  },
};

registerBackground(firefoxAdapter);
