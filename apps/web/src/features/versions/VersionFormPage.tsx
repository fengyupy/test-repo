import { FormEvent, useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ApplicationSummary,
  Page,
  VersionInput,
  versionFieldErrors,
  VersionStatus,
} from '@version-platform/contracts';
import { api, ApiError, UserOption, VersionDetail } from '../../api/client';
import { EmptyState, ErrorState, Field, FormError, Loading, PageHeader } from '../../components/ui';

const EMPTY: VersionInput = {
  applicationId: '',
  versionNumber: '',
  ownerId: '',
  status: 'unpublished',
  changeSummary: '',
  plannedReleaseDate: null,
  actualReleaseDate: null,
};

export function VersionFormPage() {
  const { versionId } = useParams();
  const editing = Boolean(versionId);
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const from = (location.state as { from?: string } | null)?.from;
  const [form, setForm] = useState<VersionInput>({
    ...EMPTY,
    applicationId: searchParams.get('applicationId') || '',
  });
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<unknown>();
  const detailQuery = useQuery({
    queryKey: ['version', versionId],
    queryFn: () => api<VersionDetail>(`/versions/${versionId}`),
    enabled: editing,
  });
  const applicationsQuery = useQuery({
    queryKey: ['applications', 'options'],
    queryFn: () => api<Page<ApplicationSummary>>('/applications?archived=all&pageSize=100'),
  });
  const usersQuery = useQuery({
    queryKey: ['user-options'],
    queryFn: () => api<UserOption[]>('/users/options'),
  });
  useEffect(() => {
    const version = detailQuery.data;
    if (version)
      setForm({
        applicationId: version.applicationId,
        versionNumber: version.versionNumber,
        ownerId: version.owner.id,
        status: version.status,
        changeSummary: version.changeSummary,
        plannedReleaseDate: version.plannedReleaseDate,
        actualReleaseDate: version.actualReleaseDate,
      });
  }, [detailQuery.data?.id]);
  const mutation = useMutation({
    mutationFn: () =>
      api<VersionDetail>(editing ? `/versions/${versionId}` : '/versions', {
        method: editing ? 'PATCH' : 'POST',
        body: { ...form, ...(editing ? { lockVersion: detailQuery.data?.lockVersion } : {}) },
      }),
    onSuccess: async (version) => {
      await queryClient.invalidateQueries({ queryKey: ['versions'] });
      await queryClient.invalidateQueries({ queryKey: ['version', version.id] });
      navigate(`/versions/${version.id}`, { state: { from }, replace: true });
    },
    onError: (reason) => {
      setError(reason);
      if (reason instanceof ApiError) setFieldErrors(reason.body.fieldErrors || {});
    },
  });
  if (editing && detailQuery.isLoading) return <Loading />;
  if (editing && detailQuery.error)
    return <ErrorState error={detailQuery.error} retry={() => detailQuery.refetch()} />;
  if (editing && !detailQuery.data?.capabilities.canWrite)
    return (
      <EmptyState
        title="当前版本为只读"
        description="应用已归档或你没有版本维护权限。"
        action={
          <Link className="button secondary" to={`/versions/${versionId}`}>
            返回详情
          </Link>
        }
      />
    );
  const update = <K extends keyof VersionInput>(key: K, value: VersionInput[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    setFieldErrors((current) => ({ ...current, [key]: '' }));
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const errors = versionFieldErrors(form);
    setFieldErrors(errors);
    setError(undefined);
    if (!form.applicationId) errors.applicationId = '请选择所属应用';
    if (Object.keys(errors).length) {
      setFieldErrors(errors);
      return;
    }
    mutation.mutate();
  };
  const cancelTo = editing ? `/versions/${versionId}` : from || '/versions';
  return (
    <>
      <PageHeader
        title={editing ? `编辑版本 ${detailQuery.data?.versionNumber}` : '新建版本'}
        description="版本状态仅用于台账记录，不会触发审批、部署或外部系统同步。"
      />
      <form className="card" onSubmit={submit} noValidate>
        <div className="card-body">
          <div className="form-grid">
            <Field label="所属应用" required error={fieldErrors.applicationId}>
              <select
                value={form.applicationId}
                onChange={(e) => update('applicationId', e.target.value)}
                disabled={editing}
                required
              >
                <option value="">请选择应用</option>
                {applicationsQuery.data?.items.map((app) => (
                  <option key={app.id} value={app.id} disabled={Boolean(app.archivedAt)}>
                    {app.name}
                    {app.archivedAt ? '（已归档）' : ''}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="版本号" required error={fieldErrors.versionNumber}>
              <input
                value={form.versionNumber}
                onChange={(e) => update('versionNumber', e.target.value)}
                maxLength={128}
                required
                placeholder="例如：1.4.0 或 release-2026-01"
              />
            </Field>
            <Field label="版本负责人" required error={fieldErrors.ownerId}>
              <select
                value={form.ownerId}
                onChange={(e) => update('ownerId', e.target.value)}
                required
              >
                <option value="">请选择内部成员</option>
                {usersQuery.data?.map((user) => (
                  <option key={user.id} value={user.id}>
                    {user.displayName}（{user.username}）
                  </option>
                ))}
              </select>
            </Field>
            <Field label="版本状态" required error={fieldErrors.status}>
              <select
                value={form.status}
                onChange={(e) => update('status', e.target.value as VersionStatus)}
              >
                <option value="unpublished">未发布</option>
                <option value="published">已发布</option>
                <option value="deprecated">已废弃</option>
              </select>
            </Field>
            <Field label="计划发布日期" error={fieldErrors.plannedReleaseDate}>
              <input
                type="date"
                value={form.plannedReleaseDate || ''}
                onChange={(e) => update('plannedReleaseDate', e.target.value || null)}
              />
            </Field>
            <Field
              label="实际发布日期"
              required={form.status === 'published'}
              error={fieldErrors.actualReleaseDate}
            >
              <input
                type="date"
                value={form.actualReleaseDate || ''}
                onChange={(e) => update('actualReleaseDate', e.target.value || null)}
                disabled={form.status === 'unpublished'}
                required={form.status === 'published'}
              />
              {form.status === 'unpublished' && (
                <small className="muted">保存为未发布时，实际发布日期会被清空。</small>
              )}
            </Field>
            <div className="span-2">
              <Field label="变更说明" required error={fieldErrors.changeSummary}>
                <textarea
                  value={form.changeSummary}
                  onChange={(e) => update('changeSummary', e.target.value)}
                  maxLength={10000}
                  required
                  placeholder="记录本次版本包含的主要变更、修复或注意事项"
                />
              </Field>
            </div>
          </div>
          <FormError error={error} />
          <div className="form-actions">
            <Link className="button secondary" to={cancelTo}>
              取消
            </Link>
            <button className="button primary" disabled={mutation.isPending}>
              {mutation.isPending ? '正在保存…' : editing ? '保存修改' : '创建版本'}
            </button>
          </div>
        </div>
      </form>
    </>
  );
}
