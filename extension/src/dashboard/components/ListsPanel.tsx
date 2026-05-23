import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { ProductList, ProductMeta, TrackedProduct } from '../../shared/types';
import { PlusIcon } from '../../popup/components/shared/icons';
import { computeListCardStats, type ListCardStats } from './list-card-stats';
import { ColorSwatchPopover } from './ColorSwatchPopover';

type ListSort = 'manual' | 'activity' | 'drop' | 'alpha' | 'count';

const SORT_LABELS: Record<ListSort, string> = {
  manual: 'Manual',
  activity: 'Most activity',
  drop: 'Biggest drop',
  alpha: 'Name A–Z',
  count: 'Item count',
};

interface ListsPanelProps {
  lists: ProductList[];
  products: TrackedProduct[];
  productMetas: Record<string, ProductMeta>;
  onCreateList: (name: string, color?: string) => Promise<ProductList>;
  onUpdateList: (id: string, updates: Partial<ProductList>) => void;
  onReorderLists: (orderedIds: string[]) => void;
  onSelectList: (id: string) => void;
  onDeleteList: (id: string) => void;
}

const PALETTE = ['#ec4899', '#14b8a6', '#f97316', '#6366f1', '#00B377'] as const;

export function ListsPanel({
  lists,
  products,
  productMetas,
  onCreateList,
  onUpdateList,
  onReorderLists,
  onSelectList,
  onDeleteList,
}: ListsPanelProps) {
  const [renameId, setRenameId] = useState<string | null>(null);
  const [sort, setSort] = useState<ListSort>('manual');
  const [dragId, setDragId] = useState<string | null>(null);

  function pickColor(): string {
    return PALETTE[lists.length % PALETTE.length];
  }

  async function handleCreate() {
    const created = await onCreateList('New list', pickColor());
    setRenameId(created.id);
  }

  const decorated = useMemo(
    () =>
      lists.map((list) => ({ list, stats: computeListCardStats(list, products, productMetas) })),
    [lists, products, productMetas]
  );

  const sortedDecorated = useMemo(() => sortDecorated(decorated, sort), [decorated, sort]);

  function handleReorder(sourceId: string, targetId: string) {
    if (sourceId === targetId) return;
    const ids = lists.map((l) => l.id);
    const from = ids.indexOf(sourceId);
    const to = ids.indexOf(targetId);
    if (from === -1 || to === -1) return;
    ids.splice(from, 1);
    ids.splice(to, 0, sourceId);
    onReorderLists(ids);
    setSort('manual');
  }

  return (
    <div class="lists-view">
      <AllTrackedBanner count={products.length} onClick={() => onSelectList('__all__')} />
      <div class="lists-toolbar">
        <div class="lists-toolbar-hint">
          <span class="lists-toolbar-count tabular">
            {lists.length} {lists.length === 1 ? 'list' : 'lists'}
          </span>
          <span class="lists-toolbar-sep">·</span>
          <span>Double-click a name to rename · Click a card to open</span>
        </div>
        <label class="lists-toolbar-sort btn-ghost">
          <span class="lists-toolbar-sort-label">Sort</span>
          <select
            value={sort}
            onChange={(e) => setSort((e.target as HTMLSelectElement).value as ListSort)}
          >
            {(Object.keys(SORT_LABELS) as ListSort[]).map((k) => (
              <option key={k} value={k}>
                {SORT_LABELS[k]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div class="lists-grid">
        {sortedDecorated.map(({ list, stats }) => (
          <ListCard
            key={list.id}
            list={list}
            stats={stats}
            isRenaming={renameId === list.id}
            isDragging={dragId === list.id}
            onOpen={() => onSelectList(list.id)}
            onStartRename={() => setRenameId(list.id)}
            onCancelRename={() => setRenameId(null)}
            onCommitRename={(name) => {
              const trimmed = name.trim();
              if (trimmed && trimmed !== list.name) {
                onUpdateList(list.id, { name: trimmed });
              }
              setRenameId(null);
            }}
            onUpdateList={onUpdateList}
            onDelete={() => onDeleteList(list.id)}
            onDragStart={() => setDragId(list.id)}
            onDragEnd={() => setDragId(null)}
            onDropOn={(sourceId) => handleReorder(sourceId, list.id)}
          />
        ))}
        <NewListCard onCreate={handleCreate} />
      </div>
    </div>
  );
}

interface DecoratedList {
  list: ProductList;
  stats: ListCardStats;
}

function sortDecorated(items: DecoratedList[], sort: ListSort): DecoratedList[] {
  const arr = [...items];
  const byName = (a: DecoratedList, b: DecoratedList) => a.list.name.localeCompare(b.list.name);
  switch (sort) {
    case 'manual':
      // Preserve incoming (storage) order
      break;
    case 'activity':
      arr.sort((a, b) => {
        const ah = a.stats.activityHours;
        const bh = b.stats.activityHours;
        if (ah === bh) return byName(a, b);
        if (ah == null) return -1;
        if (bh == null) return 1;
        return ah - bh;
      });
      break;
    case 'drop':
      arr.sort((a, b) => {
        const ap = a.stats.biggestDrop?.pct ?? null;
        const bp = b.stats.biggestDrop?.pct ?? null;
        if (ap === bp) return byName(a, b);
        if (ap == null) return 1;
        if (bp == null) return -1;
        return bp - ap;
      });
      break;
    case 'alpha':
      arr.sort(byName);
      break;
    case 'count':
      arr.sort((a, b) => {
        const diff = b.list.productIds.length - a.list.productIds.length;
        return diff !== 0 ? diff : byName(a, b);
      });
      break;
  }
  return arr;
}

interface AllTrackedBannerProps {
  count: number;
  onClick: () => void;
}

function AllTrackedBanner({ count, onClick }: AllTrackedBannerProps) {
  return (
    <button type="button" class="lists-all-banner" onClick={onClick}>
      <span class="lists-all-banner-dot" />
      <div class="lists-all-banner-text">
        <div class="lists-all-banner-title">All tracked</div>
        <div class="lists-all-banner-sub">
          Every product you&rsquo;re tracking, across every list.
        </div>
      </div>
      <span class="lists-all-banner-count tabular">{count}</span>
    </button>
  );
}

interface ListCardProps {
  list: ProductList;
  stats: ListCardStats;
  isRenaming: boolean;
  isDragging: boolean;
  onOpen: () => void;
  onStartRename: () => void;
  onCancelRename: () => void;
  onCommitRename: (name: string) => void;
  onUpdateList: (id: string, updates: Partial<ProductList>) => void;
  onDelete: () => void;
  onDragStart: () => void;
  onDragEnd: () => void;
  onDropOn: (sourceId: string) => void;
}

function ListCard({
  list,
  stats,
  isRenaming,
  isDragging,
  onOpen,
  onStartRename,
  onCancelRename,
  onCommitRename,
  onUpdateList,
  onDelete,
  onDragStart,
  onDragEnd,
  onDropOn,
}: ListCardProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [colorOpen, setColorOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const color = list.color || 'var(--accent)';

  useEffect(() => {
    if (isRenaming && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [isRenaming]);

  useEffect(() => {
    if (isRenaming) {
      setMenuOpen(false);
      setColorOpen(false);
      setConfirmDelete(false);
    }
  }, [isRenaming]);

  const closeMenu = () => {
    setMenuOpen(false);
    setConfirmDelete(false);
  };

  const drop = stats.biggestDrop;

  return (
    <div
      class={`list-card${isDragging ? ' is-dragging' : ''}`}
      role="button"
      tabIndex={0}
      draggable
      onDragStart={(e) => {
        e.dataTransfer?.setData('text/plain', list.id);
        if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
        onDragStart();
      }}
      onDragOver={(e) => {
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
      }}
      onDrop={(e) => {
        e.preventDefault();
        const sourceId = e.dataTransfer?.getData('text/plain');
        if (sourceId) onDropOn(sourceId);
        onDragEnd();
      }}
      onDragEnd={onDragEnd}
      onClick={(e) => {
        if (
          (e.target as HTMLElement).closest(
            '.list-card-rename, .list-card-more, .list-card-menu, .list-card-menu-scrim, .color-swatch-popover, .list-card-drag'
          )
        ) {
          return;
        }
        onOpen();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen();
        }
      }}
    >
      <button
        type="button"
        class="list-card-drag"
        aria-label="Reorder"
        title="Drag to reorder"
        onClick={(e) => e.stopPropagation()}
      >
        <GripIcon />
      </button>

      <ListCardCollage thumbs={stats.thumbs} color={color} />

      <div class="list-card-body">
        <div class="list-card-head">
          <span class="list-card-swatch" style={{ background: color }} />
          {list.icon && <ListCardIcon icon={list.icon} color={color} />}
          <div class="list-card-title-wrap">
            {isRenaming ? (
              <input
                ref={inputRef}
                class="list-card-rename"
                defaultValue={list.name}
                onBlur={(e) => onCommitRename((e.target as HTMLInputElement).value)}
                onClick={(e) => e.stopPropagation()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    (e.target as HTMLInputElement).blur();
                  } else if (e.key === 'Escape') {
                    onCancelRename();
                  }
                }}
              />
            ) : (
              <div
                class="list-card-title"
                onDblClick={(e) => {
                  e.stopPropagation();
                  onStartRename();
                }}
                title="Double-click to rename"
              >
                {list.name}
              </div>
            )}
          </div>
          <div class="list-card-menu-wrap">
            <button
              type="button"
              class="list-card-more"
              aria-label="More actions"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              onClick={(e) => {
                e.stopPropagation();
                setColorOpen(false);
                setConfirmDelete(false);
                setMenuOpen((o) => !o);
              }}
            >
              <MoreIcon />
            </button>
            {menuOpen && (
              <>
                <div
                  class="list-card-menu-scrim"
                  onClick={(e) => {
                    e.stopPropagation();
                    closeMenu();
                  }}
                />
                <div class="list-card-menu" role="menu">
                  {confirmDelete ? (
                    <>
                      <div class="list-card-menu-confirm">Delete this list?</div>
                      <button
                        type="button"
                        class="list-card-menu-item danger"
                        role="menuitem"
                        onClick={(e) => {
                          e.stopPropagation();
                          closeMenu();
                          onDelete();
                        }}
                      >
                        Delete
                      </button>
                      <button
                        type="button"
                        class="list-card-menu-item"
                        role="menuitem"
                        onClick={(e) => {
                          e.stopPropagation();
                          setConfirmDelete(false);
                        }}
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        class="list-card-menu-item"
                        role="menuitem"
                        onClick={(e) => {
                          e.stopPropagation();
                          setMenuOpen(false);
                          onStartRename();
                        }}
                      >
                        Rename
                      </button>
                      <button
                        type="button"
                        class="list-card-menu-item"
                        role="menuitem"
                        onClick={(e) => {
                          e.stopPropagation();
                          setMenuOpen(false);
                          setColorOpen(true);
                        }}
                      >
                        Change color
                      </button>
                      <button
                        type="button"
                        class="list-card-menu-item danger"
                        role="menuitem"
                        onClick={(e) => {
                          e.stopPropagation();
                          setConfirmDelete(true);
                        }}
                      >
                        Delete
                      </button>
                    </>
                  )}
                </div>
              </>
            )}
            {colorOpen && (
              <>
                <div
                  class="list-card-menu-scrim"
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    setColorOpen(false);
                  }}
                />
                <ColorSwatchPopover
                  swatches={PALETTE}
                  selected={list.color ?? null}
                  allowDelete={false}
                  onPick={(c) => {
                    onUpdateList(list.id, { color: c });
                    setColorOpen(false);
                  }}
                  onClose={() => setColorOpen(false)}
                />
              </>
            )}
          </div>
        </div>

        {list.note && <div class="list-card-note">{list.note}</div>}

        <div class="list-card-stats">
          <div class="list-card-stat">
            <div class="list-card-stat-label">Items</div>
            <div class="list-card-stat-value tabular">{list.productIds.length}</div>
          </div>
          {stats.totalValue != null && (
            <div class="list-card-stat">
              <div class="list-card-stat-label">Total value</div>
              <div class="list-card-stat-value tabular">
                {formatTotalValue(stats.totalValue, stats.currency)}
              </div>
            </div>
          )}
          <div class="list-card-stat list-card-stat-spark">
            <div class="list-card-stat-label">30-day trend</div>
            <ListSpark points={stats.sparkline} color={color} width={120} height={26} />
          </div>
        </div>

        <div class="list-card-footer">
          {drop ? (
            <span class="list-card-drop">
              <DownGlyph />
              <strong class="tabular">{drop.pct}%</strong>
              <span class="list-card-drop-title">{drop.title}</span>
              {drop.save > 0 && (
                <span class="list-card-drop-save tabular">
                  −{stats.currency ? formatSave(drop.save, stats.currency) : drop.save}
                </span>
              )}
            </span>
          ) : (
            <span class="list-card-quiet">No drops yet</span>
          )}
          <span class="list-card-activity">
            <PulseIcon />
            <span class="tabular">{activityLabel(stats.activityHours)}</span>
          </span>
        </div>
      </div>
    </div>
  );
}

interface ListCardIconProps {
  icon: string;
  color: string;
}

function ListCardIcon({ icon, color }: ListCardIconProps) {
  return (
    <span
      class="list-card-icon"
      style={{
        background: `color-mix(in srgb, ${color} 18%, transparent)`,
        color,
      }}
    >
      {icon}
    </span>
  );
}

function GripIcon() {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <circle cx="9" cy="6" r="1.5" />
      <circle cx="15" cy="6" r="1.5" />
      <circle cx="9" cy="12" r="1.5" />
      <circle cx="15" cy="12" r="1.5" />
      <circle cx="9" cy="18" r="1.5" />
      <circle cx="15" cy="18" r="1.5" />
    </svg>
  );
}

function PulseIcon() {
  return (
    <svg
      width="10"
      height="10"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2.25"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M3 12h4l3-9 4 18 3-9h4" />
    </svg>
  );
}

function MoreIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="5" r="1.5" />
      <circle cx="12" cy="12" r="1.5" />
      <circle cx="12" cy="19" r="1.5" />
    </svg>
  );
}

