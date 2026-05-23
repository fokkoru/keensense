// Lists view — grid of list cards, inline rename, detail panel

const { useState: useStateL, useRef: useRefL, useEffect: useEffectL } = React;

function ListSpark({ points, color, width = 120, height = 28 }) {
  if (!points || points.length < 2) return null;
  const min = Math.min(...points);
  const max = Math.max(...points);
  const range = max - min || 1;
  const step = width / (points.length - 1);
  const coords = points.map((v, i) => [i * step, height - ((v - min) / range) * (height - 4) - 2]);
  const d = coords.map(([x, y], i) => (i === 0 ? `M${x.toFixed(1)},${y.toFixed(1)}` : `L${x.toFixed(1)},${y.toFixed(1)}`)).join(' ');
  const areaD = d + ` L${width.toFixed(1)},${height} L0,${height} Z`;
  const gradId = `lg-${Math.random().toString(36).slice(2, 8)}`;
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} style={{ display:'block' }}>
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.22"/>
          <stop offset="100%" stopColor={color} stopOpacity="0"/>
        </linearGradient>
      </defs>
      <path d={areaD} fill={`url(#${gradId})`}/>
      <path d={d} stroke={color} strokeWidth="1.5" fill="none" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
  );
}

function activityLabel(hours) {
  if (hours == null) return '—';
  if (hours < 1) return 'just now';
  if (hours === 1) return '1h ago';
  if (hours < 24) return `${hours}h ago`;
  const d = Math.round(hours / 24);
  return d === 1 ? 'yesterday' : `${d}d ago`;
}

function ListCardCollage({ thumbs, color }) {
  // Up to 4 tiles, arranged in a 2x2 collage. Tinted overlay takes brand color.
  const slots = [0, 1, 2, 3].map(i => thumbs[i] || null);
  return (
    <div className="list-card-collage" aria-hidden="true">
      {slots.map((t, i) => (
        <div key={i} className="list-card-tile" style={{ background: t || 'var(--surface-raised)' }}>
          {!t && <div className="list-card-tile-empty"/>}
        </div>
      ))}
      <div className="list-card-collage-tint" style={{ background: `linear-gradient(135deg, ${color}22, transparent 60%)` }}/>
    </div>
  );
}

function ListCardIcon({ name, color }) {
  return (
    <span className="list-card-icon" style={{ background: `${color}18`, color }}>
      <Icon name={name} size={12} stroke={2.25}/>
    </span>
  );
}

