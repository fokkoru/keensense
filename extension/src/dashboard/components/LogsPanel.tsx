import { useState } from 'preact/hooks';
import type { CatalogSnapshot, CheckLogEntry, TrackedProduct } from '../../shared/types';
import { SOURCE_LABELS } from '../../shared/extraction-labels';
import { extractDomain, formatPrice } from '../../shared/price';
import { Art } from '../../ui/Art';
import { MAX_LOGS_PER_PRODUCT } from '../../domain/constants';
import {
  AlertIcon,
  ArrowDownIcon,
  ArrowUpIcon,
  ChevronIcon,
  CloseIcon,
  RefreshIcon,
} from '../../ui/icons';
import { checkNow } from '../../ui/product-actions';
import { productName, shopName } from '../../ui/product-text';
import { formatDate } from '../../ui/time';
import { LAYER_LABEL, checkRows, failureText } from '../check-result';
import type { CheckRow } from '../check-result';
import { useCheckLogs } from '../hooks/use-check-logs';
import { matchesSearch } from '../product-filter';
import { hashLink } from '../tabs';
import { Facts } from './Facts';

const RESULT_FILTERS = {
  changed: {
    label: 'Price changed',
    matches: ({ result }: CheckRow) => result === 'lower' || result === 'higher',
  },
  failed: { label: 'Failed', matches: ({ result }: CheckRow) => result === 'failed' },
};
type ResultFilter = keyof typeof RESULT_FILTERS;

interface LogsPanelProps {
  snapshot: CatalogSnapshot;
  params: URLSearchParams;
  search: string;
}

export function LogsPanel({ snapshot, params, search }: LogsPanelProps) {
  const logs = useCheckLogs();
  const [isEveryDayShown, setIsEveryDayShown] = useState(false);
  if (!logs) return null;

  if (logs.length === 0) {
    return (
      <div class="empty has-art">
        <h1>No checks yet</h1>
        <p>The first one runs by itself after you track a product.</p>
        <Art name="clock" />
      </div>
    );
  }

  const { storeProfiles: stores } = snapshot;
  const link = (changes: Record<string, string | null>) => hashLink('logs', changes, params);
  const products = new Map(snapshot.products.map((product) => [product.id, product]));
  const product = products.get(params.get('product') ?? '');
  const store = params.get('store');
  const rawResult = params.get('result');
  const result =
    rawResult !== null && Object.hasOwn(RESULT_FILTERS, rawResult)
      ? (rawResult as ResultFilter)
      : null;
  const domains = [...new Set(snapshot.products.map((p) => extractDomain(p.url)))].sort();

  const inScope = checkRows(logs).filter(({ entry }) => {
    const checked = products.get(entry.productId);
    return (
      checked &&
      (!product || product.id === checked.id) &&
      (!store || extractDomain(checked.url) === store) &&
      matchesSearch(checked, shopName(checked, stores), search)
    );
  });
  const rows = result ? inScope.filter(RESULT_FILTERS[result].matches) : inScope;

  // The rows go from new to old.
  const days: [string, CheckRow[]][] = [];
  let dayStart = Infinity;
  for (const row of rows) {
    const { timestamp } = row.entry;
    if (timestamp < dayStart) {
      dayStart = new Date(timestamp).setHours(0, 0, 0, 0);
      days.push([formatDate(timestamp), []]);
    }
    days.at(-1)![1].push(row);
  }
  // All checks of all products can be thousands of rows. Those of one product are few.
  const isCut = !isEveryDayShown && !product && days.length > 1;
  const shownDays = isCut ? days.slice(0, 1) : days;
  const hiddenCount = rows.length - shownDays.reduce((sum, [, day]) => sum + day.length, 0);

  return (
    <section class="checks">
      <header class="panel-header">
        <div>
          <h1>Checks</h1>
          <p class="hint">
            What each visit to a shop found. The last {MAX_LOGS_PER_PRODUCT} are kept for each
            product.
          </p>
        </div>
      </header>

      <div class="toolbar">
        <div class="filters" role="group" aria-label="Filter">
          <a href={link({ result: null })} aria-current={result ? undefined : 'true'}>
            All <span>{inScope.length}</span>
          </a>
          {(Object.keys(RESULT_FILTERS) as ResultFilter[]).map((key) => (
            <a
              key={key}
              href={link({ result: key })}
              aria-current={key === result ? 'true' : undefined}
            >
              {RESULT_FILTERS[key].label}{' '}
              <span>{inScope.filter(RESULT_FILTERS[key].matches).length}</span>
            </a>
          ))}
          {product && (
            <a class="is-store" href={link({ product: null })}>
              {productName(product)}
              <CloseIcon size={14} />
              <span class="visually-hidden">Show every product</span>
            </a>
          )}
        </div>
        <label class="sort">
          Store
          <select
            value={store ?? ''}
            onChange={(e) => (location.hash = link({ store: e.currentTarget.value || null }))}
          >
            <option value="">All stores</option>
            {domains.map((domain) => (
              <option key={domain} value={domain}>
                {stores[domain]?.name ?? domain}
              </option>
            ))}
          </select>
        </label>
      </div>

      {rows.length === 0 && (
        <div class="empty">
          <h2>No check matches</h2>
          <p>Choose another filter or change the search.</p>
        </div>
      )}
      {shownDays.map(([day, dayRows]) => (
        <section key={day} class="receipt">
          <h2>{day}</h2>
          {dayRows.map((row) => (
            <Check key={row.entry.id} row={row} product={products.get(row.entry.productId)!} />
          ))}
        </section>
      ))}
      {hiddenCount > 0 && (
        <button type="button" class="button is-secondary" onClick={() => setIsEveryDayShown(true)}>
          Show {hiddenCount} earlier {hiddenCount === 1 ? 'check' : 'checks'}
        </button>
      )}
    </section>
  );
}

