import { FormEvent, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { api, AuditPage, queryString, UserOption } from '../../api/client';
import { useAuth } from '../../app/AuthContext';
import { AuditTimeline } from './AuditTimeline';
import { EmptyState, ErrorState, Field, PageHeader, Pagination } from '../../components/ui';

export function SecurityAuditPage() {
  const { session } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const query = Object.fromEntries(searchParams.entries());
  const [filters, setFilters] = useState(query);
  const auditQuery = useQuery({
    queryKey: ['security-audit', searchParams.toString()],
    queryFn: () => api<AuditPage>(`/admin/security-audit${queryString(query)}`),
    enabled: session?.user.platformRole === 'admin',
  });
  const usersQuery = useQuery({
    queryKey: ['user-options'],
    queryFn: () => api<UserOption[]>('/users/options'),
    enabled: session?.user.platformRole === 'admin',
  });
  if (session?.user.platformRole !== 'admin')
    return <EmptyState title="无权限" description="权限拒绝等安全审计仅向平台管理员开放。" />;
  const update = (values: Record<string, unknown>) =>
    setSearchParams(queryString({ ...Object.fromEntries(searchParams.entries()), ...values }));
  return (
    <>
      <PageHeader
        title="安全审计"
        description="记录受控写操作的权限拒绝结果，不与版本业务变更混合展示。"
      />
      <form
        className="card filters"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          update({ ...filters, page: 1 });
        }}
      >
        <Field label="操作者">
          <select
            value={filters.actorId || ''}
            onChange={(e) => setFilters({ ...filters, actorId: e.target.value })}
          >
            <option value="">全部操作者</option>
            {usersQuery.data?.map((user) => (
              <option key={user.id} value={user.id}>
                {user.displayName}
              </option>
            ))}
          </select>
        </Field>
        <Field label="对象类型">
          <select
            value={filters.objectType || ''}
            onChange={(e) => setFilters({ ...filters, objectType: e.target.value })}
          >
            <option value="">全部对象</option>
            <option value="application">应用</option>
            <option value="application_member">应用成员</option>
            <option value="version">版本</option>
            <option value="external_link">外部链接</option>
            <option value="user">内部账户</option>
          </select>
        </Field>
        <Field label="开始日期">
          <input
            type="date"
            value={filters.from || ''}
            onChange={(e) => setFilters({ ...filters, from: e.target.value })}
          />
        </Field>
        <Field label="结束日期（不含）">
          <input
            type="date"
            value={filters.to || ''}
            onChange={(e) => setFilters({ ...filters, to: e.target.value })}
          />
        </Field>
        <div className="filter-actions">
          <button className="button primary">查询</button>
          <button
            type="button"
            className="button secondary"
            onClick={() => {
              setFilters({});
              setSearchParams({});
            }}
          >
            重置
          </button>
        </div>
      </form>
      <section className="card">
        {auditQuery.error ? (
          <ErrorState error={auditQuery.error} retry={() => auditQuery.refetch()} />
        ) : (
          <AuditTimeline events={auditQuery.data?.items} loading={auditQuery.isLoading} />
        )}
        {auditQuery.data && (
          <Pagination
            page={auditQuery.data.page}
            pageSize={auditQuery.data.pageSize}
            total={auditQuery.data.total}
            onChange={(page) => update({ page })}
          />
        )}
      </section>
    </>
  );
}
