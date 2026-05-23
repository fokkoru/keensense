// Paused & resume — gallery of pause-state designs for the popup canvas

const { useState: useStatePZ } = React;

function StatusPill({ kind = 'paused', label, active }) {
  if (kind === 'active') {
    return (
      <span className="status-pill is-active">
        <span className="status-pill-bars"><i/><i/><i/></span>
        {label || 'Live · checking'}
      </span>
    );
  }
  if (kind === 'page') {
    return (
      <span className="status-pill is-paused-page">
        <Icon name="page-x" size={11} stroke={2.25}/>
        {label || 'Page gone'}
      </span>
    );
  }
  if (kind === 'stock') {
    return (
      <span className="status-pill is-paused-stock">
        {label || 'Discontinued'}
      </span>
    );
  }
  if (kind === 'error') {
    return (
      <span className="status-pill is-error">
        <Icon name="alert" size={11} stroke={2.25}/>
        {label || 'Errors'}
      </span>
    );
  }
  if (kind === 'degraded') {
    return (
      <span className="status-pill is-degraded">
        <Icon name="alert" size={11} stroke={2.25}/>
        {label || 'Degraded'}
      </span>
    );
  }
  return (
    <span className="status-pill is-paused">
      <Icon name="pause" size={11}/>
      {label || 'Paused'}
    </span>
  );
}

function PauseBanner({ src = 'user', title, sub, action = 'Resume', onAction }) {
  const cls = src === 'page' ? 'src-page' : src === 'stock' ? 'src-stock' : '';
  const icon = src === 'page' ? 'page-x' : src === 'stock' ? 'archive' : 'pause';
  return (
    <div className={`pause-banner ${cls}`}>
      <span className="pause-banner-icon"><Icon name={icon} size={12} stroke={2.25}/></span>
      <div className="pause-banner-body">
        <div className="pause-banner-title">{title}</div>
        <div className="pause-banner-sub">{sub}</div>
      </div>
      <button className="pause-banner-action" onClick={onAction}>
        <Icon name="play" size={10}/> {action}
      </button>
    </div>
  );
}

/* Popup — paused by user */
function PausedPopupUser({ product }) {
  return (
    <div className="popup is-paused">
      <div className="pop-header">
        <div className="pop-brand">
          <div className="pop-mark"><img src="assets/icon128.png" alt="" width="22" height="22"/></div>
          <div>
            <div className="pop-name">keensense <span className="pop-ai-chip">AI</span></div>
            <div className="pop-tag">Price tracker</div>
          </div>
        </div>
        <div className="pop-actions">
          <button className="icon-btn is-pause-active" title="Paused"><Icon name="pause" size={15}/></button>
          <button className="icon-btn" title="More"><Icon name="more-v" size={15}/></button>
        </div>
      </div>
      <div className="pop-body">
        <PauseBanner
          src="user"
          title="Paused by you"
          sub={<>Last checked <span className="tabular">2h ago</span> · price may be stale</>}
        />
        <div className="identity">
          <div className="identity-thumb" style={{ background: product.thumb, display:'grid', placeItems:'center', color:'rgba(255,255,255,0.85)', fontSize:10, fontWeight:700, letterSpacing:'0.05em' }}>{product.thumbLabel}</div>
          <div className="identity-body">
            <div className="identity-title">{product.title}</div>
            <div className="identity-meta">
              <span className="identity-store"><span className="store-fav" style={{ background: product.storeColor, color:'white' }}>{product.store[0]}</span>{product.store}</span>
              <span className="identity-dot">·</span>
              <StatusPill kind="paused" label="Paused"/>
            </div>
          </div>
        </div>
        <div className="hero">
          <div className="hero-row">
            <span className="hero-price">${product.now.toFixed(2)}</span>
            <span className="hero-was">was ${product.prev.toFixed(2)}</span>
          </div>
          <div className="spark-wrap">
            <div className="spark-head">
              <span>Price history · frozen</span>
              <span className="spark-head-right">paused 2h ago</span>
            </div>
            <Spark points={product.history} color="var(--text-dim)" width={328} height={54}/>
          </div>
        </div>
      </div>
      <div className="pop-foot">
        <div className="pop-foot-left">
          <StatusPill kind="paused" label="Background checks off"/>
        </div>
        <button className="btn-resume"><Icon name="play" size={11}/> Resume tracking</button>
      </div>
    </div>
  );
}

