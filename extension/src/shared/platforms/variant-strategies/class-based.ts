import type { VariantStrategy, VariantSignal } from './types';
import {
  isElementUnavailable,
  inferAxisName,
  ariaButtonValue,
  escapeAttr,
  SELECTED_CLASS_RE,
} from './helpers';

export const classBasedStrategy: VariantStrategy = {
  name: 'class_based',
  canRun(ctx, prior) {
    return prior.length === 0 && !!ctx.knownAxes && ctx.knownAxes.length > 0;
  },
  detect({ root, knownAxes }) {
    const signals: VariantSignal[] = [];
    root
      .querySelectorAll('[class*="selected"], [class*="active"], [class*="checked"]')
      .forEach((node) => {
        const el = node as HTMLElement;
        const parent = el.parentElement;
        if (!parent) return;
        const siblings = Array.from(parent.children).filter((s) => s.tagName === el.tagName);
        if (siblings.length < 2) return;
        if (isElementUnavailable(el)) return;
        const className =
          typeof el.className === 'string' ? el.className : String(el.className ?? '');
        if (!SELECTED_CLASS_RE.test(className)) return;

        const axis = inferAxisName(el, { knownAxes });
        if (!axis) return;
        const value = ariaButtonValue(el) ?? (el.textContent ?? '').trim();
        if (!value || value.length > 80) return;
        const selector = buildClassBasedSelector(el, value);
        if (!selector) return;
        signals.push({
          axis,
          value,
          available: true,
          action: { type: 'click', selector },
        });
      });
    return signals;
  },
};

function buildClassBasedSelector(el: Element, value: string): string | null {
  const tag = el.tagName.toLowerCase();
  const ariaLabel = el.getAttribute('aria-label');
  if (ariaLabel) return `${tag}[aria-label="${escapeAttr(ariaLabel)}"]`;
  const dataValue = el.getAttribute('data-value');
  if (dataValue) return `${tag}[data-value="${escapeAttr(dataValue)}"]`;
  return value ? `${tag}` : null;
}
