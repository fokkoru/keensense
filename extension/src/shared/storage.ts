import { resumed } from '../domain/product-status';
import { findSame, joinPast } from '../domain/upsert-product';
import { MSG } from './messages';
import type {
  CatalogSnapshot,
  TrackedProduct,
  StorageData,
  CheckLogEntry,
  PendingTabCheck,
  ExtractionRecipe,
  ProductEnrichment,
  ProductMeta,
  StoreProfile,
  StoreAnalysisPending,
  LlmSettings,
  LlmTokenUsage,
  ExtensionSettings,
  ActiveCheckEntry,
  ProductList,
  TriggeredBy,
} from './types';

export type { ActiveCheckEntry } from './types';
import { MAX_LOGS_PER_PRODUCT, STALE_CHECKING_UI_MS } from '../domain/constants';
import { withStorageLock, withQuotaGuard } from './storage-lock';
import { pruneStorage } from './storage-prune';

const CATALOG_STORAGE_KEYS: (keyof StorageData)[] = [
  'products',
  'productLists',
  'enrichment',
  'productMeta',
  'storeProfiles',
  'storeAnalysisPending',
  'activeChecks',
  'settings',
];

async function setWithGuard(items: Record<string, unknown>): Promise<void> {
  await withQuotaGuard(
    () => chrome.storage.local.set(items),
    async () => {
      await pruneStorage();
    }
  );
}

async function removeWithGuard(keys: string | string[]): Promise<void> {
  await withQuotaGuard(
    () => chrome.storage.local.remove(keys),
    async () => {
      await pruneStorage();
    }
  );
}

/** Keeps the schema version: products saved from now on have the current one. */
export async function clearAllData(): Promise<void> {
  return withStorageLock(async () => {
    const keys = Object.keys(await chrome.storage.local.get(null));
    await removeWithGuard(keys.filter((key) => key !== 'schemaVersion'));
  });
}

export async function getProducts(): Promise<TrackedProduct[]> {
  const data = (await chrome.storage.local.get('products')) as StorageData;
  return data.products ?? [];
}

async function saveProductsUnlocked(products: TrackedProduct[]): Promise<void> {
  await setWithGuard({ products });
}

export async function getProductLists(): Promise<ProductList[]> {
  const data = (await chrome.storage.local.get('productLists')) as StorageData;
  return data.productLists ?? [];
}

async function saveProductListsUnlocked(lists: ProductList[]): Promise<void> {
  await setWithGuard({ productLists: lists });
}

export async function addProductList(list: ProductList, position = Infinity): Promise<void> {
  return withStorageLock(async () => {
    const [lists, products] = await Promise.all([getProductLists(), getProducts()]);
    if (lists.some((l) => l.id === list.id)) return;
    // A list put back by an undo may name products deleted since.
    const productIds = list.productIds.filter((id) => products.some((p) => p.id === id));
    lists.splice(position, 0, { ...list, productIds });
    await saveProductListsUnlocked(lists);
  });
}

export async function setListMembership(
  listId: string,
  productIds: string[],
  isMember: boolean
): Promise<void> {
  return withStorageLock(async () => {
    const [lists, products] = await Promise.all([getProductLists(), getProducts()]);
    const list = lists.find((l) => l.id === listId);
    if (!list) return;
    const others = list.productIds.filter((id) => !productIds.includes(id));
    const stored = productIds.filter((id) => products.some((p) => p.id === id));
    list.productIds = isMember ? [...others, ...stored] : others;
    list.updatedAt = Date.now();
    await saveProductListsUnlocked(lists);
  });
}

export async function moveProductList(id: string, offset: -1 | 1): Promise<void> {
  return withStorageLock(async () => {
    const lists = await getProductLists();
    const from = lists.findIndex((l) => l.id === id);
    const to = from + offset;
    if (from === -1 || to < 0 || to >= lists.length) return;
    [lists[from], lists[to]] = [lists[to], lists[from]];
    await saveProductListsUnlocked(lists);
  });
}

/** Returns the list as it was stored, or null when it was already gone. */
export async function removeProductList(id: string): Promise<ProductList | null> {
  return withStorageLock(async () => {
    const lists = await getProductLists();
    const removed = lists.find((l) => l.id === id);
    if (!removed) return null;
    await saveProductListsUnlocked(lists.filter((l) => l.id !== id));
    return removed;
  });
}

