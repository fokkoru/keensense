import type {
  TrackedProduct,
  ProductEnrichment,
  ProductMeta,
  ProductList,
  StoreProfile,
} from '../../shared/types';
import { stripVariantSuffix } from '../family-grouping';
import { DashboardProductRow } from './DashboardProductRow';

interface FamilyCardProps {
  products: TrackedProduct[];
  productMetas: Record<string, ProductMeta>;
  enrichments: Record<string, ProductEnrichment>;
  storeProfiles: Record<string, StoreProfile>;
  productLists: ProductList[];
  activeChecks: Set<string>;
  onRefresh: (id: string) => void;
  onTogglePause: (id: string) => void;
  onRemove: (id: string) => void;
  onViewLogs: (id: string) => void;
  onToggleList: (productId: string, listId: string) => void;
  onGrantPermission: (product: TrackedProduct) => void;
  onTrackAnotherVariant: (product: TrackedProduct) => void;
}

export function FamilyCard({
  products,
  productMetas,
  enrichments,
  storeProfiles,
  productLists,
  activeChecks,
  onRefresh,
  onTogglePause,
  onRemove,
  onViewLogs,
  onToggleList,
  onGrantPermission,
  onTrackAnotherVariant,
}: FamilyCardProps) {
  const sorted = [...products].sort((a, b) => byVariantKey(a).localeCompare(byVariantKey(b)));
  const head = sorted[0];
  const headDomain = extractHost(head.url);
  const familyTitle = stripVariantSuffix(head.title, head.variantAttributes);

  return (
    <div class="family-card">
      <div class="family-card-head">
        <div class="family-card-title">
          <strong>{familyTitle}</strong>
          <span class="family-card-meta">
            {headDomain} · {products.length} variants
          </span>
        </div>
        <button
          type="button"
          class="family-card-add"
          onClick={() => onTrackAnotherVariant(head)}
          title="Open the product page to track another variant"
        >
          + Track another variant
        </button>
      </div>
      <div class="family-card-variants">
        {sorted.map((p) => {
          const domain = extractHost(p.url);
          return (
            <DashboardProductRow
              key={p.id}
              product={p}
              meta={productMetas[p.id] ?? null}
              enrichment={enrichments[p.id] ?? null}
              lists={productLists.filter((l) => l.productIds.includes(p.id))}
              allLists={productLists}
              storeProfile={storeProfiles[domain] ?? null}
              isChecking={activeChecks.has(p.id)}
              onRefresh={() => onRefresh(p.id)}
              onTogglePause={() => onTogglePause(p.id)}
              onRemove={() => onRemove(p.id)}
              onViewLogs={() => onViewLogs(p.id)}
              onToggleList={(listId) => onToggleList(p.id, listId)}
              onGrantPermission={() => onGrantPermission(p)}
            />
          );
        })}
      </div>
    </div>
  );
}

function byVariantKey(p: TrackedProduct): string {
  if (!p.variantAttributes) return '';
  return Object.entries(p.variantAttributes)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');
}

function extractHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}
