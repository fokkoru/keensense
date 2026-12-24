import { useState } from 'preact/hooks';
import type { TrackedProduct } from '../shared/types';
import { ONE_DAY_MS } from '../domain/constants';
import { chartGeometry, entryAt, priceChanges } from './price-chart';
import { priceText } from './product-text';
import { formatDate } from './time';

const WIDTH = 320;
const RANGES = [30, 90];

interface PriceChartProps {
  product: TrackedProduct;
  height: number;
  hasPeriods?: boolean;
}

export function PriceChart({ product, height, hasPeriods }: PriceChartProps) {
  const [days, setDays] = useState<number | null>(null);
  const [hovered, setHovered] = useState<number | null>(null);

  const now = Date.now();
  const start = product.priceHistory[0]?.timestamp ?? now;
  const from = days === null ? start : now - days * ONE_DAY_MS;
  const chart = chartGeometry({
    history: product.priceHistory,
    from,
    to: now,
    baseline: product.originalPrice ?? 0,
    target: product.targetPrice,
    width: WIDTH,
    height,
  });
  const hasChanged = product.priceHistory.some((entry) => entry.price !== product.originalPrice);
  if (!chart || product.originalPrice === null || !hasChanged) return null;

  const { line, savings, entries, lowest, highest, x, y } = chart;
  const chartStart = entries[0].timestamp;
  const pointed = hovered === null ? null : entryAt(entries, hovered);
  const ranges = RANGES.filter((range) => now - start > range * ONE_DAY_MS);
  const price = (value: number) => priceText(product, value);

  return (
    <figure class="chart">
      <div class="chart-plot">
        <svg
          viewBox={`0 0 ${WIDTH} ${height}`}
          height={height}
          preserveAspectRatio="none"
          role="img"
          aria-label={`Price since ${formatDate(chartStart)}: lowest ${price(lowest.price)}, highest ${price(highest.price)}, now ${price(entries.at(-1)!.price)}`}
          onPointerMove={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            const share = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width));
            setHovered(chartStart + share * (now - chartStart));
          }}
          onPointerLeave={() => setHovered(null)}
        >
          <path class="chart-savings" d={savings} />
          <line
            class="chart-baseline"
            x1="0"
            x2={WIDTH}
            y1={y(product.originalPrice)}
            y2={y(product.originalPrice)}
          />
          {product.targetPrice !== undefined && (
            <line
              class="chart-target"
              x1="0"
              x2={WIDTH}
              y1={y(product.targetPrice)}
              y2={y(product.targetPrice)}
            />
          )}
          <path class="chart-line" d={line} />
          <path class="chart-now" d={`M${WIDTH} ${y(entries.at(-1)!.price)}h0`} />
          {hovered !== null && (
            <line class="chart-pointer" x1={x(hovered)} x2={x(hovered)} y1="0" y2={height} />
          )}
        </svg>
        {product.targetPrice !== undefined && (
          <span
            class="chart-target-label"
            style={{ top: `${(y(product.targetPrice) / height) * 100}%` }}
          >
            Target {price(product.targetPrice)}
          </span>
        )}
      </div>
      <figcaption>
        {pointed && hovered !== null ? (
          <span>
            {formatDate(hovered)}: <b>{price(pointed.price)}</b>
          </span>
        ) : (
          <>
            {lowest.price === highest.price ? (
              <span>No change in this time</span>
            ) : (
              <>
                <span>
                  Lowest <b>{price(lowest.price)}</b>, {formatDate(lowest.timestamp)}
                </span>
                <span>
                  Highest <b>{price(highest.price)}</b>, {formatDate(highest.timestamp)}
                </span>
              </>
            )}
          </>
        )}
      </figcaption>
      {hasPeriods && ranges.length > 0 && (
        <div class="segments" role="group" aria-label="Period">
          {[...ranges, null].map((range) => (
            <button
              key={range}
              type="button"
              aria-pressed={days === range}
              onClick={() => setDays(range)}
            >
              {range === null ? `Since ${formatDate(start)}` : `${range} days`}
            </button>
          ))}
        </div>
      )}
    </figure>
  );
}

/** The same picture without words, for a row of a list. */
export function PriceSpark({ product }: { product: TrackedProduct }) {
  const height = 28;
  const width = 96;
  const { priceHistory, originalPrice } = product;
  if (originalPrice === null || priceHistory.length === 0) return <span class="spark" />;
  const chart = chartGeometry({
    history: priceChanges(priceHistory).reverse(),
    from: priceHistory[0].timestamp,
    to: Date.now(),
    baseline: originalPrice,
    width,
    height,
  })!;
  return (
    <svg class="spark" viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      <path class="chart-savings" d={chart.savings} />
      <path class="chart-line" d={chart.line} />
    </svg>
  );
}
