import type { VariantStrategy, VariantSignal } from './types';
import {
  isElementUnavailable,
  isHighConfidenceUnavailable,
  inferAxisName,
  radioVisibleLabel,
  escapeAttr,
} from './helpers';

export const nativeRadioStrategy: VariantStrategy = {
  name: 'native_radio',
  detect({ root, knownAxes }) {
    const signals: VariantSignal[] = [];
    root.querySelectorAll('input[type="radio"]').forEach((node) => {
      const radio = node as HTMLInputElement;
      if (!radio.checked) return;

      const broadOOS = isElementUnavailable(radio);
      const highConfOOS = isHighConfidenceUnavailable(radio);
      if (broadOOS && !highConfOOS) return;

      const axis = inferAxisName(radio, { knownAxes });
      if (!axis || !radio.value) return;
      const visible = radioVisibleLabel(radio);
      const value = visible ?? radio.value;
      signals.push({
        axis,
        value,
        available: highConfOOS ? false : true,
        action: {
          type: 'click',
          selector: `input[type="radio"][name="${escapeAttr(radio.name)}"][value="${escapeAttr(radio.value)}"]`,
        },
      });
    });
    return signals;
  },
};
