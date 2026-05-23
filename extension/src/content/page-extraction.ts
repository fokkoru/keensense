import { parsePrice } from '../shared/price';
import { normalizeAvailability, extractStructuredAvailability } from '../shared/extraction';
import { classifyText } from '../shared/availability';
import { generateSelector } from '../utils/selector';
import type { StockStatus } from '../shared/types';

export function extractPriceText(el: Element): string {
  const dataPrice = el.getAttribute('data-price');
  if (dataPrice) return dataPrice;

  const content = el.getAttribute('content');
  if (content && parsePrice(content) !== null) return content;

  const itempropEl = el.closest('[itemprop="price"]');
  if (itempropEl) {
    const val = itempropEl.getAttribute('content');
    if (val) return val;
  }

  return (el as HTMLElement).innerText?.trim() ?? el.textContent?.trim() ?? '';
}

interface AvailabilitySignal {
  status: StockStatus;
  element: Element;
  selector: string;
  rawText: string;
  method: 'structured' | 'css_class' | 'text_heuristic';
}

function isVariantPickerDescendant(el: Element): boolean {
  if (el.closest('fieldset, [role="radiogroup"], [role="group"], select')) return true;
  if (el.hasAttribute('data-variant-id')) return true;
  if (el.hasAttribute('data-size') || el.hasAttribute('data-color')) return true;
  return false;
}

/**
 * True only when we are CERTAIN the element is not visible to the user. Intentionally
 * conservative: false negatives (treating a hidden element as visible) are tolerable;
 * false positives (skipping a visible element) would drop a real OOS signal. Walks
 * ancestors because display:none on a parent does not propagate to a child's own
 * computed display. NOTE: layout-free (no offsetParent/getClientRects) so it behaves
 * correctly under jsdom in tests; in a real browser getComputedStyle reflects the
 * page's applied stylesheets (the Dawn decoy badge's display:none).
 */
function isDefinitelyHidden(el: Element): boolean {
  let node: Element | null = el;
  while (node && node !== document.documentElement) {
    if (node.hasAttribute('hidden')) return true;
    if (node.getAttribute('aria-hidden') === 'true') return true;
    let style: CSSStyleDeclaration | null;
    try {
      style = getComputedStyle(node);
    } catch {
      style = null;
    }
    if (style) {
      if (style.display === 'none') return true;
      if (style.visibility === 'hidden' || style.visibility === 'collapse') return true;
    }
    node = node.parentElement;
  }
  return false;
}

export function detectAvailabilityMulti(doc: Document): AvailabilitySignal | undefined {
  // Strategy 0: Structured availability (JSON-LD / microdata / Open Graph) — highest
  // confidence. Authoritative over the CSS-class & text heuristics below. This is the
  // load-bearing guard for structured-data sites (e.g. Shopify Dawn, whose price block
  // always renders a CSS-hidden "Sold out" decoy badge that Strategy 2 would otherwise read).
  const structuredStatus = extractStructuredAvailability(doc);
  if (structuredStatus !== 'unknown') {
    return {
      status: structuredStatus,
      element: doc.documentElement,
      selector: '',
      rawText: structuredStatus,
      method: 'structured',
    };
  }

  // Strategy 1: Structured — [itemprop="availability"] (superseded by Strategy 0 for the
  // microdata case; kept as a harmless secondary guard)
  const structured = doc.querySelector('[itemprop="availability"]');
  if (structured) {
    const raw =
      structured.getAttribute('content') ??
      structured.getAttribute('href') ??
      structured.textContent?.trim() ??
      '';
    const status = normalizeAvailability(raw);
    if (status !== 'unknown') {
      return {
        status,
        element: structured,
        selector: generateSelector(structured),
        rawText: raw,
        method: 'structured',
      };
    }
  }

  // Strategy 2: CSS class patterns — first match outside any variant picker
  const CSS_PATTERNS = [
    '[class*="out-of-stock"]',
    '[class*="outofstock"]',
    '[class*="sold-out"]',
    '[class*="soldout"]',
    '[class*="unavailable"]',
    '[class*="stock-status"]',
    '[class*="availability"]',
    '.oos',
    '[data-availability]',
  ];
  for (const sel of CSS_PATTERNS) {
    const candidates = doc.querySelectorAll(sel);
    for (const candidate of candidates) {
      if (isVariantPickerDescendant(candidate)) continue;
      if (isDefinitelyHidden(candidate)) continue; // skip CSS-hidden decoy badges
      const raw = candidate.textContent?.trim() ?? '';
      const status = classifyText(raw);
      if (status !== 'unknown') {
        return {
          status,
          element: candidate,
          selector: generateSelector(candidate),
          rawText: raw,
          method: 'css_class',
        };
      }
    }
  }

  // Strategy 3: Text heuristics — scan elements near price/title
  const ANCHOR_SELECTORS = [
    '[itemprop="price"]',
    '.price',
    '[data-price]',
    'h1',
    '[itemprop="name"]',
    '.availability',
    '.stock',
    '#availability',
  ];
  for (const anchorSel of ANCHOR_SELECTORS) {
    const anchor = doc.querySelector(anchorSel);
    if (!anchor) continue;
    const candidates = [
      ...Array.from(anchor.parentElement?.children ?? []),
      ...Array.from(anchor.children),
    ];
    for (const candidate of candidates) {
      if (candidate === anchor) continue;
      if (isVariantPickerDescendant(candidate)) continue;
      if (isDefinitelyHidden(candidate)) continue;
      const raw = candidate.textContent?.trim() ?? '';
      if (!raw || raw.length > 100) continue;
      const status = classifyText(raw);
      if (status !== 'unknown') {
        return {
          status,
          element: candidate,
          selector: generateSelector(candidate),
          rawText: raw,
          method: 'text_heuristic',
        };
      }
    }
  }

  return undefined;
}

