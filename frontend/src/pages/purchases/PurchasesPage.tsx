import { formatPaise, PURCHASE_STATUSES } from '@ds/shared';
import { useState } from 'react';
import { Link } from 'react-router-dom';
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
import { SelectField, TextField } from '../../components/ui';
import { t } from '../../i18n/t';
import { DEFAULT_PURCHASE_FILTERS, type PurchaseFilters } from '../../purchases/paths';
import { usePurchases, useVendorOptions } from '../../purchases/queries';
import { PurchaseStatusBadge } from './PurchaseStatusBadge';

const linkButton =
  'inline-flex h-11 items-center justify-center rounded-md px-4 text-base font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700';
const rowLink = 'font-medium text-blue-800 underline-offset-4 hover:underline';

/** Purchases: the branch's purchase entries, filtered; drafts can be opened to continue. */
export function PurchasesPage() {
  const [filters, setFilters] = useState<PurchaseFilters>(DEFAULT_PURCHASE_FILTERS);
  const [offset, setOffset] = useState(0);
  const purchases = usePurchases(filters, offset);
  const vendors = useVendorOptions();

  /** A new filter starts again from the first page. */
  function applyFilters(next: Partial<PurchaseFilters>) {
    setFilters({ ...filters, ...next });
    setOffset(0);
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={t('purchases.title')}
        intro={t('purchases.intro')}
        actions={
          <Link
            to="/purchases/new"
            className={`${linkButton} bg-blue-700 text-white hover:bg-blue-800`}
          >
            {t('purchases.new')}
          </Link>
        }
      />

      <FilterRow>
        <div className="min-w-56">
          <SelectField
            label={t('purchases.statusFilter')}
            name="status"
            value={filters.status}
            onChange={(event) =>
              applyFilters({ status: event.target.value as PurchaseFilters['status'] })
            }
          >
            <option value="all">{t('purchases.statusAll')}</option>
            {PURCHASE_STATUSES.map((status) => (
              <option key={status} value={status}>
                {t(`purchases.status.${status}`)}
              </option>
            ))}
          </SelectField>
        </div>
        <div className="min-w-72 flex-1">
          <SelectField
            label={t('purchases.vendorFilter')}
            name="vendor"
            value={filters.vendorId === null ? '' : String(filters.vendorId)}
            onChange={(event) =>
              applyFilters({
                vendorId: event.target.value === '' ? null : Number(event.target.value),
              })
            }
          >
            <option value="">{t('purchases.vendorAll')}</option>
            {(vendors.data ?? []).map((vendor) => (
              <option key={vendor.id} value={vendor.id}>
                {vendor.name}
              </option>
            ))}
          </SelectField>
        </div>
        <TextField
          label={t('purchases.from')}
          name="from"
          type="date"
          value={filters.from}
          onChange={(event) => applyFilters({ from: event.target.value })}
        />
        <TextField
          label={t('purchases.to')}
          name="to"
          type="date"
          value={filters.to}
          onChange={(event) => applyFilters({ to: event.target.value })}
        />
      </FilterRow>

      {purchases.isPending ? (
        <p role="status">{t('common.loading')}</p>
      ) : purchases.isError && !purchases.data ? (
        <QueryProblem error={purchases.error} onRetry={() => void purchases.refetch()} />
      ) : (
        <>
          {purchases.data.items.length === 0 ? (
            <p className="text-slate-700">{t('purchases.empty')}</p>
          ) : (
            <TableFrame>
              <table className={tableBase}>
                <caption className="sr-only">{t('purchases.title')}</caption>
                <thead className={tableHead}>
                  <tr>
                    <th scope="col" className={th}>
                      {t('purchases.col.invoice')}
                    </th>
                    <th scope="col" className={th}>
                      {t('purchases.col.vendor')}
                    </th>
                    <th scope="col" className={th}>
                      {t('purchases.invoiceDate')}
                    </th>
                    <th scope="col" className={`${th} ${numeric}`}>
                      {t('purchases.col.total')}
                    </th>
                    <th scope="col" className={th}>
                      {t('purchases.statusFilter')}
                    </th>
                    <th scope="col" className={th}>
                      <span className="sr-only">{t('billing.col.actions')}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {purchases.data.items.map((purchase) => {
                    const isDraft = purchase.status === 'draft';
                    return (
                      <tr key={purchase.id} className={tr}>
                        <td className={`${td} font-medium`}>{purchase.vendorInvoiceNo}</td>
                        <td className={td}>{purchase.vendor.name}</td>
                        <td className={`${td} whitespace-nowrap`}>{purchase.invoiceDate}</td>
                        <td className={`${td} ${numeric} font-semibold`}>
                          {formatPaise(purchase.totalPaise)}
                        </td>
                        <td className={td}>
                          <PurchaseStatusBadge status={purchase.status} />
                        </td>
                        <td className={`${td} text-right`}>
                          <Link
                            to={`/purchases/${purchase.id}`}
                            aria-label={t(
                              isDraft ? 'purchases.continueNamed' : 'purchases.openNamed',
                              { invoice: purchase.vendorInvoiceNo },
                            )}
                            className={rowLink}
                          >
                            {isDraft ? t('purchases.continue') : t('purchases.open')}
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </TableFrame>
          )}
          <Pager
            page={purchases.data}
            busy={purchases.isPlaceholderData}
            onOffsetChange={setOffset}
          />
        </>
      )}
    </div>
  );
}
