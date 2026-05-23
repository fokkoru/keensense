import type { DetectedProduct, DetectOnCurrentTabResponse } from '../shared/messages';
import { MSG } from '../shared/messages';
import { gatherProductObservation } from './gather-observation';

(async () => {
  const payload: DetectOnCurrentTabResponse = await (async () => {
    try {
      const observation = await gatherProductObservation(document, location.href, {
        runStructuredExtraction: true,
        includeMeta: true,
      });
      const products: DetectedProduct[] = observation.price.text ? [{ observation }] : [];
      return {
        ok: true,
        products,
        host: location.hostname,
        url: location.href,
      };
    } catch {
      return {
        ok: false,
        products: [],
        host: location.hostname,
        url: location.href,
        error: 'probe_failed' as const,
      };
    }
  })();
  (
    window as unknown as { __keensenseProbeResult?: DetectOnCurrentTabResponse }
  ).__keensenseProbeResult = payload;
  try {
    chrome.runtime.sendMessage({ type: MSG.PROBE_RESULT, payload });
  } catch {
    /* not in an extension context (e.g. injected via Chrome MCP) */
  }
})();
