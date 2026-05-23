import { afterEach, describe, expect, it, vi } from 'vitest';
import { gatherProductObservation } from './gather-observation';

// CI guard against silent stage degradation. `safeStage` swallows a thrown stage into a
// console.warn ('observation stage failed') and returns a fallback — invisible in
// production. This test runs the REAL stages against a known-good product page and fails
// on that warning, so a permanently-broken stage breaks the build instead of degrading
// silently. It lives in its own file (not gather-observation.test.ts) because that file
// globally mocks ../shared/extraction and ../shared/platforms; mocking the stages here
// would prove nothing.

function buildGoodProductDocument(): Document {
  const jsonLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: 'Test Widget',
    offers: {
      '@type': 'Offer',
      price: '29.99',
      priceCurrency: 'USD',
      availability: 'https://schema.org/InStock',
    },
  });
  const html = `<html lang="en-US"><head><title>Test Widget</title>
    <script type="application/ld+json">${jsonLd}</script></head>
    <body><h1>Test Widget</h1><div class="price">$29.99</div></body></html>`;
  return new DOMParser().parseFromString(html, 'text/html');
}

describe('gatherProductObservation — stage-degradation guard', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('does not silently degrade any stage on a well-formed product page', async () => {
    // Arrange — real stages run; spy on the console sink safeStage warns to.
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const doc = buildGoodProductDocument();

    // Act — only chrome.* is provided (by the global test setup), as in production.
    const obs = await gatherProductObservation(doc, 'https://example.com/p/widget', {
      runStructuredExtraction: true,
      includeMeta: true,
    });

    // Assert — no stage was swallowed, and the core fact (price) was extracted.
    const swallowed = warnSpy.mock.calls.some((args) => args[1] === 'observation stage failed');
    expect(swallowed).toBe(false);
    expect(obs.price.text).not.toBeNull();
  });
});
