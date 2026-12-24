import { useState, useMemo, useRef } from 'preact/hooks';
import type {
  TrackedProduct,
  ProductEnrichment,
  ProductMeta,
  ProductList,
  StoreProfile,
  StockStatus,
} from '../../shared/types';
import { extractDomain, formatPrice } from '../../shared/price';
import { isPermissionBlocked } from '../../domain/predicates';
import { Sparkline } from '../../popup/components/Sparkline';
import { MenuPortal } from './menu-portal';
import { ArchiveIcon, PageXIcon, PauseIcon, PlayIcon } from '../../popup/components/shared/icons';
import { THIRTY_DAYS_MS } from '../../domain/constants';

interface DashboardProductRowProps {
  product: TrackedProduct;
  meta: ProductMeta | null;
  enrichment: ProductEnrichment | null;
  lists: ProductList[];
  allLists: ProductList[];
  storeProfile: StoreProfile | null;
  isChecking: boolean;
  onRefresh: () => void;
  onTogglePause: () => void;
  onRemove: () => void;
  onViewLogs: () => void;
  onToggleList: (listId: string) => void;
  onGrantPermission: () => void;
}

const STOCK_LABEL: Record<StockStatus, string> = {
  in_stock: 'In stock',
  out_of_stock: 'Out of stock',
  back_order: 'Backorder',
  discontinued: 'Discontinued',
  unknown: '',
};

const MoreIcon = (
  <svg
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <circle cx="12" cy="5" r="1.5" />
    <circle cx="12" cy="12" r="1.5" />
    <circle cx="12" cy="19" r="1.5" />
  </svg>
);

const DownArrow = (
  <svg
    width="10"
    height="10"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="3"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <line x1="12" y1="5" x2="12" y2="19" />
    <polyline points="19 12 12 19 5 12" />
  </svg>
);

const UpArrow = (
  <svg
    width="10"
    height="10"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="3"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <line x1="12" y1="19" x2="12" y2="5" />
    <polyline points="5 12 12 5 19 12" />
  </svg>
);

function hashHue(text: string): number {
  let hash = 0;
  for (let i = 0; i < text.length; i++) {
    hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
  }
  return hash % 360;
}

function faviconColor(host: string): string {
  return `hsl(${hashHue(host)}, 55%, 55%)`;
}

function thumbGradient(title: string): string {
  const hue = hashHue(title);
  return `linear-gradient(135deg, hsl(${hue}, 45%, 45%) 0%, hsl(${(hue + 40) % 360}, 55%, 30%) 100%)`;
}

function thumbLabel(title: string): string {
  const words = title.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '—';
  const pick = words.slice(0, 2).join(' ');
  return pick.slice(0, 6).toUpperCase();
}

function formatRelative(ts: number): string {
  if (!ts) return 'never';
  const delta = Date.now() - ts;
  if (delta < 60_000) return 'just now';
  const minutes = Math.round(delta / 60_000);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(delta / 3_600_000);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(delta / 86_400_000);
  if (days < 7) return `${days}d ago`;
  const weeks = Math.round(days / 7);
  if (weeks < 5) return `${weeks}w ago`;
  const months = Math.round(days / 30);
  return `${months}mo ago`;
}

