export function generateSelector(el: Element): string {
  // Priority 1: id
  if (el.id) {
    return `#${CSS.escape(el.id)}`;
  }

  // Priority 2: data-* attributes (often stable)
  for (const attr of el.attributes) {
    if (attr.name.startsWith('data-') && attr.value) {
      return `[${attr.name}="${CSS.escape(attr.value)}"]`;
    }
  }

  // Priority 3: itemprop (semantic, stable on product pages)
  const itemprop = el.getAttribute('itemprop');
  if (itemprop) {
    return `[itemprop="${CSS.escape(itemprop)}"]`;
  }

  // Priority 4: meaningful class combination + tag
  const classes = Array.from(el.classList).filter(
    (c) => !c.match(/^[a-z]{1,2}\d+/) // skip generated class names like "a1b2"
  );
  if (classes.length > 0) {
    const selector = `${el.tagName.toLowerCase()}.${classes.map((c) => CSS.escape(c)).join('.')}`;
    if (document.querySelectorAll(selector).length === 1) {
      return selector;
    }
  }

  // Priority 5: nth-of-type path
  const path: string[] = [];
  let current: Element | null = el;
  while (current && current !== document.documentElement) {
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
