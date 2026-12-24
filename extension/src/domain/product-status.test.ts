import { describe, it, expect } from 'vitest';
import {
  transitionStatus,
  transitionPausedReason,
  transitionProductState,
  isPaused,
  type StatusEvent,
} from './product-status';
import { MAX_CONSECUTIVE_DOWNGRADES } from './constants';

describe('transitionStatus', () => {
  // check_succeeded — same / lateral / null cases
  it('active + check_succeeded (same method) → active', () => {
    const event: StatusEvent = {
      type: 'check_succeeded',
      usedMethod: 'schema_jsonld',
      expectedMethod: 'schema_jsonld',
      consecutiveDowngrades: 0,
    };
    expect(transitionStatus('active', event)).toBe('active');
  });

  it('active + check_succeeded (lateral structured move) → active', () => {
    const event: StatusEvent = {
      type: 'check_succeeded',
      usedMethod: 'open_graph',
      expectedMethod: 'schema_jsonld',
      consecutiveDowngrades: 0,
    };
    expect(transitionStatus('active', event)).toBe('active');
  });

  it('active + check_succeeded (lateral fallback move) → active', () => {
    const event: StatusEvent = {
      type: 'check_succeeded',
      usedMethod: 'recipe',
      expectedMethod: 'dom_selector',
      consecutiveDowngrades: 0,
    };
    expect(transitionStatus('active', event)).toBe('active');
  });

  it('active + check_succeeded (null methods) → active', () => {
    const event: StatusEvent = {
      type: 'check_succeeded',
      usedMethod: null,
      expectedMethod: null,
      consecutiveDowngrades: 0,
    };
    expect(transitionStatus('active', event)).toBe('active');
  });

  it('active + check_succeeded (usedMethod null) → active', () => {
    const event: StatusEvent = {
      type: 'check_succeeded',
      usedMethod: null,
      expectedMethod: 'schema_jsonld',
      consecutiveDowngrades: 0,
    };
    expect(transitionStatus('active', event)).toBe('active');
  });

  it('active + check_succeeded (expectedMethod null) → active', () => {
    const event: StatusEvent = {
      type: 'check_succeeded',
      usedMethod: 'schema_jsonld',
      expectedMethod: null,
      consecutiveDowngrades: 0,
    };
    expect(transitionStatus('active', event)).toBe('active');
  });

  // check_succeeded — fidelity direction
  it('active + check_succeeded (upgrade fallback → structured) → active', () => {
    const event: StatusEvent = {
      type: 'check_succeeded',
      usedMethod: 'schema_jsonld',
      expectedMethod: 'dom_selector',
      consecutiveDowngrades: 0,
    };
    expect(transitionStatus('active', event)).toBe('active');
  });

  it('active + single downgrade (streak below threshold) → active (unchanged)', () => {
    const event: StatusEvent = {
      type: 'check_succeeded',
      usedMethod: 'dom_selector',
      expectedMethod: 'schema_jsonld',
      consecutiveDowngrades: 1,
    };
    expect(transitionStatus('active', event)).toBe('active');
  });

  it('active + downgrade (streak just below threshold) → active (unchanged)', () => {
    const event: StatusEvent = {
      type: 'check_succeeded',
      usedMethod: 'dom_selector',
      expectedMethod: 'schema_jsonld',
      consecutiveDowngrades: MAX_CONSECUTIVE_DOWNGRADES - 1,
    };
    expect(transitionStatus('active', event)).toBe('active');
  });

  it('active + downgrade (streak at threshold) → degraded', () => {
    const event: StatusEvent = {
      type: 'check_succeeded',
      usedMethod: 'dom_selector',
      expectedMethod: 'schema_jsonld',
      consecutiveDowngrades: MAX_CONSECUTIVE_DOWNGRADES,
    };
    expect(transitionStatus('active', event)).toBe('degraded');
  });

  it('degraded + non-downgrade check → active (recovery)', () => {
    const event: StatusEvent = {
      type: 'check_succeeded',
      usedMethod: 'schema_jsonld',
      expectedMethod: 'schema_jsonld',
      consecutiveDowngrades: 0,
    };
    expect(transitionStatus('degraded', event)).toBe('active');
  });

  it('degraded + upgrade → active (recovery)', () => {
    const event: StatusEvent = {
      type: 'check_succeeded',
      usedMethod: 'schema_jsonld',
      expectedMethod: 'dom_selector',
      consecutiveDowngrades: 0,
    };
    expect(transitionStatus('degraded', event)).toBe('active');
  });

  it('degraded + still-downgrading check (below threshold) → degraded (sticky)', () => {
    const event: StatusEvent = {
      type: 'check_succeeded',
      usedMethod: 'dom_selector',
      expectedMethod: 'schema_jsonld',
      consecutiveDowngrades: 1,
    };
    expect(transitionStatus('degraded', event)).toBe('degraded');
  });

  it('error + check_succeeded → active (manual re-check recovery)', () => {
    const event: StatusEvent = {
      type: 'check_succeeded',
      usedMethod: 'schema_jsonld',
      expectedMethod: 'schema_jsonld',
      consecutiveDowngrades: 0,
    };
    expect(transitionStatus('error', event)).toBe('active');
  });

  it('active + check_succeeded → active (paused state lives on pausedReason, not status)', () => {
    const event: StatusEvent = {
      type: 'check_succeeded',
      usedMethod: 'schema_jsonld',
      expectedMethod: 'schema_jsonld',
      consecutiveDowngrades: 0,
    };
    expect(transitionStatus('active', event)).toBe('active');
  });

  it('check_succeeded with availability_selector is never a downgrade', () => {
    const event: StatusEvent = {
      type: 'check_succeeded',
      usedMethod: 'availability_selector',
      expectedMethod: 'schema_jsonld',
      consecutiveDowngrades: MAX_CONSECUTIVE_DOWNGRADES,
    };
    expect(transitionStatus('active', event)).toBe('active');
  });

  // error_incremented
  it('active + error_incremented (below threshold) → active', () => {
    const event: StatusEvent = { type: 'error_incremented', consecutiveErrors: 3 };
    expect(transitionStatus('active', event)).toBe('active');
  });

  it('active + error_incremented (at threshold) → error', () => {
    const event: StatusEvent = { type: 'error_incremented', consecutiveErrors: 5 };
    expect(transitionStatus('active', event)).toBe('error');
  });

  it('degraded + error_incremented (at threshold) → error', () => {
    const event: StatusEvent = { type: 'error_incremented', consecutiveErrors: 5 };
    expect(transitionStatus('degraded', event)).toBe('error');
  });

  // page_not_found / user_paused / stock_discontinued no longer move status
  it('active + page_not_found → active (status unchanged; pause lives on pausedReason)', () => {
    expect(transitionStatus('active', { type: 'page_not_found' })).toBe('active');
  });

  it('active + user_paused → active (status unchanged)', () => {
    expect(transitionStatus('active', { type: 'user_paused' })).toBe('active');
  });

  it('active + user_resumed → active (status unchanged)', () => {
    expect(transitionStatus('active', { type: 'user_resumed' })).toBe('active');
  });

  it('active + stock_discontinued → active (status unchanged)', () => {
    expect(transitionStatus('active', { type: 'stock_discontinued' })).toBe('active');
  });

  // errors_cleared
  it('active + errors_cleared → active (unchanged)', () => {
    expect(transitionStatus('active', { type: 'errors_cleared' })).toBe('active');
  });

  it('degraded + errors_cleared → degraded (unchanged)', () => {
    expect(transitionStatus('degraded', { type: 'errors_cleared' })).toBe('degraded');
  });

  it('error + errors_cleared → active', () => {
    expect(transitionStatus('error', { type: 'errors_cleared' })).toBe('active');
  });
});

