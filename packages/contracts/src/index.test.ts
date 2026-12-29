import { describe, expect, it } from 'vitest';
import {
  isValidDateOnly,
  normalizeVersionInput,
  validateHttpUrl,
  versionFieldErrors,
} from './index.js';

describe('version contracts', () => {
  it('trims values and clears the actual date when unpublished', () => {
    const value = normalizeVersionInput({
      versionNumber: ' 1.0.0 ',
      ownerId: 'u1',
      status: 'unpublished',
      changeSummary: ' 修复问题 ',
      actualReleaseDate: '2026-01-01',
    });
    expect(value.versionNumber).toBe('1.0.0');
    expect(value.changeSummary).toBe('修复问题');
    expect(value.actualReleaseDate).toBeNull();
  });

  it('requires an actual release date for published versions', () => {
    expect(
      versionFieldErrors({
        versionNumber: '1.0.0',
        ownerId: 'u1',
        status: 'published',
        changeSummary: '发布',
      }).actualReleaseDate,
    ).toBeTruthy();
  });

  it.each(['file:///tmp/build', 'javascript:alert(1)', '/relative'])('rejects %s', (url) => {
    expect(() => validateHttpUrl(url)).toThrow();
  });

  it('rejects calendar overflow and credentials in external URLs', () => {
    expect(isValidDateOnly('2026-02-28')).toBe(true);
    expect(isValidDateOnly('2026-02-31')).toBe(false);
    expect(
      versionFieldErrors({
        versionNumber: '1',
        ownerId: 'u',
        status: 'deprecated',
        changeSummary: 'x',
        plannedReleaseDate: '2026-02-31',
      }).plannedReleaseDate,
    ).toBeTruthy();
    expect(() => validateHttpUrl('https://user:secret@example.com')).toThrow('不得包含');
  });

  it.each(['http://localhost:3000/build/1', 'https://example.com/docs'])('accepts %s', (url) => {
    expect(validateHttpUrl(url)).toBe(url);
  });
});
