// Expandable log detail — Pipeline layout
// Foregrounds the winning source with losing attempts in a collapsible strip.

const { useState: useStateLD } = React;

// Status → color / glyph
const STATUS_META = {
  ok:    { label: 'extracted', color: 'var(--green)',    bg: 'var(--green-bg)',   dot: 'var(--green-strong)', glyph: '✓' },
  miss:  { label: 'no data',   color: 'var(--text-dim)', bg: 'var(--surface-raised)', dot: 'var(--text-dim)',  glyph: '—' },
  stale: { label: 'stale',     color: 'var(--hot-strong)', bg: 'var(--hot-bg)', dot: 'var(--hot-strong)', glyph: '!' },
  fail:  { label: 'failed',    color: 'var(--hot-strong)',      bg: 'var(--hot-bg)',     dot: 'var(--hot-strong)',         glyph: '✗' },
  skip:  { label: 'skipped',   color: 'var(--text-dim)', bg: 'var(--surface-raised)', dot: 'var(--text-dim)',  glyph: '·' },
};

// Layer identifier → human-friendly
const LAYER_LABEL = {
  'open-tab':     'Open tab',
  'network':      'via network',
  'dom-mutation': 'DOM mutation',
  'gemini-nano':  'Gemini Nano',
  'claude-haiku': 'Claude Haiku',
};

// --- Lightweight JSON / CSS / meta syntax highlighter (regex, keeps bundle tiny) ---
function highlight(text, kind) {
  if (!text) return text;
  if (kind === 'json') {
    return text
      .replace(/"([^"\\]|\\.)*"(?=\s*:)/g, m => `<span class="tok-key">${m}</span>`)
      .replace(/: ?"([^"\\]|\\.)*"/g, m => m.replace(/"([^"\\]|\\.)*"/, s => `<span class="tok-str">${s}</span>`))
      .replace(/: ?(-?\d+(\.\d+)?)/g, (m, n) => m.replace(n, `<span class="tok-num">${n}</span>`))
      .replace(/\b(true|false|null)\b/g, '<span class="tok-kw">$1</span>');
  }
  if (kind === 'meta') {
    return text.replace(/^([\w:-]+)(=)("[^"]*")/gm,
      (_, k, eq, v) => `<span class="tok-key">${k}</span>${eq}<span class="tok-str">${v}</span>`);
  }
  if (kind === 'text') {
    return text.replace(/^([^\n→]+?)(\s*→\s*)(.*)$/gm,
      (_, sel, arr, val) => `<span class="tok-key">${sel}</span><span class="tok-arrow">${arr}</span><span class="tok-str">${val}</span>`);
  }
  if (kind === 'llm') {
    return text
      .replace(/^([A-Z][a-z]+):/gm, '<span class="tok-kw">$&</span>')
      .replace(/(\{[^}]+\})/g, '<span class="tok-str">$1</span>')
      .replace(/(\d+)/g, '<span class="tok-num">$1</span>');
  }
  if (kind === 'note') {
    return text.replace(/^\/\/.*$/gm, '<span class="tok-comment">$&</span>');
  }
  return text;
}