function ListCard({ list, onOpen, onRename, renaming, onStartRename, onCancelRename }) {
  const inputRef = useRefL(null);
  useEffectL(() => { if (renaming && inputRef.current) { inputRef.current.focus(); inputRef.current.select(); } }, [renaming]);

  const dropColor = list.isDrops ? 'var(--green-strong)' : list.color;
  const bigDrop = list.biggestDrop;

  const commit = (e) => {
    const v = e.target.value.trim();
    onRename(list.id, v || list.name);
  };

  return (
    <div className={`list-card ${list.isDrops ? 'is-drops' : ''} ${list.isAll ? 'is-all' : ''}`} onClick={(e) => {
      if (e.target.closest('.list-card-rename') || e.target.closest('.list-card-more') || e.target.closest('.list-card-drag')) return;
      onOpen(list.id);
    }}>
      <button className="list-card-drag" title="Drag to reorder" onClick={(e) => e.stopPropagation()}>
        <Icon name="grip" size={12} stroke={2}/>
      </button>

      <ListCardCollage thumbs={list.thumbs || []} color={list.color}/>

      <div className="list-card-body">
        <div className="list-card-head">
          <span className="list-card-swatch" style={{ background: list.color, boxShadow: list.isDrops ? `0 0 10px ${list.color}` : 'none' }}/>
          {list.icon && <ListCardIcon name={list.icon} color={list.color}/>}
          <div className="list-card-title-wrap" style={{ flex:1, minWidth: 0 }}>
            {renaming ? (
              <input
                ref={inputRef}
                className="list-card-rename"
                defaultValue={list.name}
                onBlur={commit}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') { e.target.blur(); }
                  if (e.key === 'Escape') { onCancelRename(); }
                }}
                onClick={(e) => e.stopPropagation()}
              />
            ) : (
              <div className="list-card-title" onDoubleClick={(e) => { e.stopPropagation(); onStartRename(list.id); }} title="Double-click to rename">
                {list.name}
              </div>
            )}
          </div>
          <button className="list-card-more" title="More" onClick={(e) => e.stopPropagation()}>
            <Icon name="more-v" size={13} stroke={2}/>
          </button>
        </div>

        {list.note && <div className="list-card-note">{list.note}</div>}

        <div className="list-card-stats">
          <div className="list-card-stat">
            <div className="list-card-stat-label">Items</div>
            <div className="list-card-stat-value tabular">{list.count}</div>
          </div>
          {list.totalValue != null && (
            <div className="list-card-stat">
              <div className="list-card-stat-label">Total value</div>
              <div className="list-card-stat-value tabular">${list.totalValue.toLocaleString()}</div>
            </div>
          )}
          <div className="list-card-stat list-card-stat-spark">
            <div className="list-card-stat-label">30-day trend</div>
            <ListSpark points={list.sparkline || [1,1]} color={dropColor} width={120} height={26}/>
          </div>
        </div>

        <div className="list-card-footer">
          {bigDrop ? (
            <span className="list-card-drop">
              <Icon name="down" size={10} stroke={3}/>
              <strong className="tabular">{Math.abs(bigDrop.pct)}%</strong>
              <span className="list-card-drop-title">{bigDrop.title}</span>
              <span className="list-card-drop-save tabular">−${bigDrop.save}</span>
            </span>
          ) : (
            <span className="list-card-quiet">No drops yet</span>
          )}
          <span className="list-card-activity">
            <Icon name="pulse" size={10} stroke={2.25}/>
            <span className="tabular">{activityLabel(list.activityHours)}</span>
          </span>
        </div>
      </div>
    </div>
  );
}

function NewListCard({ onCreate }) {
  return (
    <button className="list-card list-card-new" onClick={onCreate}>
      <div className="list-card-new-plus"><Icon name="plus" size={22} stroke={2}/></div>
      <div className="list-card-new-title">New list</div>
      <div className="list-card-new-sub">Group products by vibe, occasion, or room</div>
    </button>
  );
}

