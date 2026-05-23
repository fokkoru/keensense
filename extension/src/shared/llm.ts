export interface LlmObjectRequest {
  apiKey: string;
  model: string;
  systemPrompt: string;
  userPrompt: string;
  jsonSchema: Record<string, unknown>;
  maxTokens?: number;
  signal?: AbortSignal;
}

export interface LlmObjectResponse<T> {
  result: T;
  usage: { inputTokens: number; outputTokens: number };
}

export class ApiKeyError extends Error {
  constructor() {
    super('Invalid API key');
  }
}

export class LlmRateLimitError extends Error {
  constructor(public retryAfter: number) {
    super(`Rate limited, retry after ${retryAfter}s`);
  }
}

const MAX_RETRIES = 2;

export async function generateObject<T>(
  request: LlmObjectRequest & { validate?: (data: unknown) => data is T }
): Promise<LlmObjectResponse<T>> {
  const body = {
    model: request.model,
    messages: [
      { role: 'system', content: request.systemPrompt },
      { role: 'user', content: request.userPrompt },
    ],
    response_format: {
      type: 'json_schema',
      json_schema: {
        name: 'extraction',
        strict: true,
        schema: request.jsonSchema,
      },
    },
    max_tokens: request.maxTokens ?? 2048,
  };

  let lastError: Error | null = null;

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      const resp = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${request.apiKey}`,
        },
        body: JSON.stringify(body),
        signal: request.signal,
      });

      if (resp.status === 401) {
        throw new ApiKeyError();
      }

      if (resp.status === 429) {
        const retryAfter = parseInt(resp.headers.get('retry-after') ?? '5', 10);
        if (attempt < MAX_RETRIES) {
          await sleep(retryAfter * 1000, request.signal);
          continue;
        }
        throw new LlmRateLimitError(retryAfter);
      }

      if (resp.status >= 500 && attempt < MAX_RETRIES) {
        await sleep(Math.pow(2, attempt) * 1000, request.signal);
        continue;
      }

      if (!resp.ok) {
        const text = await resp.text().catch(() => '');
        throw new Error(`OpenAI API error ${resp.status}: ${text.slice(0, 200)}`);
      }

      const json = await resp.json();
      const content = json.choices?.[0]?.message?.content;
      if (!content) {
        throw new Error('No content in OpenAI response');
      }

      const parsed: unknown = JSON.parse(content);
      if (request.validate && !request.validate(parsed)) {
        throw new Error('Response failed validation');
      }
      const result = parsed as T;
      const usage = json.usage ?? {};

      return {
        result,
        usage: {
          inputTokens: usage.prompt_tokens ?? 0,
          outputTokens: usage.completion_tokens ?? 0,
        },
      };
    } catch (e: unknown) {
      if (e instanceof ApiKeyError || e instanceof LlmRateLimitError) throw e;
      if (request.signal?.aborted) throw e;
      lastError = e instanceof Error ? e : new Error(String(e));
      if (attempt < MAX_RETRIES) {
        await sleep(Math.pow(2, attempt) * 1000, request.signal);
        continue;
      }
    }
  }

  throw lastError ?? new Error('LLM request failed');
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason);
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}
