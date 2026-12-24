import { useState } from 'preact/hooks';
import { CloseIcon } from './icons';
import { productName } from './product-text';
import { dropUndo, runUndo } from './undo';
import type { Undo } from './undo';

/** Stays until the user acts: nobody has to hurry to save what they deleted. */
export function UndoBar({ undo }: { undo: Undo }) {
  const [hasFailed, setHasFailed] = useState(false);
  return (
    <div class="undo-bar" role="status">
      <p>{hasFailed ? 'It could not be put back. Try again.' : message(undo)}</p>
      <button
        type="button"
        class="undo-bar-action"
        onClick={() => {
          setHasFailed(false);
          runUndo(undo.id).catch(() => setHasFailed(true));
        }}
      >
        Undo
      </button>
      <button
        type="button"
        class="icon-button"
        aria-label="Dismiss"
        title="Dismiss"
        onClick={() => void dropUndo(undo.id)}
      >
        <CloseIcon size={16} />
      </button>
    </div>
  );
}

function message(undo: Undo): string {
  return undo.kind === 'list'
    ? `Deleted the list ${undo.list.name}. Its products are still tracked.`
    : `Stopped tracking ${productName(undo.removed.product)}`;
}
