import { FormEvent, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { Page, UserSummary } from '@version-platform/contracts';
import { api, ApiError, queryString } from '../../api/client';
import { useAuth } from '../../app/AuthContext';
import {
  EmptyState,
  ErrorState,
  Field,
  FormError,
  Loading,
  Modal,
  PageHeader,
  Pagination,
} from '../../components/ui';

type UserForm = {
  username: string;
  displayName: string;
  password: string;
  platformRole: 'member' | 'admin';
  status: 'active' | 'disabled';
};

export function UsersPage() {
  const { session } = useAuth();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const query = Object.fromEntries(searchParams.entries());
  const [keyword, setKeyword] = useState(query.keyword || '');
  const [editing, setEditing] = useState<UserSummary | 'new' | null>(null);
  const [resetting, setResetting] = useState<UserSummary | null>(null);
  const [form, setForm] = useState<UserForm>({
    username: '',
    displayName: '',
    password: '',
    platformRole: 'member',
    status: 'active',
  });
  const [error, setError] = useState<unknown>();
  const usersQuery = useQuery({
    queryKey: ['users', searchParams.toString()],
    queryFn: () => api<Page<UserSummary>>(`/users${queryString(query)}`),
    enabled: session?.user.platformRole === 'admin',
  });
  const mutation = useMutation({
    mutationFn: (request: { path: string; method: string; body: unknown }) =>
      api(request.path, { method: request.method, body: request.body }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['users'] });
      await queryClient.invalidateQueries({ queryKey: ['user-options'] });
      setEditing(null);
      setResetting(null);
      setError(undefined);
    },
    onError: setError,
  });
  if (session?.user.platformRole !== 'admin')
    return <EmptyState title="无权限" description="仅平台管理员可以管理内部账户。" />;
  const open = (user: UserSummary | 'new') => {
    setError(undefined);
    setEditing(user);
    setForm(
      user === 'new'
        ? { username: '', displayName: '', password: '', platformRole: 'member', status: 'active' }
        : {
            username: user.username,
            displayName: user.displayName,
            password: '',
            platformRole: user.platformRole,
            status: user.status,
          },
    );
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (editing === 'new')
      mutation.mutate({
        path: '/users',
        method: 'POST',
        body: {
          username: form.username,
          displayName: form.displayName,
          initialPassword: form.password,
          platformRole: form.platformRole,
        },
      });
    else if (editing)
      mutation.mutate({
        path: `/users/${editing.id}`,
        method: 'PATCH',
        body: {
          displayName: form.displayName,
          platformRole: form.platformRole,
          status: form.status,
          lockVersion: editing.lockVersion,
        },
      });
  };
  const update = (values: Record<string, unknown>) =>
    setSearchParams(queryString({ ...Object.fromEntries(searchParams.entries()), ...values }));
  return (
    <>
      <PageHeader
        title="内部账户"
        description="账户由管理员开通、重置和停用；停用不会删除其历史操作记录。"
        actions={
          <button className="button primary" onClick={() => open('new')}>
            ＋ 开通账户
          </button>
        }
      />
      <form
        className="card filters"
        onSubmit={(event) => {
          event.preventDefault();
          update({ keyword, page: 1 });
        }}
      >
        <Field label="搜索账户">
          <input
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder="用户名或姓名"
          />
        </Field>
        <div className="filter-actions">
          <button className="button primary">查询</button>
          <button
            type="button"
            className="button secondary"
            onClick={() => {
              setKeyword('');
              setSearchParams({});
            }}
          >
            重置
          </button>
        </div>
      </form>
      <section className="card">
        {usersQuery.isLoading ? (
          <Loading />
        ) : usersQuery.error ? (
          <ErrorState error={usersQuery.error} retry={() => usersQuery.refetch()} />
        ) : !usersQuery.data?.items.length ? (
          <EmptyState title="暂无匹配账户" description="调整关键词或开通新的内部账户。" />
        ) : (
          <>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>姓名</th>
                    <th>用户名</th>
                    <th>平台角色</th>
                    <th>状态</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {usersQuery.data.items.map((user) => (
                    <tr key={user.id}>
                      <td className="cell-title">{user.displayName}</td>
                      <td>
                        <code>{user.username}</code>
                      </td>
                      <td>{user.platformRole === 'admin' ? '平台管理员' : '普通成员'}</td>
                      <td>
                        <span
                          className={`badge ${user.status === 'active' ? 'active' : 'status-deprecated'}`}
                        >
                          {user.status === 'active' ? '正常' : '已停用'}
                        </span>
                      </td>
                      <td>
                        <div className="toolbar">
                          <button className="button ghost" onClick={() => open(user)}>
                            编辑
                          </button>
                          <button
                            className="button ghost"
                            onClick={() => {
                              setError(undefined);
                              setForm((current) => ({ ...current, password: '' }));
                              setResetting(user);
                            }}
                          >
                            重置密码
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination
              page={usersQuery.data.page}
              pageSize={usersQuery.data.pageSize}
              total={usersQuery.data.total}
              onChange={(page) => update({ page })}
            />
          </>
        )}
      </section>
      {editing && (
        <Modal
          title={editing === 'new' ? '开通内部账户' : `编辑 ${editing.displayName}`}
          onClose={() => setEditing(null)}
        >
          <form onSubmit={submit}>
            <div className="form-grid">
              <Field label="用户名" required>
                <input
                  value={form.username}
                  onChange={(e) => setForm({ ...form, username: e.target.value })}
                  disabled={editing !== 'new'}
                  required
                  maxLength={64}
                />
              </Field>
              <Field label="姓名" required>
                <input
                  value={form.displayName}
                  onChange={(e) => setForm({ ...form, displayName: e.target.value })}
                  required
                  maxLength={120}
                />
              </Field>
              {editing === 'new' && (
                <div className="span-2">
                  <Field label="初始密码" required>
                    <input
                      type="password"
                      value={form.password}
                      onChange={(e) => setForm({ ...form, password: e.target.value })}
                      required
                      minLength={12}
                      maxLength={128}
                      autoComplete="new-password"
                    />
                  </Field>
                </div>
              )}
              <Field label="平台角色">
                <select
                  value={form.platformRole}
                  onChange={(e) =>
                    setForm({ ...form, platformRole: e.target.value as 'member' | 'admin' })
                  }
                >
                  <option value="member">普通成员</option>
                  <option value="admin">平台管理员</option>
                </select>
              </Field>
              {editing !== 'new' && (
                <Field label="账户状态">
                  <select
                    value={form.status}
                    onChange={(e) =>
                      setForm({ ...form, status: e.target.value as 'active' | 'disabled' })
                    }
                  >
                    <option value="active">正常</option>
                    <option value="disabled">停用（撤销全部会话）</option>
                  </select>
                </Field>
              )}
            </div>
            <FormError error={error} />
            <div className="form-actions">
              <button type="button" className="button secondary" onClick={() => setEditing(null)}>
                取消
              </button>
              <button className="button primary" disabled={mutation.isPending}>
                保存
              </button>
            </div>
          </form>
        </Modal>
      )}
      {resetting && (
        <Modal title={`重置 ${resetting.displayName} 的密码`} onClose={() => setResetting(null)}>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              mutation.mutate({
                path: `/users/${resetting.id}/password`,
                method: 'PUT',
                body: { newPassword: form.password },
              });
            }}
          >
            <Field label="新密码" required>
              <input
                type="password"
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                required
                minLength={12}
                maxLength={128}
                autoComplete="new-password"
              />
            </Field>
            <p className="muted">
              保存后，该用户的其他登录会话会被撤销。密码不会写入审计或再次显示。
            </p>
            <FormError error={error} />
            <div className="form-actions">
              <button type="button" className="button secondary" onClick={() => setResetting(null)}>
                取消
              </button>
              <button className="button primary" disabled={mutation.isPending}>
                确认重置
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
