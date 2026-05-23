import { describe, it, expect } from 'vitest';
import type { CheckLogEntry, ExtractionMethod } from '../../shared/types';
import { inferEventType, deriveEntryTier, formatCheckLogError } from './logs-event';

function makeEntry(overrides: Partial<CheckLogEntry> = {}): CheckLogEntry {
  return {
    id: overrides.id ?? 'entry-1',
    productId: overrides.productId ?? 'p1',
    timestamp: overrides.timestamp ?? 1_700_000_000_000,
    acquisitionLayer: overrides.acquisitionLayer ?? 'network',
    attempts: overrides.attempts ?? [],
    resultPrice: overrides.resultPrice ?? null,
    resultCurrency: overrides.resultCurrency ?? null,
    resultMethod: overrides.resultMethod ?? null,
    error: overrides.error ?? null,
    durationMs: overrides.durationMs,
    triggeredBy: overrides.triggeredBy,
    checkStatus: overrides.checkStatus,
    httpStatus: overrides.httpStatus,
    technicalProfile: overrides.technicalProfile,
    layersAttempted: overrides.layersAttempted,
    htmlSnippet: overrides.htmlSnippet,
  };
}

describe('inferEventType', () => {
  it('classifies a price drop when new price falls > 0.5% below prior', () => {
    // Arrange
    const prior = makeEntry({ resultPrice: 100, checkStatus: 'completed' });
    const entry = makeEntry({ id: 'entry-2', resultPrice: 80, checkStatus: 'completed' });

    // Act
    const event = inferEventType(entry, prior);

    // Assert
    expect(event.kind).toBe('drop');
    expect(event.ok).toBe(true);
    expect(event.pct).toBeCloseTo(20, 5);
    expect(event.priorPrice).toBe(100);
    expect(event.newPrice).toBe(80);
  });

  it('classifies a price rise when new price rises > 0.5% above prior', () => {
    // Arrange
    const prior = makeEntry({ resultPrice: 100, checkStatus: 'completed' });
    const entry = makeEntry({ id: 'entry-2', resultPrice: 125, checkStatus: 'completed' });

    // Act
    const event = inferEventType(entry, prior);

    // Assert
    expect(event.kind).toBe('rise');
    expect(event.ok).toBe(true);
    expect(event.pct).toBeCloseTo(25, 5);
  });

  it('classifies identical prices as a successful check (no change)', () => {
    // Arrange
    const prior = makeEntry({ resultPrice: 50, checkStatus: 'completed' });
    const entry = makeEntry({ id: 'entry-2', resultPrice: 50, checkStatus: 'completed' });

    // Act
    const event = inferEventType(entry, prior);

    // Assert
    expect(event.kind).toBe('check');
    expect(event.ok).toBe(true);
  });

  it('classifies crashed checks as failing checks', () => {
    // Arrange
    const prior = makeEntry({ resultPrice: 50, checkStatus: 'completed' });
    const entry = makeEntry({ id: 'entry-2', checkStatus: 'crashed', resultPrice: null });

    // Act
    const event = inferEventType(entry, prior);

    // Assert
    expect(event.kind).toBe('check');
    expect(event.ok).toBe(false);
  });

  it('classifies first entry for a product with a price as a successful check', () => {
    // Arrange
    const entry = makeEntry({ resultPrice: 42, checkStatus: 'completed' });

    // Act
    const event = inferEventType(entry, null);

    // Assert
    expect(event.kind).toBe('check');
    expect(event.ok).toBe(true);
    expect(event.priorPrice).toBeNull();
  });

  it('classifies first entry for a product without a price as a failing check', () => {
    // Arrange
    const entry = makeEntry({ resultPrice: null, checkStatus: 'failed', error: 'fetch_failed' });

    // Act
    const event = inferEventType(entry, null);

    // Assert
    expect(event.kind).toBe('check');
    expect(event.ok).toBe(false);
  });
});

describe('formatCheckLogError', () => {
  it('maps permission_required to its grant-prompting label', () => {
    // Arrange
    const entry = makeEntry({ error: 'permission_required', checkStatus: 'failed' });

    // Act
    const label = formatCheckLogError(entry);

    // Assert
    expect(label).toBe('No access to this site — grant permission to resume checks');
  });

  it('returns null when the entry has no error', () => {
    // Arrange
    const entry = makeEntry({ error: null });

    // Act / Assert
    expect(formatCheckLogError(entry)).toBeNull();
  });
});

describe('deriveEntryTier', () => {
  it('maps platform_data to tier 1', () => {
    // Arrange
    const entry = makeEntry({ resultMethod: 'platform_data' as ExtractionMethod });

    // Act
    const tier = deriveEntryTier(entry);

    // Assert
    expect(tier).toEqual({ level: 1 });
  });

  it('promotes shopify + schema_jsonld from tier 2 to tier 1', () => {
    // Arrange
    const entry = makeEntry({
      resultMethod: 'schema_jsonld' as ExtractionMethod,
      technicalProfile: {
        platform: 'shopify',
        framework: null,
        botProtection: [],
        backgroundFetchBlocked: false,
      },
    });

    // Act
    const tier = deriveEntryTier(entry);

    // Assert
    expect(tier).toEqual({ level: 1 });
  });

  it('returns null for llm method (unclassified tier)', () => {
    // Arrange
    const entry = makeEntry({ resultMethod: 'llm' as ExtractionMethod });

    // Act
    const tier = deriveEntryTier(entry);

    // Assert
    expect(tier).toBeNull();
  });
});
