import { Inject, Injectable } from '@nestjs/common';
import { AuditEvent, Page } from '@version-platform/contracts';
import { DatabaseService, Queryable } from '../../common/database/database.service.js';
import { AppException } from '../../common/http/app.exception.js';

export interface AuditWrite {
  actorId: string;
  applicationId?: string | null;
  objectType:
    'user' | 'application' | 'application_member' | 'version' | 'external_link' | 'auth_session';
  objectId?: string | null;
  action: string;
  changes?: Record<string, { before: unknown; after: unknown }> | null;
  details?: Record<string, unknown> | null;
  requestId: string;
}

interface AuditRow {
  id: string;
  scope: 'business' | 'security';
  result: 'success' | 'denied';
  application_id: string | null;
  object_type: string;
  object_id: string | null;
  action: string;
  changes: AuditEvent['changes'];
  details: Record<string, unknown> | null;
  request_id: string;
  created_at: Date;
  actor_id: string | null;
  username: string | null;
  display_name: string | null;
  user_status: 'active' | 'disabled' | null;
  platform_role: 'member' | 'admin' | null;
  lock_version: number | null;
}

export function mapAudit(row: AuditRow): AuditEvent {
  return {
    id: row.id,
    scope: row.scope,
    result: row.result,
    actor: row.actor_id
      ? {
          id: row.actor_id,
          username: row.username || '',
          displayName: row.display_name || '',
          status: row.user_status || 'disabled',
          platformRole: row.platform_role || 'member',
          lockVersion: row.lock_version || 1,
        }
      : null,
    applicationId: row.application_id,
    objectType: row.object_type,
    objectId: row.object_id,
    action: row.action,
    changes: row.changes,
    details: row.details,
    requestId: row.request_id,
    createdAt: row.created_at.toISOString(),
  };
}

const AUDIT_SELECT = `
  SELECT a.*, u.id AS actor_id, u.username, u.display_name, u.status AS user_status,
    u.platform_role, u.lock_version
  FROM audit_events a LEFT JOIN users u ON u.id = a.actor_user_id`;

@Injectable()
export class AuditService {
  constructor(@Inject(DatabaseService) private readonly database: DatabaseService) {}

  async business(db: Queryable, event: AuditWrite): Promise<void> {
    if (!event.objectId) throw new Error('Business audit requires an object id');
    try {
      await db.query(
        `INSERT INTO audit_events
        (scope,result,actor_user_id,application_id,object_type,object_id,action,changes,details,request_id)
       VALUES ('business','success',$1,$2,$3,$4,$5,$6,$7,$8)`,
        [
          event.actorId,
          event.applicationId || null,
          event.objectType,
          event.objectId,
          event.action,
          event.changes ? JSON.stringify(event.changes) : null,
          event.details ? JSON.stringify(event.details) : null,
          event.requestId,
        ],
      );
    } catch {
      throw new AppException(500, {
        code: 'AUDIT_WRITE_FAILED',
        message: '审计写入失败，本次修改未保存。',
      });
    }
  }

  async denied(event: AuditWrite): Promise<void> {
    await this.database.query(
      `INSERT INTO audit_events
        (scope,result,actor_user_id,application_id,object_type,object_id,action,details,request_id)
       VALUES ('security','denied',$1,$2,$3,$4,$5,$6,$7)`,
      [
        event.actorId,
        event.applicationId || null,
        event.objectType,
        event.objectId || null,
        event.action,
        JSON.stringify(event.details || {}),
        event.requestId,
      ],
    );
  }

  async versionHistory(
    versionId: string,
    page: number,
    pageSize: number,
  ): Promise<Page<AuditEvent>> {
    const offset = (page - 1) * pageSize;
    const count = await this.database.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM audit_events a
       WHERE a.scope='business' AND (
         (a.object_type='version' AND a.object_id=$1)
         OR (a.object_type='external_link' AND a.details->>'versionId'=$1::text)
       )`,
      [versionId],
    );
    const result = await this.database.query<AuditRow>(
      `${AUDIT_SELECT}
       WHERE a.scope='business' AND (
         (a.object_type='version' AND a.object_id=$1)
         OR (a.object_type='external_link' AND a.details->>'versionId'=$1::text)
       )
       ORDER BY a.created_at DESC,a.id DESC LIMIT $2 OFFSET $3`,
      [versionId, pageSize, offset],
    );
    return {
      items: result.rows.map(mapAudit),
      page,
      pageSize,
      total: Number(count.rows[0]?.count || 0),
    };
  }

  async applicationHistory(
    applicationId: string,
    objectType: string | undefined,
    page: number,
    pageSize: number,
  ): Promise<Page<AuditEvent>> {
    const typeFilter =
      objectType && ['application', 'application_member'].includes(objectType) ? objectType : null;
    const where = `a.scope='business' AND a.application_id=$1
      AND a.object_type IN ('application','application_member')
      AND ($2::text IS NULL OR a.object_type=$2)`;
    const count = await this.database.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM audit_events a WHERE ${where}`,
      [applicationId, typeFilter],
    );
    const result = await this.database.query<AuditRow>(
      `${AUDIT_SELECT} WHERE ${where} ORDER BY a.created_at DESC,a.id DESC LIMIT $3 OFFSET $4`,
      [applicationId, typeFilter, pageSize, (page - 1) * pageSize],
    );
    return {
      items: result.rows.map(mapAudit),
      page,
      pageSize,
      total: Number(count.rows[0]?.count || 0),
    };
  }

  async securityHistory(filters: {
    actorId?: string;
    objectType?: string;
    from?: string;
    to?: string;
    page: number;
    pageSize: number;
  }): Promise<Page<AuditEvent>> {
    const values: unknown[] = [];
    const conditions = ["a.scope='security'"];
    if (filters.actorId) {
      values.push(filters.actorId);
      conditions.push(`a.actor_user_id=$${values.length}`);
    }
    if (filters.objectType) {
      values.push(filters.objectType);
      conditions.push(`a.object_type=$${values.length}`);
    }
    if (filters.from) {
      values.push(filters.from);
      conditions.push(`a.created_at>=$${values.length}::timestamptz`);
    }
    if (filters.to) {
      values.push(filters.to);
      conditions.push(`a.created_at<$${values.length}::timestamptz`);
    }
    const where = conditions.join(' AND ');
    const count = await this.database.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM audit_events a WHERE ${where}`,
      values,
    );
    values.push(filters.pageSize, (filters.page - 1) * filters.pageSize);
    const result = await this.database.query<AuditRow>(
      `${AUDIT_SELECT} WHERE ${where} ORDER BY a.created_at DESC,a.id DESC LIMIT $${values.length - 1} OFFSET $${values.length}`,
      values,
    );
    return {
      items: result.rows.map(mapAudit),
      page: filters.page,
      pageSize: filters.pageSize,
      total: Number(count.rows[0]?.count || 0),
    };
  }
}
