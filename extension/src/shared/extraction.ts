import type { ExtractionMethod, ExtractionAttempt, ProductMeta, StockStatus } from './types';
import { combineAvailability, normalizeAvailability } from './availability';
import { normalizeUrl } from './price';
import { isSameSize } from './size';
import { isAvailable } from '../domain/predicates';

export interface ExtractionContext {
  /** Page URL — used for variant.url match and query-param fallback. */
  pageUrl?: string;
  /** The store's own ID of the tracked variant. */
  variantId?: string;
  /** Known variant attributes (e.g. from TrackedProduct or platform_data). */
  variantAttributes?: Record<string, string>;
}

interface VariantMatchInfo {
  source: 'variant_id' | 'variant_url' | 'input_attributes' | 'url_query' | 'url_audience';
  /** Which axes the matcher actually verified (subset of variantAttributes keys). */
  knownAxes: string[];
}

/**
 * What the page's data says about the variant the user tracks. `unresolved`: not its price, e.g.
 * when it states only the price range of all variants.
 */
export type TrackedVariantStatus = 'listed' | 'not_listed' | 'unresolved';

export interface ExtractionResult {
  price: string;
  currency: string | null;
  method: ExtractionMethod;
  title?: string;
  /** Resolved attributes for the matched variant (only when matcher fired). */
  variantAttributes?: Record<string, string>;
  /** Provenance for the matched-variant resolution. */
  variantMatch?: VariantMatchInfo;
  /** List price of the same offer. */
  listPrice?: string | null;
}

interface JsonLdItem {
  '@type'?: string | string[];
  '@graph'?: unknown[];
  name?: unknown;
  offers?: unknown;
  hasVariant?: unknown[];
  [key: string]: unknown;
}

export interface ExtractionLog {
  result: ExtractionResult | null;
  attempts: ExtractionAttempt[];
  /** Stock of the tracked variant, or of the product when `ctx` identifies none. */
  availability: StockStatus;
  /** When set, the other prices on the page belong to other variants. */
  trackedVariant?: TrackedVariantStatus;
  /** Currency of the page's prices, also when `result` is null. */
  currency: string | null;
}

/** What one source on the page says. */
interface Reading {
  result: ExtractionResult | null;
  /** Null when the product can be bought but the source does not say if the tracked variant can. */
  stock: StockStatus | null;
  /** Currency of the product when there is no `result`. */
  currency?: string | null;
  trackedVariant?: TrackedVariantStatus;
  /** The product is sold as one item, without variants. */
  isSingleOffer?: boolean;
  /** Why there is no price. */
  reason?: string;
}

/**
 * The page was opened at the tracked variant. Otherwise what it says of the product as a whole is
 * about the variant it selects by default.
 */
export function isPageOfVariant(ctx: ExtractionContext, result: ExtractionResult | null): boolean {
  return (
    result?.variantMatch?.source === 'variant_url' ||
    (!!ctx.variantId &&
      !!ctx.pageUrl &&
      [...new URL(ctx.pageUrl).searchParams.values()].includes(ctx.variantId))
  );
}

export function extractWithLog(doc: Document, ctx?: ExtractionContext): ExtractionLog {
  const attempts: ExtractionLog['attempts'] = [];
  const readings: Partial<Record<ExtractionMethod, Reading>> = {};

  const methods = [
    {
      read: () => readJsonLd(doc, ctx),
      method: 'schema_jsonld' as ExtractionMethod,
      raw: () => getJsonLdRaw(doc),
    },
    {
      read: () => readOpenGraph(doc),
      method: 'open_graph' as ExtractionMethod,
      raw: () => getOpenGraphRaw(doc),
    },
    {
      read: () => readMicrodata(doc, ctx),
      method: 'microdata' as ExtractionMethod,
      raw: () => getMicrodataRaw(doc),
    },
  ];

  for (const { read, method, raw } of methods) {
    const start = performance.now();
    try {
      const reading = read();
      readings[method] = reading;
      const extraction = reading.result;
      const rawData = raw();
      const durationMs = Math.round(performance.now() - start);
      if (extraction) {
        const matchSuffix = extraction.variantMatch
          ? ` [variant: source=${extraction.variantMatch.source}, axes=${extraction.variantMatch.knownAxes.join(',') || '∅'}]`
          : '';
        const annotatedRaw = rawData
          ? rawData.slice(0, 480) + matchSuffix
          : matchSuffix
            ? matchSuffix.trim()
            : rawData;
        attempts.push({
          method,
          success: true,
          rawData: annotatedRaw,
          price: extraction.price,
          currency: extraction.currency,
          error: null,
          durationMs,
        });
      } else {
        attempts.push({
          method,
          success: false,
          rawData,
          price: null,
          currency: null,
          error: reading.reason ?? (rawData ? 'Could not parse price from data' : 'No data found'),
          durationMs,
        });
      }
    } catch (e: unknown) {
      attempts.push({
        method,
        success: false,
        rawData: raw(),
        price: null,
        currency: null,
        error: e instanceof Error ? e.message : String(e),
        durationMs: Math.round(performance.now() - start),
      });
    }
  }

  const { schema_jsonld: jsonLd, open_graph: openGraph, microdata } = readings;
  const all = [jsonLd, openGraph, microdata];
  const aboutVariant =
    all.find((r) => r?.trackedVariant === 'listed') ?? all.find((r) => r?.trackedVariant);
  const stock = [aboutVariant, jsonLd, microdata, openGraph].find(
    (r) => r && r.stock !== 'unknown'
  );
  // Some themes write "InStock" into the JSON-LD of every product.
  const isSoldOut = jsonLd?.isSingleOffer && openGraph?.stock === 'out_of_stock';
  return {
    result: aboutVariant ? aboutVariant.result : (all.find((r) => r?.result)?.result ?? null),
    attempts,
    availability: isSoldOut ? 'out_of_stock' : (stock?.stock ?? 'unknown'),
    trackedVariant: aboutVariant?.trackedVariant,
    currency:
      [aboutVariant, ...all].map((r) => r?.result?.currency ?? r?.currency).find(Boolean) ?? null,
  };
}

// --- JSON-LD ---

