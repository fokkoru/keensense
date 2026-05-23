import type { TrackedProduct, ProductMeta } from '../../shared/types';
import { extractDomain } from '../../shared/price';
import { StatsStrip, type StatCell } from './shared/StatsStrip';
import { DropsList } from './shared/DropsList';
import { selectRecentDrops } from './shared/selectors';

interface HubViewProps {
  products: TrackedProduct[];
  productMetas: Record<string, ProductMeta>;
  recentDropCount: number;
  nextCheckMin: number | null;
  currentTabUrl: string | null;
  isTrackable: boolean;
  onTrackPrice: () => void;
  onOpenProduct: (product: TrackedProduct) => void;
}

export function HubView({
  products,
  productMetas,
  recentDropCount,
  nextCheckMin,
  currentTabUrl,
  isTrackable,
  onTrackPrice,
  onOpenProduct,
}: HubViewProps) {
  const productCount = products.length;
  const isEmpty = productCount === 0;

  if (isEmpty) {
    return (
      <div class="hub-view">
        <div class="hub-welcome">
          <div class="hub-welcome-icon">
            <img src="/icons/icon128.png" width="64" height="64" alt="" aria-hidden="true" />
          </div>
          <div class="hub-welcome-title">Start tracking prices</div>
          <div class="hub-welcome-body">
            Navigate to any product page and click the button below to start tracking its price.
          </div>
        </div>
        <div class="hub-cta">
          <button class="btn-cta" onClick={onTrackPrice} disabled={!isTrackable}>
            <span class="btn-cta-plus" aria-hidden="true">
              +
            </span>
            Track Price on This Page
          </button>
        </div>
      </div>
    );
  }

  const nextCheckValue =
    nextCheckMin !== null
      ? nextCheckMin >= 60
        ? `${Math.round(nextCheckMin / 60)}h`
        : `${nextCheckMin}m`
      : '\u2014';

  const cells: [StatCell, StatCell, StatCell] = [
    {
      label: 'Tracking',
      value: String(productCount),
      href: chrome.runtime.getURL('dashboard.html#products'),
    },
    {
      label: 'Drops',
      value: String(recentDropCount),
      accent: recentDropCount > 0 ? 'drop' : 'default',
      href: chrome.runtime.getURL('dashboard.html#products?filter=drops'),
    },
    {
      label: 'Next check',
      value: nextCheckValue,
      href: chrome.runtime.getURL('dashboard.html#logs'),
    },
  ];

  const recentDrops = selectRecentDrops(products, 3);
  const domain = currentTabUrl ? extractDomain(currentTabUrl) : null;
  const ctaLabel = isTrackable && domain ? `Track price on ${domain}` : 'Track Price on This Page';

  return (
    <div class="hub-view">
      <StatsStrip cells={cells} variant="cards" />

      {recentDrops.length > 0 && (
        <>
          <div class="hub-section-head">
            <span class="hub-section-title">Recent drops</span>
            <a
              class="hub-section-link"
              href={chrome.runtime.getURL('dashboard.html#products?filter=drops')}
              target="_blank"
              rel="noopener"
            >
              View all
            </a>
          </div>
          <DropsList products={recentDrops} metas={productMetas} onItemClick={onOpenProduct} />
        </>
      )}

      <div class="hub-cta">
        <button class="btn-cta" onClick={onTrackPrice} disabled={!isTrackable}>
          <span class="btn-cta-plus" aria-hidden="true">
            +
          </span>
          {ctaLabel}
        </button>
      </div>
    </div>
  );
}
