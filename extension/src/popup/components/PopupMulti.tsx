import { useMemo, useState } from 'preact/hooks';
import type { DetectedProduct } from '../../shared/messages';
import { formatPrice, observedAmount, parseMoney } from '../../shared/price';
import { CrosshairIcon, SparkleIcon, StarIcon } from './shared/icons';

export type MultiSort = 'name' | 'price-asc' | 'price-desc';

interface PopupMultiProps {
  candidates: DetectedProduct[];
  onSelect: (candidate: DetectedProduct) => void;
  onSkip: () => void;
}

const SORT_LABELS: Record<MultiSort, string> = {
  name: 'Name',
  'price-asc': 'Price · low to high',
  'price-desc': 'Biggest drop',
};

const SORT_OPTIONS: MultiSort[] = ['price-desc', 'price-asc', 'name'];

export function sortCandidates(list: DetectedProduct[], sort: MultiSort): DetectedProduct[] {
  const copy = [...list];
  if (sort === 'name') {
    copy.sort((a, b) => (a.observation.title ?? '').localeCompare(b.observation.title ?? ''));
  } else {
    copy.sort((a, b) => {
      const pa = observedAmount(a.observation) ?? Number.POSITIVE_INFINITY;
      const pb = observedAmount(b.observation) ?? Number.POSITIVE_INFINITY;
      return sort === 'price-asc' ? pa - pb : pb - pa;
    });
  }
  return copy;
}

export function PopupMulti({ candidates, onSelect, onSkip }: PopupMultiProps) {
  const [sort, setSort] = useState<MultiSort>('price-desc');
  const [selectedIndex, setSelectedIndex] = useState(0);

  const sorted = useMemo(() => sortCandidates(candidates, sort), [candidates, sort]);
  const selected = sorted[selectedIndex] ?? sorted[0];

  function cycleSort() {
    const idx = SORT_OPTIONS.indexOf(sort);
    setSort(SORT_OPTIONS[(idx + 1) % SORT_OPTIONS.length]);
    setSelectedIndex(0);
  }

  return (
    <div class="pstate-multi">
      <div class="pstate-multi-content">
        <div class="pstate-multi-head">
          <CrosshairIcon size={12} />
          <span class="pstate-multi-count">{candidates.length} products detected</span>
          <span class="pstate-multi-spacer" />
          <button
            type="button"
            class="pstate-multi-sort"
            onClick={cycleSort}
            title="Cycle sort order"
          >
            Sort · {SORT_LABELS[sort]}
          </button>
        </div>

        <div class="pstate-multi-list" role="radiogroup" aria-label="Detected products">
          {sorted.map((c, i) => {
            const obs = c.observation;
            const priceText = obs.price.text ?? '';
            const parsed = observedAmount(obs);
            const listPriceText = obs.detectedSignals?.discount?.listPrice ?? null;
            const list = listPriceText
              ? parseMoney(listPriceText, { isoCurrency: obs.price.currency }).amount
              : null;
            const priceLabel =
              parsed !== null && obs.price.currency
                ? formatPrice(parsed, obs.price.currency)
                : priceText;
            const active = i === selectedIndex;
            const dropPct =
              parsed !== null && list !== null && list > parsed
                ? Math.round(((list - parsed) / list) * 100)
                : null;
            const title = obs.title ?? 'Untitled';
            const imageUrl = obs.meta?.imageUrl ?? null;
            return (
              <label key={`${title}-${i}`} class={`pstate-multi-row${active ? ' active' : ''}`}>
                <input
                  type="radio"
                  name="keensense-multi-candidate"
                  checked={active}
                  onChange={() => setSelectedIndex(i)}
                />
                <span class="pstate-multi-radio" aria-hidden="true" />
                <div class="pstate-multi-thumb">
                  {imageUrl ? (
                    <img src={imageUrl} alt="" width="40" height="40" loading="lazy" />
                  ) : (
                    <span class="pstate-multi-thumb-placeholder" aria-hidden="true" />
                  )}
                </div>
                <div class="pstate-multi-body">
                  <div class="pstate-multi-title">{title}</div>
                </div>
                <div class="pstate-multi-price">
                  <div class="pstate-multi-now tabular">{priceLabel}</div>
                  {dropPct !== null && <div class="pstate-multi-delta tabular">-{dropPct}%</div>}
                </div>
              </label>
            );
          })}
        </div>

        <div class="pstate-multi-hint">
          <SparkleIcon size={10} strokeWidth={2.5} />
          <span>
            KeenSense auto-detects all Schema.org Products on the page. Pick the one you meant.
          </span>
        </div>
      </div>

      <div class="pop-foot">
        <div class="pop-foot-left" />
        <div class="pstate-multi-actions">
          <button type="button" class="pstate-multi-skip" onClick={onSkip}>
            Skip
          </button>
          <button
            type="button"
            class="btn btn-primary pop-foot-cta"
            onClick={() => selected && onSelect(selected)}
            disabled={!selected}
          >
            <StarIcon size={12} />
            Track selection
          </button>
        </div>
      </div>
    </div>
  );
}
