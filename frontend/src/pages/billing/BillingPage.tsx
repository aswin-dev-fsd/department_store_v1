import { formatPaise, normalisePhone, type CreateBillInput } from '@ds/shared';
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ApiError } from '../../api/client';
import { errorMessage } from '../../api/errors';
import { useCreateBill } from '../../bills/mutations';
import { ConfirmBar } from '../../components/ConfirmBar';
import { ItemPicker } from '../../components/ItemPicker';
import { CardIcon } from '../../components/icons';
import { ErrorAlert, KeyHint } from '../../components/ui';
import { t } from '../../i18n/t';
import { printReceipt } from '../../print/printReceipt';
import { BigButton } from './BigButton';
import { BillLinesTable } from './BillLinesTable';
import { CustomerField } from './CustomerField';
import { countsText, linesText, signedPaise } from './figures';
import { keepsKey, keyReusedMessage, newIdempotencyKey } from './idempotencyKey';
import { PanelResizer } from './PanelResizer';
import { clampPanelWidth, keepPanelWidth, PANEL_MAX, readPanelWidth } from './panelWidth';
import { PaymentStep } from './PaymentStep';
import { draftForPayMode, EMPTY_PAYMENTS, summarizePayments, type PayMode } from './payments';
import { TotalPanel } from './TotalPanel';
import { keyOfItem, moveSelection, packsOf, useBillDraft, type DraftLine } from './useBillDraft';

/** Item id → packs available, read from an INSUFFICIENT_STOCK refusal's details. */
function shortagesOf(details: unknown): Map<number, number> {
  const shortages = new Map<number, number>();
  if (!Array.isArray(details)) return shortages;
  for (const entry of details as { itemId?: unknown; available?: unknown }[]) {
    if (typeof entry?.itemId === 'number' && typeof entry.available === 'number') {
      shortages.set(entry.itemId, entry.available);
    }
  }
  return shortages;
}

/** One entry of the strip along the bottom: the key (or keys), then what it does. */
function StripKey({ keys, children }: { keys: string[]; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap [&_kbd]:ml-0 [&_kbd]:min-w-6.5 [&_kbd]:justify-center [&_kbd]:bg-white">
      {keys.map((key) => (
        <KeyHint key={key}>{key}</KeyHint>
      ))}
      <span className="ml-0.5">{children}</span>
    </span>
  );
}

/** One figure of the total: what it is, then the amount. */
function Sum({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between">
      <dt className="text-counter-muted">{label}</dt>
      <dd className="font-medium">{children}</dd>
    </div>
  );
}

/**
 * The billing counter (overview §4.6, §6.5, §7.3), laid out like a till so it fits one screen: the
 * scan box and a dense grid of the bill's lines on the left; the total, the customer and the Pay
 * button fixed on the right; the keys along the bottom. The cursor lives in the scan box. F8 (or
 * F9) opens the payment step: cash for the whole total to start, ↑ ↓ change how it is paid, Enter
 * saves and prints. With the scan box empty, + and − change the selected line's quantity, Delete
 * removes it, ↑ ↓ choose a line, and Esc asks to clear the bill. F2 = scan box, F4 = customer.
 */
