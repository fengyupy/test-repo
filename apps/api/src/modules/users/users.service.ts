import { Inject, Injectable } from '@nestjs/common';
import { Page, UserSummary } from '@version-platform/contracts';
import { DatabaseService } from '../../common/database/database.service.js';
import { AppException } from '../../common/http/app.exception.js';
import { CurrentUser } from '../../common/http/request-context.js';
import { diff } from '../../common/http/query.js';
import { AuthorizationService } from '../../common/security/authorization.service.js';
import { AuditService } from '../audit/audit.service.js';
import { mapUser, UserRow } from '../auth/auth.service.js';
import { PasswordService } from '../auth/password.service.js';

@Injectable()
export class UsersService {
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(AuthorizationService) private readonly authorization: AuthorizationService,
    @Inject(PasswordService) private readonly passwords: PasswordService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async options(): Promise<Array<Pick<UserSummary, 'id' | 'username' | 'displayName'>>> {
    const result = await this.database.query<UserRow>(
      "SELECT id,username,display_name FROM users WHERE status='active' ORDER BY display_name,username",
    );
    return result.rows.map((row) => ({
      id: row.id,
      username: row.username,
      displayName: row.display_name,
    }));
  }

  async list(
    actor: CurrentUser,
    keyword = '',
    page: { page: number; pageSize: number },
  ): Promise<Page<UserSummary>> {
    this.authorization.admin(actor);
    const escaped = keyword.trim().replace(/[\\%_]/g, '\\$&');
    const values: unknown[] = [`%${escaped}%`];
    const where = "($1='%%' OR username ILIKE $1 ESCAPE '\\' OR display_name ILIKE $1 ESCAPE '\\')";
    const count = await this.database.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM users WHERE ${where}`,
      values,
    );
    values.push(page.pageSize, (page.page - 1) * page.pageSize);
    const result = await this.database.query<UserRow>(
      `SELECT * FROM users WHERE ${where} ORDER BY display_name,username LIMIT $2 OFFSET $3`,
      values,
    );
    return { items: result.rows.map(mapUser), ...page, total: Number(count.rows[0]?.count || 0) };
  }

  async create(
    actor: CurrentUser,
    input: {
      username: string;
      displayName: string;
      initialPassword: string;
      platformRole: 'member' | 'admin';
    },
    requestId: string,
  ): Promise<UserSummary> {
    this.authorization.admin(actor);
    const username = input.username.trim();
    const displayName = input.displayName.trim();
    if (!username || !displayName)
      throw AppException.validation({ username: '用户名和姓名不能为空' });
    const passwordHash = await this.passwords.hash(input.initialPassword);
    return this.database.transaction(async (tx) => {
      try {
        const result = await tx.query(
          `INSERT INTO users (username,display_name,password_hash,platform_role)
           VALUES ($1,$2,$3,$4) RETURNING *`,
          [username, displayName, passwordHash, input.platformRole],
        );
        const user = mapUser(result.rows[0]);
        await this.audit.business(tx, {
          actorId: actor.id,
          objectType: 'user',
          objectId: user.id,
          action: 'create',
          changes: diff(
            {},
            {
              username: user.username,
              displayName: user.displayName,
              status: user.status,
              platformRole: user.platformRole,
            },
          ),
          requestId,
        });
        return user;
      } catch (error) {
        if ((error as { code?: string }).code === '23505') {
          throw AppException.conflict('USERNAME_CONFLICT', '用户名已存在。', {
            username: '用户名已存在',
          });
        }
        throw error;
      }
    });
  }

  async update(
    actor: CurrentUser,
    id: string,
    input: {
      displayName?: string;
      status?: 'active' | 'disabled';
      platformRole?: 'member' | 'admin';
      lockVersion: number;
    },
    requestId: string,
  ): Promise<UserSummary> {
    this.authorization.admin(actor);
    return this.database.transaction(async (tx) => {
      const existingResult = await tx.query('SELECT * FROM users WHERE id=$1 FOR UPDATE', [id]);
      const existing = existingResult.rows[0];
      if (!existing) throw AppException.notFound('账户不存在。');
      if (existing.lock_version !== input.lockVersion) {
        throw AppException.conflict(
          'CONCURRENT_MODIFICATION',
          '该记录已被他人更新，请查看最新内容后重新提交。',
        );
      }
      const after = {
        displayName:
          input.displayName === undefined ? existing.display_name : input.displayName.trim(),
        status: input.status || existing.status,
        platformRole: input.platformRole || existing.platform_role,
      };
      if (!after.displayName) throw AppException.validation({ displayName: '姓名不能为空' });
      if (
        existing.status === 'active' &&
        existing.platform_role === 'admin' &&
        (after.status !== 'active' || after.platformRole !== 'admin')
      ) {
        const admins = await tx.query(
          "SELECT count(*)::int AS count FROM users WHERE status='active' AND platform_role='admin' AND id<>$1",
          [id],
        );
        if (admins.rows[0].count === 0)
          throw AppException.conflict('LAST_PLATFORM_ADMIN', '平台必须保留至少一名可用管理员。');
      }
      const before = {
        displayName: existing.display_name,
        status: existing.status,
        platformRole: existing.platform_role,
      };
      const changes = diff(before, after);
      if (!Object.keys(changes).length) return mapUser(existing);
      const updated = await tx.query(
        `UPDATE users SET display_name=$2,status=$3,platform_role=$4,updated_at=now(),lock_version=lock_version+1
         WHERE id=$1 AND lock_version=$5 RETURNING *`,
        [id, after.displayName, after.status, after.platformRole, input.lockVersion],
      );
      if (!updated.rowCount)
        throw AppException.conflict(
          'CONCURRENT_MODIFICATION',
          '该记录已被他人更新，请查看最新内容后重新提交。',
        );
      if (after.status === 'disabled')
        await tx.query(
          'UPDATE auth_sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL',
          [id],
        );
      await this.audit.business(tx, {
        actorId: actor.id,
        objectType: 'user',
        objectId: id,
        action: 'update',
        changes,
        requestId,
      });
      return mapUser(updated.rows[0]);
    });
  }

  async resetPassword(
    actor: CurrentUser,
    id: string,
    newPassword: string,
    requestId: string,
  ): Promise<void> {
    this.authorization.admin(actor);
    const passwordHash = await this.passwords.hash(newPassword);
    await this.database.transaction(async (tx) => {
      const result = await tx.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [id]);
      if (!result.rows[0]) throw AppException.notFound('账户不存在。');
      await tx.query(
        'UPDATE users SET password_hash=$2,updated_at=now(),lock_version=lock_version+1 WHERE id=$1',
        [id, passwordHash],
      );
      await tx.query(
        'UPDATE auth_sessions SET revoked_at=now() WHERE user_id=$1 AND id<>$2 AND revoked_at IS NULL',
        [id, actor.sessionId],
      );
      await this.audit.business(tx, {
        actorId: actor.id,
        objectType: 'user',
        objectId: id,
        action: 'reset_password',
        requestId,
      });
    });
  }
}
