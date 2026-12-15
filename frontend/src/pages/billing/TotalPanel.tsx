import { formatPaise } from '@ds/shared';
import type { ReactNode } from 'react';
import { BagPicture } from '../../components/icons';

/** From one lakh rupees the figure is set smaller, even where there is room. */
const LONG_TOTAL_PAISE = 1_00_000_00;

interface TotalPanelProps {
  /** What the amount is: "Total" on the bill, the dialog's title in the payment step. */
  label: ReactNode;
  amountPaise: number;
  /** A line under the amount, such as the number of lines and packs. */
  note?: string;
  /** Read the amount out when it changes. */
  live?: boolean;
}

/** The big amount on blue, like a till's customer display: on the bill and in the payment step. */
export function TotalPanel({ label, amountPaise, note, live = false }: TotalPanelProps) {
  const amount = formatPaise(amountPaise);
  const largest = amountPaise >= LONG_TOTAL_PAISE ? '2.625rem' : '3.375rem';
  // A character of this font is at most 0.49em wide here, so this size always fits on one line
  const fits = `calc(100cqw / ${(amount.length * 0.49).toFixed(2)})`;

  return (
    <div className="@container relative shrink-0 overflow-hidden bg-linear-[115deg,#0a2c80_10%,#1457d8_90%] px-5.5 pt-3 pb-3.5 text-white">
      {/* Shrinks with the panel, to stay clear of the figure */}
      <BagPicture className="absolute right-3.5 bottom-0 h-[min(60%,calc(50cqw-4.6rem))]" />
      <div className="relative">
        <div className="text-white/90">{label}</div>
        <p
          aria-live={live ? 'polite' : undefined}
          // One height for every size, so nothing below moves as the total grows
          className="flex h-15 items-center font-semibold tracking-[-0.01em] whitespace-nowrap"
          style={{ fontSize: `min(${largest}, ${fits})` }}
        >
          {amount}
        </p>
        {note !== undefined && <p className="text-white/90">{note}</p>}
      </div>
    </div>
  );
}
