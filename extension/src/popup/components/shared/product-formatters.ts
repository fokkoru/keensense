export function formatVariantAttributeKey(key: string): string {
  return key.replace(/^attribute_pa_/, '').replace(/_/g, ' ');
}

export function formatStarRating(value: number): string {
  return '\u2605'.repeat(Math.round(value)) + '\u2606'.repeat(5 - Math.round(value));
}

export function formatCurrentVsAvg(pct: number): {
  arrow: string;
  className: string;
  text: string;
} {
  const isBelow = pct <= 0;
  return {
    arrow: isBelow ? '\u25BC' : '\u25B2',
    className: isBelow ? 'price-below' : 'price-above',
    text: `${Math.abs(pct).toFixed(0)}%`,
  };
}
