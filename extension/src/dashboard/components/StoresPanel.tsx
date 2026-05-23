import { Fragment } from 'preact';
import { useMemo, useRef, useState } from 'preact/hooks';
import type {
  TrackedProduct,
  StoreProfile,
  StoreAnalysisPending,
  CheckLogEntry,
} from '../../shared/types';
import { setStoreAnalysisPending, saveStoreProfile } from '../../shared/storage';
import { MSG } from '../../shared/messages';
import { extractDomain } from '../../shared/price';
import {
  analysisSourceToTier,
  bestMethod,
  storeLogoColor,
  successRatePct,
  avgCheckDurationMs,
  healthBucket,
  tierMatches,
  type TierFilter,
} from '../store-formatters';
import { StoreDetailPanel } from './StoreDetailPanel';
import { useCheckLogs } from '../hooks/use-check-logs';
import { navigateHash } from '../tabs';
import { LogsIcon } from '../../popup/components/shared/icons';

interface StoresPanelProps {
  storeProfiles: Record<string, StoreProfile>;
  products: TrackedProduct[];
  storeAnalysisPending: Record<string, StoreAnalysisPending>;
  selectedDomain: string | null;
  search: string;
  onSelectDomain: (domain: string) => void;
  onCloseDomain: () => void;
}

