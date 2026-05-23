import type { TrackedProduct } from '../../../shared/types';
import { STOCK_BADGES } from '../product-view-model';

interface Props {
  stock: TrackedProduct['variantStock'];
}

export function VariantStockTags({ stock }: Props) {
  if (!stock || Object.keys(stock).length === 0) return null;
  return (
    <div class="variant-row">
      {Object.entries(stock).map(([key, status]) => {
        const badge = status !== 'unknown' ? STOCK_BADGES[status] : null;
        return badge ? (
          <span class={`variant-stock-tag ${badge.cls}`} key={key}>
            {key}: {badge.label}
          </span>
        ) : null;
      })}
    </div>
  );
}
