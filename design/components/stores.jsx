// Stores tab — grid of summary cards with an inline expandable detail panel

const { useState: useStoresState, useMemo: useStoresMemo } = React;

// ─────────────────────────────────────────────────────────────
// Small atoms
// ─────────────────────────────────────────────────────────────

function MiniBar({ ok, total, color }) {
  const pct = total ? (ok / total) * 100 : 0;
  return (
    <div className="sx-bar">
      <div className="sx-bar-fill" style={{ width: `${pct}%`, background: color || 'var(--accent)' }}/>
    </div>
  );
}

function TierBadge({ tier, label }) {
  return <span className={`sx-tier ${tier}`}>{label}</span>;
}

function StoreLogo({ store, size = 36 }) {
  return (
    <div className="sx-logo" style={{ background: store.color, width: size, height: size, fontSize: size * 0.42 }}>
      {store.logo.toUpperCase()}
    </div>
  );
}

function Health({ rate }) {
  const tone = rate >= 97 ? 'ok' : rate >= 92 ? 'warn' : 'bad';
  return (
    <div className={`sx-health sx-health-${tone}`}>
      <span className="sx-health-dot"/>
      <span className="tabular">{rate.toFixed(1)}%</span>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// Summary card (collapsed row)
// ─────────────────────────────────────────────────────────────

function StoreCard({ store, isOpen, onOpen, onClose, onViewLogs }) {
  return (
    <div className={`sx-card ${isOpen ? 'open' : ''}`} onClick={() => isOpen ? onClose() : onOpen(store.host)}>
      <div className="sx-card-head">
        <StoreLogo store={store}/>
        <div className="sx-card-identity">
          <div className="sx-card-title">{store.name}</div>
          <div className="sx-card-sub tabular">{store.host}</div>
        </div>
        <Health rate={store.successRate}/>
      </div>

      <div className="sx-card-kpis">
        <div className="sx-kpi">
          <div className="sx-kpi-val tabular">{store.tracked}</div>
          <div className="sx-kpi-lbl">Tracked</div>
        </div>
        <div className="sx-kpi">
          <div className="sx-kpi-val tabular">{store.avgMs}<span className="sx-kpi-unit">ms</span></div>
          <div className="sx-kpi-lbl">Avg check</div>
        </div>
        <div className="sx-kpi">
          <div className="sx-kpi-val">{store.currency}</div>
          <div className="sx-kpi-lbl">Currency</div>
        </div>
      </div>

      <div className="sx-card-foot">
        <TierBadge tier={store.tier} label={store.tierLabel}/>
        <span className="sx-foot-method">{store.method}</span>
        <span className="sx-foot-sep">·</span>
        <span className="sx-foot-plat">{store.platform}</span>
        <button className="sx-card-logs" onClick={(e) => { e.stopPropagation(); onViewLogs(store.host); }}>
          <Icon name="logs" size={12} stroke={2}/>
        </button>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// Detail body (re-used by all variants)
// ─────────────────────────────────────────────────────────────

function StoreDetailBody({ store, onViewLogs, onClose }) {
  const methodColor = (id) => {
    if (id === 'json_ld' || id === 'microdata') return 'var(--green-strong)';
    if (id === 'dom_selector' || id === 'selector') return 'var(--accent)';
    if (id === 'gemini_nano') return 'var(--tag-violet)';
    return 'var(--text-dim)';
  };
  return (
    <div className="sx-detail sx-detail-wide">
      {/* Detail header */}
      <div className="sx-detail-head">
        <StoreLogo store={store} size={40}/>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="sx-detail-title">{store.name}</div>
          <div className="sx-detail-sub tabular">{store.host}</div>
        </div>
        <div className="sx-detail-tier-row">
          <TierBadge tier={store.tier} label={store.tierLabel}/>
          <span className="sx-foot-method">{store.tierDetail}</span>
        </div>
        <button className="sx-detail-action" onClick={() => onViewLogs(store.host)}>
          <Icon name="logs" size={13} stroke={2}/>
          View logs
        </button>
        {onClose && (
          <button className="sx-detail-close" onClick={onClose} aria-label="Close">
            <Icon name="x" size={14} stroke={2}/>
          </button>
        )}
      </div>

      <div className="sx-detail-grid">
        {/* PRODUCTS */}
        <section className="sx-sec sx-sec-products">
          <div className="sx-sec-head">
            <span className="sx-sec-title">Products</span>
            <span className="sx-sec-count tabular">{store.tracked}</span>
          </div>
          <ul className="sx-prod-list">
            {store.trackedProducts.map((p, i) => (
              <li key={i} className="sx-prod-row">
                <span className="sx-prod-name">{p.name}</span>
                <span className="sx-prod-price tabular">{p.price}</span>
              </li>
            ))}
            {store.moreProducts > 0 && (
              <li className="sx-prod-more">+ {store.moreProducts} more</li>
            )}
          </ul>
        </section>

        {/* EXTRACTION PERFORMANCE */}
        <section className="sx-sec sx-sec-extract">
          <div className="sx-sec-head">
            <span className="sx-sec-title">Extraction performance</span>
          </div>
          <div className="sx-perf-top">
            <div className="sx-perf-cell">
              <div className="sx-perf-lbl">Best method</div>
              <div className="sx-perf-val"><code>{store.bestMethod}</code> <span className="sx-perf-pct tabular">({store.bestMethodPct}%)</span></div>
            </div>
            <div className="sx-perf-cell">
              <div className="sx-perf-lbl">Platform confidence</div>
              <div className="sx-perf-val tabular">{store.platformConfidence}%</div>
            </div>
          </div>
          <div className="sx-perf-lbl" style={{ marginTop: 12 }}>Method success rates</div>
          <div className="sx-rates">
            {store.methodRates.map(r => (
              <div key={r.id} className="sx-rate-row">
                <code className="sx-rate-id">{r.id}</code>
                <MiniBar ok={r.ok} total={r.total} color={methodColor(r.id)}/>
                <span className="sx-rate-count tabular">{r.ok}/{r.total}</span>
              </div>
            ))}
          </div>
        </section>

        {/* DATA QUALITY */}
        <section className="sx-sec sx-sec-quality">
          <div className="sx-sec-head">
            <span className="sx-sec-title">Data quality</span>
          </div>
          <div className="sx-kv-grid">
            <div className="sx-kv"><div className="sx-kv-k">JSON-LD</div><div className={`sx-kv-v ${store.dataQuality.jsonLd === 'Present' ? 'good' : store.dataQuality.jsonLd === 'Partial' ? 'warn' : 'dim'}`}>{store.dataQuality.jsonLd}</div></div>
            <div className="sx-kv"><div className="sx-kv-k">Price format</div><div className="sx-kv-v">{store.dataQuality.priceFormat}</div></div>
            <div className="sx-kv"><div className="sx-kv-k">Has list price</div><div className="sx-kv-v">{store.dataQuality.hasListPrice}</div></div>
            <div className="sx-kv"><div className="sx-kv-k">Has availability</div><div className="sx-kv-v">{store.dataQuality.hasAvailability}</div></div>
          </div>
        </section>

        {/* TECHNICAL PROFILE */}
        <section className="sx-sec sx-sec-tech">
          <div className="sx-sec-head">
            <span className="sx-sec-title">Technical profile</span>
          </div>
          <div className="sx-kv-grid">
            <div className="sx-kv"><div className="sx-kv-k">Platform</div><div className="sx-kv-v">{store.platform}</div></div>
            <div className="sx-kv"><div className="sx-kv-k">CDN</div><div className="sx-kv-v">{store.cdn}</div></div>
            <div className="sx-kv"><div className="sx-kv-k">Fetch status</div><div className={`sx-kv-v ${store.fetchStatus === 'OK' ? 'good' : 'bad'}`}>{store.fetchStatus}</div></div>
            <div className="sx-kv"><div className="sx-kv-k">Extraction stats</div><div className="sx-kv-v tabular">{store.extractionStats}</div></div>
          </div>
        </section>

        {/* ANALYSIS INFO */}
        <section className="sx-sec sx-sec-analysis">
          <div className="sx-sec-head">
            <span className="sx-sec-title">Analysis info</span>
          </div>
          <div className="sx-kv-grid">
            <div className="sx-kv"><div className="sx-kv-k">Source</div><div className="sx-kv-v">{store.source}</div></div>
            <div className="sx-kv"><div className="sx-kv-k">Business analyzed</div><div className="sx-kv-v tabular">{store.businessAnalyzed}</div></div>
            <div className="sx-kv"><div className="sx-kv-k">Operational</div><div className="sx-kv-v tabular">{store.operationalAnalyzed}</div></div>
            <div className="sx-kv"><div className="sx-kv-k">Drop cadence</div><div className="sx-kv-v">{store.dropFreq}</div></div>
          </div>
          <button className="sx-reanalyze"><Icon name="refresh" size={11} stroke={2.5}/> Re-analyze</button>
        </section>

        {/* NOTES (spans full on wide layouts) */}
        <section className="sx-sec sx-sec-notes">
          <div className="sx-sec-head">
            <span className="sx-sec-title">Notes</span>
          </div>
          <p className="sx-notes-body">{store.notes}</p>
        </section>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// Stores view
// ─────────────────────────────────────────────────────────────

function StoresView({ onViewLogs }) {
  const { STORES } = window.SENSE_DATA;
  const [openHost, setOpenHost] = useStoresState(STORES[0]?.host || null);
  const [filter, setFilter] = useStoresState('all');
  const [query, setQuery] = useStoresState('');

  const filtered = useStoresMemo(() => {
    return STORES.filter(s => {
      if (filter === 'tier-1' && s.tier !== 'tier-1') return false;
      if (filter === 'fallback' && s.tier === 'tier-1') return false;
      if (query && !s.name.toLowerCase().includes(query.toLowerCase()) && !s.host.includes(query.toLowerCase())) return false;
      return true;
    });
  }, [STORES, filter, query]);

  // Build rows of 3, inserting a full-width expansion after the row containing the open card
  const COLS = 3;
  const rows = [];
  for (let i = 0; i < filtered.length; i += COLS) rows.push(filtered.slice(i, i + COLS));

  return (
    <div className="sx-wrap">
      <StoresToolbar stores={STORES} filter={filter} setFilter={setFilter} query={query} setQuery={setQuery}/>
      <div className="sx-expand-grid">
        {rows.map((row, ri) => {
          const rowHostOpen = row.find(s => s.host === openHost);
          return (
            <React.Fragment key={ri}>
              <div className="sx-row">
                {row.map(s => (
                  <StoreCard key={s.host} store={s} isOpen={s.host === openHost} onOpen={setOpenHost} onClose={() => setOpenHost(null)} onViewLogs={onViewLogs}/>
                ))}
                {/* pad row with invisible slots so cards keep width */}
                {row.length < COLS && Array.from({ length: COLS - row.length }).map((_, i) => <div key={`pad-${i}`} className="sx-pad"/>) }
              </div>
              {rowHostOpen && (
                <div className="sx-expand-panel">
                  <StoreDetailBody store={rowHostOpen} onViewLogs={onViewLogs} onClose={() => setOpenHost(null)}/>
                </div>
              )}
            </React.Fragment>
          );
        })}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// Toolbar
// ─────────────────────────────────────────────────────────────

function StoresToolbar({ stores, filter, setFilter, query, setQuery }) {
  return (
    <div className="sx-toolbar">
      <div className="sx-filters">
        <button className={`sx-chip ${filter==='all'?'active':''}`} onClick={() => setFilter('all')}>
          <span className="sx-chip-dot" style={{ background:'var(--sense-cyan)' }}/>
          {stores.length} <strong>stores</strong>
        </button>
        <button className={`sx-chip ${filter==='tier-1'?'active':''}`} onClick={() => setFilter('tier-1')}>
          <span className="sx-chip-dot" style={{ background:'var(--green-strong)' }}/>
          {stores.filter(s => s.tier === 'tier-1').length} <strong>tier 1</strong>
        </button>
        <button className={`sx-chip ${filter==='fallback'?'active':''}`} onClick={() => setFilter('fallback')}>
          <span className="sx-chip-dot" style={{ background:'var(--hot-strong)' }}/>
          {stores.filter(s => s.tier !== 'tier-1').length} <strong>fallback</strong>
        </button>
      </div>
    </div>
  );
}

Object.assign(window, { StoresView });
