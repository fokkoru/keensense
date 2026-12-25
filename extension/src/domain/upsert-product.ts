import type { TrackedProduct, StockStatus } from '../shared/types';
import type { ProductObservation } from '../shared/observation';
import { classifyText } from '../shared/availability';
import { isNameTitleMatch } from '../shared/extraction';
import { observedAmount, extractCurrency, isOtherCurrency, normalizeUrl } from '../shared/price';
import { detectCountryFromUrl } from '../shared/country-detector';
import { isAvailable, isCheckable } from './predicates';
import { MAX_PRICE_HISTORY, MAX_STOCK_HISTORY } from './constants';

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

type Identity = Pick<TrackedProduct, 'url' | 'title' | 'variantId' | 'variantAttributes'>;

function isSame(a: Identity, b: Identity): boolean {
  const [pageA, pageB] = [normalizeUrl(a.url), normalizeUrl(b.url)];
  if (pageA.split('?')[0] !== pageB.split('?')[0]) return false;
  if (a.variantId && b.variantId) return a.variantId === b.variantId;

  // Without two IDs the options decide: the platform reader may have learned to tell the ID since.
  const options = buildVariantKey(a.variantAttributes);
  if (options !== buildVariantKey(b.variantAttributes)) return false;
  if (!options) return pageA === pageB && !a.variantId && !b.variantId;
  // The query may name the option, but in some shops it names the product. Titles are compared
  // loosely: the popup takes the name in the page's data, the picker the page title.
  return (
    pageA === pageB || isNameTitleMatch(a.title, b.title) || isNameTitleMatch(b.title, a.title)
  );
}

/** The product, of the same variant, that the observation is about. */
export function findTracked(
  { url, title, variant }: Pick<ProductObservation, 'url' | 'title' | 'variant'>,
  products: TrackedProduct[]
): TrackedProduct | undefined {
  return findSame(
    {
      url,
      title: title ?? '',
      variantId: variant.id ?? undefined,
      variantAttributes: variant.attributes,
    },
    products
  );
}

/** The product of the same page and variant. */
export function findSame(wanted: Identity, products: TrackedProduct[]): TrackedProduct | undefined {
  const same = products.filter((product) => isSame(product, wanted));
  return same.find((product) => !product.variantId === !wanted.variantId) ?? same[0];
}

/**
 * Whether a check would now save another price. Only prices read in the same way are compared: one
 * that the user picked may differ from the page's data at every visit.
 */
export function isPriceOutdated(
  product: TrackedProduct,
  { price }: Pick<ProductObservation, 'price'>
): boolean {
  const amount = observedAmount({ price });
  return (
    isCheckable(product) &&
    amount !== null &&
    amount !== product.currentPrice &&
    price.method === product.extractionMethod &&
    !isOtherCurrency(product.currency, price.currency)
  );
}

/** `current` with the history and the starting price of the same product when it was tracked before. */
export function joinPast(current: TrackedProduct, past: TrackedProduct): TrackedProduct {
  if (isOtherCurrency(current.currency, past.currency)) return current;
  const [older, newer] = past.createdAt <= current.createdAt ? [past, current] : [current, past];
  return {
    ...current,
    createdAt: older.createdAt,
    // Tracked for its stock only, it has no price that this could be compared with.
    originalPrice:
      current.currentPrice === null ? null : (older.originalPrice ?? newer.originalPrice),
    priceHistory: joinHistory(past.priceHistory, current.priceHistory).slice(-MAX_PRICE_HISTORY),
    stockHistory: joinHistory(past.stockHistory, current.stockHistory).slice(-MAX_STOCK_HISTORY),
  };
}

/** An undo that runs twice joins the same entries again, so each time is kept once. */
function joinHistory<T extends { timestamp: number }>(past: T[] = [], current: T[] = []): T[] {
  const byTime = new Map([...past, ...current].map((entry) => [entry.timestamp, entry]));
  return [...byTime.values()].sort((a, b) => a.timestamp - b.timestamp);
}

export function upsertTrackedProduct(
  observation: ProductObservation,
  products: TrackedProduct[],
  ctx: UpsertContext,
  now: number,
  idFactory: () => string
): TrackProductOutcome {
  const normalizedUrl = normalizeUrl(observation.url);
  const existing = findTracked(observation, products);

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
  if (obs.price.method === 'dom_selector') existing.isPricePicked = true;
  else delete existing.isPricePicked;
  existing.title = obs.title || existing.title;
  if (isOtherCurrency(existing.currency, currency)) {
    existing.originalPrice = null;
    existing.priceHistory = [];
    existing.createdAt = now;
    delete existing.targetPrice;
  }
  existing.originalPrice ??= price;
  existing.currentPrice = price;
  delete existing.trackingMode;
  if (currency) existing.currency = currency;
  existing.priceHistory.push({ price, timestamp: now });
  existing.consecutiveErrors = 0;
  existing.status = 'active';
  // The page is open in front of the user, so it is neither gone nor, unless it says so, discontinued.
  const stock = deriveEffectiveStock(obs, 'priced');
  if (stock !== 'unknown' || existing.currentStock === 'discontinued') {
    if (stock !== existing.currentStock) {
      existing.currentStock = stock;
      existing.stockHistory = [...(existing.stockHistory ?? []), { status: stock, timestamp: now }];
      existing.lastStockChangedAt = now;
    }
  }
  if (existing.pausedReason !== 'user' && stock !== 'discontinued') delete existing.pausedReason;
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
  if (obs.targetPrice != null) existing.targetPrice = obs.targetPrice;
  if (obs.targetPrice != null || isAvailable(existing.currentStock)) {
    delete existing.isTargetUnreported;
  }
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
    ...(obs.price.method === 'dom_selector' ? { isPricePicked: true } : {}),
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
