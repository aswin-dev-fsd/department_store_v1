import { Outlet } from 'react-router-dom';
import { SectionTabs } from '../../components/page';
import { t } from '../../i18n/t';

const SECTIONS = [
  { path: '/reports', label: 'reports.myDay', end: true },
  { path: '/reports/stock', label: 'reports.stock', end: false },
  { path: '/reports/low-stock', label: 'reports.lowStock', end: false },
] as const;

/** Frame for a cashier's reports (D-22): their own day-end, and their branch's stock and low stock. */
export function CashierReportsLayout() {
  return (
    <div className="flex flex-col gap-4">
      <SectionTabs
        label={t('nav.reportSections')}
        links={SECTIONS.map((section) => ({
          to: section.path,
          label: t(section.label),
          end: section.end,
        }))}
      />
      <Outlet />
    </div>
  );
}