interface ListCardCollageProps {
  thumbs: (string | null)[];
  color: string;
}

function ListCardCollage({ thumbs, color }: ListCardCollageProps) {
  const slots = [0, 1, 2, 3].map((i) => thumbs[i] ?? null);
  return (
    <div class="list-card-collage" aria-hidden="true">
      {slots.map((thumb, i) => (
        <div key={i} class="list-card-tile" style={thumb ? { backgroundImage: thumb } : undefined}>
          {!thumb && <div class="list-card-tile-empty" />}
        </div>
      ))}
      <div
        class="list-card-collage-tint"
        style={{
          background: `linear-gradient(135deg, color-mix(in srgb, ${color} 13%, transparent), transparent 60%)`,
        }}
      />
    </div>
  );
}

interface NewListCardProps {
  onCreate: () => void;
}

function NewListCard({ onCreate }: NewListCardProps) {
  return (
    <button type="button" class="list-card list-card-new" onClick={onCreate}>
      <div class="list-card-new-plus">
        <PlusIcon size={22} />
      </div>
      <div class="list-card-new-title">New list</div>
      <div class="list-card-new-sub">Group products by vibe, occasion, or room</div>
    </button>
  );
}

interface ListSparkProps {
  points: number[];
  color: string;
  width: number;
  height: number;
}

