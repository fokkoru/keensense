import type { AcquisitionLayer, CheckLogEntry, CheckLogError } from '../shared/types';
import { isOtherCurrency } from '../shared/price';

export type CheckResult =
  'lower' | 'higher' | 'same' | 'first' | 'other_currency' | 'no_price' | 'failed';

/** What the check found, compared with the last check of the product that found a price. */
export function checkResult(entry: CheckLogEntry, previous: CheckLogEntry | null): CheckResult {
  if (entry.resultPrice === null) {
    return entry.checkStatus === 'completed' && !entry.error ? 'no_price' : 'failed';
  }
  if (previous === null) return 'first';
  if (isOtherCurrency(entry.resultCurrency, previous.resultCurrency)) return 'other_currency';
  if (entry.resultPrice === previous.resultPrice) return 'same';
  return entry.resultPrice < previous.resultPrice! ? 'lower' : 'higher';
}

export interface CheckRow {
  entry: CheckLogEntry;
  result: CheckResult;
  previousPrice: number | null;
}

/** `logs` go from new to old, and so do the rows. */
export function checkRows(logs: CheckLogEntry[]): CheckRow[] {
  const lastPriced = new Map<string, CheckLogEntry>();
  const rows: CheckRow[] = [];
  for (const entry of [...logs].reverse()) {
    const previous = lastPriced.get(entry.productId) ?? null;
    const previousPrice = previous?.resultPrice ?? null;
    rows.push({ entry, result: checkResult(entry, previous), previousPrice });
    if (entry.resultPrice !== null) lastPriced.set(entry.productId, entry);
  }
  return rows.reverse();
}

const ERROR_LABEL: Record<CheckLogError, string> = {
  no_price_found: 'No price found on the page',
  captcha_blocked: 'The shop asked for a robot check',
  fetch_failed: 'The page did not load',
  all_layers_exhausted: 'No way of loading the page worked',
  http_404: 'The page is gone',
  http_410: 'The page is gone',
  permission_required: 'No access to the shop',
};

export function failureText(entry: CheckLogEntry): string {
  return entry.error ? ERROR_LABEL[entry.error] : 'The check did not finish';
}

export const LAYER_LABEL: Record<AcquisitionLayer, string> = {
  existing_tab: 'your open tab',
  network: 'direct request',
  background_tab: 'background tab',
};
