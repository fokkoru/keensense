import { findPlatform } from '../shared/platforms';
import { computeAcquisitionPolicy } from '../shared/acquisition-policy';
import type { ScrapePriceResponse } from '../shared/messages';
import type {
  TrackedProduct,
  AcquisitionLayer,
  TriggeredBy,
  SiteTechnicalProfile,
  StockStatus,
  CheckLogEntry,
  CheckLogError,
  ExtensionSettings,
} from '../shared/types';
import {
  changeProduct,
  getProducts,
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
import {
  parseMoney,
  formatPrice,
  extractDomain,
  isOtherCurrency,
  type MoneyContext,
} from '../shared/price';
import { normalizeAvailability } from '../shared/extraction';
import {
  notifyStockChange,
  notifyTargetAvailable,
  notifyPriceDrop,
  notifyPriceAppeared,
  notifyDiscountDetected,
  notifyProductGone,
  notifyPageChanged,
  incrementBadge,
} from './notifier';
import {
  isAvailable,
  isStatedUnavailable,
  lastPlausiblePrice,
  stockChangePriority,
  priceNews,
  shouldFireStockNotification,
  shouldNotifyDiscount,
  shouldNotifyProductGone,
  discountPercent,
  isLlmActive,
} from '../domain/predicates';
import { permissionBlocked, transitionProductState } from '../domain/product-status';
import { isDowngrade } from '../domain/extraction-fidelity';
import { isWithinQuietHours } from '../shared/quiet-hours';
import { tabBudgetOf, type CheckRunContext } from './check-context';
import {
  isAvailabilityOnlyProduct,
  hasSufficientObservation,
  lacksTrackedVariant,
} from './observation-helpers';
import { maybeUpdateStoreProfile, mergeTechnicalProfile } from './store-profile-manager';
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
  allowLlmRegeneration: boolean;
  technicalProfile: SiteTechnicalProfile | undefined;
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
    isLlmActive(llmSettings) &&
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
    preferredMethod: product.isPricePicked
      ? 'dom_selector'
      : (technicalProfile?.preferredExtractionMethod ?? undefined),
    variantId: product.variantId,
    variantAttributes: product.variantAttributes,
    availabilitySelector: product.availabilitySelector,
  };

  return {
    product,
    triggeredBy,
    domain,
    now,
    allowLlmRegeneration,
    technicalProfile,
    priceDelay,
    priceFormat,
    extractionParams,
    acquisitionLayer: 'network',
    layersAttempted: [],
  };
}

/** The page's data lacks the price, but a tab where the variant is selected again may show it. */
function needsReplay(product: TrackedProduct, response: ScrapePriceResponse): boolean {
  return (
    response.trackedVariant === 'unresolved' &&
    response.price === null &&
    !!product.selector &&
    !!product.variantSelector?.actions.length
  );
}

/**
 * The fetched HTML lacks the price that the user picked on the page, where scripts may add it. Once
 * a recipe has read the price instead, no tab is needed.
 */
function lacksPickedPrice(product: TrackedProduct, response: ScrapePriceResponse): boolean {
  return (
    !!product.isPricePicked &&
    product.extractionMethod === 'dom_selector' &&
    response.extractionMethod !== 'dom_selector' &&
    !response.trackedVariant &&
    (response.error === 'no_price_found'
      ? !hasSufficientObservation(product, response)
      : response.price !== null)
  );
}

/** The page's script loads the stock of the tracked variant, so the fetched HTML lacks it. */
function needsStockFromTab(response: ScrapePriceResponse): boolean {
  const platform = findPlatform(response.technicalProfile?.platform);
  return (
    !!platform?.siteCharacteristics?.loadsVariantStockByScript &&
    response.trackedVariant === 'listed' &&
    normalizeAvailability(response.availability) === 'unknown'
  );
}

