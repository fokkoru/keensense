import type { TrackedProduct, StockStatus } from '../shared/types';
import type { ProductObservation } from '../shared/observation';
import { classifyText } from '../shared/availability';
import { observedAmount, extractCurrency, normalizeUrl } from '../shared/price';
import { detectCountryFromUrl } from '../shared/country-detector';

export type UpsertMode = 'priced' | 'availability';

export type TrackProductOutcome =
  | {
      kind: 'created';
      product: TrackedProduct;
      mode: UpsertMode;
    }
  | {
      kind: 'updated';
      product: TrackedProduct;
      mode: UpsertMode;
    }
  | { kind: 'invalid_price' }
  | { kind: 'already_tracked'; product: TrackedProduct };

export interface UpsertContext {
  mode: UpsertMode;
}

export function buildVariantKey(attrs: Record<string, string> | undefined): string | null {
  if (!attrs || Object.keys(attrs).length === 0) return null;
  return Object.entries(attrs)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');
}

function identityKey(
  url: string,
  variantId?: string | null,
  attrs?: Record<string, string>
): string {
  const baseUrl = normalizeUrl(url).split('?')[0];
  if (variantId) return `${baseUrl}#v=${variantId}`;
  const hash = buildVariantKey(attrs);
  if (hash) return `${baseUrl}#va=${hash}`;
  return normalizeUrl(url);
}

/**
 * Effective stock status for the product. High-confidence variant signals trump text.
 */
export function deriveEffectiveStock(obs: ProductObservation, mode: UpsertMode): StockStatus {
  if (obs.variant.selectedAvailable === false) return 'out_of_stock';
  if (obs.variant.selectedAvailable === true) return 'in_stock';
  const classified = obs.availability.classified ?? classifyText(obs.availability.text ?? '');
  if (classified !== 'unknown') return classified;
  return mode === 'availability' ? 'out_of_stock' : 'unknown';
}

export function upsertTrackedProduct(
  observation: ProductObservation,
  products: TrackedProduct[],
  ctx: UpsertContext,
  now: number,
  idFactory: () => string
): TrackProductOutcome {
  const normalizedUrl = normalizeUrl(observation.url);
  const attrs =
    Object.keys(observation.variant.attributes).length > 0
      ? observation.variant.attributes
      : undefined;
  const newKey = identityKey(normalizedUrl, observation.variant.id ?? null, attrs);
  const existing =
    products.find((p) => identityKey(p.url, p.variantId, p.variantAttributes) === newKey) ??
    // Saved before the platform reader could tell the variant ID
    products.find(
      (p) =>
        attrs &&
        !p.variantId &&
        identityKey(p.url, null, p.variantAttributes) === identityKey(normalizedUrl, null, attrs)
    );

  if (existing) {
    if (ctx.mode === 'availability') {
      return { kind: 'already_tracked', product: existing };
    }
    const updated = applyPricedUpdate(existing, observation, now);
    if (!updated) return { kind: 'invalid_price' };
    return { kind: 'updated', product: updated, mode: ctx.mode };
  }

  const effectiveStock = deriveEffectiveStock(observation, ctx.mode);
  if (ctx.mode === 'priced') {
    const created = createPriced(observation, normalizedUrl, effectiveStock, now, idFactory);
    if (!created) return { kind: 'invalid_price' };
    return { kind: 'created', product: created, mode: ctx.mode };
  }

  const created = createAvailability(observation, normalizedUrl, effectiveStock, now, idFactory);
  return { kind: 'created', product: created, mode: ctx.mode };
}

