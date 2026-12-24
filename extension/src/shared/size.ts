/** "Extra Large" and "X-Large" are "1xl", "XXL" and "2XL" are "2xl", "EUR 42" is "42". */
function normaliseSize(raw: string): string {
  const text = raw
    .toLowerCase()
    .replace(/^\s*size\b[\s:]*/, '')
    .trim();

  const letters = text
    .replace(/extra/g, 'x')
    .replace(/[\s-]/g, '')
    .match(/^(?:([1-9])x|(x*))(?:(s)(?:mall)?|(m)(?:edium)?|(l)(?:arge)?)$/);
  if (letters) {
    const [, digit, xs = '', ...names] = letters;
    const count = Number(digit ?? xs.length);
    return `${count > 0 ? `${count}x` : ''}${names.find(Boolean)}`;
  }

  return text.replace(/^eur?\s*(?=\d)|(?<=\d)\s*eur?$/g, '');
}

/**
 * Whether two labels name the same size of one product. "UK 4" is not "4": a page may show British
 * sizes and state the American ones in its data.
 */
export function isSameSize(a: string, b: string): boolean {
  return normaliseSize(a) === normaliseSize(b);
}
