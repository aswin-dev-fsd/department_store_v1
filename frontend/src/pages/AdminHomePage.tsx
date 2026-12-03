import { Link } from 'react-router-dom';
import { visibleSections } from '../admin/sections';
import { useMe } from '../auth/queries';
import { PageHeader } from '../components/page';
import { t } from '../i18n/t';

/** The Admin's landing page: a card for each section they may open. */
export function AdminHomePage() {
  const me = useMe().data;
  if (!me) return null;

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={t('adminHome.title')} intro={t('adminHome.intro')} />
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {visibleSections(me.permissions).map((section) => (
          <li key={section.slug}>
            <Link
              to={section.path}
              className="block h-full rounded-lg border border-slate-200 bg-white p-4 hover:border-blue-300 hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
            >
              <h2 className="text-lg font-semibold text-blue-900">{t(section.label)}</h2>
              <p className="mt-1 text-sm text-slate-700">{t(section.blurb)}</p>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
