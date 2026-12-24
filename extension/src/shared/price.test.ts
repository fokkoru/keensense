import { describe, it, expect } from 'vitest';
import {
  amountToText,
  parsePrice,
  parseMoney,
  extractCurrency,
  formatPrice,
  normalizeUrl,
  inferIsoCurrency,
} from './price';

function docWithLang(lang: string): Document {
  return new DOMParser().parseFromString(`<html lang="${lang}"><body></body></html>`, 'text/html');
}

function docWithOgLocale(locale: string): Document {
  return new DOMParser().parseFromString(
    `<html><head><meta property="og:locale" content="${locale}"></head><body></body></html>`,
    'text/html'
  );
}

describe('amountToText', () => {
  it.each([
    [18.327, 'EUR', 18.33],
    [18.327, 'KWD', 18.327],
    [12.5, 'TND', 12.5],
    [10, null, 10],
  ])('writes %d %s so that parseMoney reads it back', (amount, isoCurrency, expected) => {
    const text = amountToText(amount, isoCurrency);
    for (const priceFormat of ['us', 'eu', 'auto'] as const) {
      expect(parseMoney(text, { isoCurrency, priceFormat }).amount).toBe(expected);
    }
  });
});

describe('parsePrice', () => {
  it('parses US format', () => {
    expect(parsePrice('$29.99')).toBe(29.99);
  });

  it('parses US format with thousands', () => {
    expect(parsePrice('$1,234.56')).toBe(1234.56);
  });

  it('parses European format', () => {
    expect(parsePrice('29,99 €')).toBe(29.99);
  });

  it('parses European format with dot thousands', () => {
    expect(parsePrice('1.299,99 €')).toBe(1299.99);
  });

  it('parses plain number', () => {
    expect(parsePrice('42')).toBe(42);
  });

  it('parses zero', () => {
    expect(parsePrice('0')).toBe(0);
  });

  it('returns null for empty string', () => {
    expect(parsePrice('')).toBeNull();
  });

  it('returns null for non-numeric text', () => {
    expect(parsePrice('Free')).toBeNull();
  });

  it('handles space thousand separators', () => {
    expect(parsePrice('1 234,56')).toBe(1234.56);
  });

  it('handles non-breaking space separators', () => {
    expect(parsePrice('1\u00a0234,56')).toBe(1234.56);
  });

  it('treats a lone comma + 3 trailing digits as thousands', () => {
    // regression for the latent twin bug
    expect(parsePrice('1,427')).toBe(1427);
  });

  it('treats a larger lone-comma value as thousands', () => {
    expect(parsePrice('10,000')).toBe(10000);
  });

  it('treats a lone dot + 3 trailing digits as thousands', () => {
    expect(parsePrice('1.234')).toBe(1234);
  });

  it('treats repeated commas as grouping', () => {
    expect(parsePrice('1,234,567')).toBe(1234567);
  });

  it('treats repeated dots as grouping', () => {
    expect(parsePrice('1.234.567')).toBe(1234567);
  });

  it('treats a lone comma + 1 trailing digit as a decimal', () => {
    expect(parsePrice('1,5')).toBe(1.5);
  });

  it('treats a lone comma + 2 trailing digits as a decimal', () => {
    expect(parsePrice('29,99')).toBe(29.99);
  });

  it('treats a lone comma + 4 trailing digits as a decimal', () => {
    expect(parsePrice('1,4275')).toBe(1.4275);
  });

  it('parses a plain four-digit integer', () => {
    expect(parsePrice('1234')).toBe(1234);
  });
});

