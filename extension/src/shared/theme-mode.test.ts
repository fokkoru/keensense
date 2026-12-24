import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { applyTheme, watchSystemTheme } from './theme-mode';

let isDark = false;
let onChange = () => {};

beforeEach(() => {
  isDark = false;
  vi.stubGlobal('matchMedia', () => ({
    matches: isDark,
    addEventListener: (_: string, listener: () => void) => (onChange = listener),
  }));
  watchSystemTheme();
});

afterEach(() => vi.unstubAllGlobals());

const theme = () => document.documentElement.dataset.theme;

function switchSystemToDark() {
  isDark = true;
  onChange();
}

it('follows the system while the page is open', () => {
  applyTheme('auto');
  expect(theme()).toBe('light');
  switchSystemToDark();
  expect(theme()).toBe('dark');
});

it('keeps the theme the user chose when the system changes', () => {
  applyTheme('light');
  switchSystemToDark();
  expect(theme()).toBe('light');
});
