import { MSG } from '../shared/messages';
import type {
  Message,
  ScrapePriceMsg,
  ScrapePriceResponse,
  EnrichProductMsg,
  EnrichProductResponse,
  AnalyzeStoreMsg,
  AnalyzeStoreResultMsg,
} from '../shared/messages';
import { runExtractionPipeline, runExtraction } from '../shared/extraction-pipeline';
import { fetchHtml } from '../shared/fetch-html';
import { getLlmSettings } from '../shared/storage';
import { enrichProduct } from '../shared/llm-extraction';
import { isChromeAiAvailable } from '../shared/chrome-ai';
import { isLlmActive } from '../domain/predicates';

chrome.runtime.onMessage.addListener((rawMsg, _sender, sendResponse) => {
  const msg = rawMsg as Message;

  switch (msg.type) {
    case MSG.SCRAPE_PRICE: {
      void (async () => {
        const response = await handleScrapePrice(msg);
        sendResponse(response);
      })();
      return true;
    }

    case MSG.ENRICH_PRODUCT: {
      void (async () => {
        const response = await handleEnrichProduct(msg);
        sendResponse(response);
      })();
      return true;
    }

    case MSG.ANALYZE_STORE: {
      void (async () => {
        const response = await handleAnalyzeStore(msg);
        sendResponse(response);
      })();
      return true;
    }

    default:
      return false;
  }
});

async function handleScrapePrice(msg: ScrapePriceMsg): Promise<ScrapePriceResponse> {
  if (msg.html) {
    return runExtraction({
      url: msg.url,
      html: msg.html,
      selector: msg.selector,
      recipe: msg.recipe,
      allowLlmRegeneration: msg.allowLlmRegeneration,
      preferredMethod: msg.preferredMethod,
      variantId: msg.variantId,
      variantAttributes: msg.variantAttributes,
      availabilitySelector: msg.availabilitySelector,
      domainRecipe: msg.domainRecipe,
    });
  }
  return runExtractionPipeline({
    url: msg.url,
    selector: msg.selector,
    recipe: msg.recipe,
    domainRecipe: msg.domainRecipe,
    allowLlmRegeneration: msg.allowLlmRegeneration,
    preferredMethod: msg.preferredMethod,
    variantId: msg.variantId,
    variantAttributes: msg.variantAttributes,
    availabilitySelector: msg.availabilitySelector,
  });
}

async function handleEnrichProduct(msg: EnrichProductMsg): Promise<EnrichProductResponse> {
  try {
    let html = msg.html;
    if (!html) {
      const { html: fetched } = await fetchHtml(msg.url);
      html = fetched;
    }
    const settings = await getLlmSettings();
    if (!isLlmActive(settings)) {
      return { enrichment: null, error: 'LLM not configured' };
    }
    const result = await enrichProduct(html, settings);
    return { enrichment: result, error: null };
  } catch (e: unknown) {
    return { enrichment: null, error: e instanceof Error ? e.message : String(e) };
  }
}

async function handleAnalyzeStore(msg: AnalyzeStoreMsg): Promise<AnalyzeStoreResultMsg> {
  try {
    const aiResults: AnalyzeStoreResultMsg['aiResults'] = {};

    // Tier 2a: Language Detector
    const LD = (globalThis as Record<string, unknown>).LanguageDetector as
      | {
          create: () => Promise<{
            detect: (
              text: string
            ) => Promise<Array<{ detectedLanguage: string; confidence: number }>>;
          }>;
        }
      | undefined;
    if (LD && typeof LD.create === 'function') {
      try {
        const detector = await LD.create();
        const textSample = msg.html.slice(0, 5000).replace(/<[^>]*>/g, ' ');
        const detected = await detector.detect(textSample);
        if (detected.length > 0) {
          aiResults.detectedLanguage = detected[0].detectedLanguage;
          aiResults.languageConfidence = detected[0].confidence;
        }
      } catch {
        // Language Detector not available or failed
      }
    }

    // Tier 2b: Chrome Prompt API for store classification
    if (await isChromeAiAvailable()) {
      try {
        const LM = (globalThis as Record<string, unknown>).LanguageModel as {
          create: (opts: {
            expectedInputs: Array<{ type: string; languages?: string[] }>;
            expectedOutputs?: Array<{ type: string; languages?: string[] }>;
          }) => Promise<{
            prompt: (text: string) => Promise<string>;
            destroy: () => void;
          }>;
        };
        const session = await LM.create({
          expectedInputs: [{ type: 'text', languages: ['en'] }],
          expectedOutputs: [{ type: 'text', languages: ['en'] }],
        });
        try {
          const htmlSnippet = msg.html.slice(0, 3000);
          const response = await session.prompt(
            `Analyze this e-commerce page HTML and respond with ONLY a JSON object:\n` +
              `{"storeType": "marketplace"|"single_brand"|"multi_brand"|null, ` +
              `"priceFormat": "us"|"eu"|"auto", ` +
              `"listPriceSelector": "<CSS selector for original/was price>"|null, ` +
              `"discountBadgeSelector": "<CSS selector for discount badge>"|null}\n\n${htmlSnippet}`
          );
          try {
            const parsed = JSON.parse(response);
            if (parsed.storeType) aiResults.storeType = parsed.storeType;
            if (parsed.priceFormat) aiResults.priceFormat = parsed.priceFormat;
            if (parsed.listPriceSelector) aiResults.listPriceSelector = parsed.listPriceSelector;
            if (parsed.discountBadgeSelector)
              aiResults.discountBadgeSelector = parsed.discountBadgeSelector;
          } catch {
            // Invalid JSON from AI
          }
        } finally {
          session.destroy();
        }
      } catch {
        // Chrome AI Prompt API failed
      }
    }

    const hasResults = Object.keys(aiResults).length > 0;
    return {
      type: MSG.ANALYZE_STORE_RESULT,
      domain: msg.domain,
      aiResults: hasResults ? aiResults : null,
    };
  } catch (e) {
    return {
      type: MSG.ANALYZE_STORE_RESULT,
      domain: msg.domain,
      aiResults: null,
      error: e instanceof Error ? e.message : String(e),
    };
  }
}
