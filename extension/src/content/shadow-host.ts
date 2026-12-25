import { THEME_CSS } from '../shared/theme';
import { CONTENT_SHADOW_CSS } from './content-styles';

const HOST_ID = 'keensense-extension-host';
let shadowRoot: ShadowRoot | null = null;

function sampleBackground(
  el: Element | null
): { r: number; g: number; b: number; a: number } | null {
  if (!el) return null;
  const raw = window.getComputedStyle(el).backgroundColor;
  const match = raw.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
  if (!match) return null;
  return {
    r: Number(match[1]),
    g: Number(match[2]),
    b: Number(match[3]),
    a: match[4] !== undefined ? Number(match[4]) : 1,
  };
}

function detectPageTheme(): 'light' | 'dark' {
  const body = sampleBackground(document.body);
  const html = sampleBackground(document.documentElement);
  const opaque = body && body.a > 0.05 ? body : html && html.a > 0.05 ? html : null;
  if (!opaque) {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  const luminance = (0.299 * opaque.r + 0.587 * opaque.g + 0.114 * opaque.b) / 255;
  return luminance < 0.5 ? 'dark' : 'light';
}

export function getHost(): ShadowRoot {
  if (shadowRoot) return shadowRoot;
  const shadowHost = document.createElement('div');
  shadowHost.id = HOST_ID;
  shadowHost.dataset.pageTheme = detectPageTheme();
  Object.assign(shadowHost.style, {
    position: 'fixed',
    top: '0',
    left: '0',
    width: '100%',
    height: '100%',
    pointerEvents: 'none',
    zIndex: '2147483647',
    isolation: 'isolate',
  } as CSSStyleDeclaration);
  // The host has no children outside its shadow root, and some shops hide every empty `div`.
  shadowHost.style.setProperty('display', 'block', 'important');

  shadowRoot = shadowHost.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = THEME_CSS + CONTENT_SHADOW_CSS;
  shadowRoot.appendChild(style);
  document.documentElement.appendChild(shadowHost);
  return shadowRoot;
}

export function cleanupHost() {
  document.getElementById(HOST_ID)?.remove();
  shadowRoot = null;
}

export function getShadowHost(): HTMLElement | null {
  return document.getElementById(HOST_ID);
}