/* Popup — auto-paused: page 404 */
function PausedPopupPage({ product }) {
  return (
    <div className="popup is-paused">
      <div className="pop-header">
        <div className="pop-brand">
          <div className="pop-mark"><img src="assets/icon128.png" alt="" width="22" height="22"/></div>
          <div>
            <div className="pop-name">keensense <span className="pop-ai-chip">AI</span></div>
            <div className="pop-tag">Price tracker</div>
          </div>
        </div>
        <div className="pop-actions">
          <button className="icon-btn" title="Re-check"><Icon name="refresh" size={15}/></button>
          <button className="icon-btn" title="More"><Icon name="more-v" size={15}/></button>
        </div>
      </div>
      <div className="pop-body">
        <PauseBanner
          src="page"
          title="Product page is gone"
          sub={<>Last seen <span className="tabular">3 days ago</span> · returns 404</>}
          action="Re-check"
        />
        <div className="identity">
          <div className="identity-thumb" style={{ background: product.thumb, display:'grid', placeItems:'center', color:'rgba(255,255,255,0.85)', fontSize:10, fontWeight:700, letterSpacing:'0.05em' }}>{product.thumbLabel}</div>
          <div className="identity-body">
            <div className="identity-title">{product.title}</div>
            <div className="identity-meta">
              <span className="identity-store"><span className="store-fav" style={{ background: product.storeColor, color:'white' }}>{product.store[0]}</span>{product.store}</span>
              <span className="identity-dot">·</span>
              <StatusPill kind="page"/>
            </div>
          </div>
        </div>
        <div className="hero">
          <div className="hero-row">
            <span className="hero-price">${product.now.toFixed(2)}</span>
          </div>
          <div className="hero-hints">
            <span className="hint">
              <Icon name="alert" size={11} stroke={2.5}/>
              <span>Try <strong>Re-check</strong>, or remove if the listing is permanently gone.</span>
            </span>
          </div>
        </div>
      </div>
      <div className="pop-foot">
        <div className="pop-foot-left"><StatusPill kind="page"/></div>
        <button className="btn-ghost"><Icon name="x" size={11} stroke={2.5}/> Stop tracking</button>
      </div>
    </div>
  );
}

/* Popup — auto-paused: discontinued */
function PausedPopupStock({ product }) {
  return (
    <div className="popup is-paused">
      <div className="pop-header">
        <div className="pop-brand">
          <div className="pop-mark"><img src="assets/icon128.png" alt="" width="22" height="22"/></div>
          <div>
            <div className="pop-name">keensense <span className="pop-ai-chip">AI</span></div>
            <div className="pop-tag">Price tracker</div>
          </div>
        </div>
        <div className="pop-actions">
          <button className="icon-btn" title="Find similar"><Icon name="search" size={15}/></button>
          <button className="icon-btn" title="More"><Icon name="more-v" size={15}/></button>
        </div>
      </div>
      <div className="pop-body">
        <PauseBanner
          src="stock"
          title="Listing discontinued"
          sub={<>Store removed this SKU on <span className="tabular">Apr 28</span></>}
          action="Find similar"
        />
        <div className="identity">
          <div className="identity-thumb" style={{ background: product.thumb, display:'grid', placeItems:'center', color:'rgba(255,255,255,0.85)', fontSize:10, fontWeight:700, letterSpacing:'0.05em' }}>{product.thumbLabel}</div>
          <div className="identity-body">
            <div className="identity-title">{product.title}</div>
            <div className="identity-meta">
              <span className="identity-store"><span className="store-fav" style={{ background: product.storeColor, color:'white' }}>{product.store[0]}</span>{product.store}</span>
              <span className="identity-dot">·</span>
              <StatusPill kind="stock"/>
            </div>
          </div>
        </div>
        <div className="hero">
          <div className="hero-row">
            <span className="hero-price">${product.now.toFixed(2)}</span>
            <span className="hero-was">final price</span>
          </div>
          <div className="spark-wrap">
            <Spark points={product.history} color="var(--text-dim)" width={328} height={48}/>
          </div>
        </div>
      </div>
      <div className="pop-foot">
        <div className="pop-foot-left"><StatusPill kind="stock" label="No longer available"/></div>
        <button className="btn-ghost"><Icon name="archive" size={11} stroke={2}/> Archive</button>
      </div>
    </div>
  );
}

