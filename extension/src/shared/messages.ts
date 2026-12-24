import type {
  ExtractionMethod,
  ExtractionAttempt,
  ExtractionRecipe,
  ProductEnrichment,
  ProductMeta,
  SiteTechnicalProfile,
} from './types';
import type { TrackedVariantStatus } from './extraction';
import type { ProductObservation } from './observation';

export const MSG = {
  PICK_ELEMENT: 'PICK_ELEMENT',
  REPICK_ELEMENT: 'REPICK_ELEMENT',
  ELEMENT_SELECTED: 'ELEMENT_SELECTED',
  SCRAPE_PRICE: 'SCRAPE_PRICE',
  FORCE_CHECK: 'FORCE_CHECK',
  FORCE_CHECK_ONE: 'FORCE_CHECK_ONE',
  ENRICH_PRODUCT: 'ENRICH_PRODUCT',
  TRACK_AVAILABILITY: 'TRACK_AVAILABILITY',
  ANALYZE_STORE: 'ANALYZE_STORE',
  ANALYZE_STORE_RESULT: 'ANALYZE_STORE_RESULT',
  REANALYZE_STORE: 'REANALYZE_STORE',
  BADGE_CLEAR: 'BADGE_CLEAR',
  DETECT_ON_CURRENT_TAB: 'DETECT_ON_CURRENT_TAB',
  PROBE_RESULT: 'PROBE_RESULT',
  RESUME_PERMITTED: 'RESUME_PERMITTED',
  LLM_STORAGE: 'LLM_STORAGE',
} as const;

/** The alarm that the background sets. The popup reads when it goes off next. */
export const PRICE_CHECK_ALARM = 'keensense-price-check';

export interface PickElementMsg {
  type: typeof MSG.PICK_ELEMENT;
}

export interface RepickElementMsg {
  type: typeof MSG.REPICK_ELEMENT;
}

export interface BadgeClearMsg {
  type: typeof MSG.BADGE_CLEAR;
}

export interface ElementSelectedMsg {
  type: typeof MSG.ELEMENT_SELECTED;
  observation: ProductObservation;
}

export interface ElementSelectedResponse {
  ok: boolean;
  reason: 'created' | 'updated' | 'already_tracked' | 'invalid_price';
  isPaused?: boolean;
  /** The product is saved, but the browser gives no access to the shop, so checks cannot run. */
  isBlocked?: boolean;
}

export interface ScrapePriceMsg {
  type: typeof MSG.SCRAPE_PRICE;
  url: string;
  html?: string;
  extractionMethod: ExtractionMethod;
  selector?: string;
  recipe?: ExtractionRecipe;
  allowLlmRegeneration?: boolean;
  preferredMethod?: ExtractionMethod;
  variantId?: string;
  variantAttributes?: Record<string, string>;
  availabilitySelector?: string;
  domainRecipe?: ExtractionRecipe;
}

export interface ScrapePriceResponse {
  price: string | null;
  currency: string | null;
  extractionMethod: ExtractionMethod | null;
  attempts: ExtractionAttempt[];
  error: string | null;
  newRecipe?: ExtractionRecipe;
  meta?: ProductMeta;
  availability?: string | null;
  listPrice?: string | null;
  technicalProfile?: SiteTechnicalProfile;
  country?: string | null;
  httpStatus?: number;
  htmlSnippet?: string;
  html?: string;
  variantAttributes?: Record<string, string>;
  /** When set, a price found by other means may belong to another variant. */
  trackedVariant?: TrackedVariantStatus;
}

export interface ForceCheckMsg {
  type: typeof MSG.FORCE_CHECK;
}

export interface ForceCheckOneMsg {
  type: typeof MSG.FORCE_CHECK_ONE;
  productId: string;
}

/** The offscreen document has no `chrome.storage`: it asks the service worker. */
export type LlmStorageMsg = { type: typeof MSG.LLM_STORAGE } & (
  { call: 'getLlmSettings' | 'getLlmTokensUsed' } | { call: 'recordLlmTokens'; tokens: number }
);

export interface EnrichProductMsg {
  type: typeof MSG.ENRICH_PRODUCT;
  url: string;
  html?: string;
}

export interface EnrichProductResponse {
  enrichment: ProductEnrichment | null;
  error: string | null;
}

export interface TrackAvailabilityMsg {
  type: typeof MSG.TRACK_AVAILABILITY;
  observation: ProductObservation;
}

export interface TrackAvailabilityResponse {
  ok: boolean;
  reason: 'created' | 'already_tracked';
  isBlocked?: boolean;
}

export interface AnalyzeStoreMsg {
  type: typeof MSG.ANALYZE_STORE;
  domain: string;
  html: string;
  signals: {
    pageLocale?: string;
    ogLocale?: string;
    browserLanguage?: string;
    hreflangCount?: number;
    jsonLdFlags?: {
      hasProduct: boolean;
      hasPrice: boolean;
      hasCurrency: boolean;
      hasAvailability: boolean;
      hasOrganization: boolean;
    };
    priceContainerHtml?: string;
  };
}

export interface AnalyzeStoreResultMsg {
  type: typeof MSG.ANALYZE_STORE_RESULT;
  domain: string;
  aiResults: {
    detectedLanguage?: string;
    languageConfidence?: number;
    storeType?: 'marketplace' | 'single_brand' | 'multi_brand' | null;
    listPriceSelector?: string | null;
    discountBadgeSelector?: string | null;
    priceFormat?: 'us' | 'eu' | 'auto';
  } | null;
  error?: string;
}

export interface ReanalyzeStoreMsg {
  type: typeof MSG.REANALYZE_STORE;
  domain: string;
}

export interface DetectedProduct {
  observation: ProductObservation;
}

export interface DetectOnCurrentTabMsg {
  type: typeof MSG.DETECT_ON_CURRENT_TAB;
}

export interface DetectOnCurrentTabResponse {
  ok: boolean;
  products: DetectedProduct[];
  host: string;
  url: string;
  error?: 'not_scriptable' | 'probe_timeout' | 'probe_failed';
}

export interface ProbeResultMsg {
  type: typeof MSG.PROBE_RESULT;
  payload: DetectOnCurrentTabResponse;
}

// Sent by a grant affordance after chrome.permissions.request resolves true, so a
// freshly-granted (or already-granted) origin resumes immediately. permissions.onAdded
// covers out-of-band grants but does NOT fire when the origin was already granted.
export interface ResumePermittedMsg {
  type: typeof MSG.RESUME_PERMITTED;
}

export type Message =
  | PickElementMsg
  | RepickElementMsg
  | ElementSelectedMsg
  | ScrapePriceMsg
  | ForceCheckMsg
  | ForceCheckOneMsg
  | EnrichProductMsg
  | TrackAvailabilityMsg
  | AnalyzeStoreMsg
  | AnalyzeStoreResultMsg
  | ReanalyzeStoreMsg
  | BadgeClearMsg
  | DetectOnCurrentTabMsg
  | ProbeResultMsg
  | ResumePermittedMsg
  | LlmStorageMsg;
