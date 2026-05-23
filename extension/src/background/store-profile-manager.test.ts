import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SiteTechnicalProfile, StoreProfile } from '../shared/types';

const storeProfiles = vi.hoisted(() => new Map<string, StoreProfile>());

vi.mock('../shared/storage', () => ({
  getStoreProfile: vi.fn(async (domain: string) => storeProfiles.get(domain) ?? null),
  saveStoreProfile: vi.fn(async (domain: string, profile: StoreProfile) => {
    storeProfiles.set(domain, profile);
  }),
}));

import {
  ensureStoreProfile,
  maybeUpdateStoreProfile,
  mergeTechnicalProfile,
} from './store-profile-manager';

function makeTechnicalProfile(): SiteTechnicalProfile {
  return {
    platform: 'shopify',
    framework: null,
    requiresJsForPrice: false,
    priceAppearanceDelayMs: 0,
    cdn: null,
    botProtection: [],
    backgroundFetchBlocked: false,
    preferredExtractionMethod: null,
    technicalLastVerifiedAt: Date.now(),
    extractionSuccessCount: 0,
    extractionFailureCount: 0,
  };
}

describe('store profile manager', () => {
  beforeEach(() => {
    storeProfiles.clear();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-04-10T12:00:00Z'));
  });

  it('allows first metadata enrichment after ensuring a placeholder profile', async () => {
    await ensureStoreProfile('example.com');

    expect(storeProfiles.get('example.com')?.lastUpdatedAt).toBe(0);

    await maybeUpdateStoreProfile('example.com', {
      siteName: 'Example Store',
      organization: {
        name: 'Example Inc.',
        logoUrl: 'https://example.com/logo.png',
        telephone: '+1-555-0100',
        returnPolicy: { days: 30, freeReturn: true },
      },
    });

    expect(storeProfiles.get('example.com')).toMatchObject({
      domain: 'example.com',
      name: 'Example Inc.',
      logoUrl: 'https://example.com/logo.png',
      contactInfo: { telephone: '+1-555-0100' },
      returnPolicy: { days: 30, freeReturn: true },
      lastUpdatedAt: Date.now(),
    });
  });

  it('allows metadata enrichment after a technical-only placeholder is created', async () => {
    await mergeTechnicalProfile('example.com', makeTechnicalProfile(), false, null);

    expect(storeProfiles.get('example.com')?.lastUpdatedAt).toBe(0);

    await maybeUpdateStoreProfile('example.com', {
      organization: {
        name: 'Example Inc.',
        email: 'support@example.com',
      },
    });

    expect(storeProfiles.get('example.com')).toMatchObject({
      domain: 'example.com',
      name: 'Example Inc.',
      contactInfo: { email: 'support@example.com' },
      lastUpdatedAt: Date.now(),
    });
  });
});
