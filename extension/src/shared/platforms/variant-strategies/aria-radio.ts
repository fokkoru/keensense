import type { VariantStrategy, VariantSignal } from './types';
import {
  isElementUnavailable,
  isHighConfidenceUnavailable,
  inferAxisName,
  ariaButtonValue,
  escapeAttr,
} from './helpers';

export const ariaRadioStrategy: VariantStrategy = {
  name: 'aria_radio',
  detect({ root, knownAxes }) {
    const signals: VariantSignal[] = [];
    root.querySelectorAll('[role="radio"][aria-checked="true"]').forEach((node) => {
      const el = node as HTMLElement;

      const broadOOS = isElementUnavailable(el);
      const highConfOOS = isHighConfidenceUnavailable(el);
      if (broadOOS && !highConfOOS) return;

      const axis = inferAxisName(el, { knownAxes });
      if (!axis) return;
      const value = ariaButtonValue(el);
      if (!value) return;
      const selector = buildAriaRadioSelector(el, value);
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

function buildAriaRadioSelector(el: Element, value: string): string | null {
  const ariaLabel = el.getAttribute('aria-label');
  if (ariaLabel) return `[role="radio"][aria-label="${escapeAttr(ariaLabel)}"]`;
  const dataValue = el.getAttribute('data-value');
  if (dataValue) return `[role="radio"][data-value="${escapeAttr(dataValue)}"]`;
  return value ? `[role="radio"][aria-label="${escapeAttr(value)}"]` : null;
}
