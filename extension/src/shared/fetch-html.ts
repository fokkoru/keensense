export const DEFAULT_FETCH_TIMEOUT_MS = 20_000;

export interface FetchHtmlResult {
  html: string;
  status: number;
  headers: Record<string, string>;
}

/**
 * Fetch a page and read its body atomically under a single timeout (default 20s),
 * optionally also bounded by an external (run-deadline) signal. Combines the two
 * signals via a manual AbortController so it works on Safari 17.0–17.3, which lack
 * AbortSignal.any(). The body read shares the same signal, so a stalled response
 * can never hold the request open past the timeout.
 */
export async function fetchHtml(
  url: string,
  init: RequestInit = {},
  timeoutMs: number = DEFAULT_FETCH_TIMEOUT_MS,
  externalSignal?: AbortSignal
): Promise<FetchHtmlResult> {
  const controller = new AbortController();
  const onExternalAbort = () => controller.abort(externalSignal?.reason);
  const timer = setTimeout(
    () => controller.abort(new DOMException('Fetch timeout', 'TimeoutError')),
    timeoutMs
  );
  if (externalSignal) {
    if (externalSignal.aborted) controller.abort(externalSignal.reason);
    else externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }
  try {
    const resp = await fetch(url, { ...init, signal: controller.signal });
    const html = await resp.text(); // covered by the same signal
    const headers: Record<string, string> = {};
    resp.headers.forEach((v, k) => (headers[k.toLowerCase()] = v));
    return { html, status: resp.status, headers };
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}
