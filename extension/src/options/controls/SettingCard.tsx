import type { ComponentChildren } from 'preact';

interface SettingCardProps {
  id: string;
  icon: ComponentChildren;
  title: string;
  sub?: string;
  danger?: boolean;
  children: ComponentChildren;
}

export function SettingCard({ id, icon, title, sub, danger, children }: SettingCardProps) {
  return (
    <section id={id} class={`settings-card${danger ? ' danger' : ''}`}>
      <div class="settings-card-head">
        <div class="settings-card-head-icon">{icon}</div>
        <div class="settings-card-title">{title}</div>
        {sub && <div class="settings-card-sub">{sub}</div>}
      </div>
      {children}
    </section>
  );
}
