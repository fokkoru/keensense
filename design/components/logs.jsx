// Logs view — activity feed grouped by time, with filters + deep-link entrypoints

const { useState: useStateLog, useMemo: useMemoLog } = React;

// Event-type → visual treatment
const EVENT_META = {
  drop:  { label: 'Price drop',  color: 'var(--green-strong)', bg: 'var(--green-bg)',  icon: 'down'    },
  rise:  { label: 'Price rise',  color: 'var(--hot-strong)',   bg: 'var(--hot-bg)',    icon: 'up'      },
  check: { label: 'Check',       color: 'var(--text-dim)',     bg: 'var(--surface-raised)', icon: 'sparkle' },
  tier:  { label: 'Tier change', color: 'var(--accent)',       bg: 'var(--accent-bg)', icon: 'logs'    },
  alert: { label: 'Alert',       color: 'var(--hot-strong)',   bg: 'var(--hot-bg)',    icon: 'bell'    },
};

// A log row renders differently per type: the RIGHT column carries the event's "payload"
function LogRow({ ev, onFilter, isExpanded, onToggleExpand }) {
  const meta = EVENT_META[ev.type];
  const P = ev.productId ? window.SENSE_DATA.PRODUCTS.find(p => p.id === ev.productId) : null;
  const expandable = !!ev.detail;

  return (
    <>
    <div
      className={`log-row log-${ev.type} ${ev.ok === false ? 'log-error' : ''} ${expandable ? 'expandable' : ''} ${isExpanded ? 'is-expanded' : ''}`}
      onClick={expandable ? (e) => { if (e.target.closest('button,a')) return; onToggleExpand(ev.id); } : undefined}
      role={expandable ? 'button' : undefined}
      tabIndex={expandable ? 0 : undefined}
      onKeyDown={expandable ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onToggleExpand(ev.id); } } : undefined}
    >
      {/* Time rail */}
      <div className="log-time tabular" title={ev.time}>{ev.t}</div>

      {/* Event glyph */}
      <div className="log-glyph" style={{ background: meta.bg, color: meta.color }}>
        <Icon name={meta.icon} size={13} stroke={2.5}/>
      </div>

      {/* Body */}
      <div className="log-body">
        <div className="log-title-row">
          <span className="log-title">{ev.title}</span>
          {ev.ok === false && <span className="log-tag log-tag-err">Failed</span>}
          {ev.type === 'tier' && (
            <span className="log-tag log-tag-neutral">
              Tier {ev.from} <Icon name="arrow-right" size={10} stroke={2.5}/> Tier {ev.to}
            </span>
          )}
          {ev.type === 'check' && ev.ok && (
            <span className="log-tag log-tag-neutral">T{ev.tier} · {ev.tierLabel}</span>
          )}
          {ev.type === 'alert' && (
            <span className="log-tag log-tag-amber">{ev.channel}</span>
          )}
        </div>
        <div className="log-meta">
          {P && <button className="log-chip log-chip-prod" onClick={() => onFilter({ productId: P.id })} title="Filter logs to this product">
            <span className="log-thumb" style={{ background: P.thumb }}></span>
            <span className="log-chip-text">{P.title}</span>
          </button>}
          {!P && ev.type === 'tier' && (
            <span className="log-chip log-chip-dim">
              <Icon name="store" size={10} stroke={2}/>{ev.host}
            </span>
          )}
          <span className="log-sep">·</span>
          <button className="log-chip log-chip-store" onClick={() => onFilter({ host: ev.host })} title="Filter logs to this store">
            <span className="log-favicon" style={{ background: storeColor(ev.store) }}>{ev.store[0]}</span>
            {ev.store}
          </button>
          {ev.list && (<>
            <span className="log-sep">·</span>
            <button className="log-chip log-chip-list" onClick={() => onFilter({ list: ev.list })} style={{ '--accent': ev.listColor }}>
              <span className="log-list-swatch"/>{ev.list}
            </button>
          </>)}
          {ev.method && (<>
            <span className="log-sep">·</span>
            <span className="log-chip log-chip-method">{ev.method}</span>
          </>)}
          {typeof ev.latencyMs === 'number' && (<>
            <span className="log-sep">·</span>
            <span className="log-chip log-chip-method tabular">{ev.latencyMs < 1000 ? `${ev.latencyMs}ms` : `${(ev.latencyMs/1000).toFixed(2)}s`}</span>
          </>)}
        </div>
        {ev.note && <div className="log-note">{ev.note}</div>}
        {ev.message && <div className="log-note log-note-amber">“{ev.message}”</div>}
      </div>

      {/* Right payload */}
      <div className="log-payload">
        {(ev.type === 'drop' || ev.type === 'rise') && (
          <div className="log-delta">
            <div className={`log-delta-chip ${ev.type === 'drop' ? 'delta-down' : 'delta-up'}`}>
              <Icon name={ev.type === 'drop' ? 'down' : 'up'} size={11} stroke={3}/>
              {Math.abs(ev.pct).toFixed(1)}%
            </div>
            <div className="log-prices tabular">
              <span className="log-price-old">${ev.old.toFixed(2)}</span>
              <Icon name="arrow-right" size={10} stroke={2.5}/>
              <span className="log-price-new">${ev.now.toFixed(2)}</span>
            </div>
          </div>
        )}
        {ev.type === 'check' && ev.ok && (
          <div className="log-pill log-pill-ok tabular">
            <span className="log-pill-dot"></span>200 OK
          </div>
        )}
        {ev.type === 'check' && !ev.ok && (
          <div className="log-pill log-pill-err tabular">
            <span className="log-pill-dot"></span>429 · Retry in 15m
          </div>
        )}
        {ev.type === 'tier' && (
          <div className="log-tier-bars">
            <span className={`log-tier-bar ${ev.from === 1 ? 'was' : ''} ${ev.to === 1 ? 'is' : ''}`}>T1</span>
            <span className={`log-tier-bar ${ev.from === 2 ? 'was' : ''} ${ev.to === 2 ? 'is' : ''}`}>T2</span>
            <span className={`log-tier-bar ${ev.from === 3 ? 'was' : ''} ${ev.to === 3 ? 'is' : ''}`}>T3</span>
          </div>
        )}
        {ev.type === 'alert' && (
          <div className="log-pill log-pill-amber">
            <Icon name="bell" size={11} stroke={2.5}/>Delivered
          </div>
        )}
        {expandable && (
          <span className="log-expand-caret" aria-hidden="true">
            <Icon name="chevron-down" size={12} stroke={2.5}/>
          </span>
        )}
      </div>
    </div>
    {isExpanded && expandable && <LogDetail detail={ev.detail}/>}
    </>
  );
}

