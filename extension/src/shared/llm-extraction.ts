import { generateObject } from './llm';
import { executeRecipe, validateRecipe } from './extraction-recipe-runner';
import { pruneHtml, extractPriceNeighborhoods } from './html-prune';
import { RECIPE_SCHEMA, ENRICHMENT_SCHEMA } from './llm-schemas';
import { RECIPE_SYSTEM_PROMPT, ENRICHMENT_SYSTEM_PROMPT } from './llm-prompts';
import type { ExtractionRecipe, LlmSettings, ExtractionAttempt, ProductEnrichment } from './types';
import { assertWithinBudget, recordLlmSpend, LlmBudgetExceededError } from './llm-budget';

// Wall-clock cap on the whole cloud LLM call (including its internal retries).
// On Chrome's network path the incoming signal is dropped at the offscreen
// sendMessage boundary, so generateObject would otherwise be bounded only by
// the browser fetch default (~300s) × retries. This self-contained timeout
// keeps a hung OpenAI call from wedging the check-run lock.
const LLM_EXTRACT_TIMEOUT_MS = 30_000;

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
  try {
    await assertWithinBudget(settings);
  } catch (e) {
    if (e instanceof LlmBudgetExceededError) {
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
          error: e.message,
          durationMs: Math.round(performance.now() - start),
        },
      };
    }
    throw e;
  }
  let generated: {
    result: ExtractionRecipe;
    usage: { inputTokens: number; outputTokens: number };
  };
  try {
    generated = await Promise.race([
      generateObject<ExtractionRecipe>({
        apiKey: settings.apiKey,
        model: settings.model,
        systemPrompt: RECIPE_SYSTEM_PROMPT,
        userPrompt: `Extract price data from this product page HTML:\n\n${prunedHtml}`,
        jsonSchema: RECIPE_SCHEMA,
        maxTokens: 1024,
        validate: validateRecipe,
        signal,
      }),
      new Promise<never>((_, reject) =>
        setTimeout(
          () => reject(new DOMException('Cloud LLM timeout', 'TimeoutError')),
          LLM_EXTRACT_TIMEOUT_MS
        )
      ),
    ]);
  } catch (e) {
    // Only convert the self-contained timeout; re-throw real API errors
    // (ApiKeyError / LlmRateLimitError / network) so existing classification
    // in runExtraction's catch is preserved.
    if (!(e instanceof DOMException && e.name === 'TimeoutError')) throw e;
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
        error: 'Cloud LLM timeout',
        durationMs: Math.round(performance.now() - start),
      },
    };
  }
  const { result: recipe, usage } = generated;
  await recordLlmSpend(settings.model, usage.inputTokens, usage.outputTokens);

  const llmMeta = {
    durationMs: Math.round(performance.now() - start),
    llmModel: settings.model,
    llmTokens: { input: usage.inputTokens, output: usage.outputTokens },
  };

  if (!validateRecipe(recipe)) {
    return {
      price: null,
      currency: null,
      listPrice: null,
      recipe: null,
      attempt: {
        method: 'llm' as const,
        success: false,
        rawData: JSON.stringify(recipe).slice(0, 500),
        price: null,
        currency: null,
        error: 'Invalid recipe generated',
        ...llmMeta,
      },
    };
  }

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
    await assertWithinBudget(settings);
    const prunedHtml = pruneHtml(html);
    const { result, usage } = await generateObject<Omit<ProductEnrichment, 'enrichedAt'>>({
      apiKey: settings.apiKey,
      model: settings.model,
      systemPrompt: ENRICHMENT_SYSTEM_PROMPT,
      userPrompt: `Extract product information from this HTML:\n\n${prunedHtml}`,
      jsonSchema: ENRICHMENT_SCHEMA,
      maxTokens: 2048,
    });
    await recordLlmSpend(settings.model, usage.inputTokens, usage.outputTokens);
    return { ...result, enrichedAt: Date.now() };
  } catch {
    return null;
  }
}
