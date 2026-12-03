import { formatPaise, type Purchase } from '@ds/shared';
import { useRef, useState, type KeyboardEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { errorMessage } from '../../api/errors';
import { parseRupees } from '../../catalog/forms';
import { ItemPicker } from '../../components/ItemPicker';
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
import { describeFailure, type FieldErrors } from '../../forms/fieldErrors';
import type { MessageKey } from '../../i18n/en';
import { t } from '../../i18n/t';
import { formatDateTime } from '../../lib/dates';
import {
  convertEditor,
  emptyEditor,
  LINE_FIELDS,
  lineFromItem,
  lineTotalPaise,
  purchaseToEditor,
  runningTotal,
  serverEditorErrors,
  shortItemNames,
  type EditorLine,
  type EditorValues,
  type LineField,
} from '../../purchases/editor';
import {
  useCancelPurchase,
  useCreatePurchase,
  usePostPurchase,
  useUpdatePurchase,
} from '../../purchases/mutations';
import { usePurchase, useVendorOptions } from '../../purchases/queries';
import { PurchaseStatusBadge } from './PurchaseStatusBadge';
import { VendorPicker } from './VendorPicker';

const LINE_LABELS: Record<LineField, MessageKey> = {
  quantity: 'purchases.col.quantity',
  cost: 'purchases.col.cost',
  newMrp: 'purchases.col.newMrp',
  newSellingPrice: 'purchases.col.newSellingPrice',
};

// The grid's short column heads; the full wording above is their tooltip and each input's name
const LINE_HEADS: Record<LineField, MessageKey> = {
  quantity: 'purchases.head.quantity',
  cost: 'purchases.head.cost',
  newMrp: 'purchases.head.newMrp',
  newSellingPrice: 'purchases.head.newSellingPrice',
};

/** Where a failed save or post shows: a duplicate by the invoice number, 422s by their fields. */
function failureFields(error: unknown): { fields: FieldErrors; message: string | null } {
  const server = serverEditorErrors(error);
  if (Object.keys(server).length > 0) return { fields: server, message: null };
  return describeFailure(error, { DUPLICATE_INVOICE: 'vendorInvoiceNo' });
}

/**
 * Enter moves to the next entry field (proposed, Task 4.5 step 4); after the last field of the
 * last line it goes back to the item box, ready for the next item.
 */
function moveOnEnter(event: KeyboardEvent<HTMLElement>, picker: HTMLInputElement | null) {
  const target = event.target as HTMLElement;
  if (event.key !== 'Enter' || !target.hasAttribute('data-entry')) return;
  event.preventDefault();
  const fields = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-entry]')];
  const next = fields[fields.indexOf(target) + 1];
  (next ?? picker)?.focus();
}

interface DraftEditorProps {
  /** The saved draft, or null for a new one. */
  purchase: Purchase | null;
}

