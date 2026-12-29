import { FormEvent, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { ApplicationSummary, Page } from '@version-platform/contracts';
import { api, ApiError, queryString, UserOption } from '../../api/client';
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

function CreateApplicationModal({ onClose }: { onClose: () => void }) {
  const queryClient = useQueryClient();
  const { refresh } = useAuth();
  const { data: users, isLoading } = useQuery({
    queryKey: ['user-options'],
    queryFn: () => api<UserOption[]>('/users/options'),
  });
  const [form, setForm] = useState({
    appKey: '',
    name: '',
    description: '',
    owners: [] as string[],
  });
  const [error, setError] = useState<unknown>();
  const mutation = useMutation({
    mutationFn: () => api('/applications', { method: 'POST', body: form }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['applications'] });
      await refresh();
      onClose();
    },
    onError: setError,
  });
  const fieldErrors = error instanceof ApiError ? error.body.fieldErrors : undefined;
  return (
    <Modal title="新建应用" onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          mutation.mutate();
        }}
      >
        <div className="form-grid">
          <Field label="应用名称" required error={fieldErrors?.name}>
            <input
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              maxLength={120}
              required
              placeholder="例如：订单服务"
            />
          </Field>
          <Field label="应用标识" required error={fieldErrors?.appKey}>
            <input
              value={form.appKey}
              onChange={(e) => setForm({ ...form, appKey: e.target.value })}
              maxLength={64}
              required
              placeholder="例如：order-service"
            />
          </Field>
          <div className="span-2">
            <Field label="应用负责人" required error={fieldErrors?.owners}>
              <select
                multiple
                size={Math.min(4, Math.max(2, users?.length || 2))}
                value={form.owners}
                onChange={(e) =>
                  setForm({
                    ...form,
                    owners: Array.from(e.target.selectedOptions).map((option) => option.value),
                  })
                }
                required
                disabled={isLoading}
              >
                {users?.map((user) => (
                  <option key={user.id} value={user.id}>
                    {user.displayName}（{user.username}）
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <div className="span-2">
            <Field label="应用描述">
              <textarea
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                maxLength={2000}
                placeholder="说明应用职责和维护团队"
              />
            </Field>
          </div>
        </div>
        <FormError error={error} />
        <div className="form-actions">
          <button type="button" className="button secondary" onClick={onClose}>
            取消
          </button>
          <button className="button primary" disabled={mutation.isPending}>
            {mutation.isPending ? '正在创建…' : '创建应用'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function ApplicationsPage() {
  const { session } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [keyword, setKeyword] = useState(searchParams.get('keyword') || '');
  const [creating, setCreating] = useState(false);
  const query = Object.fromEntries(searchParams.entries());
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['applications', searchParams.toString()],
    queryFn: () =>
      api<Page<ApplicationSummary>>(
        `/applications${queryString({ archived: 'active', ...query })}`,
      ),
  });
  const update = (values: Record<string, unknown>) => {
    const next = { ...Object.fromEntries(searchParams.entries()), ...values };
    setSearchParams(queryString(next));
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    update({ keyword, page: 1 });
  };
  return (
    <>
      <PageHeader
        title="应用台账"
        description="按应用管理团队负责的软件与版本记录。"
        actions={
          session?.user.platformRole === 'admin' && (
            <button className="button primary" onClick={() => setCreating(true)}>
              ＋ 新建应用
            </button>
          )
        }
      />
      <form className="card filters" onSubmit={submit}>
        <Field label="搜索应用">
          <input
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder="应用名称或标识"
          />
        </Field>
        <Field label="归档状态">
          <select
            value={query.archived || 'active'}
            onChange={(e) => update({ archived: e.target.value, page: 1 })}
          >
            <option value="active">使用中</option>
            <option value="archived">已归档</option>
            <option value="all">全部</option>
          </select>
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
        {isLoading ? (
          <Loading />
        ) : error ? (
          <ErrorState error={error} retry={() => refetch()} />
        ) : !data?.items.length ? (
          <EmptyState
            title="暂无应用"
            description={
              session?.user.platformRole === 'admin'
                ? '应用是版本归属与权限管理的边界，请先创建应用。'
                : '你尚未被分配到应用，请联系平台管理员或应用负责人。'
            }
          />
        ) : (
          <>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>应用</th>
                    <th>应用标识</th>
                    <th>负责人</th>
                    <th>版本数</th>
                    <th>状态</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((app) => (
                    <tr key={app.id}>
                      <td>
                        <Link className="cell-title" to={`/applications/${app.id}`}>
                          {app.name}
                        </Link>
                        <span className="cell-subtitle">{app.description || '暂无描述'}</span>
                      </td>
                      <td>
                        <code>{app.appKey}</code>
                      </td>
                      <td>{app.owners.map((owner) => owner.displayName).join('、') || '—'}</td>
                      <td>{app.versionCount}</td>
                      <td>
                        {app.archivedAt ? (
                          <span className="badge archived">已归档</span>
                        ) : (
                          <span className="badge active">使用中</span>
                        )}
                      </td>
                      <td>
                        <Link to={`/applications/${app.id}`}>查看详情 →</Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination
              page={data.page}
              pageSize={data.pageSize}
              total={data.total}
              onChange={(page) => update({ page })}
            />
          </>
        )}
      </section>
      {creating && <CreateApplicationModal onClose={() => setCreating(false)} />}
    </>
  );
}
