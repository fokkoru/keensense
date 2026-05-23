import { describe, it, expect, beforeEach } from 'vitest';
import { withStorageLock, withQuotaGuard } from './storage-lock';
import { resetMockChrome } from '../test-setup';

beforeEach(() => {
  resetMockChrome();
});

describe('withStorageLock', () => {
  it('serializes two concurrent callbacks', async () => {
    const trace: string[] = [];

    const slow = withStorageLock(async () => {
      trace.push('A:start');
      await new Promise((r) => setTimeout(r, 10));
      trace.push('A:end');
    });
    const fast = withStorageLock(async () => {
      trace.push('B:start');
      trace.push('B:end');
    });

    await Promise.all([slow, fast]);

    expect(trace).toEqual(['A:start', 'A:end', 'B:start', 'B:end']);
  });

  it('releases the lock when the callback throws', async () => {
    const trace: string[] = [];

    const failing = withStorageLock(async () => {
      trace.push('throw');
      throw new Error('boom');
    });
    await expect(failing).rejects.toThrow('boom');

    await withStorageLock(async () => {
      trace.push('after');
    });

    expect(trace).toEqual(['throw', 'after']);
  });

  it('returns the callback result', async () => {
    const value = await withStorageLock(async () => 42);
    expect(value).toBe(42);
  });
});

describe('withQuotaGuard', () => {
  it('returns the result without pruning on a normal write', async () => {
    let pruneCount = 0;
    const result = await withQuotaGuard(
      async () => 'ok',
      async () => {
        pruneCount += 1;
      }
    );
    expect(result).toBe('ok');
    expect(pruneCount).toBe(0);
  });

  it('prunes and retries once on quota error', async () => {
    let attempts = 0;
    let pruneCount = 0;

    const result = await withQuotaGuard(
      async () => {
        attempts += 1;
        if (attempts === 1) {
          throw new Error('QUOTA_BYTES exceeded');
        }
        return 'retried';
      },
      async () => {
        pruneCount += 1;
      }
    );

    expect(result).toBe('retried');
    expect(attempts).toBe(2);
    expect(pruneCount).toBe(1);
  });

  it('propagates non-quota errors without pruning', async () => {
    let pruneCount = 0;
    await expect(
      withQuotaGuard(
        async () => {
          throw new Error('network error');
        },
        async () => {
          pruneCount += 1;
        }
      )
    ).rejects.toThrow('network error');
    expect(pruneCount).toBe(0);
  });

  it('propagates errors from the retry attempt', async () => {
    let attempts = 0;
    await expect(
      withQuotaGuard(
        async () => {
          attempts += 1;
          throw new Error('QUOTA_BYTES exceeded');
        },
        async () => {}
      )
    ).rejects.toThrow('QUOTA_BYTES');
    expect(attempts).toBe(2);
  });
});