function applyPricedUpdate(
  existing: TrackedProduct,
  obs: ProductObservation,
  now: number
): TrackedProduct | null {
  const priceText = obs.price.text ?? '';
  const price = observedAmount(obs);
  if (price === null) return null;
  const currency = obs.price.currency || extractCurrency(priceText);

  if (obs.price.method) existing.extractionMethod = obs.price.method;
  if (obs.price.selector) existing.selector = obs.price.selector;
  else delete existing.selector;
  existing.title = obs.title || existing.title;
  existing.currentPrice = price;
  if (currency) existing.currency = currency;
  existing.priceHistory.push({ price, timestamp: now });
  existing.consecutiveErrors = 0;
  existing.status = 'active';
  delete existing.errorMessage;
  delete existing.priceMissingReason;
  existing.lastCheckedAt = now;
  if (obs.variant.id) existing.variantId = obs.variant.id;
  if (Object.keys(obs.variant.attributes).length > 0) {
    existing.variantAttributes = obs.variant.attributes;
  }
  if (obs.variant.actions.length > 0) {
    existing.variantSelector = { actions: obs.variant.actions };
  }
  if (obs.variant.familyId && !existing.variantFamilyId) {
    existing.variantFamilyId = obs.variant.familyId;
  }
  if (!existing.country) {
    existing.country = detectCountryFromUrl(normalizeUrl(obs.url)).country ?? undefined;
  }
  // Persist a newly observed availability selector, but never delete it on a
  // transient miss — it is the only CSS re-check path for CSS-only stock sites.
  if (obs.availability.selector) existing.availabilitySelector = obs.availability.selector;
  return existing;
}

function createPriced(
  obs: ProductObservation,
  normalizedUrl: string,
  effectiveStock: StockStatus,
  now: number,
  idFactory: () => string
): TrackedProduct | null {
  const priceText = obs.price.text ?? '';
  const price = observedAmount(obs);
  if (price === null) return null;
  const currency = obs.price.currency || extractCurrency(priceText) || null;

  return {
    id: idFactory(),
    url: normalizedUrl,
    title: obs.title || 'Untitled Product',
    extractionMethod: obs.price.method ?? null,
    ...(obs.price.selector ? { selector: obs.price.selector } : {}),
    originalPrice: price,
    currentPrice: price,
    currency,
    priceHistory: [{ price, timestamp: now }],
    createdAt: now,
    lastCheckedAt: now,
    consecutiveErrors: 0,
    consecutiveDowngrades: 0,
    status: 'active',
    currentStock: effectiveStock,
    stockHistory: effectiveStock !== 'unknown' ? [{ status: effectiveStock, timestamp: now }] : [],
    lastStockChangedAt: null,
    ...(obs.variant.id ? { variantId: obs.variant.id } : {}),
    ...(Object.keys(obs.variant.attributes).length > 0
      ? { variantAttributes: obs.variant.attributes }
      : {}),
    ...(obs.variant.actions.length > 0
      ? { variantSelector: { actions: obs.variant.actions } }
      : {}),
    ...(obs.variant.familyId ? { variantFamilyId: obs.variant.familyId } : {}),
    country: detectCountryFromUrl(normalizedUrl).country ?? undefined,
    ...(obs.availability.selector ? { availabilitySelector: obs.availability.selector } : {}),
    ...(obs.targetPrice != null ? { targetPrice: obs.targetPrice } : {}),
  };
}

function createAvailability(
  obs: ProductObservation,
  normalizedUrl: string,
  effectiveStock: StockStatus,
  now: number,
  idFactory: () => string
): TrackedProduct {
  return {
    id: idFactory(),
    url: normalizedUrl,
    title: obs.title || 'Untitled Product',
    extractionMethod: null,
    originalPrice: null,
    currentPrice: null,
    currency: null,
    priceHistory: [],
    createdAt: now,
    lastCheckedAt: now,
    consecutiveErrors: 0,
    consecutiveDowngrades: 0,
    status: 'active',
    currentStock: effectiveStock,
    stockHistory: [{ status: effectiveStock, timestamp: now }],
    lastStockChangedAt: null,
    ...(obs.variant.id ? { variantId: obs.variant.id } : {}),
    ...(Object.keys(obs.variant.attributes).length > 0
      ? { variantAttributes: obs.variant.attributes }
      : {}),
    ...(obs.variant.actions.length > 0
      ? { variantSelector: { actions: obs.variant.actions } }
      : {}),
    country: detectCountryFromUrl(normalizedUrl).country ?? undefined,
    trackingMode: 'availability',
    ...(obs.availability.selector ? { availabilitySelector: obs.availability.selector } : {}),
  };
}
