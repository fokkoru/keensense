import { useState } from 'preact/hooks';
import type { ProductList } from '../shared/types';
import { addProductList } from '../shared/storage';
import { newList } from './lists';
import { CheckIcon, PlusIcon } from './icons';
import { NameForm } from './NameForm';

export interface ListPickerProps {
  lists: ProductList[];
  selectedIds: string[];
  onToggle: (listId: string, isSelected: boolean) => void;
}

export function ListPicker({ lists, selectedIds, onToggle }: ListPickerProps) {
  const [isNaming, setIsNaming] = useState(false);

  async function create(name: string) {
    const list = newList(name, lists);
    await addProductList(list);
    onToggle(list.id, true);
    setIsNaming(false);
  }

  return (
    <div class="list-picker" role="group" aria-label="Lists">
      {lists.map((list) => {
        const isSelected = selectedIds.includes(list.id);
        return (
          <button
            key={list.id}
            type="button"
            class="choice"
            aria-pressed={isSelected}
            onClick={() => onToggle(list.id, !isSelected)}
          >
            {isSelected && <CheckIcon size={14} />}
            {list.name}
          </button>
        );
      })}
      {isNaming ? (
        <NameForm
          label="Name of the new list"
          submitLabel="Create"
          onSubmit={create}
          onCancel={() => setIsNaming(false)}
        />
      ) : (
        <button type="button" class="choice is-add" onClick={() => setIsNaming(true)}>
          <PlusIcon size={14} />
          New list
        </button>
      )}
    </div>
  );
}
