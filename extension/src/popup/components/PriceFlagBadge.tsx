import type { PriceFlag } from '../../shared/types';

const FLAG_ICONS: Record<string, string> = {
  near_historic_low: '✓',
  below_average: '✓',
  above_average: '○',
  fake_was_price: '⚠',
  perpetual_discount: '⚠',
  dynamic_pricing: '⚠',
  pre_sale_inflation: '⚠',
};

export function PriceFlagBadge({ flag }: { flag: PriceFlag }) {
  return (
    <span class={`price-flag sev-${flag.severity}`}>
      {FLAG_ICONS[flag.type] ?? '●'} {flag.message}
    </span>
  );
}
