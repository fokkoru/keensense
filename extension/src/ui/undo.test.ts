import { beforeEach, describe, expect, it, vi } from 'vitest';
import { addProductList, getProductLists, getProducts, removeProduct } from '../shared/storage';
import { testProduct } from '../test-product';
import { resetMockChrome, setChromeStorageSetOverride } from '../test-setup';
import { addUndo, clearUndos, runUndo } from './undo';
import type { Undo } from './undo';

let session: Record<string, unknown> = {};
const undos = () => (session.undos as Undo[] | undefined) ?? [];

beforeEach(async () => {
  resetMockChrome();
  session = {};
  Object.assign(chrome.storage, {
    session: {
      get: async () => ({ ...session }),
      set: async (items: object) => void Object.assign(session, items),
      remove: async (key: string) => void delete session[key],
    },
  });
  await chrome.storage.local.set({ products: [testProduct({ id: 'p' })] });
  const removed = await removeProduct('p');
  await addUndo({ kind: 'product', removed: removed! });
});

const ids = async () => (await getProducts()).map((p) => p.id);

describe('undo', () => {
  it('puts the product back once', async () => {
    const [{ id }] = undos();
    await Promise.all([runUndo(id), runUndo(id)]);
    expect(await ids()).toEqual(['p']);
    expect(undos()).toEqual([]);
  });

  it('keeps the entry when the product could not be put back', async () => {
    const [{ id }] = undos();
    setChromeStorageSetOverride(() => Promise.reject(new Error('disk')));
    await expect(runUndo(id)).rejects.toThrow('disk');
    expect(undos()).toHaveLength(1);
    setChromeStorageSetOverride(undefined);
    await runUndo(id);
    expect(await ids()).toEqual(['p']);
  });

  it('puts a list back in its place', async () => {
    const list = (id: string) => ({ id, name: id, productIds: [], createdAt: 0, updatedAt: 0 });
    await addProductList(list('a'));
    await addProductList(list('c'));
    await addUndo({ kind: 'list', list: list('b'), position: 1 });
    await runUndo(undos().at(-1)!.id);
    const { productLists } = await chrome.storage.local.get('productLists');
    expect((productLists as { id: string }[]).map((l) => l.id)).toEqual(['a', 'b', 'c']);
  });

  it('brings nothing back after everything was deleted', async () => {
    const [{ id }] = undos();
    await clearUndos();
    await runUndo(id);
    expect(await ids()).toEqual([]);
  });

  it('keeps the latest deletion when the session storage is full', async () => {
    const set = vi.spyOn(chrome.storage.session, 'set').mockRejectedValueOnce(new Error('quota'));
    const list = { id: 'l', name: 'l', productIds: [], createdAt: 0, updatedAt: 0 };
    await addUndo({ kind: 'list', list, position: 0 });
    expect(set).toHaveBeenCalledTimes(2);
    expect(undos().map((u) => u.kind)).toEqual(['list']);
  });
});

it('puts a list back with a product that was tracked again', async () => {
  await clearUndos();
  await chrome.storage.local.set({ products: [testProduct({ id: 'p' })] });
  const list = { id: 'l', name: 'l', productIds: ['p'], createdAt: 0, updatedAt: 0 };
  await addUndo({ kind: 'list', list, position: 0 });
  await addUndo({ kind: 'product', removed: (await removeProduct('p'))! });
  await chrome.storage.local.set({ products: [testProduct({ id: 'again' })] });
  for (const { id } of [...undos()].reverse()) await runUndo(id);
  expect((await getProductLists())[0].productIds).toEqual(['again']);
});
