import { describe, expect, it } from 'vitest';
import { thumbMark } from './thumb-mark';

describe('thumbMark', () => {
  it.each([
    ['Mechanical Keyboard Q1 Max QMK Wireless Custom', 'Q1'],
    ['Vitamix Ascent X5 Smart System Blender', 'X5'],
    ['Steam Deck OLED 1TB', 'SD'],
    ['Eames Style Lounge Chair and Ottoman', 'ES'],
    ['Kindle', 'K'],
    ['Кофемолка ручная', 'КР'],
    ['—', ''],
  ])('%s: %s', (name, mark) => {
    expect(thumbMark(name)).toBe(mark);
  });
});
