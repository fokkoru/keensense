import { useMemo } from 'preact/hooks';
import type {
  TrackedProduct,
  ProductEnrichment,
  ProductMeta,
  StoreProfile,
  ProductList,
} from '../../shared/types';
import { extractDomain } from '../../shared/price';
import { hasDroppedBelowBaseline, isAtTargetPrice } from '../../domain/predicates';
import {
  navigateHash,
  type ProductFilter,
  type ListSelection,
  type ProductSort,
  ALL_LISTS_ID,
} from '../tabs';
import { ProductsSidebar } from './ProductsSidebar';
import { DashboardProductRow } from './DashboardProductRow';
import { FamilyCard } from './FamilyCard';
import { SortMenu } from './SortMenu';
import { sortProducts } from '../product-sort';
import { groupByFamily } from '../family-grouping';
import { requestSiteAccess } from '../request-site-access';

interface ProductsPanelProps {
  products: TrackedProduct[];
  productLists: ProductList[];
  enrichments: Record<string, ProductEnrichment>;
  productMetas: Record<string, ProductMeta>;
  storeProfiles: Record<string, StoreProfile>;
  storeFilter: string | null;
  productFilter: ProductFilter | null;
  activeListId: ListSelection | null;
  sort: ProductSort;
  search: string;
  activeChecks: Set<string>;
  onClearStoreFilter: () => void;
  onToggleProductFilter: (next: ProductFilter) => void;
  onSelectList: (selection: ListSelection) => void;
  onSelectFilter: (filter: ProductFilter) => void;
  onSelectSort: (sort: ProductSort) => void;
  onCreateList: () => void;
  onRemove: (id: string) => void;
  onRefresh: (id: string) => void;
  onTogglePause: (id: string) => void;
  onToggleList: (productId: string, listId: string) => void;
}

export function ProductsPanel({
  products,
  productLists,
  enrichments,
  productMetas,
  storeProfiles,
  storeFilter,
  productFilter,
  activeListId,
  sort,
  search,
  activeChecks,
  onClearStoreFilter,
  onToggleProductFilter,
  onSelectList,
  onSelectFilter,
  onSelectSort,
  onCreateList,
  onRemove,
  onRefresh,
  onTogglePause,
  onToggleList,
}: ProductsPanelProps) {
  const normalizedSearch = search.trim().toLowerCase();
  const filtered = useMemo(() => {
    let result = products;
    if (activeListId && activeListId !== ALL_LISTS_ID) {
      const list = productLists.find((l) => l.id === activeListId);
      if (list) {
        const idSet = new Set(list.productIds);
        result = result.filter((p) => idSet.has(p.id));
      }
    }
    if (storeFilter) {
      result = result.filter((p) => extractDomain(p.url) === storeFilter);
    }
    if (productFilter === 'drops') {
      result = result.filter(hasDroppedBelowBaseline);
    } else if (productFilter === 'degraded') {
      result = result.filter((p) => p.status === 'degraded');
    } else if (productFilter === 'errors') {
      result = result.filter((p) => p.status === 'error');
    } else if (productFilter === 'lowstock') {
      result = result.filter(
        (p) => p.currentStock === 'out_of_stock' || p.currentStock === 'back_order'
      );
    } else if (productFilter === 'attarget') {
      result = result.filter(isAtTargetPrice);
    } else if (productFilter === 'paused') {
      result = result.filter((p) => p.pausedReason != null);
    }
    if (normalizedSearch) {
      result = result.filter((product) => product.title.toLowerCase().includes(normalizedSearch));
    }
    return result;
  }, [normalizedSearch, products, productLists, activeListId, storeFilter, productFilter]);

  const sorted = useMemo(() => sortProducts(filtered, sort), [filtered, sort]);
  const grouped = useMemo(() => groupByFamily(sorted), [sorted]);

  const stats = useMemo(() => {
    const degraded = products.filter((p) => p.status === 'degraded').length;
    const errors = products.filter((p) => p.status === 'error').length;
    return {
      total: products.length,
      stores: new Set(products.map((p) => extractDomain(p.url))).size,
      drops: products.filter(hasDroppedBelowBaseline).length,
      degraded,
      errors,
      needReview: degraded + errors,
      paused: products.filter((p) => p.pausedReason != null).length,
    };
  }, [products]);

  if (products.length === 0) {
    return (
      <div class="empty-state">
        <div class="empty-title">No products tracked</div>
        <div class="empty-desc">Use the popup to start tracking product prices.</div>
      </div>
    );
  }

  return (
    <div class="dash-products-grid">
      <ProductsSidebar
        lists={productLists}
        products={products}
        activeListId={activeListId}
        activeFilter={productFilter}
        onSelectList={onSelectList}
        onSelectFilter={onSelectFilter}
        onCreateList={onCreateList}
      />
      <div>
        <div class="dash-toolbar">
          <div class="stat-strip">
            <span class="stat-chip">
              <span class="stat-dot green" />
              {stats.drops} <strong>price drops</strong>
            </span>
            <span class="stat-chip">
              <span class="stat-dot cyan" />
              {stats.total} <strong>tracked</strong>
            </span>
            <span class="stat-chip">
              <span class="stat-dot blue" />
              {stats.stores} <strong>stores</strong>
            </span>
            {stats.needReview > 0 && (
              <button
                type="button"
                class={`stat-chip stat-chip--btn${productFilter === 'degraded' ? ' active' : ''}`}
                onClick={() => onToggleProductFilter('degraded')}
              >
                <span class="stat-dot amber" />
                {stats.needReview} <strong>need review</strong>
              </button>
            )}
            {stats.paused > 0 && (
              <button
                type="button"
                class={`stat-chip stat-chip--btn${productFilter === 'paused' ? ' active' : ''}`}
                onClick={() => onToggleProductFilter('paused')}
              >
                <span class="stat-dot warn" />
                {stats.paused} <strong>paused</strong>
              </button>
            )}
          </div>
          <div class="toolbar-actions">
            <SortMenu current={sort} onSelect={onSelectSort} />
          </div>
        </div>

        {storeFilter && (
          <div class="active-filters">
            <button class="filter-chip" onClick={onClearStoreFilter}>
              Store: {storeFilter} &times;
            </button>
          </div>
        )}

        {filtered.length === 0 ? (
          <div class="empty-state">
            <div class="empty-title">No matches</div>
            <div class="empty-desc">No products match your search.</div>
          </div>
        ) : (
          <div class="dash-products-list">
            {grouped.map((group) => {
              if (group.length === 1) {
                const p = group[0];
                return (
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
                );
              }
              return (
                <FamilyCard
                  key={group[0].variantFamilyId ?? group[0].id}
                  products={group}
                  productMetas={productMetas}
                  enrichments={enrichments}
                  storeProfiles={storeProfiles}
                  productLists={productLists}
                  activeChecks={activeChecks}
                  onRefresh={onRefresh}
                  onTogglePause={onTogglePause}
                  onRemove={onRemove}
                  onViewLogs={(id) => navigateHash('logs', { productId: id })}
                  onToggleList={onToggleList}
                  onGrantPermission={requestSiteAccess}
                  onTrackAnotherVariant={(p) => chrome.tabs.create({ url: p.url, active: true })}
                />
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
