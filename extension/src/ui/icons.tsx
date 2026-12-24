import type { ComponentChildren } from 'preact';

interface IconProps {
  size?: number;
}

/** Drawn like a sign in a shop: straight ends, sharp corners, solid heads on the arrows. */
function icon(children: ComponentChildren) {
  return function Icon({ size = 18 }: IconProps) {
    return (
      <svg
        class="icon"
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2.4"
        aria-hidden="true"
      >
        {children}
      </svg>
    );
  };
}

function solid(path: string) {
  return icon(<path d={path} fill="currentColor" fill-rule="evenodd" stroke="none" />);
}

/** Lines, and the parts of the same icon that are filled. */
function drawn(lines: string, filled: string) {
  return icon(
    <>
      <path d={lines} />
      <path d={filled} fill="currentColor" stroke="none" />
    </>
  );
}

/* Sections and states are solid. */
export const ProductsIcon = solid(
  'M2 2h10l10 10-10 10L2 12zM7.5 5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z'
);
export const StoresIcon = solid(
  'M3 2h18l2 7a3.6 3.6 0 0 1-3 3.4V22h-7v-6H9v6H4v-9.6A3.6 3.6 0 0 1 1 9zM15 14v3h3v-3z'
);
export const ChecksIcon = solid(
  'M12 1a11 11 0 1 1 0 22 11 11 0 0 1 0-22zM10.5 5v8.2l5.6 3.4 1.6-2.6-4.2-2.5V5z'
);
export const SettingsIcon = solid('M2 5h8V2h5v3h7v4h-7v3h-5V9H2zM2 15h3v-3h5v3h12v4H10v3H5v-3H2z');
export const AlertIcon = solid('M12 1.5 23.5 22H.5zM10.5 8.5V15h3V8.5zM10.5 16.8v2.7h3v-2.7z');
export const OutOfStockIcon = solid('M2 3h20v5H2zM3.5 10h17v12h-17zM8 12.5v3h8v-3z');
export const DiscontinuedIcon = solid('M12 1a11 11 0 1 1 0 22 11 11 0 0 1 0-22zM6 10v4h12v-4z');
export const TargetReachedIcon = solid(
  'M12 1a11 11 0 1 1 0 22 11 11 0 0 1 0-22zM17 6.6l-6.8 7-3-3L5 12.9l5.2 5.2 9-9.3z'
);
export const PauseIcon = solid('M5 4h5v16H5zM14 4h5v16h-5z');
export const PlayIcon = solid('M6 3v18l15-9z');
export const EditIcon = solid(
  'M3 21l1.2-5.6L14.6 5 19 9.4 8.6 19.8zM16 3.6 18.4 1.2 22.8 5.6 20.4 8z'
);
export const MoreIcon = solid('M3 10.2h3.6v3.6H3zM10.2 10.2h3.6v3.6h-3.6zM17.4 10.2H21v3.6h-3.6z');
export const ChevronIcon = solid('M8 4.5v15l9-7.5z');

/* Actions that repeat in every row are lines, so that the rows stay quiet. */
export const CheckIcon = icon(<path d="M3 12.5l6.5 6.5L21 5.5" stroke-width="3.4" />);
export const CloseIcon = icon(<path d="M5 5l14 14M19 5 5 19" />);
export const PlusIcon = icon(<path d="M12 4v16M4 12h16" />);
export const SearchIcon = icon(
  <>
    <circle cx="10" cy="10" r="6.5" />
    <path d="M14.8 14.8 21.5 21.5" stroke-width="3.4" />
  </>
);
export const RefreshIcon = drawn(
  'M18.5 8.5A7.6 7.6 0 0 0 4.7 10M5.5 15.5A7.6 7.6 0 0 0 19.3 14',
  'M21.5 2.5v8.5H13zM2.5 21.5V13H11z'
);
export const TrashIcon = icon(
  <path d="M5 8.5 6 21h12l1-12.5M2.5 6.5h19M8.8 6V3h6.4v3M10 11v6.5M14 11v6.5" />
);
export const ExternalIcon = drawn('M11 5H4v15h15v-7M9.5 14.5 18 6', 'M12.5 2.5h9v9z');
export const BackIcon = drawn('M21.5 12H9', 'M11 4.5v15L2.5 12z');
export const ArrowUpIcon = drawn('M12 21.5V9', 'M4.5 11.5h15L12 2.5z');
export const ArrowDownIcon = drawn('M12 2.5V15', 'M4.5 12.5h15L12 21.5z');
export const ReceiptIcon = icon(
  <path d="M5 2.5h14V21l-2.3-1.8L14.3 21 12 19.2 9.7 21l-2.4-1.8L5 21zM8.5 8h7M8.5 12.5h7" />
);
