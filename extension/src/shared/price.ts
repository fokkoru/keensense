import type { StockStatus, TrackedProduct } from './types';
import { getRegistry } from './platforms';

const CURRENCY_SYMBOLS: [string, string][] = [
  ['C$', 'C$'],
  ['R$', 'R$'],
  ['HK$', 'HK$'],
  ['A$', 'A$'],
  ['NZ$', 'NZ$'],
  ['$', '$'],
  ['€', '€'],
  ['£', '£'],
  ['¥', '¥'],
  ['₽', '₽'],
  ['₹', '₹'],
  ['₩', '₩'],
  ['₺', '₺'],
  ['₴', '₴'],
];

export function parsePrice(text: string): number | null {
  if (!text) return null;

  // Remove currency symbols/letters, whitespace variants, and trim
  let cleaned = text.replace(/[^\d.,\s\u00a0]/g, '').trim();
  if (!cleaned) return null;

  // Normalize whitespace/non-breaking spaces used as thousand separators (1 234,56)
  cleaned = cleaned.replace(/[\s\u00a0]+/g, '');

  // Determine format:
  // "1,234.56" or "1.234,56" or "1234.56" or "1234,56"
  const lastComma = cleaned.lastIndexOf(',');
  const lastDot = cleaned.lastIndexOf('.');

  if (lastComma > lastDot) {
    // European: 1.234,56 → remove dots, replace comma with dot
    cleaned = cleaned.replace(/\./g, '').replace(',', '.');
  } else if (lastDot > lastComma) {
    // US/UK: 1,234.56 → remove commas
    cleaned = cleaned.replace(/,/g, '');
  } else {
    // Only one separator or none
    cleaned = cleaned.replace(/,/g, '.');
  }

  const num = parseFloat(cleaned);
  return isNaN(num) ? null : num;
}

/**
 * Returns the literal currency *symbol* found in price text (e.g. `'$'`, `'€'`).
 * For ISO 4217 code resolution (`'USD'`, `'EUR'`), use `inferIsoCurrency`.
 */
export function extractCurrency(text: string): string {
  for (const [symbol] of CURRENCY_SYMBOLS) {
    if (text.includes(symbol)) return symbol;
  }
  const match = text.match(/(?:USD|EUR|GBP|JPY|CAD|AUD|NZD|HKD|BRL|RUB|INR|KRW|TRY|UAH)/);
  if (match) return match[0];
  return '$';
}

const PREFIXED_SYMBOL_ISO: Array<[string, string]> = [
  ['R$', 'BRL'],
  ['C$', 'CAD'],
  ['A$', 'AUD'],
  ['NZ$', 'NZD'],
  ['HK$', 'HKD'],
  ['S$', 'SGD'],
];

const UNAMBIGUOUS_SYMBOL_ISO: Array<[string, string]> = [
  ['€', 'EUR'],
  ['£', 'GBP'],
  ['₹', 'INR'],
  ['₩', 'KRW'],
  ['₺', 'TRY'],
  ['₴', 'UAH'],
  ['₽', 'RUB'],
  ['₪', 'ILS'],
  ['₫', 'VND'],
  ['₱', 'PHP'],
  ['฿', 'THB'],
];

const DOLLAR_LOCALE_ISO: Record<string, string> = {
  'en-us': 'USD',
  'en-ca': 'CAD',
  'fr-ca': 'CAD',
  'en-au': 'AUD',
  'en-nz': 'NZD',
  'en-hk': 'HKD',
  'pt-br': 'BRL',
  'en-sg': 'SGD',
  'es-mx': 'MXN',
};

const YEN_LOCALE_ISO: Record<string, string> = {
  ja: 'JPY',
  zh: 'CNY',
};

const KR_LOCALE_ISO: Record<string, string> = {
  sv: 'SEK',
  no: 'NOK',
  nb: 'NOK',
  nn: 'NOK',
  da: 'DKK',
};

