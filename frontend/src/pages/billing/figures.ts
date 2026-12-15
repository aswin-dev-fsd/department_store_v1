import { formatPaise } from '@ds/shared';
import { t } from '../../i18n/t';

/** An amount with its sign in front, for the round-off: +₹0.50, −₹0.40, and plain ₹0.00. */
export function signedPaise(paise: number): string {
  const sign = paise > 0 ? '+' : paise < 0 ? '−' : '';
  return `${sign}${formatPaise(Math.abs(paise))}`;
}

/** "1 line" or "5 lines". */
export function linesText(lines: number): string {
  return lines === 1 ? t('billing.oneLine') : t('billing.manyLines', { count: lines });
}

/** "1 line, 1 pack" or "5 lines, 10 packs", under the total. */
export function countsText(lines: number, packs: number): string {
  return t('billing.lineAndPackCounts', {
    lines: linesText(lines),
    packs: packs === 1 ? t('billing.onePack') : t('billing.manyPacks', { count: packs }),
  });
}
