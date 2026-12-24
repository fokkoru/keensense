import { createPortal } from 'preact/compat';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren, JSX, RefObject } from 'preact';

const EDGE_PAD = 8;
const TRIGGER_GAP = 6;

interface Viewport {
  width: number;
  height: number;
}

interface MenuSize {
  width: number;
  height: number;
}

interface TriggerRect {
  top: number;
  bottom: number;
  right: number;
}

export interface MenuPosition {
  top: number;
  left: number;
  placement: 'below' | 'above';
}

export function computeMenuPosition(
  trigger: TriggerRect,
  menu: MenuSize,
  viewport: Viewport
): MenuPosition {
  const spaceBelow = viewport.height - trigger.bottom;
  const spaceAbove = trigger.top;
  const fitsBelow = spaceBelow >= menu.height + EDGE_PAD;
  const placement: MenuPosition['placement'] =
    fitsBelow || spaceBelow >= spaceAbove ? 'below' : 'above';

  const top =
    placement === 'below' ? trigger.bottom + TRIGGER_GAP : trigger.top - menu.height - TRIGGER_GAP;

  const rawLeft = trigger.right - menu.width;
  const maxLeft = viewport.width - menu.width - EDGE_PAD;
  const left = Math.max(EDGE_PAD, Math.min(rawLeft, maxLeft));

  return { top, left, placement };
}

interface MenuPortalProps {
  triggerRef: RefObject<HTMLElement | null>;
  onClose: () => void;
  surfaceClass: string;
  children: ComponentChildren;
}

export function MenuPortal({
  triggerRef,
  onClose,
  surfaceClass,
  children,
}: MenuPortalProps): JSX.Element | null {
  const surfaceRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<MenuPosition | null>(null);

  useLayoutEffect(() => {
    const trigger = triggerRef.current;
    const surface = surfaceRef.current;
    if (!trigger || !surface) return;
    const triggerRect = trigger.getBoundingClientRect();
    const menuRect = surface.getBoundingClientRect();
    const next = computeMenuPosition(
      { top: triggerRect.top, bottom: triggerRect.bottom, right: triggerRect.right },
      { width: menuRect.width, height: menuRect.height },
      { width: window.innerWidth, height: window.innerHeight }
    );
    setPosition((prev) => {
      if (
        prev &&
        prev.top === next.top &&
        prev.left === next.left &&
        prev.placement === next.placement
      ) {
        return prev;
      }
      return next;
    });
  }, [triggerRef, children]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const onScroll = () => onClose();
    const onResize = () => onClose();
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, { capture: true, passive: true });
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, { capture: true });
      window.removeEventListener('resize', onResize);
    };
  }, [onClose]);

  const surfaceStyle = position
    ? {
        top: `${position.top}px`,
        left: `${position.left}px`,
      }
    : { top: '-9999px', left: '-9999px' };

  const placementClass = position?.placement === 'above' ? ' is-above' : '';

  return createPortal(
    <>
      <div class="menu-scrim" onClick={onClose} />
      <div
        ref={surfaceRef}
        class={`${surfaceClass}${placementClass}`}
        role="menu"
        style={surfaceStyle}
      >
        {children}
      </div>
    </>,
    document.body
  );
}
