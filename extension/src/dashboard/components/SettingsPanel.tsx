import { useEffect, useState } from 'preact/hooks';
import type { ExtensionSettings } from '../../shared/types';
import {
  clearAllData,
  clearCheckLogs,
  clearPriceHistory,
  getSettings,
  resetSettings,
  updateSettings,
} from '../../shared/storage';
import { getBytesInUse } from '../../shared/storage-prune';
import { clearUndos } from '../../ui/undo';
import { AiSettings } from '../settings/AiSettings';
import { DeleteField, NumberField, SelectField, SwitchField } from '../settings/fields';

const megabytes = (bytes: number) => (bytes / 1024 / 1024).toFixed(1);

export function SettingsPanel() {
  const [settings, setSettings] = useState<ExtensionSettings>();
  const [usedBytes, setUsedBytes] = useState(0);
  const [deletions, setDeletions] = useState(0);

  async function load() {
    setSettings(await getSettings());
    setUsedBytes(await getBytesInUse());
  }
  useEffect(() => void load(), []);
  if (!settings) return null;

  function update(updates: Partial<ExtensionSettings>) {
    setSettings((current) => current && { ...current, ...updates });
    void updateSettings(updates);
  }
  const { enableNotifications } = settings;
  // Not every browser states it.
  const quota: number | undefined = chrome.storage.local.QUOTA_BYTES;

  return (
    <div class="settings">
      <h1>Settings</h1>
      <p class="hint">Changes are saved as you make them.</p>

      <section class="settings-section">
        <h2>Notifications</h2>
        <SwitchField
          label="Notifications"
          hint="A message when a price drops. For a product with a target price, only when it costs that much or less."
          isOn={enableNotifications}
          onChange={(value) => update({ enableNotifications: value })}
        />
        <NumberField
          label="Smallest drop to report, in %"
          hint="0 reports every drop."
          value={settings.priceDropThresholdPct}
          max={99}
          isDisabled={!enableNotifications}
          onChange={(priceDropThresholdPct) => update({ priceDropThresholdPct })}
        />
        <SwitchField
          label="Back in stock"
          isOn={settings.backInStockNotifications !== false}
          isDisabled={!enableNotifications}
          onChange={(backInStockNotifications) => update({ backInStockNotifications })}
        />
        <SwitchField
          label="Out of stock"
          isOn={settings.notifyOnOutOfStock === true}
          isDisabled={!enableNotifications}
          onChange={(notifyOnOutOfStock) => update({ notifyOnOutOfStock })}
        />
        <SwitchField
          label="The shop announces a discount"
          hint="Even if the price is the same as before."
          isOn={settings.enableDiscountNotifications !== false}
          isDisabled={!enableNotifications}
          onChange={(enableDiscountNotifications) => update({ enableDiscountNotifications })}
        />
        <SwitchField
          label="Quiet hours"
          hint="No messages in these hours. The number on the toolbar icon still goes up."
          isOn={settings.quietHoursEnabled === true}
          isDisabled={!enableNotifications}
          onChange={(quietHoursEnabled) => update({ quietHoursEnabled })}
        />
        {settings.quietHoursEnabled && (
          <div class="field">
            <span />
            <div class="form-actions">
              <label>
                From{' '}
                <input
                  type="time"
                  value={settings.quietHoursStart}
                  onChange={(e) => update({ quietHoursStart: e.currentTarget.value })}
                />
              </label>
              <label>
                to{' '}
                <input
                  type="time"
                  value={settings.quietHoursEnd}
                  onChange={(e) => update({ quietHoursEnd: e.currentTarget.value })}
                />
              </label>
            </div>
          </div>
        )}
      </section>

      <section class="settings-section">
        <h2>Checks</h2>
        <SelectField
          label="Check prices every"
          value={settings.checkIntervalMin}
          options={[
            [60, 'hour'],
            [180, '3 hours'],
            [360, '6 hours'],
            [720, '12 hours'],
            [1440, '24 hours'],
          ]}
          onChange={(checkIntervalMin) => update({ checkIntervalMin })}
        />
        <SelectField
          label="Tabs to open in one round of checks"
          hint="Some shops can only be read in a tab. It opens in the background and closes by itself. Products that do not fit go first in the next round."
          value={settings.tabScrapeBudget ?? 'balanced'}
          options={[
            ['conservative', 'Few'],
            ['balanced', 'Medium'],
            ['aggressive', 'Many'],
          ]}
          onChange={(tabScrapeBudget) => update({ tabScrapeBudget })}
        />
        <SelectField
          label="Keep prices for"
          value={settings.historyRetentionDays ?? 90}
          options={[
            [90, '90 days'],
            [180, '6 months'],
            [365, '1 year'],
            [730, '2 years'],
            [0, 'as long as they fit'],
          ]}
          onChange={(historyRetentionDays) => update({ historyRetentionDays })}
        />
      </section>

      <section class="settings-section">
        <h2>Appearance</h2>
        <SelectField
          label="Theme"
          value={settings.theme ?? 'auto'}
          options={[
            ['auto', 'As in the system'],
            ['light', 'Light'],
            ['dark', 'Dark'],
          ]}
          onChange={(theme) => update({ theme })}
        />
      </section>

      <AiSettings key={deletions} />

      <section class="settings-section">
        <h2>Your data</h2>
        <p class="hint">
          Products, prices and settings are stored only in this browser.
          {usedBytes > 0 &&
            ` They take ${megabytes(usedBytes)} MB${quota ? ` of ${megabytes(quota)}` : ''}.`}
        </p>
        <DeleteField
          label="Price history"
          hint="Products stay, with the first and the current price."
          action="Clear prices"
          onConfirm={async () => {
            await clearPriceHistory();
            await load();
          }}
        />
        <DeleteField
          label="Record of checks"
          hint="Empties the Checks page. Prices stay."
          action="Clear checks"
          onConfirm={async () => {
            await clearCheckLogs();
            await load();
          }}
        />
        <DeleteField
          label="Settings"
          hint="Notifications, checks and appearance go back to the defaults. AI settings and products stay."
          action="Reset settings"
          onConfirm={async () => {
            await resetSettings();
            await load();
          }}
        />
        <DeleteField
          label="Everything"
          hint="Products, lists, prices, notes, checks and settings, with the API key."
          action="Delete everything"
          onConfirm={async () => {
            // First, so that an undo that has begun ends before the data is deleted.
            await clearUndos();
            await clearAllData();
            await load();
            setDeletions((n) => n + 1);
          }}
        />
      </section>
    </div>
  );
}
