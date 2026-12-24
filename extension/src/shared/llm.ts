import { getLlmTokensUsed, recordLlmTokens } from './storage';
import type { LlmSettings } from './types';

export interface LlmObjectRequest<T> {
  settings: LlmSettings;
  systemPrompt: string;
  userPrompt: string;
  jsonSchema: Record<string, unknown>;
  validate?: (data: unknown) => data is T;
  signal?: AbortSignal;
}

export interface LlmObjectResponse<T> {
  result: T;
  usage: { inputTokens: number; outputTokens: number };
}

/** The fields read from a response of the Responses API. */
interface ResponsesAnswer {
  status?: string;
  error?: { message: string } | null;
  incomplete_details?: { reason?: string } | null;
  output?: Array<{
    type: string;
    content?: Array<{ type: string; text?: string; refusal?: string }>;
  }>;
  usage?: { input_tokens: number; output_tokens: number };
}

const API_ORIGIN = 'https://api.openai.com';
const MAX_RETRIES = 2;
// Wall-clock cap on one call with its retries. On Chrome's network path the caller's signal stops
// at the offscreen sendMessage boundary, and a hung call would wedge the check-run lock.
const TIMEOUT_MS = 30_000;

/**
 * Without this permission CORS applies, and OpenAI sends no CORS header when it turns a key down:
 * the user would see only "Failed to fetch". Call it straight from a click.
 */
export async function requestApiAccess(): Promise<void> {
  await chrome.permissions.request({ origins: [`${API_ORIGIN}/*`] }).catch(() => {});
}

export async function generateObject<T>(
  request: LlmObjectRequest<T>
): Promise<LlmObjectResponse<T>> {
  const { apiKey, model, monthlyTokenLimit: limit } = request.settings;
  if (limit && (await getLlmTokensUsed()) >= limit) {
    throw new Error(`Monthly LLM limit of ${limit} tokens reached`);
  }

  const answer = (await callApi(
    '/responses',
    apiKey,
    {
      model,
      instructions: request.systemPrompt,
      input: request.userPrompt,
      text: {
        format: {
          type: 'json_schema',
          name: 'extraction',
          strict: true,
          schema: request.jsonSchema,
        },
      },
      store: false,
    },
    request.signal
  )) as ResponsesAnswer;

  // Before the checks below: a rejected answer is paid for too.
  const usage = {
    inputTokens: answer.usage?.input_tokens ?? 0,
    outputTokens: answer.usage?.output_tokens ?? 0,
  };
  await recordLlmTokens(usage.inputTokens + usage.outputTokens);

  if (answer.status === 'failed') {
    throw new Error(`OpenAI request failed${detail(answer.error?.message, apiKey)}`);
  }
  if (answer.status === 'incomplete') {
    throw new Error(`OpenAI answer incomplete${detail(answer.incomplete_details?.reason, apiKey)}`);
  }
  const content = (answer.output ?? [])
    .filter((item) => item.type === 'message')
    .flatMap((item) => item.content ?? []);
  const refusal = content.find((part) => part.type === 'refusal');
  if (refusal) throw new Error(`OpenAI refused${detail(refusal.refusal, apiKey)}`);
  const text = content
    .filter((part) => part.type === 'output_text')
    .map((part) => part.text)
    .join('');
  if (!text) throw new Error('No content in OpenAI response');

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('OpenAI answer is not JSON');
  }
  if (request.validate && !request.validate(parsed)) {
    throw new Error('Response failed validation');
  }
  return { result: parsed as T, usage };
}

/** The IDs of the models the key can use, newest first. */
export async function listModels(apiKey: string): Promise<string[]> {
  const { data } = (await callApi('/models', apiKey)) as {
    data: Array<{ id: string; created: number }>;
  };
  return data.sort((a, b) => b.created - a.created).map((model) => model.id);
}

/** POSTs when there is a body. Rejects with the caller's abort reason or a timeout. */
async function callApi(
  path: string,
  apiKey: string,
  body?: unknown,
  signal?: AbortSignal
): Promise<unknown> {
  // One signal for the caller and the timeout: AbortSignal.any needs Safari 17.4.
  const abort = new AbortController();
  const onCallerAbort = () => abort.abort(signal?.reason);
  if (signal?.aborted) onCallerAbort();
  signal?.addEventListener('abort', onCallerAbort, { once: true });
  const timer = setTimeout(() => abort.abort(new Error('Cloud LLM timeout')), TIMEOUT_MS);
  try {
    return await fetchWithRetries(
      `${API_ORIGIN}/v1${path}`,
      {
        method: body ? 'POST' : 'GET',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: body ? JSON.stringify(body) : undefined,
      },
      apiKey,
      abort.signal
    );
  } catch (e) {
    throw abort.signal.aborted ? abort.signal.reason : e;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onCallerAbort);
  }
}

async function fetchWithRetries(
  url: string,
  init: RequestInit,
  apiKey: string,
  signal: AbortSignal
): Promise<unknown> {
  for (let attempt = 0; ; attempt++) {
    const backoff = 2 ** attempt;
    let response: Response;
    try {
      response = await fetch(url, { ...init, signal });
    } catch (e) {
      if (signal.aborted || attempt >= MAX_RETRIES) throw e;
      await sleep(backoff * 1000, signal);
      continue;
    }

    // An answer is paid for, so a broken one is not asked for again.
    if (response.ok) return response.json();
    const { status } = response;
    const retriable = status === 408 || status === 409 || status === 429 || status >= 500;
    if (!retriable || attempt >= MAX_RETRIES) throw await httpError(response, apiKey);
    // NaN or 0 when the header is missing, hidden by CORS or a date.
    const retryAfter = Number(response.headers.get('retry-after'));
    await sleep((retryAfter || backoff) * 1000, signal);
  }
}

async function httpError(response: Response, apiKey: string): Promise<Error> {
  const body = (await response.json().catch(() => null)) as {
    error?: { message?: string };
  } | null;
  return new Error(`OpenAI API error ${response.status}${detail(body?.error?.message, apiKey)}`);
}

/** OpenAI may repeat the key, whole or masked. */
function detail(text: string | undefined, apiKey: string): string {
  if (!text) return '';
  return `: ${text.replaceAll(apiKey, '***').replace(/\S*(?:sk-|\*{3})\S*/g, '***')}`;
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason);
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}