// Detail view — products filtered by list, inline
function ListDetail({ list, onBack, onViewLogs }) {
  const { PRODUCTS } = window.SENSE_DATA;
  // Filter demo: pretend products matching the list color are in it (or show all for All tracked / Price drops)
  const items = list.isAll
    ? PRODUCTS
    : list.isDrops
      ? PRODUCTS.filter(p => p.now < p.prev)
      : PRODUCTS.filter(p => (p.listColor || '').toLowerCase() === (list.color || '').toLowerCase()).concat(PRODUCTS.slice(0, Math.max(0, Math.min(3, list.count - 1))));
  const shown = items.slice(0, Math.min(items.length, list.count));

  return (
    <div className="list-detail">
      <div className="list-detail-head">
        <button className="btn-ghost" onClick={onBack}>
          <Icon name="back" size={13} stroke={2.5}/>All lists
        </button>
        <div className="list-detail-title-wrap">
          <span className="list-card-swatch" style={{ background: list.color, width: 10, height: 10, boxShadow: list.isDrops ? `0 0 10px ${list.color}` : 'none' }}/>
          <h2 className="list-detail-title">{list.name}</h2>
          <span className="list-detail-count tabular">{shown.length}</span>
        </div>
        <div style={{ flex: 1 }}/>
        <button className="btn-ghost"><Icon name="plus" size={13} stroke={2.5}/>Add product</button>
        <button className="btn-ghost"><Icon name="tag" size={13} stroke={2.5}/>Edit list</button>
      </div>

      {list.note && <div className="list-detail-note">{list.note}</div>}

      <div className="list-detail-stats">
        <span className="stat-chip"><span className="stat-dot cyan"/>{shown.length} <strong>tracked</strong></span>
        {list.totalValue != null && <span className="stat-chip"><span className="stat-dot blue"/>${list.totalValue.toLocaleString()} <strong>total value</strong></span>}
        {list.biggestDrop && <span className="stat-chip"><span className="stat-dot green"/>{Math.abs(list.biggestDrop.pct)}% <strong>biggest drop</strong></span>}
      </div>

      <div className="prod-list" style={{ marginTop: 14 }}>
        {shown.length === 0 && (
          <div className="logs-empty">
            <Icon name="list" size={22} stroke={1.5}/>
            <div className="logs-empty-title">This list is empty</div>
            <div className="logs-empty-sub">Track a product and add it to <strong>{list.name}</strong>, or drag products in from another list.</div>
          </div>
        )}
        {shown.map(p => <ProductRow key={p.id + list.id} p={p} onViewLogs={onViewLogs}/>)}
      </div>
    </div>
  );
}

function ListsView({ onViewLogs }) {
  const base = window.SENSE_DATA.LISTS;
  // Ignore "All tracked" as a card — it lives as a subtle banner on top
  const [lists, setLists] = useStateL(base);
  const [openId, setOpenId] = useStateL(null);
  const [renameId, setRenameId] = useStateL(null);

  const openList = lists.find(l => l.id === openId);

  const handleRename = (id, newName) => {
    setLists(prev => prev.map(l => l.id === id ? { ...l, name: newName } : l));
    setRenameId(null);
  };
  const handleCreate = () => {
    const n = lists.length + 1;
    // List-tag palette — see styles/theme.css → --tag-*
    const colors = ['var(--tag-hot)', 'var(--tag-mint)', 'var(--tag-gold)', 'var(--tag-violet)'];
    const newList = {
      id: `new-${n}`, name: 'New list', color: colors[n % colors.length],
      count: 0, note: 'Add products to get started', icon: 'sparkle',
      sparkline: [50, 50, 50, 50, 50, 50, 50, 50, 50, 50], thumbs: [],
      activityHours: 0,
    };
    setLists(prev => [...prev.filter(l => !l.isAll), newList, ...prev.filter(l => l.isAll)]);
    setRenameId(newList.id);
  };

  if (openList) {
    return <ListDetail list={openList} onBack={() => setOpenId(null)} onViewLogs={onViewLogs}/>;
  }

  const grid = lists.filter(l => !l.isAll);
  const all = lists.find(l => l.isAll);

  return (
    <div className="lists-view">
      <div className="lists-toolbar">
        <div className="frame-label" style={{ margin: 0 }}>
          <span className="frame-label-num">LISTS</span>
          <span className="frame-label-title">{grid.length} collections</span>
          <span className="frame-label-desc">Drag to reorder · Double-click a name to rename · Click a card to open</span>
        </div>
        <div style={{ flex: 1 }}/>
        <button className="btn-ghost" style={{ whiteSpace:'nowrap' }}><Icon name="sparkle" size={13} stroke={2.25}/>Sort · Most activity</button>
      </div>

      <div className="lists-grid">
        {grid.map(l => (
          <ListCard
            key={l.id}
            list={l}
            onOpen={setOpenId}
            onRename={handleRename}
            renaming={renameId === l.id}
            onStartRename={setRenameId}
            onCancelRename={() => setRenameId(null)}
          />
        ))}
        <NewListCard onCreate={handleCreate}/>
      </div>
    </div>
  );
}

Object.assign(window, { ListsView });
