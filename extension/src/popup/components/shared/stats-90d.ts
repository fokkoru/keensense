import type { PriceEntry } from '../../../shared/types';

const NINETY_DAYS_MS = 90 * 24 * 60 * 60 * 1000;

export interface Stats90d {
  avg: number | null;
  low: number | null;
  high: number | null;
}

export function compute90dStats(history: PriceEntry[]): Stats90d {
  if (history.length === 0) {
    return { avg: null, low: null, high: null };
  }
  const cutoff = Date.now() - NINETY_DAYS_MS;
  const windowed = history.filter((e) => e.timestamp >= cutoff);
  const source = windowed.length > 0 ? windowed : history;

  const prices = source.map((e) => e.price);
  const sum = prices.reduce((a, b) => a + b, 0);
  return {
    avg: sum / prices.length,
    low: Math.min(...prices),
    high: Math.max(...prices),
  };
}
