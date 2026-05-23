import { describe, it, expect } from 'vitest';
import { detectCountryFromUrl, detectCountry } from './country-detector';

function makeDoc(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

describe('detectCountryFromUrl', () => {
  it('detects .de TLD', () => {
    const result = detectCountryFromUrl('https://shop.example.de/product');
    expect(result.country).toBe('DE');
    expect(result.source).toBe('cctld');
    expect(result.confidence).toBe('high');
  });

  it('detects .co.uk second-level TLD', () => {
    const result = detectCountryFromUrl('https://shop.example.co.uk/product');
    expect(result.country).toBe('GB');
    expect(result.source).toBe('cctld');
  });

  it('detects .com.au second-level TLD', () => {
    const result = detectCountryFromUrl('https://www.shop.com.au/item');
    expect(result.country).toBe('AU');
  });

  it('detects country from URL path prefix', () => {
    const result = detectCountryFromUrl('https://example.com/en-US/product');
    expect(result.country).toBe('US');
    expect(result.source).toBe('path_prefix');
  });

  it('detects country from subdomain for aliexpress', () => {
    const result = detectCountryFromUrl('https://ru.aliexpress.com/item/123');
    expect(result.country).toBe('RU');
    expect(result.source).toBe('subdomain_allowlist');
  });

  it('returns null for .com without signals', () => {
    const result = detectCountryFromUrl('https://example.com/product');
    expect(result.country).toBeNull();
    expect(result.confidence).toBe('none');
  });

  it('handles malformed URLs gracefully', () => {
    const result = detectCountryFromUrl('not-a-url');
    expect(result.country).toBeNull();
  });
});

describe('detectCountry', () => {
  it('prefers URL detection over page detection', () => {
    const doc = makeDoc('<html lang="ja-JP"><body></body></html>');
    const result = detectCountry('https://shop.example.de/product', doc);
    expect(result.country).toBe('DE');
  });

  it('falls back to og:locale', () => {
    const doc = makeDoc(`
      <html><head>
        <meta property="og:locale" content="en_GB">
      </head><body></body></html>
    `);
    const result = detectCountry('https://example.com/product', doc);
    expect(result.country).toBe('GB');
    expect(result.source).toBe('og_locale');
  });

  it('falls back to html lang', () => {
    const doc = makeDoc('<html lang="pt-BR"><body></body></html>');
    const result = detectCountry('https://example.com/product', doc);
    expect(result.country).toBe('BR');
    expect(result.source).toBe('html_lang');
  });

  it('falls back to currency hint', () => {
    const doc = makeDoc('<html><body></body></html>');
    const result = detectCountry('https://example.com/product', doc, 'GBP');
    expect(result.country).toBe('GB');
    expect(result.source).toBe('currency');
  });

  it('falls back to addressCountry', () => {
    const doc = makeDoc('<html><body></body></html>');
    const result = detectCountry('https://example.com/product', doc, null, 'NL');
    expect(result.country).toBe('NL');
    expect(result.source).toBe('address_country');
  });

  it('returns null when no signals', () => {
    const result = detectCountry('https://example.com/product');
    expect(result.country).toBeNull();
  });
});
