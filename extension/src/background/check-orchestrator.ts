import { findPlatform } from '../shared/platforms';
import { computeAcquisitionPolicy } from '../shared/acquisition-policy';
import type { ScrapePriceResponse } from '../shared/messages';
import type {
  TrackedProduct,
  AcquisitionLayer,
  TriggeredBy,
  ExtractionRecipe,
  SiteTechnicalProfile,
  StockStatus,
  ExtractionAttempt,
  ExtractionMethod,
  CheckLogError,
} from '../shared/types';
import { PERMISSION_REQUIRED_ERROR } from '../shared/types';
import {
  updateProduct,
  beginCheckLog,
  finalizeCheckLog,
  permissionBlockedLogEntry,
  clearActiveCheck,
  getSettings,
  getRecipe,
  saveRecipe,
  getLlmSettings,
  saveProductMeta,
  getEnrichment,
  saveEnrichment,
  getStoreProfile,
} from '../shared/storage';
import { parseMoney, formatPrice, extractDomain, type MoneyContext } from '../shared/price';
import { normalizeAvailability } from '../shared/extraction';
import {
  notifyStockChange,
  notifyPriceDrop,
  notifyPriceAppeared,
  notifyDiscountDetected,
  notifyVariantStockChange,
  notifyProductGone,
  notifyPageChanged,
} from './notifier';
import {
  stockChangePriority,
  shouldNotifyPriceDrop,
  shouldFireStockNotification,
  shouldNotifyDiscount,
  shouldNotifyProductGone,
  discountPercent,
} from '../domain/predicates';
import { transitionProductState } from '../domain/product-status';
import { isDowngrade } from '../domain/extraction-fidelity';
import { isWithinQuietHours } from '../shared/quiet-hours';
import type { CheckRunContext } from './check-context';
import { isAvailabilityOnlyProduct, hasSufficientObservation } from './observation-helpers';
import { maybeUpdateStoreProfile, mergeTechnicalProfile } from './store-profile-manager';
import { reconcileVariantAttributes } from './variant-reconciliation';
import {
  tryExtractFromOpenTab,
  tryScrapePriceWithTab,
  type TabExtractionParams,
} from './tab-acquisition';
import { hasHostPermission } from './permissions';
import {
  LLM_REGEN_COOLDOWN_MS,
  LLM_REGEN_MIN_ERRORS,
  LLM_REGEN_MIN_ERRORS_NO_FALLBACK,
  MAX_PRICE_HISTORY,
  MAX_STOCK_HISTORY,
  ONE_DAY_MS,
} from '../domain/constants';
import { createLogger } from '../shared/logger';

const log = createLogger('check-orchestrator');

interface CheckState {
  product: TrackedProduct;
  triggeredBy: TriggeredBy;
  domain: string;
  now: number;
  recipe: ExtractionRecipe | null;
  allowLlmRegeneration: boolean;
  technicalProfile: SiteTechnicalProfile | undefined;
  domainRecipe: ExtractionRecipe | undefined;
  priceDelay: number | undefined;
  priceFormat: 'us' | 'eu' | 'auto' | undefined;
  extractionParams: TabExtractionParams;
  acquisitionLayer: AcquisitionLayer;
  layersAttempted: AcquisitionLayer[];
}

