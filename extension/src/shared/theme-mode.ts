import type { ExtensionSettings } from './types';

type ThemeChoice = NonNullable<ExtensionSettings['theme']>;

let choice: ThemeChoice = 'auto';

/** Until the settings are read, the theme follows the system. */
export function applyTheme(next: ThemeChoice = 'auto'): void {
  choice = next;
  const isSystemDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  document.documentElement.dataset.theme =
    choice === 'auto' ? (isSystemDark ? 'dark' : 'light') : choice;
}

export function watchSystemTheme(): void {
  window
    .matchMedia('(prefers-color-scheme: dark)')
    .addEventListener('change', () => applyTheme(choice));
}
