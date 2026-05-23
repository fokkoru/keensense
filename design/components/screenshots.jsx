// keensense.app — Chrome Web Store screenshots
// Five 1280x800 marketing compositions.

const { useEffect: useEffectSS, useState: useStateSS } = React;

/* ---------- Shared decorative backgrounds ---------- */

function NavyBg() {
  return (
    <>
      <div className="ss-bg-base ss-bg-navy"/>
      <div className="ss-bg-mesh"/>
      <div className="ss-bg-grid"/>
      <div className="ss-bg-glow ss-bg-glow-mint"/>
      <div className="ss-bg-glow ss-bg-glow-mint-2"/>
    </>
  );
}

function LightBg({ tone = 'mint' }) {
  return (
    <>
      <div className={`ss-bg-base ss-bg-light ss-bg-light-${tone}`}/>
      <div className="ss-bg-grid ss-bg-grid-light"/>
      <div className="ss-bg-glow-light"/>
    </>
  );
}

function DeepBg() {
  return (
    <>
      <div className="ss-bg-base ss-bg-deep"/>
      <div className="ss-bg-mesh ss-bg-mesh-deep"/>
      <div className="ss-bg-grid ss-bg-grid-bright"/>
      <div className="ss-bg-stripe"/>
    </>
  );
}

/* ---------- Common headline block ---------- */

function ShotCopy({ eyebrow, title, sub, align = 'center', accent }) {
  return (
    <div className={`ss-copy ss-copy-${align}`}>
      {eyebrow && (
        <div className="ss-eyebrow">
          <span className="ss-eyebrow-dot"/>
          <span>{eyebrow}</span>
        </div>
      )}
      <h1 className="ss-headline" dangerouslySetInnerHTML={{ __html: title }}/>
      {sub && <p className="ss-sub">{sub}</p>}
      {accent && <div className="ss-copy-accent">{accent}</div>}
    </div>
  );
}

/* =================================================================
 * SHOT 1 — Hero / Drop moment
 * Layout: copy left, popup right. Dark navy with mint glow.
 * ================================================================= */

