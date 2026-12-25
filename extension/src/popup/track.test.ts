import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MSG } from '../shared/messages';
import type { ProductObservation } from '../shared/observation';
import { pickOnPage, trackObservation } from './track';

const url = 'https://shop.example.com/lamp';
let calls: string[];
let answer: (isAllowed: boolean) => void;

beforeEach(() => {
  calls = [];
  vi.stubGlobal('chrome', {
    permissions: {
      request: () => {
        calls.push('request');
        return new Promise((resolve) => (answer = resolve));
      },
    },
    runtime: {
      sendMessage: async ({ type }: { type: string }) => {
        calls.push(type);
        return { ok: true };
      },
    },
  });
  vi.stubGlobal('close', () => calls.push('close'));
});

afterEach(() => vi.unstubAllGlobals());

// Firefox shows its question over the popup, and a click on it may close the popup.
it('saves the product without waiting for the answer about access', async () => {
  expect(await trackObservation({ url } as ProductObservation)).toBe(true);
  expect(calls).toEqual(['request', MSG.ELEMENT_SELECTED]);
});

it('starts the picker without waiting for the answer about access', async () => {
  const picking = pickOnPage(url, MSG.PICK_ELEMENT);
  await Promise.resolve();
  expect(calls).toEqual(['request', MSG.PICK_ELEMENT]);
  answer(false);
  await picking;
  expect(calls.at(-1)).toBe('close');
});
