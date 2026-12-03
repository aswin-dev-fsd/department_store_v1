import type { Vendor } from '@ds/shared';
import { useState } from 'react';
import {
  DEFAULT_VENDOR_FILTERS,
  STATUS_OPTIONS,
  type StatusFilter,
  type VendorFilters,
} from '../../catalog/filters';
import { useUpdateVendor } from '../../catalog/mutations';
import { useVendors } from '../../catalog/queries';
import { ConfirmBar } from '../../components/ConfirmBar';
import {
  FilterRow,
  PageHeader,
  PanelRow,
  rowButton,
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
import { StatusBadge } from '../../components/StatusBadge';
import { Button, ErrorAlert, SelectField } from '../../components/ui';
import { describeFailure } from '../../forms/fieldErrors';
import { t } from '../../i18n/t';
import { VendorForm } from './VendorForm';

const COLUMNS = 6;

/** One vendor as a table row, with its actions; edit and deactivate open in a row beneath it. */
function VendorRow({ vendor }: { vendor: Vendor }) {
  const [panel, setPanel] = useState<'edit' | 'deactivate' | null>(null);
  const update = useUpdateVendor();
  const failure = describeFailure(update.error);

  function setActive(isActive: boolean) {
    update.mutate({ id: vendor.id, changes: { isActive } }, { onSuccess: () => setPanel(null) });
  }

  return (
    <>
      <tr className={tr}>
        <td className={`${td} font-medium`}>{vendor.name}</td>
        <td className={td}>{vendor.address ?? '—'}</td>
        <td className={`${td} whitespace-nowrap`}>{vendor.phone ?? '—'}</td>
        <td className={`${td} font-mono text-xs`}>{vendor.gstin ?? '—'}</td>
        <td className={td}>
          <StatusBadge tone={vendor.isActive ? 'green' : 'grey'}>
            {vendor.isActive ? t('badge.active') : t('badge.inactive')}
          </StatusBadge>
        </td>
        <td className={`${td} text-right`}>
          <span className="inline-flex flex-wrap justify-end gap-2">
            <button
              type="button"
              className={rowButton}
              aria-label={t('common.editNamed', { name: vendor.name })}
              onClick={() => setPanel(panel === 'edit' ? null : 'edit')}
            >
              {t('common.edit')}
            </button>
            {vendor.isActive ? (
              <button
                type="button"
                className={rowButton}
                aria-label={t('vendors.deactivateNamed', { name: vendor.name })}
                onClick={() => setPanel('deactivate')}
              >
                {t('vendors.deactivate')}
              </button>
            ) : (
              <button
                type="button"
                className={rowButton}
                aria-label={t('vendors.reactivateNamed', { name: vendor.name })}
                disabled={update.isPending}
                onClick={() => setActive(true)}
              >
                {t('vendors.reactivate')}
              </button>
            )}
          </span>
        </td>
      </tr>
      {failure.message && panel === null && (
        <PanelRow columns={COLUMNS}>
          <ErrorAlert>{failure.message}</ErrorAlert>
        </PanelRow>
      )}
      {panel === 'edit' && (
        <PanelRow columns={COLUMNS}>
          <VendorForm vendor={vendor} onClose={() => setPanel(null)} />
        </PanelRow>
      )}
      {panel === 'deactivate' && (
        <PanelRow columns={COLUMNS}>
          <ConfirmBar
            message={t('vendors.deactivateConfirm', { name: vendor.name })}
            confirmLabel={t('vendors.deactivateYes')}
            busy={update.isPending}
            error={failure.message}
            onConfirm={() => setActive(false)}
            onCancel={() => setPanel(null)}
          />
        </PanelRow>
      )}
    </>
  );
}

/** Catalog → Vendors: search, add, edit, deactivate and reactivate. */
export function VendorsPage() {
  const [filters, setFilters] = useState<VendorFilters>(DEFAULT_VENDOR_FILTERS);
  const [offset, setOffset] = useState(0);
  const [creating, setCreating] = useState(false);
  const vendors = useVendors(filters, offset);

  /** A new search or filter starts again from the first page. */
  function applyFilters(next: VendorFilters) {
    setFilters(next);
    setOffset(0);
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={t('vendors.title')}
        intro={t('vendors.intro')}
        actions={
          <Button disabled={creating} onClick={() => setCreating(true)}>
            {t('vendors.new')}
          </Button>
        }
      />

      {creating && <VendorForm onClose={() => setCreating(false)} />}

      <FilterRow>
        <div className="min-w-80 flex-1">
          <SearchBox
            label={t('vendors.search')}
            applied={filters.search}
            onSearch={(search) => applyFilters({ ...filters, search })}
          />
        </div>
        <div className="min-w-48">
          <SelectField
            label={t('catalog.statusFilter')}
            name="statusFilter"
            value={filters.status}
            onChange={(event) =>
              applyFilters({ ...filters, status: event.target.value as StatusFilter })
            }
          >
            {STATUS_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {t(option.label)}
              </option>
            ))}
          </SelectField>
        </div>
      </FilterRow>

      {vendors.isPending ? (
        <p role="status">{t('common.loading')}</p>
      ) : vendors.isError && !vendors.data ? (
        <QueryProblem error={vendors.error} onRetry={() => void vendors.refetch()} />
      ) : (
        <>
          {vendors.data.items.length === 0 ? (
            <p className="text-slate-700">{t('vendors.empty')}</p>
          ) : (
            <TableFrame>
              <table className={tableBase}>
                <caption className="sr-only">{t('vendors.title')}</caption>
                <thead className={tableHead}>
                  <tr>
                    <th scope="col" className={th}>
                      {t('vendors.col.name')}
                    </th>
                    <th scope="col" className={th}>
                      {t('vendors.col.address')}
                    </th>
                    <th scope="col" className={th}>
                      {t('vendors.col.phone')}
                    </th>
                    <th scope="col" className={th}>
                      {t('vendors.col.gstin')}
                    </th>
                    <th scope="col" className={th}>
                      {t('items.col.status')}
                    </th>
                    <th scope="col" className={th}>
                      <span className="sr-only">{t('billing.col.actions')}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {vendors.data.items.map((vendor) => (
                    <VendorRow key={vendor.id} vendor={vendor} />
                  ))}
                </tbody>
              </table>
            </TableFrame>
          )}
          <Pager page={vendors.data} busy={vendors.isPlaceholderData} onOffsetChange={setOffset} />
        </>
      )}
    </div>
  );
}
