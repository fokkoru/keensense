import { useState } from 'preact/hooks';
import { EyeIcon } from '../../popup/components/shared/icons';

interface PasswordInputProps {
  value: string;
  onInput: (next: string) => void;
  placeholder?: string;
  ariaLabel: string;
  disabled?: boolean;
}

export function PasswordInput({
  value,
  onInput,
  placeholder,
  ariaLabel,
  disabled,
}: PasswordInputProps) {
  const [visible, setVisible] = useState(false);
  return (
    <div class="settings-input-wrap">
      <input
        // Preact's types take one literal input type, not a union of them.
        {...(visible ? { type: 'text' } : { type: 'password' })}
        class="settings-input password"
        aria-label={ariaLabel}
        autocomplete="off"
        spellcheck={false}
        value={value}
        placeholder={placeholder ?? 'sk-…'}
        disabled={disabled}
        onInput={(e) => onInput((e.target as HTMLInputElement).value)}
      />
      <button
        type="button"
        class="settings-input-eye"
        title={visible ? 'Hide' : 'Show'}
        aria-label={visible ? 'Hide value' : 'Show value'}
        onClick={() => setVisible((v) => !v)}
      >
        <EyeIcon size={13} />
      </button>
    </div>
  );
}
