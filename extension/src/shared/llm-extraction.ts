import { generateObject, type LlmObjectResponse } from './llm';
import { executeRecipe, validateRecipe } from './extraction-recipe-runner';
import { pruneHtml, extractPriceNeighborhoods } from './html-prune';
import { RECIPE_SCHEMA, ENRICHMENT_SCHEMA } from './llm-schemas';
import { RECIPE_SYSTEM_PROMPT, ENRICHMENT_SYSTEM_PROMPT } from './llm-prompts';
import type { ExtractionRecipe, LlmSettings, ExtractionAttempt, ProductEnrichment } from './types';

export interface LlmExtractionResult {
  price: string | null;
  currency: string | null;
  listPrice: string | null;
  recipe: ExtractionRecipe | null;
  attempt: ExtractionAttempt;
}

export async function extractViaLlm(
  doc: Document,
  html: string,
  settings: LlmSettings,
  signal?: AbortSignal
): Promise<LlmExtractionResult> {
  const neighborhoods = extractPriceNeighborhoods(doc);
  const prunedHtml = neighborhoods || pruneHtml(html);

  const start = performance.now();
  let generated: LlmObjectResponse<ExtractionRecipe>;
  try {
    generated = await generateObject<ExtractionRecipe>({
      settings,
      systemPrompt: RECIPE_SYSTEM_PROMPT,
      userPrompt: `Extract price data from this product page HTML:\n\n${prunedHtml}`,
      jsonSchema: RECIPE_SCHEMA,
      validate: validateRecipe,
      signal,
    });
  } catch (e) {
    if (signal?.aborted) throw e;
    return {
      price: null,
      currency: null,
      listPrice: null,
      recipe: null,
      attempt: {
        method: 'llm' as const,
        success: false,
        rawData: null,
        price: null,
        currency: null,
        error: e instanceof Error ? e.message : String(e),
        durationMs: Math.round(performance.now() - start),
      },
    };
  }
  const { result: recipe, usage } = generated;

  const llmMeta = {
    durationMs: Math.round(performance.now() - start),
    llmModel: settings.model,
    llmTokens: { input: usage.inputTokens, output: usage.outputTokens },
  };

  try {
    const extracted = executeRecipe(doc, recipe);
    if (extracted.currentPrice !== null) {
      return {
        price: String(extracted.currentPrice),
        currency: extracted.currency,
        listPrice: extracted.listPrice != null ? String(extracted.listPrice) : null,
        recipe,
        attempt: {
          method: 'llm' as const,
          success: true,
          rawData: JSON.stringify(recipe).slice(0, 500),
          price: String(extracted.currentPrice),
          currency: extracted.currency,
          error: null,
          availability: extracted.availability,
          ...llmMeta,
        },
      };
    }
  } catch (e) {
    return {
      price: null,
      currency: null,
      listPrice: null,
      recipe,
      attempt: {
        method: 'llm' as const,
        success: false,
        rawData: JSON.stringify(recipe).slice(0, 500),
        price: null,
        currency: null,
        error: e instanceof Error ? e.message : String(e),
        ...llmMeta,
      },
    };
  }

  return {
    price: null,
    currency: null,
    listPrice: null,
    recipe: null,
    attempt: {
      method: 'llm' as const,
      success: false,
      rawData: null,
      price: null,
      currency: null,
      error: 'Recipe generated but extraction returned null',
      ...llmMeta,
    },
  };
}

export interface StoredRecipeResult {
  price: string | null;
  currency: string | null;
  listPrice: string | null;
  attempt: ExtractionAttempt;
}

export function executeStoredRecipe(doc: Document, recipe: ExtractionRecipe): StoredRecipeResult {
  const start = performance.now();
  try {
    const extracted = executeRecipe(doc, recipe);
    const durationMs = Math.round(performance.now() - start);
    if (extracted.currentPrice !== null) {
      return {
        price: String(extracted.currentPrice),
        currency: extracted.currency,
        listPrice: extracted.listPrice != null ? String(extracted.listPrice) : null,
        attempt: {
          method: 'recipe',
          success: true,
          rawData: JSON.stringify(recipe).slice(0, 500),
          price: String(extracted.currentPrice),
          currency: extracted.currency,
          error: null,
          durationMs,
          availability: extracted.availability,
        },
      };
    }
    return {
      price: null,
      currency: null,
      listPrice: null,
      attempt: {
        method: 'recipe',
        success: false,
        rawData: JSON.stringify(recipe).slice(0, 500),
        price: null,
        currency: null,
        error: 'Recipe returned null',
        durationMs,
      },
    };
  } catch (e) {
    return {
      price: null,
      currency: null,
      listPrice: null,
      attempt: {
        method: 'recipe',
        success: false,
        rawData: JSON.stringify(recipe).slice(0, 500),
        price: null,
        currency: null,
        error: e instanceof Error ? e.message : String(e),
        durationMs: Math.round(performance.now() - start),
      },
    };
  }
}

export async function enrichProduct(
  html: string,
  settings: LlmSettings
): Promise<ProductEnrichment | null> {
  try {
    const prunedHtml = pruneHtml(html);
    const { result } = await generateObject<Omit<ProductEnrichment, 'enrichedAt'>>({
      settings,
      systemPrompt: ENRICHMENT_SYSTEM_PROMPT,
      userPrompt: `Extract product information from this HTML:\n\n${prunedHtml}`,
      jsonSchema: ENRICHMENT_SCHEMA,
    });
    return { ...result, enrichedAt: Date.now() };
  } catch {
    return null;
  }
}
