import { afterEach, describe, expect, it, vi } from 'vitest';

async function loadWithOrigin(origin: string) {
  vi.resetModules();
  vi.spyOn(chrome.runtime, 'getURL').mockImplementation((path: string) => `${origin}/${path}`);
  return import('./browser-capabilities');
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('hasNotificationButtons', () => {
  it('is false in Firefox, which has onButtonClicked but rejects the buttons option', async () => {
    const caps = await loadWithOrigin('moz-extension://id');
    expect(chrome.notifications.onButtonClicked).toBeDefined();
    expect(caps.hasNotificationButtons).toBe(false);
  });

  it('is true in Chrome', async () => {
    const caps = await loadWithOrigin('chrome-extension://id');
    expect(caps.hasNotificationButtons).toBe(true);
  });
});
