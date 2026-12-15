import { formatPaise } from '@ds/shared';
import { useEffect, useId, useRef, type KeyboardEvent } from 'react';
import { Button, ErrorAlert, KeyHint, TextField } from '../../components/ui';
import { t } from '../../i18n/t';
import { BigButton } from './BigButton';
import { PaymentPanel } from './PaymentPanel';
import {
  draftForPayMode,
  nextPayMode,
  PAY_MODES,
  type PaymentDraft,
  type PaymentSummary,
  type PayMode,
} from './payments';
import { TotalPanel } from './TotalPanel';

interface PaymentStepProps {
  /** How the bill is paid; the screen keeps it, so it survives closing the step. */
  mode: PayMode;
  onMode: (mode: PayMode) => void;
  totalPaise: number;
  draft: PaymentDraft;
  summary: PaymentSummary;
  onChange: (draft: PaymentDraft) => void;
  /** The server's refusal of the payments (PAYMENT_MISMATCH). */
  problem: string | null;
  /** Why the last save failed, if it did for another reason. */
  saveError: string | null;
  canSave: boolean;
  saving: boolean;
  onSave: () => void;
  onClose: () => void;
}

const modeLabel = {
  cash: 'billing.pay.modeCash',
  upi: 'billing.pay.modeUpi',
  card: 'billing.pay.modeCard',
  split: 'billing.pay.modeSplit',
} as const satisfies Record<PayMode, string>;

/**
 * The F8 payment step, over the bill: the amount to pay, how it is paid (cash, UPI, card or
 * split; ↑ ↓ change it), the cash received and the change, then Enter saves and prints. Cash is
 * the start, with the whole total, so a cash bill is F8, the amount handed over, Enter. Esc goes
 * back to the bill with nothing lost.
 */
export function PaymentStep({
  mode,
  onMode,
  totalPaise,
  draft,
  summary,
  onChange,
  problem,
  saveError,
  canSave,
  saving,
  onSave,
  onClose,
}: PaymentStepProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const receivedRef = useRef<HTMLDivElement>(null);
  const splitRef = useRef<HTMLFieldSetElement>(null);

  // The cursor goes where the next key is typed: the cash received, the first split part, or Save
  useEffect(() => {
    if (mode === 'cash') receivedRef.current?.querySelector('input')?.focus();
    else if (mode === 'split') splitRef.current?.querySelector('input')?.focus();
    else dialogRef.current?.querySelector<HTMLButtonElement>('[data-save]')?.focus();
  }, [mode]);

  const choose = (next: PayMode) => {
    onMode(next);
    onChange(draftForPayMode(next, totalPaise, draft));
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
    } else if (
      (event.key === 'ArrowDown' || event.key === 'ArrowUp') &&
      !target.closest('[data-split]')
    ) {
      event.preventDefault();
      choose(nextPayMode(mode, event.key === 'ArrowDown' ? 1 : -1));
    } else if (event.key === 'Enter' && target.tagName !== 'BUTTON') {
      event.preventDefault();
      onSave();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy/55 p-3 print:hidden">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={onKeyDown}
        className="flex max-h-full w-full max-w-113 flex-col overflow-auto rounded-lg bg-white shadow-xl"
      >
        <TotalPanel
          label={<h2 id={titleId}>{t('billing.pay.toPay')}</h2>}
          amountPaise={totalPaise}
        />

        <div className="flex flex-col gap-4 px-5.5 py-4.5">
          <div
            role="radiogroup"
            aria-label={t('billing.pay.modeLabel')}
            className="grid grid-cols-4 divide-x divide-counter-rule rounded-md border border-counter-edge"
          >
            {PAY_MODES.map((option) => (
              <button
                key={option}
                type="button"
                role="radio"
                aria-checked={mode === option}
                onClick={() => choose(option)}
                className={`h-11.5 text-base first:rounded-l-[5px] last:rounded-r-[5px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 ${
                  mode === option
                    ? 'bg-blue-700 font-semibold text-white'
                    : 'bg-white font-medium hover:bg-slate-100'
                }`}
              >
                {t(modeLabel[option])}
              </button>
            ))}
          </div>

          {mode === 'cash' && (
            <div ref={receivedRef} className="flex flex-col gap-3">
              <TextField
                label={t('billing.pay.received')}
                hint={t('billing.pay.receivedHint')}
                error={summary.tenderedProblem ?? undefined}
                inputMode="decimal"
                autoComplete="off"
                value={draft.tendered}
                onChange={(event) => onChange({ ...draft, tendered: event.target.value })}
                className="h-13! text-2xl! font-semibold"
              />
              {summary.changePaise !== null && (
                <p
                  aria-live="polite"
                  className="flex items-baseline justify-between rounded-md bg-green-100 px-3.5 pt-2.5 pb-1.5 text-green-900"
                >
                  <span className="font-medium">{t('billing.pay.giveChange')}</span>
                  <span className="text-3xl font-semibold">{formatPaise(summary.changePaise)}</span>
                </p>
              )}
            </div>
          )}
          {(mode === 'upi' || mode === 'card') && (
            <p className="text-lg">
              {t(mode === 'upi' ? 'billing.pay.collectUpi' : 'billing.pay.collectCard', {
                amount: formatPaise(totalPaise),
              })}
            </p>
          )}
          {mode === 'split' && (
            <div data-split>
              <PaymentPanel
                panelRef={splitRef}
                showTitle={false}
                draft={draft}
                summary={summary}
                totalPaise={totalPaise}
                onChange={onChange}
                problem={null}
              />
            </div>
          )}

          {problem && <ErrorAlert>{problem}</ErrorAlert>}
          {saveError && <ErrorAlert>{saveError}</ErrorAlert>}

          <div className="flex flex-col gap-3">
            <BigButton
              data-save
              disabled={!canSave}
              onClick={onSave}
              aria-keyshortcuts="Enter"
              keyHint={t('billing.pay.keyEnter')}
            >
              {saving ? t('billing.saving') : t('billing.pay.saveAndPrint')}
            </BigButton>
            <Button variant="secondary" onClick={onClose} aria-keyshortcuts="Escape">
              {t('billing.pay.back')}
              <KeyHint>{t('billing.keyClear')}</KeyHint>
            </Button>
          </div>
          <p className="text-sm text-counter-muted">{t('billing.pay.keysHelp')}</p>
        </div>
      </div>
    </div>
  );
}
