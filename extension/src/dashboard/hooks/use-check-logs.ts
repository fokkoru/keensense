import { useEffect, useState } from 'preact/hooks';
import type { CheckLogEntry } from '../../shared/types';
import { getAllCheckLogs, getProducts } from '../../shared/storage';

/** From new to old; undefined until they are read. */
export function useCheckLogs(): CheckLogEntry[] | undefined {
  const [logs, setLogs] = useState<CheckLogEntry[]>();

  useEffect(() => {
    let cancelled = false;

    async function load() {
      const products = await getProducts();
      const checkLogs = await getAllCheckLogs(products.map((p) => p.id));
      if (cancelled) return;
      const flat: CheckLogEntry[] = [];
      for (const entries of Object.values(checkLogs)) {
        flat.push(...entries);
      }
      flat.sort((a, b) => b.timestamp - a.timestamp);
      setLogs(flat);
    }
    void load();

    const onChange = (changes: Record<string, chrome.storage.StorageChange>, areaName: string) => {
      if (areaName !== 'local') return;
      const shouldReload = Object.keys(changes).some((key) => key.startsWith('checkLog:'));
      if (shouldReload) void load();
    };
    chrome.storage.onChanged.addListener(onChange);
    return () => {
      cancelled = true;
      chrome.storage.onChanged.removeListener(onChange);
    };
  }, []);

  return logs;
}
