export type Tab = 'products' | 'stores' | 'logs' | 'settings';

export const TABS: { id: Tab; label: string }[] = [
  { id: 'products', label: 'Products' },
  { id: 'stores', label: 'Stores' },
  { id: 'logs', label: 'Checks' },
  { id: 'settings', label: 'Settings' },
];

export interface Route {
  tab: Tab;
  params: URLSearchParams;
}

export function parseHash(hash = window.location.hash): Route {
  const [name, query] = hash.slice(1).split('?');
  return {
    tab: TABS.find((tab) => tab.id === name)?.id ?? 'products',
    params: new URLSearchParams(query),
  };
}

/** The link to a tab, or to the same tab with some parameters changed (`null` removes one). */
export function hashLink(
  tab: Tab,
  changes: Record<string, string | null> = {},
  from?: URLSearchParams
): string {
  const params = new URLSearchParams(from);
  for (const [key, value] of Object.entries(changes)) {
    if (value === null) params.delete(key);
    else params.set(key, value);
  }
  return `#${tab}${params.size > 0 ? `?${params}` : ''}`;
}
