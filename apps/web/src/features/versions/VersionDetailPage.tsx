import { FormEvent, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import {
  ExternalLink,
  LINK_TYPE_LABELS,
  LINK_TYPES,
  VersionStatus,
  VERSION_STATUS_LABELS,
} from '@version-platform/contracts';
import { api, ApiError, AuditPage, VersionDetail } from '../../api/client';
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
  StatusBadge,
} from '../../components/ui';

function StatusModal({ version, onClose }: { version: VersionDetail; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<VersionStatus>(version.status);
  const [actualReleaseDate, setActualReleaseDate] = useState(version.actualReleaseDate || '');
  const [error, setError] = useState<unknown>();
  const mutation = useMutation({
    mutationFn: () =>
      api(`/versions/${version.id}`, {
        method: 'PATCH',
        body: {
          versionNumber: version.versionNumber,
          ownerId: version.owner.id,
          status,
          changeSummary: version.changeSummary,
          plannedReleaseDate: version.plannedReleaseDate,
          actualReleaseDate: status === 'unpublished' ? null : actualReleaseDate || null,
          lockVersion: version.lockVersion,
        },
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['version', version.id] });
      await queryClient.invalidateQueries({ queryKey: ['version-audit', version.id] });
      await queryClient.invalidateQueries({ queryKey: ['versions'] });
      onClose();
    },
    onError: setError,
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (status === 'published' && !actualReleaseDate) {
      setError(
        new ApiError(422, {
          code: 'VALIDATION_FAILED',
          message: '标记为已发布时，请填写实际发布日期。',
          fieldErrors: { actualReleaseDate: '请填写实际发布日期' },
        }),
      );
      return;
    }
    if (
      status === 'deprecated' &&
      version.status !== 'deprecated' &&
      !window.confirm('废弃后版本仍会保留并可查询，你确定要废弃该版本吗？')
    )
      return;
    mutation.mutate();
  };
  const fieldErrors = error instanceof ApiError ? error.body.fieldErrors : undefined;
  return (
    <Modal title="变更版本状态" onClose={onClose}>
      <form onSubmit={submit}>
        <div className="notice">此操作只更新平台中的台账标记，不执行发布、部署、灰度或回滚。</div>
        <Field label="目标状态" required>
          <select value={status} onChange={(e) => setStatus(e.target.value as VersionStatus)}>
            {Object.entries(VERSION_STATUS_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        {status !== 'unpublished' && (
          <>
            <br />
            <Field
              label="实际发布日期"
              required={status === 'published'}
              error={fieldErrors?.actualReleaseDate}
            >
              <input
                type="date"
                value={actualReleaseDate}
                onChange={(e) => setActualReleaseDate(e.target.value)}
                required={status === 'published'}
              />
            </Field>
          </>
        )}
        {status === 'unpublished' && version.actualReleaseDate && (
          <p className="muted">保存后，当前实际发布日期将清空；原值仍保留在修改历史中。</p>
        )}
        <FormError error={error} />
        <div className="form-actions">
          <button type="button" className="button secondary" onClick={onClose}>
            取消
          </button>
          <button
            className="button primary"
            disabled={mutation.isPending || status === version.status}
          >
            确认变更
          </button>
        </div>
      </form>
    </Modal>
  );
}

function LinkModal({
  version,
  link,
  onClose,
}: {
  version: VersionDetail;
  link?: ExternalLink;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState({
    name: link?.name || '',
    type: link?.type || 'code',
    url: link?.url || '',
  });
  const [error, setError] = useState<unknown>();
  const mutation = useMutation({
    mutationFn: () =>
      api(`/versions/${version.id}/links${link ? `/${link.id}` : ''}`, {
        method: link ? 'PATCH' : 'POST',
        body: { ...form, ...(link ? { lockVersion: link.lockVersion } : {}) },
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['version', version.id] });
      await queryClient.invalidateQueries({ queryKey: ['version-audit', version.id] });
      onClose();
    },
    onError: setError,
  });
  const fieldErrors = error instanceof ApiError ? error.body.fieldErrors : undefined;
  return (
    <Modal title={link ? '编辑外部链接' : '新增外部链接'} onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          mutation.mutate();
        }}
      >
        <div className="form-grid">
          <Field label="链接名称" required error={fieldErrors?.name}>
            <input
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              required
              maxLength={120}
            />
          </Field>
          <Field label="链接类型" required>
            <select
              value={form.type}
              onChange={(e) => setForm({ ...form, type: e.target.value as typeof form.type })}
            >
              {LINK_TYPES.map((type) => (
                <option key={type} value={type}>
                  {LINK_TYPE_LABELS[type]}
                </option>
              ))}
            </select>
          </Field>
          <div className="span-2">
            <Field label="URL" required error={fieldErrors?.url}>
              <input
                type="url"
                value={form.url}
                onChange={(e) => setForm({ ...form, url: e.target.value })}
                required
                maxLength={2048}
                placeholder="https://example.com/build/123"
              />
            </Field>
          </div>
        </div>
        <p className="muted">仅支持 http 或 https。平台不会访问、同步或校验目标系统。</p>
        <FormError error={error} />
        <div className="form-actions">
          <button type="button" className="button secondary" onClick={onClose}>
            取消
          </button>
          <button className="button primary" disabled={mutation.isPending}>
            保存链接
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function VersionDetailPage() {
  const { versionId = '' } = useParams();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const page = Number(searchParams.get('page') || 1);
  const queryClient = useQueryClient();
  const [statusModal, setStatusModal] = useState(false);
  const [linkModal, setLinkModal] = useState<ExternalLink | 'new' | null>(null);
  const [error, setError] = useState<unknown>();
  const detailQuery = useQuery({
    queryKey: ['version', versionId],
    queryFn: () => api<VersionDetail>(`/versions/${versionId}`),
  });
  const auditQuery = useQuery({
    queryKey: ['version-audit', versionId, page],
    queryFn: () => api<AuditPage>(`/versions/${versionId}/audit?page=${page}&pageSize=20`),
  });
  const removeLink = useMutation({
    mutationFn: (link: ExternalLink) =>
      api(`/versions/${versionId}/links/${link.id}?lockVersion=${link.lockVersion}`, {
        method: 'DELETE',
        body: '{}',
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['version', versionId] });
      await queryClient.invalidateQueries({ queryKey: ['version-audit', versionId] });
    },
    onError: setError,
  });
  if (detailQuery.isLoading) return <Loading />;
  if (detailQuery.error)
    return <ErrorState error={detailQuery.error} retry={() => detailQuery.refetch()} />;
  const version = detailQuery.data!;
  const from = (location.state as { from?: string } | null)?.from;
  return (
    <>
      <PageHeader
        title={`${version.applicationName} / ${version.versionNumber}`}
        description={`版本记录 ID：${version.id}`}
        actions={
          <>
            <Link
              className="button secondary"
              to={from || `/versions?applicationId=${version.applicationId}`}
            >
              返回列表
            </Link>
            {version.capabilities.canWrite && (
              <>
                <button className="button secondary" onClick={() => setStatusModal(true)}>
                  变更状态
                </button>
                <Link
                  className="button primary"
                  to={`/versions/${version.id}/edit`}
                  state={{ from }}
                >
                  编辑版本
                </Link>
              </>
            )}
          </>
        }
      />
      {version.applicationArchivedAt && (
        <div className="notice">所属应用已归档，此版本仅供查询，不能修改资料、状态或外部链接。</div>
      )}
      {error && <FormError error={error} />}
      <div className="section-stack">
        <section className="card">
          <div className="card-header">
            <h2>版本资料</h2>
            <StatusBadge status={version.status} />
          </div>
          <div className="card-body">
            <dl className="description-list">
              <dt>所属应用</dt>
              <dd>
                <Link to={`/applications/${version.applicationId}`}>{version.applicationName}</Link>{' '}
                <code>{version.applicationKey}</code>
              </dd>
              <dt>版本号</dt>
              <dd className="cell-title">{version.versionNumber}</dd>
              <dt>负责人</dt>
              <dd>
                {version.owner.displayName}（{version.owner.username}）
              </dd>
              <dt>变更说明</dt>
              <dd>{version.changeSummary}</dd>
              <dt>计划发布日期</dt>
              <dd>{version.plannedReleaseDate || '—'}</dd>
              <dt>实际发布日期</dt>
              <dd>{version.actualReleaseDate || '—'}</dd>
              <dt>创建信息</dt>
              <dd>
                {version.createdBy.displayName} ·{' '}
                {new Date(version.createdAt).toLocaleString('zh-CN')}
              </dd>
              <dt>最近更新</dt>
              <dd>
                {version.updatedBy.displayName} ·{' '}
                {new Date(version.updatedAt).toLocaleString('zh-CN')}
              </dd>
            </dl>
          </div>
        </section>
        <section className="card">
          <div className="card-header">
            <div>
              <h2>外部链接</h2>
              <small className="muted">平台仅保存链接，不会同步或校验外部系统状态。</small>
            </div>
            {version.capabilities.canWrite && (
              <button className="button secondary" onClick={() => setLinkModal('new')}>
                ＋ 新增链接
              </button>
            )}
          </div>
          <div className="card-body">
            {version.links.length ? (
              <div className="link-list">
                {version.links.map((link) => (
                  <div className="link-item" key={link.id}>
                    <span className="badge status-unpublished">{LINK_TYPE_LABELS[link.type]}</span>
                    <div>
                      <a href={link.url} target="_blank" rel="noopener noreferrer">
                        <strong>{link.name} ↗</strong>
                      </a>
                      <small>{link.url}</small>
                    </div>
                    {version.capabilities.canWrite && (
                      <>
                        <button className="button ghost" onClick={() => setLinkModal(link)}>
                          编辑
                        </button>
                        <button
                          className="button ghost"
                          onClick={() => {
                            if (
                              window.confirm(
                                `确认移除链接“${link.name}”？移除内容仍会保留在修改历史中。`,
                              )
                            )
                              removeLink.mutate(link);
                          }}
                        >
                          移除
                        </button>
                      </>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState
                title="暂无外部链接"
                description="可关联代码、构建、部署或文档记录；目标不可访问不影响本台账。"
              />
            )}
          </div>
        </section>
        <section className="card">
          <div className="card-header">
            <h2>修改历史</h2>
            <span className="muted">按时间倒序 · 包含外链变更</span>
          </div>
          {auditQuery.error ? (
            <ErrorState error={auditQuery.error} retry={() => auditQuery.refetch()} />
          ) : (
            <AuditTimeline events={auditQuery.data?.items} loading={auditQuery.isLoading} />
          )}
          {auditQuery.data && (
            <Pagination
              page={page}
              pageSize={20}
              total={auditQuery.data.total}
              onChange={(next) => setSearchParams({ page: String(next) })}
            />
          )}
        </section>
      </div>
      {statusModal && <StatusModal version={version} onClose={() => setStatusModal(false)} />}
      {linkModal && (
        <LinkModal
          version={version}
          link={linkModal === 'new' ? undefined : linkModal}
          onClose={() => setLinkModal(null)}
        />
      )}
    </>
  );
}
