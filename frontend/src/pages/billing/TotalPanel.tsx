import { formatPaise } from '@ds/shared';
import type { ReactNode } from 'react';
import { BagPicture } from '../../components/icons';

/** From one lakh rupees the figure is set smaller, so it stays on one line. */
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
  return (
    <div className="relative shrink-0 overflow-hidden bg-linear-[115deg,#0a2c80_10%,#1457d8_90%] px-5.5 pt-3 pb-3.5 text-white">
      <BagPicture className="absolute right-3.5 bottom-0 h-3/5" />
      <div className="relative">
        <div className="text-white/90">{label}</div>
        <p
          aria-live={live ? 'polite' : undefined}
          className={`leading-[1.12] font-semibold tracking-[-0.01em] whitespace-nowrap ${
            amountPaise >= LONG_TOTAL_PAISE ? 'text-[2.625rem]' : 'text-[3.375rem]'
          }`}
        >
          {formatPaise(amountPaise)}
        </p>
        {note !== undefined && <p className="text-white/90">{note}</p>}
      </div>
    </div>
  );
}
