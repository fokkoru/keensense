import { describe, it, expect } from 'vitest';
import { executeRecipe, validateRecipe } from './extraction-recipe-runner';
import type { ExtractionRecipe } from './types';

function makeDoc(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

describe('executeRecipe', () => {
  it('extracts price with select + readText + extractNumber', () => {
    const doc = makeDoc('<html><body><span class="price">$29.99</span></body></html>');
    const recipe: ExtractionRecipe = {
      version: 1,
      fields: {
        currentPrice: {
          steps: [{ op: 'select', css: '.price' }, { op: 'readText' }, { op: 'extractNumber' }],
        },
      },
    };

    const result = executeRecipe(doc, recipe);
    expect(result.currentPrice).toBe(29.99);
  });

  it('extracts price with replace step', () => {
    const doc = makeDoc('<html><body><span id="p">Price: $49.00</span></body></html>');
    const recipe: ExtractionRecipe = {
      version: 1,
      fields: {
        currentPrice: {
          steps: [
            { op: 'select', css: '#p' },
            { op: 'readText' },
            { op: 'replace', search: 'Price: ', with: '' },
            { op: 'extractNumber' },
          ],
        },
      },
    };

    const result = executeRecipe(doc, recipe);
    expect(result.currentPrice).toBe(49.0);
  });

  it('extracts currency with extractCurrency step', () => {
    const doc = makeDoc('<html><body><span class="price">€29,99</span></body></html>');
    const recipe: ExtractionRecipe = {
      version: 1,
      fields: {
        currentPrice: {
          steps: [{ op: 'select', css: '.price' }, { op: 'readText' }, { op: 'extractNumber' }],
        },
        currency: {
          steps: [{ op: 'select', css: '.price' }, { op: 'readText' }, { op: 'extractCurrency' }],
        },
      },
    };

    const result = executeRecipe(doc, recipe);
    expect(result.currentPrice).toBe(29.99);
    expect(result.currency).toBe('€');
  });

  it('uses fallback selectors', () => {
    const doc = makeDoc('<html><body><span data-price="19.99">$19.99</span></body></html>');
    const recipe: ExtractionRecipe = {
      version: 1,
      fields: {
        currentPrice: {
          steps: [
            { op: 'select', css: '.nonexistent', fallback: ['[data-price]'] },
            { op: 'readText' },
            { op: 'extractNumber' },
          ],
        },
      },
    };

    const result = executeRecipe(doc, recipe);
    expect(result.currentPrice).toBe(19.99);
  });

  it('throws for missing required element', () => {
    const doc = makeDoc('<html><body><p>No price</p></body></html>');
    const recipe: ExtractionRecipe = {
      version: 1,
      fields: {
        currentPrice: {
          steps: [{ op: 'select', css: '.nonexistent' }, { op: 'readText' }],
        },
      },
    };

    expect(() => executeRecipe(doc, recipe)).toThrow();
  });

  it('allows optional fields to fail gracefully', () => {
    const doc = makeDoc('<html><body><span class="price">$10</span></body></html>');
    const recipe: ExtractionRecipe = {
      version: 1,
      fields: {
        currentPrice: {
          steps: [{ op: 'select', css: '.price' }, { op: 'readText' }, { op: 'extractNumber' }],
        },
        sku: {
          steps: [{ op: 'select', css: '.sku' }, { op: 'readText' }],
          optional: true,
        },
      },
    };

    const result = executeRecipe(doc, recipe);
    expect(result.currentPrice).toBe(10);
    expect(result.sku).toBeNull();
  });

  it('reads attribute with readAttr', () => {
    const doc = makeDoc(
      '<html><body><span class="price" data-value="15.50">$15.50</span></body></html>'
    );
    const recipe: ExtractionRecipe = {
      version: 1,
      fields: {
        currentPrice: {
          steps: [
            { op: 'select', css: '.price' },
            { op: 'readAttr', name: 'data-value' },
            { op: 'extractNumber' },
          ],
        },
      },
    };

    const result = executeRecipe(doc, recipe);
    expect(result.currentPrice).toBe(15.5);
  });

  it('handles selectAll + first', () => {
    const doc = makeDoc(`
      <html><body>
        <span class="price">$10.00</span>
        <span class="price">$20.00</span>
      </body></html>
    `);
    const recipe: ExtractionRecipe = {
      version: 1,
      fields: {
        currentPrice: {
          steps: [
            { op: 'selectAll', css: '.price' },
            { op: 'first' },
            { op: 'readText' },
            { op: 'extractNumber' },
          ],
        },
      },
    };

    const result = executeRecipe(doc, recipe);
    expect(result.currentPrice).toBe(10.0);
  });
});

describe('validateRecipe', () => {
  it('validates a correct recipe', () => {
    expect(
      validateRecipe({
        version: 1,
        fields: {
          currentPrice: {
            steps: [{ op: 'select', css: '.price' }, { op: 'readText' }],
          },
        },
      })
    ).toBe(true);
  });

  it('rejects wrong version', () => {
    expect(
      validateRecipe({
        version: 2,
        fields: { currentPrice: { steps: [{ op: 'readText' }] } },
      })
    ).toBe(false);
  });

  it('rejects missing currentPrice', () => {
    expect(validateRecipe({ version: 1, fields: {} })).toBe(false);
  });

  it('rejects invalid op', () => {
    expect(
      validateRecipe({
        version: 1,
        fields: { currentPrice: { steps: [{ op: 'invalidOp' }] } },
      })
    ).toBe(false);
  });

  it('rejects non-object', () => {
    expect(validateRecipe(null)).toBe(false);
    expect(validateRecipe('string')).toBe(false);
  });
});
