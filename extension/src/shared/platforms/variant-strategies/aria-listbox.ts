import type { VariantStrategy, VariantSignal } from './types';
import {
  isElementUnavailable,
  isHighConfidenceUnavailable,
  inferAxisName,
  escapeAttr,
} from './helpers';

export const ariaListboxStrategy: VariantStrategy = {
  name: 'aria_listbox',
  detect({ root, knownAxes }) {
    const signals: VariantSignal[] = [];
    root.querySelectorAll('[role="listbox"]').forEach((node) => {
      const listbox = node as HTMLElement;
      const selected = listbox.querySelector(
        '[role="option"][aria-selected="true"]'
      ) as HTMLElement | null;
      if (!selected) return;

      const broadOOS = isElementUnavailable(selected);
      const highConfOOS = isHighConfidenceUnavailable(selected);
      if (broadOOS && !highConfOOS) return;

      const axis = inferAxisName(listbox, { knownAxes });
      if (!axis) return;
      const value =
        ((selected.textContent ?? '').trim() || selected.getAttribute('data-value')) ?? '';
      if (!value) return;
      const selector = buildListboxOptionSelector(listbox, value);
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

function buildListboxOptionSelector(listbox: Element, value: string): string | null {
  const listboxLabel = listbox.getAttribute('aria-label');
  const valueAttr = `[data-value="${escapeAttr(value)}"]`;
  if (listboxLabel) {
    return `[role="listbox"][aria-label="${escapeAttr(listboxLabel)}"] [role="option"]${valueAttr}`;
  }
  return `[role="listbox"] [role="option"]${valueAttr}`;
}
