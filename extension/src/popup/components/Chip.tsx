import type { JSX } from 'preact';
import type { DisplayChip } from './chips';

const ICONS: Record<NonNullable<DisplayChip['icon']>, JSX.Element> = {
  check: (
    <svg
      width="10"
      height="10"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="3"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <polyline points="20 6 9 17 4 12" />
    </svg>
  ),
  alert: (
    <svg
      width="10"
      height="10"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="3"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <line x1="12" y1="9" x2="12" y2="13" />
      <line x1="12" y1="17" x2="12.01" y2="17" />
    </svg>
  ),
};

export function Chip({ chip }: { chip: DisplayChip }) {
  const cls = `chip${chip.variant ? ` chip-${chip.variant}` : ''}`;
  const style = chip.cssVar ? `${chip.cssVar.name}:${chip.cssVar.value}` : undefined;
  return (
    <span class={cls} style={style}>
      {chip.icon && ICONS[chip.icon]}
      {chip.label}
    </span>
  );
}
