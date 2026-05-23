import { parsePrice } from '../shared/price';
import { normalizeAvailability } from '../shared/extraction';
import type { TrackedProduct } from '../shared/types';
import type { ScrapePriceResponse } from '../shared/messages';

export function isAvailabilityOnlyProduct(product: TrackedProduct): boolean {
  return (
    product.trackingMode === 'availability' ||
    (product.originalPrice === null &&
      product.currentPrice === null &&
      product.extractionMethod === null)
  );
}

export function hasSufficientObservation(
  product: TrackedProduct,
  response: ScrapePriceResponse
): boolean {
  if (response.price !== null && parsePrice(response.price) !== null) return true;
  if (isAvailabilityOnlyProduct(product)) {
    const stock = normalizeAvailability(response.availability ?? response.meta?.availability);
    return stock !== 'unknown';
  }
  return false;
}
