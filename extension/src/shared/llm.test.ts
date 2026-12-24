import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { resetMockChrome } from '../test-setup';
import { generateObject, listModels } from './llm';
import { DEFAULT_LLM_SETTINGS, getLlmTokensUsed, recordLlmTokens } from './storage';

const KEY = 'sk-secret-123';
const settings = { ...DEFAULT_LLM_SETTINGS, apiKey: KEY, model: 'some-model' };
const request = {
  settings,
  systemPrompt: 'system',
  userPrompt: 'user',
  jsonSchema: { type: 'object' },
};

const json = (body: unknown, status = 200, headers?: Record<string, string>) =>
  new Response(JSON.stringify(body), { status, headers });

const answer = (extra: Record<string, unknown> = {}, content?: unknown[]) =>
  json({
    status: 'completed',
    output: [
      { type: 'reasoning', summary: [] },
      { type: 'message', content: content ?? [{ type: 'output_text', text: '{"ok":true}' }] },
    ],
    usage: { input_tokens: 100, output_tokens: 20 },
    ...extra,
  });

const apiError = (status: number, message: string) => json({ error: { message } }, status);

/** A request that never answers and fails like fetch does when its signal aborts. */
const hang = (_url: string, init: RequestInit) =>
  new Promise<Response>((_, reject) =>
    init.signal!.addEventListener('abort', () => reject(new DOMException('', 'AbortError')))
  );

let fetchMock: ReturnType<typeof vi.fn>;

/** Settles the promise while running its retry waits and its timeout. */
async function settle<T>(promise: Promise<T>, ms = 10_000): Promise<T> {
  promise.catch(() => {});
  await vi.advanceTimersByTimeAsync(ms);
  return promise;
}

