import type { TrackedProduct } from '../../../shared/types';
import { hasDroppedBelowBaseline } from '../../../domain/predicates';
import { isPaused } from '../../../domain/product-status';

export function selectRecentDrops(products: TrackedProduct[], limit: number): TrackedProduct[] {
  return products
    .filter((p) => !isPaused(p))
    .filter(hasDroppedBelowBaseline)
    .sort((a, b) => b.lastCheckedAt - a.lastCheckedAt)
    .slice(0, limit);
}
