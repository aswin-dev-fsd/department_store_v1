import { updateUserSchema, type UserSummary } from '@ds/shared';
import { useState, type FormEvent } from 'react';
import { useResetPassword, useUpdateUser } from '../../admin/mutations';
import { ConfirmBar } from '../../components/ConfirmBar';
import { PanelRow, rowButton, td, tr } from '../../components/page';
import { StatusBadge } from '../../components/StatusBadge';
import { Button, ErrorAlert, TextField } from '../../components/ui';
import { describeFailure, validateForm, type FieldErrors } from '../../forms/fieldErrors';
import { t } from '../../i18n/t';
import { UserBranchesPanel } from './UserBranchesPanel';

type Panel = 'name' | 'branches' | 'reset' | 'deactivate';

/** Change a user's full name. (Username and role are fixed once an account exists.) */
function UserNameForm({ user, onClose }: { user: UserSummary; onClose: () => void }) {
  const update = useUpdateUser();
  const [fullName, setFullName] = useState(user.fullName);
  const [errors, setErrors] = useState<FieldErrors>({});

  function submit(event: FormEvent) {
    event.preventDefault();
    // Inputs stay focusable while sending, so Enter could submit twice
    if (update.isPending) return;
    const result = validateForm(updateUserSchema, { fullName });
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    update.mutate({ id: user.id, changes: result.data }, { onSuccess: onClose });
  }

  const failure = describeFailure(update.error);
  const fieldErrors = { ...failure.fields, ...errors };

  return (
    <form onSubmit={submit} noValidate className="flex max-w-xl flex-col gap-3">
      {failure.message && <ErrorAlert>{failure.message}</ErrorAlert>}
      <TextField
        label={t('users.fullName')}
        name="fullName"
        autoComplete="off"
        autoFocus
        value={fullName}
        error={fieldErrors.fullName}
        readOnly={update.isPending}
        onChange={(event) => setFullName(event.target.value)}
      />
      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={update.isPending} aria-busy={update.isPending}>
          {update.isPending ? t('common.saving') : t('common.save')}
        </Button>
        <Button variant="secondary" onClick={onClose}>
          {t('common.cancel')}
        </Button>
      </div>
    </form>
  );
}

interface UserCardProps {
  user: UserSummary;
  /** The logged-in Admin's own account: it cannot be deactivated or reset here. */
  isSelf: boolean;
  /** Hands a one-time temporary password to the page, which shows it until dismissed. */
  onSecret: (title: string, password: string) => void;
}

const COLUMNS = 5;

/**
 * One user as a table row: name and username, role, branches, status, and the actions on them;
 * each action opens in a full-width row beneath.
 */
export function UserCard({ user, isSelf, onSecret }: UserCardProps) {
  const [panel, setPanel] = useState<Panel | null>(null);
  const status = useUpdateUser();
  const passwordReset = useResetPassword();
  const failure = describeFailure(status.error ?? passwordReset.error);

  /** Open one panel (or close them all), forgetting the last attempt's error. */
  function open(next: Panel | null) {
    status.reset();
    passwordReset.reset();
    setPanel(next);
  }

  function setActive(isActive: boolean) {
    status.mutate({ id: user.id, changes: { isActive } }, { onSuccess: () => setPanel(null) });
  }

  function resetPassword() {
    passwordReset.mutate(user.id, {
      onSuccess: (reset) => {
        setPanel(null);
        onSecret(
          t('tempPassword.resetTitle', { username: user.username }),
          reset.temporaryPassword,
        );
      },
    });
  }

  const branchNames = user.branches
    .map((branch) =>
      branch.isActive ? branch.code : t('users.branchInactive', { code: branch.code }),
    )
    .join(', ');

  return (
    <>
      <tr className={tr}>
        <td className={td}>
          <p className="leading-snug font-medium">{user.fullName}</p>
          <p className="font-mono text-xs text-slate-600">{user.username}</p>
        </td>
        <td className={td}>{t(`role.${user.role}`)}</td>
        <td className={td}>
          {user.role !== 'cashier' ? (
            '—'
          ) : user.branches.length > 0 ? (
            branchNames
          ) : (
            <StatusBadge tone="amber">{t('badge.noBranch')}</StatusBadge>
          )}
        </td>
        <td className={td}>
          <span className="flex flex-wrap gap-2">
            {isSelf && <StatusBadge tone="grey">{t('badge.you')}</StatusBadge>}
            <StatusBadge tone={user.isActive ? 'green' : 'grey'}>
              {user.isActive ? t('badge.active') : t('badge.inactive')}
            </StatusBadge>
            {user.mustChangePassword && (
              <StatusBadge tone="amber">{t('badge.mustChangePassword')}</StatusBadge>
            )}
          </span>
        </td>
        <td className={`${td} text-right`}>
          <span className="inline-flex flex-wrap justify-end gap-2">
            <button
              type="button"
              className={rowButton}
              aria-label={t('users.editNamed', { name: user.fullName })}
              onClick={() => open(panel === 'name' ? null : 'name')}
            >
              {t('users.edit')}
            </button>
            {user.role === 'cashier' && (
              <button
                type="button"
                className={rowButton}
                aria-label={t('users.branchesNamed', { name: user.fullName })}
                onClick={() => open(panel === 'branches' ? null : 'branches')}
              >
                {t('users.branches')}
              </button>
            )}
            {!isSelf && (
              <button
                type="button"
                className={rowButton}
                aria-label={t('users.resetNamed', { name: user.fullName })}
                onClick={() => open('reset')}
              >
                {t('users.reset')}
              </button>
            )}
            {!isSelf &&
              (user.isActive ? (
                <button
                  type="button"
                  className={rowButton}
                  aria-label={t('users.deactivateNamed', { name: user.fullName })}
                  onClick={() => open('deactivate')}
                >
                  {t('users.deactivate')}
                </button>
              ) : (
                <button
                  type="button"
                  className={rowButton}
                  aria-label={t('users.reactivateNamed', { name: user.fullName })}
                  disabled={status.isPending}
                  onClick={() => setActive(true)}
                >
                  {t('users.reactivate')}
                </button>
              ))}
          </span>
        </td>
      </tr>

      {failure.message && panel !== 'reset' && panel !== 'deactivate' && (
        <PanelRow columns={COLUMNS}>
          <ErrorAlert>{failure.message}</ErrorAlert>
        </PanelRow>
      )}
      {panel === 'name' && (
        <PanelRow columns={COLUMNS}>
          <UserNameForm user={user} onClose={() => open(null)} />
        </PanelRow>
      )}
      {panel === 'branches' && (
        <PanelRow columns={COLUMNS}>
          <UserBranchesPanel user={user} onClose={() => open(null)} />
        </PanelRow>
      )}
      {panel === 'reset' && (
        <PanelRow columns={COLUMNS}>
          <ConfirmBar
            message={t('users.resetConfirm', { name: user.fullName })}
            confirmLabel={t('users.resetYes')}
            busy={passwordReset.isPending}
            error={failure.message}
            onConfirm={resetPassword}
            onCancel={() => open(null)}
          />
        </PanelRow>
      )}
      {panel === 'deactivate' && (
        <PanelRow columns={COLUMNS}>
          <ConfirmBar
            message={t('users.deactivateConfirm', { name: user.fullName })}
            confirmLabel={t('users.deactivateYes')}
            busy={status.isPending}
            error={failure.message}
            onConfirm={() => setActive(false)}
            onCancel={() => open(null)}
          />
        </PanelRow>
      )}
    </>
  );
}
