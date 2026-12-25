import { afterEach, expect, it } from 'vitest';
import { cleanupHost, getHost, getShadowHost } from './shadow-host';

afterEach(() => {
  cleanupHost();
  document.head.innerHTML = '';
});

it('stays visible on a page that hides empty elements', () => {
  document.head.innerHTML = '<style>div:empty { display: none !important; }</style>';
  getHost();
  expect(getComputedStyle(getShadowHost()!).display).toBe('block');
});
