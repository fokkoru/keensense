import { parsePrice } from '../shared/price';
import { getShadowHost, cleanupHost } from './shadow-host';
import { getPageMeta } from './page-extraction';
import { gatherProductObservation } from './gather-observation';
import { showDetectionBanner } from './detection-banner';
import { showAvailabilityBanner } from './availability-banner';
import { startPicker } from './element-picker';

async function start() {
  const isRepick = document.documentElement.dataset.keensenseRepick === 'true';
  if (isRepick) {
    delete document.documentElement.dataset.keensenseRepick;
    cleanupHost();
  } else if (getShadowHost()) {
    return;
  }

  const { price, title, availability } = await gatherProductObservation(document, location.href, {
    runStructuredExtraction: true,
  });
  const detected =
    price.text !== null && price.method !== null && parsePrice(price.text) !== null
      ? { price: price.text, currency: price.currency, method: price.method }
      : null;

  if (!isRepick && detected) {
    showDetectionBanner({ ...detected, title: title ?? undefined });
    return;
  }

  if (!isRepick) {
    const { classified, text, selector } = availability;
    if (classified && classified !== 'in_stock') {
      showAvailabilityBanner(text ?? classified, getPageMeta(), selector ?? undefined, classified);
      return;
    }
  }

  startPicker('Click the correct price element \u00b7 Esc to cancel', detected);
}

start();
