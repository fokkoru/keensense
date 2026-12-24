import { useState } from 'preact/hooks';
import type { ProductList, StoreProfile, TrackedProduct } from '../../shared/types';
import { isPriceCurrent } from '../../domain/predicates';
import {
  moveProductList,
  removeProductList,
  setListMembership,
  setPausedByUser,
  updateProductList,
} from '../../shared/storage';
import { formatPrice } from '../../shared/price';
import {
  ArrowDownIcon,
  ArrowUpIcon,
  EditIcon,
  MoreIcon,
  PauseIcon,
  PlayIcon,
  PlusIcon,
  TrashIcon,
} from '../../ui/icons';
import { LIST_COLORS } from '../../ui/lists';
import { Menu } from '../../ui/Menu';
import { productName, shopName } from '../../ui/product-text';
import { addUndo } from '../../ui/undo';
import { matchesSearch } from '../product-filter';
import { hashLink } from '../tabs';

interface ListHeaderProps {
  list: ProductList;
  position: number;
  count: number;
  products: TrackedProduct[];
  inList: TrackedProduct[];
  stores: Record<string, StoreProfile>;
}

export function ListHeader({ list, position, count, products, inList, stores }: ListHeaderProps) {
  const [panel, setPanel] = useState<'edit' | 'add'>();
  const total = totalValue(inList);
  const isAnyRunning = inList.some((product) => !product.pausedReason);

  async function deleteList() {
    const removed = await removeProductList(list.id);
    location.hash = hashLink('products');
    if (removed) await addUndo({ kind: 'list', list: removed, position });
  }

  return (
    <>
      <header class="panel-header">
        <div>
          <h1>{list.name}</h1>
          {list.note && <p>{list.note}</p>}
          {total && <p>{total}</p>}
        </div>
        <button
          type="button"
          class="button is-secondary is-small"
          aria-expanded={panel === 'add'}
          onClick={() => setPanel(panel === 'add' ? undefined : 'add')}
        >
          <PlusIcon size={16} />
          Add products
        </button>
        <Menu
          label={`More actions for the list ${list.name}`}
          items={[
            { label: 'Edit list', icon: <EditIcon />, onSelect: () => setPanel('edit') },
            {
              label: 'Move up',
              icon: <ArrowUpIcon />,
              isDisabled: position === 0,
              onSelect: () => void moveProductList(list.id, -1),
            },
            {
              label: 'Move down',
              icon: <ArrowDownIcon />,
              isDisabled: position === count - 1,
              onSelect: () => void moveProductList(list.id, 1),
            },
            {
              label: isAnyRunning ? 'Pause checks of this list' : 'Resume checks of this list',
              icon: isAnyRunning ? <PauseIcon /> : <PlayIcon />,
              isDisabled: inList.length === 0,
              onSelect: () => void setPausedByUser(isAnyRunning, list.productIds),
            },
            null,
            {
              label: 'Delete list',
              icon: <TrashIcon />,
              isDanger: true,
              onSelect: () => void deleteList(),
            },
          ]}
        >
          <MoreIcon />
        </Menu>
      </header>
      {panel === 'edit' && <ListForm list={list} onDone={() => setPanel(undefined)} />}
      {panel === 'add' && (
        <ProductPicker
          list={list}
          products={products}
          stores={stores}
          onDone={() => setPanel(undefined)}
        />
      )}
    </>
  );
}

/** Prices in different currencies cannot be added up, so such a list has no total. */
function totalValue(products: TrackedProduct[]): string | null {
  const priced = products.filter((product) => product.currentPrice !== null);
  const currencies = new Set(priced.map((product) => product.currency ?? ''));
  if (priced.length < 2 || currencies.size !== 1) return null;
  const total = priced.reduce((sum, product) => sum + product.currentPrice!, 0);
  const old = priced.filter((product) => !isPriceCurrent(product)).length;
  const doubt = old > 0 ? `. ${old === 1 ? '1 price' : `${old} prices`} may be out of date.` : '';
  return `All together ${formatPrice(total, [...currencies][0])}${doubt}`;
}

function ListForm({ list, onDone }: { list: ProductList; onDone: () => void }) {
  const [color, setColor] = useState(list.color);
  const colors =
    list.color && !LIST_COLORS.some(({ value }) => value === list.color)
      ? [{ value: list.color, name: 'The colour it has now' }, ...LIST_COLORS]
      : LIST_COLORS;

  return (
    <form
      class="list-form"
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        const name = String(data.get('name')).trim();
        if (!name) return;
        const note = String(data.get('note')).trim() || undefined;
        void updateProductList(list.id, { name, note, color });
        onDone();
      }}
    >
      <label>
        Name
        <input type="text" name="name" defaultValue={list.name} required />
      </label>
      <label>
        Note
        <input type="text" name="note" defaultValue={list.note} />
      </label>
      <fieldset>
        <legend>Colour</legend>
        {colors.map(({ value, name }) => (
          <label key={value} class="swatch" title={name} style={{ background: value }}>
            <input
              type="radio"
              name="color"
              aria-label={name}
              checked={value === color}
              onChange={() => setColor(value)}
            />
          </label>
        ))}
      </fieldset>
      <div class="form-actions">
        <button type="submit" class="button is-small">
          Save
        </button>
        <button type="button" class="button is-secondary is-small" onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  );
}

interface ProductPickerProps {
  list: ProductList;
  products: TrackedProduct[];
  stores: Record<string, StoreProfile>;
  onDone: () => void;
}

function ProductPicker({ list, products, stores, onDone }: ProductPickerProps) {
  const [search, setSearch] = useState('');
  const shown = products.filter((product) =>
    matchesSearch(product, shopName(product, stores), search.trim())
  );
  const missing = shown.filter((product) => !list.productIds.includes(product.id));

  return (
    <div class="list-form">
      <label>
        Find products to add
        <input
          type="search"
          value={search}
          placeholder="Name, shop or option"
          autocomplete="off"
          onInput={(e) => setSearch(e.currentTarget.value)}
        />
      </label>
      <fieldset class="product-picker">
        <legend class="visually-hidden">Products in {list.name}</legend>
        {shown.length === 0 && <p class="hint">Nothing you track matches.</p>}
        {shown.map((product) => (
          <label key={product.id}>
            <input
              type="checkbox"
              checked={list.productIds.includes(product.id)}
              onChange={(e) =>
                void setListMembership(list.id, [product.id], e.currentTarget.checked)
              }
            />
            <span>
              {productName(product)} <span class="hint">{shopName(product, stores)}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <div class="form-actions">
        <button type="button" class="button is-small" onClick={onDone}>
          Done
        </button>
        {search.trim() && missing.length > 1 && (
          <button
            type="button"
            class="button is-secondary is-small"
            onClick={() =>
              void setListMembership(
                list.id,
                missing.map((product) => product.id),
                true
              )
            }
          >
            Add all {missing.length}
          </button>
        )}
      </div>
    </div>
  );
}
