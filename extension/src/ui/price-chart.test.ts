import { describe, it, expect } from 'vitest';
import { chartGeometry, entriesInRange, entryAt, priceChanges } from './price-chart';

const entry = (timestamp: number, price: number) => ({ timestamp, price });
const history = [entry(0, 100), entry(10, 80), entry(20, 80), entry(30, 120)];

describe('entriesInRange', () => {
  it('opens with the price that held when the range began', () => {
    expect(entriesInRange(history, 15)).toEqual([entry(15, 80), entry(20, 80), entry(30, 120)]);
  });

  it('is the last price when nothing was found since', () => {
    expect(entriesInRange(history, 40)).toEqual([entry(40, 120)]);
  });

  it('starts at the first price when the range is older', () => {
    expect(entriesInRange(history, -5)).toEqual(history);
    expect(entriesInRange([], 0)).toEqual([]);
  });
});

describe('chartGeometry', () => {
  const size = { from: -1, to: 40, baseline: 100, width: 40, height: 40 };

  it('holds each price until the next one and fills what is below the first', () => {
    const chart = chartGeometry({ ...size, history })!;
    expect(chart.line).toBe('M0 20V20H10V40H20V40H30V0H40');
    expect(chart.savings).toBe('M10 20V40H20V20ZM20 20V40H30V20Z');
    expect([chart.lowest.price, chart.highest.price]).toEqual([80, 120]);
  });

  it('makes room for the target', () => {
    const chart = chartGeometry({ ...size, history, target: 40 })!;
    expect(chart.y(40)).toBe(40);
  });

  it('draws one price as a line in the middle', () => {
    expect(chartGeometry({ ...size, history: [entry(0, 100)] })!.line).toBe('M0 20V20H40');
    expect(chartGeometry({ ...size, history: [] })).toBeNull();
  });
});

it('entryAt gives the price that held at that moment', () => {
  expect(entryAt(history, 29).price).toBe(80);
  expect(entryAt(history, -1).price).toBe(100);
});

it('priceChanges leaves out checks that found the same price', () => {
  expect(priceChanges(history)).toEqual([entry(30, 120), entry(10, 80), entry(0, 100)]);
});
