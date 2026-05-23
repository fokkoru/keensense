import type { TrackedProduct } from '../../../shared/types';
import { formatVariantAttributeKey } from './product-formatters';

interface Props {
  attributes: TrackedProduct['variantAttributes'];
}

export function VariantTags({ attributes }: Props) {
  if (!attributes || Object.keys(attributes).length === 0) return null;
  return (
    <div class="variant-row">
      {Object.entries(attributes).map(([key, value]) => (
        <span class="variant-tag" key={key}>
          {formatVariantAttributeKey(key)}: {value}
        </span>
      ))}
    </div>
  );
}