async function prepareCheckState(
  product: TrackedProduct,
  triggeredBy: TriggeredBy
): Promise<CheckState> {
  const [recipe, llmSettings] = await Promise.all([getRecipe(product.id), getLlmSettings()]);

  const now = Date.now();
  const hasNoFallback = !product.selector && !recipe;
  const minErrors = hasNoFallback ? LLM_REGEN_MIN_ERRORS_NO_FALLBACK : LLM_REGEN_MIN_ERRORS;
  const allowLlmRegeneration =
    llmSettings.llmEnabled &&
    !!llmSettings.apiKey &&
    product.consecutiveErrors >= minErrors &&
    (!product.lastRegenAttemptAt || now - product.lastRegenAttemptAt > LLM_REGEN_COOLDOWN_MS);

  const domain = extractDomain(product.url);
  const existingProfile = await getStoreProfile(domain);
  const technicalProfile = existingProfile?.technical;
  const domainRecipe = existingProfile?.domainRecipe ?? undefined;
  const priceDelay = technicalProfile?.priceAppearanceDelayMs;
  const priceFormat = existingProfile?.intelligence?.priceFormat;

  const extractionParams: TabExtractionParams = {
    url: product.url,
    selector: product.selector,
    recipe: recipe ?? undefined,
    domainRecipe,
    allowLlmRegeneration,
    preferredMethod: technicalProfile?.preferredExtractionMethod ?? undefined,
    variantId: product.variantId,
    variantAttributes: product.variantAttributes,
    availabilitySelector: product.availabilitySelector,
  };

  return {
    product,
    triggeredBy,
    domain,
    now,
    recipe,
    allowLlmRegeneration,
    technicalProfile,
    domainRecipe,
    priceDelay,
    priceFormat,
    extractionParams,
    acquisitionLayer: 'network',
    layersAttempted: [],
  };
}

async function routeAcquisition(
  ctx: CheckRunContext,
  state: CheckState
): Promise<ScrapePriceResponse> {
  const {
    product,
    technicalProfile,
    priceDelay,
    extractionParams,
    recipe,
    allowLlmRegeneration,
    domainRecipe,
  } = state;

  let response: ScrapePriceResponse | null = null;
  let triedOpenTab = false;

  const platform = findPlatform(technicalProfile?.platform);
  const policy = computeAcquisitionPolicy({
    platform,
    profile: technicalProfile,
    now: Date.now(),
  });

  if (policy.preference === 'tab-first') {
    triedOpenTab = true;
    state.layersAttempted.push('existing_tab');
    response = await tryExtractFromOpenTab(ctx, product, extractionParams);
    if (response && hasSufficientObservation(product, response)) {
      state.acquisitionLayer = 'existing_tab';
    } else if (policy.allowBackgroundTab) {
      const hasVariantActions = !!product.variantSelector?.actions.length;
      const budget = hasVariantActions ? ctx.variantTabScrapesBudget : ctx.tabScrapesBudget;
      if (budget > 0) {
        if (hasVariantActions) {
          ctx.variantTabScrapesBudget--;
        } else {
          ctx.tabScrapesBudget--;
        }
        // Don't kick off a ~15s tab load with no run budget left.
        ctx.throwIfExpired();
        state.layersAttempted.push('background_tab');
        response = await tryScrapePriceWithTab(ctx, product, priceDelay, extractionParams);
        if (response && hasSufficientObservation(product, response)) {
          state.acquisitionLayer = 'background_tab';
        }
      }
    }
  }

  if (!response || !hasSufficientObservation(product, response)) {
    if (!triedOpenTab) {
      state.layersAttempted.push('existing_tab');
      response = await tryExtractFromOpenTab(ctx, product, extractionParams);
    }
    if (!response || !hasSufficientObservation(product, response)) {
      state.layersAttempted.push('network');
      response = await ctx.adapter.scrapePrice({
        url: product.url,
        extractionMethod: product.extractionMethod ?? 'schema_jsonld',
        selector: product.selector,
        recipe: recipe ?? undefined,
        domainRecipe,
        allowLlmRegeneration,
        preferredMethod: technicalProfile?.preferredExtractionMethod ?? undefined,
        variantId: product.variantId,
        variantAttributes: product.variantAttributes,
        availabilitySelector: product.availabilitySelector,
        signal: ctx.signal,
      });

      if (
        (!hasSufficientObservation(product, response) || response.error) &&
        (state.triggeredBy === 'alarm' ||
          technicalProfile?.backgroundFetchBlocked ||
          response.technicalProfile?.backgroundFetchBlocked ||
          technicalProfile?.requiresJsForPrice ||
          response.technicalProfile?.requiresJsForPrice)
      ) {
        const hasVariantActions = !!product.variantSelector?.actions.length;
        const budget = hasVariantActions ? ctx.variantTabScrapesBudget : ctx.tabScrapesBudget;
        if (budget > 0) {
          if (hasVariantActions) {
            ctx.variantTabScrapesBudget--;
          } else {
            ctx.tabScrapesBudget--;
          }
          // Don't kick off a ~15s tab load with no run budget left.
          ctx.throwIfExpired();
          state.layersAttempted.push('background_tab');
          const effectiveDelay = response.technicalProfile?.priceAppearanceDelayMs ?? priceDelay;
          response = await tryScrapePriceWithTab(ctx, product, effectiveDelay, extractionParams);
          if (hasSufficientObservation(product, response)) {
            state.acquisitionLayer = 'background_tab';
          }
        } else if (hasVariantActions) {
          log.info('deferred variant tab scrape — budget exhausted', {
            title: product.title,
          });
        }
      }
    }
  }

  if (!response) {
    response = {
      price: null,
      currency: null,
      extractionMethod: null,
      attempts: [],
      error: 'all_layers_exhausted',
    };
  }

  return response;
}