export function getPageMeta(): { title?: string } {
  const ogTitle = document.querySelector('meta[property="og:title"]')?.getAttribute('content');
  return { title: ogTitle || undefined };
}

export function collectLocaleSignals() {
  return {
    pageLocale: document.documentElement.lang || undefined,
    ogLocale:
      document.querySelector<HTMLMetaElement>('meta[property="og:locale"]')?.content || undefined,
    browserLanguage: navigator.language,
    hreflangCount: document.querySelectorAll('link[hreflang]').length,
  };
}

type JsonLdOfferLike = {
  price?: unknown;
  lowPrice?: unknown;
  priceCurrency?: unknown;
  availability?: unknown;
};

type JsonLdProductLike = {
  '@type'?: unknown;
  offers?: JsonLdOfferLike | JsonLdOfferLike[];
  hasVariant?: JsonLdProductLike[];
};

export type JsonLdFlags = {
  hasProduct: boolean;
  hasPrice: boolean;
  hasCurrency: boolean;
  hasAvailability: boolean;
  hasOrganization: boolean;
};

function inspectOffers(
  offers: JsonLdOfferLike | JsonLdOfferLike[] | undefined,
  flags: JsonLdFlags
): void {
  if (!offers) return;
  const list = Array.isArray(offers) ? offers : [offers];
  for (const offer of list) {
    if (offer?.price != null || offer?.lowPrice != null) flags.hasPrice = true;
    if (offer?.priceCurrency != null) flags.hasCurrency = true;
    if (offer?.availability != null) flags.hasAvailability = true;
  }
}

export function collectJsonLdFlags(doc: Document): JsonLdFlags {
  const flags: JsonLdFlags = {
    hasProduct: false,
    hasPrice: false,
    hasCurrency: false,
    hasAvailability: false,
    hasOrganization: false,
  };
  const scripts = doc.querySelectorAll('script[type="application/ld+json"]');
  for (const script of scripts) {
    try {
      const data = JSON.parse(script.textContent || '');
      const items = Array.isArray(data) ? data : data['@graph'] ? data['@graph'] : [data];
      for (const item of items as JsonLdProductLike[]) {
        const type = item['@type'];
        if (type === 'Product' || type === 'IndividualProduct' || type === 'ProductGroup') {
          flags.hasProduct = true;
          inspectOffers(item.offers, flags);
          if (Array.isArray(item.hasVariant)) {
            for (const variant of item.hasVariant) {
              inspectOffers(variant?.offers, flags);
            }
          }
        }
        if (type === 'Organization' || type === 'Store' || type === 'Brand') {
          flags.hasOrganization = true;
        }
      }
    } catch {
      /* malformed JSON-LD */
    }
  }
  return flags;
}

export function detectDiscountSignals(priceElement: Element | null) {
  const empty = {
    listPrice: undefined as string | undefined,
    discountBadge: undefined as string | undefined,
    hasCrossedOutPrice: false,
    priceContainerHtml: undefined as string | undefined,
  };
  if (!priceElement) return empty;

  const container =
    priceElement.closest('[class*="price"], [itemprop="offers"]') ??
    priceElement.parentElement?.parentElement;
  if (!container) return empty;

  const crossedOut = container.querySelector(
    'del, s, [class*="was"], [class*="original"], [class*="compare"], [class*="old-price"], [class*="list-price"]'
  );
  const listPrice = crossedOut?.textContent?.trim() || undefined;
  const hasCrossedOutPrice = !!crossedOut;

  const badge = container.querySelector(
    '[class*="discount"], [class*="sale"], [class*="save"], [class*="off"]'
  );
  const discountBadge = badge?.textContent?.trim() || undefined;

  const html = container.outerHTML;
  const priceContainerHtml = html.length <= 2048 ? html : html.slice(0, 2048);

  return { listPrice, discountBadge, hasCrossedOutPrice, priceContainerHtml };
}
