import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetMockChrome } from '../test-setup';
import { formatPrice, observedAmount } from '../shared/price';
import { closeEarlierRun, close } from './panel';
import * as gather from './gather-observation';
import { startPicker } from './element-picker';
import { getShadowHost } from './shadow-host';

let sendMessage: ReturnType<typeof vi.fn>;

const panelText = () => getShadowHost()?.shadowRoot?.querySelector('.panel-text')?.textContent;
const readout = () => getShadowHost()?.shadowRoot?.querySelector('.readout');
const button = (label: string) =>
  [...getShadowHost()!.shadowRoot!.querySelectorAll('button')].find((b) => b.textContent === label);

function pointAt(id: string) {
  const target = document.getElementById(id)!;
  target.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
  return target;
}

/** Returns whether the page would still have got the click. */
function click(id: string): boolean {
  return pointAt(id).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
}

beforeEach(() => {
  resetMockChrome();
  sendMessage = vi.fn(async () => ({ ok: true, reason: 'created' }));
  Object.assign(chrome.runtime, { sendMessage });
  document.body.innerHTML = `
    <span id="price">€1,249.00</span><span id="text">Free delivery</span>
    <span id="sold">Out of stock</span>`;
});

afterEach(() => {
  close();
  vi.restoreAllMocks();
});