function readJsonLd(doc: Document, ctx?: ExtractionContext): Reading {
  let products: JsonLdItem[] = [];
  for (const script of doc.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      products.push(...flattenJsonLd(JSON.parse(script.textContent || '')).filter(isProductType));
    } catch {
      // Invalid JSON — skip this script block
    }
  }
  if (ctx && identifiesVariant(ctx)) {
    const sameName = products.filter((p) => p.name === products[0].name);
    // Some stores write each variant as a product of its own, under one name. Others state the
    // product twice, as a whole and by variant.
    const byVariant = areSeparateVariants(sameName, ctx)
      ? [{ '@type': 'ProductGroup', name: products[0].name, hasVariant: sameName }]
      : sameName.filter((p) => variantsOf(p).length > 0);
    if (byVariant.length > 0) products = [...byVariant, ...products];
  }

  let stock: Reading['stock'] = 'unknown';
  for (const product of products) {
    const reading = readProduct(product, ctx);
    if (stock === 'unknown') stock = reading.stock;
    // What follows is about another product.
    if (reading.result || reading.trackedVariant) return { ...reading, stock };
  }
  return {
    result: null,
    stock,
    reason: products.length > 0 ? 'product_schema_without_offers' : undefined,
  };
}

/** A theme and a plugin may also state the same product twice. */
function areSeparateVariants(products: JsonLdItem[], ctx: ExtractionContext): boolean {
  if (products.some((p) => p.hasVariant)) return false;
  const fields = [['sku'], ['productID'], ...trackedAttributes(ctx).map((a) => a.properties)];
  return fields.some((field) => {
    const values = products.map((p) => statedValue(p, field));
    return !values.includes(undefined) && new Set(values).size > 1;
  });
}

function toItems(value: unknown): JsonLdItem[] {
  return [value].flat(Infinity).filter((v): v is JsonLdItem => typeof v === 'object' && v !== null);
}

function flattenJsonLd(data: unknown): JsonLdItem[] {
  return toItems(data).flatMap((item) => {
    if (Array.isArray(item['@graph'])) return flattenJsonLd(item['@graph']);
    return item['mainEntity'] ? [item, ...flattenJsonLd(item['mainEntity'])] : [item];
  });
}

/** Lower-case type names. Some stores write the type as a URL: "http://schema.org/Product". */
function schemaTypes(item: JsonLdItem): string[] {
  return [item['@type']]
    .flat()
    .filter((t): t is string => typeof t === 'string')
    .map((t) => t.slice(t.lastIndexOf('/') + 1).toLowerCase());
}

function isProductGroup(item: JsonLdItem): boolean {
  return schemaTypes(item).includes('productgroup');
}

function isProductType(item: JsonLdItem): boolean {
  return isProductGroup(item) || schemaTypes(item).some((t) => PRODUCT_ITEMTYPES.includes(t));
}

const LIST_PRICE_TYPE = /(ListPrice|StrikethroughPrice|MSRP|SRP)$/i;

function isListPriceSpec(spec: JsonLdItem): boolean {
  return LIST_PRICE_TYPE.test(String(spec['priceType'] ?? ''));
}

/** The price anyone pays for one item, not a price per 100 g or for members. */
function sellingPriceSpec(offer: JsonLdItem): JsonLdItem | undefined {
  const specs = toItems(offer['priceSpecification']).filter(
    (spec) =>
      spec['price'] != null &&
      !isListPriceSpec(spec) &&
      !spec['referenceQuantity'] &&
      !spec['validForMemberTier']
  );
  return specs.find((spec) => /SalePrice$/i.test(String(spec['priceType'] ?? ''))) ?? specs[0];
}

function isAggregateOffer(offer: JsonLdItem): boolean {
  return schemaTypes(offer).includes('aggregateoffer');
}

function offerPrice(offer: JsonLdItem): { price: string; currency: string | null } | null {
  const spec = sellingPriceSpec(offer);
  const lowPrice = isAggregateOffer(offer) ? offer['lowPrice'] : null;
  const price = lowPrice ?? offer['price'] ?? spec?.['price'];
  if (price == null) return null;
  const currency = offer['priceCurrency'] ?? spec?.['priceCurrency'];
  return { price: String(price), currency: typeof currency === 'string' ? currency : null };
}

function offerListPrice(offer: JsonLdItem): string | null {
  const listSpec = toItems(offer['priceSpecification']).find(isListPriceSpec);
  const price =
    listSpec?.['price'] ?? (offer['price'] != null ? sellingPriceSpec(offer)?.['price'] : null);
  return price != null ? String(price) : null;
}

function offerStock(offer: JsonLdItem): StockStatus {
  const own = normalizeAvailability(offer['availability']);
  return own !== 'unknown' ? own : combineAvailability(toItems(offer['offers']).map(offerStock));
}

function productStock(product: JsonLdItem): StockStatus {
  const own = combineAvailability(toItems(product.offers).map(offerStock));
  return own !== 'unknown'
    ? own
    : combineAvailability(toItems(product.hasVariant).map(productStock));
}

/** Offers on several terms, e.g. new and used, and nothing that tells them apart as variants. */
function areOffersOfOneItem(offers: JsonLdItem[]): boolean {
  const differIn = (property: string) =>
    new Set(offers.map((o) => JSON.stringify(o[property]))).size > 1;
  return (
    ['seller', 'priceCurrency', 'itemCondition', 'eligibleRegion'].some(differIn) &&
    !['sku', 'productID', 'mpn', 'name', 'itemOffered', 'color', 'colour', 'size'].some(differIn)
  );
}

/** `hasVariant`, or one entry per offer when a plain Product lists its variants as offers. */
function variantsOf(product: JsonLdItem): JsonLdItem[] {
  const variants = toItems(product.hasVariant);
  if (variants.length > 0) return variants;
  const offers = toItems(product.offers).flatMap((o) => (o.offers ? toItems(o.offers) : [o]));
  // A single offer is a variant too when its URL selects one.
  const areVariants =
    (offers.length > 1 && !areOffersOfOneItem(offers)) ||
    offers.some((o) => typeof o.url === 'string' && o.url.includes('?'));
  return areVariants ? offers.map((o) => ({ ...o, offers: o })) : [];
}

export function identifiesVariant(ctx?: ExtractionContext): boolean {
  return !!ctx?.variantId || Object.keys(ctx?.variantAttributes ?? {}).length > 0;
}

/** The product's own price, else that of its first variant that has one. */
function readProductPrice(product: JsonLdItem): ExtractionResult | null {
  for (const offer of toItems(product.offers)) {
    const found = offerPrice(offer);
    if (found) return { ...found, method: 'schema_jsonld', listPrice: offerListPrice(offer) };
  }
  for (const variant of toItems(product.hasVariant)) {
    const result = readProductPrice(variant);
    if (result) return result;
  }
  return null;
}

