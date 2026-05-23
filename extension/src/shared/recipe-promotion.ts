import type { ExtractionRecipe } from './types';

/** Two recipes are structurally similar when their currentPrice steps use the same op sequence */
export function isStructurallySimilar(a: ExtractionRecipe, b: ExtractionRecipe): boolean {
  const aOps = a.fields.currentPrice.steps.map((s) => s.op);
  const bOps = b.fields.currentPrice.steps.map((s) => s.op);
  if (aOps.length !== bOps.length) return false;
  return aOps.every((op, i) => op === bOps[i]);
}

/** Generalize CSS selectors by finding common suffix */
export function generalizeSelectors(selectors: string[]): string {
  if (selectors.length === 0) return '';
  if (selectors.length === 1) return selectors[0];
  const parts = selectors.map((s) => s.split(/\s+/));
  const minLen = Math.min(...parts.map((p) => p.length));
  const commonSuffix: string[] = [];
  for (let i = 1; i <= minLen; i++) {
    const segment = parts[0][parts[0].length - i];
    if (parts.every((p) => p[p.length - i] === segment)) {
      commonSuffix.unshift(segment);
    } else break;
  }
  return commonSuffix.join(' ') || selectors[0];
}

/** Generalize a set of structurally similar recipes into a domain recipe */
export function generalizeRecipe(recipes: ExtractionRecipe[]): ExtractionRecipe {
  if (recipes.length === 0) throw new Error('Cannot generalize empty recipe set');
  const template = structuredClone(recipes[0]);
  for (const [fieldName, fieldDef] of Object.entries(template.fields)) {
    if (!fieldDef) continue;
    for (let i = 0; i < fieldDef.steps.length; i++) {
      const step = fieldDef.steps[i];
      if (step.op === 'select' && 'css' in step) {
        const selectors = recipes
          .map(
            (r) =>
              (r.fields[fieldName as keyof typeof r.fields] as typeof fieldDef | undefined)?.steps[
                i
              ]
          )
          .filter((s): s is typeof step => !!s && s.op === 'select' && 'css' in s)
          .map((s) => (s as { op: 'select'; css: string }).css);
        if (selectors.length > 1) {
          (step as { op: 'select'; css: string }).css = generalizeSelectors(selectors);
        }
      }
    }
  }
  return template;
}
