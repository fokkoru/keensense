import type { ScrapePriceResponse } from './messages';
import type {
  ExtractionRecipe,
  ExtractionAttempt,
  ExtractionMethod,
  SiteTechnicalProfile,
  ProductMeta,
  StockStatus,
} from './types';
import {
  extractWithLog,
  extractProductMeta,
  isPageOfVariant,
  type ExtractionResult,
  type TrackedVariantStatus,
} from './extraction';
import { classifyText } from './availability';
import { executeStoredRecipe, extractViaLlm } from './llm-extraction';
import { isChromeAiAvailable, extractViaChromeAi } from './chrome-ai';
import { pruneHtml } from './html-prune';
import { parsePrice, extractDomain, inferIsoCurrency } from './price';
import { getLlmSettings } from './storage';
import { isAvailable, isLlmActive } from '../domain/predicates';
import { profileSite } from './site-profiler';
import { detectCountry } from './country-detector';
import { extractVariantPrice, findPlatform } from './platforms';
import { withPlatformData } from './platform-data';
import { fetchHtml, DEFAULT_FETCH_TIMEOUT_MS } from './fetch-html';

interface NavigatorUABrand {
  brand: string;
  version: string;
}
interface NavigatorUAData {
  brands: NavigatorUABrand[];
  mobile: boolean;
  platform: string;
}
interface NavigatorUA extends Navigator {
  userAgentData?: NavigatorUAData;
}

function buildAcceptLanguage(): string {
  const langs = navigator.languages;
  if (!langs?.length) return navigator.language ?? 'en-US,en;q=0.9';
  return langs
    .map((lang, i) => (i === 0 ? lang : `${lang};q=${(1 - i * 0.1).toFixed(1)}`))
    .join(',');
}

function extractBodySnippet(html: string, maxLen = 1000): string {
  const bodyMatch = html.match(/<body[^>]*>([\s\S]*)/i);
  const body = bodyMatch ? bodyMatch[1] : html;
  return body.slice(0, maxLen);
}

export interface PipelineRequest {
  url: string;
  selector?: string;
  recipe?: ExtractionRecipe;
  domainRecipe?: ExtractionRecipe;
  allowLlmRegeneration?: boolean;
  preferredMethod?: ExtractionMethod;
  variantId?: string;
  variantAttributes?: Record<string, string>;
  availabilitySelector?: string;
  signal?: AbortSignal;
}

export interface ExtractionInput {
  url: string;
  html: string;
  httpStatus?: number;
  responseHeaders?: Record<string, string>;
  selector?: string;
  recipe?: ExtractionRecipe;
  domainRecipe?: ExtractionRecipe;
  allowLlmRegeneration?: boolean;
  preferredMethod?: ExtractionMethod;
  variantId?: string;
  variantAttributes?: Record<string, string>;
  availabilitySelector?: string;
  signal?: AbortSignal;
}

