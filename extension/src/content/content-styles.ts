export const CONTENT_SHADOW_CSS = `
    .keensense-banner {
      position: fixed; top: 16px; left: 50%; transform: translateX(-50%);
      background: var(--surface);
      backdrop-filter: blur(12px);
      -webkit-backdrop-filter: blur(12px);
      border: 1px solid var(--border);
      color: var(--text);
      padding: 12px 20px;
      font-family: var(--font-sans);
      font-size: 14px;
      line-height: 1.4;
      -webkit-font-smoothing: antialiased;
      border-radius: var(--radius-lg);
      box-shadow: 0 8px 32px rgba(0,0,0,0.4);
      display: flex; justify-content: center; align-items: center; gap: 12px;
      pointer-events: auto;
      z-index: 2147483647;
      transition: top 0.3s cubic-bezier(0.16, 1, 0.3, 1),
                  bottom 0.3s cubic-bezier(0.16, 1, 0.3, 1),
                  opacity 0.3s cubic-bezier(0.16, 1, 0.3, 1),
                  transform 0.3s cubic-bezier(0.16, 1, 0.3, 1);
    }
    .keensense-banner--bottom {
      top: auto;
      bottom: 16px;
    }
    .keensense-banner-store {
      font-size: 12px;
      opacity: 0.7;
      display: flex;
      align-items: center;
      gap: 4px;
      white-space: nowrap;
    }
    .keensense-banner-store img {
      width: 16px; height: 16px; border-radius: 2px;
    }
    .keensense-banner-text {
      font-weight: 500;
      opacity: 0.9;
    }
    .keensense-banner-move {
      background: transparent;
      border: none;
      color: var(--text-muted);
      font-family: var(--font-sans);
      font-size: 11px;
      font-weight: 500;
      padding: 4px 8px;
      cursor: pointer;
      pointer-events: auto;
      white-space: nowrap;
      border-radius: var(--radius-sm);
      transition: color 0.15s ease, background 0.15s ease;
    }
    .keensense-banner-move:hover {
      color: var(--text);
      background: rgba(255, 255, 255, 0.08);
    }
    .keensense-overlay {
      position: fixed; pointer-events: none;
      border: 2px solid var(--accent);
      background: color-mix(in srgb, var(--accent) 15%, transparent);
      border-radius: var(--radius-sm);
      box-shadow: 0 0 0 1px rgba(255,255,255,0.2), 0 4px 12px color-mix(in srgb, var(--accent) 20%, transparent);
      transition: all 0.1s ease-out;
      z-index: 2147483646;
      display: none;
    }
    .keensense-tooltip {
      position: fixed; background: var(--surface-raised); color: var(--text);
      padding: 6px 10px; border-radius: var(--radius-sm); font-size: 12px; font-weight: 500;
      pointer-events: none; z-index: 2147483647;
      box-shadow: 0 4px 12px rgba(0,0,0,0.2); border: 1px solid var(--border);
      max-width: 250px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      display: none;
    }
  `;
