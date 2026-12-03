import { Outlet } from 'react-router-dom';
import { visibleSections } from '../admin/sections';
import { useMe } from '../auth/queries';
import { t } from '../i18n/t';
import { NoAccessPage } from '../pages/NoAccessPage';
import { SectionTabs } from './page';

/**
 * Frame for the Admin area: tabs to the sections the person may open, then the section itself.
 * Opens for anyone holding at least one admin permission; each section also checks its own
 * (App.tsx), and the API checks every call.
 */
export function AdminLayout() {
  const me = useMe().data;
  if (!me) return null;
  const sections = visibleSections(me.permissions);
  if (sections.length === 0) return <NoAccessPage />;

  return (
    <div className="flex flex-col gap-4">
      <SectionTabs
        label={t('nav.adminSections')}
        links={[
          { to: '/admin', label: t('nav.adminOverview'), end: true },
          ...sections.map((section) => ({ to: section.path, label: t(section.label) })),
        ]}
      />
      <Outlet />
    </div>
  );
}
