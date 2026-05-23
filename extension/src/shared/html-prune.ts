// IMPORTANT: This module uses DOMParser. Only import from offscreen.ts (Chrome)
// and background-document.ts (Firefox). NEVER import from service-worker.ts.

const REMOVE_TAGS = new Set([
  'script',
  'style',
  'noscript',
  'svg',
  'iframe',
  'nav',
  'footer',
  'header',
]);
const KEEP_ATTRS = new Set(['id', 'class', 'itemprop', 'content', 'href']);
const PRICE_PATTERN = /(?:\$|€|£|¥|₽|₹|₩|₺|₴|USD|EUR|GBP|JPY|RUB|INR|KRW|TRY|UAH|\d+[.,]\d{2})/i;
const PRICE_KEYWORDS = /\b(?:price|cost|sale|discount|sku|add.to.cart|buy|checkout)\b/i;

export function pruneHtml(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');

  // Remove unwanted elements
  for (const tag of REMOVE_TAGS) {
    for (const el of Array.from(doc.querySelectorAll(tag))) {
      el.remove();
    }
  }

  // Remove comments
  const walker = doc.createTreeWalker(doc.documentElement, NodeFilter.SHOW_COMMENT);
  const comments: Comment[] = [];
  while (walker.nextNode()) comments.push(walker.currentNode as Comment);
  for (const c of comments) c.remove();

  // Strip attributes
  stripAttributes(doc.documentElement);

  // Remove empty elements
  removeEmptyElements(doc.body);

  // Collapse single-child wrapper divs
  collapseSingleChildDivs(doc.body);

  let result = doc.body.innerHTML;

  // If too large, apply aggressive block-based filtering
  if (result.length > 20000) {
    result = filterPriceBlocks(result);
  }

  return result;
}

export function extractPriceNeighborhoods(doc: Document): string {
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      return PRICE_PATTERN.test(node.textContent ?? '')
        ? NodeFilter.FILTER_ACCEPT
        : NodeFilter.FILTER_REJECT;
    },
  });

  const fragments: string[] = [];
  const seen = new Set<Element>();

  while (walker.nextNode()) {
    let el = walker.currentNode.parentElement;
    if (!el) continue;

    // Walk up 4 ancestors
    for (let i = 0; i < 4 && el.parentElement && el.parentElement !== doc.body; i++) {
      el = el.parentElement;
    }

    if (seen.has(el)) continue;
    seen.add(el);

    const clone = el.cloneNode(true) as Element;
    stripAttributes(clone);
    fragments.push(clone.outerHTML);
  }

  return fragments.join('\n');
}

function stripAttributes(el: Element): void {
  for (const attr of Array.from(el.attributes)) {
    const name = attr.name.toLowerCase();
    if (KEEP_ATTRS.has(name) || name.startsWith('data-price') || name.startsWith('data-product')) {
      continue;
    }
    if (name === 'href' && el.tagName !== 'A') {
      el.removeAttribute(name);
    } else if (
      !KEEP_ATTRS.has(name) &&
      !name.startsWith('data-price') &&
      !name.startsWith('data-product')
    ) {
      el.removeAttribute(name);
    }
  }
  for (const child of Array.from(el.children)) {
    stripAttributes(child);
  }
}

function removeEmptyElements(el: Element): void {
  for (const child of Array.from(el.children)) {
    removeEmptyElements(child);
    if (!child.textContent?.trim() && child.children.length === 0) {
      child.remove();
    }
  }
}

function collapseSingleChildDivs(el: Element): void {
  for (const child of Array.from(el.children)) {
    collapseSingleChildDivs(child);
  }
  if (
    el.tagName === 'DIV' &&
    el.children.length === 1 &&
    !el.id &&
    !el.className &&
    el.parentElement
  ) {
    el.replaceWith(el.children[0]);
  }
}

function filterPriceBlocks(html: string): string {
  const words = html.split(/\s+/);
  const blockSize = 256;
  const blocks: string[] = [];

  for (let i = 0; i < words.length; i += blockSize) {
    const block = words.slice(i, i + blockSize).join(' ');
    if (PRICE_PATTERN.test(block) || PRICE_KEYWORDS.test(block)) {
      blocks.push(block);
    }
  }

  return blocks.join('\n\n');
}
