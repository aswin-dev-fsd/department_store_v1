import type { ReactNode } from 'react';
import { NavLink } from 'react-router-dom';

// The page building blocks every screen shares, in the billing screen's look (2026-11-29
// redesign): a compact title row, compact section tabs, dense tables, large headline figures,
// one-row filters, and a narrow centred column for short forms. Looks only: no behaviour.

/**
 * The compact title row: the page title on the left with an optional badge and one short muted
 * line, the page's main buttons on the right.
 */
export function PageHeader({
  title,
  intro,
  badge,
  actions,
}: {
  title: ReactNode;
  intro?: ReactNode;
  badge?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
        <h1 className="text-xl font-semibold">{title}</h1>
        {badge}
        {intro && (
          <p className="text-sm text-slate-600 print:text-base print:text-black">{intro}</p>
        )}
      </div>
      {actions && (
        <div className="ml-auto flex flex-wrap items-center gap-2 print:hidden">{actions}</div>
      )}
    </header>
  );
}

export interface SectionLink {
  to: string;
  label: string;
  /** Match the address exactly (the section's own home), not its sub-pages too. */
  end?: boolean;
}

/** A compact row of tabs to the sections of an area (Admin, Catalog, Reports). */
export function SectionTabs({ label, links }: { label: string; links: readonly SectionLink[] }) {
  return (
    <nav aria-label={label} className="border-b border-slate-200 print:hidden">
      <ul className="-mb-px flex flex-wrap gap-1">
        {links.map((link) => (
          <li key={link.to}>
            <NavLink
              to={link.to}
              end={link.end}
              className={({ isActive }) =>
                `inline-flex h-10 items-center border-b-2 px-3 text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 ${
                  isActive
                    ? 'border-blue-700 font-semibold text-blue-800'
                    : 'border-transparent text-slate-700 hover:border-slate-300 hover:text-slate-900'
                }`
              }
            >
              {link.label}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** The frame of a dense table: white, bordered; scrolls sideways only on a narrow screen. */
export const tableFrame =
  'overflow-x-auto rounded-lg border border-slate-200 bg-white lg:overflow-x-visible';
/** The table itself. */
export const tableBase = 'w-full text-left text-sm';
/** The column heads: grey and sticky, so they stay in view while the page scrolls. */
export const tableHead = 'sticky top-0 z-[1] bg-slate-100 text-slate-700';
/** A head cell; add `numeric` for amounts and counts. */
export const th = 'px-3 py-2 font-medium whitespace-nowrap';
/** A body cell; add `numeric` for amounts and counts. */
export const td = 'px-3 py-1.5 align-middle';
/** A body row. */
export const tr = 'border-b border-slate-100 last:border-b-0 hover:bg-slate-50';
/** Right-aligned digits that line up down the column. */
export const numeric = 'text-right tabular-nums whitespace-nowrap';

/** A small button for a table row's actions (Edit, Deactivate…), lighter than a page button. */
export const rowButton =
  'inline-flex h-9 items-center justify-center rounded-md border border-slate-300 bg-white px-3 text-sm font-medium text-slate-900 hover:bg-slate-100 disabled:cursor-not-allowed disabled:text-slate-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700';

/**
 * A full-width row under a table row, for what opens from it (an edit form, a confirmation, a
 * history): the row's own content keeps its place in the table.
 */
export function PanelRow({ columns, children }: { columns: number; children: ReactNode }) {
  return (
    <tr className="border-b border-slate-200 bg-slate-50">
      <td colSpan={columns} className="px-3 py-3">
        {children}
      </td>
    </tr>
  );
}

/** A white panel holding one table, for the common case. */
export function TableFrame({ children }: { children: ReactNode }) {
  return <div className={tableFrame}>{children}</div>;
}

/** A headline figure like the billing total: a small label, a large number, an optional line. */
export function Figure({
  label,
  value,
  detail,
  size = 'large',
}: {
  label: ReactNode;
  value: ReactNode;
  detail?: ReactNode;
  /** `large` for the page's main figure, `medium` for the ones beside it. */
  size?: 'large' | 'medium';
}) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4">
      <p className="text-sm text-slate-600">{label}</p>
      <p
        className={`leading-tight font-semibold tabular-nums ${size === 'large' ? 'text-4xl' : 'text-2xl'}`}
      >
        {value}
      </p>
      {detail && <p className="mt-1 text-sm text-slate-600">{detail}</p>}
    </div>
  );
}

/** Search and filters in one compact row (wrapping on a narrow screen). */
export function FilterRow({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end gap-3 rounded-lg border border-slate-200 bg-white p-3 print:hidden">
      {children}
    </div>
  );
}

/** A short form's page (login, password, settings): a narrow centred column. */
export function NarrowPage({ children }: { children: ReactNode }) {
  return <div className="mx-auto flex w-full max-w-xl flex-col gap-4">{children}</div>;
}
