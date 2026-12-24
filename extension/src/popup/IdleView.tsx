import type { ComponentChildren } from 'preact';
import type { DetectOnCurrentTabResponse } from '../shared/messages';
import type { ProductMeta, StoreProfile, TrackedProduct } from '../shared/types';
import { isCheaperAndAvailable } from '../domain/predicates';
import { Art } from '../ui/Art';
import { AlertIcon } from '../ui/icons';
import { PriceLabel } from '../ui/PriceLabel';
import { Thumb } from '../ui/Thumb';
import { dashboardUrl } from '../ui/product-actions';
import { needsAttention } from '../ui/product-issue';
import { priceText, shopName, variantLabel } from '../ui/product-text';

interface IdleViewProps {
  products: TrackedProduct[];
  metas: Record<string, ProductMeta>;
  stores: Record<string, StoreProfile>;
  error: DetectOnCurrentTabResponse['error'];
  onRetry: () => void;
  onPick: () => void;
}

const lastPriceAt = (product: TrackedProduct) => product.priceHistory.at(-1)?.timestamp ?? 0;

export function IdleView({ products, metas, stores, error, onRetry, onPick }: IdleViewProps) {
  const lower = products
    .filter(isCheaperAndAvailable)
    .sort((a, b) => lastPriceAt(b) - lastPriceAt(a));
  const attention = products.filter(needsAttention).length;

  return (
    <main class="pop-main">
      {error === 'not_scriptable' && products.length === 0 ? (
        <div class="flood on-bright pop-message is-first">
          <Art name="still" />
          <h1 class="is-loud">Track your first price</h1>
          <p>
            Open a product page in any shop and click KeenSense there. It saves the price and tells
            you when it drops.
          </p>
        </div>
      ) : error === 'not_scriptable' ? (
        <Message title="No product on this page">
          <p>Open a product page in a shop and click KeenSense there.</p>
        </Message>
      ) : error === 'probe_failed' ? (
        <Message title="This page cannot be read">
          <p>The browser does not let extensions read it. Open a product page in a shop.</p>
        </Message>
      ) : error === 'probe_timeout' ? (
        <Message title="The page did not answer in time">
          <p>It may still be loading.</p>
          <button type="button" class="button" onClick={onRetry}>
            Try again
          </button>
          <button type="button" class="button is-secondary" onClick={onPick}>
            Pick the price myself
          </button>
        </Message>
      ) : (
        <Message title="No price found here" art={<Art name="lens" />}>
          <p>If you see one on the page, click it there and KeenSense will track it.</p>
          <button type="button" class="button" onClick={onPick}>
            Pick the price
          </button>
        </Message>
      )}

      {attention > 0 && (
        <a
          class="notice is-attention on-bright"
          href={dashboardUrl('products?filter=attention')}
          target="_blank"
        >
          <AlertIcon />
          <span>
            {attention === 1 ? '1 product needs' : `${attention} products need`} your attention
          </span>
        </a>
      )}
      {lower.length > 0 && (
        <section>
          <h2>Cheaper now</h2>
          <ul class="pop-rows">
            {lower.map((product) => (
              <li key={product.id}>
                <a class="pop-row" href={product.url} target="_blank">
                  <Thumb src={metas[product.id]?.imageUrl} name={product.title} />
                  <span>
                    <span class="pop-row-title">{product.title}</span>
                    <span class="hint">
                      {[shopName(product, stores), variantLabel(product)]
                        .filter(Boolean)
                        .join(', ')}
                    </span>
                  </span>
                  <span class="pop-row-price">
                    <PriceLabel product={product} />
                    <span class="hint">was {priceText(product, product.originalPrice!)}</span>
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}

interface MessageProps {
  title: string;
  art?: ComponentChildren;
  children: ComponentChildren;
}

function Message({ title, art, children }: MessageProps) {
  return (
    <div class="flood on-bright pop-message">
      <div class="pop-message-title">
        <h1 class="is-loud">{title}</h1>
        {art}
      </div>
      {children}
    </div>
  );
}