const METHOD_CONFIDENCE: Record<ExtractionMethod, number> = {
  schema_jsonld: 0.95,
  open_graph: 0.95,
  microdata: 0.95,
  platform_data: 0.9,
  recipe: 0.8,
  dom_selector: 0.6,
  availability_selector: 0.6,
  llm: 0.5,
};

function attemptConfidence(attempt: ExtractionAttempt): number {
  if (!attempt.success) return 0;
  if (attempt.method === 'llm' && attempt.llmModel === 'chrome-built-in-ai') return 0.55;
  return METHOD_CONFIDENCE[attempt.method] ?? 0.5;
}

function withConfidence(attempts: ExtractionAttempt[]): ExtractionAttempt[] {
  return attempts.map((a) => ({ ...a, confidence: attemptConfidence(a) }));
}

interface ClassifiedError {
  error: CheckLogError | null;
  errorDetail?: string;
}

const KNOWN_ERROR_CODES: ReadonlySet<CheckLogError> = new Set([
  'no_price_found',
  'captcha_blocked',
  'fetch_failed',
  'all_layers_exhausted',
  'http_404',
  'http_410',
]);

export function classifyCheckLogError(
  responseError: string | null | undefined,
  technicalProfile: SiteTechnicalProfile | undefined
): ClassifiedError {
  if (!responseError) return { error: null };
  if (KNOWN_ERROR_CODES.has(responseError as CheckLogError)) {
    const code = responseError as CheckLogError;
    if (code === 'no_price_found' && technicalProfile?.backgroundFetchBlocked) {
      return { error: 'captcha_blocked' };
    }
    return { error: code };
  }
  return { error: 'fetch_failed', errorDetail: responseError };
}

// --- Notification intents (collected during helpers, fired after persistence) ---

export type NotificationIntent =
  | { type: 'price_drop'; product: TrackedProduct; oldPrice: number; newPrice: number }
  | { type: 'price_appeared'; product: TrackedProduct; price: number }
  | {
      type: 'stock_changed';
      product: TrackedProduct;
      newStock: StockStatus;
      priority: 'high' | 'medium' | 'low';
    }
  | {
      type: 'variant_stock_changed';
      product: TrackedProduct;
      variantKey: string;
      newStock: StockStatus;
      priority: 'high' | 'medium' | 'low';
    }
  | { type: 'discount_detected'; product: TrackedProduct; salePrice: number; listPrice: number }
  | { type: 'product_gone'; product: TrackedProduct }
  | { type: 'page_changed'; product: TrackedProduct };

