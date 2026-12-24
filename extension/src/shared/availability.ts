import type { StockStatus } from './types';

const AVAILABILITY_MAP: Record<string, StockStatus> = {
  instock: 'in_stock',
  onlineonly: 'in_stock',
  instoreonly: 'in_stock',
  limitedavailability: 'in_stock',
  outofstock: 'out_of_stock',
  oos: 'out_of_stock', // Open Graph product:availability
  soldout: 'out_of_stock',
  backorder: 'back_order',
  madetoorder: 'back_order',
  preorder: 'back_order',
  presale: 'back_order',
  reserved: 'back_order',
  discontinued: 'discontinued',
};

/** Accepts any JSON-LD spelling: a bare name, a URL, `{"@id": …}` or an array of these. */
export function normalizeAvailability(raw: unknown): StockStatus {
  if (Array.isArray(raw)) return normalizeAvailability(raw[0]);
  if (typeof raw === 'object' && raw !== null) {
    return normalizeAvailability((raw as { '@id'?: unknown })['@id']);
  }
  if (typeof raw !== 'string') return 'unknown';
  const key = raw
    .trim()
    .replace(/^.*schema\.org\//i, '')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toLowerCase();
  return AVAILABILITY_MAP[key] ?? 'unknown';
}

const MOST_AVAILABLE_FIRST: StockStatus[] = [
  'in_stock',
  'back_order',
  'unknown',
  'out_of_stock',
  'discontinued',
];

/** Stock of a whole made of parts: it can be bought when any part can. */
export function combineAvailability(parts: StockStatus[]): StockStatus {
  return MOST_AVAILABLE_FIRST.find((status) => parts.includes(status)) ?? 'unknown';
}

const ALMOST_SOLD_OUT =
  /(?<!\p{L})(?:almost|nearly|bientôt|presque|fast|bald|bijna|casi|quasi|quase|prawie|snart|nästan)\s+(?:en\s+)?(?:sold\s+out|out\s+of\s+stock|rupture|épuisé|ausverkauft|vergriffen|uitverkocht|agotado|esaurito|esgotado|wyprzedan|slutsåld|slut\s+i\s+lager)/giu;

/** Says that the item is not in stock now: "back in stock soon", "email me when available". */
const IN_STOCK_LATER =
  /\bnot\s+yet\s+(?:in\s+stock|available)|\b(?:when|once|until|expected|will\s+be)(?:\s+[\w'’]+){0,4}?\s+(?:in\s+stock|available)|\b(?:in\s+stock|available)\s+(?:again\s+)?soon|\bavailable\s+(?:from|on|in\s+\d+\s*(?:days?|weeks?|months?))\b/gi;

const shipsIn = (unit: string) =>
  new RegExp(
    `ships\\s+in\\s+\\d+(?:\\s*(?:-|–|to)\\s*\\d+)?\\s*(?:(?:business|working)\\s+)?(?:${unit})\\b`,
    'i'
  );

const SHIPS_IN_DAYS = shipsIn('days?|hours?|hrs?|h');

// Checked in order: "no longer available" and "indisponible" contain the in-stock words.
const TEXT_PATTERNS: Array<{ pattern: RegExp; status: StockStatus }> = [
  {
    pattern:
      /out\s+of\s+stock|sold\s+out|(?:\bnot|n['’]t|\bno\s+longer)\s+(?:currently\s+)?(?:in\s+stock|available)|\bin\s+stock\s*:\s*0\b|\b0\s+in\s+stock|temporarily\s+out|unavailable/i,
    status: 'out_of_stock',
  },
  // French
  {
    pattern: /rupture|(?:hors|plus\s+en|pas\s+en)\s+stock|épuisé|indisponible/i,
    status: 'out_of_stock',
  },
  // German
  {
    pattern:
      /ausverkauft|vergriffen|nicht\s+(?:mehr\s+)?(?:auf\s+lager|vorrätig|verfügbar|lieferbar)/i,
    status: 'out_of_stock',
  },
  // Spanish, Portuguese, Italian
  {
    pattern:
      /agotado|sin\s+stock|no\s+disponible|esgotado|indisponível|sem\s+(?:stock|estoque)|esaurito|non\s+disponibile/i,
    status: 'out_of_stock',
  },
  // Dutch, Polish, Swedish
  {
    pattern:
      /uitverkocht|niet\s+(?:meer\s+)?(?:op\s+voorraad|leverbaar|beschikbaar)|niedostępny|wyprzedan|brak\s+w\s+magazynie|slutsåld|slut\s+i\s+lager/i,
    status: 'out_of_stock',
  },
  { pattern: /back\s*order/i, status: 'back_order' },
  { pattern: /pre[-\s]?order|précommande|vorbestell/i, status: 'back_order' },
  { pattern: /discontinued/i, status: 'discontinued' },
  { pattern: /no\s+longer\s+manufactured/i, status: 'discontinued' },
  { pattern: /in\s+stock|\blow\s+stock|\bonly\s+[1-9]\d*\s+left\b/i, status: 'in_stock' },
  { pattern: shipsIn('weeks?|months?'), status: 'back_order' },
  { pattern: SHIPS_IN_DAYS, status: 'in_stock' },
  // Only alone or before a comma or full stop: "ej i lager", "En stock : 0" are not in stock.
  {
    pattern:
      /^(?:en\s+stock|auf\s+lager|op\s+voorraad|em\s+(?:stock|estoque)|i\s+lager)\s*(?:$|[.,!])/i,
    status: 'in_stock',
  },
  { pattern: /\bavailable\b/i, status: 'in_stock' },
];

export function classifyText(text: string): StockStatus {
  const normalized = normalizeAvailability(text);
  if (normalized !== 'unknown') return normalized;
  const trimmed = text.replace(ALMOST_SOLD_OUT, '').trim();
  const now = trimmed.replace(IN_STOCK_LATER, '');
  for (const { pattern, status } of TEXT_PATTERNS) {
    if (!pattern.test(status === 'out_of_stock' ? trimmed : now)) continue;
    // "Ships in 2 days when back in stock"
    return pattern === SHIPS_IN_DAYS && now !== trimmed ? 'back_order' : status;
  }
  return text.trim() === trimmed ? 'unknown' : 'in_stock';
}

/** Words of a name when more follows: "Available Light", "Discontinued Edition". */
const NAME_START = /\b(?:available|discontinued|pre[-\s]?order|back\s*order)\b(?=.*[\p{L}\d])/giu;

function readNote(text: string): StockStatus {
  const stock = classifyText(text);
  // "Not available online" is no name.
  return stock === 'out_of_stock' ? stock : classifyText(text.replace(NAME_START, ''));
}

/** Splits "M - Only 2 left" into the option and its stock, so the option still matches later. */
export function splitStockNote(label: string): { value: string; stock: StockStatus } {
  const afterSeparator = label.match(/[-–—|(:,]\s*([^-–—|(:,)]+)\)?\s*$/)?.[1] ?? '';
  const stock = [label, afterSeparator].map(readNote).find((s) => s !== 'unknown');
  if (!stock) return { value: label, stock: 'unknown' };

  // The shortest ending that says the same: "Sold out" of "30 - 32 sold out"
  const starts = Array.from(label.matchAll(/(?<=[\s\-–—|(:,])[^\s\-–—|(:,]/g), (m) => m.index);
  const start = starts.reverse().find((i) => readNote(label.slice(i)) === stock) ?? 0;
  const value = label
    .slice(0, start)
    .replace(/[\s\-–—|(:,]+(?:currently|temporarily)?[\s\-–—|(:,]*$/i, '')
    // The count of "10 in stock", but not the 32 of "30 - 32 in stock"
    .replace(/\s*(?:\(|(?<!\d\s*)[-–—|:,])\s*\d+$/, '');
  return { value: value || label, stock };
}
