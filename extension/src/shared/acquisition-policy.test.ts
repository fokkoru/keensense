import { describe, it, expect } from 'vitest';
import { computeAcquisitionPolicy, detectBotSignals } from './acquisition-policy';
import type { PlatformModule } from './platforms';
import type { SiteTechnicalProfile } from './types';
import { FETCH_BLOCKED_TTL_MS, REQUIRES_JS_TTL_MS } from '../domain/constants';

function makePlatform(overrides: Partial<PlatformModule> = {}): PlatformModule {
  return {
    id: 'fake',
    displayName: 'Fake',
    detect: () => false,
    constraints: {
      allowNetworkFetch: true,
      allowBackgroundTab: true,
      acquisitionPreference: 'auto',
      ...overrides.constraints,
    },
    ...overrides,
  };
}

function makeProfile(overrides: Partial<SiteTechnicalProfile> = {}): SiteTechnicalProfile {
  return {
    platform: null,
    framework: null,
    requiresJsForPrice: false,
    priceAppearanceDelayMs: 0,
    cdn: null,
    botProtection: [],
    backgroundFetchBlocked: false,
    preferredExtractionMethod: null,
    technicalLastVerifiedAt: 1_700_000_000_000,
    extractionSuccessCount: 0,
    extractionFailureCount: 0,
    ...overrides,
  };
}

describe('computeAcquisitionPolicy', () => {
  it("platform 'tab-first' overrides learned 'auto'", () => {
    // Arrange
    const platform = makePlatform({
      constraints: {
        allowNetworkFetch: true,
        allowBackgroundTab: true,
        acquisitionPreference: 'tab-first',
      },
    });
    const profile = makeProfile();

    // Act
    const policy = computeAcquisitionPolicy({ platform, profile, now: 1_700_000_001_000 });

    // Assert
    expect(policy.preference).toBe('tab-first');
    expect(policy.source).toBe('platform');
  });

  it('TTL-expired learned signals do not escalate', () => {
    // Arrange
    const profile = makeProfile({
      requiresJsForPrice: true,
      technicalLastVerifiedAt: 0,
    });
    const now = REQUIRES_JS_TTL_MS + 10_000;

    // Act
    const policy = computeAcquisitionPolicy({ platform: null, profile, now });

    // Assert
    expect(policy.preference).toBe('auto');
    expect(policy.source).toBe('default');
  });

  it('active learned backgroundFetchBlocked escalates to tab-first', () => {
    // Arrange
    const profile = makeProfile({
      backgroundFetchBlocked: true,
      technicalLastVerifiedAt: 1_000,
    });
    const now = 1_000 + FETCH_BLOCKED_TTL_MS / 2;

    // Act
    const policy = computeAcquisitionPolicy({ platform: null, profile, now });

    // Assert
    expect(policy.preference).toBe('tab-first');
    expect(policy.source).toBe('learned');
  });

  it('platform allowNetworkFetch=false maps to tab-first regardless of preference', () => {
    // Arrange
    const platform = makePlatform({
      constraints: {
        allowNetworkFetch: false,
        allowBackgroundTab: true,
        acquisitionPreference: 'auto',
      },
    });

    // Act
    const policy = computeAcquisitionPolicy({ platform, profile: null, now: 0 });

    // Assert
    expect(policy.preference).toBe('tab-first');
    expect(policy.allowNetworkFetch).toBe(false);
    expect(policy.source).toBe('platform');
  });

  it('default (no platform, no profile) is auto', () => {
    // Arrange / Act
    const policy = computeAcquisitionPolicy({ platform: null, profile: null, now: 0 });

    // Assert
    expect(policy.preference).toBe('auto');
    expect(policy.allowNetworkFetch).toBe(true);
    expect(policy.allowBackgroundTab).toBe(true);
    expect(policy.source).toBe('default');
  });
});

describe('detectBotSignals', () => {
  function makeDoc(html: string): Document {
    return new DOMParser().parseFromString(html, 'text/html');
  }

  it('matches generic vendor strings unchanged', () => {
    // Arrange
    const html = '<html><body>datadome.co script</body></html>';
    const doc = makeDoc(html);

    // Act
    const signals = detectBotSignals({ doc, html, response: {}, platform: null });

    // Assert
    expect(signals.vendors).toContain('datadome');
    expect(signals.isChallenge).toBe(false);
  });

  it('cloudflare-challenge body marks isChallenge=true', () => {
    // Arrange
    const html = '<html><body><script>window._cf_chl_opt = {}</script></body></html>';
    const doc = makeDoc(html);

    // Act
    const signals = detectBotSignals({ doc, html, response: {}, platform: null });

    // Assert
    expect(signals.isChallenge).toBe(true);
    expect(signals.challengeKind).toBe('cloudflare-challenge');
    expect(signals.vendors).toContain('cloudflare-challenge');
  });

  it('reads the Cloudflare challenge from its response header', () => {
    const html = '<html><body></body></html>';
    const response = { headers: { 'cf-mitigated': 'challenge' } };
    const signals = detectBotSignals({ doc: makeDoc(html), html, response, platform: null });
    expect(signals.isChallenge).toBe(true);
  });

  it('is not a challenge when Cloudflare reports that the store is down', () => {
    const html = '<html><body><div id="cf-error-details">Connection timed out</div></body></html>';
    // A page read from a tab has no HTTP status.
    for (const response of [{ status: 522 }, {}]) {
      const signals = detectBotSignals({ doc: makeDoc(html), html, response, platform: null });
      expect(signals.isChallenge).toBe(false);
    }
  });

  it('is not a challenge when a product page loads Cloudflare scripts or a Turnstile form', () => {
    const html = `<html><body><h1>Bottle</h1>
      <script src="/cdn-cgi/challenge-platform/scripts/jsd/main.js"></script>
      <script src="https://challenges.cloudflare.com/turnstile/v0/api.js"></script></body></html>`;
    const signals = detectBotSignals({ doc: makeDoc(html), html, response: {}, platform: null });
    expect(signals.isChallenge).toBe(false);
  });

  it('platform detectChallenge augments without losing vendors', () => {
    // Arrange — platform reports a challenge alongside an Akamai cookie hint
    const html = '<html><body>_abck cookie</body></html>';
    const doc = makeDoc(html);
    const platform: PlatformModule = {
      id: 'fake',
      displayName: 'Fake',
      detect: () => true,
      constraints: {
        allowNetworkFetch: true,
        allowBackgroundTab: true,
        acquisitionPreference: 'auto',
      },
      detectChallenge: () => ({ kind: 'fake-robot-check', isChallenge: true }),
    };

    // Act
    const signals = detectBotSignals({ doc, html, response: { status: 200 }, platform });

    // Assert
    expect(signals.isChallenge).toBe(true);
    expect(signals.challengeKind).toBe('fake-robot-check');
    expect(signals.vendors).toEqual(expect.arrayContaining(['akamai', 'fake-robot-check']));
  });

  it('returns isChallenge=false when neither generic nor platform signals fire', () => {
    // Arrange
    const html = '<html><body>just a normal product page</body></html>';
    const doc = makeDoc(html);

    // Act
    const signals = detectBotSignals({ doc, html, response: {}, platform: null });

    // Assert
    expect(signals.isChallenge).toBe(false);
    expect(signals.challengeKind).toBeNull();
    expect(signals.vendors).toEqual([]);
  });
});