/* Dashboard row paused — uses real .prod layout so it inherits dashboard.css */
function PausedRow({ product, reason = 'user' }) {
  const label = reason === 'page' ? 'Page gone · 3d ago' : reason === 'stock' ? 'Discontinued · Apr 28' : 'Paused by you · 2h ago';
  const pillKind = reason === 'page' ? 'page' : reason === 'stock' ? 'stock' : 'paused';
  return (
    <div className="prod is-paused" style={{ width: '100%' }}>
      <div className="prod-thumb-wrap">
        <div className="prod-thumb" style={{ background: product.thumb, display:'grid', placeItems:'center', color:'rgba(255,255,255,0.85)', fontSize:10, fontWeight:700 }}>{product.thumbLabel}</div>
        <span className="prod-paused-glyph">
          <Icon name={reason === 'page' ? 'page-x' : reason === 'stock' ? 'archive' : 'pause'} size={18} stroke={2}/>
        </span>
      </div>
      <div className="prod-body">
        <div className="prod-title">{product.title}</div>
        <div className="prod-meta">
          <span className="favicon" style={{ background: product.storeColor }}>{product.store[0]}</span>
          <span>{product.store}</span>
          <span className="identity-dot">·</span>
          <span className="chip-list-inline" style={{ '--accent': product.listColor || 'var(--text-dim)' }}>
            <span className="list-dot"/>{product.list || 'Tracked'}
          </span>
        </div>
        <div className="prod-submeta tabular">
          <span className="prod-paused-reason">{label}</span>
        </div>
      </div>
      <div className="prod-spark">
        <div className="prod-spark-label">Frozen</div>
        <Spark points={product.history} color="var(--text-dim)" width={140} height={36}/>
      </div>
      <div className="prod-price">
        <div className="prod-price-now">${product.now.toFixed(2)}</div>
        <div className="prod-price-was tabular" style={{ marginTop: 2 }}>low ${product.low.toFixed(0)} · high ${product.high.toFixed(0)}</div>
      </div>
      <div className="prod-more-wrap">
        <button className="prod-more" title="Resume"><Icon name="play" size={14}/></button>
      </div>
    </div>
  );
}

/* Bulk pause banner */
function BulkPauseDemo() {
  return (
    <div className="bulk-pause">
      <span className="bulk-pause-glyph"><Icon name="pause" size={13}/></span>
      <div className="bulk-pause-text">
        <strong>All 48 trackers paused</strong>
        <div className="bulk-pause-sub">No background checks until you resume. Notifications are silenced.</div>
      </div>
      <button className="bulk-pause-resume"><Icon name="play" size={10}/> Resume all</button>
    </div>
  );
}

