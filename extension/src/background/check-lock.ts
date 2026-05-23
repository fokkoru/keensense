import { createLogger } from '../shared/logger';

const log = createLogger('check-lock');
const CHECK_LOCK_NAME = 'keensense-check-run';
const WAIT_TIMEOUT_MS = 90_000;
let fallbackCheckRunActive = false;

export type LockMode = 'skip-if-busy' | 'wait-if-busy';

export async function withCheckRunLock(
  onLockedMessage: string,
  task: () => Promise<void>,
  mode: LockMode = 'skip-if-busy'
): Promise<void> {
  const lockManager = navigator.locks;
  if (!lockManager?.request) {
    if (fallbackCheckRunActive) {
      log.info(onLockedMessage);
      return;
    }
    fallbackCheckRunActive = true;
    try {
      await task();
    } finally {
      fallbackCheckRunActive = false;
    }
    return;
  }

  if (mode === 'skip-if-busy') {
    await lockManager.request(CHECK_LOCK_NAME, { ifAvailable: true }, async (lock) => {
      if (!lock) {
        log.info(onLockedMessage);
        return;
      }
      await task();
    });
    return;
  }

  try {
    await lockManager.request(
      CHECK_LOCK_NAME,
      { signal: AbortSignal.timeout(WAIT_TIMEOUT_MS) },
      async () => {
        await task();
      }
    );
  } catch (e) {
    if (e instanceof DOMException && e.name === 'TimeoutError') {
      log.warn('check lock wait timed out after 90s');
      return;
    }
    throw e;
  }
}