describe('parseMoney', () => {
  // context-free: the full format vector set
  it.each([
    ['$1,427.59', 1427.59],
    ['1.427,59 €', 1427.59],
    ['CAD 1 234,56', 1234.56],
    ['¥12,800', 12800],
    ['R$ 1.299,90', 1299.9],
    ["CHF 1'234.56", 1234.56],
    ['₹1,23,456.78', 123456.78],
    ['1427', 1427],
    ['€49.99 incl. VAT', 49.99],
    ['€ 49,99 inkl. MwSt.', 49.99],
    ['1.249,00 € zzgl. Versand', 1249],
    ['Rs. 1,299.00', 1299],
    ['Rs.1,299', 1299],
    ['S/. 149.90', 149.9],
    ['Now only $20.50.', 20.5],
    ['49\n.\n99', 49.99],
    ['$.99', 0.99],
  ])('parses %s → %s without context', (text, expected) => {
    expect(parseMoney(text).amount).toBe(expected);
  });

  it('honors priceFormat:us — lone dot is the decimal', () => {
    // Arrange / Act / Assert
    expect(parseMoney('1.234', { priceFormat: 'us' }).amount).toBe(1.234);
  });

  it('honors priceFormat:eu — lone dot is thousands grouping', () => {
    expect(parseMoney('1.234', { priceFormat: 'eu' }).amount).toBe(1234);
  });

  it.each([
    ['1299.99', 'eu', 1299.99],
    ['29,99', 'us', 29.99],
  ] as const)(
    'ignores priceFormat when the digits settle it: %s (%s)',
    (text, priceFormat, expected) => {
      expect(parseMoney(text, { priceFormat }).amount).toBe(expected);
    }
  );

  it('treats a lone separator + 3 digits as the decimal for a 3-decimal currency (KWD)', () => {
    expect(parseMoney('1.250', { isoCurrency: 'KWD' }).amount).toBe(1.25);
  });

  it('ignores a bare currency symbol — the 3-decimal rule does not fire (tab-path currency)', () => {
    // Arrange — '$' is not a 3-letter ISO code, so it must not drive the decimal rule
    // Act / Assert — falls through to the heuristic → 3 trailing digits = grouping
    expect(parseMoney('1.250', { isoCurrency: '$' }).amount).toBe(1250);
  });

  it('returns a best-effort ISO currency alongside the amount', () => {
    expect(parseMoney('$1,427.59')).toEqual({ amount: 1427.59, currency: 'USD' });
  });
});

describe('extractCurrency', () => {
  it('detects dollar sign', () => {
    expect(extractCurrency('$29.99')).toBe('$');
  });

  it('detects euro sign', () => {
    expect(extractCurrency('29,99 €')).toBe('€');
  });

  it('detects pound sign', () => {
    expect(extractCurrency('£19.99')).toBe('£');
  });

  it('detects USD code', () => {
    expect(extractCurrency('USD 29.99')).toBe('USD');
  });

  it('detects EUR code', () => {
    expect(extractCurrency('EUR 29.99')).toBe('EUR');
  });

  it('defaults to $ when no currency found', () => {
    expect(extractCurrency('29.99')).toBe('$');
  });

  it('detects Canadian dollar', () => {
    expect(extractCurrency('C$49.99')).toBe('C$');
  });

  it.each([
    ['CA$179', 'C$'],
    ['AU$179', 'A$'],
    ['US$179', '$'],
  ])('reads the two-letter dollar prefix in %s', (text, expected) => {
    expect(extractCurrency(text)).toBe(expected);
  });
});

describe('formatPrice', () => {
  it('formats price with currency', () => {
    expect(formatPrice(29.99, '$')).toBe('$29.99');
  });

  it('formats price with euro', () => {
    expect(formatPrice(29.9, '€')).toBe('€29.90');
  });

  it('formats zero', () => {
    expect(formatPrice(0, '$')).toBe('$0.00');
  });

  it.each([
    [7380, '$', '$7,380.00'],
    [29.99, 'USD', '$29.99'],
    [1249.5, 'EUR', '€1,249.50'],
    [12800, '¥', '¥12,800'],
    [12800, 'JPY', '¥12,800'],
    [32000, '₩', '₩32,000'],
    [5, 'A$', 'A$5.00'],
    [5, '', '5.00'],
  ])('formats %s %s as %s', (price, currency, expected) => {
    expect(formatPrice(price, currency)).toBe(expected);
  });
});

describe('normalizeUrl', () => {
  it('removes hash fragments', () => {
    expect(normalizeUrl('https://example.com/page#section')).toBe('https://example.com/page');
  });

  it('removes UTM parameters', () => {
    expect(normalizeUrl('https://example.com/page?utm_source=google&id=1')).toBe(
      'https://example.com/page?id=1'
    );
  });

  it('removes tracking params', () => {
    expect(normalizeUrl('https://example.com/page?gclid=abc&fbclid=xyz')).toBe(
      'https://example.com/page'
    );
  });

  it('strips trailing ? when all params removed', () => {
    expect(normalizeUrl('https://example.com/page?utm_source=google')).toBe(
      'https://example.com/page'
    );
  });

  it('preserves essential query params', () => {
    expect(normalizeUrl('https://example.com/product?color=red&size=M')).toBe(
      'https://example.com/product?color=red&size=M'
    );
  });

  it('returns original for invalid URLs', () => {
    expect(normalizeUrl('not-a-url')).toBe('not-a-url');
  });

  it('canonicalizes Bazaar URL — strips slug, th, psc, ref_', () => {
    expect(
      normalizeUrl('https://shop.example.com/Apple-iPhone-Global/dp/B0FRKK475P?th=1&psc=1&ref_=foo')
    ).toBe('https://shop.example.com/dp/B0FRKK475P');
  });
});

