import { describe, it, expect } from 'vitest';
import { detectGenericVariant } from './generic';
import type { VariantStrategy, VariantSignal } from './variant-strategies';

function makeDoc(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

describe('detectGenericVariant — DOM-broad detection', () => {
  it('reads native <select> outside a form (mec.ca-class)', () => {
    const doc = makeDoc(`
      <main>
        <h1>Jacket</h1>
        <span itemprop="price">104.96</span>
        <select aria-label="Size"><option>Small</option><option selected>Medium</option></select>
      </main>
    `);

    const r = detectGenericVariant(doc);

    expect(r.attributes).toEqual({ size: 'Medium' });
    expect(r.actions.find((a) => a.type === 'select')).toBeDefined();
  });

  it('reads aria-checked custom swatches', () => {
    const doc = makeDoc(`
      <main>
        <span itemprop="price">99</span>
        <div role="radiogroup" aria-label="Color">
          <div role="radio" aria-checked="false" aria-label="Black"></div>
          <div role="radio" aria-checked="true" aria-label="Navy"></div>
        </div>
      </main>
    `);

    const r = detectGenericVariant(doc);

    expect(r.attributes).toEqual({ color: 'Navy' });
  });

  it('reads aria-pressed toggle swatches', () => {
    const doc = makeDoc(`
      <main>
        <span itemprop="price">99</span>
        <div data-axis="size">
          <button aria-pressed="false" aria-label="S"></button>
          <button aria-pressed="true" aria-label="M"></button>
          <button aria-pressed="false" aria-label="L"></button>
        </div>
      </main>
    `);

    const r = detectGenericVariant(doc);

    expect(r.attributes).toEqual({ size: 'M' });
  });

  it('reads ARIA listbox / option[aria-selected]', () => {
    const doc = makeDoc(`
      <main>
        <span itemprop="price">99</span>
        <div role="listbox" aria-label="Material">
          <div role="option" aria-selected="false">Cotton</div>
          <div role="option" aria-selected="true">Wool</div>
        </div>
      </main>
    `);

    const r = detectGenericVariant(doc);

    expect(r.attributes).toEqual({ material: 'Wool' });
  });

  it('reads data-selected-value swatches', () => {
    const doc = makeDoc(`
      <main>
        <span itemprop="price">99</span>
        <div data-axis="finish" data-selected-value="Matte"></div>
      </main>
    `);

    const r = detectGenericVariant(doc);

    expect(r.attributes).toEqual({ finish: 'Matte' });
  });

  it('snaps inferred axis name to ctx.knownAxes (colour → color)', () => {
    const doc = makeDoc(`
      <main>
        <span itemprop="price">99</span>
        <select aria-label="Colour"><option selected>Navy</option></select>
      </main>
    `);

    const r = detectGenericVariant(doc, { knownAxes: ['color', 'size'] });

    expect(r.attributes).toEqual({ color: 'Navy' });
  });

  it('skips placeholder select options', () => {
    const doc = makeDoc(`
      <main>
        <span itemprop="price">99</span>
        <select aria-label="Size"><option selected>Choose size</option><option>M</option></select>
      </main>
    `);

    const r = detectGenericVariant(doc);

    expect(r.attributes).toEqual({});
    expect(r.actions).toEqual([]);
  });

  it('returns empty when no signals present (regression)', () => {
    const doc = makeDoc(`<main><span itemprop="price">99</span></main>`);

    const r = detectGenericVariant(doc);

    expect(r).toEqual({
      variantId: null,
      attributes: {},
      actions: [],
      selectedVariantAvailable: null,
    });
  });

  it('style-color real pattern: native radio with visually-hidden input + label[for] (label text wins)', () => {
    const doc = makeDoc(`
      <main>
        <h1>Tiempo Ligera Pro</h1>
        <span itemprop="price">185</span>
        <fieldset id="size-selector">
          <legend>Select Size</legend>
          <input class="visually-hidden" id="grid-selector-input-4" name="grid-selector-input" type="radio" value="4" aria-disabled="true">
          <label for="grid-selector-input-4">US M 4 / W 5.5</label>
          <input class="visually-hidden" id="grid-selector-input-9" name="grid-selector-input" type="radio" value="9" checked>
          <label for="grid-selector-input-9">US M 9.5 / W 11</label>
          <input class="visually-hidden" id="grid-selector-input-10" name="grid-selector-input" type="radio" value="10">
          <label for="grid-selector-input-10">US M 10 / W 11.5</label>
        </fieldset>
      </main>
    `);

    const r = detectGenericVariant(doc);

    expect(r.attributes).toEqual({ size: 'US M 9.5 / W 11' });
  });

  it('SportChek real pattern: aria-labelledby resolution on radiogroup', () => {
    const doc = makeDoc(`
      <main>
        <span itemprop="price">99</span>
        <span id="variant-type-label-COLOUR">Primary Colour</span>
        <ul role="radiogroup" aria-labelledby="variant-type-label-COLOUR">
          <li><div role="radio" aria-checked="true" aria-label="BLACK/ICE BLUE"></div></li>
          <li><div role="radio" aria-checked="false" aria-label="WHITE/RED"></div></li>
        </ul>
      </main>
    `);

    const r = detectGenericVariant(doc);

    expect(r.attributes).toEqual({ color: 'BLACK/ICE BLUE' });
  });

  it('style-color-class: aria-pressed selected size with OOS siblings — captures selected, ignores OOS', () => {
    const doc = makeDoc(`
      <main>
        <h1>Tiempo Ligera Pro</h1>
        <span itemprop="price">185</span>
        <div role="radiogroup" aria-label="Size">
          <button aria-pressed="false" aria-disabled="true" aria-label="US M 4 / W 5.5">US M 4 / W 5.5</button>
          <button aria-pressed="false" aria-disabled="true" aria-label="US M 5 / W 6.5">US M 5 / W 6.5</button>
          <button aria-pressed="false" aria-label="US M 9 / W 10.5">US M 9 / W 10.5</button>
          <button aria-pressed="true" aria-label="US M 9.5 / W 11">US M 9.5 / W 11</button>
          <button aria-pressed="false" aria-label="US M 10 / W 11.5">US M 10 / W 11.5</button>
        </div>
      </main>
    `);

    const r = detectGenericVariant(doc);

    expect(r.attributes).toEqual({ size: 'US M 9.5 / W 11' });
    expect(r.actions[0].type).toBe('click');
  });

  it('aria-pressed selected element with aria-disabled is captured with selectedVariantAvailable=false', () => {
    const doc = makeDoc(`
      <main>
        <span itemprop="price">99</span>
        <div role="radiogroup" aria-label="Size">
          <button aria-pressed="true" aria-disabled="true" aria-label="OOS-VALUE"></button>
          <button aria-pressed="false" aria-label="Available"></button>
        </div>
      </main>
    `);

    const r = detectGenericVariant(doc);

    expect(r.attributes).toEqual({ size: 'OOS-VALUE' });
    expect(r.selectedVariantAvailable).toBe(false);
  });

  it('class-based fallback: only fires with knownAxes hint, skips disabled siblings', () => {
    const doc = makeDoc(`
      <main>
        <span itemprop="price">99</span>
        <div data-axis="size">
          <button class="size-btn">8</button>
          <button class="size-btn is-selected">9</button>
          <button class="size-btn">10</button>
          <button class="size-btn is-disabled">11</button>
        </div>
      </main>
    `);

    expect(detectGenericVariant(doc).attributes).toEqual({});

    const withCtx = detectGenericVariant(doc, { knownAxes: ['size'] });
    expect(withCtx.attributes).toEqual({ size: '9' });
  });

  it('cross-references DOM signals against JSON-LD variesBy when supplied (mec.ca scenario)', () => {
    const doc = makeDoc(`
      <main>
        <h1>Rain Jacket</h1>
        <span itemprop="price">104.96</span>
        <select aria-label="Size"><option selected>Medium</option></select>
        <div role="radiogroup" aria-label="Colour">
          <div role="radio" aria-checked="true" aria-label="Deep Navy/Arctic Moss"></div>
        </div>
      </main>
    `);

    const r = detectGenericVariant(doc, { knownAxes: ['color', 'size'] });

    expect(r.attributes).toEqual({ color: 'Deep Navy/Arctic Moss', size: 'Medium' });
    expect(r.actions.length).toBeGreaterThanOrEqual(2);
  });

  it('extracts value after colon in aria-label (e.g. "Primary Colour: BLACK")', () => {
    const doc = makeDoc(`
      <main>
        <span itemprop="price">99</span>
        <span id="lbl">Colour</span>
        <div role="radiogroup" aria-labelledby="lbl">
          <div role="radio" aria-checked="true" aria-label="Primary Colour: BLACK/ICE BLUE"></div>
        </div>
      </main>
    `);

    const r = detectGenericVariant(doc);

    expect(r.attributes).toEqual({ color: 'BLACK/ICE BLUE' });
  });
});

describe('detectGenericVariant — merge driver', () => {
  it('reports selectedVariantAvailable=true when all signals are available', () => {
    const doc = makeDoc(`
      <main>
        <span itemprop="price">99</span>
        <select aria-label="Size"><option selected>M</option></select>
      </main>
    `);

    const r = detectGenericVariant(doc);

    expect(r.selectedVariantAvailable).toBe(true);
  });

  it('reports selectedVariantAvailable=false when any signal is OOS', () => {
    const doc = makeDoc(`
      <main>
        <span itemprop="price">99</span>
        <div role="radiogroup" aria-label="Size">
          <button aria-pressed="true" aria-disabled="true" aria-label="M"></button>
        </div>
      </main>
    `);

    const r = detectGenericVariant(doc);

    expect(r.attributes).toEqual({ size: 'M' });
    expect(r.selectedVariantAvailable).toBe(false);
  });

  it('reports selectedVariantAvailable=null when no signals were detected', () => {
    const doc = makeDoc(`<main><span itemprop="price">99</span></main>`);

    const r = detectGenericVariant(doc);

    expect(r.selectedVariantAvailable).toBeNull();
  });

  it('first-axis-wins when two strategies emit same axis with different values', () => {
    const doc = makeDoc(`
      <main>
        <span itemprop="price">99</span>
        <select aria-label="Size"><option selected>Medium</option></select>
        <div role="radiogroup" aria-label="Size">
          <div role="radio" aria-checked="true" aria-label="Large"></div>
        </div>
      </main>
    `);

    const r = detectGenericVariant(doc);

    expect(r.attributes).toEqual({ size: 'Medium' });
  });

  it('enriches existing.available when first emits null and second emits false for same axis+value', () => {
    const doc = makeDoc(`<main><span itemprop="price">99</span></main>`);
    const sig = (available: boolean | null): VariantSignal => ({
      axis: 'size',
      value: 'M',
      available,
      action: { type: 'click', selector: '[data-size="M"]' },
    });
    const firstStrategy: VariantStrategy = {
      name: 'aria_radio',
      detect: () => [sig(null)],
    };
    const secondStrategy: VariantStrategy = {
      name: 'data_selected',
      detect: () => [sig(false)],
    };

    const r = detectGenericVariant(doc, undefined, [firstStrategy, secondStrategy]);

    expect(r.attributes).toEqual({ size: 'M' });
    expect(r.selectedVariantAvailable).toBe(false);
  });

  it('does not enrich availability when same axis but different value', () => {
    const doc = makeDoc(`<main><span itemprop="price">99</span></main>`);
    const firstStrategy: VariantStrategy = {
      name: 'aria_radio',
      detect: () => [
        {
          axis: 'size',
          value: 'M',
          available: null,
          action: { type: 'click', selector: '[data-size="M"]' },
        },
      ],
    };
    const secondStrategy: VariantStrategy = {
      name: 'data_selected',
      detect: () => [
        {
          axis: 'size',
          value: 'L',
          available: false,
          action: { type: 'click', selector: '[data-size="L"]' },
        },
      ],
    };

    const r = detectGenericVariant(doc, undefined, [firstStrategy, secondStrategy]);

    expect(r.attributes).toEqual({ size: 'M' });
    expect(r.selectedVariantAvailable).toBeNull();
  });
});

describe('detectGenericVariant — stock note in a label', () => {
  const inSelect = (label: string) =>
    `<select aria-label="Size"><option selected value="v">${label}</option></select>`;
  const inRadio = (label: string) =>
    `<fieldset><legend>Size</legend><input type="radio" id="r" name="size" checked>
     <label for="r">${label}</label></fieldset>`;
  const inButton = (label: string) =>
    `<div data-axis="size"><button aria-pressed="true" aria-label="${label}"></button></div>`;

  it.each([
    ['a select', inSelect],
    ['a radio button', inRadio],
    ['a button', inButton],
  ])('leaves the note out of the value of %s', (_element, html) => {
    const read = (label: string) => detectGenericVariant(makeDoc(html(label)));
    expect(read('M - Sold out')).toMatchObject({
      attributes: { size: 'M' },
      selectedVariantAvailable: false,
    });
    const lowStock = read('M - Only 2 left');
    expect(lowStock.attributes).toEqual({ size: 'M' });
    expect(lowStock.selectedVariantAvailable).not.toBe(false);
  });

  it('still selects the option by its own value', () => {
    const { actions } = detectGenericVariant(makeDoc(inSelect('M - Sold out')));
    expect(actions[0]).toMatchObject({ type: 'select', value: 'v' });
  });
});
