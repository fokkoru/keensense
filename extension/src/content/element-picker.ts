import { generateSelector } from '../utils/selector';
import { parsePrice, extractCurrency } from '../shared/price';
import { MSG } from '../shared/messages';
import type { StockStatus } from '../shared/types';
import type { ElementSelectedResponse, TrackAvailabilityResponse } from '../shared/messages';
import { classifyText } from '../shared/availability';
import { getHost, cleanupHost, getShadowHost } from './shadow-host';
import {
  createMoveButton,
  createCloseSvg,
  showConfirmation,
  getStockLabel,
  applyBannerPosition,
} from './banner-widgets';
import { extractPriceText } from './page-extraction';
import { gatherProductObservation } from './gather-observation';

export function startPicker(
  bannerText: string,
  hint?: { price: string; currency: string | null } | null
) {
  const root = getHost();

  const overlay = document.createElement('div');
  overlay.className = 'keensense-overlay';

  const tooltip = document.createElement('div');
  tooltip.className = 'keensense-tooltip';

  const banner = document.createElement('div');
  banner.className = 'keensense-banner';
  applyBannerPosition(banner);

  const bannerSpan = document.createElement('span');
  bannerSpan.className = 'keensense-banner-text';
  if (hint) {
    const parsed = parsePrice(hint.price);
    const currency = hint.currency ?? extractCurrency(hint.price) ?? '';
    const priceLabel = parsed !== null ? `${currency}${parsed.toFixed(2)}` : hint.price;
    const strong = document.createElement('b');
    strong.textContent = priceLabel;
    bannerSpan.append('Currently detected: ', strong, ' \u00b7 ', bannerText);
  } else {
    bannerSpan.textContent = bannerText;
  }

  const btnCancel = document.createElement('button');
  btnCancel.className = 'btn btn-ghost';
  btnCancel.appendChild(createCloseSvg());
  btnCancel.style.padding = '8px';
  btnCancel.addEventListener('click', () => {
    teardownEvents();
    cleanupHost();
  });

  banner.append(bannerSpan, createMoveButton(banner), btnCancel);

  root.append(overlay, tooltip, banner);

  let hoveredEl: Element | null = null;

  function onMouseOver(e: Event) {
    const target = e.target as Element;
    if (getShadowHost()?.contains(target)) return;

    hoveredEl = target;
    const rect = target.getBoundingClientRect();

    overlay.style.display = 'block';
    overlay.style.top = rect.top - 4 + 'px';
    overlay.style.left = rect.left - 4 + 'px';
    overlay.style.width = rect.width + 8 + 'px';
    overlay.style.height = rect.height + 8 + 'px';

    const text = (target as HTMLElement).innerText?.trim() ?? target.textContent?.trim() ?? '';
    tooltip.textContent = text.slice(0, 80) || target.tagName.toLowerCase();
    tooltip.style.display = 'block';
    tooltip.style.top = Math.max(0, rect.top - 34) + 'px';
    tooltip.style.left = rect.left + 'px';
  }

  async function onClick(e: Event) {
    if (getShadowHost()?.contains(e.target as Element)) return;

    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();

    if (!hoveredEl) return;

    const selector = generateSelector(hoveredEl);
    const priceText = extractPriceText(hoveredEl);
    const price = parsePrice(priceText);

    if (price !== null) {
      const observation = await gatherProductObservation(document, window.location.href, {
        priceText,
        currency: extractCurrency(priceText) ?? null,
        method: 'dom_selector',
        selector,
        priceElement: hoveredEl,
      });

      chrome.runtime.sendMessage(
        { type: MSG.ELEMENT_SELECTED, observation },
        (response: ElementSelectedResponse) => {
          teardownEvents();
          overlay.style.display = 'none';
          tooltip.style.display = 'none';

          if (response?.ok && response.reason === 'already_tracked') {
            showConfirmation(banner, '! Already tracking this product', 'var(--hot)');
          } else if (response?.ok) {
            const oosVariant = observation.variant.selectedAvailable === false;
            if (oosVariant) {
              showConfirmation(banner, '! Tracking out-of-stock variant', 'var(--hot)');
            } else {
              showConfirmation(banner, '\u2713 Price tracked!', 'var(--green-strong)');
            }
          } else {
            showConfirmation(banner, '\u2715 Could not parse price', 'var(--hot-strong)');
          }
        }
      );
      return;
    }

    // --- Non-price element: classify and prompt ---
    const stockStatus = classifyText(priceText);
    teardownEvents();
    overlay.style.display = 'none';
    tooltip.style.display = 'none';

    if (stockStatus !== 'unknown') {
      showAvailabilityPickerConfirm(stockStatus, selector, banner);
    } else {
      showUnknownElementPrompt(selector, banner);
    }
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      teardownEvents();
      cleanupHost();
    }
  }

  function teardownEvents() {
    document.removeEventListener('mouseover', onMouseOver, true);
    document.removeEventListener('click', onClick, true);
    document.removeEventListener('keydown', onKeyDown, true);
  }

  document.addEventListener('mouseover', onMouseOver, true);
  document.addEventListener('click', onClick, true);
  document.addEventListener('keydown', onKeyDown, true);
}

