import { useRef, useState } from 'preact/hooks';
import type { ProductSort } from '../tabs';
import { MenuPortal } from './menu-portal';

interface SortOption {
  id: ProductSort;
  label: string;
}

const SORTS: SortOption[] = [
  { id: 'drop', label: 'Biggest drop' },
  { id: 'alpha', label: 'A → Z' },
  { id: 'cheap', label: 'Price: low to high' },
  { id: 'expensive', label: 'Price: high to low' },
  { id: 'recent', label: 'Recently checked' },
  { id: 'store', label: 'Store: A → Z' },
];

const TagIcon = (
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
    <path d="M20.59 13.41L13.42 20.58a2 2 0 01-2.83 0L2 12V2h10l8.59 8.59a2 2 0 010 2.82z" />
    <line x1="7" y1="7" x2="7.01" y2="7" />
  </svg>
);

interface SortMenuProps {
  current: ProductSort;
  onSelect: (sort: ProductSort) => void;
}

export function SortMenu({ current, onSelect }: SortMenuProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const currentLabel = SORTS.find((s) => s.id === current)?.label ?? 'Biggest drop';

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        class="btn-ghost"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        {TagIcon} Sort · {currentLabel}
      </button>
      {open && (
        <MenuPortal triggerRef={triggerRef} onClose={() => setOpen(false)} surfaceClass="sort-menu">
          {SORTS.map((s) => (
            <button
              key={s.id}
              type="button"
              role="menuitemradio"
              aria-checked={s.id === current}
              class={`sort-menu-item${s.id === current ? ' sel' : ''}`}
              onClick={() => {
                onSelect(s.id);
                setOpen(false);
              }}
            >
              {s.label}
              {s.id === current && <span class="sort-menu-check">✓</span>}
            </button>
          ))}
        </MenuPortal>
      )}
    </>
  );
}
