import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { resetMockChrome } from '../test-setup';
import { extractViaLlm } from './llm-extraction';
import { DEFAULT_LLM_SETTINGS, recordLlmTokens } from './storage';

const settings = { ...DEFAULT_LLM_SETTINGS, llmEnabled: true, apiKey: 'sk', model: 'some-model' };
const doc = () => document.implementation.createHTMLDocument();

const hang = (_url: string, init: RequestInit) =>
  new Promise<Response>((_, reject) =>
    init.signal!.addEventListener('abort', () => reject(new DOMException('', 'AbortError')))
  );

beforeEach(() => resetMockChrome());

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('extractViaLlm', () => {
  it('records a timeout as an attempt', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn(hang));
    const done = extractViaLlm(doc(), '<p></p>', settings);
    await vi.advanceTimersByTimeAsync(30_000);
    expect((await done).attempt).toMatchObject({ success: false, error: 'Cloud LLM timeout' });
  });

  it('records an error of the API as an attempt', async () => {
    const error = { message: 'The model `old` does not exist' };
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ error }), { status: 404 }));
    const { price, attempt } = await extractViaLlm(doc(), '<p></p>', settings);
    expect(price).toBeNull();
    expect(attempt).toMatchObject({
      success: false,
      error: 'OpenAI API error 404: The model `old` does not exist',
    });
  });

  it('lets an abort by the caller through', async () => {
    vi.stubGlobal('fetch', vi.fn(hang));
    const caller = new AbortController();
    const done = extractViaLlm(doc(), '<p></p>', settings, caller.signal);
    done.catch(() => {});
    await new Promise((resolve) => setTimeout(resolve, 0));
    caller.abort();
    await expect(done).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('sends nothing once the token limit is used up', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await recordLlmTokens(500);
    const { attempt } = await extractViaLlm(doc(), '<p></p>', {
      ...settings,
      monthlyTokenLimit: 500,
    });
    expect(attempt.error).toBe('Monthly LLM limit of 500 tokens reached');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