function esc(s) { return String(s).replace(/[&<>]/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;' }[c])); }

function Snippet({ text, kind }) {
  const html = highlight(esc(text || ''), kind);
  return <pre className="ld-snippet"><code dangerouslySetInnerHTML={{ __html: html }}/></pre>;
}

// =====================================================================
// Shared header — appears at the top of the detail panel
// =====================================================================
function DetailHeader({ detail }) {
  const okCount = detail.attempts.filter(a => a.status === 'ok').length;
  const total = detail.attempts.length;

  return (
    <div className="ld-head">
      <div className="ld-head-row">
        <div className="ld-head-metric">
          <span className="ld-head-k">HTTP</span>
          <span className={`ld-head-v tabular ${detail.httpStatus >= 400 ? 'is-err' : 'is-ok'}`}>
            {detail.httpStatus}
          </span>
        </div>
        <div className="ld-head-metric">
          <span className="ld-head-k">Profile</span>
          <span className="ld-head-v ld-head-v-mono">{detail.profile}</span>
        </div>
        <div className="ld-head-metric">
          <span className="ld-head-k">Layers</span>
          <span className="ld-head-v">
            {detail.layers.map((l, i) => (
              <React.Fragment key={l}>
                {i > 0 && <span className="ld-head-arr">→</span>}
                <span className="ld-head-chip">{LAYER_LABEL[l] || l}</span>
              </React.Fragment>
            ))}
          </span>
        </div>
        <div className="ld-head-spacer"/>
        <div className="ld-head-tally tabular">
          <span className="ld-tally-num">{okCount}</span>
          <span className="ld-tally-slash">/</span>
          <span className="ld-tally-total">{total}</span>
          <span className="ld-tally-lbl">layers hit</span>
        </div>
      </div>
      {detail.errorMessage && (
        <div className="ld-err">
          <span className="ld-err-code">{detail.errorCode}</span>
          {detail.errorMessage}
        </div>
      )}
    </div>
  );
}

// =====================================================================
// Pipeline body — winner foregrounded, losers in a collapsible strip
// =====================================================================
function DetailPipeline({ detail }) {
  const [openId, setOpenId] = useStateLD(null);
  const winner = detail.attempts.find(a => a.id === detail.winner);
  const losers = detail.attempts.filter(a => a.id !== detail.winner);

  return (
    <div className="ld-pipeline">
      <DetailHeader detail={detail}/>

      {/* Pipeline rail */}
      <div className="ld-pipe-rail">
        {detail.attempts.map((a, i) => {
          const meta = STATUS_META[a.status];
          const isWinner = a.id === detail.winner;
          return (
            <React.Fragment key={a.id}>
              {i > 0 && <span className="ld-pipe-link"/>}
              <button
                className={`ld-pipe-node ld-pipe-${a.status} ${isWinner ? 'is-winner' : ''}`}
                onClick={() => setOpenId(a.id === openId ? null : a.id)}
              >
                <span className="ld-pipe-glyph" style={{ background: meta.bg, color: meta.color }}>
                  {meta.glyph}
                </span>
                <span className="ld-pipe-body">
                  <span className="ld-pipe-label">{a.label}</span>
                  <span className="ld-pipe-meta tabular">
                    {a.ms}ms{a.value ? ` · ${a.value}` : ''}
                  </span>
                </span>
                {isWinner && <span className="ld-pipe-flag">used</span>}
              </button>
            </React.Fragment>
          );
        })}
      </div>

      {/* Winner card */}
      {winner && (
        <div className="ld-winner">
          <div className="ld-winner-head">
            <div className="ld-winner-badge">
              <Icon name="check" size={11} stroke={3}/>
              Winning source
            </div>
            <div className="ld-winner-layer">{winner.label}</div>
            <div className="ld-winner-spacer"/>
            {winner.confidence != null && (
              <div className="ld-confidence" title={`Confidence ${Math.round(winner.confidence * 100)}%`}>
                <span className="ld-confidence-bar">
                  <span className="ld-confidence-fill" style={{ width: `${winner.confidence * 100}%` }}/>
                </span>
                <span className="ld-confidence-num tabular">{Math.round(winner.confidence * 100)}%</span>
              </div>
            )}
            <div className="ld-winner-price tabular">{winner.value}</div>
          </div>
          <Snippet text={winner.snippet} kind={winner.kind}/>
        </div>
      )}

      {/* Losers — collapsible list */}
      {losers.length > 0 && (
        <div className="ld-losers">
          <div className="ld-losers-head">
            <span className="ld-losers-title">Other attempts</span>
            <span className="ld-losers-count tabular">{losers.length}</span>
          </div>
          {losers.map(a => {
            const meta = STATUS_META[a.status];
            const isOpen = openId === a.id;
            return (
              <div key={a.id} className={`ld-loser ld-loser-${a.status} ${isOpen ? 'open' : ''}`}>
                <button className="ld-loser-row" onClick={() => setOpenId(isOpen ? null : a.id)}>
                  <span className="ld-loser-dot" style={{ background: meta.dot }}/>
                  <span className="ld-loser-label">{a.label}</span>
                  <span className="ld-loser-status" style={{ color: meta.color }}>{meta.label}</span>
                  <span className="ld-loser-ms tabular">{a.ms}ms</span>
                  <span className="ld-loser-val tabular">{a.value || '—'}</span>
                  <Icon name="chevron-down" size={11} stroke={2.5} style={{ transform: isOpen ? 'rotate(180deg)' : '', transition: 'transform 160ms' }}/>
                </button>
                {isOpen && <div className="ld-loser-body"><Snippet text={a.snippet} kind={a.kind}/></div>}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// =====================================================================
// Footer actions
// =====================================================================
function DetailFooter() {
  return (
    <div className="ld-foot">
      <button className="ld-foot-btn">
        <Icon name="refresh" size={11} stroke={2.5}/>
        Re-run check
      </button>
      <button className="ld-foot-btn">
        <Icon name="external" size={11} stroke={2.5}/>
        Open product page
      </button>
      <button className="ld-foot-btn ld-foot-btn-primary">
        <Icon name="logs" size={11} stroke={2.5}/>
        Debug in console
      </button>
    </div>
  );
}

// =====================================================================
// Root
// =====================================================================
function LogDetail({ detail }) {
  if (!detail) return null;
  return (
    <div className="ld-root" onClick={e => e.stopPropagation()}>
      <DetailPipeline detail={detail}/>
      <DetailFooter/>
    </div>
  );
}

Object.assign(window, { LogDetail });
