import type { StoreProfile, ExtractionMethod } from '../../shared/types';

interface StoreIntelligenceCardProps {
  profile: StoreProfile;
}

const STRUCTURED_METHODS: ReadonlySet<ExtractionMethod> = new Set([
  'platform_data',
  'schema_jsonld',
  'open_graph',
  'microdata',
]);

function CheckGlyph({ size = 9 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M5 12l5 5L20 7"
        stroke="currentColor"
        stroke-width="3.5"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
  );
}

function StoreGlyph({ size = 11 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M3 9l1.5-5h15L21 9" />
      <path d="M4 9v11h16V9" />
      <path d="M9 20v-7h6v7" />
    </svg>
  );
}

interface IntelRow {
  ok: boolean;
  text: string;
}

function buildRows(profile: StoreProfile): IntelRow[] {
  const rows: IntelRow[] = [];
  const intel = profile.intelligence;
  const tech = profile.technical;

  // Detection reliability
  if (tech) {
    const total = tech.extractionSuccessCount + tech.extractionFailureCount;
    if (total >= 3) {
      const rate = tech.extractionSuccessCount / total;
      rows.push({
        ok: rate >= 0.8,
        text:
          rate >= 0.8
            ? `Reliable detection (${Math.round(rate * 100)}% over ${total} checks)`
            : `Detection unstable (${Math.round(rate * 100)}% over ${total} checks)`,
      });
    } else if (
      tech.preferredExtractionMethod &&
      STRUCTURED_METHODS.has(tech.preferredExtractionMethod)
    ) {
      rows.push({ ok: true, text: 'Structured data available' });
    }
  }

  // Alert support — based on JSON-LD quality and structured price availability
  if (intel) {
    const fullJsonLd = intel.jsonLdQuality === 'full';
    const hasPriceSignal = intel.structuredDataHasPrice && intel.structuredDataHasCurrency;
    if (fullJsonLd && hasPriceSignal) {
      rows.push({ ok: true, text: 'Price drop alerts supported' });
    } else if (intel.structuredDataHasPrice) {
      rows.push({ ok: true, text: 'Partial price metadata' });
    } else {
      rows.push({ ok: false, text: 'Limited alert metadata' });
    }
  }

  // Store classification
  if (intel?.storeType) {
    const label =
      intel.storeType === 'marketplace'
        ? 'Marketplace listing'
        : intel.storeType === 'single_brand'
          ? 'Brand-owned store'
          : 'Multi-brand retailer';
    rows.push({ ok: true, text: label });
  }

  return rows;
}

function tierLabel(profile: StoreProfile): string | null {
  const method = profile.technical?.preferredExtractionMethod;
  if (!method) return null;
  if (STRUCTURED_METHODS.has(method)) return 'Tier 1';
  return 'Fallback';
}

export function StoreIntelligenceCard({ profile }: StoreIntelligenceCardProps) {
  if (!profile.intelligence) return null;
  const rows = buildRows(profile);
  if (rows.length === 0) return null;
  const tier = tierLabel(profile);

  return (
    <div class="intel">
      <div class="intel-head">
        <div class="intel-title">
          <span class="intel-title-icon">
            <StoreGlyph />
          </span>
          Store profile
        </div>
        {tier && <span class="intel-tier">{tier}</span>}
      </div>
      <ul class="intel-list">
        {rows.map((row, i) => (
          <li key={i} class="intel-row">
            <span class={`intel-check${row.ok ? '' : ' warn'}`}>
              <CheckGlyph />
            </span>
            <span>{row.text}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
