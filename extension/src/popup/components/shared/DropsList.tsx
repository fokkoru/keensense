import type { TrackedProduct, ProductMeta } from '../../../shared/types';
import { formatPrice, extractDomain } from '../../../shared/price';
import { dropPercent } from '../../../domain/predicates';

interface DropsListProps {
  products: TrackedProduct[];
  metas: Record<string, ProductMeta>;
  variant?: 'default' | 'compact';
  onItemClick?: (product: TrackedProduct) => void;
}

export function DropsList({ products, metas, variant = 'default', onItemClick }: DropsListProps) {
  if (products.length === 0) {
    return <div class="drops-empty">No recent drops</div>;
  }

  return (
    <ul class="drops-list">
      {products.map((p) => {
        const meta = metas[p.id] ?? null;
        const pct =
          p.currentPrice !== null && p.originalPrice !== null
            ? dropPercent(p.originalPrice, p.currentPrice)
            : 0;

        if (variant === 'compact') {
          return (
            <li key={p.id}>
              <button
                type="button"
                class="drops-row drops-row--compact"
                onClick={() => onItemClick?.(p)}
              >
                <div class="drops-thumb">
                  {meta?.imageUrl ? (
                    <img src={meta.imageUrl} alt="" width="28" height="28" loading="lazy" />
                  ) : (
                    <span class="drops-thumb-placeholder" />
                  )}
                </div>
                <div class="drops-body">
                  <div class="drops-name" title={p.title}>
                    {p.title}
                  </div>
                  <div class="drops-meta">
                    <span class="tabular">
                      {p.currentPrice !== null && p.currency !== null
                        ? formatPrice(p.currentPrice, p.currency)
                        : '—'}
                    </span>
                    {p.originalPrice !== null && p.currency !== null && (
                      <span class="drops-was tabular">
                        was {formatPrice(p.originalPrice, p.currency)}
                      </span>
                    )}
                    {pct > 0 && <span class="drops-delta tabular">↓ {pct}%</span>}
                  </div>
                </div>
              </button>
            </li>
          );
        }

        return (
          <li key={p.id}>
            <button type="button" class="drops-row" onClick={() => onItemClick?.(p)}>
              <div class="drops-thumb">
                {meta?.imageUrl ? (
                  <img src={meta.imageUrl} alt="" width="36" height="36" loading="lazy" />
                ) : (
                  <span class="drops-thumb-placeholder" />
                )}
              </div>
              <div class="drops-body">
                <div class="drops-name" title={p.title}>
                  {p.title}
                </div>
                <div class="drops-domain">{extractDomain(p.url)}</div>
              </div>
              <div class="drops-price">
                <div class="drops-now">
                  {p.currentPrice !== null && p.currency !== null
                    ? formatPrice(p.currentPrice, p.currency)
                    : '—'}
                </div>
                {pct > 0 && <div class="drops-delta">↓ {pct}%</div>}
              </div>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
