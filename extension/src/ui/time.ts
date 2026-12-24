import { ONE_DAY_MS } from '../domain/constants';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

function duration(ms: number): string {
  if (ms < HOUR) return `${Math.max(1, Math.round(ms / MINUTE))} min`;
  if (ms < ONE_DAY_MS) return `${Math.round(ms / HOUR)} h`;
  const days = Math.round(ms / ONE_DAY_MS);
  return days === 1 ? '1 day' : `${days} days`;
}

export function timeAgo(timestamp: number, now = Date.now()): string {
  return now - timestamp < MINUTE ? 'just now' : `${duration(now - timestamp)} ago`;
}

export function timeUntil(timestamp: number, now = Date.now()): string {
  return timestamp <= now ? 'soon' : `in ${duration(timestamp - now)}`;
}

/** Copy is in English, so dates are too: "Dec 21", with the year when it is not this one. */
export function formatDate(timestamp: number, now = Date.now()): string {
  const isThisYear = new Date(timestamp).getFullYear() === new Date(now).getFullYear();
  return new Date(timestamp).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(!isThisYear && { year: 'numeric' }),
  });
}
