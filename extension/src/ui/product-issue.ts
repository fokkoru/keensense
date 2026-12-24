import type { TrackedProduct } from '../shared/types';
import { extractDomain } from '../shared/price';
import { isPermissionBlocked } from '../domain/predicates';
import { STOCK_LABEL, variantLabel } from './product-text';

/** `reopen` checks a product again whose checks are off, though the user did not pause it. */
export type IssueFix = 'grant' | 'check' | 'resume' | 'reopen' | 'repick';

export interface ProductIssue {
  /** Whether the user should look at it, or it is only good to know. */
  needsAttention: boolean;
  label: string;
  detail: string;
  fix?: IssueFix;
}

export const FIX_LABEL: Record<Exclude<IssueFix, 'repick'>, string> = {
  grant: 'Allow access',
  check: 'Check again',
  resume: 'Resume',
  reopen: 'Check again',
};

const FAILURE_REASON: Record<string, string> = {
  captcha_blocked: 'The shop asked for a robot check.',
  fetch_failed: 'The page did not load.',
};

/** The one thing to say about a product whose price may not be current, or null. */
export function productIssue(product: TrackedProduct): ProductIssue | null {
  switch (product.pausedReason) {
    case 'user':
      return {
        needsAttention: false,
        label: 'Paused',
        detail: `No checks until you resume.`,
        fix: 'resume',
      };
    case 'page_not_found':
      return {
        needsAttention: true,
        label: 'Page is gone',
        detail: `The shop removed this page, so checks are off.`,
        fix: 'reopen',
      };
    case 'stock_discontinued':
      return {
        needsAttention: false,
        label: STOCK_LABEL.discontinued,
        detail: `The shop no longer sells it, so checks are off.`,
        fix: 'reopen',
      };
  }

  if (isPermissionBlocked(product)) {
    return {
      needsAttention: true,
      label: 'Needs site access',
      detail: `The browser blocks checks until you allow KeenSense to read ${extractDomain(product.url)}.`,
      fix: 'grant',
    };
  }
  if (product.status === 'error') {
    const reason = FAILURE_REASON[product.errorMessage ?? ''] ?? 'No price was found on the page.';
    return {
      needsAttention: true,
      label: 'Checks stopped',
      detail: `${product.consecutiveErrors} checks in a row failed. ${reason}`,
      fix: 'check',
    };
  }
  const { priceMissingReason } = product;
  // An unavailable product may have no price, and there is nothing to fix.
  if (
    priceMissingReason &&
    priceMissingReason !== 'unavailable' &&
    product.priceHistory.length > 0
  ) {
    const option = variantLabel(product) || 'your option';
    return {
      needsAttention: true,
      label: 'Price not updated',
      detail: {
        not_listed: `The page no longer lists ${option}.`,
        unresolved: `The page states no exact price for ${option}.`,
        other_currency:
          'The page now has the price in another currency. Pick it again to start over in that one.',
      }[priceMissingReason],
      fix: 'repick',
    };
  }
  if (product.status === 'degraded') {
    return {
      needsAttention: true,
      label: 'Compare with the page',
      detail:
        'The page changed, and the price is now read in a less reliable way. If it is wrong, pick it on the page.',
      fix: 'repick',
    };
  }
  if (product.isTabCheckDeferred) {
    return {
      needsAttention: false,
      label: 'Check postponed',
      detail: 'This shop has to be opened in a tab. It goes first in the next round of checks.',
    };
  }
  if (product.consecutiveErrors > 0) {
    return {
      needsAttention: false,
      label: 'Last check failed',
      detail: `It will be tried again.`,
      fix: 'check',
    };
  }
  return null;
}

export function needsAttention(product: TrackedProduct): boolean {
  return productIssue(product)?.needsAttention ?? false;
}
