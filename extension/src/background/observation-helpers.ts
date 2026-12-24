import { parsePrice } from '../shared/price';
import { normalizeAvailability } from '../shared/extraction';
import { isAvailable } from '../domain/predicates';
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

/** The page works, but its data has no price for the tracked variant. */
export function lacksTrackedVariant({ trackedVariant }: ScrapePriceResponse): boolean {
  return trackedVariant === 'not_listed' || trackedVariant === 'unresolved';
}

export function hasSufficientObservation(
  product: TrackedProduct,
  response: ScrapePriceResponse
): boolean {
  if (response.price !== null && parsePrice(response.price) !== null) return true;
  if (lacksTrackedVariant(response)) return true;
  const stock = normalizeAvailability(response.availability);
  if (isAvailabilityOnlyProduct(product)) return stock !== 'unknown';
  // Stores often hide the price of an item they cannot sell.
  return !isAvailable(stock);
}
