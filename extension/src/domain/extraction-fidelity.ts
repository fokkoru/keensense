import type { ExtractionMethod } from '../shared/types';

const STRUCTURED: ReadonlySet<ExtractionMethod> = new Set([
  'schema_jsonld',
  'open_graph',
  'microdata',
  'platform_data',
]);

export type FidelityTier = 'structured' | 'fallback';

export function methodTier(method: ExtractionMethod | null): FidelityTier | null {
  if (!method) return null;
  return STRUCTURED.has(method) ? 'structured' : 'fallback';
}

export function isDowngrade(prev: ExtractionMethod | null, used: ExtractionMethod | null): boolean {
  if (used === 'availability_selector' || prev === 'availability_selector') return false;
  const a = methodTier(prev);
  const b = methodTier(used);
  if (!a || !b) return false;
  return a === 'structured' && b === 'fallback';
}
