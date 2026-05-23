import type { ComponentChildren } from 'preact';
import { ArchiveIcon, PageXIcon, PauseIcon, PlayIcon } from './shared/icons';

export type PauseBannerSource = 'user' | 'page' | 'stock';

interface PauseBannerProps {
  src: PauseBannerSource;
  title: ComponentChildren;
  sub: ComponentChildren;
  action?: string;
  onAction?: () => void;
}

export function PauseBanner({ src, title, sub, action = 'Resume', onAction }: PauseBannerProps) {
  const cls = src === 'page' ? ' src-page' : src === 'stock' ? ' src-stock' : '';
  const Glyph = src === 'page' ? PageXIcon : src === 'stock' ? ArchiveIcon : PauseIcon;
  return (
    <div class={`pause-banner${cls}`}>
      <span class="pause-banner-icon">
        <Glyph size={12} />
      </span>
      <div class="pause-banner-body">
        <div class="pause-banner-title">{title}</div>
        <div class="pause-banner-sub">{sub}</div>
      </div>
      {onAction && (
        <button type="button" class="pause-banner-action" onClick={onAction}>
          <PlayIcon size={10} /> {action}
        </button>
      )}
    </div>
  );
}
