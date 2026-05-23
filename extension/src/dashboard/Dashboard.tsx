import { useState, useEffect } from 'preact/hooks';
import type { ProductList } from '../shared/types';
import {
  removeProduct,
  updateProduct,
  removeProductList,
  updateProductList,
  addProductList,
  saveProductLists,
} from '../shared/storage';

import { MSG } from '../shared/messages';
import { Options } from '../options/options';
import { useCatalogSnapshot } from '../shared/use-catalog-snapshot';
import { applyDisplaySettings } from '../shared/apply-display-settings';
import {
  type Tab,
  type HashState,
  TABS,
  parseHash,
  parseProductFilter,
  parseProductListSelection,
  parseProductSort,
  parseLogsFilter,
  navigateHash,
  clearHashParam,
  toggleProductFilter,
  setProductListSelection,
  setProductSort,
} from './tabs';
import { ProductsPanel } from './components/ProductsPanel';
import { ListsPanel } from './components/ListsPanel';
import { ListDetailPanel } from './components/ListDetailPanel';
import { StoresPanel } from './components/StoresPanel';
import { LogsPanel } from './components/LogsPanel';
import { BulkPauseBanner } from './components/BulkPauseBanner';
import { saveProducts } from '../shared/storage';
import { isLlmActive } from '../domain/predicates';

const TAB_ICONS: Record<Tab, preact.JSX.Element> = {
  products: (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M21 16V8a2 2 0 00-1-1.73l-7-4a2 2 0 00-2 0l-7 4A2 2 0 003 8v8a2 2 0 001 1.73l7 4a2 2 0 002 0l7-4A2 2 0 0021 16z" />
      <polyline points="3.27 6.96 12 12.01 20.73 6.96" />
      <line x1="12" y1="22.08" x2="12" y2="12" />
    </svg>
  ),
  lists: (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />
    </svg>
  ),
  stores: (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z" />
      <polyline points="9 22 9 12 15 12 15 22" />
    </svg>
  ),
  logs: (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
    </svg>
  ),
  settings: (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <line x1="4" y1="21" x2="4" y2="14" />
      <line x1="4" y1="10" x2="4" y2="3" />
      <line x1="12" y1="21" x2="12" y2="12" />
      <line x1="12" y1="8" x2="12" y2="3" />
      <line x1="20" y1="21" x2="20" y2="16" />
      <line x1="20" y1="12" x2="20" y2="3" />
      <line x1="1" y1="14" x2="7" y2="14" />
      <line x1="9" y1="8" x2="15" y2="8" />
      <line x1="17" y1="16" x2="23" y2="16" />
    </svg>
  ),
};

const SearchIcon = (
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
    <circle cx="11" cy="11" r="8" />
    <line x1="21" y1="21" x2="16.65" y2="16.65" />
  </svg>
);

