import { Inject, Injectable } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { ApplicationSummary, UserSummary } from '@version-platform/contracts';
import { DatabaseService } from '../../common/database/database.service.js';
import { AppException } from '../../common/http/app.exception.js';
import { CurrentUser } from '../../common/http/request-context.js';
import { CONFIG, AppConfig } from '../../config.js';
import { PasswordService } from './password.service.js';
import { LoginRateLimiter } from './login-rate-limiter.js';

export interface UserRow {
  id: string;
  username: string;
  display_name: string;
  password_hash?: string;
  status: 'active' | 'disabled';
  platform_role: 'member' | 'admin';
  lock_version: number;
}

export function mapUser(row: UserRow): UserSummary {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    status: row.status,
    platformRole: row.platform_role,
    lockVersion: row.lock_version,
  };
}

@Injectable()
export class AuthService {
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(PasswordService) private readonly passwords: PasswordService,
    @Inject(LoginRateLimiter) private readonly limiter: LoginRateLimiter,
    @Inject(CONFIG) private readonly config: AppConfig,
  ) {}

  async login(
    username: string,
    password: string,
    ip: string,
  ): Promise<{ token: string; user: UserSummary }> {
    const normalized = username.trim();
    const key = `${ip}:${normalized}`;
    if (!this.limiter.check(key, this.config.loginRateLimitPerMinute)) {
      throw new AppException(429, {
        code: 'RATE_LIMITED',
        message: '登录尝试过于频繁，请稍后重试。',
      });
    }
    const result = await this.database.query<UserRow & { password_hash: string }>(
      'SELECT * FROM users WHERE username=$1',
      [normalized],
    );
    const row = result.rows[0];
    const valid =
      row?.status === 'active' && (await this.passwords.verify(row.password_hash, password));
    if (!row || !valid) {
      throw new AppException(401, {
        code: 'UNAUTHENTICATED',
        message: '用户名或密码错误，或账户已停用。',
      });
    }
    this.limiter.reset(key);
    const token = randomBytes(32).toString('base64url');
    const tokenHash = createHash('sha256').update(token).digest();
    await this.database.query(
      `INSERT INTO auth_sessions (user_id,token_hash,expires_at)
       VALUES ($1,$2,now()+($3::text||' hours')::interval)`,
      [row.id, tokenHash, this.config.sessionTtlHours],
    );
    return { token, user: mapUser(row) };
  }

  async authenticate(token: string | undefined): Promise<CurrentUser> {
    if (!token) throw new AppException(401, { code: 'UNAUTHENTICATED', message: '请先登录。' });
    const tokenHash = createHash('sha256').update(token).digest();
    const result = await this.database.query<UserRow & { session_id: string; last_seen_at: Date }>(
      `SELECT u.*,s.id AS session_id,s.last_seen_at
       FROM auth_sessions s JOIN users u ON u.id=s.user_id
       WHERE s.token_hash=$1 AND s.revoked_at IS NULL AND s.expires_at>now() AND u.status='active'`,
      [tokenHash],
    );
    const row = result.rows[0];
    if (!row)
      throw new AppException(401, { code: 'UNAUTHENTICATED', message: '登录已失效，请重新登录。' });
    if (Date.now() - row.last_seen_at.getTime() > 60_000) {
      await this.database.query('UPDATE auth_sessions SET last_seen_at=now() WHERE id=$1', [
        row.session_id,
      ]);
    }
    return { ...mapUser(row), sessionId: row.session_id };
  }

  async session(
    user: CurrentUser,
  ): Promise<{ user: UserSummary; applications: ApplicationSummary[] }> {
    const result = await this.database.query(
      `SELECT a.id,a.app_key,a.name,a.description,a.archived_at,a.lock_version,m.role,
        (SELECT count(*)::int FROM versions v WHERE v.application_id=a.id) AS version_count
       FROM applications a LEFT JOIN application_members m
         ON m.application_id=a.id AND m.user_id=$1
       WHERE $2='admin' OR m.user_id IS NOT NULL ORDER BY a.name,a.id`,
      [user.id, user.platformRole],
    );
    const applications = result.rows.map((row) => ({
      id: row.id,
      appKey: row.app_key,
      name: row.name,
      description: row.description,
      archivedAt: row.archived_at?.toISOString() || null,
      lockVersion: row.lock_version,
      versionCount: row.version_count,
      owners: [],
      currentRole: row.role || null,
    }));
    return {
      user: {
        id: user.id,
        username: user.username,
        displayName: user.displayName,
        status: user.status,
        platformRole: user.platformRole,
        lockVersion: user.lockVersion,
      },
      applications,
    };
  }

  async logout(user: CurrentUser, requestId: string): Promise<void> {
    await this.database.transaction(async (tx) => {
      await tx.query(
        'UPDATE auth_sessions SET revoked_at=now() WHERE id=$1 AND revoked_at IS NULL',
        [user.sessionId],
      );
      await tx.query(
        `INSERT INTO audit_events (scope,result,actor_user_id,object_type,object_id,action,request_id)
         VALUES ('business','success',$1,'auth_session',$2,'logout',$3)`,
        [user.id, user.sessionId, requestId],
      );
    });
  }
}
