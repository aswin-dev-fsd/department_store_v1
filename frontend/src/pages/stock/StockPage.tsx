import type { StockLine } from '@ds/shared';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useBranchOptions } from '../../admin/queries';
import { useMe } from '../../auth/queries';
import { useCategoryOptions } from '../../catalog/queries';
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
import { StatusBadge } from '../../components/StatusBadge';
import { SelectField } from '../../components/ui';
import { t } from '../../i18n/t';
import { isLowStock } from '../../stock/display';
import { useStock } from '../../stock/queries';
import { MovementsPanel } from './MovementsPanel';

interface StockRowProps {
  line: StockLine;
  categoryName: string | null;
  /** Whether the list shows a category column (only a cashier's, who can filter by it). */
  showCategory: boolean;
  /** The branch an Admin chose; null for a cashier. */
  branchId: number | null;
}

/** One item and how many are in stock, with its movement history one click away. */
function StockRow({ line, categoryName, showCategory, branchId }: StockRowProps) {
  const [showHistory, setShowHistory] = useState(false);
  const columns = showCategory ? 5 : 4;

  return (
    <>
      <tr className={tr}>
        <td className={td}>
          <p className="leading-snug font-medium">{line.name}</p>
          <p className="font-mono text-xs text-slate-600">
            {line.code}
            {line.barcode ? ` · ${line.barcode}` : ''}
          </p>
        </td>
        {showCategory && <td className={td}>{categoryName ?? '—'}</td>}
        <td className={`${td} ${numeric} text-lg font-semibold`}>{line.quantity}</td>
        <td className={td}>
          <span className="flex flex-wrap gap-2">
            {isLowStock(line) && <StatusBadge tone="amber">{t('stock.lowStock')}</StatusBadge>}
            {!line.isActive && <StatusBadge tone="grey">{t('badge.inactive')}</StatusBadge>}
          </span>
        </td>
        <td className={`${td} text-right`}>
          <button
            type="button"
            aria-expanded={showHistory}
            aria-label={t(showHistory ? 'stock.hideHistoryNamed' : 'stock.showHistoryNamed', {
              name: line.name,
            })}
            onClick={() => setShowHistory(!showHistory)}
            className="font-medium whitespace-nowrap text-blue-800 underline-offset-4 hover:underline"
          >
            {showHistory ? t('stock.hideHistory') : t('stock.showHistory')}
          </button>
        </td>
      </tr>
      {showHistory && (
        <tr className="border-b border-slate-200 bg-slate-50">
          <td colSpan={columns} className="px-3 pb-3">
            <MovementsPanel itemId={line.itemId} branchId={branchId} />
          </td>
        </tr>
      )}
    </>
  );
}

/**
 * The stock list of one branch. A cashier passes no branch (they read the one they work in) and
 * can filter by its categories. An Admin passes the branch they chose; the categories API cannot
 * be asked about another branch, so there is no category filter for them.
 */
