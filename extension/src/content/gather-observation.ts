import {
  detectVariantState,
  detectPlatform,
  findPlatform,
  extractVariantPrice,
} from '../shared/platforms';
import {
  readVariesByFromJsonLd,
  readProductGroupIdFromJsonLd,
  extractStructuredPrice,
  extractProductMeta,
} from '../shared/extraction';
import { deriveVariantFamilyId } from '../shared/variant-family';
import { extractDomain, inferIsoCurrency } from '../shared/price';
import type { ExtractionMethod } from '../shared/types';
import type { ProductObservation, PageSignals } from '../shared/observation';
import {
  collectLocaleSignals,
  collectJsonLdFlags,
  detectDiscountSignals,
  detectAvailabilityMulti,
} from './page-extraction';
import { createLogger } from '../shared/logger';

const log = createLogger('gather-observation');

export interface GatherOptions {
  /** Pre-extracted price element (for picker/banner), used to scope discount-signal lookup. */
  priceElement?: Element | null;
  /** Pre-known price text from auto-detection or click. */
  priceText?: string | null;
  /** Pre-known currency from auto-detection. */
  currency?: string | null;
  /** Pre-known CSS selector for the price element. */
  selector?: string | null;
  /** Pre-known extraction method (e.g. 'dom_selector' for picker). */
  method?: ExtractionMethod | null;
  /** Pre-known title (defaults to document.title). */
  title?: string | null;
  /** Pre-known availability text (e.g. picker-confirmed status text). */
  availabilityText?: string | null;
  /** Pre-known availability selector (e.g. picker-confirmed selector). */
  availabilitySelector?: string | null;
  /** Run JSON-LD structured extraction (true for probe path; false otherwise). */
  runStructuredExtraction?: boolean;
  /** Include extractProductMeta (used by probe path). */
  includeMeta?: boolean;
  /** Optional list to add product to. */
  listId?: string | null;
  /** Optional target price. */
  targetPrice?: number | null;
}

function safeStage<T>(stage: string, fallback: T, fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    log.warn('observation stage failed', {
      stage,
      error: e instanceof Error ? e.message : String(e),
    });
    return fallback;
  }
}

