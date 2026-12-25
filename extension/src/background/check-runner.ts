import type { TrackedProduct, TriggeredBy } from '../shared/types';
import { isCheckable, isPermissionBlocked } from '../domain/predicates';
import { isPaused, transitionProductState } from '../domain/product-status';
import { changeProduct, getProducts, getSettings, getStoreProfile } from '../shared/storage';
import { extractDomain } from '../shared/price';
import { hasHostPermission } from './permissions';
import { processProductCheck } from './check-orchestrator';
import { createCheckRunContext, tabBudgetOf } from './check-context';
import { withCheckRunLock } from './check-lock';
import {
  runBatchAccumulation,
  buildDomainCheckResult,
  type DomainCheckResult,
} from './domain-analytics';
import type { PlatformAdapter } from './platform';
import { recoverOrphans } from './recover-orphans';
import { createLogger } from '../shared/logger';
import { CHECK_RUN_BUDGET_MS, CHECK_RUN_POST_LOOP_RESERVE_MS } from '../domain/constants';

const log = createLogger('check-runner');

const TAB_SCRAPE_PRESETS = {
  conservative: { regular: 3, variant: 1 },
  balanced: { regular: 5, variant: 2 },
  aggressive: { regular: 8, variant: 4 },
} as const;

/**
 * Oldest-first rotation: least-recently-checked products go first, so a run truncated by the
 * deadline naturally picks up the remainder next tick. Before them come as many of those that the
 * last run left without a tab as this run can open tabs for. Otherwise the same ones would miss out
 * every time.
 */
export function orderForRun(
  products: TrackedProduct[],
  limits: { regular: number; variant: number }
): TrackedProduct[] {
  const oldestFirst = [...products].sort((a, b) => a.lastCheckedAt - b.lastCheckedAt);
  const deferred = oldestFirst.filter((product) => product.isTabCheckDeferred);
  const usesVariantBudget = (p: TrackedProduct) => tabBudgetOf(p) === 'variantTabScrapesBudget';
  return [
    ...new Set([
      ...deferred.filter(usesVariantBudget).slice(0, limits.variant),
      ...deferred.filter((p) => !usesVariantBudget(p)).slice(0, limits.regular),
      ...oldestFirst,
    ]),
  ];
}

export async function cleanupOrphanedTabChecks() {
  const report = await recoverOrphans();
  if (report.staleActiveChecksCleared > 0 || report.staleTabRowsCleared > 0) {
    log.info('recovery cleared stale state', {
      staleChecks: report.staleActiveChecksCleared,
      stalePendingTabs: report.staleTabRowsCleared,
    });
  }
}

export async function checkOnePrice(productId: string, adapter: PlatformAdapter) {
  // Sweep any prior orphan before acquiring the lock. This check's own entry is
  // written after this (in processProductCheck), so it is never swept here.
  await recoverOrphans();
  await withCheckRunLock(
    'KeenSense: Price check in progress, deferring single check',
    async () => {
      const [products, settings] = await Promise.all([getProducts(), getSettings()]);
      const product = products.find((p) => p.id === productId);
      if (!product || isPaused(product)) return;

      const preset = TAB_SCRAPE_PRESETS[settings.tabScrapeBudget ?? 'balanced'];
      const ctx = createCheckRunContext(
        adapter,
        preset.regular,
        preset.variant,
        CHECK_RUN_BUDGET_MS
      );

      log.info('checking single price', { title: product.title });
      await adapter.openScrapeContext();
      try {
        await processProductCheck(ctx, product, 'manual_one');
      } finally {
        ctx.scrapeGroupId = null;
        await adapter.closeScrapeContext();
      }
    },
    'wait-if-busy'
  );
}