export async function updateProductList(id: string, updates: Partial<ProductList>): Promise<void> {
  return withStorageLock(async () => {
    const lists = await getProductLists();
    const idx = lists.findIndex((l) => l.id === id);
    if (idx !== -1) {
      lists[idx] = { ...lists[idx], ...updates, updatedAt: Date.now() };
      await saveProductListsUnlocked(lists);
    }
  });
}

/** Everything `removeProduct` deleted: what `restoreProduct` needs to put it back. */
export interface RemovedProduct {
  product: TrackedProduct;
  index: number;
  listIds: string[];
  enrichment?: ProductEnrichment;
  meta?: ProductMeta;
  recipe?: ExtractionRecipe;
  checkLog?: CheckLogEntry[];
}

export async function removeProduct(id: string): Promise<RemovedProduct | null> {
  return withStorageLock(() => removeProductUnlocked(id));
}

async function removeProductUnlocked(id: string): Promise<RemovedProduct | null> {
  const data = await chrome.storage.local.get([
    'products',
    'productLists',
    'enrichment',
    'productMeta',
    'recipes',
    'activeChecks',
    checkLogKey(id),
  ]);
  const all = (data.products as TrackedProduct[] | undefined) ?? [];
  const index = all.findIndex((p) => p.id === id);
  const products = all.filter((p) => p.id !== id);

  const lists = (data.productLists as ProductList[] | undefined) ?? [];
  const nextLists = lists.map((list) =>
    list.productIds.includes(id)
      ? {
          ...list,
          productIds: list.productIds.filter((pid) => pid !== id),
          updatedAt: Date.now(),
        }
      : list
  );

  const enrichment = {
    ...((data.enrichment as Record<string, ProductEnrichment> | undefined) ?? {}),
  };
  const removed: RemovedProduct | null =
    index === -1
      ? null
      : {
          product: all[index],
          index,
          listIds: lists.filter((list) => list.productIds.includes(id)).map((list) => list.id),
          enrichment: enrichment[id],
          meta: (data.productMeta as Record<string, ProductMeta> | undefined)?.[id],
          recipe: (data.recipes as Record<string, ExtractionRecipe> | undefined)?.[id],
          checkLog: data[checkLogKey(id)] as CheckLogEntry[] | undefined,
        };
  delete enrichment[id];

  const productMeta = {
    ...((data.productMeta as Record<string, ProductMeta> | undefined) ?? {}),
  };
  delete productMeta[id];

  const recipes = {
    ...((data.recipes as Record<string, ExtractionRecipe> | undefined) ?? {}),
  };
  delete recipes[id];

  const activeChecks = {
    ...((data.activeChecks as Record<string, ActiveCheckEntry> | undefined) ?? {}),
  };
  const isBeingChecked = id in activeChecks;
  delete activeChecks[id];

  await setWithGuard({
    products,
    productLists: nextLists,
    enrichment,
    productMeta,
    recipes,
    ...(isBeingChecked && { activeChecks }),
  });
  await removeWithGuard(checkLogKey(id));
  return removed;
}

/**
 * Puts a deleted product back. If it was tracked again since, the new entry stays and only gets the
 * past of the deleted one. Everything is in one write, so when that fails nothing has changed.
 * Returns the ID that the product has now.
 */
export async function restoreProduct(removed: RemovedProduct): Promise<string> {
  const { product, index, listIds, enrichment, meta, recipe, checkLog } = removed;
  return withStorageLock(async () => {
    const data = (await chrome.storage.local.get([
      'products',
      'productLists',
      'enrichment',
      'productMeta',
      'recipes',
    ])) as Partial<StorageData>;
    const products = data.products ?? [];
    if (products.some((p) => p.id === product.id)) return product.id;

    const again = findSame(product, products);
    const { id } = again ?? product;
    const productLists = (data.productLists ?? []).map((list) =>
      listIds.includes(list.id) && !list.productIds.includes(id)
        ? { ...list, productIds: [...list.productIds, id], updatedAt: Date.now() }
        : list
    );
    if (again) {
      await setWithGuard({
        products: products.map((p) => (p === again ? joinPast(again, product) : p)),
        productLists,
      });
      return id;
    }

    await setWithGuard({
      products: [...products.slice(0, index), product, ...products.slice(index)],
      productLists,
      ...(enrichment && { enrichment: { ...data.enrichment, [id]: enrichment } }),
      ...(meta && { productMeta: { ...data.productMeta, [id]: meta } }),
      ...(recipe && { recipes: { ...data.recipes, [id]: recipe } }),
      ...(checkLog && { [checkLogKey(id)]: checkLog }),
    });
    return id;
  });
}

