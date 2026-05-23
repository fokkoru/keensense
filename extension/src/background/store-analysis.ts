import { MSG } from '../shared/messages';
import type { AnalyzeStoreResultMsg } from '../shared/messages';
import type { ProductObservation } from '../shared/observation';
import {
  getStoreProfile,
  saveStoreProfile,
  getStoreAnalysisPending,
  setStoreAnalysisPending,
  deleteStoreAnalysisPending,
} from '../shared/storage';
import { analyzeStoreTier1, mergeAiResults } from './store-intelligence';
import type { SignalFields } from './store-intelligence';
import { detectCountryFromUrl } from '../shared/country-detector';
import type { PlatformAdapter } from './platform';
import { createLogger } from '../shared/logger';

const log = createLogger('store-analysis');

function signalsFromObservation(obs: ProductObservation): SignalFields {
  return {
    pageLocale: obs.detectedSignals.locale.pageLocale,
    ogLocale: obs.detectedSignals.locale.ogLocale,
    browserLanguage: obs.detectedSignals.locale.browserLanguage,
    hreflangCount: obs.detectedSignals.locale.hreflangCount,
    jsonLdFlags: obs.detectedSignals.jsonLdFlags,
    listPrice: obs.detectedSignals.discount.listPrice,
    hasCrossedOutPrice: obs.detectedSignals.discount.hasCrossedOutPrice,
    priceContainerHtml: obs.detectedSignals.discount.priceContainerHtml,
  };
}

const MAX_ANALYSIS_RETRIES = 3;
let recoveryPromise: Promise<void> | null = null;

export function recoverPendingStoreAnalysis(adapter: PlatformAdapter): Promise<void> {
  if (recoveryPromise) return recoveryPromise;
  recoveryPromise = (async () => {
    const pending = await getStoreAnalysisPending();
    for (const [domain, entry] of Object.entries(pending)) {
      if (entry.retryCount >= MAX_ANALYSIS_RETRIES) {
        await deleteStoreAnalysisPending(domain);
        log.info('store analysis exceeded max retries, giving up', { domain });
        continue;
      }
      if (Date.now() - entry.startedAt < 60_000) continue;

      entry.retryCount++;
      entry.startedAt = Date.now();
      entry.triggeredBy = 'recovery';
      await setStoreAnalysisPending(domain, entry);

      runStoreAnalysis(domain, entry.productUrl, null, adapter).catch((e) => {
        log.warn('store analysis recovery failed', { domain, error: String(e) });
      });
    }
  })().catch((e) => {
    recoveryPromise = null;
    throw e;
  });
  return recoveryPromise;
}

export async function runStoreAnalysis(
  domain: string,
  productUrl: string,
  observation: ProductObservation | null,
  adapter: PlatformAdapter
): Promise<void> {
  try {
    const signals: SignalFields = observation ? signalsFromObservation(observation) : {};

    const urlCountry = detectCountryFromUrl(productUrl).country;

    const existingProfile = await getStoreProfile(domain);
    const platform = existingProfile?.technical?.platform ?? null;
    const intelligence = analyzeStoreTier1(signals, urlCountry, platform);

    if (typeof chrome.offscreen !== 'undefined') {
      try {
        await adapter.openScrapeContext();
        try {
          const html = signals.priceContainerHtml ?? '';
          const aiResult: AnalyzeStoreResultMsg = await chrome.runtime.sendMessage({
            type: MSG.ANALYZE_STORE,
            domain,
            html,
            signals,
          });

          if (aiResult?.aiResults) {
            const merged = mergeAiResults(intelligence, aiResult.aiResults);
            Object.assign(intelligence, merged);
          }
        } finally {
          await adapter.closeScrapeContext();
        }
      } catch (e) {
        log.warn('chrome AI tier skipped', { domain, error: String(e) });
      }
    }

    const profile = (await getStoreProfile(domain)) ?? {
      domain,
      socialProfiles: [],
      hasBusinessId: false,
      lastUpdatedAt: Date.now(),
    };
    profile.intelligence = intelligence;
    profile.lastUpdatedAt = Date.now();
    await saveStoreProfile(domain, profile);

    await deleteStoreAnalysisPending(domain);
    log.info('store intelligence saved', { domain, source: intelligence.analysisSource });
  } catch (e) {
    const pending = await getStoreAnalysisPending();
    const entry = pending[domain];
    if (entry) {
      entry.retryCount++;
      if (entry.retryCount >= MAX_ANALYSIS_RETRIES) {
        await deleteStoreAnalysisPending(domain);
        log.info('store analysis exceeded max retries', { domain });
      } else {
        await setStoreAnalysisPending(domain, entry);
      }
    }
    throw e;
  }
}
