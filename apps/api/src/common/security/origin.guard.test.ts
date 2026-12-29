import { describe, expect, it } from 'vitest';
import { OriginGuard } from './origin.guard.js';
import { AppConfig } from '../../config.js';

const config = { webOrigin: 'https://version.test' } as AppConfig;
const context = (method: string, origin?: string, contentType = 'application/json') =>
  ({
    switchToHttp: () => ({
      getRequest: () => ({ method, headers: { origin, 'content-type': contentType } }),
    }),
  }) as any;

describe('OriginGuard', () => {
  const guard = new OriginGuard(config);
  it('allows safe reads and same-origin JSON writes', () => {
    expect(guard.canActivate(context('GET'))).toBe(true);
    expect(guard.canActivate(context('POST', 'https://version.test'))).toBe(true);
  });
  it('rejects cross-origin and non-JSON writes', () => {
    expect(() => guard.canActivate(context('POST', 'https://attacker.test'))).toThrow();
    expect(() =>
      guard.canActivate(context('POST', 'https://version.test', 'text/plain')),
    ).toThrow();
  });
});