describe('startPicker', () => {
  it('shows what it reads and saves what is clicked, once', async () => {
    startPicker();
    expect(click('price')).toBe(false);
    await vi.waitFor(() => expect(panelText()).toContain('Tracking at €1,249.00'));
    const [{ type, observation }] = sendMessage.mock.calls[0];
    expect(type).toBe('ELEMENT_SELECTED');
    expect(observation.price).toMatchObject({ text: '€1,249.00', currency: 'EUR' });
    expect(click('price')).toBe(true);
    expect(sendMessage).toHaveBeenCalledTimes(1);
  });

  it.each(['dollars', 'cents'])('takes the whole price when its %s are clicked', async (part) => {
    // Some shops hide the point.
    document.body.innerHTML = `<p>4 left <span id="all"><span>$</span><span id="dollars">379<span
      style="display: none">.</span></span><span id="cents">99</span></span></p>`;
    Object.defineProperty(document.getElementById('all'), 'innerText', { value: '$37999' });
    startPicker();
    pointAt(part);
    expect(readout()?.textContent).toBe('$379.99');
    click(part);
    await vi.waitFor(() => expect(panelText()).toContain('Tracking at $379.99'));
    const { price } = sendMessage.mock.calls[0][0].observation;
    expect(price).toMatchObject({ text: '$379.99', selector: '#all' });
  });

  it('does not join a number with the price next to it', () => {
    document.body.innerHTML = '<p><span id="old">499</span> <span>$379.99</span></p>';
    startPicker();
    pointAt('old');
    expect(readout()?.textContent).toBe('499.00');
  });

  it('names the option that the page shows, which may not be the one the user meant', async () => {
    vi.spyOn(gather, 'gatherProductObservation').mockResolvedValue({
      price: { text: '€1,249.00', currency: 'EUR' },
      variant: { attributes: { color: 'Black', size: 'L' } },
    } as never);
    startPicker();
    click('price');
    await vi.waitFor(() => expect(panelText()).toContain('Tracking Black, L at €1,249.00'));
  });

  it('finds the prices with the arrow keys and saves with Enter', async () => {
    document.body.insertAdjacentHTML(
      'beforeend',
      '<p>4.5 stars</p><div id="split"><span>$</span><span>19.99</span></div>'
    );
    Element.prototype.scrollIntoView = () => {};
    vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([{}] as never);
    const press = (key: string) =>
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    startPicker();
    const read = ['ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowUp'].map((key) => {
      press(key);
      return readout()?.textContent;
    });
    expect(read).toEqual(['€1,249.00', '$19.99', '€1,249.00', '$19.99']);
    press('Enter');
    await vi.waitFor(() => expect(panelText()).toContain('Tracking at $19.99'));
  });

  it('finds with the keys, shows and saves a price with a currency code', async () => {
    document.body.innerHTML = '<p>4.5 stars</p><span>CHF 49.90</span>';
    Element.prototype.scrollIntoView = () => {};
    vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([{}] as never);
    const press = (key: string) =>
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    startPicker();
    press('ArrowDown');
    expect(readout()?.textContent).toBe(formatPrice(49.9, 'CHF'));
    press('Enter');
    await vi.waitFor(() => expect(panelText()).toContain('Tracking at'));
    expect(sendMessage.mock.calls[0][0].observation.price.currency).toBe('CHF');
  });

  it('shows and confirms the amount that it saves, in the currency of the page', async () => {
    const variant = { id: 1, option1: 'M', price: 125, available: true };
    const product = { currency: 'KWD', options: ['Size'], variants: [variant] };
    document.body.innerHTML = `<script src="https://cdn.shopify.com/s/files/theme.js"></script>
      <fieldset><legend>Size</legend><input type="radio" name="Size-1" value="M" checked></fieldset>
      <script type="application/json">${JSON.stringify({ product })}</script>
      <span id="price">1.250</span>`;
    startPicker();
    const over = () =>
      document
        .getElementById('price')!
        .dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    await vi.waitFor(() => {
      over();
      expect(readout()?.textContent).toBe(formatPrice(1.25, 'KWD'));
    });
    click('price');
    await vi.waitFor(() => expect(panelText()).toContain('Tracking M at'));
    const { observation } = sendMessage.mock.calls[0][0];
    expect(observedAmount(observation)).toBe(1.25);
    expect(panelText()).toContain(`Tracking M at ${formatPrice(1.25, 'KWD')}`);
  });

  it('follows the mouse again as soon as it moves', () => {
    Element.prototype.scrollIntoView = () => {};
    vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([{}] as never);
    startPicker();
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(readout()?.textContent).toBe('€1,249.00');
    const move = new MouseEvent('mousemove', { bubbles: true });
    Object.defineProperty(move, 'movementX', { value: 5 });
    document.getElementById('text')!.dispatchEvent(move);
    expect(readout()?.textContent).toBe('No price here');
  });

  it('says when the keys find no price, and lets the page scroll', () => {
    document.getElementById('price')!.remove();
    startPicker();
    const press = new KeyboardEvent('keydown', {
      key: 'ArrowDown',
      bubbles: true,
      cancelable: true,
    });
    expect(document.body.dispatchEvent(press)).toBe(true);
    expect(panelText()).toContain('no price on this page');
  });

  it('says that the checks of a paused product stay off', async () => {
    sendMessage.mockResolvedValue({ ok: true, reason: 'updated', isPaused: true });
    startPicker();
    click('price');
    await vi.waitFor(() => expect(panelText()).toContain('are paused'));
  });

  it.each(['created', 'updated'])(
    'says that the browser blocks the checks (%s)',
    async (reason) => {
      sendMessage.mockResolvedValue({ ok: true, reason, isPaused: false, isBlocked: true });
      startPicker();
      click('price');
      await vi.waitFor(() => expect(panelText()).toContain('Tracking at €1,249.00'));
      expect(panelText()).toContain(
        'Checks need your permission. Click the KeenSense icon to allow access to this shop.'
      );
    }
  );

  it('goes on after a click on something without a price', () => {
    startPicker();
    click('text');
    expect(readout()?.textContent).toBe('No price here');
    expect(panelText()).toContain('There is no price in what you clicked');
    expect(click('text')).toBe(false);
  });

  it('offers to track the stock when a stock text is clicked', async () => {
    startPicker();
    click('sold');
    button('Track the stock')!.click();
    await vi.waitFor(() => expect(panelText()).toContain('Tracking the stock'));
    expect(sendMessage.mock.calls[0][0]).toMatchObject({
      type: 'TRACK_AVAILABILITY',
      observation: { availability: { classified: 'out_of_stock' } },
    });
  });

  it('says so when nothing was saved', async () => {
    sendMessage.mockRejectedValue(new Error('Extension context invalidated.'));
    startPicker();
    click('price');
    await vi.waitFor(() => expect(panelText()).toContain('Not saved'));
  });

  describe.each([
    ['a price', () => click('price')],
    [
      'the stock',
      () => {
        click('sold');
        button('Track the stock')!.click();
      },
    ],
  ])('while %s is being saved', (_, choose) => {
    it.each([
      ['Esc', () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))],
      ['the next run of the script', closeEarlierRun],
    ])('%s closes the panel for good', async (_, end) => {
      for (const isSent of [false, true]) {
        sendMessage.mockClear();
        let answer = (_: unknown) => {};
        sendMessage.mockReturnValue(new Promise((resolve) => (answer = resolve)));
        startPicker();
        choose();
        if (isSent) await vi.waitFor(() => expect(sendMessage).toHaveBeenCalled());
        end();
        await vi.waitFor(() => expect(sendMessage).toHaveBeenCalled());
        answer({ ok: true, reason: 'created' });
        await new Promise((resolve) => setTimeout(resolve));
        expect(getShadowHost()).toBeNull();
      }
    });
  });

  it.each([
    ['Esc', () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))],
    ['the next run of the script', closeEarlierRun],
  ])('ends with %s and leaves the page alone', (_, end) => {
    startPicker();
    end();
    expect(getShadowHost()).toBeNull();
    expect(click('price')).toBe(true);
    expect(sendMessage).not.toHaveBeenCalled();
  });
});