async function routeAcquisition(
  ctx: CheckRunContext,
  state: CheckState
): Promise<ScrapePriceResponse> {
  const { product, technicalProfile, priceDelay, extractionParams } = state;

  const platform = findPlatform(technicalProfile?.platform);
  const policy = computeAcquisitionPolicy({
    platform,
    profile: technicalProfile,
    now: Date.now(),
  });

  const needsTab = (response: ScrapePriceResponse) =>
    needsStockFromTab(response) || needsReplay(product, response);

  product.isTabCheckDeferred = false;
  /** Null when the run may open no more tabs. */
  const openBackgroundTab = async (delay: number | undefined) => {
    const budget = tabBudgetOf(product);
    if (ctx[budget] <= 0) {
      product.isTabCheckDeferred = true;
      log.info('deferred tab scrape — budget exhausted', { title: product.title });
      return null;
    }
    ctx[budget]--;
    // Don't kick off a ~15s tab load with no run budget left.
    ctx.throwIfExpired();
    state.layersAttempted.push('background_tab');
    return tryScrapePriceWithTab(ctx, product, delay, extractionParams);
  };

  state.layersAttempted.push('existing_tab');
  const fromOpenTab = await tryExtractFromOpenTab(ctx, product, extractionParams);
  if (fromOpenTab && !needsTab(fromOpenTab)) {
    state.acquisitionLayer = 'existing_tab';
    return fromOpenTab;
  }

  if ((fromOpenTab || policy.preference === 'tab-first') && policy.allowBackgroundTab) {
    const fromTab = await openBackgroundTab(priceDelay);
    if (fromTab && hasSufficientObservation(product, fromTab)) {
      state.acquisitionLayer = 'background_tab';
      return fromTab;
    }
  }
  if (fromOpenTab) {
    state.acquisitionLayer = 'existing_tab';
    return fromOpenTab;
  }

  state.layersAttempted.push('network');
  const response = await ctx.adapter.scrapePrice({
    ...extractionParams,
    extractionMethod: product.extractionMethod ?? 'schema_jsonld',
    signal: ctx.signal,
  });

  const isSufficient = hasSufficientObservation(product, response);
  const mayNeedScripts =
    state.triggeredBy === 'alarm' ||
    technicalProfile?.backgroundFetchBlocked ||
    response.technicalProfile?.backgroundFetchBlocked ||
    technicalProfile?.requiresJsForPrice ||
    response.technicalProfile?.requiresJsForPrice;
  const mayGainFromTab =
    ((!isSufficient || response.error) && mayNeedScripts) ||
    lacksPickedPrice(product, response) ||
    // The shop knows the user's currency by a cookie, which only a tab sends.
    (response.price !== null && isOtherCurrency(product.currency, response.currency));
  if (!needsTab(response) && !mayGainFromTab) {
    product.isTabCheckDeferred = false;
    return response;
  }

  const fromTab = await openBackgroundTab(
    response.technicalProfile?.priceAppearanceDelayMs ?? priceDelay
  );
  if (!fromTab) return response;
  if (hasSufficientObservation(product, fromTab)) {
    state.acquisitionLayer = 'background_tab';
    return fromTab;
  }
  return isSufficient ? response : fromTab;
}

interface ClassifiedError {
  error: CheckLogError | null;
  errorDetail?: string;
}

