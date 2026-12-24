import type { ComponentChildren } from 'preact';
import { useId, useRef } from 'preact/hooks';

export interface MenuItem {
  label: string;
  icon?: ComponentChildren;
  onSelect: () => void;
  isDanger?: boolean;
  isDisabled?: boolean;
}

interface MenuProps {
  label: string;
  items: (MenuItem | null)[];
  children: ComponentChildren;
}

/** A button with a list of actions. `null` between items draws a line. */
export function Menu({ label, items, children }: MenuProps) {
  const id = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const buttons = () => [
    ...listRef.current!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'),
  ];

  function place() {
    const trigger = triggerRef.current!.getBoundingClientRect();
    const { style } = listRef.current!;
    const isLowOnScreen = trigger.bottom > window.innerHeight / 2;
    style.right = `${window.innerWidth - trigger.right}px`;
    style.top = isLowOnScreen ? 'auto' : `${trigger.bottom}px`;
    style.bottom = isLowOnScreen ? `${window.innerHeight - trigger.top}px` : 'auto';
  }

  function moveFocus(e: KeyboardEvent) {
    const all = buttons();
    const current = all.indexOf(document.activeElement as HTMLButtonElement);
    const next = {
      ArrowDown: (current + 1) % all.length,
      ArrowUp: (current - 1 + all.length) % all.length,
      Home: 0,
      End: all.length - 1,
    }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    all[next].focus();
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        class="icon-button"
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        popoverTarget={id}
      >
        {children}
      </button>
      <div
        ref={listRef}
        id={id}
        class="menu"
        role="menu"
        aria-label={label}
        popover="auto"
        onBeforeToggle={(e) => e.newState === 'open' && place()}
        onToggle={(e) => e.newState === 'open' && buttons()[0]?.focus()}
        onKeyDown={moveFocus}
      >
        {items.map((item, i) =>
          item ? (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              class={item.isDanger ? 'is-danger' : undefined}
              disabled={item.isDisabled}
              onClick={() => {
                listRef.current!.hidePopover();
                item.onSelect();
              }}
            >
              {item.icon}
              {item.label}
            </button>
          ) : (
            <hr key={i} />
          )
        )}
      </div>
    </>
  );
}
