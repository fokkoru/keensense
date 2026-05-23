import { MSG } from '../shared/messages';
import type { StockStatus } from '../shared/types';
import type { TrackAvailabilityResponse } from '../shared/messages';
import { classifyText } from '../shared/availability';
import { getHost, cleanupHost } from './shadow-host';
import {
  createMoveButton,
  createCloseSvg,
  showConfirmation,
  getStockLabel,
  applyBannerPosition,
} from './banner-widgets';
import { gatherProductObservation } from './gather-observation';
import { startPicker } from './element-picker';

export function showAvailabilityBanner(
  availability: string,
  meta: { title?: string },
  availabilitySelector?: string,
  status?: StockStatus
) {
  const root = getHost();
  const stockLabel = getStockLabel(status ?? classifyText(availability));

  const banner = document.createElement('div');
  banner.className = 'keensense-banner';
  applyBannerPosition(banner);

  const text = document.createElement('span');
  const bold = document.createElement('b');
  bold.textContent = stockLabel;
  text.append('This product is ', bold, '. Track to get notified when available?');

  const btnTrack = document.createElement('button');
  btnTrack.className = 'btn btn-primary';
  btnTrack.textContent = 'Track Availability';

  const btnPick = document.createElement('button');
  btnPick.className = 'btn btn-secondary';
  btnPick.textContent = 'Pick Price Manually';

  const btnCancel = document.createElement('button');
  btnCancel.className = 'btn btn-ghost';
  btnCancel.appendChild(createCloseSvg());
  btnCancel.style.padding = '8px';

  banner.append(text, btnTrack, btnPick, createMoveButton(banner), btnCancel);
  root.appendChild(banner);

  btnTrack.addEventListener('click', async () => {
    const availabilityText = typeof status === 'string' && status ? status : (availability ?? null);
    const observation = await gatherProductObservation(document, window.location.href, {
      title: meta.title || document.title,
      availabilityText,
      availabilitySelector: availabilitySelector ?? null,
    });
    if (status) observation.availability.classified = status;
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
