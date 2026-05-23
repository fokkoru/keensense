import type { ScrapePriceResponse } from '../shared/messages';
import type { ExtractionMethod, ExtractionRecipe, ProductEnrichment } from '../shared/types';

export interface ScrapeRequest {
  url: string;
  html?: string;
  extractionMethod: ExtractionMethod;
  selector?: string;
  recipe?: ExtractionRecipe;
  domainRecipe?: ExtractionRecipe;
  allowLlmRegeneration?: boolean;
  preferredMethod?: ExtractionMethod;
  variantId?: string;
  variantAttributes?: Record<string, string>;
  availabilitySelector?: string;
  /**
   * Run-deadline signal. Honored only on the in-process path (Firefox/Safari);
   * dropped on the Chrome path because it cannot cross the offscreen message boundary.
   */
  signal?: AbortSignal;
}

export interface PlatformAdapter {
  openScrapeContext: () => Promise<void>;
  closeScrapeContext: () => Promise<void>;
  scrapePrice: (request: ScrapeRequest) => Promise<ScrapePriceResponse>;
  enrichProduct: (url: string, html: string) => Promise<ProductEnrichment | null>;
}