export function StoresPanel({
  storeProfiles,
  products,
  storeAnalysisPending,
  selectedDomain,
  search,
  onSelectDomain,
  onCloseDomain,
}: StoresPanelProps) {
  const storeEntries = Object.entries(storeProfiles);
  const triggerRef = useRef<HTMLDivElement>(null);
  const [tierFilter, setTierFilter] = useState<TierFilter>('all');
  const allLogs = useCheckLogs();

  const productDomain = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of products) map.set(p.id, extractDomain(p.url));
    return map;
  }, [products]);

  const logsByDomain = useMemo(() => {
    const map = new Map<string, CheckLogEntry[]>();
    for (const log of allLogs) {
      const domain = productDomain.get(log.productId);
      if (!domain) continue;
      const list = map.get(domain) ?? [];
      list.push(log);
      map.set(domain, list);
    }
    return map;
  }, [allLogs, productDomain]);

  const tierCounts = useMemo(() => {
    let tier1 = 0;
    let fallback = 0;
    for (const [, profile] of storeEntries) {
      const src = profile.intelligence?.analysisSource;
      if (src === 'heuristic') tier1++;
      else if (src) fallback++;
    }
    return { tier1, fallback };
  }, [storeEntries]);

  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    return storeEntries.filter(([domain, profile]) => {
      if (!tierMatches(profile.intelligence, tierFilter)) return false;
      if (!q) return true;
      return domain.toLowerCase().includes(q) || (profile.name?.toLowerCase().includes(q) ?? false);
    });
  }, [storeEntries, search, tierFilter]);

  async function handleReanalyze(domain: string, profile: StoreProfile) {
    delete profile.intelligence;
    await saveStoreProfile(domain, profile);
    const domainProducts = products.filter((p) => extractDomain(p.url) === domain);
    const productUrl = domainProducts[0]?.url ?? `https://${domain}`;
    await setStoreAnalysisPending(domain, {
      startedAt: Date.now(),
      productUrl,
      triggeredBy: 'tracking',
      retryCount: 0,
    });
    chrome.runtime.sendMessage({ type: MSG.REANALYZE_STORE, domain }).catch(() => {});
  }

  async function handleSaveNotes(domain: string, profile: StoreProfile, notes: string) {
    await saveStoreProfile(domain, { ...profile, notes });
  }

  if (storeEntries.length === 0) {
    return (
      <div class="empty-state">
        <div class="empty-title">No stores yet</div>
        <div class="empty-desc">Store profiles are auto-detected when you track products.</div>
      </div>
    );
  }

  const selectedProfile = selectedDomain ? storeProfiles[selectedDomain] : null;
  const selectedDomainProducts = selectedDomain
    ? products.filter((p) => extractDomain(p.url) === selectedDomain)
    : [];

  const COLS = 3;
  const rows: (typeof filteredEntries)[] = [];
  for (let i = 0; i < filteredEntries.length; i += COLS) {
    rows.push(filteredEntries.slice(i, i + COLS));
  }

  return (
    <div class="sx-wrap">
      <div>
        <div class="dash-toolbar">
          <div class="sx-filters">
            <button
              class={`sx-chip ${tierFilter === 'all' ? 'active' : ''}`}
              onClick={() => setTierFilter('all')}
            >
              <span class="sx-chip-dot sx-chip-dot--cyan" />
              {storeEntries.length} <strong>stores</strong>
            </button>
            <button
              class={`sx-chip ${tierFilter === 'tier-1' ? 'active' : ''}`}
              onClick={() => setTierFilter('tier-1')}
            >
              <span class="sx-chip-dot sx-chip-dot--green" />
              {tierCounts.tier1} <strong>tier 1</strong>
            </button>
            <button
              class={`sx-chip ${tierFilter === 'fallback' ? 'active' : ''}`}
              onClick={() => setTierFilter('fallback')}
            >
              <span class="sx-chip-dot sx-chip-dot--hot" />
              {tierCounts.fallback} <strong>fallback</strong>
            </button>
          </div>
        </div>
        <div class="sx-expand-grid">
          {rows.map((row, ri) => {
            const rowOpen = row.find(([d]) => d === selectedDomain);
            return (
              <Fragment key={ri}>
                <div class="sx-row">
                  {row.map(([domain, profile]) => renderCard(domain, profile))}
                  {row.length < COLS &&
                    Array.from({ length: COLS - row.length }).map((_, i) => (
                      <div key={`pad-${i}`} class="sx-pad" />
                    ))}
                </div>
                {rowOpen && selectedDomain && selectedProfile && (
                  <StoreDetailPanel
                    domain={selectedDomain}
                    profile={selectedProfile}
                    products={selectedDomainProducts}
                    isPending={!!storeAnalysisPending[selectedDomain]}
                    onClose={onCloseDomain}
                    onReanalyze={() => handleReanalyze(selectedDomain, { ...selectedProfile })}
                    onViewLogs={() => navigateHash('logs', { host: selectedDomain })}
                    onSaveNotes={(notes) => handleSaveNotes(selectedDomain, selectedProfile, notes)}
                    triggerRef={triggerRef}
                  />
                )}
              </Fragment>
            );
          })}
        </div>
      </div>
    </div>
  );

  function renderCard(domain: string, profile: StoreProfile) {
    const intelligence = profile.intelligence;
    const technical = profile.technical;
    const storeProducts = products.filter((p) => extractDomain(p.url) === domain);
    const isPending = !!storeAnalysisPending[domain];
    const tier = intelligence ? analysisSourceToTier(intelligence.analysisSource) : null;
    const success = successRatePct(technical);
    const health = healthBucket(success);
    const avgMs = avgCheckDurationMs(logsByDomain.get(domain) ?? []);
    const hasMethodRates = intelligence && Object.keys(intelligence.methodSuccessRates).length > 0;
    const initial = (profile.name ?? domain).charAt(0).toUpperCase();
    const isOpen = selectedDomain === domain;

    return (
      <div
        key={domain}
        class={`store-card${isOpen ? ' open' : ''}`}
        role="button"
        tabIndex={0}
        ref={isOpen ? triggerRef : undefined}
        onClick={() => (isOpen ? onCloseDomain() : onSelectDomain(domain))}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            if (isOpen) onCloseDomain();
            else onSelectDomain(domain);
          }
        }}
      >
        <div class="store-card-head">
          <div
            class="store-card-logo"
            style={{ background: storeLogoColor(domain) }}
            aria-hidden="true"
          >
            {profile.logoUrl ? (
              <img src={profile.logoUrl} alt="" width={36} height={36} />
            ) : (
              initial
            )}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div class="store-card-title">{profile.name ?? domain}</div>
            <div class="store-card-sub">{domain}</div>
          </div>
          {health && (
            <div class={`sx-health sx-health-${health}`}>
              <span class="sx-health-dot" />
              <span class="tabular">{success!.toFixed(1)}%</span>
            </div>
          )}
        </div>

        {isPending && (
          <div class="analyzing-indicator">
            <div class="analyzing-spinner" />
            Analyzing store...
          </div>
        )}

        <div class="sx-card-kpis">
          <div class="sx-kpi">
            <div class="sx-kpi-val tabular">{storeProducts.length}</div>
            <div class="sx-kpi-lbl">Tracked</div>
          </div>
          <div class="sx-kpi">
            <div class="sx-kpi-val tabular">
              {avgMs != null ? avgMs : '—'}
              {avgMs != null && <span class="sx-kpi-unit">ms</span>}
            </div>
            <div class="sx-kpi-lbl">Avg check</div>
          </div>
          <div class="sx-kpi">
            <div class="sx-kpi-val">{intelligence?.currency ?? '—'}</div>
            <div class="sx-kpi-lbl">Currency</div>
          </div>
        </div>

        <div class="store-card-foot">
          {tier && <span class={`tier-badge ${tier.className}`}>{tier.label}</span>}
          {technical?.platform && <span class="sx-foot-plat">{technical.platform}</span>}
          {hasMethodRates && intelligence && (
            <span class="sx-foot-method">{bestMethod(intelligence.methodSuccessRates)}</span>
          )}
          <button
            class="store-card-logs"
            title="View logs for this store"
            onClick={(e) => {
              e.stopPropagation();
              navigateHash('logs', { host: domain });
            }}
          >
            <LogsIcon size={12} />
          </button>
        </div>
      </div>
    );
  }
}
