import type { VariantMatchInfo } from '../shared/extraction';

/**
 * Decide what to write to TrackedProduct.variantAttributes given (existing, incoming, match).
 * Rules:
 *  - High-confidence sources (variant_url, input_attributes) overwrite confirmed axes and may add new ones;
 *    they only remove keys when match.selectedVariantComplete = true (the matcher resolved every discovered axis).
 *  - Medium/low confidence (url_query, fallback) updates only the axes it confirmed; never removes.
 *  - When incoming is undefined, return existing unchanged.
 */
export function reconcileVariantAttributes(
  existing: Record<string, string> | undefined,
  incoming: Record<string, string> | undefined,
  match: VariantMatchInfo | undefined
): Record<string, string> | undefined {
  if (!incoming || Object.keys(incoming).length === 0) return existing;
  if (!existing) return { ...incoming };

  const out = { ...existing };

  for (const k of Object.keys(incoming)) out[k] = incoming[k];

  if (match && match.selectedVariantComplete && match.confidence === 'high') {
    for (const k of Object.keys(out)) {
      if (!(k in incoming)) delete out[k];
    }
  }

  return Object.keys(out).length > 0 ? out : undefined;
}
