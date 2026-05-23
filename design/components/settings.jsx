// Settings — full settings tab for keensense dashboard.
// Every row is label + description + control. Keeps in tone with existing design.

const { useState: useSettingsState, useEffect: useSettingsEffect, useRef: useSettingsRef } = React;

/* ---------- Primitive controls ---------- */

function Toggle({ on, onChange, ariaLabel }) {
  return (
    <button
      role="switch"
      aria-checked={on}
      aria-label={ariaLabel}
      className={`tgl ${on ? 'on' : ''}`}
      onClick={() => onChange && onChange(!on)}
    />
  );
}

function Segmented({ value, onChange, options }) {
  return (
    <div className="settings-seg" role="radiogroup">
      {options.map(o => (
        <button
          key={o.value}
          className={`settings-seg-btn ${value === o.value ? 'active' : ''}`}
          onClick={() => onChange(o.value)}
          role="radio"
          aria-checked={value === o.value}
        >
          {o.icon && <Icon name={o.icon} size={12} stroke={2}/>}
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Radio({ value, onChange, options }) {
  return (
    <div className="settings-radio" role="radiogroup">
      {options.map(o => (
        <label key={o.value} className={value === o.value ? 'active' : ''}>
          <input
            type="radio"
            name={o.name}
            checked={value === o.value}
            onChange={() => onChange(o.value)}
            style={{ position: 'absolute', opacity: 0, pointerEvents: 'none' }}
          />
          <span className="settings-radio-mark"/>
          {o.label}
        </label>
      ))}
    </div>
  );
}

function Select({ value, onChange, options }) {
  return (
    <select
      className="settings-select"
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      {options.map(o => (
        <option key={o.value} value={o.value}>{o.label}</option>
      ))}
    </select>
  );
}

function NumberInput({ value, onChange, unit, width = 120 }) {
  return (
    <div className="settings-input-wrap">
      <input
        type="number"
        className="settings-input with-unit"
        style={{ width }}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {unit && <span className="settings-input-unit">{unit}</span>}
    </div>
  );
}

function PasswordField({ value, onChange, placeholder }) {
  const [visible, setVisible] = useSettingsState(false);
  return (
    <div className="settings-input-wrap">
      <input
        type={visible ? 'text' : 'password'}
        className="settings-input password"
        value={value}
        placeholder={placeholder || 'sk-...'}
        onChange={(e) => onChange(e.target.value)}
      />
      <button
        className="settings-input-eye"
        title={visible ? 'Hide' : 'Show'}
        onClick={() => setVisible(v => !v)}
      >
        <Icon name="eye" size={13} stroke={2}/>
      </button>
    </div>
  );
}

/* ---------- Row wrapper ---------- */

function SettingRow({ label, desc, badges, children, stacked }) {
  return (
    <div className={`setting-row ${stacked ? 'stacked' : ''}`}>
      <div className="setting-label-wrap">
        <div className="setting-label">
          <span>{label}</span>
          {badges}
        </div>
        {desc && <div className="setting-desc">{desc}</div>}
      </div>
      <div className="setting-control">{children}</div>
    </div>
  );
}

function Card({ icon, title, sub, danger, id, children }) {
  return (
    <section id={id} className={`settings-card ${danger ? 'danger' : ''}`}>
      <div className="settings-card-head">
        <div className="settings-card-head-icon">
          <Icon name={icon} size={14} stroke={2.2}/>
        </div>
        <div className="settings-card-title">{title}</div>
        {sub && <div className="settings-card-sub">{sub}</div>}
      </div>
      {children}
    </section>
  );
}

/* ---------- Main view ---------- */

function SettingsView() {
  // Local state (all in-memory — no persistence needed for a mock).
  const [s, setS] = useSettingsState({
    theme: 'auto',
    updateInterval: '24h',
    tabBudget: 'balanced',
    quietHours: true,
    priceDrop: true,
    threshold: 0,
    discount: true,
    backInStock: false,
    digest: 'off',
    llmEnabled: true,
    apiKey: '••••••••••••••••••••••',
    model: 'gpt-4.1-nano',
    chromeAi: true,
    aiBudget: 50,
    autoExport: false,
    retention: '2y',
  });
  const update = (k, v) => setS(prev => ({ ...prev, [k]: v }));

  const [activeSection, setActiveSection] = useSettingsState('storage');
  const [testState, setTestState] = useSettingsState('idle'); // idle | testing | ok
  const [dirty, setDirty] = useSettingsState(false);

  useSettingsEffect(() => {
    // Only mark dirty on user updates (skip initial mount)
    setDirty(true);
  // eslint-disable-next-line
  }, [s]);
  useSettingsEffect(() => { setDirty(false); }, []);

  const runTest = () => {
    setTestState('testing');
    setTimeout(() => setTestState('ok'), 900);
  };

  // Section anchor navigation
  const sections = [
    { id: 'storage', label: 'Storage', icon: 'logs' },
    { id: 'appearance', label: 'Appearance', icon: 'sun' },
    { id: 'tracking', label: 'Tracking', icon: 'pulse' },
    { id: 'notifications', label: 'Notifications', icon: 'bell' },
    { id: 'ai', label: 'AI extraction', icon: 'sparkle' },
    { id: 'privacy', label: 'Privacy & data', icon: 'lock' },
    { id: 'danger', label: 'Danger zone', icon: 'alert' },
  ];

  const jumpTo = (id) => {
    setActiveSection(id);
    const el = document.getElementById(`settings-${id}`);
    if (el) el.scrollIntoView ? null : null; // we do NOT use scrollIntoView (project rule)
    // Instead, scroll the nearest scrolling ancestor manually:
    if (el) {
      const y = el.getBoundingClientRect().top + window.scrollY - 120;
      window.scrollTo({ top: y, behavior: 'smooth' });
    }
  };

  return (
    <div>
      <div className="settings-head">
        <div>
          <h2>Settings</h2>
          <p>All preferences live on this machine. Nothing syncs, nothing phones home.</p>
        </div>
        <div className="settings-head-meta">
          <span>v1.4.2</span>
          <span className="chip chip-neutral"><span className="chip-dot" style={{ background: 'var(--green-strong)' }}/> local‑only</span>
        </div>
      </div>

      <div className="settings-grid">

        {/* Anchor nav */}
        <nav className="settings-nav">
          <div className="settings-nav-title">Jump to</div>
          {sections.map(sec => (
            <a
              key={sec.id}
              href={`#settings-${sec.id}`}
              className={activeSection === sec.id ? 'active' : ''}
              onClick={(e) => { e.preventDefault(); jumpTo(sec.id); }}
            >
              <Icon name={sec.icon} size={13} stroke={2}/>
              <span style={{ flex: 1 }}>{sec.label}</span>
              {sec.id === 'danger' && <span className="settings-nav-dot" style={{ background: 'var(--hot-strong)' }}/>}
            </a>
          ))}
        </nav>

        <div className="settings-col">

          {/* --- Storage --- */}
          <Card id="settings-storage" icon="logs" title="Local storage" sub="browser.storage.local">
            <SettingRow
              label="Storage usage"
              desc="Contains your product catalog, price history, and configuration. Kept entirely on this machine and never transmitted to any servers."
              stacked
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 20, flexWrap: 'wrap' }}>
                <div className="storage-wrap">
                  <div className="storage-stats">
                    <span><strong>0.9 MB</strong> of 10 MB</span>
                    <span>9%</span>
                  </div>
                  <div className="storage-bar">
                    <div className="storage-bar-fill" style={{ width: '9%' }}/>
                  </div>
                  <div className="storage-breakdown">
                    <span><i style={{ background: 'var(--sense-cyan)' }}/>products 0.4</span>
                    <span><i style={{ background: 'var(--accent-strong)' }}/>history 0.4</span>
                    <span><i style={{ background: 'var(--text-dim)' }}/>config 0.1</span>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button className="btn-ghost"><Icon name="refresh" size={12} stroke={2.5}/>Recalculate</button>
                  <button className="btn-ghost"><Icon name="arrow-right" size={12} stroke={2.5}/>Export JSON</button>
                </div>
              </div>
            </SettingRow>
            <SettingRow
              label="History retention"
              desc="How long to keep price history per product before pruning oldest samples."
            >
              <Select
                value={s.retention}
                onChange={(v) => update('retention', v)}
                options={[
                  { value: '90d', label: '90 days' },
                  { value: '6m',  label: '6 months' },
                  { value: '1y',  label: '1 year' },
                  { value: '2y',  label: '2 years' },
                  { value: 'inf', label: 'Forever' },
                ]}
              />
            </SettingRow>
          </Card>

          {/* --- Appearance --- */}
          <Card id="settings-appearance" icon="sun" title="Appearance">
            <SettingRow
              label="Theme"
              desc="Auto follows your browser preference."
            >
              <Radio
                value={s.theme}
                onChange={(v) => update('theme', v)}
                options={[
                  { value: 'auto',  label: 'Auto',  name: 'theme' },
                  { value: 'light', label: 'Light', name: 'theme' },
                  { value: 'dark',  label: 'Dark',  name: 'theme' },
                ]}
              />
            </SettingRow>
            <SettingRow
              label="Accent color"
              desc="Affects badges, highlights, and chart strokes. Toxic Mint is the default."
            >
              <Segmented
                value={'mint'}
                onChange={() => {}}
                options={[
                  { value: 'mint',   label: 'Mint' },
                  { value: 'cyan',   label: 'Cyan' },
                  { value: 'violet', label: 'Violet' },
                  { value: 'amber',  label: 'Amber' },
                ]}
              />
            </SettingRow>
            <SettingRow
              label="Compact rows"
              desc="Tighten vertical rhythm in the product list. Better for long catalogs."
            >
              <Toggle on={false} onChange={() => {}} ariaLabel="Compact rows"/>
            </SettingRow>
          </Card>

          {/* --- Tracking --- */}
          <Card id="settings-tracking" icon="pulse" title="General tracking">
            <SettingRow
              label="Update interval"
              desc="How often should keensense check prices in the background?"
            >
              <Select
                value={s.updateInterval}
                onChange={(v) => update('updateInterval', v)}
                options={[
                  { value: '1h',  label: 'Every hour' },
                  { value: '4h',  label: 'Every 4 hours' },
                  { value: '12h', label: 'Every 12 hours' },
                  { value: '24h', label: 'Every 24 hours' },
                  { value: '3d',  label: 'Every 3 days' },
                  { value: 'off', label: 'Manual only' },
                ]}
              />
            </SettingRow>
            <SettingRow
              label="Background tab budget"
              desc="How many background tabs can keensense open per check cycle for sites that block direct fetching?"
            >
              <Select
                value={s.tabBudget}
                onChange={(v) => update('tabBudget', v)}
                options={[
                  { value: 'minimal',  label: 'Minimal (2 tabs)' },
                  { value: 'balanced', label: 'Balanced (5 tabs)' },
                  { value: 'aggressive', label: 'Aggressive (10 tabs)' },
                  { value: 'unlimited',  label: 'Unlimited' },
                ]}
              />
            </SettingRow>
            <SettingRow
              label="Pause on metered connection"
              desc={<>Skip background checks when the OS reports a <code>metered</code> network (cellular, capped plans).</>}
            >
              <Toggle on={true} onChange={() => {}} ariaLabel="Pause on metered"/>
            </SettingRow>
            <SettingRow
              label="Respect robots.txt"
              desc="Skip checks on stores whose robots.txt disallows the relevant paths. Some tracking coverage will drop."
              badges={<span className="chip-neutral">soft</span>}
            >
              <Toggle on={true} onChange={() => {}} ariaLabel="Respect robots.txt"/>
            </SettingRow>
          </Card>

          {/* --- Notifications --- */}
          <Card id="settings-notifications" icon="bell" title="Notifications">
            <SettingRow
              label="Price drop notifications"
              desc="Receive a push notification when a tracked price drops."
            >
              <Toggle on={s.priceDrop} onChange={(v) => update('priceDrop', v)} ariaLabel="Price drop"/>
            </SettingRow>
            <SettingRow
              label="Notification threshold"
              desc="Only notify me if the price drops by at least this percentage. Set to 0 to notify on any drop."
            >
              <NumberInput
                value={s.threshold}
                onChange={(v) => update('threshold', v)}
                unit="%"
              />
            </SettingRow>
            <SettingRow
              label="Discount notifications"
              desc="Notify when a tracked product goes on sale (detected from structured data)."
            >
              <Toggle on={s.discount} onChange={(v) => update('discount', v)} ariaLabel="Discount"/>
            </SettingRow>
            <SettingRow
              label="Back-in-stock"
              desc="Notify when a tracked product transitions from out-of-stock to in-stock."
            >
              <Toggle on={s.backInStock} onChange={(v) => update('backInStock', v)} ariaLabel="Back in stock"/>
            </SettingRow>
            <SettingRow
              label="Quiet hours"
              desc="Suppress notifications overnight. Uses your system clock."
            >
              <Toggle on={s.quietHours} onChange={(v) => update('quietHours', v)} ariaLabel="Quiet hours"/>
            </SettingRow>
            <SettingRow
              label="Daily digest"
              desc="Bundle minor movements into a single morning summary instead of per-drop toasts."
            >
              <Select
                value={s.digest}
                onChange={(v) => update('digest', v)}
                options={[
                  { value: 'off',    label: 'Off' },
                  { value: 'morning', label: 'Every morning · 8:00' },
                  { value: 'evening', label: 'Every evening · 18:00' },
                ]}
              />
            </SettingRow>
          </Card>

          {/* --- AI extraction --- */}
          <Card id="settings-ai" icon="sparkle" title="AI‑powered extraction" sub="fallback pipeline">
            <div style={{ padding: '14px 18px 0' }}>
              <div className="settings-note">
                <Icon name="lock" size={14} stroke={2} style={{ marginTop: 1 }}/>
                <div>
                  <strong>Your key stays local.</strong> keensense only sends small HTML fragments — never browsing history — and only when traditional extraction fails.
                </div>
              </div>
            </div>

            <SettingRow
              label="Enable LLM extraction"
              desc="When traditional methods fail, use AI to extract prices. Requires an OpenAI API key."
            >
              <Toggle on={s.llmEnabled} onChange={(v) => update('llmEnabled', v)} ariaLabel="Enable LLM"/>
            </SettingRow>
            <SettingRow
              label="OpenAI API key"
              desc={<>Your key is stored locally and never shared. Product page HTML fragments are sent to OpenAI's API using your key. <a href="#">How this works →</a></>}
            >
              <PasswordField value={s.apiKey} onChange={(v) => update('apiKey', v)}/>
            </SettingRow>
            <SettingRow
              label="Model"
              desc="Choose the OpenAI model for extraction. Nano is cheapest, Mini is more capable."
            >
              <Select
                value={s.model}
                onChange={(v) => update('model', v)}
                options={[
                  { value: 'gpt-4.1-nano', label: 'GPT‑4.1 Nano (cheapest)' },
                  { value: 'gpt-4.1-mini', label: 'GPT‑4.1 Mini' },
                  { value: 'gpt-4o-mini',  label: 'GPT‑4o Mini' },
                ]}
              />
            </SettingRow>
            <SettingRow
              label="Test connection"
              desc="Send a test request to verify your API key works."
            >
              <div className="conn-output">
                {testState === 'ok' && (
                  <span className="conn-output-status ok">
                    <span className="conn-output-dot"/>OK · 412ms
                  </span>
                )}
                {testState === 'testing' && (
                  <span className="conn-output-status idle">
                    <Icon name="refresh" size={10} stroke={2.5} style={{ animation: 'spin 1s linear infinite' }}/>Testing…
                  </span>
                )}
                <button className="btn-ghost" onClick={runTest}><Icon name="pulse" size={12} stroke={2.5}/>Test connection</button>
              </div>
            </SettingRow>
            <SettingRow
              label="Chrome built-in AI"
              desc="Use Gemini Nano for free, private price extraction before falling back to cloud AI."
              badges={<span className="chip-pro">beta</span>}
            >
              <Toggle on={s.chromeAi} onChange={(v) => update('chromeAi', v)} ariaLabel="Chrome AI"/>
            </SettingRow>
            <SettingRow
              label="Monthly AI budget"
              desc={<>Stop sending requests after <code>{s.aiBudget}</code> cents this month. Resets on the 1st.</>}
            >
              <NumberInput value={s.aiBudget} onChange={(v) => update('aiBudget', v)} unit="¢"/>
            </SettingRow>
          </Card>

          {/* --- Privacy --- */}
          <Card id="settings-privacy" icon="lock" title="Privacy & data">
            <SettingRow
              label="Anonymous crash reports"
              desc="Send scrubbed exception traces (no URLs, no prices) so store parsers can be fixed faster."
            >
              <Toggle on={false} onChange={() => {}} ariaLabel="Crash reports"/>
            </SettingRow>
            <SettingRow
              label="Auto-export weekly"
              desc="Write a JSON snapshot of your catalog to your Downloads folder every Sunday."
            >
              <Toggle on={s.autoExport} onChange={(v) => update('autoExport', v)} ariaLabel="Auto export"/>
            </SettingRow>
            <SettingRow
              label="Import / export"
              desc="Move your catalog between machines. Exports include all tracked products, price history, and lists — no keys."
              stacked
            >
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="btn-ghost"><Icon name="arrow-right" size={12} stroke={2.5}/>Export catalog (.json)</button>
                <button className="btn-ghost"><Icon name="back" size={12} stroke={2.5}/>Import catalog…</button>
              </div>
            </SettingRow>
          </Card>

          {/* --- Danger zone --- */}
          <Card id="settings-danger" icon="alert" title="Danger zone" danger>
            <SettingRow
              label="Clear price history"
              desc="Keeps your tracked products but removes all recorded price samples. Can't be undone."
            >
              <button className="btn-danger"><Icon name="x" size={12} stroke={2.5}/>Clear history</button>
            </SettingRow>
            <SettingRow
              label="Reset all settings"
              desc="Revert every preference to its default. Catalog and history are preserved."
            >
              <button className="btn-danger"><Icon name="refresh" size={12} stroke={2.5}/>Reset settings</button>
            </SettingRow>
            <SettingRow
              label="Delete everything"
              desc="Wipe products, lists, history, logs, and configuration. You'll be starting from scratch."
            >
              <button className="btn-danger"><Icon name="x" size={12} stroke={2.5}/>Delete all data</button>
            </SettingRow>
          </Card>

          {/* Unsaved bar */}
          {dirty && (
            <div className="settings-saved">
              <div className="settings-saved-left">
                <span className="settings-saved-dot"/>
                <span>Unsaved changes</span>
              </div>
              <div className="settings-saved-right">
                <button className="btn-ghost" onClick={() => setDirty(false)}>Discard</button>
                <button className="btn-primary" onClick={() => setDirty(false)}><Icon name="check" size={12} stroke={3}/>Save changes</button>
              </div>
            </div>
          )}

        </div>
      </div>
    </div>
  );
}

Object.assign(window, { SettingsView });
