import type { SiteTechnicalProfile } from './types';
import type { PlatformModule, ResponseInfo } from './platforms';
import { detectPlatform, getPreferredMethod } from './platforms';
import { detectBotSignals } from './acquisition-policy';

interface ProfileInput {
  domain: string;
  doc: Document;
  html: string;
  pageUrl?: string;
  responseHeaders?: Record<string, string>;
  httpStatus?: number;
}

function buildPageUrl(input: ProfileInput): URL {
  if (input.pageUrl) {
    try {
      return new URL(input.pageUrl);
    } catch {
      /* fallthrough to domain fallback */
    }
  }
  try {
    return new URL(`https://${input.domain}`);
  } catch {
    return new URL('https://localhost/');
  }
}

export function profileSite(input: ProfileInput): SiteTechnicalProfile {
  const { doc, html, responseHeaders, httpStatus } = input;
  const url = buildPageUrl(input);

  const platform = detectPlatform(doc, html, url);
  const framework = detectFramework(doc, html);
  const cdn = detectCdn(responseHeaders);

  const response: ResponseInfo = {
    status: httpStatus,
    headers: responseHeaders,
    finalUrl: input.pageUrl,
  };
  const signals = detectBotSignals({ doc, html, response, platform });

  const isChallengeResponse = httpStatus === 403 || httpStatus === 429 || httpStatus === 503;
  const backgroundFetchBlocked = isChallengeResponse || signals.isChallenge;

  return {
    platform: platform?.id ?? null,
    framework,
    requiresJsForPrice: detectRequiresJs(doc, platform, framework),
    priceAppearanceDelayMs: estimatePriceDelay(platform, framework),
    cdn,
    botProtection: signals.vendors,
    backgroundFetchBlocked,
    preferredExtractionMethod: getPreferredMethod(platform),
    technicalLastVerifiedAt: Date.now(),
    extractionSuccessCount: 0,
    extractionFailureCount: 0,
  };
}

function detectFramework(doc: Document, html: string): SiteTechnicalProfile['framework'] {
  if (doc.querySelector('#__NEXT_DATA__')) return 'nextjs';
  if (html.includes('/_nuxt/') || doc.querySelector('link[href*="/_nuxt/"]')) return 'nuxt';
  if (doc.querySelector('#__next') || doc.querySelector('[data-reactroot]')) return 'react';
  if (doc.querySelector('[data-v-]') || html.includes('__vue__')) return 'vue';
  if (doc.querySelector('[ng-version]') || doc.querySelector('app-root')) return 'angular';
  return null;
}

function detectCdn(headers?: Record<string, string>): SiteTechnicalProfile['cdn'] {
  if (!headers) return null;
  if (headers['cf-ray'] || headers['server']?.includes('cloudflare')) return 'cloudflare';
  if (headers['x-akamai-request-id']) return 'akamai';
  if (headers['x-served-by']?.includes('cache-')) return 'fastly';
  if (headers['x-amz-cf-id'] || headers['via']?.includes('CloudFront')) return 'cloudfront';
  return null;
}

function hasProductJsonLd(doc: Document): boolean {
  const scripts = doc.querySelectorAll('script[type="application/ld+json"]');
  for (const script of scripts) {
    try {
      const data = JSON.parse(script.textContent ?? '');
      const items = Array.isArray(data) ? data : [data];
      for (const item of items) {
        if (item['@type'] === 'Product' || item['@type']?.includes?.('Product')) return true;
        if (item['@graph']) {
          for (const node of item['@graph']) {
            if (node['@type'] === 'Product' || node['@type']?.includes?.('Product')) return true;
          }
        }
      }
    } catch {
      // malformed JSON-LD, skip
    }
  }
  return false;
}

function detectRequiresJs(
  doc: Document,
  platform: PlatformModule | null,
  framework: string | null
): boolean {
  const hasOg = !!doc.querySelector('meta[property="product:price:amount"]');
  const hasMicrodata = !!doc.querySelector('[itemprop="price"]');
  const hasStructuredPrice = hasProductJsonLd(doc) || hasOg || hasMicrodata;

  if (framework === 'react' || framework === 'vue' || framework === 'angular') {
    return !hasStructuredPrice;
  }
  if (platform?.siteCharacteristics?.hasStructuredPriceData) return false;

  // SPA shell detection: common mounting points with no structured price data
  // Catches React 18+ (#root), Vue (#app), and other SPAs not detected by framework sniffing
  const spaRoot = doc.querySelector('#root, #app, #__app');
  if (spaRoot && !hasStructuredPrice) return true;

  return false;
}

function estimatePriceDelay(platform: PlatformModule | null, framework: string | null): number {
  if (framework === 'react' || framework === 'vue' || framework === 'angular') return 2000;
  if (framework === 'nextjs' || framework === 'nuxt') return 500;
  if (platform) return 0;
  return 1000;
}
