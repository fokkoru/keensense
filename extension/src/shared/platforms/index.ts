import type { PlatformModule, PlatformConstraints } from './types';
import type { ExtractionMethod } from '../types';
import { detectGenericVariant } from './generic';
import { bazaarPlatform } from './bazaar';
import { shopifyPlatform } from './shopify';
import { woocommercePlatform } from './woocommerce';
import { magentoPlatform } from './magento';
import { bigcommercePlatform } from './bigcommerce';
import { squarespacePlatform } from './squarespace';
import { prestashopPlatform } from './prestashop';
import { styleColorPlatform } from './style-color';

export type {
  PlatformModule,
  PlatformConstraints,
  VariantPriceResult,
  DetectedVariant,
  AcquisitionPreference,
  ChallengeSignal,
  ResponseInfo,
  SiteCharacteristics,
} from './types';
export { isPriceWithheld } from './types';

// Order matters: more specific platforms first. Adding a platform = one new import + one entry here.
// Bazaar and style-color are hostname-bound: cheapest detection, list first.
const REGISTRY: readonly PlatformModule[] = [
  bazaarPlatform,
  styleColorPlatform,
  shopifyPlatform,
  woocommercePlatform,
  magentoPlatform,
  bigcommercePlatform,
  squarespacePlatform,
  prestashopPlatform,
];

const DEFAULT_CONSTRAINTS: PlatformConstraints = {
  allowNetworkFetch: true,
  allowBackgroundTab: true,
  acquisitionPreference: 'auto',
};

export function getRegistry(): readonly PlatformModule[] {
  return REGISTRY;
}

export function detectPlatform(doc: Document, html: string, url: URL): PlatformModule | null {
  return REGISTRY.find((p) => p.detect(doc, html, url)) ?? null;
}

export function findPlatform(id: string | null | undefined): PlatformModule | null {
  if (!id) return null;
  return REGISTRY.find((p) => p.id === id) ?? null;
}

export function getConstraints(platform: PlatformModule | null): PlatformConstraints {
  return platform?.constraints ?? DEFAULT_CONSTRAINTS;
}

export function getPreferredMethod(platform: PlatformModule | null): ExtractionMethod | null {
  return platform?.preferredExtractionMethod ?? null;
}

export function detectVariantState(
  doc: Document,
  url: URL,
  platform: PlatformModule | null,
  ctx?: { knownAxes?: string[] }
) {
  return platform?.detectVariantState?.(doc, url, ctx) ?? detectGenericVariant(doc, ctx);
}

export function extractVariantPrice(
  doc: Document,
  html: string,
  variantId: string | undefined,
  variantAttributes: Record<string, string> | undefined,
  platform: PlatformModule | null,
  url: URL
) {
  return platform?.extractVariantPrice?.(doc, html, variantId, variantAttributes, url) ?? null;
}

export function listPlatformIds(): readonly string[] {
  return REGISTRY.map((p) => p.id);
}
