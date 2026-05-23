export interface VariantFamilyContext {
  pageUrl: string;
  /** From JSON-LD ProductGroup.productGroupID or @id. */
  productGroupId?: string;
  /** Hosted-storefront product.id, plugin-storefront parent_id, etc. */
  platformProductId?: string;
  /** From ProductGroup.name (used for fallback slug). */
  productGroupName?: string;
}

/**
 * Returns a stable family ID for grouping variants of the same product.
 * Precedence:
 *   1. Platform-native product ID (hosted/plugin storefronts) — most reliable
 *   2. JSON-LD productGroupID / @id
 *   3. Fallback: canonical URL (host + path) + slugified product name
 */
export function deriveVariantFamilyId(ctx: VariantFamilyContext): string | undefined {
  if (ctx.platformProductId) return `plat:${ctx.platformProductId}`;
  if (ctx.productGroupId) return `pg:${normalizeId(ctx.productGroupId)}`;
  try {
    const u = new URL(ctx.pageUrl);
    const path = `${u.host}${u.pathname.replace(/\/$/, '')}`;
    if (ctx.productGroupName) {
      return `url:${path}#${slugify(ctx.productGroupName)}`;
    }
    return `url:${path}`;
  } catch {
    return undefined;
  }
}

function normalizeId(s: string): string {
  return s.trim().toLowerCase();
}

function slugify(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 64);
}
