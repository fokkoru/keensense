import type { ExtractionRecipe, FieldRecipe, Step } from './types';
import { parsePrice, extractCurrency } from './price';

export interface RecipeResult {
  currentPrice: number | null;
  currency: string | null;
  listPrice: number | null;
  discountPercent: number | null;
  sku: string | null;
  title: string | null;
  availability: string | null;
}

// Executes an extraction recipe against a parsed Document. The recipe is
// declarative configuration data composed of a fixed, closed set of operations
// (see `Step` in ./types). No code, eval, or network is involved — only DOM
// traversal and string transforms.
export function executeRecipe(doc: Document, recipe: ExtractionRecipe): RecipeResult {
  function extractField(fieldRecipe: FieldRecipe | undefined, fieldName: string): unknown {
    if (!fieldRecipe) return null;
    try {
      return runPipeline(doc, fieldRecipe.steps);
    } catch {
      if (!fieldRecipe.optional) {
        throw new Error(`Required field "${fieldName}" extraction failed`);
      }
      return null;
    }
  }

  const rawPrice = extractField(recipe.fields.currentPrice, 'currentPrice');
  const rawCurrency = extractField(recipe.fields.currency, 'currency');
  const rawListPrice = extractField(recipe.fields.listPrice, 'listPrice');
  const rawDiscount = extractField(recipe.fields.discountPercent, 'discountPercent');
  const rawSku = extractField(recipe.fields.sku, 'sku');
  const rawTitle = extractField(recipe.fields.title, 'title');
  const rawAvailability = extractField(recipe.fields.availability, 'availability');

  return {
    currentPrice: typeof rawPrice === 'number' ? rawPrice : null,
    currency: typeof rawCurrency === 'string' ? rawCurrency : null,
    listPrice: typeof rawListPrice === 'number' ? rawListPrice : null,
    discountPercent: typeof rawDiscount === 'number' ? rawDiscount : null,
    sku: typeof rawSku === 'string' ? rawSku : null,
    title: typeof rawTitle === 'string' ? rawTitle : null,
    availability: typeof rawAvailability === 'string' ? rawAvailability : null,
  };
}

