export type CountrySource =
  | 'cctld'
  | 'path_prefix'
  | 'subdomain_allowlist'
  | 'og_locale'
  | 'html_lang'
  | 'address_country'
  | 'currency';

export type CountryConfidence = 'high' | 'medium' | 'low';

export interface CountryDetection {
  country: string | null;
  source: CountrySource | null;
  confidence: CountryConfidence | 'none';
}

/**
 * Detect country from URL only (no DOM needed).
 * Use at tracking time and for migration backfill.
 */
export function detectCountryFromUrl(url: string): CountryDetection {
  try {
    const u = new URL(url);
    const hostname = u.hostname.replace(/^www\./, '');

    const ccTldCountry = detectFromCcTld(hostname);
    if (ccTldCountry) {
      return { country: ccTldCountry, source: 'cctld', confidence: 'high' };
    }

    const pathCountry = detectFromPathPrefix(u.pathname);
    if (pathCountry) {
      return { country: pathCountry, source: 'path_prefix', confidence: 'high' };
    }

    const subCountry = detectFromSubdomain(hostname);
    if (subCountry) {
      return { country: subCountry, source: 'subdomain_allowlist', confidence: 'medium' };
    }

    return { country: null, source: null, confidence: 'none' };
  } catch {
    return { country: null, source: null, confidence: 'none' };
  }
}

/**
 * Detect country from page signals (requires DOM).
 * Use during extraction pipeline.
 */
export function detectCountryFromPage(
  doc: Document,
  currency?: string | null,
  addressCountry?: string | null
): CountryDetection {
  const ogLocale = doc.querySelector('meta[property="og:locale"]')?.getAttribute('content');
  if (ogLocale) {
    const region = parseLocaleRegion(ogLocale);
    if (region) {
      return { country: region, source: 'og_locale', confidence: 'medium' };
    }
  }

  const htmlLang = doc.documentElement.getAttribute('lang');
  if (htmlLang) {
    const region = parseLocaleRegion(htmlLang);
    if (region) {
      return { country: region, source: 'html_lang', confidence: 'low' };
    }
  }

  if (addressCountry && /^[A-Z]{2}$/.test(addressCountry)) {
    return { country: addressCountry, source: 'address_country', confidence: 'medium' };
  }

  if (currency) {
    const currCountry = CURRENCY_COUNTRY_MAP[currency];
    if (currCountry) {
      return { country: currCountry, source: 'currency', confidence: 'low' };
    }
  }

  return { country: null, source: null, confidence: 'none' };
}

/**
 * Full detection: URL signals first, then page signals.
 */
export function detectCountry(
  url: string,
  doc?: Document,
  currency?: string | null,
  addressCountry?: string | null
): CountryDetection {
  const urlResult = detectCountryFromUrl(url);
  if (urlResult.country) return urlResult;

  if (doc) {
    return detectCountryFromPage(doc, currency, addressCountry);
  }

  return { country: null, source: null, confidence: 'none' };
}

/**
 * Returns true if the new detection should replace the stored country.
 * Only upgrades: once a product has a stored country, never overwrite.
 */
export function shouldUpdateCountry(
  stored: string | undefined,
  newDetection: CountryDetection
): boolean {
  if (!newDetection.country) return false;
  if (!stored) return true;
  return false;
}

// --- Internal helpers ---

function parseLocaleRegion(locale: string): string | null {
  const match = locale.match(/^[a-z]{2,3}[-_]([A-Z]{2})$/i);
  if (!match) return null;
  const region = match[1].toUpperCase();
  if (/^\d+$/.test(region)) return null;
  return region;
}

function detectFromCcTld(hostname: string): string | null {
  for (const [suffix, country] of SECOND_LEVEL_CCTLD_MAP) {
    if (hostname.endsWith(suffix)) return country;
  }
  const parts = hostname.split('.');
  const tld = parts[parts.length - 1];
  return CCTLD_MAP[tld] ?? null;
}

