import { formatPaise } from '@ds/shared';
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

const cell = 'px-2 py-1.5 align-top';
const input =
  'h-9 rounded-md border bg-white px-2 text-right text-base focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-700';

/**
 * The bill's lines as a dense grid, one row each: number, item (with its code and the stock shown
 * when it was added), price per pack, editable quantity and discount (rupees), line total and a
 * remove button. The selected line, normally the one just scanned, is highlighted. A line the
 * server refused for short stock is marked with what is really available.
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
  if (lines.length === 0) {
    return <p className="py-10 text-center text-slate-600">{t('billing.empty')}</p>;
  }

  return (
    <table className="w-full text-left">
      <caption className="sr-only">{t('billing.linesCaption')}</caption>
      <thead className="sticky top-0 z-10 bg-slate-100">
        <tr className="text-sm text-slate-700">
          <th scope="col" className={`${cell} w-10 text-right font-medium`}>
            {t('billing.col.number')}
          </th>
          <th scope="col" className={`${cell} font-medium`}>
            {t('billing.col.item')}
          </th>
          <th scope="col" className={`${cell} text-right font-medium`}>
            {t('billing.col.price')}
          </th>
          <th scope="col" className={`${cell} text-right font-medium`}>
            {t('billing.col.quantity')}
          </th>
          <th scope="col" className={`${cell} text-right font-medium`}>
            {t('billing.col.discount')}
          </th>
          <th scope="col" className={`${cell} text-right font-medium`}>
            {t('billing.col.total')}
          </th>
          <th scope="col" className={cell}>
            <span className="sr-only">{t('billing.col.actions')}</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {lines.map((line, index) => {
          const summary = summaries[index];
          const problemId = `${line.key}-problem`;
          const stockId = `${line.key}-stock`;
          const available = shortages?.get(line.itemId);
          const selected = line.key === selectedKey;
          return (
            <tr
              key={line.key}
              aria-current={selected ? 'true' : undefined}
              onClick={() => onSelect(line.key)}
              className={`border-b border-slate-100 ${selected ? 'bg-blue-50 outline-2 -outline-offset-2 outline-blue-600' : ''}`}
            >
              <td className={`${cell} pt-2.5 text-right text-slate-600 tabular-nums`}>
                {index + 1}
              </td>
              <td className={cell}>
                <p className="leading-snug font-medium">{line.name}</p>
                <p className="text-xs text-slate-600">
                  {t('picker.codeLine', { code: line.code })} ·{' '}
                  <span id={stockId}>{t('billing.inStock', { count: line.stock })}</span>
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
                  <p id={problemId} className="text-sm text-red-700">
                    {summary.problem}
                  </p>
                )}
              </td>
              <td className={`${cell} pt-2.5 text-right whitespace-nowrap tabular-nums`}>
                {formatPaise(line.unitPricePaise)}
              </td>
              <td className={`${cell} text-right`}>
                <input
                  aria-label={t('billing.quantityFor', { name: line.name })}
                  aria-describedby={summary?.problem ? problemId : stockId}
                  aria-invalid={summary?.problem ? true : undefined}
                  inputMode="numeric"
                  autoComplete="off"
                  value={line.quantity}
                  onFocus={() => onSelect(line.key)}
                  onChange={(event) => onQuantity(line.key, event.target.value)}
                  className={`${input} w-16 ${summary?.problem ? 'border-red-600' : 'border-slate-400'}`}
                />
              </td>
              <td className={`${cell} text-right`}>
                <input
                  aria-label={t('billing.discountFor', { name: line.name })}
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="0"
                  value={line.discount}
                  onFocus={() => onSelect(line.key)}
                  onChange={(event) => onDiscount(line.key, event.target.value)}
                  className={`${input} w-20 border-slate-400`}
                />
              </td>
              <td
                className={`${cell} pt-2.5 text-right font-semibold whitespace-nowrap tabular-nums`}
              >
                {summary === undefined || summary.lineTotalPaise === null
                  ? '—'
                  : formatPaise(summary.lineTotalPaise)}
              </td>
              <td className={`${cell} text-right`}>
                <button
                  type="button"
                  aria-label={t('billing.removeNamed', { name: line.name })}
                  title={t('billing.removeNamed', { name: line.name })}
                  onClick={(event) => {
                    event.stopPropagation();
                    onRemove(line.key);
                  }}
                  className="inline-flex size-9 items-center justify-center rounded-md text-lg text-slate-500 hover:bg-red-50 hover:text-red-700 focus-visible:outline-2 focus-visible:outline-blue-700"
                >
                  <span aria-hidden="true">{t('billing.removeMark')}</span>
                </button>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
