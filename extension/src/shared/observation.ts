import type {
  ExtractionMethod,
  ProductMeta,
  ProductEnrichment,
  StockStatus,
  VariantAction,
} from './types';

export interface PageSignals {
  locale: {
    pageLocale: string | null;
    ogLocale: string | null;
    browserLanguage: string | null;
    hreflangCount: number;
  };
  jsonLdFlags: {
    hasProduct: boolean;
    hasPrice: boolean;
    hasCurrency: boolean;
    hasAvailability: boolean;
    hasOrganization: boolean;
  };
  discount: {
    listPrice: string | null;
    discountBadge: string | null;
    hasCrossedOutPrice: boolean;
    priceContainerHtml: string | null;
  };
}

/**
 * Wire-protocol value object: messages carry one of these instead of optional fields.
 * Adding a new fact about the page = one property here.
 */
export interface ProductObservation {
  url: string;
  title: string | null;

  price: {
    /** Raw price text observed on the page. */
    text: string | null;
    /** Currency token observed (e.g. "$", "USD"). */
    currency: string | null;
    /** CSS selector for the price element when DOM-selected. */
    selector: string | null;
    /** Which extraction method produced the price. */
    method: ExtractionMethod | null;
  };

  variant: {
    id: string | null;
    attributes: Record<string, string>;
    actions: VariantAction[];
    familyId: string | null;
    /** null = unknown; true/false = high-confidence assertion. */
    selectedAvailable: boolean | null;
  };

  availability: {
    text: string | null;
    selector: string | null;
    classified: StockStatus | null;
  };

  /** Platform module id (registry slug). Opaque string — registry-resolved. */
  platform: string | null;
  detectedSignals: PageSignals;

  meta: ProductMeta | null;
  enrichment: ProductEnrichment | null;

  targetPrice?: number | null;
  listId?: string | null;
}
