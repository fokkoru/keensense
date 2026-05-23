import type { TrackedProduct } from '../shared/types';

/**
 * Groups products by `variantFamilyId`. Products without a family ID render as
 * single-element groups (preserves legacy single-row layout for older tracked products).
 *
 * Order: families with 2+ members first, then single rows in original input order.
 */
export function groupByFamily(products: TrackedProduct[]): Array<TrackedProduct[]> {
  const groups = new Map<string, TrackedProduct[]>();
  const ungrouped: TrackedProduct[] = [];
  for (const p of products) {
    if (!p.variantFamilyId) {
      ungrouped.push(p);
      continue;
    }
    let g = groups.get(p.variantFamilyId);
    if (!g) {
      g = [];
      groups.set(p.variantFamilyId, g);
    }
    g.push(p);
  }
  // Multi-member families first; single-member families fold in with ungrouped (legacy layout).
  const multi: TrackedProduct[][] = [];
  const singletons: TrackedProduct[][] = [];
  for (const g of groups.values()) {
    if (g.length > 1) multi.push(g);
    else singletons.push(g);
  }
  return [...multi, ...singletons, ...ungrouped.map((p) => [p])];
}

/**
 * Best-effort: removes a trailing variant suffix from a TrackedProduct title so
 * "Jacket - Deep Navy - Medium" → "Jacket". Only strips when at least one of the
 * trailing dash-delimited segments matches a variant attribute value verbatim.
 */
export function stripVariantSuffix(title: string, attributes?: Record<string, string>): string {
  if (!attributes) return title;
  const values = Object.values(attributes);
  if (values.length === 0) return title;

  const separators = [' - ', ' – ', ' — ', ' / '];
  let result = title;
  let progress = true;
  while (progress) {
    progress = false;
    for (const sep of separators) {
      const idx = result.lastIndexOf(sep);
      if (idx < 0) continue;
      const suffix = result.slice(idx + sep.length).trim();
      if (values.some((v) => v.trim().toLowerCase() === suffix.toLowerCase())) {
        result = result.slice(0, idx).trim();
        progress = true;
        break;
      }
    }
  }
  return result || title;
}
