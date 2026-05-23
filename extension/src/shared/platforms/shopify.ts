import type { PlatformModule, VariantPriceResult, DetectedVariant } from './types';

function detect(doc: Document, _html: string, _url: URL): boolean {
  return !!(
    doc.querySelector('meta[name="shopify-digital-wallet"]') ||
    doc.querySelector('link[href*="cdn.shopify.com"]') ||
    doc.querySelector('script[src*="cdn.shopify.com"]')
  );
}

function availabilityFromShopifyVariant(variant: {
  available?: unknown;
}): 'in_stock' | 'out_of_stock' | undefined {
  if (variant.available === true) return 'in_stock';
  if (variant.available === false) return 'out_of_stock';
  return undefined;
}

interface ShopifyVariantInfo {
  variant: Record<string, unknown>;
  currency: string | null;
}

function findShopifyVariantById(
  doc: Document,
  html: string,
  variantId: string
): ShopifyVariantInfo | null {
  const scripts = doc.querySelectorAll('script[type="application/json"]');
  for (const script of scripts) {
    try {
      const data = JSON.parse(script.textContent ?? '');
      // Top-level { variants: [...] } shape (e.g. <script id="product-json">)
      if (
        data &&
        typeof data === 'object' &&
        Array.isArray(data.variants) &&
        data.variants.length > 0 &&
        typeof data.variants[0]?.id !== 'undefined' &&
        typeof data.variants[0]?.price !== 'undefined'
      ) {
        const variant = data.variants.find(
          (v: { id: number | string }) => String(v.id) === variantId
        );
        if (variant) return { variant, currency: data.currency ?? null };
      }
      // Nested { product: { variants: [...] } } shape
      if (data?.product?.variants) {
        const variant = data.product.variants.find(
          (v: { id: number | string }) => String(v.id) === variantId
        );
        if (variant) return { variant, currency: data.product.currency ?? null };
      }
    } catch {
      /* not the right script tag */
    }
  }

  // var meta regex fallback (some Shopify themes inline meta in a <script>)
  const productJsonMatch = html.match(/var\s+meta\s*=\s*(\{[\s\S]*?"product"[\s\S]*?\});/);
  if (productJsonMatch) {
    try {
      const meta = JSON.parse(productJsonMatch[1]);
      const variants = meta?.product?.variants;
      if (Array.isArray(variants)) {
        const variant = variants.find((v: { id: number | string }) => String(v.id) === variantId);
        if (variant) return { variant, currency: null };
      }
    } catch {
      /* parse error */
    }
  }

  return null;
}

function extractVariantPrice(
  doc: Document,
  html: string,
  variantId: string | undefined,
  variantAttributes: Record<string, string> | undefined
): VariantPriceResult | null {
  if (!variantId && !variantAttributes) return null;

  if (variantId) {
    const found = findShopifyVariantById(doc, html, variantId);
    if (found) {
      const variant = found.variant as {
        price: number | string;
        compare_at_price?: number | string | null;
        available?: unknown;
      };
      const compareAtPrice = variant.compare_at_price;
      const listPrice = compareAtPrice
        ? String(
            (typeof compareAtPrice === 'string' ? parseInt(compareAtPrice, 10) : compareAtPrice) /
              100
          )
        : null;
      return {
        price:
          typeof variant.price === 'string'
            ? parseInt(variant.price, 10) / 100
            : variant.price / 100,
        currency: found.currency,
        availability: availabilityFromShopifyVariant(variant),
        listPrice,
      };
    }
  }

  // Attribute-based matching via option1/option2/option3
  if (variantAttributes) {
    const scripts = doc.querySelectorAll('script[type="application/json"]');
    for (const script of scripts) {
      try {
        const data = JSON.parse(script.textContent ?? '');
        if (data?.product?.variants && Array.isArray(data.product?.options)) {
          const optionMap = new Map<string, number>();
          for (const opt of data.product.options as Array<{
            name: string;
            position: number;
          }>) {
            optionMap.set(opt.name.toLowerCase().trim(), opt.position);
          }

          const variant = data.product.variants.find((v: Record<string, unknown>) =>
            Object.entries(variantAttributes).every(([attrName, attrValue]) => {
              const position = optionMap.get(attrName.toLowerCase().trim());
              if (!position) return false;
              const optionKey = `option${position}`;
              return (
                String(v[optionKey] ?? '')
                  .toLowerCase()
                  .trim() === attrValue.toLowerCase().trim()
              );
            })
          );

          if (variant) {
            const compareAtPrice = variant.compare_at_price;
            const listPrice = compareAtPrice
              ? String(
                  (typeof compareAtPrice === 'string'
                    ? parseInt(compareAtPrice, 10)
                    : compareAtPrice) / 100
                )
              : null;
            return {
              price:
                typeof variant.price === 'string'
                  ? parseInt(variant.price, 10) / 100
                  : variant.price / 100,
              currency: data.product.currency ?? null,
              availability: availabilityFromShopifyVariant(variant),
              listPrice,
            };
          }
        }
      } catch {
        /* not the right script tag */
      }
    }
  }

  return null;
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

  let selectedVariantAvailable: boolean | null = null;
  if (variantId) {
    const found = findShopifyVariantById(doc, doc.documentElement.outerHTML, variantId);
    if (found) {
      const av = (found.variant as { available?: unknown }).available;
      if (av === true) selectedVariantAvailable = true;
      else if (av === false) selectedVariantAvailable = false;
    }
  }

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
