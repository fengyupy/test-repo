import { Inject, Injectable } from '@nestjs/common';
import {
  ApplicationRole,
  ApplicationSummary,
  Page,
  UserSummary,
} from '@version-platform/contracts';
import { DatabaseService, Queryable } from '../../common/database/database.service.js';
import { AppException } from '../../common/http/app.exception.js';
import { CurrentUser } from '../../common/http/request-context.js';
import { diff } from '../../common/http/query.js';
import { AuthorizationService } from '../../common/security/authorization.service.js';
import { AuditService } from '../audit/audit.service.js';
import { mapUser, UserRow } from '../auth/auth.service.js';

const APPLICATION_SELECT = `
  SELECT a.*,
    (SELECT count(*)::int FROM versions v WHERE v.application_id=a.id) AS version_count,
    COALESCE((SELECT json_agg(json_build_object(
      'id',u.id,'username',u.username,'displayName',u.display_name,'status',u.status,
      'platformRole',u.platform_role,'lockVersion',u.lock_version) ORDER BY u.display_name)
      FROM application_members om JOIN users u ON u.id=om.user_id
      WHERE om.application_id=a.id AND om.role='owner'),'[]') AS owners`;

function mapApplication(row: any): ApplicationSummary {
  return {
    id: row.id,
    appKey: row.app_key,
    name: row.name,
    description: row.description,
    archivedAt: row.archived_at?.toISOString() || null,
    versionCount: row.version_count,
    owners: row.owners || [],
    lockVersion: row.lock_version,
    currentRole: row.current_role || null,
  };
}

