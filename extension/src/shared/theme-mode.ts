export function applySystemTheme(): void {
  const root = document.documentElement;
  const stored = root.dataset.theme;
  if (stored === 'light' || stored === 'dark') return;
  const isDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  root.dataset.theme = isDark ? 'dark' : 'light';
}

export function watchSystemTheme(): () => void {
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  const listener = () => applySystemTheme();
  mq.addEventListener('change', listener);
  return () => mq.removeEventListener('change', listener);
}
