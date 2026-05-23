import { useEffect, useRef } from 'preact/hooks';
import type { ProductList } from '../../../shared/types';

interface ListPickerPopoverProps {
  productId: string;
  lists: ProductList[];
  onToggle: (listId: string) => void;
  onClose: () => void;
}

export function ListPickerPopover({ productId, lists, onToggle, onClose }: ListPickerPopoverProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onDocClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  return (
    <div class="list-picker-popover" ref={ref} role="menu">
      {lists.length === 0 ? (
        <div class="list-picker-empty">No lists yet</div>
      ) : (
        lists.map((l) => {
          const isMember = l.productIds.includes(productId);
          return (
            <button
              key={l.id}
              type="button"
              role="menuitemcheckbox"
              aria-checked={isMember}
              class={`list-picker-item${isMember ? ' list-picker-item--active' : ''}`}
              onClick={() => onToggle(l.id)}
            >
              {l.icon && <span class="list-picker-icon">{l.icon}</span>}
              <span class="list-picker-name">{l.name}</span>
              {isMember && <span class="list-picker-check">{'\u2713'}</span>}
            </button>
          );
        })
      )}
    </div>
  );
}
