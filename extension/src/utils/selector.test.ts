import { expect, it } from 'vitest';
import { generateSelector } from './selector';

function selectorOf(html: string, target: string): string {
  document.body.innerHTML = html;
  const el = document.querySelector(target)!;
  const selector = generateSelector(el);
  expect([...document.querySelectorAll(selector)]).toEqual([el]);
  return selector;
}

it.each([
  ['an ID', '<b id="price">$5</b>', '#price'],
  ['a data attribute', '<b data-testid="price">$5</b>', '[data-testid="price"]'],
  ['an itemprop', '<b itemprop="price">$5</b>', '[itemprop="price"]'],
  ['the classes', '<b class="price now">$5</b>', 'b.price.now'],
])('names the element by %s', (_, html, selector) => {
  expect(selectorOf(html, 'b')).toBe(selector);
});

it.each([
  ['data attribute', '<s data-currency="USD">$29.99</s><b data-currency="USD">$19.99</b>'],
  ['itemprop', '<s itemprop="price">$29.99</s><b itemprop="price">$19.99</b>'],
  ['ID', '<s id="price">$29.99</s><b id="price">$19.99</b>'],
])('does not use the %s of another element', (_, html) => {
  selectorOf(html, 'b');
});

it.each(['49.99', '4999', '49.990000', '{"amount":49.99}'])(
  'does not use the price %s, which will change',
  (value) => {
    const html = `<b data-price='${value}' data-testid="price">$49.99</b>`;
    expect(selectorOf(html, 'b')).toBe('[data-testid="price"]');
  }
);

it.each(['sold-out', 'out_of_stock'])('does not use the stock %s, which will change', (value) => {
  const html = `<b data-status="${value}" data-testid="stock">Sold out</b>`;
  expect(selectorOf(html, 'b')).toBe('[data-testid="stock"]');
  expect(selectorOf(`<b class="badge ${value}">Sold out</b>`, 'b')).toBe('b.badge');
});