/** An `AggregateOffer` gives the prices of all variants, not of one, unless they are the same. */
function isPriceRange(product: JsonLdItem): boolean {
  return toItems(product.offers).some(
    (o) =>
      isAggregateOffer(o) &&
      Number(o.offerCount) !== 1 &&
      Number(o.lowPrice) !== Number(o.highPrice)
  );
}

/** Price and stock of the variant `ctx` identifies, or of the product when `ctx` identifies none. */
function readProduct(product: JsonLdItem, ctx?: ExtractionContext): Reading {
  const identified = identifiesVariant(ctx);
  const resolved = ctx ? resolveVariant(product, ctx) : null;
  const whole = productStock(product);
  // Of a tracked variant the stock of the whole product says only that nothing can be bought.
  const fromWhole = identified && whole !== 'unknown' && isAvailable(whole) ? null : whole;

  if (typeof resolved === 'string') {
    return {
      result: null,
      // Stores drop sold-out variants. That the others are discontinued says less about this one.
      stock: !isAvailable(whole) ? 'out_of_stock' : null,
      currency: readProductPrice(product)?.currency,
      trackedVariant: resolved,
      reason: `variant_${resolved}`,
    };
  }

  const withTitle = (result: ExtractionResult | null) =>
    result && { ...result, title: result.title ?? asText(product.name) };

  if (!resolved) {
    const isWholeRange = toItems(product.offers).some(isAggregateOffer);
    const isInOtherWords =
      ctx && !compareVariant(product, product.name, asStated(trackedAttributes(ctx), [product]));
    return {
      result: withTitle(readProductPrice(product)),
      // "Navy" may be "Midnight Navy", but it may also be another colour.
      stock: isWholeRange || isInOtherWords ? fromWhole : whole,
      isSingleOffer: !identified && !isWholeRange && toItems(product.offers).length === 1,
    };
  }

  const { variants, match, isPartial } = resolved;
  const own = combineAvailability(variants.map(productStock));
  const stock = own === 'unknown' ? fromWhole : isPartial && isAvailable(own) ? null : own;
  const priced = variants.find((v) => toItems(v.offers).some(offerPrice));
  const hasOffers = variants.some((v) => toItems(v.offers).length > 0);
  const result = priced
    ? readVariantPrice(priced, match, variants.length === 1)
    : hasOffers || isPriceRange(product)
      ? null
      : readProductPrice({ ...product, hasVariant: undefined });

  const othersHavePrices = variantsOf(product).some((v) => toItems(v.offers).some(offerPrice));
  const isListed = result ? identified : !isAvailable(stock ?? 'unknown');
  const isUnresolved = identified && othersHavePrices;
  return {
    result: withTitle(result),
    stock,
    currency: readProductPrice(product)?.currency,
    trackedVariant: isListed ? 'listed' : isUnresolved ? 'unresolved' : undefined,
    reason: othersHavePrices ? 'variant_without_price' : 'product_schema_without_offers',
  };
}

interface VariantMatch {
  /** Every variant that fits, best first. More than one when `ctx` leaves an axis open. */
  variants: JsonLdItem[];
  match: VariantMatchInfo;
  /** The variants fit, but the page does not mention every tracked attribute. */
  isPartial?: boolean;
}

/** URL parameters that name an option. `variant` may hold any value of the variant's name. */
const QUERY_AXES: Record<string, string[]> = {
  colour: ['color', 'colour'],
  color: ['color', 'colour'],
  colorcode: ['colorCode', 'color', 'colour'],
  size: ['size'],
  variant: [],
  style: ['style'],
};

// Audience tokens read from the URL path. Order matters — more-specific tokens
// must precede generic ones so 'baby' beats 'kids' and 'big kids' beats 'kids'.
const AUDIENCE_PATH_TOKENS: Array<[RegExp, string]> = [
  [/\b(?:baby|infant)\b/i, 'baby'],
  [/\b(?:toddler|todler)\b/i, 'toddler'],
  [/\b(?:pre[-_ ]?school|preschool)\b/i, 'preschool'],
  [/\bbig[-_ ]?kids?\b/i, 'big kids'],
  [/\blittle[-_ ]?kids?\b/i, 'little kids'],
  [/\b(?:grade[-_ ]?school|gs)\b/i, 'kids'],
  [/\b(?:kids?|youth)\b/i, 'kids'],
  [/\b(?:mens?)\b/i, 'mens'],
  [/\b(?:womens?)\b/i, 'womens'],
  [/\b(?:unisex)\b/i, 'unisex'],
];

function inferAudienceFromUrl(pageUrl: string | undefined): string | null {
  if (!pageUrl) return null;
  let pathname: string;
  try {
    pathname = new URL(pageUrl).pathname.toLowerCase();
  } catch {
    return null;
  }
  for (const [pattern, token] of AUDIENCE_PATH_TOKENS) {
    if (pattern.test(pathname)) return token;
  }
  return null;
}

function variantMatchesAudience(variant: JsonLdItem, audience: string): boolean {
  const candidates: unknown[] = [
    variant['audience'],
    variant['targetAudience'],
    variant['suggestedAge'],
    variant['gender'],
    variant['targetGender'],
    variant['name'],
  ];
  for (const c of candidates) {
    const text = typeof c === 'string' ? c : (c as JsonLdItem | null)?.['name'];
    if (typeof text !== 'string') continue;
    const norm = text.toLowerCase();
    // Word start: "women" contains "men".
    if (new RegExp(`\\b${audience.replace(/s$/, '')}`).test(norm)) return true;
    if (audience === 'kids' && /\b(?:big[- ]?kids?|little[- ]?kids?)\b/i.test(norm)) return true;
  }
  return false;
}

