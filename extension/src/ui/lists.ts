import type { ProductList } from '../shared/types';

/** None is close to the yellow, the mint or the pink, which have a meaning of their own. */
export const LIST_COLORS = [
  { value: '#c2410c', name: 'Rust' },
  { value: '#7c3aed', name: 'Violet' },
  { value: '#0369a1', name: 'Blue' },
  { value: '#a16207', name: 'Ochre' },
  { value: '#0e7c86', name: 'Petrol' },
  { value: '#78716c', name: 'Grey' },
];

export function newList(name: string, lists: ProductList[]): ProductList {
  const now = Date.now();
  return {
    id: crypto.randomUUID(),
    name,
    color: LIST_COLORS[lists.length % LIST_COLORS.length].value,
    productIds: [],
    createdAt: now,
    updatedAt: now,
  };
}
