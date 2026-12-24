export const CONTENT_SHADOW_CSS = `
  .panel {
    position: fixed;
    top: 16px;
    left: 50%;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 12px;
    width: max-content;
    max-width: min(640px, calc(100vw - 32px));
    padding: 12px 12px 12px 18px;
    transform: translateX(-50%);
    border: 2px solid var(--ink);
    border-radius: var(--radius);
    background: var(--brand);
    box-shadow: var(--shadow);
    font: 15px/1.4 var(--font);
    text-align: left;
    pointer-events: auto;
  }
  .panel.is-low {
    top: auto;
    bottom: 16px;
  }
  .panel-text {
    flex: 1 1 200px;
  }
  .panel-text b {
    display: block;
    font-weight: 900;
    font-size: 17px;
    line-height: 1.25;
  }
  .panel-tools {
    display: flex;
  }
  .panel-tools .is-up {
    transform: rotate(180deg);
  }
  .highlight {
    position: fixed;
    border: 3px solid var(--ink);
    outline: 3px solid var(--brand);
    pointer-events: none;
  }
  .readout {
    position: fixed;
    max-width: 260px;
    padding: 2px 10px;
    overflow: hidden;
    border: 2px solid var(--ink);
    background: #fff;
    color: var(--ink);
    font: 14px/1.6 var(--font);
    pointer-events: none;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  /* The tag that KeenSense would put on this price. The dark edge shows it on any page. */
  .readout.is-price {
    isolation: isolate;
    padding: 4px 14px 4px 28px;
    border: 0;
    background: var(--ink);
    clip-path: polygon(0 50%, 16px 0, 100% 0, 100% 100%, 16px 100%);
    font: 900 26px/1.2 var(--font-price);
  }
  .readout.is-price::before {
    position: absolute;
    inset: 3px 3px 3px 5px;
    z-index: -1;
    background: var(--brand);
    clip-path: polygon(0 50%, 13px 0, 100% 0, 100% 100%, 13px 100%);
    content: '';
  }
  [hidden] {
    display: none;
  }
`;
