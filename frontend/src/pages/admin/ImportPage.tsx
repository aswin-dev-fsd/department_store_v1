import type { ImportError } from '@ds/shared';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { importProblems, useImportItems } from '../../admin/import';
import { useBranchOptions } from '../../admin/queries';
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
import { Button, Card, ErrorAlert, SelectField, TextField } from '../../components/ui';
import { describeFailure, type FieldErrors } from '../../forms/fieldErrors';
import { t } from '../../i18n/t';

/** Every problem the server found in the file: the row, the column and what is wrong. */
function ProblemsTable({ problems }: { problems: ImportError[] }) {
  return (
    <div className="flex flex-col gap-3">
      <ErrorAlert>{t('import.problemsSummary', { count: problems.length })}</ErrorAlert>
      <p className="text-sm text-slate-700">{t('import.rowHint')}</p>
      <TableFrame>
        <table className={`${tableBase} min-w-[32rem]`}>
          <caption className="sr-only">{t('import.problemsTitle')}</caption>
          <thead className={tableHead}>
            <tr>
              <th scope="col" className={`${th} ${numeric}`}>
                {t('import.colRow')}
              </th>
              <th scope="col" className={th}>
                {t('import.colColumn')}
              </th>
              <th scope="col" className={th}>
                {t('import.colProblem')}
              </th>
            </tr>
          </thead>
          <tbody>
            {problems.map((problem) => (
              <tr key={`${problem.row}:${problem.column ?? ''}`} className={tr}>
                <td className={`${td} ${numeric} font-mono`}>{problem.row}</td>
                <td className={`${td} font-mono`}>{problem.column ?? '–'}</td>
                <td className={td}>{problem.message}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableFrame>
    </div>
  );
}

/** Admin → Import: load a branch's items and opening stock from a CSV file. */
export function ImportPage() {
  const branches = useBranchOptions();
  const importItems = useImportItems();
  const [branchId, setBranchId] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [reading, setReading] = useState(false);
  // Changing this remounts the form, which empties the file picker (code cannot set a file input)
  const [formKey, setFormKey] = useState(0);

  const chosen = (branches.data ?? []).find((branch) => String(branch.id) === branchId);
  const busy = importItems.isPending || reading;
  const problems = importProblems(importItems.error);
  const failure = describeFailure(importItems.error);

  /** A different branch or file makes the last answer stale. */
  function forgetAnswer() {
    if (importItems.isSuccess || importItems.isError) importItems.reset();
  }

  function startOver() {
    importItems.reset();
    setFile(null);
    setErrors({});
    setFormKey((key) => key + 1);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    // Inputs stay focusable while sending, so Enter could submit twice
    if (busy) return;

    const next: FieldErrors = {};
    if (chosen === undefined) next.branch = t('import.chooseBranch');
    if (file === null) next.file = t('import.chooseFile');
    setErrors(next);
    if (chosen === undefined || file === null) return;

    setReading(true);
    let csv: string;
    try {
      csv = await file.text();
    } catch {
      setErrors({ file: t('import.unreadable') });
      return;
    } finally {
      setReading(false);
    }
    importItems.mutate({ branchId: chosen.id, csv });
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={t('import.title')} intro={t('import.intro')} />

      <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-start">
        <Card className="lg:order-2">
          <h2 className="mb-2 text-lg font-semibold">{t('import.formatTitle')}</h2>
          <ul className="list-disc space-y-1 pl-5 text-slate-800">
            <li>{t('import.format1')}</li>
            <li>{t('import.format2')}</li>
            <li>{t('import.format3')}</li>
            <li>{t('import.format4')}</li>
          </ul>
          <p className="mt-3">
            <a
              href="/import-template.csv"
              download
              className="font-medium text-blue-800 underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
            >
              {t('import.template')}
            </a>
          </p>
        </Card>

        {branches.isPending ? (
          <p role="status">{t('common.loading')}</p>
        ) : branches.isError ? (
          <QueryProblem error={branches.error} onRetry={() => void branches.refetch()} />
        ) : branches.data.length === 0 ? (
          <p className="text-slate-700">
            {t('import.noBranches')}{' '}
            <Link to="/admin/branches" className="font-medium text-blue-800 underline">
              {t('import.noBranchesLink')}
            </Link>
          </p>
        ) : (
          <Card className="lg:order-1">
            <form key={formKey} onSubmit={submit} noValidate className="flex flex-col gap-4">
              <SelectField
                label={t('import.branch')}
                name="branch"
                value={branchId}
                error={errors.branch}
                disabled={busy}
                onChange={(event) => {
                  setBranchId(event.target.value);
                  forgetAnswer();
                }}
              >
                <option value="">{t('import.chooseBranchOption')}</option>
                {branches.data.map((branch) => (
                  <option key={branch.id} value={String(branch.id)}>
                    {`${branch.code} — ${branch.name}`}
                  </option>
                ))}
              </SelectField>
              <TextField
                label={t('import.file')}
                name="file"
                type="file"
                accept=".csv,text/csv"
                error={errors.file}
                disabled={busy}
                onChange={(event) => {
                  setFile(event.target.files?.[0] ?? null);
                  forgetAnswer();
                }}
              />
              <div>
                <Button type="submit" disabled={busy} aria-busy={busy}>
                  {busy
                    ? t('import.importing')
                    : chosen
                      ? t('import.submitTo', { branch: chosen.code })
                      : t('import.submit')}
                </Button>
              </div>
            </form>
          </Card>
        )}
      </div>

      {importItems.isSuccess && (
        <section aria-labelledby="import-done" className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <h2 id="import-done" className="text-lg font-semibold">
              {t('import.doneTitle')}
            </h2>
            <Button variant="secondary" onClick={startOver}>
              {t('import.another')}
            </Button>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <Figure label={t('import.doneItems')} value={importItems.data.itemsCreated} />
            <Figure
              size="medium"
              label={t('import.doneCategories')}
              value={importItems.data.categoriesCreated}
            />
            <Figure
              size="medium"
              label={t('import.doneStock')}
              value={importItems.data.openingMovements}
            />
          </div>
        </section>
      )}

      {problems ? (
        <ProblemsTable problems={problems} />
      ) : (
        failure.message && <ErrorAlert>{failure.message}</ErrorAlert>
      )}
    </div>
  );
}
