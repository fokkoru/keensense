export interface RadioOption<T extends string> {
  value: T;
  label: string;
}

interface RadioProps<T extends string> {
  name: string;
  value: T;
  options: RadioOption<T>[];
  onChange: (next: T) => void;
}

export function Radio<T extends string>({ name, value, options, onChange }: RadioProps<T>) {
  return (
    <div class="settings-radio" role="radiogroup">
      {options.map((o) => (
        <label key={o.value} class={value === o.value ? 'active' : ''}>
          <input
            type="radio"
            name={name}
            value={o.value}
            checked={value === o.value}
            onChange={() => onChange(o.value)}
            style="position: absolute; opacity: 0; pointer-events: none;"
          />
          <span class="settings-radio-mark" />
          {o.label}
        </label>
      ))}
    </div>
  );
}
