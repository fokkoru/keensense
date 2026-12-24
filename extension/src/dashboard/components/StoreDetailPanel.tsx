import { useEffect, useRef, useState } from 'preact/hooks';
import type { ExtractionMethod, TrackedProduct, StoreProfile } from '../../shared/types';
import {
  jsonLdQualityLabel,
  bestMethod,
  sourceLabel,
  dropCadence,
  dropCadenceLabel,
  analysisSourceToTier,
  storeLogoColor,
} from '../store-formatters';
import { SOURCE_LABELS } from '../../shared/extraction-labels';
import { LogsIcon } from '../../popup/components/shared/icons';

interface StoreDetailPanelProps {
  domain: string;
  profile: StoreProfile;
  products: TrackedProduct[];
  isPending: boolean;
  onClose: () => void;
  onReanalyze: () => void;
  onViewLogs: () => void;
  onSaveNotes: (notes: string) => Promise<void>;
  triggerRef?: preact.RefObject<HTMLElement | null>;
}

const CloseIcon = (
  <svg
    width="14"
    height="14"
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

const NOTES_DEBOUNCE_MS = 500;

export function StoreDetailPanel({
  domain,
  profile,
  products,
  isPending,
  onClose,
  onReanalyze,
  onViewLogs,
  onSaveNotes,
  triggerRef,
}: StoreDetailPanelProps) {
  const intelligence = profile.intelligence;
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [notes, setNotes] = useState(profile.notes ?? '');
  const notesTimerRef = useRef<number | null>(null);

  function handleNotesInput(value: string) {
    setNotes(value);
    if (notesTimerRef.current) {
      window.clearTimeout(notesTimerRef.current);
    }
    notesTimerRef.current = window.setTimeout(() => {
      void onSaveNotes(value);
    }, NOTES_DEBOUNCE_MS);
  }

  useEffect(() => {
    return () => {
      if (notesTimerRef.current) window.clearTimeout(notesTimerRef.current);
    };
  }, []);

  useEffect(() => {
    setNotes(profile.notes ?? '');
  }, [profile.notes]);

  useEffect(() => {
    closeRef.current?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);

    const trigger = triggerRef?.current;
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      trigger?.focus();
    };
  }, [onClose, triggerRef]);

  const cadence = dropCadence(products);
  const tier = intelligence ? analysisSourceToTier(intelligence.analysisSource) : null;
  const initial = (profile.name ?? domain).charAt(0).toUpperCase();

  return (
    <div
      class="sx-expand-panel sx-detail-wide"
      role="region"
      aria-labelledby="store-detail-title"
      ref={panelRef}
    >
      <div class="sx-detail-head">
        {profile.logoUrl ? (
          <img src={profile.logoUrl} alt="" width={40} height={40} class="sx-detail-logo" />
        ) : (
          <div
            class="sx-detail-logo"
            style={{ background: storeLogoColor(domain) }}
            aria-hidden="true"
          >
            {initial}
          </div>
        )}
        <div class="sx-detail-identity">
          <div id="store-detail-title" class="sx-detail-title">
            {profile.name ?? domain}
          </div>
          <div class="sx-detail-sub tabular">{domain}</div>
        </div>
        {tier && (
          <div class="sx-detail-tier-row">
            <span class={`tier-badge ${tier.className}`}>{tier.label}</span>
          </div>
        )}
        <button class="sx-detail-action" onClick={onViewLogs}>
          <LogsIcon size={13} />
          View logs
        </button>
        <button class="sx-detail-close" onClick={onClose} aria-label="Close" ref={closeRef}>
          {CloseIcon}
        </button>
      </div>

      {isPending && (
        <div class="analyzing-indicator">
          <div class="analyzing-spinner" />
          Analyzing store...
        </div>
      )}

      <div class="sx-detail-grid">
        {/* PRODUCTS */}
        <section class="sx-sec sx-sec-products">
          <div class="sx-sec-head">
            <span class="sx-sec-title">Products</span>
            <span class="sx-sec-count tabular">{products.length}</span>
          </div>
          {products.length === 0 ? (
            <div class="sx-empty-row">No tracked products</div>
          ) : (
            <ul class="sx-prod-list">
              {products.slice(0, 5).map((p) => (
                <li key={p.id} class="sx-prod-row">
                  <span class="sx-prod-name">{p.title}</span>
                  {p.currentPrice !== null && p.currency && (
                    <span class="sx-prod-price tabular">
                      {p.currency}
                      {p.currentPrice.toFixed(2)}
                    </span>
                  )}
                </li>
              ))}
              {products.length > 5 && <li class="sx-prod-more">+ {products.length - 5} more</li>}
            </ul>
          )}
        </section>

        {/* EXTRACTION PERFORMANCE */}
        {intelligence && (
          <section class="sx-sec sx-sec-extract">
            <div class="sx-sec-head">
              <span class="sx-sec-title">Extraction performance</span>
            </div>
            <div class="sx-perf-top">
              <div class="sx-perf-cell">
                <div class="sx-perf-lbl">Best method</div>
                <div class="sx-perf-val">{bestMethod(intelligence.methodSuccessRates)}</div>
              </div>
              <div class="sx-perf-cell">
                <div class="sx-perf-lbl">Platform confidence</div>
                <div class="sx-perf-val tabular">{intelligence.platformConfidence}%</div>
              </div>
            </div>
            {Object.keys(intelligence.methodSuccessRates).length > 0 && (
              <>
                <div class="sx-perf-lbl" style={{ marginTop: '12px' }}>
                  Method success rates
                </div>
                <div class="sx-rates">
                  {Object.entries(intelligence.methodSuccessRates).map(
                    ([method, data]) =>
                      data && (
                        <div key={method} class="sx-rate-row">
                          <span class="sx-rate-id">
                            {SOURCE_LABELS[method as ExtractionMethod] ?? method}
                          </span>
                          <div class="sx-bar">
                            <div
                              class="sx-bar-fill"
                              style={{
                                width: `${data.total > 0 ? (data.success / data.total) * 100 : 0}%`,
                              }}
                            />
                          </div>
                          <span class="sx-rate-count tabular">
                            {data.success}/{data.total}
                          </span>
                        </div>
                      )
                  )}
                </div>
              </>
            )}
            {profile.domainRecipe && (
              <div class="sx-kv" style={{ marginTop: '10px' }}>
                <div class="sx-kv-k">Domain recipe</div>
                <div class="sx-kv-v">{profile.domainRecipeConfidence ?? 0}% confidence</div>
              </div>
            )}
          </section>
        )}

        {/* DATA QUALITY */}
        {intelligence && (
          <section class="sx-sec sx-sec-quality">
            <div class="sx-sec-head">
              <span class="sx-sec-title">Data quality</span>
            </div>
            <div class="sx-kv-grid">
              <div class="sx-kv">
                <div class="sx-kv-k">Structured listing</div>
                <div
                  class={`sx-kv-v ${
                    intelligence.jsonLdQuality === 'full'
                      ? 'good'
                      : intelligence.jsonLdQuality === 'partial'
                        ? 'warn'
                        : 'dim'
                  }`}
                >
                  {jsonLdQualityLabel(intelligence.jsonLdQuality)}
                </div>
              </div>
              <div class="sx-kv">
                <div class="sx-kv-k">Price format</div>
                <div class="sx-kv-v">{intelligence.priceFormat}</div>
              </div>
              <div class="sx-kv">
                <div class="sx-kv-k">Has list price</div>
                <div class="sx-kv-v">{intelligence.hasListPrice ? 'Yes' : 'No'}</div>
              </div>
              <div class="sx-kv">
                <div class="sx-kv-k">Has availability</div>
                <div class="sx-kv-v">
                  {intelligence.structuredDataHasAvailability ? 'Yes' : 'No'}
                </div>
              </div>
              {intelligence.listPriceSelector && (
                <div class="sx-kv sx-kv--full">
                  <div class="sx-kv-k">List price selector</div>
                  <div class="sx-kv-v sx-kv-v--mono">{intelligence.listPriceSelector}</div>
                </div>
              )}
            </div>
          </section>
        )}

        {/* TECHNICAL PROFILE */}
        {profile.technical && (
          <section class="sx-sec sx-sec-tech">
            <div class="sx-sec-head">
              <span class="sx-sec-title">Technical profile</span>
            </div>
            <div class="sx-kv-grid">
              <div class="sx-kv">
                <div class="sx-kv-k">Platform</div>
                <div class="sx-kv-v">{profile.technical.platform ?? '—'}</div>
              </div>
              <div class="sx-kv">
                <div class="sx-kv-k">Framework</div>
                <div class="sx-kv-v">{profile.technical.framework ?? '—'}</div>
              </div>
              <div class="sx-kv">
                <div class="sx-kv-k">CDN</div>
                <div class="sx-kv-v">{profile.technical.cdn ?? '—'}</div>
              </div>
              <div class="sx-kv">
                <div class="sx-kv-k">Bot protection</div>
                <div class="sx-kv-v">
                  {profile.technical.botProtection.length > 0
                    ? profile.technical.botProtection.join(', ')
                    : '—'}
                </div>
              </div>
              <div class="sx-kv">
                <div class="sx-kv-k">Fetch status</div>
                <div class={`sx-kv-v ${profile.technical.backgroundFetchBlocked ? 'bad' : 'good'}`}>
                  {profile.technical.backgroundFetchBlocked ? 'Blocked' : 'OK'}
                </div>
              </div>
              <div class="sx-kv">
                <div class="sx-kv-k">Extraction stats</div>
                <div class="sx-kv-v tabular">
                  {profile.technical.extractionSuccessCount} ok /{' '}
                  {profile.technical.extractionFailureCount} fail
                </div>
              </div>
            </div>
          </section>
        )}

        {/* ANALYSIS INFO */}
        <section class="sx-sec sx-sec-analysis">
          <div class="sx-sec-head">
            <span class="sx-sec-title">Analysis info</span>
          </div>
          <div class="sx-kv-grid">
            {intelligence && (
              <>
                <div class="sx-kv">
                  <div class="sx-kv-k">Source</div>
                  <div class="sx-kv-v">{sourceLabel(intelligence.analysisSource)}</div>
                </div>
                <div class="sx-kv">
                  <div class="sx-kv-k">Business analyzed</div>
                  <div class="sx-kv-v tabular">
                    {new Date(intelligence.businessAnalyzedAt).toLocaleDateString()}
                  </div>
                </div>
                <div class="sx-kv">
                  <div class="sx-kv-k">Operational</div>
                  <div class="sx-kv-v tabular">
                    {new Date(intelligence.operationalAnalyzedAt).toLocaleDateString()}
                  </div>
                </div>
              </>
            )}
            <div class="sx-kv">
              <div class="sx-kv-k">Drop cadence</div>
              <div class={`sx-kv-v ${cadence === 'insufficient' ? 'dim' : ''}`}>
                {dropCadenceLabel(cadence)}
              </div>
            </div>
          </div>
          <button class="sx-reanalyze" onClick={onReanalyze}>
            Re-analyze
          </button>
        </section>

        {/* NOTES */}
        <section class="sx-sec sx-sec-notes">
          <div class="sx-sec-head">
            <span class="sx-sec-title">Notes</span>
          </div>
          <textarea
            class="sx-notes-input"
            placeholder="Add a note about this store…"
            value={notes}
            onInput={(e) => handleNotesInput((e.target as HTMLTextAreaElement).value)}
            rows={3}
          />
        </section>
      </div>
    </div>
  );
}
