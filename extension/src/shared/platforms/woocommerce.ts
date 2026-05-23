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

function extractVariantPrice(
  doc: Document,
  _html: string,
  variantId: string | undefined,
  variantAttributes: Record<string, string> | undefined
): VariantPriceResult | null {
  const form = doc.querySelector('form.variations_form');
  const dataAttr = form?.getAttribute('data-product_variations');
  if (!dataAttr) return null;

  try {
    const variations = JSON.parse(dataAttr) as Array<{
      variation_id: number;
      display_price: number;
      display_regular_price?: number;
      is_in_stock: boolean;
      backorders_allowed: boolean;
      attributes: Record<string, string>;
    }>;

    if (variantId) {
      const match = variations.find((v) => String(v.variation_id) === variantId);
      if (match) {
        const regularPrice = match.display_regular_price;
        const listPrice =
          regularPrice && regularPrice > match.display_price ? String(regularPrice) : null;
        return {
          price: match.display_price,
          currency: null,
          availability: match.is_in_stock
            ? 'in_stock'
            : match.backorders_allowed
              ? 'back_order'
              : 'out_of_stock',
          listPrice,
        };
      }
    }

    if (variantAttributes) {
      const match = variations.find((v) =>
        Object.entries(variantAttributes).every(
          ([key, value]) =>
            v.attributes[key] === value || v.attributes[`attribute_${key}`] === value
        )
      );
      if (match) {
        const regularPrice = match.display_regular_price;
        const listPrice =
          regularPrice && regularPrice > match.display_price ? String(regularPrice) : null;
        return {
          price: match.display_price,
          currency: null,
          availability: match.is_in_stock
            ? 'in_stock'
            : match.backorders_allowed
              ? 'back_order'
              : 'out_of_stock',
          listPrice,
        };
      }
    }
  } catch {
    /* parse error */
  }

  return null;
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
  const variantId = variationIdInput?.value || null;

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
