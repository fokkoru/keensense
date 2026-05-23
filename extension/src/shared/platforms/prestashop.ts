import type { PlatformModule } from './types';

function detect(doc: Document, html: string, _url: URL): boolean {
  const hasGenerator = !!doc.querySelector('meta[name="generator"][content*="PrestaShop"]');
  if (hasGenerator) return true;
  const hasKeyword = html.includes('prestashop');
  const hasProductForm = !!doc.querySelector('.product-add-to-cart, #add-to-cart-or-refresh');
  return hasKeyword && hasProductForm;
}

export const prestashopPlatform: PlatformModule = {
  id: 'prestashop',
  displayName: 'Prestige',
  detect,
  constraints: {
    allowNetworkFetch: true,
    allowBackgroundTab: true,
    acquisitionPreference: 'auto',
  },
};
