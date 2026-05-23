const fontUrl = (file: string) => chrome.runtime.getURL(`fonts/${file}`);

// Picker UI adapts to the host page's theme: shadow-host.ts samples the page
// background luminance and sets data-page-theme on the host element. Tokens
// below are inlined from static/theme.css at build time (esbuild plugin
// `theme-shadow-inject`), with :root → :host and :root[data-theme='dark'] →
// :host([data-page-theme='dark']). theme.css is the single source of truth.
export const THEME_CSS = `
@font-face {
  font-family: 'Inter';
  font-style: normal;
  font-weight: 400;
  font-display: swap;
  src: url('${fontUrl('Inter-Regular.woff2')}') format('woff2');
}
@font-face {
  font-family: 'Inter';
  font-style: normal;
  font-weight: 500;
  font-display: swap;
  src: url('${fontUrl('Inter-Medium.woff2')}') format('woff2');
}
@font-face {
  font-family: 'Inter';
  font-style: normal;
  font-weight: 600;
  font-display: swap;
  src: url('${fontUrl('Inter-SemiBold.woff2')}') format('woff2');
}
@font-face {
  font-family: 'Inter';
  font-style: normal;
  font-weight: 700;
  font-display: swap;
  src: url('${fontUrl('Inter-Bold.woff2')}') format('woff2');
}

@font-face {
  font-family: 'Geist Mono';
  font-style: normal;
  font-weight: 400;
  font-display: swap;
  src: url('${fontUrl('GeistMono-Regular.woff2')}') format('woff2');
}
@font-face {
  font-family: 'Geist Mono';
  font-style: normal;
  font-weight: 500;
  font-display: swap;
  src: url('${fontUrl('GeistMono-Medium.woff2')}') format('woff2');
}
@font-face {
  font-family: 'Geist Mono';
  font-style: normal;
  font-weight: 600;
  font-display: swap;
  src: url('${fontUrl('GeistMono-SemiBold.woff2')}') format('woff2');
}

/* @__SHADOW_THEME__ */
`;
