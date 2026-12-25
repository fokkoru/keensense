import { classifyText } from '../shared/availability';

const digitsOf = (text: string) => text.replace(/\D/g, '');

/** Whether an attribute repeats the price or tells the stock, so that it changes together with them. */
function isState(value: string, text: string): boolean {
  const [inValue, inText] = [digitsOf(value), digitsOf(text)];
  const isPrice = !!inValue && !!inText && (inText.includes(inValue) || inValue.includes(inText));
  return isPrice || classifyText(value) !== 'unknown';
}

/** A selector that finds this element and no other one. */
export function generateSelector(el: Element): string {
  const text = el.textContent;
  const attributes = [...el.attributes].filter(
    ({ name, value }) => name.startsWith('data-') && value && !isState(value, text)
  );
  const itemprop = el.getAttribute('itemprop');
  const classes = [...el.classList].filter(
    (c) => !c.match(/^[a-z]{1,2}\d+/) && !isState(c, text) // skip generated class names like "a1b2"
  );
  // The most stable ones first
  const candidates = [
    ...(el.id ? [`#${CSS.escape(el.id)}`] : []),
    ...attributes.map(({ name, value }) => `[${name}="${CSS.escape(value)}"]`),
    ...(itemprop ? [`[itemprop="${CSS.escape(itemprop)}"]`] : []),
    ...(classes.length > 0
      ? [`${el.tagName.toLowerCase()}.${classes.map((c) => CSS.escape(c)).join('.')}`]
      : []),
  ];
  const unique = candidates.find((s) => el.ownerDocument.querySelectorAll(s).length === 1);
  return unique ?? pathTo(el);
}

function pathTo(el: Element): string {
  const path: string[] = [];
  let current: Element | null = el;
  while (current && current !== el.ownerDocument.documentElement) {
    const tag = current.tagName;
    let segment = tag.toLowerCase();
    const parent: Element | null = current.parentElement;
    if (parent) {
      const siblings = Array.from(parent.children).filter((c: Element) => c.tagName === tag);
      if (siblings.length > 1) {
        const index = siblings.indexOf(current) + 1;
        segment += `:nth-of-type(${index})`;
      }
    }
    path.unshift(segment);
    current = parent;
  }
  return path.join(' > ');
}