interface PrevSnapshot {
  price: number | null;
  stock: StockStatus;
  extractionMethod: TrackedProduct['extractionMethod'];
  variantStock: Record<string, StockStatus>;
}

// --- Extracted helpers (exported for testability) ---

/** @internal */
export function applyRecipeOutcome(
  draft: TrackedProduct,
  response: ScrapePriceResponse,
  allowLlmRegeneration: boolean,
  now: number
): void {
  if (response.newRecipe) {
    draft.recipeGeneratedAt = now;
    draft.lastRegenAttemptAt = now;
    draft.extractionMethod = 'recipe';
  } else if (allowLlmRegeneration) {
    draft.lastRegenAttemptAt = now;
  }
}

/** @internal */
export function applyPriceObservation(
  prev: PrevSnapshot,
  draft: TrackedProduct,
  response: ScrapePriceResponse,
  settings: import('../shared/types').ExtensionSettings,
  intents: NotificationIntent[],
  ctx: MoneyContext = {}
): number | null {
  if (response.error === 'http_404' || response.error === 'http_410') {
    const next = transitionProductState(draft, { type: 'page_not_found' });
    draft.status = next.status;
    draft.pausedReason = next.pausedReason;
    draft.errorMessage = 'Product page is no longer available';
    draft.currentStock = 'discontinued';
    if (!draft.stockHistory) draft.stockHistory = [];
    draft.stockHistory.push({ status: 'discontinued', timestamp: Date.now() });
    if (draft.stockHistory.length > MAX_STOCK_HISTORY) {
      draft.stockHistory = draft.stockHistory.slice(-MAX_STOCK_HISTORY);
    }
    draft.lastStockChangedAt = Date.now();

    if (shouldNotifyProductGone(settings)) {
      intents.push({ type: 'product_gone', product: draft });
    }

    log.info('page not found — checks paused', { title: draft.title });
    return null;
  }

  if (response.error && response.error !== 'no_price_found') {
    draft.consecutiveErrors++;
    draft.errorMessage = response.error;
    draft.lastCheckedAt = Date.now();
    const next = transitionProductState(draft, {
      type: 'error_incremented',
      consecutiveErrors: draft.consecutiveErrors,
    });
    draft.status = next.status;
    draft.pausedReason = next.pausedReason;
    return null;
  }

  if (response.price === null || parseMoney(response.price, ctx).amount === null) {
    const rawStock = normalizeAvailability(response.availability ?? response.meta?.availability);
    const priceAbsentByDesign =
      rawStock === 'out_of_stock' ||
      rawStock === 'discontinued' ||
      rawStock === 'back_order' ||
      draft.currentPrice === null;

    if (priceAbsentByDesign) {
      draft.consecutiveErrors = 0;
      draft.errorMessage = undefined;
      draft.lastCheckedAt = Date.now();
    } else {
      draft.consecutiveErrors++;
      draft.errorMessage = response.error || 'Price element not found';
      draft.lastCheckedAt = Date.now();
      const next = transitionProductState(draft, {
        type: 'error_incremented',
        consecutiveErrors: draft.consecutiveErrors,
      });
      draft.status = next.status;
      draft.pausedReason = next.pausedReason;
    }
    return null;
  }

  const newPrice = parseMoney(response.price, ctx).amount;
  if (newPrice === null) {
    draft.consecutiveErrors++;
    draft.errorMessage = 'Could not parse price text';
    return null;
  }

  const isFirstPrice = draft.originalPrice === null;

  if (isFirstPrice) {
    draft.originalPrice = newPrice;
    draft.extractionMethod = response.extractionMethod ?? draft.extractionMethod;
  }

  draft.currentPrice = newPrice;
  draft.variantAttributes = reconcileVariantAttributes(
    draft.variantAttributes,
    response.variantAttributes,
    response.variantMatch
  );
  if (response.currency) {
    draft.currency = response.currency;
  }
  draft.consecutiveErrors = 0;
  draft.errorMessage = undefined;
  draft.lastCheckedAt = Date.now();
  if (response.extractionMethod) {
    draft.extractionMethod = response.extractionMethod;
  }
  if (response.extractionMethod === 'recipe') {
    draft.recipeSuccessfulCheckRuns = (draft.recipeSuccessfulCheckRuns ?? 0) + 1;
  }
  draft.priceHistory.push({ price: newPrice, timestamp: Date.now() });
  if (draft.priceHistory.length > MAX_PRICE_HISTORY) {
    draft.priceHistory = draft.priceHistory.slice(-MAX_PRICE_HISTORY);
  }
  const retentionDays = settings.historyRetentionDays;
  if (retentionDays !== undefined && retentionDays > 0) {
    const cutoff = Date.now() - retentionDays * ONE_DAY_MS;
    draft.priceHistory = draft.priceHistory.filter((entry) => entry.timestamp >= cutoff);
  }

  if (isFirstPrice) {
    if (settings.enableNotifications) {
      intents.push({ type: 'price_appeared', product: draft, price: newPrice });
    }
  } else if (prev.price !== null) {
    if (shouldNotifyPriceDrop(prev.price, newPrice, draft.currentStock, settings)) {
      intents.push({ type: 'price_drop', product: draft, oldPrice: prev.price, newPrice });
    }
  }

  log.info('price observed', {
    title: draft.title,
    price: formatPrice(newPrice, draft.currency ?? '$'),
  });

  // Use prev.extractionMethod (captured before mutations) to detect degradation.
  // Maintain a streak counter so a single divergence does not flip status.
  const downgrade = isDowngrade(prev.extractionMethod, response.extractionMethod ?? null);
  const nextDowngrades = downgrade ? draft.consecutiveDowngrades + 1 : 0;
  const next = transitionProductState(draft, {
    type: 'check_succeeded',
    usedMethod: response.extractionMethod ?? null,
    expectedMethod: prev.extractionMethod,
    consecutiveDowngrades: nextDowngrades,
  });
  draft.status = next.status;
  draft.pausedReason = next.pausedReason;
  draft.consecutiveDowngrades = nextDowngrades;

  return newPrice;
}

