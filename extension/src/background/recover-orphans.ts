import type { ActiveCheckEntry, PendingTabCheck, StorageData } from '../shared/types';
import { withStorageLock } from '../shared/storage-lock';

const STALE_ACTIVE_CHECK_MS = 5 * 60 * 1000;
const STALE_PENDING_TAB_MS = 2 * 60 * 1000;

export interface RecoveryReport {
  staleActiveChecksCleared: number;
  staleTabRowsCleared: number;
  tabsToClose: number[];
}

export async function recoverOrphans(now: number = Date.now()): Promise<RecoveryReport> {
  const report: RecoveryReport = {
    staleActiveChecksCleared: 0,
    staleTabRowsCleared: 0,
    tabsToClose: [],
  };

  await withStorageLock(async () => {
    const data = await chrome.storage.local.get<StorageData>(['activeChecks', 'pendingTabChecks']);
    const active: Record<string, ActiveCheckEntry> = data.activeChecks ?? {};
    const pending: PendingTabCheck[] = data.pendingTabChecks ?? [];

    const nextActive: Record<string, ActiveCheckEntry> = {};
    for (const [productId, entry] of Object.entries(active)) {
      if (now - entry.timestamp > STALE_ACTIVE_CHECK_MS) {
        report.staleActiveChecksCleared += 1;
      } else {
        nextActive[productId] = entry;
      }
    }

    const keepPending: PendingTabCheck[] = [];
    for (const row of pending) {
      const startedAt = row.startedAt ?? 0;
      if (now - startedAt > STALE_PENDING_TAB_MS) {
        report.staleTabRowsCleared += 1;
        if (typeof row.tabId === 'number') {
          report.tabsToClose.push(row.tabId);
        }
      } else {
        keepPending.push(row);
      }
    }

    const writes: Record<string, unknown> = {};
    if (report.staleActiveChecksCleared > 0) {
      writes.activeChecks = nextActive;
    }
    if (report.staleTabRowsCleared > 0) {
      writes.pendingTabChecks = keepPending;
    }
    if (Object.keys(writes).length > 0) {
      await chrome.storage.local.set(writes);
    }
  });

  for (const tabId of report.tabsToClose) {
    try {
      await chrome.tabs.remove(tabId);
    } catch {
      /* tab already closed */
    }
  }

  return report;
}
