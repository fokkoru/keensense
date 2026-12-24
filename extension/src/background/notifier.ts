import type { TrackedProduct, StockStatus } from '../shared/types';
import { formatPrice } from '../shared/price';
import { productName } from '../ui/product-text';
import { dropPercent, discountPercent } from '../domain/predicates';
import { hasNotifications, hasNotificationButtons } from '../shared/browser-capabilities';
import { createLogger } from '../shared/logger';

const log = createLogger('notifier');

let badgeChanges = Promise.resolve();

/** One after the other: counting reads the badge first. A check goes on when the badge fails. */
function changeBadge(change: () => Promise<void>): Promise<void> {
  badgeChanges = badgeChanges
    .then(change)
    .catch((e) => log.warn('badge not changed', { error: String(e) }));
  return badgeChanges;
}

/** The browser stops this script between checks, so the count is kept in the badge. */
export function incrementBadge(): Promise<void> {
  return changeBadge(async () => {
    const shown = Number(await chrome.action.getBadgeText({}));
    await chrome.action.setBadgeText({ text: String(shown + 1) });
    // `--brand` and `--ink` of theme.css: a badge takes no CSS variables.
    await chrome.action.setBadgeBackgroundColor?.({ color: '#ffdf1b' });
    await chrome.action.setBadgeTextColor?.({ color: '#0b1437' });
  });
}

export function clearBadge(): Promise<void> {
  return changeBadge(() => chrome.action.setBadgeText({ text: '' }));
}

/** The kind is part of the ID that `background-core.ts` reads the product from on a click. */
type NotificationKind = 'drop' | 'stock' | 'gone' | 'appeared' | 'discount' | 'changed';

async function notify(
  kind: NotificationKind,
  product: TrackedProduct,
  title: string,
  message: string,
  { stays = false, hasButton = true } = {}
): Promise<void> {
  if (!hasNotifications) {
    await incrementBadge();
    return;
  }
  await chrome.notifications.create(`${kind}-${product.id}`, {
    type: 'basic',
    iconUrl: chrome.runtime.getURL('icons/icon128.png'),
    title,
    message,
    ...(hasNotificationButtons && {
      requireInteraction: stays,
      ...(hasButton && { buttons: [{ title: 'Open product page' }] }),
    }),
  });
}

const STOCK_TITLES: Record<StockStatus, string> = {
  in_stock: 'Back in stock',
  out_of_stock: 'Out of stock',
  back_order: 'Available on back order',
  discontinued: 'Discontinued',
  unknown: 'Stock changed',
};

export function notifyStockChange(
  product: TrackedProduct,
  newStock: StockStatus,
  priority: 'high' | 'medium' | 'low' | null
): Promise<void> {
  return notify('stock', product, STOCK_TITLES[newStock], productName(product), {
    stays: priority === 'high',
    hasButton: newStock === 'in_stock',
  });
}

/** The price reached the target while the product was sold out. Now it can be bought. */
export function notifyTargetAvailable(product: TrackedProduct): Promise<void> {
  return notify(
    'stock',
    product,
    `Target reached: ${formatPrice(product.currentPrice!, product.currency ?? '$')}`,
    `${productName(product)}\n${STOCK_TITLES[product.currentStock ?? 'unknown']}`,
    { stays: true }
  );
}

export function notifyPriceDrop(
  product: TrackedProduct,
  oldPrice: number,
  newPrice: number,
  isTargetNews: boolean
): Promise<void> {
  const currency = product.currency ?? '$';
  return notify(
    'drop',
    product,
    isTargetNews
      ? `Target reached: ${formatPrice(newPrice, currency)}`
      : `Price dropped to ${formatPrice(newPrice, currency)}`,
    `${productName(product)}\nWas ${formatPrice(oldPrice, currency)}, now ${dropPercent(oldPrice, newPrice)}% less`,
    { stays: true }
  );
}

export function notifyPriceAppeared(product: TrackedProduct, price: number): Promise<void> {
  return notify(
    'appeared',
    product,
    `Price available: ${formatPrice(price, product.currency ?? '$')}`,
    productName(product),
    { stays: true }
  );
}

export function notifyDiscountDetected(
  product: TrackedProduct,
  salePrice: number,
  listPrice: number
): Promise<void> {
  const currency = product.currency ?? '$';
  return notify(
    'discount',
    product,
    `On sale at ${formatPrice(salePrice, currency)}`,
    `${productName(product)}\n${discountPercent(listPrice, salePrice)}% below the shop's list price of ${formatPrice(listPrice, currency)}`,
    { stays: true }
  );
}

export function notifyPageChanged(product: TrackedProduct): Promise<void> {
  return notify(
    'changed',
    product,
    'Stock could not be read',
    `${productName(product)}\nThe page may have changed. Open it to check.`
  );
}

export function notifyProductGone(product: TrackedProduct): Promise<void> {
  return notify(
    'gone',
    product,
    'Product page is gone',
    `${productName(product)}\nThe shop removed the page, so checks are paused.`,
    { hasButton: false }
  );
}
