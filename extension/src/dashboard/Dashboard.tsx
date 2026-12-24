import { useEffect, useState } from 'preact/hooks';
import { MSG } from '../shared/messages';
import { applyTheme } from '../shared/theme-mode';
import { useCatalogSnapshot } from '../shared/use-catalog-snapshot';
import { ChecksIcon, ProductsIcon, SearchIcon, SettingsIcon, StoresIcon } from '../ui/icons';
import { useUndo } from '../ui/undo';
import { UndoBar } from '../ui/UndoBar';
import { ProductsPanel } from './components/ProductsPanel';
import { StoresPanel } from './components/StoresPanel';
import { LogsPanel } from './components/LogsPanel';
import { SettingsPanel } from './components/SettingsPanel';
import { TABS, hashLink, parseHash } from './tabs';

const TAB_ICON = {
  products: ProductsIcon,
  stores: StoresIcon,
  logs: ChecksIcon,
  settings: SettingsIcon,
};

const SITE = 'https://fokkoru.github.io/keensense';

export function Dashboard() {
  const [{ tab, params }, setRoute] = useState(() => parseHash());
  const [search, setSearch] = useState('');
  const undo = useUndo();
  const snapshot = useCatalogSnapshot();

  useEffect(() => {
    void chrome.runtime.sendMessage({ type: MSG.BADGE_CLEAR });
    const onHash = () => setRoute(parseHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => window.scrollTo(0, 0), [tab]);

  const theme = snapshot?.settings.theme;
  useEffect(() => applyTheme(theme), [theme]);

  return (
    <div class="shell">
      <header class="shell-header on-bright">
        <a class="shell-brand" href="#products">
          <img class="logo" src="icons/icon48.png" alt="" width="32" height="32" />
          KeenSense
        </a>
        <nav aria-label="Sections">
          {TABS.map(({ id, label }) => {
            const Icon = TAB_ICON[id];
            return (
              <a key={id} href={hashLink(id)} aria-current={tab === id ? 'page' : undefined}>
                <Icon />
                {label}
              </a>
            );
          })}
        </nav>
        {tab !== 'settings' && (
          <label class="shell-search">
            <SearchIcon />
            <input
              type="search"
              value={search}
              aria-label={tab === 'stores' ? 'Search stores' : 'Search products'}
              placeholder={tab === 'stores' ? 'Search stores' : 'Search products'}
              autocomplete="off"
              onInput={(e) => setSearch(e.currentTarget.value)}
            />
          </label>
        )}
      </header>

      <main class="shell-main">
        {!snapshot ? (
          <p class="hint shell-loading" role="status">
            Loading…
          </p>
        ) : tab === 'products' ? (
          <ProductsPanel
            snapshot={snapshot}
            params={params}
            search={search.trim()}
            onClearSearch={() => setSearch('')}
          />
        ) : tab === 'stores' ? (
          <StoresPanel snapshot={snapshot} selected={params.get('store')} search={search.trim()} />
        ) : tab === 'logs' ? (
          <LogsPanel snapshot={snapshot} params={params} search={search.trim()} />
        ) : (
          <SettingsPanel />
        )}
      </main>

      {undo && (
        <div class="shell-undo">
          <UndoBar key={undo.id} undo={undo} />
        </div>
      )}

      <footer class="shell-footer">
        <span>Version {chrome.runtime.getManifest().version}</span>
        <a href={`${SITE}/privacy.html`} target="_blank">
          Privacy
        </a>
        <a href={`${SITE}/terms.html`} target="_blank">
          Terms
        </a>
      </footer>
    </div>
  );
}
