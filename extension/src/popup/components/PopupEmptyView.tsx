import type { TrackedProduct, ProductMeta } from '../../shared/types';
import { DropsList } from './shared/DropsList';
import { selectRecentDrops } from './shared/selectors';
import { DownArrow, EyeIcon, PlusIcon } from './shared/icons';

interface PopupEmptyViewProps {
  products: TrackedProduct[];
  productMetas: Record<string, ProductMeta>;
  recentDropCount: number;
  isTrackable: boolean;
  onPickManually: () => void;
}

export function PopupEmptyView({
  products,
  productMetas,
  recentDropCount,
  isTrackable,
  onPickManually,
}: PopupEmptyViewProps) {
  const recentDrops = selectRecentDrops(products, 3);

  return (
    <div class="empty-view">
      <div class="empty-body">
        <div class="empty-vis">
          <div class="empty-ring" />
          <div class="empty-ring empty-ring-2" />
          <div class="empty-core">
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="10" />
              <line x1="22" y1="12" x2="18" y2="12" />
              <line x1="6" y1="12" x2="2" y2="12" />
              <line x1="12" y1="6" x2="12" y2="2" />
              <line x1="12" y1="22" x2="12" y2="18" />
            </svg>
          </div>
        </div>

        <div class="pop-empty-title">No product detected here</div>
        <div class="empty-sub">
          KeenSense scans for Schema.org, OG tags and known store patterns. This page doesn't look
          like a product.
        </div>

        <div class="empty-cta-row">
          <a
            class="btn btn-ghost empty-cta"
            href={chrome.runtime.getURL('dashboard.html')}
            target="_blank"
            rel="noopener"
          >
            <EyeIcon size={11} />
            Open dashboard
          </a>
        </div>

        {recentDrops.length > 0 && (
          <div class="empty-recent">
            <div class="empty-recent-head">
              <DownArrow size={10} strokeWidth={2.5} />
              <span>Recent drops on your lists</span>
              {recentDropCount > 3 && (
                <a
                  class="empty-recent-more"
                  href={chrome.runtime.getURL('dashboard.html#products?filter=drops')}
                  target="_blank"
                  rel="noopener"
                >
                  See all {recentDropCount}
                </a>
              )}
            </div>
            <DropsList
              products={recentDrops}
              metas={productMetas}
              variant="compact"
              onItemClick={(p) => chrome.tabs.create({ url: p.url })}
            />
          </div>
        )}
      </div>

      <div class="pop-foot">
        <div class="pop-foot-left" />
        <button
          type="button"
          class="btn btn-primary pop-foot-cta"
          onClick={onPickManually}
          disabled={!isTrackable}
          title={
            isTrackable
              ? 'Click any price on the page to start tracking'
              : 'This page can’t be tracked'
          }
        >
          <PlusIcon size={12} />
          Track manually
        </button>
      </div>
    </div>
  );
}