/**
 * Pauses every product that is not paused, or resumes those the user paused. A product paused
 * because its page is gone or it is discontinued keeps that reason. `ids` limits it to those.
 */
export async function setPausedByUser(paused: boolean, ids?: string[]): Promise<void> {
  return withStorageLock(async () => {
    const products = await getProducts();
    await saveProductsUnlocked(
      products.map((p) => {
        if (ids && !ids.includes(p.id)) return p;
        if (paused) return p.pausedReason ? p : { ...p, pausedReason: 'user' };
        return p.pausedReason === 'user' ? resumed(p) : p;
      })
    );
  });
}

/** Keeps the current price, and the price at the start that every drop is counted from. */
export async function clearPriceHistory(): Promise<void> {
  return withStorageLock(async () => {
    const products = await getProducts();
    await saveProductsUnlocked(
      products.map((p) => ({ ...p, priceHistory: p.priceHistory.slice(-1) }))
    );
  });
}

export async function updateProduct(id: string, updates: Partial<TrackedProduct>): Promise<void> {
  await changeProduct(id, (stored) => ({ ...stored, ...updates }));
}

/** `undefined` for any drop. A target that was reached but not reported yet was the old one. */
export async function setTargetPrice(id: string, target: number | undefined): Promise<void> {
  await updateProduct(id, { targetPrice: target, isTargetUnreported: undefined });
}

/** Reads and saves all products under one lock. `change` works on the array it gets. */
export async function changeProducts<T>(change: (products: TrackedProduct[]) => T): Promise<T> {
  return withStorageLock(async () => {
    const products = await getProducts();
    const result = change(products);
    await saveProductsUnlocked(products);
    return result;
  });
}

/** Returns the saved product, or null when it is no longer tracked. */
export async function changeProduct(
  id: string,
  change: (stored: TrackedProduct) => TrackedProduct
): Promise<TrackedProduct | null> {
  return withStorageLock(async () => {
    const products = await getProducts();
    const idx = products.findIndex((p) => p.id === id);
    if (idx === -1) return null;
    products[idx] = change(products[idx]);
    await saveProductsUnlocked(products);
    return products[idx];
  });
}

/** False for a deleted product and, given `checkedAt`, for one picked or checked again since. */
async function isStillStored(productId: string, checkedAt?: number): Promise<boolean> {
  const product = (await getProducts()).find((p) => p.id === productId);
  return !!product && (checkedAt === undefined || product.lastCheckedAt === checkedAt);
}

export function checkLogKey(productId: string): string {
  return `checkLog:${productId}`;
}

export async function beginCheckLog(entry: ActiveCheckEntry): Promise<void> {
  return withStorageLock(async () => {
    const data = await chrome.storage.local.get<StorageData>('activeChecks');
    const active: Record<string, ActiveCheckEntry> = data.activeChecks ?? {};
    active[entry.productId] = entry;
    await setWithGuard({ activeChecks: active });
  });
}

/**
 * Build the canonical permission-blocked log entry so the background-check gate
 * and creation-time marking emit an identical shape.
 */
export function permissionBlockedLogEntry(args: {
  id: string;
  productId: string;
  timestamp: number;
  durationMs?: number;
  triggeredBy?: TriggeredBy;
}): CheckLogEntry {
  return {
    id: args.id,
    productId: args.productId,
    timestamp: args.timestamp,
    acquisitionLayer: 'network',
    attempts: [],
    resultPrice: null,
    resultCurrency: null,
    resultMethod: null,
    error: 'permission_required',
    durationMs: args.durationMs ?? 0,
    ...(args.triggeredBy ? { triggeredBy: args.triggeredBy } : {}),
    checkStatus: 'failed',
    layersAttempted: [],
  };
}

export async function finalizeCheckLog(
  productId: string,
  finalEntry: CheckLogEntry
): Promise<void> {
  return withStorageLock(async () => {
    const key = checkLogKey(productId);
    const [logData, { activeChecks = {}, products = [] }] = await Promise.all([
      chrome.storage.local.get<Record<string, CheckLogEntry[]>>(key),
      chrome.storage.local.get<StorageData>(['activeChecks', 'products']),
    ]);
    delete activeChecks[productId];

    // Nothing would ever remove the log of a product that was deleted during its check.
    const isTracked = products.some((p) => p.id === productId);
    const logs = [...(logData[key] ?? []), finalEntry].slice(-MAX_LOGS_PER_PRODUCT);
    await setWithGuard({ activeChecks, ...(isTracked && { [key]: logs }) });
  });
}

