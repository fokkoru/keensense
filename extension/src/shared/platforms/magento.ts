import { withheldPrice } from './types';
import type { PlatformModule, VariantPriceResult, DetectedVariant } from './types';

function detect(doc: Document, html: string, _url: URL): boolean {
  return !!(doc.querySelector('script[type="text/x-magento-init"]') || html.includes('Magento_'));
}

interface MagentoOption {
  id: string;
  label: string;
  /** Child products: those in stock, or all when the store shows sold-out options */
  products?: string[];
}

interface MagentoConfig {
  productId?: string;
  attributes: Record<string, { id: string; code: string; label: string; options: MagentoOption[] }>;
  /** Child product ID → attribute ID → option ID */
  index: Record<string, Record<string, string>>;
  optionPrices?: Record<
    string,
    { finalPrice?: { amount: number }; oldPrice?: { amount: number } } | undefined
  >;
  canDisplayShowOutOfStockStatus?: boolean;
  /** Filled only when the store shows sold-out options: attribute ID → option ID → children in stock */
  salable?: Record<string, Record<string, string[]>>;
}

/** The options of the product the page sells. Related products bring their own. */
function readConfig(doc: Document): MagentoConfig | undefined {
  const configs: Array<Partial<MagentoConfig> | undefined> = [];
  doc
    .querySelectorAll('script[type="text/x-magento-init"], script[type="application/json"]')
    .forEach((script) => {
      try {
        const data = JSON.parse(script.textContent ?? '');
        // Hyvä themes inline the config itself; Luma themes nest it: selector → component.
        configs.push(data);
        for (const components of Object.values(data ?? {})) {
          for (const component of Object.values(components ?? {})) {
            configs.push(component?.spConfig ?? component?.jsonConfig);
          }
        }
      } catch {
        /* not JSON */
      }
    });
  const product = doc.querySelector<HTMLInputElement>('input[name="product"]')?.value;
  return configs.find(
    (c): c is MagentoConfig =>
      !!c?.index &&
      !!c.attributes &&
      Object.values(c.attributes).every((a) => Array.isArray(a?.options)) &&
      (!product || !c.productId || String(c.productId) === product)
  );
}

/**
 * The selected options by attribute ID, `undefined` for one that is no longer offered or that the
 * value, a label or an ID, does not single out. Null when the config lacks an attribute.
 */
function resolveOptions(
  config: MagentoConfig,
  selected: Record<string, string>,
  areIds = false
): Array<[string, MagentoOption | undefined]> | null {
  const same = (a: unknown, b: string) =>
    String(a ?? '')
      .trim()
      .toLowerCase() === b.trim().toLowerCase();
  const resolved: Array<[string, MagentoOption | undefined]> = [];
  for (const [key, value] of Object.entries(selected)) {
    const attribute = Object.values(config.attributes).find((a) =>
      [a.id, a.code, a.label, `super_attribute[${a.id}]`].some((name) => same(name, key))
    );
    if (!attribute) return null;
    const fitting = attribute.options.filter(
      (o) => o.id === value || (!areIds && same(o.label, value))
    );
    resolved.push([attribute.id, fitting.length === 1 ? fitting[0] : undefined]);
  }
  return resolved;
}

/** Child products that have all these options. */
function findChildren(
  config: MagentoConfig,
  options: Array<[string, MagentoOption | undefined]>
): string[] {
  return Object.keys(config.index).filter((child) =>
    options.every(([attribute, option]) => config.index[child][attribute] === option?.id)
  );
}

function extractVariantPrice(
  doc: Document,
  _html: string,
  variantId: string | undefined,
  attributes: Record<string, string> | undefined
): VariantPriceResult | null {
  if (!attributes || Object.keys(attributes).length === 0) return null;

  const config = readConfig(doc);
  if (!config) return null;
  // The ID stays when the store renames an option.
  const optionIds = variantId ? config.index[variantId] : undefined;
  const options = resolveOptions(config, optionIds ?? attributes, !!optionIds);
  if (!options) return null;
  if (options.some(([, option]) => !option)) {
    // An option without products in stock may be hidden, but it may also have a new name.
    const isHidden = !!variantId && config.canDisplayShowOutOfStockStatus === false;
    return withheldPrice(isHidden ? 'out_of_stock' : 'unknown');
  }

  const children = optionIds ? [variantId!] : findChildren(config, options);
  const inStockIds = options.map(([attribute, option]) =>
    config.canDisplayShowOutOfStockStatus
      ? (config.salable?.[attribute]?.[option!.id] ?? [])
      : option!.products
  );
  const inStock = children.filter((child) => inStockIds.every((ids) => ids?.includes(child)));
  const prices = config.optionPrices?.[inStock[0] ?? children[0]];
  const price = prices?.finalPrice?.amount ?? null;
  const oldPrice = prices?.oldPrice?.amount;
  return {
    price,
    currency: null,
    availability: inStockIds.includes(undefined)
      ? undefined
      : inStock.length > 0
        ? 'in_stock'
        : 'out_of_stock',
    listPrice: oldPrice && price && oldPrice > price ? oldPrice.toFixed(2) : null,
  };
}

function detectVariantState(doc: Document, _url: URL): DetectedVariant {
  const attributes: Record<string, string> = {};
  const actions: DetectedVariant['actions'] = [];
  const optionIds: Record<string, string> = {};

  doc.querySelectorAll('.swatch-option.selected').forEach((el) => {
    const label = el.getAttribute('aria-label') ?? el.textContent?.trim() ?? '';
    const attrId = el.closest('.swatch-attribute')?.getAttribute('data-attribute-id') ?? '';
    const optionId = el.getAttribute('data-option-id') ?? '';
    if (label) {
      attributes[attrId || label] = label;
      optionIds[attrId || label] = optionId;
      if (optionId) {
        actions.push({
          type: 'click',
          selector: `.swatch-option[data-option-id="${optionId}"]`,
        });
      }
    }
  });

  // Hyvä themes
  doc
    .querySelectorAll<HTMLInputElement>('input[type="radio"][name^="super_attribute["]:checked')
    .forEach((el) => {
      const attrId = el.name.slice('super_attribute['.length, -1);
      attributes[attrId] = el.getAttribute('data-option-label') ?? el.value;
      optionIds[attrId] = el.value;
      actions.push({ type: 'click', selector: `input[name="${el.name}"][value="${el.value}"]` });
    });

  doc.querySelectorAll('select.super-attribute-select').forEach((select) => {
    const el = select as HTMLSelectElement;
    if (el.value) {
      const name = el.getAttribute('data-attribute-code') ?? el.name ?? '';
      attributes[name] = el.value;
      optionIds[name] = el.value;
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

  const config = readConfig(doc);
  const options = config && resolveOptions(config, optionIds, true);
  const children = options?.length ? findChildren(config!, options) : [];
  const variantId = children.length === 1 ? children[0] : null;
  return { variantId, attributes, actions, selectedVariantAvailable: null };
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
