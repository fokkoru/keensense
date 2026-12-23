import type { TrackedProduct, StockStatus, VariantStockEntry } from '../shared/types';
import type { ProductObservation } from '../shared/observation';
import { classifyText } from '../shared/availability';
import { parseMoney, extractCurrency, normalizeUrl } from '../shared/price';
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
  const existing = products.find(
    (p) => identityKey(p.url, p.variantId, p.variantAttributes) === newKey
  );

  const effectiveStock = deriveEffectiveStock(observation, ctx.mode);
  const variantKey = buildVariantKey(attrs);

  if (existing) {
    if (ctx.mode === 'availability') {
      return { kind: 'already_tracked', product: existing };
    }
    const updated = applyPricedUpdate(existing, observation, effectiveStock, variantKey, now);
    if (!updated) return { kind: 'invalid_price' };
    return { kind: 'updated', product: updated, mode: ctx.mode };
  }

  if (ctx.mode === 'priced') {
    const created = createPriced(
      observation,
      normalizedUrl,
      effectiveStock,
      variantKey,
      now,
      idFactory
    );
    if (!created) return { kind: 'invalid_price' };
    return { kind: 'created', product: created, mode: ctx.mode };
  }

  const created = createAvailability(
    observation,
    normalizedUrl,
    effectiveStock,
    variantKey,
    now,
    idFactory
  );
  return { kind: 'created', product: created, mode: ctx.mode };
}

function applyPricedUpdate(
  existing: TrackedProduct,
  obs: ProductObservation,
  effectiveStock: StockStatus,
  variantKey: string | null,
  now: number
): TrackedProduct | null {
  const priceText = obs.price.text ?? '';
  const price = parseMoney(priceText, { isoCurrency: obs.price.currency }).amount;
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
  applyVariantOOS(existing, variantKey, effectiveStock, now);
  return existing;
}

function createPriced(
  obs: ProductObservation,
  normalizedUrl: string,
  effectiveStock: StockStatus,
  variantKey: string | null,
  now: number,
  idFactory: () => string
): TrackedProduct | null {
  const priceText = obs.price.text ?? '';
  const price = parseMoney(priceText, { isoCurrency: obs.price.currency }).amount;
  if (price === null) return null;
  const currency = obs.price.currency || extractCurrency(priceText) || null;

  const initialStock = effectiveStock;
  const product: TrackedProduct = {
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
    currentStock: initialStock,
    stockHistory: initialStock !== 'unknown' ? [{ status: initialStock, timestamp: now }] : [],
    lastStockChangedAt: null,
    ...(obs.variant.id ? { variantId: obs.variant.id } : {}),
    ...(Object.keys(obs.variant.attributes).length > 0
      ? { variantAttributes: obs.variant.attributes }
      : {}),
    ...(obs.variant.actions.length > 0
      ? { variantSelector: { actions: obs.variant.actions } }
      : {}),
    ...(obs.variant.familyId ? { variantFamilyId: obs.variant.familyId } : {}),
    ...(obs.variant.id ? { parentProductUrl: normalizedUrl.split('?')[0] } : {}),
    country: detectCountryFromUrl(normalizedUrl).country ?? undefined,
    ...(obs.availability.selector ? { availabilitySelector: obs.availability.selector } : {}),
    ...(obs.targetPrice != null ? { targetPrice: obs.targetPrice } : {}),
  };

  applyVariantOOS(product, variantKey, effectiveStock, now);
  return product;
}

function createAvailability(
  obs: ProductObservation,
  normalizedUrl: string,
  effectiveStock: StockStatus,
  variantKey: string | null,
  now: number,
  idFactory: () => string
): TrackedProduct {
  const product: TrackedProduct = {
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
    ...(obs.variant.id ? { parentProductUrl: normalizedUrl.split('?')[0] } : {}),
    country: detectCountryFromUrl(normalizedUrl).country ?? undefined,
    trackingMode: 'availability',
    ...(obs.availability.selector ? { availabilitySelector: obs.availability.selector } : {}),
  };

  applyVariantOOS(product, variantKey, effectiveStock, now);
  return product;
}

function applyVariantOOS(
  product: TrackedProduct,
  variantKey: string | null,
  effectiveStock: StockStatus,
  now: number
): void {
  if (!variantKey) return;
  if (effectiveStock !== 'out_of_stock' && effectiveStock !== 'discontinued') return;
  product.variantStock = { ...(product.variantStock ?? {}), [variantKey]: effectiveStock };
  const entry: VariantStockEntry = {
    variantKey,
    status: effectiveStock,
    timestamp: now,
  };
  product.variantStockHistory = [...(product.variantStockHistory ?? []), entry];
}
