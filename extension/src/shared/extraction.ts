import type { ExtractionMethod, ExtractionAttempt, ProductMeta, StockStatus } from './types';

export interface ExtractionContext {
  /** Page URL — used for variant.url match and query-param fallback. */
  pageUrl?: string;
  /** Known variant attributes (e.g. from TrackedProduct or platform_data). */
  variantAttributes?: Record<string, string>;
}

export interface VariantMatchInfo {
  source: 'variant_url' | 'input_attributes' | 'url_query' | 'url_audience' | 'fallback';
  confidence: 'high' | 'medium' | 'low';
  /** Which axes the matcher actually verified (subset of variantAttributes keys). */
  knownAxes: string[];
  /** True only when the matcher resolved every axis discovered on the ProductGroup. */
  selectedVariantComplete: boolean;
}

export interface ExtractionResult {
  price: string;
  currency: string | null;
  method: ExtractionMethod;
  title?: string;
  /** Resolved attributes for the matched variant (only when matcher fired). */
  variantAttributes?: Record<string, string>;
  /** Provenance for the matched-variant resolution. */
  variantMatch?: VariantMatchInfo;
  /** List price from the matched offer's priceSpecification/highPrice (not from siblings). */
  listPrice?: string | null;
  /** Schema.org availability from the matched offer (raw, post-namespace strip). */
  availability?: string | null;
}

interface JsonLdItem {
  '@type'?: string | string[];
  '@graph'?: unknown[];
  name?: unknown;
  offers?: unknown;
  hasVariant?: unknown[];
  [key: string]: unknown;
}

export function extractStructuredPrice(
  doc: Document,
  ctx?: ExtractionContext
): ExtractionResult | null {
  return extractWithLog(doc, ctx).result;
}

export interface ExtractionLog {
  result: ExtractionResult | null;
  attempts: ExtractionAttempt[];
}

