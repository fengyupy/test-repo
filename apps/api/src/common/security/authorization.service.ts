import { Injectable } from '@nestjs/common';
import { ApplicationRole } from '@version-platform/contracts';
import { Queryable } from '../database/database.service.js';
import { AppException } from '../http/app.exception.js';
import { CurrentUser } from '../http/request-context.js';

@Injectable()
export class AuthorizationService {
  admin(user: CurrentUser): void {
    if (user.platformRole !== 'admin') throw AppException.forbidden('仅平台管理员可以执行此操作。');
  }

  async role(
    user: CurrentUser,
    applicationId: string,
    db: Queryable,
  ): Promise<ApplicationRole | null> {
    if (user.platformRole === 'admin') return null;
    const result = await db.query<{ role: ApplicationRole }>(
      'SELECT role FROM application_members WHERE application_id=$1 AND user_id=$2',
      [applicationId, user.id],
    );
    return result.rows[0]?.role || null;
  }

  async canRead(user: CurrentUser, applicationId: string, db: Queryable): Promise<boolean> {
    return user.platformRole === 'admin' || Boolean(await this.role(user, applicationId, db));
  }

  async read(
    user: CurrentUser,
    applicationId: string,
    db: Queryable,
  ): Promise<ApplicationRole | null> {
    const role = await this.role(user, applicationId, db);
    if (user.platformRole !== 'admin' && !role) throw AppException.forbidden();
    return role;
  }

  async writeVersions(
    user: CurrentUser,
    applicationId: string,
    db: Queryable,
  ): Promise<ApplicationRole | null> {
    const role = await this.read(user, applicationId, db);
    if (user.platformRole !== 'admin' && !['owner', 'maintainer'].includes(role || ''))
      throw AppException.forbidden();
    return role;
  }

  async manageMembers(
    user: CurrentUser,
    applicationId: string,
    db: Queryable,
  ): Promise<ApplicationRole | null> {
    const role = await this.read(user, applicationId, db);
    if (user.platformRole !== 'admin' && role !== 'owner')
      throw AppException.forbidden('仅平台管理员或应用负责人可以管理成员。');
    return role;
  }
}
