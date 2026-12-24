import type { TrackedProduct, StoreProfile, CheckLogEntry } from './types';
import { THIRTY_DAYS_MS } from '../domain/constants';
import { createLogger } from './logger';

const log = createLogger('storage-prune');

const CHECK_LOG_PREFIX = 'checkLog:';
const PRUNED_CHECK_LOG_CAP = 25;
const PRUNED_HISTORY_DAYS = 90;
const PRUNED_HISTORY_MS = PRUNED_HISTORY_DAYS * 24 * 60 * 60 * 1000;

export interface PruneReport {
  bytesFreed: number;
  checkLogsTrimmed: number;
  profilesDropped: number;
  historyEntriesTrimmed: number;
}

export async function pruneStorage(now: number = Date.now()): Promise<PruneReport> {
  const bytesBefore = await getBytesInUse();
  const all = await chrome.storage.local.get(null);
  const writes: Record<string, unknown> = {};
  const removals: string[] = [];

  let checkLogsTrimmed = 0;
  let profilesDropped = 0;
  let historyEntriesTrimmed = 0;

  for (const [key, value] of Object.entries(all)) {
    if (key.startsWith(CHECK_LOG_PREFIX) && Array.isArray(value)) {
      const logs = value as CheckLogEntry[];
      if (logs.length > PRUNED_CHECK_LOG_CAP) {
        const trimmed = logs.slice(-PRUNED_CHECK_LOG_CAP);
        writes[key] = trimmed;
        checkLogsTrimmed += logs.length - trimmed.length;
      }
    }
  }

  const products = (all.products as TrackedProduct[] | undefined) ?? [];
  let productsChanged = false;
  const cutoff = now - PRUNED_HISTORY_MS;
  const nextProducts = products.map((p) => {
    if (!p.priceHistory?.length) return p;
    const filtered = p.priceHistory.filter((e) => e.timestamp >= cutoff);
    if (filtered.length === p.priceHistory.length) return p;
    historyEntriesTrimmed += p.priceHistory.length - filtered.length;
    productsChanged = true;
    return { ...p, priceHistory: filtered };
  });
  if (productsChanged) {
    writes.products = nextProducts;
  }

  const profiles = (all.storeProfiles as Record<string, StoreProfile> | undefined) ?? {};
  const profileCutoff = now - THIRTY_DAYS_MS;
  let profilesChanged = false;
  const nextProfiles: Record<string, StoreProfile> = {};
  for (const [domain, profile] of Object.entries(profiles)) {
    if ((profile.lastUpdatedAt ?? 0) < profileCutoff) {
      profilesDropped += 1;
      profilesChanged = true;
      continue;
    }
    nextProfiles[domain] = profile;
  }
  if (profilesChanged) {
    writes.storeProfiles = nextProfiles;
  }

  if (Object.keys(writes).length > 0) {
    await chrome.storage.local.set(writes);
  }
  if (removals.length > 0) {
    await chrome.storage.local.remove(removals);
  }

  const bytesAfter = await getBytesInUse();
  const report: PruneReport = {
    bytesFreed: Math.max(0, bytesBefore - bytesAfter),
    checkLogsTrimmed,
    profilesDropped,
    historyEntriesTrimmed,
  };
  log.warn('storage pruned', { ...report });
  return report;
}

/** 0 where the browser cannot tell: Firefox before 144. */
export async function getBytesInUse(): Promise<number> {
  try {
    if (typeof chrome.storage.local.getBytesInUse === 'function') {
      return await chrome.storage.local.getBytesInUse(null);
    }
  } catch {
    /* fall through */
  }
  return 0;
}
