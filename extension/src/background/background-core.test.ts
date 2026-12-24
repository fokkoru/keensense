import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MSG } from '../shared/messages';

const calls = vi.hoisted(() => [] as string[]);
const migration = vi.hoisted(() => ({
  finish: undefined as undefined | (() => void),
  fail: undefined as undefined | ((e: Error) => void),
}));
vi.mock('./migrations', () => ({
  migrateStorage: () =>
    new Promise<void>((resolve, reject) => {
      migration.finish = resolve;
      migration.fail = reject;
    }),
}));
vi.mock('./check-runner', () => ({
  cleanupOrphanedTabChecks: async () => {},
  checkOnePrice: async () => void calls.push('checkOnePrice'),
  checkAllPrices: async () => void calls.push('checkAllPrices'),
  resumePermittedProducts: async () => void calls.push('resumePermittedProducts'),
}));
vi.mock('./product-handlers', () => ({
  handleElementSelected: async () => void calls.push('handleElementSelected'),
  handleTrackAvailability: async () => void calls.push('handleTrackAvailability'),
}));
vi.mock('./store-analysis', () => ({
  recoverPendingStoreAnalysis: async () => {},
  runStoreAnalysis: async () => {},
}));

import { registerBackground } from './background-core';

type Listener = (...args: unknown[]) => unknown;
const listeners: Record<string, Listener> = {};
const event = (name: string) => ({ addListener: (l: Listener) => (listeners[name] = l) });
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const send = (msg: object) => listeners.message(msg, {}, () => {});

beforeEach(() => {
  calls.length = 0;
  vi.stubGlobal('chrome', {
    ...chrome,
    runtime: {
      ...chrome.runtime,
      onInstalled: event('installed'),
      onStartup: event('startup'),
      onMessage: event('message'),
    },
    alarms: { ...chrome.alarms, onAlarm: event('alarm') },
    permissions: { onAdded: event('permission') },
  });
  registerBackground({} as never);
});

describe('work that reads and writes products', () => {
  it.each([
    ['checkAllPrices', () => listeners.alarm({ name: 'keensense-price-check' })],
    ['checkAllPrices', () => send({ type: MSG.FORCE_CHECK })],
    ['checkOnePrice', () => send({ type: MSG.FORCE_CHECK_ONE, productId: 'p1' })],
    ['resumePermittedProducts', () => listeners.permission()],
    ['resumePermittedProducts', () => send({ type: MSG.RESUME_PERMITTED })],
    ['handleElementSelected', () => send({ type: MSG.ELEMENT_SELECTED })],
    ['handleTrackAvailability', () => send({ type: MSG.TRACK_AVAILABILITY })],
  ])('%s waits until the saved data is up to date', async (name, start) => {
    start();
    await settle();
    expect(calls).toEqual([]);
    migration.finish!();
    await settle();
    expect(calls).toEqual([name]);
  });

  it('does not start when the update of the saved data fails', async () => {
    const respond = vi.fn();
    listeners.message({ type: MSG.FORCE_CHECK }, {}, respond);
    migration.fail!(new Error('step failed'));
    await settle();
    expect(calls).toEqual([]);
    expect(respond).toHaveBeenCalledWith({ ok: false });
  });
});

it('schedules the checks even when the update of the saved data fails', async () => {
  migration.fail!(new Error('step failed'));
  await listeners.installed();
  expect(await chrome.alarms.get('keensense-price-check')).toBeDefined();
});
