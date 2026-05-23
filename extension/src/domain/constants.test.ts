import { describe, it, expect } from 'vitest';
import * as C from './constants';

describe('domain constants', () => {
  it('all exports are finite numbers', () => {
    for (const [key, value] of Object.entries(C)) {
      expect(typeof value, `${key} should be a number`).toBe('number');
      expect(Number.isFinite(value), `${key} should be finite`).toBe(true);
    }
  });

  it('TTLs are positive', () => {
    expect(C.FETCH_BLOCKED_TTL_MS).toBeGreaterThan(0);
    expect(C.REQUIRES_JS_TTL_MS).toBeGreaterThan(0);
    expect(C.LLM_REGEN_COOLDOWN_MS).toBeGreaterThan(0);
    expect(C.THIRTY_DAYS_MS).toBeGreaterThan(0);
    expect(C.SEVEN_DAYS_MS).toBeGreaterThan(0);
  });

  it('caps are positive', () => {
    expect(C.MAX_CONSECUTIVE_ERRORS).toBeGreaterThan(0);
    expect(C.MAX_PRICE_HISTORY).toBeGreaterThan(0);
    expect(C.MAX_STOCK_HISTORY).toBeGreaterThan(0);
    expect(C.MAX_LOGS_PER_PRODUCT).toBeGreaterThan(0);
  });

  it('thresholds have expected relationships', () => {
    expect(C.REQUIRES_JS_TTL_MS).toBeGreaterThan(C.FETCH_BLOCKED_TTL_MS);
    expect(C.THIRTY_DAYS_MS).toBeGreaterThan(C.SEVEN_DAYS_MS);
    expect(C.LLM_REGEN_MIN_ERRORS).toBeGreaterThanOrEqual(C.LLM_REGEN_MIN_ERRORS_NO_FALLBACK);
  });
});
