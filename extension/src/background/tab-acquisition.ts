import type { ScrapePriceResponse } from '../shared/messages';
import type { TrackedProduct, ExtractionMethod, ExtractionRecipe } from '../shared/types';
import {
  addPendingTabCheck,
  removePendingTabCheck,
  updatePendingTabCheck,
} from '../shared/storage';
import { normalizeUrl, parsePrice } from '../shared/price';
import { executeVariantActions } from '../shared/tab-automator';
import type { CheckRunContext } from './check-context';
import type { InjectedResult } from '../injected/price-extractor';
import { hasSufficientObservation } from './observation-helpers';
import { hasTabGroups } from '../shared/browser-capabilities';
import { createLogger } from '../shared/logger';

const log = createLogger('tab-acquisition');

const TAB_SCRAPE_TIMEOUT_MS = 15_000;
// Bounds only the Pass-1/Pass-2 chrome.scripting.executeScript capture after the
// tab is already `complete` — NOT the extraction pipeline that follows.
// executeScript accepts no AbortSignal, so a hung/never-idle renderer can never
// resolve it; race it against this timeout and ctx.signal so the capture fails
// fast instead of wedging the run lock. The pipeline (Chrome AI / cloud LLM) is
// bounded separately by its own per-extractor timeouts.
const TAB_EXTRACT_TIMEOUT_MS = 20_000;

/**
 * Race a piece of work against both a wall-clock timeout and the run-deadline
 * signal. The losing promise (e.g. a never-resolving executeScript) is left to
 * settle and is ignored.
 */
function raceWithDeadline<T>(
  work: Promise<T>,
  ctx: CheckRunContext,
  timeoutMs: number
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new DOMException('Tab extraction timeout', 'TimeoutError')),
      timeoutMs
    );
    const onAbort = () => reject(new DOMException('Check run deadline reached', 'AbortError'));
    if (ctx.signal.aborted) onAbort();
    else ctx.signal.addEventListener('abort', onAbort, { once: true });
    work.then(resolve, reject).finally(() => {
      clearTimeout(timer);
      ctx.signal.removeEventListener('abort', onAbort);
    });
  });
}

export interface TabExtractionParams {
  url: string;
  selector?: string;
  recipe?: ExtractionRecipe;
  domainRecipe?: ExtractionRecipe;
  allowLlmRegeneration?: boolean;
  preferredMethod?: ExtractionMethod;
  variantId?: string;
  variantAttributes?: Record<string, string>;
  availabilitySelector?: string;
}

export async function extractFromTab(
  ctx: CheckRunContext,
  tabId: number,
  params: TabExtractionParams
): Promise<ScrapePriceResponse> {
  // Only the chrome.scripting.executeScript calls can wedge indefinitely: they
  // take no AbortSignal, so a never-idle renderer never resolves them. Bound ONLY
  // this capture against the deadline. The extraction pipeline that runs after it
  // (Chrome AI, cloud LLM) has its own per-extractor timeouts and must NOT be
  // capped here — capping it would guillotine slow-but-legitimate AI/LLM
  // extraction on JS-heavy, bot-protected pages, which is the exact case the tab
  // path exists to handle.
  const captureFromTab = async (): Promise<{
    liveResult: InjectedResult | null;
    html: string | null;
  }> => {
    // Pass 1: Live-DOM extraction (structured data + selector)
    // Preserves innerText semantics and visibility filtering
    if (params.selector) {
      await chrome.scripting.executeScript({
        target: { tabId },
        func: (sel: string) => {
          (globalThis as Record<string, unknown>).__keensenseSelectorArg = sel;
        },
        args: [params.selector],
      });
    }

    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['price-extractor.js'],
    });

    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => (globalThis as Record<string, unknown>).__keensenseExtractionResult,
    });

    // Pass 2: Capture outerHTML → full extraction pipeline
    const [{ result: html }] = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => document.documentElement.outerHTML,
    });

    return {
      liveResult: result as InjectedResult | null,
      html: (html as string | null) ?? null,
    };
  };

  let liveResult: InjectedResult | null;
  let html: string | null;
  try {
    ({ liveResult, html } = await raceWithDeadline(captureFromTab(), ctx, TAB_EXTRACT_TIMEOUT_MS));
  } catch (e: unknown) {
    return {
      price: null,
      currency: null,
      extractionMethod: null,
      attempts: [],
      error: `Tab extraction failed: ${e instanceof Error ? e.message : String(e)}`,
    };
  }

  if (!html) {
    return {
      price: null,
      currency: null,
      extractionMethod: null,
      attempts: [],
      error: 'Could not capture page HTML from tab',
    };
  }

  // Full extraction pipeline (structured extraction, stored recipe, platform_data,
  // Chrome AI, cloud LLM, country detection, profiling). Runs OUTSIDE the tab cap
  // — bounded only by its own internal per-extractor timeouts.
  const pipelineResult = await ctx.adapter.scrapePrice({
    url: params.url,
    html,
    extractionMethod: 'schema_jsonld',
    selector: liveResult?.attempts?.length ? undefined : params.selector,
    recipe: params.recipe,
    domainRecipe: params.domainRecipe,
    allowLlmRegeneration: params.allowLlmRegeneration,
    preferredMethod: params.preferredMethod,
    variantId: params.variantId,
    variantAttributes: params.variantAttributes,
    availabilitySelector: params.availabilitySelector,
  });

  // Clicks may select nothing, so ask the page. A product tracked only by ID stays unconfirmed.
  const tracked = Object.entries(params.variantAttributes ?? {});
  const showsTrackedVariant =
    tracked.length > 0 &&
    tracked.every(([name, value]) => liveResult?.selectedAttributes[name] === value);
  const mayBeAnotherVariant =
    pipelineResult.trackedVariant &&
    !(showsTrackedVariant && pipelineResult.trackedVariant === 'unresolved');
  if (liveResult?.price && parsePrice(liveResult.price) !== null && !mayBeAnotherVariant) {
    pipelineResult.price = liveResult.price;
    pipelineResult.currency = liveResult.currency ?? pipelineResult.currency;
    pipelineResult.extractionMethod = liveResult.extractionMethod;
    pipelineResult.error = null;
  }

  if (liveResult?.attempts?.length) {
    pipelineResult.attempts = [...liveResult.attempts, ...pipelineResult.attempts];
  }

  return pipelineResult;
}

