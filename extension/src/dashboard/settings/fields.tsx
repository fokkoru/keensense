import type { ComponentChildren } from 'preact';
import { useId, useState } from 'preact/hooks';

interface FieldProps {
  label: string;
  hint?: ComponentChildren;
  children: (ids: { id: string; 'aria-describedby': string | undefined }) => ComponentChildren;
}

/** A setting: what it does on the left, the control on the right. */
export function Field({ label, hint, children }: FieldProps) {
  const id = useId();
  const hintId = `${id}-hint`;
  return (
    <div class="field">
      <div>
        <label for={id}>{label}</label>
        {hint && (
          <p id={hintId} class="hint">
            {hint}
          </p>
        )}
      </div>
      {children({ id, 'aria-describedby': hint ? hintId : undefined })}
    </div>
  );
}

interface SwitchFieldProps {
  label: string;
  hint?: ComponentChildren;
  isOn: boolean;
  isDisabled?: boolean;
  onChange: (isOn: boolean) => void;
}

export function SwitchField({ label, hint, isOn, isDisabled, onChange }: SwitchFieldProps) {
  return (
    <Field label={label} hint={hint}>
      {(ids) => (
        <input
          {...ids}
          type="checkbox"
          role="switch"
          checked={isOn}
          disabled={isDisabled}
          onChange={(e) => onChange(e.currentTarget.checked)}
        />
      )}
    </Field>
  );
}

interface SelectFieldProps<T extends string | number> {
  label: string;
  hint?: ComponentChildren;
  value: T;
  options: [T, string][];
  onChange: (value: T) => void;
}

export function SelectField<T extends string | number>({
  label,
  hint,
  value,
  options,
  onChange,
}: SelectFieldProps<T>) {
  return (
    <Field label={label} hint={hint}>
      {(ids) => (
        <select
          {...ids}
          value={value}
          onChange={(e) => onChange(options[e.currentTarget.selectedIndex][0])}
        >
          {options.map(([option, text]) => (
            <option key={option} value={option}>
              {text}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

interface NumberFieldProps {
  label: string;
  hint?: ComponentChildren;
  value: number;
  max?: number;
  isDisabled?: boolean;
  onChange: (value: number) => void;
}

export function NumberField({ label, hint, value, max, isDisabled, onChange }: NumberFieldProps) {
  return (
    <Field label={label} hint={hint}>
      {(ids) => (
        <input
          {...ids}
          type="number"
          min={0}
          max={max}
          value={value}
          disabled={isDisabled}
          onChange={(e) => {
            const { valueAsNumber } = e.currentTarget;
            const next = Math.min(max ?? Infinity, Math.max(0, Math.round(valueAsNumber || 0)));
            e.currentTarget.value = String(next);
            onChange(next);
          }}
        />
      )}
    </Field>
  );
}

interface DeleteFieldProps {
  label: string;
  hint: string;
  action: string;
  onConfirm: () => Promise<void>;
}

/** Nothing here can be undone, so the button asks once more. */
export function DeleteField({ label, hint, action, onConfirm }: DeleteFieldProps) {
  const [state, setState] = useState<'ready' | 'asking' | 'done'>('ready');
  return (
    <div class="field">
      <div>
        <h3>{label}</h3>
        <p class="hint">{hint}</p>
      </div>
      {state === 'asking' ? (
        <div class="form-actions" role="group" aria-label={`${label}: are you sure?`}>
          <button
            type="button"
            class="button is-danger is-small"
            onClick={() => void onConfirm().then(() => setState('done'))}
          >
            Yes, {action.toLowerCase()}
          </button>
          <button
            type="button"
            class="button is-secondary is-small"
            onClick={() => setState('ready')}
          >
            Cancel
          </button>
        </div>
      ) : (
        <div class="form-actions">
          <span role="status">{state === 'done' && 'Done'}</span>
          <button
            type="button"
            class="button is-secondary is-small"
            onClick={() => setState('asking')}
          >
            {action}
          </button>
        </div>
      )}
    </div>
  );
}
