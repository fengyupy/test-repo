import { AppException } from './app.exception.js';
import { isValidDateOnly } from '@version-platform/contracts';

export function pagination(
  pageValue: unknown,
  pageSizeValue: unknown,
): { page: number; pageSize: number } {
  const page = Number(pageValue || 1);
  const pageSize = Number(pageSizeValue || 20);
  if (
    !Number.isInteger(page) ||
    page < 1 ||
    !Number.isInteger(pageSize) ||
    pageSize < 1 ||
    pageSize > 100
  ) {
    throw AppException.validation({ page: '页码或页大小不合法' });
  }
  return { page, pageSize };
}

export function optionalDate(value: unknown, field: string): string | undefined {
  if (value === undefined || value === '') return undefined;
  if (typeof value !== 'string' || !isValidDateOnly(value)) {
    throw AppException.validation({ [field]: '日期格式应为 YYYY-MM-DD' });
  }
  return value;
}

export function diff(
  before: object,
  after: object,
): Record<string, { before: unknown; after: unknown }> {
  const left = before as Record<string, unknown>;
  const right = after as Record<string, unknown>;
  const changes: Record<string, { before: unknown; after: unknown }> = {};
  for (const key of Object.keys(right)) {
    if (JSON.stringify(left[key]) !== JSON.stringify(right[key])) {
      changes[key] = { before: left[key], after: right[key] };
    }
  }
  return changes;
}
