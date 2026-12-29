import { FormEvent, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ApplicationRole, APPLICATION_ROLE_LABELS, Page } from '@version-platform/contracts';
import { api, ApiError, ApplicationDetail, AuditPage, Member, UserOption } from '../../api/client';
import { AuditTimeline } from '../audit/AuditTimeline';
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

export function ApplicationDetailPage() {
  const { appId = '' } = useParams();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = searchParams.get('tab') || 'overview';
  const page = Number(searchParams.get('page') || 1);
  const [editing, setEditing] = useState(false);
  const [addingMember, setAddingMember] = useState('');
  const [form, setForm] = useState({ name: '', description: '' });
  const [error, setError] = useState<unknown>();
  const detailQuery = useQuery({
    queryKey: ['application', appId],
    queryFn: () => api<ApplicationDetail>(`/applications/${appId}`),
  });
  const membersQuery = useQuery({
    queryKey: ['members', appId, page],
    queryFn: () => api<Page<Member>>(`/applications/${appId}/members?page=${page}&pageSize=20`),
    enabled: tab === 'members',
  });
  const usersQuery = useQuery({
    queryKey: ['user-options'],
    queryFn: () => api<UserOption[]>('/users/options'),
    enabled: tab === 'members' && Boolean(detailQuery.data?.capabilities.canManageMembers),
  });
  const auditQuery = useQuery({
    queryKey: ['application-audit', appId, page],
    queryFn: () => api<AuditPage>(`/applications/${appId}/audit?page=${page}&pageSize=20`),
    enabled: tab === 'history',
  });
  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['application', appId] });
    await queryClient.invalidateQueries({ queryKey: ['applications'] });
  };
  const mutation = useMutation({
    mutationFn: (request: { path: string; method: string; body?: unknown }) =>
      api(request.path, { method: request.method, body: request.body }),
    onSuccess: async () => {
      await refresh();
      await membersQuery.refetch();
      setEditing(false);
      setAddingMember('');
      setError(undefined);
    },
    onError: setError,
  });
  if (detailQuery.isLoading) return <Loading />;
  if (detailQuery.error)
    return <ErrorState error={detailQuery.error} retry={() => detailQuery.refetch()} />;
  const app = detailQuery.data!;
  const saveApplication = (event: FormEvent) => {
    event.preventDefault();
    mutation.mutate({
      path: `/applications/${appId}`,
      method: 'PATCH',
      body: { ...form, lockVersion: app.lockVersion },
    });
  };
  const archive = () => {
    if (
      window.confirm(
        app.archivedAt
          ? '取消归档后，应用成员将恢复其角色对应的写能力。确认继续？'
          : '归档后应用及其版本将转为只读，历史记录仍会保留。确认归档？',
      )
    ) {
      mutation.mutate({
        path: `/applications/${appId}/${app.archivedAt ? 'unarchive' : 'archive'}`,
        method: 'POST',
        body: { lockVersion: app.lockVersion },
      });
    }
  };
  return (
    <>
      <PageHeader
        title={app.name}
        description={
          <>
            <code>{app.appKey}</code> · {app.versionCount} 个版本
          </>
        }
        actions={
          <>
            <Link className="button secondary" to={`/versions?applicationId=${app.id}`}>
              查看版本
            </Link>
            {app.capabilities.canWriteVersions && (
              <Link className="button primary" to={`/versions/new?applicationId=${app.id}`}>
                ＋ 新建版本
              </Link>
            )}
          </>
        }
      />
      {app.archivedAt && (
        <div className="notice">
          此应用已于 {new Date(app.archivedAt).toLocaleString('zh-CN')}{' '}
          归档，全部版本和成员信息仅供查询。
        </div>
      )}
      {error && (
        <div className="notice">
          <FormError error={error} />
        </div>
      )}
      <div className="tabs">
        <button className={tab === 'overview' ? 'active' : ''} onClick={() => setSearchParams({})}>
          应用资料
        </button>
        <button
          className={tab === 'members' ? 'active' : ''}
          onClick={() => setSearchParams({ tab: 'members' })}
        >
          成员权限
        </button>
        {app.capabilities.canManageMembers && (
          <button
            className={tab === 'history' ? 'active' : ''}
            onClick={() => setSearchParams({ tab: 'history' })}
          >
            修改历史
          </button>
        )}
      </div>
      {tab === 'overview' && (
        <div className="detail-grid">
          <section className="card">
            <div className="card-header">
              <h2>基础资料</h2>
              {app.capabilities.canEditApplication && (
                <button
                  className="button secondary"
                  onClick={() => {
                    setForm({ name: app.name, description: app.description || '' });
                    setEditing(true);
                  }}
                >
                  编辑资料
                </button>
              )}
            </div>
            <div className="card-body">
              <dl className="description-list">
                <dt>应用名称</dt>
                <dd>{app.name}</dd>
                <dt>应用标识</dt>
                <dd>
                  <code>{app.appKey}</code> <span className="muted">（创建后不可修改）</span>
                </dd>
                <dt>负责人</dt>
                <dd>{app.owners.map((owner) => owner.displayName).join('、')}</dd>
                <dt>描述</dt>
                <dd>{app.description || '暂无描述'}</dd>
                <dt>当前状态</dt>
                <dd>{app.archivedAt ? '已归档（只读）' : '使用中'}</dd>
              </dl>
            </div>
          </section>
          <section className="card">
            <div className="card-header">
              <h2>版本与权限</h2>
            </div>
            <div className="card-body section-stack">
              <p className="muted">
                应用负责人可以维护成员和版本；版本维护者只能维护版本及外链；只读成员仅可查询。
              </p>
              <Link to={`/versions?applicationId=${app.id}`}>查看该应用全部版本 →</Link>
              {app.capabilities.canEditApplication && (
                <button
                  className={`button ${app.archivedAt ? 'secondary' : 'danger'}`}
                  onClick={archive}
                  disabled={mutation.isPending}
                >
                  {app.archivedAt ? '取消归档' : '归档应用'}
                </button>
              )}
            </div>
          </section>
        </div>
      )}
      {tab === 'members' && (
        <section className="card">
          <div className="card-header">
            <h2>成员与角色</h2>
            {app.capabilities.canManageMembers && !app.archivedAt && (
              <div className="inline-form">
                <select
                  aria-label="选择新成员"
                  value={addingMember}
                  onChange={(e) => setAddingMember(e.target.value)}
                >
                  <option value="">选择内部账户</option>
                  {usersQuery.data
                    ?.filter(
                      (user) => !membersQuery.data?.items.some((member) => member.id === user.id),
                    )
                    .map((user) => (
                      <option value={user.id} key={user.id}>
                        {user.displayName}（{user.username}）
                      </option>
                    ))}
                </select>
                <button
                  className="button primary"
                  disabled={!addingMember || mutation.isPending}
                  onClick={() =>
                    mutation.mutate({
                      path: `/applications/${appId}/members/${addingMember}`,
                      method: 'PUT',
                      body: { role: 'viewer' },
                    })
                  }
                >
                  添加为只读成员
                </button>
              </div>
            )}
          </div>
          {membersQuery.isLoading ? (
            <Loading />
          ) : membersQuery.error ? (
            <ErrorState error={membersQuery.error} retry={() => membersQuery.refetch()} />
          ) : !membersQuery.data?.items.length ? (
            <EmptyState title="暂无成员" description="添加内部账户并分配应用级角色。" />
          ) : (
            <>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>成员</th>
                      <th>账户状态</th>
                      <th>应用角色</th>
                      <th>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {membersQuery.data.items.map((member) => (
                      <tr key={member.id}>
                        <td>
                          <span className="cell-title">{member.displayName}</span>
                          <span className="cell-subtitle">{member.username}</span>
                        </td>
                        <td>{member.status === 'active' ? '正常' : '已停用'}</td>
                        <td>
                          {app.capabilities.canManageMembers && !app.archivedAt ? (
                            <select
                              aria-label={`${member.displayName}的角色`}
                              value={member.role}
                              onChange={(e) =>
                                mutation.mutate({
                                  path: `/applications/${appId}/members/${member.id}`,
                                  method: 'PUT',
                                  body: {
                                    role: e.target.value as ApplicationRole,
                                    lockVersion: member.lockVersion,
                                  },
                                })
                              }
                            >
                              {Object.entries(APPLICATION_ROLE_LABELS).map(([value, label]) => (
                                <option key={value} value={value}>
                                  {label}
                                </option>
                              ))}
                            </select>
                          ) : (
                            APPLICATION_ROLE_LABELS[member.role]
                          )}
                        </td>
                        <td>
                          {app.capabilities.canManageMembers && !app.archivedAt && (
                            <button
                              className="button ghost"
                              onClick={() => {
                                if (window.confirm(`确认移除 ${member.displayName} 的应用权限？`))
                                  mutation.mutate({
                                    path: `/applications/${appId}/members/${member.id}?lockVersion=${member.lockVersion}`,
                                    method: 'DELETE',
                                    body: '{}',
                                  });
                              }}
                            >
                              移除
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination
                page={page}
                pageSize={20}
                total={membersQuery.data.total}
                onChange={(next) => setSearchParams({ tab: 'members', page: String(next) })}
              />
            </>
          )}
        </section>
      )}
      {tab === 'history' && (
        <section className="card">
          <div className="card-header">
            <h2>应用资料与成员权限历史</h2>
          </div>
          <AuditTimeline events={auditQuery.data?.items} loading={auditQuery.isLoading} />
          {auditQuery.data && (
            <Pagination
              page={page}
              pageSize={20}
              total={auditQuery.data.total}
              onChange={(next) => setSearchParams({ tab: 'history', page: String(next) })}
            />
          )}
        </section>
      )}
      {editing && (
        <Modal title="编辑应用资料" onClose={() => setEditing(false)}>
          <form onSubmit={saveApplication}>
            <Field label="应用名称" required>
              <input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                required
              />
            </Field>
            <br />
            <Field label="应用描述">
              <textarea
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
              />
            </Field>
            <FormError error={error} />
            <div className="form-actions">
              <button type="button" className="button secondary" onClick={() => setEditing(false)}>
                取消
              </button>
              <button className="button primary" disabled={mutation.isPending}>
                保存
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
