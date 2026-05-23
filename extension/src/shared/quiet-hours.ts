import type { ExtensionSettings } from './types';

export function isWithinQuietHours(settings: ExtensionSettings, now: Date = new Date()): boolean {
  if (!settings.quietHoursEnabled) return false;
  const start = parseHHMM(settings.quietHoursStart ?? '22:00');
  const end = parseHHMM(settings.quietHoursEnd ?? '08:00');
  if (start === null || end === null) return false;
  if (start === end) return false;

  const minutes = now.getHours() * 60 + now.getMinutes();
  if (start < end) {
    return minutes >= start && minutes < end;
  }
  return minutes >= start || minutes < end;
}

function parseHHMM(value: string): number | null {
  const match = value.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hours = Number.parseInt(match[1], 10);
  const minutes = Number.parseInt(match[2], 10);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
  return hours * 60 + minutes;
}
