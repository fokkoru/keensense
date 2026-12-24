import { isStatedUnavailable } from '../domain/predicates';
import { classifyText } from '../shared/availability';
import { MSG } from '../shared/messages';
import { formatPrice, inferIsoCurrency, observedAmount, parsePrice } from '../shared/price';
import { variantLabel } from '../ui/product-text';
import { generateSelector } from '../utils/selector';
import { gatherProductObservation } from './gather-observation';
import { extractPriceText, getPageMeta } from './page-extraction';
import { element, openSession, save, showPanel } from './panel';
import { getHost, getShadowHost } from './shadow-host';
import { offerStock } from './stock-offer';

const HINT = 'Point at it, or use the up and down keys and Enter. Esc cancels.';

export function startPicker() {
  showPanel('Click the price on the page', HINT);

  const highlight = element('div', 'highlight');
  const readout = element('div', 'readout');
  readout.setAttribute('role', 'status');
  highlight.hidden = readout.hidden = true;
  getHost().append(highlight, readout);

  const picking = new AbortController();
  const session = openSession();
  // AbortSignal.any needs Safari 17.4.
  session.addEventListener('abort', () => picking.abort());
  const isOwn = (e: Event) => getShadowHost()?.contains(e.target as Element);

  // The shop's data may name a currency that the text does not, and some have three decimals.
  let pageCurrency: string | null = null;
  void gatherProductObservation(document, location.href).then(({ price }) => {
    pageCurrency = price.currency;
  });
  const priceIn = (text: string) =>
    priceText(text, pageCurrency ?? inferIsoCurrency(text, document));

  function hide() {
    highlight.hidden = readout.hidden = true;
  }

  function show(target: Element) {
    const { el, text } = priceAt(target);
    const { top, left, width, height } = el.getBoundingClientRect();
    highlight.hidden = readout.hidden = false;
    Object.assign(highlight.style, {
      top: `${top - 4}px`,
      left: `${left - 4}px`,
      width: `${width + 8}px`,
      height: `${height + 8}px`,
    });

    const price = priceIn(text);
    readout.classList.toggle('is-price', price !== null);
    readout.textContent = price ?? 'No price here';
    const above = top - readout.offsetHeight - 8;
    readout.style.top = `${above < 0 ? top + height + 8 : above}px`;
    readout.style.left = `${Math.max(0, left)}px`;
  }

  // Scrolling to a price moves the page under a resting pointer, which is not pointing at anything.
  let byKey: Element | undefined;
  function onMouseMove(e: MouseEvent) {
    if (!byKey || (!e.movementX && !e.movementY)) return;
    byKey = undefined;
    onMouseOver(e);
  }
  function onMouseOver(e: Event) {
    if (byKey) return;
    if (isOwn(e)) hide();
    else show(e.target as Element);
  }
  function onScroll() {
    if (byKey) show(byKey);
    else hide();
  }

  function onKeyDown(e: KeyboardEvent) {
    if (isOwn(e)) return;
    if (e.key === 'Enter' && byKey) {
      stopEvent(e);
      void pick(byKey);
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const prices = pricesOnPage();
    if (prices.length === 0) {
      showPanel('The keys find no price on this page', 'Point at it instead. Esc cancels.');
      return;
    }
    stopEvent(e);
    const at = byKey ? prices.indexOf(byKey) : -1;
    const next = e.key === 'ArrowDown' ? at + 1 : Math.max(at, 0) - 1;
    byKey = prices.at(next % prices.length)!;
    byKey.scrollIntoView({ block: 'center', behavior: 'instant' });
    show(byKey);
  }

  function onClick(e: Event) {
    if (isOwn(e)) return;
    stopEvent(e);
    void pick(e.target as Element);
  }

  async function pick(target: Element) {
    const { el, text } = priceAt(target);
    const selector = generateSelector(el);
    if (priceIn(text) === null) {
      const status = classifyText(text);
      if (!isStatedUnavailable(status)) {
        showPanel('There is no price in what you clicked', HINT);
        return;
      }
      stop();
      offerStock(status, selector);
      return;
    }

    stop();
    const observation = await gatherProductObservation(document, location.href, {
      title: getPageMeta().title,
      priceText: text,
      method: 'dom_selector',
      selector,
      priceElement: el,
    });
    // The page may show another option than the one whose price the user meant to pick again.
    const option = variantLabel({ variantAttributes: observation.variant.attributes });
    await save(
      MSG.ELEMENT_SELECTED,
      observation,
      `Tracking ${option && `${option} `}at ${priceText(text, observation.price.currency)}`,
      observation.variant.selectedAvailable === false
        ? 'The option you chose is out of stock now.'
        : 'Click the KeenSense icon to set a target price or choose a list.',
      session
    );
  }

  function stop() {
    picking.abort();
    highlight.remove();
    readout.remove();
  }

  const options = { signal: picking.signal, capture: true };
  document.addEventListener('mouseover', onMouseOver, options);
  document.addEventListener('mousemove', onMouseMove, options);
  document.addEventListener('keydown', onKeyDown, options);
  document.addEventListener('scroll', onScroll, options);
  document.addEventListener('click', onClick, options);
}

/**
 * What the user means by pointing at `target`. Shops put the cents in an element of their own, and
 * may hide the point before them, which `innerText` then leaves out.
 */
function priceAt(target: Element): { el: Element; text: string } {
  for (let el: Element | null = target; el; el = el.parentElement) {
    const text = el.textContent.trim();
    if (!/^\D*\d[\d.,]*\D*$/.test(text)) break;
    if (/\d[.,]\d{2}(?!\d)/.test(text) && inferIsoCurrency(text, document)) return { el, text };
  }
  return { el: target, text: extractPriceText(target) };
}

/** The amount as tracking would save it. */
function priceText(text: string, currency: string | null): string | null {
  const amount = observedAmount({ price: { text, currency } });
  return amount === null ? null : formatPrice(amount, currency ?? '');
}

function stopEvent(e: Event) {
  e.preventDefault();
  e.stopImmediatePropagation();
}

/** The smallest visible elements that hold an amount with its currency. */
function pricesOnPage(): Element[] {
  const seen = new Set<Element>();
  const found: Element[] = [];
  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) {
    if (!/\d/.test(texts.currentNode.nodeValue!)) continue;
    let el = texts.currentNode.parentElement;
    for (; el && !seen.has(el); el = el.parentElement) {
      seen.add(el);
      const text = el.textContent;
      if (parsePrice(text) !== null && inferIsoCurrency(text, document)) {
        found.push(el);
        break;
      }
    }
  }
  const around = new Set<Element>();
  for (const { parentElement } of found) {
    for (let el = parentElement; el && !around.has(el); el = el.parentElement) around.add(el);
  }
  return found.filter((el) => el.getClientRects().length > 0 && !around.has(el));
}
