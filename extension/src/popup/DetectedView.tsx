import { useEffect, useState } from 'preact/hooks';
import type { DetectedProduct } from '../shared/messages';
import type { ExtensionSettings, ProductList } from '../shared/types';
import { extractDomain, observedAmount } from '../shared/price';
import { BackIcon } from '../ui/icons';
import { BigPrice } from '../ui/Price';
import { TargetField } from '../ui/TargetField';
import { Thumb } from '../ui/Thumb';
import { hasSiteAccess } from '../ui/product-actions';
import { variantLabel } from '../ui/product-text';
import { ListSection } from './ListSection';
import { observedPriceText } from './observed-price';
import { trackObservation } from './track';

interface DetectedViewProps {
  candidate: DetectedProduct;
  lists: ProductList[];
  settings: ExtensionSettings;
  onBack: (() => void) | undefined;
  onPick: () => void;
}

export function DetectedView({ candidate, lists, settings, onBack, onPick }: DetectedViewProps) {
  const { observation } = candidate;
  const [targetPrice, setTargetPrice] = useState<number>();
  const [listId, setListId] = useState<string>();
  const [state, setState] = useState<'ready' | 'saving' | 'failed'>('ready');
  const [hasAccess, setHasAccess] = useState(true);
  useEffect(() => void hasSiteAccess(observation.url).then(setHasAccess), [observation.url]);
  const variant = variantLabel({ variantAttributes: observation.variant.attributes });
  const shop = extractDomain(observation.url);
  const title = observation.title || shop;

  async function track() {
    setState('saving');
    const isSaved = await trackObservation({ ...observation, targetPrice, listId });
    setState(isSaved ? 'ready' : 'failed');
  }

  return (
    <main class="pop-main">
      <div class="flood on-bright">
        {onBack && (
          <button type="button" class="link-button pop-back" onClick={onBack}>
            <BackIcon size={16} />
            Back to the tracked option
          </button>
        )}
        <div class="pop-product">
          <Thumb src={observation.meta?.imageUrl} name={title} />
          <div>
            <h1>{title}</h1>
            <p class="hint">
              {shop}
              {variant && `, ${variant}`}
            </p>
          </div>
        </div>
        <BigPrice text={observedPriceText(observation)} />
      </div>
      <button type="button" class="link-button pop-wrong" onClick={onPick}>
        Wrong price or option? Pick it on the page
      </button>

      <section class="pop-section">
        <TargetField
          value={targetPrice}
          currentPrice={observedAmount(observation)}
          currency={observation.price.currency ?? ''}
          settings={settings}
          onChange={setTargetPrice}
        />
      </section>
      <ListSection
        lists={lists}
        selectedIds={listId ? [listId] : []}
        onToggle={(id, isSelected) => setListId(isSelected ? id : undefined)}
      />

      <div class="pop-foot">
        {state === 'failed' ? (
          <p role="alert">This price could not be read. Pick it on the page instead.</p>
        ) : (
          !hasAccess && (
            <p class="hint">
              The browser will ask if KeenSense may read {shop}. It needs that to check the price
              later.
            </p>
          )
        )}
        <button
          type="button"
          class="button"
          disabled={state === 'saving'}
          onClick={() => void track()}
        >
          {state === 'saving' ? 'Saving…' : 'Track this price'}
        </button>
      </div>
    </main>
  );
}
