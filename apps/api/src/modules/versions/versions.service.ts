import { Inject, Injectable } from '@nestjs/common';
import {
  ExternalLink,
  LinkType,
  normalizeVersionInput,
  Page,
  validateHttpUrl,
  versionFieldErrors,
  VersionItem,
  VersionStatus,
} from '@version-platform/contracts';
import { DatabaseService, Queryable } from '../../common/database/database.service.js';
import { AppException } from '../../common/http/app.exception.js';
import { CurrentUser } from '../../common/http/request-context.js';
import { diff } from '../../common/http/query.js';
import { AuthorizationService } from '../../common/security/authorization.service.js';
import { AuditService } from '../audit/audit.service.js';

const VERSION_SELECT = `
  SELECT v.*,a.name AS application_name,a.app_key AS application_key,a.archived_at AS application_archived_at,
    json_build_object('id',u.id,'username',u.username,'displayName',u.display_name,'status',u.status,
      'platformRole',u.platform_role,'lockVersion',u.lock_version) AS owner,
    json_build_object('id',cb.id,'username',cb.username,'displayName',cb.display_name,'status',cb.status,
      'platformRole',cb.platform_role,'lockVersion',cb.lock_version) AS created_by,
    json_build_object('id',ub.id,'username',ub.username,'displayName',ub.display_name,'status',ub.status,
      'platformRole',ub.platform_role,'lockVersion',ub.lock_version) AS updated_by
  FROM versions v JOIN applications a ON a.id=v.application_id JOIN users u ON u.id=v.owner_id
  JOIN users cb ON cb.id=v.created_by JOIN users ub ON ub.id=v.updated_by`;

function mapVersion(row: any): VersionItem {
  return {
    id: row.id,
    applicationId: row.application_id,
    applicationName: row.application_name,
    applicationKey: row.application_key,
    applicationArchivedAt: row.application_archived_at?.toISOString() || null,
    versionNumber: row.version_number,
    status: row.status,
    owner: row.owner,
    changeSummary: row.change_summary,
    plannedReleaseDate: row.planned_release_date,
    actualReleaseDate: row.actual_release_date,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    createdBy: row.created_by,
    updatedBy: row.updated_by,
    lockVersion: row.lock_version,
  };
}

function mapLink(row: any): ExternalLink {
  return {
    id: row.id,
    versionId: row.version_id,
    name: row.name,
    type: row.type,
    url: row.url,
    lockVersion: row.lock_version,
  };
}

interface VersionWriteInput {
  applicationId?: string;
  versionNumber: string;
  ownerId: string;
  status?: VersionStatus;
  changeSummary: string;
  plannedReleaseDate?: string | null;
  actualReleaseDate?: string | null;
}

interface LinkInput {
  name: string;
  type: LinkType;
  url: string;
}

