import type { PlatformModule } from './types';

function detect(doc: Document, _html: string, _url: URL): boolean {
  return !!doc.querySelector('meta[name="generator"][content*="Squarespace"]');
}

export const squarespacePlatform: PlatformModule = {
  id: 'squarespace',
  displayName: 'Squarish',
  detect,
  constraints: {
    allowNetworkFetch: true,
    allowBackgroundTab: true,
    acquisitionPreference: 'auto',
  },
};
