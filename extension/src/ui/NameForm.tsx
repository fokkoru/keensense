import { useLayoutEffect, useRef } from 'preact/hooks';

interface NameFormProps {
  label: string;
  submitLabel: string;
  onSubmit: (name: string) => void;
  onCancel: () => void;
}

export function NameForm({ label, submitLabel, onSubmit, onCancel }: NameFormProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  // Not useEffect: it runs after a paint, and keys typed until then would be lost.
  useLayoutEffect(() => inputRef.current?.focus(), []);

  return (
    <form
      class="name-form"
      onSubmit={(e) => {
        e.preventDefault();
        const name = inputRef.current!.value.trim();
        if (name) onSubmit(name);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onCancel();
      }}
    >
      <input ref={inputRef} type="text" aria-label={label} placeholder="List name" required />
      <button type="submit" class="button is-small">
        {submitLabel}
      </button>
    </form>
  );
}
