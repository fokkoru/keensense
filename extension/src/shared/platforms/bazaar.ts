import type {
  PlatformModule,
  VariantPriceResult,
  DetectedVariant,
  ChallengeSignal,
  ResponseInfo,
} from './types';
import type { VariantAction } from '../types';
import { classifyText } from '../availability';
import { parsePrice } from '../price';

/** Also matches other shops: only for a page that is known to have the ASIN input. */
const PRODUCT_PATH = /\/(?:dp|gp\/product|gp\/aw\/d)\/([A-Z0-9]{10})(?:\/|$)/i;

/** An ASIN alone tells the shop, whose domain differs by country. Books have their ISBN as ASIN. */
const ASIN_PATH = /\/(?:dp|gp\/product|gp\/aw\/d)\/(B[A-Z0-9]{9}|\d{9}[\dX])(?:\/|$)/;

function detect(doc: Document, _html: string, url: URL): boolean {
  return PRODUCT_PATH.test(url.pathname) && !!doc.querySelector('input#ASIN, input[name="ASIN"]');
}

const BUY_BOX_SCOPES = [
  '#corePriceDisplay_desktop_feature_div',
  '#corePrice_feature_div',
  '#apex_desktop',
];

const BUY_BOX_PRICE_SELECTORS = [
  '.apex-pricetopay-value',
  '.priceToPay',
  '.a-price[data-a-strike="false"]',
  '.a-price',
];

const LIST_PRICE_SELECTOR =
  '.apex-basisprice-value, .basisPrice .a-price, .a-price[data-a-strike="true"]';
const INSTALMENT_SELECTOR = '#price-block-amount .a-price';

/** The text for screen readers may be blank. The price is then only in the visible part. */
function readPriceText(price: Element | null): string | null {
  const hidden = price?.querySelector('.a-offscreen')?.textContent?.trim();
  return hidden || price?.querySelector('[aria-hidden="true"]')?.textContent?.trim() || null;
}

/** A page may have a second buy box, for a used item. The first is for the new one. */
function pickBuyBoxPrice(doc: Document): { text: string; listPrice: string | null } | null {
  for (const scope of BUY_BOX_SCOPES) {
    const root = doc.querySelector(scope);
    if (!root) continue;
    for (const sel of BUY_BOX_PRICE_SELECTORS) {
      for (const node of root.querySelectorAll(sel)) {
        if (node.matches(`${LIST_PRICE_SELECTOR}, ${INSTALMENT_SELECTOR}`)) continue;
        const text = readPriceText(node);
        if (text) {
          return { text, listPrice: readPriceText(root.querySelector(LIST_PRICE_SELECTOR)) };
        }
      }
    }
  }
  return null;
}

function readAsin(doc: Document): string {
  return (
    doc.querySelector<HTMLInputElement>('input#ASIN, input[name="ASIN"]')?.value ?? ''
  ).trim();
}

function extractVariantPrice(
  doc: Document,
  _html: string,
  variantId: string | undefined,
  _variantAttributes: Record<string, string> | undefined
): VariantPriceResult | null {
  // marketplace platform: 1 ASIN = 1 URL = 1 variant. The page always shows the price for the
  // current ASIN — defensively scope to the buy-box and ignore accessory rails.
  const buy = pickBuyBoxPrice(doc);
  const price = buy ? parsePrice(buy.text) : null;

  // Every swatch has a stock note of its own.
  const stockNote =
    doc.querySelector('#availability') ??
    doc.querySelector(`li[data-asin="${readAsin(doc)}"] #twisterAvailability`);
  const stated = classifyText(stockNote?.textContent ?? '');
  // A buy-box price without a stock note means the item can be bought.
  const availability = stated === 'unknown' && price !== null ? 'in_stock' : stated;
  if (price === null && availability === 'unknown') return null;

  return {
    price,
    currency: doc.querySelector('.a-price-symbol')?.textContent?.trim() ?? null,
    availability,
    listPrice: buy?.listPrice ?? null,
    attributes: readOptions(doc, variantId),
  };
}

/** The swatch marked as selected may be that of the option the page was opened with. */
function readOptions(
  doc: Document,
  variantId: string | undefined
): Record<string, string> | undefined {
  if (!variantId || readAsin(doc) !== variantId) return undefined;
  const named = readTwisterRows(doc).filter((s) => s.asin === variantId && s.label);
  if (named.length === 0) return undefined;
  return Object.fromEntries(named.map((s) => [s.rowDimension, s.label!]));
}

interface TwisterSwatch {
  asin: string;
  available: boolean;
  selected: boolean;
  label: string | null;
  rowDimension: string;
  selector: string;
}

