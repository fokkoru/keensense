import type {
  ElementSelectedMsg,
  ElementSelectedResponse,
  TrackAvailabilityMsg,
  TrackAvailabilityResponse,
} from '../shared/messages';
import type { ProductObservation } from '../shared/observation';
import type { TrackedProduct, SiteTechnicalProfile } from '../shared/types';
import { PERMISSION_REQUIRED_ERROR } from '../shared/types';
import { transitionProductState } from '../domain/product-status';
import { FETCH_BLOCKED_TTL_MS } from '../domain/constants';
import {
  upsertTrackedProduct,
  type TrackProductOutcome,
  type UpsertMode,
} from '../domain/upsert-product';
import {
  getProducts,
  saveProducts,
  addProduct,
  updateProduct,
  getStoreProfile,
  setStoreAnalysisPending,
  getLlmSettings,
  saveEnrichment,
  getProductLists,
  updateProductList,
  finalizeCheckLog,
  permissionBlockedLogEntry,
} from '../shared/storage';
import { formatPrice, extractDomain } from '../shared/price';
import { findPlatform, getConstraints } from '../shared/platforms';
import {
  mergeTechnicalProfile,
  maybeUpdateStoreProfile,
  ensureStoreProfile,
} from './store-profile-manager';
import { runStoreAnalysis } from './store-analysis';
import { cacheHtml, getCachedHtml } from './html-cache';
import { hasHostPermission } from './permissions';
import type { PlatformAdapter, ScrapeRequest } from './platform';
import { createLogger } from '../shared/logger';
import { isLlmActive } from '../domain/predicates';

const log = createLogger('product-handlers');

async function prePopulateStoreProfile(domain: string, platformId: string | null): Promise<void> {
  if (!platformId) return;
  const existingProfile = await getStoreProfile(domain);
  if (existingProfile?.technical?.platform) return;

  const minimalTechnical: SiteTechnicalProfile = {
    platform: platformId,
    framework: null,
    requiresJsForPrice: false,
    priceAppearanceDelayMs: 1000,
    cdn: null,
    botProtection: [],
    backgroundFetchBlocked: false,
    preferredExtractionMethod: null,
    technicalLastVerifiedAt: Date.now(),
    extractionSuccessCount: 0,
    extractionFailureCount: 0,
  };
  await mergeTechnicalProfile(domain, minimalTechnical, false, null);
}

interface ApplyStoreIntelligenceOptions {
  applyCurrencyFromIntel: boolean;
}

async function applyStoreIntelligenceAndTriggerAnalysis(
  product: TrackedProduct,
  domain: string,
  observation: ProductObservation | null,
  adapter: PlatformAdapter,
  options: ApplyStoreIntelligenceOptions
): Promise<void> {
  const existingProfile = await getStoreProfile(domain);

  const intel = existingProfile?.intelligence;
  if (intel) {
    const updates: Partial<TrackedProduct> = {};
    if (options.applyCurrencyFromIntel && !product.currency && intel.currency) {
      updates.currency = intel.currency;
    }
    if (!product.country && intel.country) updates.country = intel.country;
    if (Object.keys(updates).length > 0) {
      await updateProduct(product.id, updates);
    }
  }

  if (!existingProfile?.intelligence) {
    await setStoreAnalysisPending(domain, {
      startedAt: Date.now(),
      productUrl: product.url,
      triggeredBy: 'tracking',
      retryCount: 0,
    });
    await runStoreAnalysis(domain, product.url, observation, adapter);
  }
}

interface BootstrapPipelineOptions {
  scrapeRequest: ScrapeRequest;
  mode: UpsertMode;
  errorLogLabel: string;
}

async function runBootstrapPipeline(
  product: TrackedProduct,
  domain: string,
  adapter: PlatformAdapter,
  options: BootstrapPipelineOptions
): Promise<void> {
  try {
    const fetchResult = await adapter.scrapePrice(options.scrapeRequest);

    if (fetchResult.html) {
      cacheHtml(product.url, fetchResult.html);
    }

    if (options.mode === 'priced' && !product.currency && fetchResult.currency) {
      await updateProduct(product.id, { currency: fetchResult.currency });
    }

    const fetchWorks = options.mode === 'priced' ? fetchResult.price !== null : false;
    if (fetchResult.technicalProfile) {
      await mergeTechnicalProfile(
        domain,
        fetchResult.technicalProfile,
        fetchWorks,
        fetchResult.extractionMethod
      );
    }

    if (fetchResult.meta?.organization || fetchResult.meta?.siteName) {
      await maybeUpdateStoreProfile(domain, fetchResult.meta);
    }

    if (options.mode === 'priced' && !fetchWorks) {
      log.info('network fetch validation failed — will use tab-based extraction', { domain });
    }

    const llmSettings = await getLlmSettings();
    if (isLlmActive(llmSettings)) {
      const html = getCachedHtml(product.url) ?? '';
      const enrichment = await adapter.enrichProduct(product.url, html);
      if (enrichment) await saveEnrichment(product.id, enrichment);
    }
  } catch (e) {
    log.warn('bootstrap pipeline failed', { label: options.errorLogLabel, error: String(e) });
  }
}

