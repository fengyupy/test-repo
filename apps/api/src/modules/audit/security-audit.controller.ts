import { Controller, Get, Inject, Query } from '@nestjs/common';
import { AuditService } from './audit.service.js';
import { Actor, CurrentUser } from '../../common/http/request-context.js';
import { AuthorizationService } from '../../common/security/authorization.service.js';
import { optionalDate, pagination } from '../../common/http/query.js';
import { AppException } from '../../common/http/app.exception.js';

@Controller('admin/security-audit')
export class SecurityAuditController {
  constructor(
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(AuthorizationService) private readonly authorization: AuthorizationService,
  ) {}

  @Get()
  list(@Actor() actor: CurrentUser, @Query() query: Record<string, string>) {
    this.authorization.admin(actor);
    if (
      query.actorId &&
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        query.actorId,
      )
    ) {
      throw AppException.validation({ actorId: 'ID 格式不合法' });
    }
    return this.audit.securityHistory({
      actorId: query.actorId,
      objectType: query.objectType,
      from: optionalDate(query.from, 'from'),
      to: optionalDate(query.to, 'to'),
      ...pagination(query.page, query.pageSize),
    });
  }
}
