import type { TrackedProduct, StockStatus } from '../shared/types';
import { formatPrice } from '../shared/price';
import { dropPercent, discountPercent } from '../domain/predicates';
import { hasNotifications, hasNotificationButtons } from '../shared/browser-capabilities';

let badgeCount = 0;

function incrementBadge(): void {
  badgeCount++;
  chrome.action.setBadgeText({ text: String(badgeCount) });
  chrome.action.setBadgeBackgroundColor?.({ color: '#E53935' });
}

export function clearBadge(): void {
  badgeCount = 0;
  chrome.action.setBadgeText({ text: '' });
}

export function notifyStockChange(
  product: TrackedProduct,
  newStock: StockStatus,
  priority: 'high' | 'medium' | 'low'
): void {
  if (!hasNotifications) {
    incrementBadge();
    return;
  }
  const titles: Record<StockStatus, string> = {
    in_stock: 'Back in Stock!',
    out_of_stock: 'Out of Stock',
    back_order: 'Available for Back Order',
    discontinued: 'Discontinued',
    unknown: 'Stock Status Changed',
  };
  chrome.notifications.create(`stock-${product.id}`, {
    type: 'basic',
    iconUrl: chrome.runtime.getURL('icons/icon128.png'),
    title: titles[newStock],
    message: product.title,
    ...(hasNotificationButtons ? { requireInteraction: priority === 'high' } : {}),
    ...(hasNotificationButtons && newStock === 'in_stock'
      ? { buttons: [{ title: 'View Product' }] }
      : {}),
  });
}

export async function notifyPriceDrop(
  product: TrackedProduct,
  oldPrice: number,
  newPrice: number
): Promise<void> {
  if (!hasNotifications) {
    incrementBadge();
    return;
  }
  const drop = dropPercent(oldPrice, newPrice);
  await chrome.notifications.create(`drop-${product.id}`, {
    type: 'basic',
    iconUrl: chrome.runtime.getURL('icons/icon48.png'),
    title: `Price Drop: ${product.title}`,
    message: `${formatPrice(newPrice, product.currency ?? '$')} (was ${formatPrice(oldPrice, product.currency ?? '$')}, -${drop}%)`,
    ...(hasNotificationButtons ? { requireInteraction: true } : {}),
    ...(hasNotificationButtons ? { buttons: [{ title: 'View Deal' }] } : {}),
  });
}

export async function notifyPriceAppeared(product: TrackedProduct, price: number): Promise<void> {
  if (!hasNotifications) {
    incrementBadge();
    return;
  }
  const currency = product.currency ?? '$';
  await chrome.notifications.create(`appeared-${product.id}`, {
    type: 'basic',
    iconUrl: chrome.runtime.getURL('icons/icon128.png'),
    title: 'Price Available!',
    message: `${product.title} is now ${formatPrice(price, currency)}`,
    ...(hasNotificationButtons ? { requireInteraction: true } : {}),
    ...(hasNotificationButtons ? { buttons: [{ title: 'View Product' }] } : {}),
  });
}

export async function notifyDiscountDetected(
  product: TrackedProduct,
  salePrice: number,
  listPrice: number
): Promise<void> {
  if (!hasNotifications) {
    incrementBadge();
    return;
  }
  const currency = product.currency ?? '$';
  const discountPct = discountPercent(listPrice, salePrice);
  await chrome.notifications.create(`discount-${product.id}`, {
    type: 'basic',
    iconUrl: chrome.runtime.getURL('icons/icon128.png'),
    title: `Sale: ${product.title}`,
    message: `Now ${formatPrice(salePrice, currency)} (was ${formatPrice(listPrice, currency)}, -${discountPct}%)`,
    ...(hasNotificationButtons ? { requireInteraction: true } : {}),
    ...(hasNotificationButtons ? { buttons: [{ title: 'View Deal' }] } : {}),
  });
}

export function notifyVariantStockChange(
  product: TrackedProduct,
  variantKey: string,
  newStock: StockStatus,
  priority: 'high' | 'medium' | 'low'
): void {
  if (!hasNotifications) {
    incrementBadge();
    return;
  }
  const stockTitle = newStock === 'in_stock' ? 'Back in Stock!' : 'Stock Changed';
  chrome.notifications.create(`vstock-${product.id}-${variantKey}`, {
    type: 'basic',
    iconUrl: chrome.runtime.getURL('icons/icon128.png'),
    title: `${stockTitle}: ${variantKey}`,
    message: product.title,
    ...(hasNotificationButtons ? { requireInteraction: priority === 'high' } : {}),
    ...(hasNotificationButtons && newStock === 'in_stock'
      ? { buttons: [{ title: 'View Product' }] }
      : {}),
  });
}

export function notifyPageChanged(product: TrackedProduct): void {
  if (!hasNotifications) {
    incrementBadge();
    return;
  }
  chrome.notifications.create(`changed-${product.id}`, {
    type: 'basic',
    iconUrl: chrome.runtime.getURL('icons/icon128.png'),
    title: 'Page May Have Changed',
    message: `${product.title}: couldn't determine availability. Please check manually.`,
    ...(hasNotificationButtons ? { buttons: [{ title: 'View Product' }] } : {}),
  });
}

export function notifyProductGone(product: TrackedProduct): void {
  if (!hasNotifications) {
    incrementBadge();
    return;
  }
  chrome.notifications.create(`gone-${product.id}`, {
    type: 'basic',
    iconUrl: chrome.runtime.getURL('icons/icon128.png'),
    title: 'Product No Longer Available',
    message: `"${product.title}" page was removed. Price checks paused.`,
    ...(hasNotificationButtons ? { buttons: [{ title: 'View Product' }] } : {}),
  });
}
