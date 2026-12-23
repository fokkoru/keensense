import { useEffect, useState } from 'preact/hooks';
import type {
  TrackedProduct,
  ProductEnrichment,
  ProductMeta,
  ProductList,
  StoreProfile,
} from '../../shared/types';
import { extractDomain } from '../../shared/price';
import { DashboardProductRow } from './DashboardProductRow';
import { navigateHash } from '../tabs';
import { ColorSwatchPopover } from './ColorSwatchPopover';
import { computeListCardStats } from './list-card-stats';
import { requestSiteAccess } from '../request-site-access';

const PALETTE = ['#ec4899', '#14b8a6', '#f97316', '#6366f1', '#00B377'] as const;

interface ListDetailPanelProps {
  list: ProductList;
  isSynthetic: boolean;
  products: TrackedProduct[];
  productLists: ProductList[];
  enrichments: Record<string, ProductEnrichment>;
  productMetas: Record<string, ProductMeta>;
  storeProfiles: Record<string, StoreProfile>;
  activeChecks: Set<string>;
  onBack: () => void;
  onRemove: (id: string) => void;
  onRefresh: (id: string) => void;
  onTogglePause: (id: string) => void;
  onToggleList: (productId: string, listId: string) => void;
  onUpdateList: (id: string, updates: Partial<ProductList>) => void;
  onDeleteList: () => void;
}

