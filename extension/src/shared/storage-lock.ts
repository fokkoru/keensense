const LOCK_NAME = 'keensense-storage';
let fallbackQueue: Promise<unknown> = Promise.resolve();

export async function withStorageLock<T>(fn: () => Promise<T>): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.locks?.request) {
    return navigator.locks.request(LOCK_NAME, fn) as Promise<T>;
  }
  const next = fallbackQueue.then(() => fn());
  fallbackQueue = next.catch(() => {});
  return next;
}

export async function withQuotaGuard<T>(
  fn: () => Promise<T>,
  prune: () => Promise<void>
): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (isQuotaError(e)) {
      await prune();
      return await fn();
    }
    throw e;
  }
}

function isQuotaError(e: unknown): boolean {
  if (!(e instanceof Error)) return false;
  return /quota/i.test(e.message) || /QUOTA_BYTES/i.test(e.message);
}
