import { useState } from 'preact/hooks';
import type { ComponentChildren, VNode } from 'preact';
import type { AcquisitionLayer, CheckLogEntry, ExtractionAttempt } from '../../shared/types';
import { MSG } from '../../shared/messages';
import { SOURCE_LABELS } from '../../shared/extraction-labels';
import { formatCheckLogError } from './logs-event';
import {
  ChevronDownIcon,
  ExternalLinkIcon,
  RefreshIcon,
} from '../../popup/components/shared/icons';

const LAYER_LABELS: Record<AcquisitionLayer, string> = {
  existing_tab: 'Open tab',
  network: 'via network',
  background_tab: 'Background tab',
};

type AttemptStatus = 'ok' | 'fail' | 'miss';
type SnippetKind = 'json' | 'meta' | 'text' | 'llm';

interface AttemptRow {
  id: string;
  label: string;
  status: AttemptStatus;
  ms: number | null;
  value: string | null;
  snippet: string | null;
  kind: SnippetKind;
  confidence: number | undefined;
  isWinner: boolean;
}

interface StatusMeta {
  label: string;
  color: string;
  bg: string;
  dot: string;
  glyph: string;
}

const STATUS_META: Record<AttemptStatus, StatusMeta> = {
  ok: {
    label: 'extracted',
    color: 'var(--green-strong)',
    bg: 'var(--green-bg)',
    dot: 'var(--green-strong)',
    glyph: '✓',
  },
  miss: {
    label: 'no data',
    color: 'var(--text-dim)',
    bg: 'var(--surface-raised)',
    dot: 'var(--text-dim)',
    glyph: '—',
  },
  fail: {
    label: 'failed',
    color: 'var(--hot-strong)',
    bg: 'var(--hot-bg)',
    dot: 'var(--hot-strong)',
    glyph: '✗',
  },
};

function attemptStatus(a: ExtractionAttempt): AttemptStatus {
  if (a.success) return 'ok';
  if (a.error) return 'fail';
  return 'miss';
}

function attemptKind(method: ExtractionAttempt['method']): SnippetKind {
  if (method === 'schema_jsonld' || method === 'platform_data') return 'json';
  if (method === 'open_graph' || method === 'microdata') return 'meta';
  if (method === 'llm') return 'llm';
  return 'text';
}

function attemptPriceLabel(a: ExtractionAttempt): string | null {
  if (!a.success || !a.price) return null;
  return a.currency ? `${a.price} ${a.currency}` : a.price;
}

function buildAttemptRows(entry: CheckLogEntry): AttemptRow[] {
  return entry.attempts.map((a, i) => ({
    id: `a-${i}`,
    label: SOURCE_LABELS[a.method],
    status: attemptStatus(a),
    ms: typeof a.durationMs === 'number' ? a.durationMs : null,
    value: attemptPriceLabel(a),
    snippet: a.rawData ?? a.error ?? null,
    kind: attemptKind(a.method),
    confidence: a.confidence,
    isWinner: a.success && a.method === entry.resultMethod,
  }));
}

function buildProfileToken(entry: CheckLogEntry): string | null {
  const tp = entry.technicalProfile;
  if (!tp) return null;
  const parts = [tp.platform, tp.framework].filter((p): p is string => !!p);
  if (tp.botProtection.length > 0) parts.push(`bot:${tp.botProtection.join(',')}`);
  return parts.join(' · ') || null;
}

const MAX_SNIPPET_LEN = 2048;

interface TokenRule {
  regex: RegExp;
  cls: string;
}

const TOKEN_RULES: Record<SnippetKind, TokenRule[]> = {
  json: [
    { regex: /"(?:[^"\\]|\\.)*"(?=\s*:)/g, cls: 'tok-key' },
    { regex: /"(?:[^"\\]|\\.)*"/g, cls: 'tok-str' },
    { regex: /-?\d+(?:\.\d+)?/g, cls: 'tok-num' },
    { regex: /\b(?:true|false|null)\b/g, cls: 'tok-kw' },
  ],
  meta: [
    { regex: /^[\w:-]+(?==)/gm, cls: 'tok-key' },
    { regex: /"[^"]*"/g, cls: 'tok-str' },
  ],
  llm: [
    { regex: /^[A-Z][a-z]+:/gm, cls: 'tok-kw' },
    { regex: /\{[^}]+\}/g, cls: 'tok-str' },
    { regex: /\b\d+\b/g, cls: 'tok-num' },
  ],
  text: [],
};

