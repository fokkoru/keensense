import { describe, it, expect, beforeEach } from 'vitest';
import { h, render } from 'preact';
import { PasswordInput } from './PasswordInput';

describe('PasswordInput', () => {
  let root: HTMLDivElement;

  beforeEach(() => {
    root = document.createElement('div');
    document.body.appendChild(root);
  });

  it('renders a masked input by default', () => {
    // Arrange + Act
    render(
      h(PasswordInput, {
        ariaLabel: 'API key',
        value: 'sk-secret',
        onInput: () => {},
      }),
      root
    );

    // Assert
    const input = root.querySelector<HTMLInputElement>('input.settings-input.password');
    expect(input).not.toBeNull();
    expect(input?.type).toBe('password');
    expect(input?.value).toBe('sk-secret');
  });

  it('toggles visibility when the eye button is clicked', async () => {
    // Arrange
    render(
      h(PasswordInput, {
        ariaLabel: 'API key',
        value: 'sk-secret',
        onInput: () => {},
      }),
      root
    );

    // Act
    const button = root.querySelector<HTMLButtonElement>('.settings-input-eye');
    button?.click();
    await new Promise((resolve) => setTimeout(resolve, 0));

    // Assert
    const input = root.querySelector<HTMLInputElement>('input.settings-input.password');
    expect(input?.type).toBe('text');
  });
});
