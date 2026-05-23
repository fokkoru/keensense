import type { VariantStrategy, VariantSignal } from './types';
import {
  isElementUnavailable,
  isHighConfidenceUnavailable,
  inferAxisName,
  ariaButtonValue,
  escapeAttr,
} from './helpers';

export const ariaPressedStrategy: VariantStrategy = {
  name: 'aria_pressed',
  detect({ root, knownAxes }) {
    const signals: VariantSignal[] = [];
    root
      .querySelectorAll('button[aria-pressed="true"], [role="button"][aria-pressed="true"]')
      .forEach((node) => {
        const el = node as HTMLElement;

        const broadOOS = isElementUnavailable(el);
        const highConfOOS = isHighConfidenceUnavailable(el);
        if (broadOOS && !highConfOOS) return;

        const axis = inferAxisName(el, { knownAxes });
        if (!axis) return;
        const value = ariaButtonValue(el);
        if (!value) return;
        const selector = buildAriaPressedSelector(el, value);
        if (!selector) return;
        signals.push({
          axis,
          value,
          available: highConfOOS ? false : true,
          action: { type: 'click', selector },
        });
      });
    return signals;
  },
};

function buildAriaPressedSelector(el: Element, value: string): string | null {
  const ariaLabel = el.getAttribute('aria-label');
  if (ariaLabel) return `[aria-pressed][aria-label="${escapeAttr(ariaLabel)}"]`;
  const dataValue = el.getAttribute('data-value');
  if (dataValue) return `[aria-pressed][data-value="${escapeAttr(dataValue)}"]`;
  return value ? `[aria-pressed][aria-label="${escapeAttr(value)}"]` : null;
}
