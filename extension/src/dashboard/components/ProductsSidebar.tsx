import { useMemo } from 'preact/hooks';
import type { ProductList, TrackedProduct } from '../../shared/types';
import { PlusIcon } from '../../popup/components/shared/icons';
import { isAtTargetPrice } from '../../domain/predicates';
import { ALL_LISTS_ID, type ListSelection, type ProductFilter } from '../tabs';

interface SidebarFilterItem {
  key: string;
  id: ProductFilter | null;
  label: string;
  icon: preact.JSX.Element;
  count: number;
  disabled?: boolean;
}

interface ProductsSidebarProps {
  lists: ProductList[];
  products: TrackedProduct[];
  activeListId: ListSelection | null;
  activeFilter: ProductFilter | null;
  onSelectList: (selection: ListSelection) => void;
  onSelectFilter: (filter: ProductFilter) => void;
  onCreateList: () => void;
}

const DownIcon = (
  <svg
    width="13"
    height="13"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2.5"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <line x1="12" y1="5" x2="12" y2="19" />
    <polyline points="19 12 12 19 5 12" />
  </svg>
);

const AlertIcon = (
  <svg
    width="13"
    height="13"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2.5"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
    <line x1="12" y1="9" x2="12" y2="13" />
    <line x1="12" y1="17" x2="12.01" y2="17" />
  </svg>
);

const BellIcon = (
  <svg
    width="13"
    height="13"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2.5"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path d="M18 8A6 6 0 006 8c0 7-3 9-3 9h18s-3-2-3-9" />
    <path d="M13.73 21a2 2 0 01-3.46 0" />
  </svg>
);

export function ProductsSidebar({
  lists,
  products,
  activeListId,
  activeFilter,
  onSelectList,
  onSelectFilter,
  onCreateList,
}: ProductsSidebarProps) {
  const listCounts = useMemo(() => {
    const productIds = new Set(products.map((p) => p.id));
    const map = new Map<string, number>();
    for (const list of lists) {
      map.set(list.id, list.productIds.filter((id) => productIds.has(id)).length);
    }
    return map;
  }, [lists, products]);

  const lowStockCount = useMemo(
    () =>
      products.filter((p) => p.currentStock === 'out_of_stock' || p.currentStock === 'back_order')
        .length,
    [products]
  );

  const dropCount = useMemo(
    () =>
      products.filter((p) => {
        if (p.currentPrice == null || p.originalPrice == null) return false;
        return p.currentPrice < p.originalPrice;
      }).length,
    [products]
  );

  const atTargetCount = useMemo(() => products.filter(isAtTargetPrice).length, [products]);

  const filterItems: SidebarFilterItem[] = [
    { key: 'drops', id: 'drops', label: 'Price dropped', icon: DownIcon, count: dropCount },
    { key: 'lowstock', id: 'lowstock', label: 'Low stock', icon: AlertIcon, count: lowStockCount },
    { key: 'attarget', id: 'attarget', label: 'At target', icon: BellIcon, count: atTargetCount },
  ];

  return (
    <aside class="dash-sidebar">
      <div>
        <div class="dash-sidebar-section-title">Lists</div>
        <div class="dash-sidebar-list">
          <button
            type="button"
            class={`dash-sidebar-item${activeListId === ALL_LISTS_ID ? ' active' : ''}`}
            onClick={() => onSelectList(ALL_LISTS_ID)}
          >
            <span class="dash-sidebar-dot" style={{ background: 'var(--text-dim)' }} />
            <span class="dash-sidebar-label">All tracked</span>
            <span class="dash-sidebar-count">{products.length}</span>
          </button>
          {lists.map((list) => (
            <button
              key={list.id}
              type="button"
              class={`dash-sidebar-item${activeListId === list.id ? ' active' : ''}`}
              onClick={() => onSelectList(list.id)}
            >
              <span
                class="dash-sidebar-dot"
                style={{ background: list.color ?? 'var(--text-dim)' }}
              />
              <span class="dash-sidebar-label">{list.name}</span>
              <span class="dash-sidebar-count">{listCounts.get(list.id) ?? 0}</span>
            </button>
          ))}
        </div>
        <button type="button" class="dash-sidebar-new" onClick={onCreateList}>
          <PlusIcon size={12} /> New list
        </button>
      </div>

      <div>
        <div class="dash-sidebar-section-title">Filters</div>
        <div class="dash-sidebar-list">
          {filterItems.map((item) => (
            <button
              key={item.key}
              type="button"
              class={`dash-sidebar-item${item.id && activeFilter === item.id ? ' active' : ''}${item.disabled ? ' disabled' : ''}`}
              disabled={item.disabled}
              onClick={() => {
                if (!item.disabled && item.id) onSelectFilter(item.id);
              }}
            >
              <span class="dash-sidebar-icon">{item.icon}</span>
              <span class="dash-sidebar-label">{item.label}</span>
              <span class="dash-sidebar-count">{item.count}</span>
            </button>
          ))}
        </div>
      </div>
    </aside>
  );
}
