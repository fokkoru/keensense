import { describe, expect, it } from 'vitest';
import { isSameSize } from './size';

describe('isSameSize', () => {
  it.each([
    ['M', 'Medium'],
    ['small', 's'],
    ['XL', 'X-Large'],
    ['Extra Large', 'xl'],
    ['2XL', 'XXL'],
    ['Extra Small', 'XS'],
    ['EU 42', '42'],
    ['42 EU', 'EUR 42'],
    ['Size 8', '8'],
    ['Size: M', 'medium'],
  ])('%s is %s', (a, b) => {
    expect(isSameSize(a, b)).toBe(true);
    expect(isSameSize(b, a)).toBe(true);
  });

  it.each([
    // A page may show "UK 4" and state the US size: there "4" is "UK 3.5".
    ['UK 4', '4'],
    ['US 9', '9'],
    ['EU 42', 'UK 42'],
    ['42', '42.5'],
    ['L', 'XL'],
    ['0XL', 'L'],
    ['M', 'M/L'],
    ['M', 'M 10 / W 11.5'],
    ['Medium', 'Medium Tall'],
    ['W32', '32'],
  ])('%s is not %s', (a, b) => {
    expect(isSameSize(a, b)).toBe(false);
    expect(isSameSize(b, a)).toBe(false);
  });
});