function readTwisterRows(doc: Document): TwisterSwatch[] {
  const out: TwisterSwatch[] = [];
  const rows = doc.querySelectorAll<HTMLElement>('[id^="inline-twister-row-"]');
  rows.forEach((row) => {
    const dimension = row.id.replace(/^inline-twister-row-/, '');
    const slots = row.querySelectorAll<HTMLElement>('li[data-asin][data-idxintoggleswatchlist]');
    slots.forEach((slot) => {
      const asin = slot.getAttribute('data-asin') ?? '';
      if (!asin) return;
      out.push({
        asin,
        available: slot.getAttribute('data-initiallyunavailable') === 'false',
        selected: slot.getAttribute('data-initiallyselected') === 'true',
        label:
          slot.querySelector('.swatch-title-text')?.textContent?.trim() ||
          (slot.querySelector('img')?.getAttribute('alt') ?? null),
        rowDimension: dimension,
        selector: `li[data-asin="${asin}"]`,
      });
    });
  });
  return out;
}

function detectVariantState(doc: Document, url: URL): DetectedVariant {
  const variantId = readAsin(doc) || url.pathname.match(PRODUCT_PATH)?.[1] || null;
  const swatches = readTwisterRows(doc);
  const selectedByDimension = new Map<string, TwisterSwatch>();
  for (const s of swatches) {
    if (s.selected) selectedByDimension.set(s.rowDimension, s);
  }

  const attributes: Record<string, string> = {};
  for (const [dim, sw] of selectedByDimension) {
    if (sw.label) attributes[dim] = sw.label;
  }

  // Replay actions: clicking a sibling ASIN navigates the marketplace to the variant page.
  // Self-click is a no-op for navigation; we record it to keep tab-acquisition consistent.
  const actions: VariantAction[] = [];
  if (variantId) {
    actions.push({ type: 'click', selector: `li[data-asin="${variantId}"]` });
    actions.push({
      type: 'waitForMutation',
      selector: BUY_BOX_SCOPES.join(', '),
      timeout: 4000,
    });
  }

  const selectedEntry = swatches.find((s) => s.asin === variantId);
  const selectedAvailable = selectedEntry?.available ?? null;

  return { variantId, attributes, actions, selectedVariantAvailable: selectedAvailable };
}

function readProductId(doc: Document, _url: URL): string | undefined {
  const parent = doc
    .querySelector<HTMLInputElement>('input#parentAsin, input[name="parentAsin"]')
    ?.value?.trim();
  if (parent) return `pa:${parent}`;

  // Fallback: stable derivation from the sorted set of sibling ASINs in the Twister rows.
  // Limitation: changes if the marketplace adds/removes a variant — documented in plan rabbit-holes.
  const swatches = readTwisterRows(doc);
  if (swatches.length === 0) return undefined;
  const sorted = [...new Set(swatches.map((s) => s.asin))].sort();
  return `pa:auto:${sorted[0]}-${sorted[sorted.length - 1]}`;
}

const NOISE_PARAMS = [
  'th',
  'psc',
  'ref_',
  'pd_rd_r',
  'pd_rd_w',
  'pd_rd_wg',
  'pf_rd_p',
  'pf_rd_r',
  'crid',
  'sprefix',
];

function canonicalizeUrl(url: URL): URL | null {
  const asin = url.pathname.match(ASIN_PATH)?.[1];
  if (!asin) return null;
  const out = new URL(url.toString());
  for (const p of NOISE_PARAMS) out.searchParams.delete(p);
  // Collapse `/{slug}/dp/{ASIN}` to `/dp/{ASIN}` for stable identity.
  out.pathname = `/dp/${asin}`;
  return out;
}

const ROBOT_CHECK_PATTERNS = [
  /<title>Robot Check<\/title>/i,
  /action="\/errors\/validateCaptcha/i,
  /\/errors\/validateCaptcha/i,
  /Sorry,\s+we just need to make sure you're not a robot/i,
];

function detectChallenge(
  _doc: Document,
  html: string,
  response?: ResponseInfo
): ChallengeSignal | null {
  if (response?.finalUrl?.includes('/errors/validateCaptcha')) {
    return { kind: 'robot-check', isChallenge: true };
  }
  for (const pat of ROBOT_CHECK_PATTERNS) {
    if (pat.test(html)) return { kind: 'robot-check', isChallenge: true };
  }
  return null;
}

export const bazaarPlatform: PlatformModule = {
  id: 'bazaar',
  displayName: 'Bazaar',
  detect,
  constraints: {
    allowNetworkFetch: true, // attempt allowed; preference forces tab-first
    allowBackgroundTab: true,
    acquisitionPreference: 'tab-first',
  },
  siteCharacteristics: { hasStructuredPriceData: false },
  detectVariantState,
  extractVariantPrice,
  readProductId,
  canonicalizeUrl,
  detectChallenge,
};
