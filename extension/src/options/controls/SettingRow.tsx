import type { ComponentChildren } from 'preact';

interface SettingRowProps {
  label: string;
  desc?: ComponentChildren;
  badges?: ComponentChildren;
  stacked?: boolean;
  children: ComponentChildren;
}

export function SettingRow({ label, desc, badges, stacked, children }: SettingRowProps) {
  return (
    <div class={`setting-row${stacked ? ' stacked' : ''}`}>
      <div class="setting-label-wrap">
        <div class="setting-label">
          <span>{label}</span>
          {badges}
        </div>
        {desc && <div class="setting-desc">{desc}</div>}
      </div>
      <div class="setting-control">{children}</div>
    </div>
  );
}
