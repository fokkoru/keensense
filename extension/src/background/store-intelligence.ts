import type { StoreIntelligence } from '../shared/types';

export interface SignalFields {
  pageLocale?: string | null;
  ogLocale?: string | null;
  browserLanguage?: string | null;
  hreflangCount?: number;
  jsonLdFlags?: {
    hasProduct: boolean;
    hasPrice: boolean;
    hasCurrency: boolean;
    hasAvailability: boolean;
    hasOrganization: boolean;
  };
  listPrice?: string | null;
  hasCrossedOutPrice?: boolean;
  priceContainerHtml?: string | null;
}

export function resolveCountryFromSignals(
  signals: SignalFields,
  urlCountry: string | null
): string | null {
  // Priority: og:locale > html:lang > URL > navigator.language
  if (signals.ogLocale) {
    const region = parseLocaleRegion(signals.ogLocale);
    if (region) return region;
  }
  if (signals.pageLocale) {
    const region = parseLocaleRegion(signals.pageLocale);
    if (region) return region;
  }
  if (urlCountry) return urlCountry;
  if (signals.browserLanguage) {
    const region = parseLocaleRegion(signals.browserLanguage);
    if (region) return region;
  }
  return null;
}

function parseLocaleRegion(locale: string): string | null {
  const match = locale.match(/^[a-z]{2,3}[-_]([A-Z]{2})$/i);
  if (!match) return null;
  const region = match[1].toUpperCase();
  if (/^\d+$/.test(region)) return null;
  return region;
}

const COUNTRY_CURRENCY_MAP: Record<string, string> = {
  US: 'USD',
  CA: 'CAD',
  GB: 'GBP',
  AU: 'AUD',
  NZ: 'NZD',
  JP: 'JPY',
  KR: 'KRW',
  IN: 'INR',
  CN: 'CNY',
  HK: 'HKD',
  SG: 'SGD',
  TH: 'THB',
  PH: 'PHP',
  TW: 'TWD',
  VN: 'VND',
  ID: 'IDR',
  MY: 'MYR',
  BR: 'BRL',
  MX: 'MXN',
  AR: 'ARS',
  CL: 'CLP',
  CO: 'COP',
  PE: 'PEN',
  ZA: 'ZAR',
  IL: 'ILS',
  AE: 'AED',
  SA: 'SAR',
  EG: 'EGP',
  TR: 'TRY',
  RU: 'RUB',
  UA: 'UAH',
  PL: 'PLN',
  CZ: 'CZK',
  SE: 'SEK',
  NO: 'NOK',
  DK: 'DKK',
  HU: 'HUF',
  RO: 'RON',
  BG: 'BGN',
  HR: 'EUR',
  DE: 'EUR',
  FR: 'EUR',
  IT: 'EUR',
  ES: 'EUR',
  NL: 'EUR',
  BE: 'EUR',
  AT: 'EUR',
  IE: 'EUR',
  PT: 'EUR',
  FI: 'EUR',
  GR: 'EUR',
  SK: 'EUR',
  SI: 'EUR',
  LT: 'EUR',
  LV: 'EUR',
  EE: 'EUR',
  CH: 'CHF',
};

export function resolveCurrencyFromCountry(country: string | null): string | null {
  if (!country) return null;
  return COUNTRY_CURRENCY_MAP[country] ?? null;
}

export function assessJsonLdQuality(
  flags: SignalFields['jsonLdFlags'] | undefined
): StoreIntelligence['jsonLdQuality'] {
  if (!flags) return 'absent';
  if (!flags.hasProduct) return 'absent';
  if (flags.hasPrice && flags.hasCurrency && flags.hasAvailability) return 'full';
  if (flags.hasPrice || flags.hasCurrency) return 'partial';
  return 'mismatched';
}

export interface StoreAiResults {
  detectedLanguage?: string;
  languageConfidence?: number;
  storeType?: 'marketplace' | 'single_brand' | 'multi_brand' | null;
  listPriceSelector?: string | null;
  discountBadgeSelector?: string | null;
  priceFormat?: 'us' | 'eu' | 'auto';
}

export function mergeAiResults(
  intelligence: StoreIntelligence,
  aiResults: StoreAiResults | null
): StoreIntelligence {
  if (!aiResults) return intelligence;

  const merged = { ...intelligence };

  // Language detection can refine country
  if (aiResults.detectedLanguage && !merged.country) {
    const region = parseLocaleRegion(aiResults.detectedLanguage);
    if (region) merged.country = region;
  }

  if (aiResults.storeType) merged.storeType = aiResults.storeType;
  if (aiResults.listPriceSelector) merged.listPriceSelector = aiResults.listPriceSelector;
  if (aiResults.discountBadgeSelector)
    merged.discountBadgeSelector = aiResults.discountBadgeSelector;
  if (aiResults.priceFormat) merged.priceFormat = aiResults.priceFormat;

  merged.analysisSource = 'chrome_ai';
  return merged;
}

export function analyzeStoreTier1(
  signals: SignalFields,
  urlCountry: string | null,
  platform: string | null
): StoreIntelligence {
  const now = Date.now();

  const country = resolveCountryFromSignals(signals, urlCountry);

  // Resolve currency: structured data first, then country lookup
  let currency: string | null = null;
  if (signals.jsonLdFlags?.hasCurrency) {
    // Currency will be filled from the actual extraction result later
    currency = null;
  }
  if (!currency) {
    currency = resolveCurrencyFromCountry(country);
  }

  const jsonLdQuality = assessJsonLdQuality(signals.jsonLdFlags);

  // Store type heuristic: if JSON-LD has Organization, likely single_brand
  let storeType: StoreIntelligence['storeType'] = null;
  if (signals.jsonLdFlags?.hasOrganization) {
    storeType = 'single_brand';
  }

  const intelligence: StoreIntelligence = {
    currency,
    country,
    storeType,
    hasRegionalVariants: (signals.hreflangCount ?? 0) > 0,
    businessAnalyzedAt: now,
    jsonLdQuality,
    structuredDataHasPrice: signals.jsonLdFlags?.hasPrice ?? false,
    structuredDataHasCurrency: signals.jsonLdFlags?.hasCurrency ?? false,
    structuredDataHasAvailability: signals.jsonLdFlags?.hasAvailability ?? false,
    hasListPrice: !!signals.listPrice || !!signals.hasCrossedOutPrice,
    listPriceSelector: null,
    discountBadgeSelector: null,
    priceContainerSelector: null,
    priceFormat: 'auto',
    operationalAnalyzedAt: now,
    methodSuccessRates: {} as StoreIntelligence['methodSuccessRates'],
    platformConfidence: platform ? 80 : 0,
    analysisSource: 'heuristic',
  };

  return intelligence;
}