export async function gatherProductObservation(
  doc: Document,
  url: string,
  opts: GatherOptions = {}
): Promise<ProductObservation> {
  const domain = extractDomain(url);
  let storeProfile: { technical?: { platform?: string } } | null = null;
  try {
    const data = await chrome.storage.local.get('storeProfiles');
    storeProfile = data.storeProfiles?.[domain] ?? null;
  } catch {
    /* ignore */
  }

  const profilePlatformRaw = storeProfile?.technical?.platform;
  const parsedUrl = new URL(url);
  const platform =
    findPlatform(profilePlatformRaw) ??
    safeStage('detectPlatform', null, () =>
      detectPlatform(doc, doc.documentElement.outerHTML, parsedUrl)
    );

  const knownAxes = safeStage('readVariesByFromJsonLd', undefined, () =>
    readVariesByFromJsonLd(doc)
  );
  const variantState = safeStage(
    'detectVariantState',
    { variantId: null, attributes: {}, actions: [], selectedVariantAvailable: null },
    () => detectVariantState(doc, parsedUrl, platform, { knownAxes })
  );
  const platformProductId = safeStage('readProductId', undefined, () =>
    platform?.readProductId?.(doc, parsedUrl)
  );
  const productGroupInfo = safeStage('readProductGroupIdFromJsonLd', undefined, () =>
    readProductGroupIdFromJsonLd(doc)
  );
  const familyId =
    safeStage('deriveVariantFamilyId', undefined, () =>
      deriveVariantFamilyId({
        pageUrl: url,
        platformProductId,
        productGroupId: productGroupInfo?.id,
        productGroupName: productGroupInfo?.name,
      })
    ) ?? null;

  const localeSignals = safeStage(
    'collectLocaleSignals',
    {
      pageLocale: undefined as string | undefined,
      ogLocale: undefined as string | undefined,
      browserLanguage: undefined as string | undefined,
      hreflangCount: 0,
    },
    () => collectLocaleSignals()
  );
  const jsonLdFlags = safeStage(
    'collectJsonLdFlags',
    {
      hasProduct: false,
      hasPrice: false,
      hasCurrency: false,
      hasAvailability: false,
      hasOrganization: false,
    },
    () => collectJsonLdFlags(doc)
  );
  const discountSignals = safeStage(
    'detectDiscountSignals',
    {
      listPrice: undefined as string | undefined,
      discountBadge: undefined as string | undefined,
      hasCrossedOutPrice: false,
      priceContainerHtml: undefined as string | undefined,
    },
    () => detectDiscountSignals(opts.priceElement ?? null)
  );
  const signals: PageSignals = {
    locale: {
      pageLocale: localeSignals.pageLocale ?? null,
      ogLocale: localeSignals.ogLocale ?? null,
      browserLanguage: localeSignals.browserLanguage ?? null,
      hreflangCount: localeSignals.hreflangCount,
    },
    jsonLdFlags,
    discount: {
      listPrice: discountSignals.listPrice ?? null,
      discountBadge: discountSignals.discountBadge ?? null,
      hasCrossedOutPrice: discountSignals.hasCrossedOutPrice,
      priceContainerHtml: discountSignals.priceContainerHtml ?? null,
    },
  };

  const structured = opts.runStructuredExtraction
    ? safeStage('extractStructuredPrice', null, () => extractStructuredPrice(doc, { pageUrl: url }))
    : null;

  // Tier-1 fallback: platform-specific DOM extraction (e.g. marketplace buy-box).
  // Mirrors production's runExtraction Tier-1 call, but runs AFTER structured here
  // so retailers with JSON-LD/OG/microdata keep their existing winning method.
  const platformData =
    !structured && platform
      ? safeStage('extractVariantPrice', null, () =>
          extractVariantPrice(
            doc,
            doc.documentElement.outerHTML,
            variantState.variantId ?? undefined,
            Object.keys(variantState.attributes).length > 0 ? variantState.attributes : undefined,
            platform
          )
        )
      : null;

  const meta = opts.includeMeta
    ? safeStage('extractProductMeta', null, () => extractProductMeta(doc))
    : null;

  const availMulti = opts.availabilityText
    ? null
    : safeStage('detectAvailabilityMulti', undefined, () => detectAvailabilityMulti(doc));

  const platformPriceText = platformData?.price != null ? String(platformData.price) : null;
  const priceText = opts.priceText ?? structured?.price ?? platformPriceText ?? null;
  const priceCurrency =
    opts.currency ??
    structured?.currency ??
    platformData?.currency ??
    (priceText ? inferIsoCurrency(priceText, doc) : null);
  const priceMethod: ExtractionMethod | null =
    opts.method ?? structured?.method ?? (platformData ? 'platform_data' : null);

  return {
    url,
    title: opts.title ?? structured?.title ?? doc.title ?? null,
    price: {
      text: priceText,
      currency: priceCurrency,
      selector: opts.selector ?? null,
      method: priceMethod,
    },
    variant: {
      id: variantState.variantId,
      attributes: variantState.attributes,
      actions: variantState.actions,
      familyId,
      selectedAvailable: variantState.selectedVariantAvailable,
    },
    availability: {
      text: opts.availabilityText ?? availMulti?.rawText ?? null,
      selector: opts.availabilitySelector ?? (availMulti?.selector || null),
      classified: availMulti?.status ?? null,
    },
    platform: platform?.id ?? null,
    detectedSignals: signals,
    meta,
    enrichment: null,
    ...(opts.listId != null ? { listId: opts.listId } : {}),
    ...(opts.targetPrice != null ? { targetPrice: opts.targetPrice } : {}),
  };
}
