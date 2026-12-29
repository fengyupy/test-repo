import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import { PlatformRole, UserStatus } from '@version-platform/contracts';
import type { Request } from 'express';

export const IS_PUBLIC = 'isPublic';
export const Public = () => SetMetadata(IS_PUBLIC, true);

export interface CurrentUser {
  id: string;
  username: string;
  displayName: string;
  status: UserStatus;
  platformRole: PlatformRole;
  lockVersion: number;
  sessionId: string;
}

export interface ContextRequest extends Request {
  requestId: string;
  user?: CurrentUser;
}

export const Actor = createParamDecorator(
  (_data: unknown, context: ExecutionContext): CurrentUser => {
    const request = context.switchToHttp().getRequest<ContextRequest>();
    if (!request.user) throw new Error('Authenticated request context is missing');
    return request.user;
  },
);

export const RequestId = createParamDecorator(
  (_data: unknown, context: ExecutionContext): string => {
    return context.switchToHttp().getRequest<ContextRequest>().requestId;
  },
);