/** @internal */
export function applyStockObservation(
  prev: PrevSnapshot,
  draft: TrackedProduct,
  response: ScrapePriceResponse,
  settings: import('../shared/types').ExtensionSettings,
  intents: NotificationIntent[]
): void {
  const rawAvailability = response.availability ?? response.meta?.availability;
  const newStock = normalizeAvailability(rawAvailability);

  if (newStock !== 'unknown') {
    draft.currentStock = newStock;

    if (prev.stock !== newStock) {
      if (!draft.stockHistory) draft.stockHistory = [];
      draft.stockHistory.push({ status: newStock, timestamp: Date.now() });
      if (draft.stockHistory.length > MAX_STOCK_HISTORY) {
        draft.stockHistory = draft.stockHistory.slice(-MAX_STOCK_HISTORY);
      }
      draft.lastStockChangedAt = Date.now();

      const priority = stockChangePriority(prev.stock, newStock);
      if (shouldFireStockNotification(priority, settings)) {
        intents.push({ type: 'stock_changed', product: draft, newStock, priority: priority! });
      }

      if (newStock === 'discontinued') {
        const next = transitionProductState(draft, { type: 'stock_discontinued' });
        draft.status = next.status;
        draft.pausedReason = next.pausedReason;
      }
    }
  } else if (
    isAvailabilityOnlyProduct(draft) &&
    draft.availabilitySelector &&
    prev.stock !== 'unknown'
  ) {
    draft.currentStock = 'unknown';
    intents.push({ type: 'page_changed', product: draft });
  }
}

