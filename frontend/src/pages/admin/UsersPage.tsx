import { useRef, useState } from 'react';
import { useUsers } from '../../admin/queries';
import { useMe } from '../../auth/queries';
import { PageHeader, tableBase, TableFrame, tableHead, th } from '../../components/page';
import { Pager } from '../../components/Pager';
import { QueryProblem } from '../../components/QueryProblem';
import { TemporaryPassword } from '../../components/TemporaryPassword';
import { Button } from '../../components/ui';
import { t } from '../../i18n/t';
import { UserCard } from './UserCard';
import { UserCreateForm } from './UserCreateForm';

/** A one-time temporary password on screen, until the Admin presses Done. */
interface Secret {
  id: number;
  title: string;
  password: string;
}

/** Admin → Users: list, add, edit, branch mapping, reset password, deactivate and reactivate. */
export function UsersPage() {
  const me = useMe().data;
  const [offset, setOffset] = useState(0);
  const [creating, setCreating] = useState(false);
  // A list, so a second password can never replace one the Admin has not copied yet
  const [secrets, setSecrets] = useState<Secret[]>([]);
  const nextSecretId = useRef(0);
  const users = useUsers(offset);

  function showSecret(title: string, password: string) {
    const id = nextSecretId.current++;
    setSecrets((current) => [...current, { id, title, password }]);
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={t('users.title')}
        intro={t('users.intro')}
        actions={
          <Button disabled={creating} onClick={() => setCreating(true)}>
            {t('users.new')}
          </Button>
        }
      />

      {secrets.map((secret) => (
        <TemporaryPassword
          key={secret.id}
          title={secret.title}
          password={secret.password}
          onDone={() => setSecrets((current) => current.filter((other) => other.id !== secret.id))}
        />
      ))}

      {creating && (
        <UserCreateForm
          onCancel={() => setCreating(false)}
          onCreated={(created) => {
            setCreating(false);
            showSecret(
              t('tempPassword.createdTitle', { username: created.user.username }),
              created.temporaryPassword,
            );
          }}
        />
      )}

      {users.isPending ? (
        <p role="status">{t('common.loading')}</p>
      ) : users.isError && !users.data ? (
        <QueryProblem error={users.error} onRetry={() => void users.refetch()} />
      ) : (
        <>
          {users.data.items.length === 0 ? (
            <p className="text-slate-700">{t('users.empty')}</p>
          ) : (
            <TableFrame>
              <table className={tableBase}>
                <caption className="sr-only">{t('users.title')}</caption>
                <thead className={tableHead}>
                  <tr>
                    <th scope="col" className={th}>
                      {t('users.col.name')}
                    </th>
                    <th scope="col" className={th}>
                      {t('users.col.role')}
                    </th>
                    <th scope="col" className={th}>
                      {t('users.col.branches')}
                    </th>
                    <th scope="col" className={th}>
                      {t('items.col.status')}
                    </th>
                    <th scope="col" className={th}>
                      <span className="sr-only">{t('billing.col.actions')}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {users.data.items.map((user) => (
                    <UserCard
                      key={user.id}
                      user={user}
                      isSelf={user.id === me?.user.id}
                      onSecret={showSecret}
                    />
                  ))}
                </tbody>
              </table>
            </TableFrame>
          )}
          <Pager page={users.data} busy={users.isPlaceholderData} onOffsetChange={setOffset} />
        </>
      )}
    </div>
  );
}
