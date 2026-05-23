import type { PriceEntry } from '../../shared/types';

export type SparkRange = '7D' | '30D' | '90D' | '1Y' | 'ALL';

const RANGE_MS: Record<Exclude<SparkRange, 'ALL'>, number> = {
  '7D': 7 * 24 * 60 * 60 * 1000,
  '30D': 30 * 24 * 60 * 60 * 1000,
  '90D': 90 * 24 * 60 * 60 * 1000,
  '1Y': 365 * 24 * 60 * 60 * 1000,
};

export function filterEntriesByRange(entries: PriceEntry[], range: SparkRange): PriceEntry[] {
  if (range === 'ALL') return entries;
  const cutoff = Date.now() - RANGE_MS[range];
  return entries.filter((e) => e.timestamp >= cutoff);
}

interface SparklineProps {
  entries: PriceEntry[];
  range?: SparkRange;
  width?: number;
  height?: number;
  color?: string;
  showEndDot?: boolean;
}

export function Sparkline({
  entries,
  range = '30D',
  width = 60,
  height = 20,
  color = 'var(--accent)',
  showEndDot = false,
}: SparklineProps) {
  const filtered = filterEntriesByRange(entries, range);
  if (filtered.length < 2) return null;

  let min = filtered[0].price;
  let max = filtered[0].price;
  for (let i = 1; i < filtered.length; i++) {
    const p = filtered[i].price;
    if (p < min) min = p;
    if (p > max) max = p;
  }
  const priceRange = max - min || 1;

  const t0 = filtered[0].timestamp;
  const tN = filtered[filtered.length - 1].timestamp;
  const tSpan = tN - t0;

  // Inset the x-range when the end-dot is rendered so the dot's radius + stroke
  // stays inside the SVG viewBox (Safari clips overflow inside extension popups).
  const xMax = showEndDot ? width - 3 : width;

  const points = filtered
    .map((e) => {
      const x = tSpan > 0 ? ((e.timestamp - t0) / tSpan) * xMax : 0;
      const y = height - ((e.price - min) / priceRange) * (height - 2) - 1;
      return `${x},${y}`;
    })
    .join(' ');

  const last = filtered[filtered.length - 1];
  const lastX = tSpan > 0 ? ((last.timestamp - t0) / tSpan) * xMax : 0;
  const lastY = height - ((last.price - min) / priceRange) * (height - 2) - 1;

  return (
    <svg
      width={width}
      height={height}
      class="sparkline"
      viewBox={`0 0 ${width} ${height}`}
      aria-hidden="true"
      style={{ overflow: 'visible' }}
    >
      <polyline
        points={points}
        fill="none"
        stroke={color}
        stroke-width="1.5"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
      {showEndDot && (
        <circle
          cx={lastX}
          cy={lastY}
          r="2.5"
          fill={color}
          stroke="var(--surface)"
          stroke-width="1.5"
        />
      )}
    </svg>
  );
}
