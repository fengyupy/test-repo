import { CanActivate, ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { AppException } from '../http/app.exception.js';
import { CONFIG, AppConfig } from '../../config.js';
import type { ContextRequest } from '../http/request-context.js';

@Injectable()
export class OriginGuard implements CanActivate {
  constructor(@Inject(CONFIG) private readonly config: AppConfig) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<ContextRequest>();
    if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return true;
    if (request.headers.origin !== this.config.webOrigin) {
      throw new AppException(403, { code: 'ORIGIN_REJECTED', message: '请求来源不受信任。' });
    }
    const contentType = request.headers['content-type'] || '';
    if (!contentType.toLowerCase().startsWith('application/json')) {
      throw new AppException(415, {
        code: 'JSON_REQUIRED',
        message: '写请求必须使用 application/json。',
      });
    }
    return true;
  }
}
