import type { ExtractionMethod, StockStatus, VariantAction } from '../types';

export interface VariantPriceResult {
  price: number | null;
  currency: string | null;
  availability?: StockStatus;
  listPrice: string | null;
}

export interface DetectedVariant {
  variantId: string | null;
  attributes: Record<string, string>;
  actions: VariantAction[];
  /**
   * null  = unknown / no signal
   * true  = currently-selected variant is available (known good)
   * false = currently-selected variant is OOS via high-confidence marker
   */
  selectedVariantAvailable: boolean | null;
}

export interface SiteCharacteristics {
  /** When true, the platform reliably emits structured price data; site-profiler skips JS-required inference. */
  hasStructuredPriceData: boolean;
}

export type AcquisitionPreference = 'auto' | 'tab-first' | 'network-first';

export interface PlatformConstraints {
  /** false = never attempt HTTP fetch for this platform, only on-page extraction */
  allowNetworkFetch: boolean;
  /** false = never open background tabs, only extract from tabs user already opened */
  allowBackgroundTab: boolean;
  /** Preferred acquisition strategy. 'auto' lets the policy reducer decide. */
  acquisitionPreference: AcquisitionPreference;
}

export interface ChallengeSignal {
  /** Free-form vendor/kind tag — e.g. 'robot-check', 'cloudflare-challenge' */
  kind: string;
  /** Whether the response/HTML *is* a challenge (vs. just contains tokens). Routing reads this. */
  isChallenge: boolean;
}

export interface ResponseInfo {
  status?: number;
  headers?: Record<string, string>;
  finalUrl?: string;
}

export interface PlatformModule {
  /** Opaque platform identifier persisted to storage. */
  id: string;
  /** Human-readable name. */
  displayName: string;
  /** Identification predicate over the page DOM/HTML/URL. */
  detect(doc: Document, html: string, url: URL): boolean;
  constraints: PlatformConstraints;
  preferredExtractionMethod?: ExtractionMethod;
  siteCharacteristics?: SiteCharacteristics;
  detectVariantState?(doc: Document, url: URL, ctx?: { knownAxes?: string[] }): DetectedVariant;
  extractVariantPrice?(
    doc: Document,
    html: string,
    variantId: string | undefined,
    variantAttributes: Record<string, string> | undefined
  ): VariantPriceResult | null;
  /** Walks the DOM/url for a stable parent-product identifier (e.g. hosted-storefront product.id). */
  readProductId?(doc: Document, url: URL): string | undefined;
  /**
   * Doc-free URL canonicalization (used by `normalizeUrl` for storage identity).
   * Return `null` when the platform cannot identify the URL by hostname alone.
   */
  canonicalizeUrl?(url: URL): URL | null;
  /** Per-platform anti-bot/challenge detector. Augments the generic vendor matcher. */
  detectChallenge?(doc: Document, html: string, response?: ResponseInfo): ChallengeSignal | null;
}