function StockView({ branchId }: { branchId: number | null }) {
  const [categoryId, setCategoryId] = useState<number | null>(null);
  const [offset, setOffset] = useState(0);
  const canFilterByCategory = branchId === null;
  const categories = useCategoryOptions(canFilterByCategory).data ?? [];
  const stock = useStock({ branchId, categoryId }, offset);
  const categoryNames = new Map(
    categories.map((category) => [category.id, category.name] as const),
  );

  return (
    <div className="flex flex-col gap-4">
      {canFilterByCategory && (
        <FilterRow>
          <div className="min-w-72">
            <SelectField
              label={t('stock.categoryFilter')}
              name="categoryFilter"
              value={categoryId === null ? '' : String(categoryId)}
              onChange={(event) => {
                setCategoryId(event.target.value === '' ? null : Number(event.target.value));
                // A new filter starts again from the first page
                setOffset(0);
              }}
            >
              <option value="">{t('stock.allCategories')}</option>
              {categories.map((category) => (
                <option key={category.id} value={String(category.id)}>
                  {category.name}
                </option>
              ))}
            </SelectField>
          </div>
        </FilterRow>
      )}

      {stock.isPending ? (
        <p role="status">{t('common.loading')}</p>
      ) : stock.isError && !stock.data ? (
        <QueryProblem error={stock.error} onRetry={() => void stock.refetch()} />
      ) : (
        <>
          {stock.data.items.length === 0 ? (
            <p className="text-slate-700">{t('stock.empty')}</p>
          ) : (
            <TableFrame>
              <table className={tableBase}>
                <caption className="sr-only">{t('stock.title')}</caption>
                <thead className={tableHead}>
                  <tr>
                    <th scope="col" className={th}>
                      {t('stock.col.item')}
                    </th>
                    {canFilterByCategory && (
                      <th scope="col" className={th}>
                        {t('stock.col.category')}
                      </th>
                    )}
                    <th scope="col" className={`${th} ${numeric}`}>
                      {t('stock.quantity')}
                    </th>
                    <th scope="col" className={th}>
                      <span className="sr-only">{t('stock.col.flags')}</span>
                    </th>
                    <th scope="col" className={th}>
                      <span className="sr-only">{t('stock.historyTitle')}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {stock.data.items.map((line) => (
                    <StockRow
                      key={line.itemId}
                      line={line}
                      branchId={branchId}
                      showCategory={canFilterByCategory}
                      categoryName={
                        line.categoryId === null
                          ? null
                          : (categoryNames.get(line.categoryId) ?? null)
                      }
                    />
                  ))}
                </tbody>
              </table>
            </TableFrame>
          )}
          <Pager page={stock.data} busy={stock.isPlaceholderData} onOffsetChange={setOffset} />
        </>
      )}
    </div>
  );
}

/** What an Admin sees: choose a branch, then its stock. */
function AdminStock() {
  const branches = useBranchOptions();
  const [chosen, setChosen] = useState<number | null>(null);

  return (
    <div className="flex flex-col gap-4">
      <FilterRow>
        {branches.isPending ? (
          <p role="status">{t('common.loading')}</p>
        ) : branches.isError ? (
          <QueryProblem error={branches.error} onRetry={() => void branches.refetch()} />
        ) : (
          <div className="min-w-72">
            <SelectField
              label={t('stock.branch')}
              name="branch"
              value={chosen === null ? '' : String(chosen)}
              onChange={(event) =>
                setChosen(event.target.value === '' ? null : Number(event.target.value))
              }
            >
              <option value="">{t('stock.chooseBranchOption')}</option>
              {branches.data.map((branch) => (
                <option key={branch.id} value={String(branch.id)}>
                  {`${branch.code} — ${branch.name}`}
                </option>
              ))}
            </SelectField>
          </div>
        )}
      </FilterRow>
      {chosen === null ? (
        <p className="text-slate-700">{t('stock.chooseBranchPrompt')}</p>
      ) : (
        // Another branch starts again: no filter, first page
        <StockView key={chosen} branchId={chosen} />
      )}
    </div>
  );
}

/** Stock → how many of each item the branch holds, and the history behind every number. */
export function StockPage() {
  const me = useMe().data;
  if (!me) return null;
  // The permission that already means "any branch" (overview §8): the Admin names the branch
  const readsAnyBranch = me.permissions.includes('report:all');

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={t('stock.title')}
        intro={t('stock.intro')}
        actions={
          me.permissions.includes('stock:adjust') && (
            <Link
              to="/stock/adjust"
              className="inline-flex h-11 items-center justify-center rounded-md bg-blue-700 px-4 text-base font-medium text-white hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
            >
              {t('adjust.title')}
            </Link>
          )
        }
      />
      {readsAnyBranch ? <AdminStock /> : <StockView branchId={null} />}
    </div>
  );
}
