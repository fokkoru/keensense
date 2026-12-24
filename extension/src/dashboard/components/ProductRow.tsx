import type { ProductMeta, TrackedProduct } from '../../shared/types';
import { isPriceCurrent, isTargetReached } from '../../domain/predicates';
import {
  AlertIcon,
  DiscontinuedIcon,
  ExternalIcon,
  MoreIcon,
  OutOfStockIcon,
  PauseIcon,
  PlayIcon,
  RefreshIcon,
  TargetReachedIcon,
  TrashIcon,
} from '../../ui/icons';
import { Menu } from '../../ui/Menu';
import { PriceSpark } from '../../ui/PriceChart';
import { PriceLabel } from '../../ui/PriceLabel';
import { Thumb } from '../../ui/Thumb';
import { checkNow, pause, resume } from '../../ui/product-actions';
import { productIssue } from '../../ui/product-issue';
import {
  priceChange,
  priceText,
  productName,
  stockNews,
  variantLabel,
} from '../../ui/product-text';
import { timeAgo } from '../../ui/time';

interface ProductRowProps {
  product: TrackedProduct;
  meta: ProductMeta | undefined;
  shop: string;
  href: string;
  isOpen: boolean;
  isChecking: boolean;
  onStop: () => void;
}

export const rowLinkId = (productId: string) => `product-${productId}`;

export function ProductRow({
  product,
  meta,
  shop,
  href,
  isOpen,
  isChecking,
  onStop,
}: ProductRowProps) {
  const issue = productIssue(product);
  const variant = variantLabel(product);
  const stock = stockNews(product);
  // Without a price, the stock stands in its place.
  const isStockNews = stock && issue?.label !== stock && product.currentPrice !== null;

  return (
    <li class={`product-row${isOpen ? ' is-open' : ''}`}>
      <Thumb src={meta?.imageUrl} name={product.title} />
      <div class="product-row-text">
        <a id={rowLinkId(product.id)} href={href} aria-current={isOpen ? 'true' : undefined}>
          {product.title}
        </a>
        <p>
          {shop}
          {variant && `, ${variant}`}
        </p>
        {(issue || isStockNews || product.targetPrice !== undefined) && (
          <p class="product-row-state">
            {issue && (
              <span class={issue.needsAttention ? 'tag is-attention' : 'tag'}>
                {issue.needsAttention ? (
                  <AlertIcon size={14} />
                ) : product.pausedReason === 'stock_discontinued' ? (
                  <DiscontinuedIcon size={14} />
                ) : (
                  product.pausedReason && <PauseIcon size={14} />
                )}
                {issue.label}
              </span>
            )}
            {isStockNews && (
              <span class="tag">
                <OutOfStockIcon size={14} />
                {stock}
              </span>
            )}
            {product.targetPrice !== undefined && (
              <span class={isTargetReached(product) ? 'tag' : 'tag is-quiet'}>
                {isTargetReached(product) && <TargetReachedIcon size={14} />}
                {isTargetReached(product)
                  ? 'Target reached'
                  : `Target ${priceText(product, product.targetPrice)}`}
              </span>
            )}
          </p>
        )}
      </div>
      <PriceSpark product={product} />
      <div class="product-row-price">
        <PriceLabel product={product} />
        <span>{underPrice(product)}</span>
      </div>
      <button
        type="button"
        class={`icon-button${isChecking ? ' is-spinning' : ''}`}
        aria-label={`Check ${productName(product)} now`}
        title="Check now"
        disabled={isChecking || !!product.pausedReason}
        onClick={() => checkNow(product.id)}
      >
        <RefreshIcon />
      </button>
      <Menu
        label={`More actions for ${productName(product)}`}
        items={[
          {
            label: 'Open in the shop',
            icon: <ExternalIcon />,
            onSelect: () => void chrome.tabs.create({ url: product.url }),
          },
          product.pausedReason
            ? { label: 'Resume checks', icon: <PlayIcon />, onSelect: () => void resume(product) }
            : { label: 'Pause checks', icon: <PauseIcon />, onSelect: () => void pause(product) },
          null,
          { label: 'Stop tracking', icon: <TrashIcon />, isDanger: true, onSelect: onStop },
        ]}
      >
        <MoreIcon />
      </Menu>
    </li>
  );
}

function underPrice(product: TrackedProduct): string {
  if (product.currentPrice === null) return '';
  const lastRead = product.priceHistory.at(-1);
  if (lastRead && !isPriceCurrent(product)) return `Read ${timeAgo(lastRead.timestamp)}`;
  const change = priceChange(product);
  if (!change) return 'No change';
  const was = priceText(product, product.originalPrice!);
  return `${change.percent} ${change.isLower ? 'less' : 'more'} than ${was}`;
}
