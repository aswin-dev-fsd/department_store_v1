import { Outlet } from 'react-router-dom';
import { useMe } from '../auth/queries';
import { visibleCatalogSections } from '../catalog/sections';
import { t } from '../i18n/t';
import { NoAccessPage } from '../pages/NoAccessPage';
import { SectionTabs } from './page';

/**
 * Frame for the catalog: tabs to the sections the person may open (items, categories, vendors),
 * then the section itself. Opens for anyone holding at least one catalog permission; each section
 * also checks its own (App.tsx), and the API checks every call.
 */
export function CatalogLayout() {
  const me = useMe().data;
  if (!me) return null;
  const sections = visibleCatalogSections(me.permissions);
  if (sections.length === 0) return <NoAccessPage />;

  return (
    <div className="flex flex-col gap-4">
      <SectionTabs
        label={t('nav.catalogSections')}
        links={sections.map((section) => ({ to: section.path, label: t(section.label) }))}
      />
      <Outlet />
    </div>
  );
}