export function ListDetailPanel({
  list,
  isSynthetic,
  products,
  productLists,
  enrichments,
  productMetas,
  storeProfiles,
  activeChecks,
  onBack,
  onRemove,
  onRefresh,
  onTogglePause,
  onToggleList,
  onUpdateList,
  onDeleteList,
}: ListDetailPanelProps) {
  const [showAddProducts, setShowAddProducts] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [name, setName] = useState(list.name);
  const [showEditPopover, setShowEditPopover] = useState(false);
  const [editingNote, setEditingNote] = useState(false);
  const [note, setNote] = useState(list.note ?? '');

  useEffect(() => {
    setName(list.name);
    setEditingName(false);
    setShowEditPopover(false);
    setNote(list.note ?? '');
    setEditingNote(false);
  }, [list.id, list.name, list.note]);

  const swatchColor = list.color || 'var(--accent)';

  const listProducts = products.filter((p) => list.productIds.includes(p.id));
  const otherProducts = products.filter((p) => !list.productIds.includes(p.id));
  const stats = computeListCardStats(list, products, productMetas);

  const commitName = () => {
    const trimmed = name.trim();
    if (trimmed && trimmed !== list.name) {
      onUpdateList(list.id, { name: trimmed });
    } else {
      setName(list.name);
    }
    setEditingName(false);
  };

  const commitNote = () => {
    const trimmed = note.trim();
    const next = trimmed || undefined;
    if (next !== (list.note ?? undefined)) {
      onUpdateList(list.id, { note: next });
    } else {
      setNote(list.note ?? '');
    }
    setEditingNote(false);
  };

  return (
    <div class="list-detail">
      <div class="list-detail-head">
        <button class="btn btn-ghost" onClick={onBack}>
          ← All lists
        </button>
        <div class="list-detail-title-wrap">
          <span
            class="list-card-swatch list-detail-swatch"
            style={{ background: swatchColor }}
            aria-hidden="true"
          />
          {editingName && !isSynthetic ? (
            <input
              type="text"
              class="list-detail-title-input"
              value={name}
              autoFocus
              onInput={(e) => setName((e.target as HTMLInputElement).value)}
              onBlur={commitName}
              onKeyDown={(e) => {
                if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                if (e.key === 'Escape') {
                  setName(list.name);
                  setEditingName(false);
                }
              }}
            />
          ) : (
            <h2
              class="list-detail-title"
              onDblClick={() => {
                if (!isSynthetic) setEditingName(true);
              }}
              title={isSynthetic ? undefined : 'Double-click to rename'}
            >
              {list.name}
            </h2>
          )}
          <span class="list-detail-count tabular">{listProducts.length}</span>
        </div>
        <div class="list-detail-head-spacer" />
        <button
          class="btn btn-ghost"
          onClick={() => setShowAddProducts(!showAddProducts)}
          disabled={isSynthetic}
          title={isSynthetic ? 'All tracked products are already shown' : undefined}
        >
          + Add product
        </button>
        {!isSynthetic && (
          <div class="list-detail-edit-wrap">
            <button
              class="btn btn-ghost"
              onClick={() => setShowEditPopover((v) => !v)}
              aria-expanded={showEditPopover}
            >
              Edit list
            </button>
            {showEditPopover && (
              <ColorSwatchPopover
                swatches={PALETTE}
                selected={list.color ?? null}
                allowDelete
                onPick={(color) => {
                  onUpdateList(list.id, { color });
                }}
                onDelete={onDeleteList}
                onClose={() => setShowEditPopover(false)}
              />
            )}
          </div>
        )}
      </div>

      {!editingNote && list.note && (
        <div
          class="list-detail-note"
          onDblClick={() => {
            if (!isSynthetic) setEditingNote(true);
          }}
          title={isSynthetic ? undefined : 'Double-click to edit'}
        >
          {list.note}
        </div>
      )}
      {!editingNote && !list.note && !isSynthetic && (
        <button
          type="button"
          class="list-detail-note-add btn-ghost"
          onClick={() => setEditingNote(true)}
        >
          + Add note
        </button>
      )}
      {editingNote && !isSynthetic && (
        <textarea
          class="list-detail-note-input"
          value={note}
          autoFocus
          rows={2}
          onInput={(e) => setNote((e.target as HTMLTextAreaElement).value)}
          onBlur={commitNote}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setNote(list.note ?? '');
              setEditingNote(false);
            }
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
              (e.target as HTMLTextAreaElement).blur();
            }
          }}
        />
      )}

      <div class="list-detail-stats">
        <span class="stat-chip">
          <span class="stat-dot cyan" />
          <strong>{listProducts.length}</strong> tracked
        </span>
        {stats.totalValue != null && (
          <span class="stat-chip">
            <span class="stat-dot blue" />
            <strong>{formatTotalValue(stats.totalValue, stats.currency)}</strong> total value
          </span>
        )}
        {stats.biggestDrop && (
          <span class="stat-chip">
            <span class="stat-dot green" />
            <strong>{stats.biggestDrop.pct}%</strong> biggest drop
          </span>
        )}
      </div>

      {showAddProducts && !isSynthetic && (
        <div class="list-add-panel">
          <div class="list-add-panel-title">Add existing products to list</div>
          {otherProducts.length === 0 ? (
            <div class="list-add-panel-empty">No other products available to add.</div>
          ) : (
            <div class="list-add-panel-scroll">
              {otherProducts.map((p) => (
                <div key={p.id} class="list-add-product-row">
                  <div class="list-add-product-info">
                    <span class="list-add-product-title">{p.title}</span>
                    <span class="list-add-product-domain">{extractDomain(p.url)}</span>
                  </div>
                  <button
                    class="btn btn-secondary btn-sm"
                    onClick={() => onToggleList(p.id, list.id)}
                  >
                    Add
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {listProducts.length === 0 ? (
        <div class="empty-state">
          <div class="empty-title">List is empty</div>
          <div class="empty-desc">Click "Add product" to add your tracked items here.</div>
        </div>
      ) : (
        <div class="dash-products-list">
          {listProducts.map((p) => (
            <DashboardProductRow
              key={p.id}
              product={p}
              meta={productMetas[p.id] ?? null}
              enrichment={enrichments[p.id] ?? null}
              lists={productLists.filter((l) => l.productIds.includes(p.id))}
              allLists={productLists}
              storeProfile={storeProfiles[extractDomain(p.url)] ?? null}
              isChecking={activeChecks.has(p.id)}
              onRefresh={() => onRefresh(p.id)}
              onTogglePause={() => onTogglePause(p.id)}
              onRemove={() => onRemove(p.id)}
              onViewLogs={() => navigateHash('logs', { productId: p.id })}
              onToggleList={(listId) => onToggleList(p.id, listId)}
              onGrantPermission={() => requestSiteAccess(p)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function formatTotalValue(value: number, currency: string | null): string {
  const rounded = Math.round(value);
  if (!currency) return rounded.toLocaleString();
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency,
      maximumFractionDigits: 0,
    }).format(rounded);
  } catch {
    return `${currency} ${rounded.toLocaleString()}`;
  }
}
