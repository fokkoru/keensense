import { generateSelector } from '../utils/selector';
import { parseMoney, parsePrice, extractCurrency, extractDomain } from '../shared/price';
import { MSG } from '../shared/messages';
import type { ExtractionMethod, StorageData } from '../shared/types';
import type { ElementSelectedResponse } from '../shared/messages';
import { discountPercent } from '../domain/predicates';
import { getHost, cleanupHost } from './shadow-host';
import {
  createMoveButton,
  createCloseSvg,
  showConfirmation,
  applyBannerPosition,
} from './banner-widgets';
import { detectDiscountSignals } from './page-extraction';
import { gatherProductObservation } from './gather-observation';
import { startPicker } from './element-picker';

export async function showDetectionBanner(detected: {
  price: string;
  currency: string | null;
  method: ExtractionMethod;
  title?: string;
}) {
  const root = getHost();
  const parsedPrice = parseMoney(detected.price, { isoCurrency: detected.currency }).amount;

  // Load store profile for returning store recognition and currency fallback
  const bannerDomain = extractDomain(window.location.href);
  let bannerStoreProfile: {
    name?: string;
    logoUrl?: string;
    intelligence?: { currency?: string | null };
  } | null = null;
  try {
    const storeProfileData = await chrome.storage.local.get<StorageData>('storeProfiles');
    bannerStoreProfile = storeProfileData.storeProfiles?.[bannerDomain] ?? null;
  } catch {
    /* ignore */
  }

  const displayCurrency =
    detected.currency ||
    bannerStoreProfile?.intelligence?.currency ||
    extractCurrency(detected.price);
  const displayPrice = `${displayCurrency}${parsedPrice!.toFixed(2)}`;

  // Detect discount signals from the price area
  const priceCandidate = document.querySelector(
    '[itemprop="price"], .price, [data-price], .product-price, .current-price'
  );
  let discountListVal: number | null = null;
  let discountPct = 0;
  if (priceCandidate) {
    const discountInfo = detectDiscountSignals(priceCandidate);
    if (discountInfo.listPrice) {
      const listVal = parsePrice(discountInfo.listPrice);
      if (listVal !== null && parsedPrice !== null && listVal > parsedPrice) {
        discountListVal = listVal;
        discountPct = discountPercent(listVal, parsedPrice);
      }
    }
  }

  let fallbackSelector: string | undefined;
  const priceValue = detected.price;
  if (priceValue) {
    const candidates = document.querySelectorAll(
      '[itemprop="price"], .price, [data-price], .product-price, .current-price'
    );
    for (const el of candidates) {
      const elText = (el as HTMLElement).innerText?.trim() ?? el.textContent?.trim() ?? '';
      if (elText.includes(priceValue) || el.getAttribute('content') === priceValue) {
        fallbackSelector = generateSelector(el);
        break;
      }
    }
  }
  const priceEl = fallbackSelector ? document.querySelector(fallbackSelector) : null;
  const observation = await gatherProductObservation(document, window.location.href, {
    priceText: detected.price,
    currency: detected.currency,
    method: detected.method,
    selector: fallbackSelector ?? null,
    title: detected.title || document.title,
    priceElement: priceEl,
  });
  const isVariantOOS = observation.variant.selectedAvailable === false;

  const banner = document.createElement('div');
  banner.className = 'keensense-banner';
  applyBannerPosition(banner);

  if (bannerStoreProfile?.name) {
    const storeHeader = document.createElement('div');
    storeHeader.className = 'keensense-banner-store';
    if (bannerStoreProfile.logoUrl) {
      const logo = document.createElement('img');
      logo.src = bannerStoreProfile.logoUrl;
      storeHeader.appendChild(logo);
    }
    storeHeader.appendChild(document.createTextNode(bannerStoreProfile.name));
    banner.appendChild(storeHeader);
  }

  const text = document.createElement('span');
  const priceStrong = document.createElement('b');
  priceStrong.textContent = displayPrice;
  if (isVariantOOS) {
    text.appendChild(document.createTextNode('This variant is out of stock at '));
    text.appendChild(priceStrong);
    text.appendChild(document.createTextNode('. Track anyway?'));
  } else {
    text.appendChild(document.createTextNode('Track this product for '));
    text.appendChild(priceStrong);
    if (discountListVal !== null) {
      const listSpan = document.createElement('span');
      listSpan.style.cssText = 'text-decoration:line-through;opacity:0.6';
      // Safe: discountListVal is from parsePrice() (number), formatted via toFixed(2)
      listSpan.textContent = `${displayCurrency}${discountListVal.toFixed(2)}`;
      const pctSpan = document.createElement('span');
      pctSpan.style.color = 'var(--green-strong)';
      pctSpan.style.fontSize = '12px';
      pctSpan.textContent = ` ${discountPct}% off`;
      text.appendChild(document.createTextNode(' '));
      text.appendChild(listSpan);
      text.appendChild(pctSpan);
    }
    text.appendChild(document.createTextNode('?'));
  }

  const btnYes = document.createElement('button');
  btnYes.className = 'btn btn-primary';
  btnYes.textContent = isVariantOOS ? 'Track Anyway' : 'Track Price';

  const btnPick = document.createElement('button');
  btnPick.className = 'btn btn-secondary';
  btnPick.textContent = 'Pick Manually';

  const btnCancel = document.createElement('button');
  btnCancel.className = 'btn btn-ghost';
  btnCancel.appendChild(createCloseSvg());
  btnCancel.style.padding = '8px';

  banner.append(text, btnYes, btnPick, createMoveButton(banner), btnCancel);
  root.appendChild(banner);

  btnYes.addEventListener('click', () => {
    chrome.runtime.sendMessage(
      { type: MSG.ELEMENT_SELECTED, observation },
      (response: ElementSelectedResponse) => {
        if (response?.ok && response.reason === 'already_tracked') {
          showConfirmation(banner, '! Already tracking this product', 'var(--hot)');
        } else if (response?.ok) {
          if (isVariantOOS) {
            showConfirmation(banner, '! Tracking out-of-stock variant', 'var(--hot)');
          } else {
            showConfirmation(banner, '✓ Price tracked!', 'var(--green-strong)');
          }
        } else {
          showConfirmation(banner, '✕ Could not parse price', 'var(--hot-strong)');
        }
      }
    );
  });

  btnPick.addEventListener('click', () => {
    banner.remove();
    document.removeEventListener('keydown', onKeyDown);
    startPicker('Select price element \u00b7 Esc to cancel');
  });

  btnCancel.addEventListener('click', () => {
    cleanupHost();
    document.removeEventListener('keydown', onKeyDown);
  });

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      cleanupHost();
      document.removeEventListener('keydown', onKeyDown);
    }
  }
  document.addEventListener('keydown', onKeyDown);
}