const KNOWN_ERROR_CODES: ReadonlySet<CheckLogError> = new Set([
  'no_price_found',
  'captcha_blocked',
  'fetch_failed',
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

function loggedProfile(
  profile: SiteTechnicalProfile | undefined
): CheckLogEntry['technicalProfile'] {
  return profile && { platform: profile.platform, botProtection: profile.botProtection };
}

// --- Notification intents (collected during helpers, fired after persistence) ---

export type NotificationIntent =
  | {
      type: 'price_drop';
      product: TrackedProduct;
      oldPrice: number;
      newPrice: number;
      isTargetNews: boolean;
    }
  | { type: 'target_available'; product: TrackedProduct }
  | { type: 'price_appeared'; product: TrackedProduct; price: number }
  | {
      type: 'stock_changed';
      product: TrackedProduct;
      newStock: StockStatus;
      priority: 'high' | 'medium' | 'low' | null;
    }
  | { type: 'discount_detected'; product: TrackedProduct; salePrice: number; listPrice: number }
  | { type: 'product_gone'; product: TrackedProduct }
  | { type: 'page_changed'; product: TrackedProduct };

interface PrevSnapshot {
  price: number | null;
  stock: StockStatus;
  extractionMethod: TrackedProduct['extractionMethod'];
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
    draft.lastRegenAttemptAt = now;
    draft.extractionMethod = 'recipe';
  } else if (allowLlmRegeneration) {
    draft.lastRegenAttemptAt = now;
  }
}

function priceMissingReason(
  { currentPrice, currency }: TrackedProduct,
  newPrice: number | null,
  { currency: newCurrency, availability, trackedVariant }: ScrapePriceResponse
): TrackedProduct['priceMissingReason'] {
  // Compared as bare numbers, €80 would be a drop from $100.
  if (newPrice !== null) {
    return isOtherCurrency(currency, newCurrency) ? 'other_currency' : undefined;
  }
  if (trackedVariant && trackedVariant !== 'listed') return trackedVariant;
  if (currentPrice === null) return undefined;
  const stock = normalizeAvailability(availability);
  return isStatedUnavailable(stock) ? 'unavailable' : undefined;
}

/** @internal */
export function applyPriceObservation(
  prev: PrevSnapshot,
  draft: TrackedProduct,
  response: ScrapePriceResponse,
  settings: ExtensionSettings,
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

  const { error: failure } = classifyCheckLogError(response.error, response.technicalProfile);
  if (response.error && response.error !== 'no_price_found') {
    draft.consecutiveErrors++;
    draft.errorMessage = failure!;
    draft.lastCheckedAt = Date.now();
    const next = transitionProductState(draft, {
      type: 'error_incremented',
      consecutiveErrors: draft.consecutiveErrors,
    });
    draft.status = next.status;
    draft.pausedReason = next.pausedReason;
    return null;
  }

  const newPrice = response.price === null ? null : parseMoney(response.price, ctx).amount;
  draft.priceMissingReason = priceMissingReason(draft, newPrice, response);

  if (newPrice === null || draft.priceMissingReason) {
    const priceAbsentByDesign =
      draft.priceMissingReason !== undefined ||
      lacksTrackedVariant(response) ||
      draft.currentPrice === null;

    if (priceAbsentByDesign) {
      draft.consecutiveErrors = 0;
      draft.errorMessage = undefined;
      draft.lastCheckedAt = Date.now();
      const next = transitionProductState(draft, { type: 'errors_cleared' });
      draft.status = next.status;
      draft.pausedReason = next.pausedReason;
    } else {
      draft.consecutiveErrors++;
      draft.errorMessage = failure ?? 'no_price_found';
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

  const isFirstPrice = draft.originalPrice === null;
  const oldPrice = lastPlausiblePrice(draft.priceHistory) ?? prev.price;

  if (isFirstPrice) {
    draft.originalPrice = newPrice;
    draft.extractionMethod = response.extractionMethod ?? draft.extractionMethod;
  }

  draft.currentPrice = newPrice;
  draft.variantAttributes ??= response.variantAttributes;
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
  } else if (oldPrice !== null) {
    const newStock = normalizeAvailability(response.availability);
    const stock = newStock === 'unknown' ? draft.currentStock : newStock;
    const { news, isTargetUnreported } = priceNews(oldPrice, draft, stock, settings);
    draft.isTargetUnreported = isTargetUnreported || undefined;
    if (news && newPrice < oldPrice) {
      intents.push({
        type: 'price_drop',
        product: draft,
        oldPrice,
        newPrice,
        isTargetNews: news === 'target',
      });
    } else if (news) {
      intents.push({ type: 'target_available', product: draft });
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
  settings: ExtensionSettings,
  intents: NotificationIntent[]
): void {
  // A page that was not read says nothing about the stock.
  if (response.error && response.error !== 'no_price_found') return;
  const newStock = normalizeAvailability(response.availability);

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
      // That message tells the stock too.
      const isStockTold = intents.some((intent) => intent.type === 'target_available');
      if (!isStockTold && shouldFireStockNotification(priority, settings)) {
        intents.push({ type: 'stock_changed', product: draft, newStock, priority });
      }
    }
    // Also when it was so before: the user may have turned the checks on to see whether it is back.
    if (newStock === 'discontinued') {
      const next = transitionProductState(draft, { type: 'stock_discontinued' });
      draft.status = next.status;
      draft.pausedReason = next.pausedReason;
    }
  } else if (
    isAvailabilityOnlyProduct(draft) &&
    draft.availabilitySelector &&
    !lacksTrackedVariant(response) &&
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
  settings: ExtensionSettings,
  intents: NotificationIntent[],
  ctx: MoneyContext = {}
): Promise<void> {
  const rawListPrice = response.listPrice;
  // Saved now, a discount on a sold-out item would not count as new once it can be bought.
  if (!rawListPrice || newPrice === null || !isAvailable(draft.currentStock)) return;

  const listPriceNum = parseMoney(rawListPrice, ctx).amount;
  if (listPriceNum === null || listPriceNum <= newPrice) return;

  const discountPct = discountPercent(listPriceNum, newPrice);
  const existingEnrichment = await getEnrichment(draft.id);
  const isNewDiscount =
    !existingEnrichment?.listPrice || existingEnrichment.listPrice !== listPriceNum;
  await saveEnrichment(
    draft.id,
    {
      ...(existingEnrichment ?? { enrichedAt: Date.now() }),
      listPrice: listPriceNum,
      discountPercent: discountPct,
      enrichedAt: Date.now(),
    },
    draft.lastCheckedAt
  );

  // One check, one message about the price. With a target set, only the target counts.
  const isPriceSettled =
    draft.targetPrice !== undefined ||
    intents.some(({ type }) => type === 'price_drop' || type === 'price_appeared');
  if (isNewDiscount && !isPriceSettled && shouldNotifyDiscount(settings, listPriceNum, newPrice)) {
    intents.push({
      type: 'discount_detected',
      product: draft,
      salePrice: newPrice,
      listPrice: listPriceNum,
    });
  }
}

/** Quiet hours hold back the message, not the fact: the badge still counts it. */
async function fireNotifications(
  checked: TrackedProduct,
  intents: NotificationIntent[],
  settings: ExtensionSettings
): Promise<void> {
  if (!settings.enableNotifications || intents.length === 0) return;
  const stored = (await getProducts()).find((p) => p.id === checked.id);
  if (!stored || !isSameRevision(stored, checked) || stored.pausedReason === 'user') return;

  const isQuiet = isWithinQuietHours(settings);
  for (const intent of intents) {
    if (isQuiet) {
      await incrementBadge();
      continue;
    }
    try {
      await send(intent);
    } catch (e) {
      log.warn('notification not shown', { type: intent.type, error: String(e) });
    }
  }
}

async function send(intent: NotificationIntent): Promise<void> {
  switch (intent.type) {
    case 'price_drop':
      await notifyPriceDrop(intent.product, intent.oldPrice, intent.newPrice, intent.isTargetNews);
      break;
    case 'target_available':
      await notifyTargetAvailable(intent.product);
      break;
    case 'price_appeared':
      await notifyPriceAppeared(intent.product, intent.price);
      break;
    case 'stock_changed':
      await notifyStockChange(intent.product, intent.newStock, intent.priority);
      break;
    case 'discount_detected':
      await notifyDiscountDetected(intent.product, intent.salePrice, intent.listPrice);
      break;
    case 'product_gone':
      await notifyProductGone(intent.product);
      break;
    case 'page_changed':
      await notifyPageChanged(intent.product);
      break;
  }
}

// --- Orchestrator ---

/** `discarded`: the product was deleted or picked again meanwhile, so the result is not about it. */
export type CheckOutcome = { kind: 'accepted'; price: number | null } | { kind: 'discarded' };

/** Picking the price on the page and every finished check stamp `lastCheckedAt`. */
function isSameRevision(a: TrackedProduct, b: TrackedProduct): boolean {
  return a.lastCheckedAt === b.lastCheckedAt;
}

/**
 * Applies the result of a check of `checked` to the stored product, which has what the user did
 * while the page was loading. Returns the saved product, or null when the result is discarded.
 */
async function saveResult(
  checked: TrackedProduct,
  change: (stored: TrackedProduct) => TrackedProduct
): Promise<TrackedProduct | null> {
  let isAccepted = false;
  const saved = await changeProduct(checked.id, (stored) => {
    isAccepted = isSameRevision(stored, checked);
    return isAccepted ? change(stored) : stored;
  });
  return isAccepted ? saved : null;
}

/** For what follows once the price is saved: its failure does not make the check a failed one. */
async function attempt(step: string, run: () => Promise<void>): Promise<void> {
  try {
    await run();
  } catch (e) {
    log.warn('a step after the price was saved failed', { step, error: String(e) });
  }
}

/** @internal */
export async function applyCheckResult(
  state: CheckState,
  response: ScrapePriceResponse
): Promise<CheckOutcome> {
  const { product, domain, now, allowLlmRegeneration } = state;

  const settings = await getSettings();
  const intents: NotificationIntent[] = [];

  // Thread the signals the codebase already knows into the numeric parser. `response.currency`
  // may be a bare symbol on the tab path — `parseMoney` ignores any non-ISO isoCurrency, so no
  // call-site sanitizing is needed.
  const moneyCtx: MoneyContext = {
    priceFormat: state.priceFormat,
    isoCurrency: response.currency,
    country: product.country ?? response.country,
  };

  let newPrice: number | null = null;
  const saved = await saveResult(product, (stored) => {
    const draft: TrackedProduct = { ...stored, isTabCheckDeferred: product.isTabCheckDeferred };
    const prev: PrevSnapshot = {
      price: stored.currentPrice,
      stock: stored.currentStock ?? 'unknown',
      extractionMethod: stored.extractionMethod,
    };
    applyRecipeOutcome(draft, response, allowLlmRegeneration, now);
    newPrice = applyPriceObservation(prev, draft, response, settings, intents, moneyCtx);
    applyStockObservation(prev, draft, response, settings, intents);
    draft.country ||= response.country ?? undefined;
    return draft;
  });
  if (!saved) return { kind: 'discarded' };

  const { newRecipe, meta, technicalProfile } = response;
  if (newRecipe) {
    await attempt('recipe', () => saveRecipe(saved.id, newRecipe, saved.lastCheckedAt));
  }
  await attempt('discount', () =>
    applyDiscountObservation(saved, response, newPrice, settings, intents, moneyCtx)
  );

  if (meta) {
    const { organization: _org, siteName: _site, ...productFields } = meta;
    const hasProductMeta =
      productFields.imageUrl ||
      productFields.brand ||
      productFields.availability ||
      productFields.rating ||
      productFields.categoryPath;
    if (hasProductMeta) {
      await attempt('meta', () => saveProductMeta(saved.id, productFields, saved.lastCheckedAt));
    }
  }

  if (meta?.organization || meta?.siteName) {
    await attempt('store profile', () => maybeUpdateStoreProfile(domain, meta));
  }

  if (technicalProfile) {
    await attempt('technical profile', () =>
      mergeTechnicalProfile(
        domain,
        technicalProfile,
        hasSufficientObservation(product, response),
        response.extractionMethod
      )
    );
  }

  await attempt('notifications', () => fireNotifications(saved, intents, settings));

  return { kind: 'accepted', price: newPrice };
}

export async function processProductCheck(
  ctx: CheckRunContext,
  product: TrackedProduct,
  triggeredBy: TriggeredBy
): Promise<ScrapePriceResponse | null> {
  // Without a connection no page loads, which says nothing about the product.
  if (!navigator.onLine) return null;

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
      // do not bump consecutiveErrors or stamp lastCheckedAt — the check never ran
      await changeProduct(product.id, permissionBlocked);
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
      if (response.error && !navigator.onLine) return null;
      lastResponse = response;
      const outcome = await applyCheckResult(state, response);
      if (outcome.kind === 'discarded') return null;
      const newPrice = outcome.price;

      try {
        const classified = classifyCheckLogError(response.error, response.technicalProfile);
        await finalizeCheckLog(product.id, {
          id: logId,
          productId: product.id,
          timestamp: logTimestamp,
          acquisitionLayer: state.acquisitionLayer,
          attempts: response.attempts ?? [],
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
          technicalProfile: loggedProfile(response.technicalProfile),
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
      // The same when the connection was lost.
      if (ctx.signal.aborted || ctx.remainingMs() <= 0 || !navigator.onLine) {
        return null;
      }

      try {
        const saved = await saveResult(product, (stored) => {
          const consecutiveErrors = stored.consecutiveErrors + 1;
          return {
            ...stored,
            ...transitionProductState(stored, { type: 'error_incremented', consecutiveErrors }),
            consecutiveErrors,
            errorMessage: 'fetch_failed',
            lastCheckedAt: Date.now(),
          };
        });
        if (!saved) return null;
      } catch (storageErr) {
        log.error('failed to persist error state', { error: String(storageErr) });
      }

      try {
        await finalizeCheckLog(product.id, {
          id: logId,
          productId: product.id,
          timestamp: logTimestamp,
          acquisitionLayer: state?.acquisitionLayer ?? 'network',
          attempts: lastResponse?.attempts ?? [],
          resultPrice: null,
          resultCurrency: null,
          resultMethod: null,
          error: 'fetch_failed',
          errorDetail: e instanceof Error ? e.message : String(e),
          durationMs: Math.round(performance.now() - checkStart),
          triggeredBy,
          checkStatus: 'failed',
          httpStatus: lastResponse?.httpStatus,
          technicalProfile: loggedProfile(lastResponse?.technicalProfile),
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
