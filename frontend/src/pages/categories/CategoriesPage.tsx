import type { Category } from '@ds/shared';
import { useState } from 'react';
import { useCategories } from '../../catalog/queries';
import {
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
import { Button } from '../../components/ui';
import { t } from '../../i18n/t';
import { CategoryForm } from './CategoryForm';

/** One category as a table row; renaming opens in a row beneath it. */
function CategoryRow({ category }: { category: Category }) {
  const [renaming, setRenaming] = useState(false);

  return (
    <>
      <tr className={tr}>
        <td className={`${td} font-medium`}>{category.name}</td>
        <td className={`${td} text-right`}>
          <button
            type="button"
            className={rowButton}
            aria-label={t('categories.renameNamed', { name: category.name })}
            onClick={() => setRenaming(!renaming)}
          >
            {t('categories.rename')}
          </button>
        </td>
      </tr>
      {renaming && (
        <PanelRow columns={2}>
          <CategoryForm category={category} onClose={() => setRenaming(false)} />
        </PanelRow>
      )}
    </>
  );
}

/** Catalog → Categories: list, add and rename. (A category is never deleted.) */
export function CategoriesPage() {
  const [offset, setOffset] = useState(0);
  const [creating, setCreating] = useState(false);
  const categories = useCategories(offset);

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={t('categories.title')}
        intro={t('categories.intro')}
        actions={
          <Button disabled={creating} onClick={() => setCreating(true)}>
            {t('categories.new')}
          </Button>
        }
      />

      {creating && <CategoryForm onClose={() => setCreating(false)} />}

      {categories.isPending ? (
        <p role="status">{t('common.loading')}</p>
      ) : categories.isError && !categories.data ? (
        <QueryProblem error={categories.error} onRetry={() => void categories.refetch()} />
      ) : (
        <>
          {categories.data.items.length === 0 ? (
            <p className="text-slate-700">{t('categories.empty')}</p>
          ) : (
            <TableFrame>
              <table className={tableBase}>
                <caption className="sr-only">{t('categories.title')}</caption>
                <thead className={tableHead}>
                  <tr>
                    <th scope="col" className={th}>
                      {t('categories.col.name')}
                    </th>
                    <th scope="col" className={th}>
                      <span className="sr-only">{t('billing.col.actions')}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {categories.data.items.map((category) => (
                    <CategoryRow key={category.id} category={category} />
                  ))}
                </tbody>
              </table>
            </TableFrame>
          )}
          <Pager
            page={categories.data}
            busy={categories.isPlaceholderData}
            onOffsetChange={setOffset}
          />
        </>
      )}
    </div>
  );
}
