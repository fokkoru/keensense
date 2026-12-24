import { describe, it, expect } from 'vitest';
import { nativeSelectStrategy } from './native-select';
import { nativeRadioStrategy } from './native-radio';
import { ariaRadioStrategy } from './aria-radio';
import { ariaPressedStrategy } from './aria-pressed';
import { ariaListboxStrategy } from './aria-listbox';
import { dataSelectedStrategy } from './data-selected';
import { classBasedStrategy } from './class-based';
import type { VariantStrategyContext } from './types';

function makeDoc(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

function makeCtx(
  doc: Document,
  overrides: Partial<VariantStrategyContext> = {}
): VariantStrategyContext {
  return { doc, root: doc, ...overrides };
}

describe('nativeSelectStrategy', () => {
  it('emits available=true for in-stock select', () => {
    const doc = makeDoc(
      `<select aria-label="Size"><option>S</option><option selected>M</option></select>`
    );
    const sigs = nativeSelectStrategy.detect(makeCtx(doc));
    expect(sigs).toHaveLength(1);
    expect(sigs[0]).toMatchObject({ axis: 'size', value: 'M', available: true });
  });

  it('emits available=false when high-conf disabled', () => {
    const doc = makeDoc(
      `<select aria-label="Size" disabled><option>S</option><option selected>M</option></select>`
    );
    const sigs = nativeSelectStrategy.detect(makeCtx(doc));
    expect(sigs).toHaveLength(1);
    expect(sigs[0].available).toBe(false);
  });
});

it('nativeSelectStrategy leaves out the caption settings of a video player', () => {
  const root = makeDoc(`<div class="vjs-modal-dialog vjs-text-track-settings"><fieldset>
    <legend>Font Size</legend><select><option value="0.50">50%</option></select>
    </fieldset></div>`);
  expect(nativeSelectStrategy.detect(makeCtx(root))).toEqual([]);
});

describe('nativeRadioStrategy', () => {
  it('emits available=true for in-stock checked radio', () => {
    const doc = makeDoc(`
      <fieldset><legend>Size</legend>
        <input type="radio" name="size" value="9" checked id="r9">
        <label for="r9">9</label>
      </fieldset>`);
    const sigs = nativeRadioStrategy.detect(makeCtx(doc));
    expect(sigs).toHaveLength(1);
    expect(sigs[0]).toMatchObject({ axis: 'size', available: true });
  });

  it('emits available=false when checked radio is disabled', () => {
    const doc = makeDoc(`
      <fieldset><legend>Size</legend>
        <input type="radio" name="size" value="9" checked disabled id="r9">
        <label for="r9">9</label>
      </fieldset>`);
    const sigs = nativeRadioStrategy.detect(makeCtx(doc));
    expect(sigs).toHaveLength(1);
    expect(sigs[0].available).toBe(false);
  });

  it('skips unchecked radios', () => {
    const doc = makeDoc(`
      <fieldset><legend>Size</legend>
        <input type="radio" name="size" value="9">
      </fieldset>`);
    expect(nativeRadioStrategy.detect(makeCtx(doc))).toHaveLength(0);
  });
});

describe('ariaRadioStrategy', () => {
  it('emits available=true for selected aria-radio', () => {
    const doc = makeDoc(`
      <div role="radiogroup" aria-label="Color">
        <div role="radio" aria-checked="true" aria-label="Black"></div>
      </div>`);
    const sigs = ariaRadioStrategy.detect(makeCtx(doc));
    expect(sigs).toHaveLength(1);
    expect(sigs[0]).toMatchObject({ axis: 'color', value: 'Black', available: true });
  });

  it('emits available=false when aria-disabled', () => {
    const doc = makeDoc(`
      <div role="radiogroup" aria-label="Color">
        <div role="radio" aria-checked="true" aria-disabled="true" aria-label="Black"></div>
      </div>`);
    const sigs = ariaRadioStrategy.detect(makeCtx(doc));
    expect(sigs).toHaveLength(1);
    expect(sigs[0].available).toBe(false);
  });
});

describe('ariaPressedStrategy', () => {
  it('emits available=false for aria-disabled selected button', () => {
    const doc = makeDoc(`
      <div role="radiogroup" aria-label="Size">
        <button aria-pressed="true" aria-disabled="true" aria-label="M 9.5"></button>
      </div>`);
    const sigs = ariaPressedStrategy.detect(makeCtx(doc));
    expect(sigs).toHaveLength(1);
    expect(sigs[0]).toMatchObject({ axis: 'size', value: 'M 9.5', available: false });
  });

  it('emits available=true for in-stock selected button', () => {
    const doc = makeDoc(`
      <div role="radiogroup" aria-label="Size">
        <button aria-pressed="true" aria-label="M 9.5"></button>
      </div>`);
    const sigs = ariaPressedStrategy.detect(makeCtx(doc));
    expect(sigs).toHaveLength(1);
    expect(sigs[0].available).toBe(true);
  });
});

describe('ariaListboxStrategy', () => {
  it('emits available=false when option has line-through style', () => {
    const doc = makeDoc(`
      <div role="listbox" aria-label="Material">
        <div role="option" aria-selected="true" data-value="Wool" style="text-decoration: line-through">Wool</div>
      </div>`);
    const sigs = ariaListboxStrategy.detect(makeCtx(doc));
    expect(sigs).toHaveLength(1);
    expect(sigs[0]).toMatchObject({ axis: 'material', value: 'Wool', available: false });
  });

  it('emits available=true for normal selected option', () => {
    const doc = makeDoc(`
      <div role="listbox" aria-label="Material">
        <div role="option" aria-selected="true" data-value="Wool">Wool</div>
      </div>`);
    const sigs = ariaListboxStrategy.detect(makeCtx(doc));
    expect(sigs).toHaveLength(1);
    expect(sigs[0].available).toBe(true);
  });
});

describe('dataSelectedStrategy', () => {
  it('emits available=true for in-stock data-selected element', () => {
    const doc = makeDoc(`<div data-axis="finish" data-selected-value="Matte"></div>`);
    const sigs = dataSelectedStrategy.detect(makeCtx(doc));
    expect(sigs).toHaveLength(1);
    expect(sigs[0]).toMatchObject({ axis: 'finish', value: 'Matte', available: true });
  });

  it('emits available=false when aria-disabled', () => {
    const doc = makeDoc(
      `<div data-axis="finish" data-selected-value="Matte" aria-disabled="true"></div>`
    );
    const sigs = dataSelectedStrategy.detect(makeCtx(doc));
    expect(sigs).toHaveLength(1);
    expect(sigs[0].available).toBe(false);
  });
});

describe('classBasedStrategy', () => {
  it('canRun is gated on knownAxes and empty prior', () => {
    const doc = makeDoc(`<div></div>`);
    expect(classBasedStrategy.canRun!(makeCtx(doc), [])).toBe(false);
    expect(classBasedStrategy.canRun!(makeCtx(doc, { knownAxes: ['size'] }), [])).toBe(true);
    expect(
      classBasedStrategy.canRun!(makeCtx(doc, { knownAxes: ['size'] }), [
        {
          axis: 'color',
          value: 'Black',
          available: true,
          action: { type: 'click', selector: 'x' },
        },
      ])
    ).toBe(false);
  });

  it('skips elements matching the broad unavailable class regex', () => {
    const doc = makeDoc(`
      <div data-axis="size">
        <button class="size-btn">8</button>
        <button class="size-btn is-selected unavailable">9</button>
        <button class="size-btn">10</button>
      </div>`);
    const sigs = classBasedStrategy.detect(makeCtx(doc, { knownAxes: ['size'] }));
    expect(sigs).toHaveLength(0);
  });

  it('emits available=true for plain selected element', () => {
    const doc = makeDoc(`
      <div data-axis="size">
        <button class="size-btn">8</button>
        <button class="size-btn is-selected">9</button>
        <button class="size-btn">10</button>
      </div>`);
    const sigs = classBasedStrategy.detect(makeCtx(doc, { knownAxes: ['size'] }));
    expect(sigs).toHaveLength(1);
    expect(sigs[0]).toMatchObject({ axis: 'size', value: '9', available: true });
  });
});