/** @internal */
export async function applyDiscountObservation(
  draft: TrackedProduct,
  response: ScrapePriceResponse,
  newPrice: number | null,
  settings: import('../shared/types').ExtensionSettings,
  intents: NotificationIntent[],
  ctx: MoneyContext = {}
): Promise<void> {
  const rawListPrice = response.listPrice ?? response.meta?.listPrice;
  if (!rawListPrice || newPrice === null) return;

  const listPriceNum = parseMoney(rawListPrice, ctx).amount;
  if (listPriceNum === null || listPriceNum <= newPrice) return;

  const discountPct = discountPercent(listPriceNum, newPrice);
  const existingEnrichment = await getEnrichment(draft.id);
  const isNewDiscount =
    !existingEnrichment?.listPrice || existingEnrichment.listPrice !== listPriceNum;
  await saveEnrichment(draft.id, {
    ...(existingEnrichment ?? { enrichedAt: Date.now() }),
    listPrice: listPriceNum,
    discountPercent: discountPct,
    enrichedAt: Date.now(),
  });

  if (isNewDiscount && shouldNotifyDiscount(settings, listPriceNum, newPrice)) {
    intents.push({
      type: 'discount_detected',
      product: draft,
      salePrice: newPrice,
      listPrice: listPriceNum,
    });
  }
}

async function fireNotifications(intents: NotificationIntent[]): Promise<void> {
  const settings = await getSettings();
  if (isWithinQuietHours(settings)) return;
  for (const intent of intents) {
    switch (intent.type) {
      case 'price_drop':
        await notifyPriceDrop(intent.product, intent.oldPrice, intent.newPrice);
        break;
      case 'price_appeared':
        await notifyPriceAppeared(intent.product, intent.price);
        break;
      case 'stock_changed':
        if (intent.newStock === 'in_stock' && settings.backInStockNotifications === false) break;
        notifyStockChange(intent.product, intent.newStock, intent.priority);
        break;
      case 'variant_stock_changed':
        if (intent.newStock === 'in_stock' && settings.backInStockNotifications === false) break;
        notifyVariantStockChange(
          intent.product,
          intent.variantKey,
          intent.newStock,
          intent.priority
        );
        break;
      case 'discount_detected':
        await notifyDiscountDetected(intent.product, intent.salePrice, intent.listPrice);
        break;
      case 'product_gone':
        notifyProductGone(intent.product);
        break;
      case 'page_changed':
        notifyPageChanged(intent.product);
        break;
    }
  }
}

// --- Orchestrator ---

