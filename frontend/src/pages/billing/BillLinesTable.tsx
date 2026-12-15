import { formatPaise } from '@ds/shared';
import { useEffect, useRef } from 'react';
import { EmptyCartPicture } from '../../components/icons';
import { t } from '../../i18n/t';
import type { DraftLine, LineSummary } from './useBillDraft';

interface BillLinesTableProps {
  lines: DraftLine[];
  /** Each line's total or problem, in the same order. */
  summaries: LineSummary[];
  /** The line the counter keys (+ − Delete) act on; highlighted. */
  selectedKey: string | undefined;
  onSelect: (key: string) => void;
  onQuantity: (key: string, quantity: string) => void;
  onDiscount: (key: string, discount: string) => void;
  onRemove: (key: string) => void;
  /** Item id → packs available, from the server's INSUFFICIENT_STOCK refusal of the last save. */
  shortages?: ReadonlyMap<number, number> | undefined;
}

// With 768px or more for itself (the totals beside it take their own): a table with fixed columns,
// so the headings stay put from the empty bill to a long one. With less: each line is a small
// block, with the column names inside.
const head = 'h-9.5 border-b border-blue-300 px-3 pt-0.5 text-right font-medium whitespace-nowrap';
const cell =
  'px-3 py-1.5 text-right whitespace-nowrap @3xl:h-14.5 @3xl:border-b @3xl:border-counter-tint @max-3xl:px-0 @max-3xl:py-1 @max-3xl:text-left';
const input =
  'h-10 rounded-md border bg-white px-2.5 pt-0.5 text-right text-[1.0625rem] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-700';

/** A column's name inside a line, on a narrow screen only (the input names itself already). */
function NarrowLabel({ children }: { children: string }) {
  return (
    <span aria-hidden="true" className="block text-[0.8125rem] text-counter-muted @3xl:hidden">
      {children}
    </span>
  );
}

/**
 * The bill's lines, one row each: number, item (with its code and the stock shown when it was
 * added), price per pack, editable quantity and discount (rupees), line total and a remove button.
 * The selected line, normally the one just scanned, is highlighted and kept in view. A line the
 * server refused for short stock is marked with what is really available. Ruled rows fill the rest
 * of the space; a bill with no items shows a picture and what to do instead.
 */