beforeEach(() => {
  resetMockChrome();
  vi.useFakeTimers();
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('generateObject', () => {
  it('asks the Responses API for the schema and not to store the response', async () => {
    fetchMock.mockResolvedValue(answer());
    await generateObject(request);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.openai.com/v1/responses');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe(`Bearer ${KEY}`);
    expect(JSON.parse(init.body)).toEqual({
      model: 'some-model',
      instructions: 'system',
      input: 'user',
      text: {
        format: {
          type: 'json_schema',
          name: 'extraction',
          strict: true,
          schema: { type: 'object' },
        },
      },
      store: false,
    });
  });

  it('returns the object and the tokens, and counts them', async () => {
    fetchMock.mockResolvedValue(answer());
    expect(await generateObject(request)).toEqual({
      result: { ok: true },
      usage: { inputTokens: 100, outputTokens: 20 },
    });
    expect(await getLlmTokensUsed()).toBe(120);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([
    ['refusal', answer({}, [{ type: 'refusal', refusal: 'I cannot' }]), /refused: I cannot/],
    [
      'incomplete',
      answer({ status: 'incomplete', incomplete_details: { reason: 'content_filter' } }),
      /incomplete: content_filter/,
    ],
    [
      'failed',
      answer({ status: 'failed', error: { message: 'model broke' } }),
      /failed: model broke/,
    ],
    ['not JSON', answer({}, [{ type: 'output_text', text: 'no' }]), /not JSON/],
    ['without text', answer({ output: [] }), /No content/],
  ])('rejects an answer that is %s, counts it and does not retry', async (_, response, error) => {
    fetchMock.mockResolvedValue(response);
    await expect(settle(generateObject(request))).rejects.toThrow(error);
    expect(await getLlmTokensUsed()).toBe(120);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('counts an answer that fails validation', async () => {
    fetchMock.mockResolvedValue(answer());
    const validate = (_: unknown): _ is never => false;
    await expect(settle(generateObject({ ...request, validate }))).rejects.toThrow('validation');
    expect(await getLlmTokensUsed()).toBe(120);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('counts nothing when an answer states no usage', async () => {
    fetchMock.mockResolvedValue(answer({ usage: undefined }));
    const { usage } = await generateObject(request);
    expect(usage).toEqual({ inputTokens: 0, outputTokens: 0 });
    expect(await getLlmTokensUsed()).toBe(0);
  });

  it.each([408, 409, 429, 500, 503])('sends a %i three times', async (status) => {
    fetchMock.mockImplementation(async () => apiError(status, 'slow down'));
    await expect(settle(generateObject(request))).rejects.toThrow(`${status}: slow down`);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('retries a network error', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValue(answer());
    await settle(generateObject(request));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each([400, 403, 404, 422])('sends a %i once and says what OpenAI said', async (status) => {
    fetchMock.mockImplementation(async () => apiError(status, 'The model does not exist'));
    await expect(settle(generateObject(request))).rejects.toThrow(
      `OpenAI API error ${status}: The model does not exist`
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('names the status when the error has no JSON body', async () => {
    fetchMock.mockResolvedValue(new Response('<html>', { status: 404 }));
    await expect(generateObject(request)).rejects.toThrow('OpenAI API error 404');
  });

  it.each([KEY, 'sk-secr*****-123', 'abcd*****wxyz'])(
    'leaves %s out of what OpenAI says about a bad key',
    async (echoed) => {
      fetchMock.mockResolvedValue(
        apiError(401, `Incorrect API key provided: ${echoed}. Check it.`)
      );
      await expect(generateObject(request)).rejects.toThrow(
        /^OpenAI API error 401: Incorrect API key provided: \*\*\* Check it\.$/
      );
    }
  );

  it('leaves the key out of what a failed answer says', async () => {
    fetchMock.mockResolvedValue(answer({ status: 'failed', error: { message: `Bad key ${KEY}` } }));
    await expect(generateObject(request)).rejects.toThrow(
      /^OpenAI request failed: Bad key \*\*\*$/
    );
  });

  it('leaves out a full key of any form', async () => {
    fetchMock.mockResolvedValue(apiError(400, 'Bad header plain-key here'));
    await expect(
      generateObject({ ...request, settings: { ...settings, apiKey: 'plain-key' } })
    ).rejects.toThrow('OpenAI API error 400: Bad header *** here');
  });

  it('says why else a key is turned down', async () => {
    fetchMock.mockResolvedValue(apiError(401, 'IP not authorized'));
    await expect(generateObject(request)).rejects.toThrow('401: IP not authorized');
  });

  it.each([
    ['failed', /^OpenAI request failed$/],
    ['incomplete', /^OpenAI answer incomplete$/],
  ])('names no reason for a %s answer that states none', async (status, error) => {
    fetchMock.mockResolvedValue(answer({ status }));
    await expect(generateObject(request)).rejects.toThrow(error);
  });

  it('waits as long as retry-after says', async () => {
    fetchMock
      .mockResolvedValueOnce(json({}, 429, { 'retry-after': '7' }))
      .mockResolvedValue(answer());
    const done = generateObject(request);
    await vi.advanceTimersByTimeAsync(6999);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await done;
  });

  it.each([undefined, 'Wed, 21 Oct 2026 07:28:00 GMT'])(
    'backs off when retry-after is %s',
    async (header) => {
      fetchMock
        .mockResolvedValueOnce(json({}, 429, header ? { 'retry-after': header } : undefined))
        .mockResolvedValue(answer());
      const done = generateObject(request);
      await vi.advanceTimersByTimeAsync(999);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      await done;
    }
  );

  it('aborts the request after 30 seconds', async () => {
    fetchMock.mockImplementation(hang);
    await expect(settle(generateObject(request), 30_000)).rejects.toThrow('Cloud LLM timeout');
    expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('times out during a retry wait too', async () => {
    fetchMock.mockImplementation(async () => json({}, 429, { 'retry-after': '60' }));
    await expect(settle(generateObject(request), 30_000)).rejects.toThrow('Cloud LLM timeout');
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(['before', 'during'])('passes on an abort by the caller %s the request', async (when) => {
    fetchMock.mockImplementation((url: string, init: RequestInit) =>
      init.signal!.aborted ? Promise.reject(init.signal!.reason) : hang(url, init)
    );
    const caller = new AbortController();
    const remove = vi.spyOn(caller.signal, 'removeEventListener');
    const reason = new Error('run deadline');
    if (when === 'before') caller.abort(reason);
    const done = generateObject({ ...request, signal: caller.signal });
    done.catch(() => {});
    if (when === 'during') caller.abort(reason);
    await expect(done).rejects.toBe(reason);
    expect(vi.getTimerCount()).toBe(0);
    if (when === 'during') expect(remove).toHaveBeenCalledWith('abort', expect.any(Function));
  });
});

describe('listModels', () => {
  it('returns the models of the key, newest first', async () => {
    fetchMock.mockResolvedValue(
      json({
        data: [
          { id: 'old', created: 1 },
          { id: 'new', created: 3 },
          { id: 'mid', created: 2 },
        ],
      })
    );
    expect(await listModels(KEY)).toEqual(['new', 'mid', 'old']);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.openai.com/v1/models');
    expect(init.headers.Authorization).toBe(`Bearer ${KEY}`);
    expect(await getLlmTokensUsed()).toBe(0);
  });
});

describe('token counter', () => {
  it('starts again in a new month', async () => {
    const december = new Date(2026, 11, 31);
    const january = new Date(2027, 0, 1);
    await recordLlmTokens(10, december);
    expect(await getLlmTokensUsed(january)).toBe(0);
    await recordLlmTokens(3, january);
    expect(await getLlmTokensUsed(january)).toBe(3);
  });
});

describe('answers that are paid for', () => {
  it('are not asked for again when the body is not JSON', async () => {
    fetchMock.mockResolvedValue(new Response('<html>', { status: 200 }));
    await expect(settle(generateObject(request))).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('are not asked for once the token limit is used up', async () => {
    await recordLlmTokens(500);
    const limited = { ...request, settings: { ...settings, monthlyTokenLimit: 500 } };
    await expect(generateObject(limited)).rejects.toThrow(
      'Monthly LLM limit of 500 tokens reached'
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
