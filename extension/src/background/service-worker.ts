import { MSG } from '../shared/messages';
import type { EnrichProductResponse, Message, ScrapePriceResponse } from '../shared/messages';
import { getLlmSettings, getLlmTokensUsed, recordLlmTokens } from '../shared/storage';
import type { ProductEnrichment } from '../shared/types';
import type { PlatformAdapter, ScrapeRequest } from './platform';
import { registerBackground } from './background-core';

/** Check runs, store analysis and tracking share one offscreen document and overlap. */
let users = 0;

/** Opening and closing take turns: neither may see the document halfway. */
async function inTurn(change: () => Promise<void>): Promise<void> {
  await navigator.locks.request('keensense-offscreen', change);
}

async function isDocumentOpen(): Promise<boolean> {
  const contexts = await chrome.runtime.getContexts({
    contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
  });
  return contexts.length > 0;
}

async function releaseOffscreenDocument(): Promise<void> {
  users--;
  await inTurn(async () => {
    if (users === 0 && (await isDocumentOpen())) await chrome.offscreen.closeDocument();
  });
}

async function acquireOffscreenDocument(): Promise<void> {
  users++;
  try {
    await inTurn(async () => {
      if (await isDocumentOpen()) return;
      await chrome.offscreen.createDocument({
        url: 'offscreen.html',
        reasons: [chrome.offscreen.Reason.DOM_PARSER],
        justification: 'Parse fetched HTML to extract price elements',
      });
    });
  } catch (e) {
    users--;
    throw e;
  }
}

async function sendToOffscreen<T>(message: Message): Promise<T> {
  await acquireOffscreenDocument();
  try {
    return await chrome.runtime.sendMessage(message);
  } finally {
    await releaseOffscreenDocument();
  }
}

const chromeAdapter: PlatformAdapter = {
  openScrapeContext: acquireOffscreenDocument,
  closeScrapeContext: releaseOffscreenDocument,
  scrapePrice(request: ScrapeRequest): Promise<ScrapePriceResponse> {
    return sendToOffscreen({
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
    const response = await sendToOffscreen<EnrichProductResponse>({
      type: MSG.ENRICH_PRODUCT,
      url,
      html: html || undefined,
    });
    return response.enrichment;
  },
};

chrome.runtime.onMessage.addListener((msg: Message, sender, sendResponse) => {
  if (msg.type !== MSG.LLM_STORAGE) return false;
  // The settings hold the API key.
  if (sender.url !== chrome.runtime.getURL('offscreen.html')) return false;
  const answer =
    msg.call === 'recordLlmTokens'
      ? recordLlmTokens(msg.tokens)
      : { getLlmSettings, getLlmTokensUsed }[msg.call]();
  answer.then(sendResponse, () => sendResponse());
  return true;
});

registerBackground(chromeAdapter);
