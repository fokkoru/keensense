const htmlCache = new Map<string, { html: string; timestamp: number }>();
const HTML_CACHE_TTL_MS = 60_000;

export function cacheHtml(url: string, html: string): void {
  htmlCache.set(url, { html, timestamp: Date.now() });
}

export function getCachedHtml(url: string): string | null {
  const entry = htmlCache.get(url);
  if (!entry || Date.now() - entry.timestamp > HTML_CACHE_TTL_MS) {
    htmlCache.delete(url);
    return null;
  }
  return entry.html;
}
