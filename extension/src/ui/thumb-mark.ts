/** Paper of the tile that stands in for a missing picture. */
export const THUMB_PAPERS = 4;

/**
 * One to three characters that tell a product without a picture from its neighbours: the model
 * ("Q1", "X5") when the name has a short one, otherwise the first letters of two words.
 */
export function thumbMark(name: string): string {
  const words = name.match(/[\p{L}\p{N}]+/gu) ?? [];
  const model = words.find((word) => /^\p{L}{1,2}\d{1,2}$/u.test(word));
  if (model) return model.toUpperCase();
  return words
    .slice(0, 2)
    .map((word) => [...word][0].toUpperCase())
    .join('');
}

/** The same name always gets the same paper. */
export function thumbPaper(name: string): number {
  let sum = 0;
  for (const char of name) sum += char.codePointAt(0)!;
  return sum % THUMB_PAPERS;
}