function detectFromPathPrefix(pathname: string): string | null {
  const langCountry = pathname.match(/^\/[a-z]{2}[-_]([a-z]{2})\//i);
  if (langCountry) {
    const code = langCountry[1].toUpperCase();
    if (ISO_COUNTRIES.has(code)) return code;
  }

  const twoSeg = pathname.match(/^\/([a-z]{2})\/[a-z]{2}\//);
  if (twoSeg) {
    const code = twoSeg[1].toUpperCase();
    if (ISO_COUNTRIES.has(code)) return code;
  }

  return null;
}

function detectFromSubdomain(hostname: string): string | null {
  for (const [baseDomain, subMap] of Object.entries(SUBDOMAIN_COUNTRY_RULES)) {
    if (hostname.endsWith(baseDomain)) {
      const prefix = hostname.slice(0, -(baseDomain.length + 1));
      return subMap[prefix] ?? null;
    }
  }
  return null;
}

// --- Static data ---

const CCTLD_MAP: Record<string, string> = {
  de: 'DE',
  fr: 'FR',
  it: 'IT',
  es: 'ES',
  nl: 'NL',
  be: 'BE',
  at: 'AT',
  ch: 'CH',
  pl: 'PL',
  se: 'SE',
  dk: 'DK',
  fi: 'FI',
  no: 'NO',
  pt: 'PT',
  ie: 'IE',
  cz: 'CZ',
  ro: 'RO',
  hu: 'HU',
  gr: 'GR',
  bg: 'BG',
  hr: 'HR',
  sk: 'SK',
  si: 'SI',
  lt: 'LT',
  lv: 'LV',
  ee: 'EE',
  ca: 'CA',
  mx: 'MX',
  cl: 'CL',
  ar: 'AR',
  pe: 'PE',
  jp: 'JP',
  kr: 'KR',
  in: 'IN',
  sg: 'SG',
  th: 'TH',
  ph: 'PH',
  tw: 'TW',
  vn: 'VN',
  id: 'ID',
  my: 'MY',
  ae: 'AE',
  sa: 'SA',
  eg: 'EG',
  za: 'ZA',
  il: 'IL',
  ru: 'RU',
  ua: 'UA',
  tr: 'TR',
  au: 'AU',
  nz: 'NZ',
};

const SECOND_LEVEL_CCTLD_MAP: [string, string][] = [
  ['.co.uk', 'GB'],
  ['.co.jp', 'JP'],
  ['.co.nz', 'NZ'],
  ['.co.za', 'ZA'],
  ['.co.in', 'IN'],
  ['.co.kr', 'KR'],
  ['.co.th', 'TH'],
  ['.co.il', 'IL'],
  ['.co.id', 'ID'],
  ['.com.au', 'AU'],
  ['.com.br', 'BR'],
  ['.com.mx', 'MX'],
  ['.com.tr', 'TR'],
  ['.com.ar', 'AR'],
  ['.com.sg', 'SG'],
  ['.com.hk', 'HK'],
  ['.com.my', 'MY'],
  ['.com.co', 'CO'],
  ['.com.pe', 'PE'],
  ['.com.be', 'BE'],
  ['.org.uk', 'GB'],
  ['.net.au', 'AU'],
];

const CURRENCY_COUNTRY_MAP: Record<string, string> = {
  GBP: 'GB',
  '£': 'GB',
  JPY: 'JP',
  '¥': 'JP',
  CAD: 'CA',
  C$: 'CA',
  AUD: 'AU',
  A$: 'AU',
  NZD: 'NZ',
  NZ$: 'NZ',
  BRL: 'BR',
  R$: 'BR',
  INR: 'IN',
  '₹': 'IN',
  KRW: 'KR',
  '₩': 'KR',
  TRY: 'TR',
  '₺': 'TR',
  UAH: 'UA',
  '₴': 'UA',
  RUB: 'RU',
  '₽': 'RU',
  HKD: 'HK',
  HK$: 'HK',
  PLN: 'PL',
  CZK: 'CZ',
  SEK: 'SE',
  NOK: 'NO',
  DKK: 'DK',
  HUF: 'HU',
  RON: 'RO',
  BGN: 'BG',
  HRK: 'HR',
  THB: 'TH',
  MXN: 'MX',
  ARS: 'AR',
  CLP: 'CL',
  PEN: 'PE',
  COP: 'CO',
  ZAR: 'ZA',
  ILS: 'IL',
  AED: 'AE',
  SAR: 'SA',
  EGP: 'EG',
  TWD: 'TW',
  VND: 'VN',
  IDR: 'ID',
  MYR: 'MY',
  PHP: 'PH',
  SGD: 'SG',
};

const SUBDOMAIN_COUNTRY_RULES: Record<string, Record<string, string>> = {
  'aliexpress.com': {
    ru: 'RU',
    es: 'ES',
    fr: 'FR',
    pt: 'BR',
    de: 'DE',
    it: 'IT',
    nl: 'NL',
    pl: 'PL',
    ja: 'JP',
    ko: 'KR',
    he: 'IL',
    ar: 'SA',
    tr: 'TR',
    th: 'TH',
    vi: 'VN',
  },
};

const ISO_COUNTRIES = new Set([
  'US',
  'CA',
  'MX',
  'BR',
  'AR',
  'CL',
  'CO',
  'PE',
  'GB',
  'DE',
  'FR',
  'IT',
  'ES',
  'NL',
  'BE',
  'AT',
  'CH',
  'PL',
  'SE',
  'DK',
  'FI',
  'NO',
  'PT',
  'IE',
  'CZ',
  'RO',
  'HU',
  'GR',
  'BG',
  'HR',
  'SK',
  'SI',
  'LT',
  'LV',
  'EE',
  'JP',
  'KR',
  'IN',
  'CN',
  'SG',
  'TH',
  'PH',
  'TW',
  'VN',
  'ID',
  'MY',
  'HK',
  'AU',
  'NZ',
  'AE',
  'SA',
  'EG',
  'ZA',
  'IL',
  'RU',
  'UA',
  'TR',
]);
