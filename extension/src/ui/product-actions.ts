import { MSG } from '../shared/messages';
import { changeProduct, updateProduct } from '../shared/storage';
import type { TrackedProduct } from '../shared/types';
import { resumed } from '../domain/product-status';

export function checkNow(productId: string): void {
  chrome.runtime.sendMessage({ type: MSG.FORCE_CHECK_ONE, productId }).catch(() => {});
}

export function checkAll(): void {
  chrome.runtime.sendMessage({ type: MSG.FORCE_CHECK }).catch(() => {});
}

export async function pause(product: TrackedProduct): Promise<void> {
  await updateProduct(product.id, { pausedReason: 'user' });
}

export async function resume(product: TrackedProduct): Promise<void> {
  await changeProduct(product.id, resumed);
  checkNow(product.id);
}

const siteAccess = (url: string) => ({ origins: [`${new URL(url).origin}/*`] });

export function hasSiteAccess(url: string): Promise<boolean> {
  return chrome.permissions.contains(siteAccess(url));
}

/** Asks the browser for access to the shop. False when the user refuses. */
export async function requestSiteAccess(url: string): Promise<boolean> {
  try {
    return await chrome.permissions.request(siteAccess(url));
  } catch {
    return false;
  }
}

export async function grantAndResume(product: TrackedProduct): Promise<void> {
  // `permissions.onAdded` stays silent when the access was there already.
  if (await requestSiteAccess(product.url)) {
    await chrome.runtime.sendMessage({ type: MSG.RESUME_PERMITTED });
  }
}

export function dashboardUrl(hash: string): string {
  return chrome.runtime.getURL(`dashboard.html#${hash}`);
}

export function productHash(productId: string): string {
  return `products?id=${encodeURIComponent(productId)}`;
}
