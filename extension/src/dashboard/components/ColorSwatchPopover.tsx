import { useEffect, useRef, useState } from 'preact/hooks';

interface ColorSwatchPopoverProps {
  swatches: readonly string[];
  selected?: string | null;
  allowDelete: boolean;
  onPick: (color: string) => void;
  onDelete?: () => void;
  onClose: () => void;
}

export function ColorSwatchPopover({
  swatches,
  selected,
  allowDelete,
  onPick,
  onDelete,
  onClose,
}: ColorSwatchPopoverProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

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
    <div ref={ref} class="color-swatch-popover" role="menu">
      <div class="color-swatch-row">
        {swatches.map((color) => {
          const isSelected = selected === color;
          return (
            <button
              key={color}
              type="button"
              class={`color-swatch${isSelected ? ' color-swatch--selected' : ''}`}
              style={{ background: color }}
              aria-label={`Set list color to ${color}`}
              aria-pressed={isSelected}
              onClick={() => onPick(color)}
            />
          );
        })}
      </div>
      {allowDelete && onDelete && (
        <>
          <div class="color-swatch-divider" />
          {confirmDelete ? (
            <div class="color-swatch-delete-confirm">
              <span class="color-swatch-delete-prompt">Delete this list?</span>
              <button
                type="button"
                class="btn btn-icon btn-icon-danger"
                title="Confirm delete"
                onClick={() => {
                  onDelete();
                  setConfirmDelete(false);
                  onClose();
                }}
              >
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                >
                  <polyline points="20 6 9 17 4 12" />
                </svg>
              </button>
              <button
                type="button"
                class="btn btn-icon"
                title="Cancel"
                onClick={() => setConfirmDelete(false)}
              >
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                >
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>
          ) : (
            <button
              type="button"
              class="color-swatch-delete"
              onClick={() => setConfirmDelete(true)}
            >
              Delete list
            </button>
          )}
        </>
      )}
    </div>
  );
}