export function BillLinesTable({
  lines,
  summaries,
  selectedKey,
  onSelect,
  onQuantity,
  onDiscount,
  onRemove,
  shortages,
}: BillLinesTableProps) {
  const selectedRef = useRef<HTMLTableRowElement>(null);
  useEffect(() => {
    selectedRef.current?.scrollIntoView({ block: 'nearest' });
  }, [selectedKey]);

  return (
    <div className="@container flex min-h-full flex-col">
      <table className="w-full border-separate border-spacing-0 text-left @max-3xl:block @3xl:table-fixed">
        <caption className="sr-only">{t('billing.linesCaption')}</caption>
        <thead className="sticky top-0 z-10 bg-counter-head @max-3xl:sr-only">
          <tr className="text-sm text-navy">
            <th scope="col" className={`${head} w-16 pl-5 text-center!`}>
              {t('billing.col.number')}
            </th>
            <th scope="col" className={`${head} text-left!`}>
              {t('billing.col.item')}
            </th>
            <th scope="col" className={`${head} w-30`}>
              {t('billing.col.price')}
            </th>
            <th scope="col" className={`${head} w-25`}>
              {t('billing.col.quantity')}
            </th>
            <th scope="col" className={`${head} w-39`}>
              {t('billing.col.discount')}
            </th>
            <th scope="col" className={`${head} w-32`}>
              {t('billing.col.total')}
            </th>
            <th scope="col" className={`${head} w-15`}>
              <span className="sr-only">{t('billing.col.actions')}</span>
            </th>
          </tr>
        </thead>
        <tbody className="@max-3xl:block">
          {lines.map((line, index) => {
            const summary = summaries[index];
            const problemId = `${line.key}-problem`;
            const stockId = `${line.key}-stock`;
            const available = shortages?.get(line.itemId);
            const selected = line.key === selectedKey;
            return (
              <tr
                key={line.key}
                ref={selected ? selectedRef : undefined}
                aria-current={selected ? 'true' : undefined}
                onClick={() => onSelect(line.key)}
                className={`@3xl:scroll-mt-9.5 @max-3xl:grid @max-3xl:grid-cols-[2.75rem_1fr_1fr_6.5rem] @max-3xl:border-b @max-3xl:border-counter-rule @max-3xl:px-3.5 @max-3xl:py-2 ${selected ? 'bg-counter-tint' : ''}`}
              >
                <td className={`${cell} @3xl:pl-5 @3xl:text-center`}>
                  <span
                    className={`inline-grid size-7.5 place-items-center rounded-sm pt-0.5 ${
                      selected ? 'bg-blue-700 font-semibold text-white' : 'text-counter-muted'
                    }`}
                  >
                    {index + 1}
                  </span>
                </td>
                <td className={`${cell} text-left! whitespace-normal! @max-3xl:col-span-2`}>
                  <p className="text-[1.0625rem] leading-tight font-semibold">{line.name}</p>
                  <p className="flex flex-wrap gap-x-3 text-sm leading-tight text-counter-muted">
                    <span>{t('picker.codeLine', { code: line.code })}</span>
                    <span id={stockId}>{t('billing.inStock', { count: line.stock })}</span>
                    <span className="@3xl:hidden">{formatPaise(line.unitPricePaise)}</span>
                  </p>
                  {available !== undefined && (
                    <p className="text-sm font-semibold text-red-700">
                      {t('billing.available', { count: available })}
                    </p>
                  )}
                  {available === undefined && summary?.overStock && (
                    <p className="text-sm font-medium text-amber-800">
                      {t('billing.overStock', { count: line.stock })}
                    </p>
                  )}
                  {summary?.problem && (
                    <p id={problemId} className="text-sm font-medium text-red-700">
                      {summary.problem}
                    </p>
                  )}
                </td>
                <td className={`${cell} @max-3xl:hidden`}>{formatPaise(line.unitPricePaise)}</td>
                <td className={`${cell} @max-3xl:col-start-2`}>
                  <NarrowLabel>{t('billing.col.quantity')}</NarrowLabel>
                  <input
                    aria-label={t('billing.quantityFor', { name: line.name })}
                    aria-describedby={summary?.problem ? problemId : stockId}
                    aria-invalid={summary?.problem ? true : undefined}
                    inputMode="numeric"
                    autoComplete="off"
                    value={line.quantity}
                    onFocus={() => onSelect(line.key)}
                    onChange={(event) => onQuantity(line.key, event.target.value)}
                    className={`${input} w-17 font-semibold ${summary?.problem ? 'border-red-600' : 'border-counter-edge'}`}
                  />
                </td>
                <td className={cell}>
                  <NarrowLabel>{t('billing.col.discount')}</NarrowLabel>
                  <input
                    aria-label={t('billing.discountFor', { name: line.name })}
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder="0"
                    value={line.discount}
                    onFocus={() => onSelect(line.key)}
                    onChange={(event) => onDiscount(line.key, event.target.value)}
                    className={`${input} w-22 border-counter-edge`}
                  />
                </td>
                <td className={`${cell} text-right! text-lg font-semibold`}>
                  <NarrowLabel>{t('billing.col.total')}</NarrowLabel>
                  {summary === undefined || summary.lineTotalPaise === null
                    ? '—'
                    : formatPaise(summary.lineTotalPaise)}
                </td>
                <td
                  className={`${cell} text-right! @max-3xl:col-start-4 @max-3xl:row-start-1 @3xl:pl-0!`}
                >
                  <button
                    type="button"
                    aria-label={t('billing.removeNamed', { name: line.name })}
                    title={t('billing.removeNamed', { name: line.name })}
                    onClick={(event) => {
                      event.stopPropagation();
                      onRemove(line.key);
                    }}
                    className="inline-flex size-10 items-center justify-center rounded-md text-2xl text-counter-muted hover:bg-red-100 hover:text-red-700 focus-visible:outline-2 focus-visible:outline-blue-700"
                  >
                    <span aria-hidden="true">{t('billing.removeMark')}</span>
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {lines.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center px-5 py-6 text-center">
          <EmptyCartPicture className="mb-3 h-32.5 w-52.5" />
          <p className="text-2xl font-semibold">{t('billing.emptyTitle')}</p>
          <p className="text-lg text-counter-muted">{t('billing.emptyHint')}</p>
        </div>
      ) : (
        <div className="ruled-rows min-h-14.5 flex-1" />
      )}
    </div>
  );
}
