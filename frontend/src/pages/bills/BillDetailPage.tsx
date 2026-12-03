import { formatPaise, type Bill, type PaymentMode } from '@ds/shared';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ApiError } from '../../api/client';
import { errorMessage } from '../../api/errors';
import { useMe } from '../../auth/queries';
import { useCancelBill } from '../../bills/mutations';
import { useBill } from '../../bills/queries';
import {
  Figure,
  numeric,
  PageHeader,
  tableBase,
  TableFrame,
  tableHead,
  td,
  th,
  tr,
} from '../../components/page';
import { QueryProblem } from '../../components/QueryProblem';
import { Button, Card, ErrorAlert, Notice, TextField } from '../../components/ui';
import { describeFailure } from '../../forms/fieldErrors';
import { t } from '../../i18n/t';
import { formatDateTime } from '../../lib/dates';
import { printReceipt } from '../../print/printReceipt';
import { BillStatusBadge } from './BillStatusBadge';

const modeLabel = {
  cash: 'receipt.mode.cash',
  upi: 'receipt.mode.upi',
  card: 'receipt.mode.card',
} as const satisfies Record<PaymentMode, string>;

/** Cancel a completed bill: a reason, then a confirmation naming the bill and its total. */
function CancelBill({ bill }: { bill: Bill }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const cancel = useCancelBill();
  const failure = describeFailure(cancel.error);
  const problem =
    cancel.error instanceof ApiError && cancel.error.code === 'DOCUMENT_LOCKED'
      ? t('bills.alreadyCancelled')
      : failure.message;

  if (!open) {
    return (
      <div>
        <Button variant="secondary" onClick={() => setOpen(true)}>
          {t('bills.cancel')}
        </Button>
      </div>
    );
  }

  return (
    <div
      role="group"
      aria-labelledby="bill-cancel-confirm"
      className="flex flex-col gap-3 rounded-md border border-amber-300 bg-amber-50 p-4"
    >
      <p id="bill-cancel-confirm" className="text-sm text-amber-950">
        {t('bills.cancelConfirm', { billNo: bill.billNo, total: formatPaise(bill.totalPaise) })}
      </p>
      <TextField
        label={t('bills.cancelReason')}
        name="reason"
        autoComplete="off"
        maxLength={200}
        autoFocus
        value={reason}
        error={failure.fields.reason}
        onChange={(event) => setReason(event.target.value)}
      />
      {problem && <ErrorAlert>{problem}</ErrorAlert>}
      <div className="flex flex-wrap gap-3">
        <Button
          variant="danger"
          disabled={cancel.isPending || reason.trim().length < 3}
          onClick={() => cancel.mutate({ id: bill.id, input: { reason } })}
        >
          {cancel.isPending ? t('bills.cancelling') : t('bills.cancelYes', { billNo: bill.billNo })}
        </Button>
        <Button
          variant="secondary"
          onClick={() => {
            setOpen(false);
            setReason('');
            cancel.reset();
          }}
        >
          {t('bills.keep')}
        </Button>
      </div>
    </div>
  );
}

