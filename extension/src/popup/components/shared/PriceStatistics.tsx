import { formatPrice } from '../../../shared/price';
import { formatShortDate } from '../product-view-model';
import { formatCurrentVsAvg } from './product-formatters';
import type { PriceIntelligence } from '../../../shared/types';

interface Props {
  intel: PriceIntelligence;
  currency: string | null;
}

export function PriceStatistics({ intel, currency }: Props) {
  const vsAvg = formatCurrentVsAvg(intel.currentVsAvgPct);
  const cur = currency ?? '$';
  return (
    <>
      <div class="detail-row">
        <span class="detail-label">Average</span>
        <span class="detail-value">{formatPrice(intel.averagePrice, cur)}</span>
      </div>
      <div class="detail-row">
        <span class="detail-label">Lowest</span>
        <span class="detail-value">
          {formatPrice(intel.lowestPrice, cur)}
          <span class="detail-date">{formatShortDate(intel.lowestPriceDate)}</span>
        </span>
      </div>
      <div class="detail-row">
        <span class="detail-label">Highest</span>
        <span class="detail-value">
          {formatPrice(intel.highestPrice, cur)}
          <span class="detail-date">{formatShortDate(intel.highestPriceDate)}</span>
        </span>
      </div>
      <div class="detail-row">
        <span class="detail-label">Current vs avg</span>
        <span class={`detail-value ${vsAvg.className}`}>
          {vsAvg.arrow}
          {vsAvg.text}
        </span>
      </div>
    </>
  );
}