/**
 * Remove only the active-check entry for a product without appending a
 * CheckLogEntry. Used to clear an orphaned "Checking…" indicator on exit paths
 * that intentionally do not record a log entry (e.g. a deadline-aborted check
 * that must not be penalized).
 */
export async function clearActiveCheck(productId: string): Promise<void> {
  return withStorageLock(async () => {
    const data = await chrome.storage.local.get<StorageData>('activeChecks');
    const active: Record<string, ActiveCheckEntry> = data.activeChecks ?? {};
    if (!(productId in active)) return;
    delete active[productId];
    await setWithGuard({ activeChecks: active });
  });
}

export async function recoverStaleActiveChecks(): Promise<void> {
  return withStorageLock(async () => {
    const data = await chrome.storage.local.get<StorageData>(['activeChecks', 'products']);
    const active: Record<string, ActiveCheckEntry> = data.activeChecks ?? {};
    if (Object.keys(active).length === 0) return;

    const writes: Record<string, unknown> = {};
    for (const [productId, entry] of Object.entries(active)) {
      if (!data.products?.some((p) => p.id === productId)) continue;
      const key = checkLogKey(productId);
      const logData = await chrome.storage.local.get<Record<string, CheckLogEntry[]>>(key);
      const logs: CheckLogEntry[] = logData[key] ?? [];
      logs.push({
        id: entry.id,
        productId: entry.productId,
        timestamp: entry.timestamp,
        acquisitionLayer: entry.acquisitionLayer,
        attempts: [],
        resultPrice: null,
        resultCurrency: null,
        resultMethod: null,
        error: 'fetch_failed',
        errorDetail: 'Service worker terminated before check completed',
        triggeredBy: entry.triggeredBy,
        checkStatus: 'crashed',
      });
      if (logs.length > MAX_LOGS_PER_PRODUCT) {
        logs.splice(0, logs.length - MAX_LOGS_PER_PRODUCT);
      }
      writes[key] = logs;
    }
    writes.activeChecks = {};
    await setWithGuard(writes);
  });
}

export async function getCheckLogsForProduct(productId: string): Promise<CheckLogEntry[]> {
  const key = checkLogKey(productId);
  const data = await chrome.storage.local.get<Record<string, CheckLogEntry[]>>(key);
  return data[key] ?? [];
}

export async function getAllCheckLogs(
  productIds: string[]
): Promise<Record<string, CheckLogEntry[]>> {
  const keys = productIds.map(checkLogKey);
  const data = await chrome.storage.local.get<Record<string, CheckLogEntry[]>>(keys);
  const result: Record<string, CheckLogEntry[]> = {};
  for (const pid of productIds) {
    result[pid] = data[checkLogKey(pid)] ?? [];
  }
  return result;
}

export async function getPendingTabChecks(): Promise<PendingTabCheck[]> {
  const data = await chrome.storage.local.get<StorageData>('pendingTabChecks');
  return data.pendingTabChecks ?? [];
}

export async function savePendingTabChecks(checks: PendingTabCheck[]): Promise<void> {
  return withStorageLock(() => savePendingTabChecksUnlocked(checks));
}

async function savePendingTabChecksUnlocked(checks: PendingTabCheck[]): Promise<void> {
  await setWithGuard({ pendingTabChecks: checks });
}

export async function addPendingTabCheck(check: PendingTabCheck): Promise<void> {
  return withStorageLock(async () => {
    const checks = await getPendingTabChecks();
    checks.push(check);
    await savePendingTabChecksUnlocked(checks);
  });
}

export async function updatePendingTabCheck(
  productId: string,
  updates: Partial<PendingTabCheck>
): Promise<void> {
  return withStorageLock(async () => {
    const checks = await getPendingTabChecks();
    const idx = checks.findIndex((c) => c.productId === productId);
    if (idx === -1) return;
    checks[idx] = { ...checks[idx], ...updates };
    await savePendingTabChecksUnlocked(checks);
  });
}

export async function removePendingTabCheck(productId: string): Promise<void> {
  return withStorageLock(async () => {
    const checks = await getPendingTabChecks();
    await savePendingTabChecksUnlocked(checks.filter((c) => c.productId !== productId));
  });
}

export async function clearCheckLogs(productId?: string): Promise<void> {
  if (productId) {
    await removeWithGuard(checkLogKey(productId));
  } else {
    const products = await getProducts();
    const keys = products.map((p) => checkLogKey(p.id));
    if (keys.length > 0) await removeWithGuard(keys);
    await removeWithGuard('activeChecks');
  }
}