describe('inferIsoCurrency', () => {
  it('finds the code after a word that looks like one', () => {
    expect(inferIsoCurrency('NOW 5 CHF', null)).toBe('CHF');
  });

  it.each([
    ['CA$179', 'CAD'],
    ['AU$179', 'AUD'],
    ['US$179', 'USD'],
  ])('reads the two-letter dollar prefix in %s', (text, expected) => {
    expect(inferIsoCurrency(text, null)).toBe(expected);
  });

  it('infers USD for $ with en-US locale', () => {
    expect(inferIsoCurrency('$3.48', docWithLang('en-US'))).toBe('USD');
  });

  it('infers CAD for $ with en-CA locale', () => {
    expect(inferIsoCurrency('$3.48', docWithLang('en-CA'))).toBe('CAD');
  });

  it('infers CAD for $ with fr-CA locale', () => {
    expect(inferIsoCurrency('$3.48', docWithLang('fr-CA'))).toBe('CAD');
  });

  it('defaults $ to USD when no locale is available', () => {
    expect(inferIsoCurrency('$3.48', null)).toBe('USD');
  });

  it('resolves prefixed R$ to BRL without locale', () => {
    expect(inferIsoCurrency('R$ 25,00', null)).toBe('BRL');
  });

  it('resolves prefixed C$ to CAD without locale', () => {
    expect(inferIsoCurrency('C$49.99', null)).toBe('CAD');
  });

  it('resolves prefixed NZ$ to NZD without locale', () => {
    expect(inferIsoCurrency('NZ$12.50', null)).toBe('NZD');
  });

  it('resolves unambiguous € to EUR', () => {
    expect(inferIsoCurrency('€12.99', null)).toBe('EUR');
  });

  it('resolves unambiguous £ to GBP', () => {
    expect(inferIsoCurrency('£19.99', null)).toBe('GBP');
  });

  it('resolves ₹ to INR', () => {
    expect(inferIsoCurrency('₹999', null)).toBe('INR');
  });

  it('infers ¥ as JPY with ja-JP locale', () => {
    expect(inferIsoCurrency('¥980', docWithLang('ja-JP'))).toBe('JPY');
  });

  it('infers ¥ as CNY with zh-CN locale', () => {
    expect(inferIsoCurrency('¥980', docWithLang('zh-CN'))).toBe('CNY');
  });

  it('defaults ¥ to JPY without locale', () => {
    expect(inferIsoCurrency('¥980', null)).toBe('JPY');
  });

  it('infers SEK from kr with sv-SE locale', () => {
    expect(inferIsoCurrency('199 kr', docWithLang('sv-SE'))).toBe('SEK');
  });

  it('returns null for kr without locale', () => {
    expect(inferIsoCurrency('199 kr', null)).toBeNull();
  });

  it('returns null when no symbol matches and no locale resolves', () => {
    expect(inferIsoCurrency('3.48', null)).toBeNull();
  });

  it('reads locale from og:locale meta when html[lang] is absent', () => {
    expect(inferIsoCurrency('$3.48', docWithOgLocale('en-CA'))).toBe('CAD');
  });

  it('prefixed symbols beat the bare $ ambiguous match', () => {
    expect(inferIsoCurrency('R$ 99', docWithLang('en-US'))).toBe('BRL');
  });
});

describe('a currency written as its code', () => {
  it.each([
    ['USD 49.99', 'USD', 49.99],
    ['49,90 CHF', 'CHF', 49.9],
    ['CHF49.90', 'CHF', 49.9],
    ['KWD 1.250', 'KWD', 1.25],
    ['Now 49.99 PLN', 'PLN', 49.99],
  ])('is read from %s', (text, currency, amount) => {
    expect(inferIsoCurrency(text, null)).toBe(currency);
    expect(parseMoney(text)).toEqual({ amount, currency });
  });

  it.each(['SKU 49', 'USD', 'Try 3 months', 'NEWUSD 5', '5 USDT', 'Item 12 (USD)'])(
    'is not seen in %s',
    (text) => {
      expect(inferIsoCurrency(text, null)).toBeNull();
    }
  );
});
