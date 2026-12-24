export const PERMISSION_REQUIRED_ERROR = 'permission_required' as const;

export type ExtractionMethod =
  | 'dom_selector'
  | 'schema_jsonld'
  | 'open_graph'
  | 'microdata'
  | 'recipe'
  | 'llm'
  | 'platform_data'
  | 'availability_selector';

export type AcquisitionLayer = 'existing_tab' | 'network' | 'background_tab';

export type StockStatus = 'in_stock' | 'out_of_stock' | 'back_order' | 'discontinued' | 'unknown';

export interface StockEntry {
  status: StockStatus;
  timestamp: number;
}

export type VariantAction =
  | { type: 'select'; selector: string; value: string }
  | { type: 'click'; selector: string }
  | { type: 'wait'; selector: string; timeout?: number }
  | { type: 'waitForMutation'; selector: string; timeout?: number };

export interface VariantSelector {
  actions: VariantAction[];
}

export interface TrackedProduct {
  id: string;
  url: string;
  title: string;
  selector?: string;
  extractionMethod: ExtractionMethod | null;
  originalPrice: number | null;
  currentPrice: number | null;
  currency: string | null;
  priceHistory: PriceEntry[];
  createdAt: number;
  lastCheckedAt: number;
  consecutiveErrors: number;
  consecutiveDowngrades: number;
  status: 'active' | 'degraded' | 'error';
  pausedReason?: 'user' | 'page_not_found' | 'stock_discontinued';
  errorMessage?: string;
  lastRegenAttemptAt?: number;
  currentStock?: StockStatus;
  stockHistory?: StockEntry[];
  lastStockChangedAt?: number | null;
  trackingMode?: 'price' | 'availability';
  availabilitySelector?: string;
  variantId?: string;
  variantAttributes?: Record<string, string>;
  variantSelector?: VariantSelector;
  /** Why the last check found no price for the tracked variant: `currentPrice` is older. */
  priceMissingReason?: 'not_listed' | 'unresolved';
  /** The last check needed a background tab, but the run had opened as many as it may. */
  isTabCheckDeferred?: boolean;
  /** Groups variants of the same product (platform product.id, JSON-LD productGroupID, or URL+name fallback). */
  variantFamilyId?: string;
  country?: string; // ISO 3166-1 alpha-2 (e.g., "US", "DE", "JP")
  recipeSuccessfulCheckRuns?: number;
  targetPrice?: number;
}

export interface PricedProduct extends TrackedProduct {
  originalPrice: number;
  currentPrice: number;
  currency: string;
  extractionMethod: ExtractionMethod;
}

export function hasKnownPrice(product: TrackedProduct): product is PricedProduct {
  return product.currentPrice !== null && product.originalPrice !== null;
}

export interface PriceEntry {
  price: number;
  timestamp: number;
}

export type TriggeredBy = 'alarm' | 'manual_one' | 'manual_all';

export interface ExtractionAttempt {
  method: ExtractionMethod;
  success: boolean;
  rawData: string | null;
  price: string | null;
  currency: string | null;
  error: string | null;
  durationMs?: number;
  llmModel?: string;
  llmTokens?: { input: number; output: number };
  availability?: string | null;
  confidence?: number;
}

export type CheckLogStatus = 'started' | 'completed' | 'failed' | 'crashed';

export type CheckLogError =
  | 'no_price_found'
  | 'captcha_blocked'
  | 'fetch_failed'
  | 'all_layers_exhausted'
  | 'http_404'
  | 'http_410'
  | 'permission_required';

export interface CheckLogEntry {
  id: string;
  productId: string;
  timestamp: number;
  acquisitionLayer: AcquisitionLayer;
  attempts: ExtractionAttempt[];
  resultPrice: number | null;
  resultCurrency: string | null;
  resultMethod: ExtractionMethod | null;
  error: CheckLogError | null;
  errorDetail?: string;
  durationMs?: number;
  triggeredBy?: TriggeredBy;
  checkStatus?: CheckLogStatus;
  httpStatus?: number;
  technicalProfile?: {
    platform: string | null;
    framework: string | null;
    botProtection: string[];
    backgroundFetchBlocked: boolean;
  };
  layersAttempted?: AcquisitionLayer[];
  htmlSnippet?: string;
}

export interface PendingTabCheck {
  productId: string;
  url: string;
  tabId?: number;
  startedAt: number;
  deadlineAt: number;
}

