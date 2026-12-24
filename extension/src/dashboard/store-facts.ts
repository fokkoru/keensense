import type { StoreProfile } from '../shared/types';

const STORE_TYPE = {
  single_brand: 'Shop of one brand',
  multi_brand: 'Shop with many brands',
  marketplace: 'Marketplace',
};

const regionNames = new Intl.DisplayNames('en', { type: 'region' });

export function storeKind({ intelligence }: StoreProfile): string {
  const type = intelligence?.storeType ? STORE_TYPE[intelligence.storeType] : '';
  const country = intelligence?.country ? regionNames.of(intelligence.country) : '';
  return [type, country].filter(Boolean).join(', ');
}

export function returnPolicyText({ returnPolicy }: StoreProfile): string {
  if (!returnPolicy) return '';
  const { days, freeReturn } = returnPolicy;
  return [days && `${days} days`, freeReturn && 'free of charge'].filter(Boolean).join(', ');
}

/** How many of the checks found a price, in percent; null before the first check. */
export function successRate({ technical }: StoreProfile): number | null {
  if (!technical) return null;
  const { extractionSuccessCount: found, extractionFailureCount: failed } = technical;
  return found + failed === 0 ? null : Math.round((found / (found + failed)) * 100);
}
