import type { Permission } from '@ds/shared';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { errorMessage } from '../api/errors';
import { useLogout } from '../auth/mutations';
import { useMe } from '../auth/queries';
import type { MessageKey } from '../i18n/en';
import { t } from '../i18n/t';
import { CartIcon } from './icons';
import { ErrorAlert } from './ui';

interface NavItem {
  to: string;
  label: MessageKey;
  permission: Permission;
}

// Which links a person sees follows their permissions, never their role name
const NAV_ITEMS: readonly NavItem[] = [
  { to: '/admin', label: 'nav.admin', permission: 'admin:branches' },
  { to: '/billing', label: 'nav.billing', permission: 'bill:create' },
  { to: '/bills', label: 'nav.bills', permission: 'bill:read' },
  { to: '/purchases', label: 'nav.purchases', permission: 'purchase:write' },
  { to: '/catalog', label: 'nav.catalog', permission: 'item:write' },
  { to: '/stock', label: 'nav.stock', permission: 'stock:read' },
  { to: '/reports', label: 'nav.reports', permission: 'report:own-day-summary' },
  { to: '/reports/all', label: 'nav.reports', permission: 'report:all' },
];

const linkStyle =
  'rounded-sm underline underline-offset-3 hover:text-navy-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';

/**
 * The navy top bar (who, where, log out) with the main menu as tabs, around every logged-in
 * screen. Below 1280px the tabs take a row of their own.
 */
export function AppShell() {
  const me = useMe().data;
  const logout = useLogout();
  // Every screen uses the full width under a slim one-line header; the counter also fills exactly
  // one window on a large screen (no page scroll), while other screens scroll as a page. Short
  // forms keep a narrow centred column themselves (NarrowPage).
  const counter = useLocation().pathname === '/billing';
  if (!me) return null;

  // While a password change or branch choice is due, the only way out is to do it (or log out)
  const setupPending = me.user.mustChangePassword || me.needsBranchSelection;
  const links = setupPending
    ? []
    : NAV_ITEMS.filter((item) => me.permissions.includes(item.permission));
  const branch = me.branches.find((candidate) => candidate.id === me.activeBranchId);

  return (
    <div
      className={`min-h-screen text-slate-900 ${counter ? 'bg-counter lg:flex lg:h-screen lg:flex-col' : 'bg-slate-50'}`}
    >
      <header className="shrink-0 bg-navy font-counter text-white print:hidden">
        <div className="flex min-h-13.5 flex-wrap items-end gap-x-7 px-5 max-xl:gap-x-5">
          <span className="flex items-center gap-2.5 self-center text-xl font-semibold whitespace-nowrap max-xl:py-2">
            <CartIcon className="size-7" />
            {t('app.name')}
          </span>
          {links.length > 0 && (
            <nav
              aria-label={t('nav.main')}
              className="flex gap-0.5 max-xl:order-last max-xl:basis-full max-xl:overflow-x-auto max-xl:[scrollbar-width:none]"
            >
              {links.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  // The open screen's tab takes the colour of the page below, so the two join up
                  className={({ isActive }) =>
                    `rounded-t-md px-3.5 pt-2.5 pb-2 whitespace-nowrap focus-visible:outline-3 focus-visible:-outline-offset-3 ${
                      isActive
                        ? `font-semibold text-navy focus-visible:outline-blue-700 ${counter ? 'bg-counter' : 'bg-slate-50'}`
                        : 'text-slate-200 hover:bg-navy-light hover:text-white focus-visible:outline-white'
                    }`
                  }
                >
                  {t(item.label)}
                </NavLink>
              ))}
            </nav>
          )}
          <div className="ml-auto flex flex-wrap items-center gap-x-5 gap-y-1 self-center py-1 text-sm leading-tight">
            <span title={me.user.fullName}>
              <span className="block max-w-48 truncate">{me.user.fullName}</span>
              <span className="text-[0.8125rem] text-navy-soft">{t(`role.${me.user.role}`)}</span>
            </span>
            {branch && (
              <span title={branch.name}>
                <span className="block max-w-40 truncate">
                  {branch.code} {branch.name}
                </span>
                {!setupPending && me.branches.length > 1 ? (
                  <Link to="/select-branch" className={`${linkStyle} text-[0.8125rem]`}>
                    {t('shell.changeBranch')}
                  </Link>
                ) : (
                  <span className="text-[0.8125rem] text-navy-soft">{t('shell.branch')}</span>
                )}
              </span>
            )}
            {!me.user.mustChangePassword && (
              <Link to="/change-password" className={linkStyle}>
                {t('shell.changePassword')}
              </Link>
            )}
            <button
              type="button"
              disabled={logout.isPending}
              onClick={() => logout.mutate()}
              className="h-9 rounded-md border border-navy-soft/50 px-3.5 hover:bg-navy-light focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:cursor-not-allowed disabled:opacity-70"
            >
              {logout.isPending ? t('shell.loggingOut') : t('shell.logout')}
            </button>
          </div>
        </div>
        {logout.isError && (
          <div className="px-5 pb-2">
            <ErrorAlert>{errorMessage(logout.error)}</ErrorAlert>
          </div>
        )}
      </header>
      <main className={counter ? 'lg:min-h-0 lg:flex-1' : 'px-4 py-4'}>
        <Outlet />
      </main>
    </div>
  );
}
