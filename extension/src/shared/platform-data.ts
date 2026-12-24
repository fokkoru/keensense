import { isAvailable } from '../domain/predicates';
import {
  identifiesVariant,
  isPageOfVariant,
  type ExtractionContext,
  type ExtractionLog,
} from './extraction';
import { isPriceWithheld, type VariantPriceResult } from './platforms';
import { amountToText } from './price';

/**
 * What the page says once the platform's own data is taken into account. Tracking and checks both
 * use this, so that the first check does not report a change that never happened.
 */
export function withPlatformData<T extends Omit<ExtractionLog, 'attempts'>>(
  page: T,
  data: VariantPriceResult | null,
  ctx: ExtractionContext
): T {
  if (!data) return page;
  const { result, trackedVariant } = page;
  let { availability } = page;

  if (isPriceWithheld(data)) {
    if (trackedVariant === 'listed' && result) return page;
    availability = data.availability!;
    return {
      ...page,
      result: null,
      availability,
      trackedVariant: isAvailable(availability) ? 'not_listed' : 'listed',
    };
  }

  // A product that is sold out as a whole is so in this variant too.
  if (data.availability && (data.availability !== 'unknown' || isAvailable(availability))) {
    availability = data.availability;
  }
  if (data.price === null) return { ...page, availability };

  const identified = identifiesVariant(ctx);
  const isStockOfDefault =
    identified && !data.availability && !trackedVariant && !isPageOfVariant(ctx, result);
  if (isStockOfDefault && isAvailable(availability)) availability = 'unknown';
  // Shopify and WooCommerce variant data often has no currency; the page's own data does.
  const currency = data.currency ?? page.currency;
  return {
    ...page,
    result: {
      price: amountToText(data.price, currency),
      currency,
      method: 'platform_data',
      variantAttributes: data.attributes,
      variantMatch: result?.variantMatch,
      listPrice: data.listPrice,
    },
    availability,
    trackedVariant: identified ? 'listed' : trackedVariant,
  };
}