function storeColor(name) {
  const map = {
    'Bazaar': '#ff9900',
    'SSENSE': '#000000',
    'Blue Bottle': '#1d4ed8',
    'Aer': '#111827',
    'LEGO': '#d91f27',
    'Best Buy': '#0046be',
  };
  return map[name] || '#6b7280';
}

function LogsView({ initialFilter }) {
  const { PRODUCTS, STORES, LISTS, LOGS } = window.SENSE_DATA;
  const [filters, setFilters] = useStateLog(initialFilter || {});
  const [expandedId, setExpandedId] = useStateLog(() => {
    const firstWithDetail = LOGS.find(l => l.detail);
    return firstWithDetail ? firstWithDetail.id : null;
  });
  const toggleExpand = (id) => setExpandedId(cur => cur === id ? null : id);

  // Apply filters
  const filtered = useMemoLog(() => LOGS.filter(ev => {
    if (filters.productId && ev.productId !== filters.productId) return false;
    if (filters.host && ev.host !== filters.host) return false;
    if (filters.list && ev.list !== filters.list) return false;
    if (filters.type && ev.type !== filters.type) return false;
    if (filters.range === 'today' && ev.group !== 'today') return false;
    if (filters.range === 'yesterday' && ev.group !== 'yesterday') return false;
    return true;
  }), [filters]);

  const groups = [
    { key: 'today',     label: 'Today',       sub: 'Apr 20' },
    { key: 'yesterday', label: 'Yesterday',   sub: 'Apr 19' },
    { key: 'week',      label: 'Last 7 days', sub: 'Apr 13 – Apr 18' },
  ];

  const addFilter = (patch) => setFilters(f => ({ ...f, ...patch }));
  const removeFilter = (key) => setFilters(f => { const n = { ...f }; delete n[key]; return n; });
  const clearAll = () => setFilters({});

  const activeProduct = filters.productId ? PRODUCTS.find(p => p.id === filters.productId) : null;
  const activeStore = filters.host ? STORES.find(s => s.host === filters.host) : null;

  // Counts per type for filter pills
  const counts = LOGS.reduce((a, e) => { a[e.type] = (a[e.type]||0)+1; return a; }, {});
  const total = LOGS.length;

  return (
    <div className="logs-view">
      {/* Stat strip specific to logs */}
      <div className="logs-stats">
        <div className="logs-stat">
          <div className="logs-stat-num tabular">{total}</div>
          <div className="logs-stat-label">events · last 7 days</div>
        </div>
        <div className="logs-stat">
          <div className="logs-stat-num tabular"><span style={{ color: 'var(--green-strong)' }}>{counts.drop || 0}</span> <span className="logs-stat-sep">/</span> <span style={{ color: 'var(--hot-strong)' }}>{counts.rise || 0}</span></div>
          <div className="logs-stat-label">drops / rises</div>
        </div>
        <div className="logs-stat">
          <div className="logs-stat-num tabular">{counts.check || 0}</div>
          <div className="logs-stat-label">checks <span className="tabular" style={{ color: 'var(--green-strong)', marginLeft: 4 }}>· 95% ok</span></div>
        </div>
        <div className="logs-stat">
          <div className="logs-stat-num tabular">{counts.alert || 0}</div>
          <div className="logs-stat-label">alerts sent</div>
        </div>
        <div className="logs-stat">
          <div className="logs-stat-num tabular">387<span style={{ fontSize: 13, color: 'var(--text-dim)', fontWeight: 500 }}>ms</span></div>
          <div className="logs-stat-label">avg check latency</div>
        </div>
      </div>

      {/* Filter bar */}
      <div className="logs-filterbar">
        <div className="logs-filter-label">
          <Icon name="filter" size={12} stroke={2.5}/>Filter
        </div>
        <FilterMenu label="Event" value={filters.type} options={[
          { val: null, label: 'All events', count: total },
          { val: 'drop',  label: 'Price drops', count: counts.drop || 0,  color: 'var(--green-strong)' },
          { val: 'rise',  label: 'Price rises', count: counts.rise || 0,  color: 'var(--hot-strong)' },
          { val: 'check', label: 'Checks',      count: counts.check || 0, color: 'var(--text-dim)' },
          { val: 'tier',  label: 'Tier changes',count: counts.tier || 0,  color: 'var(--accent)' },
          { val: 'alert', label: 'Alerts',      count: counts.alert || 0, color: 'var(--hot-strong)' },
        ]} onPick={v => addFilter({ type: v })}/>
        <FilterMenu label="Store" value={filters.host} displayValue={activeStore?.name} options={[
          { val: null, label: 'All stores' },
          ...STORES.map(s => ({ val: s.host, label: s.name, color: s.color })),
        ]} onPick={v => addFilter({ host: v })}/>
        <FilterMenu label="Product" value={filters.productId} displayValue={activeProduct ? (activeProduct.title.length > 28 ? activeProduct.title.slice(0, 28) + '…' : activeProduct.title) : null} options={[
          { val: null, label: 'All products' },
          ...PRODUCTS.map(p => ({ val: p.id, label: p.title.length > 40 ? p.title.slice(0, 40) + '…' : p.title, color: p.storeColor })),
        ]} onPick={v => addFilter({ productId: v })}/>
        <FilterMenu label="List" value={filters.list} options={[
          { val: null, label: 'All lists' },
          ...LISTS.filter(l => !l.isDrops && l.id !== 'all').map(l => ({ val: l.name, label: l.name, color: l.color })),
        ]} onPick={v => addFilter({ list: v })}/>
        <FilterMenu label="Range" value={filters.range} displayValue={filters.range === 'today' ? 'Today' : filters.range === 'yesterday' ? 'Yesterday' : null} options={[
          { val: null, label: 'Last 7 days' },
          { val: 'today', label: 'Today' },
          { val: 'yesterday', label: 'Yesterday' },
        ]} onPick={v => addFilter({ range: v })}/>

        <div className="logs-filter-spacer"/>
        {Object.keys(filters).length > 0 && (
          <button className="logs-clear" onClick={clearAll}>
            Clear {Object.keys(filters).length}
            <Icon name="x" size={11} stroke={2.5}/>
          </button>
        )}
      </div>

      {/* Active filter summary */}
      {(activeProduct || activeStore) && (
        <div className="logs-context">
          {activeProduct && (
            <div className="logs-context-card">
              <span className="logs-context-badge">Viewing logs for</span>
              <div className="logs-context-body">
                <div className="logs-context-thumb" style={{ background: activeProduct.thumb }}>{activeProduct.thumbLabel}</div>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div className="logs-context-title">{activeProduct.title}</div>
                  <div className="logs-context-sub">
                    <span>{activeProduct.store}</span>
                    <span className="identity-dot">·</span>
                    <span className="tabular">${activeProduct.now.toFixed(2)}</span>
                    <span className="identity-dot">·</span>
                    <span>{filtered.length} events</span>
                  </div>
                </div>
                <button className="btn-ghost" onClick={() => removeFilter('productId')} style={{ fontSize: 11 }}>
                  <Icon name="x" size={11} stroke={2.5}/>Remove filter
                </button>
              </div>
            </div>
          )}
          {activeStore && !activeProduct && (
            <div className="logs-context-card">
              <span className="logs-context-badge">Viewing logs for</span>
              <div className="logs-context-body">
                <div className="store-card-logo" style={{ background: activeStore.color, width: 36, height: 36, fontSize: 14 }}>{activeStore.logo.toUpperCase()}</div>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div className="logs-context-title">{activeStore.name}</div>
                  <div className="logs-context-sub">
                    <span>{activeStore.host}</span>
                    <span className="identity-dot">·</span>
                    <span>{activeStore.tracked} tracked</span>
                    <span className="identity-dot">·</span>
                    <span>{filtered.length} events</span>
                  </div>
                </div>
                <button className="btn-ghost" onClick={() => removeFilter('host')} style={{ fontSize: 11 }}>
                  <Icon name="x" size={11} stroke={2.5}/>Remove filter
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Feed */}
      <div className="logs-feed">
        {groups.map(g => {
          const rows = filtered.filter(ev => ev.group === g.key);
          if (!rows.length) return null;
          return (
            <div key={g.key} className="log-group">
              <div className="log-group-head">
                <span className="log-group-label">{g.label}</span>
                <span className="log-group-sub">{g.sub}</span>
                <span className="log-group-rule"/>
                <span className="log-group-count tabular">{rows.length}</span>
              </div>
              <div className="log-rows">
                {rows.map(ev => <LogRow key={ev.id} ev={ev} onFilter={addFilter} isExpanded={expandedId === ev.id} onToggleExpand={toggleExpand}/>)}
              </div>
            </div>
          );
        })}

        {filtered.length === 0 && (
          <div className="logs-empty">
            <Icon name="logs" size={22} stroke={1.5}/>
            <div className="logs-empty-title">No events match these filters</div>
            <button className="btn-ghost" onClick={clearAll}>Clear filters</button>
          </div>
        )}
      </div>
    </div>
  );
}

function FilterMenu({ label, value, displayValue, options, onPick }) {
  const [open, setOpen] = useStateLog(false);
  const active = value != null && value !== '';
  const current = options.find(o => o.val === value);
  const display = displayValue || current?.label || options[0].label;

  return (
    <div className={`logs-filter ${active ? 'active' : ''} ${open ? 'open' : ''}`}>
      <button className="logs-filter-btn" onClick={() => setOpen(o => !o)}>
        {active && current?.color && <span className="logs-filter-dot" style={{ background: current.color }}/>}
        <span className="logs-filter-key">{label}</span>
        <span className="logs-filter-val">{display}</span>
        <Icon name="down" size={10} stroke={2.5}/>
      </button>
      {open && (
        <div className="logs-filter-menu">
          {options.map((o, i) => (
            <button key={i} className={`logs-filter-opt ${o.val === value ? 'sel' : ''}`} onClick={() => { onPick(o.val); setOpen(false); }}>
              {o.color && <span className="logs-filter-dot" style={{ background: o.color }}/>}
              <span className="logs-filter-opt-label">{o.label}</span>
              {o.count != null && <span className="logs-filter-opt-count tabular">{o.count}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

Object.assign(window, { LogsView });
