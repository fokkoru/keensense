import { ChevronIcon } from '../ui/icons';
import { ListPicker } from '../ui/ListPicker';
import type { ListPickerProps } from '../ui/ListPicker';

/** In the popup the lists stay folded: their names say enough most of the time. */
export function ListSection(props: ListPickerProps) {
  const names = props.lists.filter((l) => props.selectedIds.includes(l.id)).map((l) => l.name);
  return (
    <details class="pop-section pop-lists">
      <summary>
        <ChevronIcon size={14} />
        <b>Lists</b>
        <span>{names.join(', ') || 'None'}</span>
      </summary>
      <ListPicker {...props} />
    </details>
  );
}