export function Dashboard() {
  const [hashState, setHashState] = useState<HashState>(parseHash);
  const [activeListId, setActiveListId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const { snapshot, loading } = useCatalogSnapshot();

  useEffect(() => {
    chrome.runtime.sendMessage({ type: MSG.BADGE_CLEAR });
    const onHash = () => setHashState(parseHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    if (snapshot?.settings) {
      applyDisplaySettings(snapshot.settings);
    }
  }, [snapshot?.settings]);

  const { tab, params } = hashState;
  const storeFilter = tab === 'products' ? params.get('store') : null;
  const productFilter = tab === 'products' ? parseProductFilter(params.get('filter')) : null;
  const selectedStoreDomain = tab === 'stores' ? params.get('store') : null;

  const products = snapshot?.products ?? [];
  const productLists = snapshot?.productLists ?? [];
  const storeCount = Object.keys(snapshot?.storeProfiles ?? {}).length;
  const searchPlaceholder =
    tab === 'stores' ? `Search ${storeCount} stores…` : `Search ${products.length} products…`;
  const searchLabel = tab === 'stores' ? 'Search stores' : 'Search products';
  const activeListSelection =
    tab === 'products' ? parseProductListSelection(params.get('list'), productLists) : null;
  const activeSort = parseProductSort(tab === 'products' ? params.get('sort') : null);
  const enrichments = snapshot?.enrichments ?? {};
  const productMetas = snapshot?.productMetas ?? {};
  const storeProfiles = snapshot?.storeProfiles ?? {};
  const storeAnalysisPending = snapshot?.storeAnalysisPending ?? {};
  const llmSettings = snapshot?.llmSettings ?? null;
  const llmActive = isLlmActive(llmSettings);
  const activeCheckIds = new Set(Object.keys(snapshot?.activeChecks ?? {}));

  async function handleRemove(id: string) {
    await removeProduct(id);
  }

  async function handleCreateList(name: string, color?: string): Promise<ProductList> {
    const newList: ProductList = {
      id: crypto.randomUUID(),
      name,
      color,
      productIds: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    await addProductList(newList);
    return newList;
  }

  const SIDEBAR_PALETTE = ['#ec4899', '#14b8a6', '#f97316', '#6366f1', '#0ea5a0'] as const;
  async function handleCreateSidebarList() {
    const color = SIDEBAR_PALETTE[productLists.length % SIDEBAR_PALETTE.length];
    const created = await handleCreateList('New list', color);
    setProductListSelection(hashState.params, created.id);
  }

  async function handleRemoveList(id: string) {
    await removeProductList(id);
    setActiveListId((current) => (current === id ? null : current));
  }

  async function handleToggleList(productId: string, listId: string) {
    const list = productLists.find((l) => l.id === listId);
    if (!list) return;
    const hasProduct = list.productIds.includes(productId);
    const newIds = hasProduct
      ? list.productIds.filter((id) => id !== productId)
      : [...list.productIds, productId];
    await updateProductList(listId, { productIds: newIds });
  }

  async function handleUpdateList(id: string, updates: Partial<ProductList>) {
    await updateProductList(id, updates);
  }

  async function handleReorderLists(orderedIds: string[]) {
    const map = new Map(productLists.map((l) => [l.id, l]));
    const reordered = orderedIds
      .map((id) => map.get(id))
      .filter((l): l is ProductList => l !== undefined);
    if (reordered.length !== productLists.length) return;
    await saveProductLists(reordered);
  }

  function handleRefresh(id: string) {
    chrome.runtime.sendMessage({ type: MSG.FORCE_CHECK_ONE, productId: id });
  }

  async function handleTogglePause(id: string) {
    const p = products.find((prod) => prod.id === id);
    if (!p) return;
    await updateProduct(id, { pausedReason: p.pausedReason ? undefined : 'user' });
  }

  async function handleResumeAll() {
    if (products.length === 0) return;
    const updated = products.map((p) => ({ ...p, pausedReason: undefined }));
    await saveProducts(updated);
  }

  if (loading) return null;

  const allPaused = products.length > 0 && products.every((p) => p.pausedReason != null);

  const activeList: ProductList | null =
    activeListId === '__all__'
      ? {
          id: '__all__',
          name: 'All tracked',
          color: 'var(--accent)',
          productIds: products.map((p) => p.id),
          createdAt: 0,
          updatedAt: Date.now(),
        }
      : activeListId
        ? (productLists.find((list) => list.id === activeListId) ?? null)
        : null;

  const tabCounts: Partial<Record<Tab, number>> = {
    products: products.length,
    lists: productLists.length,
    stores: Object.keys(storeProfiles).length,
  };

  return (
    <div class="dashboard">
      <header class="dashboard-header tpl-header">
        <div class="tpl-header-brand">
          <span class="tpl-header-mark">
            <img src="/icons/icon128.png" alt="" width="22" height="22" />
          </span>
          <div class="tpl-header-name">
            KeenSense
            {llmActive && <span class="llm-badge">AI</span>}
          </div>
          <span class="tpl-header-sep">/</span>
          <div class="tpl-header-sub">price tracker</div>
        </div>
        <nav class="tpl-header-tabs">
          {TABS.map((t) => {
            const count = tabCounts[t.id];
            return (
              <button
                key={t.id}
                class={`dash-tab${tab === t.id ? ' active' : ''}`}
                onClick={() => navigateHash(t.id)}
              >
                {TAB_ICONS[t.id]}
                {t.label}
                {count != null && <span class="dash-tab-count">{count}</span>}
              </button>
            );
          })}
        </nav>
        <div class="tpl-header-right">
          <label class="topbar-search">
            {SearchIcon}
            <input
              type="text"
              value={search}
              onInput={(e) => setSearch((e.target as HTMLInputElement).value)}
              placeholder={searchPlaceholder}
              aria-label={searchLabel}
              autocomplete="off"
            />
          </label>
        </div>
      </header>
      <div class="dash-body">
        <main class="dashboard-content">
          {tab === 'products' && (
            <>
              {allPaused && (
                <BulkPauseBanner count={products.length} onResumeAll={handleResumeAll} />
              )}
              <ProductsPanel
                products={products}
                productLists={productLists}
                enrichments={enrichments}
                productMetas={productMetas}
                storeProfiles={storeProfiles}
                storeFilter={storeFilter}
                productFilter={productFilter}
                activeListId={activeListSelection}
                sort={activeSort}
                search={search}
                activeChecks={activeCheckIds}
                onClearStoreFilter={() => clearHashParam('products', params, 'store')}
                onToggleProductFilter={(next) => toggleProductFilter(params, next)}
                onSelectList={(selection) => setProductListSelection(params, selection)}
                onSelectFilter={(filter) => toggleProductFilter(params, filter)}
                onSelectSort={(next) => setProductSort(params, next)}
                onCreateList={handleCreateSidebarList}
                onRemove={handleRemove}
                onRefresh={handleRefresh}
                onTogglePause={handleTogglePause}
                onToggleList={handleToggleList}
              />
            </>
          )}
          {tab === 'lists' && !activeListId && (
            <ListsPanel
              lists={productLists}
              products={products}
              productMetas={productMetas}
              onCreateList={handleCreateList}
              onUpdateList={handleUpdateList}
              onReorderLists={handleReorderLists}
              onSelectList={setActiveListId}
              onDeleteList={handleRemoveList}
            />
          )}
          {tab === 'lists' && activeList && (
            <ListDetailPanel
              list={activeList}
              isSynthetic={activeListId === '__all__'}
              products={products}
              productLists={productLists}
              enrichments={enrichments}
              productMetas={productMetas}
              storeProfiles={storeProfiles}
              activeChecks={activeCheckIds}
              onBack={() => setActiveListId(null)}
              onRemove={handleRemove}
              onRefresh={handleRefresh}
              onTogglePause={handleTogglePause}
              onToggleList={handleToggleList}
              onUpdateList={handleUpdateList}
              onDeleteList={() => handleRemoveList(activeList.id)}
            />
          )}
          {tab === 'stores' && (
            <StoresPanel
              storeProfiles={storeProfiles}
              products={products}
              storeAnalysisPending={storeAnalysisPending}
              selectedDomain={selectedStoreDomain}
              search={search}
              onSelectDomain={(domain) => navigateHash('stores', { store: domain }, true)}
              onCloseDomain={() => navigateHash('stores', undefined, true)}
            />
          )}
          {tab === 'logs' && <LogsPanel initialFilter={parseLogsFilter(params)} />}
          {tab === 'settings' && <Options embedded />}
        </main>
      </div>
      <footer class="tpl-footer">
        <div class="tpl-footer-brand">
          <span class="tpl-footer-name">KeenSense</span>
          <span class="tpl-footer-sep">·</span>
          <span class="tpl-footer-version tabular">v{chrome.runtime.getManifest().version}</span>
        </div>
        <nav class="tpl-footer-nav">
          <a
            href="https://fokkoru.github.io/keensense/privacy.html"
            target="_blank"
            rel="noopener noreferrer"
          >
            Privacy
          </a>
          <a
            href="https://fokkoru.github.io/keensense/terms.html"
            target="_blank"
            rel="noopener noreferrer"
          >
            Terms
          </a>
        </nav>
      </footer>
    </div>
  );
}
