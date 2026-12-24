import { useState, useEffect, useRef, useMemo } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import {
  getSettings,
  updateSettings,
  getLlmSettings,
  getLlmTokensUsed,
  updateLlmSettings,
  clearCheckLogs,
  resetSettings,
  clearAllData,
} from '../shared/storage';
import type { ExtensionSettings, LlmSettings } from '../shared/types';
import { generateObject, listModels, requestApiAccess } from '../shared/llm';
import { isLlmActive } from '../domain/predicates';
import { Toggle } from './controls/Toggle';
import { Radio } from './controls/Radio';
import { PasswordInput } from './controls/PasswordInput';
import { TextInput } from './controls/TextInput';
import { NumberInput } from './controls/NumberInput';
import { SettingRow } from './controls/SettingRow';
import { SettingCard } from './controls/SettingCard';
import { SelectInput } from './controls/SelectInput';
import { AlertIcon, LogsIcon } from '../popup/components/shared/icons';

interface OptionsProps {
  embedded?: boolean;
}

interface SectionDef {
  id: string;
  label: string;
  icon: ComponentChildren;
}

const SECTIONS: SectionDef[] = [
  { id: 'storage', label: 'Storage', icon: <LogsIcon size={13} /> },
  { id: 'appearance', label: 'Appearance', icon: <SunIcon size={13} /> },
  { id: 'tracking', label: 'Tracking', icon: <PulseIcon size={13} /> },
  { id: 'notifications', label: 'Notifications', icon: <BellIcon size={13} /> },
  { id: 'ai', label: 'AI extraction', icon: <SparkleIcon size={13} /> },
  { id: 'danger', label: 'Danger zone', icon: <AlertIcon size={13} strokeWidth={2.5} /> },
];

function SunIcon({ size = 14 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
    </svg>
  );
}

function PulseIcon({ size = 14 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M22 12h-4l-3 9L9 3l-3 9H2" />
    </svg>
  );
}

function BellIcon({ size = 14 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
      <path d="M13.73 21a2 2 0 0 1-3.46 0" />
    </svg>
  );
}

function SparkleIcon({ size = 14 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M12 3l1.9 5.4L19 10l-5.1 1.6L12 17l-1.9-5.4L5 10l5.1-1.6z" />
      <path d="M5 19l.7 1.9L7 21l-1.3.7L5 23l-.7-1.3L3 21l1.3-.4z" />
    </svg>
  );
}

