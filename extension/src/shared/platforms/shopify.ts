import { withheldPrice } from './types';
import type { PlatformModule, VariantPriceResult, DetectedVariant } from './types';

function detect(doc: Document, _html: string, _url: URL): boolean {
  return !!(
    doc.querySelector('meta[name="shopify-digital-wallet"]') ||
    doc.querySelector('link[href*="cdn.shopify.com"]') ||
    doc.querySelector('script[src*="cdn.shopify.com"]')
  );
}

interface ShopifyVariant {
  id: number | string;
  price: unknown;
  compare_at_price?: unknown;
  available?: unknown;
  option1?: unknown;
  option2?: unknown;
  option3?: unknown;
}

interface ShopifyProductData {
  variants: ShopifyVariant[];
  /** Lower-case option names in `option1`…`option3` order. */
  optionNames: string[];
  currency: string | null;
  handle?: unknown;
  /** Some variants of the product may be left out. */
  isPartial: boolean;
  /** Shopify or the theme marks this as the product the page sells. */
  isMarked?: boolean;
}

/** Liquid's `product.variants` returns no more than this. */
const MAX_LISTED_VARIANTS = 250;

function isShopifyVariant(value: unknown): value is ShopifyVariant {
  return typeof value === 'object' && value !== null && 'id' in value && 'price' in value;
}

/**
 * Themes inline the product, `{ product }`, the list of variants or, like Dawn, only the selected
 * variant. Each shape is read into the same form.
 */
function readProductData(data: unknown): ShopifyProductData | null {
  if (isShopifyVariant(data) && 'available' in data && !('variants' in data)) {
    return { variants: [data], optionNames: [], currency: null, isPartial: true };
  }
  const product = Array.isArray(data)
    ? { variants: data }
    : ((data as { product?: unknown } | null)?.product ?? data);
  const { variants, options, currency, handle } = (product ?? {}) as {
    variants?: unknown;
    handle?: unknown;
    options?: unknown;
    currency?: unknown;
  };
  if (!Array.isArray(variants) || variants.length === 0 || !variants.every(isShopifyVariant)) {
    return null;
  }
  return {
    variants,
    optionNames: (Array.isArray(options) ? options : []).map((o: string | { name?: string }) =>
      optionName(typeof o === 'string' ? o : String(o?.name ?? ''))
    ),
    currency: typeof currency === 'string' ? currency : null,
    handle,
    isPartial: variants.length >= MAX_LISTED_VARIANTS,
  };
}

function findProductData(doc: Document, html: string, url: URL): ShopifyProductData[] {
  const handle = url.pathname.match(/\/products\/([^/]+)/)?.[1];
  const sources = Array.from(doc.querySelectorAll('script[type="application/json"]'), (script) => ({
    text: script.textContent ?? '',
    isMarked: script.hasAttribute('data-selected-variant'),
  }));
  // Shopify itself inlines `var meta = {…}` with the page's product. It has no stock and no options.
  const meta = html.match(/var\s+meta\s*=\s*(\{[\s\S]*?"product"[\s\S]*?\});/);
  if (meta) sources.unshift({ text: meta[1], isMarked: true });

  const found: ShopifyProductData[] = [];
  for (const { text, isMarked } of sources) {
    try {
      const data = readProductData(JSON.parse(text));
      if (data) found.push({ ...data, isMarked: isMarked || (!!handle && data.handle === handle) });
    } catch {
      /* not JSON */
    }
  }
  return found;
}

/**
 * The same variant may be inlined more than once, and a half-made choice fits several: one in stock
 * wins, then one that states its stock.
 */
function findVariant(
  products: ShopifyProductData[],
  matches: (variant: ShopifyVariant, product: ShopifyProductData) => boolean
): { variant: ShopifyVariant; currency: string | null } | undefined {
  const hits = products.flatMap((product) =>
    product.variants
      .filter((variant) => matches(variant, product))
      .map((variant) => ({ variant, currency: product.currency }))
  );
  return (
    hits.find((hit) => hit.variant.available === true) ??
    hits.find((hit) => hit.variant.available === false) ??
    hits[0]
  );
}

function idsInCartForms(doc: Document): string[] {
  return Array.from(
    doc.querySelectorAll<HTMLInputElement>('form[action*="/cart/add"] [name="id"]'),
    (field) => field.value
  );
}

/**
 * The copies of the product the page sells. Pages inline related products too, in any order. Empty
 * when nothing on the page tells which is the main one.
 */
function mainProduct(doc: Document, products: ShopifyProductData[]): ShopifyProductData[] {
  const idsOf = (product: ShopifyProductData) => product.variants.map((v) => String(v.id));
  const copiesOf = (ids: string[]) =>
    products.filter((product) => idsOf(product).some((id) => ids.includes(id)));

  const marked = products.find((product) => product.isMarked);
  if (marked) return copiesOf(idsOf(marked));

  const sold = copiesOf(idsInCartForms(doc));
  const candidates = sold.length > 0 ? sold : products;
  const copies = candidates.length > 0 ? copiesOf(idsOf(candidates[0])) : [];
  return candidates.every((product) => copies.includes(product)) ? copies : [];
}

/** "Color: Red" and "options[Color]" both name the option "color". */
function optionName(raw: string): string {
  const inBrackets = raw.match(/^options?\[(.+)\]$/)?.[1];
  return (inBrackets ?? raw.split(':')[0]).trim().toLowerCase();
}

