import type { PlatformModule, AcquisitionPreference, ResponseInfo } from './platforms';
import type { SiteTechnicalProfile } from './types';
import { FETCH_BLOCKED_TTL_MS, REQUIRES_JS_TTL_MS } from '../domain/constants';

export interface AcquisitionPolicy {
  preference: AcquisitionPreference;
  /** Source attribution for diagnostics: which input dominated. */
  source: 'platform' | 'learned' | 'override' | 'default';
  /** Whether routing is allowed to use the network layer. */
  allowNetworkFetch: boolean;
  /** Whether routing is allowed to open a background tab. */
  allowBackgroundTab: boolean;
}

export interface BotSignals {
  /** Did the response/HTML look like a bot challenge? */
  isChallenge: boolean;
  /** Tag identifying the detected challenge (e.g. 'robot-check', 'cloudflare-challenge') */
  challengeKind: string | null;
  /** Generic vendor matches retained for storage on profile.botProtection[] */
  vendors: string[];
}

interface PolicyInputs {
  platform: PlatformModule | null;
  profile: SiteTechnicalProfile | null | undefined;
  /** Wall-clock now for TTL evaluation. */
  now: number;
}

export function computeAcquisitionPolicy(input: PolicyInputs): AcquisitionPolicy {
  const platformPref = input.platform?.constraints.acquisitionPreference ?? 'auto';
  const allowNetworkFetch = input.platform?.constraints.allowNetworkFetch ?? true;
  const allowBackgroundTab = input.platform?.constraints.allowBackgroundTab ?? true;

  // Layer 1: explicit platform preference wins outright.
  if (platformPref !== 'auto') {
    return {
      preference: platformPref,
      source: 'platform',
      allowNetworkFetch,
      allowBackgroundTab,
    };
  }

  // Layer 2: learned per-domain TTL flags.
  if (input.profile) {
    const age = input.profile.technicalLastVerifiedAt
      ? input.now - input.profile.technicalLastVerifiedAt
      : Infinity;
    const fetchBlockedActive = input.profile.backgroundFetchBlocked && age < FETCH_BLOCKED_TTL_MS;
    const requiresJsActive = input.profile.requiresJsForPrice && age < REQUIRES_JS_TTL_MS;
    if (fetchBlockedActive || requiresJsActive) {
      return {
        preference: 'tab-first',
        source: 'learned',
        allowNetworkFetch,
        allowBackgroundTab,
      };
    }
  }

  // Layer 3: explicit network-fetch ban from platform constraints.
  if (!allowNetworkFetch) {
    return {
      preference: 'tab-first',
      source: 'platform',
      allowNetworkFetch,
      allowBackgroundTab,
    };
  }

  // Default: network-first with tab fallback (current behavior).
  return {
    preference: 'auto',
    source: 'default',
    allowNetworkFetch,
    allowBackgroundTab,
  };
}

interface BotSignalInputs {
  doc: Document;
  html: string;
  response: ResponseInfo;
  platform: PlatformModule | null;
}

export function detectBotSignals(input: BotSignalInputs): BotSignals {
  const { doc, html, response, platform } = input;
  const vendors: string[] = [];
  if (html.includes('datadome.co')) vendors.push('datadome');
  if (html.includes('_pxAppId')) vendors.push('perimeterx');
  // Only the pages Cloudflare serves instead of the site. `_cf_chl_opt` is on the challenge page,
  // `block_headline` on the block page. `cf-error-details` is also on the page of a store that is
  // down. Ordinary pages carry the `challenge-platform` script and the Turnstile form widget.
  if (
    response.headers?.['cf-mitigated'] === 'challenge' ||
    html.includes('_cf_chl_opt') ||
    html.includes('block_headline')
  )
    vendors.push('cloudflare-challenge');
  if (html.includes('_abck') || html.includes('ak_bmsc')) vendors.push('akamai');

  // Generic Cloudflare body string is a hard-challenge signal even when status=200.
  let isChallenge = vendors.includes('cloudflare-challenge');
  let challengeKind: string | null = isChallenge ? 'cloudflare-challenge' : null;

  // Per-platform challenge detection — platform module owns its own signatures.
  const platformSignal = platform?.detectChallenge?.(doc, html, response);
  if (platformSignal?.isChallenge) {
    isChallenge = true;
    challengeKind = platformSignal.kind;
    if (!vendors.includes(platformSignal.kind)) vendors.push(platformSignal.kind);
  }
  return { isChallenge, challengeKind, vendors };
}
