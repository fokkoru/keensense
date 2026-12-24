import type { ProductObservation } from './observation';
import type { StockStatus, TrackedProduct } from './types';
import { getRegistry } from './platforms';

const CURRENCY_SYMBOLS: [string, string][] = [
  // Before 'A$', which 'CA$' contains.
  ['CA$', 'C$'],
  ['AU$', 'A$'],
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

export interface MoneyContext {
  isoCurrency?: string | null; // 'KWD', 'USD' … drives decimal-place rules
  priceFormat?: 'us' | 'eu' | 'auto'; // per-domain hint from StoreIntelligence
  country?: string | null;
}

export interface ParsedMoney {
  amount: number | null;
  currency: string | null; // ISO if resolvable, else null
}

// KWD/BHD/OMR/TND/JOD/IQD/LYD use 3 decimal places — invert the "3 digits = grouping" rule.
const THREE_DECIMAL_CURRENCIES = new Set(['KWD', 'BHD', 'OMR', 'TND', 'JOD', 'IQD', 'LYD']);

/** Text that `parseMoney` reads back. It takes "18.327" for thousands in most currencies. */
export function amountToText(amount: number, currency: string | null): string {
  return amount.toFixed(currency && THREE_DECIMAL_CURRENCIES.has(currency) ? 3 : 2);
}

/**
 * Parse a money string into an amount plus best-effort ISO currency, threading
 * caller context (per-domain price format, observed currency) to disambiguate
 * single-separator values the context-free heuristic cannot resolve on its own.
 */
export function parseMoney(text: string, context: MoneyContext = {}): ParsedMoney {
  // isoCurrency must be a real ISO code. Callers (orchestrator tab path, initial-add) may hand
  // us a bare symbol ('$'); a symbol must NOT drive the decimal-place rule, so ignore anything
  // that is not a 3-letter ISO code and fall back to inference. This single guard protects every
  // caller, present and future.
  const ctxIso =
    context.isoCurrency && /^[A-Z]{3}$/.test(context.isoCurrency) ? context.isoCurrency : null;
  const currency = ctxIso ?? inferIsoCurrency(text, null);

  if (!text) return { amount: null, currency };

  // Remove currency symbols/letters, whitespace variants, and trim
  let cleaned = text.replace(/[^\d.,\s\u00a0]/g, '').trim();
  if (!cleaned) return { amount: null, currency };

  // Normalize whitespace/non-breaking spaces used as thousand separators (1 234,56)
  cleaned = cleaned.replace(/[\s\u00a0]+/g, '');

  const commaCount = (cleaned.match(/,/g) || []).length;
  const dotCount = (cleaned.match(/\./g) || []).length;

  if (commaCount > 0 && dotCount > 0) {
    // Both present → rightmost separator is the decimal.
    if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
      cleaned = cleaned.replace(/\./g, '').replace(',', '.'); // 1.234,56 → 1234.56
    } else {
      cleaned = cleaned.replace(/,/g, ''); // 1,234.56 → 1234.56
    }
  } else if (commaCount + dotCount > 0) {
    // Exactly one separator type. Decide decimal vs grouping by precedence:
    //   1. per-domain priceFormat hint ('us' → dot decimal, 'eu' → comma decimal), only for
    //      3 trailing digits: structured data writes 1299.99 on 'eu' stores too. A dot in a
    //      3-decimal currency is not grouping either: structured data writes KWD 1.250
    //   2. 3-decimal currency: a lone separator + 3 trailing digits is the decimal (KWD 1.250)
    //   3. digit-count heuristic: a lone 3-trailing-digit (or any repeated) separator is grouping
    const sep = commaCount > 0 ? ',' : '.';
    const occurrences = commaCount + dotCount;
    const trailingDigits = cleaned.length - cleaned.lastIndexOf(sep) - 1;

    const hasThreeDecimals = currency !== null && THREE_DECIMAL_CURRENCIES.has(currency);

    let sepIsDecimal: boolean;
    if (
      occurrences === 1 &&
      trailingDigits === 3 &&
      (context.priceFormat === 'us' || context.priceFormat === 'eu') &&
      !(hasThreeDecimals && sep === '.')
    ) {
      sepIsDecimal = context.priceFormat === 'us' ? sep === '.' : sep === ',';
    } else if (occurrences === 1 && trailingDigits === 3 && hasThreeDecimals) {
      sepIsDecimal = true;
    } else {
      sepIsDecimal = !(occurrences > 1 || trailingDigits === 3);
    }

    if (sepIsDecimal) {
      if (sep === ',') cleaned = cleaned.replace(',', '.'); // 29,99 → 29.99 (dot is already correct)
    } else {
      cleaned = cleaned.replace(/[.,]/g, ''); // grouping → whole number
    }
  }
  // else: no separators → leave as-is

  const num = parseFloat(cleaned);
  return { amount: isNaN(num) ? null : num, currency };
}

export function parsePrice(text: string): number | null {
  return parseMoney(text).amount;
}

/** The amount that tracking `observation` saves. */
export function observedAmount({ price }: ProductObservation): number | null {
  return parseMoney(price.text ?? '', { isoCurrency: price.currency }).amount;
}

/**
 * Returns the literal currency *symbol* found in price text (e.g. `'$'`, `'€'`).
 * For ISO 4217 code resolution (`'USD'`, `'EUR'`), use `inferIsoCurrency`.
 */
export function extractCurrency(text: string): string {
  for (const [token, symbol] of CURRENCY_SYMBOLS) {
    if (text.includes(token)) return symbol;
  }
  const match = text.match(/(?:USD|EUR|GBP|JPY|CAD|AUD|NZD|HKD|BRL|RUB|INR|KRW|TRY|UAH)/);
  if (match) return match[0];
  return '$';
}

const PREFIXED_SYMBOL_ISO: Array<[string, string]> = [
  // Before 'A$' and 'S$', which 'CA$' and 'US$' contain.
  ['CA$', 'CAD'],
  ['AU$', 'AUD'],
  ['US$', 'USD'],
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
