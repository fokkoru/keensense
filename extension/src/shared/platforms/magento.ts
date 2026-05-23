import type { PlatformModule, VariantPriceResult, DetectedVariant } from './types';

function detect(doc: Document, html: string, _url: URL): boolean {
  return !!(doc.querySelector('script[type="text/x-magento-init"]') || html.includes('Magento_'));
}

function extractVariantPrice(
  doc: Document,
  _html: string,
  _variantId: string | undefined,
  attributes: Record<string, string> | undefined
): VariantPriceResult | null {
  if (!attributes) return null;

  const initScripts = doc.querySelectorAll('script[type="text/x-magento-init"]');
  for (const script of initScripts) {
    try {
      const config = JSON.parse(script.textContent ?? '');
      for (const selector of Object.keys(config)) {
        const spConfig =
          config[selector]?.['Magento_ConfigurableProduct/js/configurable']?.spConfig ??
          config[selector]?.['Magento_Swatches/js/swatch-renderer']?.jsonConfig;
        if (!spConfig) continue;

        const index = spConfig.index;
        if (!index) continue;

        for (const [childId, attrMap] of Object.entries(index)) {
          const matches = Object.entries(attributes).every(
            ([attrId, optionId]) => (attrMap as Record<string, string>)[attrId] === optionId
          );
          if (matches && spConfig.optionPrices?.[childId]) {
            const priceData = spConfig.optionPrices[childId];
            const finalPrice = priceData.finalPrice?.amount ?? null;
            const oldPrice = priceData.oldPrice?.amount;
            const listPrice =
              oldPrice && finalPrice && oldPrice > finalPrice ? String(oldPrice) : null;
            return {
              price: finalPrice,
              currency: null,
              availability: 'unknown',
              listPrice,
            };
          }
        }
      }
    } catch {
      /* parse error */
    }
  }

  return null;
}

function detectVariantState(doc: Document, _url: URL): DetectedVariant {
  const attributes: Record<string, string> = {};
  const actions: DetectedVariant['actions'] = [];

  doc.querySelectorAll('.swatch-option.selected').forEach((el) => {
    const label = el.getAttribute('aria-label') ?? el.textContent?.trim() ?? '';
    const attrId = el.closest('.swatch-attribute')?.getAttribute('data-attribute-id') ?? '';
    const optionId = el.getAttribute('data-option-id') ?? '';
    if (label) {
      attributes[attrId || label] = label;
      if (optionId) {
        actions.push({
          type: 'click',
          selector: `.swatch-option[data-option-id="${optionId}"]`,
        });
      }
    }
  });

  doc.querySelectorAll('select.super-attribute-select').forEach((select) => {
    const el = select as HTMLSelectElement;
    if (el.value) {
      const name = el.getAttribute('data-attribute-code') ?? el.name ?? '';
      attributes[name] = el.value;
      actions.push({
        type: 'select',
        selector: `select[data-attribute-code="${name}"]`,
        value: el.value,
      });
    }
  });

  if (actions.length > 0) {
    actions.push({
      type: 'waitForMutation',
      selector: '.price-box .price, [data-price-type="finalPrice"]',
      timeout: 3000,
    });
  }

  return { variantId: null, attributes, actions, selectedVariantAvailable: null };
}

export const magentoPlatform: PlatformModule = {
  id: 'magento',
  displayName: 'Tradent',
  detect,
  constraints: {
    allowNetworkFetch: true,
    allowBackgroundTab: true,
    acquisitionPreference: 'auto',
  },
  detectVariantState,
  extractVariantPrice,
};
