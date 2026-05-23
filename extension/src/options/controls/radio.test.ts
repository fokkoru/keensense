import { describe, it, expect, beforeEach } from 'vitest';
import { h, render } from 'preact';
import { Radio } from './Radio';

describe('Radio', () => {
  let root: HTMLDivElement;

  beforeEach(() => {
    root = document.createElement('div');
    document.body.appendChild(root);
  });

  it('applies the active class to the selected label', () => {
    // Arrange
    const options = [
      { value: 'auto', label: 'Auto' },
      { value: 'light', label: 'Light' },
      { value: 'dark', label: 'Dark' },
    ];

    // Act
    render(
      h(Radio, {
        name: 'theme',
        value: 'dark',
        options,
        onChange: () => {},
      }),
      root
    );

    // Assert
    const labels = root.querySelectorAll('label');
    const active = Array.from(labels).filter((l) => l.classList.contains('active'));
    expect(active).toHaveLength(1);
    expect(active[0].textContent).toContain('Dark');
  });

  it('reports a different value when another radio is changed', () => {
    // Arrange
    let captured: string | null = null;
    const options = [
      { value: 'auto', label: 'Auto' },
      { value: 'light', label: 'Light' },
    ];

    // Act
    render(
      h(Radio, {
        name: 'theme',
        value: 'auto',
        options,
        onChange: (next: string) => {
          captured = next;
        },
      }),
      root
    );
    const inputs = root.querySelectorAll<HTMLInputElement>('input[type=radio]');
    inputs[1].click();

    // Assert
    expect(captured).toBe('light');
  });
});
