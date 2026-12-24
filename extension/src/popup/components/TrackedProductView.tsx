import { useEffect, useState } from 'preact/hooks';
import type {
  TrackedProduct,
  ProductEnrichment,
  ProductMeta,
  ProductList,
} from '../../shared/types';
import { formatPrice, formatPriceOrStatus, extractDomain } from '../../shared/price';
import { isPermissionBlocked } from '../../domain/predicates';
import { Sparkline, filterEntriesByRange, type SparkRange } from './Sparkline';
import { Chip } from './Chip';
import {
  domainToStoreName,
  formatRelativeTime,
  nextBusinessDayLabel,
  useProductViewModel,
} from './product-view-model';
import {
  AlertIcon,
  ArchiveIcon,
  DownArrow,
  EyeIcon,
  PlayIcon,
  RefreshIcon,
  TrashIcon,
} from './shared/icons';
import { PauseBanner, type PauseBannerSource } from './PauseBanner';

const SPARK_RANGE_KEY = 'keensense:popup:spark-range';
const SPARK_RANGES: SparkRange[] = ['7D', '30D', '90D', '1Y', 'ALL'];

function isSparkRange(v: unknown): v is SparkRange {
  return typeof v === 'string' && (SPARK_RANGES as readonly string[]).includes(v);
}

interface TrackedProductViewProps {
  product: TrackedProduct;
  meta: ProductMeta | null;
  enrichment: ProductEnrichment | null;
  onRepickElement: () => void;
  onGrantPermission: (url: string) => void;
  onResume?: () => void;
  onRemove?: () => void;
  onRecheck?: () => void;
  lists?: ProductList[];
}

