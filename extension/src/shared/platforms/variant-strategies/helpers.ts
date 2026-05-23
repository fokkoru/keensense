const AXIS_WORD_RE =
  /(color|colou?r|size|material|style|finish|flavou?r|pattern|width|capacity|configuration|length)/i;

const UNAVAILABLE_CLASS_RE =
  /\b(out-of-stock|outofstock|sold-out|soldout|unavailable|disabled|oos)\b/i;

interface AxisCtx {
  knownAxes?: string[];
}

/** Broad "skip noisy element" heuristic — class-regex driven, false-positive-tolerant. */
export function isElementUnavailable(el: Element): boolean {
  if ((el as HTMLInputElement).disabled === true) return true;
  if (el.getAttribute('aria-disabled') === 'true') return true;
  const className = typeof el.className === 'string' ? el.className : String(el.className ?? '');
  if (UNAVAILABLE_CLASS_RE.test(className)) return true;
  const style = (el as HTMLElement).style;
  if (
    style &&
    typeof style.textDecoration === 'string' &&
    style.textDecoration.includes('line-through')
  ) {
    return true;
  }
  return false;
}

/**
 * Strict OOS check used to ASSERT a variant is unavailable.
 * Three signals only — no class regex, no false-positive risk.
 */
export function isHighConfidenceUnavailable(el: Element): boolean {
  if ((el as HTMLInputElement).disabled === true) return true;
  if (el.getAttribute('aria-disabled') === 'true') return true;
  const style = (el as HTMLElement).style;
  if (
    style &&
    typeof style.textDecoration === 'string' &&
    style.textDecoration.includes('line-through')
  ) {
    return true;
  }
  return false;
}

export function inferAxisName(el: Element, ctx: AxisCtx): string | null {
  const candidates: string[] = [];

  const directLabel = el.getAttribute('aria-label');
  if (directLabel) candidates.push(directLabel);

  const labelledby = resolveAriaLabelledby(el);
  if (labelledby) candidates.push(labelledby);

  const fieldset = el.closest('fieldset');
  if (fieldset) {
    const legend = fieldset.querySelector('legend');
    const legendText = legend?.textContent?.trim();
    if (legendText) candidates.push(legendText);
  }

  const group = el.closest('[role="radiogroup"], [role="group"]');
  if (group && group !== el) {
    const groupLabel = group.getAttribute('aria-label');
    if (groupLabel) candidates.push(groupLabel);
    const groupLabelledby = resolveAriaLabelledby(group);
    if (groupLabelledby) candidates.push(groupLabelledby);
  }

  const dataAxis = el.closest('[data-axis]')?.getAttribute('data-axis');
  if (dataAxis) candidates.push(dataAxis);

  if (el.tagName === 'INPUT' && (el as HTMLInputElement).id) {
    const id = (el as HTMLInputElement).id;
    const labelEl = el.ownerDocument?.querySelector(`label[for="${escapeAttr(id)}"]`);
    const labelText = labelEl?.textContent?.trim();
    if (labelText && AXIS_WORD_RE.test(labelText)) candidates.push(labelText);
  }

  const named = (el as HTMLInputElement | HTMLSelectElement).name;
  if (typeof named === 'string' && named) candidates.push(named);

  for (const raw of candidates) {
    const axis = extractAxisFromText(raw, ctx);
    if (axis) return axis;
  }

  return null;
}

function extractAxisFromText(raw: string, ctx: AxisCtx): string | null {
  if (!raw) return null;
  const cleaned = raw
    .replace(/^https?:\/\/schema\.org\//i, '')
    .replace(/[_:-]/g, ' ')
    .trim();
  if (!cleaned) return null;

  const m = cleaned.match(AXIS_WORD_RE);
  if (m) {
    return normaliseAxisName(m[1], ctx);
  }

  if (ctx.knownAxes && ctx.knownAxes.length > 0) {
    const tokens = cleaned.toLowerCase().split(/\s+/).filter(Boolean);
    for (const ax of ctx.knownAxes) {
      const a = ax.toLowerCase();
      if (tokens.includes(a)) return a;
    }
  }
  return null;
}

function normaliseAxisName(raw: string, ctx: AxisCtx): string {
  let s = raw.trim().toLowerCase();
  if (s === 'colour') s = 'color';
  if (s === 'flavour') s = 'flavor';
  if (ctx.knownAxes && ctx.knownAxes.length > 0) {
    for (const ax of ctx.knownAxes) {
      const a = ax.toLowerCase();
      if (a === s) return a;
      if (a.includes(s) || s.includes(a)) return a;
    }
  }
  return s;
}

function resolveAriaLabelledby(el: Element): string | null {
  const owner = el.closest('[aria-labelledby]') ?? (el.hasAttribute('aria-labelledby') ? el : null);
  if (!owner) return null;
  const ids = (owner.getAttribute('aria-labelledby') ?? '').split(/\s+/).filter(Boolean);
  if (ids.length === 0) return null;
  const ownerDoc = el.ownerDocument;
  if (!ownerDoc) return null;
  const texts = ids
    .map((id) => ownerDoc.getElementById(id)?.textContent?.trim() ?? '')
    .filter(Boolean);
  return texts.length > 0 ? texts.join(' ') : null;
}

export function radioVisibleLabel(radio: HTMLInputElement): string | null {
  if (radio.id) {
    const labelEl = radio.ownerDocument?.querySelector(`label[for="${escapeAttr(radio.id)}"]`);
    if (labelEl) {
      const t = (labelEl.textContent ?? '').trim();
      if (t) return t.replace(/\s+/g, ' ').slice(0, 80);
    }
  }
  const wrapping = radio.closest('label');
  if (wrapping) {
    const t = (wrapping.textContent ?? '').trim();
    if (t) return t.replace(/\s+/g, ' ').slice(0, 80);
  }
  return null;
}

export function ariaButtonValue(el: Element): string | null {
  const direct =
    el.getAttribute('aria-label') ||
    el.getAttribute('data-value') ||
    el.getAttribute('value') ||
    (el.textContent ?? '').trim();
  if (!direct) return null;
  const colonIdx = direct.indexOf(':');
  if (colonIdx >= 0 && colonIdx < direct.length - 1) {
    const after = direct.slice(colonIdx + 1).trim();
    if (after) return after;
  }
  return direct;
}

export function escapeAttr(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

export function cssEscape(value: string): string {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
    return CSS.escape(value);
  }
  return value.replace(/[^a-zA-Z0-9_-]/g, '\\$&');
}

export const SELECTED_CLASS_RE = /\b(is-selected|is-active|selected|active|checked)\b/i;

export const PLACEHOLDER_OPTION_RE = /^(choose|select|^-|please select)/i;
