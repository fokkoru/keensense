import { describe, it, expect } from 'vitest';
import { isWithinQuietHours } from './quiet-hours';
import type { ExtensionSettings } from './types';

const base: ExtensionSettings = {
  checkIntervalMin: 60,
  priceDropThresholdPct: 0,
  enableNotifications: true,
};

function at(hours: number, minutes = 0): Date {
  const d = new Date(2026, 0, 1, hours, minutes);
  return d;
}

describe('isWithinQuietHours', () => {
  it('returns false when quiet hours disabled', () => {
    const settings: ExtensionSettings = { ...base };
    expect(isWithinQuietHours(settings, at(23))).toBe(false);
  });

  it('handles overnight range (22:00–08:00)', () => {
    const settings: ExtensionSettings = {
      ...base,
      quietHoursEnabled: true,
      quietHoursStart: '22:00',
      quietHoursEnd: '08:00',
    };
    expect(isWithinQuietHours(settings, at(23, 30))).toBe(true);
    expect(isWithinQuietHours(settings, at(7, 0))).toBe(true);
    expect(isWithinQuietHours(settings, at(8, 0))).toBe(false);
    expect(isWithinQuietHours(settings, at(15))).toBe(false);
  });

  it('handles same-day range (09:00–17:00)', () => {
    const settings: ExtensionSettings = {
      ...base,
      quietHoursEnabled: true,
      quietHoursStart: '09:00',
      quietHoursEnd: '17:00',
    };
    expect(isWithinQuietHours(settings, at(12))).toBe(true);
    expect(isWithinQuietHours(settings, at(8, 59))).toBe(false);
    expect(isWithinQuietHours(settings, at(17))).toBe(false);
  });

  it('returns false when start equals end (always-on semantics)', () => {
    const settings: ExtensionSettings = {
      ...base,
      quietHoursEnabled: true,
      quietHoursStart: '12:00',
      quietHoursEnd: '12:00',
    };
    expect(isWithinQuietHours(settings, at(12))).toBe(false);
    expect(isWithinQuietHours(settings, at(0))).toBe(false);
  });
});