export const DEFAULT_SETTINGS: ExtensionSettings = {
  checkIntervalMin: 180,
  priceDropThresholdPct: 0,
  enableNotifications: true,
  tabScrapeBudget: 'balanced',
  theme: 'auto',
  historyRetentionDays: 90,
  quietHoursEnabled: false,
  quietHoursStart: '22:00',
  quietHoursEnd: '08:00',
  backInStockNotifications: true,
};

export async function getSettings(): Promise<ExtensionSettings> {
  const data = await chrome.storage.local.get('settings');
  return { ...DEFAULT_SETTINGS, ...(data.settings ?? {}) };
}

export async function updateSettings(updates: Partial<ExtensionSettings>): Promise<void> {
  return withStorageLock(async () => {
    const data = await chrome.storage.local.get('settings');
    const current = { ...DEFAULT_SETTINGS, ...(data.settings ?? {}) };
    const next = { ...current, ...updates };
    await setWithGuard({ settings: next });
  });
}

export async function resetSettings(): Promise<void> {
  return withStorageLock(async () => {
    await setWithGuard({ settings: { ...DEFAULT_SETTINGS } });
  });
}

// --- Recipes ---
// `checkedAt` of the save functions below is the `lastCheckedAt` that the product had when the value
// was found. The value is dropped if the product was deleted, picked or checked again since.

export async function getRecipes(): Promise<Record<string, ExtractionRecipe>> {
  const data = await chrome.storage.local.get<StorageData>('recipes');
  return data.recipes ?? {};
}

export async function getRecipe(productId: string): Promise<ExtractionRecipe | null> {
  const recipes = await getRecipes();
  return recipes[productId] ?? null;
}

export async function saveRecipe(
  productId: string,
  recipe: ExtractionRecipe,
  checkedAt?: number
): Promise<void> {
  return withStorageLock(async () => {
    if (!(await isStillStored(productId, checkedAt))) return;
    const recipes = await getRecipes();
    recipes[productId] = recipe;
    await setWithGuard({ recipes });
  });
}

export async function removeRecipe(productId: string): Promise<void> {
  return withStorageLock(async () => {
    const recipes = await getRecipes();
    delete recipes[productId];
    await setWithGuard({ recipes });
  });
}

// --- Enrichment ---

export async function getAllEnrichment(): Promise<Record<string, ProductEnrichment>> {
  const data = await chrome.storage.local.get<StorageData>('enrichment');
  return data.enrichment ?? {};
}

export async function getEnrichment(productId: string): Promise<ProductEnrichment | null> {
  const data = await chrome.storage.local.get<StorageData>('enrichment');
  const all = data.enrichment ?? {};
  return all[productId] ?? null;
}

export async function saveEnrichment(
  productId: string,
  enrichment: ProductEnrichment,
  checkedAt?: number
): Promise<void> {
  return withStorageLock(async () => {
    if (!(await isStillStored(productId, checkedAt))) return;
    const data = await chrome.storage.local.get<StorageData>('enrichment');
    const all = data.enrichment ?? {};
    all[productId] = enrichment;
    await setWithGuard({ enrichment: all });
  });
}

// --- LLM Settings ---

export const DEFAULT_LLM_SETTINGS: LlmSettings = {
  llmEnabled: false,
  provider: 'openai',
  apiKey: '',
  model: '',
  chromeAiEnabled: true,
};

/** The functions below also run in Chrome's offscreen document, which has no `chrome.storage`. */
const isOffscreen = () => !chrome.storage;

export async function getLlmSettings(): Promise<LlmSettings> {
  if (isOffscreen()) {
    return chrome.runtime.sendMessage({ type: MSG.LLM_STORAGE, call: 'getLlmSettings' });
  }
  const data = await chrome.storage.local.get<StorageData>('llmSettings');
  return { ...DEFAULT_LLM_SETTINGS, ...data.llmSettings };
}

export async function updateLlmSettings(updates: Partial<LlmSettings>): Promise<void> {
  return withStorageLock(async () => {
    await setWithGuard({ llmSettings: { ...(await getLlmSettings()), ...updates } });
  });
}

// --- LLM token usage (per-month counter) ---

function llmMonthKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

export async function getLlmTokensUsed(now: Date = new Date()): Promise<number> {
  if (isOffscreen()) {
    return chrome.runtime.sendMessage({ type: MSG.LLM_STORAGE, call: 'getLlmTokensUsed' });
  }
  const data = await chrome.storage.local.get('llmTokenUsage');
  const usage = data.llmTokenUsage as LlmTokenUsage | undefined;
  return usage?.month === llmMonthKey(now) ? usage.tokens : 0;
}

