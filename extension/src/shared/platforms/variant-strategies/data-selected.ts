import type { VariantStrategy, VariantSignal } from './types';
import {
  isElementUnavailable,
  isHighConfidenceUnavailable,
  inferAxisName,
  escapeAttr,
} from './helpers';

export const dataSelectedStrategy: VariantStrategy = {
  name: 'data_selected',
  detect({ root, knownAxes }) {
    const signals: VariantSignal[] = [];
    root
      .querySelectorAll('[data-selected-value], [data-active="true"], [data-selected="true"]')
      .forEach((node) => {
        const el = node as HTMLElement;

        const broadOOS = isElementUnavailable(el);
        const highConfOOS = isHighConfidenceUnavailable(el);
        if (broadOOS && !highConfOOS) return;

        const axis = inferAxisName(el, { knownAxes });
        if (!axis) return;
        const value =
          el.getAttribute('data-selected-value') ||
          el.getAttribute('data-value') ||
          (el.textContent ?? '').trim();
        if (!value) return;
        const selector = buildDataSelectedSelector(el, value);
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

function buildDataSelectedSelector(el: Element, value: string): string | null {
  const dataAxis = el.closest('[data-axis]')?.getAttribute('data-axis');
  if (dataAxis) {
    return `[data-axis="${escapeAttr(dataAxis)}"][data-selected-value="${escapeAttr(value)}"]`;
  }
  return `[data-selected-value="${escapeAttr(value)}"]`;
}