function normaliseValue(v: unknown): string {
  return String(v ?? '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function asText(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

interface TrackedAttribute {
  key: string;
  /** The variant properties that hold this attribute. */
  properties: string[];
  value: string;
}

/** Stores name an option in their own way: "Size", "Color: Red", "options[Size]", "pa_color". */
function trackedAttributes(ctx: ExtractionContext): TrackedAttribute[] {
  return Object.entries(ctx.variantAttributes ?? {}).map(([key, value]) => {
    const name = key.replace(/^options?\[(.+)\]$|^pa_/, '$1').split(':')[0];
    const axis = normaliseAxisToken(name);
    const properties = axis === 'color' ? ['color', 'colour'] : [axis];
    return { key, properties, value: normaliseValue(value) };
  });
}

/** The value a variant states as a property: "M", 42 or `{ "@type": "SizeSpecification", name }`. */
function statedValue(variant: JsonLdItem, properties: string[]): string | undefined {
  for (const property of properties) {
    const raw = variant[property];
    const value = typeof raw === 'object' && raw !== null ? (raw as JsonLdItem).name : raw;
    if (typeof value === 'number' || (typeof value === 'string' && value.trim())) {
      return normaliseValue(value);
    }
  }
  return undefined;
}

/**
 * Takes over the page's spelling of the tracked size, unless it fits several sizes. Looks at the
 * size property, then at the parts of the variant names ("Tee - EU 42 / Red"), then at their words.
 */
function asStated(attributes: TrackedAttribute[], variants: JsonLdItem[]): TrackedAttribute[] {
  return attributes.map((attribute) => {
    if (!attribute.properties.includes('size')) return attribute;
    const names = variants.map((v) => normaliseValue(v.name));
    for (const sizes of [
      variants.map((v) => statedValue(v, attribute.properties)),
      names.flatMap((name) => name.split(/\s[-–—|/·•]\s|[,;:()|]/)),
      names.flatMap((name) => name.split(' ')),
    ]) {
      const same = new Set(
        sizes.map((s) => s?.trim()).filter((s) => s && isSameSize(s, attribute.value))
      );
      if (same.size === 1) return { ...attribute, value: [...same][0]! };
      if (same.size > 1) break;
    }
    return attribute;
  });
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Whole words: "M" is not in "Men's", "6" is not in "6.5". */
const wholeWords = (text: string) =>
  new RegExp(`(?<![\\p{L}\\p{N}'’]|\\d[.,])${escapeRegExp(text)}(?![\\p{L}\\p{N}]|[.,]\\d)`, 'gu');

/**
 * Which tracked values a variant name states. A value next to a word that is not part of the group
 * name may be a part of a longer one: "Black Sapphire" is not "Black", "M/L" is not "M".
 */
function readName(
  variant: JsonLdItem,
  groupName: unknown,
  attributes: TrackedAttribute[]
): { keys: string[]; hasOtherWords: boolean } {
  const BREAK = '\u0001';
  // One private-use character stands for each value.
  const mark = (i: number) => String.fromCharCode(0xe000 + i);
  const MARKS = '[\ue000-\uf8ff]';
  const group = normaliseValue(groupName);

  let name = normaliseValue(variant.name);
  if (group) name = name.replace(group, BREAK);
  attributes
    .map(({ value }, i) => ({ value, i }))
    .filter(({ value }) => value !== '')
    .sort((a, b) => b.value.length - a.value.length)
    .forEach(({ value, i }) => (name = name.replace(wholeWords(value), mark(i))));
  const known = [...group.split(' '), ...attributes.flatMap((a) => a.properties)];
  for (const word of known) if (word) name = name.replace(wholeWords(word), BREAK);
  name = name.replace(/\s[-–—|/·•]\s|[,;:()|]/g, BREAK);

  const before = `(?<=(?:^|${BREAK})\\s*|${MARKS}[\\s/-]*)`;
  const after = `(?=\\s*(?:$|${BREAK})|[\\s/-]*${MARKS})`;
  return {
    keys: attributes
      .filter((_, i) => new RegExp(before + mark(i) + after).test(name))
      .map(({ key }) => key),
    hasOtherWords: new RegExp(`[^${BREAK}\ue000-\uf8ff\\s/-]`).test(name),
  };
}

interface Comparison {
  variant: JsonLdItem;
  /** Keys of the attributes the variant states. */
  matched: string[];
  hasOtherWords: boolean;
}

/** Null when the variant states another value for a tracked attribute. */
function compareVariant(
  variant: JsonLdItem,
  groupName: unknown,
  attributes: TrackedAttribute[]
): Comparison | null {
  const stated = attributes.map((a) => statedValue(variant, a.properties));
  if (attributes.some((a, i) => stated[i] !== undefined && stated[i] !== a.value)) return null;
  const { keys, hasOtherWords } = readName(variant, groupName, attributes);
  return {
    variant,
    matched: attributes.map((a) => a.key).filter((k, i) => stated[i] || keys.includes(k)),
    hasOtherWords,
  };
}

/**
 * Normalise an axis token from Schema.org variesBy or platform metadata.
 * Strips Schema.org URL prefix, lowercases, aliases colour→color.
 */
export function normaliseAxisToken(raw: string): string {
  let s = raw.trim();
  s = s.replace(/^https?:\/\/schema\.org\//i, '');
  s = s.toLowerCase();
  if (s === 'colour') s = 'color';
  return s;
}

/**
 * Walks JSON-LD scripts and returns the first ProductGroup's productGroupID/@id and name.
 * Used to derive variantFamilyId when no platform-native product ID is available.
 */
export function readProductGroupIdFromJsonLd(
  doc: Document
): { id?: string; name?: string } | undefined {
  const scripts = doc.querySelectorAll('script[type="application/ld+json"]');
  for (const s of scripts) {
    try {
      const data = JSON.parse(s.textContent ?? '');
      const items = flattenJsonLd(data);
      for (const item of items) {
        if (!isProductGroup(item)) continue;
        const id =
          (typeof item.productGroupID === 'string' ? (item.productGroupID as string) : undefined) ??
          (typeof item['@id'] === 'string' ? (item['@id'] as string) : undefined);
        const name = typeof item.name === 'string' ? (item.name as string) : undefined;
        if (id || name) return { id, name };
      }
    } catch {
      /* skip malformed */
    }
  }
  return undefined;
}

/**
 * Walks JSON-LD scripts and returns the first ProductGroup's variesBy axes,
 * normalised. Used to give DOM detectors a hint about which axes to capture.
 */
export function readVariesByFromJsonLd(doc: Document): string[] | undefined {
  const scripts = doc.querySelectorAll('script[type="application/ld+json"]');
  for (const s of scripts) {
    try {
      const data = JSON.parse(s.textContent ?? '');
      const items = flattenJsonLd(data);
      for (const item of items) {
        if (!isProductGroup(item)) continue;
        if (!Array.isArray(item.variesBy)) continue;
        return item.variesBy
          .filter((v: unknown): v is string => typeof v === 'string')
          .map(normaliseAxisToken);
      }
    } catch {
      /* skip malformed */
    }
  }
  return undefined;
}

function isOfferExpired(offer: JsonLdItem, now: number): boolean {
  const v = offer['priceValidUntil'];
  if (typeof v !== 'string') return false;
  const t = Date.parse(v);
  return Number.isFinite(t) && t < now;
}

function variantHasNonExpiredOffer(variant: JsonLdItem, now: number): boolean {
  const offers = toItems(variant.offers);
  return offers.length === 0 || offers.some((o) => !isOfferExpired(o, now));
}

function variantIsInStock(variant: JsonLdItem): boolean {
  return !variant.offers || productStock(variant) === 'in_stock';
}

function variantUrls(variant: JsonLdItem, base: string): URL[] {
  const urls: URL[] = [];
  for (const raw of [variant.url, ...toItems(variant.offers).map((o) => o.url)]) {
    if (typeof raw !== 'string') continue;
    try {
      urls.push(new URL(raw, base));
    } catch {
      /* malformed URL — skip */
    }
  }
  return urls;
}

function variantHasId(variant: JsonLdItem, id: string, base: string): boolean {
  return (
    [variant.sku, variant.productID].some((v) => v != null && String(v) === id) ||
    variantUrls(variant, base).some((u) => [...u.searchParams.values()].includes(id))
  );
}

/** Variants whose URL leads to the page. A URL that also matches the page's parameters wins. */
function variantsAtUrl(
  variants: JsonLdItem[],
  pageUrl: string,
  tracksVariant: boolean
): { atUrl: JsonLdItem[]; byParameters: boolean } {
  let page: URL;
  try {
    page = new URL(normalizeUrl(pageUrl));
  } catch {
    return { atUrl: [], byParameters: false };
  }
  const path = (u: URL) => u.pathname.replace(/\/$/, '').toLowerCase();
  // Number of parameters the variant URL shares with the page; -1 when it leads elsewhere.
  const score = (u: URL): number => {
    const params = [...u.searchParams];
    if (path(u) !== path(page)) return -1;
    if (params.some(([k, v]) => page.searchParams.get(k) !== v)) return -1;
    return params.length > 0 || page.search === '' ? params.length : -1;
  };
  const scored = variants.map((variant) => ({
    variant,
    score: Math.max(-1, ...variantUrls(variant, pageUrl).map(score)),
  }));
  const best = Math.max(...scored.map((s) => s.score));
  // The bare product URL names the default variant only if nothing else does.
  const isProductUrl = variants.some((variant) =>
    variantUrls(variant, pageUrl).some((u) => u.search !== '' && path(u) === path(page))
  );
  const isDefault = best === 0 && tracksVariant && isProductUrl;
  return {
    atUrl:
      best < 0 || isDefault ? [] : scored.filter((s) => s.score === best).map((s) => s.variant),
    byParameters: best > 0,
  };
}

/** Variants that can be bought at a current price come first. */
function rankVariants(variants: JsonLdItem[]): JsonLdItem[] {
  const now = Date.now();
  return [...variants].sort(
    (a, b) =>
      Number(variantHasNonExpiredOffer(b, now)) - Number(variantHasNonExpiredOffer(a, now)) ||
      Number(variantIsInStock(b)) - Number(variantIsInStock(a))
  );
}

function differInPrice(variants: JsonLdItem[]): boolean {
  const prices = variants.flatMap((v) => toItems(v.offers).map((o) => offerPrice(o)?.price));
  return new Set(prices.filter(Boolean)).size > 1;
}

/**
 * The one place that decides which variant `ctx` means. Null when there is nothing to choose: the
 * product lists no variants, or `ctx` names none.
 */
function resolveVariant(
  product: JsonLdItem,
  ctx: ExtractionContext
): VariantMatch | 'not_listed' | 'unresolved' | null {
  const variants = variantsOf(product);
  const attributes = asStated(trackedAttributes(ctx), variants);
  const identified = identifiesVariant(ctx);
  if (variants.length === 0) return identified && isPriceRange(product) ? 'unresolved' : null;

  // 1. The variant ID, or a page URL whose parameters lead to one variant
  const { variantId, pageUrl = '' } = ctx;
  const byId = variantId ? variants.filter((v) => variantHasId(v, variantId, pageUrl)) : [];
  if (byId.length === 1) {
    return { variants: byId, match: { source: 'variant_id', knownAxes: [] } };
  }
  const { atUrl, byParameters } = variantsAtUrl(variants, pageUrl, identified);
  const byUrl: VariantMatch = {
    variants: atUrl,
    match: { source: 'variant_url', knownAxes: [] },
    isPartial: identified && atUrl.length > 1,
  };
  // The URL may name the colour only.
  const isAtUrl = byParameters && atUrl.length === 1;
  if (isAtUrl && compareVariant(atUrl[0], product.name, attributes)) return byUrl;

  // 2. The tracked attributes. A shared URL, e.g. of all sizes of one colour, only narrows them.
  if (attributes.length > 0) {
    const compared = variants
      .map((v) => compareVariant(v, product.name, attributes))
      .filter((c): c is Comparison => c !== null);
    const preferAtUrl = (found: Comparison[]) => {
      const here = found.filter((c) => atUrl.includes(c.variant));
      return (here.length > 0 ? here : found).map((c) => c.variant);
    };

    const full = preferAtUrl(compared.filter((c) => c.matched.length === attributes.length));
    if (full.length > 0) {
      return {
        variants: rankVariants(full),
        match: { source: 'input_attributes', knownAxes: attributes.map((a) => a.key) },
      };
    }

    // The page may list, say, colours only. Then the colour gives the price if all have the same.
    const mentioned = attributes.filter((a) =>
      variants.some((v) => statedValue(v, a.properties) !== undefined)
    );
    const hasOtherId = (v: JsonLdItem) =>
      !!variantId && variantUrls(v, pageUrl).some((u) => u.searchParams.has('variant'));
    const partial = preferAtUrl(
      compared.filter(
        (c) =>
          !c.hasOtherWords &&
          !hasOtherId(c.variant) &&
          mentioned.every((a) => c.matched.includes(a.key))
      )
    );
    if (partial.length > 0 && !differInPrice(partial)) {
      return {
        variants: rankVariants(partial),
        match: { source: 'input_attributes', knownAxes: [] },
        isPartial: true,
      };
    }
    return partial.length > 0 ? 'unresolved' : 'not_listed';
  }

  if (atUrl.length > 0 && atUrl.length < variants.length) {
    return identified && differInPrice(atUrl) ? 'unresolved' : byUrl;
  }
  if (identified) return 'not_listed';

  // 3. Nothing is tracked: options named in the page URL
  const params = pageUrl ? [...new URL(pageUrl).searchParams] : [];
  const inQuery = params
    .flatMap(([param, value]): TrackedAttribute[] => {
      const properties = QUERY_AXES[param.toLowerCase()];
      const key = properties?.[0] ?? 'variant';
      return properties ? [{ key, properties, value: normaliseValue(value) }] : [];
    })
    // Stores also write their own codes there: "?color=12"
    .filter((a) => variants.some((v) => (statedValue(v, a.properties) ?? a.value) === a.value));
  const compared = variants
    .map((v) => compareVariant(v, product.name, inQuery))
    .filter((c): c is Comparison => c !== null);
  const most = Math.max(0, ...compared.map((c) => c.matched.length));
  if (most > 0) {
    const best = compared.filter((c) => c.matched.length === most);
    return {
      variants: rankVariants(best.map((c) => c.variant)),
      match: { source: 'url_query', knownAxes: best[0].matched },
    };
  }

  // 4. Audience in the URL path (men's vs. baby/toddler/kids/etc.)
  const audience = inferAudienceFromUrl(pageUrl);
  const forAudience = audience ? variants.filter((v) => variantMatchesAudience(v, audience)) : [];
  return forAudience.length > 0
    ? { variants: forAudience, match: { source: 'url_audience', knownAxes: ['audience'] } }
    : null;
}

function readVariantPrice(
  variant: JsonLdItem,
  match: VariantMatchInfo,
  isOnlyMatch: boolean
): ExtractionResult | null {
  // Prefer non-expired, in-stock offers; else any.
  const now = Date.now();
  const offer = toItems(variant.offers)
    .filter(offerPrice)
    .sort(
      (a, b) =>
        Number(isOfferExpired(a, now)) - Number(isOfferExpired(b, now)) ||
        Number(!isAvailable(offerStock(a))) - Number(!isAvailable(offerStock(b)))
    )[0];

  const resolved: Record<string, string> = {};
  for (const axis of match.knownAxes) {
    const value = asText(variant[axis] ?? (axis === 'color' ? variant.colour : undefined));
    if (value !== undefined) resolved[axis] = value;
  }

  return {
    ...offerPrice(offer)!,
    method: 'schema_jsonld',
    // The name of one of several variants would name an option that nobody chose.
    title: isOnlyMatch && match.knownAxes.length > 0 ? asText(variant.name) : undefined,
    variantAttributes: Object.keys(resolved).length > 0 ? resolved : undefined,
    variantMatch: match,
    listPrice: offerListPrice(offer),
  };
}

// --- Open Graph ---

function readOpenGraph(doc: Document): Reading {
  return {
    result: extractFromOpenGraph(doc),
    stock: normalizeAvailability(
      getMetaContent(doc, 'product:availability') ?? getMetaContent(doc, 'og:availability')
    ),
  };
}

function extractFromOpenGraph(doc: Document): ExtractionResult | null {
  const priceAmount =
    getMetaContent(doc, 'product:price:amount') ?? getMetaContent(doc, 'og:price:amount');

  if (!priceAmount) return null;

  const currency =
    getMetaContent(doc, 'product:price:currency') ?? getMetaContent(doc, 'og:price:currency');

  const title = getMetaContent(doc, 'og:title') ?? undefined;

  return {
    price: priceAmount,
    currency: currency ?? null,
    method: 'open_graph',
    title,
  };
}

function getMetaContent(doc: Document, property: string): string | null {
  const el = doc.querySelector(`meta[property="${property}"]`);
  const content = el?.getAttribute('content')?.trim();
  return content || null;
}

// --- Microdata ---

// schema.org Product family. Includes the base Product type plus subtypes
// commonly seen on retail PDPs (auto, pharmacy, multi-pack listings).
const PRODUCT_ITEMTYPES = [
  'product',
  'individualproduct',
  'productmodel',
  'someproducts',
  'vehicle',
  'drug',
  'dietarysupplement',
];

function isProductItemtype(itemtype: string | null): boolean {
  if (!itemtype) return false;
  return itemtype
    .toLowerCase()
    .split(/\s+/)
    .some((tok) => {
      const last = tok.replace(/\/$/, '').split('/').pop() ?? '';
      return PRODUCT_ITEMTYPES.includes(last);
    });
}

// Minimum normalised length for either side of a substring comparison of name and title.
// Prevents trivially short product names ("TV", "Hat", "iPad") from
// matching unrelated titles in the disambiguation tie-break.
const MIN_NAME_MATCH_LENGTH = 8;

export function isNameTitleMatch(name: string, title: string): boolean {
  const a = normaliseValue(name);
  const b = normaliseValue(title);
  // "Hat | Shop" is about the hat.
  if (b.split(/\s+[|–—-]\s+/).includes(a)) return true;
  if (a.length < MIN_NAME_MATCH_LENGTH || b.length < MIN_NAME_MATCH_LENGTH) return false;
  return a.includes(b) || b.includes(a);
}

function collectPageTitles(doc: Document): string[] {
  const ogTitle =
    doc.querySelector('meta[property="og:title"]')?.getAttribute('content')?.trim() ?? '';
  const docTitle = doc.title?.trim() ?? '';
  return [ogTitle, docTitle].filter((s) => s.length > 0);
}

function scopeNameMatchesAny(scope: Element, titles: string[]): boolean {
  // The scope's own name comes first: a breadcrumb or brand inside it has a name too.
  const names = Array.from(scope.querySelectorAll('[itemprop="name"]'));
  const nameEl = names.find((el) => el.closest('[itemscope]') === scope) ?? names[0];
  const name = (
    nameEl?.getAttribute('content') ??
    (nameEl as HTMLElement | null)?.innerText ??
    nameEl?.textContent ??
    ''
  ).trim();
  if (!name) return false;
  return titles.some((title) => isNameTitleMatch(name, title));
}

function findProductScopes(doc: Document): Element[] {
  return Array.from(doc.querySelectorAll('[itemscope]')).filter((el) =>
    isProductItemtype(el.getAttribute('itemtype'))
  );
}

function findProductPriceElement(doc: Document): Element | null {
  const productScopes = findProductScopes(doc);
  const scopesWithPrice = productScopes
    .map((scope) => ({ scope, priceEl: scope.querySelector('[itemprop="price"]') }))
    .filter((x): x is { scope: Element; priceEl: Element } => x.priceEl !== null);

  if (scopesWithPrice.length === 0) {
    return doc.querySelector('[itemprop="price"]');
  }

  const titles = collectPageTitles(doc);

  // A single priced scope is often a cross-sell add-on (warranty, accessory).
  // Without title evidence to verify it belongs to the page's main product,
  // refuse rather than guess. Pages with no title metadata fall through to
  // accept — preserves legacy behaviour for metadata-poor microdata-only sites.
  if (scopesWithPrice.length === 1) {
    if (titles.length === 0) return scopesWithPrice[0].priceEl;
    return scopeNameMatchesAny(scopesWithPrice[0].scope, titles)
      ? scopesWithPrice[0].priceEl
      : null;
  }

  if (titles.length === 0) return null;
  const matching = scopesWithPrice.filter(({ scope }) => scopeNameMatchesAny(scope, titles));
  if (matching.length !== 1) return null;
  return matching[0].priceEl;
}

function microdataValue(el: Element): string | null {
  return el.getAttribute('content') ?? el.getAttribute('href') ?? el.textContent;
}

/** The item as JSON-LD would state it. A price inside a nested item is not the price of this one. */
function microdataItem(scope: Element): JsonLdItem {
  return Object.fromEntries(
    Array.from(scope.querySelectorAll('[itemprop]'))
      .filter((el) => el.parentElement!.closest('[itemscope]') === scope)
      .map((el) => [
        el.getAttribute('itemprop'),
        el.hasAttribute('itemscope') ? microdataItem(el) : microdataValue(el)?.trim(),
      ])
  );
}

function readMicrodata(doc: Document, ctx?: ExtractionContext): Reading {
  const product = findProductPriceElement(doc)?.closest('[itemscope]:not([itemprop="offers"])');
  const offers = Array.from(product?.querySelectorAll('[itemprop="offers"][itemscope]') ?? []);
  if (identifiesVariant(ctx) && offers.length > 1) {
    // One offer per variant, as in JSON-LD
    const reading = readProduct({ offers: offers.map(microdataItem) }, ctx);
    const { result } = reading;
    return { ...reading, result: result && { ...result, method: 'microdata' } };
  }
  return { result: extractFromMicrodata(doc), stock: extractMicrodataAvailability(doc) };
}

function extractFromMicrodata(doc: Document): ExtractionResult | null {
  const priceEl = findProductPriceElement(doc);
  if (!priceEl) return null;

  const price =
    priceEl.getAttribute('content')?.trim() ||
    (priceEl as HTMLElement).innerText?.trim() ||
    priceEl.textContent?.trim();

  if (!price) return null;

  const offerScope = priceEl.closest('[itemscope]');
  const currencyEl = offerScope?.querySelector('[itemprop="priceCurrency"]');
  const currency = currencyEl?.getAttribute('content')?.trim() ?? null;

  return {
    price,
    currency,
    method: 'microdata',
  };
}

// --- Raw data sniffing for diagnostics ---

function getJsonLdRaw(doc: Document): string | null {
  const scripts = doc.querySelectorAll('script[type="application/ld+json"]');
  if (scripts.length === 0) return null;
  const texts = Array.from(scripts).map((s) => s.textContent?.trim() ?? '');
  return texts.join('\n').slice(0, 500);
}

function getOpenGraphRaw(doc: Document): string | null {
  const tags = doc.querySelectorAll('meta[property^="product:price"], meta[property^="og:price"]');
  if (tags.length === 0) return null;
  return Array.from(tags)
    .map((t) => `${t.getAttribute('property')}="${t.getAttribute('content')}"`)
    .join('; ')
    .slice(0, 500);
}

function getMicrodataRaw(doc: Document): string | null {
  const el = findProductPriceElement(doc);
  if (!el) return null;
  return (el.getAttribute('content') || el.textContent?.trim() || '').slice(0, 500);
}

// Re-export from canonical location
export { normalizeAvailability } from './availability';

// --- Product Metadata Extraction ---

function extractMetaFromJsonLd(items: JsonLdItem[], meta: ProductMeta): void {
  for (const item of items) {
    if (isProductType(item)) {
      if (item['image'] && !meta.imageUrl) {
        const img = item['image'];
        meta.imageUrl =
          typeof img === 'string'
            ? img
            : Array.isArray(img)
              ? String(img[0])
              : String((img as JsonLdItem)['url'] ?? (img as JsonLdItem)['contentUrl']);
      }
      const brand = item['brand'];
      if (typeof brand === 'string') meta.brand = brand;
      else if (brand && typeof brand === 'object')
        meta.brand =
          typeof (brand as JsonLdItem)['name'] === 'string'
            ? String((brand as JsonLdItem)['name'])
            : undefined;

      const aggRating = item['aggregateRating'] as JsonLdItem | undefined;
      if (aggRating) {
        const val = parseFloat(String(aggRating['ratingValue']));
        const cnt = parseInt(String(aggRating['reviewCount'] || aggRating['ratingCount']), 10);
        if (!isNaN(val)) meta.rating = { value: val, count: isNaN(cnt) ? 0 : cnt };
      }

      // For discount detection
      const listPrice = toItems(item.offers).map(offerListPrice)[0];
      if (listPrice) meta.listPrice ??= listPrice;

      // Extract per-variant availability from ProductGroup.hasVariant
      if (Array.isArray(item['hasVariant'])) {
        const variantAvail: Record<string, string> = {};
        for (const variant of item['hasVariant'] as JsonLdItem[]) {
          const variantName =
            typeof variant['name'] === 'string'
              ? (variant['name'] as string)
              : typeof variant['sku'] === 'string'
                ? (variant['sku'] as string)
                : null;
          if (!variantName) continue;
          const variantOffers = variant['offers'] as JsonLdItem | JsonLdItem[] | undefined;
          if (variantOffers) {
            const variantOffer = (
              Array.isArray(variantOffers) ? variantOffers[0] : variantOffers
            ) as JsonLdItem;
            const varAvail = variantOffer['availability'];
            if (typeof varAvail === 'string') {
              variantAvail[variantName] = varAvail
                .replace('https://schema.org/', '')
                .replace('http://schema.org/', '');
            }
          }
        }
        if (Object.keys(variantAvail).length > 0) {
          meta.variantAvailability = variantAvail;
        }
      }

      if (typeof item['description'] === 'string' && !meta.description) {
        meta.description = (item['description'] as string).slice(0, 200);
      }
    }

    if (item['@type'] === 'BreadcrumbList' && Array.isArray(item['itemListElement'])) {
      const crumbs = (
        item['itemListElement'] as Array<{
          position?: number;
          name?: string;
          item?: { name?: string };
        }>
      )
        .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
        .map((el) => el.name || el.item?.name)
        .filter((n): n is string => !!n);
      if (crumbs.length > 0) meta.categoryPath = crumbs;
    }

    if (
      item['@type'] === 'Organization' ||
      item['@type'] === 'Store' ||
      item['@type'] === 'OnlineStore'
    ) {
      meta.organization = {};
      if (typeof item['name'] === 'string') meta.organization.name = item['name'] as string;
      if (item['logo']) {
        const logo = item['logo'];
        meta.organization.logoUrl =
          typeof logo === 'string'
            ? logo
            : String((logo as JsonLdItem)['url'] ?? (logo as JsonLdItem)['contentUrl']);
      }
      if (item['address']) {
        const address = item['address'];
        const addr =
          typeof address === 'string'
            ? address
            : [
                (address as JsonLdItem)['streetAddress'],
                (address as JsonLdItem)['addressLocality'],
                (address as JsonLdItem)['addressRegion'],
                (address as JsonLdItem)['postalCode'],
                (address as JsonLdItem)['addressCountry'],
              ]
                .filter(Boolean)
                .join(', ');
        if (addr) meta.organization.address = addr;

        if (typeof address === 'object') {
          const rawCountry = (address as JsonLdItem)['addressCountry'];
          if (typeof rawCountry === 'string' && /^[A-Z]{2}$/i.test(rawCountry)) {
            meta.addressCountry = rawCountry.toUpperCase();
          }
        }
      }
      if (typeof item['telephone'] === 'string')
        meta.organization.telephone = item['telephone'] as string;
      if (typeof item['email'] === 'string') meta.organization.email = item['email'] as string;
      if (Array.isArray(item['sameAs']))
        meta.organization.socialProfiles = item['sameAs'] as string[];
      const vatOrTax = item['vatID'] || item['taxID'];
      if (vatOrTax) meta.organization.vatId = String(vatOrTax);
      if (typeof item['foundingDate'] === 'string')
        meta.organization.foundingDate = item['foundingDate'] as string;

      if (item['hasMerchantReturnPolicy']) {
        const policies = item['hasMerchantReturnPolicy'];
        const policy = (Array.isArray(policies) ? policies[0] : policies) as JsonLdItem;
        meta.organization.returnPolicy = {};
        if (policy['merchantReturnDays'] != null) {
          meta.organization.returnPolicy.days = parseInt(String(policy['merchantReturnDays']), 10);
        }
        if (typeof policy['returnFees'] === 'string') {
          meta.organization.returnPolicy.freeReturn =
            policy['returnFees'] === 'https://schema.org/FreeReturn' ||
            policy['returnFees'] === 'http://schema.org/FreeReturn';
        }
        if (typeof policy['returnMethod'] === 'string') {
          meta.organization.returnPolicy.method = (policy['returnMethod'] as string)
            .replace('https://schema.org/', '')
            .replace('http://schema.org/', '');
        }
        if (typeof policy['refundType'] === 'string') {
          meta.organization.returnPolicy.refundType = (policy['refundType'] as string)
            .replace('https://schema.org/', '')
            .replace('http://schema.org/', '');
        }
      }
    }
  }
}

function extractMetaFromMicrodata(doc: Document, meta: ProductMeta): void {
  if (!meta.imageUrl) {
    const imgEl = doc.querySelector('[itemprop="image"]');
    meta.imageUrl = imgEl?.getAttribute('src') || imgEl?.getAttribute('content') || undefined;
  }
  if (!meta.brand) {
    const brandEl = doc.querySelector('[itemprop="brand"]');
    meta.brand =
      brandEl?.getAttribute('content')?.trim() ||
      (brandEl as HTMLElement)?.innerText?.trim() ||
      undefined;
  }
}

export function extractProductMeta(doc: Document): ProductMeta {
  const meta: ProductMeta = {};

  const ogImage = getMetaContent(doc, 'og:image');
  if (ogImage) meta.imageUrl = ogImage;

  const ogDesc = getMetaContent(doc, 'og:description');
  if (ogDesc) meta.description = ogDesc;

  const ogSiteName = getMetaContent(doc, 'og:site_name');
  if (ogSiteName) meta.siteName = ogSiteName;

  const scripts = doc.querySelectorAll('script[type="application/ld+json"]');
  for (const script of scripts) {
    try {
      const data = JSON.parse(script.textContent || '');
      const items = flattenJsonLd(data);
      extractMetaFromJsonLd(items, meta);
    } catch {
      // Invalid JSON — skip
    }
  }

  extractMetaFromMicrodata(doc, meta);

  const availability = extractStructuredAvailability(doc);
  if (availability !== 'unknown') meta.availability = availability;

  return meta;
}

function extractMicrodataAvailability(doc: Document): StockStatus {
  const readAll = (root: ParentNode, nested: Element[] = []): StockStatus[] =>
    Array.from(root.querySelectorAll('[itemprop="availability"]'))
      .filter((el) => !nested.some((scope) => scope.contains(el)))
      .map((el) => normalizeAvailability(microdataValue(el)));
  const titles = collectPageTitles(doc);
  const products = findProductScopes(doc);
  const main = products.filter((scope) => scopeNameMatchesAny(scope, titles));
  if (main.length === 1) {
    const nested = products.filter((scope) => scope !== main[0] && main[0].contains(scope));
    return combineAvailability(readAll(main[0], nested));
  }
  // The main product is not known: trust the page only when all its products agree.
  const statuses = new Set(readAll(doc));
  return statuses.size === 1 ? [...statuses][0] : 'unknown';
}

/**
 * Structured (high-confidence) availability. With `ctx` it is the stock of the variant `ctx`
 * identifies; without, a product is in stock when any of its variants is. Returns 'unknown' when
 * the page does not say.
 */
export function extractStructuredAvailability(doc: Document, ctx?: ExtractionContext): StockStatus {
  return extractWithLog(doc, ctx).availability;
}
