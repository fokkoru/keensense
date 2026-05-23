import type { StoreProfile } from '../../../shared/types';
import { storeTypeTrustLevel } from '../../../domain/predicates';

interface StoreTrustRowProps {
  profile: StoreProfile;
  fallbackName: string;
}

function storeTypeLabel(storeType: string): string {
  if (storeType === 'marketplace') return 'Marketplace';
  if (storeType === 'single_brand') return 'Brand';
  return 'Retailer';
}

export function StoreTrustRow({ profile, fallbackName }: StoreTrustRowProps) {
  const storeType = profile.intelligence?.storeType;
  const returnDays = profile.returnPolicy?.days;
  const freeReturn = profile.returnPolicy?.freeReturn;

  return (
    <div class="store-row">
      {profile.logoUrl && (
        <img class="store-row-logo" src={profile.logoUrl} alt="" width="20" height="20" />
      )}
      <span class="store-row-name">{profile.name ?? fallbackName}</span>
      {storeType && (
        <span class={`trust-badge trust-badge-sm trust-${storeTypeTrustLevel(storeType)}`}>
          {storeTypeLabel(storeType)}
        </span>
      )}
      {returnDays && (
        <span class="trust-badge trust-badge-sm trust-positive">
          {freeReturn ? 'Free return' : 'Return'} {returnDays}d
        </span>
      )}
    </div>
  );
}