/** A saved bill, read-only: lines, totals, payments; Reprint, and Cancel for a completed one. */
function BillView({ bill }: { bill: Bill }) {
  const me = useMe().data;
  const canCancel = me?.permissions.includes('bill:cancel') ?? false;
  const [printing, setPrinting] = useState(false);
  const [printProblem, setPrintProblem] = useState<string | null>(null);

  function reprint() {
    setPrinting(true);
    setPrintProblem(null);
    printReceipt(bill.id)
      .catch((error: unknown) => setPrintProblem(errorMessage(error)))
      .finally(() => setPrinting(false));
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={t('bills.billTitle', { billNo: bill.billNo })}
        badge={<BillStatusBadge status={bill.status} />}
        intro={`${formatDateTime(bill.createdAt)} · ${bill.cashier.fullName}`}
        actions={
          <>
            <Button variant="secondary" disabled={printing} onClick={reprint}>
              {printing ? t('bills.printing') : t('bills.reprint')}
            </Button>
            <Link
              to="/bills"
              className="px-2 py-2 text-blue-800 underline-offset-4 hover:underline"
            >
              {t('bills.backToList')}
            </Link>
          </>
        }
      />

      {printProblem && <ErrorAlert>{t('bills.printFailed', { reason: printProblem })}</ErrorAlert>}
      {bill.status === 'cancelled' && bill.cancelledBy && bill.cancelledAt && (
        <Notice>
          {t('bills.cancelledLine', {
            name: bill.cancelledBy.fullName,
            when: formatDateTime(bill.cancelledAt),
            reason: bill.cancelReason ?? '',
          })}
        </Notice>
      )}

      <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
        <TableFrame>
          <table className={tableBase}>
            <caption className="sr-only">{t('bills.linesTitle')}</caption>
            <thead className={tableHead}>
              <tr>
                <th scope="col" className={th}>
                  {t('billing.col.item')}
                </th>
                <th scope="col" className={`${th} ${numeric}`}>
                  {t('billing.col.price')}
                </th>
                <th scope="col" className={`${th} ${numeric}`}>
                  {t('billing.col.quantity')}
                </th>
                <th scope="col" className={`${th} ${numeric}`}>
                  {t('billing.col.discount')}
                </th>
                <th scope="col" className={`${th} ${numeric}`}>
                  {t('billing.col.total')}
                </th>
              </tr>
            </thead>
            <tbody>
              {bill.lines.map((line) => (
                <tr key={line.lineNo} className={tr}>
                  <td className={td}>
                    <span className="font-medium">{line.itemName}</span>{' '}
                    <span className="text-xs text-slate-600">
                      {t('picker.codeLine', { code: line.itemCode })}
                    </span>
                  </td>
                  <td className={`${td} ${numeric}`}>{formatPaise(line.unitPricePaise)}</td>
                  <td className={`${td} ${numeric}`}>{line.quantity}</td>
                  <td className={`${td} ${numeric}`}>
                    {line.discountPaise > 0 ? formatPaise(line.discountPaise) : '—'}
                  </td>
                  <td className={`${td} ${numeric} font-semibold`}>
                    {formatPaise(line.lineTotalPaise)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableFrame>

        <aside aria-label={t('billing.totalsLabel')} className="flex flex-col gap-3">
          <Figure
            label={t('billing.total')}
            value={formatPaise(bill.totalPaise)}
            detail={
              bill.customer
                ? t('bills.customerLine', {
                    customer: bill.customer.name
                      ? `${bill.customer.name} (${bill.customer.phone})`
                      : bill.customer.phone,
                  })
                : t('bills.walkIn')
            }
          />
          <Card>
            <dl className="flex flex-col gap-1 text-sm">
              <div className="flex justify-between">
                <dt className="text-slate-600">{t('billing.subtotal')}</dt>
                <dd className="tabular-nums">{formatPaise(bill.subtotalPaise)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-600">{t('billing.discount')}</dt>
                <dd className="tabular-nums">−{formatPaise(bill.discountPaise)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-600">{t('billing.roundOff')}</dt>
                <dd className="tabular-nums">
                  {bill.roundOffPaise >= 0 ? '+' : '−'}
                  {formatPaise(Math.abs(bill.roundOffPaise))}
                </dd>
              </div>
              <div className="mt-1 border-t border-slate-200 pt-1" />
              {bill.payments.map((payment) => (
                <div key={payment.mode} className="flex justify-between">
                  <dt className="text-slate-600">{t(modeLabel[payment.mode])}</dt>
                  <dd className="tabular-nums">{formatPaise(payment.amountPaise)}</dd>
                </div>
              ))}
            </dl>
          </Card>
          {bill.status === 'completed' && canCancel && <CancelBill key={bill.id} bill={bill} />}
        </aside>
      </div>
    </div>
  );
}

/** /bills/:id: one saved bill. */
export function BillDetailPage() {
  const { id: param } = useParams();
  const id = Number(param);
  const valid = Number.isInteger(id) && id > 0;
  const bill = useBill(valid ? id : null);

  if (!valid) return <ErrorAlert>{t('error.NOT_FOUND')}</ErrorAlert>;
  if (bill.isPending) return <p role="status">{t('common.loading')}</p>;
  if (bill.isError) return <QueryProblem error={bill.error} onRetry={() => void bill.refetch()} />;
  return <BillView bill={bill.data} />;
}