export async function runExtraction(input: ExtractionInput): Promise<ScrapePriceResponse> {
  let attempts: ExtractionAttempt[] = [];
  let technicalProfile: SiteTechnicalProfile | undefined;
  let meta: ProductMeta | undefined;
  let country: string | undefined;
  let availability: StockStatus | undefined;
  let trackedVariant: TrackedVariantStatus | undefined;

  try {
    const doc = new DOMParser().parseFromString(input.html, 'text/html');

    const finalize = (resp: ScrapePriceResponse): ScrapePriceResponse => {
      if (!resp.price) return resp;
      if (resp.currency && /^[A-Z]{3}$/.test(resp.currency)) return resp;
      const inputText = resp.currency ? `${resp.currency}${resp.price}` : resp.price;
      const inferred = inferIsoCurrency(inputText, doc);
      if (inferred) resp.currency = inferred;
      return resp;
    };

    const isOneVariant = () => !!trackedVariant || !!result?.variantMatch;

    // Single builder for every success return: closes over the shared envelope
    // (attempts, meta, technicalProfile, country, outer availability, httpStatus) so
    // each branch passes only its method-specific fields. The list price of the product
    // is not that of a tracked variant, and structured stock beats stock read from text.
    const success = (fields: {
      price: string | null;
      currency: string | null;
      extractionMethod: ExtractionMethod;
      listPrice?: string | null;
      availability?: string | null;
      variantAttributes?: Record<string, string>;
      newRecipe?: ScrapePriceResponse['newRecipe'];
    }): ScrapePriceResponse =>
      finalize({
        price: fields.price,
        currency: fields.currency,
        extractionMethod: fields.extractionMethod,
        attempts,
        error: null,
        meta,
        listPrice: fields.listPrice ?? (isOneVariant() ? null : meta?.listPrice) ?? null,
        availability:
          availability === 'unknown' ? (fields.availability ?? availability) : availability,
        ...(fields.variantAttributes ? { variantAttributes: fields.variantAttributes } : {}),
        ...(trackedVariant ? { trackedVariant } : {}),
        ...(fields.newRecipe ? { newRecipe: fields.newRecipe } : {}),
        technicalProfile,
        country,
        httpStatus: input.httpStatus,
      });

    const withoutPrice = (error: string | null): ScrapePriceResponse => ({
      price: null,
      currency: null,
      extractionMethod: null,
      attempts,
      error,
      meta,
      listPrice: (isOneVariant() ? null : meta?.listPrice) ?? null,
      availability,
      ...(trackedVariant ? { trackedVariant } : {}),
      technicalProfile,
      country,
      httpStatus: input.httpStatus,
      htmlSnippet: extractBodySnippet(input.html),
    });

    const domain = extractDomain(input.url);
    technicalProfile = profileSite({
      domain,
      doc,
      html: input.html,
      pageUrl: input.url,
      responseHeaders: input.responseHeaders,
      httpStatus: input.httpStatus,
    });

    const variantContext = {
      pageUrl: input.url,
      variantId: input.variantId,
      variantAttributes: input.variantAttributes,
    };
    const extracted = extractWithLog(doc, variantContext);
    attempts = extracted.attempts;
    meta = extractProductMeta(doc);
    let { result } = extracted;
    ({ availability, trackedVariant } = extracted);

    const showsTrackedVariant = isPageOfVariant(variantContext, result);
    if (
      availability === 'unknown' &&
      (!trackedVariant || (trackedVariant === 'listed' && showsTrackedVariant)) &&
      input.availabilitySelector
    ) {
      try {
        const el = doc.querySelector(input.availabilitySelector);
        if (el) {
          const raw = el.textContent?.trim() ?? '';
          const classified = classifyText(raw);
          if (classified !== 'unknown') {
            availability = classified;
            attempts.push({
              method: 'availability_selector',
              success: true,
              rawData: raw,
              price: null,
              currency: null,
              error: null,
              availability: classified,
            });
          }
        }
      } catch {
        /* malformed selector — skip silently */
      }
    }

    const countryDetection = detectCountry(
      input.url,
      doc,
      result?.currency ?? null,
      meta.addressCountry ?? null
    );
    country = countryDetection.country ?? undefined;

    // Tier 1: Platform-specific extraction. Fires whether or not variant context
    // is set — hosted-storefront platforms that need variant context return null
    // internally; marketplace platforms that don't return the buy-box price
    // regardless.
    const platformModule = findPlatform(technicalProfile.platform);
    const platformData =
      platformModule &&
      extractVariantPrice(
        doc,
        input.html,
        input.variantId,
        input.variantAttributes,
        platformModule,
        new URL(input.url)
      );
    ({ result, availability, trackedVariant } = withPlatformData(
      { ...extracted, availability },
      platformData,
      variantContext
    ));
    const isPlatformPrice = result?.method === 'platform_data';
    if (result && isPlatformPrice) {
      attempts.push({
        method: 'platform_data',
        success: true,
        rawData: input.variantId
          ? `variant:${input.variantId}`
          : input.variantAttributes
            ? `variant:${JSON.stringify(input.variantAttributes)}`
            : `default:${platformModule!.id}`,
        price: result.price,
        currency: result.currency,
        error: null,
        availability,
      });
    }

    const fromPageData = (found: ExtractionResult) =>
      success({
        price: found.price,
        currency: found.currency,
        extractionMethod: found.method,
        listPrice: found.listPrice,
        variantAttributes: found.variantAttributes,
      });
    if (trackedVariant || isPlatformPrice) {
      return result ? fromPageData(result) : withoutPrice(null);
    }

    // If preferred method is recipe or selector, try it for early exit
    if (input.preferredMethod === 'recipe' && input.recipe) {
      const recipeResult = executeStoredRecipe(doc, input.recipe);
      attempts.push(recipeResult.attempt);
      if (recipeResult.price) {
        return success({
          price: recipeResult.price,
          currency: recipeResult.currency,
          extractionMethod: 'recipe',
          listPrice: recipeResult.listPrice,
          availability: recipeResult.attempt.availability,
        });
      }
    }

    if (input.preferredMethod === 'dom_selector' && input.selector) {
      const prefSelectorEl = doc.querySelector(input.selector);
      const selectorStart = performance.now();
      attempts.push({
        method: 'dom_selector',
        success: !!prefSelectorEl,
        rawData: prefSelectorEl ? (prefSelectorEl.textContent?.trim() ?? '').slice(0, 500) : null,
        price: prefSelectorEl ? (prefSelectorEl.textContent?.trim() ?? null) : null,
        currency: null,
        error: prefSelectorEl ? null : `Selector "${input.selector}" not found`,
        durationMs: Math.round(performance.now() - selectorStart),
      });
      if (prefSelectorEl) {
        return success({
          price: prefSelectorEl.textContent?.trim() ?? null,
          currency: null,
          extractionMethod: 'dom_selector',
        });
      }
    }

    // Try stored extraction recipe before CSS selector (skip if already tried as preferred)
    if (input.recipe && input.preferredMethod !== 'recipe') {
      const recipeResult = executeStoredRecipe(doc, input.recipe);
      attempts.push(recipeResult.attempt);
      if (recipeResult.price) {
        return success({
          price: recipeResult.price,
          currency: recipeResult.currency,
          extractionMethod: 'recipe',
          listPrice: recipeResult.listPrice,
          availability: recipeResult.attempt.availability,
        });
      }
    }

    // Try domain recipe fallback (only if per-product recipe wasn't tried or failed)
    if (input.domainRecipe && !(input.recipe && input.preferredMethod !== 'recipe')) {
      const domainRecipeResult = executeStoredRecipe(doc, input.domainRecipe);
      attempts.push(domainRecipeResult.attempt);
      if (domainRecipeResult.price) {
        return success({
          price: domainRecipeResult.price,
          currency: domainRecipeResult.currency,
          extractionMethod: 'recipe',
          listPrice: domainRecipeResult.listPrice,
          availability: domainRecipeResult.attempt.availability,
        });
      }
    }

    // Try CSS selector (skip if already tried as preferred)
    const selectorEl =
      input.selector && input.preferredMethod !== 'dom_selector'
        ? doc.querySelector(input.selector)
        : null;
    if (input.selector && input.preferredMethod !== 'dom_selector') {
      const selectorStart = performance.now();
      attempts.push({
        method: 'dom_selector',
        success: !!selectorEl,
        rawData: selectorEl ? (selectorEl.textContent?.trim() ?? '').slice(0, 500) : null,
        price: selectorEl ? (selectorEl.textContent?.trim() ?? null) : null,
        currency: null,
        error: selectorEl ? null : `Selector "${input.selector}" not found`,
        durationMs: Math.round(performance.now() - selectorStart),
      });
    }

    if (result) return fromPageData(result);

    if (selectorEl) {
      return success({
        price: selectorEl.textContent?.trim() ?? null,
        currency: null,
        extractionMethod: 'dom_selector',
      });
    }

    // A sold-out product may state no price. The one an AI finds is then of another product.
    if (!isAvailable(availability)) return withoutPrice('no_price_found');

    // Try Chrome Built-in AI (free, local)
    const { chromeAiEnabled } = await getLlmSettings();
    if (chromeAiEnabled && (await isChromeAiAvailable())) {
      try {
        const aiStart = performance.now();
        const prunedForAi = pruneHtml(input.html);
        const aiResult = await extractViaChromeAi(prunedForAi);
        const found = aiResult.price ? parsePrice(aiResult.price) : null;
        // The model may make a price up or repeat the one from its prompt.
        const pageText = prunedForAi.replaceAll('&nbsp;', ' ');
        // The second pattern is for "1 299,00" and "1'299.00".
        const isOnPage = [/\d(?:[\d.,]*\d)?/g, /\d{1,3}(?:[\s'’]\d{3})+(?:[.,]\d+)?/g]
          .flatMap((pattern) => pageText.match(pattern) ?? [])
          .some((n) => parsePrice(n) === found);
        const aiPrice = isOnPage ? found : null;
        attempts.push({
          method: 'llm',
          success: aiPrice !== null,
          rawData: 'chrome-built-in-ai',
          price: aiResult.price,
          currency: aiResult.currency,
          error: aiPrice !== null ? null : 'Chrome AI could not extract price',
          durationMs: Math.round(performance.now() - aiStart),
          llmModel: 'chrome-built-in-ai',
        });
        if (aiPrice !== null) {
          return success({
            price: aiResult.price,
            currency: aiResult.currency,
            extractionMethod: 'llm',
            listPrice: aiResult.originalPrice,
          });
        }
      } catch {
        // Chrome AI failed, continue to cloud LLM
      }
    }

    // All traditional methods failed — try cloud LLM if allowed
    // Read again: the built-in AI takes a while, and the user may have turned the cloud off.
    const settings = await getLlmSettings();
    if (input.allowLlmRegeneration && isLlmActive(settings)) {
      const llmResult = await extractViaLlm(doc, input.html, settings, input.signal);
      attempts.push(llmResult.attempt);
      if (llmResult.price) {
        return success({
          price: llmResult.price,
          currency: llmResult.currency,
          extractionMethod: 'llm',
          listPrice: llmResult.listPrice,
          availability: llmResult.attempt.availability,
          newRecipe: llmResult.recipe ?? undefined,
        });
      }
    }

    const blockedByChallenge = technicalProfile?.backgroundFetchBlocked === true;
    return withoutPrice(blockedByChallenge ? 'captcha_blocked' : 'no_price_found');
  } catch (e: unknown) {
    // A run-deadline abort (external signal, e.g. during the LLM call) is not a
    // product failure — propagate so the orchestrator skips without penalizing.
    if (input.signal?.aborted) throw e;
    const errorMessage = e instanceof Error ? e.message : String(e);
    return {
      price: null,
      currency: null,
      extractionMethod: null,
      attempts,
      error: errorMessage,
      httpStatus: input.httpStatus,
      technicalProfile,
      meta,
      listPrice: meta?.listPrice ?? null,
      country,
      availability,
      htmlSnippet: extractBodySnippet(input.html),
    };
  }
}

export async function runExtractionPipeline(
  request: PipelineRequest
): Promise<ScrapePriceResponse> {
  try {
    const headers: Record<string, string> = {
      'User-Agent': navigator.userAgent,
      Accept:
        'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7',
      'Accept-Language': buildAcceptLanguage(),
      'Cache-Control': 'max-age=0',
      'Sec-Fetch-Dest': 'document',
      'Sec-Fetch-Mode': 'navigate',
      'Sec-Fetch-Site': 'none',
      'Sec-Fetch-User': '?1',
      'Upgrade-Insecure-Requests': '1',
    };

    // Client Hints — Akamai/Cloudflare check for these on Chrome requests
    const uaData = (navigator as NavigatorUA).userAgentData;
    if (uaData) {
      headers['Sec-Ch-Ua'] = uaData.brands.map((b) => `"${b.brand}";v="${b.version}"`).join(', ');
      headers['Sec-Ch-Ua-Mobile'] = uaData.mobile ? '?1' : '?0';
      headers['Sec-Ch-Ua-Platform'] = `"${uaData.platform}"`;
    }

    const {
      html,
      status: httpStatus,
      headers: responseHeaders,
    } = await fetchHtml(
      request.url,
      { headers, credentials: 'include' },
      DEFAULT_FETCH_TIMEOUT_MS,
      request.signal
    );

    if (httpStatus === 404 || httpStatus === 410) {
      return {
        price: null,
        currency: null,
        extractionMethod: null,
        attempts: [],
        error: httpStatus === 410 ? 'http_410' : 'http_404',
        httpStatus,
      };
    }

    const result = await runExtraction({
      url: request.url,
      html,
      httpStatus,
      responseHeaders,
      selector: request.selector,
      recipe: request.recipe,
      allowLlmRegeneration: request.allowLlmRegeneration,
      preferredMethod: request.preferredMethod,
      variantId: request.variantId,
      variantAttributes: request.variantAttributes,
      availabilitySelector: request.availabilitySelector,
      domainRecipe: request.domainRecipe,
      signal: request.signal,
    });
    result.html = html;
    return result;
  } catch (e: unknown) {
    // A run-deadline abort (external signal) is not a product failure — let it
    // propagate so the orchestrator skips this product without penalizing it.
    if (request.signal?.aborted) throw e;
    const isTimeout =
      e instanceof DOMException && (e.name === 'TimeoutError' || e.name === 'AbortError');
    const errorMessage = e instanceof Error ? e.message : String(e);
    return {
      price: null,
      currency: null,
      extractionMethod: null,
      attempts: [],
      error: isTimeout ? 'fetch_timeout' : errorMessage,
    };
  }
}
