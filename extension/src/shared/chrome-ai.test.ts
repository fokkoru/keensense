import { afterEach, expect, it, vi } from 'vitest';
import { isChromeAiAvailable } from './chrome-ai';

afterEach(() => vi.unstubAllGlobals());

it.each([
  ['available', true],
  ['downloadable', false],
  ['downloading', false],
  ['unavailable', false],
])(
  'a check uses the built-in model only when it is on the device: %s',
  async (status, expected) => {
    vi.stubGlobal('LanguageModel', { availability: async () => status });
    expect(await isChromeAiAvailable()).toBe(expected);
  }
);