function showAvailabilityPickerConfirm(
  status: StockStatus,
  availabilitySelector: string,
  banner: HTMLElement
) {
  while (banner.firstChild) banner.removeChild(banner.firstChild);

  const stockLabel = getStockLabel(status);
  const text = document.createElement('span');
  const bold = document.createElement('b');
  bold.textContent = stockLabel;
  text.append('This looks like ', bold, '. Track to get notified when available?');

  const btnTrack = document.createElement('button');
  btnTrack.className = 'btn btn-primary';
  btnTrack.textContent = 'Track Availability';

  const btnRetry = document.createElement('button');
  btnRetry.className = 'btn btn-secondary';
  btnRetry.textContent = 'Pick Another Element';

  const btnCancel = document.createElement('button');
  btnCancel.className = 'btn btn-ghost';
  btnCancel.appendChild(createCloseSvg());
  btnCancel.style.padding = '8px';

  banner.append(text, btnTrack, btnRetry, createMoveButton(banner), btnCancel);

  btnTrack.addEventListener('click', async () => {
    const observation = await gatherProductObservation(document, window.location.href, {
      availabilityText: status,
      availabilitySelector,
    });
    observation.availability.classified = status;
    chrome.runtime.sendMessage(
      { type: MSG.TRACK_AVAILABILITY, observation },
      (response: TrackAvailabilityResponse) => {
        if (response?.ok && response.reason === 'created') {
          showConfirmation(banner, '\u2713 Tracking availability!', 'var(--green-strong)');
        } else if (response?.ok && response.reason === 'already_tracked') {
          showConfirmation(banner, '! Already tracking this product', 'var(--hot)');
        } else {
          showConfirmation(banner, '\u2715 Could not track', 'var(--hot-strong)');
        }
      }
    );
  });

  btnRetry.addEventListener('click', () => {
    cleanupHost();
    startPicker('Select element \u00b7 Esc to cancel');
  });

  btnCancel.addEventListener('click', () => cleanupHost());
}

function showUnknownElementPrompt(availabilitySelector: string, banner: HTMLElement) {
  while (banner.firstChild) banner.removeChild(banner.firstChild);

  const text = document.createElement('span');
  text.textContent =
    "This doesn't look like a price or availability. Track as availability indicator?";

  const btnTrack = document.createElement('button');
  btnTrack.className = 'btn btn-primary';
  btnTrack.textContent = 'Track Availability';

  const btnCancel = document.createElement('button');
  btnCancel.className = 'btn btn-ghost';
  btnCancel.appendChild(createCloseSvg());
  btnCancel.style.padding = '8px';

  banner.append(text, btnTrack, createMoveButton(banner), btnCancel);

  btnTrack.addEventListener('click', async () => {
    const observation = await gatherProductObservation(document, window.location.href, {
      availabilitySelector,
    });
    chrome.runtime.sendMessage(
      { type: MSG.TRACK_AVAILABILITY, observation },
      (response: TrackAvailabilityResponse) => {
        if (response?.ok && response.reason === 'created') {
          showConfirmation(banner, '\u2713 Tracking availability!', 'var(--green-strong)');
        } else if (response?.ok && response.reason === 'already_tracked') {
          showConfirmation(banner, '! Already tracking this product', 'var(--hot)');
        } else {
          showConfirmation(banner, '\u2715 Could not track', 'var(--hot-strong)');
        }
      }
    );
  });

  btnCancel.addEventListener('click', () => cleanupHost());
}
