import { describe, it, expect } from 'vitest';
import { methodTier, isDowngrade } from './extraction-fidelity';
import type { ExtractionMethod } from '../shared/types';

describe('methodTier', () => {
  it.each<[ExtractionMethod, 'structured' | 'fallback']>([
    ['schema_jsonld', 'structured'],
    ['open_graph', 'structured'],
    ['microdata', 'structured'],
    ['platform_data', 'structured'],
    ['recipe', 'fallback'],
    ['dom_selector', 'fallback'],
    ['llm', 'fallback'],
    ['availability_selector', 'fallback'],
  ])('classifies %s as %s', (method, tier) => {
    expect(methodTier(method)).toBe(tier);
  });

  it('returns null for null input', () => {
    expect(methodTier(null)).toBeNull();
  });
});

describe('isDowngrade', () => {
  it('structured → fallback is a downgrade', () => {
    expect(isDowngrade('schema_jsonld', 'dom_selector')).toBe(true);
    expect(isDowngrade('open_graph', 'recipe')).toBe(true);
    expect(isDowngrade('microdata', 'llm')).toBe(true);
    expect(isDowngrade('platform_data', 'dom_selector')).toBe(true);
  });

  it('fallback → structured is not a downgrade (it is an upgrade)', () => {
    expect(isDowngrade('dom_selector', 'schema_jsonld')).toBe(false);
    expect(isDowngrade('recipe', 'open_graph')).toBe(false);
    expect(isDowngrade('llm', 'microdata')).toBe(false);
  });

  it('lateral structured → structured is not a downgrade', () => {
    expect(isDowngrade('schema_jsonld', 'open_graph')).toBe(false);
    expect(isDowngrade('open_graph', 'microdata')).toBe(false);
    expect(isDowngrade('platform_data', 'schema_jsonld')).toBe(false);
  });

  it('lateral fallback → fallback is not a downgrade', () => {
    expect(isDowngrade('recipe', 'dom_selector')).toBe(false);
    expect(isDowngrade('dom_selector', 'recipe')).toBe(false);
    expect(isDowngrade('llm', 'recipe')).toBe(false);
  });

  it('null on either side is not a downgrade', () => {
    expect(isDowngrade(null, 'schema_jsonld')).toBe(false);
    expect(isDowngrade('schema_jsonld', null)).toBe(false);
    expect(isDowngrade(null, null)).toBe(false);
  });

  it('availability_selector short-circuits on either side', () => {
    expect(isDowngrade('schema_jsonld', 'availability_selector')).toBe(false);
    expect(isDowngrade('availability_selector', 'schema_jsonld')).toBe(false);
    expect(isDowngrade('availability_selector', 'availability_selector')).toBe(false);
  });
});
