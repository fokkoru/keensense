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

const BAZAAR_TLDS = new Set([
  'com',
  'ca',
  'co.uk',
  'de',
  'fr',
  'es',
  'it',
  'com.au',
  'com.br',
  'co.jp',
  'in',
  'com.mx',
  'nl',
  'pl',
  'sg',
  'sa',
  'ae',
  'eg',
  'com.tr',
]);

function isBazaarHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^www\./, '');
  if (!h.startsWith('bazaar.')) return false;
  return BAZAAR_TLDS.has(h.slice('bazaar.'.length));
}

function detect(doc: Document, _html: string, url: URL): boolean {
  if (!isBazaarHost(url.host)) return false;
  return !!doc.querySelector('input#ASIN, input[name="ASIN"]');
}

const BUY_BOX_SCOPES = [
  '#corePriceDisplay_desktop_feature_div',
  '#corePrice_feature_div',
  '#apex_desktop',
];

const BUY_BOX_PRICE_SELECTORS = [
  '.apex-pricetopay-value .a-offscreen',
  '.priceToPay .a-offscreen',
  '.a-price[data-a-strike="false"] .a-offscreen',
  '.a-price .a-offscreen',
];

function pickBuyBoxPrice(doc: Document): { text: string; node: Element } | null {
  for (const scope of BUY_BOX_SCOPES) {
    const root = doc.querySelector(scope);
    if (!root) continue;
    for (const sel of BUY_BOX_PRICE_SELECTORS) {
      const candidates = root.querySelectorAll(sel);
      for (const node of candidates) {
        const text = node.textContent?.trim();
        if (text) return { text, node };
      }
    }
  }
  return null;
}

function pickListPrice(doc: Document): string | null {
  const node = doc.querySelector(
    '.apex-basisprice-value .a-offscreen, .basisPrice .a-offscreen, [data-a-strike="true"] .a-offscreen'
  );
  return node?.textContent?.trim() ?? null;
}

function extractVariantPrice(
  doc: Document,
  _html: string,
  _variantId: string | undefined,
  _variantAttributes: Record<string, string> | undefined
): VariantPriceResult | null {
  // marketplace platform: 1 ASIN = 1 URL = 1 variant. The page always shows the price for the
  // current ASIN — defensively scope to the buy-box and ignore accessory rails.
  const buy = pickBuyBoxPrice(doc);
  const price = buy ? parsePrice(buy.text) : null;

  const stated = classifyText(
    doc.querySelector('#twisterAvailability, #availability')?.textContent ?? ''
  );
  // A buy-box price without a stock note means the item can be bought.
  const availability = stated === 'unknown' && price !== null ? 'in_stock' : stated;
  if (price === null && availability === 'unknown') return null;

  return {
    price,
    currency: doc.querySelector('.a-price-symbol')?.textContent?.trim() ?? null,
    availability,
    listPrice: pickListPrice(doc),
  };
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
        label: slot.querySelector('img')?.getAttribute('alt') ?? null,
        rowDimension: dimension,
        selector: `li[data-asin="${asin}"]`,
      });
    });
  });
  return out;
}

function extractAsinFromPath(pathname: string): string | null {
  const m = pathname.match(/\/(?:dp|gp\/product|gp\/aw\/d)\/([A-Z0-9]{10})(?:\/|$)/i);
  return m?.[1] ?? null;
}

function detectVariantState(doc: Document, url: URL): DetectedVariant {
  const asin = (
    doc.querySelector<HTMLInputElement>('input#ASIN, input[name="ASIN"]')?.value || ''
  ).trim();
  const variantId = asin || extractAsinFromPath(url.pathname);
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

const BAZAAR_NOISE_PARAMS = [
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
  if (!isBazaarHost(url.host)) return null;
  const out = new URL(url.toString());
  for (const p of BAZAAR_NOISE_PARAMS) out.searchParams.delete(p);
  // Collapse `/{slug}/dp/{ASIN}` to `/dp/{ASIN}` for stable identity.
  const asin = extractAsinFromPath(out.pathname);
  if (asin) out.pathname = `/dp/${asin}`;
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
