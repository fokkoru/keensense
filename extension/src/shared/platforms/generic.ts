import type { DetectedVariant } from './types';
import type { VariantAction } from '../types';
import { isAvailable } from '../../domain/predicates';
import { splitStockNote } from '../availability';
import { variantStrategies } from './variant-strategies';
import type { VariantSignal, VariantStrategy } from './variant-strategies';

export interface VariantContext {
  /** Optional list of known axis names (from JSON-LD variesBy or platform metadata). */
  knownAxes?: string[];
}

const PRICE_ANCHOR_SELECTORS =
  '[itemprop="price"], [data-price], .price, .product-price, .current-price, [class*="ProductPrice"], [class*="product-price"]';

const ROOT_ANCHOR_SELECTORS =
  'main, [role="main"], [class*="ProductForm"], [class*="product-form"], form';

const PRICE_MUTATION_SELECTORS =
  '[itemprop="price"], [data-price], .price, [class*="ProductPrice"], [class*="product-price"]';

export function detectGenericVariant(
  doc: Document,
  ctx?: VariantContext,
  strategies: VariantStrategy[] = variantStrategies
): DetectedVariant {
  const priceEl = doc.querySelector(PRICE_ANCHOR_SELECTORS);
  const root: Element | Document = priceEl?.closest(ROOT_ANCHOR_SELECTORS) ?? doc;
  const sctx = { doc, root, knownAxes: ctx?.knownAxes };

  const winners = new Map<string, VariantSignal>();

  for (const strategy of strategies) {
    const prior = Array.from(winners.values());
    if (strategy.canRun && !strategy.canRun(sctx, prior)) continue;
    for (const detected of strategy.detect(sctx)) {
      const { value, stock } = splitStockNote(detected.value);
      const isSoldOut = stock !== 'unknown' && !isAvailable(stock);
      const sig = { ...detected, value, available: isSoldOut ? false : detected.available };
      const existing = winners.get(sig.axis);
      if (!existing) {
        winners.set(sig.axis, sig);
        continue;
      }
      // First-axis-wins for axis/value/action.
      // Availability enrichment only when same axis+value AND existing was unknown.
      if (existing.value === sig.value && existing.available === null && sig.available !== null) {
        winners.set(sig.axis, { ...existing, available: sig.available });
      }
    }
  }

  const attributes: Record<string, string> = {};
  const actions: VariantAction[] = [];
  let anyOOS = false;
  let allKnown = winners.size > 0;

  for (const sig of winners.values()) {
    attributes[sig.axis] = sig.value;
    actions.push(sig.action);
    if (sig.available === false) anyOOS = true;
    if (sig.available === null) allKnown = false;
  }

  if (winners.size > 0) {
    actions.push({
      type: 'waitForMutation',
      selector: PRICE_MUTATION_SELECTORS,
      timeout: 3000,
    });
  }

  return {
    variantId: null,
    attributes,
    actions,
    selectedVariantAvailable: winners.size === 0 ? null : anyOOS ? false : allKnown ? true : null,
  };
}
