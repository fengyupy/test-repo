export interface AppConfig {
  databaseUrl: string;
  webOrigin: string;
  cookieSecure: boolean;
  sessionTtlHours: number;
  port: number;
  trustProxy: number;
  loginRateLimitPerMinute: number;
  logLevel: string;
}

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

function positiveInteger(name: string, fallback: number): number {
  const value = Number(process.env[name] || fallback);
  if (!Number.isSafeInteger(value) || value <= 0)
    throw new Error(`${name} must be a positive integer`);
  return value;
}

export function loadConfig(): AppConfig {
  const webOrigin = required('WEB_ORIGIN');
  const parsedOrigin = new URL(webOrigin);
  if (
    !['http:', 'https:'].includes(parsedOrigin.protocol) ||
    parsedOrigin.origin !== webOrigin.replace(/\/$/, '')
  ) {
    throw new Error('WEB_ORIGIN must be an exact http(s) origin without a path');
  }
  return {
    databaseUrl: required('DATABASE_URL'),
    webOrigin: webOrigin.replace(/\/$/, ''),
    cookieSecure: process.env.COOKIE_SECURE !== 'false',
    sessionTtlHours: positiveInteger('SESSION_TTL_HOURS', 12),
    port: positiveInteger('PORT', 3000),
    trustProxy: positiveInteger('TRUST_PROXY', 1),
    loginRateLimitPerMinute: positiveInteger('LOGIN_RATE_LIMIT_PER_MINUTE', 10),
    logLevel: process.env.LOG_LEVEL || 'info',
  };
}

export const CONFIG = Symbol('APP_CONFIG');
