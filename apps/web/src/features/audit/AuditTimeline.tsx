import { AuditEvent } from '@version-platform/contracts';
import { EmptyState, Loading } from '../../components/ui';

const ACTION_LABELS: Record<string, string> = {
  create: '创建',
  update: '更新资料',
  archive: '归档应用',
  unarchive: '取消归档',
  add_member: '新增成员',
  change_role: '调整成员角色',
  remove_member: '移除成员',
  deprecate: '废弃版本',
  restore: '恢复版本',
  change_status: '变更状态',
  add_link: '新增外链',
  update_link: '修改外链',
  remove_link: '移除外链',
  reset_password: '重置密码',
  logout: '退出登录',
  bootstrap_admin: '初始化管理员',
};

const FIELD_LABELS: Record<string, string> = {
  versionNumber: '版本号',
  status: '状态',
  ownerId: '负责人 ID',
  changeSummary: '变更说明',
  plannedReleaseDate: '计划发布日期',
  actualReleaseDate: '实际发布日期',
  name: '名称',
  description: '描述',
  appKey: '应用标识',
  owners: '负责人',
  role: '角色',
  archived: '归档状态',
  link: '链接',
  type: '类型',
  url: 'URL',
  displayName: '姓名',
  platformRole: '平台角色',
};

function valueText(value: unknown): string {
  if (value === null || value === undefined) return '（空）';
  if (typeof value === 'string') return value;
  return JSON.stringify(value, null, 2);
}

export function AuditTimeline({ events, loading }: { events?: AuditEvent[]; loading: boolean }) {
  if (loading) return <Loading />;
  if (!events?.length)
    return (
      <EmptyState title="暂无修改历史" description="关键资料、状态、外链和权限变更会记录在这里。" />
    );
  return (
    <ol className="audit-list">
      {events.map((event) => (
        <li className="audit-item" key={event.id}>
          <div className="audit-title">{ACTION_LABELS[event.action] || event.action}</div>
          <div className="audit-meta">
            <span>
              {event.actor?.displayName || '系统'} · {event.actor?.username}
            </span>
            <time>{new Date(event.createdAt).toLocaleString('zh-CN')}</time>
          </div>
          {event.changes && Object.keys(event.changes).length > 0 && (
            <table className="change">
              <thead>
                <tr>
                  <th>字段</th>
                  <th>变更前</th>
                  <th>变更后</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(event.changes).map(([field, change]) => (
                  <tr key={field}>
                    <td>{FIELD_LABELS[field] || field}</td>
                    <td>
                      <pre>{valueText(change.before)}</pre>
                    </td>
                    <td>
                      <pre>{valueText(change.after)}</pre>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {event.scope === 'security' && (
            <small className="muted">
              {String(event.details?.method || '')} · 请求 ID {event.requestId}
            </small>
          )}
        </li>
      ))}
    </ol>
  );
}
