import { useRef } from 'preact/hooks';
import type { TrackedProduct } from '../shared/types';
import { hasKnownPrice } from '../shared/types';
import { isCheaperNow, isPriceCurrent } from '../domain/predicates';
import { ArrowUpIcon, OutOfStockIcon } from './icons';
import { BigPrice, Price } from './Price';
import { STOCK_LABEL, priceChange, priceText, stockNews } from './product-text';
import { formatDate, timeAgo } from './time';

function words(product: TrackedProduct): string {
  if (hasKnownPrice(product)) return priceText(product, product.currentPrice);
  const stock = product.currentStock ?? 'unknown';
  return stock === 'unknown' ? 'No price yet' : STOCK_LABEL[stock];
}

/** A mint tag only while the shop asks less than at the start; otherwise a plain price. */
export function PriceLabel({ product }: { product: TrackedProduct }) {
  const text = words(product);
  const isLower = isCheaperNow(product);
  const isWords = !hasKnownPrice(product);
  // The tag is put on in front of the user only when a check has just lowered the price.
  const first = useRef(text);
  const isNew = isLower && text !== first.current;
  return (
    <span
      key={text}
      class={`price-label${isLower ? ' is-lower' : ''}${isNew ? ' is-new' : ''}${isWords ? ' is-words' : ''}`}
    >
      <Price text={text} />
    </span>
  );
}

/** The price at full size, with the price it is compared to. */
export function PriceLarge({ product }: { product: TrackedProduct }) {
  const change = priceChange(product);
  const lastRead = product.priceHistory.at(-1);
  const stock = stockNews(product);
  return (
    <div
      class={`price-large on-bright${isCheaperNow(product) ? ' is-lower' : ''}${isPriceCurrent(product) ? '' : ' is-old'}`}
    >
      <BigPrice text={words(product)} isWords={!hasKnownPrice(product)} />
      {hasKnownPrice(product) && (
        <div class="price-evidence">
          {change && (
            <p>
              <b>
                {!change.isLower && <ArrowUpIcon size={14} />}
                {change.text} ({change.percent})
              </b>
            </p>
          )}
          <p>
            {change
              ? `Was ${priceText(product, product.originalPrice)} on ${formatDate(product.createdAt)}`
              : `Same as on ${formatDate(product.createdAt)}`}
          </p>
          {lastRead && <p>Read {timeAgo(lastRead.timestamp)}</p>}
          {stock && (
            <p class="stamp">
              <OutOfStockIcon size={14} />
              {stock}
              {product.lastStockChangedAt && ` since ${formatDate(product.lastStockChangedAt)}`}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
