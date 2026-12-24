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
  'llmSettings',
  'storeAnalysisPending',
  'activeChecks',
  'settings',
  'recipes',
  'pendingTabChecks',
  'llmTokenUsage',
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

export async function saveProducts(products: TrackedProduct[]): Promise<void> {
  return withStorageLock(() => saveProductsUnlocked(products));
}

async function saveProductsUnlocked(products: TrackedProduct[]): Promise<void> {
  await setWithGuard({ products });
}

export async function addProduct(product: TrackedProduct): Promise<void> {
  return withStorageLock(async () => {
    const products = await getProducts();
    products.push(product);
    await saveProductsUnlocked(products);
  });
}

export async function getProductLists(): Promise<ProductList[]> {
  const data = (await chrome.storage.local.get('productLists')) as StorageData;
  return data.productLists ?? [];
}

export async function saveProductLists(lists: ProductList[]): Promise<void> {
  return withStorageLock(() => saveProductListsUnlocked(lists));
}

async function saveProductListsUnlocked(lists: ProductList[]): Promise<void> {
  await setWithGuard({ productLists: lists });
}

export async function addProductList(list: ProductList): Promise<void> {
  return withStorageLock(async () => {
    const lists = await getProductLists();
    lists.push(list);
    await saveProductListsUnlocked(lists);
  });
}

export async function removeProductList(id: string): Promise<void> {
  return withStorageLock(async () => {
    const lists = await getProductLists();
    await saveProductListsUnlocked(lists.filter((l) => l.id !== id));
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

export async function removeProduct(id: string): Promise<void> {
  return withStorageLock(() => removeProductUnlocked(id));
}

async function removeProductUnlocked(id: string): Promise<void> {
  const data = await chrome.storage.local.get([
    'products',
    'productLists',
    'enrichment',
    'productMeta',
    'recipes',
  ]);
  const products = ((data.products as TrackedProduct[] | undefined) ?? []).filter(
    (p) => p.id !== id
  );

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
  delete enrichment[id];

  const productMeta = {
    ...((data.productMeta as Record<string, ProductMeta> | undefined) ?? {}),
  };
  delete productMeta[id];

  const recipes = {
    ...((data.recipes as Record<string, ExtractionRecipe> | undefined) ?? {}),
  };
  delete recipes[id];

  await setWithGuard({
    products,
    productLists: nextLists,
    enrichment,
    productMeta,
    recipes,
  });
  await removeWithGuard(checkLogKey(id));
}

export async function updateProduct(id: string, updates: Partial<TrackedProduct>): Promise<void> {
  return withStorageLock(async () => {
    const products = await getProducts();
    const idx = products.findIndex((p) => p.id === id);
    if (idx !== -1) {
      products[idx] = { ...products[idx], ...updates };
      await saveProductsUnlocked(products);
    }
  });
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
    const [logData, activeData] = await Promise.all([
      chrome.storage.local.get<Record<string, CheckLogEntry[]>>(key),
      chrome.storage.local.get<StorageData>('activeChecks'),
    ]);

    const logs: CheckLogEntry[] = logData[key] ?? [];
    logs.push(finalEntry);
    if (logs.length > MAX_LOGS_PER_PRODUCT) {
      logs.splice(0, logs.length - MAX_LOGS_PER_PRODUCT);
    }

    const active: Record<string, ActiveCheckEntry> = activeData.activeChecks ?? {};
    delete active[productId];

    await setWithGuard({ [key]: logs, activeChecks: active });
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
    const data = await chrome.storage.local.get<StorageData>('activeChecks');
    const active: Record<string, ActiveCheckEntry> = data.activeChecks ?? {};
    if (Object.keys(active).length === 0) return;

    const writes: Record<string, unknown> = {};
    for (const [productId, entry] of Object.entries(active)) {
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

export async function getRecipes(): Promise<Record<string, ExtractionRecipe>> {
  const data = await chrome.storage.local.get<StorageData>('recipes');
  return data.recipes ?? {};
}

export async function getRecipe(productId: string): Promise<ExtractionRecipe | null> {
  const recipes = await getRecipes();
  return recipes[productId] ?? null;
}

export async function saveRecipe(productId: string, recipe: ExtractionRecipe): Promise<void> {
  return withStorageLock(async () => {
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
  enrichment: ProductEnrichment
): Promise<void> {
  return withStorageLock(async () => {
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
    llmSettings: { ...DEFAULT_LLM_SETTINGS, ...data.llmSettings },
    storeAnalysisPending: data.storeAnalysisPending ?? {},
    activeChecks: freshActiveChecks,
    settings: { ...DEFAULT_SETTINGS, ...(data.settings ?? {}) },
    recipes: data.recipes ?? {},
    pendingTabChecks: data.pendingTabChecks ?? [],
    llmTokenUsage: data.llmTokenUsage ?? null,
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

export async function saveProductMeta(productId: string, meta: ProductMeta): Promise<void> {
  return withStorageLock(async () => {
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

export async function saveStoreProfile(domain: string, profile: StoreProfile): Promise<void> {
  return withStorageLock(async () => {
    const profiles = await getStoreProfiles();
    profiles[domain] = profile;
    await setWithGuard({ storeProfiles: profiles });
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
