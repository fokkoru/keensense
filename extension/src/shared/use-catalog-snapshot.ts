import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { getCatalogSnapshot, isCatalogStorageChange } from './storage';
import { STALE_CHECKING_UI_MS } from '../domain/constants';
import type { CatalogSnapshot } from './types';

/** Null until it is read. */
export function useCatalogSnapshot(): CatalogSnapshot | null {
  const [snapshot, setSnapshot] = useState<CatalogSnapshot | null>(null);
  const requestIdRef = useRef(0);
  const mountedRef = useRef(true);
  const expiryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadSnapshot = useCallback(async () => {
    if (expiryTimerRef.current !== null) {
      clearTimeout(expiryTimerRef.current);
      expiryTimerRef.current = null;
    }
    const requestId = ++requestIdRef.current;
    const nextSnapshot = await getCatalogSnapshot();
    if (!mountedRef.current || requestId !== requestIdRef.current) {
      return;
    }
    setSnapshot(nextSnapshot);

    // Schedule a single reload at the moment the oldest active check crosses the
    // staleness threshold, so the indicator self-expires even when no storage
    // change fires (getCatalogSnapshot then filters it out). No background write.
    const entries = Object.values(nextSnapshot.activeChecks ?? {});
    if (entries.length > 0) {
      const oldest = Math.min(...entries.map((e) => e.timestamp));
      const fireIn = Math.max(1_000, oldest + STALE_CHECKING_UI_MS - Date.now());
      expiryTimerRef.current = setTimeout(() => void loadSnapshot(), fireIn);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void loadSnapshot();

    const handleStorageChange = (
      changes: Record<string, chrome.storage.StorageChange>,
      areaName: string
    ) => {
      if (!isCatalogStorageChange(changes, areaName)) {
        return;
      }
      void loadSnapshot();
    };

    chrome.storage.onChanged.addListener(handleStorageChange);
    return () => {
      mountedRef.current = false;
      if (expiryTimerRef.current !== null) {
        clearTimeout(expiryTimerRef.current);
        expiryTimerRef.current = null;
      }
      chrome.storage.onChanged.removeListener(handleStorageChange);
    };
  }, [loadSnapshot]);

  return snapshot;
}
