import { describe, it, expect, beforeEach } from 'vitest';
import { pruneStorage } from './storage-prune';
import { withQuotaGuard } from './storage-lock';
import type { CheckLogEntry, TrackedProduct, StoreProfile } from './types';
import { resetMockChrome, setChromeStorageSetOverride } from '../test-setup';

const NOW = 1_700_000_000_000;
const NINETY_ONE_DAYS_AGO = NOW - 91 * 24 * 60 * 60 * 1000;
const TEN_DAYS_AGO = NOW - 10 * 24 * 60 * 60 * 1000;
const THIRTY_ONE_DAYS_AGO = NOW - 31 * 24 * 60 * 60 * 1000;

function makeLog(id: string, timestamp: number): CheckLogEntry {
  return {
    id,
    productId: 'p1',
    timestamp,
    acquisitionLayer: 'network',
    attempts: [],
    resultPrice: null,
    resultCurrency: null,
    resultMethod: null,
    error: null,
    triggeredBy: 'alarm',
    checkStatus: 'completed',
  };
}

beforeEach(() => {
  resetMockChrome();
});

describe('pruneStorage', () => {
  it('trims checkLog:* entries down to 25 most recent', async () => {
    // Arrange: 50 entries for one product
    const logs = Array.from({ length: 50 }, (_, i) => makeLog(`log-${i}`, NOW - i));
    await chrome.storage.local.set({ 'checkLog:p1': logs });

    // Act
    const report = await pruneStorage(NOW);

    // Assert
    expect(report.checkLogsTrimmed).toBe(25);
    const data = await chrome.storage.local.get('checkLog:p1');
    expect(data['checkLog:p1'] as CheckLogEntry[]).toHaveLength(25);
  });

  it('does not touch checkLog:* arrays already at or below cap', async () => {
    // Arrange
    const logs = Array.from({ length: 20 }, (_, i) => makeLog(`log-${i}`, NOW - i));
    await chrome.storage.local.set({ 'checkLog:p1': logs });

    // Act
    const report = await pruneStorage(NOW);

    // Assert
    expect(report.checkLogsTrimmed).toBe(0);
    const data = await chrome.storage.local.get('checkLog:p1');
    expect(data['checkLog:p1'] as CheckLogEntry[]).toHaveLength(20);
  });

  it('trims priceHistory entries older than 90 days', async () => {
    // Arrange
    const product: TrackedProduct = {
      id: 'p1',
      url: 'https://example.com/p1',
      title: 'P1',
      extractionMethod: 'schema_jsonld',
      originalPrice: 100,
      currentPrice: 100,
      currency: 'USD',
      priceHistory: [
        { price: 90, timestamp: NINETY_ONE_DAYS_AGO },
        { price: 95, timestamp: TEN_DAYS_AGO },
        { price: 100, timestamp: NOW },
      ],
      createdAt: NINETY_ONE_DAYS_AGO,
      lastCheckedAt: NOW,
      consecutiveErrors: 0,
      consecutiveDowngrades: 0,
      status: 'active',
    };
    await chrome.storage.local.set({ products: [product] });

    // Act
    const report = await pruneStorage(NOW);

    // Assert
    expect(report.historyEntriesTrimmed).toBe(1);
    const data = await chrome.storage.local.get('products');
    const updated = (data.products as TrackedProduct[])[0];
    expect(updated.priceHistory).toHaveLength(2);
    expect(updated.priceHistory.every((e) => e.timestamp >= NOW - 90 * 24 * 60 * 60 * 1000)).toBe(
      true
    );
  });

  it('drops storeProfiles older than 30 days', async () => {
    // Arrange
    const fresh: StoreProfile = {
      domain: 'fresh.example',
      lastUpdatedAt: TEN_DAYS_AGO,
    } as StoreProfile;
    const stale: StoreProfile = {
      domain: 'stale.example',
      lastUpdatedAt: THIRTY_ONE_DAYS_AGO,
    } as StoreProfile;
    await chrome.storage.local.set({
      storeProfiles: { 'fresh.example': fresh, 'stale.example': stale },
    });

    // Act
    const report = await pruneStorage(NOW);

    // Assert
    expect(report.profilesDropped).toBe(1);
    const data = await chrome.storage.local.get('storeProfiles');
    const profiles = data.storeProfiles as Record<string, StoreProfile>;
    expect(profiles['fresh.example']).toBeDefined();
    expect(profiles['stale.example']).toBeUndefined();
  });
});

describe('withQuotaGuard + prune', () => {
  it('prunes on quota error, then succeeds on retry', async () => {
    // Arrange: seed 50 log entries that prune can trim
    const logs = Array.from({ length: 50 }, (_, i) => makeLog(`log-${i}`, NOW - i));
    await chrome.storage.local.set({ 'checkLog:p1': logs });

    // Make the FIRST set call throw a quota error
    let setCalls = 0;
    setChromeStorageSetOverride(() => {
      setCalls += 1;
      if (setCalls === 1) {
        throw new Error('QUOTA_BYTES exceeded');
      }
    });

    // Act
    const result = await withQuotaGuard(
      async () => {
        await chrome.storage.local.set({ 'checkLog:p2': [makeLog('x', NOW)] });
        return 'ok';
      },
      async () => {
        // Prune runs without the set override interfering (prune itself calls .set)
        setChromeStorageSetOverride(undefined);
        await pruneStorage(NOW);
      }
    );

    // Assert
    expect(result).toBe('ok');
    const data = await chrome.storage.local.get('checkLog:p1');
    expect(data['checkLog:p1'] as CheckLogEntry[]).toHaveLength(25);
  });
});
