import { useEffect, useState } from 'preact/hooks';
import { addProductList, removeProduct, restoreProduct } from '../shared/storage';
import type { RemovedProduct } from '../shared/storage';
import type { ProductList } from '../shared/types';

type Deletion =
  | { kind: 'product'; removed: RemovedProduct }
  | { kind: 'list'; list: ProductList; position: number };

export type Undo = Deletion & { id: string };

const KEY = 'undos';

/** Session storage: the popup and the dashboard share it, and it ends with the browser session. */
async function read(): Promise<Undo[]> {
  return ((await chrome.storage.session.get(KEY))[KEY] as Undo[] | undefined) ?? [];
}

function change<T>(run: (undos: Undo[]) => Promise<T>): Promise<T> {
  return navigator.locks.request('keensense-undo', async () => run(await read())) as Promise<T>;
}

export function addUndo(deletion: Deletion): Promise<void> {
  const undo: Undo = { ...deletion, id: crypto.randomUUID() };
  return change(async (undos) => {
    try {
      await chrome.storage.session.set({ [KEY]: [...undos, undo] });
    } catch {
      // The session storage is full. The latest deletion is the one that the user may regret.
      await chrome.storage.session.set({ [KEY]: [undo] });
    }
  });
}

export async function stopTracking(productId: string): Promise<void> {
  const removed = await removeProduct(productId);
  if (removed) await addUndo({ kind: 'product', removed });
}

export function dropUndo(id: string): Promise<void> {
  return change((undos) => chrome.storage.session.set({ [KEY]: undos.filter((u) => u.id !== id) }));
}

/** Rejects, and keeps the entry, when the data could not be put back. */
export function runUndo(id: string): Promise<void> {
  return change(async (undos) => {
    const undo = undos.find((u) => u.id === id);
    if (!undo) return;
    let left = undos.filter((u) => u !== undo);
    if (undo.kind === 'product') {
      const oldId = undo.removed.product.id;
      const id = await restoreProduct(undo.removed);
      // Tracked again since, it has a new ID. A list deleted before knows the old one.
      left = left.map((u) =>
        u.kind === 'list' ? { ...u, list: renameProduct(u.list, oldId, id) } : u
      );
    } else {
      await addProductList(undo.list, undo.position);
    }
    await chrome.storage.session.set({ [KEY]: left });
  });
}

function renameProduct(list: ProductList, from: string, to: string): ProductList {
  return { ...list, productIds: list.productIds.map((id) => (id === from ? to : id)) };
}

/** For "Delete everything": what was deleted before it must not come back either. */
export function clearUndos(): Promise<void> {
  return change(() => chrome.storage.session.remove(KEY));
}

/** The latest deletion that can still be undone. */
export function useUndo(): Undo | undefined {
  const [undos, setUndos] = useState<Undo[]>([]);
  useEffect(() => {
    const load = () => void read().then(setUndos);
    load();
    chrome.storage.session.onChanged.addListener(load);
    return () => chrome.storage.session.onChanged.removeListener(load);
  }, []);
  return undos.at(-1);
}