function runPipeline(doc: Document, steps: Step[]): unknown {
  let ctx: unknown = doc;

  for (const step of steps) {
    if (ctx === null || ctx === undefined) throw new Error('Pipeline context is null');

    switch (step.op) {
      case 'select': {
        let el = (ctx as Document | Element).querySelector(step.css);
        if (!el && step.fallback) {
          const root = 'documentElement' in (ctx as object) ? (ctx as Document) : doc;
          for (const fb of step.fallback) {
            el = root.querySelector(fb);
            if (el) break;
          }
        }
        if (!el) throw new Error(`select: "${step.css}" not found`);
        ctx = el;
        break;
      }

      case 'selectAll': {
        const root = ctx as Document | Element;
        ctx = Array.from(root.querySelectorAll(step.css));
        if ((ctx as Element[]).length === 0) throw new Error(`selectAll: "${step.css}" empty`);
        break;
      }

      case 'filterText': {
        if (!Array.isArray(ctx)) throw new Error('filterText requires array context');
        ctx = (ctx as Element[]).filter((el) => el.textContent?.includes(step.includes));
        if ((ctx as Element[]).length === 0)
          throw new Error(`filterText: no match for "${step.includes}"`);
        break;
      }

      case 'readText':
        ctx = (ctx as Element).textContent?.trim() ?? '';
        break;

      case 'readAttr':
        ctx = (ctx as Element).getAttribute(step.name) ?? '';
        break;

      case 'readData':
        ctx = (ctx as HTMLElement).dataset?.[step.name] ?? '';
        break;

      case 'readScriptJson': {
        const el = ctx as Element;
        const jsonText = el.textContent?.trim();
        if (!jsonText) throw new Error('readScriptJson: expected script element with JSON content');
        let parsed: unknown;
        try {
          parsed = JSON.parse(jsonText);
        } catch (e) {
          throw new Error(
            `readScriptJson: invalid JSON — ${e instanceof Error ? e.message : String(e)}`,
            { cause: e }
          );
        }
        const segments = step.path.split('.');
        let current: unknown = parsed;
        for (const segment of segments) {
          if (current === null || current === undefined) {
            throw new Error(`readScriptJson: null at path segment "${segment}"`);
          }
          if (Array.isArray(current) && /^\d+$/.test(segment)) {
            const idx = parseInt(segment, 10);
            if (idx < 0 || idx >= current.length) {
              throw new Error(
                `readScriptJson: index ${idx} out of bounds (length ${current.length})`
              );
            }
            current = current[idx];
          } else if (typeof current === 'object') {
            current = (current as Record<string, unknown>)[segment];
          } else {
            throw new Error(`readScriptJson: cannot traverse "${segment}" on ${typeof current}`);
          }
        }
        if (current === undefined) {
          throw new Error(`readScriptJson: path "${step.path}" not found`);
        }
        ctx = current;
        break;
      }

      case 'trim':
        ctx = String(ctx).trim();
        break;

      case 'replace':
        ctx = String(ctx).split(step.search).join(step.with);
        break;

      case 'extractNumber':
        ctx = parsePrice(String(ctx));
        if (ctx === null) throw new Error('extractNumber: could not parse');
        break;

      case 'extractCurrency':
        ctx = extractCurrency(String(ctx));
        break;

      case 'stripNonNumeric':
        ctx = String(ctx).replace(/[^\d.,]/g, '');
        break;

      case 'first':
        if (!Array.isArray(ctx) || ctx.length === 0) throw new Error('first: empty');
        ctx = ctx[0];
        break;

      case 'last':
        if (!Array.isArray(ctx) || ctx.length === 0) throw new Error('last: empty');
        ctx = ctx[ctx.length - 1];
        break;

      case 'index':
        if (!Array.isArray(ctx)) throw new Error('index: not array');
        if (step.value < 0 || step.value >= ctx.length)
          throw new Error(`index: ${step.value} out of bounds`);
        ctx = ctx[step.value];
        break;

      case 'join':
        if (!Array.isArray(ctx)) throw new Error('join: not array');
        ctx = ctx
          .map((el) => (typeof el === 'string' ? el : ((el as Element).textContent?.trim() ?? '')))
          .join(step.separator);
        break;

      default: {
        const _exhaustive: never = step;
        throw new Error(`Unknown op: ${(_exhaustive as { op: string }).op}`);
      }
    }
  }

  return ctx;
}

const VALID_OPS = new Set([
  'select',
  'selectAll',
  'filterText',
  'readText',
  'readAttr',
  'readData',
  'readScriptJson',
  'trim',
  'replace',
  'extractNumber',
  'extractCurrency',
  'stripNonNumeric',
  'first',
  'last',
  'index',
  'join',
]);

export function validateRecipe(recipe: unknown): recipe is ExtractionRecipe {
  if (!recipe || typeof recipe !== 'object') return false;
  const r = recipe as Record<string, unknown>;
  if (r.version !== 1) return false;
  if (!r.fields || typeof r.fields !== 'object') return false;
  const fields = r.fields as Record<string, unknown>;
  const cp = fields.currentPrice as { steps?: unknown[] } | undefined;
  if (!cp?.steps?.length) return false;

  const NON_DOM_CONTEXT_OPS = new Set([
    'readText',
    'readAttr',
    'readData',
    'readScriptJson',
    'trim',
    'replace',
    'extractNumber',
    'extractCurrency',
    'stripNonNumeric',
    'join',
  ]);

  for (const field of Object.values(fields)) {
    if (!field) continue;
    const steps = (field as { steps?: Array<{ op: string }> }).steps ?? [];
    let leftDom = false;
    for (const step of steps) {
      if (!VALID_OPS.has(step.op)) return false;
      if (step.op === 'readScriptJson' && leftDom) return false;
      if (NON_DOM_CONTEXT_OPS.has(step.op)) leftDom = true;
    }
  }

  return true;
}
