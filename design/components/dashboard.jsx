// Dashboard — full page extension dashboard

const { useState: useState2 } = React;

function FavBadge({ store, color }) {
  return <span className="favicon" style={{ background: color }}>{store[0]}</span>;
}

function ProductRow({ p, onViewLogs }) {
  const delta = ((p.now - p.prev) / p.prev) * 100;
  const abs = (p.now - p.prev).toFixed(2);
  const deltaClass = delta < 0 ? 'delta-down' : delta > 0 ? 'delta-up' : 'delta-flat';
  const deltaIcon = delta < 0 ? 'down' : delta > 0 ? 'up' : null;
  const sparkColor = delta < 0 ? 'var(--green-strong)' : delta > 0 ? 'var(--hot-strong)' : 'var(--text-dim)';
  const [menuOpen, setMenuOpen] = useState2(false);
  const stockLow = /low/i.test(p.stock);
  const stockOut = /out/i.test(p.stock);
  const stockTone = stockOut ? 'out' : stockLow ? 'low' : 'ok';
  const paused = !!p.paused;
  const pauseReason = p.paused; // 'user' | 'page' | 'stock' | undefined
  const pauseLabel = pauseReason === 'page'
    ? <>Page gone · <span className="tabular">3d ago</span></>
    : pauseReason === 'stock'
      ? <>Discontinued · <span className="tabular">Apr 28</span></>
      : <>Paused by you · <span className="tabular">2h ago</span></>;
  const pauseGlyph = pauseReason === 'page' ? 'page-x' : pauseReason === 'stock' ? 'archive' : 'pause';
  const pausePillKind = pauseReason === 'page' ? 'is-paused-page' : pauseReason === 'stock' ? 'is-paused-stock' : 'is-paused';
  const pausePillLabel = pauseReason === 'page' ? 'Page gone' : pauseReason === 'stock' ? 'Discontinued' : 'Paused';

  return (
    <div className={`prod ${paused ? 'is-paused' : delta < 0 ? 'drop' : ''} ${menuOpen ? 'menu-open' : ''}`}>
      <div className="prod-thumb-wrap">
        <div className="prod-thumb" style={{ background: p.thumb, display:'grid', placeItems:'center', color:'rgba(255,255,255,0.85)', fontSize: 10, fontWeight: 700, letterSpacing: '0.05em' }}>{p.thumbLabel}</div>
        {paused
          ? <span className="prod-paused-glyph"><Icon name={pauseGlyph} size={18} stroke={2}/></span>
          : <span className={`prod-stock-dot stock-${stockTone}`} title={p.stock}/>}
      </div>
      <div className="prod-body">
        <div className="prod-title">{p.title}</div>
        <div className="prod-meta">
          <FavBadge store={p.store} color={p.storeColor}/>
          <span>{p.store}</span>
          <span className="identity-dot">·</span>
          {p.variant && !paused && <><span className="prod-variant">{p.variant}</span><span className="identity-dot">·</span></>}
          <span className="chip-list-inline" style={{ '--accent': p.listColor }}>
            <span className="list-dot"/>{p.list}
          </span>
        </div>
        <div className="prod-submeta tabular">
          {paused
            ? <span className="prod-paused-reason">{pauseLabel}</span>
            : <>Checked {p.lastCheck} · <span className={`stock-text stock-${stockTone}`}>{p.stock}</span></>}
        </div>
      </div>

      <div className="prod-spark">
        <div className="prod-spark-label">{paused ? 'Frozen' : '30 days'}</div>
        <Spark points={p.history} color={paused ? 'var(--text-dim)' : sparkColor} width={140} height={36}/>
      </div>

      <div className="prod-price">
        <div className="prod-price-now">${p.now.toFixed(2)}</div>
        {paused
          ? <>
              <div className="prod-price-was tabular" style={{ marginTop: 2 }}>low ${p.low.toFixed(0)} · high ${p.high.toFixed(0)}</div>
            </>
          : <>
              {delta !== 0 && (
                <div className={`prod-price-delta ${deltaClass}`}>
                  {deltaIcon && <Icon name={deltaIcon} size={10} stroke={3}/>}
                  {Math.abs(delta).toFixed(0)}% · ${Math.abs(abs)}
                </div>
              )}
              {delta !== 0 && <div className="prod-price-was">was <span>${p.prev.toFixed(2)}</span></div>}
              {delta === 0 && <div className="prod-price-was tabular">low ${p.low.toFixed(0)} · high ${p.high.toFixed(0)}</div>}
            </>}
      </div>

      <div className="prod-more-wrap">
        <button className={`prod-more ${menuOpen ? 'active' : ''}`} title="More" onClick={(e) => { e.stopPropagation(); setMenuOpen(o => !o); }}><Icon name="more-v" size={16}/></button>
        {menuOpen && (
          <>
            <div className="prod-menu-scrim" onClick={() => setMenuOpen(false)}/>
            <div className="prod-menu prod-menu-v2" role="menu">
              {/* Primary — navigation */}
              <button className="prod-menu-item primary" role="menuitem" onClick={() => setMenuOpen(false)}>
                <Icon name="external" size={14} stroke={2}/>
                <span className="pmi-label">Open product</span>
                <span className="pmi-hint tabular">{p.storeHost}</span>
              </button>
              <button className="prod-menu-item primary" role="menuitem" onClick={() => { setMenuOpen(false); onViewLogs && onViewLogs(p.id); }}>
                <Icon name="logs" size={14} stroke={2}/>
                <span className="pmi-label">View in logs</span>
                <span className="pmi-hint">{p.method}</span>
              </button>

              <div className="prod-menu-sep"/>

              {/* Secondary — tracking config */}
              <button className="prod-menu-item" role="menuitem">
                <Icon name="bell" size={14} stroke={2}/>
                <span className="pmi-label">Edit target price</span>
              </button>
              <button className="prod-menu-item" role="menuitem">
                <Icon name="tag" size={14} stroke={2}/>
                <span className="pmi-label">Move to list…</span>
              </button>

              <div className="prod-menu-sep"/>
              <button className="prod-menu-item danger" role="menuitem">
                <Icon name="x" size={14} stroke={2}/>
                <span className="pmi-label">Stop tracking</span>
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function DashSidebar() {
  const lists = window.SENSE_DATA.LISTS;
  const [active, setActive] = useState2('all');
  return (
    <aside className="side">
      <div>
        <div className="side-sec-title">Lists</div>
        <div className="side-list" style={{ marginTop: 8 }}>
          {lists.map(l => (
            <div key={l.id} className={`side-item ${active===l.id?'active':''}`} onClick={() => setActive(l.id)}>
              {l.isDrops
                ? <span className="side-item-dot" style={{ background:'var(--green-strong)', boxShadow:'0 0 8px var(--green-strong)' }}/>
                : <span className="side-item-dot" style={{ background: l.color }}/>
              }
              <span style={{ flex: 1, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{l.name}</span>
              <span className="side-item-count">{l.count}</span>
            </div>
          ))}
        </div>
      </div>
      <button className="side-new"><Icon name="plus" size={12} stroke={2.5}/> New list</button>

      <div>
        <div className="side-sec-title">Filters</div>
        <div className="side-list" style={{ marginTop: 8 }}>
          <div className="side-item"><Icon name="down" size={13} stroke={2.5}/><span style={{ flex:1 }}>Price dropped</span><span className="side-item-count">7</span></div>
          <div className="side-item"><Icon name="alert" size={13} stroke={2.5}/><span style={{ flex:1 }}>Low stock</span><span className="side-item-count">3</span></div>
          <div className="side-item"><Icon name="bell" size={13} stroke={2.5}/><span style={{ flex:1 }}>At target</span><span className="side-item-count">2</span></div>
        </div>
      </div>
    </aside>
  );
}

function Dashboard({ initialTab } = {}) {
  const { PRODUCTS, STORES } = window.SENSE_DATA;
  const [tab, setTab] = useState2(() => {
    if (initialTab) return initialTab;
    if (typeof location === 'undefined') return 'stores';
    if (location.hash === '#settings') return 'settings';
    if (location.hash === '#products') return 'products';
    return 'stores';
  });
  const [logsFilter, setLogsFilter] = useState2(null);

  const goToLogsFor = (patch) => {
    setLogsFilter(patch);
    setTab('logs');
    // scroll dash into view smoothly
    requestAnimationFrame(() => {
      const el = document.querySelector('.dash-inner');
      if (el) el.scrollTo?.({ top: 0 });
    });
  };

  // Scoped search placeholder per tab — search means different things per context
  const searchPlaceholder = {
    products: 'Search 48 products…',
    lists:    'Search 7 lists…',
    stores:   'Search 12 stores…',
    logs:     'Search logs…',
    settings: null,
  }[tab];

  // Tab-specific primary action — only when a real action exists for that tab.
  // Products: tracking happens via the popup on a product page, not via URL here.
  // Stores: stores appear automatically when you track products — no manual add.
  // Lists: creation happens via the "New list" card on the lists grid itself.
  // Logs: read-only history.
  const TabAction = () => null;

  return (
    <div className="dash">
      {/* Unified template header — brand · tabs · contextual actions · page-nav */}
      <div className="tpl-header">
        <div className="tpl-header-brand">
          <div className="tpl-header-mark"><img src="assets/icon128.png" alt="" width="22" height="22"/></div>
          <div className="tpl-header-name">
            keensense
            <span className="llm-badge">AI</span>
          </div>
          <span className="tpl-header-sep">/</span>
          <span className="tpl-header-sub">price tracker</span>
        </div>

        <div className="tpl-header-tabs">
          {[
            { id: 'products', label: 'Products', count: 48, icon: 'bag' },
            { id: 'lists', label: 'Lists', count: 7, icon: 'list' },
            { id: 'stores', label: 'Stores', count: 12, icon: 'store' },
            { id: 'logs', label: 'Logs', count: null, icon: 'logs' },
            { id: 'settings', label: 'Settings', count: null, icon: 'settings' },
          ].map(t => (
            <button key={t.id} className={`dash-tab ${tab===t.id?'active':''}`} onClick={() => { setTab(t.id); if (t.id === 'logs') setLogsFilter(null); }}>
              <Icon name={t.icon} size={14} stroke={2}/>
              {t.label}
              {t.count != null && <span className="dash-tab-count">{t.count}</span>}
            </button>
          ))}
        </div>

        <div className="tpl-header-right">
          {searchPlaceholder && (
            <div className="search search-compact">
              <Icon name="search" size={13}/>
              <span style={{ flex:1 }}>{searchPlaceholder}</span>
              <span className="search-kbd kbd">⌘K</span>
            </div>
          )}
          <TabAction/>
        </div>
      </div>

      <div className="dash-inner">

        {/* PRODUCTS TAB */}
        {tab === 'products' && <>
        <div className="dash-toolbar">
          <div className="stat-strip">
            <span className="stat-chip"><span className="stat-dot green"></span>7 <strong>price drops</strong></span>
            <span className="stat-chip"><span className="stat-dot cyan"></span>48 <strong>tracked</strong></span>
            <span className="stat-chip"><span className="stat-dot blue"></span>12 <strong>stores</strong></span>
            <span className="stat-chip"><span className="stat-dot amber"></span>3 <strong>low stock</strong></span>
          </div>
          <div className="toolbar-actions">
            <button className="btn-ghost"><Icon name="tag" size={13} stroke={2.5}/>Sort · Biggest drop</button>
          </div>
        </div>

        <div className="dash-grid">
          <DashSidebar/>
          <div>
            <div className="prod-list">
              {PRODUCTS.map(p => <ProductRow key={p.id} p={p} onViewLogs={(productId) => goToLogsFor({ productId })}/>)}
            </div>
          </div>
        </div>
        </>}

        {/* STORES TAB */}
        {tab === 'stores' && (
          <div className="dash-grid">
            <DashSidebar/>
            <div>
              <StoresView
                onViewLogs={(host) => goToLogsFor({ host })}
              />
            </div>
          </div>
        )}

        {/* LOGS TAB */}
        {tab === 'logs' && <LogsView initialFilter={logsFilter}/>}

        {/* LISTS TAB */}
        {tab === 'lists' && <ListsView onViewLogs={(productId) => goToLogsFor({ productId })}/>}

        {/* SETTINGS TAB */}
        {tab === 'settings' && <SettingsView/>}
      </div>
    </div>
  );
}

Object.assign(window, { Dashboard, ProductRow, DashSidebar, FavBadge });
