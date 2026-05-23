import { describe, it, expect } from 'vitest';
import type { VNode } from 'preact';
import { __testing } from './LogDetail';

const { highlight, MAX_SNIPPET_LEN } = __testing;

interface TokenSpan {
  type: string;
  props: { class?: string; children?: unknown };
}

function isVNode(x: unknown): x is TokenSpan {
  return typeof x === 'object' && x !== null && 'props' in x && 'type' in x;
}

function classes(parts: ReadonlyArray<string | VNode>): string[] {
  const out: string[] = [];
  for (const p of parts) {
    if (isVNode(p) && p.props.class) out.push(p.props.class);
  }
  return out;
}

describe('LogDetail.highlight', () => {
  it('marks json keys, strings, numbers, and keywords', () => {
    // Arrange
    const input = '{"price": "12.99", "qty": 3, "inStock": true, "next": null}';

    // Act
    const result = highlight(input, 'json');

    // Assert
    const cls = classes(result);
    expect(cls).toContain('tok-key');
    expect(cls).toContain('tok-str');
    expect(cls).toContain('tok-num');
    expect(cls).toContain('tok-kw');
  });

  it('marks meta keys and quoted values', () => {
    // Arrange
    const input = 'product:price="29.99"';

    // Act
    const result = highlight(input, 'meta');

    // Assert
    const cls = classes(result);
    expect(cls).toContain('tok-key');
    expect(cls).toContain('tok-str');
  });

  it('does not tokenize plain text', () => {
    // Arrange
    const input = '.product-price → 29.99';

    // Act
    const result = highlight(input, 'text');

    // Assert
    expect(classes(result)).toEqual([]);
    expect(result[0]).toBe(input);
  });

  it('marks llm prose with keyword labels and numbers', () => {
    // Arrange
    const input = 'Reasoning: extracted price 1499 from the page';

    // Act
    const result = highlight(input, 'llm');

    // Assert
    const cls = classes(result);
    expect(cls).toContain('tok-kw');
    expect(cls).toContain('tok-num');
  });

  it('truncates input over MAX_SNIPPET_LEN', () => {
    // Arrange
    const input = 'a'.repeat(MAX_SNIPPET_LEN + 100);

    // Act
    const result = highlight(input, 'text');

    // Assert
    expect(result[result.length - 1]).toBe('\n…');
  });
});
