import { MSG } from '../shared/messages';
import type { TrackedProduct } from '../shared/types';

export function requestSiteAccess(product: TrackedProduct) {
  let origin: string;
  try {
    origin = new URL(product.url).origin + '/*';
  } catch {
    return; // non-http URL — nothing to request
  }
  // Trigger a resume directly on grant: the onAdded listener covers out-of-band grants
  // (chrome://extensions toggle) but does NOT fire when the origin was already granted.
  void chrome.permissions
    .request({ origins: [origin] })
    .then((granted) => {
      if (granted) void chrome.runtime.sendMessage({ type: MSG.RESUME_PERMITTED });
    })
    .catch(() => {});
}
