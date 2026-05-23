import { describe, it, expect, beforeEach, vi } from 'vitest';
import { recoverOrphans } from './recover-orphans';
import type { ActiveCheckEntry, PendingTabCheck } from '../shared/types';
import { resetMockChrome } from '../test-setup';

const NOW = 1_000_000_000;
const SIX_MIN_AGO = NOW - 6 * 60 * 1000;
const ONE_MIN_AGO = NOW - 1 * 60 * 1000;
const THREE_MIN_AGO = NOW - 3 * 60 * 1000;

function makeActive(productId: string, timestamp: number): ActiveCheckEntry {
  return {
    id: `c-${productId}`,
    productId,
    timestamp,
    acquisitionLayer: 'network',
    triggeredBy: 'manual_one',
  };
}

beforeEach(() => {
  resetMockChrome();
});

describe('recoverOrphans', () => {
  it('clears activeChecks entries older than 5 minutes', async () => {
    // Arrange
    await chrome.storage.local.set({
      activeChecks: {
        stale: makeActive('stale', SIX_MIN_AGO),
        fresh: makeActive('fresh', ONE_MIN_AGO),
      },
    });

    // Act
    const report = await recoverOrphans(NOW);

    // Assert
    expect(report.staleActiveChecksCleared).toBe(1);
    const data = await chrome.storage.local.get('activeChecks');
    const active = data.activeChecks as Record<string, ActiveCheckEntry>;
    expect(active.stale).toBeUndefined();
    expect(active.fresh).toBeDefined();
  });

  it('clears pendingTabChecks rows older than 2 minutes and schedules tab close', async () => {
    // Arrange
    const stalePending: PendingTabCheck = {
      productId: 'p-stale',
      url: 'https://example.com/p-stale',
      startedAt: THREE_MIN_AGO,
      deadlineAt: THREE_MIN_AGO + 60_000,
      tabId: 42,
    };
    const freshPending: PendingTabCheck = {
      productId: 'p-fresh',
      url: 'https://example.com/p-fresh',
      startedAt: ONE_MIN_AGO,
      deadlineAt: ONE_MIN_AGO + 60_000,
      tabId: 99,
    };
    await chrome.storage.local.set({ pendingTabChecks: [stalePending, freshPending] });
    // Seed both tabs so we can verify the stale tab is removed.
    await chrome.tabs.create({ url: 'https://example.com/p-stale', active: false });
    await chrome.tabs.create({ url: 'https://example.com/p-fresh', active: false });

    // Act
    const report = await recoverOrphans(NOW);

    // Assert
    expect(report.staleTabRowsCleared).toBe(1);
    expect(report.tabsToClose).toEqual([42]);
    const data = await chrome.storage.local.get('pendingTabChecks');
    const remaining = data.pendingTabChecks as PendingTabCheck[];
    expect(remaining).toHaveLength(1);
    expect(remaining[0].productId).toBe('p-fresh');
  });

  it('clears stale pendingTabChecks rows without tabId (no tabs.remove call)', async () => {
    // Arrange
    const stalePending: PendingTabCheck = {
      productId: 'p-no-tab',
      url: 'https://example.com/p-no-tab',
      startedAt: THREE_MIN_AGO,
      deadlineAt: THREE_MIN_AGO + 60_000,
    };
    await chrome.storage.local.set({ pendingTabChecks: [stalePending] });
    const removeSpy = vi.spyOn(chrome.tabs, 'remove');

    // Act
    const report = await recoverOrphans(NOW);

    // Assert
    expect(report.staleTabRowsCleared).toBe(1);
    expect(report.tabsToClose).toEqual([]);
    expect(removeSpy).not.toHaveBeenCalled();
    const data = await chrome.storage.local.get('pendingTabChecks');
    expect(data.pendingTabChecks).toEqual([]);
  });

  it('survives chrome.tabs.remove failures', async () => {
    // Arrange
    const stalePending: PendingTabCheck = {
      productId: 'p-stale',
      url: 'https://example.com/p-stale',
      startedAt: THREE_MIN_AGO,
      deadlineAt: THREE_MIN_AGO + 60_000,
      tabId: 7777,
    };
    await chrome.storage.local.set({ pendingTabChecks: [stalePending] });

    // Act — tabId 7777 was never created, remove() throws
    const report = await recoverOrphans(NOW);

    // Assert: the row is cleared even though tabs.remove failed
    expect(report.staleTabRowsCleared).toBe(1);
    const data = await chrome.storage.local.get('pendingTabChecks');
    expect(data.pendingTabChecks).toEqual([]);
  });

  it('returns zero-counts when nothing is stale', async () => {
    // Arrange
    await chrome.storage.local.set({
      activeChecks: { fresh: makeActive('fresh', ONE_MIN_AGO) },
      pendingTabChecks: [
        {
          productId: 'fresh',
          url: 'https://example.com/fresh',
          startedAt: ONE_MIN_AGO,
          deadlineAt: ONE_MIN_AGO + 60_000,
        },
      ],
    });

    // Act
    const report = await recoverOrphans(NOW);

    // Assert
    expect(report.staleActiveChecksCleared).toBe(0);
    expect(report.staleTabRowsCleared).toBe(0);
    expect(report.tabsToClose).toEqual([]);
  });
});
