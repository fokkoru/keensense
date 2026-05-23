import type { ProductEnrichment } from '../../../shared/types';
import { formatPrice } from '../../../shared/price';
import { summarizeVariants } from '../product-view-model';

interface Props {
  enrichment: ProductEnrichment | null;
  currentPrice: number | null;
  currency: string | null;
}

export function EnrichmentRow({ enrichment, currentPrice, currency }: Props) {
  if (!enrichment) return null;
  return (
    <div class="enrichment-row">
      {enrichment.sku && <span class="enrichment-sku">{enrichment.sku}</span>}
      {enrichment.listPrice != null &&
        currentPrice !== null &&
        enrichment.listPrice > currentPrice && (
          <span class="enrichment-discount">
            Was {formatPrice(enrichment.listPrice, currency ?? '$')}
            {enrichment.discountPercent != null && ` \u2014 ${enrichment.discountPercent}% off`}
          </span>
        )}
      {enrichment.variants && enrichment.variants.length > 0 && (
        <span class="enrichment-variants">{summarizeVariants(enrichment.variants)}</span>
      )}
    </div>
  );
}
