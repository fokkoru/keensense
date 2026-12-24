import { useEffect, useRef } from 'preact/hooks';
import type { CatalogSnapshot, TrackedProduct } from '../../shared/types';
import { setListMembership, setTargetPrice } from '../../shared/storage';
import { extractDomain, normalizeUrl } from '../../shared/price';
import { isAvailable, isPriceCurrent } from '../../domain/predicates';
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CloseIcon,
  ExternalIcon,
  PauseIcon,
  PlayIcon,
  RefreshIcon,
  TrashIcon,
} from '../../ui/icons';
import { IssueNotice } from '../../ui/IssueNotice';
import { ListPicker } from '../../ui/ListPicker';
import { PriceChart } from '../../ui/PriceChart';
import { PriceLabel, PriceLarge } from '../../ui/PriceLabel';
import { TargetField } from '../../ui/TargetField';
import { Thumb } from '../../ui/Thumb';
import { priceChanges } from '../../ui/price-chart';
import { productNotes } from '../../ui/price-notes';
import { checkNow, pause, resume } from '../../ui/product-actions';
import { STOCK_LABEL, priceText, shopName, variantLabel } from '../../ui/product-text';
import { formatDate, timeAgo } from '../../ui/time';
import { hashLink } from '../tabs';
import { rowLinkId } from './ProductRow';

interface ProductDetailProps {
  product: TrackedProduct;
  snapshot: CatalogSnapshot;
  closeHref: string;
  productHref: (id: string) => string;
  onStop: () => void;
}

export function ProductDetail({
  product,
  snapshot,
  closeHref,
  productHref,
  onStop,
}: ProductDetailProps) {
  const { productLists: lists, settings } = snapshot;
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    headingRef.current?.focus();
    return () => document.getElementById(rowLinkId(product.id))?.focus();
  }, []);

  const meta = snapshot.productMetas[product.id];
  const isChecking = product.id in snapshot.activeChecks;
  const variant = variantLabel(product);
  const changes = priceChanges(product.priceHistory);
  const stockChanges = [...(product.stockHistory ?? [])].reverse();
  const otherOptions = snapshot.products.filter(
    (other) =>
      other !== product &&
      extractDomain(other.url) === extractDomain(product.url) &&
      (normalizeUrl(other.url) === normalizeUrl(product.url) ||
        (product.variantFamilyId && other.variantFamilyId === product.variantFamilyId))
  );
  const openShop = () => void chrome.tabs.create({ url: product.url });

  return (
    <article class="detail">
      <header class="detail-header">
        <Thumb src={meta?.imageUrl} name={product.title} />
        <div>
          <h2 ref={headingRef} tabIndex={-1}>
            {product.title}
          </h2>
          <p class="hint">
            <a href={hashLink('stores', { store: extractDomain(product.url) })}>
              {shopName(product, snapshot.storeProfiles)}
            </a>
            {variant && `, ${variant}`}
          </p>
        </div>
        <a class="icon-button" href={closeHref} aria-label="Close" title="Close">
          <CloseIcon />
        </a>
      </header>

      <div class="detail-actions">
        <a class="button" href={product.url} target="_blank">
          <ExternalIcon size={16} />
          Open in the shop
        </a>
        <button
          type="button"
          class={`button is-secondary${isChecking ? ' is-spinning' : ''}`}
          disabled={isChecking || !!product.pausedReason}
          onClick={() => checkNow(product.id)}
        >
          <RefreshIcon size={16} />
          {isChecking ? 'Checking' : 'Check now'}
        </button>
      </div>

      <IssueNotice
        product={product}
        isChecking={isChecking}
        repick={{ label: 'Open the page', run: openShop }}
      />

      <PriceLarge product={product} />
      <PriceChart product={product} height={140} hasPeriods />
      {productNotes(product, snapshot).map((note) => (
        <p key={note}>{note}</p>
      ))}

      {product.currentPrice !== null && (
        <section>
          <TargetField
            value={product.targetPrice}
            currentPrice={isPriceCurrent(product) ? product.currentPrice : null}
            currency={product.currency ?? ''}
            settings={settings}
            onChange={(target) => void setTargetPrice(product.id, target)}
          />
        </section>
      )}
      <section>
        <h3>Lists</h3>
        <ListPicker
          lists={lists}
          selectedIds={lists.filter((l) => l.productIds.includes(product.id)).map((l) => l.id)}
          onToggle={(id, isSelected) => void setListMembership(id, [product.id], isSelected)}
        />
      </section>

      {otherOptions.length > 0 && (
        <section>
          <h3>Other options you track</h3>
          <ul class="linked-products">
            {otherOptions.map((other) => (
              <li key={other.id}>
                <a href={productHref(other.id)}>{variantLabel(other) || other.title}</a>
                <span class="hint">
                  {!isAvailable(other.currentStock) && STOCK_LABEL[other.currentStock!]}
                </span>
                <PriceLabel product={other} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {changes.length > 0 && (
        <section>
          <h3>Price changes</h3>
          <table class="history">
            <thead class="visually-hidden">
              <tr>
                <th>Date</th>
                <th>Change</th>
                <th>Price</th>
              </tr>
            </thead>
            <tbody>
              {changes.map(({ price, timestamp }, i) => {
                const before = changes[i + 1]?.price;
                return (
                  <tr key={timestamp}>
                    <td>{formatDate(timestamp)}</td>
                    <td>
                      {before === undefined ? (
                        'First price'
                      ) : price < before ? (
                        <>
                          <ArrowDownIcon size={14} /> {priceText(product, before - price)} less
                        </>
                      ) : (
                        <>
                          <ArrowUpIcon size={14} /> {priceText(product, price - before)} more
                        </>
                      )}
                    </td>
                    <td>{priceText(product, price)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}
      {stockChanges.length > 0 && (
        <section>
          <h3>Stock</h3>
          <table class="history">
            <thead class="visually-hidden">
              <tr>
                <th>Date</th>
                <th>Stock</th>
              </tr>
            </thead>
            <tbody>
              {stockChanges.map(({ status, timestamp }) => (
                <tr key={timestamp}>
                  <td>{formatDate(timestamp)}</td>
                  <td>{STOCK_LABEL[status]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <section>
        <p>
          Added {formatDate(product.createdAt)}, checked {timeAgo(product.lastCheckedAt)}.{' '}
          <a href={hashLink('logs', { product: product.id })}>All checks of this product</a>
        </p>
        <div class="detail-actions">
          {product.pausedReason ? (
            <button
              type="button"
              class="button is-secondary is-small"
              onClick={() => void resume(product)}
            >
              <PlayIcon size={16} />
              Resume checks
            </button>
          ) : (
            <button
              type="button"
              class="button is-secondary is-small"
              onClick={() => void pause(product)}
            >
              <PauseIcon size={16} />
              Pause checks
            </button>
          )}
          <button type="button" class="button is-danger is-small" onClick={onStop}>
            <TrashIcon size={16} />
            Stop tracking
          </button>
        </div>
      </section>
    </article>
  );
}
