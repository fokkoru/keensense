import { useId } from 'preact/hooks';

interface TextInputProps {
  value: string;
  onInput: (next: string) => void;
  onFocus?: () => void;
  suggestions?: string[];
  ariaLabel: string;
  disabled?: boolean;
}

export function TextInput({
  value,
  onInput,
  onFocus,
  suggestions,
  ariaLabel,
  disabled,
}: TextInputProps) {
  const listId = useId();
  return (
    <div class="settings-input-wrap">
      <input
        type="text"
        class="settings-input text"
        aria-label={ariaLabel}
        list={listId}
        autocomplete="off"
        spellcheck={false}
        value={value}
        disabled={disabled}
        onFocus={onFocus}
        onInput={(e) => onInput((e.target as HTMLInputElement).value)}
      />
      <datalist id={listId}>
        {suggestions?.map((suggestion) => (
          <option key={suggestion} value={suggestion} />
        ))}
      </datalist>
    </div>
  );
}