/** `ids`: only these products. */
export async function checkAllPrices(
  adapter: PlatformAdapter,
  triggeredBy: TriggeredBy = 'alarm',
  ids?: Set<string>
) {
  // A product whose checks stopped after repeated failures gets another try when the user asks.
  const isIncluded = (product: TrackedProduct) =>
    (ids?.has(product.id) ?? true) &&
    (isCheckable(product) ||
      (triggeredBy === 'manual_all' && !isPaused(product) && !isPermissionBlocked(product)));

  // Run recovery BEFORE acquiring the lock so the stale sweep happens even when
  // the alarm's skip-if-busy acquisition skips the run (e.g. a wedged manual
  // check holding the lock).
  await recoverOrphans();
  await withCheckRunLock(
    'KeenSense: Another check run in progress, skipping',
    async () => {
      const [products, settings] = await Promise.all([getProducts(), getSettings()]);
      const preset = TAB_SCRAPE_PRESETS[settings.tabScrapeBudget ?? 'balanced'];
      const active = orderForRun(products.filter(isIncluded), preset);
      if (active.length === 0) return;

      const ctx = createCheckRunContext(
        adapter,
        preset.regular,
        preset.variant,
        CHECK_RUN_BUDGET_MS
      );

      log.info('starting batch price check', { productCount: active.length });
      const domainResults = new Map<string, DomainCheckResult[]>();
      let checked = 0;
      await adapter.openScrapeContext();
      try {
        for (const { id } of active) {
          // Start-gate, not a hard cap: this only stops *starting* new products
          // once the reserve is gone. An already in-flight product is bounded by
          // the per-step timeouts (fetch-html 20s, tab 15s) — those, not this
          // reserve, are the actual wall-clock enforcement that keeps a run under
          // the MV3 5-minute kill.
          if (ctx.remainingMs(CHECK_RUN_POST_LOOP_RESERVE_MS) <= 0) {
            log.info('run budget reached, deferring remaining products to next tick', {
              checked,
              total: active.length,
            });
            break;
          }
          // The user may have paused or deleted it since the run began.
          const product = (await getProducts()).find((p) => p.id === id);
          if (!product || !isIncluded(product)) continue;
          const domain = extractDomain(product.url);
          const storeProfile = await getStoreProfile(domain);
          const hadDomainRecipe = !!storeProfile?.domainRecipe;
          const response = await processProductCheck(ctx, product, triggeredBy);
          checked++;
          if (response) {
            if (!domainResults.has(domain)) domainResults.set(domain, []);
            domainResults
              .get(domain)!
              .push(buildDomainCheckResult(product, response, hadDomainRecipe));
          }
        }
      } finally {
        ctx.scrapeGroupId = null;
        await adapter.closeScrapeContext();
      }

      // Batch accumulation: update method success rates, evaluate recipe promotion, detect changes
      await runBatchAccumulation(domainResults);
      log.info('batch price check complete');
    },
    triggeredBy === 'alarm' ? 'skip-if-busy' : 'wait-if-busy'
  );
}

/**
 * Clear the permission-blocked state on any product whose host access is now
 * present, then check those products. Routes through the `permission_granted`
 * state transition (preserving pausedReason) and resets consecutiveErrors — the
 * block masked the real check outcome, so recovery is a clean retry. Self-limiting:
 * clearing errorMessage means a second onAdded finds nothing blocked.
 */
export async function resumePermittedProducts(adapter: PlatformAdapter): Promise<void> {
  const products = await getProducts();
  const resumed = new Set<string>();
  for (const p of products) {
    if (isPermissionBlocked(p) && (await hasHostPermission(p.url))) {
      const saved = await changeProduct(p.id, (stored) =>
        isPermissionBlocked(stored)
          ? {
              ...stored,
              ...transitionProductState(stored, { type: 'permission_granted' }),
              errorMessage: undefined,
              consecutiveErrors: 0,
            }
          : stored
      );
      if (saved) resumed.add(saved.id);
    }
  }
  if (resumed.size > 0) {
    log.info('permission restored — resuming checks', { count: resumed.size });
    await checkAllPrices(adapter, 'manual_all', resumed);
  }
}
