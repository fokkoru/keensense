import type { ProductMeta, TrackedProduct } from '../../../shared/types';
import { formatStarRating } from './product-formatters';

interface Props {
  meta: ProductMeta | null;
  product?: TrackedProduct;
  showAvailability?: boolean;
}

export function ProductDetailRows({ meta, product, showAvailability = false }: Props) {
  return (
    <>
      {meta?.brand && (
        <div class="detail-row">
          <span class="detail-label">Brand</span>
          <span class="detail-value">{meta.brand}</span>
        </div>
      )}
      {meta?.rating && (
        <div class="detail-row">
          <span class="detail-label">Rating</span>
          <span class="detail-value">
            {formatStarRating(meta.rating.value)}
            {meta.rating.count > 0 && ` (${meta.rating.count.toLocaleString()})`}
          </span>
        </div>
      )}
      {showAvailability && product && (product.currentStock ?? meta?.availability) && (
        <div class="detail-row">
          <span class="detail-label">Availability</span>
          <span class="detail-value">
            {product.currentStock && product.currentStock !== 'unknown'
              ? product.currentStock.replace(/_/g, ' ')
              : meta?.availability}
            {product.stockHistory && product.stockHistory.length > 1 && (
              <span class="detail-date">({product.stockHistory.length} changes)</span>
            )}
          </span>
        </div>
      )}
    </>
  );
}