export function TrackedProductView({
  product,
  meta,
  enrichment,
  onRepickElement,
  onGrantPermission,
  onResume,
  onRemove,
  onRecheck,
  lists = [],
}: TrackedProductViewProps) {
  const [sparkRange, setSparkRange] = useState<SparkRange>('30D');

  useEffect(() => {
    let cancelled = false;
    chrome.storage.local.get(SPARK_RANGE_KEY).then((data) => {
      if (cancelled) return;
      const stored = data[SPARK_RANGE_KEY];
      if (isSparkRange(stored)) setSparkRange(stored);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSparkRangeChange = (next: SparkRange) => {
    setSparkRange(next);
    chrome.storage.local.set({ [SPARK_RANGE_KEY]: next });
  };

  const {
    title,
    url,
    currentPrice,
    originalPrice,
    currency,
    lastCheckedAt,
    errorMessage,
    priceHistory,
  } = product;

  const {
    categoryLabel,
    chips,
    dropPct,
    hasDrop,
    intel,
    isDegraded,
    isError,
    isPaused,
    prices,
    showPriceChangeIndicators,
  } = useProductViewModel(product, meta, enrichment, lists);

  const cadenceHint = (() => {
    if (!intel || !showPriceChangeIndicators) return null;
    if (intel.priceChanges30d <= 2) return null;
    const interval = Math.max(1, Math.round(30 / intel.priceChanges30d));
    const nextLabel = nextBusinessDayLabel(intel.daysSinceLastChange, interval);
    return { interval, nextLabel };
  })();

  const showLightningHint =
    !!intel &&
    showPriceChangeIndicators &&
    intel.trendDirection === 'down' &&
    !intel.flags.some((f) => f.type === 'fake_was_price') &&
    intel.daysAtCurrentPrice > 3;

  const domain = extractDomain(url);
  const storeName = domainToStoreName(domain);
  const storeInitial = storeName.charAt(0).toUpperCase();

  const pausedReason = product.pausedReason;
  const pauseSrc: PauseBannerSource =
    pausedReason === 'page_not_found'
      ? 'page'
      : pausedReason === 'stock_discontinued'
        ? 'stock'
        : 'user';
  const pauseTitle =
    pausedReason === 'page_not_found'
      ? 'Product page is gone'
      : pausedReason === 'stock_discontinued'
        ? 'Listing discontinued'
        : 'Paused by you';
  const pauseSub =
    pausedReason === 'page_not_found' ? (
      <>
        Last seen <span class="tabular">{formatRelativeTime(lastCheckedAt)}</span> · returns 404
      </>
    ) : pausedReason === 'stock_discontinued' ? (
      <>Store removed this SKU on {new Date(lastCheckedAt).toLocaleDateString()}</>
    ) : (
      <>
        Last checked <span class="tabular">{formatRelativeTime(lastCheckedAt)}</span> · price may be
        stale
      </>
    );
  const pauseAction =
    pausedReason === 'page_not_found'
      ? 'Re-check'
      : pausedReason === 'stock_discontinued'
        ? undefined
        : 'Resume';
  const pauseHandler =
    pausedReason === 'page_not_found' ? onRecheck : pausedReason === 'user' ? onResume : undefined;

  return (
    <div class={`tracked-view${isPaused ? ' paused' : ''}`}>
      <div class="tracked-body">
        {isPaused && (
          <PauseBanner
            src={pauseSrc}
            title={pauseTitle}
            sub={pauseSub}
            action={pauseAction}
            onAction={pauseHandler}
          />
        )}
        {/* Identity row */}
        <div class="identity-row">
          {meta?.imageUrl && (
            <img
              class="identity-thumb"
              src={meta.imageUrl}
              alt=""
              width="54"
              height="54"
              loading="lazy"
            />
          )}
          <div class="identity-text">
            <div class="identity-title">{title}</div>
            <div class="identity-meta">
              <span class="identity-store">
                <span class="store-fav" aria-hidden="true">
                  {storeInitial}
                </span>
                {storeName}
              </span>
              <span class="identity-sep">&middot;</span>
              <span class="tabular">{domain}</span>
              {product.country && (
                <>
                  <span class="identity-sep">&middot;</span>
                  <span>{product.country}</span>
                </>
              )}
              {categoryLabel && (
                <>
                  <span class="identity-sep">&middot;</span>
                  <span class="identity-category">{categoryLabel}</span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Hero card */}
        <div class="hero-card">
          <div class="hero-price-row">
            {currentPrice !== null && currency !== null ? (
              <span class="hero-price">{formatPrice(currentPrice, currency)}</span>
            ) : (
              <span class="hero-price hero-price--awaiting">
                {formatPriceOrStatus(currentPrice, currency, product.currentStock)}
              </span>
            )}
            {hasDrop &&
              showPriceChangeIndicators &&
              originalPrice !== null &&
              currentPrice !== null &&
              currency !== null && (
                <>
                  <span class="hero-drop">
                    <DownArrow size={11} strokeWidth={2.5} />-{dropPct}% ·{' '}
                    {formatPrice(originalPrice - currentPrice, currency)}
                  </span>
                  <span class="hero-was">
                    was <span class="hero-was-strike">{formatPrice(originalPrice, currency)}</span>
                  </span>
                </>
              )}
          </div>
          {chips.length > 0 && (
            <div class="hero-flags">
              {chips.map((chip) => (
                <Chip key={chip.id} chip={chip} />
              ))}
            </div>
          )}
          {(cadenceHint || showLightningHint) && (
            <div class="hero-hints">
              {cadenceHint && (
                <span class="hint hint-cadence">
                  <RefreshIcon spinning={false} size={11} />
                  <span>
                    Drops every ~<strong>{cadenceHint.interval} days</strong> · next likely{' '}
                    <strong>{cadenceHint.nextLabel}</strong>
                  </span>
                </span>
              )}
              {showLightningHint && (
                <span class="hint hint-alert">
                  <AlertIcon size={11} strokeWidth={2.5} />
                  <span>
                    Lightning deal possible in <strong>48h</strong>
                  </span>
                </span>
              )}
            </div>
          )}
          {prices.length > 0 &&
            (() => {
              const filtered = filterEntriesByRange(priceHistory, sparkRange);
              const lo = filtered.length ? Math.min(...filtered.map((e) => e.price)) : null;
              const hi = filtered.length ? Math.max(...filtered.map((e) => e.price)) : null;
              return (
                <div class="spark-wrap">
                  <div class="spark-head">
                    <span>Price history</span>
                    {lo !== null && hi !== null && currency && (
                      <span class="spark-head-right tabular">
                        low {formatPrice(lo, currency)} · high {formatPrice(hi, currency)}
                      </span>
                    )}
                  </div>
                  <Sparkline
                    entries={priceHistory}
                    range={sparkRange}
                    width={328}
                    height={32}
                    showEndDot
                  />
                  <div class="spark-ranges">
                    {SPARK_RANGES.map((r) => (
                      <button
                        key={r}
                        type="button"
                        class={`spark-range${r === sparkRange ? ' active' : ''}`}
                        onClick={() => handleSparkRangeChange(r)}
                      >
                        {r === 'ALL' ? 'All' : r}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })()}
        </div>

        {/* Error banners */}
        {isDegraded && (
          <button
            type="button"
            class="error-msg error-msg--degraded"
            onClick={() => {
              const url = chrome.runtime.getURL(
                `dashboard.html#logs?productId=${encodeURIComponent(product.id)}`
              );
              chrome.tabs.create({ url });
            }}
          >
            This product's price was harder to detect this time. View logs.
          </button>
        )}

        {product.priceMissingReason === 'unresolved' && currentPrice !== null && !isError && (
          <button type="button" class="error-msg error-msg--degraded" onClick={onRepickElement}>
            The page gave no price for this option, so the price above is old. If the page shows
            one, pick it again.
          </button>
        )}

        {product.priceMissingReason === 'not_listed' && currentPrice !== null && !isError && (
          <div class="error-msg error-msg--degraded">
            The page no longer lists this option, so the price above is old.
          </div>
        )}

        {isPermissionBlocked(product) && (
          <button class="error-msg error-msg--permission" onClick={() => onGrantPermission(url)}>
            Grant access to keep checking prices
          </button>
        )}

        {isError && errorMessage && !isPermissionBlocked(product) && (
          <button class="error-msg" title={errorMessage} onClick={onRepickElement}>
            Error tracking price — re-pick element
          </button>
        )}
      </div>

      {/* Footer */}
      <div class="pop-foot">
        <div class="pop-foot-left">
          <span class="live-dot" />
          <span>Checked {formatRelativeTime(lastCheckedAt)}</span>
        </div>
        {isPaused && pausedReason === 'user' && onResume ? (
          <button class="btn-resume" onClick={onResume}>
            <PlayIcon size={11} /> Resume tracking
          </button>
        ) : isPaused && pausedReason === 'page_not_found' && onRemove ? (
          <button class="btn btn-ghost pop-foot-cta" onClick={onRemove}>
            <TrashIcon size={12} /> Stop tracking
          </button>
        ) : isPaused && pausedReason === 'stock_discontinued' && onRemove ? (
          <button class="btn btn-ghost pop-foot-cta" onClick={onRemove}>
            <ArchiveIcon size={12} /> Archive
          </button>
        ) : (
          <button
            class="btn btn-primary pop-foot-cta"
            onClick={() => chrome.runtime.openOptionsPage()}
          >
            <EyeIcon size={12} strokeWidth={2.5} />
            Open dashboard
          </button>
        )}
      </div>
    </div>
  );
}