export async function tryExtractFromOpenTab(
  ctx: CheckRunContext,
  product: TrackedProduct,
  params: TabExtractionParams
): Promise<ScrapePriceResponse | null> {
  try {
    const allTabs = await chrome.tabs.query({});
    const matchingTab = allTabs.find(
      (tab) => tab.url && tab.id != null && normalizeUrl(tab.url) === normalizeUrl(product.url)
    );
    if (!matchingTab || matchingTab.id == null) return null;

    const result = await extractFromTab(ctx, matchingTab.id, params);
    return result && hasSufficientObservation(product, result) ? result : null;
  } catch {
    return null;
  }
}

async function getOrCreateScrapeGroup(ctx: CheckRunContext, tabId: number): Promise<void> {
  if (!hasTabGroups) return;
  try {
    if (ctx.scrapeGroupId !== null) {
      await chrome.tabs.group({ tabIds: tabId, groupId: ctx.scrapeGroupId });
    } else {
      const groupId = await chrome.tabs.group({ tabIds: tabId });
      await chrome.tabGroups.update(groupId, {
        title: 'KeenSense price checks',
        color: 'blue',
        collapsed: true,
      });
      ctx.scrapeGroupId = groupId;
    }
  } catch {
    /* tab may have been closed */
  }
}

export async function tryScrapePriceWithTab(
  ctx: CheckRunContext,
  product: TrackedProduct,
  priceDelayMs: number | undefined,
  params: TabExtractionParams
): Promise<ScrapePriceResponse> {
  const startedAt = Date.now();
  await addPendingTabCheck({
    productId: product.id,
    url: product.url,
    startedAt,
    deadlineAt: startedAt + TAB_SCRAPE_TIMEOUT_MS,
  });

  const tab = await chrome.tabs.create({
    url: product.url,
    active: false,
  });

  if (!tab.id) {
    await removePendingTabCheck(product.id);
    return {
      price: null,
      currency: null,
      extractionMethod: null,
      attempts: [],
      error: 'Failed to create tab',
    };
  }

  await updatePendingTabCheck(product.id, { tabId: tab.id });
  await chrome.tabs.update(tab.id, { autoDiscardable: false });
  await getOrCreateScrapeGroup(ctx, tab.id);

  try {
    await waitForTabComplete(tab.id, TAB_SCRAPE_TIMEOUT_MS);
    const postLoadDelay = Math.max(1500, priceDelayMs ?? 1500);
    await new Promise((resolve) => setTimeout(resolve, postLoadDelay));

    if (product.variantSelector?.actions.length) {
      const result = await executeVariantActions(tab.id, product.variantSelector);
      if (!result.success) {
        log.warn('variant action replay failed', { failedAction: result.failedAction });
      }
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }

    return await extractFromTab(ctx, tab.id, params);
  } catch (e: unknown) {
    return {
      price: null,
      currency: null,
      extractionMethod: null,
      attempts: [],
      error: `Tab scrape failed: ${e instanceof Error ? e.message : String(e)}`,
    };
  } finally {
    try {
      await chrome.tabs.remove(tab.id);
    } catch {
      /* tab already closed */
    }
    await removePendingTabCheck(product.id);
  }
}

function waitForTabComplete(tabId: number, timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    let settled = false;

    function finish(outcome: 'ok' | Error) {
      if (settled) return;
      settled = true;
      chrome.tabs.onUpdated.removeListener(onUpdated);
      clearTimeout(timeout);
      if (outcome === 'ok') resolve();
      else reject(outcome);
    }

    const timeout = setTimeout(() => {
      finish(new Error('Tab load timeout'));
    }, timeoutMs);

    const onUpdated = (id: number, info: chrome.tabs.OnUpdatedInfo) => {
      if (id !== tabId || info.status !== 'complete') return;
      finish('ok');
    };

    chrome.tabs.onUpdated.addListener(onUpdated);

    chrome.tabs
      .get(tabId)
      .then((tab) => {
        if (tab.status === 'complete') finish('ok');
      })
      .catch(() => {
        finish(new Error('Tab no longer exists'));
      });
  });
}
