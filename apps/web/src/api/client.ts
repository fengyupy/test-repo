import {
  ApplicationSummary,
  AuditEvent,
  ExternalLink,
  Page,
  UserSummary,
  VersionItem,
} from '@version-platform/contracts';

export interface ApiErrorBody {
  code: string;
  message: string;
  fieldErrors?: Record<string, string>;
  requestId?: string;
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly body: ApiErrorBody,
  ) {
    super(body.message);
  }
}

export async function api<T>(
  path: string,
  options: Omit<RequestInit, 'body'> & { body?: unknown } = {},
): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const headers = new Headers(options.headers);
  if (!['GET', 'HEAD'].includes(method)) headers.set('Content-Type', 'application/json');
  const response = await fetch(`/api/v1${path}`, {
    ...options,
    method,
    headers,
    credentials: 'same-origin',
    body:
      options.body === undefined
        ? undefined
        : typeof options.body === 'string'
          ? options.body
          : JSON.stringify(options.body),
  });
  if (response.status === 204) return undefined as T;
  const body = await response
    .json()
    .catch(() => ({ code: 'INVALID_RESPONSE', message: '服务返回了无法识别的响应。' }));
  if (!response.ok) {
    if (response.status === 401 && !path.includes('/auth/login'))
      window.dispatchEvent(new Event('version-platform:unauthenticated'));
    throw new ApiError(response.status, body);
  }
  return body as T;
}

export const queryString = (values: Record<string, unknown>): string => {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined && value !== null && value !== '') params.set(key, String(value));
  }
  const text = params.toString();
  return text ? `?${text}` : '';
};

export type ApplicationDetail = ApplicationSummary & { capabilities: Record<string, boolean> };
export type VersionDetail = VersionItem & {
  links: ExternalLink[];
  capabilities: { canWrite: boolean };
};
export type Member = UserSummary & { role: 'owner' | 'maintainer' | 'viewer' };
export type UserOption = Pick<UserSummary, 'id' | 'username' | 'displayName'>;
export type AuditPage = Page<AuditEvent>;
