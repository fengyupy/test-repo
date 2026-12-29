import { FormEvent, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import {
  ApplicationSummary,
  Page,
  VersionItem,
  VERSION_STATUSES,
  VERSION_STATUS_LABELS,
} from '@version-platform/contracts';
import { api, queryString, UserOption } from '../../api/client';
import { useAuth } from '../../app/AuthContext';
import {
  EmptyState,
  ErrorState,
  Field,
  Loading,
  PageHeader,
  Pagination,
  StatusBadge,
} from '../../components/ui';

export function VersionsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const { session } = useAuth();
  const query = Object.fromEntries(searchParams.entries());
  const [keyword, setKeyword] = useState(query.keyword || '');
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['versions', searchParams.toString()],
    queryFn: () => api<Page<VersionItem>>(`/versions${queryString(query)}`),
  });
  const applicationsQuery = useQuery({
    queryKey: ['applications', 'options'],
    queryFn: () => api<Page<ApplicationSummary>>('/applications?archived=all&pageSize=100'),
  });
  const usersQuery = useQuery({
    queryKey: ['user-options'],
    queryFn: () => api<UserOption[]>('/users/options'),
  });
  const update = (values: Record<string, unknown>) => {
    const next = { ...Object.fromEntries(searchParams.entries()), ...values };
    for (const key of Object.keys(next))
      if (next[key] === '' || next[key] === null || next[key] === undefined) delete next[key];
    setSearchParams(queryString(next));
  };
  const canCreate =
    session?.user.platformRole === 'admin' ||
    applicationsQuery.data?.items.some(
      (app) => !app.archivedAt && ['owner', 'maintainer'].includes(app.currentRole || ''),
    );
  return (
    <>
      <PageHeader
        title="版本记录"
        description="跨已授权应用查询版本台账，状态由团队手工维护。"
        actions={
          canCreate && (
            <Link className="button primary" to="/versions/new">
              ＋ 新建版本
            </Link>
          )
        }
      />
      <form
        className="card filters"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          update({ keyword, page: 1 });
        }}
      >
        <Field label="关键词">
          <input
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder="版本号或变更说明"
          />
        </Field>
        <Field label="所属应用">
          <select
            value={query.applicationId || ''}
            onChange={(e) => update({ applicationId: e.target.value, page: 1 })}
          >
            <option value="">全部可访问应用</option>
            {applicationsQuery.data?.items.map((app) => (
              <option key={app.id} value={app.id}>
                {app.name}
                {app.archivedAt ? '（已归档）' : ''}
              </option>
            ))}
          </select>
        </Field>
        <Field label="版本状态">
          <select
            value={query.status || ''}
            onChange={(e) => update({ status: e.target.value, page: 1 })}
          >
            <option value="">全部状态</option>
            {VERSION_STATUSES.map((status) => (
              <option key={status} value={status}>
                {VERSION_STATUS_LABELS[status]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="版本负责人">
          <select
            value={query.ownerId || ''}
            onChange={(e) => update({ ownerId: e.target.value, page: 1 })}
          >
            <option value="">全部负责人</option>
            {usersQuery.data?.map((user) => (
              <option key={user.id} value={user.id}>
                {user.displayName}
              </option>
            ))}
          </select>
        </Field>
        <Field label="实际发布日期从">
          <input
            type="date"
            value={query.actualReleasedFrom || ''}
            onChange={(e) => update({ actualReleasedFrom: e.target.value, page: 1 })}
          />
        </Field>
        <Field label="实际发布日期至">
          <input
            type="date"
            value={query.actualReleasedTo || ''}
            onChange={(e) => update({ actualReleasedTo: e.target.value, page: 1 })}
          />
        </Field>
        <Field label="排序">
          <select
            value={`${query.sortBy || 'updatedAt'}:${query.sortOrder || 'desc'}`}
            onChange={(e) => {
              const [sortBy, sortOrder] = e.target.value.split(':');
              update({ sortBy, sortOrder, page: 1 });
            }}
          >
            <option value="updatedAt:desc">最近更新</option>
            <option value="updatedAt:asc">最早更新</option>
            <option value="plannedReleaseDate:asc">计划日期升序</option>
            <option value="plannedReleaseDate:desc">计划日期降序</option>
            <option value="actualReleaseDate:asc">实际日期升序</option>
            <option value="actualReleaseDate:desc">实际日期降序</option>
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
            清空筛选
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
            title="没有匹配的版本"
            description="当前筛选条件下没有记录，可清空筛选后重新查询。"
            action={
              <button
                className="button secondary"
                onClick={() => {
                  setKeyword('');
                  setSearchParams({});
                }}
              >
                清空筛选
              </button>
            }
          />
        ) : (
          <>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>版本</th>
                    <th>所属应用</th>
                    <th>状态</th>
                    <th>负责人</th>
                    <th>计划发布日期</th>
                    <th>实际发布日期</th>
                    <th>更新时间</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((version) => (
                    <tr key={version.id}>
                      <td>
                        <Link
                          className="cell-title"
                          to={`/versions/${version.id}`}
                          state={{ from: `${location.pathname}${location.search}` }}
                        >
                          {version.versionNumber}
                        </Link>
                        <span className="cell-subtitle version-summary">
                          {version.changeSummary}
                        </span>
                      </td>
                      <td>
                        {version.applicationName}
                        <span className="cell-subtitle">{version.applicationKey}</span>
                      </td>
                      <td>
                        <StatusBadge status={version.status} />
                      </td>
                      <td>{version.owner.displayName}</td>
                      <td>{version.plannedReleaseDate || '—'}</td>
                      <td>{version.actualReleaseDate || '—'}</td>
                      <td>{new Date(version.updatedAt).toLocaleString('zh-CN')}</td>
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
    </>
  );
}