function hasAttributes(
  variant: ShopifyVariant,
  product: ShopifyProductData,
  attributes: Record<string, string>
): boolean {
  const normalize = (value: unknown) =>
    String(value ?? '')
      .trim()
      .toLowerCase();
  const names = product.optionNames;
  const values = [variant.option1, variant.option2, variant.option3].map(normalize);
  return Object.entries(attributes).every(([name, value]) =>
    // A variant inlined without its product has values but no option names.
    names.length > 0
      ? values[names.indexOf(optionName(name))] === normalize(value)
      : values.includes(normalize(value))
  );
}

/**
 * The store no longer lists the variant, which was not found by its ID or attributes. Then no price
 * on the page is its own. Null when the page does not prove that.
 */
function readRemovedVariant(
  doc: Document,
  copies: ShopifyProductData[],
  variantId: string | undefined,
  attributes: Record<string, string> | undefined
): VariantPriceResult | null {
  const inForms = idsInCartForms(doc);
  const isMain =
    copies.some((product) => product.isMarked) ||
    (inForms.length > 0 &&
      inForms.every((id) => copies.some((p) => p.variants.some((v) => String(v.id) === id))));
  const complete = copies.filter((product) => !product.isPartial);
  const wouldShow = (product: ShopifyProductData) => {
    if (variantId) return true;
    return Object.keys(attributes ?? {}).every((name) =>
      product.optionNames.includes(optionName(name))
    );
  };
  if (!isMain || !complete.some(wouldShow)) return null;
  const isSoldOut = complete.some((p) => p.variants.every((v) => v.available === false));
  return withheldPrice(isSoldOut ? 'out_of_stock' : 'unknown');
}

/** Themes inline prices in cents. `/products.json` writes amounts: "19.99". */
function toAmount(price: unknown): number | null {
  const value = typeof price === 'string' ? parseFloat(price) : price;
  if (typeof value !== 'number' || Number.isNaN(value)) return null;
  const isAmount = !Number.isInteger(value) || String(price).includes('.');
  return isAmount ? value : value / 100;
}

function extractVariantPrice(
  doc: Document,
  html: string,
  variantId: string | undefined,
  variantAttributes: Record<string, string> | undefined,
  url: URL
): VariantPriceResult | null {
  if (!variantId && !variantAttributes) return null;

  const products = findProductData(doc, html, url);
  const copies = mainProduct(doc, products);
  const found =
    findVariant(products, (v) => String(v.id) === variantId) ??
    (variantAttributes && findVariant(copies, (v, p) => hasAttributes(v, p, variantAttributes)));
  if (!found) return readRemovedVariant(doc, copies, variantId, variantAttributes);

  const { price, compare_at_price: compareAtPrice, available } = found.variant;
  return {
    price: toAmount(price),
    currency: found.currency,
    availability:
      typeof available === 'boolean' ? (available ? 'in_stock' : 'out_of_stock') : undefined,
    // 0 when the variant was never reduced
    listPrice: (toAmount(compareAtPrice) || undefined)?.toFixed(2) ?? null,
  };
}

function detectVariantState(doc: Document, url: URL): DetectedVariant {
  const variantId = url.searchParams.get('variant');

  const attributes: Record<string, string> = {};
  const actions: DetectedVariant['actions'] = [];

  doc.querySelectorAll('fieldset [type="radio"]:checked, select[name^="option"]').forEach((el) => {
    const name =
      el.closest('fieldset')?.querySelector('legend')?.textContent?.trim() ??
      (el as HTMLSelectElement).name ??
      '';
    const value = (el as HTMLInputElement).value;
    if (name && value) {
      attributes[name] = value;
    }
  });

  for (const [name, value] of Object.entries(attributes)) {
    const select = doc.querySelector(`select[name="${name}"]`) as HTMLSelectElement | null;
    if (select) {
      actions.push({ type: 'select', selector: `select[name="${name}"]`, value });
    } else {
      const radio = doc.querySelector(`input[type="radio"][value="${CSS.escape(value)}"]:checked`);
      if (radio) {
        actions.push({
          type: 'click',
          selector: `input[type="radio"][value="${CSS.escape(value)}"]`,
        });
      }
    }
  }

  if (actions.length > 0) {
    actions.push({
      type: 'waitForMutation',
      selector: '[class*="price"], .price, #price',
      timeout: 3000,
    });
  }

  const available =
    variantId &&
    findVariant(
      findProductData(doc, doc.documentElement.outerHTML, url),
      (v) => String(v.id) === variantId
    )?.variant.available;
  const selectedVariantAvailable = typeof available === 'boolean' ? available : null;

  return { variantId, attributes, actions, selectedVariantAvailable };
}

function readProductId(doc: Document, _url: URL): string | undefined {
  const scripts = doc.querySelectorAll('script[type="application/json"]');
  for (const script of scripts) {
    try {
      const data = JSON.parse(script.textContent ?? '');
      const id = data?.product?.id;
      if (typeof id === 'number' || (typeof id === 'string' && id.length > 0)) {
        return String(id);
      }
    } catch {
      /* not the right script tag */
    }
  }
  return undefined;
}

export const shopifyPlatform: PlatformModule = {
  id: 'shopify',
  displayName: 'Storefront',
  detect,
  constraints: {
    allowNetworkFetch: true,
    allowBackgroundTab: true,
    acquisitionPreference: 'auto',
  },
  preferredExtractionMethod: 'schema_jsonld',
  siteCharacteristics: { hasStructuredPriceData: true },
  detectVariantState,
  extractVariantPrice,
  readProductId,
};
