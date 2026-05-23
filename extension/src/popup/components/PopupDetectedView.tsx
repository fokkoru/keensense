import { useMemo, useState } from 'preact/hooks';
import type { ProductList } from '../../shared/types';
import type { DetectedProduct, DetectOnCurrentTabResponse } from '../../shared/messages';
import { MSG } from '../../shared/messages';
import { formatPrice, extractDomain, parsePrice } from '../../shared/price';
import { ChevronIcon, StarIcon } from './shared/icons';

interface PopupDetectedViewProps {
  candidate: DetectedProduct;
  probe: DetectOnCurrentTabResponse;
  lists: ProductList[];
  onClose: () => void;
  onPickManually: () => void;
}

const TARGET_DISCOUNT_PCTS = [5, 10, 15] as const;

export function PopupDetectedView({
  candidate,
  probe,
  lists,
  onClose,
  onPickManually,
}: PopupDetectedViewProps) {
  const [selectedListId, setSelectedListId] = useState<string | null>(null);
  const [tracking, setTracking] = useState(false);
  const [targetOpen, setTargetOpen] = useState(true);
  const [targetPrice, setTargetPrice] = useState<number | null>(null);

  const pickable = lists.slice(0, 5);
  const host = probe.host || extractDomain(probe.url);
  const selected = lists.find((l) => l.id === selectedListId) ?? null;
  const observation = candidate.observation;
  const parsedPrice = observation.price.text ? parsePrice(observation.price.text) : null;
  const variantAttributes = observation.variant.attributes;
  const hasVariant = Object.keys(variantAttributes).length > 0;

  const targetSuggestions = useMemo(() => {
    if (parsedPrice === null) return [];
    return TARGET_DISCOUNT_PCTS.map((pct) => ({
      pct,
      value: Math.round(parsedPrice * (1 - pct / 100)),
    }));
  }, [parsedPrice]);

  async function handleTrack() {
    if (tracking) return;
    setTracking(true);
    // Request host access from this user gesture so background checks work.
    // Track regardless of the result — creation-time marking handles a denial.
    try {
      await chrome.permissions.request({ origins: [new URL(probe.url).origin + '/*'] });
    } catch {
      /* non-http URL — nothing to request */
    }
    const enriched = {
      ...observation,
      ...(selectedListId ? { listId: selectedListId } : {}),
      ...(targetPrice !== null ? { targetPrice } : {}),
    };
    const response = await chrome.runtime.sendMessage({
      type: MSG.ELEMENT_SELECTED,
      observation: enriched,
    });
    if (response?.ok) onClose();
    else setTracking(false);
  }

  return (
    <div class="detected-view">
      <div class="detected-body">
        <div class="detected-banner">
          <span class="detected-pulse" aria-hidden="true" />
          <span class="detected-text">
            <strong>Product auto-detected</strong>
          </span>
          <button
            type="button"
            class="detected-banner-action"
            onClick={onPickManually}
            title="Pick the price element yourself"
          >
            Pick manually
          </button>
        </div>

        <div class="identity-row">
          {observation.meta?.imageUrl ? (
            <img
              class="identity-thumb"
              src={observation.meta.imageUrl}
              alt=""
              width="52"
              height="52"
              loading="lazy"
            />
          ) : (
            <div class="identity-thumb identity-thumb-placeholder" aria-hidden="true" />
          )}
          <div class="identity-text">
            <div class="identity-title">{observation.title ?? ''}</div>
            <div class="identity-meta">
              {host}
              {observation.price.currency && parsedPrice !== null && (
                <>
                  <span class="identity-sep">·</span>
                  <span class="tabular">
                    {formatPrice(parsedPrice, observation.price.currency)}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        {hasVariant && (
          <VariantChipStrip attributes={variantAttributes} onLooksWrong={onPickManually} />
        )}

        {lists.length > 0 && (
          <div class="detected-picker">
            <div class="detected-picker-label">Add to list</div>
            <div class="detected-picker-chips">
              {pickable.map((l) => (
                <button
                  key={l.id}
                  class={`detected-pick-chip${l.id === selectedListId ? ' detected-pick-chip--active' : ''}`}
                  onClick={() => setSelectedListId(l.id === selectedListId ? null : l.id)}
                >
                  <span
                    class="detected-pick-dot"
                    style={l.color ? `background:${l.color}` : undefined}
                  />
                  {l.name}
                </button>
              ))}
              <button
                class="detected-pick-chip detected-pick-chip--new"
                onClick={() =>
                  chrome.tabs.create({ url: chrome.runtime.getURL('dashboard.html#lists') })
                }
                title="Create a list in the dashboard"
              >
                + New
              </button>
            </div>
          </div>
        )}

        {targetSuggestions.length > 0 && observation.price.currency && (
          <TargetPanel
            currency={observation.price.currency}
            suggestions={targetSuggestions}
            targetPrice={targetPrice}
            open={targetOpen}
            onToggle={() => setTargetOpen((v) => !v)}
            onSelect={setTargetPrice}
          />
        )}
      </div>

      <div class="pop-foot">
        <div class="pop-foot-left">
          {selected ? (
            <>
              Into{' '}
              <strong style={selected.color ? `color:${selected.color}` : undefined}>
                {selected.name}
              </strong>
            </>
          ) : lists.length > 0 ? (
            'Pick a list (optional)'
          ) : null}
        </div>
        <button class="btn btn-primary pop-foot-cta" onClick={handleTrack} disabled={tracking}>
          <StarIcon size={12} />
          {tracking ? 'Tracking…' : 'Track this'}
        </button>
      </div>
    </div>
  );
}

interface VariantChipStripProps {
  attributes: Record<string, string>;
  onLooksWrong: () => void;
}

function VariantChipStrip({ attributes, onLooksWrong }: VariantChipStripProps) {
  const entries = Object.entries(attributes).sort(([a], [b]) => a.localeCompare(b));
  return (
    <div class="detected-variant-strip">
      <span class="detected-variant-label">Tracking:</span>
      {entries.map(([k, v]) => (
        <span key={k} class="detected-variant-chip">
          <strong>{capitalize(k)}:</strong> {v}
        </span>
      ))}
      <button type="button" class="detected-variant-edit" onClick={onLooksWrong}>
        Looks wrong?
      </button>
    </div>
  );
}

function capitalize(s: string): string {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

interface TargetPanelProps {
  currency: string;
  suggestions: Array<{ pct: number; value: number }>;
  targetPrice: number | null;
  open: boolean;
  onToggle: () => void;
  onSelect: (value: number | null) => void;
}

function TargetPanel({
  currency,
  suggestions,
  targetPrice,
  open,
  onToggle,
  onSelect,
}: TargetPanelProps) {
  return (
    <div class="pstate-target">
      <button type="button" class="pstate-target-head" onClick={onToggle} aria-expanded={open}>
        <span class="pstate-target-label">Alert me at target price</span>
        <ChevronIcon expanded={open} />
      </button>
      {open && (
        <div class="pstate-target-body">
          <div class="pstate-target-suggest">
            <button
              type="button"
              class={`pstate-sug${targetPrice === null ? ' active' : ''}`}
              onClick={() => onSelect(null)}
            >
              Any drop
            </button>
            {suggestions.map(({ pct, value }) => (
              <button
                key={pct}
                type="button"
                class={`pstate-sug${targetPrice === value ? ' active' : ''}`}
                onClick={() => onSelect(value)}
                title={`${pct}% below current`}
              >
                &lt; {formatPrice(value, currency)}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