async function runCreateFollowups(
  product: TrackedProduct,
  observation: ProductObservation,
  mode: UpsertMode,
  adapter: PlatformAdapter
): Promise<void> {
  const domain = extractDomain(product.url);
  const platform = findPlatform(observation.platform);
  const constraints = getConstraints(platform);

  await ensureStoreProfile(domain);
  await prePopulateStoreProfile(domain, platform?.id ?? null);

  if (constraints.allowNetworkFetch && (await hasHostPermission(product.url))) {
    runBootstrapPipeline(product, domain, adapter, {
      scrapeRequest: {
        url: product.url,
        extractionMethod:
          mode === 'priced' ? (product.extractionMethod ?? 'dom_selector') : 'dom_selector',
        selector:
          mode === 'priced' ? product.selector : (product.availabilitySelector ?? undefined),
      },
      mode,
      errorLogLabel:
        mode === 'priced' ? 'KeenSense:' : 'KeenSense: Availability enrichment failed:',
    }).catch(() => {});
  }

  applyStoreIntelligenceAndTriggerAnalysis(
    product,
    domain,
    mode === 'priced' ? observation : null,
    adapter,
    { applyCurrencyFromIntel: mode === 'priced' }
  ).catch((e) => log.warn('store analysis trigger failed', { domain, error: String(e) }));
}

async function runUpdatePricedFollowups(
  product: TrackedProduct,
  observation: ProductObservation,
  adapter: PlatformAdapter
): Promise<void> {
  const domain = extractDomain(product.url);
  const platform = findPlatform(observation.platform);
  const constraints = getConstraints(platform);

  if (constraints.allowNetworkFetch && (await hasHostPermission(product.url))) {
    const profile = await getStoreProfile(domain);
    if (profile?.technical?.technicalLastVerifiedAt) {
      const age = Date.now() - profile.technical.technicalLastVerifiedAt;
      if (age < FETCH_BLOCKED_TTL_MS) return;
    }
    adapter
      .scrapePrice({
        url: product.url,
        extractionMethod: product.extractionMethod ?? 'dom_selector',
        selector: product.selector,
      })
      .then(async (fetchResult) => {
        const fetchWorks = fetchResult.price !== null;
        if (fetchResult.technicalProfile) {
          await mergeTechnicalProfile(
            domain,
            fetchResult.technicalProfile,
            fetchWorks,
            fetchResult.extractionMethod
          );
        }
        if (!fetchWorks) {
          log.info('network fetch validation failed — will use tab-based extraction', { domain });
        }
      })
      .catch((e) => log.warn('post-update scrape failed', { url: product.url, error: String(e) }));
  }
}

async function persistOutcome(
  outcome: Extract<TrackProductOutcome, { kind: 'created' | 'updated' }>,
  products: TrackedProduct[]
): Promise<void> {
  if (outcome.kind === 'created') {
    await addProduct(outcome.product);
  } else {
    await saveProducts(products);
  }
}

export async function handleElementSelected(
  msg: ElementSelectedMsg,
  adapter: PlatformAdapter
): Promise<ElementSelectedResponse> {
  const products = await getProducts();
  const now = Date.now();
  const observation = msg.observation;
  const outcome = upsertTrackedProduct(observation, products, { mode: 'priced' }, now, () =>
    crypto.randomUUID()
  );

  if (outcome.kind === 'invalid_price') return { ok: false, reason: 'invalid_price' };
  if (outcome.kind === 'already_tracked') return { ok: true, reason: 'already_tracked' };

  await persistOutcome(outcome, products);

  if (outcome.kind === 'created') {
    // A product born without host access (in-page banner, or a denied prompt)
    // never enters the check rotation, so the gate never fires for it. Mark it
    // blocked and write the visible log entry here so the Logs tab + grant
    // affordance surface immediately. See "Visibility gap" in the plan.
    if (!(await hasHostPermission(outcome.product.url))) {
      const next = transitionProductState(outcome.product, { type: 'permission_blocked' });
      await updateProduct(outcome.product.id, {
        status: next.status,
        pausedReason: next.pausedReason,
        errorMessage: PERMISSION_REQUIRED_ERROR,
      });
      await finalizeCheckLog(
        outcome.product.id,
        permissionBlockedLogEntry({
          id: crypto.randomUUID(),
          productId: outcome.product.id,
          timestamp: Date.now(),
        })
      );
    }
    log.info('product tracked', {
      title: outcome.product.title,
      price: formatPrice(outcome.product.currentPrice ?? 0, outcome.product.currency ?? ''),
    });
    runCreateFollowups(outcome.product, observation, 'priced', adapter).catch(() => {});
    if (observation.listId) {
      const lists = await getProductLists();
      const target = lists.find((l) => l.id === observation.listId);
      if (target && !target.productIds.includes(outcome.product.id)) {
        await updateProductList(observation.listId, {
          productIds: [...target.productIds, outcome.product.id],
        });
      }
    }
    return { ok: true, reason: 'created' };
  }

  log.info('product updated', {
    title: outcome.product.title,
    price: formatPrice(outcome.product.currentPrice ?? 0, outcome.product.currency ?? ''),
  });
  runUpdatePricedFollowups(outcome.product, observation, adapter).catch(() => {});
  return { ok: true, reason: 'updated' };
}

export async function handleTrackAvailability(
  msg: TrackAvailabilityMsg,
  adapter: PlatformAdapter
): Promise<TrackAvailabilityResponse> {
  const products = await getProducts();
  const now = Date.now();
  const observation = msg.observation;
  const outcome = upsertTrackedProduct(observation, products, { mode: 'availability' }, now, () =>
    crypto.randomUUID()
  );

  if (outcome.kind === 'already_tracked') return { ok: true, reason: 'already_tracked' };
  if (outcome.kind !== 'created') return { ok: false, reason: 'created' };

  await persistOutcome(outcome, products);
  log.info('availability tracked', {
    title: outcome.product.title,
    stock: outcome.product.currentStock,
  });
  runCreateFollowups(outcome.product, observation, 'availability', adapter).catch(() => {});

  return { ok: true, reason: 'created' };
}