function Check({ row, product }: { row: CheckRow; product: TrackedProduct }) {
  const [isOpen, setIsOpen] = useState(false);
  const { entry } = row;
  return (
    <details class="check" onToggle={(e) => setIsOpen(e.currentTarget.open)}>
      <summary>
        <ChevronIcon size={16} />
        <time dateTime={new Date(entry.timestamp).toISOString()}>
          {new Date(entry.timestamp).toLocaleTimeString([], { timeStyle: 'short' })}
        </time>
        <span class="check-title">{productName(product)}</span>
        <ResultText row={row} product={product} />
        <span class="check-price">
          {entry.resultPrice !== null && checkedPrice(entry, product, entry.resultPrice)}
        </span>
      </summary>
      {isOpen && <CheckDetail entry={entry} product={product} />}
    </details>
  );
}

/** The shop may have shown another currency then. */
function checkedPrice(entry: CheckLogEntry, product: TrackedProduct, amount: number): string {
  return formatPrice(amount, entry.resultCurrency ?? product.currency ?? '');
}

function ResultText({ row, product }: { row: CheckRow; product: TrackedProduct }) {
  const { entry, result, previousPrice } = row;
  const difference = () =>
    checkedPrice(entry, product, Math.abs(entry.resultPrice! - previousPrice!));
  switch (result) {
    case 'failed':
      return (
        <span class="tag is-attention">
          <AlertIcon size={14} />
          {failureText(entry)}
        </span>
      );
    case 'lower':
      return (
        <span class="tag">
          <ArrowDownIcon size={14} />
          {difference()} less
        </span>
      );
    case 'higher':
      return (
        <span class="tag">
          <ArrowUpIcon size={14} />
          {difference()} more
        </span>
      );
    case 'same':
      return <span class="tag is-quiet">No change</span>;
    case 'first':
      return <span class="tag is-quiet">First price</span>;
    case 'other_currency':
      return <span class="tag is-quiet">Another currency than before</span>;
    case 'no_price':
      return <span class="tag is-quiet">Page read, no price saved</span>;
  }
}

function CheckDetail({ entry, product }: { entry: CheckLogEntry; product: TrackedProduct }) {
  const layers = entry.layersAttempted?.length ? entry.layersAttempted : [entry.acquisitionLayer];
  const profile = entry.technicalProfile;
  const facts: [string, string | undefined][] = [
    ['Started by', entry.triggeredBy === 'alarm' ? 'schedule' : entry.triggeredBy && 'you'],
    ['Page loaded by', layers.map((layer) => LAYER_LABEL[layer]).join(', then ')],
    ['Took', entry.durationMs === undefined ? undefined : `${entry.durationMs} ms`],
    ['HTTP status', entry.httpStatus?.toString()],
    ['Error', entry.errorDetail],
    ['Shop platform', profile?.platform ?? undefined],
    ['Bot protection', profile?.botProtection.join(', ')],
  ];

  return (
    <div class="check-detail">
      <Facts facts={facts} />
      {entry.attempts.length > 0 && (
        <div>
          <h3>Where it looked for the price</h3>
          {entry.attempts.map((attempt, i) => {
            const raw = attempt.rawData ?? attempt.error;
            const found = attempt.success
              ? [attempt.price, attempt.currency].filter(Boolean).join(' ') || 'found'
              : 'nothing';
            return raw ? (
              <details key={i} class="attempt">
                <summary>
                  <ChevronIcon size={14} /> {SOURCE_LABELS[attempt.method]}: <b>{found}</b>
                </summary>
                <pre>{raw}</pre>
              </details>
            ) : (
              <p key={i} class="attempt">
                {SOURCE_LABELS[attempt.method]}: <b>{found}</b>
              </p>
            );
          })}
        </div>
      )}
      {entry.htmlSnippet && (
        <details class="attempt">
          <summary>
            <ChevronIcon size={14} /> Start of the page
          </summary>
          <pre>{entry.htmlSnippet}</pre>
        </details>
      )}
      <div class="detail-actions">
        <a class="button is-secondary is-small" href={hashLink('products', { id: product.id })}>
          Show the product
        </a>
        <button
          type="button"
          class="button is-secondary is-small"
          disabled={!!product.pausedReason}
          onClick={() => checkNow(product.id)}
        >
          <RefreshIcon size={16} />
          Check now
        </button>
      </div>
    </div>
  );
}
