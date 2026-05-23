import { useRef, useEffect, useState } from 'preact/hooks';
import type uPlotType from 'uplot';
import type { PriceEntry } from '../../shared/types';
import { formatPrice } from '../../shared/price';

type TimeRange = '1W' | '1M' | '3M' | 'ALL';

const RANGE_MS: Record<TimeRange, number | null> = {
  '1W': 7 * 24 * 60 * 60 * 1000,
  '1M': 30 * 24 * 60 * 60 * 1000,
  '3M': 90 * 24 * 60 * 60 * 1000,
  ALL: null,
};

interface Props {
  priceHistory: PriceEntry[];
  currency: string;
  listPrice?: number;
}

export function PriceChart({ priceHistory, currency, listPrice }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<uPlotType | null>(null);
  const [range, setRange] = useState<TimeRange>('ALL');

  useEffect(() => {
    if (!containerRef.current || priceHistory.length < 2) return;

    const rangeMs = RANGE_MS[range];
    const cutoff = rangeMs ? Date.now() - rangeMs : 0;
    const filtered = priceHistory.filter((e) => e.timestamp >= cutoff);
    if (filtered.length < 2) return;

    let cancelled = false;

    import('uplot').then(({ default: uPlot }) => {
      if (cancelled || !containerRef.current) return;

      const timestamps = filtered.map((e) => e.timestamp / 1000);
      const prices = filtered.map((e) => e.price);

      // Canvas strokeStyle can't resolve CSS custom properties, so read them
      // from the host container once at mount. Popup theme is fixed per open,
      // so remount on reopen picks up theme changes naturally.
      const cs = getComputedStyle(containerRef.current);
      const blue = cs.getPropertyValue('--blue').trim() || '#00b377';
      const listPriceColor = cs.getPropertyValue('--hot').trim() || '#ff2e88';
      const muted = cs.getPropertyValue('--text-muted').trim() || '#4f6d66';
      const border = cs.getPropertyValue('--border').trim() || 'rgba(15,23,42,0.08)';

      const series: uPlotType.Series[] = [
        {},
        {
          label: 'Price',
          stroke: blue,
          width: 2,
          fill: `${blue}1a`,
        },
      ];

      const data: uPlotType.AlignedData = [timestamps, prices];

      if (listPrice && listPrice > 0) {
        series.push({
          label: 'List Price',
          stroke: listPriceColor,
          width: 1,
          dash: [4, 4],
        });
        data.push(new Array(timestamps.length).fill(listPrice));
      }

      const opts: uPlotType.Options = {
        width: 320,
        height: 150,
        series,
        axes: [
          {
            stroke: muted,
            grid: { stroke: border, width: 1 },
            ticks: { stroke: border, width: 1 },
            font: '10px var(--font-sans)',
          },
          {
            stroke: muted,
            grid: { stroke: border, width: 1 },
            ticks: { stroke: border, width: 1 },
            font: '10px var(--font-sans)',
            values: (_self: uPlotType, vals: number[]) => vals.map((v) => formatPrice(v, currency)),
          },
        ],
        cursor: {
          drag: { x: false, y: false },
        },
        legend: { show: false },
        padding: [8, 0, 0, 0],
      };

      const chart = new uPlot(opts, data, containerRef.current!);
      chartRef.current = chart;
    });

    return () => {
      cancelled = true;
      if (chartRef.current) {
        chartRef.current.destroy();
        chartRef.current = null;
      }
    };
  }, [priceHistory, currency, listPrice, range]);

  if (priceHistory.length < 2) return null;

  return (
    <div class="price-chart-container">
      <div class="chart-range-selector">
        {(['1W', '1M', '3M', 'ALL'] as TimeRange[]).map((r) => (
          <button
            key={r}
            class={`chart-range-btn${r === range ? ' active' : ''}`}
            onClick={() => setRange(r)}
          >
            {r}
          </button>
        ))}
      </div>
      <div ref={containerRef} class="chart-target" />
    </div>
  );
}
