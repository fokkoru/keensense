import type { ProductList } from '../../../shared/types';
import { PlusIcon, ListIcon } from './icons';

interface Props {
  lists: ProductList[];
  allLists: ProductList[];
  isOpen: boolean;
  compact?: boolean;
  onToggleOpen: (e: Event) => void;
  onToggleList?: (listId: string) => void;
}

export function ListDropdownMenu({
  lists,
  allLists,
  isOpen,
  compact = false,
  onToggleOpen,
  onToggleList,
}: Props) {
  const buttonClass = compact
    ? 'btn btn-ghost btn-list-menu btn-list-menu--compact'
    : 'btn btn-ghost btn-list-menu';

  return (
    <div class="btn-list-menu-wrapper">
      <button
        type="button"
        class={buttonClass}
        onClick={onToggleOpen}
        aria-label="Manage lists"
        title="Manage lists"
        aria-haspopup="menu"
        aria-expanded={isOpen}
      >
        {lists.length === 0 ? (
          <span class="btn-list-label">
            <PlusIcon />
            Add to List
          </span>
        ) : (
          <span class="btn-list-label btn-list-label--active">
            <ListIcon />
            {lists.length} {lists.length === 1 ? 'List' : 'Lists'}
          </span>
        )}
      </button>
      {isOpen && allLists.length > 0 && (
        <div class="list-dropdown list-dropdown--with-actions" role="menu">
          {allLists.map((l) => {
            const hasList = lists.some((list) => list.id === l.id);
            return (
              <button
                key={l.id}
                type="button"
                role="menuitemcheckbox"
                aria-checked={hasList}
                class={`list-menu-item${hasList ? ' list-menu-item--active' : ''}`}
                onClick={(evt) => {
                  evt.stopPropagation();
                  if (onToggleList) onToggleList(l.id);
                }}
              >
                <span>
                  {l.icon && <span class="list-icon">{l.icon}</span>}
                  {l.name}
                </span>
                {hasList && <span class="list-check">{'\u2713'}</span>}
              </button>
            );
          })}
        </div>
      )}
      {isOpen && allLists.length === 0 && (
        <div class="list-dropdown">
          <div class="list-dropdown-empty">No lists created yet.</div>
        </div>
      )}
    </div>
  );
}
