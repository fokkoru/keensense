import { parsePrice } from '../shared/price';
import { extractStructuredPrice } from '../shared/extraction';
import { getShadowHost, cleanupHost } from './shadow-host';
import { detectAvailabilityMulti, getPageMeta } from './page-extraction';
import { showDetectionBanner } from './detection-banner';
import { showAvailabilityBanner } from './availability-banner';
import { startPicker } from './element-picker';

function start() {
  const isRepick = document.documentElement.dataset.keensenseRepick === 'true';
  if (isRepick) {
    delete document.documentElement.dataset.keensenseRepick;
    cleanupHost();
  } else if (getShadowHost()) {
    return;
  }

  const detected = extractStructuredPrice(document, { pageUrl: location.href });
  const hasValidDetection = detected !== null && parsePrice(detected.price) !== null;

  if (!isRepick && hasValidDetection && detected) {
    showDetectionBanner(detected);
    return;
  }

  if (!isRepick) {
    const signal = detectAvailabilityMulti(document);
    const meta = getPageMeta();
    if (signal && signal.status !== 'in_stock') {
      showAvailabilityBanner(signal.rawText, meta, signal.selector, signal.status);
      return;
    }
  }

  const hint =
    hasValidDetection && detected ? { price: detected.price, currency: detected.currency } : null;
  startPicker('Click the correct price element \u00b7 Esc to cancel', hint);
}

start();
