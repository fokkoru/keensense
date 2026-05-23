interface NumberInputProps {
  value: number;
  onInput: (next: number) => void;
  unit?: string;
  min?: number;
  max?: number;
  step?: number;
  ariaLabel: string;
  width?: number;
  disabled?: boolean;
}

export function NumberInput({
  value,
  onInput,
  unit,
  min,
  max,
  step,
  ariaLabel,
  width = 120,
  disabled,
}: NumberInputProps) {
  return (
    <div class="settings-input-wrap">
      <input
        type="number"
        class={`settings-input${unit ? ' with-unit' : ''}`}
        aria-label={ariaLabel}
        value={Number.isFinite(value) ? value : 0}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        style={`width: ${width}px;`}
        onInput={(e) => {
          const raw = (e.target as HTMLInputElement).value;
          const parsed = Number.parseFloat(raw);
          onInput(Number.isFinite(parsed) ? parsed : 0);
        }}
      />
      {unit && <span class="settings-input-unit">{unit}</span>}
    </div>
  );
}
