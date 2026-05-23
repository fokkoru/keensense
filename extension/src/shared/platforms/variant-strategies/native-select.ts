import type { VariantStrategy, VariantSignal } from './types';
import {
  isElementUnavailable,
  isHighConfidenceUnavailable,
  inferAxisName,
  escapeAttr,
  cssEscape,
  PLACEHOLDER_OPTION_RE,
} from './helpers';

export const nativeSelectStrategy: VariantStrategy = {
  name: 'native_select',
  detect({ root, knownAxes }) {
    const signals: VariantSignal[] = [];
    root.querySelectorAll('select').forEach((node) => {
      const select = node as HTMLSelectElement;
      const broadOOS = isElementUnavailable(select);
      const highConfOOS = isHighConfidenceUnavailable(select);
      if (broadOOS && !highConfOOS) return;

      const axis = inferAxisName(select, { knownAxes });
      if (!axis) return;
      const value = (select.value ?? '').trim();
      const selectedOption = select.options[select.selectedIndex] ?? null;
      const label = (selectedOption?.text ?? '').trim();
      if (!value && !label) return;
      if (label && PLACEHOLDER_OPTION_RE.test(label)) return;
      if (!value && label && PLACEHOLDER_OPTION_RE.test(value)) return;
      const finalValue = label || value;
      if (!finalValue) return;
      signals.push({
        axis,
        value: finalValue,
        available: highConfOOS ? false : true,
        action: {
          type: 'select',
          selector: buildSelectSelector(select),
          value,
        },
      });
    });
    return signals;
  },
};

function buildSelectSelector(select: HTMLSelectElement): string {
  if (select.id) return `select#${cssEscape(select.id)}`;
  if (select.name) return `select[name="${escapeAttr(select.name)}"]`;
  const ariaLabel = select.getAttribute('aria-label');
  if (ariaLabel) return `select[aria-label="${escapeAttr(ariaLabel)}"]`;
  return 'select';
}