export function Options({ embedded }: OptionsProps = {}) {
  const [settings, setSettings] = useState<ExtensionSettings | null>(null);
  const [llm, setLlm] = useState<LlmSettings | null>(null);
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [testStatus, setTestStatus] = useState<'idle' | 'testing' | 'success' | 'error'>('idle');
  const [testError, setTestError] = useState('');
  const [modelList, setModelList] = useState<{ apiKey: string; ids: string[]; error?: string }>();
  const modelListKey = useRef('');
  const testedLlm = useRef<LlmSettings | null>(null);
  const [tokensUsed, setTokensUsed] = useState(0);
  const [chromeAiAvailable, setChromeAiAvailable] = useState(false);
  const [storageUsage, setStorageUsage] = useState<number | null>(null);
  const [activeSection, setActiveSection] = useState<string>('storage');
  const [confirming, setConfirming] = useState<string | null>(null);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const confirmTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    loadSettings();
    checkChromeAi();
    refreshStorageUsage();
  }, []);

  useEffect(() => {
    const handler = () => {
      const id = window.location.hash.replace(/^#settings-/, '');
      if (id) setActiveSection(id);
    };
    window.addEventListener('hashchange', handler);
    return () => window.removeEventListener('hashchange', handler);
  }, []);

  async function loadSettings() {
    const [s, l, used] = await Promise.all([getSettings(), getLlmSettings(), getLlmTokensUsed()]);
    setSettings(s);
    setLlm(l);
    setTokensUsed(used);
  }

  async function refreshStorageUsage() {
    const used = await chrome.storage.local.getBytesInUse(null);
    setStorageUsage(used);
  }

  async function checkChromeAi() {
    const LM = (globalThis as Record<string, unknown>).LanguageModel as
      | {
          availability: (opts: {
            expectedInputs: Array<{ type: string; languages?: string[] }>;
            expectedOutputs?: Array<{ type: string; languages?: string[] }>;
          }) => Promise<string>;
        }
      | undefined;
    if (!LM || typeof LM.availability !== 'function') return;
    try {
      const status = await LM.availability({
        expectedInputs: [{ type: 'text', languages: ['en'] }],
        expectedOutputs: [{ type: 'text', languages: ['en'] }],
      });
      setChromeAiAvailable(status !== 'unavailable');
    } catch {
      /* unavailable */
    }
  }

  async function handleUpdate(updates: Partial<ExtensionSettings>) {
    if (!settings) return;
    const next = { ...settings, ...updates };
    setSettings(next);
    setSaveStatus('saving');
    await updateSettings(updates);
    showSaved();
  }

  async function handleLlmUpdate(updates: Partial<LlmSettings>) {
    if (!llm) return;
    setLlm({ ...llm, ...updates });
    testedLlm.current = null;
    setTestStatus('idle');
    setSaveStatus('saving');
    await updateLlmSettings(updates);
    showSaved();
  }

  function showSaved() {
    setSaveStatus('saved');
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    timeoutRef.current = setTimeout(() => setSaveStatus('idle'), 2000);
  }

  function startConfirm(action: string) {
    if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current);
    setConfirming(action);
    confirmTimerRef.current = setTimeout(() => setConfirming(null), 4000);
  }

  function cancelConfirm() {
    if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current);
    setConfirming(null);
  }

  async function loadModels() {
    const apiKey = llm?.apiKey;
    if (!apiKey || modelListKey.current === apiKey) return;
    modelListKey.current = apiKey;
    let list: { apiKey: string; ids: string[]; error?: string };
    try {
      list = { apiKey, ids: await listModels(apiKey) };
    } catch (e: unknown) {
      list = { apiKey, ids: [], error: e instanceof Error ? e.message : String(e) };
    }
    // An answer for an older key can arrive after the one for the current key.
    if (modelListKey.current !== apiKey) return;
    setModelList(list);
    if (list.error) modelListKey.current = '';
  }

  async function handleTestConnection() {
    if (!llm) return;
    testedLlm.current = llm;
    setTestStatus('testing');
    setTestError('');
    await requestApiAccess();
    try {
      await generateObject<{ ok: boolean }>({
        settings: llm,
        systemPrompt: 'Respond with the provided JSON schema.',
        userPrompt: 'Test connection.',
        jsonSchema: {
          type: 'object',
          properties: { ok: { type: 'boolean' } },
          required: ['ok'],
          additionalProperties: false,
        },
      });
      if (testedLlm.current !== llm) return;
      setTestStatus('success');
      setTimeout(() => setTestStatus((status) => (status === 'success' ? 'idle' : status)), 4000);
    } catch (e: unknown) {
      if (testedLlm.current !== llm) return;
      // Stays until the next test or change: it is what tells the user what to fix.
      setTestStatus('error');
      setTestError(e instanceof Error ? e.message : String(e));
    } finally {
      setTokensUsed(await getLlmTokensUsed());
    }
  }

  async function handleClearHistory() {
    await clearCheckLogs();
    await refreshStorageUsage();
    cancelConfirm();
    showSaved();
  }

  async function handleResetSettings() {
    await resetSettings();
    await loadSettings();
    cancelConfirm();
    showSaved();
  }

  async function handleDeleteEverything() {
    await clearAllData();
    await loadSettings();
    await refreshStorageUsage();
    cancelConfirm();
    showSaved();
  }

  const usagePct = useMemo(() => {
    if (storageUsage === null) return 0;
    return Math.min((storageUsage / (10 * 1024 * 1024)) * 100, 100);
  }, [storageUsage]);

  if (!settings || !llm) return null;

  const listed = modelList?.apiKey === llm.apiKey ? modelList : undefined;
  const missing = [!llm.apiKey && 'an API key', !llm.model && 'a model'].filter(Boolean);

  function jumpTo(id: string) {
    setActiveSection(id);
    const el = document.getElementById(`settings-${id}`);
    if (el) {
      const y = el.getBoundingClientRect().top + window.scrollY - 120;
      window.scrollTo({ top: y, behavior: 'smooth' });
    }
  }

  const grid = (
    <div class="settings-grid">
      <nav class="settings-nav" aria-label="Settings sections">
        <div class="settings-nav-title">Jump to</div>
        {SECTIONS.map((sec) => (
          <a
            key={sec.id}
            href={`#settings-${sec.id}`}
            class={activeSection === sec.id ? 'active' : ''}
            onClick={(e) => {
              e.preventDefault();
              jumpTo(sec.id);
            }}
          >
            {sec.icon}
            <span style="flex: 1;">{sec.label}</span>
            {sec.id === 'danger' && (
              <span class="settings-nav-dot" style="background: var(--hot-strong);" />
            )}
          </a>
        ))}
      </nav>

      <div class="settings-col">
        <SettingCard
          id="settings-storage"
          icon={<LogsIcon size={14} />}
          title="Local storage"
          sub="chrome.storage.local"
        >
          <SettingRow
            label="Storage usage"
            stacked
            desc="Contains your product catalog, price history, and configuration. Kept entirely on this machine and never transmitted to any servers."
          >
            <div class="storage-wrap">
              <div class="storage-stats">
                <span>
                  <strong>
                    {storageUsage === null ? '—' : (storageUsage / 1024 / 1024).toFixed(1)} MB
                  </strong>{' '}
                  of 10 MB
                </span>
                <span>{usagePct.toFixed(0)}%</span>
              </div>
              <div class="storage-bar">
                <div class="storage-bar-fill" style={`width: ${usagePct}%;`} />
              </div>
            </div>
          </SettingRow>
          <SettingRow
            label="History retention"
            desc="How long to keep price history per product before pruning oldest samples."
          >
            <SelectInput<number>
              ariaLabel="History retention"
              value={settings.historyRetentionDays ?? 365}
              onChange={(v) => handleUpdate({ historyRetentionDays: v })}
              options={[
                { value: 90, label: '90 days' },
                { value: 180, label: '6 months' },
                { value: 365, label: '1 year' },
                { value: 730, label: '2 years' },
                { value: 0, label: 'Forever' },
              ]}
            />
          </SettingRow>
        </SettingCard>

        <SettingCard id="settings-appearance" icon={<SunIcon size={14} />} title="Appearance">
          <SettingRow label="Theme" desc="Auto follows your browser preference.">
            <Radio<'auto' | 'light' | 'dark'>
              name="theme"
              value={settings.theme ?? 'auto'}
              onChange={(v) => handleUpdate({ theme: v })}
              options={[
                { value: 'auto', label: 'Auto' },
                { value: 'light', label: 'Light' },
                { value: 'dark', label: 'Dark' },
              ]}
            />
          </SettingRow>
        </SettingCard>

        <SettingCard id="settings-tracking" icon={<PulseIcon size={14} />} title="General tracking">
          <SettingRow
            label="Update interval"
            desc="How often should KeenSense check prices in the background?"
          >
            <SelectInput<number>
              ariaLabel="Update interval"
              value={settings.checkIntervalMin}
              onChange={(v) => handleUpdate({ checkIntervalMin: v })}
              options={[
                { value: 60, label: 'Every 1 hour' },
                { value: 180, label: 'Every 3 hours' },
                { value: 360, label: 'Every 6 hours' },
                { value: 720, label: 'Every 12 hours' },
                { value: 1440, label: 'Every 24 hours' },
              ]}
            />
          </SettingRow>
          <SettingRow
            label="Background tab budget"
            desc="How many background tabs can KeenSense open per check cycle for sites that block direct fetching?"
          >
            <SelectInput<'conservative' | 'balanced' | 'aggressive'>
              ariaLabel="Background tab budget"
              value={settings.tabScrapeBudget ?? 'balanced'}
              onChange={(v) => handleUpdate({ tabScrapeBudget: v })}
              options={[
                { value: 'conservative', label: 'Conservative (3 tabs)' },
                { value: 'balanced', label: 'Balanced (5 tabs)' },
                { value: 'aggressive', label: 'Aggressive (8 tabs)' },
              ]}
            />
          </SettingRow>
        </SettingCard>

        <SettingCard
          id="settings-notifications"
          icon={<BellIcon size={14} />}
          title="Notifications"
        >
          <SettingRow
            label="Price drop notifications"
            desc="Receive a push notification when a tracked price drops."
          >
            <Toggle
              ariaLabel="Enable price drop notifications"
              on={settings.enableNotifications}
              onChange={(v) => handleUpdate({ enableNotifications: v })}
            />
          </SettingRow>
          <SettingRow
            label="Notification threshold"
            desc="Only notify me if the price drops by at least this percentage. Set to 0 to notify on any drop."
          >
            <NumberInput
              ariaLabel="Notification threshold percentage"
              unit="%"
              min={0}
              max={99}
              value={settings.priceDropThresholdPct}
              onInput={(v) =>
                handleUpdate({ priceDropThresholdPct: Math.max(0, Math.min(99, Math.round(v))) })
              }
              disabled={!settings.enableNotifications}
            />
          </SettingRow>
          <SettingRow
            label="Discount notifications"
            desc="Notify when a tracked product goes on sale (detected from structured data)."
          >
            <Toggle
              ariaLabel="Enable discount notifications"
              on={settings.enableDiscountNotifications !== false}
              onChange={(v) => handleUpdate({ enableDiscountNotifications: v })}
              disabled={!settings.enableNotifications}
            />
          </SettingRow>
          <SettingRow
            label="Back-in-stock"
            desc="Notify when a tracked product transitions from out-of-stock to in-stock."
          >
            <Toggle
              ariaLabel="Back in stock notifications"
              on={settings.backInStockNotifications !== false}
              onChange={(v) => handleUpdate({ backInStockNotifications: v })}
              disabled={!settings.enableNotifications}
            />
          </SettingRow>
          <SettingRow
            label="Quiet hours"
            desc="Suppress notifications during a daily window. Uses your system clock."
          >
            <Toggle
              ariaLabel="Quiet hours"
              on={settings.quietHoursEnabled === true}
              onChange={(v) => handleUpdate({ quietHoursEnabled: v })}
            />
          </SettingRow>
          {settings.quietHoursEnabled && (
            <SettingRow
              label="Quiet hours window"
              desc="From start to end (24-hour clock). Crossing midnight is supported."
            >
              <div style="display: inline-flex; gap: 8px; align-items: center;">
                <input
                  type="time"
                  class="settings-input"
                  aria-label="Quiet hours start"
                  value={settings.quietHoursStart ?? '22:00'}
                  onChange={(e) =>
                    handleUpdate({ quietHoursStart: (e.target as HTMLInputElement).value })
                  }
                />
                <span class="settings-input-unit" style="position: static;">
                  to
                </span>
                <input
                  type="time"
                  class="settings-input"
                  aria-label="Quiet hours end"
                  value={settings.quietHoursEnd ?? '08:00'}
                  onChange={(e) =>
                    handleUpdate({ quietHoursEnd: (e.target as HTMLInputElement).value })
                  }
                />
              </div>
            </SettingRow>
          )}
        </SettingCard>

        <SettingCard
          id="settings-ai"
          icon={<SparkleIcon size={14} />}
          title="AI-powered extraction"
          sub="fallback pipeline"
        >
          <SettingRow
            label="Enable LLM extraction"
            desc={`When traditional methods fail, use AI to extract prices. Requires an OpenAI API key and a model.${
              llm.llmEnabled && missing.length ? ` Add ${missing.join(' and ')} to start.` : ''
            }`}
          >
            <Toggle
              ariaLabel="Enable LLM extraction"
              on={llm.llmEnabled}
              onChange={(v) => {
                if (v) void requestApiAccess();
                handleLlmUpdate({ llmEnabled: v });
              }}
            />
          </SettingRow>
          <SettingRow
            label="OpenAI API key"
            desc="Your key is stored locally and never shared. Product page HTML fragments are sent to OpenAI's API (api.openai.com) using your key."
          >
            <PasswordInput
              ariaLabel="OpenAI API key"
              value={llm.apiKey}
              onInput={(v) => handleLlmUpdate({ apiKey: v.trim() })}
              disabled={!llm.llmEnabled}
            />
          </SettingRow>
          <SettingRow
            label="Model"
            desc={`ID of an OpenAI model that supports Structured Outputs.${
              listed?.error ? ` Could not load the model list: ${listed.error}` : ''
            }`}
          >
            <TextInput
              ariaLabel="OpenAI model"
              value={llm.model}
              suggestions={listed?.ids}
              onFocus={loadModels}
              onInput={(v) => handleLlmUpdate({ model: v.trim() })}
              disabled={!llm.llmEnabled}
            />
          </SettingRow>
          {isLlmActive(llm) && (
            <SettingRow
              label="Test connection"
              desc={
                testStatus === 'success'
                  ? 'Connection successful.'
                  : testStatus === 'error'
                    ? testError
                    : testStatus === 'testing'
                      ? 'Testing…'
                      : 'Send a test request to check your API key and model.'
              }
            >
              <button
                type="button"
                class="btn btn-secondary"
                onClick={handleTestConnection}
                disabled={testStatus === 'testing'}
              >
                {testStatus === 'testing' ? 'Testing…' : 'Test connection'}
              </button>
            </SettingRow>
          )}
          {chromeAiAvailable && (
            <SettingRow
              label="Chrome built-in AI"
              desc="Use Gemini Nano for free, private price extraction before falling back to cloud AI."
            >
              <Toggle
                ariaLabel="Enable Chrome built-in AI"
                on={llm.chromeAiEnabled}
                onChange={(v) => handleLlmUpdate({ chromeAiEnabled: v })}
              />
            </SettingRow>
          )}
          <SettingRow
            label="Monthly token limit"
            desc={`${tokensUsed} tokens used this month. No new request starts at the limit until the 1st; one under way can go over it. 0 = no limit.`}
          >
            <NumberInput
              ariaLabel="Monthly token limit"
              min={0}
              value={llm.monthlyTokenLimit ?? 0}
              onInput={(v) => handleLlmUpdate({ monthlyTokenLimit: Math.max(0, Math.round(v)) })}
            />
          </SettingRow>
        </SettingCard>

        <SettingCard
          id="settings-danger"
          icon={<AlertIcon size={14} strokeWidth={2.5} />}
          title="Danger zone"
          danger
        >
          <SettingRow
            label="Clear price history"
            desc="Keeps your tracked products but removes all recorded check log samples. Can't be undone."
          >
            {confirming === 'history' ? (
              <div style="display: inline-flex; gap: 8px;">
                <button type="button" class="btn-danger" onClick={handleClearHistory}>
                  Confirm clear
                </button>
                <button type="button" class="btn btn-secondary" onClick={cancelConfirm}>
                  Cancel
                </button>
              </div>
            ) : (
              <button type="button" class="btn-danger" onClick={() => startConfirm('history')}>
                Clear history
              </button>
            )}
          </SettingRow>
          <SettingRow
            label="Reset all settings"
            desc="Revert every preference to its default. Catalog and history are preserved."
          >
            {confirming === 'reset' ? (
              <div style="display: inline-flex; gap: 8px;">
                <button type="button" class="btn-danger" onClick={handleResetSettings}>
                  Confirm reset
                </button>
                <button type="button" class="btn btn-secondary" onClick={cancelConfirm}>
                  Cancel
                </button>
              </div>
            ) : (
              <button type="button" class="btn-danger" onClick={() => startConfirm('reset')}>
                Reset settings
              </button>
            )}
          </SettingRow>
          <SettingRow
            label="Delete everything"
            desc="Wipe products, lists, history, logs, and configuration. You'll be starting from scratch."
          >
            {confirming === 'delete' ? (
              <div style="display: inline-flex; gap: 8px;">
                <button type="button" class="btn-danger" onClick={handleDeleteEverything}>
                  Confirm delete all
                </button>
                <button type="button" class="btn btn-secondary" onClick={cancelConfirm}>
                  Cancel
                </button>
              </div>
            ) : (
              <button type="button" class="btn-danger" onClick={() => startConfirm('delete')}>
                Delete all data
              </button>
            )}
          </SettingRow>
        </SettingCard>
      </div>
    </div>
  );

  if (embedded) {
    return (
      <div>
        <div class="settings-head">
          <div>
            <h2>Settings</h2>
            <p>All preferences live on this machine. Nothing syncs, nothing phones home.</p>
          </div>
          <div class="settings-head-meta">
            <span>v{chrome.runtime.getManifest().version}</span>
          </div>
        </div>
        {grid}
        <div class={`save-status${saveStatus === 'saved' ? ' visible' : ''}`}>
          Settings saved automatically
        </div>
      </div>
    );
  }

  return (
    <div class="options-container">
      <div class="settings-head">
        <div>
          <h2>KeenSense Settings</h2>
          <p>All preferences live on this machine. Nothing syncs, nothing phones home.</p>
        </div>
        <div class="settings-head-meta">
          <span>v{chrome.runtime.getManifest().version}</span>
        </div>
      </div>
      {grid}
      <div class={`save-status${saveStatus === 'saved' ? ' visible' : ''}`}>
        Settings saved automatically
      </div>
    </div>
  );
}
