import type { ExtensionSettings } from './types';
import { applySystemTheme } from './theme-mode';

export function applyDisplaySettings(settings: ExtensionSettings): void {
  const root = document.documentElement;

  const theme = settings.theme ?? 'auto';
  if (theme === 'auto') {
    root.removeAttribute('data-theme');
    applySystemTheme();
  } else {
    root.setAttribute('data-theme', theme);
  }
}
