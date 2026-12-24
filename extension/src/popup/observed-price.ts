import type { ProductObservation } from '../shared/observation';
import { formatPrice, observedAmount } from '../shared/price';

export function observedPriceText(observation: ProductObservation): string {
  const amount = observedAmount(observation);
  return amount === null
    ? (observation.price.text ?? '')
    : formatPrice(amount, observation.price.currency ?? '');
}
