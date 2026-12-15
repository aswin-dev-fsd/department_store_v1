// The few pictures the app draws itself. All are decoration beside a text label, so they are
// hidden from screen readers; size and place come from className.

interface IconProps {
  className?: string;
}

/** A shopping cart, beside the app's name. */
export function CartIcon({ className }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d="M2 4h3l3 11h10l3-8H6M8 15l-1 3h11" />
      <circle cx="9" cy="21" r="1" />
      <circle cx="17" cy="21" r="1" />
    </svg>
  );
}

/** A barcode, in the counter's scan box. */
export function BarcodeIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 28 22" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M0 0h3v22H0zM5 0h1.5v22H5zM9 0h4v22H9zM15 0h1.5v22H15zM18.5 0h3v22h-3zM23 0h1.5v22H23zM26 0h2v22h-2z" />
    </svg>
  );
}

/** A telephone handset, in the customer's mobile number box. */
export function PhoneIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M6.6 2.5 10 3l1.4 5.2-2.6 2.1a14 14 0 0 0 5 5l2.1-2.6 5.2 1.4.4 3.3c.1 1.9-1.3 3.4-3.2 3.4C9.6 20.8 3.2 14.4 3.2 5.7c0-1.9 1.5-3.3 3.4-3.2Z" />
    </svg>
  );
}

/** A payment card, on the Pay button. */
export function CardIcon({ className }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      aria-hidden="true"
      className={className}
    >
      <rect x="2" y="5" width="20" height="14" rx="2" />
      <path d="M2 10h20M6 15h4" />
    </svg>
  );
}

/** A cart on a pale shape, shown while the bill has no items. */
export function EmptyCartPicture({ className }: IconProps) {
  return (
    <svg viewBox="0 0 210 130" aria-hidden="true" className={className}>
      <path
        d="M38 24C58 2 96 16 124 11c34-6 66 2 74 32 7 28-2 62-34 73-28 10-48-4-78 1-34 6-66 1-76-26C1 66 16 46 38 24Z"
        className="fill-counter-tint"
      />
      <g
        fill="none"
        strokeWidth="6"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="stroke-blue-700"
      >
        <path d="M51 22h15l20 62h57l13-47H71" />
        <path d="M86 84l-7 14h66" />
        <path d="M77 53h74M82 69h65M94 38l7 45M114 38v45M134 38l-7 45" strokeWidth="4" />
        <circle cx="91" cy="112" r="6" fill="#fff" strokeWidth="5" />
        <circle cx="134" cy="112" r="6" fill="#fff" strokeWidth="5" />
      </g>
    </svg>
  );
}

/** A faded shopping bag, behind the total. */
export function BagPicture({ className }: IconProps) {
  return (
    <svg viewBox="0 0 100 112" aria-hidden="true" className={className}>
      <path d="M12 38h76l10 74H2z" fill="#fff" fillOpacity=".17" />
      <path
        d="M31 54V30a19 19 0 0 1 38 0v24"
        fill="none"
        stroke="#fff"
        strokeOpacity=".26"
        strokeWidth="7"
        strokeLinecap="round"
      />
    </svg>
  );
}