function PausedStatesCanvas() {
  const product = window.SENSE_DATA.PRODUCTS[0];
  const apc = window.SENSE_DATA.PRODUCTS[1];
  const lego = window.SENSE_DATA.PRODUCTS[4];
  return (
    <>
      <div className="paused-canvas" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
        <div className="paused-cell" data-screen-label="03-A Paused by user">
          <div className="paused-cell-head"><span className="paused-cell-letter">A</span> Popup · user_paused</div>
          <h3 className="paused-cell-title">User hit pause</h3>
          <p className="paused-cell-sub">Hero loses chroma but stays readable. Footer CTA flips to <b>Resume tracking</b> (mint).</p>
          <div className="paused-cell-frame"><PausedPopupUser product={product}/></div>
          <div className="paused-cell-notes">
            <span><b>Banner</b> · amber, hatched. Sub-line: last-checked timestamp.</span>
            <span><b>Live dot</b> goes static amber; no glow.</span>
            <span><b>Sparkline</b> drops accent colour — frozen data shouldn't look fresh.</span>
          </div>
        </div>

        <div className="paused-cell" data-screen-label="03-B Page gone">
          <div className="paused-cell-head"><span className="paused-cell-letter">B</span> Popup · page_not_found</div>
          <h3 className="paused-cell-title">Page returned 404</h3>
          <p className="paused-cell-sub">Neutral-grey banner, not amber — this isn't user intent. Primary action becomes <b>Re-check</b>.</p>
          <div className="paused-cell-frame"><PausedPopupPage product={apc}/></div>
          <div className="paused-cell-notes">
            <span><b>Tone shift</b> · grey hatch separates auto-pause from user-pause.</span>
            <span><b>Escape hatch</b> · footer offers <b>Stop tracking</b> for permanently dead URLs.</span>
          </div>
        </div>

        <div className="paused-cell" data-screen-label="03-C Discontinued">
          <div className="paused-cell-head"><span className="paused-cell-letter">C</span> Popup · stock_discontinued</div>
          <h3 className="paused-cell-title">SKU pulled by store</h3>
          <p className="paused-cell-sub">Red-tinted hatch — closer to "error" but still terminal. Price marked <b>final</b>, no Resume.</p>
          <div className="paused-cell-frame"><PausedPopupStock product={lego}/></div>
          <div className="paused-cell-notes">
            <span><b>Pill</b> · strikethrough "Discontinued" — visually finalised.</span>
            <span><b>Primary</b> · <b>Find similar</b> instead of Resume — Resume is meaningless here.</span>
          </div>
        </div>
      </div>

      <div style={{ marginTop: 26 }} data-screen-label="03-D Dashboard rows">
        <div className="frame-label" style={{ marginBottom: 12 }}>
          <span className="frame-label-num">03·D</span>
          <span className="frame-label-title">Dashboard rows · paused</span>
          <span className="frame-label-desc">Same <code>.is-paused</code> modifier on <code>.prod</code> rows · diagonal hatch + amber dot + pause glyph over thumb</span>
        </div>
        <BulkPauseDemo/>
        <div className="prod-list">
          <PausedRow product={product} reason="user"/>
          <PausedRow product={apc} reason="page"/>
          <PausedRow product={lego} reason="stock"/>
        </div>
      </div>

      <div style={{ marginTop: 26 }} data-screen-label="03-E Status atom">
        <div className="frame-label" style={{ marginBottom: 12 }}>
          <span className="frame-label-num">03·E</span>
          <span className="frame-label-title">Status pill atom</span>
          <span className="frame-label-desc">Reusable across popup identity row, dashboard meta, logs detail · closes the whole status scale</span>
        </div>
        <div style={{ display:'flex', flexWrap:'wrap', gap: 10, padding: 14, background:'var(--surface)', border:'1px solid var(--border)', borderRadius: 12 }}>
          <StatusPill kind="active"/>
          <StatusPill kind="paused"/>
          <StatusPill kind="page"/>
          <StatusPill kind="stock"/>
          <StatusPill kind="degraded"/>
          <StatusPill kind="error"/>
        </div>
      </div>
    </>
  );
}

Object.assign(window, { PausedStatesCanvas, StatusPill, PauseBanner });
