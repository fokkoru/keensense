import type { PlatformAdapter } from './platform';

export interface CheckRunContext {
  adapter: PlatformAdapter;
  tabScrapesBudget: number;
  variantTabScrapesBudget: number;
  scrapeGroupId: number | null;
  deadlineAt: number;
  signal: AbortSignal;
  remainingMs(reserveMs?: number): number;
  throwIfExpired(): void;
}

export function createCheckRunContext(
  adapter: PlatformAdapter,
  tabBudget: number,
  variantBudget: number,
  runBudgetMs: number
): CheckRunContext {
  const deadlineAt = Date.now() + runBudgetMs;
  const signal = AbortSignal.timeout(runBudgetMs); // Safari 16+; no AbortSignal.any needed
  return {
    adapter,
    tabScrapesBudget: tabBudget,
    variantTabScrapesBudget: variantBudget,
    scrapeGroupId: null,
    deadlineAt,
    signal,
    remainingMs: (reserveMs = 0) => deadlineAt - Date.now() - reserveMs,
    throwIfExpired() {
      if (signal.aborted || deadlineAt - Date.now() <= 0) {
        throw new DOMException('Check run deadline reached', 'AbortError');
      }
    },
  };
}
