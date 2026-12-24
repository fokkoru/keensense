import { useEffect, useState } from 'preact/hooks';
import type { CatalogSnapshot, TrackedProduct } from '../shared/types';
import { PRICE_CHECK_ALARM } from '../shared/messages';
import { setListMembership, setTargetPrice } from '../shared/storage';
import { isCheckable, isPriceCurrent } from '../domain/predicates';
import { IssueNotice } from '../ui/IssueNotice';
import { PriceChart } from '../ui/PriceChart';
import { PriceLarge } from '../ui/PriceLabel';
import { TargetField } from '../ui/TargetField';
import { Thumb } from '../ui/Thumb';
import { RefreshIcon } from '../ui/icons';
import { productNotes } from '../ui/price-notes';
import { checkNow } from '../ui/product-actions';
import { shopName, variantLabel } from '../ui/product-text';
import { needsAttention } from '../ui/product-issue';
import { timeAgo, timeUntil } from '../ui/time';
import { ListSection } from './ListSection';

interface TrackedViewProps {
  product: TrackedProduct;
  /** Everything tracked on this page: one product, or several sizes or colours of it. */
  options: TrackedProduct[];
  snapshot: CatalogSnapshot;
  /** The option selected on the page, when it is not one of those tracked. */
  newOption: { label: string; onOpen: () => void } | undefined;
  onSelectOption: (id: string) => void;
  onRepick: () => void;
}

export function TrackedView({
  product,
  options,
  snapshot,
  newOption,
  onSelectOption,
  onRepick,
}: TrackedViewProps) {
  const { productLists: lists, settings } = snapshot;
  const [nextRun, setNextRun] = useState<number>();
  useEffect(() => {
    void chrome.alarms.get(PRICE_CHECK_ALARM).then((alarm) => setNextRun(alarm?.scheduledTime));
  }, []);

  const isChecking = product.id in snapshot.activeChecks;
  const variant = variantLabel(product);
  const meta = snapshot.productMetas[product.id];

  const notice = (
    <IssueNotice
      product={product}
      isChecking={isChecking}
      repick={{ label: 'Pick the price', run: onRepick }}
    />
  );
  const isAttention = needsAttention(product);

  return (
    <main class="pop-main">
      <div class="flood on-bright">
        <div class="pop-product">
          <Thumb src={meta?.imageUrl} name={product.title} />
          <div>
            <h1>{product.title}</h1>
            <p class="hint">
              {shopName(product, snapshot.storeProfiles)}
              {options.length === 1 && variant && `, ${variant}`}
            </p>
          </div>
        </div>
        {options.length > 1 && (
          <div class="list-picker" role="group" aria-label="Tracked options">
            {options.map((option) => (
              <button
                key={option.id}
                type="button"
                class="choice"
                aria-pressed={option.id === product.id}
                onClick={() => onSelectOption(option.id)}
              >
                {variantLabel(option) || 'Any option'}
              </button>
            ))}
          </div>
        )}
        {newOption && (
          <p>
            The page shows {newOption.label}.{' '}
            <button type="button" class="link-button" onClick={newOption.onOpen}>
              Track it too
            </button>
          </p>
        )}
        {isAttention && notice}
        <PriceLarge product={product} />
      </div>
      {!isAttention && notice}
      <PriceChart product={product} height={64} />
      {productNotes(product, snapshot).map((note) => (
        <p key={note} class="hint">
          {note}
        </p>
      ))}

      {product.currentPrice !== null && (
        <section class="pop-section">
          <TargetField
            value={product.targetPrice}
            currentPrice={isPriceCurrent(product) ? product.currentPrice : null}
            currency={product.currency ?? ''}
            settings={settings}
            onChange={(target) => void setTargetPrice(product.id, target)}
          />
        </section>
      )}
      {isCheckable(product) && (
        <section class="pop-section pop-check">
          <p>
            {nextRun
              ? `Next check ${timeUntil(nextRun)}`
              : `Last check ${timeAgo(product.lastCheckedAt)}`}
          </p>
          <button
            type="button"
            class={`button is-secondary is-small${isChecking ? ' is-spinning' : ''}`}
            disabled={isChecking}
            onClick={() => checkNow(product.id)}
          >
            <RefreshIcon size={16} />
            {isChecking ? 'Checking' : 'Check now'}
          </button>
        </section>
      )}
      <ListSection
        lists={lists}
        selectedIds={lists.filter((l) => l.productIds.includes(product.id)).map((l) => l.id)}
        onToggle={(id, isSelected) => void setListMembership(id, [product.id], isSelected)}
      />
    </main>
  );
}
