import { describe, expect, it } from 'vitest';
import { diff, optionalDate, pagination } from './query.js';

describe('HTTP query helpers', () => {
  it('validates strict calendar dates', () => {
    expect(optionalDate('2026-02-28', 'from')).toBe('2026-02-28');
    expect(() => optionalDate('2026-02-31', 'from')).toThrow();
  });

  it('validates pagination and computes only actual field changes', () => {
    expect(pagination('2', '20')).toEqual({ page: 2, pageSize: 20 });
    expect(() => pagination('0', '20')).toThrow();
    expect(
      diff({ name: 'same', status: 'published' }, { name: 'same', status: 'deprecated' }),
    ).toEqual({ status: { before: 'published', after: 'deprecated' } });
  });
});