/** @internal */
export async function applyCheckResult(
  state: CheckState,
  response: ScrapePriceResponse
): Promise<number | null> {
  const { product, domain, now, allowLlmRegeneration } = state;

  // Snapshot for comparisons — captured BEFORE any mutations
  const prev: PrevSnapshot = {
    price: product.currentPrice,
    stock: (product.currentStock ?? 'unknown') as StockStatus,
    extractionMethod: product.extractionMethod,
    variantStock: product.variantStock ? { ...product.variantStock } : {},
  };

  const settings = await getSettings();
  const intents: NotificationIntent[] = [];

  // Save recipe (async — must happen before price observation touches extractionMethod)
  if (response.newRecipe) {
    await saveRecipe(product.id, response.newRecipe);
  }
  applyRecipeOutcome(product, response, allowLlmRegeneration, now);

  // Thread the signals the codebase already knows into the numeric parser. `response.currency`
  // may be a bare symbol on the tab path — `parseMoney` ignores any non-ISO isoCurrency, so no
  // call-site sanitizing is needed.
  const moneyCtx: MoneyContext = {
    priceFormat: state.priceFormat,
    isoCurrency: response.currency,
    country: product.country ?? response.country,
  };

  const newPrice = applyPriceObservation(prev, product, response, settings, intents, moneyCtx);
  applyStockObservation(prev, product, response, settings, intents);
  await applyDiscountObservation(product, response, newPrice, settings, intents, moneyCtx);
  product.variantStock = {};

  if (!product.country && response.country) {
    product.country = response.country;
  }

  // Persist FIRST — if this throws, intents are discarded
  await updateProduct(product.id, {
    currentPrice: product.currentPrice,
    currency: product.currency,
    priceHistory: product.priceHistory,
    lastCheckedAt: product.lastCheckedAt,
    consecutiveErrors: product.consecutiveErrors,
    consecutiveDowngrades: product.consecutiveDowngrades,
    errorMessage: product.errorMessage,
    status: product.status,
    pausedReason: product.pausedReason,
    extractionMethod: product.extractionMethod,
    recipeGeneratedAt: product.recipeGeneratedAt,
    lastRegenAttemptAt: product.lastRegenAttemptAt,
    currentStock: product.currentStock,
    stockHistory: product.stockHistory,
    lastStockChangedAt: product.lastStockChangedAt,
    country: product.country,
    variantStock: product.variantStock,
    variantStockHistory: product.variantStockHistory,
    recipeSuccessfulCheckRuns: product.recipeSuccessfulCheckRuns,
    variantAttributes: product.variantAttributes,
  });

  if (response.meta) {
    const { organization: _org, siteName: _site, ...productFields } = response.meta;
    const hasProductMeta =
      productFields.imageUrl ||
      productFields.brand ||
      productFields.availability ||
      productFields.rating ||
      productFields.categoryPath;
    if (hasProductMeta) {
      await saveProductMeta(product.id, productFields);
    }
  }

  if (response.meta?.organization || response.meta?.siteName) {
    await maybeUpdateStoreProfile(domain, response.meta);
  }

  if (response.technicalProfile) {
    await mergeTechnicalProfile(
      domain,
      response.technicalProfile,
      hasSufficientObservation(product, response),
      response.extractionMethod
    );
  }

  // Notify LAST — only reached if persistence succeeded
  await fireNotifications(intents);

  return newPrice;
}

