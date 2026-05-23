import { describe, it, expect } from 'vitest';
import { pruneHtml } from './html-prune';

describe('pruneHtml', () => {
  it('removes script tags', () => {
    const result = pruneHtml('<html><body><script>alert("x")</script><p>Keep</p></body></html>');
    expect(result).not.toContain('<script');
    expect(result).toContain('Keep');
  });

  it('removes style tags', () => {
    const result = pruneHtml('<html><body><style>body{color:red}</style><p>Keep</p></body></html>');
    expect(result).not.toContain('<style');
    expect(result).toContain('Keep');
  });

  it('removes svg tags', () => {
    const result = pruneHtml(
      '<html><body><svg><circle r="5"/></svg><span>$19.99</span></body></html>'
    );
    expect(result).not.toContain('<svg');
    expect(result).toContain('$19.99');
  });

  it('removes noscript tags', () => {
    const result = pruneHtml(
      '<html><body><noscript>Enable JS</noscript><p>Content</p></body></html>'
    );
    expect(result).not.toContain('<noscript');
    expect(result).toContain('Content');
  });

  it('preserves price-relevant elements', () => {
    const result = pruneHtml(
      '<html><body><span class="price" itemprop="price">$29.99</span></body></html>'
    );
    expect(result).toContain('$29.99');
    expect(result).toContain('itemprop');
  });

  it('handles empty input', () => {
    const result = pruneHtml('<html><body></body></html>');
    expect(result).toBe('');
  });

  it('reduces size compared to input', () => {
    const bigHtml = `<html><body>
      <script>var x = "a".repeat(1000);</script>
      <style>.big { padding: 100px; }</style>
      <nav><a href="/">Home</a><a href="/about">About</a></nav>
      <div class="product"><span class="price">$42.00</span></div>
      <footer><p>Copyright 2025</p></footer>
    </body></html>`;
    const result = pruneHtml(bigHtml);
    expect(result.length).toBeLessThan(bigHtml.length);
    expect(result).toContain('$42.00');
  });
});