export function DashboardProductRow({
  product,
  meta,
  enrichment,
  lists,
  allLists,
  storeProfile,
  isChecking,
  onRefresh,
  onTogglePause,
  onRemove,
  onViewLogs,
  onToggleList,
  onGrantPermission,
}: DashboardProductRowProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const host = extractDomain(product.url);
  const storeName = storeProfile?.name ?? host;
  const currency = product.currency ?? '$';

  const delta = useMemo(() => {
    if (product.currentPrice == null || product.originalPrice == null) return null;
    const diff = product.currentPrice - product.originalPrice;
    const pct = product.originalPrice === 0 ? 0 : (diff / product.originalPrice) * 100;
    return { diff, pct };
  }, [product.currentPrice, product.originalPrice]);

  const thirtyDayEntries = useMemo(() => {
    const cutoff = Date.now() - THIRTY_DAYS_MS;
    return product.priceHistory.filter((e) => e.timestamp >= cutoff);
  }, [product.priceHistory]);

  const priceMinMax = useMemo(() => {
    if (thirtyDayEntries.length === 0) return null;
    let min = thirtyDayEntries[0].price;
    let max = thirtyDayEntries[0].price;
    for (const entry of thirtyDayEntries) {
      if (entry.price < min) min = entry.price;
      if (entry.price > max) max = entry.price;
    }
    return { min, max };
  }, [thirtyDayEntries]);

  const sparkColor =
    delta && delta.diff < 0
      ? 'var(--green-strong)'
      : delta && delta.diff > 0
        ? 'var(--hot-strong)'
        : 'var(--text-dim)';

  const methodLabel = product.extractionMethod ?? '—';
  const stockTone: 'ok' | 'low' | 'out' | null =
    !product.currentStock || product.currentStock === 'unknown'
      ? null
      : product.currentStock === 'out_of_stock' || product.currentStock === 'discontinued'
        ? 'out'
        : product.currentStock === 'back_order'
          ? 'low'
          : 'ok';
  const stockLabel = product.currentStock ? STOCK_LABEL[product.currentStock] : '';
  const primaryList = lists[0] ?? null;
  const extraListCount = lists.length > 1 ? lists.length - 1 : 0;

  const variantLabel = useMemo(() => {
    if (product.variantAttributes && Object.keys(product.variantAttributes).length > 0) {
      return Object.values(product.variantAttributes).join(' · ');
    }
    if (enrichment?.variants?.[0]?.label) return enrichment.variants[0].label;
    if (product.variantId) return product.variantId;
    return null;
  }, [product.variantAttributes, product.variantId, enrichment]);

  const isPriceDrop = !!delta && delta.diff < 0;
  const paused = product.pausedReason != null;
  const pausedLabel =
    product.pausedReason === 'page_not_found'
      ? `Page gone · ${formatRelative(product.lastCheckedAt)}`
      : product.pausedReason === 'stock_discontinued'
        ? `Discontinued · ${formatRelative(product.lastStockChangedAt ?? product.lastCheckedAt)}`
        : `Paused by you · ${formatRelative(product.lastCheckedAt)}`;
  const PausedGlyph =
    product.pausedReason === 'page_not_found'
      ? PageXIcon
      : product.pausedReason === 'stock_discontinued'
        ? ArchiveIcon
        : PauseIcon;

  return (
    <div
      class={`prod${isPriceDrop ? ' drop' : ''}${menuOpen ? ' menu-open' : ''}${isChecking ? ' is-checking' : ''}${paused ? ' is-paused' : ''}`}
    >
      <div class="prod-thumb-wrap">
        {meta?.imageUrl ? (
          <div
            class="prod-thumb"
            style={{ backgroundImage: `url("${meta.imageUrl.replace(/"/g, '%22')}")` }}
          />
        ) : (
          <div
            class="prod-thumb prod-thumb-fallback"
            style={{ background: thumbGradient(product.title) }}
            aria-hidden="true"
          >
            {thumbLabel(product.title)}
          </div>
        )}
        {paused && (
          <span class="prod-paused-glyph" aria-hidden="true">
            <PausedGlyph size={18} />
          </span>
        )}
        {stockTone && !paused && (
          <span class={`prod-stock-dot stock-${stockTone}`} title={stockLabel} />
        )}
      </div>

      <div class="prod-body">
        <a
          class="prod-title"
          href={product.url}
          target="_blank"
          rel="noopener noreferrer"
          title={product.title}
        >
          {product.title}
          <span class="prod-title-ext" aria-hidden="true">
            <ExternalMenuIcon />
          </span>
        </a>
        <div class="prod-meta">
          <span class="favicon" style={{ background: faviconColor(host) }}>
            {host.charAt(0).toUpperCase()}
          </span>
          <span>{storeName}</span>
          {variantLabel && !paused && (
            <>
              <span class="identity-dot">·</span>
              <span class="prod-variant">{variantLabel}</span>
            </>
          )}
          {primaryList && (
            <>
              <span class="identity-dot">·</span>
              <span
                class="chip-list-inline"
                style={{ '--list-accent': primaryList.color ?? 'var(--accent)' }}
              >
                <span class="list-dot" />
                {primaryList.name}
                {extraListCount > 0 && ` +${extraListCount}`}
              </span>
            </>
          )}
        </div>
        <div class="prod-submeta tabular">
          {paused ? (
            <span class="prod-paused-reason">
              <PausedGlyph size={11} />
              {pausedLabel}
            </span>
          ) : isPermissionBlocked(product) ? (
            <button
              type="button"
              class="prod-needs-access"
              onClick={(e) => {
                e.stopPropagation();
                onGrantPermission();
              }}
            >
              Needs site access — Grant
            </button>
          ) : isChecking ? (
            <span class="prod-meta-checking">
              <RefreshMenuIcon spinning={true} />
              Checking…
            </span>
          ) : (
            <>Checked {formatRelative(product.lastCheckedAt)}</>
          )}
          {stockTone && !paused && (
            <>
              <span class="identity-dot">·</span>
              <span class={`stock-text stock-${stockTone}`}>{stockLabel}</span>
            </>
          )}
          {product.priceMissingReason && product.currentPrice !== null && !paused && (
            <>
              <span class="identity-dot">·</span>
              <span
                class="stock-text stock-low"
                title="The page gave no price for this option at the last check"
              >
                Price not updated
              </span>
            </>
          )}
        </div>
      </div>

      <div class="prod-spark">
        <div class="prod-spark-label">{paused ? 'Frozen' : '30 days'}</div>
        {thirtyDayEntries.length >= 2 ? (
          <Sparkline
            entries={thirtyDayEntries}
            width={140}
            height={36}
            color={paused ? 'var(--text-dim)' : sparkColor}
          />
        ) : (
          <div class="prod-spark-placeholder" />
        )}
      </div>

      <div class="prod-price">
        <div class="prod-price-now">
          {product.currentPrice != null ? formatPrice(product.currentPrice, currency) : '—'}
        </div>
        {delta && delta.diff !== 0 && product.originalPrice != null && (
          <div class={`prod-price-delta ${delta.diff < 0 ? 'delta-down' : 'delta-up'}`}>
            {delta.diff < 0 ? DownArrow : UpArrow}
            {Math.abs(Math.round(delta.pct))}% · {formatPrice(Math.abs(delta.diff), currency)}
          </div>
        )}
        {delta && delta.diff !== 0 && product.originalPrice != null && (
          <div class="prod-price-was">
            was <span>{formatPrice(product.originalPrice, currency)}</span>
          </div>
        )}
        {(!delta || delta.diff === 0) && priceMinMax && (
          <div class="prod-price-was prod-price-range tabular">
            <span>low {formatPrice(priceMinMax.min, currency)}</span>
            <span>high {formatPrice(priceMinMax.max, currency)}</span>
          </div>
        )}
      </div>

      <div class="prod-more-wrap">
        {paused && (
          <button
            type="button"
            class="prod-more prod-more-resume"
            aria-label="Resume tracking"
            title="Resume tracking"
            onClick={(e) => {
              e.stopPropagation();
              onTogglePause();
            }}
          >
            <PlayIcon size={14} />
          </button>
        )}
        <button
          ref={triggerRef}
          type="button"
          class={`prod-more${menuOpen ? ' active' : ''}`}
          aria-label="More actions"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onClick={(e) => {
            e.stopPropagation();
            setMenuOpen((o) => !o);
          }}
        >
          {MoreIcon}
        </button>
        {menuOpen && (
          <MenuPortal
            triggerRef={triggerRef}
            onClose={() => setMenuOpen(false)}
            surfaceClass="prod-menu prod-menu-v2"
          >
            <button
              type="button"
              class="prod-menu-item primary"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                chrome.tabs.create({ url: product.url });
              }}
            >
              <ExternalMenuIcon />
              <span class="pmi-label">Open product</span>
              <span class="pmi-hint tabular">{host}</span>
            </button>
            <button
              type="button"
              class="prod-menu-item primary"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                onViewLogs();
              }}
            >
              <LogsMenuIcon />
              <span class="pmi-label">View in logs</span>
              <span class="pmi-hint">{methodLabel}</span>
            </button>
            <div class="prod-menu-sep" />
            <button
              type="button"
              class="prod-menu-item"
              role="menuitem"
              disabled={isChecking}
              onClick={() => {
                setMenuOpen(false);
                onRefresh();
              }}
            >
              <RefreshMenuIcon spinning={isChecking} />
              <span class="pmi-label">Refresh now</span>
            </button>
            <button
              type="button"
              class="prod-menu-item"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                onTogglePause();
              }}
            >
              {product.pausedReason != null ? <PlayMenuIcon /> : <PauseMenuIcon />}
              <span class="pmi-label">
                {product.pausedReason != null ? 'Resume tracking' : 'Pause tracking'}
              </span>
            </button>
            {product.variantFamilyId && (
              <button
                type="button"
                class="prod-menu-item"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  chrome.tabs.create({ url: product.url, active: true });
                }}
              >
                <PlusMenuIcon />
                <span class="pmi-label">Track another variant</span>
              </button>
            )}
            {allLists.length > 0 && (
              <>
                <div class="prod-menu-sep" />
                <div class="prod-menu-section-title">Lists</div>
                {allLists.map((l) => {
                  const member = lists.some((active) => active.id === l.id);
                  return (
                    <button
                      key={l.id}
                      type="button"
                      class={`prod-menu-item prod-menu-item-list${member ? ' sel' : ''}`}
                      role="menuitemcheckbox"
                      aria-checked={member}
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleList(l.id);
                      }}
                    >
                      <span
                        class="prod-menu-list-dot"
                        style={{ background: l.color ?? 'var(--accent)' }}
                      />
                      <span class="prod-menu-list-name">{l.name}</span>
                      {member && <span class="prod-menu-list-check">✓</span>}
                    </button>
                  );
                })}
              </>
            )}
            <div class="prod-menu-sep" />
            <button
              type="button"
              class="prod-menu-item danger"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                onRemove();
              }}
            >
              <XMenuIcon />
              <span class="pmi-label">Stop tracking</span>
            </button>
          </MenuPortal>
        )}
      </div>
    </div>
  );
}

function RefreshMenuIcon({ spinning }: { spinning: boolean }) {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      class={spinning ? 'spin' : ''}
      aria-hidden="true"
    >
      <polyline points="23 4 23 10 17 10" />
      <polyline points="1 20 1 14 7 14" />
      <path d="M3.51 9a9 9 0 0114.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0020.49 15" />
    </svg>
  );
}

function PauseMenuIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <rect x="6" y="4" width="4" height="16" />
      <rect x="14" y="4" width="4" height="16" />
    </svg>
  );
}

function PlayMenuIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="currentColor"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <polygon points="6 4 20 12 6 20 6 4" />
    </svg>
  );
}

function PlusMenuIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <line x1="12" y1="5" x2="12" y2="19" />
      <line x1="5" y1="12" x2="19" y2="12" />
    </svg>
  );
}

function LogsMenuIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
    </svg>
  );
}

function ExternalMenuIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
      <polyline points="15 3 21 3 21 9" />
      <line x1="10" y1="14" x2="21" y2="3" />
    </svg>
  );
}

function XMenuIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </svg>
  );
}
