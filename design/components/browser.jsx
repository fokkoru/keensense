// Browser chrome — lightweight light-theme window for the popup scene

function ProductPageMock({ product }) {
  return (
    <div style={{ padding: '48px 72px', maxWidth: 1200, margin: '0 auto', color:'#1f2937', fontFamily:'var(--font-sans)' }}>
      <div style={{ fontSize: 12, color:'#6b7280', marginBottom: 10 }}>Electronics › Headphones › Over-ear</div>
      <div style={{ display:'grid', gridTemplateColumns:'440px 1fr', gap: 48 }}>
        <div style={{ aspectRatio:'1/1', background: product.thumb, borderRadius: 16, display:'grid', placeItems:'center', color:'rgba(255,255,255,0.75)', fontSize: 22, fontWeight: 700, letterSpacing:'0.08em' }}>
          {product.thumbLabel}
        </div>
        <div>
          <div style={{ fontSize: 12, color:'#2563eb', fontWeight: 600, textTransform:'uppercase', letterSpacing:'0.05em' }}>Sony</div>
          <h1 style={{ fontSize: 22, fontWeight: 600, margin:'6px 0 10px', lineHeight: 1.3, color:'#0f172a' }}>{product.title}</h1>
          <div style={{ fontSize: 12, color:'#6b7280', marginBottom: 16 }}>★★★★★ 4.7 · 24,381 ratings</div>
          <div style={{ fontSize: 34, fontWeight: 700, color:'#0f172a', fontVariantNumeric:'tabular-nums' }} id="mock-price">${product.now.toFixed(2)}</div>
          <div style={{ fontSize: 13, color:'#059669', fontWeight: 600, marginTop: 4 }}>Save $101.99 (25%) · lowest in 30 days</div>
          <div style={{ marginTop: 24, display:'flex', gap: 12 }}>
            <div style={{ padding:'10px 22px', background:'#fbbf24', borderRadius: 999, fontWeight: 600, fontSize: 13 }}>Add to cart</div>
            <div style={{ padding:'10px 22px', background:'#f59e0b', borderRadius: 999, fontWeight: 600, fontSize: 13, color:'white' }}>Buy now</div>
          </div>
          <div style={{ marginTop: 28, fontSize: 13, color:'#374151', lineHeight: 1.6 }}>
            Industry-leading noise canceling with Auto NC Optimizer. Up to 30 hr battery. Crystal-clear hands-free calling and Alexa voice control.
          </div>
        </div>
      </div>
    </div>
  );
}

