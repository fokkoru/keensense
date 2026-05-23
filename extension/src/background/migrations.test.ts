import { describe, it, expect } from 'vitest';
import { runMigrations, CURRENT_SCHEMA_VERSION } from './migrations';
import type { TrackedProduct } from '../shared/types';

describe('runMigrations', () => {
  it('exports CURRENT_SCHEMA_VERSION as 1', () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(1);
  });

  it('returns products unchanged for any version', () => {
    const products = [{ id: 'a' }, { id: 'b' }] as unknown as TrackedProduct[];

    const result = runMigrations(products, 0);

    expect(result.changed).toBe(false);
    expect(result.products).toBe(products);
  });
});