export async function recordLlmTokens(tokens: number, now: Date = new Date()): Promise<void> {
  if (tokens <= 0) return;
  if (isOffscreen()) {
    return chrome.runtime.sendMessage({ type: MSG.LLM_STORAGE, call: 'recordLlmTokens', tokens });
  }
  return withStorageLock(async () => {
    const used = await getLlmTokensUsed(now);
    await setWithGuard({ llmTokenUsage: { month: llmMonthKey(now), tokens: used + tokens } });
  });
}

export async function getCatalogSnapshot(): Promise<CatalogSnapshot> {
  const data = (await chrome.storage.local.get(CATALOG_STORAGE_KEYS)) as Partial<StorageData>;

  // Drop stale "Checking…" entries at read time so the UI never shows a stuck
  // spinner even if every background safeguard failed. This does not modify
  // storage — recoverOrphans handles the actual cleanup.
  const now = Date.now();
  const freshActiveChecks: Record<string, ActiveCheckEntry> = {};
  for (const [productId, entry] of Object.entries(data.activeChecks ?? {})) {
    if (now - entry.timestamp <= STALE_CHECKING_UI_MS) freshActiveChecks[productId] = entry;
  }

  return {
    products: data.products ?? [],
    productLists: data.productLists ?? [],
    enrichments: data.enrichment ?? {},
    productMetas: data.productMeta ?? {},
    storeProfiles: data.storeProfiles ?? {},
    storeAnalysisPending: data.storeAnalysisPending ?? {},
    activeChecks: freshActiveChecks,
    settings: { ...DEFAULT_SETTINGS, ...(data.settings ?? {}) },
  };
}

export function isCatalogStorageChange(
  changes: Record<string, chrome.storage.StorageChange>,
  areaName: string
): boolean {
  return areaName === 'local' && CATALOG_STORAGE_KEYS.some((key) => key in changes);
}

// --- Product Meta ---

export async function getAllProductMeta(): Promise<Record<string, ProductMeta>> {
  const data = await chrome.storage.local.get<StorageData>('productMeta');
  return data.productMeta ?? {};
}

export async function getProductMeta(productId: string): Promise<ProductMeta | null> {
  const all = await getAllProductMeta();
  return all[productId] ?? null;
}

export async function saveProductMeta(
  productId: string,
  meta: ProductMeta,
  checkedAt?: number
): Promise<void> {
  return withStorageLock(async () => {
    if (!(await isStillStored(productId, checkedAt))) return;
    const all = await getAllProductMeta();
    all[productId] = { ...all[productId], ...meta };
    await setWithGuard({ productMeta: all });
  });
}

// --- Store Profiles ---

export async function getStoreProfiles(): Promise<Record<string, StoreProfile>> {
  const data = await chrome.storage.local.get<StorageData>('storeProfiles');
  return data.storeProfiles ?? {};
}

export async function getStoreProfile(domain: string): Promise<StoreProfile | null> {
  const profiles = await getStoreProfiles();
  return profiles[domain] ?? null;
}

/** `change` gets the stored profile, or null for a new store. It returns null to save nothing. */
export async function changeStoreProfile(
  domain: string,
  change: (stored: StoreProfile | null) => StoreProfile | null
): Promise<void> {
  return withStorageLock(async () => {
    const profiles = await getStoreProfiles();
    const changed = change(profiles[domain] ?? null);
    if (changed) await setWithGuard({ storeProfiles: { ...profiles, [domain]: changed } });
  });
}

// --- Store Analysis Pending ---

export async function getStoreAnalysisPending(): Promise<Record<string, StoreAnalysisPending>> {
  const data = await chrome.storage.local.get<StorageData>('storeAnalysisPending');
  return data.storeAnalysisPending ?? {};
}

export async function setStoreAnalysisPending(
  domain: string,
  entry: StoreAnalysisPending
): Promise<void> {
  return withStorageLock(async () => {
    const pending = await getStoreAnalysisPending();
    pending[domain] = entry;
    await setWithGuard({ storeAnalysisPending: pending });
  });
}

export async function deleteStoreAnalysisPending(domain: string): Promise<void> {
  return withStorageLock(async () => {
    const pending = await getStoreAnalysisPending();
    delete pending[domain];
    await setWithGuard({ storeAnalysisPending: pending });
  });
}