function readPageLocale(doc: Document | null): string | null {
  if (!doc) return null;
  const langAttr = doc.documentElement.getAttribute('lang');
  if (langAttr) return langAttr;
  const ogLocale = doc.querySelector('meta[property="og:locale"]')?.getAttribute('content');
  return ogLocale ?? null;
}

function normalizeLocale(locale: string): string {
  return locale.toLowerCase().replace(/_/g, '-');
}

/**
 * Infer ISO 4217 currency code from a price-text symbol plus page locale.
 *
 * Unambiguous symbols (€, £, ₹, etc.) return directly. Ambiguous ones
 * ($, ¥, kr) consult `html[lang]` / `og:locale` for disambiguation; fall back
 * to the most common interpretation ($→USD, ¥→JPY) when locale absent.
 *
 * Returns `null` when no symbol matched AND no locale signal could resolve.
 * Use this when an extractor returns `currency: null` — distinct from
 * `extractCurrency` which returns the literal symbol string for display.
 */
export function inferIsoCurrency(priceText: string, doc: Document | null): string | null {
  if (!priceText) return null;

  for (const [symbol, iso] of PREFIXED_SYMBOL_ISO) {
    if (priceText.includes(symbol)) return iso;
  }

  for (const [symbol, iso] of UNAMBIGUOUS_SYMBOL_ISO) {
    if (priceText.includes(symbol)) return iso;
  }

  const rawLocale = readPageLocale(doc);
  const locale = rawLocale ? normalizeLocale(rawLocale) : null;
  const localeLang = locale ? locale.split('-')[0] : null;

  if (priceText.includes('$')) {
    if (locale && DOLLAR_LOCALE_ISO[locale]) return DOLLAR_LOCALE_ISO[locale];
    return 'USD';
  }

  if (priceText.includes('¥')) {
    if (localeLang && YEN_LOCALE_ISO[localeLang]) return YEN_LOCALE_ISO[localeLang];
    return 'JPY';
  }

  if (/\bkr\b/i.test(priceText)) {
    if (localeLang && KR_LOCALE_ISO[localeLang]) return KR_LOCALE_ISO[localeLang];
    return null;
  }

  return null;
}

export function formatPrice(price: number, currency: string): string {
  return `${currency}${price.toFixed(2)}`;
}

export function formatPriceOrStatus(
  price: number | null,
  currency: string | null,
  stock?: StockStatus
): string {
  if (price !== null && currency !== null) {
    return formatPrice(price, currency);
  }
  if (stock === 'out_of_stock') return 'Out of Stock';
  if (stock === 'discontinued') return 'Discontinued';
  if (stock === 'back_order') return 'Back Order';
  return 'Awaiting price';
}

export function groupByDomain(prods: TrackedProduct[]): Map<string, TrackedProduct[]> {
  const groups = new Map<string, TrackedProduct[]>();
  for (const p of prods) {
    const d = extractDomain(p.url);
    const list = groups.get(d) ?? [];
    list.push(p);
    groups.set(d, list);
  }
  return groups;
}

export function getGroupCountry(products: TrackedProduct[]): string | null {
  const countries = new Set(products.map((p) => p.country).filter(Boolean));
  return countries.size === 1 ? [...countries][0]! : null;
}

export function extractDomain(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

const GLOBAL_TRACKING_PARAMS = [
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'ref',
  'ref_src',
  'gclid',
  'fbclid',
  'dclid',
  'msclkid',
  'zanpid',
  '_bta_tid',
  '_bta_c',
  'click_id',
  'aff_id',
  'spm',
  'scm',
  'algo_pvid',
  'algo_exp_id',
];

export function normalizeUrl(url: string): string {
  try {
    let u = new URL(url);
    u.hash = '';
    for (const p of GLOBAL_TRACKING_PARAMS) u.searchParams.delete(p);

    for (const platform of getRegistry()) {
      const canonical = platform.canonicalizeUrl?.(u);
      if (canonical) {
        u = canonical;
        break;
      }
    }

    let finalUrl = u.toString();
    if (finalUrl.endsWith('?')) finalUrl = finalUrl.slice(0, -1);
    return finalUrl;
  } catch {
    return url;
  }
}
