import { isAvailable } from '../../domain/predicates';
import { combineAvailability } from '../availability';
import { parsePrice } from '../price';
import type { StockStatus } from '../types';
import { withheldPrice } from './types';
import type { PlatformModule, VariantPriceResult, DetectedVariant } from './types';

function detect(doc: Document, html: string, _url: URL): boolean {
  const wcProductForm = !!doc.querySelector(
    'form.cart, .woocommerce-product-gallery, .woocommerce-variation-add-to-cart'
  );
  const wcDom =
    !!doc.querySelector('.woocommerce') || !!doc.querySelector('link[href*="woocommerce"]');
  const wcScript = html.includes('wc_add_to_cart_params') || html.includes('woocommerce_params');
  return wcProductForm || (wcDom && wcScript);
}

interface WooVariation {
  variation_id: number;
  display_price: number | string;
  display_regular_price?: number | string;
  is_in_stock: boolean;
  /** The stock note. Its class tells a back order, which `is_in_stock` does not. */
  availability_html?: string;
  attributes: Record<string, string>;
}

/** Plugins may write prices as text: "19.99", "19,99 €". */
function toAmount(raw: number | string | undefined): number | null {
  return Number(raw) || parsePrice(String(raw));
}

function extractVariantPrice(
  doc: Document,
  _html: string,
  variantId: string | undefined,
  variantAttributes: Record<string, string> | undefined
): VariantPriceResult | null {
  const form = doc.querySelector('form.variations_form');
  const dataAttr = form?.getAttribute('data-product_variations');
  if (!dataAttr) return null;

  let variations: WooVariation[] | false;
  try {
    variations = JSON.parse(dataAttr);
  } catch {
    return null;
  }
  // `false` when the product has too many variations to inline
  if (!Array.isArray(variations)) return null;

  // WooCommerce then says that the product is out of stock.
  if (variations.length === 0) return withheldPrice('out_of_stock');

  const attributes = Object.entries(variantAttributes ?? {});
  if (!variantId && attributes.length === 0) return null;

  const valueOf = (v: WooVariation, key: string): string | undefined =>
    v.attributes[key] ?? v.attributes[`attribute_${key}`];
  const byId = variations.filter((v) => String(v.variation_id) === variantId);
  const fitting =
    byId.length > 0 || attributes.length === 0
      ? byId
      : variations.filter((v) =>
          // '' means any value
          attributes.every(([key, value]) => {
            const own = valueOf(v, key);
            return own === value || own === '';
          })
        );

  if (fitting.length === 0) {
    const isKnown = attributes.every(([key]) => variations.some((v) => valueOf(v, key) != null));
    if (!isKnown && !variantId) return null;
    // The form offers the options of all variations, also of sold-out ones that the store hides. A
    // store that lists sold-out ones hides none: the variation is unpublished or has no price.
    const isOffered = ([key, value]: [string, string]) =>
      Array.from(form!.querySelectorAll('select')).some(
        (select) =>
          select.name.replace('attribute_', '') === key.replace('attribute_', '') &&
          Array.from(select.options).some((option) => option.value === value)
      );
    const isHidden =
      attributes.length > 0 &&
      attributes.every(isOffered) &&
      variations.every((v) => v.is_in_stock);
    return withheldPrice(isHidden ? 'out_of_stock' : 'unknown');
  }

  // With every option chosen, WooCommerce takes the first that fits.
  const isFullChoice = attributes.length >= Object.keys(fitting[0].attributes).length;
  const matches = isFullChoice ? fitting.slice(0, 1) : fitting;
  const stockOf = (v: WooVariation): StockStatus => {
    if (!v.is_in_stock) return 'out_of_stock';
    return v.availability_html?.includes('available-on-backorder') ? 'back_order' : 'in_stock';
  };
  const availability = combineAvailability(matches.map(stockOf));
  // A half-made choice fits several variations: price one that has this stock.
  const match = matches.find((v) => stockOf(v) === availability)!;
  const price = toAmount(match.display_price);
  if (price === null) {
    // WooCommerce sells no variation without a price. A text it cannot read may still be one.
    const hasPrice = !!match.display_price || !isAvailable(availability);
    return withheldPrice(hasPrice ? availability : 'unknown');
  }
  const regularPrice = toAmount(match.display_regular_price) ?? 0;
  return {
    price,
    currency: null,
    availability,
    listPrice: regularPrice > price ? regularPrice.toFixed(2) : null,
  };
}

function detectVariantState(doc: Document, _url: URL): DetectedVariant {
  const attributes: Record<string, string> = {};
  const actions: DetectedVariant['actions'] = [];

  doc.querySelectorAll('.variations select').forEach((select) => {
    const el = select as HTMLSelectElement;
    const name = el.getAttribute('data-attribute_name') ?? el.getAttribute('name') ?? '';
    const value = el.value;
    if (name && value) {
      attributes[name.replace('attribute_', '')] = value;
      actions.push({
        type: 'select',
        selector: `.variations select[name="${el.name}"]`,
        value,
      });
    }
  });

  const variationIdInput = doc.querySelector(
    'input[name="variation_id"]'
  ) as HTMLInputElement | null;
  // "0" while an option is not chosen
  const variantId = variationIdInput?.value.replace(/^0$/, '') || null;

  if (actions.length > 0) {
    actions.push({
      type: 'waitForMutation',
      selector: '.woocommerce-variation-price, .price',
      timeout: 3000,
    });
  }

  return { variantId, attributes, actions, selectedVariantAvailable: null };
}

export const woocommercePlatform: PlatformModule = {
  id: 'woocommerce',
  displayName: 'WordStore',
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
};
