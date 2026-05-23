import type { ProductList, ProductMeta, TrackedProduct } from '../../shared/types';

export interface ListBiggestDrop {
  productId: string;
  title: string;
  pct: number;
  save: number;
}

export interface ListCardStats {
  thumbs: (string | null)[];
  totalValue: number | null;
  currency: string | null;
  sparkline: number[];
  biggestDrop: ListBiggestDrop | null;
  activityHours: number | null;
}

const SPARK_BUCKETS = 30;
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/**
 * Compute display-time stats for a list card. Pure — no I/O, no chrome APIs.
 *
 * Window choices (asserted in tests):
 *   - biggestDrop is CUMULATIVE from the tracked originalPrice.
 *   - activityHours is hours since the latest priceHistory[].timestamp across list products,
 *     NOT lastCheckedAt — checks fire hourly so lastCheckedAt would always read "just now".
 *     Falls back to product.createdAt when priceHistory is empty.
 */
export function computeListCardStats(
  list: ProductList,
  products: TrackedProduct[],
  productMetas: Record<string, ProductMeta>
): ListCardStats {
  const productsById = new Map(products.map((p) => [p.id, p]));
  const listProducts = list.productIds
    .map((id) => productsById.get(id))
    .filter((p): p is TrackedProduct => p != null);

  return {
    thumbs: computeThumbs(list, productMetas),
    ...computeTotal(listProducts),
    sparkline: computeSparkline(listProducts),
    biggestDrop: computeBiggestDrop(listProducts),
    activityHours: computeActivityHours(listProducts),
  };
}

function computeThumbs(
  list: ProductList,
  productMetas: Record<string, ProductMeta>
): (string | null)[] {
  return list.productIds.slice(0, 4).map((id) => {
    const url = productMetas[id]?.imageUrl;
    if (!url) return null;
    return `url("${url.replace(/"/g, '%22')}")`;
  });
}

function computeTotal(listProducts: TrackedProduct[]): {
  totalValue: number | null;
  currency: string | null;
} {
  const priced = listProducts.filter(
    (p): p is TrackedProduct & { currentPrice: number; currency: string } =>
      p.currentPrice != null && p.currency != null
  );
  if (priced.length === 0) return { totalValue: null, currency: null };
  const currency = priced[0].currency;
  if (!priced.every((p) => p.currency === currency)) {
    return { totalValue: null, currency: null };
  }
  const totalValue = priced.reduce((acc, p) => acc + p.currentPrice, 0);
  return { totalValue, currency };
}

function computeSparkline(listProducts: TrackedProduct[]): number[] {
  if (listProducts.length === 0) return [];
  const now = Date.now();
  const start = now - 30 * DAY_MS;
  const bucketSize = (now - start) / SPARK_BUCKETS;

  const sums = new Array<number>(SPARK_BUCKETS).fill(0);
  const counts = new Array<number>(SPARK_BUCKETS).fill(0);

  for (const p of listProducts) {
    if (!p.priceHistory || p.priceHistory.length === 0) continue;
    for (const entry of p.priceHistory) {
      if (entry.timestamp < start || entry.timestamp > now) continue;
      const idx = Math.min(SPARK_BUCKETS - 1, Math.floor((entry.timestamp - start) / bucketSize));
      sums[idx] += entry.price;
      counts[idx] += 1;
    }
  }

  const averages: (number | null)[] = sums.map((sum, i) =>
    counts[i] > 0 ? sum / counts[i] : null
  );

  // Forward-fill nulls so the path stays continuous.
  let last: number | null = null;
  for (let i = 0; i < averages.length; i++) {
    if (averages[i] == null && last != null) averages[i] = last;
    if (averages[i] != null) last = averages[i];
  }
  // Back-fill leading nulls from the first known value.
  const firstKnown = averages.find((v) => v != null) ?? null;
  if (firstKnown == null) return [];
  for (let i = 0; i < averages.length; i++) {
    if (averages[i] == null) averages[i] = firstKnown;
  }

  const filled = averages as number[];
  const min = Math.min(...filled);
  const max = Math.max(...filled);
  const range = max - min || 1;
  return filled.map((v) => (v - min) / range);
}

function computeBiggestDrop(listProducts: TrackedProduct[]): ListBiggestDrop | null {
  let best: ListBiggestDrop | null = null;
  for (const p of listProducts) {
    if (
      p.originalPrice == null ||
      p.currentPrice == null ||
      p.originalPrice <= 0 ||
      p.currentPrice >= p.originalPrice
    )
      continue;
    const pct = Math.round(((p.originalPrice - p.currentPrice) / p.originalPrice) * 100);
    const save = Math.round(p.originalPrice - p.currentPrice);
    if (pct <= 0) continue;
    if (best == null || pct > best.pct) {
      best = { productId: p.id, title: p.title, pct, save };
    }
  }
  return best;
}

function computeActivityHours(listProducts: TrackedProduct[]): number | null {
  if (listProducts.length === 0) return null;
  let latest = 0;
  for (const p of listProducts) {
    const last = p.priceHistory?.[p.priceHistory.length - 1]?.timestamp ?? p.createdAt;
    if (last > latest) latest = last;
  }
  if (latest === 0) return null;
  return Math.max(0, (Date.now() - latest) / HOUR_MS);
}