export async function processProductCheck(
  ctx: CheckRunContext,
  product: TrackedProduct,
  triggeredBy: TriggeredBy
): Promise<ScrapePriceResponse | null> {
  const checkStart = performance.now();
  const logId = crypto.randomUUID();
  const logTimestamp = Date.now();

  let state: CheckState | null = null;
  let lastResponse: ScrapePriceResponse | null = null;
  let finalized = false;

  try {
    await beginCheckLog({
      id: logId,
      productId: product.id,
      timestamp: logTimestamp,
      acquisitionLayer: 'network',
      triggeredBy,
    });
  } catch {
    log.error('failed to write initial check log', { title: product.title });
  }

  try {
    if (!(await hasHostPermission(product.url))) {
      const nextState = transitionProductState(product, { type: 'permission_blocked' });
      product.status = nextState.status;
      product.pausedReason = nextState.pausedReason;
      product.errorMessage = PERMISSION_REQUIRED_ERROR;
      // do not bump consecutiveErrors or stamp lastCheckedAt — the check never ran
      await updateProduct(product.id, {
        status: product.status,
        pausedReason: product.pausedReason,
        errorMessage: PERMISSION_REQUIRED_ERROR,
      });
      try {
        await finalizeCheckLog(
          product.id,
          permissionBlockedLogEntry({
            id: logId,
            productId: product.id,
            timestamp: logTimestamp,
            durationMs: Math.round(performance.now() - checkStart),
            triggeredBy,
          })
        );
        finalized = true;
      } catch (e) {
        log.error('failed to finalize permission check log', {
          title: product.title,
          error: String(e),
        });
      }
      return null;
    }

    try {
      state = await prepareCheckState(product, triggeredBy);
      const response = await routeAcquisition(ctx, state);
      lastResponse = response;
      const newPrice = await applyCheckResult(state, response);

      try {
        const classified = classifyCheckLogError(response.error, response.technicalProfile);
        await finalizeCheckLog(product.id, {
          id: logId,
          productId: product.id,
          timestamp: logTimestamp,
          acquisitionLayer: state.acquisitionLayer,
          attempts: withConfidence(response.attempts ?? []),
          resultPrice: newPrice,
          resultCurrency: response.currency ?? null,
          resultMethod: response.extractionMethod ?? null,
          error: classified.error,
          ...(classified.errorDetail ? { errorDetail: classified.errorDetail } : {}),
          durationMs: Math.round(performance.now() - checkStart),
          triggeredBy,
          checkStatus:
            newPrice != null || hasSufficientObservation(product, response)
              ? 'completed'
              : 'failed',
          httpStatus: response.httpStatus,
          technicalProfile: response.technicalProfile
            ? {
                platform: response.technicalProfile.platform,
                framework: response.technicalProfile.framework,
                botProtection: response.technicalProfile.botProtection,
                backgroundFetchBlocked: response.technicalProfile.backgroundFetchBlocked,
              }
            : undefined,
          layersAttempted: state.layersAttempted,
          htmlSnippet: newPrice == null ? response.htmlSnippet : undefined,
        });
        finalized = true;
      } catch (e) {
        log.error('failed to finalize check log', { title: product.title, error: String(e) });
      }
    } catch (e: unknown) {
      // Run deadline hit while this product was in flight (signal fired, or the
      // synchronous deadline passed). Not a product failure: don't increment
      // consecutiveErrors, don't change status, don't stamp lastCheckedAt — leave
      // it at the head of the oldest-first queue so it is retried first next tick.
      if (ctx.signal.aborted || ctx.remainingMs() <= 0) {
        return null;
      }

      const errorMessage = e instanceof Error ? e.message : String(e);
      product.consecutiveErrors++;
      product.errorMessage = errorMessage;
      product.lastCheckedAt = Date.now();
      const nextState = transitionProductState(product, {
        type: 'error_incremented',
        consecutiveErrors: product.consecutiveErrors,
      });
      product.status = nextState.status;
      product.pausedReason = nextState.pausedReason;

      try {
        await updateProduct(product.id, {
          consecutiveErrors: product.consecutiveErrors,
          errorMessage: product.errorMessage,
          lastCheckedAt: product.lastCheckedAt,
          status: product.status,
          pausedReason: product.pausedReason,
        });
      } catch (storageErr) {
        log.error('failed to persist error state', { error: String(storageErr) });
      }

      try {
        await finalizeCheckLog(product.id, {
          id: logId,
          productId: product.id,
          timestamp: logTimestamp,
          acquisitionLayer: state?.acquisitionLayer ?? 'network',
          attempts: withConfidence(lastResponse?.attempts ?? []),
          resultPrice: null,
          resultCurrency: null,
          resultMethod: null,
          error: 'fetch_failed',
          errorDetail: errorMessage,
          durationMs: Math.round(performance.now() - checkStart),
          triggeredBy,
          checkStatus: 'failed',
          httpStatus: lastResponse?.httpStatus,
          technicalProfile: lastResponse?.technicalProfile
            ? {
                platform: lastResponse.technicalProfile.platform,
                framework: lastResponse.technicalProfile.framework,
                botProtection: lastResponse.technicalProfile.botProtection,
                backgroundFetchBlocked: lastResponse.technicalProfile.backgroundFetchBlocked,
              }
            : undefined,
          layersAttempted: state?.layersAttempted ?? [],
          htmlSnippet: lastResponse?.htmlSnippet,
        });
        finalized = true;
      } catch (e) {
        log.error('failed to finalize check log', { title: product.title, error: String(e) });
      }
    }
  } finally {
    if (!finalized) {
      try {
        await clearActiveCheck(product.id);
      } catch (e) {
        log.error('failed to clear orphaned active check', {
          title: product.title,
          error: String(e),
        });
      }
    }
  }

  return lastResponse;
}
