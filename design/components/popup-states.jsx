// Popup states — 4 key contexts shown as full-width simulated browser stages
// Each row = left rail (context + annotations) | right stage (fake browser chrome + popup anchored in toolbar)

const { useState: useStatePS } = React;

/* ---------- Left rail ---------- */
function StateRail({ letter, kicker, title, sub, notes = [] }) {
  return (
    <div className="pstate-rail">
      <div className="pstate-rail-head">
        <span className="pstate-rail-letter">{letter}</span>
        <span className="pstate-rail-kicker">{kicker}</span>
      </div>
      <div>
        <div className="pstate-rail-title">{title}</div>
        <div className="pstate-rail-sub">{sub}</div>
      </div>
      {notes.length > 0 && (
        <div className="pstate-rail-notes">
          {notes.map((n, i) => (
            <div key={i} className="pstate-rail-note"><span dangerouslySetInnerHTML={{ __html: n }}/></div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------- Right stage: fake browser chrome + skeleton + anchored popup ---------- */
function StateStage({ host, fav, pageType, showBadge = false, children }) {
  return (
    <div className="pstate-stage">
      <div className="pstate-chrome">
        <div className="pstate-chrome-dots"><span/><span/><span/></div>
        <div className="pstate-chrome-addr">
          <span className="pstate-chrome-addr-fav" style={{ background: fav }}>{(host||'?')[0].toUpperCase()}</span>
          <span className="pstate-chrome-addr-lock">🔒</span>
          <span className="pstate-chrome-addr-url tabular">{host}</span>
        </div>
        <div className="pstate-chrome-toolbar">
          <span className="pstate-chrome-ext">A</span>
          <span className="pstate-chrome-ext">1</span>
          <span className={`pstate-chrome-ext is-sense ${showBadge ? 'has-badge' : ''}`}>
            <img src="assets/icon128.png" alt="" width="18" height="18" style={{display:"block"}}/>
          </span>
        </div>
      </div>
      <div className="pstate-page">
        <PageSkeleton type={pageType}/>
        <div className="pstate-popup-anchor">{children}</div>
      </div>
    </div>
  );
}

function PageSkeleton({ type }) {
  // Varies to suggest each page type without real content
  if (type === 'product') {
    return (
      <div className="pstate-page-skeleton">
        <div className="pstate-sk-row"><div className="pstate-sk-box" style={{ width: 80 }}/><div className="pstate-sk-box" style={{ width: 60 }}/><div className="pstate-sk-box" style={{ width: 70 }}/></div>
        <div style={{ height: 20 }}/>
        <div className="pstate-sk-row" style={{ alignItems:'flex-start' }}>
          <div className="pstate-sk-thumb" style={{ width: 220, height: 220 }}/>
          <div style={{ flex:1, display:'flex', flexDirection:'column', gap:10, paddingTop: 10 }}>
            <div className="pstate-sk-box pstate-sk-title"/>
            <div className="pstate-sk-box pstate-sk-line"/>
            <div className="pstate-sk-box pstate-sk-line short"/>
            <div style={{ height: 14 }}/>
            <div className="pstate-sk-box" style={{ width: 120, height: 28 }}/>
            <div className="pstate-sk-box pstate-sk-line short"/>
          </div>
        </div>
      </div>
    );
  }
  if (type === 'list') {
    return (
      <div className="pstate-page-skeleton">
        <div className="pstate-sk-row"><div className="pstate-sk-box" style={{ width: 180, height: 20 }}/><div style={{ flex:1 }}/><div className="pstate-sk-box" style={{ width: 80 }}/></div>
        <div style={{ height: 8 }}/>
        {[0,1,2,3].map(i => (
          <div key={i} className="pstate-sk-row" style={{ gap: 14 }}>
            <div className="pstate-sk-thumb" style={{ width: 72, height: 72 }}/>
            <div style={{ flex:1, display:'flex', flexDirection:'column', gap:8 }}>
              <div className="pstate-sk-box pstate-sk-title" style={{ width: '70%' }}/>
              <div className="pstate-sk-box pstate-sk-line short"/>
            </div>
            <div className="pstate-sk-box" style={{ width: 60, height: 16 }}/>
          </div>
        ))}
      </div>
    );
  }
  if (type === 'docs') {
    return (
      <div className="pstate-page-skeleton">
        <div className="pstate-sk-row"><div className="pstate-sk-box" style={{ width: 60, height: 18 }}/><div className="pstate-sk-box" style={{ width: 40, height: 18 }}/><div className="pstate-sk-box" style={{ width: 50, height: 18 }}/></div>
        <div style={{ height: 14 }}/>
        <div className="pstate-sk-box" style={{ width: '40%', height: 28 }}/>
        <div className="pstate-sk-box pstate-sk-line"/>
        <div className="pstate-sk-box pstate-sk-line"/>
        <div className="pstate-sk-box pstate-sk-line short"/>
        <div style={{ height: 10 }}/>
        <div className="pstate-sk-box" style={{ width: '80%', height: 120, borderRadius: 8 }}/>
        <div className="pstate-sk-box pstate-sk-line"/>
        <div className="pstate-sk-box pstate-sk-line short"/>
      </div>
    );
  }
  return null;
}

/* =============================================================== */
/* STATE A — tracked: just reuse the main Popup component verbatim  */
/* =============================================================== */
function PopupTrackedHero({ product }) {
  return <Popup product={product}/>;
}

/* =============================================================== */
/* STATE B — detected, not tracked                                  */
/* =============================================================== */
function PopupDetected({ product }) {
  const { LISTS } = window.SENSE_DATA;
  const [list, setList] = useStatePS('tech');
  const [targetShown, setTargetShown] = useStatePS(true);
  const chosen = LISTS.find(l => l.id === list) || LISTS[2];
  const pct = Math.round((product.now - product.prev) / product.prev * 100);

  return (
    <div className="popup">
      <div className="pop-header">
        <div className="pop-brand">
          <div className="pop-mark"><img src="assets/icon128.png" alt="" width="22" height="22"/></div>
          <div>
            <div className="pop-name">keensense <span className="pop-ai-chip">AI</span></div>
            <div className="pop-tag">Price tracker</div>
          </div>
        </div>
        <div className="pop-actions">
          <button className="icon-btn" title="Not tracked"><Icon name="star" size={15}/></button>
          <button className="icon-btn" title="More"><Icon name="more-v" size={15}/></button>
        </div>
      </div>

      <div className="pop-body">
        <div className="pstate-banner">
          <span className="pstate-banner-pulse"/>
          <span className="pstate-banner-text">
            <strong>Product auto-detected</strong>
          </span>
        </div>

        <div className="identity">
          <div className="identity-thumb" style={{ background: product.thumb, display:'grid', placeItems:'center', color:'rgba(255,255,255,0.85)', fontSize:10, fontWeight:700, letterSpacing:'0.05em' }}>
            {product.thumbLabel}
          </div>
          <div className="identity-body">
            <div className="identity-title">{product.title}</div>
            <div className="identity-meta">
              <span className="identity-store">
                <span className="store-fav" style={{ background: product.storeColor, color:'white' }}>{product.store[0]}</span>
                {product.store}
              </span>
              <span className="identity-dot">·</span>
              <span className="tabular">${product.now.toFixed(2)}</span>
            </div>
          </div>
        </div>

        <div className="pstate-picker">
          <div className="pstate-picker-label">Add to list</div>
          <div className="pstate-picker-chips">
            {LISTS.filter(l => !l.isAll && !l.isDrops).slice(0,5).map(l => (
              <button key={l.id} className={`pstate-pick-chip ${l.id===list?'active':''}`} onClick={() => setList(l.id)}>
                <span className="pstate-pick-dot" style={{ background: l.color }}/>
                {l.name}
              </button>
            ))}
            <button className="pstate-pick-chip pstate-pick-new"><Icon name="plus" size={10} stroke={2.5}/>New</button>
          </div>
        </div>

        <div className="pstate-target">
          <div className="pstate-target-head" onClick={() => setTargetShown(v=>!v)}>
            <span className="pstate-target-icon" style={{ color: 'var(--accent)' }}><Icon name="bell" size={12} stroke={2.25}/></span>
            <span style={{ flex:1 }}>Alert me at target price</span>
            <Icon name="chevron-down" size={12} style={{ transform: targetShown ? 'rotate(180deg)' : 'none', transition:'transform 150ms' }}/>
          </div>
          {targetShown && (
            <div className="pstate-target-body">
              <div className="pstate-target-suggest">
                <button className="pstate-sug">Any drop</button>
                <button className="pstate-sug active">&lt; $350</button>
                <button className="pstate-sug">&lt; $320</button>
                <button className="pstate-sug">&lt; $300</button>
              </div>
              <div className="pstate-target-note">Historic low: ${product.low?.toFixed(0) || '—'} · keensense suggests $350 based on drop cadence</div>
            </div>
          )}
        </div>

        <div className="pstate-preview">
          <div className="pstate-preview-head">
            <span>30-day history</span>
            <span className="pstate-preview-delta" style={{ color: pct < 0 ? 'var(--green)' : 'var(--text-muted)' }}>
              {pct < 0 ? `↓ ${Math.abs(pct)}% in 30d` : 'Flat in 30d'}
            </span>
          </div>
          <Spark points={product.history} color="var(--text-muted)" width={308} height={40}/>
        </div>
      </div>

      <div className="pop-foot">
        <div className="pop-foot-left">
          <span className="live-dot"></span>
          Detected · JSON-LD
        </div>
        <button className="btn-primary pstate-track-btn">
          <Icon name="star" size={12} stroke={2.5}/>Track this
        </button>
      </div>
    </div>
  );
}

/* =============================================================== */
/* STATE C — multiple products                                      */
/* =============================================================== */
function PopupMulti({ product }) {
  const [selected, setSelected] = useStatePS(0);
  const candidates = [
    { title: 'Sony WH-1000XM5 Wireless Noise-Canceling Headphones, Midnight Black', price: 298.00, was: 399.99, thumb: product.thumb, thumbLabel: 'XM5',  stock: 'In stock', method: 'JSON-LD' },
    { title: 'Sony WH-1000XM5 · Silver edition',                                    price: 312.00, was: 399.99, thumb: 'linear-gradient(135deg, #e5e7eb, #9ca3af)', thumbLabel: 'XM5-S', stock: 'In stock', method: 'JSON-LD' },
    { title: 'Sony WH-1000XM4 · previous gen',                                      price: 248.00, was: 349.99, thumb: 'linear-gradient(135deg, #1f2937, #0f172a)', thumbLabel: 'XM4',   stock: '2 left',   method: 'OG tags' },
    { title: 'Bose QuietComfort Ultra',                                             price: 379.00, was: 429.00, thumb: 'linear-gradient(135deg, #1e3a8a, #312e81)', thumbLabel: 'QCU',   stock: 'In stock', method: 'JSON-LD' },
  ];

  return (
    <div className="popup">
      <div className="pop-header">
        <div className="pop-brand">
          <div className="pop-mark"><img src="assets/icon128.png" alt="" width="22" height="22"/></div>
          <div>
            <div className="pop-name">keensense <span className="pop-ai-chip">AI</span></div>
            <div className="pop-tag">Price tracker</div>
          </div>
        </div>
        <div className="pop-actions">
          <button className="icon-btn" title="Refresh"><Icon name="refresh" size={15}/></button>
          <button className="icon-btn" title="More"><Icon name="more-v" size={15}/></button>
        </div>
      </div>

      <div className="pop-body pop-body-multi">
        <div className="pstate-multi-head">
          <Icon name="crosshair" size={12} stroke={2}/>
          <span>Pick a product to track</span>
          <span style={{ flex:1 }}/>
          <span className="pstate-multi-sort">Sort · Biggest drop</span>
        </div>

        <div className="pstate-multi-list">
          {candidates.map((c, i) => {
            const pct = Math.round((c.price - c.was) / c.was * 100);
            const isDrop = c.price < c.was;
            return (
              <label key={i} className={`pstate-multi-row ${i===selected?'active':''}`}>
                <input type="radio" name="candidate" checked={i===selected} onChange={() => setSelected(i)}/>
                <span className="pstate-multi-radio"/>
                <div className="pstate-multi-thumb" style={{ background: c.thumb }}>
                  <span style={{ color:'rgba(255,255,255,0.8)', fontSize: 9, fontWeight: 700, letterSpacing:'0.04em' }}>{c.thumbLabel}</span>
                </div>
                <div className="pstate-multi-body">
                  <div className="pstate-multi-title">{c.title}</div>
                  <div className="pstate-multi-meta">
                    <span className="chip chip-in" style={{ padding:'1px 5px', fontSize: 9 }}><span className="chip-dot"/>{c.stock}</span>
                    <span className="chip chip-neutral" style={{ padding:'1px 5px', fontSize: 9 }}>{c.method}</span>
                  </div>
                </div>
                <div className="pstate-multi-price">
                  <div className="pstate-multi-now tabular">${c.price.toFixed(2)}</div>
                  {isDrop && <div className="pstate-multi-delta tabular">{pct}%</div>}
                </div>
              </label>
            );
          })}
        </div>

        <div className="pstate-multi-hint">
          <Icon name="sparkle" size={10} stroke={2.5}/>
          <span>keensense auto-detects all Schema.org Products on the page. Pick the one you meant.</span>
        </div>
      </div>

      <div className="pop-foot">
        <div className="pop-foot-left">
          <span className="live-dot"></span>
          1 selected
        </div>
        <button className="btn-primary">
          <Icon name="star" size={12} stroke={2.5}/>Track selection
        </button>
      </div>
    </div>
  );
}

/* =============================================================== */
/* STATE D — no product on this page                                */
/* =============================================================== */
function PopupEmpty() {
  const { PRODUCTS } = window.SENSE_DATA;
  const drops = PRODUCTS.filter(p => p.now < p.prev).slice(0, 3);
  return (
    <div className="popup">
      <div className="pop-header">
        <div className="pop-brand">
          <div className="pop-mark"><img src="assets/icon128.png" alt="" width="22" height="22"/></div>
          <div>
            <div className="pop-name">keensense <span className="pop-ai-chip">AI</span></div>
            <div className="pop-tag">Price tracker</div>
          </div>
        </div>
        <div className="pop-actions">
          <button className="icon-btn" title="Rescan page"><Icon name="refresh" size={15}/></button>
          <button className="icon-btn" title="More"><Icon name="more-v" size={15}/></button>
        </div>
      </div>

      <div className="pop-body pop-body-empty">
        <div className="pstate-empty-vis">
          <div className="pstate-empty-ring"/>
          <div className="pstate-empty-ring pstate-empty-ring-2"/>
          <div className="pstate-empty-core">
            <Icon name="crosshair" size={18} stroke={2}/>
          </div>
        </div>
        <div className="pstate-empty-title">No product detected here</div>
        <div className="pstate-empty-sub">keensense scans for Schema.org, OG tags and known store patterns. This page doesn't look like a product.</div>

        <div className="pstate-empty-cta-row">
          <button className="btn-ghost">
            <Icon name="eye" size={12} stroke={2.5}/>Open dashboard
          </button>
        </div>

        <div className="pstate-empty-recent">
          <div className="pstate-empty-recent-head">
            <Icon name="down" size={10} stroke={2.75}/>
            <span>Recent drops on your lists</span>
            <span style={{ flex:1 }}/>
            <span className="pstate-empty-recent-more">See all 7</span>
          </div>
          <div className="pstate-empty-drops">
            {drops.map(d => (
              <div key={d.id} className="pstate-empty-drop">
                <div className="pstate-empty-drop-thumb" style={{ background: d.thumb }}>
                  <span style={{ color:'rgba(255,255,255,0.85)', fontSize: 8, fontWeight: 700, letterSpacing:'0.04em' }}>{d.thumbLabel}</span>
                </div>
                <div className="pstate-empty-drop-body">
                  <div className="pstate-empty-drop-title">{d.title}</div>
                  <div className="pstate-empty-drop-meta">
                    <span className="tabular" style={{ color:'var(--text)' }}>${d.now.toFixed(2)}</span>
                    <span className="pstate-empty-drop-was tabular">was ${d.prev.toFixed(2)}</span>
                    <span className="pstate-empty-drop-pct tabular">↓ {Math.abs(Math.round((d.now-d.prev)/d.prev*100))}%</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="pop-foot">
        <div className="pop-foot-left">
          <span style={{color:'var(--text-dim)'}}>No Schema · OG · pattern match</span>
        </div>
        <button className="btn-primary">
          <Icon name="plus" size={12} stroke={2.5}/>Track manually
        </button>
      </div>
    </div>
  );
}

/* =============================================================== */
/* Canvas                                                           */
/* =============================================================== */
function PopupStatesCanvas() {
  const product = window.SENSE_DATA.PRODUCTS[0];
  const states = [
    {
      id: 'tracked',
      letter: 'A',
      kicker: 'Already tracked',
      title: 'User lands on a product they’re watching',
      sub: 'The hero state — live price, delta, history, store intel. Nothing to choose; show the verdict.',
      host: 'bazaar.example/dp/B09XS7JWHH',
      fav: '#ff9900',
      pageType: 'product',
      showBadge: true,
      render: () => <PopupTrackedHero product={product}/>,
    },
    {
      id: 'detected',
      letter: 'B',
      kicker: 'Detected · not tracked',
      title: 'A product we recognise, but nobody asked us to watch',
      sub: 'Inline prompt to track, pick a list, and set a target — fewest clicks possible.',
      host: 'ssense.com/en-us/men/product/apc',
      fav: '#0f172a',
      pageType: 'product',
      showBadge: false,
      notes: [
        '<strong>One-tap track</strong> — list is preselected from past behaviour.',
        '<strong>Target suggestion</strong> is based on drop cadence, not guesswork.',
        'Mint pulse on the banner signals “live detection”.',
      ],
      render: () => <PopupDetected product={product}/>,
    },
    {
      id: 'multi',
      letter: 'C',
      kicker: 'Multiple products',
      title: 'Search / collection pages with many candidates',
      sub: 'Disambiguate before tracking. Sorted by biggest drop by default.',
      host: 'bazaar.example/s?k=sony+wh-1000xm5',
      fav: '#ff9900',
      pageType: 'list',
      showBadge: false,
      notes: [
        'Radio + keyboard nav — one selection at a time.',
        '<strong>Schema + OG fallback</strong> means we catch both modern and legacy pages.',
        'Chips show detection method so it’s never a black box.',
      ],
      render: () => <PopupMulti product={product}/>,
    },
    {
      id: 'empty',
      letter: 'D',
      kicker: 'No product here',
      title: 'Docs, articles, any non-commerce page',
      sub: 'Instead of silence — show recent drops on the user’s own lists and a manual-track escape hatch.',
      host: 'react.dev/reference/react',
      fav: '#58c4dc',
      pageType: 'docs',
      showBadge: false,
      notes: [
        'Empty state still earns its pixels — recent drops keep the popup useful.',
        '<strong>Track manually</strong> in the footer handles sites we don’t auto-detect (pre-orders, drops).',
      ],
      render: () => <PopupEmpty/>,
    },
  ];
  return (
    <div className="pstate-canvas">
      {states.map(s => (
        <div key={s.id} className="pstate-cell" data-screen-label={`02-${s.letter} ${s.kicker}`}>
          <StateRail
            letter={s.letter}
            kicker={s.kicker}
            title={s.title}
            sub={s.sub}
            notes={s.notes || []}
          />
          <StateStage host={s.host} fav={s.fav} pageType={s.pageType} showBadge={s.showBadge}>
            {s.render()}
          </StateStage>
        </div>
      ))}
    </div>
  );
}

Object.assign(window, { PopupStatesCanvas });
