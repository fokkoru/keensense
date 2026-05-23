// Popup — the 360px extension popup (tracked state)

const { useState } = React;

function PopupBrand() {
  return (
    <div className="pop-brand">
      <div className="pop-mark"><img src="assets/icon128.png" alt="" width="22" height="22"/></div>
      <div>
        <div className="pop-name">keensense <span className="pop-ai-chip">AI</span></div>
        <div className="pop-tag">Price tracker</div>
      </div>
    </div>
  );
}

function Popup({ product }) {
  const [range, setRange] = useState('30D');
  const dropAbs = (product.prev - product.now).toFixed(2);
  const dropPct = Math.round(((product.now - product.prev) / product.prev) * 100);
  const isDrop = product.now < product.prev;

  return (
    <div className="popup">
      <div className="pop-header">
        <PopupBrand />
        <div className="pop-actions">
          <button className="icon-btn active" title="Tracked"><Icon name="star" size={15} /></button>
          <button className="icon-btn" title="Refresh"><Icon name="refresh" size={15} /></button>
          <button className="icon-btn" title="More"><Icon name="more-v" size={15} /></button>
        </div>
      </div>

      <div className="pop-body">
        {/* Identity */}
        <div className="identity">
          <div className="identity-thumb" style={{ background: product.thumb, display:'grid', placeItems:'center', color:'rgba(255,255,255,0.8)', fontSize:10, fontWeight:700, letterSpacing:'0.05em' }}>
            {product.thumbLabel}
          </div>
          <div className="identity-body">
            <div className="identity-title">{product.title}</div>
            <div className="identity-meta">
              <span className="identity-store">
                <span className="store-fav" style={{ background: product.storeColor, color: 'white' }}>{product.store[0]}</span>
                {product.store}
              </span>
              <span className="identity-dot">·</span>
              <span className="identity-host tabular">{product.storeHost}</span>
            </div>
          </div>
        </div>

        {/* Hero */}
        <div className="hero">
          <div className="hero-row">
            <span className="hero-price">${product.now.toFixed(2)}</span>
            {isDrop && <span className="hero-delta"><Icon name="down" size={11} stroke={3}/>{dropPct}% · ${dropAbs}</span>}
            {isDrop && <span className="hero-was">was ${product.prev.toFixed(2)}</span>}
          </div>

          <div className="hero-flags">
            <span className="chip chip-in"><span className="chip-dot"></span>{product.stock}</span>
            <span className="chip chip-list" style={{ '--accent': product.listColor }}>{product.list}</span>
            <span className="chip chip-trust"><Icon name="check" size={10} stroke={3}/> Lowest in 30d</span>
          </div>

          {/* Behaviour hints — what to expect */}
          <div className="hero-hints">
            <span className="hint hint-cadence">
              <Icon name="refresh" size={11} stroke={2.5}/>
              <span>Drops every <strong>3–5 days</strong> · next likely <strong>Fri</strong></span>
            </span>
            <span className="hint hint-alert">
              <Icon name="alert" size={11} stroke={2.5}/>
              <span>Lightning deal possible in <strong>48h</strong></span>
            </span>
          </div>

          {/* Sparkline */}
          <div className="spark-wrap">
            <div className="spark-head">
              <span>Price history</span>
              <span className="spark-head-right">low ${product.low.toFixed(0)} · high ${product.high.toFixed(0)}</span>
            </div>
            <Spark points={product.history} color="var(--accent)" width={328} height={54} showDots ariaLabel="30 day price history"/>
            <div className="spark-ranges">
              {['7D','30D','90D','1Y','All'].map(r => (
                <button key={r} className={`spark-range ${r===range?'active':''}`} onClick={() => setRange(r)}>{r}</button>
              ))}
            </div>
          </div>
        </div>

        {/* Store intelligence removed — cadence/alert moved to hero hints, tech-tier moved to footer */}
      </div>

      <div className="pop-foot">
        <div className="pop-foot-left">
          <span className="live-dot"></span>
          <span>Checked {product.lastCheck}</span>
        </div>
        <button className="btn-primary"><Icon name="eye" size={12} stroke={2.5}/> Open dashboard</button>
      </div>
    </div>
  );
}

Object.assign(window, { Popup });
