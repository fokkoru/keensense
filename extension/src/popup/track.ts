import type { ElementSelectedResponse } from '../shared/messages';
import { MSG } from '../shared/messages';
import type { ProductObservation } from '../shared/observation';
import { requestSiteAccess } from '../ui/product-actions';

/** False when the price could not be saved. Without access the product is saved, but not checked. */
export async function trackObservation(observation: ProductObservation): Promise<boolean> {
  await requestSiteAccess(observation.url);
  const response: ElementSelectedResponse | undefined = await chrome.runtime
    .sendMessage({ type: MSG.ELEMENT_SELECTED, observation })
    .catch(() => undefined);
  return response?.ok ?? false;
}
