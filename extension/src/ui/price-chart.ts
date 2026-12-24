import type { PriceEntry } from '../shared/types';

interface ChartInput {
  history: PriceEntry[];
  from: number;
  to: number;
  /** The price at the start of tracking: what lies below it is a saving. */
  baseline: number;
  target?: number;
  width: number;
  height: number;
}

export interface ChartGeometry {
  /** A price holds until the next check that finds another one, so the line goes in steps. */
  line: string;
  savings: string;
  entries: PriceEntry[];
  lowest: PriceEntry;
  highest: PriceEntry;
  x: (timestamp: number) => number;
  y: (price: number) => number;
}

/** The entries of the range, opened by the price that held when it began. */
export function entriesInRange(history: PriceEntry[], from: number): PriceEntry[] {
  const first = history.findIndex((entry) => entry.timestamp > from);
  if (first === -1) return history.slice(-1).map(({ price }) => ({ price, timestamp: from }));
  if (first === 0) return history;
  return [{ price: history[first - 1].price, timestamp: from }, ...history.slice(first)];
}

export function chartGeometry(input: ChartInput): ChartGeometry | null {
  const { history, from, to, baseline, target, width, height } = input;
  const entries = entriesInRange(history, from);
  if (entries.length === 0) return null;

  const lowest = entries.reduce((a, b) => (b.price < a.price ? b : a));
  const highest = entries.reduce((a, b) => (b.price > a.price ? b : a));
  const marks = [lowest.price, highest.price, baseline, ...(target === undefined ? [] : [target])];
  const bottom = Math.min(...marks);
  const top = Math.max(...marks);

  const start = entries[0].timestamp;
  const x = (timestamp: number) =>
    to === start ? 0 : round(((timestamp - start) / (to - start)) * width);
  const y = (price: number) =>
    top === bottom ? height / 2 : round(((top - price) / (top - bottom)) * height);

  let line = `M0 ${y(entries[0].price)}`;
  let savings = '';
  entries.forEach(({ price, timestamp }, i) => {
    const end = i + 1 < entries.length ? x(entries[i + 1].timestamp) : width;
    line += `V${y(price)}H${end}`;
    if (price < baseline)
      savings += `M${x(timestamp)} ${y(baseline)}V${y(price)}H${end}V${y(baseline)}Z`;
  });
  return { line, savings, entries, lowest, highest, x, y };
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}

export function entryAt(entries: PriceEntry[], timestamp: number): PriceEntry {
  return entries.filter((entry) => entry.timestamp <= timestamp).at(-1) ?? entries[0];
}

/** Only the moments when the price became another one, newest first. */
export function priceChanges(history: PriceEntry[]): PriceEntry[] {
  return history.filter((entry, i) => i === 0 || entry.price !== history[i - 1].price).reverse();
}
