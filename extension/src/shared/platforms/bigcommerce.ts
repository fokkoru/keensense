import type { PlatformModule } from './types';

function detect(doc: Document, _html: string, _url: URL): boolean {
  return !!(
    doc.querySelector('script[src*="bigcommerce.com"]') ||
    doc.querySelector('link[href*="bigcommerce.com"]') ||
    doc.querySelector('meta[name="platform"][content="BigCommerce"]')
  );
}

export const bigcommercePlatform: PlatformModule = {
  id: 'bigcommerce',
  displayName: 'Bigtrade',
  detect,
  constraints: {
    allowNetworkFetch: true,
    allowBackgroundTab: true,
    acquisitionPreference: 'auto',
  },
};
