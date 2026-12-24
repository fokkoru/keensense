import { readVariesByFromJsonLd } from '../shared/extraction';
import { detectPlatform, detectVariantState } from '../shared/platforms';
import type { ExtractionMethod } from '../shared/types';

export interface InjectedResult {
  price: string | null;
  currency: string | null;
  extractionMethod: ExtractionMethod | null;
  attempts: Array<{
    method: ExtractionMethod;
    success: boolean;
    rawData: string | null;
    price: string | null;
    currency: string | null;
    error: string | null;
  }>;
  /** The options selected on the page now, named as when the product was tracked. */
  selectedAttributes: Record<string, string>;
}

function run(): InjectedResult {
  const url = new URL(location.href);
  const platform = detectPlatform(document, document.documentElement.outerHTML, url);
  const knownAxes = readVariesByFromJsonLd(document);

  return {
    price: null,
    currency: null,
    extractionMethod: null,
    attempts: [],
    selectedAttributes: detectVariantState(document, url, platform, { knownAxes }).attributes,
  };
}

const selector = (globalThis as Record<string, unknown>).__keensenseSelectorArg as
  string | undefined;
const selectorResult = selector ? document.querySelector(selector) : null;

const baseResult = run();

if (selector) {
  baseResult.attempts.push({
    method: 'dom_selector',
    success: !!selectorResult,
    rawData: selectorResult ? (selectorResult.textContent?.trim() ?? '').slice(0, 500) : null,
    price: selectorResult ? (selectorResult.textContent?.trim() ?? null) : null,
    currency: null,
    error: selectorResult ? null : `Selector "${selector}" not found`,
  });

  if (!baseResult.price && selectorResult) {
    baseResult.price = selectorResult.textContent?.trim() ?? null;
    baseResult.extractionMethod = 'dom_selector';
  }
}

(globalThis as Record<string, unknown>).__keensenseExtractionResult = baseResult;
