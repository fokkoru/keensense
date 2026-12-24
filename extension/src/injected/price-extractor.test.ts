import { beforeEach, expect, it, vi } from 'vitest';

const page = globalThis as Record<string, unknown>;

async function runIn(body: string, selector?: string) {
  document.body.innerHTML = body;
  page.__keensenseSelectorArg = selector;
  await import('./price-extractor');
  return page.__keensenseExtractionResult;
}

beforeEach(() => vi.resetModules());

it('reports the price at the selector with the options selected on the page', async () => {
  const size =
    '<select aria-label="Size"><option>S</option><option selected>M - Only 2 left</option></select>';
  expect(await runIn(`<main><b class="price">$90</b>${size}</main>`, '.price')).toMatchObject({
    price: '$90',
    extractionMethod: 'dom_selector',
    selectedAttributes: { size: 'M' },
  });
});

it('reports no options on a page without any', async () => {
  expect(await runIn('<b class="price">$90</b>', '.price')).toMatchObject({
    price: '$90',
    selectedAttributes: {},
  });
});
