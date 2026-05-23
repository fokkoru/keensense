import { describe, it, expect, beforeEach } from 'vitest';
import { h, render } from 'preact';
import { Segmented } from './Segmented';

describe('Segmented', () => {
  let root: HTMLDivElement;

  beforeEach(() => {
    root = document.createElement('div');
    document.body.appendChild(root);
  });

  it('marks the active option', () => {
    // Arrange
    const options = [
      { value: 'mint', label: 'Mint' },
      { value: 'blue', label: 'Blue' },
    ] as const;

    // Act
    render(
      h(Segmented, {
        value: 'blue',
        options: options as unknown as { value: string; label: string }[],
        onChange: () => {},
      }),
      root
    );

    // Assert
    const active = root.querySelectorAll('.settings-seg-btn.active');
    expect(active.length).toBe(1);
    expect(active[0].textContent).toBe('Blue');
  });

  it('invokes onChange with the clicked value', () => {
    // Arrange
    let captured: string | null = null;
    const options = [
      { value: 'a', label: 'A' },
      { value: 'b', label: 'B' },
    ];

    // Act
    render(
      h(Segmented, {
        value: 'a',
        options,
        onChange: (next: string) => {
          captured = next;
        },
      }),
      root
    );
    const buttons = root.querySelectorAll<HTMLButtonElement>('.settings-seg-btn');
    buttons[1].click();

    // Assert
    expect(captured).toBe('b');
  });
});
