import type { StockStatus } from './types';

const AVAILABILITY_MAP: Record<string, StockStatus> = {
  instock: 'in_stock',
  onlineonly: 'in_stock',
  instoreonly: 'in_stock',
  limitedavailability: 'in_stock',
  outofstock: 'out_of_stock',
  soldout: 'out_of_stock',
  backorder: 'back_order',
  madetoorder: 'back_order',
  preorder: 'back_order',
  presale: 'back_order',
  reserved: 'back_order',
  discontinued: 'discontinued',
};

export function normalizeAvailability(raw: string | undefined | null): StockStatus {
  if (!raw) return 'unknown';
  const key = raw
    .replace(/https?:\/\/schema\.org\//i, '')
    .replace(/[^a-zA-Z]/g, '')
    .toLowerCase();
  return AVAILABILITY_MAP[key] ?? 'unknown';
}

const TEXT_PATTERNS: Array<{ pattern: RegExp; status: StockStatus }> = [
  { pattern: /out\s+of\s+stock/i, status: 'out_of_stock' },
  { pattern: /sold\s+out/i, status: 'out_of_stock' },
  { pattern: /currently\s+unavailable/i, status: 'out_of_stock' },
  { pattern: /not\s+available/i, status: 'out_of_stock' },
  { pattern: /no\s+longer\s+available/i, status: 'out_of_stock' },
  { pattern: /temporarily\s+out/i, status: 'out_of_stock' },
  { pattern: /unavailable/i, status: 'out_of_stock' },
  { pattern: /back\s*order/i, status: 'back_order' },
  { pattern: /pre[-\s]?order/i, status: 'back_order' },
  { pattern: /ships\s+in\s+\d+/i, status: 'back_order' },
  { pattern: /discontinued/i, status: 'discontinued' },
  { pattern: /no\s+longer\s+manufactured/i, status: 'discontinued' },
  { pattern: /in\s+stock/i, status: 'in_stock' },
  { pattern: /\bavailable\b/i, status: 'in_stock' },
];

export function classifyText(text: string): StockStatus {
  const normalized = normalizeAvailability(text);
  if (normalized !== 'unknown') return normalized;
  const trimmed = text.trim();
  for (const { pattern, status } of TEXT_PATTERNS) {
    if (pattern.test(trimmed)) return status;
  }
  return 'unknown';
}