export interface ActiveCheckEntry {
  id: string;
  productId: string;
  timestamp: number;
  acquisitionLayer: AcquisitionLayer;
  triggeredBy?: TriggeredBy;
}

export interface ExtensionSettings {
  checkIntervalMin: number;
  priceDropThresholdPct: number;
  enableNotifications: boolean;
  enableStockNotifications?: boolean;
  notifyOnOutOfStock?: boolean;
  enableDiscountNotifications?: boolean;
  tabScrapeBudget?: 'conservative' | 'balanced' | 'aggressive';
  theme?: 'auto' | 'light' | 'dark';
  historyRetentionDays?: number;
  quietHoursEnabled?: boolean;
  quietHoursStart?: string;
  quietHoursEnd?: string;
  backInStockNotifications?: boolean;
}

// --- Extraction Recipe Types ---

export type Step =
  | { op: 'select'; css: string; fallback?: string[] }
  | { op: 'selectAll'; css: string }
  | { op: 'filterText'; includes: string }
  | { op: 'readText' }
  | { op: 'readAttr'; name: string }
  | { op: 'readData'; name: string }
  | { op: 'readScriptJson'; path: string }
  | { op: 'trim' }
  | { op: 'replace'; search: string; with: string }
  | { op: 'extractNumber'; format?: 'us' | 'eu' | 'auto' }
  | { op: 'extractCurrency' }
  | { op: 'stripNonNumeric' }
  | { op: 'first' }
  | { op: 'last' }
  | { op: 'index'; value: number }
  | { op: 'join'; separator: string };

export interface FieldRecipe {
  steps: Step[];
  optional?: boolean;
}

export interface ExtractionRecipe {
  version: 1;
  fields: {
    currentPrice: FieldRecipe;
    currency?: FieldRecipe;
    listPrice?: FieldRecipe;
    discountPercent?: FieldRecipe;
    sku?: FieldRecipe;
    title?: FieldRecipe;
    availability?: FieldRecipe;
  };
}

// --- Product Enrichment Types ---

export interface ProductVariant {
  label: string;
  value: string;
  type?: string;
}

export interface ProductEnrichment {
  sku?: string;
  normalizedTitle?: string;
  description?: string;
  category?: string;
  listPrice?: number;
  discountPercent?: number;
  currency?: string;
  country?: string;
  storeType?: string;
  availability?: string;
  variants?: ProductVariant[];
  enrichedAt: number;
}

// --- Product Metadata ---

export interface ProductMeta {
  imageUrl?: string;
  brand?: string;
  availability?: string;
  listPrice?: string;
  variantAvailability?: Record<string, string>;
  rating?: { value: number; count: number };
  categoryPath?: string[];
  siteName?: string;
  description?: string;
  addressCountry?: string;
  organization?: {
    name?: string;
    logoUrl?: string;
    address?: string;
    telephone?: string;
    email?: string;
    socialProfiles?: string[];
    vatId?: string;
    foundingDate?: string;
    returnPolicy?: {
      days?: number;
      freeReturn?: boolean;
      method?: string;
      refundType?: string;
    };
  };
}

export interface SiteTechnicalProfile {
  platform: string | null;
  framework: 'nextjs' | 'nuxt' | 'react' | 'vue' | 'angular' | null;
  requiresJsForPrice: boolean;
  priceAppearanceDelayMs: number;
  cdn: 'cloudflare' | 'akamai' | 'fastly' | 'cloudfront' | null;
  botProtection: string[];
  backgroundFetchBlocked: boolean;
  preferredExtractionMethod: ExtractionMethod | null;
  technicalLastVerifiedAt: number;
  extractionSuccessCount: number;
  extractionFailureCount: number;
}

export interface StoreIntelligence {
  // Business classification — 90-day TTL (re-analyze after 90 days from businessAnalyzedAt)
  currency: string | null;
  country: string | null;
  storeType: 'marketplace' | 'single_brand' | 'multi_brand' | null;
  hasRegionalVariants: boolean;
  businessAnalyzedAt: number;