/** The draft editor: header, lines, running total, Save draft, and Post. */
function DraftEditor({ purchase }: DraftEditorProps) {
  const navigate = useNavigate();
  const [values, setValues] = useState<EditorValues>(() =>
    purchase ? purchaseToEditor(purchase) : emptyEditor(),
  );
  const [errors, setErrors] = useState<FieldErrors>({});
  const [dirty, setDirty] = useState(false);
  const [saved, setSaved] = useState(false);
  const [confirmingPost, setConfirmingPost] = useState(false);
  const pickerRef = useRef<HTMLInputElement>(null);
  const linesRef = useRef<HTMLDivElement>(null);

  const vendors = useVendorOptions();
  const create = useCreatePurchase();
  const update = useUpdatePurchase();
  const post = usePostPurchase();
  const lastError = post.error ?? update.error ?? create.error;
  const failure = failureFields(lastError);
  const shown = { ...failure.fields, ...errors };
  const busy = create.isPending || update.isPending || post.isPending;
  const total = runningTotal(values.lines);

  /** Forget the messages of the fields just edited, so a corrected field stops showing one. */
  function clearErrors(fields: string[]) {
    setErrors((current) => {
      const next = { ...current };
      for (const field of fields) delete next[field];
      return next;
    });
    // A server refusal belongs to the values it was given; editing starts afresh
    create.reset();
    update.reset();
    post.reset();
  }

  function change(next: Partial<EditorValues>) {
    setValues((current) => ({ ...current, ...next }));
    setDirty(true);
    setSaved(false);
    clearErrors(Object.keys(next).filter((field) => field !== 'lines'));
  }

  function changeLine(key: string, field: LineField, text: string) {
    const index = values.lines.findIndex((line) => line.key === key);
    change({
      lines: values.lines.map((line) => (line.key === key ? { ...line, [field]: text } : line)),
    });
    clearErrors([`lines.${index}.${field}`, 'lines']);
  }

  function addLine(line: EditorLine) {
    change({ lines: [...values.lines, line] });
    // Straight to the new line's quantity once it is on screen
    requestAnimationFrame(() =>
      linesRef.current
        ?.querySelector<HTMLInputElement>(`[data-line="${line.key}"][data-field="quantity"]`)
        ?.focus(),
    );
  }

  /** Save the draft; resolves to its id, or null when it could not be saved. */
  async function save(): Promise<number | null> {
    create.reset();
    update.reset();
    post.reset();
    const result = convertEditor(values);
    if (!result.ok) {
      setErrors(result.errors);
      return null;
    }
    setErrors({});
    try {
      if (purchase === null) {
        const created = await create.mutateAsync(result.draft);
        setDirty(false);
        navigate(`/purchases/${created.id}`, { replace: true });
        return created.id;
      }
      await update.mutateAsync({ id: purchase.id, draft: result.draft });
      setDirty(false);
      setSaved(true);
      return purchase.id;
    } catch {
      return null;
    }
  }

  async function saveAndPost() {
    const id = purchase !== null && !dirty ? purchase.id : await save();
    if (id === null) {
      setConfirmingPost(false);
      return;
    }
    try {
      await post.mutateAsync(id);
      if (purchase === null) navigate(`/purchases/${id}`, { replace: true });
    } catch {
      setConfirmingPost(false);
    }
  }

  const packs = values.lines.reduce((sum, line) => {
    const quantity = Number(line.quantity.trim());
    return Number.isInteger(quantity) && quantity > 0 ? sum + quantity : sum;
  }, 0);

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={purchase ? t('purchases.editTitle') : t('purchases.newTitle')}
        badge={<PurchaseStatusBadge status="draft" />}
        intro={t('purchases.editorIntro')}
        actions={
          <Link
            to="/purchases"
            className="px-2 py-2 text-blue-800 underline-offset-4 hover:underline"
          >
            {t('purchases.backToList')}
          </Link>
        }
      />

      <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
        <div
          ref={linesRef}
          onKeyDown={(event) => moveOnEnter(event, pickerRef.current)}
          className="flex min-w-0 flex-col gap-4"
        >
          <Card className="grid gap-3 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
            <VendorPicker
              vendors={vendors.data ?? []}
              value={values.vendorId}
              error={shown.vendorId}
              onChange={(vendorId) => change({ vendorId })}
            />
            <TextField
              label={t('purchases.invoiceNo')}
              name="vendorInvoiceNo"
              data-entry=""
              autoComplete="off"
              maxLength={50}
              value={values.vendorInvoiceNo}
              error={shown.vendorInvoiceNo}
              onChange={(event) => change({ vendorInvoiceNo: event.target.value })}
            />
            <TextField
              label={t('purchases.invoiceDate')}
              name="invoiceDate"
              type="date"
              data-entry=""
              value={values.invoiceDate}
              error={shown.invoiceDate}
              onChange={(event) => change({ invoiceDate: event.target.value })}
            />
            <div className="md:col-span-3">
              <TextField
                label={t('purchases.notes')}
                name="notes"
                autoComplete="off"
                maxLength={500}
                value={values.notes}
                error={shown.notes}
                onChange={(event) => change({ notes: event.target.value })}
              />
            </div>
          </Card>

          <section
            aria-label={t('purchases.linesTitle')}
            className="rounded-lg border border-slate-200 bg-white"
          >
            <div className="relative z-20 border-b border-slate-200 p-3">
              <ItemPicker inputRef={pickerRef} onPick={(item) => addLine(lineFromItem(item))} />
            </div>
            {shown.lines && (
              <div className="p-3">
                <ErrorAlert>{shown.lines}</ErrorAlert>
              </div>
            )}
            {values.lines.length === 0 ? (
              <p className="py-8 text-center text-slate-600">{t('purchases.noLines')}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className={tableBase}>
                  <caption className="sr-only">{t('purchases.linesTitle')}</caption>
                  <thead className={tableHead}>
                    <tr>
                      <th scope="col" className={`${th} w-10 text-right`}>
                        {t('billing.col.number')}
                      </th>
                      <th scope="col" className={`${th} min-w-48`}>
                        {t('purchases.col.item')}
                      </th>
                      {LINE_FIELDS.map((field) => (
                        <th
                          key={field}
                          scope="col"
                          title={t(LINE_LABELS[field])}
                          className={`${th} ${numeric}`}
                        >
                          {t(LINE_HEADS[field])}
                        </th>
                      ))}
                      <th scope="col" className={`${th} ${numeric}`}>
                        {t('purchases.col.total')}
                      </th>
                      <th scope="col" className={th}>
                        <span className="sr-only">{t('billing.col.actions')}</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {values.lines.map((line, index) => {
                      const lineTotal = lineTotalPaise(line);
                      const itemError = shown[`lines.${index}.item`];
                      return (
                        <tr key={line.key} className="border-b border-slate-100 align-top">
                          <td className={`${td} pt-3 text-right text-slate-600 tabular-nums`}>
                            {index + 1}
                          </td>
                          <td className={td}>
                            <p className="pt-1 leading-snug font-medium">{line.itemName}</p>
                            <p className="text-xs text-slate-600">
                              {t('picker.codeLine', { code: line.itemCode })}
                            </p>
                            {itemError && <p className="text-sm text-red-700">{itemError}</p>}
                          </td>
                          {LINE_FIELDS.map((field) => {
                            const error = shown[`lines.${index}.${field}`];
                            const errorId = `${line.key}-${field}-error`;
                            return (
                              <td key={field} className={`${td} text-right`}>
                                <input
                                  aria-label={t('purchases.fieldFor', {
                                    field: t(LINE_LABELS[field]),
                                    name: line.itemName,
                                  })}
                                  aria-invalid={error ? true : undefined}
                                  aria-describedby={error ? errorId : undefined}
                                  name={`${field}-${line.key}`}
                                  data-entry=""
                                  data-line={line.key}
                                  data-field={field}
                                  inputMode={field === 'quantity' ? 'numeric' : 'decimal'}
                                  autoComplete="off"
                                  value={line[field]}
                                  onChange={(event) =>
                                    changeLine(line.key, field, event.target.value)
                                  }
                                  className={`h-9 w-24 rounded-md border bg-white px-2 text-right text-base focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-700 ${
                                    error ? 'border-red-600' : 'border-slate-400'
                                  }`}
                                />
                                {error && (
                                  <p
                                    id={errorId}
                                    className="mt-1 max-w-40 text-left text-xs text-red-700"
                                  >
                                    {error}
                                  </p>
                                )}
                              </td>
                            );
                          })}
                          <td className={`${td} pt-2.5 ${numeric}`}>
                            <p className="font-semibold">
                              {lineTotal === null ? '—' : formatPaise(lineTotal)}
                            </p>
                            {lineTotal !== null && (
                              <p className="text-xs font-normal text-slate-600">
                                {t('purchases.lineWorked', {
                                  quantity: line.quantity.trim(),
                                  cost: formatPaise(parseRupees(line.cost) ?? 0),
                                })}
                              </p>
                            )}
                          </td>
                          <td className={`${td} text-right`}>
                            <button
                              type="button"
                              aria-label={t('purchases.removeLineNamed', { name: line.itemName })}
                              title={t('purchases.removeLineNamed', { name: line.itemName })}
                              onClick={() =>
                                change({
                                  lines: values.lines.filter((other) => other.key !== line.key),
                                })
                              }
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
              </div>
            )}
          </section>
        </div>

        <aside aria-label={t('purchases.totalsLabel')} className="flex flex-col gap-3">
          <div aria-live="polite">
            <Figure
              label={t('purchases.totalLabel')}
              value={formatPaise(total.totalPaise)}
              detail={
                <>
                  {t('billing.counts', { lines: values.lines.length, packs })}
                  {total.incomplete > 0 && (
                    <>
                      {' · '}
                      {t('purchases.incompleteLines', { count: total.incomplete })}
                    </>
                  )}
                </>
              }
            />
          </div>
          {Object.keys(errors).length > 0 && <ErrorAlert>{t('purchases.fixProblems')}</ErrorAlert>}
          {failure.message && <ErrorAlert>{failure.message}</ErrorAlert>}
          {saved && !dirty && <Notice>{t('purchases.saved')}</Notice>}
          <div className="flex flex-col gap-2">
            <Button
              disabled={busy || values.lines.length === 0}
              onClick={() => setConfirmingPost(true)}
              className="h-12 text-lg"
            >
              {t('purchases.post')}
            </Button>
            <Button variant="secondary" disabled={busy} onClick={() => void save()}>
              {create.isPending || update.isPending ? t('common.saving') : t('purchases.saveDraft')}
            </Button>
          </div>
          {confirmingPost && (
            <div
              role="group"
              aria-labelledby="post-confirm"
              className="rounded-md border border-amber-300 bg-amber-50 p-4"
            >
              <p id="post-confirm" className="mb-3 text-sm text-amber-950">
                {t('purchases.postConfirm', {
                  count: values.lines.length,
                  total: formatPaise(total.totalPaise),
                })}
              </p>
              <div className="flex flex-wrap gap-3">
                <Button disabled={busy} onClick={() => void saveAndPost()}>
                  {post.isPending ? t('purchases.posting') : t('purchases.postYes')}
                </Button>
                <Button variant="secondary" autoFocus onClick={() => setConfirmingPost(false)}>
                  {t('common.cancel')}
                </Button>
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

/** A posted or cancelled purchase, read-only; a posted one can be cancelled with a reason. */
function PurchaseView({ purchase }: { purchase: Purchase }) {
  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={t('purchases.invoiceLine', { invoice: purchase.vendorInvoiceNo })}
        badge={<PurchaseStatusBadge status={purchase.status} />}
        intro={`${purchase.vendor.name} · ${t('purchases.dateLine', { date: purchase.invoiceDate })}`}
        actions={
          <Link
            to="/purchases"
            className="px-2 py-2 text-blue-800 underline-offset-4 hover:underline"
          >
            {t('purchases.backToList')}
          </Link>
        }
      />

      <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
        <TableFrame>
          <table className={tableBase}>
            <caption className="sr-only">{t('purchases.linesTitle')}</caption>
            <thead className={tableHead}>
              <tr>
                <th scope="col" className={th}>
                  {t('purchases.col.item')}
                </th>
                <th scope="col" className={`${th} ${numeric}`}>
                  {t('purchases.col.quantity')}
                </th>
                <th scope="col" className={`${th} ${numeric}`}>
                  {t('purchases.col.cost')}
                </th>
                <th scope="col" className={`${th} ${numeric}`}>
                  {t('purchases.col.newMrp')}
                </th>
                <th scope="col" className={`${th} ${numeric}`}>
                  {t('purchases.col.newSellingPrice')}
                </th>
                <th scope="col" className={`${th} ${numeric}`}>
                  {t('purchases.col.total')}
                </th>
              </tr>
            </thead>
            <tbody>
              {purchase.lines.map((line) => (
                <tr key={line.id} className={tr}>
                  <td className={td}>
                    <span className="font-medium">{line.itemName}</span>{' '}
                    <span className="text-xs text-slate-600">
                      {t('picker.codeLine', { code: line.itemCode })}
                    </span>
                  </td>
                  <td className={`${td} ${numeric}`}>{line.quantity}</td>
                  <td className={`${td} ${numeric}`}>{formatPaise(line.costPricePaise)}</td>
                  <td className={`${td} ${numeric}`}>
                    {line.newMrpPaise === null ? '—' : formatPaise(line.newMrpPaise)}
                  </td>
                  <td className={`${td} ${numeric}`}>
                    {line.newSellingPricePaise === null
                      ? '—'
                      : formatPaise(line.newSellingPricePaise)}
                  </td>
                  <td className={`${td} ${numeric} font-semibold`}>
                    {formatPaise(line.lineTotalPaise)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableFrame>

        <aside aria-label={t('purchases.totalsLabel')} className="flex flex-col gap-3">
          <Figure
            label={t('purchases.totalLabel')}
            value={formatPaise(purchase.totalPaise)}
            detail={t('billing.counts', {
              lines: purchase.lines.length,
              packs: purchase.lines.reduce((sum, line) => sum + line.quantity, 0),
            })}
          />
          {(purchase.postedAt || purchase.cancelledAt || purchase.notes) && (
            <Card className="flex flex-col gap-2 text-sm">
              {purchase.postedBy && purchase.postedAt && (
                <p>
                  {t('purchases.postedLine', {
                    name: purchase.postedBy.fullName,
                    when: formatDateTime(purchase.postedAt),
                  })}
                </p>
              )}
              {purchase.cancelledBy && purchase.cancelledAt && (
                <p>
                  {t('purchases.cancelledLine', {
                    name: purchase.cancelledBy.fullName,
                    when: formatDateTime(purchase.cancelledAt),
                    reason: purchase.cancelReason ?? '',
                  })}
                </p>
              )}
              {purchase.notes && <p className="text-slate-700">{purchase.notes}</p>}
            </Card>
          )}
          {purchase.status === 'posted' && <PurchaseCancel purchase={purchase} />}
        </aside>
      </div>
    </div>
  );
}

/** Cancel a posted purchase: a reason, then the stock goes back out (unless already sold). */
function PurchaseCancel({ purchase }: { purchase: Purchase }) {
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState('');
  const cancel = useCancelPurchase();
  const short = shortItemNames(cancel.error);
  const reasonError = describeFailure(cancel.error).fields.reason;
  const otherProblem =
    cancel.error && reasonError === undefined && short.length === 0
      ? errorMessage(cancel.error)
      : null;

  return (
    <div className="flex flex-col gap-4">
      {!cancelling ? (
        <div>
          <Button variant="secondary" onClick={() => setCancelling(true)}>
            {t('purchases.cancel')}
          </Button>
        </div>
      ) : (
        <div
          role="group"
          aria-labelledby="cancel-confirm"
          className="flex flex-col gap-3 rounded-md border border-amber-300 bg-amber-50 p-4"
        >
          <p id="cancel-confirm" className="text-sm text-amber-950">
            {t('purchases.cancelConfirm')}
          </p>
          <TextField
            label={t('purchases.cancelReason')}
            name="reason"
            autoComplete="off"
            maxLength={200}
            autoFocus
            value={reason}
            error={reasonError}
            onChange={(event) => setReason(event.target.value)}
          />
          {short.length > 0 && (
            <ErrorAlert>{t('purchases.alreadySold', { items: short.join(', ') })}</ErrorAlert>
          )}
          {otherProblem && <ErrorAlert>{otherProblem}</ErrorAlert>}
          <div className="flex flex-wrap gap-3">
            <Button
              variant="danger"
              disabled={cancel.isPending || reason.trim().length < 3}
              onClick={() => cancel.mutate({ id: purchase.id, input: { reason } })}
            >
              {cancel.isPending ? t('purchases.cancelling') : t('purchases.cancelYes')}
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setCancelling(false);
                cancel.reset();
              }}
            >
              {t('purchases.keep')}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

/** /purchases/new and /purchases/:id: a draft opens in the editor, anything else read-only. */
export function PurchaseEditorPage() {
  const { id: param } = useParams();
  const id = param === undefined || param === 'new' ? null : Number(param);
  const valid = id === null || (Number.isInteger(id) && id > 0);
  const purchase = usePurchase(valid ? id : null);

  if (!valid) return <ErrorAlert>{t('error.NOT_FOUND')}</ErrorAlert>;
  if (id === null) return <DraftEditor key="new" purchase={null} />;
  if (purchase.isPending) return <p role="status">{t('common.loading')}</p>;
  if (purchase.isError) {
    return <QueryProblem error={purchase.error} onRetry={() => void purchase.refetch()} />;
  }
  return purchase.data.status === 'draft' ? (
    <DraftEditor key={purchase.data.id} purchase={purchase.data} />
  ) : (
    <PurchaseView purchase={purchase.data} />
  );
}
