import type { ElementSelectedResponse } from '../shared/messages';
import { MSG } from '../shared/messages';
import type { ProductObservation } from '../shared/observation';
import { requestSiteAccess } from '../ui/product-actions';

/**
 * False when the price could not be saved. Does not wait for the answer about access: Firefox asks
 * over the popup, which may close then. Checks start once the user allows them.
 */
export async function trackObservation(observation: ProductObservation): Promise<boolean> {
  void requestSiteAccess(observation.url);
  const response: ElementSelectedResponse | undefined = await chrome.runtime
    .sendMessage({ type: MSG.ELEMENT_SELECTED, observation })
    .catch(() => undefined);
  return response?.ok ?? false;
}

/** The page can be read without access. Later checks need it, so ask while there is a click. */
export async function pickOnPage(
  url: string,
  type: typeof MSG.PICK_ELEMENT | typeof MSG.REPICK_ELEMENT
): Promise<void> {
  await Promise.all([requestSiteAccess(url), chrome.runtime.sendMessage({ type })]);
  window.close();
}