export function BillingPage() {
  // Rounding is chosen per bill, unticked at the start of each (D-34)
  const [roundOff, setRoundOff] = useState(false);
  const bill = useBillDraft(roundOff);
  const createBill = useCreateBill();
  const pickerRef = useRef<HTMLInputElement>(null);
  const customerRef = useRef<HTMLDivElement>(null);
  // Typed amounts: the cash received, and the parts of a split
  const [payments, setPayments] = useState(EMPTY_PAYMENTS);
  const [payMode, setPayMode] = useState<PayMode>('cash');
  const [paying, setPaying] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [selected, setSelected] = useState<string | undefined>();
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [saved, setSaved] = useState<{
    id: number;
    billNo: string;
    changePaise: number | null;
  } | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [printError, setPrintError] = useState<string | null>(null);
  const [paymentProblem, setPaymentProblem] = useState<string | null>(null);
  // One key per draft, sent with every save of it, so a retry cannot make a second bill (D-35)
  const [idempotencyKey, setIdempotencyKey] = useState(() => newIdempotencyKey());
  // How wide this PC's total panel is: the cashier may narrow it for a wider bill
  const [panelWidth, setPanelWidth] = useState(() => readPanelWidth());
  // The short lines of the last refused save; shown only until the lines change
  const [shortage, setShortage] = useState<{
    lines: DraftLine[];
    available: Map<number, number>;
  } | null>(null);

  const lines = bill.draft.lines;
  const totals = bill.summary.totals;
  const totalPaise = bill.summary.ready ? (totals?.totalPaise ?? 0) : 0;
  // Paid by one mode, the amount always follows the total; a split keeps what was typed
  const effectivePayments = useMemo(
    () => (payMode === 'split' ? payments : draftForPayMode(payMode, totalPaise, payments)),
    [payMode, payments, totalPaise],
  );
  const paymentSummary = useMemo(
    () => summarizePayments(effectivePayments, totalPaise),
    [effectivePayments, totalPaise],
  );
  const phoneTyped = phone.trim() !== '';
  const customerPhone = normalisePhone(phone);
  const canSave =
    bill.summary.ready &&
    paymentSummary.ready &&
    (!phoneTyped || customerPhone !== null) &&
    !createBill.isPending;
  const shortages = shortage?.lines === lines ? shortage.available : undefined;
  // The selected line, or the last one when the selection is gone (removed, or a new bill)
  const selectedKey = lines.some((line) => line.key === selected) ? selected : lines.at(-1)?.key;
  const selectedLine = lines.find((line) => line.key === selectedKey);

  const focusPicker = () => pickerRef.current?.focus();

  const changePanelWidth = (wanted: number) => {
    const width = clampPanelWidth(wanted);
    setPanelWidth(width);
    keepPanelWidth(width);
  };

  const resetPanel = () => {
    changePanelWidth(PANEL_MAX);
    focusPicker();
  };

  const clearBill = () => {
    bill.reset();
    setPayments(EMPTY_PAYMENTS);
    setPayMode('cash');
    setRoundOff(false);
    setPhone('');
    setName('');
    setSelected(undefined);
    setConfirmClear(false);
    setPaying(false);
    // A new draft, saved or cleared away: the next bill gets its own key (D-35)
    setIdempotencyKey(newIdempotencyKey());
  };

  const openPayment = () => {
    if (!bill.summary.ready) {
      focusPicker();
      return;
    }
    setConfirmClear(false);
    setPaying(true);
  };

  // The scan box gets the cursor once the payment step has closed (see the effect below)
  const closePayment = () => setPaying(false);

  const save = () => {
    if (!canSave) return;
    setSaved(null);
    setSaveError(null);
    setPrintError(null);
    setPaymentProblem(null);
    setShortage(null);
    const savedLines = lines;
    const changePaise = paymentSummary.changePaise;
    const input: CreateBillInput = {
      lines: bill.summary.input,
      payments: paymentSummary.input,
      roundOff,
      idempotencyKey,
      ...(customerPhone !== null && {
        customer: { phone: customerPhone, ...(name.trim() !== '' && { name: name.trim() }) },
      }),
    };
    createBill.mutate(input, {
      onSuccess: (created) => {
        setSaved({ id: created.id, billNo: created.billNo, changePaise: changePaise || null });
        // The next bill is a new draft with a new key (clearBill)
        clearBill();
        focusPicker();
        // The bill is saved whatever happens to the print; the cursor comes back after it
        printReceipt(created.id)
          .catch((error: unknown) =>
            setPrintError(t('billing.printFailed', { reason: errorMessage(error) })),
          )
          .finally(focusPicker);
      },
      onError: (error) => {
        // A lost reply keeps the key, so Save again is a retry; a key already spent is replaced
        if (!keepsKey(error)) setIdempotencyKey(newIdempotencyKey());
        if (error instanceof ApiError && error.code === 'IDEMPOTENCY_KEY_REUSED') {
          setSaveError(keyReusedMessage(error));
        } else if (error instanceof ApiError && error.code === 'INSUFFICIENT_STOCK') {
          // Back to the bill, where the short lines are marked
          setShortage({ lines: savedLines, available: shortagesOf(error.details) });
          closePayment();
        } else if (error instanceof ApiError && error.code === 'PAYMENT_MISMATCH') {
          setPaymentProblem(errorMessage(error));
        } else {
          setSaveError(errorMessage(error));
        }
      },
    });
  };

  const reprint = (id: number) => {
    setPrintError(null);
    printReceipt(id)
      .catch((error: unknown) =>
        setPrintError(t('billing.printFailed', { reason: errorMessage(error) })),
      )
      .finally(focusPicker);
  };

  /** The keys on the lines, used while the scan box is empty. */
  const onIdleKey = (key: string): boolean => {
    if ((key === '+' || key === '-') && selectedLine) {
      bill.stepQuantity(selectedLine.key, key === '+' ? 1 : -1);
      return true;
    }
    if (key === 'Delete' && selectedLine) {
      setSelected(moveSelection(lines, selectedLine.key, -1));
      bill.remove(selectedLine.key);
      return true;
    }
    if (key === 'ArrowUp' || key === 'ArrowDown') {
      setSelected(moveSelection(lines, selectedKey, key === 'ArrowUp' ? -1 : 1));
      return true;
    }
    if (key === 'Escape' && lines.length > 0) {
      setConfirmClear(true);
      return true;
    }
    return false;
  };

  // The counter's keys; the latest handlers are read through a ref, so the listener is added once
  const keysRef = useRef({ openPayment, save, paying });
  useEffect(() => {
    keysRef.current = { openPayment, save, paying };
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const keys = keysRef.current;
      if (event.key === 'F2') {
        event.preventDefault();
        if (keys.paying) setPaying(false);
        pickerRef.current?.focus();
      } else if (event.key === 'F4' && !keys.paying) {
        event.preventDefault();
        customerRef.current?.querySelector('input')?.focus();
      } else if (event.key === 'F8') {
        event.preventDefault();
        keys.openPayment();
      } else if (event.key === 'F9') {
        event.preventDefault();
        if (keys.paying) keys.save();
        else keys.openPayment();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // At the start, and whenever the payment step closes: the bill is no longer inert by now, so the
  // scan box can take the cursor (focusing it while the step is still open does nothing)
  useEffect(() => {
    if (!paying) pickerRef.current?.focus();
  }, [paying]);

  return (
    <div className="counter-look lg:h-full [&_kbd]:font-counter">
      <div
        inert={paying}
        style={{ '--total-panel': `${panelWidth}px` } as CSSProperties}
        className="relative flex flex-col lg:grid lg:h-full lg:grid-cols-[minmax(0,1fr)_var(--total-panel)]"
      >
        <h1 className="sr-only">{t('billing.title')}</h1>

        <section aria-label={t('billing.linesCaption')} className="flex min-h-0 flex-col">
          {/* Its own layer above the grid, so the match list covers the grid's sticky header */}
          <div className="relative z-20 px-5 pt-3.5 pb-3 max-md:px-3.5">
            <ItemPicker
              counter
              placeholder={t('billing.pickerPlaceholder')}
              keyHint={t('billing.keySearch')}
              inputRef={pickerRef}
              label={t('billing.pickerLabel')}
              hint={t('billing.pickerHint')}
              onIdleKey={onIdleKey}
              onPick={(item) => {
                setConfirmClear(false);
                bill.add(item);
                // The line the scan landed on: an existing line of the item, or the new last one
                setSelected(keyOfItem(lines, item.id));
                focusPicker();
              }}
            />
          </div>
          {shortages && (
            <div className="px-5 pb-3 max-md:px-3.5">
              <ErrorAlert>{t('billing.short')}</ErrorAlert>
            </div>
          )}
          <div className="min-h-64 flex-1 overflow-auto border-t border-counter-rule bg-white">
            <BillLinesTable
              lines={lines}
              summaries={bill.summary.lines}
              selectedKey={selectedKey}
              onSelect={setSelected}
              shortages={shortages}
              onQuantity={bill.setQuantity}
              onDiscount={bill.setDiscount}
              onRemove={(key) => {
                bill.remove(key);
                focusPicker();
              }}
            />
          </div>
          <p
            aria-label={t('billing.strip.label')}
            className="flex shrink-0 flex-wrap items-center gap-x-5 gap-y-1.5 border-t border-counter-rule px-5 py-2 text-sm text-counter-muted max-md:px-3.5"
          >
            <StripKey keys={[t('billing.keySearch')]}>{t('billing.strip.search')}</StripKey>
            <StripKey keys={[t('billing.keyCustomer')]}>{t('billing.strip.customer')}</StripKey>
            <StripKey keys={[t('billing.keyPayment')]}>{t('billing.strip.pay')}</StripKey>
            <StripKey keys={[t('billing.keyClear')]}>{t('billing.strip.clear')}</StripKey>
            <span className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5">
              <span>{t('billing.strip.whenEmpty')}</span>
              <StripKey keys={['↑', '↓']}>{t('billing.strip.choose')}</StripKey>
              <StripKey keys={['+', '−']}>{t('billing.strip.quantity')}</StripKey>
              <StripKey keys={[t('billing.keyDelete')]}>{t('billing.strip.remove')}</StripKey>
            </span>
            {panelWidth !== PANEL_MAX && (
              <button
                type="button"
                onClick={resetPanel}
                className="ml-auto rounded-sm whitespace-nowrap text-blue-700 underline underline-offset-2 hover:text-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 max-lg:hidden"
              >
                {t('billing.layout.reset')}
              </button>
            )}
          </p>
        </section>

        <PanelResizer width={panelWidth} onWidth={changePanelWidth} onReset={resetPanel} />

        <aside
          aria-label={t('billing.totalsLabel')}
          className="flex min-h-0 flex-col border-counter-rule bg-white lg:border-l"
        >
          <TotalPanel
            live
            label={t('billing.total')}
            amountPaise={totals?.totalPaise ?? 0}
            note={countsText(lines.length, packsOf(lines))}
          />

          {/* Scrolls on its own when a screen is short, so the total and Pay always stay in view */}
          <div className="min-h-0 flex-1 lg:overflow-auto">
            {saved && (
              <p role="status" className="bg-green-100 px-5.5 py-2.5 font-medium text-green-900">
                {saved.changePaise === null
                  ? t('billing.saved', { billNo: saved.billNo })
                  : t('billing.savedChange', {
                      billNo: saved.billNo,
                      change: formatPaise(saved.changePaise),
                    })}{' '}
                <button
                  type="button"
                  onClick={() => reprint(saved.id)}
                  className="rounded-sm underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
                >
                  {t('billing.reprint')}
                </button>
              </p>
            )}
            {printError && (
              <div className="px-5.5 pt-3">
                <ErrorAlert>{printError}</ErrorAlert>
              </div>
            )}

            <div className="px-5.5 py-3.5">
              <dl className="flex flex-col gap-1">
                <Sum label={t('billing.subtotal')}>{formatPaise(totals?.subtotalPaise ?? 0)}</Sum>
                <Sum label={t('billing.discount')}>
                  {signedPaise(-(totals?.discountPaise ?? 0))}
                </Sum>
                <Sum label={t('billing.roundOff')}>{signedPaise(totals?.roundOffPaise ?? 0)}</Sum>
              </dl>
              <label className="mt-1.5 flex min-h-9 cursor-pointer items-center gap-2.5">
                <input
                  type="checkbox"
                  checked={roundOff}
                  onChange={(event) => setRoundOff(event.target.checked)}
                  className="size-5 shrink-0 accent-blue-700"
                />
                <span>{t('billing.roundOffToggle')}</span>
              </label>
            </div>

            <div ref={customerRef} className="border-t border-counter-rule px-5.5 py-3.5">
              <CustomerField
                phone={phone}
                name={name}
                onPhone={setPhone}
                onName={setName}
                keyHint={t('billing.keyCustomer')}
              />
            </div>
          </div>

          <div className="shrink-0 bg-white px-5.5 pt-3 pb-4.5 max-lg:sticky max-lg:bottom-0 max-lg:border-t max-lg:border-counter-rule">
            {confirmClear && (
              <div className="pb-3">
                <ConfirmBar
                  message={t('billing.clear.message', { lines: linesText(lines.length) })}
                  confirmLabel={t('billing.clear.confirm')}
                  onConfirm={() => {
                    clearBill();
                    focusPicker();
                  }}
                  onCancel={() => {
                    setConfirmClear(false);
                    focusPicker();
                  }}
                />
              </div>
            )}
            {lines.length === 0 && (
              <p className="pb-2 text-sm text-counter-muted">{t('billing.payHint')}</p>
            )}
            <BigButton
              disabled={!bill.summary.ready || createBill.isPending}
              onClick={openPayment}
              aria-keyshortcuts={t('billing.keyPayment')}
              keyHint={t('billing.keyPayment')}
            >
              <CardIcon className="size-7" />
              {t('billing.pay.open')}
            </BigButton>
          </div>
        </aside>
      </div>

      {paying && (
        <PaymentStep
          mode={payMode}
          onMode={setPayMode}
          totalPaise={totalPaise}
          draft={effectivePayments}
          summary={paymentSummary}
          onChange={setPayments}
          problem={
            paymentProblem ??
            (phoneTyped && customerPhone === null ? t('billing.customer.fixPhone') : null)
          }
          saveError={saveError}
          canSave={canSave}
          saving={createBill.isPending}
          onSave={save}
          onClose={closePayment}
        />
      )}
    </div>
  );
}