function BrowserScene({ product }) {
  return (
    <div style={{
      position: 'relative',
      background: 'linear-gradient(180deg, #e5e7eb 0%, #d1d5db 100%)',
      borderRadius: 14,
      boxShadow: '0 30px 80px rgba(15,23,42,0.18), 0 2px 6px rgba(15,23,42,0.08)',
      border: '1px solid rgba(15,23,42,0.1)',
      overflow: 'hidden',
      height: 720,
    }}>
      {/* Title bar */}
      <div style={{ height: 38, display:'flex', alignItems:'center', gap: 10, padding:'0 14px', background:'#f3f4f6', borderBottom:'1px solid rgba(15,23,42,0.08)' }}>
        <div style={{ display:'flex', gap: 8 }}>
          <div style={{ width: 12, height: 12, borderRadius:'50%', background:'#ff5f57' }}/>
          <div style={{ width: 12, height: 12, borderRadius:'50%', background:'#febc2e' }}/>
          <div style={{ width: 12, height: 12, borderRadius:'50%', background:'#28c840' }}/>
        </div>
        <div style={{ display:'flex', gap: 4, marginLeft: 12, alignItems:'flex-end', height: 32 }}>
          <div style={{ padding:'0 14px', height: 28, display:'flex', alignItems:'center', gap: 8, background:'white', borderRadius:'8px 8px 0 0', fontSize: 12, color:'#0f172a', fontWeight: 500 }}>
            <div style={{ width: 12, height: 12, borderRadius:'50%', background:'#ff9900' }}/>
            Sony WH-1000XM5 — bazaar.example
            <div style={{ width: 14, height: 14, color:'#9ca3af', marginLeft: 6 }}><Icon name="x" size={12}/></div>
          </div>
          <div style={{ padding:'0 14px', height: 26, display:'flex', alignItems:'center', gap: 8, fontSize: 12, color:'#6b7280' }}>
            keensense · Dashboard
          </div>
        </div>
      </div>
      {/* URL bar */}
      <div style={{ height: 44, display:'flex', alignItems:'center', gap: 8, padding:'0 14px', background:'white', borderBottom:'1px solid rgba(15,23,42,0.06)' }}>
        <div style={{ display:'flex', gap: 4, color:'#6b7280' }}>
          <div style={{ width: 26, height: 26, display:'grid', placeItems:'center', borderRadius: 6 }}><Icon name="chevron-down" size={14} style={{ transform:'rotate(90deg)' }}/></div>
          <div style={{ width: 26, height: 26, display:'grid', placeItems:'center', borderRadius: 6, opacity: 0.4 }}><Icon name="chevron-down" size={14} style={{ transform:'rotate(-90deg)' }}/></div>
          <div style={{ width: 26, height: 26, display:'grid', placeItems:'center', borderRadius: 6 }}><Icon name="refresh" size={13}/></div>
        </div>
        <div style={{ flex: 1, height: 30, borderRadius: 15, background:'#f1f5f9', display:'flex', alignItems:'center', gap: 10, padding:'0 14px', fontSize: 12.5, color:'#374151' }}>
          <Icon name="lock" size={12} style={{ color:'#10b981' }}/>
          <span style={{ flex: 1 }}>bazaar.example<span style={{ color:'#9ca3af' }}>/Sony-WH-1000XM5-Noise-Canceling-Headphones/dp/B09XS7JWHH</span></span>
        </div>
        {/* Extension tray */}
        <div style={{ display:'flex', gap: 2, color:'#6b7280' }}>
          <div style={{ width: 26, height: 26, display:'grid', placeItems:'center', borderRadius: 6 }}><Icon name="star" size={13}/></div>
          <div style={{ width: 26, height: 26, display:'grid', placeItems:'center', borderRadius: 6, opacity: 0.5 }}><Icon name="sparkle" size={13}/></div>
          {/* keensense icon — highlighted */}
          <div style={{ position:'relative', width: 28, height: 28, display:'grid', placeItems:'center', borderRadius: 7, background:'rgba(20, 209, 195, 0.14)', border:'1px solid rgba(20, 209, 195, 0.3)' }}>
            <img src="assets/icon128.png" alt="" width="18" height="18" style={{display:'block'}}/>
            <span style={{ position:'absolute', top:-3, right:-3, minWidth:14, height:14, borderRadius: 7, background:'#10b981', color:'white', fontSize: 9, fontWeight: 700, display:'grid', placeItems:'center', padding:'0 3px', border:'1.5px solid white' }}>7</span>
          </div>
          <div style={{ width: 26, height: 26, display:'grid', placeItems:'center', borderRadius: 6, opacity: 0.5 }}><Icon name="more-v" size={13}/></div>
        </div>
      </div>

      {/* Content */}
      <div style={{ background:'white', height: 'calc(100% - 82px)', overflow:'hidden', position:'relative' }}>
        <ProductPageMock product={product}/>

        {/* Crosshair on price (picker visualization) — anchored on left side of product page, popup is on the right */}
        <div className="picker-crosshair" data-label={`$${product.now.toFixed(2)} · auto-detected`}
             style={{ top: 220, left: 590, width: 160, height: 46 }}/>

        {/* Popup anchored to extension icon */}
        <div className="popup-wrap">
          <Popup product={product}/>
        </div>
      </div>
    </div>
  );
}

Object.assign(window, { BrowserScene });
