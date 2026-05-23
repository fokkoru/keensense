export interface SelectOption<T extends string | number> {
  value: T;
  label: string;
}

interface SelectInputProps<T extends string | number> {
  value: T;
  options: SelectOption<T>[];
  onChange: (next: T) => void;
  ariaLabel: string;
  disabled?: boolean;
}

export function SelectInput<T extends string | number>({
  value,
  options,
  onChange,
  ariaLabel,
  disabled,
}: SelectInputProps<T>) {
  return (
    <select
      class="settings-select"
      aria-label={ariaLabel}
      value={String(value)}
      disabled={disabled}
      onChange={(e) => {
        const raw = (e.target as HTMLSelectElement).value;
        const matched = options.find((o) => String(o.value) === raw);
        if (matched) onChange(matched.value);
      }}
    >
      {options.map((o) => (
        <option key={String(o.value)} value={String(o.value)}>
          {o.label}
        </option>
      ))}
    </select>
  );
}
