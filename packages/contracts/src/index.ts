export const VERSION_STATUSES = ['unpublished', 'published', 'deprecated'] as const;
export const APPLICATION_ROLES = ['owner', 'maintainer', 'viewer'] as const;
export const LINK_TYPES = ['code', 'build', 'deployment', 'document', 'other'] as const;

export type VersionStatus = (typeof VERSION_STATUSES)[number];
export type ApplicationRole = (typeof APPLICATION_ROLES)[number];
export type LinkType = (typeof LINK_TYPES)[number];
export type PlatformRole = 'member' | 'admin';
export type UserStatus = 'active' | 'disabled';

export interface UserSummary {
  id: string;
  username: string;
  displayName: string;
  status: UserStatus;
  platformRole: PlatformRole;
  lockVersion: number;
}

export interface ApplicationSummary {
  id: string;
  appKey: string;
  name: string;
  description: string | null;
  archivedAt: string | null;
  versionCount: number;
  owners: UserSummary[];
  lockVersion: number;
  currentRole?: ApplicationRole | null;
}

export interface VersionItem {
  id: string;
  applicationId: string;
  applicationName: string;
  applicationKey: string;
  applicationArchivedAt: string | null;
  versionNumber: string;
  status: VersionStatus;
  owner: UserSummary;
  changeSummary: string;
  plannedReleaseDate: string | null;
  actualReleaseDate: string | null;
  createdAt: string;
  updatedAt: string;
  createdBy: UserSummary;
  updatedBy: UserSummary;
  lockVersion: number;
}

export interface ExternalLink {
  id: string;
  versionId: string;
  name: string;
  type: LinkType;
  url: string;
  lockVersion: number;
}

export interface AuditChange {
  before: unknown;
  after: unknown;
}

export interface AuditEvent {
  id: string;
  scope: 'business' | 'security';
  result: 'success' | 'denied';
  actor: UserSummary | null;
  applicationId: string | null;
  objectType: string;
  objectId: string | null;
  action: string;
  changes: Record<string, AuditChange> | null;
  details: Record<string, unknown> | null;
  requestId: string;
  createdAt: string;
}

export interface Page<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}

export interface VersionInput {
  applicationId?: string;
  versionNumber: string;
  ownerId: string;
  status: VersionStatus;
  changeSummary: string;
  plannedReleaseDate?: string | null;
  actualReleaseDate?: string | null;
}

export function isValidDateOnly(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

export function normalizeVersionInput<T extends VersionInput>(input: T): T {
  const actualReleaseDate = input.status === 'unpublished' ? null : input.actualReleaseDate || null;
  return {
    ...input,
    versionNumber: input.versionNumber.trim(),
    changeSummary: input.changeSummary.trim(),
    plannedReleaseDate: input.plannedReleaseDate || null,
    actualReleaseDate,
  };
}

export function versionFieldErrors(input: VersionInput): Record<string, string> {
  const value = normalizeVersionInput(input);
  const errors: Record<string, string> = {};
  if (!value.versionNumber) errors.versionNumber = '请填写版本号';
  else if (value.versionNumber.length > 128) errors.versionNumber = '版本号不能超过 128 个字符';
  if (!value.ownerId) errors.ownerId = '请选择版本负责人';
  if (!value.changeSummary) errors.changeSummary = '请填写变更说明';
  else if (value.changeSummary.length > 10000)
    errors.changeSummary = '变更说明不能超过 10000 个字符';
  if (value.status === 'published' && !value.actualReleaseDate) {
    errors.actualReleaseDate = '标记为已发布时，请填写实际发布日期。';
  }
  if (value.plannedReleaseDate && !isValidDateOnly(value.plannedReleaseDate))
    errors.plannedReleaseDate = '日期无效，格式应为 YYYY-MM-DD';
  if (value.actualReleaseDate && !isValidDateOnly(value.actualReleaseDate))
    errors.actualReleaseDate = '日期无效，格式应为 YYYY-MM-DD';
  return errors;
}

export function validateHttpUrl(raw: string): string {
  const value = raw.trim();
  if (!value || value.length > 2048) throw new Error('链接地址长度应为 1～2048 个字符');
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error('请输入完整有效的外链地址');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('仅支持 http 或 https 地址');
  }
  if (parsed.username || parsed.password) throw new Error('链接地址不得包含用户名或密码');
  return value;
}

export const VERSION_STATUS_LABELS: Record<VersionStatus, string> = {
  unpublished: '未发布',
  published: '已发布',
  deprecated: '已废弃',
};

export const APPLICATION_ROLE_LABELS: Record<ApplicationRole, string> = {
  owner: '应用负责人',
  maintainer: '版本维护者',
  viewer: '只读成员',
};

export const LINK_TYPE_LABELS: Record<LinkType, string> = {
  code: '代码',
  build: '构建',
  deployment: '部署',
  document: '文档',
  other: '其他',
};
