import { BILL_STATUSES, formatPaise, normalisePhone, type BillSummary } from '@ds/shared';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { DEFAULT_BILL_FILTERS, type BillFilters } from '../../bills/paths';
import { useBills } from '../../bills/queries';
import {
  FilterRow,
  numeric,
  PageHeader,
  tableBase,
  TableFrame,
  tableHead,
  td,
  th,
  tr,
} from '../../components/page';
import { Pager } from '../../components/Pager';
import { QueryProblem } from '../../components/QueryProblem';
import { SearchBox } from '../../components/SearchBox';
import { ErrorAlert, SelectField, TextField } from '../../components/ui';
import { t } from '../../i18n/t';
import { formatDateTime } from '../../lib/dates';
import { BillStatusBadge } from './BillStatusBadge';

/** The customer as the list shows it: name and phone, the phone alone, or "walk-in". */
function customerText(bill: BillSummary): string {
  if (!bill.customer) return t('bills.walkIn');
  return bill.customer.name
    ? `${bill.customer.name} (${bill.customer.phone})`
    : bill.customer.phone;
}

/** Bills: the branch's saved bills, newest first, found by number, date, phone or status. */
export function BillsPage() {
  const [filters, setFilters] = useState<BillFilters>(DEFAULT_BILL_FILTERS);
  const [offset, setOffset] = useState(0);
  const bills = useBills(filters, offset);
  const badPhone = filters.phone !== '' && normalisePhone(filters.phone) === null;

  /** A new filter starts again from the first page. */
  function applyFilters(next: Partial<BillFilters>) {
    setFilters({ ...filters, ...next });
    setOffset(0);
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={t('bills.title')} intro={t('bills.intro')} />

      <FilterRow>
        <div className="min-w-72 flex-1">
          <SearchBox
            label={t('bills.billNoSearch')}
            applied={filters.billNo}
            onSearch={(billNo) => applyFilters({ billNo })}
          />
        </div>
        <div className="min-w-72 flex-1">
          <SearchBox
            label={t('bills.phoneSearch')}
            applied={filters.phone}
            onSearch={(phone) => applyFilters({ phone })}
          />
        </div>
        <TextField
          label={t('bills.from')}
          name="from"
          type="date"
          value={filters.from}
          onChange={(event) => applyFilters({ from: event.target.value })}
        />
        <TextField
          label={t('bills.to')}
          name="to"
          type="date"
          value={filters.to}
          onChange={(event) => applyFilters({ to: event.target.value })}
        />
        <SelectField
          label={t('bills.statusFilter')}
          name="status"
          value={filters.status}
          onChange={(event) =>
            applyFilters({ status: event.target.value as BillFilters['status'] })
          }
        >
          <option value="all">{t('bills.statusAll')}</option>
          {BILL_STATUSES.map((status) => (
            <option key={status} value={status}>
              {t(`bills.status.${status}`)}
            </option>
          ))}
        </SelectField>
      </FilterRow>
      {badPhone && <ErrorAlert>{t('bills.phoneFormat')}</ErrorAlert>}

      {bills.isPending ? (
        <p role="status">{t('common.loading')}</p>
      ) : bills.isError && !bills.data ? (
        <QueryProblem error={bills.error} onRetry={() => void bills.refetch()} />
      ) : (
        <>
          {bills.data.items.length === 0 ? (
            <p className="text-slate-700">{t('bills.empty')}</p>
          ) : (
            <TableFrame>
              <table className={tableBase}>
                <caption className="sr-only">{t('bills.title')}</caption>
                <thead className={tableHead}>
                  <tr>
                    <th scope="col" className={th}>
                      {t('bills.col.billNo')}
                    </th>
                    <th scope="col" className={th}>
                      {t('bills.col.when')}
                    </th>
                    <th scope="col" className={th}>
                      {t('bills.col.cashier')}
                    </th>
                    <th scope="col" className={th}>
                      {t('bills.col.customer')}
                    </th>
                    <th scope="col" className={`${th} ${numeric}`}>
                      {t('billing.total')}
                    </th>
                    <th scope="col" className={th}>
                      {t('bills.col.status')}
                    </th>
                    <th scope="col" className={th}>
                      <span className="sr-only">{t('billing.col.actions')}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {bills.data.items.map((bill) => (
                    <tr key={bill.id} className={tr}>
                      <td className={`${td} font-medium whitespace-nowrap`}>{bill.billNo}</td>
                      <td className={`${td} whitespace-nowrap`}>
                        {formatDateTime(bill.createdAt)}
                      </td>
                      <td className={td}>{bill.cashier.fullName}</td>
                      <td className={td}>{customerText(bill)}</td>
                      <td className={`${td} ${numeric} font-semibold`}>
                        {formatPaise(bill.totalPaise)}
                      </td>
                      <td className={td}>
                        <BillStatusBadge status={bill.status} />
                      </td>
                      <td className={`${td} text-right`}>
                        <Link
                          to={`/bills/${bill.id}`}
                          aria-label={t('bills.openNamed', { billNo: bill.billNo })}
                          className="font-medium text-blue-800 underline-offset-4 hover:underline"
                        >
                          {t('bills.open')}
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableFrame>
          )}
          <Pager page={bills.data} busy={bills.isPlaceholderData} onOffsetChange={setOffset} />
        </>
      )}
    </div>
  );
}