describe('transitionPausedReason', () => {
  it('page_not_found → page_not_found', () => {
    expect(transitionPausedReason(undefined, { type: 'page_not_found' })).toBe('page_not_found');
  });

  it('user_paused → user', () => {
    expect(transitionPausedReason(undefined, { type: 'user_paused' })).toBe('user');
  });

  it('stock_discontinued → stock_discontinued', () => {
    expect(transitionPausedReason(undefined, { type: 'stock_discontinued' })).toBe(
      'stock_discontinued'
    );
  });

  it.each(['page_not_found', 'stock_discontinued'] as const)(
    '%s does not replace a pause made by the user',
    (type) => {
      expect(transitionPausedReason('user', { type })).toBe('user');
    }
  );

  it('user_resumed clears any prior reason', () => {
    expect(transitionPausedReason('user', { type: 'user_resumed' })).toBeUndefined();
    expect(transitionPausedReason('page_not_found', { type: 'user_resumed' })).toBeUndefined();
  });

  it('check_succeeded preserves prior reason (no auto-unpause)', () => {
    const event: StatusEvent = {
      type: 'check_succeeded',
      usedMethod: 'schema_jsonld',
      expectedMethod: 'schema_jsonld',
      consecutiveDowngrades: 0,
    };
    expect(transitionPausedReason('page_not_found', event)).toBe('page_not_found');
    expect(transitionPausedReason('user', event)).toBe('user');
    expect(transitionPausedReason(undefined, event)).toBeUndefined();
  });

  it('error_incremented preserves prior reason', () => {
    const event: StatusEvent = { type: 'error_incremented', consecutiveErrors: 3 };
    expect(transitionPausedReason('user', event)).toBe('user');
    expect(transitionPausedReason(undefined, event)).toBeUndefined();
  });

  it('errors_cleared preserves prior reason', () => {
    expect(transitionPausedReason('user', { type: 'errors_cleared' })).toBe('user');
  });
});

