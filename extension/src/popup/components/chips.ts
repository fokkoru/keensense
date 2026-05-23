import type {
  ProductEnrichment,
  ProductMeta,
  ProductList,
  TrackedProduct,
  PriceFlag,
} from '../../shared/types';
import type { PriceIntelligence } from '../../shared/types';
import { discountPercent } from '../../domain/predicates';
import { formatPrice } from '../../shared/price';

export type ChipCategory =
  | 'stock'
  | 'variant'
  | 'list'
  | 'page_observed'
  | 'history_inference'
  | 'store_inference';

export interface DisplayChip {
  id: string;
  category: ChipCategory;
  label: string;
  variant?: string;
  cssVar?: { name: string; value: string };
  icon?: 'check' | 'alert' | null;
}

export interface ChipsContext {
  product: TrackedProduct;
  meta: ProductMeta | null;
  enrichment: ProductEnrichment | null;
  intel: PriceIntelligence | null;
  lists: ProductList[];
  /** True when stock state suppresses inference-category chips. */
  suppressInference: boolean;
}

const STOCK_LABELS: Record<string, { label: string; variant: string }> = {
  in_stock: { label: 'In Stock', variant: 'stock-in' },
  out_of_stock: { label: 'Out of Stock', variant: 'stock-out' },
  back_order: { label: 'Back Order', variant: 'stock-backorder' },
  discontinued: { label: 'Discontinued', variant: 'stock-discontinued' },
};

export function computeChips(ctx: ChipsContext): DisplayChip[] {
  const out: DisplayChip[] = [];
  const { product, enrichment, intel, lists, suppressInference } = ctx;

  if (product.currentStock && product.currentStock !== 'unknown') {
    const cfg = STOCK_LABELS[product.currentStock];
    if (cfg) out.push({ id: 'stock', category: 'stock', label: cfg.label, variant: cfg.variant });
  }

  for (const l of lists) {
    out.push({
      id: `list:${l.id}`,
      category: 'list',
      label: l.name,
      variant: 'list',
      ...(l.color ? { cssVar: { name: '--list-accent', value: l.color } } : {}),
    });
  }

  if (product.variantAttributes && Object.keys(product.variantAttributes).length > 0) {
    const label = Object.values(product.variantAttributes).join(' / ');
    out.push({ id: 'variant', category: 'variant', label, variant: 'variant' });
  }

  const listPrice = enrichment?.listPrice ?? null;
  if (
    listPrice !== null &&
    product.currentPrice !== null &&
    product.currency &&
    listPrice > product.currentPrice
  ) {
    const dupOriginal =
      product.originalPrice !== null &&
      Math.abs(listPrice - product.originalPrice) / listPrice < 0.01;
    if (!dupOriginal) {
      const isOOS =
        product.currentStock === 'out_of_stock' || product.currentStock === 'discontinued';
      const label = isOOS
        ? `Listed at ${formatPrice(listPrice, product.currency)}`
        : `${discountPercent(listPrice, product.currentPrice)}% off list (${formatPrice(listPrice, product.currency)})`;
      out.push({ id: 'list-price', category: 'page_observed', label, variant: 'list-price' });
    }
  }

  if (intel && !suppressInference) {
    for (const flag of intel.flags) {
      out.push({
        id: `flag:${flag.type}`,
        category: 'history_inference',
        label: flag.message,
        variant: `flag-${flag.type} sev-${flag.severity}`,
        icon: flagIcon(flag),
      });
    }
  }

  return out;
}

function flagIcon(flag: PriceFlag): DisplayChip['icon'] {
  if (flag.type === 'near_historic_low') return 'check';
  if (flag.severity === 'warning' || flag.severity === 'alert') return 'alert';
  return null;
}