@Injectable()
export class VersionsService {
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(AuthorizationService) private readonly authorization: AuthorizationService,
    @Inject(AuditService) private readonly auditTrail: AuditService,
  ) {}

  async list(
    actor: CurrentUser,
    query: Record<string, unknown> & { page: number; pageSize: number },
  ): Promise<Page<VersionItem>> {
    const sortBy = String(query.sortBy || 'updatedAt');
    const sortOrder = String(query.sortOrder || 'desc');
    if (
      !['updatedAt', 'plannedReleaseDate', 'actualReleaseDate'].includes(sortBy) ||
      !['asc', 'desc'].includes(sortOrder)
    ) {
      throw AppException.validation({ sortBy: '排序字段或顺序不合法' });
    }
    if (query.status && !['unpublished', 'published', 'deprecated'].includes(String(query.status)))
      throw AppException.validation({ status: '版本状态不合法' });
    for (const field of ['applicationId', 'ownerId']) {
      if (
        query[field] &&
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
          String(query[field]),
        )
      ) {
        throw AppException.validation({ [field]: 'ID 格式不合法' });
      }
    }
    const values: unknown[] = [actor.id, actor.platformRole];
    const conditions = [
      "($2='admin' OR EXISTS(SELECT 1 FROM application_members am WHERE am.application_id=v.application_id AND am.user_id=$1))",
    ];
    const escaped = String(query.keyword || '')
      .trim()
      .replace(/[\\%_]/g, '\\$&');
    values.push(`%${escaped}%`);
    conditions.push(
      `(v.version_number ILIKE $${values.length} ESCAPE '\\' OR v.change_summary ILIKE $${values.length} ESCAPE '\\')`,
    );
    for (const [key, column] of [
      ['applicationId', 'v.application_id'],
      ['status', 'v.status'],
      ['ownerId', 'v.owner_id'],
    ] as const) {
      if (query[key]) {
        values.push(query[key]);
        conditions.push(`${column}=$${values.length}`);
      }
    }
    if (query.actualReleasedFrom) {
      values.push(query.actualReleasedFrom);
      conditions.push(`v.actual_release_date>=$${values.length}`);
    }
    if (query.actualReleasedTo) {
      values.push(query.actualReleasedTo);
      conditions.push(`v.actual_release_date<=$${values.length}`);
    }
    const where = conditions.join(' AND ');
    const count = await this.database.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM versions v WHERE ${where}`,
      values,
    );
    const sortColumns = {
      updatedAt: 'v.updated_at',
      plannedReleaseDate: 'v.planned_release_date',
      actualReleaseDate: 'v.actual_release_date',
    } as const;
    const order = sortOrder === 'asc' ? 'ASC' : 'DESC';
    values.push(query.pageSize, (query.page - 1) * query.pageSize);
    const result = await this.database.query(
      `${VERSION_SELECT} WHERE ${where} ORDER BY ${sortColumns[sortBy as keyof typeof sortColumns]} ${order} NULLS LAST,v.id ${order}
       LIMIT $${values.length - 1} OFFSET $${values.length}`,
      values,
    );
    return {
      items: result.rows.map(mapVersion),
      page: query.page,
      pageSize: query.pageSize,
      total: Number(count.rows[0]?.count || 0),
    };
  }

  async create(
    actor: CurrentUser,
    raw: VersionWriteInput,
    requestId: string,
  ): Promise<VersionItem> {
    const input = normalizeVersionInput({ ...raw, status: raw.status || 'unpublished' });
    const errors = versionFieldErrors(input);
    if (Object.keys(errors).length) throw AppException.validation(errors);
    return this.database.transaction(async (tx) => {
      const application = await tx.query('SELECT * FROM applications WHERE id=$1 FOR SHARE', [
        input.applicationId,
      ]);
      if (!application.rows[0]) throw AppException.notFound('应用不存在。');
      await this.authorization.writeVersions(actor, input.applicationId!, tx);
      if (application.rows[0].archived_at)
        throw AppException.conflict('APPLICATION_ARCHIVED', '应用已归档，版本记录为只读。');
      await this.assertActiveOwner(tx, input.ownerId);
      try {
        const inserted = await tx.query(
          `INSERT INTO versions
            (application_id,version_number,status,owner_id,change_summary,planned_release_date,actual_release_date,created_by,updated_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$8) RETURNING id`,
          [
            input.applicationId,
            input.versionNumber,
            input.status,
            input.ownerId,
            input.changeSummary,
            input.plannedReleaseDate,
            input.actualReleaseDate,
            actor.id,
          ],
        );
        const id = inserted.rows[0].id;
        await this.auditTrail.business(tx, {
          actorId: actor.id,
          applicationId: input.applicationId,
          objectType: 'version',
          objectId: id,
          action: 'create',
          changes: diff(
            {},
            {
              versionNumber: input.versionNumber,
              status: input.status,
              ownerId: input.ownerId,
              changeSummary: input.changeSummary,
              plannedReleaseDate: input.plannedReleaseDate,
              actualReleaseDate: input.actualReleaseDate,
            },
          ),
          requestId,
        });
        return await this.detail(actor, id, tx);
      } catch (error) {
        if ((error as { code?: string }).code === '23505') {
          throw AppException.conflict(
            'VERSION_NUMBER_CONFLICT',
            '该应用下已存在相同版本号，请修改后重试。',
            { versionNumber: '该应用下已存在相同版本号' },
          );
        }
        throw error;
      }
    });
  }

  async detail(
    actor: CurrentUser,
    id: string,
    db: Queryable = this.database,
  ): Promise<VersionItem & { links: ExternalLink[]; capabilities: { canWrite: boolean } }> {
    const result = await db.query(`${VERSION_SELECT} WHERE v.id=$1`, [id]);
    if (!result.rows[0]) throw AppException.notFound('版本记录不存在。');
    const role = await this.authorization.read(actor, result.rows[0].application_id, db);
    const links = await db.query(
      'SELECT * FROM external_links WHERE version_id=$1 ORDER BY created_at,id',
      [id],
    );
    const version = mapVersion(result.rows[0]);
    return {
      ...version,
      links: links.rows.map(mapLink),
      capabilities: {
        canWrite:
          !version.applicationArchivedAt &&
          (actor.platformRole === 'admin' || ['owner', 'maintainer'].includes(role || '')),
      },
    };
  }

  async update(
    actor: CurrentUser,
    id: string,
    raw: VersionWriteInput & { lockVersion: number },
    requestId: string,
  ): Promise<VersionItem> {
    return this.database.transaction(async (tx) => {
      const located = await tx.query('SELECT application_id FROM versions WHERE id=$1', [id]);
      if (!located.rows[0]) throw AppException.notFound('版本记录不存在。');
      const applicationId = located.rows[0].application_id;
      const application = await tx.query(
        'SELECT archived_at FROM applications WHERE id=$1 FOR SHARE',
        [applicationId],
      );
      await this.authorization.writeVersions(actor, applicationId, tx);
      if (application.rows[0].archived_at)
        throw AppException.conflict('APPLICATION_ARCHIVED', '应用已归档，版本记录为只读。');
      const existing = await tx.query('SELECT * FROM versions WHERE id=$1 FOR UPDATE', [id]);
      const row = existing.rows[0];
      if (row.lock_version !== raw.lockVersion)
        throw AppException.conflict(
          'CONCURRENT_MODIFICATION',
          '该记录已被他人更新，请查看最新内容后重新提交。',
        );
      const input = normalizeVersionInput({
        ...raw,
        applicationId,
        status: raw.status || 'unpublished',
      });
      const errors = versionFieldErrors(input);
      if (Object.keys(errors).length) throw AppException.validation(errors);
      await this.assertActiveOwner(tx, input.ownerId);
      const before = {
        versionNumber: row.version_number,
        status: row.status,
        ownerId: row.owner_id,
        changeSummary: row.change_summary,
        plannedReleaseDate: row.planned_release_date,
        actualReleaseDate: row.actual_release_date,
      };
      const after = {
        versionNumber: input.versionNumber,
        status: input.status,
        ownerId: input.ownerId,
        changeSummary: input.changeSummary,
        plannedReleaseDate: input.plannedReleaseDate,
        actualReleaseDate: input.actualReleaseDate,
      };
      const changes = diff(before, after);
      if (!Object.keys(changes).length) return this.detail(actor, id, tx);
      let action = 'update';
      if (before.status !== after.status) {
        action =
          after.status === 'deprecated'
            ? 'deprecate'
            : before.status === 'deprecated'
              ? 'restore'
              : 'change_status';
      }
      try {
        const updated = await tx.query(
          `UPDATE versions SET version_number=$2,status=$3,owner_id=$4,change_summary=$5,
            planned_release_date=$6,actual_release_date=$7,updated_by=$8,updated_at=now(),lock_version=lock_version+1
           WHERE id=$1 AND lock_version=$9 RETURNING id`,
          [
            id,
            after.versionNumber,
            after.status,
            after.ownerId,
            after.changeSummary,
            after.plannedReleaseDate,
            after.actualReleaseDate,
            actor.id,
            raw.lockVersion,
          ],
        );
        if (!updated.rowCount)
          throw AppException.conflict(
            'CONCURRENT_MODIFICATION',
            '该记录已被他人更新，请查看最新内容后重新提交。',
          );
        await this.auditTrail.business(tx, {
          actorId: actor.id,
          applicationId,
          objectType: 'version',
          objectId: id,
          action,
          changes,
          requestId,
        });
        return this.detail(actor, id, tx);
      } catch (error) {
        if ((error as { code?: string }).code === '23505') {
          throw AppException.conflict(
            'VERSION_NUMBER_CONFLICT',
            '该应用下已存在相同版本号，请修改后重试。',
            { versionNumber: '该应用下已存在相同版本号' },
          );
        }
        throw error;
      }
    });
  }

  async audit(actor: CurrentUser, versionId: string, page: { page: number; pageSize: number }) {
    const version = await this.database.query('SELECT application_id FROM versions WHERE id=$1', [
      versionId,
    ]);
    if (!version.rows[0]) throw AppException.notFound('版本记录不存在。');
    await this.authorization.read(actor, version.rows[0].application_id, this.database);
    return this.auditTrail.versionHistory(versionId, page.page, page.pageSize);
  }

  async addLink(
    actor: CurrentUser,
    versionId: string,
    raw: LinkInput,
    requestId: string,
  ): Promise<ExternalLink> {
    const input = this.validateLink(raw);
    return this.database.transaction(async (tx) => {
      const applicationId = await this.lockWritableVersion(tx, actor, versionId);
      const inserted = await tx.query(
        `INSERT INTO external_links (version_id,name,type,url,created_by,updated_by)
         VALUES ($1,$2,$3,$4,$5,$5) RETURNING *`,
        [versionId, input.name, input.type, input.url, actor.id],
      );
      const link = mapLink(inserted.rows[0]);
      await this.auditTrail.business(tx, {
        actorId: actor.id,
        applicationId,
        objectType: 'external_link',
        objectId: link.id,
        action: 'add_link',
        changes: diff({}, { name: link.name, type: link.type, url: link.url }),
        details: { versionId },
        requestId,
      });
      await tx.query('UPDATE versions SET updated_at=now(),updated_by=$2 WHERE id=$1', [
        versionId,
        actor.id,
      ]);
      return link;
    });
  }

  async updateLink(
    actor: CurrentUser,
    versionId: string,
    linkId: string,
    raw: LinkInput & { lockVersion: number },
    requestId: string,
  ): Promise<ExternalLink> {
    const input = this.validateLink(raw);
    return this.database.transaction(async (tx) => {
      const applicationId = await this.lockWritableVersion(tx, actor, versionId);
      const result = await tx.query(
        'SELECT * FROM external_links WHERE id=$1 AND version_id=$2 FOR UPDATE',
        [linkId, versionId],
      );
      const row = result.rows[0];
      if (!row) throw AppException.notFound('外部链接不存在。');
      if (row.lock_version !== raw.lockVersion)
        throw AppException.conflict(
          'CONCURRENT_MODIFICATION',
          '该链接已被他人更新，请刷新后重试。',
        );
      const before = { name: row.name, type: row.type, url: row.url };
      const changes = diff(before, input);
      if (!Object.keys(changes).length) return mapLink(row);
      const updated = await tx.query(
        `UPDATE external_links SET name=$3,type=$4,url=$5,updated_by=$6,updated_at=now(),lock_version=lock_version+1
         WHERE id=$1 AND version_id=$2 AND lock_version=$7 RETURNING *`,
        [linkId, versionId, input.name, input.type, input.url, actor.id, raw.lockVersion],
      );
      if (!updated.rowCount)
        throw AppException.conflict(
          'CONCURRENT_MODIFICATION',
          '该链接已被他人更新，请刷新后重试。',
        );
      await this.auditTrail.business(tx, {
        actorId: actor.id,
        applicationId,
        objectType: 'external_link',
        objectId: linkId,
        action: 'update_link',
        changes,
        details: { versionId },
        requestId,
      });
      await tx.query('UPDATE versions SET updated_at=now(),updated_by=$2 WHERE id=$1', [
        versionId,
        actor.id,
      ]);
      return mapLink(updated.rows[0]);
    });
  }

  async removeLink(
    actor: CurrentUser,
    versionId: string,
    linkId: string,
    lockVersion: number,
    requestId: string,
  ): Promise<void> {
    if (!Number.isInteger(lockVersion) || lockVersion < 1)
      throw AppException.validation({ lockVersion: '缺少链接记录版本' });
    await this.database.transaction(async (tx) => {
      const applicationId = await this.lockWritableVersion(tx, actor, versionId);
      const result = await tx.query(
        'SELECT * FROM external_links WHERE id=$1 AND version_id=$2 FOR UPDATE',
        [linkId, versionId],
      );
      const row = result.rows[0];
      if (!row) throw AppException.notFound('外部链接不存在。');
      if (row.lock_version !== lockVersion)
        throw AppException.conflict(
          'CONCURRENT_MODIFICATION',
          '该链接已被他人更新，请刷新后重试。',
        );
      await tx.query(
        'DELETE FROM external_links WHERE id=$1 AND version_id=$2 AND lock_version=$3',
        [linkId, versionId, lockVersion],
      );
      await this.auditTrail.business(tx, {
        actorId: actor.id,
        applicationId,
        objectType: 'external_link',
        objectId: linkId,
        action: 'remove_link',
        changes: {
          link: { before: { name: row.name, type: row.type, url: row.url }, after: null },
        },
        details: { versionId },
        requestId,
      });
      await tx.query('UPDATE versions SET updated_at=now(),updated_by=$2 WHERE id=$1', [
        versionId,
        actor.id,
      ]);
    });
  }

  private async lockWritableVersion(
    tx: Queryable,
    actor: CurrentUser,
    versionId: string,
  ): Promise<string> {
    const located = await tx.query('SELECT application_id FROM versions WHERE id=$1', [versionId]);
    if (!located.rows[0]) throw AppException.notFound('版本记录不存在。');
    const applicationId = located.rows[0].application_id;
    const application = await tx.query(
      'SELECT archived_at FROM applications WHERE id=$1 FOR SHARE',
      [applicationId],
    );
    await this.authorization.writeVersions(actor, applicationId, tx);
    if (application.rows[0]?.archived_at)
      throw AppException.conflict('APPLICATION_ARCHIVED', '应用已归档，版本记录为只读。');
    return applicationId;
  }

  private validateLink(raw: LinkInput): LinkInput {
    const name = raw.name.trim();
    if (!name) throw AppException.validation({ name: '请填写链接名称' });
    try {
      return { name, type: raw.type, url: validateHttpUrl(raw.url) };
    } catch (error) {
      throw AppException.validation({ url: (error as Error).message });
    }
  }

  private async assertActiveOwner(tx: Queryable, ownerId: string): Promise<void> {
    const owner = await tx.query("SELECT id FROM users WHERE id=$1 AND status='active'", [ownerId]);
    if (!owner.rows[0])
      throw AppException.validation({ ownerId: '版本负责人必须是有效的内部账户' });
  }
}
