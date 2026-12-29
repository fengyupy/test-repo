import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Inject,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';
import { AppException, ErrorPayload } from './app.exception.js';
import type { ContextRequest } from './request-context.js';
import { AuditService } from '../../modules/audit/audit.service.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('HttpException');
  constructor(@Inject(AuditService) private readonly audit: AuditService) {}

  async catch(exception: unknown, host: ArgumentsHost): Promise<void> {
    const context = host.switchToHttp();
    const request = context.getRequest<ContextRequest>();
    const response = context.getResponse<Response>();
    const requestId = request.requestId || crypto.randomUUID();
    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let payload: ErrorPayload = { code: 'INTERNAL_ERROR', message: '服务暂时不可用，请稍后重试。' };

    if (exception instanceof AppException) {
      status = exception.statusCode;
      payload = exception.payload;
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      const body = exception.getResponse();
      payload =
        typeof body === 'object' && body && 'code' in body
          ? (body as ErrorPayload)
          : {
              code: status === 401 ? 'UNAUTHENTICATED' : 'REQUEST_FAILED',
              message: exception.message,
            };
    } else {
      const debug =
        process.env.NODE_ENV === 'test' && exception instanceof Error
          ? `; ${exception.message}`
          : '';
      this.logger.error(`Unhandled request failure; requestId=${requestId}${debug}`);
    }

    const isControlledWrite = !['GET', 'HEAD', 'OPTIONS'].includes(request.method);
    if (status === 403 && payload.code === 'FORBIDDEN' && request.user && isControlledWrite) {
      try {
        const params = request.params as Record<string, string>;
        const body = request.body as Record<string, unknown> | undefined;
        const candidateId = params.linkId || params.versionId || params.id || params.appId || null;
        const applicationCandidate =
          params.appId ||
          (request.path.includes('/applications/') ? params.id : null) ||
          body?.applicationId;
        const objectType =
          request.path.includes('/versions/') && request.path.includes('/links/')
            ? 'external_link'
            : request.path.includes('/versions')
              ? 'version'
              : request.path.includes('/members')
                ? 'application_member'
                : request.path.includes('/applications')
                  ? 'application'
                  : request.path.includes('/users')
                    ? 'user'
                    : 'auth_session';
        await this.audit.denied({
          actorId: request.user.id,
          applicationId:
            typeof applicationCandidate === 'string' && UUID.test(applicationCandidate)
              ? applicationCandidate
              : null,
          objectType,
          objectId: candidateId && UUID.test(candidateId) ? candidateId : null,
          action: `${request.method.toLowerCase()}_denied`,
          details: {
            route: request.route?.path || request.baseUrl || 'unknown',
            method: request.method,
          },
          requestId,
        });
      } catch {
        this.logger.error(`Denied-operation audit failed; requestId=${requestId}`);
        status = 500;
        payload = { code: 'AUDIT_WRITE_FAILED', message: '安全审计写入失败，操作未执行。' };
      }
    }

    response.status(status).json({ ...payload, requestId });
  }
}