function ListSpark({ points, color, width, height }: ListSparkProps) {
  if (points.length < 2) return null;
  const min = Math.min(...points);
  const max = Math.max(...points);
  const range = max - min || 1;
  const step = width / (points.length - 1);
  const coords = points.map<[number, number]>((v, i) => [
    i * step,
    height - ((v - min) / range) * (height - 4) - 2,
  ]);
  const linePath = coords
    .map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`)
    .join(' ');
  const areaPath = `${linePath} L${width.toFixed(1)},${height} L0,${height} Z`;
  const gradId = `lc-spark-grad-${Math.random().toString(36).slice(2, 8)}`;
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} class="list-card-spark">
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color={color} stop-opacity="0.22" />
          <stop offset="100%" stop-color={color} stop-opacity="0" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#${gradId})`} />
      <path
        d={linePath}
        stroke={color}
        stroke-width="1.5"
        fill="none"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
  );
}

function DownGlyph() {
  return (
    <svg
      width="10"
      height="10"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="3"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M12 5v14M19 12l-7 7-7-7" />
    </svg>
  );
}

function activityLabel(hours: number | null): string {
  if (hours == null) return '—';
  if (hours < 1) return 'just now';
  if (hours < 24) {
    const h = Math.round(hours);
    return h === 1 ? '1h ago' : `${h}h ago`;
  }
  const d = Math.round(hours / 24);
  return d === 1 ? 'yesterday' : `${d}d ago`;
}

function formatTotalValue(value: number, currency: string | null): string {
  const rounded = Math.round(value);
  const formatted = rounded.toLocaleString();
  if (!currency) return formatted;
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency,
      maximumFractionDigits: 0,
    }).format(rounded);
  } catch {
    return `${currency} ${formatted}`;
  }
}

function formatSave(value: number, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency,
      maximumFractionDigits: 0,
    }).format(value);
  } catch {
    return `${currency} ${value}`;
  }
}
