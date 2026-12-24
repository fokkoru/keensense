import { useEffect, useId, useState } from 'preact/hooks';
import type { ExtensionSettings } from '../shared/types';
import { amountToText, formatPrice, parseMoney } from '../shared/price';

interface TargetFieldProps {
  value: number | undefined;
  currentPrice: number | null;
  currency: string;
  settings: ExtensionSettings;
  onChange: (target: number | undefined) => void;
}

/** The price to wait for. When it is empty, every drop counts. */
export function TargetField({
  value,
  currentPrice,
  currency,
  settings,
  onChange,
}: TargetFieldProps) {
  const id = useId();
  const saved = value === undefined ? '' : amountToText(value, currency);
  const [text, setText] = useState(saved);
  useEffect(() => setText(saved), [saved]);

  const amount = parseMoney(text, { isoCurrency: currency }).amount;
  const isInvalid = text.trim() !== '' && !amount;

  function save() {
    if (isInvalid || text === saved) return;
    onChange(amount ?? undefined);
  }

  function hint(): string {
    if (isInvalid) return 'Enter a price, for example 49.90';
    if (!settings.enableNotifications) return 'Notifications are off in Settings';
    if (amount) {
      return currentPrice !== null && currentPrice <= amount
        ? 'It already costs that much or less'
        : `You hear nothing until it costs ${formatPrice(amount, currency)} or less`;
    }
    const threshold = settings.priceDropThresholdPct;
    return threshold > 0
      ? `Leave empty to hear about every drop of ${threshold}% or more`
      : 'Leave empty to hear about every drop';
  }

  return (
    <div class="target-field">
      <label for={id}>Alert me at</label>
      <input
        id={id}
        type="text"
        inputMode="decimal"
        autocomplete="off"
        placeholder="any drop"
        value={text}
        aria-invalid={isInvalid}
        aria-describedby={`${id}-hint`}
        onInput={(e) => setText(e.currentTarget.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === 'Enter') save();
          if (e.key === 'Escape') setText(saved);
        }}
      />
      <span id={`${id}-hint`} class="hint">
        {hint()}
      </span>
    </div>
  );
}
