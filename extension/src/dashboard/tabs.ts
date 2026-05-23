export type Tab = 'products' | 'lists' | 'stores' | 'logs' | 'settings';

export const TABS: { id: Tab; label: string }[] = [
  { id: 'products', label: 'Products' },
  { id: 'lists', label: 'Lists' },
  { id: 'stores', label: 'Stores' },
  { id: 'logs', label: 'Logs' },
  { id: 'settings', label: 'Settings' },
];

export interface HashState {
  tab: Tab;
  params: URLSearchParams;
}

export function parseHash(): HashState {
  const hash = window.location.hash.slice(1);
  const qIdx = hash.indexOf('?');
  const tabPart = (qIdx >= 0 ? hash.slice(0, qIdx) : hash) as Tab;
  const queryPart = qIdx >= 0 ? hash.slice(qIdx + 1) : '';
  return {
    tab: TABS.some((t) => t.id === tabPart) ? tabPart : 'products',
    params: new URLSearchParams(queryPart),
  };
}

export function getTabFromHash(): Tab {
  return parseHash().tab;
}

const PRODUCT_FILTERS = ['drops', 'degraded', 'errors', 'lowstock', 'attarget', 'paused'] as const;
export type ProductFilter = (typeof PRODUCT_FILTERS)[number];

export function parseProductFilter(raw: string | null): ProductFilter | null {
  return PRODUCT_FILTERS.includes(raw as ProductFilter) ? (raw as ProductFilter) : null;
}

export const ALL_LISTS_ID = '__all__';
export type ListSelection = string | typeof ALL_LISTS_ID;

export function parseProductListSelection(
  raw: string | null,
  lists: { id: string }[]
): ListSelection | null {
  if (!raw) return null;
  if (raw === ALL_LISTS_ID) return ALL_LISTS_ID;
  return lists.some((l) => l.id === raw) ? raw : null;
}

export const PRODUCT_SORTS = ['drop', 'alpha', 'cheap', 'expensive', 'recent', 'store'] as const;
export type ProductSort = (typeof PRODUCT_SORTS)[number];

export function parseProductSort(raw: string | null): ProductSort {
  return PRODUCT_SORTS.includes(raw as ProductSort) ? (raw as ProductSort) : 'drop';
}

export function setProductSort(params: URLSearchParams, next: ProductSort) {
  const updated = new URLSearchParams(params);
  if (next === 'drop') {
    updated.delete('sort');
  } else {
    updated.set('sort', next);
  }
  navigateHash('products', updated.size ? updated : undefined);
}

export function navigateHash(
  tab: Tab,
  queryParams?: URLSearchParams | Record<string, string>,
  replace = false
) {
  const qs =
    queryParams &&
    [...(queryParams instanceof URLSearchParams ? queryParams : new URLSearchParams(queryParams))]
      .length
      ? '?' + new URLSearchParams(queryParams as Record<string, string>).toString()
      : '';
  if (replace) {
    history.replaceState(null, '', '#' + tab + qs);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  } else {
    window.location.hash = tab + qs;
  }
}

export function clearHashParam(tab: Tab, params: URLSearchParams, key: string) {
  const next = new URLSearchParams(params);
  next.delete(key);
  navigateHash(tab, next.size ? next : undefined);
}

export type LogEventTypeFilter = 'drop' | 'rise' | 'check' | 'tier' | 'alert';
export type LogRangeFilter = 'today' | 'yesterday';

const LOG_EVENT_TYPES: readonly LogEventTypeFilter[] = ['drop', 'rise', 'check', 'tier', 'alert'];
const LOG_RANGES: readonly LogRangeFilter[] = ['today', 'yesterday'];

export interface LogsFilter {
  productId: string | null;
  host: string | null;
  list: string | null;
  type: LogEventTypeFilter | null;
  range: LogRangeFilter | null;
}

export function parseLogsFilter(params: URLSearchParams): LogsFilter {
  const typeRaw = params.get('type');
  const rangeRaw = params.get('range');
  return {
    productId: params.get('productId') ?? null,
    host: params.get('host') ?? null,
    list: params.get('list') ?? null,
    type: LOG_EVENT_TYPES.includes(typeRaw as LogEventTypeFilter)
      ? (typeRaw as LogEventTypeFilter)
      : null,
    range: LOG_RANGES.includes(rangeRaw as LogRangeFilter) ? (rangeRaw as LogRangeFilter) : null,
  };
}

export function logsFilterToParams(filter: LogsFilter): Record<string, string> {
  const out: Record<string, string> = {};
  if (filter.productId) out.productId = filter.productId;
  if (filter.host) out.host = filter.host;
  if (filter.list) out.list = filter.list;
  if (filter.type) out.type = filter.type;
  if (filter.range) out.range = filter.range;
  return out;
}

export function toggleProductFilter(params: URLSearchParams, next: ProductFilter) {
  const current = parseProductFilter(params.get('filter'));
  const updated = new URLSearchParams(params);
  if (current === next) {
    updated.delete('filter');
  } else {
    updated.set('filter', next);
  }
  navigateHash('products', updated.size ? updated : undefined);
}

/** Sets the active list selection while preserving the filter param.
 *  Passing null clears the list selection. */
export function setProductListSelection(params: URLSearchParams, next: ListSelection | null) {
  const updated = new URLSearchParams(params);
  if (next == null) {
    updated.delete('list');
  } else {
    updated.set('list', next);
  }
  navigateHash('products', updated.size ? updated : undefined);
}