describe('transitionProductState', () => {
  it('user_paused sets pausedReason without touching status', () => {
    const next = transitionProductState(
      { status: 'active', pausedReason: undefined },
      { type: 'user_paused' }
    );
    expect(next).toEqual({ status: 'active', pausedReason: 'user' });
  });

  it('page_not_found sets pausedReason without touching status', () => {
    const next = transitionProductState(
      { status: 'degraded', pausedReason: undefined },
      { type: 'page_not_found' }
    );
    expect(next).toEqual({ status: 'degraded', pausedReason: 'page_not_found' });
  });

  it('user_resumed clears pausedReason and leaves status', () => {
    const next = transitionProductState(
      { status: 'degraded', pausedReason: 'user' },
      { type: 'user_resumed' }
    );
    expect(next).toEqual({ status: 'degraded', pausedReason: undefined });
  });

  it('error_incremented at threshold flips status to error without touching pausedReason', () => {
    const next = transitionProductState(
      { status: 'active', pausedReason: 'user' },
      { type: 'error_incremented', consecutiveErrors: 5 }
    );
    expect(next).toEqual({ status: 'error', pausedReason: 'user' });
  });

  it('permission_blocked flips status to error and leaves pausedReason unchanged', () => {
    // Arrange
    const current = { status: 'active' as const, pausedReason: undefined };

    // Act
    const next = transitionProductState(current, { type: 'permission_blocked' });

    // Assert
    expect(next).toEqual({ status: 'error', pausedReason: undefined });
  });

  it('permission_granted flips status to active and leaves pausedReason unchanged', () => {
    // Arrange
    const current = { status: 'error' as const, pausedReason: undefined };

    // Act
    const next = transitionProductState(current, { type: 'permission_granted' });

    // Assert
    expect(next).toEqual({ status: 'active', pausedReason: undefined });
  });

  it('permission_granted on a user-paused product keeps it paused', () => {
    // Arrange
    const current = { status: 'error' as const, pausedReason: 'user' as const };

    // Act
    const next = transitionProductState(current, { type: 'permission_granted' });

    // Assert — status recovers but pausedReason is preserved
    expect(next).toEqual({ status: 'active', pausedReason: 'user' });
  });
});

describe('isPaused', () => {
  it('returns true when pausedReason is set', () => {
    expect(isPaused({ pausedReason: 'user' })).toBe(true);
    expect(isPaused({ pausedReason: 'page_not_found' })).toBe(true);
    expect(isPaused({ pausedReason: 'stock_discontinued' })).toBe(true);
  });

  it('returns false when pausedReason is undefined', () => {
    expect(isPaused({ pausedReason: undefined })).toBe(false);
    expect(isPaused({})).toBe(false);
  });
});
