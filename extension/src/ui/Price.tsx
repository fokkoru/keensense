import { useLayoutEffect, useRef } from 'preact/hooks';

/** The cents stand small and raised, as on a shelf label. Read aloud, the price stays whole. */
export function Price({ text }: { text: string }) {
  // `formatPrice` writes every currency the English way: the last point begins the cents.
  const [, whole, cents] = /^(.*)\.(\d+)$/.exec(text) ?? [];
  if (!cents) return <span class="price">{text}</span>;
  return (
    <span class="price">
      <span class="visually-hidden">{text}</span>
      <span aria-hidden="true">
        {whole}
        <sup>{cents}</sup>
      </span>
    </span>
  );
}

interface BigPriceProps {
  text: string;
  /** The state of the stock, when there is no price to show */
  isWords?: boolean;
}

/** As large as the style sheet says, or as large as fits: a price is never cut or wrapped. */
export function BigPrice({ text, isWords }: BigPriceProps) {
  const ref = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    const fit = () => {
      el.style.fontSize = '';
      const { clientWidth, scrollWidth } = el;
      if (scrollWidth <= clientWidth) return;
      const size = parseFloat(getComputedStyle(el).fontSize);
      el.style.fontSize = `${Math.floor((size * clientWidth) / scrollWidth)}px`;
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    void document.fonts.ready.then(fit);
    return () => observer.disconnect();
  }, [text]);

  return (
    <p ref={ref} class={`big-price${isWords ? ' is-words' : ''}`}>
      <Price text={text} />
    </p>
  );
}
