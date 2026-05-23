import { useMemo, useState } from 'preact/hooks';
import type { CheckLogEntry, ProductList, StoreProfile, TrackedProduct } from '../../shared/types';
import { extractDomain, formatPrice } from '../../shared/price';
import { useCatalogSnapshot } from '../../shared/use-catalog-snapshot';
import { useCheckLogs } from '../hooks/use-check-logs';
import { LogDetail } from './LogDetail';
import {
  ChevronDownIcon,
  DownArrow,
  FilterIcon,
  LogsIcon,
} from '../../popup/components/shared/icons';
import {
  navigateHash,
  type LogsFilter,
  type LogEventTypeFilter,
  type LogRangeFilter,
  logsFilterToParams,
} from '../tabs';
import { EVENT_META, formatCheckLogError, inferEventType, type LogEvent } from './logs-event';

interface LogsPanelProps {
  initialFilter: LogsFilter;
}

type GroupKey = 'today' | 'yesterday' | 'week';

interface GroupedEvent {
  entry: CheckLogEntry;
  event: LogEvent;
  group: GroupKey;
}

function startOfDay(ts: number): number {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function bucketGroup(ts: number, todayStart: number, yesterdayStart: number): GroupKey | null {
  if (ts >= todayStart) return 'today';
  if (ts >= yesterdayStart) return 'yesterday';
  if (ts >= todayStart - 7 * 86_400_000) return 'week';
  return null;
}

function formatHm(ts: number): string {
  return new Date(ts).toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatMonthDay(ts: number): string {
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function groupDateRange(rows: GroupedEvent[]): string | null {
  if (rows.length === 0) return null;
  let min = rows[0].entry.timestamp;
  let max = rows[0].entry.timestamp;
  for (const r of rows) {
    if (r.entry.timestamp < min) min = r.entry.timestamp;
    if (r.entry.timestamp > max) max = r.entry.timestamp;
  }
  const minStr = formatMonthDay(min);
  const maxStr = formatMonthDay(max);
  return minStr === maxStr ? minStr : `${minStr} – ${maxStr}`;
}

function formatLatency(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function storeColor(host: string): string {
  let hash = 0;
  for (let i = 0; i < host.length; i++) hash = (hash * 31 + host.charCodeAt(i)) | 0;
  const hue = ((hash % 360) + 360) % 360;
  return `hsl(${hue}, 62%, 48%)`;
}

export function LogsPanel({ initialFilter }: LogsPanelProps) {
  const logs = useCheckLogs();
  const { snapshot } = useCatalogSnapshot();
  const products = snapshot?.products ?? [];
  const productLists = snapshot?.productLists ?? [];
  const storeProfiles: Record<string, StoreProfile> = snapshot?.storeProfiles ?? {};

  const [openFilter, setOpenFilter] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const filter = initialFilter;

  function setFilter(next: LogsFilter) {
    navigateHash('logs', logsFilterToParams(next), true);
  }

  function patchFilter(patch: Partial<LogsFilter>) {
    setFilter({ ...filter, ...patch });
  }

  function clearFilters() {
    navigateHash('logs', undefined, true);
  }

  const productsById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  const listsByProductId = useMemo(() => {
    const map = new Map<string, ProductList[]>();
    for (const list of productLists) {
      for (const pid of list.productIds) {
        const arr = map.get(pid) ?? [];
        arr.push(list);
        map.set(pid, arr);
      }
    }
    return map;
  }, [productLists]);

  const hostsInLogs = useMemo(() => {
    const set = new Set<string>();
    for (const log of logs) {
      const p = productsById.get(log.productId);
      if (p) set.add(extractDomain(p.url));
    }
    return set;
  }, [logs, productsById]);

  // Build LogEvent for each entry: group by product, sort ascending, pair with prior
  const eventById = useMemo(() => {
    const map = new Map<string, LogEvent>();
    const byProduct = new Map<string, CheckLogEntry[]>();
    for (const log of logs) {
      const arr = byProduct.get(log.productId) ?? [];
      arr.push(log);
      byProduct.set(log.productId, arr);
    }
    for (const arr of byProduct.values()) {
      arr.sort((a, b) => a.timestamp - b.timestamp);
      for (let i = 0; i < arr.length; i++) {
        const prior = i > 0 ? arr[i - 1] : null;
        map.set(arr[i].id, inferEventType(arr[i], prior));
      }
    }
    return map;
  }, [logs]);

  const todayStart = startOfDay(Date.now());
  const yesterdayStart = todayStart - 86_400_000;

  // Build the base dataset: logs newest-first with event + group computed
  const base: GroupedEvent[] = useMemo(() => {
    const out: GroupedEvent[] = [];
    for (const entry of logs) {
      const group = bucketGroup(entry.timestamp, todayStart, yesterdayStart);
      if (!group) continue;
      const event = eventById.get(entry.id);
      if (!event) continue;
      out.push({ entry, event, group });
    }
    return out;
  }, [logs, eventById, todayStart, yesterdayStart]);

  // Stats are computed from the range-filtered set (no type filter, no other filters)
  const statsSource = useMemo(() => {
    if (!filter.range) return base;
    return base.filter((r) => r.group === filter.range);
  }, [base, filter.range]);

  const counts = useMemo(() => {
    const map: Record<string, number> = { drop: 0, rise: 0, check: 0, tier: 0, alert: 0 };
    for (const r of statsSource) map[r.event.kind]++;
    return map;
  }, [statsSource]);

  const avgLatency = useMemo(() => {
    let n = 0;
    let sum = 0;
    for (const r of statsSource) {
      if (typeof r.entry.durationMs === 'number') {
        sum += r.entry.durationMs;
        n++;
      }
    }
    return n === 0 ? null : Math.round(sum / n);
  }, [statsSource]);

  const checksOkPct = useMemo(() => {
    const checks = statsSource.filter((r) => r.event.kind === 'check');
    if (checks.length === 0) return null;
    const ok = checks.filter((r) => r.event.ok).length;
    return Math.round((ok / checks.length) * 100);
  }, [statsSource]);

  // Apply filters
  const filtered = useMemo(() => {
    return base.filter((r) => {
      if (filter.range && r.group !== filter.range) return false;
      if (filter.type && r.event.kind !== filter.type) return false;
      if (filter.productId && r.entry.productId !== filter.productId) return false;
      if (filter.host) {
        const product = productsById.get(r.entry.productId);
        if (!product || extractDomain(product.url) !== filter.host) return false;
      }
      if (filter.list) {
        const lists = listsByProductId.get(r.entry.productId) ?? [];
        if (!lists.some((l) => l.id === filter.list)) return false;
      }
      return true;
    });
  }, [base, filter, productsById, listsByProductId]);

  const grouped = useMemo(() => {
    const groups: Record<GroupKey, GroupedEvent[]> = { today: [], yesterday: [], week: [] };
    for (const r of filtered) groups[r.group].push(r);
    return groups;
  }, [filtered]);

  const activeProduct = filter.productId ? productsById.get(filter.productId) : null;
  const activeStore = filter.host ? (storeProfiles[filter.host] ?? null) : null;
  const activeFilterCount = Object.values(filter).filter((v) => v != null).length;

  const hostOptions = useMemo(() => {
    return Array.from(hostsInLogs)
      .sort()
      .map((host) => ({ val: host, label: storeProfiles[host]?.name ?? host }));
  }, [hostsInLogs, storeProfiles]);

  const productOptions = useMemo(() => {
    return products
      .filter((p) => logs.some((log) => log.productId === p.id))
      .map((p) => ({
        val: p.id,
        label: p.title.length > 40 ? p.title.slice(0, 40) + '…' : p.title,
      }));
  }, [products, logs]);

  const listOptions = useMemo(
    () => productLists.map((l) => ({ val: l.id, label: l.name, color: l.color })),
    [productLists]
  );

  const groupDefs: { key: GroupKey; label: string }[] = [
    { key: 'today', label: 'Today' },
    { key: 'yesterday', label: 'Yesterday' },
    { key: 'week', label: 'Last 7 days' },
  ];

  return (
    <div class="logs-view">
      <div class="logs-stats">
        <div class="logs-stat">
          <div class="logs-stat-num">{statsSource.length}</div>
          <div class="logs-stat-label">events</div>
        </div>
        <div class="logs-stat">
          <div class="logs-stat-num">
            <span style="color: var(--green-strong)">{counts.drop}</span>
            <span class="logs-stat-sep">/</span>
            <span style="color: var(--hot-strong)">{counts.rise}</span>
          </div>
          <div class="logs-stat-label">drops / rises</div>
        </div>
        <div class="logs-stat">
          <div class="logs-stat-num">
            {counts.check}
            {checksOkPct != null && (
              <span style="font-size: 12px; color: var(--green-strong); font-weight: 500; margin-left: 6px;">
                {checksOkPct}% ok
              </span>
            )}
          </div>
          <div class="logs-stat-label">checks</div>
        </div>
        <div class="logs-stat">
          <div class="logs-stat-num">{counts.alert}</div>
          <div class="logs-stat-label">alerts sent</div>
        </div>
        <div class="logs-stat">
          <div class="logs-stat-num">
            {avgLatency == null ? '—' : avgLatency}
            {avgLatency != null && (
              <span style="font-size: 13px; color: var(--text-dim); font-weight: 500;">ms</span>
            )}
          </div>
          <div class="logs-stat-label">avg latency</div>
        </div>
      </div>

      <div class="logs-filterbar">
        <div class="logs-filter-label">
          <FilterIcon size={12} strokeWidth={2.5} />
          Filter
        </div>
        <FilterMenu
          id="type"
          label="Event"
          value={filter.type}
          displayValue={
            filter.type ? EVENT_META[filter.type as LogEventTypeFilter].label : undefined
          }
          open={openFilter === 'type'}
          onToggleOpen={() => setOpenFilter(openFilter === 'type' ? null : 'type')}
          options={[
            { val: null, label: 'All events', count: base.length },
            { val: 'drop', label: 'Price drops', count: counts.drop, color: 'var(--green-strong)' },
            { val: 'rise', label: 'Price rises', count: counts.rise, color: 'var(--hot-strong)' },
            { val: 'check', label: 'Checks', count: counts.check, color: 'var(--text-dim)' },
            { val: 'tier', label: 'Tier changes', count: counts.tier, color: 'var(--accent)' },
            { val: 'alert', label: 'Alerts', count: counts.alert, color: 'var(--hot)' },
          ]}
          onPick={(v) => {
            patchFilter({ type: v as LogEventTypeFilter | null });
            setOpenFilter(null);
          }}
        />
        <FilterMenu
          id="host"
          label="Store"
          value={filter.host}
          displayValue={activeStore?.name ?? filter.host ?? undefined}
          open={openFilter === 'host'}
          onToggleOpen={() => setOpenFilter(openFilter === 'host' ? null : 'host')}
          options={[{ val: null, label: 'All stores' }, ...hostOptions]}
          onPick={(v) => {
            patchFilter({ host: v as string | null });
            setOpenFilter(null);
          }}
        />
        <FilterMenu
          id="product"
          label="Product"
          value={filter.productId}
          displayValue={
            activeProduct
              ? activeProduct.title.length > 28
                ? activeProduct.title.slice(0, 28) + '…'
                : activeProduct.title
              : undefined
          }
          open={openFilter === 'product'}
          onToggleOpen={() => setOpenFilter(openFilter === 'product' ? null : 'product')}
          options={[{ val: null, label: 'All products' }, ...productOptions]}
          onPick={(v) => {
            patchFilter({ productId: v as string | null });
            setOpenFilter(null);
          }}
        />
        <FilterMenu
          id="list"
          label="List"
          value={filter.list}
          displayValue={productLists.find((l) => l.id === filter.list)?.name ?? undefined}
          open={openFilter === 'list'}
          onToggleOpen={() => setOpenFilter(openFilter === 'list' ? null : 'list')}
          options={[{ val: null, label: 'All lists' }, ...listOptions]}
          onPick={(v) => {
            patchFilter({ list: v as string | null });
            setOpenFilter(null);
          }}
        />
        <FilterMenu
          id="range"
          label="Range"
          value={filter.range}
          displayValue={
            filter.range === 'today'
              ? 'Today'
              : filter.range === 'yesterday'
                ? 'Yesterday'
                : undefined
          }
          open={openFilter === 'range'}
          onToggleOpen={() => setOpenFilter(openFilter === 'range' ? null : 'range')}
          options={[
            { val: null, label: 'Last 7 days' },
            { val: 'today', label: 'Today' },
            { val: 'yesterday', label: 'Yesterday' },
          ]}
          onPick={(v) => {
            patchFilter({ range: v as LogRangeFilter | null });
            setOpenFilter(null);
          }}
        />
        <div class="logs-filter-spacer" />
        {activeFilterCount > 0 && (
          <button class="logs-clear" onClick={clearFilters}>
            Clear {activeFilterCount}
          </button>
        )}
      </div>

      {(activeProduct || (activeStore && !activeProduct)) && (
        <div class="logs-context">
          <div class="logs-context-card">
            <span class="logs-context-badge">Viewing logs for</span>
            <div class="logs-context-body">
              {activeProduct ? (
                <>
                  <div
                    class="logs-context-thumb"
                    style={`background: ${storeColor(extractDomain(activeProduct.url))}`}
                  >
                    {extractDomain(activeProduct.url).slice(0, 3).toUpperCase()}
                  </div>
                  <div style="min-width: 0; flex: 1;">
                    <div class="logs-context-title">{activeProduct.title}</div>
                    <div class="logs-context-sub">
                      <span>{extractDomain(activeProduct.url)}</span>
                      <span>·</span>
                      <span>{filtered.length} events</span>
                    </div>
                  </div>
                  <button
                    class="btn btn-ghost"
                    style="font-size: 11px;"
                    onClick={() => patchFilter({ productId: null })}
                  >
                    Remove filter
                  </button>
                </>
              ) : activeStore ? (
                <>
                  <div
                    class="logs-context-thumb"
                    style={`background: ${storeColor(activeStore.domain)}`}
                  >
                    {activeStore.domain.slice(0, 3).toUpperCase()}
                  </div>
                  <div style="min-width: 0; flex: 1;">
                    <div class="logs-context-title">{activeStore.name ?? activeStore.domain}</div>
                    <div class="logs-context-sub">
                      <span>{activeStore.domain}</span>
                      <span>·</span>
                      <span>{filtered.length} events</span>
                    </div>
                  </div>
                  <button
                    class="btn btn-ghost"
                    style="font-size: 11px;"
                    onClick={() => patchFilter({ host: null })}
                  >
                    Remove filter
                  </button>
                </>
              ) : null}
            </div>
          </div>
        </div>
      )}

      <div class="logs-feed">
        {groupDefs.map((g) => {
          const rows = grouped[g.key];
          if (rows.length === 0) return null;
          const sub = groupDateRange(rows);
          return (
            <div key={g.key} class="log-group">
              <div class="log-group-head">
                <span class="log-group-label">{g.label}</span>
                {sub && <span class="log-group-sub">{sub}</span>}
                <span class="log-group-rule" />
                <span class="log-group-count">{rows.length}</span>
              </div>
              <div class="log-rows">
                {rows.map((row) => (
                  <LogRow
                    key={row.entry.id}
                    row={row}
                    product={productsById.get(row.entry.productId) ?? null}
                    listsForProduct={listsByProductId.get(row.entry.productId) ?? []}
                    storeProfiles={storeProfiles}
                    expanded={expandedId === row.entry.id}
                    onToggle={() =>
                      setExpandedId(expandedId === row.entry.id ? null : row.entry.id)
                    }
                    onFilter={patchFilter}
                  />
                ))}
              </div>
            </div>
          );
        })}

        {filtered.length === 0 && (
          <div class="logs-empty">
            <LogsIcon size={22} />
            <div class="logs-empty-title">No events match these filters</div>
            <button class="btn btn-ghost" onClick={clearFilters}>
              Clear filters
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

interface FilterOption {
  val: string | null;
  label: string;
  count?: number;
  color?: string;
}

interface FilterMenuProps {
  id: string;
  label: string;
  value: string | null;
  displayValue?: string;
  options: FilterOption[];
  open: boolean;
  onToggleOpen: () => void;
  onPick: (v: string | null) => void;
}

function FilterMenu({
  label,
  value,
  displayValue,
  options,
  open,
  onToggleOpen,
  onPick,
}: FilterMenuProps) {
  const active = value != null && value !== '';
  const current = options.find((o) => o.val === value);
  const display = displayValue ?? current?.label ?? options[0].label;

  return (
    <div class={`logs-filter ${active ? 'active' : ''} ${open ? 'open' : ''}`}>
      <button class="logs-filter-btn" onClick={onToggleOpen}>
        {active && current?.color && (
          <span class="logs-filter-dot" style={`background: ${current.color}`} />
        )}
        <span class="logs-filter-key">{label}</span>
        <span class="logs-filter-val">{display}</span>
      </button>
      {open && (
        <div class="logs-filter-menu">
          {options.map((o) => (
            <button
              key={o.val ?? '__none__'}
              class={`logs-filter-opt ${o.val === value ? 'sel' : ''}`}
              onClick={() => onPick(o.val)}
            >
              {o.color && <span class="logs-filter-dot" style={`background: ${o.color}`} />}
              <span class="logs-filter-opt-label">{o.label}</span>
              {o.count != null && <span class="logs-filter-opt-count">{o.count}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

interface LogRowProps {
  row: GroupedEvent;
  product: TrackedProduct | null;
  listsForProduct: ProductList[];
  storeProfiles: Record<string, StoreProfile>;
  expanded: boolean;
  onToggle: () => void;
  onFilter: (patch: Partial<LogsFilter>) => void;
}

function LogRow({
  row,
  product,
  listsForProduct,
  storeProfiles,
  expanded,
  onToggle,
  onFilter,
}: LogRowProps) {
  const { entry, event } = row;
  const meta = EVENT_META[event.kind];
  const host = product ? extractDomain(product.url) : '';
  const storeName = (host && storeProfiles[host]?.name) || host;
  const expandable = (entry.attempts?.length ?? 0) > 0;

  const handleKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onToggle();
    } else if (e.key === 'Escape' && expanded) {
      onToggle();
    }
  };

  return (
    <>
      <div
        class={`log-row log-${event.kind} ${event.ok === false ? 'log-error' : ''} ${expandable ? 'expandable' : ''} ${expanded ? 'is-expanded' : ''}`}
        role="button"
        tabIndex={0}
        onClick={onToggle}
        onKeyDown={handleKeyDown}
      >
        <div class="log-time">{formatHm(entry.timestamp)}</div>

        <div class="log-glyph" style={`background: ${meta.bg}; color: ${meta.color}`}>
          <EventGlyph kind={event.kind} />
        </div>

        <div class="log-body">
          <div class="log-title-row">
            <span class="log-title">{meta.label}</span>
            {event.ok === false && <span class="log-tag log-tag-err">Failed</span>}
            {event.kind === 'tier' && event.priorTier && event.newTier && (
              <span class="log-tag log-tag-neutral">
                Tier {event.priorTier.level} → Tier {event.newTier.level}
              </span>
            )}
            {event.kind === 'check' && event.ok && event.newTier && (
              <span class="log-tag log-tag-neutral">T{event.newTier.level}</span>
            )}
          </div>
          <div class="log-meta">
            {product && (
              <button
                class="log-chip log-chip-prod"
                title="Filter logs to this product"
                onClick={(e) => {
                  e.stopPropagation();
                  onFilter({ productId: product.id });
                }}
              >
                <span class="log-thumb" style={`background: ${storeColor(host)}`} />
                <span class="log-chip-text">{product.title}</span>
              </button>
            )}
            {host && (
              <>
                <span class="log-sep">·</span>
                <button
                  class="log-chip log-chip-store"
                  title="Filter logs to this store"
                  onClick={(e) => {
                    e.stopPropagation();
                    onFilter({ host });
                  }}
                >
                  <span class="log-favicon" style={`background: ${storeColor(host)}`}>
                    {host[0]?.toUpperCase() ?? '?'}
                  </span>
                  {storeName}
                </button>
              </>
            )}
            {listsForProduct.length > 0 && (
              <>
                <span class="log-sep">·</span>
                {listsForProduct.map((l) => (
                  <button
                    key={l.id}
                    class="log-chip log-chip-list"
                    style={l.color ? `--list-accent:${l.color}` : undefined}
                    onClick={(e) => {
                      e.stopPropagation();
                      onFilter({ list: l.id });
                    }}
                  >
                    <span class="log-list-swatch" />
                    {l.name}
                  </button>
                ))}
              </>
            )}
            {typeof entry.durationMs === 'number' && (
              <>
                <span class="log-sep">·</span>
                <span class="log-chip log-chip-method">{formatLatency(entry.durationMs)}</span>
              </>
            )}
          </div>
          {entry.error && !expanded && (
            <div class="log-note log-note-amber">{formatCheckLogError(entry) ?? entry.error}</div>
          )}
          {!entry.error && event.note && !expanded && <div class="log-note">{event.note}</div>}
        </div>

        <div class="log-payload">
          {(event.kind === 'drop' || event.kind === 'rise') &&
            event.priorPrice != null &&
            event.newPrice != null &&
            event.pct != null && (
              <div class="log-delta">
                <div class={`log-delta-chip ${event.kind === 'drop' ? 'delta-down' : 'delta-up'}`}>
                  <DownArrow size={11} strokeWidth={2.5} />
                  {Math.abs(event.pct).toFixed(1)}%
                </div>
                <div class="log-prices">
                  <span class="log-price-old">
                    {formatPrice(event.priorPrice, entry.resultCurrency ?? '$')}
                  </span>
                  <span class="log-sep">→</span>
                  <span class="log-price-new">
                    {formatPrice(event.newPrice, entry.resultCurrency ?? '$')}
                  </span>
                </div>
              </div>
            )}
          {event.kind === 'check' && event.ok && (
            <div class="log-pill log-pill-ok">
              <span class="log-pill-dot" />
              {entry.httpStatus ?? 200} OK
            </div>
          )}
          {event.kind === 'check' && !event.ok && (
            <div class="log-pill log-pill-err">
              <span class="log-pill-dot" />
              {entry.httpStatus ?? 'Failed'}
            </div>
          )}
          {event.kind === 'tier' && event.newTier && (
            <div class="log-tier-bars">
              <span
                class={`log-tier-bar ${event.priorTier?.level === 1 ? 'was' : ''} ${event.newTier.level === 1 ? 'is' : ''}`}
              >
                T1
              </span>
              <span
                class={`log-tier-bar ${event.priorTier?.level === 2 ? 'was' : ''} ${event.newTier.level === 2 ? 'is' : ''}`}
              >
                T2
              </span>
              <span
                class={`log-tier-bar ${event.priorTier?.level === 3 ? 'was' : ''} ${event.newTier.level === 3 ? 'is' : ''}`}
              >
                T3
              </span>
            </div>
          )}
          {expandable && <ChevronDownIcon size={12} class="log-expand-caret" />}
        </div>
      </div>

      {expanded && <LogDetail entry={entry} productUrl={product?.url} />}
    </>
  );
}

function EventGlyph({ kind }: { kind: LogEvent['kind'] }) {
  if (kind === 'drop') return <DownArrow size={13} strokeWidth={2.5} />;
  if (kind === 'rise') {
    return (
      <svg
        width={13}
        height={13}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2.5"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <path d="M12 19V5M5 12l7-7 7 7" />
      </svg>
    );
  }
  if (kind === 'check') {
    return (
      <svg
        width={13}
        height={13}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2.5"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <path d="M12 3l2.5 6 6 1-4.5 4 1 6-5-3-5 3 1-6L3 10l6-1z" />
      </svg>
    );
  }
  if (kind === 'tier') return <LogsIcon size={13} />;
  return (
    <svg
      width={13}
      height={13}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2.5"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M13.73 21a2 2 0 0 1-3.46 0" />
    </svg>
  );
}
