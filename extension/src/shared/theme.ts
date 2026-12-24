// The build puts static/theme.css here, from its first :root on, with :root turned into :host and
// :root[data-theme='dark'] into :host([data-page-theme='dark']). shadow-host.ts sets that attribute
// from the background of the page. Chrome ignores @font-face in a shadow tree, so the panel on
// the page has the fallback fonts.
export const THEME_CSS = '@__SHADOW_THEME__';
