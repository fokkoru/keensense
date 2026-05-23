import type {
  SiteTechnicalProfile,
  StoreIntelligence,
  ExtractionMethod,
  CheckLogEntry,
  TrackedProduct,
} from '../shared/types';
import { SOURCE_LABELS } from '../shared/extraction-labels';

export function countryFlag(code: string): string {
  const base = 0x1f1e6;
  return String.fromCodePoint(base + code.charCodeAt(0) - 65, base + code.charCodeAt(1) - 65);
}

export function storeTypeLabel(type: string): string {
  switch (type) {
    case 'single_brand':
      return 'Brand';
    case 'marketplace':
      return 'Marketplace';
    case 'multi_brand':
      return 'Retailer';
    default:
      return type;
  }
}

export function jsonLdQualityLabel(quality: StoreIntelligence['jsonLdQuality']): string {
  switch (quality) {
    case 'full':
      return 'Full';
    case 'partial':
      return 'Partial';
    case 'absent':
      return 'Absent';
    case 'mismatched':
      return 'Mismatched';
    default:
      return 'Unknown';
  }
}

export function bestMethod(rates: StoreIntelligence['methodSuccessRates']): string {
  let best: ExtractionMethod | null = null;
  let bestRate = -1;
  for (const [method, data] of Object.entries(rates)) {
    if (data && data.total > 0) {
      const rate = data.success / data.total;
      if (rate > bestRate) {
        bestRate = rate;
        best = method as ExtractionMethod;
      }
    }
  }
  if (!best) return 'none';
  return `${SOURCE_LABELS[best]} (${Math.round(bestRate * 100)}%)`;
}

export function sourceLabel(source: StoreIntelligence['analysisSource']): string {
  switch (source) {
    case 'heuristic':
      return 'Heuristic';
    case 'chrome_ai':
      return 'Chrome AI';
    case 'cloud_llm':
      return 'Cloud LLM';
    default:
      return source;
  }
}

export type TierClass = 'tier-1' | 'tier-2a' | 'tier-2b';

export function analysisSourceToTier(source: StoreIntelligence['analysisSource']): {
  className: TierClass;
  label: string;
} {
  switch (source) {
    case 'heuristic':
      return { className: 'tier-1', label: 'Tier 1 · Heuristic' };
    case 'chrome_ai':
      return { className: 'tier-2a', label: 'Tier 2a · On-device LLM' };
    case 'cloud_llm':
      return { className: 'tier-2b', label: 'Tier 2b · Cloud LLM' };
  }
}

export function successRatePct(technical: SiteTechnicalProfile | undefined): number | null {
  if (!technical) return null;
  const total = technical.extractionSuccessCount + technical.extractionFailureCount;
  if (total === 0) return null;
  return (technical.extractionSuccessCount / total) * 100;
}

export function storeLogoColor(domain: string): string {
  let h = 0;
  for (let i = 0; i < domain.length; i++) {
    h = (h * 31 + domain.charCodeAt(i)) >>> 0;
  }
  const hue = h % 360;
  return `hsl(${hue}, 55%, 45%)`;
}

export function avgCheckDurationMs(logs: CheckLogEntry[]): number | null {
  const samples = logs.filter((l) => typeof l.durationMs === 'number');
  if (samples.length === 0) return null;
  const total = samples.reduce((sum, l) => sum + (l.durationMs ?? 0), 0);
  return Math.round(total / samples.length);
}

export type HealthTone = 'ok' | 'warn' | 'bad';

export function healthBucket(rate: number | null | undefined): HealthTone | null {
  if (rate == null) return null;
  if (rate >= 90) return 'ok';
  if (rate >= 70) return 'warn';
  return 'bad';
}

export type DropCadence = 'weekly' | '~monthly' | 'rare' | 'insufficient';

export function dropCadence(products: TrackedProduct[]): DropCadence {
  const dropTimestamps: number[] = [];
  for (const p of products) {
    const history = p.priceHistory;
    if (!history || history.length < 2) continue;
    for (let i = 1; i < history.length; i++) {
      if (history[i].price < history[i - 1].price) {
        dropTimestamps.push(history[i].timestamp);
      }
    }
  }
  if (dropTimestamps.length < 3) return 'insufficient';
  dropTimestamps.sort((a, b) => a - b);
  const intervals: number[] = [];
  for (let i = 1; i < dropTimestamps.length; i++) {
    intervals.push(dropTimestamps[i] - dropTimestamps[i - 1]);
  }
  intervals.sort((a, b) => a - b);
  const median = intervals[Math.floor(intervals.length / 2)];
  const days = median / (1000 * 60 * 60 * 24);
  if (days <= 10) return 'weekly';
  if (days <= 45) return '~monthly';
  return 'rare';
}

export function dropCadenceLabel(c: DropCadence): string {
  switch (c) {
    case 'weekly':
      return 'weekly';
    case '~monthly':
      return '~monthly';
    case 'rare':
      return 'rare';
    case 'insufficient':
      return 'insufficient data';
  }
}

export type TierFilter = 'all' | 'tier-1' | 'fallback';

export function tierMatches(
  intelligence: StoreIntelligence | undefined,
  filter: TierFilter
): boolean {
  if (filter === 'all') return true;
  const src = intelligence?.analysisSource;
  if (filter === 'tier-1') return src === 'heuristic';
  return src !== 'heuristic';
}