function Shot1Hero() {
  const product = window.SENSE_DATA.PRODUCTS[0]; // Sony WH-1000XM5

  return (
    <div className="ss-shot ss-shot-1" data-theme="dark">
      <NavyBg/>
      <div className="ss-content ss-content-split">
        <div className="ss-left">
          <ShotCopy
            align="left"
            title="Catch every<br/><span class='ss-accent'>price drop.</span>"
            sub="keensense watches your shortlist across any store and pings you the second a price falls. AI-powered. No account. Yours, privately."
            accent={
              <div className="ss-bullets">
                <div className="ss-bullet"><span className="ss-bullet-mark">→</span>Track anything in one click</div>
                <div className="ss-bullet"><span className="ss-bullet-mark">→</span>Smart alerts when it’s actually a deal</div>
                <div className="ss-bullet"><span className="ss-bullet-mark">→</span>Works on Bazaar, Shopify, anywhere</div>
              </div>
            }
          />
        </div>
        <div className="ss-right">
          <div className="ss-popup-stage">
            <div className="ss-popup-aura"/>
            <div className="ss-popup-wrap">
              <Popup product={product}/>
              <div className="ss-popup-shadow"/>
            </div>
            <div className="ss-float-tag ss-float-drop">
              <span className="ss-float-icon">↓</span>
              <span className="ss-float-text">
                <strong>−25%</strong>
                <span>You saved $102</span>
              </span>
            </div>
            <div className="ss-float-tag ss-float-alert">
              <span className="ss-float-pulse"/>
              <span className="ss-float-text">
                <strong>Alert sent</strong>
                <span>Below target $299</span>
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* =================================================================
 * SHOT 2 — One-click track
 * Layout: copy top, popup hero below with cursor on Track-this CTA.
 * Light mint background.
 * ================================================================= */

function Shot2Track() {
  // Use a different product for visual variety (Aer Day Pack)
  const product = window.SENSE_DATA.PRODUCTS[3];
  const cuddled = { ...product, now: 134, prev: 169, dropPct: -21, low: 134, high: 169,
    history: [169, 169, 159, 159, 169, 159, 149, 149, 149, 144, 144, 139, 134, 134, 134] };

  return (
    <div className="ss-shot ss-shot-2" data-theme="light">
      <LightBg tone="mint"/>
      <div className="ss-content ss-content-split">
        <div className="ss-left">
          <ShotCopy
            align="left"
            title="Track anything,<br/>in <span class='ss-accent'>one tap.</span>"
            sub="keensense detects the product the moment you land on its page. Pick a list, set a target price, done."
            accent={
              <div className="ss-steps">
                <div className="ss-step"><span className="ss-step-num">1</span><div className="ss-step-text"><strong>Detected automatically</strong><span>Schema.org · Open Graph · DOM fallback</span></div></div>
                <div className="ss-step"><span className="ss-step-num">2</span><div className="ss-step-text"><strong>Pick a list</strong><span>Or make a new one in two clicks</span></div></div>
                <div className="ss-step ss-step-cta"><span className="ss-step-num">3</span><div className="ss-step-text"><strong>Track this</strong><span>That's it — keensense takes over</span></div></div>
              </div>
            }
          />
        </div>
        <div className="ss-right">
          <div className="ss-popup-stage-2">
            <div className="ss-popup-aura ss-popup-aura-light"/>
            <div className="ss-popup-wrap ss-popup-wrap-tilt-l">
              <PopupDetected product={cuddled}/>
            </div>
            <div className="ss-callout ss-callout-track">
              <span className="ss-callout-num">1</span>
              <span>Detected</span>
            </div>
            <div className="ss-callout ss-callout-cta">
              <span className="ss-callout-num">3</span>
              <span>Track this</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* =================================================================
 * SHOT 3 — Dashboard / Products
 * Layout: headline top, dashboard window below.
 * Dark navy.
 * ================================================================= */

function FakeDashChrome({ activeTab, search }) {
  const tabs = [
    { id: 'products', label: 'Products', count: 48, icon: 'bag' },
    { id: 'lists',    label: 'Lists',    count: 7,  icon: 'list' },
    { id: 'stores',   label: 'Stores',   count: 12, icon: 'store' },
    { id: 'logs',     label: 'Logs',     count: null,icon: 'logs' },
    { id: 'settings', label: 'Settings', count: null,icon: 'settings' },
  ];
  return (
    <div className="tpl-header" style={{ position:'static' }}>
      <div className="tpl-header-brand">
        <div className="tpl-header-mark"><img src="assets/icon128.png" alt="" width="22" height="22"/></div>
        <div className="tpl-header-name">
          keensense <span className="llm-badge">AI</span>
        </div>
        <span className="tpl-header-sep">/</span>
        <span className="tpl-header-sub">price tracker</span>
      </div>
      <div className="tpl-header-tabs">
        {tabs.map(t => (
          <button key={t.id} className={`dash-tab ${t.id===activeTab?'active':''}`}>
            <Icon name={t.icon} size={14} stroke={2}/>
            {t.label}
            {t.count != null && <span className="dash-tab-count">{t.count}</span>}
          </button>
        ))}
      </div>
      <div className="tpl-header-right">
        {search && (
          <div className="search search-compact">
            <Icon name="search" size={13}/>
            <span style={{ flex:1 }}>{search}</span>
            <span className="search-kbd kbd">⌘K</span>
          </div>
        )}
      </div>
    </div>
  );
}

function Shot3Dashboard() {
  const { PRODUCTS } = window.SENSE_DATA;
  // Show only first 4 products to fit nicely
  const items = PRODUCTS.slice(0, 4);

  return (
    <div className="ss-shot ss-shot-3" data-theme="dark">
      <NavyBg/>
      <div className="ss-content ss-content-stack">
        <ShotCopy
          align="center"
          title="Your whole wishlist,<br/><span class='ss-accent'>one quiet place.</span>"
          sub="48 products. 12 stores. Every price drop in plain sight."
        />
        <div className="ss-window">
          <div className="ss-window-chrome">
            <div className="ss-win-dots"><span/><span/><span/></div>
            <div className="ss-win-addr">
              <Icon name="lock" size={10} stroke={2}/>
              <span className="tabular">chrome-extension://keensense/dashboard</span>
            </div>
          </div>
          <div className="ss-dash-scale">
            <div className="dash" style={{ width: 1280, borderRadius: 0, border: 'none' }}>
              <FakeDashChrome activeTab="products" search="Search 48 products…"/>
              <div className="dash-inner">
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
                      {items.map(p => <ProductRow key={p.id} p={p} onViewLogs={() => {}}/>)}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* =================================================================
 * SHOT 4 — Lists
 * Layout: headline top, lists grid window below.
 * Light cream/mint.
 * ================================================================= */

function Shot4Lists() {
  return (
    <div className="ss-shot ss-shot-4" data-theme="light">
      <LightBg tone="cream"/>
      <div className="ss-content ss-content-stack">
        <ShotCopy
          align="center"
          title="Group products<br/><span class='ss-accent'>the way you shop.</span>"
          sub="Wardrobe. Tech. Gift ideas. Wishlists that match how you actually think."
        />
        <div className="ss-window">
          <div className="ss-window-chrome">
            <div className="ss-win-dots"><span/><span/><span/></div>
            <div className="ss-win-addr">
              <Icon name="lock" size={10} stroke={2}/>
              <span className="tabular">chrome-extension://keensense/dashboard#lists</span>
            </div>
          </div>
          <div className="ss-dash-scale ss-dash-scale-lists">
            <div className="dash" style={{ width: 1280, borderRadius: 0, border: 'none' }}>
              <FakeDashChrome activeTab="lists" search="Search 7 lists…"/>
              <div className="dash-inner">
                <ListsView onViewLogs={() => {}}/>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* =================================================================
 * SHOT 5 — Closing / Save without watching
 * Layout: copy left, stack of "drop won" alert cards right.
 * Deep navy with mint accent.
 * ================================================================= */

function Shot5Close() {
  const { PRODUCTS } = window.SENSE_DATA;
  const find = (id) => PRODUCTS.find(p => p.id === id);

  // Hand-curated wins — keep titles short and copy punchy.
  const wins = [
    { p: find('p1'), was: 399.99, now: 298.00, list: 'Headphones', listColor: '#2563eb', t: '2m ago' },
    { p: find('p5'), was: 49.99,  now: 39.99,  list: 'Gift ideas', listColor: '#f59e0b', t: '18h ago' },
    { p: find('p6'), was: 149.99, now: 124.99, list: 'Tech',       listColor: '#059669', t: 'Yesterday' },
    { p: find('p3'), was: 38.00,  now: 32.00,  list: 'Kitchen',    listColor: '#0ea5e9', t: '2 days ago' },
  ];
  const totalSaved = wins.reduce((s, w) => s + (w.was - w.now), 0);

  return (
    <div className="ss-shot ss-shot-5" data-theme="dark">
      <DeepBg/>
      <div className="ss-content ss-content-split">
        <div className="ss-left">
          <ShotCopy
            align="left"
            title="Your patience,<br/><span class='ss-accent'>automated.</span>"
            sub="Set a target. Forget about it. keensense pings you the second a price drops below — across every store on your list."
            accent={
              <div className="ss-savings">
                <div className="ss-savings-row">
                  <div className="ss-savings-stat">
                    <div className="ss-savings-num tabular">${Math.round(totalSaved).toLocaleString()}</div>
                    <div className="ss-savings-lbl">saved this month</div>
                  </div>
                  <div className="ss-savings-sep"/>
                  <div className="ss-savings-stat">
                    <div className="ss-savings-num tabular">7</div>
                    <div className="ss-savings-lbl">price drops · 30d</div>
                  </div>
                </div>
              </div>
            }
          />
        </div>
        <div className="ss-right">
          <div className="ss-wins-stage">
            <div className="ss-wins-aura"/>
            {wins.map((w, i) => <WinCard key={w.p.id} {...w} idx={i}/>)}
          </div>
        </div>
      </div>
    </div>
  );
}

function WinCard({ p, was, now, list, listColor, t, idx }) {
  const saved = was - now;
  const pct = Math.round((saved / was) * 100);
  const titleShort = p.title.length > 30 ? p.title.slice(0, 28) + '…' : p.title;
  return (
    <div className={`ss-win ss-win-${idx}`}>
      <div className="ss-win-bell">
        <Icon name="bell" size={14} stroke={2.5}/>
      </div>
      <div className="ss-win-body">
        <div className="ss-win-head">
          <span className="ss-win-tag">Price drop</span>
          <span className="ss-win-time tabular">{t}</span>
        </div>
        <div className="ss-win-prod">
          <span className="ss-win-thumb" style={{ background: p.thumb }}/>
          <div className="ss-win-prod-text">
            <div className="ss-win-title">{titleShort}</div>
            <div className="ss-win-meta">
              <span className="ss-win-list" style={{ '--c': listColor }}>
                <span className="ss-win-list-dot"/>{list}
              </span>
              <span className="ss-win-sep">·</span>
              <span>{p.store}</span>
            </div>
          </div>
        </div>
        <div className="ss-win-price-row">
          <span className="ss-win-was tabular">${was.toFixed(2)}</span>
          <span className="ss-win-arrow">→</span>
          <span className="ss-win-now tabular">${now.toFixed(2)}</span>
          <span className="ss-win-pill"><strong>−{pct}%</strong> · <span>save ${saved.toFixed(0)}</span></span>
        </div>
      </div>
    </div>
  );
}

/* =================================================================
 * Gallery container
 * ================================================================= */

function ScreenshotGallery() {
  const [single, setSingle] = useStateSS(() => {
    const m = (typeof location !== 'undefined' && location.hash || '').match(/^#shot-(\d)$/);
    return m ? parseInt(m[1], 10) : null;
  });

  useEffectSS(() => {
    const onHash = () => {
      const m = (location.hash || '').match(/^#shot-(\d)$/);
      setSingle(m ? parseInt(m[1], 10) : null);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const shots = [
    { id: 1, label: 'Drop moment',     theme: 'dark',  el: <Shot1Hero/> },
    { id: 2, label: 'One-click track', theme: 'light', el: <Shot2Track/> },
    { id: 3, label: 'Dashboard',       theme: 'dark',  el: <Shot3Dashboard/> },
    { id: 4, label: 'Lists',           theme: 'light', el: <Shot4Lists/> },
    { id: 5, label: 'Save without watching', theme: 'dark',  el: <Shot5Close/> },
  ];

  const downloadOne = async (id) => {
    const node = document.querySelector(`[data-shot-id="${id}"]`);
    if (!node || !window.htmlToImage) return;
    const dataUrl = await window.htmlToImage.toPng(node, {
      width: 1280, height: 800, pixelRatio: 2, cacheBust: true,
      style: { transform: 'none' }
    });
    const a = document.createElement('a');
    a.download = `keensense-chrome-store-${String(id).padStart(2, '0')}.png`;
    a.href = dataUrl;
    a.click();
  };
  const downloadAll = async () => {
    for (const s of shots) {
      // Sequential — give the browser time
      await downloadOne(s.id);
      await new Promise(r => setTimeout(r, 350));
    }
  };

  return (
    <div className={`ss-gallery ${single ? 'ss-gallery-single' : ''}`}>
      {!single && (
        <header className="ss-gallery-head">
          <div className="ss-gallery-brand">
            <img src="assets/icon128.png" alt="" width="32" height="32"/>
            <div>
              <div className="ss-gallery-title">keensense.app — Chrome Web Store screenshots</div>
              <div className="ss-gallery-sub">
                5 marketing tiles · 1280×800 · click <kbd>Download</kbd> per tile or
                {' '}<button className="ss-gallery-link" onClick={downloadAll}>download all</button>
              </div>
            </div>
          </div>
          <nav className="ss-gallery-nav">
            {shots.map(s => (
              <a key={s.id} href={`#shot-${s.id}`} className="ss-gallery-nav-item">
                <span className="ss-gallery-nav-num">0{s.id}</span>
                <span className="ss-gallery-nav-label">{s.label}</span>
              </a>
            ))}
          </nav>
        </header>
      )}

      <div className="ss-gallery-grid">
        {shots
          .filter(s => !single || s.id === single)
          .map(s => (
          <div key={s.id} className="ss-tile" id={`tile-${s.id}`}>
            {!single && (
              <div className="ss-tile-head">
                <span className="ss-tile-num">0{s.id}</span>
                <span className="ss-tile-label">{s.label}</span>
                <span className="ss-tile-theme">{s.theme}</span>
                <button className="ss-tile-dl" onClick={() => downloadOne(s.id)}>
                  <Icon name="down" size={11} stroke={2.5}/>Download
                </button>
              </div>
            )}
            <div className="ss-tile-canvas" data-shot-id={s.id}>
              {s.el}
            </div>
          </div>
        ))}
      </div>

      {single && !/clean/.test(location.search || '') && (
        <div className="ss-gallery-floating">
          <a href="#" onClick={(e) => { e.preventDefault(); location.hash = ''; }} className="ss-gallery-pill">← All</a>
          {shots.map(s => (
            <a key={s.id} href={`#shot-${s.id}`} className={`ss-gallery-pill ${single===s.id?'active':''}`}>0{s.id}</a>
          ))}
          <button className="ss-gallery-pill ss-gallery-pill-cta" onClick={() => downloadOne(single)}>Download PNG</button>
        </div>
      )}
    </div>
  );
}

Object.assign(window, { ScreenshotGallery });