@Injectable()
export class ApplicationsService {
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(AuthorizationService) private readonly authorization: AuthorizationService,
    @Inject(AuditService) private readonly auditTrail: AuditService,
  ) {}

  async list(
    actor: CurrentUser,
    keyword = '',
    archived = 'active',
    page: { page: number; pageSize: number },
  ): Promise<Page<ApplicationSummary>> {
    if (!['active', 'archived', 'all'].includes(archived))
      throw AppException.validation({ archived: '归档筛选值不合法' });
    const escaped = keyword.trim().replace(/[\\%_]/g, '\\$&');
    const values: unknown[] = [actor.id, actor.platformRole, `%${escaped}%`, archived];
    const where = `($2='admin' OR EXISTS(SELECT 1 FROM application_members am WHERE am.application_id=a.id AND am.user_id=$1))
      AND (a.name ILIKE $3 ESCAPE '\\' OR a.app_key ILIKE $3 ESCAPE '\\')
      AND ($4='all' OR ($4='archived' AND a.archived_at IS NOT NULL) OR ($4='active' AND a.archived_at IS NULL))`;
    const count = await this.database.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM applications a WHERE ${where}`,
      values,
    );
    values.push(page.pageSize, (page.page - 1) * page.pageSize);
    const result = await this.database.query<
      UserRow & { role: ApplicationRole; member_lock_version: number; member_created_at: Date }
    >(
      `${APPLICATION_SELECT},m.role AS current_role FROM applications a
       LEFT JOIN application_members m ON m.application_id=a.id AND m.user_id=$1
       WHERE ${where} ORDER BY a.name,a.id LIMIT $5 OFFSET $6`,
      values,
    );
    return {
      items: result.rows.map(mapApplication),
      ...page,
      total: Number(count.rows[0]?.count || 0),
    };
  }

  async create(
    actor: CurrentUser,
    input: { appKey: string; name: string; description?: string; owners: string[] },
    requestId: string,
  ): Promise<ApplicationSummary> {
    this.authorization.admin(actor);
    const appKey = input.appKey.trim();
    const name = input.name.trim();
    const owners = [...new Set(input.owners)];
    if (!appKey || !name || !owners.length)
      throw AppException.validation({ appKey: '应用标识、名称和至少一名负责人必填' });
    return this.database.transaction(async (tx) => {
      const activeOwners = await tx.query(
        "SELECT id FROM users WHERE id=ANY($1::uuid[]) AND status='active'",
        [owners],
      );
      if (activeOwners.rowCount !== owners.length)
        throw AppException.validation({ owners: '负责人必须是有效的内部账户' });
      try {
        const inserted = await tx.query(
          `INSERT INTO applications (app_key,name,description,created_by,updated_by)
           VALUES ($1,$2,$3,$4,$4) RETURNING id`,
          [appKey, name, input.description?.trim() || null, actor.id],
        );
        const applicationId = inserted.rows[0].id;
        for (const ownerId of owners) {
          await tx.query(
            `INSERT INTO application_members (application_id,user_id,role,created_by,updated_by)
             VALUES ($1,$2,'owner',$3,$3)`,
            [applicationId, ownerId, actor.id],
          );
          await this.auditTrail.business(tx, {
            actorId: actor.id,
            applicationId,
            objectType: 'application_member',
            objectId: ownerId,
            action: 'add_member',
            changes: { role: { before: null, after: 'owner' } },
            requestId,
          });
        }
        await this.auditTrail.business(tx, {
          actorId: actor.id,
          applicationId,
          objectType: 'application',
          objectId: applicationId,
          action: 'create',
          changes: diff(
            {},
            { appKey, name, description: input.description?.trim() || null, owners },
          ),
          requestId,
        });
        return await this.detail(actor, applicationId, tx);
      } catch (error) {
        if ((error as { code?: string }).code === '23505') {
          throw AppException.conflict('APP_KEY_CONFLICT', '应用标识已存在。', {
            appKey: '应用标识已存在',
          });
        }
        throw error;
      }
    });
  }

  async detail(
    actor: CurrentUser,
    id: string,
    db: Queryable = this.database,
  ): Promise<ApplicationSummary & { capabilities: Record<string, boolean> }> {
    const role = await this.authorization.read(actor, id, db);
    const result = await db.query(
      `${APPLICATION_SELECT},$2::text AS current_role FROM applications a WHERE a.id=$1`,
      [id, role],
    );
    const row = result.rows[0];
    if (!row) throw AppException.notFound('应用不存在。');
    const application = mapApplication(row);
    const admin = actor.platformRole === 'admin';
    return {
      ...application,
      capabilities: {
        canEditApplication: admin,
        canManageMembers: admin || role === 'owner',
        canWriteVersions:
          !application.archivedAt && (admin || ['owner', 'maintainer'].includes(role || '')),
      },
    };
  }

  async update(
    actor: CurrentUser,
    id: string,
    input: { name: string; description?: string; lockVersion: number },
    requestId: string,
  ): Promise<ApplicationSummary> {
    this.authorization.admin(actor);
    return this.database.transaction(async (tx) => {
      const result = await tx.query('SELECT * FROM applications WHERE id=$1 FOR UPDATE', [id]);
      const row = result.rows[0];
      if (!row) throw AppException.notFound('应用不存在。');
      if (row.lock_version !== input.lockVersion)
        throw AppException.conflict(
          'CONCURRENT_MODIFICATION',
          '该记录已被他人更新，请查看最新内容后重新提交。',
        );
      const before = { name: row.name, description: row.description };
      const after = { name: input.name.trim(), description: input.description?.trim() || null };
      if (!after.name) throw AppException.validation({ name: '应用名称不能为空' });
      const changes = diff(before, after);
      if (!Object.keys(changes).length) return this.detail(actor, id, tx);
      const updated = await tx.query(
        `UPDATE applications SET name=$2,description=$3,updated_by=$4,updated_at=now(),lock_version=lock_version+1
         WHERE id=$1 AND lock_version=$5 RETURNING *`,
        [id, after.name, after.description, actor.id, input.lockVersion],
      );
      if (!updated.rowCount)
        throw AppException.conflict(
          'CONCURRENT_MODIFICATION',
          '该记录已被他人更新，请查看最新内容后重新提交。',
        );
      await this.auditTrail.business(tx, {
        actorId: actor.id,
        applicationId: id,
        objectType: 'application',
        objectId: id,
        action: 'update',
        changes,
        requestId,
      });
      return this.detail(actor, id, tx);
    });
  }

  async setArchived(
    actor: CurrentUser,
    id: string,
    archived: boolean,
    lockVersion: number,
    requestId: string,
  ): Promise<ApplicationSummary> {
    this.authorization.admin(actor);
    return this.database.transaction(async (tx) => {
      const result = await tx.query('SELECT * FROM applications WHERE id=$1 FOR UPDATE', [id]);
      const row = result.rows[0];
      if (!row) throw AppException.notFound('应用不存在。');
      if (row.lock_version !== lockVersion)
        throw AppException.conflict(
          'CONCURRENT_MODIFICATION',
          '该记录已被他人更新，请查看最新内容后重新提交。',
        );
      if (Boolean(row.archived_at) === archived) return this.detail(actor, id, tx);
      const updated = await tx.query(
        `UPDATE applications SET archived_at=$2,archived_by=$3,updated_by=$4,updated_at=now(),lock_version=lock_version+1
         WHERE id=$1 AND lock_version=$5 RETURNING *`,
        [id, archived ? new Date() : null, archived ? actor.id : null, actor.id, lockVersion],
      );
      if (!updated.rowCount)
        throw AppException.conflict(
          'CONCURRENT_MODIFICATION',
          '该记录已被他人更新，请查看最新内容后重新提交。',
        );
      await this.auditTrail.business(tx, {
        actorId: actor.id,
        applicationId: id,
        objectType: 'application',
        objectId: id,
        action: archived ? 'archive' : 'unarchive',
        changes: { archived: { before: Boolean(row.archived_at), after: archived } },
        requestId,
      });
      return this.detail(actor, id, tx);
    });
  }

  async members(
    actor: CurrentUser,
    applicationId: string,
    page: { page: number; pageSize: number },
  ) {
    await this.authorization.read(actor, applicationId, this.database);
    const count = await this.database.query<{ count: string }>(
      'SELECT count(*)::text AS count FROM application_members WHERE application_id=$1',
      [applicationId],
    );
    const result = await this.database.query<
      UserRow & { role: ApplicationRole; member_lock_version: number; member_created_at: Date }
    >(
      `SELECT u.*,m.role,m.lock_version AS member_lock_version,m.created_at AS member_created_at
       FROM application_members m JOIN users u ON u.id=m.user_id WHERE m.application_id=$1
       ORDER BY u.display_name,u.username LIMIT $2 OFFSET $3`,
      [applicationId, page.pageSize, (page.page - 1) * page.pageSize],
    );
    return {
      items: result.rows.map((row) => ({
        ...mapUser(row),
        role: row.role,
        lockVersion: row.member_lock_version,
      })),
      ...page,
      total: Number(count.rows[0]?.count || 0),
    };
  }

  async putMember(
    actor: CurrentUser,
    applicationId: string,
    userId: string,
    input: { role: ApplicationRole; lockVersion?: number },
    requestId: string,
  ) {
    return this.database.transaction(async (tx) => {
      const app = await tx.query('SELECT archived_at FROM applications WHERE id=$1 FOR UPDATE', [
        applicationId,
      ]);
      if (!app.rows[0]) throw AppException.notFound('应用不存在。');
      await this.authorization.manageMembers(actor, applicationId, tx);
      if (app.rows[0].archived_at)
        throw AppException.conflict('APPLICATION_ARCHIVED', '应用已归档，请先取消归档再修改成员。');
      const user = await tx.query("SELECT id FROM users WHERE id=$1 AND status='active'", [userId]);
      if (!user.rows[0]) throw AppException.validation({ userId: '成员必须是有效的内部账户' });
      const existing = await tx.query(
        'SELECT * FROM application_members WHERE application_id=$1 AND user_id=$2 FOR UPDATE',
        [applicationId, userId],
      );
      const before = existing.rows[0];
      if (before && before.lock_version !== input.lockVersion)
        throw AppException.conflict('CONCURRENT_MODIFICATION', '成员角色已被更新，请刷新后重试。');
      if (before?.role === 'owner' && input.role !== 'owner')
        await this.assertAnotherOwner(tx, applicationId, userId);
      if (before?.role === input.role)
        return { userId, role: before.role, lockVersion: before.lock_version };
      const saved = before
        ? await tx.query(
            `UPDATE application_members SET role=$3,updated_by=$4,updated_at=now(),lock_version=lock_version+1
         WHERE application_id=$1 AND user_id=$2 AND lock_version=$5 RETURNING *`,
            [applicationId, userId, input.role, actor.id, input.lockVersion],
          )
        : await tx.query(
            `INSERT INTO application_members (application_id,user_id,role,created_by,updated_by)
         VALUES ($1,$2,$3,$4,$4) RETURNING *`,
            [applicationId, userId, input.role, actor.id],
          );
      await this.auditTrail.business(tx, {
        actorId: actor.id,
        applicationId,
        objectType: 'application_member',
        objectId: userId,
        action: before ? 'change_role' : 'add_member',
        changes: { role: { before: before?.role || null, after: input.role } },
        requestId,
      });
      return { userId, role: saved.rows[0].role, lockVersion: saved.rows[0].lock_version };
    });
  }

  async removeMember(
    actor: CurrentUser,
    applicationId: string,
    userId: string,
    lockVersion: number,
    requestId: string,
  ): Promise<void> {
    if (!Number.isInteger(lockVersion) || lockVersion < 1)
      throw AppException.validation({ lockVersion: '缺少成员记录版本' });
    await this.database.transaction(async (tx) => {
      const app = await tx.query('SELECT archived_at FROM applications WHERE id=$1 FOR UPDATE', [
        applicationId,
      ]);
      if (!app.rows[0]) throw AppException.notFound('应用不存在。');
      await this.authorization.manageMembers(actor, applicationId, tx);
      if (app.rows[0].archived_at)
        throw AppException.conflict('APPLICATION_ARCHIVED', '应用已归档，请先取消归档再修改成员。');
      const existing = await tx.query(
        'SELECT * FROM application_members WHERE application_id=$1 AND user_id=$2 FOR UPDATE',
        [applicationId, userId],
      );
      const before = existing.rows[0];
      if (!before) throw AppException.notFound('成员不存在。');
      if (before.lock_version !== lockVersion)
        throw AppException.conflict('CONCURRENT_MODIFICATION', '成员角色已被更新，请刷新后重试。');
      if (before.role === 'owner') await this.assertAnotherOwner(tx, applicationId, userId);
      await tx.query(
        'DELETE FROM application_members WHERE application_id=$1 AND user_id=$2 AND lock_version=$3',
        [applicationId, userId, lockVersion],
      );
      await this.auditTrail.business(tx, {
        actorId: actor.id,
        applicationId,
        objectType: 'application_member',
        objectId: userId,
        action: 'remove_member',
        changes: { role: { before: before.role, after: null } },
        requestId,
      });
    });
  }

  private async assertAnotherOwner(
    tx: Queryable,
    applicationId: string,
    userId: string,
  ): Promise<void> {
    const owners = await tx.query(
      "SELECT count(*)::int AS count FROM application_members WHERE application_id=$1 AND user_id<>$2 AND role='owner'",
      [applicationId, userId],
    );
    if (!owners.rows[0]?.count)
      throw AppException.conflict('LAST_APPLICATION_OWNER', '应用必须保留至少一名负责人。');
  }

  async audit(
    actor: CurrentUser,
    applicationId: string,
    objectType: string | undefined,
    page: { page: number; pageSize: number },
  ) {
    await this.authorization.manageMembers(actor, applicationId, this.database);
    return this.auditTrail.applicationHistory(applicationId, objectType, page.page, page.pageSize);
  }
}
