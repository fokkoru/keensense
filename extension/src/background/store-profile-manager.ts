import { getStoreProfile, saveStoreProfile } from '../shared/storage';
import type {
  ProductMeta,
  StoreProfile,
  SiteTechnicalProfile,
  ExtractionMethod,
} from '../shared/types';
import { ONE_DAY_MS } from '../domain/constants';

const STORE_PROFILE_UPDATE_INTERVAL_MS = ONE_DAY_MS;

function createPlaceholderStoreProfile(domain: string): StoreProfile {
  return {
    domain,
    socialProfiles: [],
    hasBusinessId: false,
    // Placeholder profiles should not trip the freshness gate before first enrichment.
    lastUpdatedAt: 0,
  };
}

export async function maybeUpdateStoreProfile(domain: string, meta: ProductMeta): Promise<void> {
  const existing = await getStoreProfile(domain);
  if (existing && Date.now() - existing.lastUpdatedAt < STORE_PROFILE_UPDATE_INTERVAL_MS) {
    return;
  }

  const org = meta.organization;
  const profile: StoreProfile = {
    ...existing,
    domain,
    name: org?.name ?? meta.siteName ?? existing?.name,
    logoUrl: org?.logoUrl ?? existing?.logoUrl,
    returnPolicy: org?.returnPolicy ?? existing?.returnPolicy,
    contactInfo: {
      address: org?.address ?? existing?.contactInfo?.address,
      telephone: org?.telephone ?? existing?.contactInfo?.telephone,
      email: org?.email ?? existing?.contactInfo?.email,
    },
    socialProfiles: org?.socialProfiles ?? existing?.socialProfiles ?? [],
    hasBusinessId: !!org?.vatId || (existing?.hasBusinessId ?? false),
    lastUpdatedAt: Date.now(),
  };

  await saveStoreProfile(domain, profile);
}

export async function ensureStoreProfile(domain: string): Promise<void> {
  const existing = await getStoreProfile(domain);
  if (existing) return;
  await saveStoreProfile(domain, createPlaceholderStoreProfile(domain));
}

export async function mergeTechnicalProfile(
  domain: string,
  incoming: SiteTechnicalProfile,
  extractionSucceeded: boolean,
  method: ExtractionMethod | null
): Promise<void> {
  const storeProfile = (await getStoreProfile(domain)) ?? createPlaceholderStoreProfile(domain);
  const existing = storeProfile.technical;
  if (existing) {
    incoming.extractionSuccessCount = existing.extractionSuccessCount;
    incoming.extractionFailureCount = existing.extractionFailureCount;
  }
  const DOMAIN_GENERIC_METHODS: Set<ExtractionMethod> = new Set([
    'schema_jsonld',
    'open_graph',
    'microdata',
  ]);

  if (extractionSucceeded) {
    incoming.extractionSuccessCount++;
    if (method && DOMAIN_GENERIC_METHODS.has(method)) {
      incoming.preferredExtractionMethod = method;
    }
  } else {
    incoming.extractionFailureCount++;
  }
  storeProfile.technical = incoming;
  await saveStoreProfile(domain, storeProfile);
}
