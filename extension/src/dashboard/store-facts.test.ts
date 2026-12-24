import { describe, it, expect } from 'vitest';
import type { SiteTechnicalProfile, StoreIntelligence, StoreProfile } from '../shared/types';
import { returnPolicyText, storeKind, successRate } from './store-facts';

const store = (overrides: Partial<StoreProfile>): StoreProfile => ({
  domain: 'shop.example',
  socialProfiles: [],
  hasBusinessId: false,
  lastUpdatedAt: 0,
  ...overrides,
});
const checked = (extractionSuccessCount: number, extractionFailureCount: number) =>
  store({
    technical: { extractionSuccessCount, extractionFailureCount } as SiteTechnicalProfile,
  });

describe('storeKind', () => {
  it('names the type and the country that are known', () => {
    const kind = (intelligence: Partial<StoreIntelligence>) =>
      storeKind(store({ intelligence: intelligence as StoreIntelligence }));
    expect(kind({ storeType: 'marketplace', country: 'DE' })).toBe('Marketplace, Germany');
    expect(kind({ storeType: null, country: 'DE' })).toBe('Germany');
    expect(storeKind(store({}))).toBe('');
  });
});

it('successRate is null before the first check, not 0', () => {
  expect(successRate(checked(0, 0))).toBeNull();
  expect(successRate(checked(0, 2))).toBe(0);
  expect(successRate(checked(3, 1))).toBe(75);
});

it('returnPolicyText leaves out what the shop does not state', () => {
  expect(returnPolicyText(store({ returnPolicy: { days: 30, freeReturn: true } }))).toBe(
    '30 days, free of charge'
  );
  expect(returnPolicyText(store({ returnPolicy: { freeReturn: false } }))).toBe('');
});
