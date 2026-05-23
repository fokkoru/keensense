import { describe, it, expect } from 'vitest';
import { parsePrice, extractCurrency, formatPrice, normalizeUrl, inferIsoCurrency } from './price';

function docWithLang(lang: string): Document {
  return new DOMParser().parseFromString(`<html lang="${lang}"><body></body></html>`, 'text/html');
}

function docWithOgLocale(locale: string): Document {
  return new DOMParser().parseFromString(
    `<html><head><meta property="og:locale" content="${locale}"></head><body></body></html>`,
    'text/html'
  );
}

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
      normalizeUrl('https://www.bazaar.ca/Apple-iPhone-Global/dp/B0FRKK475P?th=1&psc=1&ref_=foo')
    ).toBe('https://www.bazaar.ca/dp/B0FRKK475P');
  });
});

describe('inferIsoCurrency', () => {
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
