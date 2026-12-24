import { describe, it, expect } from 'vitest';
import { sortCandidates } from './PopupMulti';
import type { DetectedProduct } from '../../shared/messages';
import type { ProductObservation } from '../../shared/observation';

function emptySignals(): ProductObservation['detectedSignals'] {
  return {
    locale: {
      pageLocale: null,
      ogLocale: null,
      browserLanguage: null,
      hreflangCount: 0,
    },
    jsonLdFlags: {
      hasProduct: false,
      hasPrice: false,
      hasCurrency: false,
      hasAvailability: false,
      hasOrganization: false,
    },
    discount: {
      listPrice: null,
      discountBadge: null,
      hasCrossedOutPrice: false,
      priceContainerHtml: null,
    },
  };
}

function makeCandidate(
  overrides: { title?: string; price?: string; currency?: string } = {}
): DetectedProduct {
  const observation: ProductObservation = {
    url: 'https://example.com/item',
    title: overrides.title ?? 'Item',
    price: {
      text: overrides.price ?? '10.00',
      currency: overrides.currency ?? 'USD',
      selector: null,
      method: 'schema_jsonld',
    },
    variant: {
      id: null,
      attributes: {},
      actions: [],
      familyId: null,
      selectedAvailable: null,
    },
    availability: { text: null, selector: null, classified: null },
    platform: null,
    detectedSignals: emptySignals(),
    meta: null,
    enrichment: null,
  };
  return { observation };
}

describe('sortCandidates', () => {
  it('orders candidates alphabetically by title', () => {
    const candidates = [
      makeCandidate({ title: 'Beta' }),
      makeCandidate({ title: 'Alpha' }),
      makeCandidate({ title: 'Gamma' }),
    ];

    const sorted = sortCandidates(candidates, 'name');

    expect(sorted.map((c) => c.observation.title)).toEqual(['Alpha', 'Beta', 'Gamma']);
  });

  it('orders candidates by price ascending', () => {
    const candidates = [
      makeCandidate({ title: 'A', price: '30.00' }),
      makeCandidate({ title: 'B', price: '10.00' }),
      makeCandidate({ title: 'C', price: '20.00' }),
    ];

    const sorted = sortCandidates(candidates, 'price-asc');

    expect(sorted.map((c) => c.observation.title)).toEqual(['B', 'C', 'A']);
  });

  it('orders candidates by price descending', () => {
    const candidates = [
      makeCandidate({ title: 'A', price: '30.00' }),
      makeCandidate({ title: 'B', price: '10.00' }),
      makeCandidate({ title: 'C', price: '20.00' }),
    ];

    const sorted = sortCandidates(candidates, 'price-desc');

    expect(sorted.map((c) => c.observation.title)).toEqual(['A', 'C', 'B']);
  });

  it('does not mutate the input array', () => {
    const original = [makeCandidate({ title: 'B' }), makeCandidate({ title: 'A' })];
    const snapshot = original.map((c) => c.observation.title);

    sortCandidates(original, 'name');

    expect(original.map((c) => c.observation.title)).toEqual(snapshot);
  });

  it('reads three decimals in the currencies that have them', () => {
    const dinars = makeCandidate({ title: 'A', price: '12.500', currency: 'KWD' });
    const other = makeCandidate({ title: 'B', price: '20.000', currency: 'KWD' });
    const dollars = makeCandidate({ title: 'C', price: '100.00' });
    const titles = sortCandidates([dollars, other, dinars], 'price-asc').map(
      (c) => c.observation.title
    );
    expect(titles).toEqual(['A', 'B', 'C']);
  });
});
