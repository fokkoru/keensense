import { withheldPrice } from './types';
import type { PlatformModule, VariantPriceResult } from './types';
import type { StockStatus } from '../types';

interface StyleProduct {
  styleColor?: string;
  statusModifier?: string;
  featuredAttributes?: string[] | null;
  prices?: { currency?: string; currentPrice?: number; initialPrice?: number };
  /** `label` is the American size, `localizedLabel` the local one: "3.5" where the page shows "UK 3.5". */
  sizes?: Array<{ label?: string; localizedLabel?: string }>;
}

interface PageProps {
  selectedProduct?: StyleProduct;
  productGroups?: Array<{ products?: Record<string, StyleProduct> }>;
}

/** Status of a colour. A size has a `status` too, but it is "ACTIVE" even when sold out. */
const STATUS: Record<string, StockStatus> = {
  BUYABLE_BUY: 'in_stock',
  BUYABLE_LINE: 'in_stock',
  BUYABLE_PRE_ORDER: 'back_order',
  OUT_OF_STOCK: 'out_of_stock',
  OUT_OF_STOCK_SEARCHABLE: 'out_of_stock',
  NOTIFY_ME: 'out_of_stock',
  // Not on sale yet: the launch is then reported as a return to stock.
  COMING_SOON: 'out_of_stock',
};

/** A shop whose page data names each colour of a product by a `styleColor` code. */
function detect(doc: Document, _html: string, url: URL): boolean {
  return (
    url.pathname.includes('/t/') &&
    !!doc.querySelector('#__NEXT_DATA__')?.textContent?.includes('"styleColor"')
  );
}

function readJson<T>(element: Element | null): T | null {
  try {
    return JSON.parse(element?.textContent ?? '') as T;
  } catch {
    return null;
  }
}

/** The colour in the URL: `selectedProduct` stays the same when the shopper picks another one. */
function findProduct(doc: Document, url: URL): StyleProduct | undefined {
  const data = readJson<{ props?: { pageProps?: PageProps } }>(doc.querySelector('#__NEXT_DATA__'));
  const page = data?.props?.pageProps;
  const styleColor = url.pathname.match(/\/t\/[^/]+\/([^/]+)/)?.[1].toUpperCase();
  if (!styleColor) return page?.selectedProduct;
  return page?.productGroups
    ?.flatMap((group) => Object.values(group.products ?? {}))
    .find((product) => product.styleColor === styleColor);
}

/**
 * The page's script asks for the stock of the sizes after the page has loaded. It then adds
 * `availability` to the JSON-LD and leaves sold-out sizes out. Unknown before that.
 */
function sizeStock(doc: Document, styleColor: string, label: string): StockStatus {
  const inStock = Array.from(doc.querySelectorAll('script[type="application/ld+json"]'))
    .flatMap((script) => readJson<Array<{ hasVariant?: unknown }>>(script) ?? [])
    .flatMap((item) => (item?.hasVariant ?? []) as Array<Record<string, unknown>>)
    .filter((v) => v.mpn === styleColor && /InStock/.test(JSON.stringify(v.offers ?? null)));
  if (inStock.length === 0) return 'unknown';
  return inStock.some((v) => v.size === label) ? 'in_stock' : 'out_of_stock';
}

function extractVariantPrice(
  doc: Document,
  _html: string,
  _variantId: string | undefined,
  variantAttributes: Record<string, string> | undefined,
  url: URL
): VariantPriceResult | null {
  const product = findProduct(doc, url);
  const { currentPrice, initialPrice, currency = null } = product?.prices ?? {};
  if (!product || currentPrice === undefined) return null;

  let availability: StockStatus | undefined = product.featuredAttributes?.includes('OUT_OF_STOCK')
    ? 'out_of_stock'
    : STATUS[product.statusModifier ?? ''];

  const tracked = variantAttributes?.size?.replace(/^[A-Z]{2}\s+(?=\d)/, '');
  if (tracked) {
    const size = product.sizes?.find((s) => s.localizedLabel === tracked);
    if (!size) return withheldPrice('unknown');
    const ofSize = sizeStock(doc, product.styleColor ?? '', size.label ?? '');
    if (
      ofSize === 'out_of_stock' ||
      (availability !== 'out_of_stock' && availability !== 'back_order')
    ) {
      availability = ofSize;
    }
  }

  return {
    price: currentPrice,
    currency,
    availability,
    listPrice: initialPrice && initialPrice > currentPrice ? String(initialPrice) : null,
  };
}

export const styleColorPlatform: PlatformModule = {
  id: 'style-color',
  displayName: 'Style color',
  detect,
  constraints: {
    allowNetworkFetch: true,
    allowBackgroundTab: true,
    acquisitionPreference: 'auto',
  },
  siteCharacteristics: { hasStructuredPriceData: true, loadsVariantStockByScript: true },
  extractVariantPrice,
};
