import type { TrackedProduct } from '../shared/types';

export const CURRENT_SCHEMA_VERSION = 1;

export function runMigrations(
  products: TrackedProduct[],
  _version: number
): { products: TrackedProduct[]; changed: boolean } {
  return { products, changed: false };
}
