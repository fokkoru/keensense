import type { ElementSelectedResponse, TrackAvailabilityResponse } from '../shared/messages';
import { MSG } from '../shared/messages';
import type { ProductObservation } from '../shared/observation';
import { cleanupHost, getHost, getShadowHost } from './shadow-host';

const CLOSE_EVENT = 'keensense:close';

let session: AbortController | null = null;
let isLow = false;

/** Ends when the panel closes; listeners on the page are tied to it. */
export function openSession(): AbortSignal {
  if (session) return session.signal;
  session = new AbortController();
  const { signal } = session;
  getHost().host.addEventListener(CLOSE_EVENT, close, { signal });
  document.addEventListener('keydown', (e) => e.key === 'Escape' && close(), {
    signal,
    capture: true,
  });
  return signal;
}

export function close() {
  session?.abort();
  session = null;
  cleanupHost();
}

/** Each click on "Pick" runs the script anew, and the earlier run may still have a panel open. */
export function closeEarlierRun() {
  getShadowHost()?.dispatchEvent(new Event(CLOSE_EVENT));
}

export interface PanelAction {
  label: string;
  run: () => void;
}

/** Replaces the panel that is open. The first action is the main one. */
export function showPanel(title: string, detail: string, actions: PanelAction[] = []) {
  openSession();
  const root = getHost();

  const text = element('div', 'panel-text');
  text.setAttribute('role', 'status');
  const heading = element('b');
  heading.textContent = title;
  const more = element('span');
  more.textContent = detail;
  text.append(heading, more);

  const buttons = actions.map(({ label, run }, i) => {
    const button = element('button', i === 0 ? 'button is-small' : 'button is-secondary is-small');
    button.type = 'button';
    button.textContent = label;
    button.addEventListener('click', run);
    return button;
  });

  const move = iconButton('M12 2.5V15', 'M4.5 12.5h15L12 21.5z');
  const closeButton = iconButton('M5 5l14 14M19 5 5 19');
  name(closeButton, 'Close');
  closeButton.addEventListener('click', close);
  const tools = element('div', 'panel-tools');
  tools.append(move, closeButton);

  const panel = element('div');
  const place = () => {
    panel.className = isLow ? 'panel on-bright is-low' : 'panel on-bright';
    move.classList.toggle('is-up', isLow);
    name(move, isLow ? 'Move to the top' : 'Move to the bottom');
  };
  place();
  move.addEventListener('click', () => {
    isLow = !isLow;
    place();
  });

  panel.append(text, ...buttons, tools);
  root.querySelector('.panel')?.remove();
  root.append(panel);
}

/** `signal` is of the session that the user chose in: when it has ended, the panel stays closed. */
export async function save(
  type: typeof MSG.ELEMENT_SELECTED | typeof MSG.TRACK_AVAILABILITY,
  observation: ProductObservation,
  savedTitle: string,
  savedDetail: string,
  signal: AbortSignal
) {
  let response: ElementSelectedResponse | TrackAvailabilityResponse | undefined;
  try {
    response = await chrome.runtime.sendMessage({ type, observation });
  } catch {
    // The extension was updated or turned off after this page was opened.
  }
  if (signal.aborted) return;
  if (!response?.ok) {
    showPanel('Not saved', 'Reload the page and try again.');
  } else if (response.reason === 'already_tracked') {
    showPanel('You already track this product', 'Click the KeenSense icon to see it.');
  } else if ('isPaused' in response && response.isPaused) {
    showPanel(savedTitle, 'Checks of this product are paused. Click the KeenSense icon to resume.');
  } else if (response.isBlocked) {
    showPanel(
      savedTitle,
      'Checks need your permission. Click the KeenSense icon to allow access to this shop.'
    );
  } else {
    showPanel(savedTitle, savedDetail);
  }
}

export function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = ''
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  el.className = className;
  return el;
}

function name(button: HTMLButtonElement, label: string) {
  button.title = label;
  button.setAttribute('aria-label', label);
}

/** `head` is the filled part, such as the head of an arrow. */
function iconButton(line: string, head = ''): HTMLButtonElement {
  const button = element('button', 'icon-button');
  button.type = 'button';
  const svg = svgElement('svg', { width: '18', height: '18', viewBox: '0 0 24 24' });
  svg.append(
    svgElement('path', { d: line, fill: 'none', stroke: 'currentColor', 'stroke-width': '2.4' }),
    svgElement('path', { d: head, fill: 'currentColor' })
  );
  button.append(svg);
  return button;
}

function svgElement(tag: string, attributes: Record<string, string>) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attributes)) el.setAttribute(key, value);
  return el;
}
