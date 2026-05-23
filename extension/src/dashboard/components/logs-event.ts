import type { CheckLogEntry, CheckLogError, ExtractionMethod } from '../../shared/types';
import { findPlatform } from '../../shared/platforms';

export type LogEventKind = 'drop' | 'rise' | 'check' | 'tier' | 'alert';

export interface LogEvent {
  kind: LogEventKind;
  ok: boolean;
  priorPrice: number | null;
  newPrice: number | null;
  pct: number | null;
  priorTier: EntryTier | null;
  newTier: EntryTier | null;
  note: string | null;
}

export interface EntryTier {
  level: 1 | 2 | 3;
}

const METHOD_TIER: Partial<Record<ExtractionMethod, 1 | 2 | 3>> = {
  platform_data: 1,
  schema_jsonld: 2,
  open_graph: 2,
  microdata: 2,
  dom_selector: 3,
  recipe: 3,
};

function hasStructuredPriceData(platformId: string | null | undefined): boolean {
  if (!platformId) return false;
  const platform = findPlatform(platformId);
  if (!platform) return false;
  return platform.siteCharacteristics?.hasStructuredPriceData !== false;
}

export function deriveEntryTier(entry: CheckLogEntry): EntryTier | null {
  const method = entry.resultMethod;
  if (!method) return null;
  const base = METHOD_TIER[method];
  if (base == null) return null;
  const platform = entry.technicalProfile?.platform ?? null;
  if (base === 2 && hasStructuredPriceData(platform)) {
    return { level: 1 };
  }
  return { level: base };
}

/**
 * Classify a log entry into an event kind relative to its prior entry for the same product.
 * Ordered fallthrough — first match wins:
 *   drop  → prior and new prices exist and new < prior * 0.995
 *   rise  → prior and new prices exist and new > prior * 1.005
 *   tier  → both entries resolve to a tier and the levels differ
 *   check → default; ok reflects whether the entry is a successful check
 *
 * `prior` MUST be the nearest older entry for the same product. Logs are loaded newest-first,
 * so callers group by productId, sort ascending by timestamp, and pass entries[i-1] as prior.
 */
function deriveNote(entry: CheckLogEntry): string | null {
  const attempts = entry.attempts;
  if (!attempts || attempts.length < 2) return null;
  if (entry.resultPrice == null) return null;
  const failedBeforeSuccess = attempts.findIndex((a) => a.success);
  if (failedBeforeSuccess > 0) {
    return `Fallback used after ${failedBeforeSuccess} failed attempt${failedBeforeSuccess === 1 ? '' : 's'}`;
  }
  return null;
}

export function inferEventType(entry: CheckLogEntry, prior: CheckLogEntry | null): LogEvent {
  const priorPrice = prior?.resultPrice ?? null;
  const newPrice = entry.resultPrice ?? null;
  const note = deriveNote(entry);

  if (priorPrice != null && newPrice != null) {
    if (newPrice < priorPrice * 0.995) {
      const pct = ((priorPrice - newPrice) / priorPrice) * 100;
      return {
        kind: 'drop',
        ok: true,
        priorPrice,
        newPrice,
        pct,
        priorTier: prior ? deriveEntryTier(prior) : null,
        newTier: deriveEntryTier(entry),
        note,
      };
    }
    if (newPrice > priorPrice * 1.005) {
      const pct = ((newPrice - priorPrice) / priorPrice) * 100;
      return {
        kind: 'rise',
        ok: true,
        priorPrice,
        newPrice,
        pct,
        priorTier: prior ? deriveEntryTier(prior) : null,
        newTier: deriveEntryTier(entry),
        note,
      };
    }
  }

  if (prior) {
    const a = deriveEntryTier(prior);
    const b = deriveEntryTier(entry);
    if (a && b && a.level !== b.level) {
      return {
        kind: 'tier',
        ok: true,
        priorPrice,
        newPrice,
        pct: null,
        priorTier: a,
        newTier: b,
        note,
      };
    }
  }

  const ok =
    entry.checkStatus === 'completed' || (entry.checkStatus == null && entry.resultPrice != null);

  return {
    kind: 'check',
    ok,
    priorPrice,
    newPrice,
    pct: null,
    priorTier: prior ? deriveEntryTier(prior) : null,
    newTier: deriveEntryTier(entry),
    note,
  };
}

export interface EventMeta {
  label: string;
  color: string;
  bg: string;
}

const ERROR_LABELS: Record<CheckLogError, string> = {
  no_price_found: 'No price found on the page',
  captcha_blocked: 'Site challenged the request — switching to tab-based check',
  fetch_failed: 'Could not load the page',
  all_layers_exhausted: 'All check methods failed',
  http_404: 'Product page is no longer available',
  http_410: 'Product page is no longer available',
  permission_required: 'No access to this site — grant permission to resume checks',
};

export function formatCheckLogError(entry: CheckLogEntry): string | null {
  if (!entry.error) return null;
  return ERROR_LABELS[entry.error] ?? entry.errorDetail ?? null;
}

export const EVENT_META: Record<LogEventKind, EventMeta> = {
  drop: { label: 'Price drop', color: 'var(--green-strong)', bg: 'var(--green-bg)' },
  rise: { label: 'Price rise', color: 'var(--hot-strong)', bg: 'var(--hot-bg)' },
  check: { label: 'Check', color: 'var(--text-dim)', bg: 'var(--surface-raised)' },
  tier: { label: 'Tier change', color: 'var(--accent)', bg: 'var(--accent-bg)' },
  alert: { label: 'Alert', color: 'var(--hot)', bg: 'var(--hot-bg)' },
};
