import { useState } from 'preact/hooks';
import { thumbMark, thumbPaper } from './thumb-mark';

interface ThumbProps {
  src: string | undefined;
  /** Of the product or the store; stands in for a missing picture */
  name: string;
}

export function Thumb({ src, name }: ThumbProps) {
  const [failedSrc, setFailedSrc] = useState<string>();
  return src && src !== failedSrc ? (
    <span class="thumb">
      <img src={src} alt="" loading="lazy" onError={() => setFailedSrc(src)} />
    </span>
  ) : (
    <span
      class={`thumb is-ticket is-paper-${thumbPaper(name)}`}
      data-mark={thumbMark(name)}
      aria-hidden="true"
    />
  );
}
