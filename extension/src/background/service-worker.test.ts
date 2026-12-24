import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MSG } from '../shared/messages';
import { resetMockChrome } from '../test-setup';
import type { PlatformAdapter, ScrapeRequest } from './platform';

const registered = vi.hoisted(() => ({ adapter: null as unknown }));
vi.mock('./background-core', () => ({
  registerBackground: (adapter: unknown) => (registered.adapter = adapter),
}));

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const REQUEST = { url: 'https://shop.example.com/a' } as ScrapeRequest;

describe('the offscreen document', () => {
  let isOpen: boolean;
  let adapter: PlatformAdapter;
  let answer: (() => void) | undefined;

  beforeEach(async () => {
    isOpen = false;
    answer = undefined;
    vi.resetModules();
    vi.stubGlobal('chrome', {
      runtime: {
        onMessage: { addListener: () => {} },
        ContextType: { OFFSCREEN_DOCUMENT: 'OFFSCREEN_DOCUMENT' },
        getURL: (path: string) => path,
        getContexts: async () => (isOpen ? [{}] : []),
        sendMessage: async () => {
          if (!isOpen) throw new Error('Receiving end does not exist.');
          await new Promise<void>((resolve) => (answer = resolve));
          if (!isOpen) throw new Error('The document closed before it answered.');
          return { price: '1', enrichment: null };
        },
      },
      offscreen: {
        Reason: { DOM_PARSER: 'DOM_PARSER' },
        createDocument: async () => {
          await tick();
          if (isOpen) throw new Error('Only a single offscreen document may be created.');
          isOpen = true;
        },
        closeDocument: async () => {
          await tick();
          isOpen = false;
        },
      },
    });
    await import('./service-worker');
    adapter = registered.adapter as PlatformAdapter;
  });

  const answered = async () => {
    await vi.waitFor(() => expect(answer).toBeDefined());
    answer!();
  };

  it('stays open while another run still needs it', async () => {
    await Promise.all([adapter.openScrapeContext(), adapter.openScrapeContext()]);
    await adapter.closeScrapeContext();
    expect(isOpen).toBe(true);
    await adapter.closeScrapeContext();
    expect(isOpen).toBe(false);
  });

  it('is open for a run that starts while the last one closes it', async () => {
    await adapter.openScrapeContext();
    await Promise.all([adapter.closeScrapeContext(), adapter.openScrapeContext()]);
    expect(isOpen).toBe(true);
  });

  it.each([
    ['a scrape', () => adapter.scrapePrice(REQUEST)],
    ['an enrichment', () => adapter.enrichProduct(REQUEST.url, '')],
  ])('opens for %s outside a run and stays until the answer', async (_name, start) => {
    const result = start();
    await vi.waitFor(() => expect(answer).toBeDefined());
    await adapter.openScrapeContext();
    await adapter.closeScrapeContext();
    await answered();
    await expect(result).resolves.not.toThrow();
    expect(isOpen).toBe(false);
  });

  it('can be opened again after it failed to open', async () => {
    const { createDocument } = chrome.offscreen;
    chrome.offscreen.createDocument = async () => Promise.reject(new Error('no'));
    await expect(adapter.openScrapeContext()).rejects.toThrow('no');
    chrome.offscreen.createDocument = createDocument;
    await adapter.openScrapeContext();
    await adapter.closeScrapeContext();
    expect(isOpen).toBe(false);
  });
});

describe('what the offscreen document asks for', () => {
  type Listener = (msg: object, sender: object, respond: (answer?: unknown) => void) => boolean;
  let ask: (msg: object, page?: string) => Promise<unknown>;

  beforeEach(async () => {
    vi.unstubAllGlobals();
    resetMockChrome();
    vi.resetModules();
    const addListener = vi.spyOn(chrome.runtime.onMessage, 'addListener');
    await import('./service-worker');
    const listener = addListener.mock.calls[0][0] as unknown as Listener;
    ask = (msg, page = 'offscreen.html') =>
      new Promise((resolve) => {
        const sender = { url: chrome.runtime.getURL(page) };
        if (!listener({ type: MSG.LLM_STORAGE, ...msg }, sender, resolve)) resolve('ignored');
      });
  });

  it('reads the LLM settings and counts the tokens', async () => {
    await chrome.storage.local.set({ llmSettings: { apiKey: 'sk-1' } });
    expect(await ask({ call: 'getLlmSettings' })).toMatchObject({ apiKey: 'sk-1', model: '' });
    await ask({ call: 'recordLlmTokens', tokens: 120 });
    expect(await ask({ call: 'getLlmTokensUsed' })).toBe(120);
  });

  it('is not given to another page', async () => {
    expect(await ask({ call: 'getLlmSettings' }, 'popup.html')).toBe('ignored');
  });
});
