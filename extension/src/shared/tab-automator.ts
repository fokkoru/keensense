import type { VariantSelector } from './types';
import { createLogger } from './logger';

const log = createLogger('tab-automator');

export async function executeVariantActions(
  tabId: number,
  selector: VariantSelector
): Promise<{ success: boolean; failedAction?: string }> {
  for (const action of selector.actions) {
    try {
      switch (action.type) {
        case 'select':
          await executeSelectAction(tabId, action.selector, action.value);
          if (!(await verifySelectValue(tabId, action.selector, action.value))) {
            log.warn('variant action verify failed', {
              selector: action.selector,
              expected: action.value,
            });
            return { success: false, failedAction: `select:${action.selector}` };
          }
          break;
        case 'click':
          await executeClickAction(tabId, action.selector);
          await new Promise((r) => setTimeout(r, 200));
          break;
        case 'wait':
          await executeWaitAction(tabId, action.selector, action.timeout ?? 3000);
          break;
        case 'waitForMutation':
          await executeWaitForMutation(tabId, action.selector, action.timeout ?? 5000);
          break;
        default: {
          const _exhaustive: never = action;
          throw new Error(`Unknown action type: ${(_exhaustive as { type: string }).type}`);
        }
      }
    } catch (e: unknown) {
      log.warn('variant action failed', {
        action: action.type,
        selector: action.selector,
        error: e instanceof Error ? e.message : String(e),
      });
      return { success: false, failedAction: `${action.type}:${action.selector}` };
    }
  }
  return { success: true };
}

async function verifySelectValue(
  tabId: number,
  selector: string,
  expected: string
): Promise<boolean> {
  const results = await chrome.scripting.executeScript({
    target: { tabId },
    world: 'MAIN',
    func: (sel: string) => (document.querySelector(sel) as HTMLSelectElement | null)?.value ?? null,
    args: [selector],
  });
  return results?.[0]?.result === expected;
}

async function executeSelectAction(tabId: number, selector: string, value: string): Promise<void> {
  await chrome.scripting.executeScript({
    target: { tabId },
    world: 'MAIN',
    func: (sel: string, val: string) => {
      const el = document.querySelector(sel) as HTMLSelectElement | null;
      if (!el) throw new Error(`Select element not found: ${sel}`);
      const nativeSetter = Object.getOwnPropertyDescriptor(
        HTMLSelectElement.prototype,
        'value'
      )?.set;
      if (nativeSetter) {
        nativeSetter.call(el, val);
      } else {
        el.value = val;
      }
      el.dispatchEvent(new Event('change', { bubbles: true }));
    },
    args: [selector, value],
  });
}

async function executeClickAction(tabId: number, selector: string): Promise<void> {
  await chrome.scripting.executeScript({
    target: { tabId },
    world: 'MAIN',
    func: (sel: string) => {
      const el = document.querySelector(sel);
      if (!el) throw new Error(`Click target not found: ${sel}`);
      el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    },
    args: [selector],
  });
}

async function executeWaitAction(tabId: number, selector: string, timeout: number): Promise<void> {
  const results = await chrome.scripting.executeScript({
    target: { tabId },
    func: (sel: string, ms: number) => {
      return new Promise<boolean>((resolve) => {
        if (document.querySelector(sel)) return resolve(true);
        const observer = new MutationObserver(() => {
          if (document.querySelector(sel)) {
            observer.disconnect();
            resolve(true);
          }
        });
        observer.observe(document.body, { childList: true, subtree: true });
        setTimeout(() => {
          observer.disconnect();
          resolve(false);
        }, ms);
      });
    },
    args: [selector, timeout],
  });
  if (!results?.[0]?.result) {
    throw new Error(`Wait timeout for element: ${selector}`);
  }
}

async function executeWaitForMutation(
  tabId: number,
  selector: string,
  timeout: number
): Promise<void> {
  await chrome.scripting.executeScript({
    target: { tabId },
    func: (sel: string, ms: number) => {
      return new Promise<boolean>((resolve) => {
        const el = document.querySelector(sel);
        if (!el) return resolve(false);
        const observer = new MutationObserver(() => {
          observer.disconnect();
          resolve(true);
        });
        observer.observe(el, { childList: true, subtree: true, characterData: true });
        setTimeout(() => {
          observer.disconnect();
          resolve(false);
        }, ms);
      });
    },
    args: [selector, timeout],
  });
}