function highlight(text: string, kind: SnippetKind): (string | VNode)[] {
  if (!text) return [text];
  const truncated = text.length > MAX_SNIPPET_LEN ? text.slice(0, MAX_SNIPPET_LEN) : text;
  const rules = TOKEN_RULES[kind];
  if (rules.length === 0) {
    const out: (string | VNode)[] = [truncated];
    if (text.length > MAX_SNIPPET_LEN) out.push('\n…');
    return out;
  }

  type Match = { start: number; end: number; cls: string };
  const matches: Match[] = [];
  for (const { regex, cls } of rules) {
    for (const m of truncated.matchAll(regex)) {
      if (m.index == null) continue;
      matches.push({ start: m.index, end: m.index + m[0].length, cls });
    }
  }
  matches.sort((a, b) => a.start - b.start || b.end - a.end);

  const filtered: Match[] = [];
  let cursor = 0;
  for (const m of matches) {
    if (m.start < cursor) continue;
    filtered.push(m);
    cursor = m.end;
  }

  const out: (string | VNode)[] = [];
  let pos = 0;
  for (const m of filtered) {
    if (m.start > pos) out.push(truncated.slice(pos, m.start));
    out.push(<span class={m.cls}>{truncated.slice(m.start, m.end)}</span>);
    pos = m.end;
  }
  if (pos < truncated.length) out.push(truncated.slice(pos));
  if (text.length > MAX_SNIPPET_LEN) out.push('\n…');
  return out;
}

function Snippet({ text, kind }: { text: string | null; kind: SnippetKind }) {
  if (!text) return null;
  return (
    <pre class="ld-snippet">
      <code>{highlight(text, kind)}</code>
    </pre>
  );
}

function Fragment({ children }: { children: ComponentChildren }) {
  return <>{children}</>;
}

function DetailHeader({ entry, rows }: { entry: CheckLogEntry; rows: AttemptRow[] }) {
  const okCount = rows.filter((r) => r.status === 'ok').length;
  const total = rows.length;
  const profile = buildProfileToken(entry);
  const layers = entry.layersAttempted ?? [];

  return (
    <div class="ld-head">
      <div class="ld-head-row">
        {entry.httpStatus != null && (
          <div class="ld-head-metric">
            <span class="ld-head-k">HTTP</span>
            <span class={`ld-head-v tabular ${entry.httpStatus >= 400 ? 'is-err' : 'is-ok'}`}>
              {entry.httpStatus}
            </span>
          </div>
        )}
        {profile && (
          <div class="ld-head-metric">
            <span class="ld-head-k">Profile</span>
            <span class="ld-head-v ld-head-v-mono">{profile}</span>
          </div>
        )}
        {layers.length > 0 && (
          <div class="ld-head-metric">
            <span class="ld-head-k">Layers</span>
            <span class="ld-head-v">
              {layers.map((l, i) => (
                <Fragment key={`${l}-${i}`}>
                  {i > 0 && <span class="ld-head-arr">→</span>}
                  <span class="ld-head-chip">{LAYER_LABELS[l] ?? l}</span>
                </Fragment>
              ))}
            </span>
          </div>
        )}
        <div class="ld-head-spacer" />
        {total > 0 && (
          <div class="ld-head-tally tabular">
            <span class="ld-tally-num">{okCount}</span>
            <span class="ld-tally-slash">/</span>
            <span class="ld-tally-total">{total}</span>
            <span class="ld-tally-lbl">layers hit</span>
          </div>
        )}
      </div>
      {entry.error && (
        <div class="ld-err">
          <span class="ld-err-code">ERR</span>
          {formatCheckLogError(entry) ?? entry.error}
        </div>
      )}
    </div>
  );
}

interface LogDetailProps {
  entry: CheckLogEntry;
  productUrl?: string;
  onRecheck?: (productId: string) => void;
}

