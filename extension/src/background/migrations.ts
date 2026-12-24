import { splitStockNote } from '../shared/availability';
import { withStorageLock } from '../shared/storage-lock';
import type { StorageData, TrackedProduct } from '../shared/types';

/** Reads the saved data and returns the keys to write. A key returned as undefined is removed. */
type Migration = (data: StorageData) => Partial<StorageData> & Record<string, unknown>;

/** The first brings version 1 to 2, the next 2 to 3. Append only: saved data counts on the order. */
const MIGRATIONS: Migration[] = [repairVariants, countLlmTokens, nameFailures];

/** The version of data that states none: a fresh install, or all data deleted by version 1. */
const FIRST_VERSION = 1;

/**
 * Brings the saved data to the current version. The data and its version go into one write: when
 * it fails, both stay and the next start tries again. No quota guard: it deletes price history.
 * Old keys are removed after that write: a failure there leaves only keys that nothing reads.
 */
export async function migrateStorage(): Promise<void> {
  await withStorageLock(async () => {
    const { schemaVersion = FIRST_VERSION } = (await chrome.storage.local.get(
      'schemaVersion'
    )) as StorageData;
    const latest = FIRST_VERSION + MIGRATIONS.length;
    if (schemaVersion >= latest) return;

    const data = (await chrome.storage.local.get(null)) as StorageData;
    const changes: Record<string, unknown> = {};
    for (const migrate of MIGRATIONS.slice(schemaVersion - FIRST_VERSION)) {
      Object.assign(changes, migrate({ ...data, ...changes }));
    }
    const obsolete = Object.keys(changes).filter((key) => changes[key] === undefined);
    for (const key of obsolete) delete changes[key];
    await chrome.storage.local.set({ ...changes, schemaVersion: latest });
    if (obsolete.length) await chrome.storage.local.remove(obsolete).catch(() => {});
  });
}

/** What the generic variant reader waited for in version 1. Platforms wait for other selectors. */
const GENERIC_PRICE_SELECTORS =
  '[itemprop="price"], [data-price], .price, [class*="ProductPrice"], [class*="product-price"]';

const UNREAD_FIELDS = [
  'selectorSource',
  'parentProductUrl',
  'variantStock',
  'variantStockHistory',
  'recipeGeneratedAt',
];

function repairVariants({ products }: StorageData): Partial<StorageData> {
  if (!products) return {};
  return {
    products: products.map((saved) => {
      const product = Object.fromEntries(
        Object.entries(saved).filter(([field]) => !UNREAD_FIELDS.includes(field))
      ) as unknown as TrackedProduct;
      // WooCommerce's "no variation chosen"
      if (product.variantId === '0') delete product.variantId;
      const isGeneric = product.variantSelector?.actions.some(
        (a) => a.type === 'waitForMutation' && a.selector === GENERIC_PRICE_SELECTORS
      );
      if (isGeneric && product.variantAttributes) {
        product.variantAttributes = Object.fromEntries(
          Object.entries(product.variantAttributes).map(([axis, label]) => [
            axis,
            splitStockNote(label).value,
          ])
        );
      }
      return product;
    }),
  };
}

/** The dearest price version 2 knew, in cents per 1K output tokens. */
const MAX_CENTS_PER_1K = 0.16;

/**
 * Turns the money budget and spend into tokens at the dearest price, so that with the models of
 * version 2 the limit allows no more money than before. Clears the model: OpenAI shuts them all down.
 */
function countLlmTokens(data: StorageData): ReturnType<Migration> {
  const { llmSettings, llmSpendCents } = data as StorageData & {
    llmSettings?: { monthlyBudgetCents?: number };
    llmSpendCents?: { month: string; cents: number };
  };
  const tokens = (cents: number) => Math.floor((cents * 1000) / MAX_CENTS_PER_1K);

  const changes: ReturnType<Migration> = {};
  if (llmSettings) {
    const { monthlyBudgetCents = 0, ...kept } = llmSettings;
    changes.llmSettings = { ...kept, model: '' };
    if (monthlyBudgetCents > 0) changes.llmSettings.monthlyTokenLimit = tokens(monthlyBudgetCents);
  }
  if (llmSpendCents) {
    changes.llmTokenUsage = { month: llmSpendCents.month, tokens: tokens(llmSpendCents.cents) };
    changes.llmSpendCents = undefined;
  }
  return changes;
}

const FAILURE_CODES = ['no_price_found', 'captcha_blocked', 'fetch_failed', 'permission_required'];

/** Version 3 saved the text of the error. Products whose checks stopped would keep it. */
function nameFailures({ products }: StorageData): Partial<StorageData> {
  if (!products) return {};
  return {
    products: products.map((product) => {
      const { status, errorMessage } = product;
      if (status !== 'error' || !errorMessage || FAILURE_CODES.includes(errorMessage)) {
        return product;
      }
      const isPageRead = errorMessage === 'Price element not found';
      return { ...product, errorMessage: isPageRead ? 'no_price_found' : 'fetch_failed' };
    }),
  };
}
