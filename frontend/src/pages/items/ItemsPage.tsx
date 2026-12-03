import { formatPaise, type Item } from '@ds/shared';
import { useState } from 'react';
import {
  DEFAULT_ITEM_FILTERS,
  STATUS_OPTIONS,
  type ItemFilters,
  type StatusFilter,
} from '../../catalog/filters';
import { useUpdateItem } from '../../catalog/mutations';
import { useCategoryOptions, useItems } from '../../catalog/queries';
import { ConfirmBar } from '../../components/ConfirmBar';
import {
  FilterRow,
  numeric,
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
import { ItemForm } from './ItemForm';

const COLUMNS = 7;

/** One item as a table row, with its actions; edit and deactivate open in a row beneath it. */
function ItemRow({ item, categoryName }: { item: Item; categoryName: string | null }) {
  const [panel, setPanel] = useState<'edit' | 'deactivate' | null>(null);
  const update = useUpdateItem();
  const failure = describeFailure(update.error);

  function setActive(isActive: boolean) {
    update.mutate({ id: item.id, changes: { isActive } }, { onSuccess: () => setPanel(null) });
  }

  return (
    <>
      <tr className={tr}>
        <td className={td}>
          <p className="leading-snug font-medium">{item.name}</p>
          <p className="font-mono text-xs text-slate-600">
            {item.code}
            {item.barcode ? ` · ${item.barcode}` : ''}
          </p>
        </td>
        <td className={td}>{categoryName ?? t('items.noCategory')}</td>
        <td className={`${td} ${numeric}`}>{formatPaise(item.mrpPaise)}</td>
        <td className={`${td} ${numeric} font-semibold`}>{formatPaise(item.sellingPricePaise)}</td>
        <td className={`${td} ${numeric}`}>{item.stock}</td>
        <td className={td}>
          <StatusBadge tone={item.isActive ? 'green' : 'grey'}>
            {item.isActive ? t('badge.active') : t('badge.inactive')}
          </StatusBadge>
        </td>
        <td className={`${td} text-right`}>
          <span className="inline-flex flex-wrap justify-end gap-2">
            <button
              type="button"
              className={rowButton}
              aria-label={t('common.editNamed', { name: item.name })}
              onClick={() => setPanel(panel === 'edit' ? null : 'edit')}
            >
              {t('common.edit')}
            </button>
            {item.isActive ? (
              <button
                type="button"
                className={rowButton}
                aria-label={t('items.deactivateNamed', { name: item.name })}
                onClick={() => setPanel('deactivate')}
              >
                {t('items.deactivate')}
              </button>
            ) : (
              <button
                type="button"
                className={rowButton}
                aria-label={t('items.reactivateNamed', { name: item.name })}
                disabled={update.isPending}
                onClick={() => setActive(true)}
              >
                {t('items.reactivate')}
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
          <ItemForm item={item} onClose={() => setPanel(null)} />
        </PanelRow>
      )}
      {panel === 'deactivate' && (
        <PanelRow columns={COLUMNS}>
          <ConfirmBar
            message={t('items.deactivateConfirm', { name: item.name })}
            confirmLabel={t('items.deactivateYes')}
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

/** Catalog → Items: search, filter, add, edit, deactivate and reactivate. */
export function ItemsPage() {
  const [filters, setFilters] = useState<ItemFilters>(DEFAULT_ITEM_FILTERS);
  const [offset, setOffset] = useState(0);
  const [creating, setCreating] = useState(false);
  const items = useItems(filters, offset);
  const categories = useCategoryOptions().data ?? [];
  const categoryNames = new Map(
    categories.map((category) => [category.id, category.name] as const),
  );

  /** A new search or filter starts again from the first page. */
  function applyFilters(next: ItemFilters) {
    setFilters(next);
    setOffset(0);
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={t('items.title')}
        intro={t('items.intro')}
        actions={
          <Button disabled={creating} onClick={() => setCreating(true)}>
            {t('items.new')}
          </Button>
        }
      />

      {creating && <ItemForm onClose={() => setCreating(false)} />}

      <FilterRow>
        <div className="min-w-80 flex-1">
          <SearchBox
            label={t('items.search')}
            applied={filters.search}
            onSearch={(search) => applyFilters({ ...filters, search })}
          />
        </div>
        <div className="min-w-56">
          <SelectField
            label={t('items.categoryFilter')}
            name="categoryFilter"
            value={filters.categoryId === null ? '' : String(filters.categoryId)}
            onChange={(event) =>
              applyFilters({
                ...filters,
                categoryId: event.target.value === '' ? null : Number(event.target.value),
              })
            }
          >
            <option value="">{t('items.allCategories')}</option>
            {categories.map((category) => (
              <option key={category.id} value={String(category.id)}>
                {category.name}
              </option>
            ))}
          </SelectField>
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

      {items.isPending ? (
        <p role="status">{t('common.loading')}</p>
      ) : items.isError && !items.data ? (
        <QueryProblem error={items.error} onRetry={() => void items.refetch()} />
      ) : (
        <>
          {items.data.items.length === 0 ? (
            <p className="text-slate-700">{t('items.empty')}</p>
          ) : (
            <TableFrame>
              <table className={tableBase}>
                <caption className="sr-only">{t('items.title')}</caption>
                <thead className={tableHead}>
                  <tr>
                    <th scope="col" className={th}>
                      {t('items.col.item')}
                    </th>
                    <th scope="col" className={th}>
                      {t('items.col.category')}
                    </th>
                    <th scope="col" className={`${th} ${numeric}`}>
                      {t('items.col.mrp')}
                    </th>
                    <th scope="col" className={`${th} ${numeric}`}>
                      {t('items.col.price')}
                    </th>
                    <th scope="col" className={`${th} ${numeric}`}>
                      {t('items.col.stock')}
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
                  {items.data.items.map((item) => (
                    <ItemRow
                      key={item.id}
                      item={item}
                      categoryName={
                        item.categoryId === null
                          ? null
                          : (categoryNames.get(item.categoryId) ?? null)
                      }
                    />
                  ))}
                </tbody>
              </table>
            </TableFrame>
          )}
          <Pager page={items.data} busy={items.isPlaceholderData} onOffsetChange={setOffset} />
        </>
      )}
    </div>
  );
}
