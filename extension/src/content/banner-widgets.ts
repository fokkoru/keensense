import { cleanupHost } from './shadow-host';
import type { StockStatus } from '../shared/types';

let bannerPosition: 'top' | 'bottom' = 'top';

export function applyBannerPosition(banner: HTMLElement): void {
  if (bannerPosition === 'bottom') {
    banner.classList.add('keensense-banner--bottom');
  }
}

export function createMoveButton(banner: HTMLElement): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.className = 'keensense-banner-move';

  function updateLabel() {
    btn.textContent = bannerPosition === 'top' ? 'Move \u2193' : 'Move \u2191';
  }

  updateLabel();

  btn.addEventListener('click', () => {
    bannerPosition = bannerPosition === 'top' ? 'bottom' : 'top';
    banner.classList.toggle('keensense-banner--bottom', bannerPosition === 'bottom');
    updateLabel();
  });

  return btn;
}

export function createCloseSvg(): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('width', '16');
  svg.setAttribute('height', '16');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  const line1 = document.createElementNS('http://www.w3.org/2000/svg', 'line');
  line1.setAttribute('x1', '18');
  line1.setAttribute('y1', '6');
  line1.setAttribute('x2', '6');
  line1.setAttribute('y2', '18');
  const line2 = document.createElementNS('http://www.w3.org/2000/svg', 'line');
  line2.setAttribute('x1', '6');
  line2.setAttribute('y1', '6');
  line2.setAttribute('x2', '18');
  line2.setAttribute('y2', '18');
  svg.append(line1, line2);
  return svg;
}

export function showConfirmation(banner: HTMLElement, message: string, textColor: string) {
  while (banner.firstChild) banner.removeChild(banner.firstChild);
  banner.style.color = textColor;
  banner.style.fontWeight = '600';
  banner.textContent = message;

  const moveY = banner.classList.contains('keensense-banner--bottom') ? '10px' : '-10px';
  setTimeout(() => {
    banner.style.opacity = '0';
    banner.style.transform = `translate(-50%, ${moveY})`;
    setTimeout(() => cleanupHost(), 300);
  }, 1500);
}

export function getStockLabel(status: StockStatus): string {
  const labels: Record<string, string> = {
    out_of_stock: 'Out of Stock',
    back_order: 'Available for Back Order',
    discontinued: 'Discontinued',
    in_stock: 'In Stock',
    unknown: 'unavailable',
  };
  return labels[status] ?? 'unavailable';
}