  // Operational signals — 30-day TTL (re-analyze after 30 days from operationalAnalyzedAt)
  jsonLdQuality: 'full' | 'partial' | 'absent' | 'mismatched' | null;
  structuredDataHasPrice: boolean;
  structuredDataHasCurrency: boolean;
  structuredDataHasAvailability: boolean;
  hasListPrice: boolean;
  listPriceSelector: string | null;
  discountBadgeSelector: string | null;
  priceContainerSelector: string | null;
  priceFormat: 'us' | 'eu' | 'auto';
  jsVariantDynamic?: boolean;
  operationalAnalyzedAt: number;

  // Extraction intelligence — event-driven, no fixed TTL
  methodSuccessRates: Partial<
    Record<ExtractionMethod, { results: boolean[]; success: number; total: number }>
  >;
  platformConfidence: number;

  // Meta
  analysisSource: 'heuristic' | 'chrome_ai' | 'cloud_llm';
}

export interface StoreAnalysisPending {
  startedAt: number;
  productUrl: string;
  triggeredBy: 'tracking' | 'check' | 'recovery';
  retryCount: number;
}

export interface StoreProfile {
  domain: string;
  name?: string;
  logoUrl?: string;
  returnPolicy?: {
    days?: number;
    freeReturn?: boolean;
    method?: string;
    refundType?: string;
  };
  contactInfo?: {
    address?: string;
    telephone?: string;
    email?: string;
  };
  socialProfiles: string[];
  hasBusinessId: boolean;
  lastUpdatedAt: number;
  technical?: SiteTechnicalProfile;
  intelligence?: StoreIntelligence;
  domainRecipe?: ExtractionRecipe;
  domainRecipeConfidence?: number;
  domainRecipeFailureCount?: number;
  notes?: string;
}

export interface PriceIntelligence {
  averagePrice: number;
  lowestPrice: number;
  lowestPriceDate: number;
  highestPrice: number;
  highestPriceDate: number;
  currentVsAvgPct: number;
  priceChanges30d: number;
  volatilityPct: number;
  daysSinceLastChange: number;
  trendDirection: 'up' | 'down' | 'stable';
  daysAtCurrentPrice: number;
  flags: PriceFlag[];
}

export interface PriceFlag {
  type:
    | 'fake_was_price'
    | 'perpetual_discount'
    | 'dynamic_pricing'
    | 'pre_sale_inflation'
    | 'near_historic_low'
    | 'below_average'
    | 'above_average';
  message: string;
  severity: 'info' | 'warning' | 'alert';
}

// --- LLM Settings ---

export interface LlmSettings {
  llmEnabled: boolean;
  provider: 'openai';
  apiKey: string;
  model: string;
  chromeAiEnabled: boolean;
  monthlyTokenLimit?: number;
}

/** Tokens of cloud LLM answers, input and output, in one month ("2026-12"). */
export interface LlmTokenUsage {
  month: string;
  tokens: number;
}

// --- Product Lists ---
export interface ProductList {
  id: string; // uuid
  name: string; // e.g. "Tech I Want"
  icon?: string; // emoji or svg name
  color?: string; // hex for UI labeling
  note?: string; // short description shown under title on card + in detail
  productIds: string[]; // references TrackedProduct.id
  createdAt: number;
  updatedAt: number;
}

export interface CatalogSnapshot {
  products: TrackedProduct[];
  productLists: ProductList[];
  enrichments: Record<string, ProductEnrichment>;
  productMetas: Record<string, ProductMeta>;
  storeProfiles: Record<string, StoreProfile>;
  llmSettings: LlmSettings;
  storeAnalysisPending: Record<string, StoreAnalysisPending>;
  activeChecks: Record<string, ActiveCheckEntry>;
  settings: ExtensionSettings;
  recipes: Record<string, ExtractionRecipe>;
  pendingTabChecks: PendingTabCheck[];
  llmTokenUsage: LlmTokenUsage | null;
}

export interface StorageData {
  schemaVersion?: number;
  products: TrackedProduct[];
  productLists?: ProductList[];
  recipes?: Record<string, ExtractionRecipe>;
  enrichment?: Record<string, ProductEnrichment>;
  productMeta?: Record<string, ProductMeta>;
  settings?: ExtensionSettings;
  llmSettings?: LlmSettings;
  storeProfiles?: Record<string, StoreProfile>;
  storeAnalysisPending?: Record<string, StoreAnalysisPending>;
  activeChecks?: Record<string, ActiveCheckEntry>;
  pendingTabChecks?: PendingTabCheck[];
  llmTokenUsage?: LlmTokenUsage;
}
