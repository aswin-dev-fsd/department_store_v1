import type { Branch } from '@ds/shared';
import { useState } from 'react';
import { useUpdateBranch } from '../../admin/mutations';
import { useBranches } from '../../admin/queries';
import { ConfirmBar } from '../../components/ConfirmBar';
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
import { StatusBadge } from '../../components/StatusBadge';
import { Button, ErrorAlert } from '../../components/ui';
import { describeFailure } from '../../forms/fieldErrors';
import { t } from '../../i18n/t';
import { BranchForm } from './BranchForm';

const COLUMNS = 6;

/** One branch as a table row, with its actions; edit and deactivate open in a row beneath it. */
function BranchRow({ branch }: { branch: Branch }) {
  const [panel, setPanel] = useState<'edit' | 'deactivate' | null>(null);
  const update = useUpdateBranch();
  const failure = describeFailure(update.error);

  function setActive(isActive: boolean) {
    update.mutate({ id: branch.id, changes: { isActive } }, { onSuccess: () => setPanel(null) });
  }

  return (
    <>
      <tr className={tr}>
        <td className={`${td} font-mono font-semibold`}>{branch.code}</td>
        <td className={`${td} font-medium`}>{branch.name}</td>
        <td className={td}>{branch.address}</td>
        <td className={`${td} whitespace-nowrap`}>{branch.phone ?? '—'}</td>
        <td className={td}>
          <StatusBadge tone={branch.isActive ? 'green' : 'grey'}>
            {branch.isActive ? t('badge.active') : t('badge.inactive')}
          </StatusBadge>
        </td>
        <td className={`${td} text-right`}>
          <span className="inline-flex flex-wrap justify-end gap-2">
            <button
              type="button"
              className={rowButton}
              aria-label={t('common.editNamed', { name: branch.name })}
              onClick={() => setPanel(panel === 'edit' ? null : 'edit')}
            >
              {t('common.edit')}
            </button>
            {branch.isActive ? (
              <button
                type="button"
                className={rowButton}
                aria-label={t('branches.deactivateNamed', { code: branch.code })}
                onClick={() => setPanel('deactivate')}
              >
                {t('branches.deactivate')}
              </button>
            ) : (
              <button
                type="button"
                className={rowButton}
                aria-label={t('branches.reactivateNamed', { code: branch.code })}
                disabled={update.isPending}
                onClick={() => setActive(true)}
              >
                {t('branches.reactivate')}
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
          <BranchForm branch={branch} onClose={() => setPanel(null)} />
        </PanelRow>
      )}
      {panel === 'deactivate' && (
        <PanelRow columns={COLUMNS}>
          <ConfirmBar
            message={t('branches.deactivateConfirm', { code: branch.code })}
            confirmLabel={t('branches.deactivateYes')}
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

/** Admin → Branches: list, add, edit, deactivate and reactivate. */
export function BranchesPage() {
  const [offset, setOffset] = useState(0);
  const [creating, setCreating] = useState(false);
  const branches = useBranches(offset);

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={t('branches.title')}
        intro={t('branches.intro')}
        actions={
          <Button disabled={creating} onClick={() => setCreating(true)}>
            {t('branches.new')}
          </Button>
        }
      />

      {creating && <BranchForm onClose={() => setCreating(false)} />}

      {branches.isPending ? (
        <p role="status">{t('common.loading')}</p>
      ) : branches.isError && !branches.data ? (
        <QueryProblem error={branches.error} onRetry={() => void branches.refetch()} />
      ) : (
        <>
          {branches.data.items.length === 0 ? (
            <p className="text-slate-700">{t('branches.empty')}</p>
          ) : (
            <TableFrame>
              <table className={tableBase}>
                <caption className="sr-only">{t('branches.title')}</caption>
                <thead className={tableHead}>
                  <tr>
                    <th scope="col" className={th}>
                      {t('branches.col.code')}
                    </th>
                    <th scope="col" className={th}>
                      {t('branches.col.name')}
                    </th>
                    <th scope="col" className={th}>
                      {t('branches.col.address')}
                    </th>
                    <th scope="col" className={th}>
                      {t('branches.col.phone')}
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
                  {branches.data.items.map((branch) => (
                    <BranchRow key={branch.id} branch={branch} />
                  ))}
                </tbody>
              </table>
            </TableFrame>
          )}
          <Pager
            page={branches.data}
            busy={branches.isPlaceholderData}
            onOffsetChange={setOffset}
          />
        </>
      )}
    </div>
  );
}