export function LogDetail({ entry, productUrl, onRecheck }: LogDetailProps) {
  const rows = buildAttemptRows(entry);
  const winner = rows.find((r) => r.isWinner) ?? null;
  const losers = rows.filter((r) => r !== winner);
  const [openId, setOpenId] = useState<string | null>(null);

  const handleRecheck = () => {
    if (onRecheck) {
      onRecheck(entry.productId);
      return;
    }
    chrome.runtime
      .sendMessage({ type: MSG.FORCE_CHECK_ONE, productId: entry.productId })
      .catch(() => {});
  };

  const handleOpenPage = () => {
    if (productUrl) chrome.tabs.create({ url: productUrl });
  };

  return (
    <div class="ld-root" onClick={(e) => e.stopPropagation()}>
      <div class="ld-pipeline">
        <DetailHeader entry={entry} rows={rows} />

        {rows.length > 0 && (
          <div class="ld-pipe-rail">
            {rows.map((r, i) => {
              const meta = STATUS_META[r.status];
              return (
                <Fragment key={r.id}>
                  {i > 0 && <span class="ld-pipe-link" />}
                  <button
                    type="button"
                    class={`ld-pipe-node ld-pipe-${r.status}${r.isWinner ? ' is-winner' : ''}`}
                    onClick={() => setOpenId(openId === r.id ? null : r.id)}
                  >
                    <span class="ld-pipe-glyph" style={`background:${meta.bg};color:${meta.color}`}>
                      {meta.glyph}
                    </span>
                    <span class="ld-pipe-body">
                      <span class="ld-pipe-label">{r.label}</span>
                      <span class="ld-pipe-meta tabular">
                        {r.ms != null ? `${r.ms}ms` : '—'}
                        {r.value ? ` · ${r.value}` : ''}
                      </span>
                    </span>
                    {r.isWinner && <span class="ld-pipe-flag">used</span>}
                  </button>
                </Fragment>
              );
            })}
          </div>
        )}

        {winner && (
          <div class="ld-winner">
            <div class="ld-winner-head">
              <div class="ld-winner-badge">Winning source</div>
              <div class="ld-winner-layer">{winner.label}</div>
              <div class="ld-winner-spacer" />
              {winner.confidence != null && (
                <div
                  class="ld-confidence"
                  title={`Confidence ${Math.round(winner.confidence * 100)}%`}
                >
                  <span class="ld-confidence-bar">
                    <span class="ld-confidence-fill" style={`width:${winner.confidence * 100}%`} />
                  </span>
                  <span class="ld-confidence-num tabular">
                    {Math.round(winner.confidence * 100)}%
                  </span>
                </div>
              )}
              {winner.value && <div class="ld-winner-price tabular">{winner.value}</div>}
            </div>
            {winner.snippet && <Snippet text={winner.snippet} kind={winner.kind} />}
          </div>
        )}

        {losers.length > 0 && (
          <div class="ld-losers">
            <div class="ld-losers-head">
              <span class="ld-losers-title">Other attempts</span>
              <span class="ld-losers-count tabular">{losers.length}</span>
            </div>
            {losers.map((r) => {
              const meta = STATUS_META[r.status];
              const isOpen = openId === r.id;
              return (
                <div key={r.id} class={`ld-loser ld-loser-${r.status}${isOpen ? ' open' : ''}`}>
                  <button
                    type="button"
                    class="ld-loser-row"
                    onClick={() => setOpenId(isOpen ? null : r.id)}
                  >
                    <span class="ld-loser-dot" style={`background:${meta.dot}`} />
                    <span class="ld-loser-label">{r.label}</span>
                    <span class="ld-loser-status" style={`color:${meta.color}`}>
                      {meta.label}
                    </span>
                    <span class="ld-loser-ms tabular">{r.ms != null ? `${r.ms}ms` : '—'}</span>
                    <span class="ld-loser-val tabular">{r.value || '—'}</span>
                    <ChevronDownIcon size={11} class="log-expand-caret" />
                  </button>
                  {isOpen && r.snippet && (
                    <div class="ld-loser-body">
                      <Snippet text={r.snippet} kind={r.kind} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {entry.htmlSnippet && (
          <div class="ld-losers">
            <div class="ld-losers-head">
              <span class="ld-losers-title">Response HTML</span>
            </div>
            <Snippet text={entry.htmlSnippet} kind="text" />
          </div>
        )}
      </div>

      <div class="ld-foot">
        <button type="button" class="ld-foot-btn" onClick={handleRecheck}>
          <RefreshIcon size={11} spinning={false} />
          Re-run check
        </button>
        {productUrl && (
          <button type="button" class="ld-foot-btn" onClick={handleOpenPage}>
            <ExternalLinkIcon size={11} />
            Open product page
          </button>
        )}
      </div>
    </div>
  );
}

export const __testing = { highlight, MAX_SNIPPET_LEN };
