import { useState } from 'preact/hooks';
import type { CatalogSnapshot } from '../../shared/types';
import { addProductList, setPausedByUser } from '../../shared/storage';
import { extractDomain } from '../../shared/price';
import { CloseIcon, MoreIcon, PauseIcon, PlayIcon, PlusIcon, RefreshIcon } from '../../ui/icons';
import { Menu } from '../../ui/Menu';
import { NameForm } from '../../ui/NameForm';
import { newList } from '../../ui/lists';
import { checkAll } from '../../ui/product-actions';
import { Art } from '../../ui/Art';
import { shopName } from '../../ui/product-text';
import { stopTracking } from '../../ui/undo';
import { PRODUCT_FILTERS, matchesSearch, parseProductFilter } from '../product-filter';
import type { ProductFilter } from '../product-filter';
import { PRODUCT_SORTS, parseProductSort, sortProducts } from '../product-sort';
import { hashLink } from '../tabs';
import { ListHeader } from './ListHeader';
import { ProductDetail } from './ProductDetail';
import { ProductRow } from './ProductRow';

interface ProductsPanelProps {
  snapshot: CatalogSnapshot;
  params: URLSearchParams;
  search: string;
  onClearSearch: () => void;
}

export function ProductsPanel({ snapshot, params, search, onClearSearch }: ProductsPanelProps) {
  const { products, productLists: lists, storeProfiles: stores } = snapshot;
  const [isNamingList, setIsNamingList] = useState(false);

  const nothingTracked = (
    <div class="empty has-art">
      <h1>Nothing is tracked yet</h1>
      <p>
        Open a product page in any shop, click the KeenSense icon in the browser toolbar and choose
        “Track this price”. The product then appears here, and you get a message when its price
        drops.
      </p>
      <Art name="still-large" />
    </div>
  );
  // Lists outlive their products, so they stay within reach.
  if (products.length === 0 && lists.length === 0) return nothingTracked;

  const link = (changes: Record<string, string | null>) => hashLink('products', changes, params);
  const list = lists.find((l) => l.id === params.get('list'));
  const store = params.get('store');
  const filter = parseProductFilter(params.get('filter'));
  const sort = parseProductSort(params.get('sort'));
  const open = products.find((product) => product.id === params.get('id'));

  const inList = list ? products.filter((p) => list.productIds.includes(p.id)) : products;
  const inScope = inList.filter(
    (product) =>
      (!store || extractDomain(product.url) === store) &&
      matchesSearch(product, shopName(product, stores), search)
  );
  const shown = sortProducts(
    filter ? inScope.filter(PRODUCT_FILTERS[filter].matches) : inScope,
    sort
  );
  const isAnyRunning = products.some((product) => !product.pausedReason);
  const isChecking = Object.keys(snapshot.activeChecks).length > 0;

  async function stop(id: string) {
    await stopTracking(id);
    if (id === open?.id) location.hash = link({ id: null });
  }

  async function createList(name: string) {
    const created = newList(name, lists);
    await addProductList(created);
    setIsNamingList(false);
    location.hash = hashLink('products', { list: created.id });
  }

  return (
    <div class={`products${open ? ' has-detail' : ''}`}>
      <nav class="lists" aria-label="Lists">
        <ul>
          <li>
            <a href={link({ list: null, id: null })} aria-current={list ? undefined : 'true'}>
              <span>All products</span>
              <span>{products.length}</span>
            </a>
          </li>
          {lists.map(({ id, name, color, productIds }) => (
            <li key={id}>
              <a
                href={link({ list: id, id: null })}
                aria-current={list?.id === id ? 'true' : undefined}
              >
                <i class="list-dot" style={{ '--dot': color }} />
                <span>{name}</span>
                <span>{productIds.length}</span>
              </a>
            </li>
          ))}
        </ul>
        {isNamingList ? (
          <NameForm
            label="Name of the new list"
            submitLabel="Create"
            onSubmit={(name) => void createList(name)}
            onCancel={() => setIsNamingList(false)}
          />
        ) : (
          <button type="button" class="lists-new" onClick={() => setIsNamingList(true)}>
            <PlusIcon size={16} />
            New list
          </button>
        )}
      </nav>

      <section aria-label={list?.name ?? 'All products'}>
        {list ? (
          <ListHeader
            key={list.id}
            list={list}
            position={lists.indexOf(list)}
            count={lists.length}
            products={products}
            inList={inList}
            stores={stores}
          />
        ) : (
          <header class="panel-header">
            <h1>All products</h1>
            <button
              type="button"
              class={`button is-secondary is-small${isChecking ? ' is-spinning' : ''}`}
              disabled={isChecking || !isAnyRunning}
              onClick={checkAll}
            >
              <RefreshIcon size={16} />
              {isChecking ? 'Checking' : 'Check all'}
            </button>
            <Menu
              label="More actions for all products"
              items={[
                {
                  label: isAnyRunning ? 'Pause all checks' : 'Resume all checks',
                  icon: isAnyRunning ? <PauseIcon /> : <PlayIcon />,
                  onSelect: () => void setPausedByUser(isAnyRunning),
                },
              ]}
            >
              <MoreIcon />
            </Menu>
          </header>
        )}

        {inList.length > 0 && (
          <div class="toolbar">
            <div class="filters" role="group" aria-label="Filter">
              <a href={link({ filter: null })} aria-current={filter ? undefined : 'true'}>
                All <span>{inScope.length}</span>
              </a>
              {(Object.keys(PRODUCT_FILTERS) as ProductFilter[]).map((key) => {
                const count = inScope.filter(PRODUCT_FILTERS[key].matches).length;
                if (count === 0 && key !== filter) return null;
                return (
                  <a
                    key={key}
                    href={link({ filter: key })}
                    aria-current={key === filter ? 'true' : undefined}
                  >
                    {PRODUCT_FILTERS[key].label} <span>{count}</span>
                  </a>
                );
              })}
              {store && (
                <a class="is-store" href={link({ store: null })}>
                  {stores[store]?.name ?? store}
                  <CloseIcon size={14} />
                  <span class="visually-hidden">Show every store</span>
                </a>
              )}
            </div>
            <label class="sort">
              Sort by
              <select
                value={sort}
                onChange={(e) => (location.hash = link({ sort: e.currentTarget.value }))}
              >
                {Object.entries(PRODUCT_SORTS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}

        {shown.length > 0 ? (
          <ul class="product-rows">
            {shown.map((product) => (
              <ProductRow
                key={product.id}
                product={product}
                meta={snapshot.productMetas[product.id]}
                shop={shopName(product, stores)}
                href={link({ id: product.id })}
                isOpen={product.id === open?.id}
                isChecking={product.id in snapshot.activeChecks}
                onStop={() => void stop(product.id)}
              />
            ))}
          </ul>
        ) : products.length === 0 ? (
          nothingTracked
        ) : inList.length === 0 ? (
          <div class="empty has-art">
            <h2>This list is empty</h2>
            <p>Add products with the button above, or from the popup while you shop.</p>
            <Art name="basket" />
          </div>
        ) : (
          <div class="empty">
            <h2>No product matches{search && ` “${search}”`}</h2>
            <button
              type="button"
              class="button is-secondary"
              onClick={() => {
                onClearSearch();
                location.hash = link({ filter: null, store: null });
              }}
            >
              Show all {inList.length}
            </button>
          </div>
        )}
      </section>

      {open && (
        <ProductDetail
          key={open.id}
          product={open}
          snapshot={snapshot}
          closeHref={link({ id: null })}
          productHref={(id) => link({ id })}
          onStop={() => void stop(open.id)}
        />
      )}
    </div>
  );
}
