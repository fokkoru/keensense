import { extractProductMeta } from '../shared/extraction';
import type { ExtractionMethod, ProductMeta } from '../shared/types';

interface InjectedResult {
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
  meta?: ProductMeta;
}

function run(): InjectedResult {
  const meta = extractProductMeta(document);

  return {
    price: null,
    currency: null,
    extractionMethod: null,
    attempts: [],
    meta,
  };
}

const selector = (globalThis as Record<string, unknown>).__keensenseSelectorArg as
  | string
  | undefined;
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
