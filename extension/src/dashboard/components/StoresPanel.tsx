import { useEffect, useRef, useState } from 'preact/hooks';
import type {
  CatalogSnapshot,
  ExtractionMethod,
  StoreProfile,
  TrackedProduct,
} from '../../shared/types';
import { MSG } from '../../shared/messages';
import { changeStoreProfile, setStoreAnalysisPending } from '../../shared/storage';
import { SOURCE_LABELS } from '../../shared/extraction-labels';
import { groupByDomain } from '../../shared/price';
import { Art } from '../../ui/Art';
import { ChevronIcon, CloseIcon, RefreshIcon } from '../../ui/icons';
import { PriceLabel } from '../../ui/PriceLabel';
import { Thumb } from '../../ui/Thumb';
import { variantLabel } from '../../ui/product-text';
import { formatDate } from '../../ui/time';
import { returnPolicyText, storeKind, successRate } from '../store-facts';
import { hashLink } from '../tabs';
import { Facts } from './Facts';

interface StoresPanelProps {
  snapshot: CatalogSnapshot;
  selected: string | null;
  search: string;
}

export function StoresPanel({ snapshot, selected, search }: StoresPanelProps) {
  const { storeProfiles, products, storeAnalysisPending } = snapshot;
  const byDomain = groupByDomain(products);
  const all = Object.entries(storeProfiles);
  const query = search.toLowerCase();
  const shown = all
    .filter(([domain, { name = '' }]) => `${name} ${domain}`.toLowerCase().includes(query))
    .map(([domain, profile]) => ({ domain, profile, count: byDomain.get(domain)?.length ?? 0 }))
    .sort((a, b) => b.count - a.count || a.domain.localeCompare(b.domain));

  if (all.length === 0) {
    return (
      <div class="empty has-art">
        <h1>No stores yet</h1>
        <p>A store appears here when you track the first product from it.</p>
        <Art name="shop" />
      </div>
    );
  }

  const open = selected === null ? undefined : storeProfiles[selected];

  return (
    <div class={`stores${open ? ' has-detail' : ''}`}>
      <section>
        <header class="panel-header">
          <h1>Stores</h1>
        </header>
        {shown.length === 0 ? (
          <div class="empty">
            <h2>No store matches “{search}”</h2>
          </div>
        ) : (
          <table class="store-table">
            <thead>
              <tr>
                <th>Store</th>
                <th>Products</th>
                <th>Checks that found a price</th>
              </tr>
            </thead>
            <tbody>
              {shown.map(({ domain, profile, count }) => {
                const rate = successRate(profile);
                return (
                  <tr key={domain} class={domain === selected ? 'is-open' : undefined}>
                    <td>
                      <Thumb src={profile.logoUrl} name={profile.name ?? domain} />
                      <a
                        id={`store-${domain}`}
                        href={hashLink('stores', { store: domain })}
                        aria-current={domain === selected ? 'true' : undefined}
                      >
                        {profile.name ?? domain}
                      </a>
                      <span class="hint">
                        {[profile.name && domain, storeKind(profile)].filter(Boolean).join(', ')}
                      </span>
                    </td>
                    <td>{count}</td>
                    <td>{rate === null ? 'None yet' : `${rate}%`}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>
      {open && selected !== null && (
        <StoreDetail
          key={selected}
          domain={selected}
          profile={open}
          products={byDomain.get(selected) ?? []}
          isAnalysing={selected in storeAnalysisPending}
        />
      )}
    </div>
  );
}

interface StoreDetailProps {
  domain: string;
  profile: StoreProfile;
  products: TrackedProduct[];
  isAnalysing: boolean;
}

function StoreDetail({ domain, profile, products, isAnalysing }: StoreDetailProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    headingRef.current?.focus();
    return () => document.getElementById(`store-${domain}`)?.focus();
  }, []);

  const { contactInfo } = profile;
  const facts: [string, string | undefined][] = [
    ['Kind', storeKind(profile)],
    ['Returns', returnPolicyText(profile)],
    ['Email', contactInfo?.email],
    ['Phone', contactInfo?.telephone],
    ['Address', contactInfo?.address],
  ];

  return (
    <article class="detail">
      <header class="detail-header">
        <Thumb src={profile.logoUrl} name={profile.name ?? domain} />
        <div>
          <h2 ref={headingRef} tabIndex={-1}>
            {profile.name ?? domain}
          </h2>
          <p class="hint">
            <a href={`https://${domain}`} target="_blank">
              {domain}
            </a>
          </p>
        </div>
        <a class="icon-button" href={hashLink('stores')} aria-label="Close" title="Close">
          <CloseIcon />
        </a>
      </header>

      <Facts facts={facts} />

      <section>
        <h3>Products</h3>
        {products.length === 0 && <p class="hint">You track nothing from this store now.</p>}
        <ul class="linked-products">
          {products.map((product) => (
            <li key={product.id}>
              <a href={hashLink('products', { id: product.id })}>{product.title}</a>
              <span class="hint">{variantLabel(product)}</span>
              <PriceLabel product={product} />
            </li>
          ))}
        </ul>
        <div class="detail-actions">
          {products.length > 1 && (
            <a class="button is-secondary is-small" href={hashLink('products', { store: domain })}>
              Show them in Products
            </a>
          )}
          <a class="button is-secondary is-small" href={hashLink('logs', { store: domain })}>
            Show the checks
          </a>
        </div>
      </section>

      <Notes domain={domain} saved={profile.notes ?? ''} />

      <details class="technical">
        <summary>
          <ChevronIcon size={16} />
          How KeenSense reads this store
        </summary>
        <Technical profile={profile} />
        <button
          type="button"
          class={`button is-secondary is-small${isAnalysing ? ' is-spinning' : ''}`}
          disabled={isAnalysing}
          onClick={() => void analyse(domain, products[0]?.url)}
        >
          <RefreshIcon size={16} />
          {isAnalysing ? 'Reading the store' : 'Read the store again'}
        </button>
      </details>
    </article>
  );
}

async function analyse(domain: string, productUrl = `https://${domain}`) {
  await setStoreAnalysisPending(domain, {
    startedAt: Date.now(),
    productUrl,
    triggeredBy: 'tracking',
    retryCount: 0,
  });
  await chrome.runtime.sendMessage({ type: MSG.REANALYZE_STORE, domain });
}

function Notes({ domain, saved }: { domain: string; saved: string }) {
  // Undefined until the user types: another tab may change the saved notes meanwhile.
  const [draft, setDraft] = useState<string>();
  useEffect(() => setDraft((current) => (current === saved ? undefined : current)), [saved]);

  async function save() {
    if (draft === undefined || draft === saved) return;
    await changeStoreProfile(domain, (stored) => stored && { ...stored, notes: draft });
  }
  const latestSave = useRef(save);
  latestSave.current = save;
  // Leaving the page of the store removes the field without a blur event.
  useEffect(() => () => void latestSave.current(), []);

  return (
    <section>
      <label>
        <h3>Your notes</h3>
        <textarea
          rows={3}
          value={draft ?? saved}
          placeholder="Shipping costs, promo codes, how returns went"
          onInput={(e) => setDraft(e.currentTarget.value)}
          onBlur={() => void save()}
        />
      </label>
    </section>
  );
}

function Technical({ profile }: { profile: StoreProfile }) {
  const { technical, intelligence } = profile;
  const facts: [string, string | undefined][] = [
    ['Platform', technical?.platform ?? undefined],
    ['Framework', technical?.framework ?? undefined],
    ['CDN', technical?.cdn ?? undefined],
    ['Bot protection', technical?.botProtection.join(', ')],
    [
      'Direct requests',
      technical && (technical.backgroundFetchBlocked ? 'blocked, pages open in a tab' : 'allowed'),
    ],
    ['Last read', intelligence && formatDate(intelligence.operationalAnalyzedAt)],
  ];
  const methods = Object.entries(intelligence?.methodSuccessRates ?? {});
  return (
    <>
      <Facts facts={facts} />
      {methods.length > 0 && (
        <table class="history">
          <caption>Where prices were found, in the latest checks</caption>
          <tbody>
            {methods.map(([method, rate]) => (
              <tr key={method}>
                <td>{SOURCE_LABELS[method as ExtractionMethod]}</td>
                <td>
                  {rate.success} of {rate.total}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