export function extractWithLog(doc: Document, ctx?: ExtractionContext): ExtractionLog {
  const attempts: ExtractionLog['attempts'] = [];
  let result: ExtractionResult | null = null;

  let jsonLdReason: JsonLdReason | undefined;

  const methods = [
    {
      extract: () => {
        const detailed = extractFromJsonLdDetailed(doc, ctx);
        jsonLdReason = detailed.reason;
        return detailed.result;
      },
      method: 'schema_jsonld' as ExtractionMethod,
      raw: () => getJsonLdRaw(doc),
    },
    {
      extract: () => extractFromOpenGraph(doc),
      method: 'open_graph' as ExtractionMethod,
      raw: () => getOpenGraphRaw(doc),
    },
    {
      extract: () => extractFromMicrodata(doc),
      method: 'microdata' as ExtractionMethod,
      raw: () => getMicrodataRaw(doc),
    },
  ];

  for (const { extract, method, raw } of methods) {
    const start = performance.now();
    try {
      const extraction = extract();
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
        if (!result) result = extraction;
      } else {
        const reason = method === 'schema_jsonld' ? jsonLdReason : undefined;
        attempts.push({
          method,
          success: false,
          rawData,
          price: null,
          currency: null,
          error: reason ?? (rawData ? 'Could not parse price from data' : 'No data found'),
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

  return { result, attempts };
}

// --- JSON-LD ---

type JsonLdReason = 'product_schema_without_offers';

interface DetailedJsonLdResult {
  result: ExtractionResult | null;
  reason?: JsonLdReason;
}

function extractFromJsonLdDetailed(doc: Document, ctx?: ExtractionContext): DetailedJsonLdResult {
  const scripts = doc.querySelectorAll('script[type="application/ld+json"]');
  let sawProductWithoutPrice = false;

  for (const script of scripts) {
    try {
      const data = JSON.parse(script.textContent || '');
      const items = flattenJsonLd(data);

      for (const item of items) {
        if (!isProductType(item)) continue;

        const result = extractPriceFromProduct(item, ctx);
        if (result) {
          return {
            result: {
              ...result,
              method: 'schema_jsonld',
              title:
                result.title ??
                (typeof item['name'] === 'string' ? (item['name'] as string) : undefined),
            },
          };
        }
        sawProductWithoutPrice = true;
      }
    } catch {
      // Invalid JSON — skip this script block
    }
  }
  return {
    result: null,
    reason: sawProductWithoutPrice ? 'product_schema_without_offers' : undefined,
  };
}

function flattenJsonLd(data: unknown): JsonLdItem[] {
  if (Array.isArray(data)) return data.flatMap(flattenJsonLd);
  if (typeof data === 'object' && data !== null) {
    const obj = data as JsonLdItem;
    if (Array.isArray(obj['@graph'])) {
      return obj['@graph'].flatMap(flattenJsonLd);
    }
    return [obj];
  }
  return [];
}

function isProductType(item: JsonLdItem): boolean {
  const type = item['@type'];
  if (typeof type === 'string') return type === 'Product' || type === 'ProductGroup';
  if (Array.isArray(type)) return type.includes('Product') || type.includes('ProductGroup');
  return false;
}

function isProductGroup(item: JsonLdItem): boolean {
  const type = item['@type'];
  if (typeof type === 'string') return type === 'ProductGroup';
  if (Array.isArray(type)) return type.includes('ProductGroup');
  return false;
}

function extractPriceFromProduct(
  product: JsonLdItem,
  ctx?: ExtractionContext
): ExtractionResult | null {
  // ProductGroup with ctx and hasVariant → try matched variant first
  if (
    isProductGroup(product) &&
    Array.isArray(product.hasVariant) &&
    product.hasVariant.length > 0 &&
    ctx
  ) {
    const match = pickBestVariant(product, ctx);
    if (match) {
      const variantResult = extractFromMatchedVariant(match.variant, match.match);
      if (variantResult) return variantResult;
    }
  }

  // Top-level offer (Aggregate or concrete) — unchanged path
  const offers = product.offers as JsonLdItem | JsonLdItem[] | undefined;
  if (offers) {
    const offerList = Array.isArray(offers) ? offers : [offers];

    for (const offer of offerList) {
      if (offer['@type'] === 'AggregateOffer' && offer['lowPrice'] != null) {
        return {
          price: String(offer['lowPrice']),
          currency:
            typeof offer['priceCurrency'] === 'string' ? (offer['priceCurrency'] as string) : null,
          method: 'schema_jsonld',
        };
      }

      if (offer['price'] != null) {
        return {
          price: String(offer['price']),
          currency:
            typeof offer['priceCurrency'] === 'string' ? (offer['priceCurrency'] as string) : null,
          method: 'schema_jsonld',
        };
      }
    }
  }

  // hasVariant fallback (no ctx, or ctx didn't match) → first-priced variant, document order
  if (Array.isArray(product.hasVariant)) {
    for (const variant of product.hasVariant) {
      const result = extractPriceFromProduct(variant as JsonLdItem, undefined);
      if (result) return result;
    }
  }

  return null;
}

interface VariantMatch {
  variant: JsonLdItem;
  match: VariantMatchInfo;
}

const QUERY_AXIS_MAP: Record<string, string[]> = {
  // URL query key (lower) → candidate variant property names
  colour: ['color', 'colour'],
  color: ['color', 'colour'],
  colorcode: ['color', 'colour', 'colorCode'],
  size: ['size'],
  variant: ['name', 'sku'],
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
    if (norm.includes(audience) || norm.includes(audience.replace(/s$/, ''))) return true;
    if (audience === 'kids' && /\b(?:big[- ]?kids?|little[- ]?kids?)\b/i.test(norm)) return true;
  }
  return false;
}

function normaliseValue(v: unknown): string {
  return String(v ?? '')
    .toLowerCase()
    .trim();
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

function discoverAxes(productGroup: JsonLdItem): string[] {
  const declared = productGroup['variesBy'];
  if (Array.isArray(declared)) {
    return declared.filter((v): v is string => typeof v === 'string').map(normaliseAxisToken);
  }
  // Dynamic discovery: walk hasVariant and find string-valued scalar fields whose values vary.
  const variants = (productGroup.hasVariant as JsonLdItem[]) ?? [];
  const valuesByField = new Map<string, Set<string>>();
  for (const v of variants) {
    for (const [k, val] of Object.entries(v)) {
      if (typeof val !== 'string') continue;
      if (k.startsWith('@')) continue;
      if (k === 'url' || k === 'sku' || k === 'image' || k === 'description') continue;
      let bucket = valuesByField.get(k);
      if (!bucket) {
        bucket = new Set();
        valuesByField.set(k, bucket);
      }
      bucket.add(val);
    }
  }
  return Array.from(valuesByField.entries())
    .filter(([, set]) => set.size > 1)
    .map(([k]) => k.toLowerCase());
}

function isOfferExpired(offer: JsonLdItem, now: number): boolean {
  const v = offer['priceValidUntil'];
  if (typeof v !== 'string') return false;
  const t = Date.parse(v);
  return Number.isFinite(t) && t < now;
}

function variantHasNonExpiredOffer(variant: JsonLdItem, now: number): boolean {
  const offers = variant['offers'] as JsonLdItem | JsonLdItem[] | undefined;
  if (!offers) return true;
  const list = Array.isArray(offers) ? offers : [offers];
  return list.some((o) => !isOfferExpired(o, now));
}

function variantIsInStock(variant: JsonLdItem): boolean {
  const offers = variant['offers'] as JsonLdItem | JsonLdItem[] | undefined;
  if (!offers) return true;
  const list = Array.isArray(offers) ? offers : [offers];
  return list.some((o) => {
    const a = o['availability'];
    return typeof a === 'string' && /InStock/i.test(a);
  });
}

function pickBestVariant(productGroup: JsonLdItem, ctx: ExtractionContext): VariantMatch | null {
  const variants = productGroup.hasVariant as JsonLdItem[] | undefined;
  if (!Array.isArray(variants) || variants.length === 0) return null;

  // 1. Exact variant.url match (highest signal — preserves query so it actually disambiguates)
  if (ctx.pageUrl) {
    const norm = (u: string) => u.split('#')[0].replace(/\/$/, '').toLowerCase();
    const target = norm(ctx.pageUrl);
    for (const v of variants) {
      if (typeof v.url === 'string' && norm(v.url as string) === target) {
        return {
          variant: v,
          match: {
            source: 'variant_url',
            confidence: 'high',
            knownAxes: [],
            selectedVariantComplete: true,
          },
        };
      }
    }
  }

  const axes = discoverAxes(productGroup);

  // 2. All-key attribute match against ctx.variantAttributes
  if (ctx.variantAttributes && Object.keys(ctx.variantAttributes).length > 0) {
    const ranked = scoreByAttributes(variants, ctx.variantAttributes, axes);
    if (
      ranked.length > 0 &&
      ranked[0].matched.length === Object.keys(ctx.variantAttributes).length
    ) {
      const top = ranked[0];
      return {
        variant: top.variant,
        match: {
          source: 'input_attributes',
          confidence: 'high',
          knownAxes: top.matched,
          selectedVariantComplete: top.matched.length === axes.length,
        },
      };
    }
    // Partial attribute match falls through to URL query, then weakens.
  }

  // 3. URL query-param fallback
  if (ctx.pageUrl) {
    const queryAttrs: Record<string, string> = {};
    try {
      const params = new URL(ctx.pageUrl).searchParams;
      for (const [rawKey, rawVal] of params) {
        const candidates = QUERY_AXIS_MAP[rawKey.toLowerCase()];
        if (!candidates) continue;
        for (const propName of candidates) {
          if (!queryAttrs[propName]) queryAttrs[propName] = rawVal;
        }
      }
    } catch {
      /* malformed URL — skip */
    }
    if (Object.keys(queryAttrs).length > 0) {
      const ranked = scoreByAttributes(variants, queryAttrs, axes);
      if (ranked.length > 0 && ranked[0].matched.length > 0) {
        const top = ranked[0];
        const queryAxisCount = Object.keys(queryAttrs).length;
        return {
          variant: top.variant,
          match: {
            source: 'url_query',
            confidence: top.matched.length === queryAxisCount ? 'medium' : 'low',
            knownAxes: top.matched,
            selectedVariantComplete: top.matched.length === axes.length,
          },
        };
      }
    }
  }

  // 3.5. URL-path audience token (men's vs. baby/toddler/kids/etc.)
  const audience = inferAudienceFromUrl(ctx.pageUrl);
  if (audience) {
    const matches = variants.filter((v) => variantMatchesAudience(v, audience));
    if (matches.length > 0) {
      if (ctx.variantAttributes && Object.keys(ctx.variantAttributes).length > 0) {
        const ranked = scoreByAttributes(matches, ctx.variantAttributes, axes);
        if (ranked.length > 0) {
          return {
            variant: ranked[0].variant,
            match: {
              source: 'url_audience',
              confidence: 'medium',
              knownAxes: ['audience', ...ranked[0].matched],
              selectedVariantComplete: false,
            },
          };
        }
      }
      return {
        variant: matches[0],
        match: {
          source: 'url_audience',
          confidence: 'low',
          knownAxes: ['audience'],
          selectedVariantComplete: false,
        },
      };
    }
  }

  // 4. Fallback — caller falls back to legacy first-priced-variant behaviour.
  return null;
}

interface RankedVariant {
  variant: JsonLdItem;
  matched: string[];
}

function scoreByAttributes(
  variants: JsonLdItem[],
  attrs: Record<string, string>,
  _axes: string[]
): RankedVariant[] {
  const now = Date.now();
  const scored: Array<{
    rv: RankedVariant;
    expired: boolean;
    outOfStock: boolean;
    idx: number;
  }> = [];

  variants.forEach((v, idx) => {
    const matched: string[] = [];
    for (const [k, expected] of Object.entries(attrs)) {
      const norm = normaliseValue(expected);
      if (typeof v[k] === 'string' && normaliseValue(v[k]) === norm) {
        matched.push(k);
        continue;
      }
      const alias = k === 'color' ? 'colour' : k === 'colour' ? 'color' : null;
      if (alias && typeof v[alias] === 'string' && normaliseValue(v[alias]) === norm) {
        matched.push(k);
        continue;
      }
      if (typeof v.name === 'string' && normaliseValue(v.name).includes(norm)) {
        matched.push(k);
      }
    }
    if (matched.length > 0) {
      scored.push({
        rv: { variant: v, matched },
        expired: !variantHasNonExpiredOffer(v, now),
        outOfStock: !variantIsInStock(v),
        idx,
      });
    }
  });

  // Tiebreakers: more axes matched > non-expired > in-stock > document order
  const anyNonExpired = scored.some((s) => !s.expired);
  scored.sort((a, b) => {
    if (b.rv.matched.length !== a.rv.matched.length)
      return b.rv.matched.length - a.rv.matched.length;
    if (anyNonExpired && a.expired !== b.expired) return a.expired ? 1 : -1;
    if (a.outOfStock !== b.outOfStock) return a.outOfStock ? 1 : -1;
    return a.idx - b.idx;
  });

  return scored.map((s) => s.rv);
}

function extractFromMatchedVariant(
  variant: JsonLdItem,
  match: VariantMatchInfo
): ExtractionResult | null {
  const offers = variant['offers'] as JsonLdItem | JsonLdItem[] | undefined;
  if (!offers) return null;
  const offerList = Array.isArray(offers) ? offers : [offers];

  // Prefer non-expired, in-stock offers; else any.
  const now = Date.now();
  const sorted = [...offerList].sort((a, b) => {
    const aExp = isOfferExpired(a, now) ? 1 : 0;
    const bExp = isOfferExpired(b, now) ? 1 : 0;
    if (aExp !== bExp) return aExp - bExp;
    const aOOS =
      typeof a['availability'] === 'string' &&
      /OutOfStock|Discontinued/i.test(a['availability'] as string)
        ? 1
        : 0;
    const bOOS =
      typeof b['availability'] === 'string' &&
      /OutOfStock|Discontinued/i.test(b['availability'] as string)
        ? 1
        : 0;
    return aOOS - bOOS;
  });
  const offer = sorted[0];

  let price: string | null = null;
  if (offer['@type'] === 'AggregateOffer' && offer['lowPrice'] != null)
    price = String(offer['lowPrice']);
  else if (offer['price'] != null) price = String(offer['price']);
  if (price === null) return null;

  // listPrice from the matched offer ONLY (not from sibling variants).
  let listPrice: string | null = null;
  const priceSpec = offer['priceSpecification'];
  if (priceSpec && typeof priceSpec === 'object') {
    const specObj = (Array.isArray(priceSpec) ? priceSpec[0] : priceSpec) as JsonLdItem;
    if (specObj['price'] != null) listPrice = String(specObj['price']);
  }
  if (!listPrice && offer['highPrice'] != null) listPrice = String(offer['highPrice']);

  const availabilityRaw =
    typeof offer['availability'] === 'string' ? (offer['availability'] as string) : null;
  const availability = availabilityRaw
    ? availabilityRaw.replace('https://schema.org/', '').replace('http://schema.org/', '')
    : null;

  // Build the variantAttributes the matcher actually verified.
  const resolved: Record<string, string> = {};
  for (const axis of match.knownAxes) {
    const val = variant[axis];
    if (typeof val === 'string') {
      resolved[axis] = val;
    } else {
      const alias = axis === 'color' ? 'colour' : axis === 'colour' ? 'color' : null;
      if (alias && typeof variant[alias] === 'string') {
        resolved[axis] = variant[alias] as string;
      }
    }
  }

  // Title selection: variant.name is only safe when the match is high-confidence AND
  // resolved every axis. Otherwise fall back to the ProductGroup-level name (the
  // extractFromJsonLdDetailed wrapper supplies this when title is undefined).
  const useVariantTitle =
    match.confidence === 'high' &&
    match.selectedVariantComplete &&
    typeof variant['name'] === 'string';

  return {
    price,
    currency:
      typeof offer['priceCurrency'] === 'string' ? (offer['priceCurrency'] as string) : null,
    method: 'schema_jsonld',
    title: useVariantTitle ? (variant['name'] as string) : undefined,
    variantAttributes: Object.keys(resolved).length > 0 ? resolved : undefined,
    variantMatch: match,
    listPrice,
    availability,
  };
}

// --- Open Graph ---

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

// Minimum normalised length for either side of a name/title comparison.
// Prevents trivially short product names ("TV", "Hat", "iPad") from
// substring-matching unrelated titles in the disambiguation tie-break.
const MIN_NAME_MATCH_LENGTH = 8;

function normaliseForMatch(s: string): string {
  return s.toLowerCase().replace(/\s+/g, ' ').trim();
}

function isNameTitleMatch(name: string, title: string): boolean {
  const a = normaliseForMatch(name);
  const b = normaliseForMatch(title);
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
  const nameEl = scope.querySelector('[itemprop="name"]');
  const name = (
    nameEl?.getAttribute('content') ??
    (nameEl as HTMLElement | null)?.innerText ??
    nameEl?.textContent ??
    ''
  ).trim();
  if (!name) return false;
  return titles.some((title) => isNameTitleMatch(name, title));
}

function findProductPriceElement(doc: Document): Element | null {
  const allItemscopes = Array.from(doc.querySelectorAll('[itemscope]'));
  const productScopes = allItemscopes.filter((el) =>
    isProductItemtype(el.getAttribute('itemtype'))
  );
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
import { normalizeAvailability } from './availability';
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

      if (item['offers']) {
        const offers = item['offers'] as JsonLdItem | JsonLdItem[];
        const offer = (Array.isArray(offers) ? offers[0] : offers) as JsonLdItem;
        const availability = offer['availability'];
        if (typeof availability === 'string') {
          meta.availability = availability
            .replace('https://schema.org/', '')
            .replace('http://schema.org/', '');
        }

        // Extract listPrice from priceSpecification or highPrice (for discount detection)
        const priceSpec = offer['priceSpecification'];
        if (priceSpec && typeof priceSpec === 'object') {
          const specObj = (Array.isArray(priceSpec) ? priceSpec[0] : priceSpec) as JsonLdItem;
          const listPriceVal = specObj['price'];
          if (listPriceVal != null) {
            meta.listPrice = String(listPriceVal);
          }
        }
        if (offer['highPrice'] != null && !meta.listPrice) {
          meta.listPrice = String(offer['highPrice']);
        }
      }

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
  if (!meta.availability) {
    const availEl = doc.querySelector('[itemprop="availability"]');
    const val = availEl?.getAttribute('content') || availEl?.getAttribute('href');
    if (val)
      meta.availability = val.replace('https://schema.org/', '').replace('http://schema.org/', '');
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

  if (!meta.availability) {
    const ogAvail =
      getMetaContent(doc, 'product:availability') ?? getMetaContent(doc, 'og:availability');
    if (ogAvail) meta.availability = ogAvail;
  }

  if (meta.availability) {
    meta.availability = normalizeAvailability(meta.availability);
  }

  return meta;
}

/**
 * Structured (high-confidence) availability for the page, resolved in priority:
 * JSON-LD top-level Product/ProductGroup offer → microdata itemprop → Open Graph.
 * Returns 'unknown' when no structured signal is present. Does NOT roll up
 * hasVariant offers — per-variant availability is the variant signal's job.
 */
export function extractStructuredAvailability(doc: Document): StockStatus {
  // 1. JSON-LD — top-level offer of a Product/ProductGroup (incl. AggregateOffer).
  const scripts = doc.querySelectorAll('script[type="application/ld+json"]');
  for (const script of scripts) {
    try {
      const items = flattenJsonLd(JSON.parse(script.textContent || ''));
      for (const item of items) {
        const type = item['@type'];
        if (type !== 'Product' && type !== 'IndividualProduct' && type !== 'ProductGroup') continue;
        const offers = item['offers'] as JsonLdItem | JsonLdItem[] | undefined;
        if (!offers) continue;
        const offer = (Array.isArray(offers) ? offers[0] : offers) as JsonLdItem | undefined;
        const raw = offer?.['availability'];
        if (typeof raw === 'string') {
          const status = normalizeAvailability(raw);
          if (status !== 'unknown') return status;
        }
      }
    } catch {
      /* malformed JSON-LD */
    }
  }
  // 2. Microdata itemprop="availability".
  const availEl = doc.querySelector('[itemprop="availability"]');
  const mdRaw =
    availEl?.getAttribute('content') ?? availEl?.getAttribute('href') ?? availEl?.textContent ?? '';
  const mdStatus = normalizeAvailability(mdRaw);
  if (mdStatus !== 'unknown') return mdStatus;
  // 3. Open Graph product availability.
  const ogRaw =
    getMetaContent(doc, 'product:availability') ?? getMetaContent(doc, 'og:availability');
  const ogStatus = normalizeAvailability(ogRaw ?? '');
  if (ogStatus !== 'unknown') return ogStatus;
  return 'unknown';
}
